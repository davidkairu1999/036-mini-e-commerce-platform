# Form & Field — Mini E-Commerce Platform

Project 036 of Project 100, Level 4 — Full-Stack Engineering. A React/TypeScript and FastAPI fictional storefront with a server-persisted cart, exact USD totals, stock validation and transactional simulated checkout backed by SQLite.

**Implemented — local verification and source release PASS.** The published application passed 81 backend tests, 47 frontend tests and eight real full-stack browser tests in matching CI. See the [verified release checkpoint](docs/release.md). Personal documentation review, walkthrough and independent practice remain pending.

## Install and run

Use Python 3.12 and Node 24.22.3 (`.nvmrc`). Dependencies remain in project-local environments.

```sh
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
backend/.venv/bin/python -m pip install --no-build-isolation -e backend
cd frontend
npm ci
npm run build
cd ..
backend/.venv/bin/python -m commerce --db .data/commerce.sqlite --frontend frontend/dist --port 8036 --seed
```

Open `http://127.0.0.1:8036`. The production frontend and API share that loopback origin. The seed creates eight fictional products across three categories once; restarting the same database preserves carts, orders and stock changes. For frontend development, keep the backend running and use `npm run dev` inside `frontend`; Vite listens on loopback port 5036 and proxies `/api`.

## Features and checkout semantics

- Search products, filter categories and inclusive price bounds, sort and paginate.
- Inspect product details, add items and edit/remove quantities in a persisted cart.
- Review authoritative exact totals and perform a clearly simulated checkout.
- Inspect immutable order confirmation/history after reload.
- Recover from an ambiguous checkout response using the same scoped idempotency key and request revision.

USD prices and totals are integer **cents**. The backend calculates line totals and order totals from its catalog; client prices are never accepted. Checkout validates stock again, then atomically decrements inventory, creates an immutable price/name snapshot, clears the cart and records the retry response. Identical retries return the original order; conflicting reuse returns 409. Competing transactions cannot buy the same last unit.

Cart revisions detect stale edits. Browser storage contains only the nonsecret demo cart ID; it is not authentication. The app has no accounts or public backend and must remain local. There are no payment details, actual addresses, real purchases, payment providers or shipping services.

Simulated order cancellation with transactional stock restoration is deliberately unimplemented and reserved for independent practice.

## Verify

```sh
cd backend
.venv/bin/ruff check --config pyproject.toml . ../scripts
.venv/bin/ruff format --config pyproject.toml --check . ../scripts
.venv/bin/pytest --cov=commerce --cov-branch --cov-report=term-missing --cov-report=json
.venv/bin/python -m pip check
.venv/bin/pip-audit --disable-pip --no-deps -r requirements-dev.txt
.venv/bin/python -m build --no-isolation
cd ..
backend/.venv/bin/python scripts/verify_wheel.py
cd frontend
npm ci
npm run lint
npm run typecheck
npm test
npm run build
PLAYWRIGHT_BROWSERS_PATH=../.qa/browsers npx playwright install chromium
npm run test:e2e
npm audit
```

Playwright owns an isolated real backend and SQLite database at port 8036; leave that port free. Pristine catalog screenshots precede order/stock mutations. CI installs Chromium's required system dependencies. Installed-wheel verification uses a fresh environment and actual HTTP.

See [architecture](docs/architecture.md), [verification](docs/verification.md), [demonstration](docs/demo.md), [learning guide](docs/learning-guide.md) and [project report](docs/project-report.md). Local generated API references are `/docs` and `/openapi.json`.
