import { useEffect, useState } from 'react';
import { api, messageFor } from './api';
import type { Product } from './api';
import { money } from './format';
import ProductArt from './ProductArt';
export default function ProductDetail({ id, busy, onAdd }: { id: string; busy: boolean; onAdd: (product: Product) => void }) {
  const [product, setProduct] = useState<Product | null>(null); const [error, setError] = useState(''); const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setProduct(null); setError('');
    api.product(id, controller.signal).then(result => { if (!controller.signal.aborted) setProduct(result); }).catch(caught => { if (!controller.signal.aborted) setError(messageFor(caught)); });
    return () => controller.abort();
  }, [id, version]);
  if (error) return <div className="dialog-body error" role="alert"><p>{error}</p><button className="secondary" onClick={() => setVersion(value => value + 1)}>Retry product</button></div>;
  if (!product) return <p className="dialog-body" role="status">Loading product details…</p>;
  return <div className="product-detail"><ProductArt sku={product.sku} name={product.name} /><div><p className="eyebrow">{product.category_name}</p><h3>{product.name}</h3><p className="detail-price">{money(product.price_cents)}</p><p className="detail-description">{product.description}</p><p className="stock-line">{product.stock ? `${product.stock} available in this fictional catalog` : 'Currently out of stock'}</p><p className="small muted">SKU {product.sku} · USD</p><button disabled={busy || !product.stock} aria-label={`Add to cart: ${product.name}`} onClick={() => onAdd(product)}>Add to cart</button><p className="small muted">Illustration of a fictional product. Checkout is a local simulation.</p></div></div>;
}
