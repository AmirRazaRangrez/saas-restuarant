import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Search } from 'lucide-react';
import { getDishPortions } from './cartHelpers';

/**
 * Allows configuring per-dish & per-portion raw grocery ingredient deductions
 * used automatically when Inventory Mode is set to 'automatic'.
 */
export default function DishRecipeMapper({
  products = [],
  groceryItems = [],
  dishRecipes = [],
  onSaveRecipe,
  onDeleteRecipe,
}) {
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id ? String(products[0].id) : '');
  const [selectedVariant, setSelectedVariant] = useState('Full');
  const [ingredients, setIngredients] = useState([{ grocery_id: groceryItems[0]?.id ? String(groceryItems[0].id) : '', qty: '', unit: groceryItems[0]?.unit || 'kg' }]);
  const [recipeSearch, setRecipeSearch] = useState('');

  const activeProduct = useMemo(
    () => products.find((p) => String(p.id) === String(selectedProductId)) || products[0] || null,
    [products, selectedProductId]
  );

  const portions = useMemo(() => {
    const list = getDishPortions(activeProduct);
    return list.length > 0 ? list : [{ key: 'Full', label: 'Full Plate' }];
  }, [activeProduct]);

  const handleSelectDish = (pid) => {
    setSelectedProductId(pid);
    const prod = products.find((p) => String(p.id) === String(pid));
    const pList = getDishPortions(prod);
    const defaultVar = pList[0]?.key || 'Full';
    setSelectedVariant(defaultVar);
    hydrateExistingRecipe(pid, defaultVar);
  };

  const handleSelectVariant = (variantKey) => {
    setSelectedVariant(variantKey);
    hydrateExistingRecipe(selectedProductId || activeProduct?.id, variantKey);
  };

  const hydrateExistingRecipe = (pid, variantKey) => {
    const existing = dishRecipes.find(
      (r) => String(r.product_id) === String(pid) && String(r.variant || 'Full') === String(variantKey)
    );
    if (existing && Array.isArray(existing.ingredients) && existing.ingredients.length > 0) {
      setIngredients(
        existing.ingredients.map((ing) => ({
          grocery_id: String(ing.grocery_id),
          qty: String(ing.qty),
          unit: ing.unit || 'kg',
        }))
      );
    } else if (groceryItems.length > 0) {
      setIngredients([{ grocery_id: String(groceryItems[0].id), qty: '', unit: groceryItems[0].unit || 'kg' }]);
    } else {
      setIngredients([]);
    }
  };

  const addIngredientRow = () => {
    const first = groceryItems[0];
    setIngredients((prev) => [
      ...prev,
      { grocery_id: first ? String(first.id) : '', qty: '', unit: first?.unit || 'kg' },
    ]);
  };

  const updateIngredientRow = (idx, patch) => {
    setIngredients((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.grocery_id !== undefined && patch.unit === undefined) {
          const mat = groceryItems.find((g) => String(g.id) === String(patch.grocery_id));
          if (mat) next.unit = mat.unit || next.unit;
        }
        return next;
      })
    );
  };

  const handleSave = (e) => {
    e.preventDefault();
    if (!activeProduct) return;
    const validIngs = ingredients
      .map((row) => ({
        grocery_id: Number(row.grocery_id) || row.grocery_id,
        qty: parseFloat(row.qty),
        unit: row.unit || 'kg',
      }))
      .filter((row) => row.grocery_id && Number.isFinite(row.qty) && row.qty > 0);

    if (validIngs.length === 0) return;
    onSaveRecipe({
      product_id: activeProduct.id,
      product_name: activeProduct.name,
      variant: selectedVariant || 'Full',
      ingredients: validIngs,
    });
  };

  const unitChoices = (matUnit) => {
    const u = String(matUnit || '').toLowerCase();
    if (u === 'kg' || u === 'g') return ['g', 'kg'];
    if (u === 'ltr' || u === 'l' || u === 'ml') return ['ml', 'ltr'];
    return ['unit', 'pcs'];
  };

  const filteredRecipes = dishRecipes.filter((r) => {
    if (!recipeSearch.trim()) return true;
    const q = recipeSearch.trim().toLowerCase();
    return (
      String(r.product_name || '').toLowerCase().includes(q) ||
      String(r.variant || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="recipe-grid-layout">
      {/* Left: Configure Dish -> Raw Material Recipe */}
      <div className="settings-box" style={{ padding: '18px' }}>
        <h3 style={{ margin: '0 0 6px 0', fontSize: '1rem' }}>Configure Dish Grocery Deduction</h3>
        <p style={{ margin: '0 0 14px 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          Choose a dish and plate size (Full / Half / Custom), then specify exact raw materials to deduct when sold.
        </p>

        {groceryItems.length === 0 ? (
          <div style={{ padding: '20px', background: '#f8fafc', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Add raw grocery items in the <strong>Stock Levels</strong> tab first, then map them to dishes here.
          </div>
        ) : (
          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 150px', gap: '10px' }}>
              <div>
                <label className="form-label">Select Dish</label>
                <select
                  className="input-field"
                  value={activeProduct?.id || ''}
                  onChange={(e) => handleSelectDish(e.target.value)}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.serial_number} · {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="form-label">Portion</label>
                <select
                  className="input-field"
                  value={selectedVariant}
                  onChange={(e) => handleSelectVariant(e.target.value)}
                >
                  {portions.map((por) => (
                    <option key={por.key} value={por.key}>
                      {por.key} (₹{por.rate})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label className="form-label" style={{ margin: 0 }}>Raw Materials Consumed Per Plate</label>
                <button type="button" className="btn btn-secondary btn-xs" onClick={addIngredientRow}>
                  <Plus size={12} /> Add Material
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {ingredients.map((row, idx) => {
                  const mat = groceryItems.find((g) => String(g.id) === String(row.grocery_id));
                  const units = unitChoices(mat?.unit);
                  return (
                    <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 90px 76px auto', gap: '6px', alignItems: 'center' }}>
                      <select
                        className="input-field"
                        value={row.grocery_id}
                        onChange={(e) => updateIngredientRow(idx, { grocery_id: e.target.value })}
                        style={{ padding: '6px 8px', fontSize: '0.82rem' }}
                      >
                        {groceryItems.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.item_name} ({g.current_stock} {g.unit})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.001"
                        min="0.001"
                        className="input-field tabular-nums"
                        placeholder="Qty"
                        value={row.qty}
                        onChange={(e) => updateIngredientRow(idx, { qty: e.target.value })}
                        required
                        style={{ padding: '6px 8px', fontSize: '0.82rem' }}
                      />
                      <select
                        className="input-field"
                        value={row.unit}
                        onChange={(e) => updateIngredientRow(idx, { unit: e.target.value })}
                        style={{ padding: '6px 6px', fontSize: '0.82rem' }}
                      >
                        {units.map((u) => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-danger btn-xs"
                        onClick={() => setIngredients((prev) => prev.filter((_, i) => i !== idx))}
                        disabled={ingredients.length <= 1}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <button type="submit" className="btn btn-primary btn-sm">
              Save Dish Recipe ({selectedVariant})
            </button>
          </form>
        )}
      </div>

      {/* Right: Configured Automatic Recipes */}
      <div className="settings-box" style={{ padding: '18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '12px', flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, fontSize: '1rem' }}>Saved Recipes ({dishRecipes.length})</h3>
          <div className="search-input-wrapper" style={{ maxWidth: '210px' }}>
            <Search className="search-input-icon" size={14} />
            <input
              type="text"
              className="input-field search-input"
              placeholder="Filter recipe..."
              value={recipeSearch}
              onChange={(e) => setRecipeSearch(e.target.value)}
              style={{ paddingTop: '5px', paddingBottom: '5px', fontSize: '0.8rem' }}
            />
          </div>
        </div>

        <div style={{ maxHeight: '420px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {filteredRecipes.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '28px 12px', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              No dish recipes mapped yet. Configure one on the left.
            </div>
          ) : (
            filteredRecipes.map((rec) => (
              <div
                key={rec.id || `${rec.product_id}-${rec.variant}`}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  background: '#ffffff',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-main)' }}>
                    {rec.product_name}{' '}
                    <span className="badge badge-blue" style={{ fontSize: '0.68rem', marginLeft: '4px' }}>
                      {rec.variant || 'Full'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                    {(rec.ingredients || [])
                      .map((ing) => {
                        const mat = groceryItems.find((g) => String(g.id) === String(ing.grocery_id));
                        return `${mat ? mat.item_name : `Item #${ing.grocery_id}`}: ${ing.qty} ${ing.unit}`;
                      })
                      .join(' · ')}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => {
                      setSelectedProductId(String(rec.product_id));
                      setSelectedVariant(rec.variant || 'Full');
                      setIngredients(
                        (rec.ingredients || []).map((ing) => ({
                          grocery_id: String(ing.grocery_id),
                          qty: String(ing.qty),
                          unit: ing.unit || 'kg',
                        }))
                      );
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-xs"
                    onClick={() => onDeleteRecipe(rec.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
