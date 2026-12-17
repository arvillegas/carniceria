// Unified pricing calculator: Regular vs Mayoreo vs Ofertas

export function offerMatchesProduct(offer, product) {
  if (!offer || !product) return false;
  if (offer.scope === 'all') return true;
  if (offer.scope === 'product') return Number(offer.product_id) === Number(product.id);
  if (offer.scope === 'group') return offer.target_group === product.main_group;
  if (offer.scope === 'category') {
    return (offer.target_category || '').toLowerCase() === (product.category || '').toLowerCase();
  }
  return false;
}

export function computeOfferUnitPrice(offer, basePrice) {
  const regular = Number(basePrice || 0);
  const val = Number(offer.discount_value || 0);
  if (offer.offer_type === 'percentage') {
    return Number(Math.max(0, regular * (1 - val / 100)).toFixed(2));
  }
  if (offer.offer_type === 'fixed_price') {
    return Number(Math.max(0, Math.min(regular, val)).toFixed(2));
  }
  if (offer.offer_type === 'fixed_discount') {
    return Number(Math.max(0, regular - val).toFixed(2));
  }
  return regular;
}

export function formatOfferBadge(offer) {
  if (!offer) return '';
  if (offer.offer_type === 'percentage') return `-${Number(offer.discount_value)}%`;
  if (offer.offer_type === 'fixed_price') return `Oferta $${Number(offer.discount_value).toFixed(0)}`;
  if (offer.offer_type === 'fixed_discount') return `-$${Number(offer.discount_value).toFixed(0)}`;
  return 'OFERTA';
}

export function getDisplayOfferForProduct(product, activeOffers = []) {
  if (!product || !activeOffers?.length) return null;
  const matching = activeOffers.filter((o) => offerMatchesProduct(o, product));
  if (matching.length === 0) return null;

  let best = null;
  let bestPrice = Number(product.sale_price);
  for (const offer of matching) {
    const p = computeOfferUnitPrice(offer, product.sale_price);
    if (p < bestPrice) {
      bestPrice = p;
      best = { ...offer, preview_price: p };
    }
  }
  return best;
}

export function getBestUnitPricing(
  product,
  quantity,
  { customer = null, activeOffers = [], forceWholesale = false } = {}
) {
  const regular = Number(product.sale_price || 0);
  const qty = Number(quantity || 0);

  let bestPrice = regular;
  let tier = 'regular';
  let offerName = null;
  let label = '';

  // 1. Check Wholesale eligibility
  const hasWholesale =
    product.wholesale_price !== null &&
    product.wholesale_price !== undefined &&
    Number(product.wholesale_price) > 0 &&
    Number(product.wholesale_price) < regular;

  const isWholesaleCustomer =
    customer && (customer.customer_type === 'Mayorista' || customer.customer_type === 'Restaurante');
  const meetsWholesaleQty = qty >= Number(product.wholesale_min_qty || 5);

  if (hasWholesale && (forceWholesale || isWholesaleCustomer || meetsWholesaleQty)) {
    bestPrice = Number(product.wholesale_price);
    tier = 'mayoreo';
    label = isWholesaleCustomer
      ? `Mayoreo (${customer.customer_type})`
      : forceWholesale
      ? 'Mayoreo manual'
      : `Mayoreo (≥${Number(product.wholesale_min_qty || 5)} ${product.unit})`;
  }

  // 2. Check all active offers matching product & min_quantity
  for (const offer of activeOffers || []) {
    if (!offerMatchesProduct(offer, product)) continue;
    if (qty < Number(offer.min_quantity || 0)) continue;
    const offerPrice = computeOfferUnitPrice(offer, regular);
    if (offerPrice < bestPrice) {
      bestPrice = offerPrice;
      tier = 'oferta';
      offerName = offer.name;
      label = `Oferta: ${offer.name}`;
    }
  }

  return {
    unitPrice: Number(bestPrice.toFixed(2)),
    originalPrice: regular,
    tier,
    offerName,
    label,
    savingsPerUnit: Number(Math.max(0, regular - bestPrice).toFixed(2)),
    hasWholesaleAvailable: hasWholesale,
  };
}
