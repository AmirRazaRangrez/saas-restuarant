/**
 * Switches a POS cart line item at `index` between 'Full' and 'Half' variants.
 * Recalculates rate and subtotal, and merges rows if the target variant already exists.
 */
export function switchPosCartVariant(cart, index, targetVariant) {
  if (!Array.isArray(cart) || index < 0 || index >= cart.length) return cart;
  const current = cart[index];
  if (!current?.product?.rate_half) return cart;
  if (current.variant === targetVariant) return cart;

  const newRate = targetVariant === 'Half'
    ? Number(current.product.rate_half)
    : Number(current.product.rate_full);

  const existingIdx = cart.findIndex(
    (item, idx) =>
      idx !== index &&
      item.product?.id === current.product.id &&
      item.variant === targetVariant
  );

  if (existingIdx !== -1) {
    return cart
      .map((item, idx) => {
        if (idx !== existingIdx) return item;
        const qty = item.quantity + current.quantity;
        return { ...item, quantity: qty, rate: newRate, subtotal: qty * newRate };
      })
      .filter((_, idx) => idx !== index);
  }

  return cart.map((item, idx) =>
    idx === index
      ? { ...item, variant: targetVariant, rate: newRate, subtotal: item.quantity * newRate }
      : item
  );
}

/**
 * Switches an ongoing-order item row between 'Full' and 'Half' using product metadata.
 * Merges rows cleanly when both variants of the same dish already exist.
 */
export function switchOngoingVariant(items, index, targetVariant, product) {
  if (!Array.isArray(items) || index < 0 || index >= items.length) return items;
  const current = items[index];
  if (!product?.rate_half || current.variant === targetVariant) return items;

  const newRate = targetVariant === 'Half'
    ? Number(product.rate_half)
    : Number(product.rate_full);

  const existingIdx = items.findIndex(
    (item, idx) =>
      idx !== index &&
      item.product_id === current.product_id &&
      item.variant === targetVariant
  );

  if (existingIdx !== -1) {
    return items
      .map((item, idx) => {
        if (idx !== existingIdx) return item;
        const qty = item.quantity + current.quantity;
        return { ...item, quantity: qty, rate: newRate, subtotal: qty * newRate };
      })
      .filter((_, idx) => idx !== index);
  }

  return items.map((item, idx) =>
    idx === index
      ? { ...item, variant: targetVariant, rate: newRate, subtotal: item.quantity * newRate }
      : item
  );
}
