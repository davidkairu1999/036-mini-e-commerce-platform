import { useEffect, useState } from 'react';
import { api, messageFor } from './api';
import type { Order } from './api';
import { money, orderDate } from './format';
export function OrderReceipt({ order }: { order: Order }) {
  return <div className="order-receipt"><span className="confirmed-badge">Confirmed simulation</span><h3>Good things, recorded.</h3><p>This simulated order is saved. No payment was collected.</p><dl className="order-meta"><div><dt>Order</dt><dd>{order.id}</dd></div><div><dt>Recorded at</dt><dd>{orderDate(order.created_at)} UTC</dd></div></dl><div className="table-scroll" role="region" aria-label="Order snapshot" tabIndex={0}><table><caption className="sr-only">Confirmed order items</caption><thead><tr><th scope="col">Product</th><th scope="col">Unit price</th><th scope="col">Quantity</th><th scope="col">Total</th></tr></thead><tbody>{order.lines.map(line => <tr key={line.id}><th scope="row">{line.name}<span className="sku-label">{line.sku}</span></th><td>{money(line.unit_price_cents)}</td><td>{line.quantity}</td><td>{money(line.line_total_cents)}</td></tr>)}</tbody></table></div><div className="cart-total"><span>Order total USD</span><strong>{money(order.total_cents)}</strong></div><p className="small muted">These item names, prices, and quantities are saved snapshots.</p></div>;
}
export default function OrderDetail({ cartId, id }: { cartId: string; id: string }) {
  const [order, setOrder] = useState<Order | null>(null); const [error, setError] = useState(''); const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setError(''); setOrder(null);
    api.order(cartId, id, controller.signal).then(result => { if (!controller.signal.aborted) setOrder(result); }).catch(caught => { if (!controller.signal.aborted) setError(messageFor(caught)); });
    return () => controller.abort();
  }, [cartId, id, version]);
  if (error) return <div className="dialog-body error" role="alert"><p>{error}</p><button className="secondary" onClick={() => setVersion(value => value + 1)}>Retry order</button></div>;
  return <div className="dialog-body">{order ? <OrderReceipt order={order} /> : <p role="status">Loading order snapshot…</p>}</div>;
}
