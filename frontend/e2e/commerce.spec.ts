import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

type Product = { id: string; name: string; price_cents: number; stock: number };
type Catalog = { items: Product[]; total: number; page: number; page_size: number; total_pages: number };
type Cart = { id: string; revision: number; line_count: number; item_count: number; total_cents: number; items: Array<{ product_id: string; quantity: number; unit_price_cents: number; line_total_cents: number; stock: number }> };
type Order = { id: string; cart_id: string; source_cart_revision: number; total_cents: number; lines: Array<{ product_id: string; name: string; quantity: number; unit_price_cents: number; line_total_cents: number }> };
const mutationHeaders = { Origin: 'http://127.0.0.1:8036', 'X-Requested-With': 'Project100' };
const cartStorageKey = 'project036.demo-cart-id';

async function get<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(path);
  expect(response.ok()).toBe(true);
  return await response.json() as T;
}
async function cartId(page: Page): Promise<string> {
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), cartStorageKey)).not.toBeNull();
  return (await page.evaluate(key => localStorage.getItem(key), cartStorageKey))!;
}
async function openWorkspace(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Cart \d+ items?$/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: /^View details for / })).toHaveCount(6);
  return await cartId(page);
}
async function search(page: Page, value: string) {
  await page.getByLabel('Search products', { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
}
async function addProduct(page: Page, name: string) {
  await search(page, name);
  await page.getByRole('button', { name: `Add to cart: ${name}`, exact: true }).click();
}

// Catalog evidence is captured before checkout changes the isolated database stock.
for (const width of [375, 768, 1440]) {
  test(`pristine ${width}px keyboard, accessibility, overflow and catalog screenshot`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 1000 });
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const id = await openWorkspace(page);
    const catalog = await get<Catalog>(request, '/api/products?page_size=48');
    expect(catalog.total).toBe(8);
    expect(catalog.items.map(product => [product.id, product.price_cents, product.stock]).sort()).toEqual([
      ['p1', 1800, 12], ['p2', 6400, 5], ['p3', 2800, 8], ['p4', 3500, 6],
      ['p5', 4800, 4], ['p6', 2200, 10], ['p7', 1200, 1], ['p8', 4200, 0],
    ]);
    expect(await get<Cart>(request, `/api/carts/${id}`)).toMatchObject({ line_count: 0, item_count: 0, total_cents: 0 });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to collection', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: /^Cart \d+ items?$/ }).click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Close dialog', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(pageErrors).toEqual([]);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.scrollTo(0, 0));
    const folder = resolve('../docs/screenshots');
    await mkdir(folder, { recursive: true });
    await page.screenshot({ path: `${folder}/commerce-${width}.png`, fullPage: true, animations: 'disabled' });
  });
}

test('real catalog pagination, inclusive price/category/search filters and details agree', async ({ page, request }) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Next page', exact: true }).click();
  await expect(page.getByRole('button', { name: /^View details for / })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Add to cart: Studio Timer', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Previous page', exact: true }).click();
  await expect(page.getByRole('button', { name: /^View details for / })).toHaveCount(6);
  await page.getByLabel('Minimum price (USD)', { exact: true }).fill('18.00');
  await page.getByLabel('Maximum price (USD)', { exact: true }).fill('28.00');
  await page.getByLabel('Sort products', { exact: true }).selectOption('price_desc');
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.getByRole('button', { name: /^View details for / })).toHaveCount(3);
  const filtered = await get<Catalog>(request, '/api/products?min_price_cents=1800&max_price_cents=2800&sort=price_desc');
  expect(filtered.items.map(item => item.id)).toEqual(['p3', 'p6', 'p1']);
  expect(await page.getByRole('button', { name: /^View details for / }).evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')))).toEqual(filtered.items.map(product => `View details for ${product.name}`));
  await page.getByLabel('Category', { exact: true }).selectOption('desk');
  await search(page, 'notebook');
  await expect(page.getByRole('button', { name: /^View details for / })).toHaveCount(1);
  await page.getByRole('button', { name: 'View details for Contour Notebook', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('NB-001');
  await expect(dialog).toContainText('$18.00');
  await expect(dialog).toContainText('12 available');
  expect(await get<Product>(request, '/api/products/p1')).toMatchObject({ name: 'Contour Notebook', price_cents: 1800, stock: 12 });
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await search(page, 'no-fictional-product-matches');
  await expect(page.getByRole('button', { name: /^View details for / })).toHaveCount(0);
  expect(await get<Catalog>(request, '/api/products?q=no-fictional-product-matches')).toMatchObject({ items: [], total: 0, total_pages: 0 });
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.getByRole('button', { name: /^View details for / })).toHaveCount(6);
});

test('cart quantities validate stock, persist across reload and remove exactly', async ({ page, request }) => {
  const id = await openWorkspace(page);
  await addProduct(page, 'Contour Notebook');
  await page.getByRole('button', { name: /^Cart \d+ items?$/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity for Contour Notebook', { exact: true }).fill('99');
  await dialog.getByRole('button', { name: 'Update quantity for Contour Notebook', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('stock');
  expect(await get<Cart>(request, `/api/carts/${id}`)).toMatchObject({ item_count: 1, total_cents: 1800 });
  await dialog.getByLabel('Quantity for Contour Notebook', { exact: true }).fill('2');
  await dialog.getByRole('button', { name: 'Update quantity for Contour Notebook', exact: true }).click();
  await expect(dialog.locator('.cart-total')).toContainText('$36.00');
  const updated = await get<Cart>(request, `/api/carts/${id}`);
  expect(updated).toMatchObject({ line_count: 1, item_count: 2, total_cents: 3600 });
  const unchangedResponse = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(`/api/carts/${id}/items/p1`));
  await dialog.getByRole('button', { name: 'Update quantity for Contour Notebook', exact: true }).click();
  const unchanged = await unchangedResponse;
  expect(unchanged.status()).toBe(200);
  expect((await unchanged.json() as Cart).revision).toBe(updated.revision);
  await page.reload();
  expect(await cartId(page)).toBe(id);
  await page.getByRole('button', { name: /^Cart \d+ items?$/ }).click();
  await expect(dialog.getByLabel('Quantity for Contour Notebook', { exact: true })).toHaveValue('2');
  await expect(dialog.locator('.cart-total')).toContainText('$36.00');
  await dialog.getByRole('button', { name: 'Remove Contour Notebook', exact: true }).click();
  await expect(dialog).toContainText('Your cart is empty');
  expect(await get<Cart>(request, `/api/carts/${id}`)).toMatchObject({ items: [], line_count: 0, item_count: 0, total_cents: 0 });
});

test('committed response loss retries the same attempt once and persists order confirmation', async ({ page, request }) => {
  const id = await openWorkspace(page);
  await addProduct(page, 'Contour Notebook');
  await addProduct(page, 'Contour Notebook');
  await addProduct(page, 'Trail Bottle');
  await page.getByRole('button', { name: /^Cart \d+ items?$/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.cart-total')).toContainText('$64.00');
  const sourceCart = await get<Cart>(request, `/api/carts/${id}`);
  expect(sourceCart).toMatchObject({ line_count: 2, item_count: 3, total_cents: 6400 });
  await dialog.getByRole('button', { name: 'Review checkout', exact: true }).click();
  await expect(dialog.getByRole('table', { name: 'Checkout items', exact: true }).locator('tbody tr')).toHaveCount(2);
  const captured: { key?: string; body?: unknown; order?: Order; status?: number } = {};
  const checkoutPath = `**/api/carts/${id}/checkout`;
  await page.route(checkoutPath, async route => {
    captured.key = route.request().headers()['idempotency-key'];
    captured.body = route.request().postDataJSON();
    const committed = await route.fetch();
    captured.status = committed.status();
    captured.order = await committed.json() as Order;
    await route.abort('failed');
  });
  await dialog.getByRole('button', { name: 'Confirm simulated checkout', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(captured.status).toBe(201);
  expect(captured.key).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  expect(captured.body).toEqual({ expected_revision: sourceCart.revision });
  expect(captured.order).toMatchObject({ cart_id: id, source_cart_revision: sourceCart.revision, total_cents: 6400 });
  expect((await get<Order[]>(request, `/api/carts/${id}/orders`))).toEqual([captured.order]);
  expect((await get<Product>(request, '/api/products/p1')).stock).toBe(10);
  expect((await get<Product>(request, '/api/products/p3')).stock).toBe(7);
  await page.unroute(checkoutPath);
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.getByRole('button', { name: /^Cart \d+ items?$/ }).click();
  await expect(dialog.getByLabel('Quantity for Contour Notebook', { exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Resume checkout', exact: true }).click();
  const replayResponse = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith(`/api/carts/${id}/checkout`));
  await dialog.getByRole('button', { name: 'Retry checkout', exact: true }).click();
  const replay = await replayResponse;
  expect(replay.status()).toBe(200);
  expect(replay.request().headers()['idempotency-key']).toBe(captured.key);
  expect(replay.request().postDataJSON()).toEqual(captured.body);
  expect(await replay.json()).toEqual(captured.order);
  await expect(dialog.getByRole('table', { name: 'Confirmed order items', exact: true })).toContainText('Contour Notebook');
  await expect(dialog.locator('.cart-total')).toContainText('$64.00');
  expect(captured.order!.lines.map(line => [line.product_id, line.unit_price_cents, line.quantity, line.line_total_cents])).toEqual([['p1', 1800, 2, 3600], ['p3', 2800, 1, 2800]]);
  expect(await get<Cart>(request, `/api/carts/${id}`)).toMatchObject({ items: [], total_cents: 0, revision: sourceCart.revision + 1 });
  expect((await get<Product>(request, '/api/products/p1')).stock).toBe(10);
  expect((await get<Product>(request, '/api/products/p3')).stock).toBe(7);
  await dialog.getByRole('button', { name: 'Continue browsing', exact: true }).click();
  await page.reload();
  expect(await cartId(page)).toBe(id);
  await page.getByRole('button', { name: `View order ${captured.order!.id}`, exact: true }).click();
  await expect(dialog.getByRole('table', { name: 'Confirmed order items', exact: true }).locator('tbody tr')).toHaveCount(2);
  await expect(dialog.locator('.cart-total')).toContainText('$64.00');
  expect(await get<Order[]>(request, `/api/carts/${id}/orders`)).toEqual([captured.order]);
});

test('concurrent last-unit checkout, stale revisions and conflicting keys preserve invariants', async ({ request }) => {
  const carts: Cart[] = [];
  for (let index = 0; index < 2; index++) {
    const creation = await request.post('/api/carts', { headers: mutationHeaders, data: {} });
    expect(creation.status()).toBe(201);
    const created = await creation.json() as Cart;
    const update = await request.put(`/api/carts/${created.id}/items/p7`, { headers: mutationHeaders, data: { quantity: 1, expected_revision: created.revision } });
    expect(update.ok()).toBe(true);
    carts.push(await update.json() as Cart);
  }
  const key = 'browser-last-unit-attempt';
  const responses = await Promise.all(carts.map(cart => request.post(`/api/carts/${cart.id}/checkout`, { headers: { ...mutationHeaders, 'Idempotency-Key': key }, data: { expected_revision: cart.revision } })));
  expect(responses.map(response => response.status()).sort()).toEqual([201, 409]);
  const winnerIndex = responses.findIndex(response => response.status() === 201);
  const winner = carts[winnerIndex]; const loser = carts[1 - winnerIndex];
  const order = await responses[winnerIndex].json() as Order;
  expect(order).toMatchObject({ total_cents: 1200 });
  expect((await get<Product>(request, '/api/products/p7')).stock).toBe(0);
  expect(await get<Cart>(request, `/api/carts/${loser.id}`)).toMatchObject({ revision: loser.revision, item_count: 1, total_cents: 1200 });
  expect(await get<Order[]>(request, `/api/carts/${loser.id}/orders`)).toEqual([]);
  const replay = await request.post(`/api/carts/${winner.id}/checkout`, { headers: { ...mutationHeaders, 'Idempotency-Key': key }, data: { expected_revision: winner.revision } });
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toEqual(order);
  const conflict = await request.post(`/api/carts/${winner.id}/checkout`, { headers: { ...mutationHeaders, 'Idempotency-Key': key }, data: { expected_revision: winner.revision + 1 } });
  expect(conflict.status()).toBe(409);
  const stale = await request.put(`/api/carts/${winner.id}/items/p1`, { headers: mutationHeaders, data: { quantity: 1, expected_revision: winner.revision } });
  expect(stale.status()).toBe(409);
  const nextCart = await request.put(`/api/carts/${winner.id}/items/p1`, { headers: mutationHeaders, data: { quantity: 1, expected_revision: winner.revision + 1 } });
  expect(nextCart.ok()).toBe(true);
  const current = await nextCart.json() as Cart;
  const replayAfterEdit = await request.post(`/api/carts/${winner.id}/checkout`, { headers: { ...mutationHeaders, 'Idempotency-Key': key }, data: { expected_revision: winner.revision } });
  expect(replayAfterEdit.status()).toBe(200);
  expect(await replayAfterEdit.json()).toEqual(order);
  expect(await get<Cart>(request, `/api/carts/${winner.id}`)).toEqual(current);
  expect(await get<Order[]>(request, `/api/carts/${winner.id}/orders`)).toEqual([order]);
});

test('failed actual catalog request recovers through retry', async ({ page }) => {
  await page.route('**/api/products?**', route => route.abort('failed'));
  await page.goto('/');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/products?**');
  await page.getByRole('button', { name: 'Retry collection', exact: true }).click();
  await expect(page.getByRole('button', { name: /^View details for / })).toHaveCount(6);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
