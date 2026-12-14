'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from '../utils/navigation';
import { X, Star, ShoppingCart, ShieldCheck, Cpu, ArrowRight } from 'lucide-react';
import { getImageUrl, handleImageError } from '../utils/imageHelper';

// Popup preview opened from the "View" button on a product card.
const ProductQuickView = ({ product, inStock, price, mrp, onAddToCart, onClose }) => {
  const images = [product.productLink, ...(product.images || [])]
    .filter(Boolean)
    .map((src) => getImageUrl(src))
    .filter((src, i, arr) => src && arr.indexOf(src) === i);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  // The card is wrapped in a <Link>; React bubbles portal events to it, so stop them here.
  const stop = (e) => e.stopPropagation();

  return createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
      style={{ zIndex: 99999, isolation: 'isolate' }}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClose(); }}
    >
      <div
        className="relative bg-white w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl shadow-2xl border border-slate-200 grid md:grid-cols-2"
        style={{ zIndex: 1 }}
        onClick={stop}
      >
        <button
          type="button"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClose(); }}
          className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 border border-slate-200 text-slate-500 hover:text-slate-900 flex items-center justify-center cursor-pointer"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        <div className="bg-slate-50 p-5 flex flex-col justify-center gap-3 md:rounded-l-3xl">
          <div className="aspect-square flex items-center justify-center bg-white rounded-2xl border border-slate-100 p-3">
            <img
              src={images[active] || '/hero-products.jpg'}
              alt={product.name}
              className="max-w-full max-h-full object-contain"
              onError={(e) => handleImageError(e, 'Product')}
            />
          </div>
          {images.length > 1 && (
            <div className="flex gap-2 justify-center flex-wrap">
              {images.slice(0, 5).map((src, i) => (
                <button
                  key={src}
                  type="button"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setActive(i); }}
                  className={`w-14 h-14 rounded-xl bg-white p-1 cursor-pointer border-2 ${i === active ? 'border-brand-indigo' : 'border-slate-200'}`}
                >
                  <img src={src} alt="" className="w-full h-full object-contain" onError={(e) => handleImageError(e, 'Product')} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-6 flex flex-col gap-3">
          <p className="m-0 text-xs font-semibold text-brand-indigo uppercase tracking-wider">
            {product.categoryId?.name || 'Device'}
          </p>
          <h2 className="m-0 text-xl font-semibold text-slate-900 leading-snug pr-8">{product.name}</h2>

          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex items-center gap-1 bg-amber-50 border border-amber-200/60 px-2 py-0.5 rounded-full text-xs font-bold text-amber-700">
              <Star size={12} className="fill-amber-400 text-amber-400" /> {product.averageRating || '4.8'}
            </span>
            {inStock ? (
              <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> In Stock
              </span>
            ) : (
              <span className="text-xs font-semibold text-rose-500 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" /> Out of Stock
              </span>
            )}
          </div>

          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-2xl font-bold text-slate-900">{price}</span>
            {mrp && <span className="text-sm font-medium text-slate-400 line-through">{mrp}</span>}
            {product.discount > 0 && (
              <span className="bg-rose-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">-{product.discount}% OFF</span>
            )}
          </div>

          <p className="m-0 text-sm text-slate-600 leading-relaxed max-h-32 overflow-y-auto">
            {product.description || 'Premium high-performance device with latest technology features.'}
          </p>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="flex items-center gap-1 bg-slate-50 text-slate-600 text-xs font-medium px-2.5 py-1 rounded-lg border border-slate-200/60">
              <ShieldCheck size={12} className="text-brand-indigo" /> 1Yr Warranty
            </span>
            <span className="flex items-center gap-1 bg-slate-50 text-slate-600 text-xs font-medium px-2.5 py-1 rounded-lg border border-slate-200/60">
              <Cpu size={12} className="text-brand-indigo" /> Genuine
            </span>
          </div>

          <div className="mt-auto pt-3 flex gap-2">
            <button
              type="button"
              disabled={!inStock}
              onClick={(e) => { onAddToCart(e); }}
              className={`flex-1 h-11 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold border-0 transition-all ${
                inStock ? 'bg-brand-indigo text-white hover:opacity-90 cursor-pointer' : 'bg-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              <ShoppingCart size={16} /> Add to Cart
            </button>
            <Link
              to={`/product/${product._id}`}
              onClick={onClose}
              className="h-11 px-4 rounded-xl flex items-center justify-center gap-1.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 no-underline"
            >
              Full details <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ProductQuickView;
