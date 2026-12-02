"""Strict cart requests and authoritative integer-cent response contracts."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

Revision = Annotated[int, Field(strict=True, ge=0)]
Sort = Literal["name", "price_asc", "price_desc"]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Empty(Contract):
    pass


class Category(Contract):
    id: str
    name: str


class Product(Contract):
    id: str
    sku: str
    name: str
    description: str
    category_id: str
    category_name: str
    price_cents: int
    stock: int


class Catalog(Contract):
    items: list[Product]
    total: int
    page: int
    page_size: int
    total_pages: int


class CartUpdate(Contract):
    quantity: Annotated[int, Field(strict=True, ge=0, le=99)]
    expected_revision: Revision


class CheckoutInput(Contract):
    expected_revision: Revision


class CartLine(Contract):
    product_id: str
    sku: str
    name: str
    category_id: str
    category_name: str
    unit_price_cents: int
    quantity: int
    line_total_cents: int
    stock: int


class Cart(Contract):
    id: str
    revision: int
    currency: Literal["USD"]
    created_at: str
    updated_at: str
    items: list[CartLine]
    line_count: int
    item_count: int
    total_cents: int


class OrderLine(Contract):
    id: str
    product_id: str
    sku: str
    name: str
    unit_price_cents: int
    quantity: int
    line_total_cents: int


class Order(Contract):
    id: str
    cart_id: str
    source_cart_revision: int
    status: Literal["confirmed"]
    currency: Literal["USD"]
    total_cents: int
    created_at: str
    lines: list[OrderLine]


class Health(Contract):
    status: Literal["ok"]
    application: Literal["project100-commerce"]
    schema_version: Literal[1]
