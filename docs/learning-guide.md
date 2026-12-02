# Learning guide

Personal documentation review, walkthrough and independent practice remain pending. Passing implementation checks do not establish learner mastery or a Completed milestone.

## Read in order

1. `backend/src/commerce/models.py`: integer prices/quantities, revisions and key validation.
2. `backend/src/commerce/db.py`: catalog/cart/order relationships and transaction lifecycle.
3. `backend/src/commerce/service.py`: catalog filters, authoritative totals, stock checks and idempotent checkout.
4. `backend/src/commerce/app.py`: route contracts, request boundaries and response status codes.
5. `frontend/src/api.ts` and cart/checkout components: runtime validation, persistent cart identity and ambiguous-attempt state.
6. Backend tests and `frontend/e2e/commerce.spec.ts`: distinguish arithmetic/rollback/contention tests from a real browser losing a committed response.

## Predict and debug

- Calculate two $18 notebooks plus a $28 bottle in integer cents; compare the authoritative $64 order.
- Add an item to two carts when only one unit remains. Explain why adding is allowed and only one checkout can succeed.
- Lose the first successful checkout response. Predict cart contents, stock and the outcome of replaying the same key/body.
- Reuse that key with a different cart revision. Explain why it conflicts instead of creating another order.
- Change a product price after an order exists. Explain which current cart/catalog values may change and which order snapshot must remain unchanged.
- Force failure after inventory decrement. Trace rollback of stock, order lines, cart clearing and idempotency state.
- Apply an exact min/max price boundary and inspect pagination totals before/after filtering.
- Close and reopen the pending checkout dialog after an ambiguous failure. Explain the identity retained by the retry.

## Interview prompts

- Why are client-supplied totals untrusted even in a strongly typed frontend?
- How does a cart revision differ from an idempotency key?
- Why must cached replay precede the empty-cart check?
- Which race can remain if stock is read outside the write transaction?
- What does a server-committed but browser-aborted response prove that a mocked success cannot?
- Why do order lines need immutable price/name snapshots?

## Reserved independent challenge — unimplemented

Implement **simulated order cancellation with transactional stock restoration and repeat-safe status transitions**. Define allowed transitions and how duplicate cancellation requests behave. Restore each item exactly once, persist status and any required event history atomically, add API/frontend controls and test retries, concurrent calls, invalid transitions and failure rollback. Keep all checkout and cancellation behavior fictional, without payment-provider or shipping connections.

Cancellation is deliberately absent from the delivered implementation. Do not mark this exercise or the personal learning flags complete until the learner independently implements and explains it.
