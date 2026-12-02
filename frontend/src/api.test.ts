import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, cartSchema, catalogSchema, filterParams, messageFor, orderSchema } from './api';
import type { Filters } from './api';
import fixture from './test-fixtures.json';
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const filters: Filters = { q: 'Notebook', category_id: 'desk', min_price_cents: 0, max_price_cents: 1800, page: 1, page_size: 6, sort: 'price_desc' };
afterEach(() => vi.unstubAllGlobals());
describe('commerce client requests', () => {
  it('sends all exact inclusive filter parameters and cancellation signals', async () => {
    const fetch = vi.fn().mockResolvedValue(response(fixture.catalog)); vi.stubGlobal('fetch', fetch); const signal = new AbortController().signal;
    await api.products(filters, signal); expect(fetch.mock.calls[0][0]).toBe('/api/products?page=1&page_size=6&sort=price_desc&q=Notebook&category_id=desk&min_price_cents=0&max_price_cents=1800'); expect(fetch.mock.calls[0][1].signal).toBe(signal);
    expect(filterParams({ ...filters, q: '', category_id: '', min_price_cents: undefined, max_price_cents: undefined }).toString()).toBe('page=1&page_size=6&sort=price_desc');
  });
  it('loads categories and validates product identity on details', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(fixture.categories)).mockResolvedValueOnce(response(fixture.product)).mockResolvedValueOnce(response(fixture.product)); vi.stubGlobal('fetch', fetch);
    expect(await api.categories()).toHaveLength(3); expect((await api.product('p1')).sku).toBe('NB-001'); await expect(api.product('p2')).rejects.toThrow('unexpected data');
  });
  it('creates and updates a cart with quantity and revision only', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(fixture.emptyCart)).mockResolvedValueOnce(response(fixture.cart)); vi.stubGlobal('fetch', fetch);
    const cart = await api.createCart(); await api.updateQuantity(cart, 'p1', 2);
    expect(fetch.mock.calls[0][1].body).toBe('{}'); expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ quantity: 2, expected_revision: 0 });
    expect(fetch.mock.calls[1][1].headers['X-Requested-With']).toBe('Project100'); expect(fetch.mock.calls[1][1].method).toBe('PUT');
  });
  it('reuses exactly the supplied idempotency key and source revision on a replay', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(fixture.order, 201)).mockResolvedValueOnce(response(fixture.order)); vi.stubGlobal('fetch', fetch);
    const first = await api.checkout(fixture.cart.id, fixture.cart.revision, 'stable-checkout-key'); const replay = await api.checkout(fixture.cart.id, fixture.cart.revision, 'stable-checkout-key');
    expect(replay).toEqual(first); expect(fetch.mock.calls[0][1]).toEqual(fetch.mock.calls[1][1]);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ expected_revision: fixture.cart.revision }); expect(fetch.mock.calls[0][1].headers['Idempotency-Key']).toBe('stable-checkout-key');
  });
  it('rejects order responses from a different cart or source revision', async () => {
    const fetch = vi.fn().mockImplementation(async () => response(fixture.order)); vi.stubGlobal('fetch', fetch);
    await expect(api.checkout('other-cart', fixture.cart.revision, 'stable-checkout-key')).rejects.toThrow('unexpected data');
    await expect(api.checkout(fixture.cart.id, fixture.cart.revision + 1, 'stable-checkout-key')).rejects.toThrow('unexpected data');
  });
  it('loads the saved cart, history and immutable detail by their IDs', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(fixture.cart)).mockResolvedValueOnce(response([fixture.order])).mockResolvedValueOnce(response(fixture.order)); vi.stubGlobal('fetch', fetch);
    expect((await api.cart(fixture.cart.id)).total_cents).toBe(6400); expect(await api.orders(fixture.cart.id)).toHaveLength(1); expect((await api.order(fixture.cart.id, fixture.order.id)).lines).toHaveLength(2);
  });
  it('keeps HTTP status for stale-cart recovery and gives readable validation errors', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ detail: 'Cart revision changed.' }, 409)).mockResolvedValueOnce(response({ detail: [{}] }, 422)).mockResolvedValueOnce(new Response('offline', { status: 503 })); vi.stubGlobal('fetch', fetch);
    await expect(api.categories()).rejects.toMatchObject({ status: 409, message: 'Cart revision changed.' });
    await expect(api.categories()).rejects.toThrow('Check the quantities'); await expect(api.categories()).rejects.toThrow('(503)');
    expect(new ApiError('missing', 404).status).toBe(404); expect(messageFor(null)).toContain('Unable to reach'); expect(messageFor(new Error('Offline'))).toBe('Offline');
  });
});
describe('runtime commerce invariants', () => {
  it('accepts actual fixture carts, pagination and immutable order totals', () => {
    expect(cartSchema.parse(fixture.cart).total_cents).toBe(6400); expect(orderSchema.parse(fixture.order).total_cents).toBe(6400); expect(catalogSchema.parse(fixture.catalog).total_pages).toBe(2);
  });
  it('rejects cart line multiplication, aggregate drift, duplicate products and fractional quantities', () => {
    const mutations = [
      (cart: typeof fixture.cart) => { cart.items[0].line_total_cents++; },
      (cart: typeof fixture.cart) => { cart.total_cents++; },
      (cart: typeof fixture.cart) => { cart.item_count++; },
      (cart: typeof fixture.cart) => { cart.items[1].product_id = cart.items[0].product_id; },
      (cart: typeof fixture.cart) => { cart.items[0].quantity = 1.5; },
    ];
    for (const mutate of mutations) { const invalid = structuredClone(fixture.cart); mutate(invalid); expect(cartSchema.safeParse(invalid).success).toBe(false); }
  });
  it('rejects tampered order snapshots and invalid catalog page counts', () => {
    expect(orderSchema.safeParse({ ...fixture.order, total_cents: 1 }).success).toBe(false);
    const invalid = structuredClone(fixture.order); invalid.lines[0].quantity = 1; expect(orderSchema.safeParse(invalid).success).toBe(false);
    expect(catalogSchema.safeParse({ ...fixture.catalog, total_pages: 3 }).success).toBe(false);
  });
  it('allows an externally depleted cart to load and a nonempty zero-price order', () => {
    const cart = structuredClone(fixture.cart); cart.items.forEach(line => { line.stock = 0; line.unit_price_cents = 0; line.line_total_cents = 0; }); cart.total_cents = 0;
    expect(cartSchema.safeParse(cart).success).toBe(true);
    const order = structuredClone(fixture.order); order.lines.forEach(line => { line.unit_price_cents = 0; line.line_total_cents = 0; }); order.total_cents = 0;
    expect(orderSchema.safeParse(order).success).toBe(true);
  });
});
