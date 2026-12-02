"""HTTP routes and loopback request boundary for the commerce application."""

import json
import re
from html import escape
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import FastAPI, Header, Query, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .db import Database
from .models import (
    Cart,
    CartUpdate,
    Catalog,
    Category,
    CheckoutInput,
    Empty,
    Health,
    Order,
    Product,
    Sort,
)
from .service import Commerce, Conflict, MissingResource

DEFAULT_ORIGINS = ("http://127.0.0.1:8036", "http://127.0.0.1:5036")


def checked_origins(origins: tuple[str, ...]) -> tuple[str, ...]:
    for origin in origins:
        if not re.fullmatch(r"http://127\.0\.0\.1:[0-9]{1,5}", origin):
            raise ValueError("Only exact http://127.0.0.1:PORT origins are supported")
        port = urlsplit(origin).port
        if port is None or not 1 <= port <= 65535:
            raise ValueError("Origin port is outside the supported range")
    if not origins:
        raise ValueError("At least one allowed origin is required")
    return origins


def create_app(
    database_path: Path,
    frontend_dir: Path | None = None,
    *,
    allowed_origins: tuple[str, ...] = DEFAULT_ORIGINS,
) -> FastAPI:
    """Create an independently configured app; import never opens a database."""
    origins = checked_origins(allowed_origins)
    hosts = {urlsplit(origin).netloc for origin in origins}
    service = Commerce(Database(database_path))
    app = FastAPI(
        title="Project 036 · Mini E-Commerce",
        version="1.0.0",
        docs_url=None,
        redoc_url=None,
    )
    app.state.commerce = service

    @app.middleware("http")
    async def local_boundary(request: Request, call_next):
        if (
            len(request.headers.getlist("host")) != 1
            or request.headers.get("host") not in hosts
        ):
            return JSONResponse({"detail": "Untrusted request host"}, status_code=400)
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            if request.headers.getlist("origin") not in [
                [origin] for origin in origins
            ] or request.headers.getlist("x-requested-with") != ["Project100"]:
                return JSONResponse(
                    {"detail": "Mutation origin or request header rejected"},
                    status_code=403,
                )
            if (
                request.method in {"POST", "PUT", "PATCH"}
                and request.headers.get("content-type", "").split(";")[0]
                != "application/json"
            ):
                return JSONResponse({"detail": "Use application/json"}, status_code=415)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            "connect-src 'self'; frame-ancestors 'none'"
        )
        return response

    @app.exception_handler(MissingResource)
    async def missing(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=404)

    @app.exception_handler(ValueError)
    async def invalid_value(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=422)

    @app.get("/api/health", response_model=Health)
    def health():
        with service.database.connect() as conn:
            conn.execute("SELECT 1").fetchone()
        return {
            "status": "ok",
            "application": "project100-commerce",
            "schema_version": 1,
        }

    @app.exception_handler(Conflict)
    async def conflict(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @app.get("/api/categories", response_model=list[Category])
    def categories():
        return service.categories()

    @app.get("/api/products", response_model=Catalog)
    def products(
        q: Annotated[str, Query(max_length=200)] = "",
        category_id: Annotated[str | None, Query(max_length=64)] = None,
        min_price_cents: Annotated[str | None, Query(max_length=9)] = None,
        max_price_cents: Annotated[str | None, Query(max_length=9)] = None,
        page: Annotated[int, Query(ge=1, le=1000000)] = 1,
        page_size: Annotated[int, Query(ge=1, le=48)] = 6,
        sort: Sort = "name",
    ):
        return service.catalog(
            q, category_id, min_price_cents, max_price_cents, page, page_size, sort
        )

    @app.get("/api/products/{identifier}", response_model=Product)
    def product(identifier: str):
        return service.product(identifier)

    @app.post("/api/carts", response_model=Cart, status_code=201)
    def create_cart(data: Empty):
        return service.create_cart()

    @app.get("/api/carts/{cart_id}", response_model=Cart)
    def cart(cart_id: str):
        return service.cart(cart_id)

    @app.put("/api/carts/{cart_id}/items/{product_id}", response_model=Cart)
    def update_item(cart_id: str, product_id: str, data: CartUpdate):
        return service.update_item(cart_id, product_id, data)

    @app.post("/api/carts/{cart_id}/checkout", response_model=Order, status_code=201)
    def checkout(
        cart_id: str,
        data: CheckoutInput,
        response: Response,
        request: Request,
        idempotency_key: Annotated[
            str,
            Header(
                alias="Idempotency-Key",
                min_length=16,
                max_length=128,
                pattern=r"^[A-Za-z0-9_-]+$",
            ),
        ],
    ):
        if len(request.headers.getlist("idempotency-key")) != 1:
            raise ValueError("Provide exactly one Idempotency-Key header")
        order, created = service.checkout(cart_id, data, idempotency_key)
        response.status_code = 201 if created else 200
        return order

    @app.get("/api/carts/{cart_id}/orders", response_model=list[Order])
    def orders(cart_id: str):
        return service.orders(cart_id)

    @app.get("/api/carts/{cart_id}/orders/{order_id}", response_model=Order)
    def order(cart_id: str, order_id: str):
        return service.order(cart_id, order_id)

    @app.get("/docs", response_class=HTMLResponse, include_in_schema=False)
    def documentation():
        schema = app.openapi()
        operations = "".join(
            "<details><summary>"
            + escape(method.upper() + " " + path)
            + "</summary><pre>"
            + escape(json.dumps(operation, indent=2))
            + "</pre></details>"
            for path, methods in schema["paths"].items()
            for method, operation in methods.items()
        )
        return (
            "<!doctype html><html lang='en'><meta charset='utf-8'>"
            "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            "<title>Commerce API reference</title><style>"
            "body{font:1rem system-ui;max-width:70rem;margin:2rem auto;padding:1rem}"
            "summary{cursor:pointer;padding:.8rem;background:#e9f1ef;margin-top:1rem}"
            "pre{white-space:pre-wrap;overflow-wrap:anywhere}"
            ":focus-visible{outline:3px solid #086b57}</style><main>"
            "<h1>Commerce API reference</h1><p>Generated from the OpenAPI contract. "
            "<a href='/openapi.json'>Download OpenAPI JSON</a>.</p>"
            "<p>Mutations require an allowed Origin and "
            "X-Requested-With: Project100 header. "
            "All products and orders are fictional; checkout is simulated.</p>"
            + operations
            + "<h2>Models</h2><pre>"
            + escape(json.dumps(schema.get("components", {}), indent=2))
            + "</pre></main></html>"
        )

    if frontend_dir is not None:
        directory = frontend_dir.resolve(strict=True)
        if not directory.is_dir() or not (directory / "index.html").is_file():
            raise ValueError("Frontend directory must contain a production index.html")
        app.mount("/", StaticFiles(directory=directory, html=True), name="frontend")
    return app
