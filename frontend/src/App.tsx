import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api, messageFor } from './api';
import type { Cart, Catalog, Category, Filters, Order, Product } from './api';
import { loadCart } from './cart-storage';
import { money, orderDate, parsePrice } from './format';
import Dialog from './Dialog';
import ProductArt from './ProductArt';
import ProductDetail from './ProductDetail';
import CartPanel from './CartPanel';
import CheckoutPanel from './CheckoutPanel';
import OrderDetail from './OrderDetail';

type CheckoutAttempt = { key: string; revision: number; cartId: string; snapshot: Cart };
type Modal = { kind: 'product'; id: string } | { kind: 'cart' | 'checkout' } | { kind: 'order'; id: string } | null;
const defaultFilters: Filters = { q: '', category_id: '', page: 1, page_size: 6, sort: 'name' };
export default function App() {
  const [filters, setFilters] = useState<Filters>(defaultFilters); const [query, setQuery] = useState(''); const [category, setCategory] = useState('');
  const [minimum, setMinimum] = useState(''); const [maximum, setMaximum] = useState(''); const [sort, setSort] = useState<Filters['sort']>('name'); const [filterError, setFilterError] = useState('');
  const [categories, setCategories] = useState<Category[]>([]); const [catalog, setCatalog] = useState<Catalog | null>(null); const [catalogLoading, setCatalogLoading] = useState(true); const [catalogError, setCatalogError] = useState(''); const [catalogVersion, setCatalogVersion] = useState(0);
  const [cart, setCart] = useState<Cart | null>(null); const [cartLoading, setCartLoading] = useState(true); const [cartError, setCartError] = useState(''); const [cartVersion, setCartVersion] = useState(0); const [mutating, setMutating] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]); const [ordersLoading, setOrdersLoading] = useState(false); const [ordersError, setOrdersError] = useState(''); const [ordersVersion, setOrdersVersion] = useState(0);
  const [modal, setModal] = useState<Modal>(null); const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState<CheckoutAttempt | null>(null); const [checkoutBusy, setCheckoutBusy] = useState(false); const [checkoutError, setCheckoutError] = useState(''); const [receipt, setReceipt] = useState<Order | null>(null);
  useEffect(() => {
    const controller = new AbortController(); setCatalogLoading(true); setCatalogError('');
    Promise.all([api.categories(controller.signal), api.products(filters, controller.signal)]).then(([nextCategories, nextCatalog]) => { if (!controller.signal.aborted) { setCategories(nextCategories); setCatalog(nextCatalog); } }).catch(caught => { if (!controller.signal.aborted) setCatalogError(messageFor(caught)); }).finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [filters, catalogVersion]);
  useEffect(() => {
    let current = true; setCartLoading(true); setCartError('');
    loadCart().then(result => { if (current) setCart(result); }).catch(caught => { if (current) setCartError(messageFor(caught)); }).finally(() => { if (current) setCartLoading(false); });
    return () => { current = false; };
  }, [cartVersion]);
  const cartId = cart?.id;
  useEffect(() => {
    if (!cartId) return;
    const controller = new AbortController(); setOrdersLoading(true); setOrdersError('');
    api.orders(cartId, controller.signal).then(result => { if (!controller.signal.aborted) setOrders(result); }).catch(caught => { if (!controller.signal.aborted) setOrdersError(messageFor(caught)); }).finally(() => { if (!controller.signal.aborted) setOrdersLoading(false); });
    return () => controller.abort();
  }, [cartId, ordersVersion]);
  function applyFilters(event: FormEvent) {
    event.preventDefault(); setFilterError('');
    try {
      const min = parsePrice(minimum); const max = parsePrice(maximum);
      if (min !== undefined && max !== undefined && min > max) throw new Error('Minimum price must not exceed maximum price.');
      setFilters({ q: query.trim(), category_id: category, min_price_cents: min, max_price_cents: max, sort, page: 1, page_size: 6 });
    } catch (caught) { setFilterError(messageFor(caught)); }
  }
  function clearFilters() { setQuery(''); setCategory(''); setMinimum(''); setMaximum(''); setSort('name'); setFilterError(''); setFilters(defaultFilters); }
  function refreshCart() { setCartVersion(value => value + 1); setCatalogVersion(value => value + 1); }
  async function updateQuantity(id: string, quantity: number, addedName?: string) {
    if (!cart || attempt || mutating || checkoutBusy) return;
    setMutating(true); setCartError(''); setNotice('');
    try { const next = await api.updateQuantity(cart, id, quantity); setCart(next); setNotice(addedName ? `${addedName} added to cart.` : quantity === 0 ? 'Item removed from cart.' : 'Cart quantity updated.'); setCatalogVersion(value => value + 1); }
    catch (caught) { setCartError(messageFor(caught)); }
    finally { setMutating(false); }
  }
  function addProduct(product: Product) { if (cart) void updateQuantity(product.id, (cart.items.find(item => item.product_id === product.id)?.quantity ?? 0) + 1, product.name); }
  function reviewCheckout() { if (!attempt) { setCheckoutError(''); setReceipt(null); } setModal({ kind: 'checkout' }); }
  function checkoutSucceeded(order: Order) {
    setReceipt(order); setAttempt(null); setCheckoutError(''); setNotice('Simulated order confirmed.');
    setOrders(current => [order, ...current.filter(item => item.id !== order.id)]); setCartVersion(value => value + 1); setCatalogVersion(value => value + 1); setOrdersVersion(value => value + 1);
  }
  async function confirmCheckout() {
    if (!cart || checkoutBusy) return;
    const active = attempt ?? { key: crypto.randomUUID(), revision: cart.revision, cartId: cart.id, snapshot: cart };
    setAttempt(active); setCheckoutBusy(true); setCheckoutError('');
    try { checkoutSucceeded(await api.checkout(active.cartId, active.revision, active.key)); }
    catch (caught) { setCheckoutError(messageFor(caught)); }
    finally { setCheckoutBusy(false); }
  }
  async function reviewUpdatedCart() {
    if (!attempt || checkoutBusy) return;
    setCheckoutBusy(true); setCheckoutError('');
    try {
      const [latestCart, latestOrders] = await Promise.all([api.cart(attempt.cartId), api.orders(attempt.cartId)]);
      const resolved = latestOrders.find(order => order.source_cart_revision === attempt.revision);
      if (resolved) checkoutSucceeded(resolved);
      else { setCart(latestCart); setOrders(latestOrders); setAttempt(null); setCartError(''); setModal({ kind: 'cart' }); setCatalogVersion(value => value + 1); setNotice('Latest cart loaded. Review quantities before starting another checkout.'); }
    } catch (caught) { setCheckoutError(messageFor(caught)); }
    finally { setCheckoutBusy(false); }
  }
  const addDisabled = !cart || cartLoading || mutating || Boolean(attempt) || checkoutBusy;
  return <div className="storefront"><a className="skip-link" href="#collection">Skip to collection</a><div className="announcement" role="region" aria-label="Store announcement">A fictional store for thoughtful everyday essentials <span>·</span> Simulated checkout only</div>
    <header className="site-header"><a className="brand" href="#top">form <span>&</span> field<span className="brand-period">.</span></a><nav aria-label="Store navigation"><a className="active" href="#collection">The collection</a><a href="#orders">Order history</a></nav><button className="cart-button" aria-label={`Cart ${cart?.item_count ?? 0} items`} disabled={!cart || cartLoading || mutating || checkoutBusy} onClick={() => setModal({ kind: 'cart' })}><svg width="19" height="20" viewBox="0 0 20 22" fill="none" aria-hidden="true"><path d="M3 7h14l1 13H2L3 7Z M6 7V5a4 4 0 0 1 8 0v2" stroke="currentColor" strokeWidth="1.4" /></svg>Cart <span aria-hidden="true">{cart?.item_count ?? 0}</span></button></header>
    <main id="top"><section className="hero" aria-labelledby="hero-title"><div className="hero-copy"><p className="eyebrow">LESS CLUTTER. MORE CHARACTER.</p><h1 id="hero-title">Small essentials.<br />Considered details.</h1><p>Objects for your desk, your daily carry, and the spaces in between. A fictional collection made for a real shopping workflow.</p><a href="#collection" className="shop-link">Explore the collection <span aria-hidden="true">↘</span></a><div className="hero-note"><span>01—08</span><span>Eight fictional objects.<br />A little everyday perspective.</span></div></div><div className="hero-scene" aria-hidden="true"><span className="scene-circle" /><div className="scene-lamp"><ProductArt sku="LP-002" name="Arc Desk Lamp" decorative /></div><div className="scene-notebook"><ProductArt sku="NB-001" name="Contour Notebook" decorative /></div><div className="scene-mug"><ProductArt sku="MG-006" name="Ceramic Mug" decorative /></div><span className="scene-caption">THE EVERYDAY EDIT / NO. 036</span><span className="scene-label">Objects with a quieter point of view.</span></div></section>
    <div className="store-principles"><span><i aria-hidden="true">○</i> Fictional products, clear prices</span><span><i aria-hidden="true">◇</i> Stock checked before every order</span><span><i aria-hidden="true">↗</i> Saved cart, wherever you left it</span></div>
    <section id="collection" className="collection" aria-labelledby="collection-title"><div className="section-heading"><div><p className="eyebrow">THE COLLECTION</p><h2 id="collection-title">Find your everyday.</h2></div><p>{catalog ? `${catalog.total} ${catalog.total === 1 ? 'object' : 'objects'} in this view` : 'Loading the collection'}</p></div>
      <form className="filter-panel" onSubmit={applyFilters}><label className="search-filter">Search products<input type="search" maxLength={120} placeholder="Notebook, lamp, everyday…" value={query} onChange={e => setQuery(e.target.value)} /></label><label>Category<select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)}><option value="">All categories</option>{categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>Minimum price (USD)<input inputMode="decimal" maxLength={16} placeholder="0.00" value={minimum} onChange={e => setMinimum(e.target.value)} /></label><label>Maximum price (USD)<input inputMode="decimal" maxLength={16} placeholder="Any price" value={maximum} onChange={e => setMaximum(e.target.value)} /></label><label>Sort products<select aria-label="Sort products" value={sort} onChange={e => setSort(e.target.value as Filters['sort'])}><option value="name">Name A–Z</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option></select></label><div className="filter-actions"><button disabled={catalogLoading}>Apply filters</button><button type="button" className="text-button" onClick={clearFilters}>Clear filters</button></div></form>
      {filterError && <p role="alert" className="error">{filterError}</p>}<div className="status-line" role="status" aria-live="polite">{catalogLoading ? 'Loading the collection…' : cartLoading ? 'Loading your saved cart…' : notice}</div>
      {cartError && <div className="error" role="alert"><p>{cartError}</p><button className="secondary" disabled={cartLoading || checkoutBusy || Boolean(attempt)} onClick={refreshCart}>{cart ? 'Refresh cart' : 'Retry cart'}</button></div>}
      {attempt && !checkoutBusy && <div className="pending-callout"><p>A checkout needs a response. Resume the original attempt to check its outcome.</p><button className="secondary" onClick={reviewCheckout}>Resume checkout</button></div>}
      {catalogError ? <div className="error" role="alert"><p>{catalogError}</p><button className="secondary" onClick={() => setCatalogVersion(value => value + 1)}>Retry collection</button></div> : catalog && <div aria-busy={catalogLoading} inert={catalogLoading} className={catalogLoading ? 'catalog-content refreshing' : 'catalog-content'}>
        {!catalog.items.length && <div className="empty"><strong>No objects match these filters.</strong><p>Try another search or clear the price and category filters.</p></div>}
        <div className="product-grid">{catalog.items.map(product => <article className="product-card" key={product.id}><button className="art-button" aria-label={`View details for ${product.name}${product.stock ? '' : ' · Out of stock'}`} onClick={() => { setNotice(''); setModal({ kind: 'product', id: product.id }); }}><ProductArt sku={product.sku} name={product.name} />{!product.stock && <span className="sold-out">Out of stock</span>}</button><div className="product-card-title"><h3>{product.name}</h3><strong>{money(product.price_cents)}</strong></div><p className="product-category">{product.category_name} <span>·</span> {product.stock ? `${product.stock} available` : 'Currently unavailable'}</p><button className="add-button" aria-label={`Add to cart: ${product.name}`} disabled={addDisabled || !product.stock || (cart?.items.find(item => item.product_id === product.id)?.quantity ?? 0) >= 99} onClick={() => addProduct(product)}>Add to cart <span aria-hidden="true">+</span></button></article>)}</div>
        <nav className="pagination" aria-label="Collection pages"><button className="secondary" disabled={catalog.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous page</button><span>{catalog.total_pages ? `Page ${catalog.page} of ${catalog.total_pages}` : 'No pages'}</span><button className="secondary" disabled={catalog.page >= catalog.total_pages} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next page</button></nav>
      </div>}
    </section>
    <section id="orders" className="orders-section" aria-labelledby="orders-title"><div className="section-heading"><div><p className="eyebrow">YOUR SAVED RECORD</p><h2 id="orders-title">Order history.</h2></div><span className="small muted">For this local demo cart</span></div>{ordersLoading && <p role="status" className="small muted">Loading saved orders…</p>}{ordersError ? <div className="error" role="alert"><p>{ordersError}</p><button className="secondary" onClick={() => setOrdersVersion(value => value + 1)}>Retry orders</button></div> : !orders.length ? <div className="empty order-empty"><span className="empty-symbol" aria-hidden="true">↗</span><div><strong>A place for your first selection.</strong><p>Confirmed simulated orders appear here, with their saved items and prices.</p></div></div> : <div className="order-list">{orders.map(order => <article key={order.id}><span className="confirmed-badge">Confirmed</span><div><h3>{order.lines.length} {order.lines.length === 1 ? 'product' : 'products'} · {order.lines.reduce((total, line) => total + line.quantity, 0)} items</h3><p>{orderDate(order.created_at)} UTC</p></div><strong>{money(order.total_cents)}</strong><button className="text-button" aria-label={`View order ${order.id}`} onClick={() => setModal({ kind: 'order', id: order.id })}>View order <span aria-hidden="true">↗</span></button></article>)}</div>}</section>
    </main><footer><a className="brand" href="#top">form <span>&</span> field.</a><p>Fictional essentials. No real purchases.<br />Project 036 · Mini E-Commerce Platform</p><span>USD · Local demonstration</span></footer>
    {modal?.kind === 'product' && <Dialog title="Product details" busy={mutating} onClose={() => setModal(null)}><ProductDetail key={`${modal.id}-${catalogVersion}`} id={modal.id} busy={addDisabled} onAdd={addProduct} />{cartError && <div className="dialog-body error" role="alert"><p>{cartError}</p><button className="secondary" disabled={mutating || Boolean(attempt)} onClick={refreshCart}>Refresh cart</button></div>}{notice && <p className="dialog-notice" role="status">{notice}</p>}</Dialog>}
    {modal?.kind === 'cart' && cart && <Dialog title="Your cart" busy={mutating || cartLoading} onClose={() => setModal(null)}><CartPanel key={cart.revision} cart={cart} busy={mutating || cartLoading} pending={Boolean(attempt)} error={cartError} onUpdate={(id, quantity) => void updateQuantity(id, quantity)} onReview={reviewCheckout} onRefresh={refreshCart} /></Dialog>}
    {modal?.kind === 'checkout' && cart && <Dialog title={receipt ? 'Order confirmed' : 'Simulated checkout'} busy={checkoutBusy} onClose={() => setModal(null)}><CheckoutPanel cart={attempt?.snapshot ?? cart} order={receipt} pending={Boolean(attempt)} busy={checkoutBusy} error={checkoutError} onConfirm={() => void confirmCheckout()} onReview={() => void reviewUpdatedCart()} onClose={() => setModal(null)} /></Dialog>}
    {modal?.kind === 'order' && cart && <Dialog title="Order details" onClose={() => setModal(null)}><OrderDetail cartId={cart.id} id={modal.id} /></Dialog>}
  </div>;
}
