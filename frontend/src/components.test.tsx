import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, cartSchema, orderSchema, productSchema } from './api';
import CartPanel from './CartPanel';
import CheckoutPanel from './CheckoutPanel';
import ProductDetail from './ProductDetail';
import OrderDetail from './OrderDetail';
import Dialog from './Dialog';
import fixture from './test-fixtures.json';
const cart = cartSchema.parse(fixture.cart); const order = orderSchema.parse(fixture.order);
afterEach(() => vi.restoreAllMocks());
describe('cart and checkout controls', () => {
  const cartProps = () => ({ cart, busy: false, pending: false, error: '', onUpdate: vi.fn(), onReview: vi.fn(), onRefresh: vi.fn() });
  it('validates a quantity before update, preserves it after failure and supports removal', async () => {
    const user = userEvent.setup(); const props = cartProps(); render(<CartPanel {...props} />);
    const input = screen.getByRole('textbox', { name: 'Quantity for Contour Notebook' });
    fireEvent.change(input, { target: { value: '1.5' } }); await user.click(screen.getByRole('button', { name: 'Update quantity for Contour Notebook' }));
    expect(screen.getByRole('alert')).toHaveTextContent('whole number'); expect(props.onUpdate).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '3' } }); await user.click(screen.getByRole('button', { name: 'Update quantity for Contour Notebook' })); expect(props.onUpdate).toHaveBeenCalledWith('p1', 3);
    await user.click(screen.getByRole('button', { name: 'Remove Trail Bottle' })); expect(props.onUpdate).toHaveBeenCalledWith('p3', 0);
  });
  it('freezes quantity mutation and resumes the original checkout when pending', async () => {
    const user = userEvent.setup(); const props = cartProps(); render(<CartPanel {...props} pending />);
    expect(screen.getByRole('textbox', { name: 'Quantity for Contour Notebook' })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Remove Trail Bottle' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Resume checkout' })); expect(props.onReview).toHaveBeenCalled();
  });
  it('shows stock/revision errors with an explicit cart refresh', async () => {
    const user = userEvent.setup(); const props = cartProps(); render(<CartPanel {...props} error="Cart revision changed." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Cart revision changed'); await user.click(screen.getByRole('button', { name: 'Refresh cart' })); expect(props.onRefresh).toHaveBeenCalled();
  });
  it('keeps empty carts uncheckoutable', () => {
    render(<CartPanel {...cartProps()} cart={cartSchema.parse(fixture.emptyCart)} />);
    expect(screen.getByText('Your cart is empty')).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Review checkout' })).toBeDisabled();
  });
  it('allows a nonempty zero-dollar cart and displays an explicit simulated confirmation', async () => {
    const user = userEvent.setup(); const confirm = vi.fn(); const free = structuredClone(cart); free.items.forEach(item => { item.unit_price_cents = 0; item.line_total_cents = 0; }); free.total_cents = 0;
    render(<CheckoutPanel cart={free} order={null} pending={false} busy={false} error="" onConfirm={confirm} onReview={vi.fn()} onClose={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Confirm simulated checkout' }); expect(button).toBeEnabled(); await user.click(button); expect(confirm).toHaveBeenCalled();
    expect(screen.getByRole('table', { name: 'Checkout items' })).toHaveTextContent('$0.00'); expect(screen.getByText(/No payment or delivery/)).toBeInTheDocument();
  });
  it('retains retry and review controls after an ambiguous checkout response', async () => {
    const user = userEvent.setup(); const retry = vi.fn(); const review = vi.fn(); const close = vi.fn();
    render(<CheckoutPanel cart={cart} order={null} pending busy={false} error="Response lost" onConfirm={retry} onReview={review} onClose={close} />);
    expect(screen.getByRole('alert')).toHaveTextContent('same checkout request'); await user.click(screen.getByRole('button', { name: 'Retry checkout' })); expect(retry).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Review updated cart' })); expect(review).toHaveBeenCalled(); await user.click(screen.getByRole('button', { name: 'Keep shopping' })); expect(close).toHaveBeenCalled();
  });
});
describe('product and immutable order details', () => {
  it('retries product loading and sends the selected validated product to the cart action', async () => {
    const user = userEvent.setup(); const product = productSchema.parse(fixture.product); vi.spyOn(api, 'product').mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(product); const add = vi.fn();
    render(<ProductDetail id="p1" busy={false} onAdd={add} />); expect(await screen.findByRole('alert')).toHaveTextContent('Offline'); await user.click(screen.getByRole('button', { name: 'Retry product' }));
    await user.click(await screen.findByRole('button', { name: 'Add to cart: Contour Notebook' })); expect(add).toHaveBeenCalledWith(product);
  });
  it('shows a sold-out product without enabling add', async () => {
    vi.spyOn(api, 'product').mockResolvedValue({ ...productSchema.parse(fixture.product), stock: 0 });
    render(<ProductDetail id="p1" busy={false} onAdd={vi.fn()} />); expect(await screen.findByText('Currently out of stock')).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Add to cart: Contour Notebook' })).toBeDisabled();
  });
  it('retries an order detail and renders saved quantities with no mutation controls', async () => {
    const user = userEvent.setup(); vi.spyOn(api, 'order').mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(order);
    render(<OrderDetail cartId={cart.id} id={order.id} />); expect(await screen.findByRole('alert')).toHaveTextContent('Offline'); await user.click(screen.getByRole('button', { name: 'Retry order' }));
    const table = await screen.findByRole('table', { name: 'Confirmed order items' }); expect(within(table).getAllByRole('row')).toHaveLength(3); expect(screen.getByText('$64.00')).toBeInTheDocument(); expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
  it('presents confirmation and lets the user continue browsing', async () => {
    const user = userEvent.setup(); const close = vi.fn(); render(<CheckoutPanel cart={cart} order={order} pending={false} busy={false} error="" onConfirm={vi.fn()} onReview={vi.fn()} onClose={close} />);
    expect(screen.getByText('Confirmed simulation')).toBeInTheDocument(); await user.click(screen.getByRole('button', { name: 'Continue browsing' })); expect(close).toHaveBeenCalled();
  });
  it('prevents native dismissal during a mutation and restores closing afterward', async () => {
    const close = vi.fn(); const { rerender } = render(<Dialog title="Checkout" busy onClose={close}><input aria-label="Field" /></Dialog>);
    expect(screen.getByLabelText('Field')).toHaveFocus(); const dialog = screen.getByRole('dialog'); const event = new Event('cancel', { cancelable: true }); fireEvent(dialog, event); expect(event.defaultPrevented).toBe(true); expect(close).not.toHaveBeenCalled();
    rerender(<Dialog title="Checkout" onClose={close}><input aria-label="Field" /></Dialog>); fireEvent(dialog, new Event('cancel', { cancelable: true })); await waitFor(() => expect(close).toHaveBeenCalled());
  });
});
