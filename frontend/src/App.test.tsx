import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { api, ApiError, cartSchema, catalogSchema, categorySchema, orderSchema, productSchema } from './api';
import * as storage from './cart-storage';
import fixture from './test-fixtures.json';
const cart = cartSchema.parse(fixture.cart); const empty = cartSchema.parse(fixture.emptyCart); const cleared = cartSchema.parse(fixture.clearedCart); const order = orderSchema.parse(fixture.order);
const ready = () => screen.findByRole('button', { name: 'Add to cart: Contour Notebook' });
beforeEach(() => {
  vi.spyOn(storage, 'loadCart').mockResolvedValue(cart);
  vi.spyOn(api, 'categories').mockResolvedValue(fixture.categories.map(item => categorySchema.parse(item)));
  vi.spyOn(api, 'products').mockImplementation(async filters => catalogSchema.parse({ ...fixture.catalog, page: filters.page, items: filters.page === 1 ? fixture.catalog.items : fixture.allProducts.items.slice(6) }));
  vi.spyOn(api, 'orders').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());
async function review() {
  const user = userEvent.setup(); await user.click(await screen.findByRole('button', { name: 'Cart 3 items' })); await user.click(screen.getByRole('button', { name: 'Review checkout' })); return user;
}
describe('storefront and cart workflow', () => {
  it('sends search, category, inclusive cents and sort together and resets pagination', async () => {
    const user = userEvent.setup(); render(<App />); await ready();
    await user.type(screen.getByRole('searchbox', { name: 'Search products' }), 'Notebook'); await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'desk');
    fireEvent.change(screen.getByLabelText('Minimum price (USD)'), { target: { value: '0' } }); fireEvent.change(screen.getByLabelText('Maximum price (USD)'), { target: { value: '18.00' } });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort products' }), 'price_desc'); await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(api.products).toHaveBeenLastCalledWith({ q: 'Notebook', category_id: 'desk', min_price_cents: 0, max_price_cents: 1800, sort: 'price_desc', page: 1, page_size: 6 }, expect.any(AbortSignal)));
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(api.products).toHaveBeenLastCalledWith({ q: '', category_id: '', sort: 'name', page: 1, page_size: 6 }, expect.any(AbortSignal)));
  });
  it('rejects an inverted price range before issuing a request', async () => {
    const user = userEvent.setup(); render(<App />); await ready(); const calls = vi.mocked(api.products).mock.calls.length;
    fireEvent.change(screen.getByLabelText('Minimum price (USD)'), { target: { value: '19' } }); fireEvent.change(screen.getByLabelText('Maximum price (USD)'), { target: { value: '18' } });
    await user.click(screen.getByRole('button', { name: 'Apply filters' })); expect(screen.getByRole('alert')).toHaveTextContent('Minimum price must not exceed'); expect(api.products).toHaveBeenCalledTimes(calls);
  });
  it('navigates real page state and marks sold-out detail buttons clearly', async () => {
    const user = userEvent.setup(); render(<App />); await ready(); await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByRole('button', { name: 'View details for Studio Timer · Out of stock' })).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Add to cart: Studio Timer' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Previous page' })); await ready(); expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
  });
  it('adds a selected product using the saved cart revision and shows the returned cart', async () => {
    const user = userEvent.setup(); vi.mocked(storage.loadCart).mockResolvedValue(empty); const update = vi.spyOn(api, 'updateQuantity').mockResolvedValue(cart);
    render(<App />); await user.click(await ready()); await waitFor(() => expect(update).toHaveBeenCalledWith(empty, 'p1', 1));
    expect(await screen.findByRole('button', { name: 'Cart 3 items' })).toBeInTheDocument(); expect(screen.getByRole('status')).toHaveTextContent('Contour Notebook added');
  });
  it('preserves cart state on stock failure and refreshes explicitly', async () => {
    const user = userEvent.setup(); const update = vi.spyOn(api, 'updateQuantity').mockRejectedValue(new ApiError('Not enough stock.', 409));
    render(<App />); await ready(); await user.click(screen.getByRole('button', { name: 'Cart 3 items' }));
    const dialog = screen.getByRole('dialog', { name: 'Your cart' }); fireEvent.change(within(dialog).getByRole('textbox', { name: 'Quantity for Contour Notebook' }), { target: { value: '99' } });
    await user.click(within(dialog).getByRole('button', { name: 'Update quantity for Contour Notebook' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Not enough stock'); expect(within(dialog).getByRole('textbox', { name: 'Quantity for Contour Notebook' })).toHaveValue('99');
    expect(update).toHaveBeenCalledWith(cart, 'p1', 99); await user.click(within(dialog).getByRole('button', { name: 'Refresh cart' })); await waitFor(() => expect(storage.loadCart).toHaveBeenCalledTimes(2));
  });
  it('opens live product details and keeps error recovery within the dialog', async () => {
    const user = userEvent.setup(); vi.spyOn(api, 'product').mockResolvedValue(productSchema.parse(fixture.product)); vi.spyOn(api, 'updateQuantity').mockRejectedValue(new Error('Cart changed.'));
    render(<App />); await ready(); await user.click(screen.getByRole('button', { name: 'View details for Contour Notebook' }));
    const dialog = screen.getByRole('dialog', { name: 'Product details' }); await user.click(await within(dialog).findByRole('button', { name: 'Add to cart: Contour Notebook' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Cart changed.');
  });
  it('recovers failed catalog loading and shows a useful empty collection', async () => {
    const user = userEvent.setup(); vi.mocked(api.products).mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(catalogSchema.parse({ items: [], total: 0, page: 1, page_size: 6, total_pages: 0 }));
    render(<App />); expect(await screen.findByRole('alert')).toHaveTextContent('Offline'); await user.click(screen.getByRole('button', { name: 'Retry collection' }));
    expect(await screen.findByText('No objects match these filters.')).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });
});
describe('checkout attempt identity', () => {
  it('retains the original key and revision across an ambiguous failure and dialog close/reopen', async () => {
    vi.mocked(storage.loadCart).mockResolvedValueOnce(cart).mockResolvedValue(cleared); vi.mocked(api.orders).mockResolvedValueOnce([]).mockResolvedValue([order]);
    const checkout = vi.spyOn(api, 'checkout').mockRejectedValueOnce(new TypeError('Response lost')).mockResolvedValue(order);
    render(<App />); await ready(); const user = await review(); await user.click(screen.getByRole('button', { name: 'Confirm simulated checkout' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Response lost'); const first = checkout.mock.calls[0];
    await user.click(screen.getByRole('button', { name: 'Close dialog' })); expect(screen.getByRole('button', { name: 'Add to cart: Contour Notebook' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Resume checkout' })); await user.click(screen.getByRole('button', { name: 'Retry checkout' }));
    expect(await screen.findByRole('dialog', { name: 'Order confirmed' })).toBeInTheDocument(); expect(checkout.mock.calls[1]).toEqual(first); expect(first.slice(0, 2)).toEqual([cart.id, cart.revision]);
    expect(first[2]).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    await user.click(screen.getByRole('button', { name: 'Continue browsing' })); expect(await screen.findByRole('button', { name: 'Cart 0 items' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `View order ${order.id}` })).toBeInTheDocument();
  });
  it('resolves an already committed attempt from order history without submitting another checkout', async () => {
    const checkout = vi.spyOn(api, 'checkout').mockRejectedValue(new Error('Response lost')); vi.spyOn(api, 'cart').mockResolvedValue(cleared);
    vi.mocked(api.orders).mockResolvedValueOnce([]).mockResolvedValue([order]); vi.mocked(storage.loadCart).mockResolvedValueOnce(cart).mockResolvedValue(cleared);
    render(<App />); await ready(); const user = await review(); await user.click(screen.getByRole('button', { name: 'Confirm simulated checkout' })); await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Review updated cart' })); expect(await screen.findByRole('dialog', { name: 'Order confirmed' })).toBeInTheDocument(); expect(checkout).toHaveBeenCalledTimes(1);
  });
  it('permits a fresh attempt only after explicit updated-cart review resolves the old state', async () => {
    const newer = { ...cart, revision: cart.revision + 1 }; const checkout = vi.spyOn(api, 'checkout').mockRejectedValueOnce(new ApiError('Cart revision changed.', 409)).mockResolvedValue({ ...order, source_cart_revision: newer.revision });
    vi.spyOn(api, 'cart').mockResolvedValue(newer);
    render(<App />); await ready(); const user = await review(); await user.click(screen.getByRole('button', { name: 'Confirm simulated checkout' })); await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Review updated cart' })); expect(await screen.findByRole('dialog', { name: 'Your cart' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Quantity for Contour Notebook' })).toBeEnabled(); await user.click(screen.getByRole('button', { name: 'Review checkout' })); await user.click(screen.getByRole('button', { name: 'Confirm simulated checkout' }));
    await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2)); expect(checkout.mock.calls[1][1]).toBe(newer.revision); expect(checkout.mock.calls[1][2]).not.toBe(checkout.mock.calls[0][2]);
  });
  it('keeps the pending attempt if updated-cart recovery also fails', async () => {
    const checkout = vi.spyOn(api, 'checkout').mockRejectedValue(new Error('Response lost')); vi.spyOn(api, 'cart').mockRejectedValue(new Error('Still offline'));
    render(<App />); await ready(); const user = await review(); await user.click(screen.getByRole('button', { name: 'Confirm simulated checkout' })); await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Review updated cart' })); expect(await screen.findByRole('alert')).toHaveTextContent('Still offline');
    await user.click(screen.getByRole('button', { name: 'Retry checkout' })); await waitFor(() => expect(checkout).toHaveBeenCalledTimes(2)); expect(checkout.mock.calls[1]).toEqual(checkout.mock.calls[0]);
  });
});
