import { z } from 'zod';
const count = z.number().int().safe().nonnegative();
const cents = count.max(999_999_999);
const id = z.string().min(1);
const timestamp = z.iso.datetime({ offset: true });
const sum = <T,>(rows: T[], value: (row: T) => number) => rows.reduce((total, row) => total + value(row), 0);
const unique = (ids: string[]) => new Set(ids).size === ids.length;
export const categorySchema = z.object({ id, name: z.string().min(1) });
export const productSchema = z.object({ id, sku: z.string().min(1), name: z.string().min(1), description: z.string(), category_id: id, category_name: z.string().min(1), price_cents: cents, stock: count.max(10000) });
export const catalogSchema = z.object({ items: z.array(productSchema), total: count, page: count.min(1), page_size: count.min(1).max(48), total_pages: count }).refine(catalog => unique(catalog.items.map(product => product.id)) && catalog.items.length <= catalog.page_size && catalog.items.length <= catalog.total && catalog.total_pages === Math.ceil(catalog.total / catalog.page_size), 'Catalog pagination must agree with its items.');
const cartLineSchema = z.object({ product_id: id, sku: z.string(), name: z.string(), category_id: id, category_name: z.string(), unit_price_cents: cents, quantity: count.min(1).max(99), line_total_cents: count, stock: count.max(10000) }).refine(line => line.line_total_cents === line.unit_price_cents * line.quantity, 'Line totals must equal quantity × price.');
export const cartSchema = z.object({ id, revision: count, currency: z.literal('USD'), created_at: timestamp, updated_at: timestamp, items: z.array(cartLineSchema).max(50), line_count: count.max(50), item_count: count, total_cents: count }).refine(cart => unique(cart.items.map(line => line.product_id)) && cart.line_count === cart.items.length && cart.item_count === sum(cart.items, line => line.quantity) && cart.total_cents === sum(cart.items, line => line.line_total_cents), 'Cart totals must match its lines.');
const orderLineSchema = z.object({ id, product_id: id, sku: z.string(), name: z.string(), unit_price_cents: cents, quantity: count.min(1).max(99), line_total_cents: count }).refine(line => line.line_total_cents === line.unit_price_cents * line.quantity, 'Order line total must match its snapshot.');
export const orderSchema = z.object({ id, cart_id: id, source_cart_revision: count, status: z.literal('confirmed'), currency: z.literal('USD'), total_cents: count, created_at: timestamp, lines: z.array(orderLineSchema).min(1).max(50) }).refine(order => unique(order.lines.map(line => line.id)) && unique(order.lines.map(line => line.product_id)) && order.total_cents === sum(order.lines, line => line.line_total_cents), 'Order total must match its immutable lines.');
export type Category = z.infer<typeof categorySchema>;
export type Product = z.infer<typeof productSchema>;
export type Catalog = z.infer<typeof catalogSchema>;
export type Cart = z.infer<typeof cartSchema>;
export type Order = z.infer<typeof orderSchema>;
export type Filters = { q: string; category_id: string; min_price_cents?: number; max_price_cents?: number; page: number; page_size: number; sort: 'name' | 'price_asc' | 'price_desc' };
export class ApiError extends Error { constructor(message: string, public status: number) { super(message); this.name = 'ApiError'; } }
async function request<T>(path: string, schema: z.ZodType<T>, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, { ...options, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'Project100', ...options.headers } });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const detail = typeof body === 'object' && body !== null && 'detail' in body ? body.detail : null;
    throw new ApiError(typeof detail === 'string' ? detail : Array.isArray(detail) ? 'Check the quantities and filters, then try again.' : `The server could not complete this request (${response.status}). Please retry.`, response.status);
  }
  const data: unknown = await response.json(); const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error('The server returned unexpected data. Please retry.');
  return parsed.data;
}
export function filterParams(filters: Filters) {
  const params = new URLSearchParams({ page: String(filters.page), page_size: String(filters.page_size), sort: filters.sort });
  if (filters.q) params.set('q', filters.q); if (filters.category_id) params.set('category_id', filters.category_id);
  if (filters.min_price_cents !== undefined) params.set('min_price_cents', String(filters.min_price_cents));
  if (filters.max_price_cents !== undefined) params.set('max_price_cents', String(filters.max_price_cents));
  return params;
}
const encoded = encodeURIComponent;
export const api = {
  categories: (signal?: AbortSignal) => request('/categories', z.array(categorySchema), { signal }),
  products: (filters: Filters, signal?: AbortSignal) => request(`/products?${filterParams(filters)}`, catalogSchema, { signal }),
  product: (productId: string, signal?: AbortSignal) => request(`/products/${encoded(productId)}`, productSchema.refine(product => product.id === productId, 'Product identifier must match the request.'), { signal }),
  createCart: () => request('/carts', cartSchema, { method: 'POST', body: '{}' }),
  cart: (cartId: string, signal?: AbortSignal) => request(`/carts/${encoded(cartId)}`, cartSchema.refine(cart => cart.id === cartId, 'Cart identifier must match the request.'), { signal }),
  updateQuantity: (cart: Cart, productId: string, quantity: number) => request(`/carts/${encoded(cart.id)}/items/${encoded(productId)}`, cartSchema.refine(result => result.id === cart.id, 'Updated cart must match the request.'), { method: 'PUT', body: JSON.stringify({ quantity, expected_revision: cart.revision }) }),
  checkout: (cartId: string, revision: number, key: string) => request(`/carts/${encoded(cartId)}/checkout`, orderSchema.refine(order => order.cart_id === cartId && order.source_cart_revision === revision, 'Order must match the checkout attempt.'), { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify({ expected_revision: revision }) }),
  orders: (cartId: string, signal?: AbortSignal) => request(`/carts/${encoded(cartId)}/orders`, z.array(orderSchema).refine(orders => orders.every(order => order.cart_id === cartId), 'Orders must belong to the requested cart.'), { signal }),
  order: (cartId: string, orderId: string, signal?: AbortSignal) => request(`/carts/${encoded(cartId)}/orders/${encoded(orderId)}`, orderSchema.refine(order => order.cart_id === cartId && order.id === orderId, 'Order identifiers must match the request.'), { signal }),
};
export const messageFor = (error: unknown) => error instanceof Error ? error.message : 'Unable to reach the server. Please retry.';
