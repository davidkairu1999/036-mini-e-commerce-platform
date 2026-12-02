import { useState } from 'react';
import type { Cart } from './api';
import { money, parseQuantity } from './format';
import ProductArt from './ProductArt';
export default function CartPanel({ cart, busy, pending, error, onUpdate, onReview, onRefresh }: {
  cart: Cart; busy: boolean; pending: boolean; error: string; onUpdate: (id: string, quantity: number) => void; onReview: () => void; onRefresh: () => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({}); const [validation, setValidation] = useState('');
  function update(id: string, quantity: number) {
    setValidation('');
    try { onUpdate(id, parseQuantity(drafts[id] ?? String(quantity))); }
    catch (caught) { setValidation(caught instanceof Error ? caught.message : 'Check the quantity.'); }
  }
  return <div className="dialog-body cart-panel"><p className="muted small">Your cart is saved on this server. Quantities are checked against available stock.</p>
    {pending && <p className="pending-callout">A checkout response is unresolved. Resume that attempt before changing the cart, or review the latest cart from the checkout dialog.</p>}
    {!cart.items.length ? <div className="empty"><strong>Your cart is empty</strong><p>Explore the collection to add a fictional item.</p></div> : <ul className="cart-items">{cart.items.map(item => <li key={item.product_id}><ProductArt sku={item.sku} name={item.name} decorative /><div className="cart-item-main"><h3>{item.name}</h3><p>{money(item.unit_price_cents)} each · {item.stock} available</p><div className="quantity-controls"><label>Quantity<input aria-label={`Quantity for ${item.name}`} inputMode="numeric" maxLength={8} value={drafts[item.product_id] ?? String(item.quantity)} disabled={busy || pending} onChange={e => setDrafts({ ...drafts, [item.product_id]: e.target.value })} /></label><button className="text-button" aria-label={`Update quantity for ${item.name}`} disabled={busy || pending} onClick={() => update(item.product_id, item.quantity)}>Update quantity</button><button className="text-button remove-button" aria-label={`Remove ${item.name}`} disabled={busy || pending} onClick={() => onUpdate(item.product_id, 0)}>Remove</button></div></div><strong className="line-total">{money(item.line_total_cents)}</strong></li>)}</ul>}
    {(validation || error) && <div className="error" role="alert"><p>{validation || error}</p>{error && !pending && <button className="secondary" disabled={busy} onClick={onRefresh}>Refresh cart</button>}</div>}
    <div className="cart-total"><span>{cart.item_count} {cart.item_count === 1 ? 'item' : 'items'} · Total USD</span><strong>{money(cart.total_cents)}</strong></div><p className="small muted">No payment, shipping, or personal information is collected.</p><button className="wide-button" disabled={busy || !cart.items.length && !pending} onClick={onReview}>{pending ? 'Resume checkout' : 'Review checkout'}</button>
  </div>;
}
