# Project 036 report — Mini E-Commerce Platform

Date: **2026-12-02**. Level 4 — Full-Stack Engineering. Product label: **Form & Field**.

## Delivery status

**Implemented — PASS for implementation, local verification and source publication with matching CI.** Personal learning remains pending. The project is not Completed.

| Release evidence | State |
| --- | --- |
| Public repository | [davidkairu1999/036-mini-e-commerce-platform](https://github.com/davidkairu1999/036-mini-e-commerce-platform) |
| Verified application commit | [`aad8db8d14326b85a1a64779a8009621191bda23`](https://github.com/davidkairu1999/036-mini-e-commerce-platform/commit/aad8db8d14326b85a1a64779a8009621191bda23) |
| Matching successful workflow | [Full-stack verification — run 46964674587](https://github.com/davidkairu1999/036-mini-e-commerce-platform/actions/runs/46964674587) |
| Portfolio/index integration | At this application-release checkpoint: pending; tracked separately in the consolidated batch report |
| Documentation review / walkthrough / independent change | Pending |

## Implementation and architecture

React/strict TypeScript provides a fictional product catalog, search/filter/pagination, details, persisted cart controls, checkout confirmation and order history. Runtime validation protects typed state. FastAPI/Pydantic and SQLite enforce quantities, revisions, stock and exact integer-cent totals.

One write transaction validates stock, calculates authoritative totals, decrements inventory, creates immutable order snapshots, clears the cart and records the scoped idempotent response. Identical retry returns that original order; conflicting reuse rejects it. The browser retains the same key/source revision across ambiguous failure and dialog close/reopen. Concurrent checkouts cannot oversell the final unit.

## Verification evidence

| Area | Actual result |
| --- | --- |
| Backend tests and coverage | 81 passed; 414/433 statements (95.61%), 100/106 branches (94.34%), combined 95.36% |
| Backend quality/audit/packaging | Ruff lint/format and `pip check` passed; all 52 pins audited with zero known vulnerabilities; no-isolation source/wheel builds passed |
| Clean installed-wheel verification | Passed from isolated site-packages through the actual CLI/HTTP server: revisioned cart, exact checkout, cached replay after clear/later edits, key conflict, immutable order/stock and process-restart persistence |
| Frontend tests and coverage | 47 passed across five files; statements 343/357 (96.07%), branches 254/288 (88.19%), functions 127/136 (93.38%), lines 154/156 (98.71%) |
| Frontend quality/build/audit | Reproducible npm install, lint, strict TypeScript and production build passed; npm audit reported zero known vulnerabilities |
| Actual browser workflows | Eight passed in 8.2 seconds: catalog/cart persistence, real committed-response loss and exact retry, order history, concurrent last-unit stock and revision/key conflicts, network recovery |
| Responsive/accessibility/screenshots | 375/768/1440 widths passed axe with zero violations, keyboard/focus, no document overflow/page errors; all three actual screenshots visually reviewed |
| Published source and matching CI | Passed at the verified application commit; all 59 remote file blobs matched, clean synchronized tree; successful logs confirm 81 backend / 47 frontend / eight browser tests and audits/package checks |

No unexecuted check is claimed as passing. See [verification](verification.md) for evidence and [demonstration](demo.md) for reproducible fixture expectations.

## Decisions and limitations

[README](../README.md) covers setup; [architecture](architecture.md) records transactions, snapshots, exact units and retry semantics; [learning guide](learning-guide.md) provides source-reading order, debugging exercises and interview prompts.

- Server-owned integer cents determine every price and total; client prices are not accepted.
- Carts persist but do not reserve inventory. Checkout validates stock inside the atomic write.
- Idempotency is cart-scoped and checked before current cart emptiness/revision on replay.
- Order lines preserve immutable SKU/name/price/quantity snapshots.
- Fictional local use only, with no authentication, real payments/addresses, public backend or shipping integration.
- Cancellation remains unimplemented; automated checks do not establish personal mastery, security certification or full accessibility conformance.

## Pending learning and résumé evidence

The independent challenge is **simulated cancellation with transactional stock restoration and repeat-safe status transitions**. It remains unimplemented. Personal documentation review, walkthrough and independent change remain pending.

Résumé evidence, supported by verified implementation and publication: **Built and published a React/TypeScript and FastAPI storefront with exact USD totals, revisioned SQLite carts, atomic stock checkout and replay-safe order creation; verified with 81 backend, 47 frontend and eight real browser tests, including a lost-response retry, concurrent last-unit checkout and successful CI.**

Do not infer independently completed learning from the delivered implementation. The [release checkpoint](release.md) records the immutable application revision; the final documentation-checkpoint SHA and subsequent shared integration evidence belong in the consolidated batch report after their own verification.
