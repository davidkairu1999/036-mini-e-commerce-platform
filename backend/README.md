# Fictional Commerce API

Python 3.12 and FastAPI serve an owned SQLite catalog, carts and simulated orders.
Prices are integer USD cents. No payment details, addresses or real purchases.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -e . -r requirements-dev.txt
.venv/bin/python -m commerce --db .data/commerce.sqlite3 --port 8036 --seed --frontend ../frontend/dist
```

Open http://127.0.0.1:8036. Generated local API reference: `/docs`; OpenAPI: `/openapi.json`.
Mutations require an allowed `Origin` and `X-Requested-With: Project100`.
Checkout also requires `Idempotency-Key`. A cart identifier is not authentication.
See the repository README/docs for setup, transaction semantics and verification.
