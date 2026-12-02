# Local demonstration

Form & Field uses a real local FastAPI API and SQLite database for a fictional storefront. Checkout is simulated. No payment details, actual addresses, real purchases or shipping services are involved.

## Start and inspect

Follow the [README installation](../README.md#install-and-run), then run:

```sh
backend/.venv/bin/python -m commerce --db .data/commerce.sqlite --frontend frontend/dist --port 8036 --seed
```

Open `http://127.0.0.1:8036`. A fresh seed contains eight products across Desk essentials, Everyday carry and Home studio. The Precision Pen starts with one unit; the Studio Timer starts out of stock. The catalog defaults to six products per page. Prices and totals use integer USD cents.

## Reproducible walkthrough

1. Search and filter the catalog, use inclusive minimum/maximum prices, inspect details and change pages.
2. Add Contour Notebook, edit its quantity and reload. The server keeps the cart; browser storage retains only its nonsecret demo ID.
3. Add two notebooks at $18 each and one Trail Bottle at $28. Review the authoritative total of $64.00.
4. Confirm simulated checkout, inspect saved order lines and reload order history. The order is an immutable snapshot and the cart is cleared.
5. In the automated lost-response case, the backend commits but the browser sees a failure. Closing/reopening and retrying the same attempt retrieves the original order without a second inventory decrement.
6. Observe that another cart can hold an item's last unit without reserving it. Checkout rechecks stock, and only one competing checkout succeeds.
7. Keep all activity fictional. Simulated cancellation and stock restoration remain the independent unimplemented exercise.

These workflows passed against the real API/database in eight browser tests. See [verification](verification.md) for measured results. The published application and matching CI passed; the [release checkpoint](release.md) records the immutable source revision.

## Screenshots

The production frontend connected to the real backend was captured before inventory/order mutations. Each view shows the eight-product catalog, its first six cards, an empty cart and empty order history. All three images passed visual review, with readable forms, cards and navigation and no clipping or overlap.

| Viewport width | Actual full-page capture |
| --- | --- |
| 375 px | [Mobile, 375 × 2749](screenshots/commerce-375.png) |
| 768 px | [Tablet, 768 × 2618](screenshots/commerce-768.png) |
| 1440 px | [Desktop, 1440 × 2297](screenshots/commerce-1440.png) |

![Form & Field desktop storefront](screenshots/commerce-1440.png)

## Limits

There is no authentication, public backend, actual payment, address collection, shipping service, tax/discount engine or cancellation endpoint. The demo cart ID is not an authentication token, and this local educational application is not a production commerce system.
