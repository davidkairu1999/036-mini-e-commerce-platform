"""Persisted carts and scoped, transactional simulated checkout."""

import hashlib
import json
import re
import sqlite3
from datetime import UTC, datetime
from uuid import uuid4

from .db import Database
from .models import CartUpdate, CheckoutInput

SELECT_PRODUCT = """SELECT p.*,c.name AS category_name FROM products p
JOIN categories c ON c.id=p.category_id"""


class MissingResource(ValueError):
    pass


class Conflict(ValueError):
    pass


def now() -> str:
    return datetime.now(UTC).isoformat()


def price_bound(value: str | None) -> int | None:
    if value is None:
        return None
    if not re.fullmatch(r"[0-9]{1,9}", value):
        raise ValueError("Price bounds must be integer cents between 0 and 999999999")
    return int(value)


class Commerce:
    def __init__(self, database: Database):
        self.database = database

    def categories(self) -> list[dict]:
        with self.database.connect() as conn:
            return [
                dict(row)
                for row in conn.execute("SELECT * FROM categories ORDER BY name,id")
            ]

    @staticmethod
    def _product(conn: sqlite3.Connection, identifier: str) -> dict:
        row = conn.execute(SELECT_PRODUCT + " WHERE p.id=?", (identifier,)).fetchone()
        if row is None:
            raise MissingResource("Product does not exist")
        return dict(row)

    def product(self, identifier: str) -> dict:
        with self.database.connect() as conn:
            return self._product(conn, identifier)

    def catalog(
        self,
        q: str,
        category_id: str | None,
        min_price_cents: str | None,
        max_price_cents: str | None,
        page: int,
        page_size: int,
        sort: str,
    ) -> dict:
        lower, upper = price_bound(min_price_cents), price_bound(max_price_cents)
        if lower is not None and upper is not None and lower > upper:
            raise ValueError("Minimum price cannot exceed maximum price")
        with self.database.connect() as conn:
            if (
                category_id is not None
                and conn.execute(
                    "SELECT 1 FROM categories WHERE id=?", (category_id,)
                ).fetchone()
                is None
            ):
                raise MissingResource("Category does not exist")
            products = [dict(row) for row in conn.execute(SELECT_PRODUCT)]
        query = q.strip().casefold()
        products = [
            p
            for p in products
            if (category_id is None or p["category_id"] == category_id)
            and (lower is None or p["price_cents"] >= lower)
            and (upper is None or p["price_cents"] <= upper)
            and query
            in (p["name"] + " " + p["sku"] + " " + p["description"]).casefold()
        ]
        products.sort(key=lambda p: (p["name"].casefold(), p["id"]))
        if sort != "name":
            products.sort(key=lambda p: p["price_cents"], reverse=sort == "price_desc")
        total = len(products)
        offset = (page - 1) * page_size
        return {
            "items": products[offset : offset + page_size],
            "total": total,
            "page": page,
            "page_size": page_size,
            "total_pages": (total + page_size - 1) // page_size,
        }

    @staticmethod
    def _cart_record(conn: sqlite3.Connection, identifier: str) -> dict:
        row = conn.execute("SELECT * FROM carts WHERE id=?", (identifier,)).fetchone()
        if row is None:
            raise MissingResource("Cart does not exist")
        return dict(row)

    @staticmethod
    def _items(conn: sqlite3.Connection, identifier: str) -> list[dict]:
        rows = [
            dict(row)
            for row in conn.execute(
                """SELECT p.id AS product_id,p.sku,p.name,
            p.category_id,c.name AS category_name,p.price_cents AS unit_price_cents,
            i.quantity,i.quantity*p.price_cents AS line_total_cents,p.stock
            FROM cart_items i JOIN products p ON p.id=i.product_id
            JOIN categories c ON c.id=p.category_id WHERE i.cart_id=?""",
                (identifier,),
            )
        ]
        return sorted(rows, key=lambda row: (row["name"].casefold(), row["product_id"]))

    def _cart(self, conn: sqlite3.Connection, identifier: str) -> dict:
        cart = self._cart_record(conn, identifier)
        items = self._items(conn, identifier)
        return {
            **cart,
            "currency": "USD",
            "items": items,
            "line_count": len(items),
            "item_count": sum(row["quantity"] for row in items),
            "total_cents": sum(row["line_total_cents"] for row in items),
        }

    def cart(self, identifier: str) -> dict:
        with self.database.connect() as conn:
            return self._cart(conn, identifier)

    def create_cart(self) -> dict:
        with self.database.connect(write=True) as conn:
            identifier, timestamp = str(uuid4()), now()
            conn.execute(
                "INSERT INTO carts VALUES (?,?,?,?)",
                (identifier, 0, timestamp, timestamp),
            )
            return self._cart(conn, identifier)

    def update_item(self, cart_id: str, product_id: str, data: CartUpdate) -> dict:
        with self.database.connect(write=True) as conn:
            cart = self._cart_record(conn, cart_id)
            if cart["revision"] != data.expected_revision:
                raise Conflict("Cart changed; reload it before editing quantities")
            product = self._product(conn, product_id)
            if data.quantity > product["stock"]:
                raise Conflict("Requested quantity exceeds available stock")
            row = conn.execute(
                "SELECT quantity FROM cart_items WHERE cart_id=? AND product_id=?",
                (cart_id, product_id),
            ).fetchone()
            previous = row["quantity"] if row else 0
            if data.quantity == previous:
                return self._cart(conn, cart_id)
            if data.quantity == 0:
                conn.execute(
                    "DELETE FROM cart_items WHERE cart_id=? AND product_id=?",
                    (cart_id, product_id),
                )
            else:
                count = conn.execute(
                    "SELECT COUNT(*) FROM cart_items WHERE cart_id=?", (cart_id,)
                ).fetchone()[0]
                if previous == 0 and count >= 50:
                    raise Conflict("A cart can contain at most 50 product lines")
                conn.execute(
                    """INSERT INTO cart_items VALUES (?,?,?)
                    ON CONFLICT(cart_id,product_id)
                    DO UPDATE SET quantity=excluded.quantity""",
                    (cart_id, product_id, data.quantity),
                )
            conn.execute(
                "UPDATE carts SET revision=revision+1,updated_at=? WHERE id=?",
                (now(), cart_id),
            )
            return self._cart(conn, cart_id)

    @staticmethod
    def _order(conn: sqlite3.Connection, cart_id: str, identifier: str) -> dict:
        row = conn.execute(
            "SELECT * FROM orders WHERE cart_id=? AND id=?", (cart_id, identifier)
        ).fetchone()
        if row is None:
            raise MissingResource("Order does not exist for this cart")
        lines = [
            dict(line)
            for line in conn.execute(
                """SELECT id,product_id,sku,name,
            unit_price_cents,quantity,line_total_cents FROM order_lines
            WHERE order_id=? ORDER BY position""",
                (identifier,),
            )
        ]
        return {**dict(row), "lines": lines}

    def orders(self, cart_id: str) -> list[dict]:
        with self.database.connect() as conn:
            self._cart_record(conn, cart_id)
            return [
                self._order(conn, cart_id, row["id"])
                for row in conn.execute(
                    "SELECT id FROM orders WHERE cart_id=? "
                    "ORDER BY created_at DESC,id ASC",
                    (cart_id,),
                )
            ]

    def order(self, cart_id: str, identifier: str) -> dict:
        with self.database.connect() as conn:
            self._cart_record(conn, cart_id)
            return self._order(conn, cart_id, identifier)

    def checkout(
        self, cart_id: str, data: CheckoutInput, key: str
    ) -> tuple[dict, bool]:
        canonical = json.dumps(
            {"cart_id": cart_id, "expected_revision": data.expected_revision},
            sort_keys=True,
            separators=(",", ":"),
        )
        fingerprint = hashlib.sha256(canonical.encode()).hexdigest()
        with self.database.connect(write=True) as conn:
            cart = self._cart_record(conn, cart_id)
            cached = conn.execute(
                "SELECT * FROM checkout_requests WHERE cart_id=? AND idempotency_key=?",
                (cart_id, key),
            ).fetchone()
            if cached is not None:
                if cached["request_fingerprint"] != fingerprint:
                    raise Conflict(
                        "Idempotency key was already used with "
                        "a different cart revision"
                    )
                return json.loads(cached["response_json"]), False
            if cart["revision"] != data.expected_revision:
                raise Conflict("Cart changed; reload it before checkout")
            items = self._items(conn, cart_id)
            if not items:
                raise Conflict("Cart is empty")
            for item in items:
                if item["quantity"] > item["stock"]:
                    raise Conflict("A cart item no longer has enough stock")
            identifier, timestamp = str(uuid4()), now()
            total = sum(item["line_total_cents"] for item in items)
            conn.execute(
                "INSERT INTO orders VALUES (?,?,?,?,?,?,?)",
                (
                    identifier,
                    cart_id,
                    data.expected_revision,
                    "confirmed",
                    "USD",
                    total,
                    timestamp,
                ),
            )
            for position, item in enumerate(items):
                updated = conn.execute(
                    "UPDATE products SET stock=stock-? WHERE id=? AND stock>=?",
                    (item["quantity"], item["product_id"], item["quantity"]),
                )
                if updated.rowcount != 1:
                    raise Conflict("Inventory changed during checkout")
                conn.execute(
                    "INSERT INTO order_lines VALUES (?,?,?,?,?,?,?,?,?)",
                    (
                        str(uuid4()),
                        identifier,
                        position,
                        item["product_id"],
                        item["sku"],
                        item["name"],
                        item["unit_price_cents"],
                        item["quantity"],
                        item["line_total_cents"],
                    ),
                )
            conn.execute("DELETE FROM cart_items WHERE cart_id=?", (cart_id,))
            conn.execute(
                "UPDATE carts SET revision=revision+1,updated_at=? WHERE id=?",
                (timestamp, cart_id),
            )
            order = self._order(conn, cart_id, identifier)
            conn.execute(
                "INSERT INTO checkout_requests VALUES (?,?,?,?,?,?)",
                (
                    cart_id,
                    key,
                    fingerprint,
                    identifier,
                    json.dumps(order, sort_keys=True, separators=(",", ":")),
                    timestamp,
                ),
            )
            return order, True

    def seed(self) -> None:
        with self.database.connect(write=True) as conn:
            if conn.execute("SELECT 1 FROM metadata WHERE key='seeded'").fetchone():
                return
            if conn.execute("SELECT 1 FROM products LIMIT 1").fetchone():
                raise ValueError("Seed requires an empty product catalog")
            products = [
                (
                    "p1",
                    "NB-001",
                    "Contour Notebook",
                    "Dot-grid pages and a durable, lay-flat cover.",
                    "desk",
                    1800,
                    12,
                ),
                (
                    "p2",
                    "LP-002",
                    "Arc Desk Lamp",
                    "Adjustable lamp with a warm, focused light.",
                    "home",
                    6400,
                    5,
                ),
                (
                    "p3",
                    "BT-003",
                    "Trail Bottle",
                    "Reusable steel bottle with a secure twist cap.",
                    "carry",
                    2800,
                    8,
                ),
                (
                    "p4",
                    "OR-004",
                    "Grid Organizer",
                    "Modular desktop compartments for small supplies.",
                    "desk",
                    3500,
                    6,
                ),
                (
                    "p5",
                    "BG-005",
                    "Canvas Carryall",
                    "Everyday canvas bag with a comfortable shoulder strap.",
                    "carry",
                    4800,
                    4,
                ),
                (
                    "p6",
                    "MG-006",
                    "Ceramic Mug",
                    "Stackable ceramic mug with a generous handle.",
                    "home",
                    2200,
                    10,
                ),
                (
                    "p7",
                    "PN-007",
                    "Precision Pen",
                    "Fine-point pen with a balanced metal barrel.",
                    "desk",
                    1200,
                    1,
                ),
                (
                    "p8",
                    "TM-008",
                    "Studio Timer",
                    "Compact timer with a clear, easy-to-read dial.",
                    "home",
                    4200,
                    0,
                ),
            ]
            conn.executemany("INSERT INTO products VALUES (?,?,?,?,?,?,?)", products)
            conn.execute("INSERT INTO metadata VALUES ('seeded','1')")
