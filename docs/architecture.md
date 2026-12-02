# Architecture

The production React frontend and FastAPI backend share a loopback origin. A typed API client validates unknown response JSON at runtime; Pydantic validates server contracts. An explicit application factory configures an owned, independently versioned SQLite database. There are no runtime dependencies on other Project 100 repositories.

```mermaid
flowchart LR
  UI[Catalog, cart and simulated checkout] --> Client[Typed client and retry attempt state]
  Client --> API[FastAPI and Pydantic]
  API --> Service[Revision checks and atomic checkout]
  Service --> DB[SQLite products, carts, orders and idempotency records]
```

## Relational records and exact totals

The backend separates models, schema/connection ownership, domain operations, HTTP routes and the loopback CLI. Categories/products define the catalog and current stock. Carts contain a revision and relational quantity records. Orders and order lines preserve immutable names, SKUs, quantities and integer-cent prices at checkout. A scoped idempotency record retains the request fingerprint and original response.

Every price is integer USD cents. A line is `quantity × unit_price_cents`, and the order total is the sum of authoritative server-calculated lines. Cart mutation accepts quantities and an expected revision, never supplied prices. Quantities are integers 0–99; zero removes a line. A changed cart increments its revision, while a valid same-quantity request is a no-op. Current stock is validated when adding/editing and again at checkout; carts do not reserve inventory.

## Atomic checkout and idempotency

A checkout request supplies an expected cart revision and an `Idempotency-Key` of 16–128 allowed letters, digits, underscores or hyphens. The key is scoped to that cart. Inside one `BEGIN IMMEDIATE` transaction, the service:

1. Looks up a prior key before checking current cart emptiness/revision.
2. Returns the exact original order for the same key/fingerprint, or 409 for conflicting reuse.
3. Validates the current revision, nonempty cart and available stock for a new attempt.
4. Calculates authoritative integer-cent totals, decrements stock and inserts immutable order lines.
5. Clears the cart, advances its revision and records the original response before committing.

Any failure rolls back stock, order, cart and retry-record changes together. Serialized write transactions prevent competing checkouts from overselling the last unit. New success returns 201; identical replay returns 200 with the same JSON order, including after cart clearing or process restart. A later request with the original key but a different expected revision is a conflict.

The frontend retains one attempt key and source revision across ambiguous network failure and dialog close/reopen. It retries that attempt instead of silently generating another purchase request. Order confirmation/history reads saved server state. The only persisted browser identifier is the nonsecret demo cart ID; it is not a security boundary or authentication token.

## Catalog semantics and HTTP contract

Catalog search/category/price filters combine before pagination. Minimum and maximum prices are inclusive integer cents. Default page size is six, allowed size is 1–48, and empty results report zero total pages. Name/price sorts have deterministic name/ID tie ordering.

| Method and route | Purpose |
| --- | --- |
| `GET /api/health` | Application/schema health |
| `GET /api/categories` | Three fixed categories |
| `GET /api/products` | Search/filter/sort/paginate catalog |
| `GET /api/products/{id}` | Product detail and current stock |
| `POST /api/carts` / `GET /api/carts/{id}` | Create/read persisted demo cart |
| `PUT /api/carts/{cart}/items/{product}` | Set/remove quantity with expected revision |
| `POST /api/carts/{cart}/checkout` | Atomic simulated checkout with scoped key |
| `GET /api/carts/{cart}/orders` | Saved order history |
| `GET /api/carts/{cart}/orders/{order}` | Cart-scoped immutable order details |

Generated `/openapi.json` is the precise contract; `/docs` renders a local reference without external scripts. Mutations require an exact allowed Origin and `X-Requested-With: Project100`, with JSON bodies. Host checks reject rebinding destinations; unrestricted CORS is not enabled.

Startup checks database ownership/version/schema and rejects unsafe symlink/hardlink/sidecar paths or foreign files before write-capable access. Parameterized SQL, explicit rollback, read snapshots and reliable connection closure protect operations. These safeguards assume a local single-operator environment, not a hostile filesystem owner.

## UI and limits

The interface presents product details, quantity controls, explicit confirmation, order history and labelled error/retry states. Runtime response validators check arithmetic and relationships before data reaches typed state. Product illustrations are local SVG assets. No real payment/address collection, external checkout, payment provider, shipping service, tax calculation or discount engine is included.

The app has a fixed synthetic catalog, no authentication and no public backend. An in-memory pending attempt survives dialog closure but is not a durable cross-device payment ledger. Same cart edits are guarded by revisions; idempotency is scoped to checkout. Cancellation and stock restoration remain the unimplemented independent exercise. Automated checks are not personal mastery, security certification or complete accessibility conformance.
