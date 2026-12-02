import type { Cart, Order } from './api';
import { money } from './format';
import { OrderReceipt } from './OrderDetail';
export default function CheckoutPanel({ cart, order, pending, busy, error, onConfirm, onReview, onClose }: {
  cart: Cart; order: Order | null; pending: boolean; busy: boolean; error: string; onConfirm: () => void; onReview: () => void; onClose: () => void;
}) {
  if (order) return <div className="dialog-body"><OrderReceipt order={order} /><button className="wide-button" onClick={onClose}>Continue browsing</button></div>;
  return <div className="dialog-body checkout-panel"><span className="eyebrow">SIMULATED CHECKOUT</span><h3>Review your selection.</h3><p className="muted">Confirming creates a local order, updates fictional stock, and clears this cart. No payment or delivery takes place.</p><div className="table-scroll" role="region" aria-label="Checkout review" tabIndex={0}><table><caption className="sr-only">Checkout items</caption><thead><tr><th scope="col">Product</th><th scope="col">Quantity</th><th scope="col">Total</th></tr></thead><tbody>{cart.items.map(item => <tr key={item.product_id}><th scope="row">{item.name}</th><td>{item.quantity}</td><td>{money(item.line_total_cents)}</td></tr>)}</tbody></table></div><div className="cart-total"><span>Total USD</span><strong>{money(cart.total_cents)}</strong></div>
    {error && <div className="error" role="alert"><p>{error}</p><p className="small">The outcome may be unknown. Retrying uses the same checkout request, including after closing this dialog.</p></div>}
    <div className="checkout-actions"><button className="secondary" disabled={busy} onClick={onClose}>Keep shopping</button><button disabled={busy || !cart.items.length} onClick={onConfirm}>{busy ? 'Confirming…' : pending ? 'Retry checkout' : 'Confirm simulated checkout'}</button></div>
    {pending && <button className="text-button" disabled={busy} onClick={onReview}>Review updated cart</button>}
  </div>;
}
