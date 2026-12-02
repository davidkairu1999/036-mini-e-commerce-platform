"""Connection ownership, schema validation, and transactional SQLite access."""

import os
import sqlite3
import stat
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path

APPLICATION_ID = 0x50313036
SCHEMA_VERSION = 1
OWNER = "project100-commerce"
CATEGORIES = [
    ("desk", "Desk essentials"),
    ("carry", "Everyday carry"),
    ("home", "Home studio"),
]
SCHEMA = [
    "CREATE TABLE metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL)",
    "CREATE TABLE categories (id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE)",
    """CREATE TABLE products (id TEXT PRIMARY KEY,sku TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
        description TEXT NOT NULL CHECK(length(description)<=1000),
        category_id TEXT NOT NULL REFERENCES categories(id),
        price_cents INTEGER NOT NULL CHECK(typeof(price_cents)='integer'
            AND price_cents BETWEEN 0 AND 999999999),
        stock INTEGER NOT NULL CHECK(typeof(stock)='integer'
            AND stock BETWEEN 0 AND 10000))""",
    """CREATE TABLE carts (id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>=0),
        created_at TEXT NOT NULL,updated_at TEXT NOT NULL)""",
    """CREATE TABLE cart_items (cart_id TEXT NOT NULL REFERENCES carts(id),
        product_id TEXT NOT NULL REFERENCES products(id),
        quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer'
            AND quantity BETWEEN 1 AND 99),
        PRIMARY KEY(cart_id,product_id))""",
    """CREATE TABLE orders (id TEXT PRIMARY KEY,
        cart_id TEXT NOT NULL REFERENCES carts(id),
        source_cart_revision INTEGER NOT NULL CHECK(source_cart_revision>=0),
        status TEXT NOT NULL CHECK(status='confirmed'),
        currency TEXT NOT NULL CHECK(currency='USD'),
        total_cents INTEGER NOT NULL CHECK(typeof(total_cents)='integer'
            AND total_cents>=0),
        created_at TEXT NOT NULL,UNIQUE(cart_id,id))""",
    """CREATE TABLE order_lines (id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id),
        position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 49),
        product_id TEXT NOT NULL REFERENCES products(id),
        sku TEXT NOT NULL,name TEXT NOT NULL,
        unit_price_cents INTEGER NOT NULL CHECK(typeof(unit_price_cents)='integer'
            AND unit_price_cents BETWEEN 0 AND 999999999),
        quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer'
            AND quantity BETWEEN 1 AND 99),
        line_total_cents INTEGER NOT NULL CHECK(typeof(line_total_cents)='integer'
            AND line_total_cents=unit_price_cents*quantity),
        UNIQUE(order_id,position),UNIQUE(order_id,product_id))""",
    """CREATE TABLE checkout_requests (cart_id TEXT NOT NULL REFERENCES carts(id),
        idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 16 AND 128),
        request_fingerprint TEXT NOT NULL CHECK(length(request_fingerprint)=64),
        order_id TEXT NOT NULL UNIQUE,response_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY(cart_id,idempotency_key),
        FOREIGN KEY(cart_id,order_id) REFERENCES orders(cart_id,id))""",
]


class DatabaseError(ValueError):
    """An unsafe path, foreign database, or unsupported schema was rejected."""


def safe_path(path: Path) -> Path:
    path = path.absolute()
    if path.suffix not in {".db", ".sqlite", ".sqlite3"}:
        raise DatabaseError("Database path must end in .db, .sqlite, or .sqlite3")
    for part in [path, *path.parents]:
        if part.is_symlink():
            raise DatabaseError("Database path cannot contain symbolic links")
    if path.exists():
        info = path.stat()
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise DatabaseError("Database must be a regular file with one link")
    for ending in ["-wal", "-shm", "-journal"]:
        sidecar = path.with_name(path.name + ending)
        if sidecar.is_symlink() or (
            sidecar.exists() and (not sidecar.is_file() or sidecar.stat().st_nlink != 1)
        ):
            raise DatabaseError("Unsafe database sidecar rejected")
    return path


class Database:
    def __init__(self, path: Path):
        self.path = safe_path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if self.path.exists():
            self._validate_existing()
        else:
            for ending in ["-wal", "-shm", "-journal"]:
                if self.path.with_name(self.path.name + ending).exists():
                    raise DatabaseError("Orphaned database sidecar rejected")
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.close(fd)
            with self._connection() as conn:
                conn.execute("BEGIN IMMEDIATE")
                for statement in SCHEMA:
                    conn.execute(statement)
                conn.execute(f"PRAGMA application_id={APPLICATION_ID}")
                conn.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
                conn.execute("INSERT INTO metadata VALUES (?, ?)", ("owner", OWNER))
                conn.executemany("INSERT INTO categories VALUES (?,?)", CATEGORIES)
                conn.commit()
        info = self.path.stat()
        self.identity = (info.st_dev, info.st_ino)

    def _validate_existing(self) -> None:
        try:
            with closing(
                sqlite3.connect(self.path.as_uri() + "?mode=ro&immutable=1", uri=True)
            ) as conn:
                app_id = conn.execute("PRAGMA application_id").fetchone()[0]
                version = conn.execute("PRAGMA user_version").fetchone()[0]
                if app_id != APPLICATION_ID or version != SCHEMA_VERSION:
                    raise DatabaseError("Existing database is unrelated or unsupported")
                owner = conn.execute(
                    "SELECT value FROM metadata WHERE key=?", ("owner",)
                ).fetchone()
                if owner != (OWNER,):
                    raise DatabaseError("Database ownership marker does not match")
                expected = {
                    "metadata",
                    "categories",
                    "products",
                    "carts",
                    "cart_items",
                    "orders",
                    "order_lines",
                    "checkout_requests",
                }
                actual = {
                    row[0]
                    for row in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table'"
                    )
                }
                if actual != expected:
                    raise DatabaseError(
                        "Database schema does not match the application"
                    )
                required = {
                    "categories": "id,name",
                    "products": "id,sku,name,description,category_id,price_cents,stock",
                    "carts": "id,revision,created_at,updated_at",
                    "cart_items": "cart_id,product_id,quantity",
                    "orders": (
                        "id,cart_id,source_cart_revision,status,currency,"
                        "total_cents,created_at"
                    ),
                    "order_lines": (
                        "id,order_id,position,product_id,sku,name,"
                        "unit_price_cents,quantity,line_total_cents"
                    ),
                    "checkout_requests": (
                        "cart_id,idempotency_key,request_fingerprint,"
                        "order_id,response_json,created_at"
                    ),
                }
                for table, columns in required.items():
                    conn.execute(f"SELECT {columns} FROM {table} LIMIT 0")
        except sqlite3.DatabaseError as exc:
            raise DatabaseError("Existing file is not a valid owned database") from exc

    @contextmanager
    def _connection(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(
            self.path.as_uri() + "?mode=rw", uri=True, timeout=10, isolation_level=None
        )
        try:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys=ON")
            yield conn
        finally:
            conn.close()

    @contextmanager
    def connect(self, *, write: bool = False) -> Iterator[sqlite3.Connection]:
        safe_path(self.path)
        info = self.path.stat()
        if (info.st_dev, info.st_ino) != self.identity:
            raise DatabaseError("Database file was replaced; restart after inspection")
        with self._connection() as conn:
            conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            try:
                yield conn
                conn.commit()
            except BaseException:
                conn.rollback()
                raise
