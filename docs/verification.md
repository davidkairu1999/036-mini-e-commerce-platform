# Verification record

Date: **2026-12-02**. **Implemented — local verification and source release PASS.** The published application commit has a matching successful CI run. Products, inventory and orders are fictional, and tests use isolated local databases. No payment details or actual purchases are involved.

| Check | Actual result |
| --- | --- |
| pytest | 81 tests passed |
| Backend statement coverage | 414/433 statements, 95.61% |
| Backend branch coverage | 100/106 branches, 94.34% |
| Combined backend coverage | 95.36% |
| Backend lint/format/consistency/audit | Ruff lint/format passed for 14 files; `pip check` passed; all 52 pinned packages audited with zero known vulnerabilities |
| Source/wheel builds | Passed with `python -m build --no-isolation` |
| Clean installed-wheel verification | Passed: revisioned cart, authoritative checkout, cached replay after clearing/later edits, conflicting key, immutable order/stock and process-restart persistence |
| Frontend tests | 47 Vitest tests passed across five files |
| Frontend coverage | Statements 343/357 (96.07%); branches 254/288 (88.19%); functions 127/136 (93.38%); lines 154/156 (98.71%) |
| Frontend install/lint/typecheck/build/audit | `npm ci` installed 207 packages and audited 208; ESLint, strict TypeScript, production build and npm audit passed with zero known vulnerabilities |
| Actual full-stack browser workflows | Eight Playwright tests passed in 8.2 seconds against the production build and real API/database |
| Three-width keyboard/axe/overflow checks | Passed at 375, 768 and 1440 pixels; zero axe violations, no document overflow or page errors, keyboard skip link/dialog focus/Escape verified |
| Actual screenshots and visual review | All three actual captures reviewed; readable forms/cards/navigation with no clipping or overlap |

The [README](../README.md#verify) provides reproducible commands. Backend checks used Python 3.12.14. Coverage includes the `commerce` package and its CLI, whose 19 statements and six branches were not executed by the unit suite. App/database/models/service modules reached 100% in the measured scope. Separate installed-wheel subprocess checks do not change those unit-coverage counts. Raw local reports are `backend/coverage.json` and `.qa/backend-audit.json`; CI writes its audit to `backend/audit.json` for artifact upload.

Fresh installed-wheel verification imported `commerce` from an isolated environment's `site-packages` outside the source tree and exercised its actual CLI/HTTP server. It verified revisioned carts, the authoritative 6,400-cent checkout, identical cached replay after clearing and later cart edits, conflicting key reuse, immutable order/stock behavior and persistence after a process restart. Owned server and temporary resources were cleaned.

Independent implementation review examined checkout service transactions, schema, frontend attempt state and regression tests. Cache lookup precedes current cart revision/emptiness checks. Stock validation/decrement, line snapshots, cart clearing and response recording share one write transaction. Server product prices determine totals; matching keys return stored JSON, while conflicting fingerprints reject reuse. The frontend retains retry identity and an original cart snapshot across ambiguous failure and dialog close/reopen. This review is not a security certification.

Frontend coverage uses V8 instrumentation. Unit tests exercise exact cents, runtime response validation, cart/checkout controls, zero-priced nonempty checkout and retry identity across dialog reopen. These controlled unit responses are distinct from the real HTTP/database browser suite. The final production assets were unchanged between the browser pass and final frontend checks.

## Browser evidence

Playwright owns a disposable SQLite database and serves the production frontend through the actual FastAPI backend at loopback port 8036. Pristine catalog screenshots run before inventory/order mutations. The eight passing cases cover pristine layouts at three widths, inclusive price/search/category filters and pagination/details, cart quantity validation/no-op/removal/reload, checkout response-loss recovery and receipt/history, concurrent last-unit contention with revision/key conflicts, and failed catalog request recovery. Successful workflows use real HTTP/database operations; deliberate response aborts exercise failure handling.

In the lost-response test, Playwright allowed the backend to commit a 6,400-cent order before aborting delivery. The next attempt reused the exact key and body and returned the original JSON with status 200; only one order and one stock decrement existed. Two actual concurrent checkouts for the last Precision Pen produced one 201 and one 409, leaving the losing cart intact. Cached replay still succeeded after later cart edits.

The [actual screenshots](demo.md#screenshots) show pristine fixtures before stock-changing tests. Browser-owned processes shut down and no owned temporary database directories remained after the final run.

## Evidence boundaries

Coverage measures executed code, not correctness. Dependency audits concern known advisories at run time. Automated accessibility checks cover configured cases and do not establish complete conformance. There is no public backend, real purchase, payment integration or security certification.

| Release evidence | State |
| --- | --- |
| Public repository and ownership | [davidkairu1999/036-mini-e-commerce-platform](https://github.com/davidkairu1999/036-mini-e-commerce-platform), verified public owner and `main` |
| Verified application commit | [`aad8db8d14326b85a1a64779a8009621191bda23`](https://github.com/davidkairu1999/036-mini-e-commerce-platform/commit/aad8db8d14326b85a1a64779a8009621191bda23); all 59 remote file blobs matched local source/screenshots, with a clean synchronized tree |
| Matching successful CI | [Full-stack verification — run 46964674587](https://github.com/davidkairu1999/036-mini-e-commerce-platform/actions/runs/46964674587) |
| Portfolio/index integration | At this application-release checkpoint: pending; tracked separately in the consolidated batch report |

The matching CI logs confirm 81 pytest tests in 3.00 seconds, 47 Vitest tests and eight Playwright tests in 11.3 seconds, clean dependency audits, package builds and installed-wheel verification including restart persistence. The 8.2-second browser timing above describes the separate local run. CI checked 15 Python files, including the root safeguard script; the local backend check covered 14 files. See [release evidence](release.md) for the distinction between the verified application revision and this subsequent documentation checkpoint.

Personal review, walkthrough and independent cancellation remain pending.
