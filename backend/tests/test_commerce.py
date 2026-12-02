import sqlite3
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi.testclient import TestClient

from commerce import create_app
from commerce.models import CheckoutInput

from .conftest import HEADERS, ORIGIN

KEY = "checkout-test-key-0001"


def make_cart(client, app, items=None):
    app.state.commerce.seed()
    response = client.post("/api/carts", json={})
    assert response.status_code == 201
    cart = response.json()
    for product_id, quantity in items or []:
        response = client.put(
            f"/api/carts/{cart['id']}/items/{product_id}",
            json={"quantity": quantity, "expected_revision": cart["revision"]},
        )
        assert response.status_code == 200, response.text
        cart = response.json()
    return cart


def checkout(client, cart, key=KEY, revision=None):
    return client.post(
        f"/api/carts/{cart['id']}/checkout",
        json={"expected_revision": cart["revision"] if revision is None else revision},
        headers={"Idempotency-Key": key},
    )


def test_health_empty_catalog_and_documentation(client):
    assert client.get("/api/health").json() == {
        "status": "ok",
        "application": "project100-commerce",
        "schema_version": 1,
    }
    assert len(client.get("/api/categories").json()) == 3
    catalog = client.get("/api/products").json()
    assert catalog["items"] == [] and catalog["total"] == catalog["total_pages"] == 0
    assert (
        "/api/carts/{cart_id}/checkout" in client.get("/openapi.json").json()["paths"]
    )
    assert "OpenAPI JSON" in client.get("/docs").text


def test_catalog_search_filters_sort_and_pagination(client, app):
    app.state.commerce.seed()
    first = client.get("/api/products").json()
    assert first["total"] == 8 and first["total_pages"] == 2
    assert [p["id"] for p in first["items"]] == ["p2", "p5", "p6", "p1", "p4", "p7"]
    assert [p["id"] for p in client.get("/api/products?page=2").json()["items"]] == [
        "p8",
        "p3",
    ]
    assert client.get("/api/products?page=3").json()["items"] == []
    assert client.get("/api/products?q=bt-003").json()["items"][0]["id"] == "p3"
    assert client.get("/api/products?q=%25").json()["total"] == 0
    assert client.get("/api/products?category_id=desk").json()["total"] == 3
    assert (
        client.get("/api/products?min_price_cents=2800&max_price_cents=2800").json()[
            "items"
        ][0]["id"]
        == "p3"
    )
    assert client.get("/api/products?max_price_cents=3000").json()["total"] == 4
    assert client.get("/api/products?sort=price_asc").json()["items"][0]["id"] == "p7"
    assert client.get("/api/products?sort=price_desc").json()["items"][0]["id"] == "p2"
    with app.state.commerce.database.connect(write=True) as conn:
        conn.execute("UPDATE products SET price_cents=2200 WHERE id='p1'")
    tied = client.get(
        "/api/products?min_price_cents=2200&max_price_cents=2200&sort=price_desc"
    ).json()
    assert [p["id"] for p in tied["items"]] == ["p6", "p1"]
    assert client.get("/api/products/p8").json()["stock"] == 0


@pytest.mark.parametrize(
    "query",
    [
        "min_price_cents=1.0",
        "min_price_cents=-1",
        "max_price_cents=true",
        "max_price_cents=1000000000",
        "min_price_cents=3&max_price_cents=2",
        "page=0",
        "page_size=0",
        "page_size=49",
        "sort=unsupported",
        "q=" + "x" * 201,
    ],
)
def test_invalid_catalog_filters(client, query):
    assert client.get("/api/products?" + query).status_code == 422


def test_cart_quantities_revisions_and_exact_totals(client, app):
    cart = make_cart(client, app)
    assert (
        cart["revision"]
        == cart["line_count"]
        == cart["item_count"]
        == cart["total_cents"]
        == 0
    )
    base = f"/api/carts/{cart['id']}"
    cart = client.put(
        base + "/items/p1", json={"quantity": 2, "expected_revision": 0}
    ).json()
    assert cart["revision"] == 1 and cart["total_cents"] == 3600
    same = client.put(base + "/items/p1", json={"quantity": 2, "expected_revision": 1})
    assert same.json() == cart
    assert (
        client.put(
            base + "/items/p3", json={"quantity": 1, "expected_revision": 0}
        ).status_code
        == 409
    )
    cart = client.put(
        base + "/items/p3", json={"quantity": 1, "expected_revision": 1}
    ).json()
    assert (
        cart["revision"],
        cart["line_count"],
        cart["item_count"],
        cart["total_cents"],
    ) == (2, 2, 3, 6400)
    assert [line["product_id"] for line in cart["items"]] == ["p1", "p3"]
    cart = client.put(
        base + "/items/p1", json={"quantity": 0, "expected_revision": 2}
    ).json()
    assert cart["total_cents"] == 2800 and cart["revision"] == 3
    assert (
        client.put(
            base + "/items/p1", json={"quantity": 0, "expected_revision": 3}
        ).json()
        == cart
    )
    assert (
        client.put(
            base + "/items/p8", json={"quantity": 1, "expected_revision": 3}
        ).status_code
        == 409
    )
    assert client.get(base).json() == cart


@pytest.mark.parametrize(
    "field,value",
    [
        ("quantity", True),
        ("quantity", 1.0),
        ("quantity", "1"),
        ("quantity", -1),
        ("quantity", 100),
        ("expected_revision", True),
        ("expected_revision", 0.0),
        ("expected_revision", "0"),
        ("expected_revision", -1),
        ("price_cents", 1),
    ],
)
def test_strict_cart_contract_rejects_client_prices(client, app, field, value):
    cart = make_cart(client, app)
    body = {"quantity": 1, "expected_revision": 0, field: value}
    assert client.put(f"/api/carts/{cart['id']}/items/p1", json=body).status_code == 422
    assert client.get(f"/api/carts/{cart['id']}").json() == cart
    assert client.post("/api/carts", json={"total_cents": 1}).status_code == 422


def test_stock_checked_on_cart_mutation(client, app):
    cart = make_cart(client, app)
    assert (
        client.put(
            f"/api/carts/{cart['id']}/items/p7",
            json={"quantity": 2, "expected_revision": 0},
        ).status_code
        == 409
    )
    assert client.get(f"/api/carts/{cart['id']}").json()["items"] == []


def test_checkout_exact_replay_after_clear_edits_and_restart(client, app, db_path):
    cart = make_cart(client, app, [("p1", 2), ("p3", 1)])
    original = checkout(client, cart)
    assert original.status_code == 201 and original.json()["total_cents"] == 6400
    assert original.json()["source_cart_revision"] == 2
    empty = client.get(f"/api/carts/{cart['id']}").json()
    assert empty["revision"] == 3 and empty["items"] == []
    replay = checkout(client, cart)
    assert replay.status_code == 200 and replay.content == original.content
    edited = client.put(
        f"/api/carts/{cart['id']}/items/p6",
        json={"quantity": 1, "expected_revision": 3},
    ).json()
    replay = checkout(client, cart)
    assert replay.status_code == 200 and replay.content == original.content
    assert client.get(f"/api/carts/{cart['id']}").json() == edited
    assert checkout(client, edited).status_code == 409
    with TestClient(create_app(db_path), base_url=ORIGIN, headers=HEADERS) as reopened:
        replay = checkout(reopened, cart)
        assert replay.status_code == 200 and replay.content == original.content
        assert reopened.get(f"/api/carts/{cart['id']}").json() == edited
        assert reopened.get(f"/api/carts/{cart['id']}/orders").json() == [
            original.json()
        ]
    assert client.get("/api/products/p1").json()["stock"] == 10
    assert client.get("/api/products/p3").json()["stock"] == 7
    assert client.get("/api/products/p6").json()["stock"] == 10


def test_price_authority_zero_total_and_immutable_order_snapshot(client, app):
    cart = make_cart(client, app, [("p1", 2)])
    with app.state.commerce.database.connect(write=True) as conn:
        conn.execute("UPDATE products SET price_cents=0 WHERE id='p1'")
    response = checkout(client, cart)
    assert response.status_code == 201 and response.json()["total_cents"] == 0
    order = response.json()
    assert order["lines"][0]["quantity"] == 2
    with app.state.commerce.database.connect(write=True) as conn:
        conn.execute(
            "UPDATE products SET price_cents=99999,name='Renamed Synthetic Item' "
            "WHERE id='p1'"
        )
    assert client.get(f"/api/carts/{cart['id']}/orders/{order['id']}").json() == order
    assert checkout(client, cart).content == response.content


def test_nonzero_current_catalog_price_is_authoritative(client, app):
    cart = make_cart(client, app, [("p1", 2)])
    with app.state.commerce.database.connect(write=True) as conn:
        conn.execute("UPDATE products SET price_cents=17 WHERE id='p1'")
    assert checkout(client, cart).json()["total_cents"] == 34


def test_idempotency_is_scoped_to_cart_and_order_reads_are_scoped(client, app):
    first = make_cart(client, app, [("p1", 1)])
    second = make_cart(client, app, [("p1", 1)])
    one, two = checkout(client, first), checkout(client, second)
    assert one.status_code == two.status_code == 201
    assert one.json()["id"] != two.json()["id"]
    assert (
        client.get(f"/api/carts/{second['id']}/orders/{one.json()['id']}").status_code
        == 404
    )
    assert client.get("/api/products/p1").json()["stock"] == 10


@pytest.mark.parametrize(
    "key",
    [
        "short",
        "x" * 129,
        "contains spaces in key",
        "invalid/slash/key123",
        "invalid.key.punctuation",
    ],
)
def test_invalid_checkout_keys(client, app, key):
    cart = make_cart(client, app, [("p1", 1)])
    assert checkout(client, cart, key).status_code == 422
    assert client.get(f"/api/carts/{cart['id']}/orders").json() == []


def test_missing_duplicate_key_and_invalid_checkout_body(client, app):
    cart = make_cart(client, app, [("p1", 1)])
    path = f"/api/carts/{cart['id']}/checkout"
    assert client.post(path, json={"expected_revision": 1}).status_code == 422
    assert (
        client.post(
            path,
            json={"expected_revision": 1},
            headers=[("Idempotency-Key", KEY), ("Idempotency-Key", KEY)],
        ).status_code
        == 422
    )
    for body in [
        {"expected_revision": True},
        {"expected_revision": 1.0},
        {"expected_revision": "1"},
        {"expected_revision": 1, "total_cents": 1},
    ]:
        assert (
            client.post(path, json=body, headers={"Idempotency-Key": KEY}).status_code
            == 422
        )
    assert checkout(client, cart, revision=0).status_code == 409
    assert client.get(f"/api/carts/{cart['id']}").json() == cart


def test_empty_cart_checkout_and_stale_stock_preserve_cart(client, app):
    empty = make_cart(client, app)
    assert checkout(client, empty).status_code == 409
    first = make_cart(client, app, [("p7", 1)])
    second = make_cart(client, app, [("p7", 1)])
    assert checkout(client, first).status_code == 201
    assert checkout(client, second).status_code == 409
    stale = client.get(f"/api/carts/{second['id']}").json()
    assert stale["revision"] == second["revision"]
    assert stale["items"][0]["quantity"] == 1 and stale["items"][0]["stock"] == 0
    assert client.get(f"/api/carts/{second['id']}/orders").json() == []


def test_simultaneous_same_key_returns_one_created_one_exact_replay(client, app):
    cart = make_cart(client, app, [("p1", 1)])
    barrier = Barrier(2)

    def run(_):
        with TestClient(app, base_url=ORIGIN, headers=HEADERS) as connection:
            barrier.wait(timeout=5)
            return checkout(connection, cart)

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(executor.map(run, range(2)))
    assert sorted(r.status_code for r in responses) == [200, 201]
    assert responses[0].content == responses[1].content
    assert len(client.get(f"/api/carts/{cart['id']}/orders").json()) == 1
    assert client.get("/api/products/p1").json()["stock"] == 11


def test_competing_last_unit_carts_cannot_oversell(client, app):
    carts = [make_cart(client, app, [("p7", 1)]) for _ in range(2)]
    barrier = Barrier(2)

    def run(cart):
        with TestClient(app, base_url=ORIGIN, headers=HEADERS) as connection:
            barrier.wait(timeout=5)
            return checkout(connection, cart)

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(executor.map(run, carts))
    assert sorted(r.status_code for r in responses) == [201, 409]
    assert client.get("/api/products/p7").json()["stock"] == 0
    loser = carts[
        next(i for i, response in enumerate(responses) if response.status_code == 409)
    ]
    assert client.get(f"/api/carts/{loser['id']}").json()["item_count"] == 1
    with app.state.commerce.database.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM checkout_requests").fetchone()[0] == 1


def test_late_cache_failure_restores_stock_cart_orders_and_cache(client, app):
    cart = make_cart(client, app, [("p1", 2), ("p3", 1)])
    with app.state.commerce.database.connect(write=True) as conn:
        conn.execute(
            "CREATE TRIGGER fail_cache BEFORE INSERT ON checkout_requests "
            "BEGIN SELECT RAISE(ABORT,'injected late failure'); END"
        )
    with pytest.raises(sqlite3.IntegrityError):
        app.state.commerce.checkout(
            cart["id"], CheckoutInput(expected_revision=cart["revision"]), KEY
        )
    assert client.get(f"/api/carts/{cart['id']}").json() == cart
    assert client.get("/api/products/p1").json()["stock"] == 12
    assert client.get("/api/products/p3").json()["stock"] == 8
    with app.state.commerce.database.connect(write=True) as conn:
        for table in ["orders", "order_lines", "checkout_requests"]:
            assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0
        conn.execute("DROP TRIGGER fail_cache")
    assert checkout(client, cart).status_code == 201


def test_conditional_stock_update_guard_rolls_back(client, app):
    cart = make_cart(client, app, [("p1", 1)])
    with app.state.commerce.database.connect(write=True) as conn:
        conn.execute(
            "CREATE TRIGGER skip_stock BEFORE UPDATE OF stock ON products "
            "WHEN NEW.id='p1' BEGIN SELECT RAISE(IGNORE); END"
        )
    assert checkout(client, cart).status_code == 409
    assert client.get(f"/api/carts/{cart['id']}").json() == cart
    assert client.get(f"/api/carts/{cart['id']}/orders").json() == []


def test_cart_line_limit(client, app):
    app.state.commerce.seed()
    with app.state.commerce.database.connect(write=True) as conn:
        conn.executemany(
            "INSERT INTO products VALUES (?,?,?,?,?,?,?)",
            [
                (
                    f"extra-{i}",
                    f"EX-{i}",
                    f"Extra {i:02}",
                    "Fictional limit fixture",
                    "desk",
                    1,
                    1,
                )
                for i in range(51)
            ],
        )
    cart = client.post("/api/carts", json={}).json()
    for i in range(50):
        response = client.put(
            f"/api/carts/{cart['id']}/items/extra-{i}",
            json={"quantity": 1, "expected_revision": cart["revision"]},
        )
        assert response.status_code == 200
        cart = response.json()
    assert (
        client.put(
            f"/api/carts/{cart['id']}/items/extra-50",
            json={"quantity": 1, "expected_revision": 50},
        ).status_code
        == 409
    )
    assert cart["line_count"] == 50 and cart["total_cents"] == 50


def test_missing_resources_and_database_constraints(client, app):
    cart = make_cart(client, app, [("p1", 1)])
    for path in [
        "/api/products/missing",
        "/api/products?category_id=missing",
        "/api/carts/missing",
        "/api/carts/missing/orders",
        f"/api/carts/{cart['id']}/orders/missing",
    ]:
        assert client.get(path).status_code == 404
    assert (
        client.put(
            f"/api/carts/{cart['id']}/items/missing",
            json={"quantity": 1, "expected_revision": 1},
        ).status_code
        == 404
    )
    for statement in [
        "UPDATE products SET stock=-1 WHERE id='p1'",
        "UPDATE products SET price_cents=1.5 WHERE id='p1'",
        "UPDATE cart_items SET quantity=100",
    ]:
        with (
            pytest.raises(sqlite3.IntegrityError),
            app.state.commerce.database.connect(write=True) as conn,
        ):
            conn.execute(statement)
    assert client.get(f"/api/carts/{cart['id']}").json() == cart


def test_cache_cart_order_composite_foreign_key(client, app):
    first = make_cart(client, app, [("p1", 1)])
    second = make_cart(client, app)
    order = checkout(client, first).json()
    with (
        pytest.raises(sqlite3.IntegrityError),
        app.state.commerce.database.connect(write=True) as conn,
    ):
        conn.execute("DELETE FROM checkout_requests WHERE cart_id=?", (first["id"],))
        conn.execute(
            "INSERT INTO checkout_requests VALUES (?,?,?,?,?,?)",
            (second["id"], KEY, "a" * 64, order["id"], "{}", "synthetic"),
        )
    assert checkout(client, first).status_code == 200


def test_seed_idempotence_does_not_restore_sold_stock(client, app):
    cart = make_cart(client, app, [("p1", 1)])
    assert checkout(client, cart).status_code == 201
    app.state.commerce.seed()
    assert client.get("/api/products/p1").json()["stock"] == 11


def test_seed_rejects_existing_catalog_and_rolls_back_on_failure(client, app):
    with app.state.commerce.database.connect(write=True) as conn:
        conn.execute(
            "INSERT INTO products VALUES "
            "('custom','CUSTOM','Custom','Fictional','desk',1,1)"
        )
    with pytest.raises(ValueError, match="empty"):
        app.state.commerce.seed()
    assert client.get("/api/products").json()["total"] == 1


def test_seed_failure_is_atomic(client, app):
    with app.state.commerce.database.connect(write=True) as conn:
        conn.execute(
            "CREATE TRIGGER fail_product BEFORE INSERT ON products "
            "WHEN NEW.id='p2' BEGIN SELECT RAISE(ABORT,'injected failure'); END"
        )
    with pytest.raises(sqlite3.IntegrityError):
        app.state.commerce.seed()
    assert client.get("/api/products").json()["items"] == []
