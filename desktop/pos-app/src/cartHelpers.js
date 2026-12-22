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

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * Pure calculation for shifting selected quantities of dishes from a source table order
 * onto a destination table order (empty or occupied), merging identical lines and
 * recalculating both bills with zero rupee drift.
 */
export function transferDishesBetweenOrders({
  sourceItems = [],
  transferQtyMap = {},
  destItems = [],
}) {
  const remainingSourceItems = [];
  const movedItems = [];

  (sourceItems || []).forEach((item, idx) => {
    const curQty = Math.max(0, Number(item.quantity || 0));
    const rate = Number(item.rate || 0);
    const moveQty = Math.max(0, Math.min(curQty, Math.floor(Number(transferQtyMap[idx] || 0))));
    const keepQty = curQty - moveQty;

    if (keepQty > 0) {
      remainingSourceItems.push({
        product_id: item.product_id,
        product_name: item.product_name,
        variant: item.variant || '',
        quantity: keepQty,
        rate,
        subtotal: r2(keepQty * rate),
      });
    }

    if (moveQty > 0) {
      movedItems.push({
        product_id: item.product_id,
        product_name: item.product_name,
        variant: item.variant || '',
        quantity: moveQty,
        rate,
        subtotal: r2(moveQty * rate),
      });
    }
  });

  const mergedDestItems = (destItems || []).map((item) => ({
    product_id: item.product_id,
    product_name: item.product_name,
    variant: item.variant || '',
    quantity: Number(item.quantity || 0),
    rate: Number(item.rate || 0),
    subtotal: r2(Number(item.quantity || 0) * Number(item.rate || 0)),
  }));

  movedItems.forEach((moved) => {
    const matchIdx = mergedDestItems.findIndex(
      (d) =>
        d.product_id === moved.product_id &&
        (d.variant || '') === (moved.variant || '') &&
        Number(d.rate) === Number(moved.rate)
    );
    if (matchIdx !== -1) {
      const nextQty = mergedDestItems[matchIdx].quantity + moved.quantity;
      mergedDestItems[matchIdx] = {
        ...mergedDestItems[matchIdx],
        quantity: nextQty,
        subtotal: r2(nextQty * Number(mergedDestItems[matchIdx].rate)),
      };
    } else {
      mergedDestItems.push({ ...moved });
    }
  });

  const movedSubtotal = r2(movedItems.reduce((sum, i) => sum + Number(i.subtotal || 0), 0));
  const remainingSourceTotal = r2(remainingSourceItems.reduce((sum, i) => sum + Number(i.subtotal || 0), 0));
  const newDestTotal = r2(mergedDestItems.reduce((sum, i) => sum + Number(i.subtotal || 0), 0));

  return {
    movedItems,
    remainingSourceItems,
    mergedDestItems,
    movedSubtotal,
    remainingSourceTotal,
    newDestTotal,
  };
}
