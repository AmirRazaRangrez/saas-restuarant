import React, { useState, useEffect, useRef, useLayoutEffect, useCallback, useMemo } from 'react';
import { supabase } from './supabaseClient';
import { getPosContext, clearSettledRelayOnServer, refreshDbFromRestore, triggerImmediateWaiterCatalogSync, syncLocalPasswordsToCloud } from './localSupabase';
import { downloadSampleMenuExcel, exportMenuToExcel, parseMenuExcelBuffer } from './excelMenu';
import { DEMO_DEPARTMENTS } from './demoMenu';
import QRCode from 'qrcode';
import { switchPosCartVariant, switchOngoingVariant, transferDishesBetweenOrders, getDishPortions, getPortionRate, getKOTRemovedDiff, sortPrintItemsByPriority, computeAutomaticStockDeductions, buildUpiPaymentUri, repriceItemsForSection } from './cartHelpers';
import ReportsPanel from './ReportsPanel';
import CheckoutControls from './CheckoutControls';
import CustomerLookupFields from './CustomerLookupFields';
import DishRecipeMapper from './DishRecipeMapper';
import SectionRatesManager from './SectionRatesManager';
import KdsWaiterPanel from './KdsWaiterPanel';
import { computeBillTotals, formatSplitPaymentLabel, PAYMENT_MODES, round2, parseOrderPaymentBuckets } from './billingMath';
import logoImg from './assets/logo.png';
import {
  ShoppingBag, FolderMinus, CreditCard, BarChart2, History, Settings as SettingsIcon,
  Search, Plus, Minus, Trash2, ShieldAlert, Check, X, Printer, Filter, Calendar,
  ArrowRight, Download, Upload, FileSpreadsheet, RefreshCw, KeyRound, AlertTriangle, Layers, Carrot,
  Volume2, VolumeX, Lock, Package, Eye, Move, ArrowLeft, ArrowLeftRight, GripVertical, RotateCcw, Edit2, HardDrive, ChefHat, Clock, Star
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import PasswordModal, { hasSqlInjectionRisk } from './PasswordModal';

const matchSearchQuery = (product, query) => {
  if (!query) return true;
  const cleanQuery = query.trim().toLowerCase();
  const name = product.name.toLowerCase();
  const serial = product.serial_number.toLowerCase();

  // 1. Substring matches
  if (name.includes(cleanQuery) || serial.includes(cleanQuery)) return true;

  // 2. Acronym/Initials match, e.g., "c t m" or "ctm" for "Chicken Tikka Malai"
  const words = name.split(/\s+/).filter(Boolean);
  const queryLetters = cleanQuery.replace(/\s+/g, '');
  if (words.length >= queryLetters.length && queryLetters.length > 0) {
    const initials = words.map(w => w[0]).join('');
    if (initials.includes(queryLetters)) return true;

    let queryIdx = 0;
    for (let i = 0; i < words.length; i++) {
      if (words[i][0] === queryLetters[queryIdx]) {
        queryIdx++;
        if (queryIdx === queryLetters.length) return true;
      }
    }
  }
  return false;
};

const FOOD_TYPE_OPTIONS = ['All', 'Veg', 'Non-Veg', 'Egg'];

const FoodTypeMark = ({ type, className = '' }) => {
  const clean = String(type || 'Veg').trim();
  const variantClass = clean === 'Non-Veg' ? 'diet-mark-nonveg' : clean === 'Egg' ? 'diet-mark-egg' : 'diet-mark-veg';
  return (
    <span className={`diet-mark ${variantClass} ${className}`.trim()} title={clean} aria-label={clean}>
      <span className="diet-mark-dot" />
    </span>
  );
};

const DietFilterBar = ({ value, onChange }) => (
  <div className="diet-filter-bar" role="group" aria-label="Filter dishes by food type">
    {FOOD_TYPE_OPTIONS.map(opt => {
      const cls = opt === 'Veg' ? 'diet-pill-veg' : opt === 'Non-Veg' ? 'diet-pill-nonveg' : opt === 'Egg' ? 'diet-pill-egg' : '';
      return (
        <button
          key={opt}
          type="button"
          className={`diet-filter-pill ${cls} ${value === opt ? 'active' : ''}`}
          onClick={() => onChange(opt)}
        >
          {opt !== 'All' && <FoodTypeMark type={opt} />}
          <span>{opt}</span>
        </button>
      );
    })}
  </div>
);

const filterPosProducts = (list, deptFilter, foodTypeFilter, query) =>
  list.filter(p => {
    if (deptFilter === 'Best Sellers' && !p.is_best_selling) return false;
    if (deptFilter !== 'All' && deptFilter !== 'Best Sellers' && (p.department || 'General') !== deptFilter) return false;
    if (foodTypeFilter && foodTypeFilter !== 'All' && (p.food_type || 'Veg') !== foodTypeFilter) return false;
    return matchSearchQuery(p, query);
  });

const PosProductCard = ({ product, sectionName = '', isSelected = false, isClicked = false, inCartQty = 0, cardIndex = 0, onAdd }) => {
  const fullRate = getPortionRate(product, 'Full', sectionName);
  const hasSecOverride = Boolean(
    sectionName &&
    product?.section_rates &&
    Object.keys(product.section_rates).some(k => k.trim().toLowerCase() === String(sectionName).trim().toLowerCase())
  );
  return (
    <div
      role="button"
      tabIndex={0}
      data-product-idx={cardIndex}
      onClick={onAdd}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onAdd();
        }
      }}
      className={`product-fast-card ${product.is_best_selling ? 'best-seller-card' : ''} ${inCartQty > 0 ? 'in-cart-card' : ''} ${isSelected ? 'keyboard-selected-card' : ''} ${isClicked ? 'card-clicked' : ''}`}
    >
      <div className="product-fast-card-header">
        <div className="product-card-top-row">
          <FoodTypeMark type={product.food_type} className="product-fast-diet" />
          <span className="product-fast-serial">
            {product.is_best_selling && <Star size={9} style={{ marginRight: '3px', color: 'var(--primary)', verticalAlign: 'middle', fill: 'var(--primary)' }} />}
            {product.serial_number}
            {inCartQty > 0 && <span className="product-cart-qty-badge">{inCartQty}×</span>}
          </span>
        </div>
        <span className="product-fast-name">{product.name}</span>
      </div>
      <div className="product-price-footer">
        <span className="product-price-main" title={hasSecOverride ? `${sectionName} section rate applied` : undefined}>
          ₹{fullRate}
        </span>
      </div>
    </div>
  );
};

const PosCartItemRow = ({ item, index, sectionName = '', onAdjustQty, onSwitchVariant }) => {
  const portions = getDishPortions(item.product, sectionName);
  const hasMultiple = portions.length > 1;
  return (
    <div className="cart-item-row">
      <div className="cart-item-info">
        <span className="cart-item-name">{item.product.name}</span>
        {hasMultiple ? (
          <div className="cart-variant-toggle" style={{ flexWrap: 'wrap' }}>
            {portions.map((por) => {
              const isActive = (item.variant || 'Full') === por.key;
              return (
                <button
                  key={por.key}
                  type="button"
                  className={`cart-variant-btn ${isActive ? 'active' : ''}`}
                  onClick={() => onSwitchVariant(index, por.key)}
                >
                  {por.shortLabel} ₹{por.rate}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="cart-item-subtext">
            <span>₹{item.rate} each</span>
          </div>
        )}
      </div>
      <div className="cart-item-actions">
        <button className="cart-qty-btn" onClick={() => onAdjustQty(index, -1)}>-</button>
        <span style={{ minWidth: '20px', textAlign: 'center' }}>{item.quantity}</span>
        <button className="cart-qty-btn" onClick={() => onAdjustQty(index, 1)}>+</button>
        <Trash2 size={14} style={{ color: 'var(--danger)', cursor: 'pointer', marginLeft: '10px' }} onClick={() => onAdjustQty(index, -item.quantity)} />
      </div>
      <div className="cart-item-price">₹{item.subtotal}</div>
    </div>
  );
};

const isParcel = (section) => {
  if (!section) return false;
  const clean = section.trim().toLowerCase();
  return clean === 'par' || clean === 'parcel' || clean === 'parcle' || clean.startsWith('par');
};

// Stable print function — call after DOM has painted the print template
const doPrint = () => {
  if (window.electronAPI && typeof window.electronAPI.printSilent === 'function') {
    window.electronAPI.printSilent();
  } else {
    window.print();
  }
};

export default function AdminPanel({ onLogout }) {
  const posContext = getPosContext();
  const isPlan2 = posContext?.planTier === 'pos_waiter_kds';
  const isDemoMode = false;
  // 100% local PC disk storage: always available offline & online
  const isAvailable = useCallback(() => true, []);

  const [restaurantProfile, setRestaurantProfile] = useState({
    restaurant_name: posContext?.restaurantName || 'Dominal Restaurant',
    restaurant_phone: posContext?.outletPhone || posContext?.ownerPhone || '',
    restaurant_address: [posContext?.outletAddress, posContext?.outletCity].filter(Boolean).join(', '),
    restaurant_gstin: posContext?.outletGstin || '',
    receipt_footer: posContext?.outletFooter || 'Thank you, Visit Again!'
  });
  const [newWaiterForm, setNewWaiterForm] = useState({ name: '', mobile: '', passkey: '1234' });
  const excelInputRef = useRef(null);

  // Transparent print logo cache
  const [logoDataUrl, setLogoDataUrl] = useState(null);

  useEffect(() => {
    const img = new Image();
    img.src = logoImg;
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);

        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imgData.data;

        // Loop through all pixels and make black pixels transparent
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          // Match black background pixels (color values below 45 threshold)
          if (r < 45 && g < 45 && b < 45) {
            data[i + 3] = 0; // set alpha to transparent
          }
        }

        ctx.putImageData(imgData, 0, 0);
        setLogoDataUrl(canvas.toDataURL());
      } catch (err) {
        console.error("Error processing logo image:", err);
      }
    };
  }, []);

  // Collapsible sidebar
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // Active Navigation Tab
  const [activeTab, setActiveTab] = useState('billing'); // 'billing', 'grocery', 'expenses', 'revenue', 'history', 'settings'

  // Security Locks for Expenses, Revenue, History
  const [unlockedTabs, setUnlockedTabs] = useState({
    expenses: false,
    revenue: false,
    history: false
  });
  const [securityModalTab, setSecurityModalTab] = useState(null); // which tab is trying to open
  const [passwordInput, setPasswordInput] = useState('');
  const [securityError, setSecurityError] = useState(false);
  const [isOwnerModalOpen, setIsOwnerModalOpen] = useState(false);
  const [pendingTabName, setPendingTabName] = useState(null);

  // Settings state
  const [tables, setTables] = useState([]);
  const [sections, setSections] = useState([]);
  const [adminPassword, setAdminPassword] = useState('1234');
  const [newTableInput, setNewTableInput] = useState('');
  const [newSectionInput, setNewSectionInput] = useState('');

  // Products CRUD State
  const [products, setProducts] = useState([]);
  const [editingProduct, setEditingProduct] = useState(null);
  const [productForm, setProductForm] = useState({ name: '', department: 'General', food_type: 'Veg', serial_number: '', rate_full: '', rate_half: '', custom1_label: '', custom1_rate: '', custom2_label: '', custom2_rate: '', section_rates: {}, is_best_selling: false, print_kot: true });
  const [pricingMode, setPricingMode] = useState('single'); // 'single' or 'double'
  const [activeDepartmentFilter, setActiveDepartmentFilter] = useState('All');
  const [activeFoodTypeFilter, setActiveFoodTypeFilter] = useState('All');
  const [departmentsList, setDepartmentsList] = useState([...DEMO_DEPARTMENTS]);
  const [departmentPriorities, setDepartmentPriorities] = useState({});
  const [newDeptInput, setNewDeptInput] = useState('');
  const [menuMgrCategory, setMenuMgrCategory] = useState('All');
  const [menuMgrSearch, setMenuMgrSearch] = useState('');
  const [menuMgrFoodFilter, setMenuMgrFoodFilter] = useState('All');
  const [isDishModalOpen, setIsDishModalOpen] = useState(false);
  const [showModalQuickDept, setShowModalQuickDept] = useState(false);
  const [modalQuickDeptInput, setModalQuickDeptInput] = useState('');
  const [categoryDeleteModal, setCategoryDeleteModal] = useState(null); // { name, count, step: 1 | 2 }
  const [dishDeleteModal, setDishDeleteModal] = useState(null); // product object to confirm delete
  const [selectedMenuDishIds, setSelectedMenuDishIds] = useState([]);
  const [bulkDishDeleteModal, setBulkDishDeleteModal] = useState(null); // array of products for bulk delete confirm
  const [cancelledKotChoiceModal, setCancelledKotChoiceModal] = useState(null); // taken-back KOT choice prompt
  const [focusedDashboardIdx, setFocusedDashboardIdx] = useState(0);
  const tableJumpBufferRef = useRef('');
  const tableJumpTimerRef = useRef(null);
  const [portionPickerState, setPortionPickerState] = useState(null); // { product, mode: 'pos' | 'ongoing' }
  const [taxConfig, setTaxConfig] = useState({ gst_enabled: false, gst_rate: 5, gst_mode: 'exclusive' });
  const [paymentFees, setPaymentFees] = useState({ cash: 0, upi: 0, card: 1.8 });
  const [inventoryMode, setInventoryMode] = useState('manual'); // 'manual' | 'automatic'
  const [grocerySubTab, setGrocerySubTab] = useState('stock'); // 'stock' | 'recipes'
  const [dishRecipes, setDishRecipes] = useState([]);
  const [upiConfig, setUpiConfig] = useState({ upi_mobile_or_id: '', upi_handle: '@ybl', upi_payee_name: '' });
  const [defaultContainerCharge, setDefaultContainerCharge] = useState(0);
  const [containerCharge, setContainerCharge] = useState('');
  const [customers, setCustomers] = useState([]);
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [orderEntryMode, setOrderEntryMode] = useState('dinein'); // 'dinein' | 'parcel' | 'takeaway'
  const [preBilledTablePrompt, setPreBilledTablePrompt] = useState(null); // activeOrder for Edit vs Settle modal
  const [expenseCategories, setExpenseCategories] = useState(['Grocery', 'Staff', 'Gas & Fuel', 'Utilities', 'Maintenance', 'Other']);
  const [settingsObj, setSettingsObj] = useState({});

  // POS / Cart State
  const [selectedTable, setSelectedTable] = useState('');
  const [tableSuffix, setTableSuffix] = useState(''); // Split table suffix (A, B, C, D)
  const [selectedSection, setSelectedSection] = useState('FAM');
  const [posSearch, setPosSearch] = useState('');
  const [posCart, setPosCart] = useState([]);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [selectedProductIndex, setSelectedProductIndex] = useState(0);

  useEffect(() => {
    setSelectedProductIndex(0);
  }, [posSearch]);

  const [paymentMethod, setPaymentMethod] = useState('Cash'); // 'Cash', 'UPI', 'Card', 'Split', 'No Charge (NC)'
  const [splitCashAmount, setSplitCashAmount] = useState('');
  const [splitOnlineAmount, setSplitOnlineAmount] = useState('');
  const [splitCardAmount, setSplitCardAmount] = useState('');
  const [discountType, setDiscountType] = useState('flat'); // 'flat' | 'percent'
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [ncReason, setNcReason] = useState('Owner Hospitality');
  const [orderPax, setOrderPax] = useState('2');
  const [cancelReason, setCancelReason] = useState('Customer Left / Requested');
  const [waiterList, setWaiterList] = useState([]);
  const [selectedWaiterId, setSelectedWaiterId] = useState('');
  const [clickedFeedback, setClickedFeedback] = useState(null); // { id, variant }
  const triggerClickFeedback = (productId, variant) => {
    setClickedFeedback({ id: productId, variant });
    setTimeout(() => {
      setClickedFeedback(null);
    }, 150);
  };

  // Waiter Order Request Approvals State
  const [pendingOrders, setPendingOrders] = useState([]);
  const [incomingOrderModal, setIncomingOrderModal] = useState(null); // order object being reviewed

  // Thermal Printing States
  const [printBillData, setPrintBillData] = useState(null);
  const [printKOTData, setPrintKOTData] = useState(null);
  // Ref to track which print is queued: 'bill' | 'kot' | null
  const pendingPrintRef = useRef(null);
  const printQueueRef = useRef([]);
  // Ref to prevent double-print
  const isPrintingRef = useRef(false);

  // Grocery Inventory State
  const [groceryItems, setGroceryItems] = useState([]);
  const [editingGrocery, setEditingGrocery] = useState(null);
  const [groceryForm, setGroceryForm] = useState({ item_name: '', unit: 'kg', current_stock: '', threshold_red: '', threshold_yellow: '', grocery_group: 'Grocery' });
  const [groceryGroups, setGroceryGroups] = useState(['Bakery', 'Dairy', 'Vegetables', 'Grocery']);
  const [newGroceryGroupInput, setNewGroceryGroupInput] = useState('');
  const [selectedGroceryGroupTab, setSelectedGroceryGroupTab] = useState('All');
  const [addedStockInputs, setAddedStockInputs] = useState({}); // { [itemId]: string }
  const [showGroceryModal, setShowGroceryModal] = useState(false);
  const [pdfFilterRed, setPdfFilterRed] = useState(true);
  const [pdfFilterYellow, setPdfFilterYellow] = useState(true);
  const [printGroceryData, setPrintGroceryData] = useState(null);

  // Expenses State
  const [expenses, setExpenses] = useState([]);
  const [expenseForm, setExpenseForm] = useState({ expense_name: '', amount: '', payment_type: 'Cash', category: 'Grocery' });

  // Revenue & Analytics State
  const [revenueOrders, setRevenueOrders] = useState([]);
  const [allReportOrders, setAllReportOrders] = useState([]);
  const [revenueExpenses, setRevenueExpenses] = useState([]);
  const [dishFilter, setDishFilter] = useState('');
  const [revenueSectionFilter, setRevenueSectionFilter] = useState('all');
  const [revenuePaymentFilter, setRevenuePaymentFilter] = useState('all');
  const [revenueTokenFilter, setRevenueTokenFilter] = useState('');

  // History State
  const [historyRange, setHistoryRange] = useState({
    start: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0]
  });
  const [historyDays, setHistoryDays] = useState([]);
  const [selectedHistoryDay, setSelectedHistoryDay] = useState(null); // inspect a day

  // Ongoing Tables States
  const [ongoingOrders, setOngoingOrders] = useState([]);
  const [selectedOngoingOrder, setSelectedOngoingOrder] = useState(null);
  const [ongoingOrderItems, setOngoingOrderItems] = useState([]);
  const [originalOrderItems, setOriginalOrderItems] = useState([]);
  const [ownerPassword, setOwnerPassword] = useState('1234');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [showOwnerPass, setShowOwnerPass] = useState(false);
  const [isOwnerUnlocked, setIsOwnerUnlocked] = useState(false);
  const autoCashSettleRef = useRef(false);
  const [reportsOpenNonce, setReportsOpenNonce] = useState(0);
  const [settingsSubTab, setSettingsSubTab] = useState('menu');

  // Custom visual table layout states
  const [tableSections, setTableSections] = useState([]);
  const [editingSectionName, setEditingSectionName] = useState(null);
  const [renameSectionInput, setRenameSectionInput] = useState('');
  const [addingTableSection, setAddingTableSection] = useState(null);
  const [newTableNameInput, setNewTableNameInput] = useState('');
  const [editingTableObj, setEditingTableObj] = useState(null);
  const [isAddingSectionInline, setIsAddingSectionInline] = useState(false);
  const [newSectionNameInput, setNewSectionNameInput] = useState('');
  const [transferDishModal, setTransferDishModal] = useState(null); // { sourceOrderId, qtyByIdx, destKey }
  const [isTransferringDish, setIsTransferringDish] = useState(false);
  const [activeOrderTable, setActiveOrderTable] = useState(null);
  const [activeOrderSection, setActiveOrderSection] = useState('');
  const [eyePreviewOrder, setEyePreviewOrder] = useState(null);

  // Parcel states
  const [parcelActiveTab, setParcelActiveTab] = useState('active');
  const [activeParcelId, setActiveParcelId] = useState(null);
  const [eyePreviewParcel, setEyePreviewParcel] = useState(null);
  const [directCheckoutOrder, setDirectCheckoutOrder] = useState(null);
  const [showAddSection, setShowAddSection] = useState(false);
  const [ongoingProductSearch, setOngoingProductSearch] = useState('');
  // In-app cancel order confirm modal (replaces window.confirm to avoid focus loss)
  const [cancelConfirmOrder, setCancelConfirmOrder] = useState(null); // holds single order to cancel
  // Multi-order selection & bulk cancellation states
  const [selectedOrderIds, setSelectedOrderIds] = useState([]);
  const [bulkCancelConfirmList, setBulkCancelConfirmList] = useState(null);
  const [isBatchCancelMode, setIsBatchCancelMode] = useState(false);
  // Auto-reset previous day orders state
  const [autoResetOrders, setAutoResetOrders] = useState(true);
  const [isAutoResetting, setIsAutoResetting] = useState(false);

  // Admin Move Table Functionality
  const [isAdminMoveMode, setIsAdminMoveMode] = useState(false);
  const [adminDraggedTable, setAdminDraggedTable] = useState(null);
  const [adminDragOverTarget, setAdminDragOverTarget] = useState(null);
  const [adminTapSourceTable, setAdminTapSourceTable] = useState(null); // { table, section }
  const [adminMoveModalData, setAdminMoveModalData] = useState(null); // { sourceTable, destTable, sourceSection, destSection, isDestOccupied }
  const [isExecutingAdminMove, setIsExecutingAdminMove] = useState(false);

  const [syncCount, setSyncCount] = useState(0);
  // Stable ref — replaces unreliable window.isSyncingAdminQueue global
  const isSyncingRef = useRef(false);
  // Ref for debounced refreshAll timer
  const refreshTimerRef = useRef(null);
  // Stable ref to always point to latest fetch callbacks (avoids stale closure in debouncer)
  const refreshFnsRef = useRef(null);

  // Debounced batch-refresh: consolidates multiple fetch calls fired after a single action.
  // Uses a ref to always call the latest version of each fetch function.
  const refreshAll = () => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      if (refreshFnsRef.current) {
        refreshFnsRef.current.fetchOngoingOrders();
        refreshFnsRef.current.fetchRevenueData();
        refreshFnsRef.current.fetchHistoryData();
      }
    }, 350);
  };

  function queueOfflineAction(action) {
    if (isDemoMode) return; // In demo mode, changes are already saved immediately in local mockSupabase!
    try {
      const queue = JSON.parse(localStorage.getItem('chowpati_admin_sync_queue') || '[]');
      queue.push(action);
      localStorage.setItem('chowpati_admin_sync_queue', JSON.stringify(queue));
      setSyncCount(queue.length);
      setTimeout(() => {
        runAdminSyncQueue();
      }, 500);
    } catch (e) {
      console.error("Failed to queue offline action:", e);
    }
  }

  async function runAdminSyncQueue() {
    if (isDemoMode) return; // In demo mode, live client queue is completely bypassed
    if (isSyncingRef.current) return;
    if (!navigator.onLine) {
      try {
        const q = JSON.parse(localStorage.getItem('chowpati_admin_sync_queue') || '[]');
        setSyncCount(q.length);
      } catch (e) { }
      return;
    }

    let queue = [];
    try {
      queue = JSON.parse(localStorage.getItem('chowpati_admin_sync_queue') || '[]');
    } catch (e) {
      console.error("Error reading sync queue:", e);
      return;
    }

    if (queue.length === 0) {
      setSyncCount(0);
      return;
    }

    isSyncingRef.current = true;
    setSyncCount(queue.length);

    const localIdMap = JSON.parse(localStorage.getItem('chowpati_local_id_map') || '{}');
    const remainingQueue = [...queue];

    try {
      while (remainingQueue.length > 0) {
        const task = remainingQueue[0];
        console.log("Syncing offline task:", task.type, task);

        if (!navigator.onLine) {
          throw new Error("Went offline during sync");
        }

        if (task.type === 'CREATE_ORDER') {
          let parentId = task.order.parent_order_id;
          if (parentId && parentId.startsWith('local_')) {
            parentId = localIdMap[parentId] || null;
          }

          const { data: newOrder, error: orderErr } = await supabase
            .from('orders')
            .insert({
              ...task.order,
              parent_order_id: parentId
            })
            .select()
            .single();

          if (orderErr) throw orderErr;

          localIdMap[task.localId] = newOrder.id;

          const itemsToInsert = task.items.map(item => ({
            order_id: newOrder.id,
            product_id: item.product_id,
            product_name: item.product_name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal
          }));

          const { error: itemsErr } = await supabase
            .from('order_items')
            .insert(itemsToInsert);

          if (itemsErr) throw itemsErr;

        } else if (task.type === 'UPDATE_ORDER') {
          let orderId = task.orderId;
          if (orderId && orderId.startsWith('local_')) {
            orderId = localIdMap[orderId];
          }

          if (orderId) {
            const { error: deleteErr } = await supabase
              .from('order_items')
              .delete()
              .eq('order_id', orderId);

            if (deleteErr) throw deleteErr;

            const itemsToInsert = task.items.map(item => ({
              order_id: orderId,
              product_id: item.product_id,
              product_name: item.product_name,
              variant: item.variant,
              quantity: item.quantity,
              rate: item.rate,
              subtotal: item.subtotal
            }));

            const { error: insertErr } = await supabase
              .from('order_items')
              .insert(itemsToInsert);

            if (insertErr) throw insertErr;

            const { error: updateErr } = await supabase
              .from('orders')
              .update({ total_amount: task.total_amount })
              .eq('id', orderId);

            if (updateErr) throw updateErr;
          }

        } else if (task.type === 'COMPLETE_ORDER') {
          let orderId = task.orderId;
          if (orderId && orderId.startsWith('local_')) {
            orderId = localIdMap[orderId];
          }

          if (orderId) {
            const { error: completeErr } = await supabase
              .from('orders')
              .update({
                status: 'completed',
                payment_method: task.payment_method,
                order_date: task.order_date
              })
              .eq('id', orderId);

            if (completeErr) throw completeErr;
          }

        } else if (task.type === 'CREATE_EXPENSE') {
          const { data: newExpense, error: expenseErr } = await supabase
            .from('expenses')
            .insert(task.expense)
            .select()
            .single();

          if (expenseErr) throw expenseErr;

          localIdMap[task.localId] = newExpense.id;

        } else if (task.type === 'DELETE_EXPENSE') {
          let id = task.id;
          if (id && id.startsWith('local_')) {
            id = localIdMap[id];
          }

          if (id) {
            const { error: deleteErr } = await supabase
              .from('expenses')
              .delete()
              .eq('id', id);

            if (deleteErr) throw deleteErr;
          }

        } else if (task.type === 'CREATE_GROCERY') {
          const { data: newGrocery, error: groceryErr } = await supabase
            .from('grocery_inventory')
            .insert(task.payload)
            .select()
            .single();

          if (groceryErr) throw groceryErr;

          localIdMap[task.localId] = newGrocery.id;

        } else if (task.type === 'UPDATE_GROCERY') {
          let id = task.id;
          if (id && id.startsWith('local_')) {
            id = localIdMap[id];
          }

          if (id) {
            const { error: updateErr } = await supabase
              .from('grocery_inventory')
              .update(task.payload)
              .eq('id', id);

            if (updateErr) throw updateErr;
          }

        } else if (task.type === 'DELETE_GROCERY') {
          let id = task.id;
          if (id && id.startsWith('local_')) {
            id = localIdMap[id];
          }

          if (id) {
            const { error: deleteErr } = await supabase
              .from('grocery_inventory')
              .delete()
              .eq('id', id);

            if (deleteErr) throw deleteErr;
          }
        } else if (task.type === 'CANCEL_ORDER') {
          let orderId = task.orderId;
          if (orderId && orderId.startsWith('local_')) {
            orderId = localIdMap[orderId];
          }

          if (orderId) {
            const { error: cancelErr } = await supabase
              .from('orders')
              .update({ status: 'rejected' })
              .eq('id', orderId);

            if (cancelErr) throw cancelErr;
          }
        }

        remainingQueue.shift();
        localStorage.setItem('chowpati_admin_sync_queue', JSON.stringify(remainingQueue));
        localStorage.setItem('chowpati_local_id_map', JSON.stringify(localIdMap));
        setSyncCount(remainingQueue.length);
      }

      fetchOngoingOrders();
      fetchGrocery();
      fetchExpenses();
      fetchRevenueData();
      fetchHistoryData();

    } catch (error) {
      console.error("Queue synchronization paused/failed:", error);
    } finally {
      isSyncingRef.current = false;
    }
  }

  // Clock stored in a ref to avoid 1-sec re-renders of the whole AdminPanel
  const clockRef = useRef(new Date().toLocaleTimeString());
  const [clockTick, setClockTick] = useState(0); // increments only to update clock display
  const [netStatus, setNetStatus] = useState({ online: true, speed: '4G', downlink: 10, color: 'green' });
  const [networkAlert, setNetworkAlert] = useState(null); // { type: 'error' | 'success', message: '...' }
  const alertTimeoutRef = useRef(null);
  const prevNetStatusRef = useRef({ online: true, slow: false });

  const triggerNetworkAlert = (type, message) => {
    if (alertTimeoutRef.current) clearTimeout(alertTimeoutRef.current);
    setNetworkAlert({ type, message });
    alertTimeoutRef.current = setTimeout(() => {
      setNetworkAlert(null);
    }, 6000);
  };

  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('sound_enabled') !== 'false');

  const toggleSound = () => {
    setSoundEnabled(prev => {
      const newVal = !prev;
      localStorage.setItem('sound_enabled', String(newVal));
      if (!newVal) {
        try {
          window.speechSynthesis.cancel();
        } catch (e) {
          console.error("Speech cancellation error:", e);
        }
      }
      return newVal;
    });
  };

  useEffect(() => {
    if (!selectedOngoingOrder) {
      setShowAddSection(false);
    }
  }, [selectedOngoingOrder]);

  useEffect(() => {
    const clockTimer = setInterval(() => {
      clockRef.current = new Date().toLocaleTimeString();
      setClockTick(t => t + 1);
    }, 1000);

    const updateNetStatus = () => {
      const isOnline = navigator.onLine;
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      let isSlow = false;

      if (isOnline && conn) {
        const downlink = conn.downlink || 0;
        const effectiveType = conn.effectiveType || '4g';
        if (effectiveType.includes('2g') || effectiveType.includes('3g') || downlink < 2) {
          isSlow = true;
        }
      }

      const prev = prevNetStatusRef.current;
      if (isOnline && !prev.online && isPlan2) {
        triggerNetworkAlert('success', 'Internet connected — Waiter Relay synced.');
        void triggerImmediateWaiterCatalogSync();
      }
      prevNetStatusRef.current = { online: isOnline, slow: isSlow };

      if (!isOnline) {
        setNetStatus({ online: false, speed: 'Local PC', downlink: 0, color: isPlan2 ? 'yellow' : 'green' });
        return;
      }

      if (conn) {
        const downlink = conn.downlink || 0;
        const effectiveType = conn.effectiveType || '4g';
        setNetStatus({
          online: true,
          speed: effectiveType.toUpperCase(),
          downlink: downlink,
          color: isSlow ? 'yellow' : 'green'
        });
      } else {
        setNetStatus({ online: true, speed: 'Online', downlink: null, color: 'green' });
      }
    };

    updateNetStatus();

    window.addEventListener('online', updateNetStatus);
    window.addEventListener('offline', updateNetStatus);
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn) {
      conn.addEventListener('change', updateNetStatus);
    }

    // Run sync queue on mount
    runAdminSyncQueue();

    // Regular sync check fallback
    const syncInterval = setInterval(() => {
      runAdminSyncQueue();
    }, 15000);

    return () => {
      clearInterval(clockTimer);
      clearInterval(syncInterval);
      window.removeEventListener('online', updateNetStatus);
      window.removeEventListener('offline', updateNetStatus);
      if (conn) {
        conn.removeEventListener('change', updateNetStatus);
      }
      if (alertTimeoutRef.current) clearTimeout(alertTimeoutRef.current);
    };
  }, []);

  // Refs for POS
  const posSearchInputRef = useRef(null);

  // ─── Reliable Print System ────────────────────────────────────────────
  // useLayoutEffect fires after DOM paint, ensuring the thermal template is
  // fully rendered before we open the print dialog (fixes blank/lag issue).
  const enqueuePrintJobs = (jobs = []) => {
    const valid = (jobs || []).filter((j) => j && (j.type === 'bill' || j.type === 'kot') && j.data);
    if (valid.length === 0) return;

    const triggerJob = (job) => {
      pendingPrintRef.current = job.type;
      if (job.type === 'bill') setPrintBillData(job.data);
      else setPrintKOTData(job.data);
    };

    if (isPrintingRef.current || printBillData || printKOTData) {
      printQueueRef.current.push(...valid);
      return;
    }

    const [first, ...rest] = valid;
    if (rest.length > 0) {
      printQueueRef.current.push(...rest);
    }
    triggerJob(first);
  };

  useLayoutEffect(() => {
    if (!printBillData && !printKOTData) return;
    if (isPrintingRef.current) return;
    isPrintingRef.current = true;

    const clearPrintData = () => {
      if (pendingPrintRef.current === 'bill') setPrintBillData(null);
      if (pendingPrintRef.current === 'kot') setPrintKOTData(null);
      pendingPrintRef.current = null;
      isPrintingRef.current = false;
      if (window.electronAPI && typeof window.electronAPI.removePrintDoneListener === 'function') {
        window.electronAPI.removePrintDoneListener();
      }
      if (printQueueRef.current.length > 0) {
        const nextJob = printQueueRef.current.shift();
        setTimeout(() => {
          pendingPrintRef.current = nextJob.type;
          if (nextJob.type === 'bill') setPrintBillData(nextJob.data);
          else setPrintKOTData(nextJob.data);
        }, 160);
      }
    };

    const isElectron = window.electronAPI && typeof window.electronAPI.printSilent === 'function';

    if (isElectron) {
      // Electron: listen for the 'print-done' IPC reply before clearing
      if (typeof window.electronAPI.onPrintDone === 'function') {
        window.electronAPI.onPrintDone(() => {
          clearPrintData();
        });
      }
      // For Electron silent print — no visible dialog, call immediately (no RAF needed)
      doPrint();
    } else {
      // Browser: standard afterprint event fires when dialog closes
      const handleAfterPrint = () => {
        window.removeEventListener('afterprint', handleAfterPrint);
        clearPrintData();
      };
      window.addEventListener('afterprint', handleAfterPrint);
      // Give the browser one extra frame to flush layout then print
      const raf = requestAnimationFrame(() => {
        doPrint();
      });
      return () => {
        cancelAnimationFrame(raf);
      };
    }
  }, [printBillData, printKOTData]);
  // ─────────────────────────────────────────────────────────────────────


  // Load Settings and Initial Data
  useEffect(() => {
    fetchSettings();
    fetchProducts();
    fetchWaiters();
    fetchGrocery();
    fetchDishRecipes();
    fetchCustomers();
    fetchExpenses();
    fetchRevenueData();
    fetchHistoryData();
    fetchOngoingOrders();
  }, []);

  // Overnight 4:00 AM Auto-Reset on App Mount and Next-Day Rollover
  useEffect(() => {
    if (autoResetOrders) {
      checkAndAutoResetPreviousDayOrders();
    }

    let lastDate = getLocalDateString();
    const dateInterval = setInterval(() => {
      const currentDate = getLocalDateString();
      const istNow = new Date(Date.now() + 330 * 60 * 1000);
      const istHour = istNow.getUTCHours();
      if (currentDate !== lastDate && istHour >= 4) {
        lastDate = currentDate;
        if (autoResetOrders) {
          checkAndAutoResetPreviousDayOrders();
        }
      }
    }, 60000);

    return () => clearInterval(dateInterval);
  }, [autoResetOrders]);

  // Listen to Local Disk Realtime Events (including Plan 2 incoming Waiter Relay orders)
  useEffect(() => {
    fetchPendingOrders();
    fetchOngoingOrders();

    const ordersChannel = supabase
      .channel('admin_orders_listener')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'orders' },
        (payload) => {
          if (payload.new.status === 'pending') {
            playAudioNotification();
            fetchPendingOrders();
            // Fetch order items to populate popup modal
            const fetchItems = async () => {
              const { data: items } = await supabase
                .from('order_items')
                .select('*')
                .eq('order_id', payload.new.id);

              setIncomingOrderModal({
                ...payload.new,
                order_items: items || []
              });
            };
            fetchItems();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders' },
        (payload) => {
          fetchPendingOrders();
          fetchOngoingOrders();
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'settings' },
        () => {
          fetchSettings();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ordersChannel);
    };
  }, [netStatus.online, isDemoMode]);



  // Professional message tune notification (dual-tone chime)
  const playAudioNotification = () => {
    if (!soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();

      const playNote = (freq, startTime, duration) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, startTime);
        gain.gain.setValueAtTime(0.15, startTime);
        gain.gain.exponentialRampToValueAtTime(0.01, startTime + duration);
        osc.start(startTime);
        osc.stop(startTime + duration);
      };

      const now = ctx.currentTime;
      // Professional ring/ping tune: 523.25 Hz (C5) followed quickly by 783.99 Hz (G5)
      playNote(523.25, now, 0.2); // C5
      playNote(783.99, now + 0.12, 0.4); // G5
    } catch (e) {
      console.error("Audio error:", e);
    }
  };

  // Switch tabs (direct switch, already authenticated)
  const handleTabSwitchProtected = (tabName) => {
    const ownerTabs = ['expenses', 'revenue', 'history', 'settings'];
    if (ownerTabs.includes(tabName) && !isOwnerUnlocked) {
      setPendingTabName(tabName);
      setIsOwnerModalOpen(true);
    } else {
      setActiveTab(tabName);
      if (tabName === 'ongoing') {
        fetchOngoingOrders();
      } else if (tabName === 'kds') {
        fetchOngoingOrders();
        fetchPendingOrders();
        fetchWaiters();
      } else if (tabName === 'grocery') {
        fetchGrocery();
        fetchDishRecipes();
      } else if (tabName === 'history') {
        fetchHistoryData();
      } else if (tabName === 'revenue') {
        setReportsOpenNonce(n => n + 1);
        fetchRevenueData();
      } else if (tabName === 'expenses') {
        fetchExpenses();
      } else if (tabName === 'settings') {
        fetchSettings();
      }
    }
  };

  const handleUpdateKdsStatus = async (orderId, kdsStatus) => {
    try {
      const { error } = await supabase.from('orders').update({ kds_status: kdsStatus }).eq('id', orderId);
      if (error) throw error;
      fetchOngoingOrders();
    } catch (err) {
      triggerNetworkAlert('error', 'Failed to update KDS status: ' + err.message);
    }
  };

  // Log out admin session and clear local storage credentials
  const handleAdminLogout = () => {
    localStorage.removeItem('chowpati_admin_session');
    if (onLogout) onLogout();
  };

  // Dynamic status color calculation
  const getStatusColor = (item) => {
    const stock = Number(item.current_stock);
    if (stock <= Number(item.threshold_red)) return 'red';
    if (stock <= Number(item.threshold_yellow)) return 'yellow';
    return 'normal';
  };

  // Helper: Format to local date string (YYYY-MM-DD)
  const getLocalDateString = () => {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  };

  // Fetch functions
  const fetchSettings = async () => {
    try {
      if (isAvailable()) {
        const { data } = await supabase.from('settings').select('*').eq('id', 1).single();
        if (data) {
          setTables(data.tables || []);
          setSections(data.sections || []);
          setTableSections(data.table_sections || []);
          setAdminPassword(data.admin_password || '1234');
          setOwnerPassword(data.owner_password || '1234');
          setGroceryGroups(data.grocery_groups || ['Bakery', 'Dairy', 'Vegetables', 'Grocery']);
          setDepartmentsList(Array.isArray(data.departments) && data.departments.length > 0 ? data.departments : ['General', 'Starters', 'Main Course', 'Breads', 'Beverages', 'Desserts']);
          setDepartmentPriorities(data.department_priorities && typeof data.department_priorities === 'object' ? data.department_priorities : {});
          setInventoryMode(data.inventory_mode === 'automatic' ? 'automatic' : 'manual');
          setUpiConfig({
            upi_mobile_or_id: data.upi_mobile_or_id || '',
            upi_handle: data.upi_handle || '@ybl',
            upi_payee_name: data.upi_payee_name || data.restaurant_name || posContext?.restaurantName || '',
          });
          setDefaultContainerCharge(Number(data.default_container_charge || 0));
          setExpenseCategories(Array.isArray(data.expense_categories) && data.expense_categories.length > 0 ? data.expense_categories : ['Grocery', 'Staff', 'Gas & Fuel', 'Utilities', 'Maintenance', 'Other']);
          setTaxConfig({
            gst_enabled: Boolean(data.gst_enabled),
            gst_rate: Number(data.gst_rate ?? 5),
            gst_mode: data.gst_mode === 'inclusive' ? 'inclusive' : 'exclusive',
          });
          setPaymentFees({
            cash: Number(data.payment_fees?.cash ?? 0),
            upi: Number(data.payment_fees?.upi ?? 0),
            card: Number(data.payment_fees?.card ?? 1.8),
          });
          setSettingsObj(data);
          setRestaurantProfile({
            restaurant_name: data.restaurant_name || posContext?.restaurantName || 'Dominal Restaurant',
            restaurant_phone: data.restaurant_phone || posContext?.outletPhone || posContext?.ownerPhone || '',
            restaurant_address: data.restaurant_address || [posContext?.outletAddress, posContext?.outletCity].filter(Boolean).join(', '),
            restaurant_gstin: data.restaurant_gstin || posContext?.outletGstin || '',
            receipt_footer: data.receipt_footer || posContext?.outletFooter || 'Thank you, Visit Again!'
          });
          if (data.auto_reset_orders !== undefined && data.auto_reset_orders !== null) {
            setAutoResetOrders(data.auto_reset_orders);
          }
          if (data.tables.length > 0) setSelectedTable(data.tables[0]);
          localStorage.setItem('chowpati_cache_settings', JSON.stringify(data));
          return;
        }
      }
    } catch (err) {
      console.error("Error fetching settings, falling back to cache:", err);
    }

    const cached = localStorage.getItem('chowpati_cache_settings');
    if (cached) {
      const data = JSON.parse(cached);
      setTables(data.tables || []);
      setSections(data.sections || []);
      setTableSections(data.table_sections || []);
      setAdminPassword(data.admin_password || '1234');
      setOwnerPassword(data.owner_password || '1234');
      setGroceryGroups(data.grocery_groups || ['Bakery', 'Dairy', 'Vegetables', 'Grocery']);
      if (data.department_priorities && typeof data.department_priorities === 'object') setDepartmentPriorities(data.department_priorities);
      if (data.inventory_mode) setInventoryMode(data.inventory_mode === 'automatic' ? 'automatic' : 'manual');
      setUpiConfig({
        upi_mobile_or_id: data.upi_mobile_or_id || '',
        upi_handle: data.upi_handle || '@ybl',
        upi_payee_name: data.upi_payee_name || data.restaurant_name || posContext?.restaurantName || '',
      });
      setDefaultContainerCharge(Number(data.default_container_charge || 0));
      if (data.auto_reset_orders !== undefined && data.auto_reset_orders !== null) {
        setAutoResetOrders(data.auto_reset_orders);
      }
      if (data.tables.length > 0) setSelectedTable(data.tables[0]);
    }
  };

  const getSectionsList = () => {
    if (sections.length > 0) return sections;
    return ['Ground Floor', 'BASEMENT', 'Party Hall'];
  };

  const getTableSectionMap = () => {
    const map = {};
    const defaultSections = getSectionsList();
    tables.forEach(t => {
      const num = parseInt(t);
      if (!isNaN(num)) {
        if (num >= 1 && num <= 10) {
          map[t] = defaultSections[0] || 'Ground Floor';
        } else if (num >= 11 && num <= 20) {
          map[t] = defaultSections[1] || 'BASEMENT';
        } else {
          map[t] = defaultSections[0] || 'Ground Floor';
        }
      } else {
        map[t] = defaultSections[0] || 'Ground Floor';
      }
    });

    if (Array.isArray(tableSections)) {
      tableSections.forEach(item => {
        if (typeof item === 'string') {
          const parts = item.split(':');
          if (parts.length >= 2) {
            map[parts[0]] = parts.slice(1).join(':');
          }
        }
      });
    } else if (tableSections && typeof tableSections === 'object') {
      Object.entries(tableSections).forEach(([tbl, sec]) => {
        map[tbl] = sec;
      });
    }
    return map;
  };

  const getKOTDiff = (currentItems, originalItems) => {
    const diff = [];
    currentItems.forEach(item => {
      const prodObj = item.product || products.find(p => p.id === item.product_id);
      if (prodObj && prodObj.print_kot === false) return;
      const pid = item.product?.id ?? item.product_id;
      const original = originalItems.find(o =>
        (o.product_id === pid) &&
        (o.variant || '') === (item.variant || '')
      );
      if (!original) {
        diff.push({
          product_id: pid,
          product_name: item.product?.name || item.product_name,
          variant: item.variant || '',
          quantity: item.quantity
        });
      } else if (item.quantity > original.quantity) {
        diff.push({
          product_id: pid,
          product_name: item.product?.name || item.product_name,
          variant: item.variant || '',
          quantity: item.quantity - original.quantity
        });
      }
    });
    return diff.filter(d => d.quantity > 0);
  };

  const emitKotSlips = async ({ addedItems = [], removedItems = [], token, table, section }) => {
    const sortedAdded = sortPrintItemsByPriority(addedItems, products, departmentPriorities);
    const sortedRemoved = sortPrintItemsByPriority(removedItems, products, departmentPriorities);
    const jobs = [];
    if (sortedAdded.length > 0) {
      jobs.push({
        type: 'kot',
        data: { token, table, section, is_cancellation: false, items: sortedAdded }
      });
    }
    if (sortedRemoved.length > 0) {
      jobs.push({
        type: 'kot',
        data: { token, table, section, is_cancellation: true, items: sortedRemoved }
      });
      try {
        await supabase.from('kot_cancellations').insert({
          token_number: token,
          table_number: table,
          section,
          items: sortedRemoved,
          cancelled_at: new Date().toISOString(),
        });
      } catch (err) {
        console.warn('Could not log KOT cancellation audit:', err);
      }
    }
    if (jobs.length > 0) {
      enqueuePrintJobs(jobs);
    }
  };

  const openTakeawayOrdering = () => {
    clearPOSCart();
    setSelectedOngoingOrder(null);
    setOriginalOrderItems([]);
    setActiveParcelId(null);
    setSelectedTable('Takeaway');
    setSelectedSection('Takeaway');
    setActiveOrderTable('Takeaway');
    setActiveOrderSection('Takeaway');
    setOrderEntryMode('takeaway');
    setPosSearch('');
  };

  const handleAddNewSection = async (customName) => {
    const clean = (customName || newSectionNameInput).trim();
    if (!clean) return;
    const currentSections = getSectionsList();
    if (currentSections.some(s => s.toLowerCase() === clean.toLowerCase())) {
      alert("A section with this name already exists!");
      return;
    }
    const updated = [...currentSections, clean];
    await supabase.from('settings').update({ sections: updated }).eq('id', 1);
    setNewSectionNameInput('');
    setIsAddingSectionInline(false);
    fetchSettings();
  };

  const handleDeleteSection = async (secName) => {
    const map = getTableSectionMap();
    const tablesInSec = tables.filter(t => map[t] === secName);
    
    // Check if any ongoing orders exist in this section
    const activeInSec = ongoingOrders.filter(o => o.status === 'accepted' && (o.section === secName || tablesInSec.includes(o.table_number)));
    if (activeInSec.length > 0) {
      alert(`Cannot delete section "${secName}" because Table ${activeInSec[0].table_number} has an ongoing order! Please complete or cancel the order first.`);
      return;
    }

    const confirmMsg = tablesInSec.length > 0 
      ? `Delete section "${secName}" and its ${tablesInSec.length} table(s) (${tablesInSec.join(', ')})?`
      : `Delete section "${secName}"?`;
    
    if (!window.confirm(confirmMsg)) return;

    const currentSections = getSectionsList();
    const updatedSections = currentSections.filter(s => s !== secName);
    const updatedTables = tables.filter(t => map[t] !== secName);
    const currentTableSec = Array.isArray(tableSections) ? tableSections : [];
    const updatedTableSections = currentTableSec.filter(item => {
      if (typeof item !== 'string') return true;
      const parts = item.split(':');
      return parts.length >= 2 && parts[1] !== secName;
    });

    await supabase.from('settings').update({
      sections: updatedSections,
      tables: updatedTables,
      table_sections: updatedTableSections
    }).eq('id', 1);

    fetchSettings();
  };

  const handleSaveRenameSection = async (oldName, newName) => {
    const cleanNew = (newName || '').trim();
    if (!cleanNew || cleanNew === oldName) {
      setEditingSectionName(null);
      return;
    }
    const currentSections = getSectionsList();
    if (currentSections.some(s => s.toLowerCase() === cleanNew.toLowerCase() && s.toLowerCase() !== oldName.toLowerCase())) {
      alert("Another section with this name already exists!");
      return;
    }

    const updatedSections = currentSections.map(s => s === oldName ? cleanNew : s);
    const currentTableSec = Array.isArray(tableSections) ? tableSections : [];
    const updatedTableSections = currentTableSec.map(item => {
      if (typeof item !== 'string') return item;
      const parts = item.split(':');
      if (parts.length >= 2 && parts[1] === oldName) {
        return `${parts[0]}:${cleanNew}`;
      }
      return item;
    });

    await supabase.from('settings').update({
      sections: updatedSections,
      table_sections: updatedTableSections
    }).eq('id', 1);

    setEditingSectionName(null);
    fetchSettings();
  };

  const handleAddTableDirect = async (secName, tableName) => {
    const clean = (tableName || newTableNameInput).trim();
    if (!clean) return;
    if (tables.map(t => t.toLowerCase()).includes(clean.toLowerCase())) {
      alert(`Table "${clean}" already exists! Please choose a unique name.`);
      return;
    }

    const updatedTables = [...tables, clean];
    const currentTableSec = Array.isArray(tableSections) ? tableSections : [];
    const updatedTableSections = [...currentTableSec, `${clean}:${secName}`];

    await supabase.from('settings').update({
      tables: updatedTables,
      table_sections: updatedTableSections
    }).eq('id', 1);

    setNewTableNameInput('');
    setAddingTableSection(null);
    fetchSettings();
  };

  const handleSaveEditTable = async (oldName, newName, targetSec) => {
    const cleanNew = (newName || oldName).trim();
    if (!cleanNew) return;

    if (cleanNew.toLowerCase() !== oldName.toLowerCase() && tables.map(t => t.toLowerCase()).includes(cleanNew.toLowerCase())) {
      alert(`A table named "${cleanNew}" already exists!`);
      return;
    }

    const updatedTables = tables.map(t => t === oldName ? cleanNew : t);
    const currentTableSec = Array.isArray(tableSections) ? tableSections : [];
    let found = false;
    const updatedTableSections = currentTableSec.map(item => {
      if (typeof item !== 'string') return item;
      const parts = item.split(':');
      if (parts.length >= 2 && parts[0] === oldName) {
        found = true;
        return `${cleanNew}:${targetSec}`;
      }
      return item;
    });

    if (!found) {
      updatedTableSections.push(`${cleanNew}:${targetSec}`);
    }

    await supabase.from('settings').update({
      tables: updatedTables,
      table_sections: updatedTableSections
    }).eq('id', 1);

    setEditingTableObj(null);
    fetchSettings();
  };

  const handleDeleteTableDirect = async (tName) => {
    // Check if table has active ongoing order
    const active = ongoingOrders.find(o => o.status === 'accepted' && o.table_number === tName);
    if (active) {
      alert(`Cannot delete Table ${tName} because it currently has an active ongoing order! Please complete or cancel the order first.`);
      return;
    }

    if (!window.confirm(`Are you sure you want to delete Table "${tName}"?`)) return;

    const updatedTables = tables.filter(t => t !== tName);
    const currentTableSec = Array.isArray(tableSections) ? tableSections : [];
    const updatedTableSections = currentTableSec.filter(item => {
      if (typeof item !== 'string') return true;
      const parts = item.split(':');
      return parts.length >= 1 && parts[0] !== tName;
    });

    await supabase.from('settings').update({
      tables: updatedTables,
      table_sections: updatedTableSections
    }).eq('id', 1);

    fetchSettings();
  };

  const fetchProducts = async () => {
    try {
      if (isAvailable()) {
        const { data } = await supabase.from('products').select('*').order('is_best_selling', { ascending: false }).order('name', { ascending: true });
        if (data) {
          setProducts(data);
          localStorage.setItem('chowpati_cache_products', JSON.stringify(data));
          return;
        }
      }
    } catch (err) {
      console.error("Error fetching products, falling back to cache:", err);
    }

    const cached = localStorage.getItem('chowpati_cache_products');
    if (cached) {
      setProducts(JSON.parse(cached));
    }
  };

  const fetchWaiters = async () => {
    try {
      if (isAvailable()) {
        const { data } = await supabase.from('waiters').select('*').order('name', { ascending: true });
        if (data) {
          setWaiterList(data);
          localStorage.setItem('chowpati_cache_waiters', JSON.stringify(data));
          return;
        }
      }
    } catch (err) {
      console.error("Error fetching waiters, falling back to cache:", err);
    }

    const cached = localStorage.getItem('chowpati_cache_waiters');
    if (cached) {
      setWaiterList(JSON.parse(cached));
    }
  };

  const fetchPendingOrders = async () => {
    const today = getLocalDateString();
    try {
      if (isAvailable()) {
        const { data } = await supabase
          .from('orders')
          .select(`*, order_items(*)`)
          .eq('status', 'pending')
          .eq('order_date', today)
          .order('created_at', { ascending: true });
        if (data) {
          setPendingOrders(data);
          localStorage.setItem('chowpati_cache_pending_orders', JSON.stringify(data));
          return;
        }
      }
    } catch (err) {
      console.error("Error fetching pending orders, falling back to cache:", err);
    }

    const cached = localStorage.getItem('chowpati_cache_pending_orders');
    if (cached) {
      const parsed = JSON.parse(cached);
      const todayCached = Array.isArray(parsed) ? parsed.filter(o => o.order_date === today) : [];
      setPendingOrders(todayCached);
    }
  };

  const checkAndAutoResetPreviousDayOrders = async (isManual = false) => {
    if (!isAvailable()) {
      if (isManual) triggerNetworkAlert('error', 'Cannot reset orders while offline.');
      return;
    }
    const today = getLocalDateString();
    setIsAutoResetting(true);

    try {
      // Find lingering uncompleted orders (pending or accepted) from dates earlier than today
      const { data: staleOrders, error: fetchErr } = await supabase
        .from('orders')
        .select('id, token_number, table_number, section, total_amount, order_date')
        .in('status', ['pending', 'accepted'])
        .lt('order_date', today);

      if (fetchErr) {
        console.error("Error checking stale orders for auto-reset:", fetchErr);
        if (isManual) triggerNetworkAlert('error', 'Could not check old orders: ' + fetchErr.message);
        return;
      }

      if (staleOrders && staleOrders.length > 0) {
        const staleIds = staleOrders.map(o => o.id);
        const { error: updateErr } = await supabase
          .from('orders')
          .update({ status: 'rejected' })
          .in('id', staleIds);

        if (updateErr) {
          console.error("Error updating stale orders:", updateErr);
          if (isManual) triggerNetworkAlert('error', 'Failed to reset old orders: ' + updateErr.message);
          return;
        }

        // Clean local caches of any stale orders
        try {
          const cachedOngoing = localStorage.getItem('chowpati_cache_ongoing_orders');
          if (cachedOngoing) {
            const parsed = JSON.parse(cachedOngoing);
            const filtered = Array.isArray(parsed) ? parsed.filter(o => o.order_date === today && !staleIds.includes(o.id)) : [];
            localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(filtered));
          }
          const cachedPending = localStorage.getItem('chowpati_cache_pending_orders');
          if (cachedPending) {
            const parsed = JSON.parse(cachedPending);
            const filtered = Array.isArray(parsed) ? parsed.filter(o => o.order_date === today && !staleIds.includes(o.id)) : [];
            localStorage.setItem('chowpati_cache_pending_orders', JSON.stringify(filtered));
          }
        } catch (cErr) {
          console.error("Error clearing stale caches:", cErr);
        }

        // Also wipe any stale pre-today temporary Waiter Relay orders on Supabase (Plan 2)
        void clearSettledRelayOnServer({ staleBeforeDate: today });

        triggerNetworkAlert('success', `Auto-Reset: ${staleOrders.length} uncompleted order(s) from previous day(s) have been cancelled.`);

        // Refresh state
        fetchOngoingOrders();
        fetchPendingOrders();
      } else {
        if (isManual) {
          triggerNetworkAlert('success', 'All tables & parcels are clean! No lingering orders from previous days.');
        }
      }
    } catch (err) {
      console.error("Error in checkAndAutoResetPreviousDayOrders:", err);
      if (isManual) triggerNetworkAlert('error', 'Error during order reset: ' + err.message);
    } finally {
      setIsAutoResetting(false);
    }
  };

  const fetchOngoingOrders = async () => {
    const today = getLocalDateString();
    try {
      if (isAvailable()) {
        // Fetch accepted orders for TODAY only (prevents old lingering orders from previous days)
        const { data: acceptedData, error: acceptedErr } = await supabase
          .from('orders')
          .select(`*, order_items(*)`)
          .eq('status', 'accepted')
          .eq('order_date', today)
          .not('token_number', 'is', null)
          .order('created_at', { ascending: false });
        if (acceptedErr) throw acceptedErr;

        // Fetch completed orders for today
        const { data: completedData, error: completedErr } = await supabase
          .from('orders')
          .select(`*, order_items(*)`)
          .eq('status', 'completed')
          .eq('order_date', today)
          .order('token_number', { ascending: false });
        if (completedErr) throw completedErr;

        const onlineOngoing = [...(acceptedData || []), ...(completedData || [])];
        setOngoingOrders(onlineOngoing);
        localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(onlineOngoing));
        return;
      }
    } catch (err) {
      console.error("Error fetching ongoing orders, falling back to cache:", err);
    }

    const cached = localStorage.getItem('chowpati_cache_ongoing_orders');
    if (cached) {
      setOngoingOrders(JSON.parse(cached));
    }
  };

  const autoAcceptWaiterOrder = async (order) => {
    try {
      // 1. Play audio notification beep
      playAudioNotification();

      // 2. Fetch the items for this order
      const { data: items, error: fetchErr } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', order.id);
      if (fetchErr) throw fetchErr;

      // 3. Update the status to accepted automatically
      const { error: updateErr } = await supabase
        .from('orders')
        .update({
          status: 'accepted',
          order_date: getLocalDateString()
        })
        .eq('id', order.id);
      if (updateErr) throw updateErr;

      // 4. Print Chef KOT automatically without prices
      if (items && items.length > 0) {
        const kotFilteredItems = items.filter(i => {
          const p = products.find(prod => prod.id === i.product_id);
          return p ? (p.print_kot !== false) : true;
        }).map(i => ({
          product_name: i.product_name,
          variant: i.variant,
          quantity: i.quantity
        }));

        if (kotFilteredItems.length > 0) {
          enqueuePrintJobs([{
            type: 'kot',
            data: {
              token: order.token_number,
              table: order.table_number,
              section: order.section,
              is_cancellation: false,
              items: sortPrintItemsByPriority(
                items.filter(i => {
                  const p = products.find(prod => prod.id === i.product_id);
                  return p ? (p.print_kot !== false) : true;
                }),
                products,
                departmentPriorities
              )
            }
          }]);
        }
      }

      fetchPendingOrders();
      fetchOngoingOrders();
    } catch (err) {
      console.error("Auto accept error:", err);
    }
  };

  const handlePOSSplitChange = (type, val, total) => {
    const numVal = parseFloat(val) || 0;
    if (type === 'Cash') {
      setSplitCashAmount(val);
      const remaining = Math.max(0, total - numVal);
      setSplitOnlineAmount(remaining === 0 ? '' : remaining.toFixed(2));
    } else {
      setSplitOnlineAmount(val);
      const remaining = Math.max(0, total - numVal);
      setSplitCashAmount(remaining === 0 ? '' : remaining.toFixed(2));
    }
  };

  const getElapsedMinutes = (createdAtStr) => {
    if (!createdAtStr) return '0 min';
    const diffMs = new Date() - new Date(createdAtStr);
    const diffMins = Math.max(0, Math.floor(diffMs / 60000));
    return `${diffMins} min`;
  };

  const getOngoingOrderForTable = (tName, sectionName) => {
    return ongoingOrders.find(o => {
      if (o.status !== 'accepted' || o.section !== sectionName) return false;
      const regex = new RegExp('^' + tName + '[A-D]?$');
      return regex.test(o.table_number);
    });
  };

  const initiateAdminTableMove = (srcTable, srcSection, destTable, destSection) => {
    if (!srcTable || !destTable || (srcTable === destTable && srcSection === destSection)) return;
    
    const srcActiveOrder = getOngoingOrderForTable(srcTable, srcSection);
    if (!srcActiveOrder) {
      triggerNetworkAlert('error', `No active ongoing order found on Table ${srcTable} (${srcSection})`);
      return;
    }

    const destActiveOrder = getOngoingOrderForTable(destTable, destSection);

    setAdminMoveModalData({
      sourceTable: srcTable,
      sourceSection: srcSection,
      destTable: destTable,
      destSection: destSection,
      isDestOccupied: !!destActiveOrder,
      repriceToDestSection: srcSection !== destSection,
      sourceOrder: srcActiveOrder
    });
  };

  const confirmAdminMoveTable = async () => {
    if (!adminMoveModalData) return;
    setIsExecutingAdminMove(true);
    try {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const { sourceTable, sourceSection, destTable, destSection, repriceToDestSection } = adminMoveModalData;

      const { data: activeOrders, error: fetchErr } = await supabase
        .from('orders')
        .select('id, table_number, section')
        .eq('order_date', today)
        .eq('section', sourceSection)
        .in('status', ['accepted', 'pending']);

      if (fetchErr) throw fetchErr;

      const matchingOrders = (activeOrders || []).filter(o => {
        const cleanTable = o.table_number ? o.table_number.replace(/[A-D]$/, '') : '';
        return o.table_number === sourceTable || cleanTable === sourceTable;
      });

      if (matchingOrders.length === 0) {
        triggerNetworkAlert('error', `No active ongoing order found on Table ${sourceTable}`);
        setAdminMoveModalData(null);
        setIsExecutingAdminMove(false);
        return;
      }

      const orderIds = matchingOrders.map(o => o.id);

      if (repriceToDestSection && sourceSection !== destSection) {
        for (const ordId of orderIds) {
          const { data: existingOrdItems } = await supabase
            .from('order_items')
            .select('*')
            .eq('order_id', ordId);
          if (existingOrdItems && existingOrdItems.length > 0) {
            const repriced = repriceItemsForSection(existingOrdItems, products, destSection);
            const nextTotal = repriced.reduce((s, it) => s + Number(it.subtotal || 0), 0);
            await supabase.from('order_items').delete().eq('order_id', ordId);
            await supabase.from('order_items').insert(repriced.map(i => ({ ...i, order_id: ordId })));
            await supabase
              .from('orders')
              .update({ table_number: destTable, section: destSection, subtotal: nextTotal, total_amount: nextTotal })
              .eq('id', ordId);
          } else {
            await supabase.from('orders').update({ table_number: destTable, section: destSection }).eq('id', ordId);
          }
        }
      } else {
        const { error: updateErr } = await supabase
          .from('orders')
          .update({
            table_number: destTable,
            section: destSection
          })
          .in('id', orderIds);

        if (updateErr) throw updateErr;
      }

      fetchOngoingOrders();
      fetchRevenueData();

      setAdminMoveModalData(null);
      setAdminTapSourceTable(null);
      setAdminDraggedTable(null);
      setAdminDragOverTarget(null);
      setIsAdminMoveMode(false);
    } catch (err) {
      console.error("Error moving table in admin:", err);
      triggerNetworkAlert('error', `Failed to move table: ${err.message}`);
    } finally {
      setIsExecutingAdminMove(false);
    }
  };

  const getRunningDiningOrders = () =>
    ongoingOrders.filter(
      o => o.status === 'accepted' && o.table_number !== 'Parcel' && Array.isArray(o.order_items) && o.order_items.length > 0
    );

  const getTransferDestOptions = (sourceOrder) => {
    if (!sourceOrder) return [];
    const map = getTableSectionMap();
    const list = [];
    getSectionsList().forEach(secName => {
      tables
        .filter(t => map[t] === secName)
        .forEach(tName => {
          const existing = getOngoingOrderForTable(tName, secName);
          if (existing?.id === sourceOrder.id) return;
          if (tName === sourceOrder.table_number && secName === sourceOrder.section) return;
          list.push({
            key: `${secName}::${tName}`,
            section: secName,
            table: tName,
            existingOrder: existing || null,
          });
        });
    });
    return list;
  };

  const openTransferDishModal = () => {
    const running = getRunningDiningOrders();
    if (running.length === 0) {
      triggerNetworkAlert('error', 'No running table orders found to transfer dishes from.');
      return;
    }
    const firstSource = running[0];
    const destOpts = getTransferDestOptions(firstSource);
    if (destOpts.length === 0) {
      triggerNetworkAlert('error', 'Add at least two dining tables in Settings -> Tables & Halls to transfer dishes.');
      return;
    }
    setTransferDishModal({
      sourceOrderId: firstSource.id,
      qtyByIdx: {},
      destKey: destOpts[0].key,
      repriceToDestSection: true,
    });
  };

  const executeDishTransfer = async (overrideDestKey) => {
    if (!transferDishModal) return;
    const running = getRunningDiningOrders();
    const sourceOrder = running.find(o => o.id === transferDishModal.sourceOrderId);
    if (!sourceOrder) {
      triggerNetworkAlert('error', 'Selected source table order is no longer active.');
      setTransferDishModal(null);
      return;
    }

    const [destSection, destTable] = String(overrideDestKey || transferDishModal.destKey || '').split('::');
    if (!destSection || !destTable) {
      triggerNetworkAlert('error', 'Please select a destination table.');
      return;
    }

    const destOrder = getOngoingOrderForTable(destTable, destSection);
    const shouldReprice = Boolean(transferDishModal.repriceToDestSection) && sourceOrder.section !== destSection;
    const {
      movedItems,
      remainingSourceItems,
      mergedDestItems,
      movedSubtotal,
      remainingSourceTotal,
      newDestTotal,
    } = transferDishesBetweenOrders({
      sourceItems: sourceOrder.order_items || [],
      transferQtyMap: transferDishModal.qtyByIdx || {},
      destItems: destOrder?.order_items || [],
      products,
      destSection,
      repriceToDestSection: shouldReprice,
    });

    if (movedItems.length === 0) {
      triggerNetworkAlert('error', 'Select at least 1 dish quantity to transfer.');
      return;
    }

    setIsTransferringDish(true);
    try {
      const today = getLocalDateString();

      // 1. Update or clear Source Table order
      if (remainingSourceItems.length === 0) {
        const { error: delOrdErr } = await supabase.from('orders').delete().eq('id', sourceOrder.id);
        if (delOrdErr) throw delOrdErr;
      } else {
        const { error: delSrcItemsErr } = await supabase.from('order_items').delete().eq('order_id', sourceOrder.id);
        if (delSrcItemsErr) throw delSrcItemsErr;

        const { error: insSrcErr } = await supabase.from('order_items').insert(
          remainingSourceItems.map(i => ({ ...i, order_id: sourceOrder.id }))
        );
        if (insSrcErr) throw insSrcErr;

        const { error: updSrcErr } = await supabase
          .from('orders')
          .update({ subtotal: remainingSourceTotal, total_amount: remainingSourceTotal })
          .eq('id', sourceOrder.id);
        if (updSrcErr) throw updSrcErr;
      }

      // 2. Merge into existing Destination Table order or create a new running order
      if (destOrder) {
        const { error: delDestItemsErr } = await supabase.from('order_items').delete().eq('order_id', destOrder.id);
        if (delDestItemsErr) throw delDestItemsErr;

        const { error: insDestErr } = await supabase.from('order_items').insert(
          mergedDestItems.map(i => ({ ...i, order_id: destOrder.id }))
        );
        if (insDestErr) throw insDestErr;

        const { error: updDestErr } = await supabase
          .from('orders')
          .update({ subtotal: newDestTotal, total_amount: newDestTotal })
          .eq('id', destOrder.id);
        if (updDestErr) throw updDestErr;
      } else {
        const nextToken = await getNextTokenNumber(today);
        const { data: newDestOrder, error: newOrderErr } = await supabase
          .from('orders')
          .insert({
            token_number: nextToken,
            waiter_id: sourceOrder.waiter_id || null,
            waiter_name: sourceOrder.waiter_name || 'Self Service',
            table_number: destTable,
            section: destSection,
            payment_method: sourceOrder.payment_method || 'Cash',
            subtotal: newDestTotal,
            total_amount: newDestTotal,
            status: 'accepted',
            order_date: today,
          })
          .select()
          .single();
        if (newOrderErr) throw newOrderErr;

        const { error: newItemsErr } = await supabase.from('order_items').insert(
          mergedDestItems.map(i => ({ ...i, order_id: newDestOrder.id }))
        );
        if (newItemsErr) throw newItemsErr;
      }

      await fetchOngoingOrders();
      fetchRevenueData();
      setTransferDishModal(null);
      triggerNetworkAlert(
        'success',
        `Transferred ${movedItems.reduce((s, i) => s + i.quantity, 0)} dish(es) (₹${movedSubtotal}) from Table ${sourceOrder.table_number} to Table ${destTable}.`
      );
    } catch (err) {
      console.error('Dish transfer error:', err);
      triggerNetworkAlert('error', 'Failed to transfer dish: ' + (err.message || 'Unknown error'));
    } finally {
      setIsTransferringDish(false);
    }
  };

  const getNextTokenNumber = async (today) => {
    let maxToken = 0;

    ongoingOrders.forEach(o => {
      if (o.order_date === today && o.token_number && Number(o.token_number) > maxToken) {
        maxToken = Number(o.token_number);
      }
    });

    try {
      const syncQueue = JSON.parse(localStorage.getItem('chowpati_admin_sync_queue') || '[]');
      syncQueue.forEach(task => {
        if (task.type === 'CREATE_ORDER' && task.order && task.order.order_date === today && task.order.token_number && Number(task.order.token_number) > maxToken) {
          maxToken = Number(task.order.token_number);
        }
      });
    } catch (e) {
      console.error("Error parsing sync queue for token calculation:", e);
    }

    const cachedMaxToken = Number(localStorage.getItem(`max_token_${today}`) || '0');
    if (cachedMaxToken > maxToken) {
      maxToken = cachedMaxToken;
    }

    if (isAvailable()) {
      try {
        const { data: maxTokenData } = await supabase
          .from('orders')
          .select('token_number')
          .eq('order_date', today)
          .not('token_number', 'is', null)
          .order('token_number', { ascending: false })
          .limit(1);
        if (maxTokenData && maxTokenData.length > 0) {
          const dbMax = Number(maxTokenData[0].token_number || 0);
          if (dbMax > maxToken) {
            maxToken = dbMax;
          }
        }
      } catch (err) {
        console.error("Error fetching max token from db:", err);
      }
    }

    const nextToken = maxToken + 1;
    localStorage.setItem(`max_token_${today}`, String(nextToken));
    return nextToken;
  };

  const saveOrderToTableActionOffline = async (printKOT, calculatedTotal, today, existingToken = null, printCancelledKot = false) => {
    let finalOrder = null;

    if (selectedOngoingOrder) {
      const updatedOngoingOrders = ongoingOrders.map(o => {
        if (o.id === selectedOngoingOrder.id) {
          const updated = {
            ...o,
            total_amount: calculatedTotal,
            order_items: posCart.map(item => ({
              product_id: item.product.id,
              product_name: item.product.name,
              variant: item.variant,
              quantity: item.quantity,
              rate: item.rate,
              subtotal: item.subtotal
            }))
          };
          finalOrder = updated;
          return updated;
        }
        return o;
      });
      setOngoingOrders(updatedOngoingOrders);
      localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(updatedOngoingOrders));

      queueOfflineAction({
        type: 'UPDATE_ORDER',
        orderId: selectedOngoingOrder.id,
        total_amount: calculatedTotal,
        items: posCart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        }))
      });

      const removedItems = printCancelledKot ? getKOTRemovedDiff(posCart, originalOrderItems, products) : [];
      if (printKOT || (printCancelledKot && removedItems.length > 0)) {
        const newItems = printKOT ? getKOTDiff(posCart, originalOrderItems) : [];
        await emitKotSlips({
          addedItems: newItems,
          removedItems,
          token: selectedOngoingOrder.token_number,
          table: selectedOngoingOrder.table_number,
          section: selectedOngoingOrder.section,
        });
      }
    } else {
      const localId = 'local_' + Date.now();
      const nextToken = existingToken || await getNextTokenNumber(today);
      const tableNum = activeOrderTable === 'Parcel' ? 'Parcel' : (activeOrderTable + tableSuffix);
      const sectionVal = activeOrderTable === 'Parcel' ? 'Parcel' : activeOrderSection;

      const newLocalOrder = {
        id: localId,
        token_number: nextToken,
        waiter_id: selectedWaiterId || null,
        waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
        table_number: tableNum,
        section: sectionVal,
        payment_method: paymentMethod,
        total_amount: calculatedTotal,
        status: 'accepted',
        order_date: today,
        created_at: new Date().toISOString(),
        order_items: posCart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        }))
      };

      finalOrder = newLocalOrder;
      const newOngoing = [newLocalOrder, ...ongoingOrders];
      setOngoingOrders(newOngoing);
      localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(newOngoing));

      queueOfflineAction({
        type: 'CREATE_ORDER',
        localId: localId,
        order: {
          token_number: nextToken,
          waiter_id: selectedWaiterId || null,
          waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
          table_number: tableNum,
          section: sectionVal,
          payment_method: paymentMethod,
          total_amount: calculatedTotal,
          status: 'accepted',
          order_date: today
        },
        items: posCart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        }))
      });

      if (printKOT) {
        const kotFilteredItems = posCart.filter(i => i.product.print_kot !== false).map(i => ({
          product_id: i.product.id,
          product_name: i.product.name,
          variant: i.variant,
          quantity: i.quantity
        }));
        await emitKotSlips({
          addedItems: kotFilteredItems,
          removedItems: [],
          token: nextToken,
          table: tableNum,
          section: sectionVal,
        });
      }
    }

    clearPOSCart();
    setActiveOrderTable(null);
    setActiveParcelId(null);
    setSelectedOngoingOrder(null);
  };

  const saveOrderToTableAction = async (printKOT, kotCancelChoice = null) => {
    const removedKot = selectedOngoingOrder ? getKOTRemovedDiff(posCart, originalOrderItems, products) : [];
    if (selectedOngoingOrder && kotCancelChoice === null && (removedKot.length > 0 || posCart.length === 0)) {
      setCancelledKotChoiceModal({
        source: 'pos_save',
        printAddedKot: printKOT,
        removedItems: removedKot,
        table: selectedOngoingOrder.table_number,
        section: selectedOngoingOrder.section,
        token: selectedOngoingOrder.token_number,
        isEmptyCart: posCart.length === 0,
      });
      return;
    }
    if (posCart.length === 0) {
      if (selectedOngoingOrder) {
        await executeCancelOrder(selectedOngoingOrder, 'All items taken back', kotCancelChoice === 'print');
      }
      return;
    }
    const calculatedTotal = posCart.reduce((sum, item) => sum + item.subtotal, 0);
    const today = getLocalDateString();
    const printCancelledKot = kotCancelChoice === 'print';

    if (!isAvailable()) {
      await saveOrderToTableActionOffline(printKOT, calculatedTotal, today, null, printCancelledKot);
      return;
    }

    let nextToken = null;
    try {
      let finalOrder = null;

      if (selectedOngoingOrder) {
        // Delete existing items
        const { error: deleteError } = await supabase
          .from('order_items')
          .delete()
          .eq('order_id', selectedOngoingOrder.id);
        if (deleteError) throw deleteError;

        // Insert new items
        const { error: insertError } = await supabase
          .from('order_items')
          .insert(posCart.map(item => ({
            order_id: selectedOngoingOrder.id,
            product_id: item.product.id,
            product_name: item.product.name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal
          })));
        if (insertError) throw insertError;

        // Update amount, customer & modification log
        const prevTotal = Number(selectedOngoingOrder.total_amount || 0);
        const nextMods = Array.isArray(selectedOngoingOrder.modification_logs)
          ? [...selectedOngoingOrder.modification_logs]
          : [];
        if (removedKot.length > 0 || Math.abs(prevTotal - calculatedTotal) > 0.01) {
          nextMods.push({
            modified_at: new Date().toISOString(),
            old_total: prevTotal,
            new_total: calculatedTotal,
            summary: removedKot.length > 0
              ? `KOT edited · ${removedKot.map(r => `${r.product_name} -${r.quantity}`).join(', ')}`
              : `Table items updated (₹${prevTotal} -> ₹${calculatedTotal})`,
          });
        }
        const { data: updatedOrder, error: updateError } = await supabase
          .from('orders')
          .update({
            total_amount: calculatedTotal,
            customer_name: customerName.trim() || selectedOngoingOrder.customer_name || null,
            customer_phone: customerPhone.trim() || selectedOngoingOrder.customer_phone || null,
            modification_logs: nextMods,
          })
          .eq('id', selectedOngoingOrder.id)
          .select()
          .single();
        if (updateError) throw updateError;

        finalOrder = updatedOrder;

        // Print added KOT items and (if requested) cancellation KOT items
        if (printKOT || (printCancelledKot && removedKot.length > 0)) {
          const newItems = printKOT ? getKOTDiff(posCart, originalOrderItems) : [];
          await emitKotSlips({
            addedItems: newItems,
            removedItems: printCancelledKot ? removedKot : [],
            token: selectedOngoingOrder.token_number,
            table: selectedOngoingOrder.table_number,
            section: selectedOngoingOrder.section,
          });
        }
      } else {
        // Get next token number
        nextToken = await getNextTokenNumber(today);

        const tableNum = activeOrderTable === 'Parcel' ? 'Parcel' : (activeOrderTable + tableSuffix);
        const sectionVal = activeOrderTable === 'Parcel' ? 'Parcel' : activeOrderSection;

        const { data: newOrder, error: orderError } = await supabase
          .from('orders')
          .insert({
            token_number: nextToken,
            waiter_id: selectedWaiterId || null,
            waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
            table_number: tableNum,
            section: sectionVal,
            payment_method: paymentMethod,
            customer_name: customerName.trim() || null,
            customer_phone: customerPhone.trim() || null,
            total_amount: calculatedTotal,
            status: 'accepted',
            order_date: today
          })
          .select()
          .single();
        if (orderError) throw orderError;

        finalOrder = newOrder;

        // Insert items
        const { error: itemsError } = await supabase
          .from('order_items')
          .insert(posCart.map(item => ({
            order_id: newOrder.id,
            product_id: item.product.id,
            product_name: item.product.name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal
          })));
        if (itemsError) throw itemsError;

        await saveCustomerIfProvided(customerName, customerPhone);

        // Print KOT
        if (printKOT) {
          const kotFilteredItems = posCart.filter(i => i.product.print_kot !== false).map(i => ({
            product_id: i.product.id,
            product_name: i.product.name,
            variant: i.variant,
            quantity: i.quantity
          }));
          await emitKotSlips({
            addedItems: kotFilteredItems,
            removedItems: [],
            token: newOrder.token_number,
            table: newOrder.table_number,
            section: newOrder.section,
          });
        }
      }

      clearPOSCart();
      setActiveOrderTable(null);
      setActiveParcelId(null);
      setSelectedOngoingOrder(null);
      fetchOngoingOrders();
    } catch (err) {
      console.error(err);
      await saveOrderToTableActionOffline(printKOT, calculatedTotal, today, nextToken, printCancelledKot);
    }
  };

  const attemptExitOrderingWorkspace = () => {
    if (selectedOngoingOrder) {
      const removedKot = getKOTRemovedDiff(posCart, originalOrderItems, products);
      if (removedKot.length > 0 || posCart.length === 0) {
        setCancelledKotChoiceModal({
          source: 'pos_back',
          printAddedKot: false,
          removedItems: removedKot,
          table: selectedOngoingOrder.table_number,
          section: selectedOngoingOrder.section,
          token: selectedOngoingOrder.token_number,
          isEmptyCart: posCart.length === 0,
        });
        return false;
      }
    }
    clearPOSCart();
    setActiveOrderTable(null);
    setActiveParcelId(null);
    setSelectedOngoingOrder(null);
    setPosSearch('');
    return true;
  };

  const handleParcelCheckoutActionOffline = async (calculatedTotal, today, existingToken = null) => {
    let savedOrder = null;

    if (selectedOngoingOrder) {
      const updatedOngoingOrders = ongoingOrders.map(o => {
        if (o.id === selectedOngoingOrder.id) {
          const updated = {
            ...o,
            total_amount: calculatedTotal,
            order_items: posCart.map(item => ({
              product_id: item.product.id,
              product_name: item.product.name,
              variant: item.variant,
              quantity: item.quantity,
              rate: item.rate,
              subtotal: item.subtotal
            }))
          };
          savedOrder = updated;
          return updated;
        }
        return o;
      });
      setOngoingOrders(updatedOngoingOrders);
      localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(updatedOngoingOrders));

      queueOfflineAction({
        type: 'UPDATE_ORDER',
        orderId: selectedOngoingOrder.id,
        total_amount: calculatedTotal,
        items: posCart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        }))
      });
    } else {
      const localId = 'local_' + Date.now();
      const nextToken = existingToken || await getNextTokenNumber(today);

      const newLocalOrder = {
        id: localId,
        token_number: nextToken,
        waiter_id: selectedWaiterId || null,
        waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
        table_number: 'Parcel',
        section: 'Parcel',
        payment_method: 'Cash',
        total_amount: calculatedTotal,
        status: 'accepted',
        order_date: today,
        created_at: new Date().toISOString(),
        order_items: posCart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        }))
      };

      savedOrder = newLocalOrder;
      const newOngoing = [newLocalOrder, ...ongoingOrders];
      setOngoingOrders(newOngoing);
      localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(newOngoing));

      queueOfflineAction({
        type: 'CREATE_ORDER',
        localId: localId,
        order: {
          token_number: nextToken,
          waiter_id: selectedWaiterId || null,
          waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
          table_number: 'Parcel',
          section: 'Parcel',
          payment_method: 'Cash',
          total_amount: calculatedTotal,
          status: 'accepted',
          order_date: today
        },
        items: posCart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        }))
      });
    }

    setDirectCheckoutOrder(savedOrder);
    clearPOSCart();
    setActiveOrderTable(null);
    setActiveParcelId(null);
    setSelectedOngoingOrder(null);
  };

  const handleTableCheckoutActionOffline = async (calculatedTotal, today, existingToken = null) => {
    let savedOrder = null;

    if (selectedOngoingOrder) {
      const updatedOngoingOrders = ongoingOrders.map(o => {
        if (o.id === selectedOngoingOrder.id) {
          const updated = {
            ...o,
            total_amount: calculatedTotal,
            order_items: posCart.map(item => ({
              product_id: item.product.id,
              product_name: item.product.name,
              variant: item.variant,
              quantity: item.quantity,
              rate: item.rate,
              subtotal: item.subtotal
            }))
          };
          savedOrder = updated;
          return updated;
        }
        return o;
      });
      setOngoingOrders(updatedOngoingOrders);
      localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(updatedOngoingOrders));

      queueOfflineAction({
        type: 'UPDATE_ORDER',
        orderId: selectedOngoingOrder.id,
        total_amount: calculatedTotal,
        items: posCart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        }))
      });
    } else {
      const localId = 'local_' + Date.now();
      const nextToken = existingToken || await getNextTokenNumber(today);
      const tableNum = activeOrderTable === 'Parcel' ? 'Parcel' : (activeOrderTable + tableSuffix);
      const sectionVal = activeOrderTable === 'Parcel' ? 'Parcel' : activeOrderSection;

      const newLocalOrder = {
        id: localId,
        token_number: nextToken,
        waiter_id: selectedWaiterId || null,
        waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
        table_number: tableNum,
        section: sectionVal,
        payment_method: paymentMethod,
        total_amount: calculatedTotal,
        status: 'accepted',
        order_date: today,
        created_at: new Date().toISOString(),
        order_items: posCart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        }))
      };

      savedOrder = newLocalOrder;
      const newOngoing = [newLocalOrder, ...ongoingOrders];
      setOngoingOrders(newOngoing);
      localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(newOngoing));

      queueOfflineAction({
        type: 'CREATE_ORDER',
        localId: localId,
        order: {
          token_number: nextToken,
          waiter_id: selectedWaiterId || null,
          waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
          table_number: tableNum,
          section: sectionVal,
          payment_method: paymentMethod,
          total_amount: calculatedTotal,
          status: 'accepted',
          order_date: today
        },
        items: posCart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        }))
      });
    }

    setDirectCheckoutOrder(savedOrder);
    clearPOSCart();
    setActiveOrderTable(null);
    setActiveParcelId(null);
    setSelectedOngoingOrder(null);
  };

  const handleTableCheckoutAction = async () => {
    if (posCart.length === 0 && selectedOngoingOrder) {
      resetCheckoutExtras(true);
      if (selectedOngoingOrder.customer_phone) setCustomerPhone(selectedOngoingOrder.customer_phone);
      if (selectedOngoingOrder.customer_name) setCustomerName(selectedOngoingOrder.customer_name);
      setOrderPax(selectedOngoingOrder.pax ? String(selectedOngoingOrder.pax) : '1');
      setDirectCheckoutOrder(selectedOngoingOrder);
      setActiveOrderTable(null);
      return;
    }
    if (posCart.length === 0) return;

    const calculatedTotal = posCart.reduce((sum, item) => sum + item.subtotal, 0);
    const today = getLocalDateString();

    if (!isAvailable()) {
      await handleTableCheckoutActionOffline(calculatedTotal, today);
      return;
    }

    let nextToken = null;
    try {
      let savedOrder = null;

      if (selectedOngoingOrder) {
        const { error: deleteError } = await supabase
          .from('order_items')
          .delete()
          .eq('order_id', selectedOngoingOrder.id);
        if (deleteError) throw deleteError;

        const { error: insertError } = await supabase
          .from('order_items')
          .insert(posCart.map(item => ({
            order_id: selectedOngoingOrder.id,
            product_id: item.product.id,
            product_name: item.product.name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal
          })));
        if (insertError) throw insertError;

        const { data: updatedOrder, error: updateError } = await supabase
          .from('orders')
          .update({ subtotal: calculatedTotal, total_amount: calculatedTotal })
          .eq('id', selectedOngoingOrder.id)
          .select()
          .single();
        if (updateError) throw updateError;

        savedOrder = updatedOrder;
      } else {
        nextToken = await getNextTokenNumber(today);
        const tableNum = activeOrderTable === 'Parcel' ? 'Parcel' : (activeOrderTable + tableSuffix);
        const sectionVal = activeOrderTable === 'Parcel' ? 'Parcel' : activeOrderSection;

        const { data: newOrder, error: orderError } = await supabase
          .from('orders')
          .insert({
            token_number: nextToken,
            waiter_id: selectedWaiterId || null,
            waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
            table_number: tableNum,
            section: sectionVal,
            payment_method: paymentMethod,
            subtotal: calculatedTotal,
            total_amount: calculatedTotal,
            status: 'accepted',
            order_date: today,
            accepted_at: new Date().toISOString()
          })
          .select()
          .single();
        if (orderError) throw orderError;

        savedOrder = newOrder;

        const { error: itemsError } = await supabase
          .from('order_items')
          .insert(posCart.map(item => ({
            order_id: newOrder.id,
            product_id: item.product.id,
            product_name: item.product.name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal
          })));
        if (itemsError) throw itemsError;
      }

      const { data: itemsWithOrder } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', savedOrder.id);

      savedOrder.order_items = itemsWithOrder || [];

      resetCheckoutExtras(true);
      setOrderPax(savedOrder.pax ? String(savedOrder.pax) : '1');
      setDirectCheckoutOrder(savedOrder);

      clearPOSCart(true);
      setActiveOrderTable(null);
      setActiveParcelId(null);
      setSelectedOngoingOrder(null);
      fetchOngoingOrders();
    } catch (err) {
      console.error(err);
      await handleTableCheckoutActionOffline(calculatedTotal, today, nextToken);
    }
  };

  const handleParcelCheckoutAction = async () => {
    if (posCart.length === 0 && selectedOngoingOrder) {
      resetCheckoutExtras(true);
      if (defaultContainerCharge > 0) setContainerCharge(String(defaultContainerCharge));
      if (selectedOngoingOrder.customer_phone) setCustomerPhone(selectedOngoingOrder.customer_phone);
      if (selectedOngoingOrder.customer_name) setCustomerName(selectedOngoingOrder.customer_name);
      setDirectCheckoutOrder(selectedOngoingOrder);
      setActiveOrderTable(null);
      setActiveParcelId(null);
      return;
    }
    if (posCart.length === 0) return;
    const calculatedTotal = posCart.reduce((sum, item) => sum + item.subtotal, 0);
    const today = getLocalDateString();

    if (!isAvailable()) {
      await handleParcelCheckoutActionOffline(calculatedTotal, today);
      return;
    }

    let nextToken = null;
    try {
      let savedOrder = null;

      if (selectedOngoingOrder) {
        const { error: deleteError } = await supabase
          .from('order_items')
          .delete()
          .eq('order_id', selectedOngoingOrder.id);
        if (deleteError) throw deleteError;

        const { error: insertError } = await supabase
          .from('order_items')
          .insert(posCart.map(item => ({
            order_id: selectedOngoingOrder.id,
            product_id: item.product.id,
            product_name: item.product.name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal
          })));
        if (insertError) throw insertError;

        const { data: updatedOrder, error: updateError } = await supabase
          .from('orders')
          .update({ subtotal: calculatedTotal, total_amount: calculatedTotal })
          .eq('id', selectedOngoingOrder.id)
          .select()
          .single();
        if (updateError) throw updateError;

        savedOrder = updatedOrder;
      } else {
        nextToken = await getNextTokenNumber(today);

        const { data: newOrder, error: orderError } = await supabase
          .from('orders')
          .insert({
            token_number: nextToken,
            waiter_id: selectedWaiterId || null,
            waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
            table_number: 'Parcel',
            section: 'Parcel',
            payment_method: 'Cash',
            subtotal: calculatedTotal,
            total_amount: calculatedTotal,
            status: 'accepted',
            order_date: today,
            accepted_at: new Date().toISOString()
          })
          .select()
          .single();
        if (orderError) throw orderError;

        savedOrder = newOrder;

        const { error: itemsError } = await supabase
          .from('order_items')
          .insert(posCart.map(item => ({
            order_id: newOrder.id,
            product_id: item.product.id,
            product_name: item.product.name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal
          })));
        if (itemsError) throw itemsError;
      }

      const { data: itemsWithOrder } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', savedOrder.id);

      savedOrder.order_items = itemsWithOrder || [];

      resetCheckoutExtras(true);
      if (defaultContainerCharge > 0) setContainerCharge(String(defaultContainerCharge));
      setOrderPax(savedOrder.pax ? String(savedOrder.pax) : '1');
      setDirectCheckoutOrder(savedOrder);

      clearPOSCart(true);
      setActiveOrderTable(null);
      setActiveParcelId(null);
      setSelectedOngoingOrder(null);
      fetchOngoingOrders();
    } catch (err) {
      console.error(err);
      await handleParcelCheckoutActionOffline(calculatedTotal, today, nextToken);
    }
  };

  const submitDirectCheckoutOffline = (calculatedTotal, savePaymentMethod, noPrint = false) => {
    const today = getLocalDateString();

    // Remove from ongoing view (parcel/direct orders disappear on completion)
    const updatedOngoingOrders = ongoingOrders.filter(o => o.id !== directCheckoutOrder.id);
    setOngoingOrders(updatedOngoingOrders);
    localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(updatedOngoingOrders));

    queueOfflineAction({
      type: 'COMPLETE_ORDER',
      orderId: directCheckoutOrder.id,
      payment_method: savePaymentMethod,
      order_date: today
    });

    void saveCustomerIfProvided(customerName, customerPhone);
    void applyAutomaticInventoryDeduction(directCheckoutOrder.order_items || []);

    if (!noPrint) {
      const orderForPrint = {
        ...directCheckoutOrder,
        status: 'completed',
        payment_method: savePaymentMethod,
        order_date: today
      };
      void triggerReceiptPrint(orderForPrint, directCheckoutOrder.order_items || []);
    }

    setDirectCheckoutOrder(null);
    resetCheckoutExtras();
    fetchOngoingOrders();
    fetchRevenueData();
    fetchHistoryData();
  };

  // Helper: get current local time as human-readable string for "Time Completed"
  const getNowTimeString = () => new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });

  // Helper: mark an order as completed in local state with actual completion timestamp
  const markOrderCompletedLocal = (orderId, savePaymentMethod) => {
    const nowTime = getNowTimeString();
    setOngoingOrders(prev => prev.map(o =>
      o.id === orderId
        ? { ...o, status: 'completed', payment_method: savePaymentMethod, completed_time: nowTime }
        : o
    ));
  };

  const resetCheckoutExtras = (preserveCustomer = false) => {
    setPaymentMethod('Cash');
    setSplitCashAmount('');
    setSplitOnlineAmount('');
    setSplitCardAmount('');
    setDiscountType('flat');
    setDiscountValue('');
    setDiscountReason('');
    setNcReason('Owner Hospitality');
    setOrderPax('2');
    setContainerCharge('');
    if (!preserveCustomer) {
      setCustomerPhone('');
      setCustomerName('');
    }
  };

  const resolveCheckoutData = (rawSubtotal, isParcelOrTakeaway = false, overrideMethod = null) => {
    const activeMethod = overrideMethod || paymentMethod;
    const math = computeBillTotals({
      subtotal: rawSubtotal,
      containerCharge: isParcelOrTakeaway ? Number(containerCharge || 0) : 0,
      discountType,
      discountValue,
      paymentMethod: activeMethod,
      gstEnabled: taxConfig.gst_enabled,
      gstRate: taxConfig.gst_rate,
      gstMode: taxConfig.gst_mode,
    });

    const customerMeta = {
      customer_name: customerName.trim() || null,
      customer_phone: customerPhone.trim() || null,
    };

    if (activeMethod === 'Split') {
      const cash = parseFloat(splitCashAmount) || 0;
      const upi = parseFloat(splitOnlineAmount) || 0;
      const card = parseFloat(splitCardAmount) || 0;
      if (Math.abs((cash + upi + card) - math.total_amount) > 1) {
        triggerNetworkAlert(
          'error',
          `Split sum (Cash ₹${cash} + UPI ₹${upi} + Card ₹${card} = ₹${cash + upi + card}) must equal ₹${math.total_amount}`
        );
        return null;
      }
      return {
        ...math,
        ...customerMeta,
        payment_method: formatSplitPaymentLabel(cash, upi, card),
        discount_reason: discountValue ? (discountReason.trim() || 'Counter Discount') : null,
        nc_reason: null,
        pax: Math.max(1, parseInt(orderPax, 10) || 2),
      };
    }

    return {
      ...math,
      ...customerMeta,
      payment_method: activeMethod,
      discount_reason: discountValue && !math.is_nc ? (discountReason.trim() || 'Counter Discount') : null,
      nc_reason: math.is_nc ? (ncReason.trim() || 'Owner Hospitality') : null,
      pax: Math.max(1, parseInt(orderPax, 10) || 2),
    };
  };

  const handleTakeawayCheckoutAction = () => {
    if (posCart.length === 0) return;
    const calculatedSubtotal = posCart.reduce((sum, item) => sum + item.subtotal, 0);
    const draftOrder = {
      id: null,
      is_takeaway_combo: true,
      token_number: null,
      waiter_id: selectedWaiterId || null,
      waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
      table_number: 'Takeaway',
      section: 'Takeaway',
      subtotal: calculatedSubtotal,
      total_amount: calculatedSubtotal,
      pax: 1,
      customer_name: customerName.trim() || null,
      customer_phone: customerPhone.trim() || null,
      order_items: posCart.map(item => ({
        product_id: item.product.id,
        product_name: item.product.name,
        variant: item.variant,
        quantity: item.quantity,
        rate: item.rate,
        subtotal: item.subtotal,
      })),
    };
    resetCheckoutExtras(true);
    if (defaultContainerCharge > 0) setContainerCharge(String(defaultContainerCharge));
    setOrderPax('1');
    setDirectCheckoutOrder(draftOrder);
  };

  const handlePreBillAction = async () => {
    if (posCart.length === 0 && !selectedOngoingOrder) return;
    const today = getLocalDateString();
    const calculatedSubtotal = posCart.length > 0
      ? posCart.reduce((sum, item) => sum + item.subtotal, 0)
      : Number(selectedOngoingOrder?.subtotal ?? selectedOngoingOrder?.total_amount ?? 0);

    try {
      let savedOrder = null;
      const nowIso = new Date().toISOString();

      if (selectedOngoingOrder) {
        if (posCart.length > 0) {
          const { error: delErr } = await supabase.from('order_items').delete().eq('order_id', selectedOngoingOrder.id);
          if (delErr) throw delErr;
          const { error: insErr } = await supabase.from('order_items').insert(posCart.map(item => ({
            order_id: selectedOngoingOrder.id,
            product_id: item.product.id,
            product_name: item.product.name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal,
          })));
          if (insErr) throw insErr;
        }

        const { data: updatedOrder, error: updErr } = await supabase
          .from('orders')
          .update({
            subtotal: calculatedSubtotal,
            total_amount: calculatedSubtotal,
            is_prebilled: true,
            prebilled_at: nowIso,
            customer_name: customerName.trim() || selectedOngoingOrder.customer_name || null,
            customer_phone: customerPhone.trim() || selectedOngoingOrder.customer_phone || null,
          })
          .eq('id', selectedOngoingOrder.id)
          .select()
          .single();
        if (updErr) throw updErr;
        savedOrder = updatedOrder;
      } else {
        const nextToken = await getNextTokenNumber(today);
        const tableNum = activeOrderTable === 'Parcel' ? 'Parcel' : (activeOrderTable + tableSuffix);
        const sectionVal = activeOrderTable === 'Parcel' ? 'Parcel' : activeOrderSection;

        const { data: newOrder, error: ordErr } = await supabase
          .from('orders')
          .insert({
            token_number: nextToken,
            waiter_id: selectedWaiterId || null,
            waiter_name: selectedWaiterId ? waiterList.find(w => w.id === selectedWaiterId)?.name : 'Self Service',
            table_number: tableNum,
            section: sectionVal,
            payment_method: 'Cash',
            subtotal: calculatedSubtotal,
            total_amount: calculatedSubtotal,
            status: 'accepted',
            is_prebilled: true,
            prebilled_at: nowIso,
            customer_name: customerName.trim() || null,
            customer_phone: customerPhone.trim() || null,
            order_date: today,
          })
          .select()
          .single();
        if (ordErr) throw ordErr;
        savedOrder = newOrder;

        const { error: insErr } = await supabase.from('order_items').insert(posCart.map(item => ({
          order_id: newOrder.id,
          product_id: item.product.id,
          product_name: item.product.name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal,
        })));
        if (insErr) throw insErr;
      }

      const itemsForPrint = posCart.length > 0
        ? posCart.map(item => ({
            product_id: item.product.id,
            product_name: item.product.name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal,
          }))
        : (selectedOngoingOrder?.order_items || []);

      const previewMath = computeBillTotals({
        subtotal: calculatedSubtotal,
        containerCharge: 0,
        discountType: 'flat',
        discountValue: 0,
        paymentMethod: 'Cash',
        gstEnabled: taxConfig.gst_enabled,
        gstRate: taxConfig.gst_rate,
        gstMode: taxConfig.gst_mode,
      });

      await saveCustomerIfProvided(customerName, customerPhone);
      void triggerReceiptPrint(
        { ...savedOrder, ...previewMath, payment_method: 'Pending (Pre-Bill)' },
        itemsForPrint,
        { isPreBill: true, isReprint: false }
      );

      clearPOSCart();
      setActiveOrderTable(null);
      setActiveParcelId(null);
      setSelectedOngoingOrder(null);
      setOrderEntryMode('dinein');
      fetchOngoingOrders();
      triggerNetworkAlert('success', `Pre-Bill #${savedOrder.token_number} printed — Table marked Pre-Billed (Red).`);
    } catch (err) {
      console.error('Pre-Bill failed:', err);
      triggerNetworkAlert('error', 'Pre-Bill failed: ' + err.message);
    }
  };

  const submitDirectCheckoutSaveOnly = async () => {
    if (!directCheckoutOrder) return;
    const isParcelOrTakeaway =
      directCheckoutOrder.table_number === 'Parcel' ||
      directCheckoutOrder.table_number === 'Takeaway' ||
      directCheckoutOrder.section === 'Parcel' ||
      directCheckoutOrder.section === 'Takeaway';
    const rawSubtotal = Number(directCheckoutOrder.subtotal ?? directCheckoutOrder.total_amount);
    const resolved = resolveCheckoutData(rawSubtotal, isParcelOrTakeaway);
    if (!resolved) return;

    const today = getLocalDateString();
    const completedAtIso = new Date().toISOString();
    const savePaymentMethod = resolved.payment_method;
    const targetOrderSnapshot = directCheckoutOrder;
    const itemsSnapshot = [...(directCheckoutOrder.order_items || [])];

    if (targetOrderSnapshot.id) {
      markOrderCompletedLocal(targetOrderSnapshot.id, savePaymentMethod);
    }
    setDirectCheckoutOrder(null);

    try {
      await saveCustomerIfProvided(customerName, customerPhone);
      if (targetOrderSnapshot.id) {
        const { error: updateError } = await supabase
          .from('orders')
          .update({
            ...resolved,
            is_prebilled: false,
            status: 'completed',
            completed_at: completedAtIso,
            completed_time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
            order_date: today,
          })
          .eq('id', targetOrderSnapshot.id);
        if (updateError) throw updateError;
      } else {
        const nextToken = await getNextTokenNumber(today);
        const { data: newOrder, error: insOrderErr } = await supabase
          .from('orders')
          .insert({
            token_number: nextToken,
            waiter_id: targetOrderSnapshot.waiter_id || null,
            waiter_name: targetOrderSnapshot.waiter_name || 'Self Service',
            table_number: targetOrderSnapshot.table_number || 'Takeaway',
            section: targetOrderSnapshot.section || 'Takeaway',
            ...resolved,
            is_prebilled: false,
            status: 'completed',
            order_date: today,
            accepted_at: completedAtIso,
            completed_at: completedAtIso,
            completed_time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
          })
          .select()
          .single();
        if (insOrderErr) throw insOrderErr;
        if (itemsSnapshot.length > 0) {
          const { error: insItemsErr } = await supabase
            .from('order_items')
            .insert(itemsSnapshot.map(item => ({ ...item, order_id: newOrder.id })));
          if (insItemsErr) throw insItemsErr;
        }
        clearPOSCart();
        setActiveOrderTable(null);
        setOrderEntryMode('dinein');
      }
      await applyAutomaticInventoryDeduction(itemsSnapshot);
      resetCheckoutExtras();
      fetchOngoingOrders();
      fetchRevenueData();
      fetchHistoryData();
      triggerNetworkAlert('success', 'Order saved & completed (no bill printed)!');
    } catch (err) {
      console.error(err);
      triggerNetworkAlert('error', 'Failed saving bill: ' + err.message);
    }
  };

  const submitDirectCheckout = async (overrideMethod = null) => {
    if (!directCheckoutOrder) return;
    const isParcelOrTakeaway =
      directCheckoutOrder.table_number === 'Parcel' ||
      directCheckoutOrder.table_number === 'Takeaway' ||
      directCheckoutOrder.section === 'Parcel' ||
      directCheckoutOrder.section === 'Takeaway';
    const rawSubtotal = Number(directCheckoutOrder.subtotal ?? directCheckoutOrder.total_amount);
    const resolved = resolveCheckoutData(rawSubtotal, isParcelOrTakeaway, overrideMethod);
    if (!resolved) return;

    const today = getLocalDateString();
    const completedAtIso = new Date().toISOString();
    const savePaymentMethod = resolved.payment_method;
    const targetOrderSnapshot = directCheckoutOrder;
    const itemsSnapshot = [...(directCheckoutOrder.order_items || [])];

    if (targetOrderSnapshot.id) {
      markOrderCompletedLocal(targetOrderSnapshot.id, savePaymentMethod);
    }
    setDirectCheckoutOrder(null);

    try {
      await saveCustomerIfProvided(customerName, customerPhone);
      let finalOrder = null;

      if (targetOrderSnapshot.id) {
        const { data: updOrder, error: updErr } = await supabase
          .from('orders')
          .update({
            ...resolved,
            is_prebilled: false,
            status: 'completed',
            completed_at: completedAtIso,
            completed_time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
            order_date: today,
          })
          .eq('id', targetOrderSnapshot.id)
          .select()
          .single();
        if (updErr) throw updErr;
        finalOrder = { ...targetOrderSnapshot, ...updOrder };
      } else {
        const nextToken = await getNextTokenNumber(today);
        const { data: newOrder, error: insOrderErr } = await supabase
          .from('orders')
          .insert({
            token_number: nextToken,
            waiter_id: targetOrderSnapshot.waiter_id || null,
            waiter_name: targetOrderSnapshot.waiter_name || 'Self Service',
            table_number: targetOrderSnapshot.table_number || 'Takeaway',
            section: targetOrderSnapshot.section || 'Takeaway',
            ...resolved,
            is_prebilled: false,
            status: 'completed',
            order_date: today,
            accepted_at: completedAtIso,
            completed_at: completedAtIso,
            completed_time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
          })
          .select()
          .single();
        if (insOrderErr) throw insOrderErr;
        if (itemsSnapshot.length > 0) {
          const { error: insItemsErr } = await supabase
            .from('order_items')
            .insert(itemsSnapshot.map(item => ({ ...item, order_id: newOrder.id })));
          if (insItemsErr) throw insItemsErr;
        }
        finalOrder = newOrder;
        clearPOSCart();
        setActiveOrderTable(null);
        setOrderEntryMode('dinein');
      }

      await applyAutomaticInventoryDeduction(itemsSnapshot);
      const afterKotItems = targetOrderSnapshot.is_takeaway_combo
        ? itemsSnapshot.filter(i => {
            const p = products.find(prod => prod.id === i.product_id);
            return p ? (p.print_kot !== false) : true;
          })
        : [];
      void triggerReceiptPrint(finalOrder, itemsSnapshot, { isReprint: false, afterKotItems });
      resetCheckoutExtras();
      fetchOngoingOrders();
      fetchRevenueData();
      fetchHistoryData();
    } catch (err) {
      console.error(err);
      triggerNetworkAlert('error', 'Checkout error: ' + err.message);
    }
  };

  useEffect(() => {
    if (directCheckoutOrder && autoCashSettleRef.current) {
      autoCashSettleRef.current = false;
      submitDirectCheckout('Cash');
    }
  }, [directCheckoutOrder]);

  const [timeTicker, setTimeTicker] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => {
      setTimeTicker(prev => prev + 1);
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const adjustOngoingQty = (index, delta) => {
    setOngoingOrderItems(prev => prev.map((item, idx) => {
      if (idx === index) {
        const newQty = Math.max(1, item.quantity + delta);
        return {
          ...item,
          quantity: newQty,
          subtotal: newQty * item.rate
        };
      }
      return item;
    }));
  };

  const removeOngoingItem = (index) => {
    setOngoingOrderItems(prev => prev.filter((_, idx) => idx !== index));
  };

  const addProductToOngoing = (prod, variant = 'Full') => {
    const sec = selectedOngoingOrder?.section || activePricingSection;
    const portions = getDishPortions(prod, sec);
    const actualVariant = portions.length > 1 ? variant : '';
    const rate = getPortionRate(prod, actualVariant || 'Full', sec);

    // Check if item already exists in ongoingOrderItems
    const existingIdx = ongoingOrderItems.findIndex(i => i.product_id === prod.id && (i.variant || '') === actualVariant);
    if (existingIdx > -1) {
      adjustOngoingQty(existingIdx, 1);
    } else {
      setOngoingOrderItems(prev => [
        ...prev,
        {
          product_id: prod.id,
          product_name: prod.name,
          variant: actualVariant,
          quantity: 1,
          rate: rate,
          subtotal: rate
        }
      ]);
    }
  };

  const addProductToPopupCart = (product, variant = 'Full') => {
    const sec = addItemsPopupOrder?.section || activePricingSection;
    const portions = getDishPortions(product, sec);
    const actualVariant = portions.length > 1 ? variant : '';
    const rate = getPortionRate(product, actualVariant || 'Full', sec);
    const existing = addItemsPopupCart.find(item => item.product_id === product.id && (item.variant || '') === actualVariant);

    if (existing) {
      setAddItemsPopupCart(addItemsPopupCart.map(item =>
        (item.product_id === product.id && item.variant === actualVariant)
          ? { ...item, quantity: item.quantity + 1, subtotal: (item.quantity + 1) * rate }
          : item
      ));
    } else {
      setAddItemsPopupCart([...addItemsPopupCart, {
        product_id: product.id,
        product_name: product.name,
        variant: actualVariant,
        quantity: 1,
        rate,
        subtotal: rate
      }]);
    }
  };

  const adjustPopupCartQty = (index, delta) => {
    const item = addItemsPopupCart[index];
    const newQty = item.quantity + delta;
    if (newQty <= 0) {
      setAddItemsPopupCart(addItemsPopupCart.filter((_, i) => i !== index));
    } else {
      setAddItemsPopupCart(addItemsPopupCart.map((c, i) =>
        i === index
          ? { ...c, quantity: newQty, subtotal: newQty * c.rate }
          : c
      ));
    }
  };

  const removePopupCartItem = (index) => {
    setAddItemsPopupCart(addItemsPopupCart.filter((_, i) => i !== index));
  };

  const submitAddItemsToOngoing = async () => {
    if (!addItemsPopupOrder || addItemsPopupCart.length === 0) return;

    try {
      // 1. Fetch current items of this order from database
      const { data: existingItems, error: fetchError } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', addItemsPopupOrder.id);

      if (fetchError) throw fetchError;

      // 2. Merge existing items with new popup items
      const mergedItems = [...(existingItems || [])];

      for (const popupItem of addItemsPopupCart) {
        const existingIdx = mergedItems.findIndex(
          item => item.product_id === popupItem.product_id && item.variant === popupItem.variant
        );

        if (existingIdx > -1) {
          const existingItem = mergedItems[existingIdx];
          const newQty = existingItem.quantity + popupItem.quantity;
          mergedItems[existingIdx] = {
            ...existingItem,
            quantity: newQty,
            subtotal: newQty * existingItem.rate
          };
        } else {
          mergedItems.push({
            order_id: addItemsPopupOrder.id,
            product_id: popupItem.product_id,
            product_name: popupItem.product_name,
            variant: popupItem.variant,
            quantity: popupItem.quantity,
            rate: popupItem.rate,
            subtotal: popupItem.subtotal
          });
        }
      }

      const newTotalAmount = mergedItems.reduce((sum, item) => sum + item.subtotal, 0);

      // 3. Delete existing items
      const { error: deleteError } = await supabase
        .from('order_items')
        .delete()
        .eq('order_id', addItemsPopupOrder.id);

      if (deleteError) throw deleteError;

      // 4. Insert merged items
      const { error: insertError } = await supabase
        .from('order_items')
        .insert(mergedItems.map(item => ({
          order_id: addItemsPopupOrder.id,
          product_id: item.product_id,
          product_name: item.product_name,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        })));

      if (insertError) throw insertError;

      // 5. Update order total in database
      const { error: updateError } = await supabase
        .from('orders')
        .update({ total_amount: newTotalAmount })
        .eq('id', addItemsPopupOrder.id);

      if (updateError) throw updateError;

      // 6. Print console for KOT containing ONLY the newly added items
      const kotFilteredItems = addItemsPopupCart.filter(item => {
        const p = products.find(prod => prod.id === item.product_id);
        return p ? (p.print_kot !== false) : true;
      }).map(item => ({
        product_name: item.product_name,
        variant: item.variant,
        quantity: item.quantity
      }));

      if (kotFilteredItems.length > 0) {
        enqueuePrintJobs([{
          type: 'kot',
          data: {
            token: addItemsPopupOrder.token_number,
            table: addItemsPopupOrder.table_number,
            section: addItemsPopupOrder.section,
            is_cancellation: false,
            items: sortPrintItemsByPriority(
              addItemsPopupCart.filter(item => {
                const p = products.find(prod => prod.id === item.product_id);
                return p ? (p.print_kot !== false) : true;
              }),
              products,
              departmentPriorities
            )
          }
        }]);
      }

      // 7. Refresh ongoing tables, close popup and alert success
      fetchOngoingOrders();
      setAddItemsPopupOrder(null);
      setAddItemsPopupCart([]);
      triggerNetworkAlert('success', "Items added to table bill!");
    } catch (err) {
      console.error("Error adding items to ongoing table:", err);
      triggerNetworkAlert('error', "Error adding items: " + err.message);
    }
  };

  const saveOngoingOrderChanges = async (kotCancelChoice = null) => {
    if (!selectedOngoingOrder) return;
    try {
      const calculatedTotal = ongoingOrderItems.reduce((sum, item) => sum + item.subtotal, 0);

      // Calculate added items / increased quantities for KOT print
      const kotItemsToPrint = [];
      for (const ongoingItem of ongoingOrderItems) {
        const productObj = products.find(p => p.id === ongoingItem.product_id);
        const shouldPrintKOT = productObj ? (productObj.print_kot !== false) : true;

        if (shouldPrintKOT) {
          const originalItem = originalOrderItems.find(
            ori => ori.product_id === ongoingItem.product_id && ori.variant === ongoingItem.variant
          );
          const originalQty = originalItem ? originalItem.quantity : 0;
          const addedQty = ongoingItem.quantity - originalQty;

          if (addedQty > 0) {
            kotItemsToPrint.push({
              product_id: ongoingItem.product_id,
              product_name: ongoingItem.product_name,
              variant: ongoingItem.variant,
              quantity: addedQty
            });
          }
        }
      }
      const cancelledKotItems = getKOTRemovedDiff(ongoingOrderItems, originalOrderItems, products);

      if (kotCancelChoice === null && (cancelledKotItems.length > 0 || ongoingOrderItems.length === 0)) {
        setCancelledKotChoiceModal({
          source: 'ongoing_save',
          removedItems: cancelledKotItems,
          table: selectedOngoingOrder.table_number,
          section: selectedOngoingOrder.section,
          token: selectedOngoingOrder.token_number,
          isEmptyCart: ongoingOrderItems.length === 0,
        });
        return;
      }

      if (ongoingOrderItems.length === 0) {
        await executeCancelOrder(selectedOngoingOrder, 'All items taken back', kotCancelChoice === 'print');
        return;
      }

      // 1. Delete existing items
      const { error: deleteError } = await supabase
        .from('order_items')
        .delete()
        .eq('order_id', selectedOngoingOrder.id);
      if (deleteError) throw deleteError;

      // 2. Insert new items
      if (ongoingOrderItems.length > 0) {
        const { error: insertError } = await supabase
          .from('order_items')
          .insert(ongoingOrderItems.map(item => ({
            order_id: selectedOngoingOrder.id,
            product_id: item.product_id,
            product_name: item.product_name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal
          })));
        if (insertError) throw insertError;
      }

      // 3. Log modification if items/total changed + update order amount
      const prevTotal = Number(selectedOngoingOrder.total_amount || 0);
      const nextMods = Array.isArray(selectedOngoingOrder.modification_logs)
        ? [...selectedOngoingOrder.modification_logs]
        : [];
      if (cancelledKotItems.length > 0 || Math.abs(prevTotal - calculatedTotal) > 0.01) {
        nextMods.push({
          modified_at: new Date().toISOString(),
          old_total: prevTotal,
          new_total: calculatedTotal,
          summary: cancelledKotItems.length > 0
            ? `KOT edited · ${cancelledKotItems.map(c => `${c.product_name} -${c.quantity}`).join(', ')}`
            : `Table items updated (₹${prevTotal} -> ₹${calculatedTotal})`,
        });
      }

      const { error: updateError } = await supabase
        .from('orders')
        .update({
          total_amount: calculatedTotal,
          modification_logs: nextMods,
          customer_name: customerName.trim() || selectedOngoingOrder.customer_name || null,
          customer_phone: customerPhone.trim() || selectedOngoingOrder.customer_phone || null,
        })
        .eq('id', selectedOngoingOrder.id);
      if (updateError) throw updateError;

      // 4. Trigger added KOT and (if requested) cancellation KOT print
      await emitKotSlips({
        addedItems: kotItemsToPrint,
        removedItems: kotCancelChoice === 'print' ? cancelledKotItems : [],
        token: selectedOngoingOrder.token_number,
        table: selectedOngoingOrder.table_number,
        section: selectedOngoingOrder.section,
      });

      triggerNetworkAlert('success', "Order updated!");
      fetchOngoingOrders();
      setSelectedOngoingOrder(null);
    } catch (err) {
      console.error("Error saving ongoing order changes:", err);
      triggerNetworkAlert('error', "Error saving: " + err.message);
    }
  };


  const printOngoingKOT = () => {
    if (!selectedOngoingOrder || ongoingOrderItems.length === 0) return;

    const kotFilteredItems = sortPrintItemsByPriority(
      ongoingOrderItems.filter(i => {
        const p = products.find(prod => prod.id === i.product_id);
        return p ? (p.print_kot !== false) : true;
      }),
      products,
      departmentPriorities
    ).map(i => ({
      product_id: i.product_id,
      product_name: i.product_name,
      variant: i.variant,
      quantity: i.quantity
    }));

    if (kotFilteredItems.length > 0) {
      enqueuePrintJobs([{
        type: 'kot',
        data: {
          token: selectedOngoingOrder.token_number,
          table: selectedOngoingOrder.table_number,
          section: selectedOngoingOrder.section,
          is_cancellation: false,
          items: kotFilteredItems
        }
      }]);
    } else {
      triggerNetworkAlert('error', "No KOT items in this order!");
    }
  };

  const printKOTForOrder = (order) => {
    if (!order) return;
    const items = order.order_items || [];
    const kotFilteredItems = sortPrintItemsByPriority(
      items.filter(i => {
        const p = products.find(prod => prod.id === i.product_id);
        return p ? (p.print_kot !== false) : true;
      }),
      products,
      departmentPriorities
    ).map(i => ({
      product_id: i.product_id,
      product_name: i.product_name,
      variant: i.variant,
      quantity: i.quantity
    }));

    if (kotFilteredItems.length > 0) {
      enqueuePrintJobs([{
        type: 'kot',
        data: {
          token: order.token_number,
          table: order.table_number,
          section: order.section,
          is_cancellation: false,
          items: kotFilteredItems
        }
      }]);
    } else {
      triggerNetworkAlert('error', "No KOT items in this order!");
    }
  };

  const checkoutOngoingOrderOffline = () => {
    if (!selectedOngoingOrder) return;
    const calculatedTotal = ongoingOrderItems.reduce((sum, item) => sum + item.subtotal, 0);
    const today = getLocalDateString();

    const savePaymentMethod = paymentMethod === 'Split'
      ? `Split (Cash: ${parseFloat(splitCashAmount) || 0}, Online: ${parseFloat(splitOnlineAmount) || 0})`
      : paymentMethod;

    const orderForPrint = {
      ...selectedOngoingOrder,
      status: 'completed',
      total_amount: calculatedTotal,
      payment_method: savePaymentMethod,
      order_date: today
    };

    // Update local ongoing orders list: mark as completed
    const updatedOngoingOrders = ongoingOrders.map(o => {
      if (o.id === selectedOngoingOrder.id) {
        return {
          ...o,
          status: 'completed',
          total_amount: calculatedTotal,
          payment_method: savePaymentMethod,
          order_date: today,
          order_items: ongoingOrderItems
        };
      }
      return o;
    });
    setOngoingOrders(updatedOngoingOrders);
    localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(updatedOngoingOrders));

    // Queue: UPDATE_ORDER items then COMPLETE_ORDER
    queueOfflineAction({
      type: 'UPDATE_ORDER',
      orderId: selectedOngoingOrder.id,
      total_amount: calculatedTotal,
      items: ongoingOrderItems.map(item => ({
        product_id: item.product_id,
        product_name: item.product_name,
        variant: item.variant,
        quantity: item.quantity,
        rate: item.rate,
        subtotal: item.subtotal
      }))
    });
    queueOfflineAction({
      type: 'COMPLETE_ORDER',
      orderId: selectedOngoingOrder.id,
      payment_method: savePaymentMethod,
      order_date: today
    });

    // Print bill
    triggerReceiptPrint(orderForPrint, ongoingOrderItems);
    triggerNetworkAlert('success', "Table checked out! (Offline — will sync when reconnected)");

    setDirectCheckoutOrder(null);
    resetCheckoutExtras();
    setSelectedOngoingOrder(null);
    fetchOngoingOrders();
    fetchRevenueData();
    fetchHistoryData();
  };

  const checkoutOngoingOrder = async () => {
    if (!selectedOngoingOrder) return;

    const isParcelOrTakeaway =
      selectedOngoingOrder.table_number === 'Parcel' ||
      selectedOngoingOrder.table_number === 'Takeaway' ||
      selectedOngoingOrder.section === 'Parcel' ||
      selectedOngoingOrder.section === 'Takeaway';
    const calculatedSubtotal = ongoingOrderItems.reduce((sum, item) => sum + item.subtotal, 0);
    const resolved = resolveCheckoutData(calculatedSubtotal, isParcelOrTakeaway);
    if (!resolved) return;
    const itemsSnapshot = [...ongoingOrderItems];

    try {
      await saveCustomerIfProvided(customerName, customerPhone);
      // 1. Delete existing items and insert new ones
      const { error: deleteError } = await supabase
        .from('order_items')
        .delete()
        .eq('order_id', selectedOngoingOrder.id);
      if (deleteError) throw deleteError;

      if (itemsSnapshot.length > 0) {
        const { error: insertError } = await supabase
          .from('order_items')
          .insert(itemsSnapshot.map(item => ({
            order_id: selectedOngoingOrder.id,
            product_id: item.product_id,
            product_name: item.product_name,
            variant: item.variant,
            quantity: item.quantity,
            rate: item.rate,
            subtotal: item.subtotal
          })));
        if (insertError) throw insertError;
      }

      const completedAtIso = new Date().toISOString();
      const prevTotal = Number(selectedOngoingOrder.total_amount || 0);
      const nextMods = Array.isArray(selectedOngoingOrder.modification_logs)
        ? [...selectedOngoingOrder.modification_logs]
        : [];
      if (prevTotal > 0 && Math.abs(prevTotal - calculatedSubtotal) > 0.01) {
        nextMods.push({
          modified_at: completedAtIso,
          old_total: prevTotal,
          new_total: calculatedSubtotal,
          summary: `Checkout edited (₹${prevTotal} -> ₹${calculatedSubtotal})`,
        });
      }

      // 2. Update order to completed state with tax/discount/NC/occupancy metadata
      const { data: updatedOrder, error: updateError } = await supabase
        .from('orders')
        .update({
          ...resolved,
          is_prebilled: false,
          status: 'completed',
          completed_at: completedAtIso,
          completed_time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
          modification_logs: nextMods,
          order_date: getLocalDateString(),
        })
        .eq('id', selectedOngoingOrder.id)
        .select()
        .single();
      if (updateError) throw updateError;

      // 3. Apply automatic stock deduction + print final bill
      await applyAutomaticInventoryDeduction(itemsSnapshot);
      void triggerReceiptPrint(updatedOrder, itemsSnapshot, { isReprint: false });

      triggerNetworkAlert('success', resolved.is_nc ? 'No Charge (NC) Bill Logged!' : 'Table checked out!');
      resetCheckoutExtras();
      setSelectedOngoingOrder(null);
      refreshAll();
    } catch (err) {
      console.error("Error checking out ongoing order:", err);
      triggerNetworkAlert('error', 'Checkout error: ' + err.message);
    }
  };

  const cancelOngoingOrder = () => {
    if (!selectedOngoingOrder) return;
    // Use in-app confirm modal instead of window.confirm (which can break input focus in Electron)
    setCancelConfirmOrder(selectedOngoingOrder);
  };

  const executeCancelOrder = async (orderToCancel, customReason = cancelReason, printCancelledKot = false) => {
    setCancelConfirmOrder(null);
    if (!orderToCancel) return;
    try {
      if (printCancelledKot) {
        const kotItems = (orderToCancel.order_items || []).filter(i => {
          const prod = products.find(p => p.id === i.product_id);
          return prod ? prod.print_kot !== false : true;
        });
        if (kotItems.length > 0) {
          await emitKotSlips({
            addedItems: [],
            removedItems: kotItems,
            token: orderToCancel.token_number,
            table: orderToCancel.table_number,
            section: orderToCancel.section,
          });
        }
      }
      const { error } = await supabase
        .from('orders')
        .update({
          status: 'rejected',
          cancellation_reason: (customReason || cancelReason || 'Cancelled at counter').trim(),
          cancelled_at: new Date().toISOString(),
          cancelled_by: isOwnerUnlocked ? 'Owner / Admin' : 'Counter Staff',
          cancelled_stage:
            orderToCancel.status === 'pending'
              ? 'waiter_pending'
              : orderToCancel.status === 'completed'
                ? 'post_bill'
                : 'kitchen_ongoing',
        })
        .eq('id', orderToCancel.id);
      if (error) throw error;

      // Update local state immediately
      const updatedOngoingOrders = ongoingOrders.filter(o => o.id !== orderToCancel.id);
      setOngoingOrders(updatedOngoingOrders);
      localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(updatedOngoingOrders));

      setSelectedOrderIds(prev => prev.filter(id => id !== orderToCancel.id));

      triggerNetworkAlert('success', printCancelledKot ? "Cancelled KOT printed & order cancelled." : "Order cancelled & logged.");
      fetchOngoingOrders();
      setSelectedOngoingOrder(null);
      setActiveOrderTable(null);
      setActiveParcelId(null);
      clearPOSCart();
      setCancelReason('Customer Left / Requested');
      refreshAll();
    } catch (err) {
      console.error("Error cancelling order:", err);
      triggerNetworkAlert('error', "Error: " + err.message);
    }
  };

  const resolveCancelledKotChoice = async (printCancelledKot) => {
    const snap = cancelledKotChoiceModal;
    setCancelledKotChoiceModal(null);
    if (!snap) return;
    const choice = printCancelledKot ? 'print' : 'just';
    if (snap.source === 'ongoing_save') {
      await saveOngoingOrderChanges(choice);
    } else {
      await saveOrderToTableAction(Boolean(snap.printAddedKot), choice);
    }
  };

  // Multi-Order Selection & Cancellation Helpers
  const toggleSelectOrder = (orderId, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    setSelectedOrderIds(prev =>
      prev.includes(orderId) ? prev.filter(id => id !== orderId) : [...prev, orderId]
    );
  };

  const selectAllInList = (ordersList) => {
    const listIds = ordersList.map(o => o.id);
    const allSelected = listIds.length > 0 && listIds.every(id => selectedOrderIds.includes(id));
    if (allSelected) {
      setSelectedOrderIds(prev => prev.filter(id => !listIds.includes(id)));
    } else {
      setSelectedOrderIds(prev => Array.from(new Set([...prev, ...listIds])));
    }
  };

  const clearOrderSelection = () => {
    setSelectedOrderIds([]);
  };

  const promptBulkCancelForList = (candidateOrders) => {
    const targetOrders = candidateOrders.filter(o => selectedOrderIds.includes(o.id));
    if (targetOrders.length === 0) return;
    setBulkCancelConfirmList(targetOrders);
  };

  const executeBulkCancelOrders = async (ordersToCancel, customReason = cancelReason, printCancelledKot = false) => {
    setBulkCancelConfirmList(null);
    if (!ordersToCancel || ordersToCancel.length === 0) return;

    const ids = ordersToCancel.map(o => o.id);
    const idSet = new Set(ids);

    try {
      if (printCancelledKot) {
        for (const ord of ordersToCancel) {
          const kotItems = (ord.order_items || []).filter(i => {
            const prod = products.find(p => p.id === i.product_id);
            return prod ? prod.print_kot !== false : true;
          });
          if (kotItems.length > 0) {
            await emitKotSlips({
              addedItems: [],
              removedItems: kotItems,
              token: ord.token_number,
              table: ord.table_number,
              section: ord.section,
            });
          }
        }
      }
      const { error } = await supabase
        .from('orders')
        .update({
          status: 'rejected',
          cancellation_reason: (customReason || cancelReason || 'Bulk cancelled at counter').trim(),
          cancelled_at: new Date().toISOString(),
          cancelled_by: isOwnerUnlocked ? 'Owner / Admin' : 'Counter Staff',
          cancelled_stage: 'bulk_cancel',
        })
        .in('id', ids);
      if (error) throw error;
      setCancelReason('Customer Left / Requested');

      // Update local state and cache immediately
      const updatedOngoingOrders = ongoingOrders.filter(o => !idSet.has(o.id));
      setOngoingOrders(updatedOngoingOrders);
      localStorage.setItem('chowpati_cache_ongoing_orders', JSON.stringify(updatedOngoingOrders));

      // If active order in POS was among cancelled orders, reset POS
      if (selectedOngoingOrder && idSet.has(selectedOngoingOrder.id)) {
        setSelectedOngoingOrder(null);
        setActiveOrderTable(null);
        setActiveParcelId(null);
        clearPOSCart();
      }

      // Clear from selectedOrderIds
      setSelectedOrderIds(prev => prev.filter(id => !idSet.has(id)));

      triggerNetworkAlert('success', `${ids.length} order(s) ${printCancelledKot ? 'cancelled with KOT print' : 'cancelled'}.`);
      fetchOngoingOrders();
      refreshAll();
    } catch (err) {
      console.error("Error cancelling multiple orders:", err);
      triggerNetworkAlert('error', "Error cancelling orders: " + err.message);
    }
  };

  const fetchGrocery = async () => {
    try {
      if (isAvailable()) {
        const { data } = await supabase.from('grocery_inventory').select('*').order('item_name', { ascending: true });
        if (data) {
          setGroceryItems(data);
          localStorage.setItem('chowpati_cache_grocery', JSON.stringify(data));
          return;
        }
      }
    } catch (err) {
      console.error("Error fetching grocery, falling back to cache:", err);
    }

    const cached = localStorage.getItem('chowpati_cache_grocery');
    if (cached) {
      setGroceryItems(JSON.parse(cached));
    }
  };

  const fetchCustomers = async () => {
    try {
      const { data } = await supabase.from('customers').select('*').order('last_visit', { ascending: false });
      if (data) setCustomers(data);
    } catch (err) {
      console.warn('Could not fetch customers:', err);
    }
  };

  const fetchDishRecipes = async () => {
    try {
      const { data } = await supabase.from('dish_recipes').select('*');
      if (data) setDishRecipes(data);
    } catch (err) {
      console.warn('Could not fetch dish recipes:', err);
    }
  };

  const saveCustomerIfProvided = async (rawName, rawPhone) => {
    const cleanPhone = String(rawPhone || '').trim();
    const cleanName = String(rawName || '').trim();
    if (!cleanPhone && !cleanName) return;
    try {
      const existing = customers.find((c) =>
        (cleanPhone && String(c.phone || '').trim() === cleanPhone) ||
        (!cleanPhone && cleanName && String(c.name || '').trim().toLowerCase() === cleanName.toLowerCase())
      );
      const nowIso = new Date().toISOString();
      if (existing) {
        await supabase.from('customers').update({
          name: cleanName || existing.name || 'Guest',
          phone: cleanPhone || existing.phone || '',
          visit_count: Number(existing.visit_count || 1) + 1,
          last_visit: nowIso,
        }).eq('id', existing.id);
      } else {
        await supabase.from('customers').insert({
          name: cleanName || 'Guest',
          phone: cleanPhone,
          visit_count: 1,
          last_visit: nowIso,
        });
      }
      fetchCustomers();
    } catch (err) {
      console.warn('Could not upsert customer:', err);
    }
  };

  const applyAutomaticInventoryDeduction = async (soldItems = []) => {
    if (inventoryMode !== 'automatic' || !Array.isArray(soldItems) || soldItems.length === 0) return;
    try {
      const { updates, lowStockAlerts } = computeAutomaticStockDeductions({
        orderItems: soldItems,
        recipes: dishRecipes,
        inventory: groceryItems,
      });
      if (updates.length === 0) return;
      await Promise.all(
        updates.map((u) => supabase.from('grocery_inventory').update({ current_stock: u.nextStock }).eq('id', u.id))
      );
      await fetchGrocery();
      if (lowStockAlerts.length > 0) {
        triggerNetworkAlert('error', `Low Stock Alert (Auto-Deduct): ${lowStockAlerts.slice(0, 3).join(', ')}`);
      }
    } catch (err) {
      console.warn('Auto stock deduction failed:', err);
    }
  };

  const handleSaveDishRecipe = async (recipe) => {
    try {
      const existing = dishRecipes.find(
        (r) => String(r.product_id) === String(recipe.product_id) && String(r.variant || 'Full') === String(recipe.variant || 'Full')
      );
      if (existing) {
        await supabase.from('dish_recipes').update({
          product_name: recipe.product_name,
          ingredients: recipe.ingredients,
          updated_at: new Date().toISOString(),
        }).eq('id', existing.id);
      } else {
        await supabase.from('dish_recipes').insert({
          product_id: recipe.product_id,
          product_name: recipe.product_name,
          variant: recipe.variant || 'Full',
          ingredients: recipe.ingredients,
          updated_at: new Date().toISOString(),
        });
      }
      await fetchDishRecipes();
      triggerNetworkAlert('success', `Saved stock deduction recipe for ${recipe.product_name} (${recipe.variant})`);
    } catch (err) {
      triggerNetworkAlert('error', 'Could not save recipe: ' + (err.message || 'Error'));
    }
  };

  const handleDeleteDishRecipe = async (id) => {
    if (!id) return;
    await supabase.from('dish_recipes').delete().eq('id', id);
    await fetchDishRecipes();
    triggerNetworkAlert('success', 'Dish stock recipe deleted.');
  };

  const saveCategoryPriority = async (dept, priorityVal) => {
    const parsed = parseInt(priorityVal, 10);
    const next = { ...departmentPriorities };
    if (!priorityVal || Number.isNaN(parsed) || parsed <= 0) {
      delete next[dept];
    } else {
      next[dept] = parsed;
    }
    setDepartmentPriorities(next);
    await supabase.from('settings').update({ department_priorities: next }).eq('id', 1);
  };

  const fetchExpenses = async () => {
    try {
      if (isAvailable()) {
        const { data } = await supabase.from('expenses').select('*').order('created_at', { ascending: false });
        if (data) {
          setExpenses(data);
          localStorage.setItem('chowpati_cache_expenses', JSON.stringify(data));
          return;
        }
      }
    } catch (err) {
      console.error("Error fetching expenses, falling back to cache:", err);
    }

    const cached = localStorage.getItem('chowpati_cache_expenses');
    if (cached) {
      setExpenses(JSON.parse(cached));
    }
  };

  const fetchRevenueData = async () => {
    const today = getLocalDateString();
    try {
      if (isAvailable()) {
        const { data: allOrdersData } = await supabase
          .from('orders')
          .select(`*, order_items(*)`)
          .order('created_at', { ascending: false });

        const { data: eData } = await supabase
          .from('expenses')
          .select('*')
          .order('created_at', { ascending: false });

        const allOrd = allOrdersData || [];
        const allExp = eData || [];
        setAllReportOrders(allOrd);
        const todayComp = allOrd.filter((o) => o.order_date === today && o.status === 'completed');
        const todayExp = allExp.filter((e) => (e.date || e.expense_date) === today);
        setRevenueOrders(todayComp);
        setRevenueExpenses(todayExp);
        localStorage.setItem(`chowpati_cache_revenue_${today}`, JSON.stringify({ orders: todayComp, expenses: todayExp }));
        return;
      }
    } catch (err) {
      console.error("Error fetching revenue data, falling back to cache:", err);
    }

    const cached = localStorage.getItem(`chowpati_cache_revenue_${today}`);
    if (cached) {
      const revData = JSON.parse(cached);
      setRevenueOrders(revData.orders || []);
      setRevenueExpenses(revData.expenses || []);
    }
  };

  const fetchHistoryData = async () => {
    const cacheKey = `chowpati_cache_history_${historyRange.start}_${historyRange.end}`;
    try {
      if (isAvailable()) {
        const { data: orders } = await supabase
          .from('orders')
          .select('order_date, total_amount')
          .in('status', ['accepted', 'completed'])
          .gte('order_date', historyRange.start)
          .lte('order_date', historyRange.end);

        const { data: expenses } = await supabase
          .from('expenses')
          .select('date, amount')
          .gte('date', historyRange.start)
          .lte('date', historyRange.end);

        const dateMap = {};
        orders?.forEach(o => {
          if (!dateMap[o.order_date]) dateMap[o.order_date] = { revenue: 0, expense: 0, ordersCount: 0 };
          dateMap[o.order_date].revenue += Number(o.total_amount);
          dateMap[o.order_date].ordersCount += 1;
        });

        expenses?.forEach(e => {
          if (!dateMap[e.date]) dateMap[e.date] = { revenue: 0, expense: 0, ordersCount: 0 };
          dateMap[e.date].expense += Number(e.amount);
        });

        const list = Object.keys(dateMap).map(d => ({
          date: d,
          revenue: dateMap[d].revenue,
          expense: dateMap[d].expense,
          ordersCount: dateMap[d].ordersCount,
          profit: dateMap[d].revenue - dateMap[d].expense
        })).sort((a, b) => b.date.localeCompare(a.date));

        setHistoryDays(list);
        localStorage.setItem(cacheKey, JSON.stringify(list));
        return;
      }
    } catch (err) {
      console.error("Error fetching history data, falling back to cache:", err);
    }

    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      setHistoryDays(JSON.parse(cached));
    }
  };

  // Register latest fetch functions into the ref so refreshAll always calls current versions
  refreshFnsRef.current = { fetchOngoingOrders, fetchRevenueData, fetchHistoryData };

  // Search items in POS text bar (no auto-add)
  const handlePOSBarcodeSearch = (e) => {
    setPosSearch(e.target.value);
  };

  const moveDomGridCursor = (attrName, totalCount, currentIdx, direction) => {
    if (totalCount <= 0) return 0;
    const clamped = Math.max(0, Math.min(totalCount - 1, currentIdx));
    if (direction === 'left') return Math.max(0, clamped - 1);
    if (direction === 'right') return Math.min(totalCount - 1, clamped + 1);

    const curEl = document.querySelector(`[${attrName}="${clamped}"]`);
    const allEls = Array.from(document.querySelectorAll(`[${attrName}]`));
    if (!curEl || allEls.length === 0) {
      return direction === 'up'
        ? Math.max(0, clamped - 4)
        : Math.min(totalCount - 1, clamped + 4);
    }
    const curRect = curEl.getBoundingClientRect();
    const curCenterX = curRect.left + curRect.width / 2;
    const candidates = allEls
      .map(el => ({ idx: parseInt(el.getAttribute(attrName), 10), rect: el.getBoundingClientRect() }))
      .filter(item => {
        if (Number.isNaN(item.idx)) return false;
        const cy = item.rect.top + item.rect.height / 2;
        return direction === 'down' ? cy > curRect.bottom - 4 : cy < curRect.top + 4;
      });
    if (candidates.length === 0) return clamped;
    const targetY = direction === 'down'
      ? Math.min(...candidates.map(c => c.rect.top))
      : Math.max(...candidates.map(c => c.rect.top));
    const sameRow = candidates.filter(c => Math.abs(c.rect.top - targetY) < 28);
    sameRow.sort((a, b) => {
      const ax = (a.rect.left + a.rect.width / 2) - curCenterX;
      const bx = (b.rect.left + b.rect.width / 2) - curCenterX;
      return Math.abs(ax) - Math.abs(bx);
    });
    return sameRow[0] ? sameRow[0].idx : clamped;
  };

  useEffect(() => {
    if (activeOrderTable !== null || activeParcelId !== null) {
      document.querySelector(`[data-product-idx="${selectedProductIndex}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedProductIndex, activeOrderTable, activeParcelId]);

  useEffect(() => {
    if (activeTab === 'billing' && activeOrderTable === null) {
      document.querySelector(`[data-dash-idx="${focusedDashboardIdx}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [focusedDashboardIdx, activeTab, activeOrderTable]);

  const handlePOSInputKeyDown = (e) => {
    const trimmed = posSearch.trim();
    const filtered = filterPosProducts(products, activeDepartmentFilter, activeFoodTypeFilter, posSearch);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedProductIndex(prev => moveDomGridCursor('data-product-idx', filtered.length, prev, 'down'));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedProductIndex(prev => moveDomGridCursor('data-product-idx', filtered.length, prev, 'up'));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (trimmed) {
        const exactSerial = products.find(p => String(p.serial_number || '').trim().toLowerCase() === trimmed.toLowerCase());
        if (exactSerial) {
          handleDishCardSelect(exactSerial, 'pos');
          setPosSearch('');
          setSelectedProductIndex(0);
          return;
        }
      }
      if (filtered.length > 0) {
        const productToAdd = filtered[selectedProductIndex] || filtered[0];
        handleDishCardSelect(productToAdd, 'pos');
        setPosSearch('');
        setSelectedProductIndex(0);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (posSearch) {
        setPosSearch('');
        setSelectedProductIndex(0);
      } else {
        e.target.blur();
      }
    }
  };

  const dashboardCards = useMemo(() => {
    const map = {};
    if (typeof tableSections === 'object' && tableSections !== null && !Array.isArray(tableSections)) {
      Object.assign(map, tableSections);
    } else if (typeof settingsObj?.table_sections === 'object' && settingsObj?.table_sections !== null) {
      Object.assign(map, settingsObj.table_sections);
    }
    const secList = (sections && sections.length > 0) ? sections : ['FAM', 'COM'];
    const cards = [];
    secList.forEach(secName => {
      tables
        .filter(t => (map[t] || secList[0] || 'FAM') === secName)
        .forEach(tName => {
          const activeOrder = ongoingOrders.find(
            o => o.status === 'accepted' && o.section === secName && (o.table_number === tName || o.table_number.startsWith(tName))
          ) || null;
          cards.push({ kind: 'table', table: tName, section: secName, activeOrder });
        });
    });
    cards.push({ kind: 'new_parcel', table: 'Parcel', section: 'Parcel', activeOrder: null });
    ongoingOrders
      .filter(o => o.status === 'accepted' && o.table_number === 'Parcel')
      .forEach(order => {
        cards.push({ kind: 'parcel', table: 'Parcel', section: 'Parcel', activeOrder: order });
      });
    return cards;
  }, [tables, sections, tableSections, settingsObj, ongoingOrders]);

  const openPreBilledEdit = (ord, tName, secName) => {
    if (!ord) return;
    setPreBilledTablePrompt(null);
    setOrderEntryMode('dinein');
    setSelectedOngoingOrder(ord);
    setOriginalOrderItems(ord.order_items || []);
    const mapped = (ord.order_items || []).map(item => {
      const prod = products.find(p => p.id === item.product_id) || {
        id: item.product_id,
        name: item.product_name,
        rate_full: item.rate,
        rate_half: null,
        print_kot: true
      };
      return {
        product: prod,
        variant: item.variant,
        quantity: item.quantity,
        rate: item.rate,
        subtotal: item.subtotal
      };
    });
    setPosCart(mapped);
    setTableSuffix(ord.table_number.substring(tName.length));
    setSelectedWaiterId(ord.waiter_id || '');
    setCustomerName(ord.customer_name || '');
    setCustomerPhone(ord.customer_phone || '');
    setSelectedTable(tName);
    setSelectedSection(secName);
    setActiveOrderTable(tName);
    setActiveOrderSection(secName);
    setPosSearch('');
  };

  const openPreBilledSettle = (ord) => {
    if (!ord) return;
    setPreBilledTablePrompt(null);
    resetCheckoutExtras(true);
    setCustomerPhone(ord.customer_phone || '');
    setCustomerName(ord.customer_name || '');
    setOrderPax(ord.pax ? String(ord.pax) : '1');
    setDirectCheckoutOrder(ord);
  };

  const openDashboardTableCard = (tName, secName, activeOrder) => {
    const isYellow = !!activeOrder;
    if (isAdminMoveMode) {
      if (!adminTapSourceTable) {
        if (isYellow) {
          setAdminTapSourceTable({ table: tName, section: secName });
        } else {
          triggerNetworkAlert('error', `Table ${tName} (${secName}) is free. Select an occupied table first to move.`);
        }
      } else if (adminTapSourceTable.table === tName && adminTapSourceTable.section === secName) {
        setAdminTapSourceTable(null);
      } else {
        initiateAdminTableMove(adminTapSourceTable.table, adminTapSourceTable.section, tName, secName);
      }
      return;
    }

    if (activeOrder && Boolean(activeOrder.is_prebilled)) {
      setPreBilledTablePrompt({ order: activeOrder, table: tName, section: secName });
      return;
    }

    setOrderEntryMode('dinein');
    setSelectedOngoingOrder(activeOrder || null);
    setOriginalOrderItems(activeOrder?.order_items || []);
    if (activeOrder) {
      const mapped = (activeOrder.order_items || []).map(item => {
        const prod = products.find(p => p.id === item.product_id) || {
          id: item.product_id,
          name: item.product_name,
          rate_full: item.rate,
          rate_half: null,
          print_kot: true
        };
        return {
          product: prod,
          variant: item.variant,
          quantity: item.quantity,
          rate: item.rate,
          subtotal: item.subtotal
        };
      });
      setPosCart(mapped);
      const suffix = activeOrder.table_number.substring(tName.length);
      setTableSuffix(suffix);
      setSelectedWaiterId(activeOrder.waiter_id || '');
      setCustomerName(activeOrder.customer_name || '');
      setCustomerPhone(activeOrder.customer_phone || '');
    } else {
      setPosCart([]);
      setTableSuffix('');
      setSelectedWaiterId('');
      setCustomerName('');
      setCustomerPhone('');
    }
    setSelectedTable(tName);
    setSelectedSection(secName);
    setActiveOrderTable(tName);
    setActiveOrderSection(secName);
    setPosSearch('');
  };

  const openNewParcelCard = () => {
    setOrderEntryMode('parcel');
    setPosCart([]);
    setTableSuffix('');
    setCustomerName('');
    setCustomerPhone('');
    setSelectedTable('Parcel');
    setSelectedSection('Parcel');
    setActiveOrderTable('Parcel');
    setActiveOrderSection('Parcel');
    setActiveParcelId('new');
    setSelectedOngoingOrder(null);
    setOriginalOrderItems([]);
    setPosSearch('');
  };

  const openExistingParcelCard = (order) => {
    if (!order) return;
    setSelectedOngoingOrder(order);
    setOriginalOrderItems(order.order_items || []);
    const mapped = (order.order_items || []).map(item => {
      const prod = products.find(p => p.id === item.product_id) || {
        id: item.product_id,
        name: item.product_name,
        rate_full: item.rate,
        rate_half: null,
        print_kot: true
      };
      return {
        product: prod,
        variant: item.variant,
        quantity: item.quantity,
        rate: item.rate,
        subtotal: item.subtotal
      };
    });
    setPosCart(mapped);
    setTableSuffix('');
    setSelectedTable('Parcel');
    setSelectedSection('Parcel');
    setActiveOrderTable('Parcel');
    setActiveOrderSection('Parcel');
    setActiveParcelId(order.id);
    setPosSearch('');
  };

  const inCartQtyMap = useMemo(() => {
    const map = new Map();
    posCart.forEach(item => {
      const id = item.product?.id;
      if (id !== undefined && id !== null) {
        map.set(id, (map.get(id) || 0) + Number(item.quantity || 0));
      }
    });
    return map;
  }, [posCart]);

  const ongoingQtyMap = useMemo(() => {
    const map = new Map();
    ongoingOrderItems.forEach(item => {
      if (item.product_id !== undefined && item.product_id !== null) {
        map.set(item.product_id, (map.get(item.product_id) || 0) + Number(item.quantity || 0));
      }
    });
    return map;
  }, [ongoingOrderItems]);

  const activePricingSection = activeTab === 'parcel'
    ? 'Parcel'
    : orderEntryMode === 'takeaway'
      ? 'Takeaway'
      : activeOrderTable === 'Parcel'
        ? 'Parcel'
        : (activeOrderSection || selectedSection || '');

  // POS Cart functions
  const addToPOSCart = (product, variant = 'Full', explicitSection) => {
    const sec = explicitSection !== undefined ? explicitSection : activePricingSection;
    const portions = getDishPortions(product, sec);
    const actualVariant = portions.length > 1 ? variant : '';
    const rate = getPortionRate(product, actualVariant || 'Full', sec);
    setPosCart(prev => {
      const existing = prev.find(item => item.product.id === product.id && (item.variant || '') === actualVariant);
      if (existing) {
        return prev.map(item =>
          (item.product.id === product.id && (item.variant || '') === actualVariant)
            ? { ...item, quantity: item.quantity + 1, subtotal: (item.quantity + 1) * rate }
            : item
        );
      }
      return [...prev, {
        product,
        variant: actualVariant,
        quantity: 1,
        rate,
        subtotal: rate
      }];
    });
  };

  const adjustPOSQty = (index, delta) => {
    const item = posCart[index];
    if (!item) return;
    const newQty = item.quantity + delta;
    const nextCart = newQty <= 0
      ? posCart.filter((_, i) => i !== index)
      : posCart.map((c, i) =>
          i === index
            ? { ...c, quantity: newQty, subtotal: newQty * c.rate }
            : c
        );
    setPosCart(nextCart);
    if (nextCart.length === 0 && selectedOngoingOrder) {
      const removedKot = getKOTRemovedDiff(nextCart, originalOrderItems, products);
      setCancelledKotChoiceModal({
        source: 'pos_save',
        printAddedKot: false,
        removedItems: removedKot,
        table: selectedOngoingOrder.table_number,
        section: selectedOngoingOrder.section,
        token: selectedOngoingOrder.token_number,
        isEmptyCart: true,
      });
    }
  };

  // Keyboard shortcut actions for last item
  const adjustLastItemQty = (delta) => {
    if (posCart.length === 0) return;
    const lastIndex = posCart.length - 1;
    adjustPOSQty(lastIndex, delta);
  };

  const toggleLastItemVariant = () => {
    if (posCart.length === 0) return;
    const lastIndex = posCart.length - 1;
    const item = posCart[lastIndex];
    const portions = getDishPortions(item.product, activePricingSection);
    if (portions.length <= 1) return;
    const currIdx = Math.max(0, portions.findIndex(p => p.key === (item.variant || 'Full')));
    const nextVariant = portions[(currIdx + 1) % portions.length].key;
    setPosCart(prev => switchPosCartVariant(prev, prev.length - 1, nextVariant, activePricingSection));
  };

  const handleDishCardSelect = (product, mode = 'pos') => {
    if (!product) return;
    const sec = mode === 'ongoing' ? (selectedOngoingOrder?.section || activePricingSection) : activePricingSection;
    const portions = getDishPortions(product, sec);
    if (portions.length > 1) {
      setPortionPickerState({ product, mode, sectionName: sec });
      return;
    }
    const singleKey = portions[0]?.key || 'Full';
    if (mode === 'ongoing') {
      addProductToOngoing(product, singleKey);
    } else {
      addToPOSCart(product, singleKey, sec);
    }
    triggerClickFeedback(product.id, singleKey);
  };

  const confirmPortionSelection = (variant) => {
    if (!portionPickerState?.product) return;
    const { product, mode, sectionName } = portionPickerState;
    if (mode === 'ongoing') {
      addProductToOngoing(product, variant);
    } else {
      addToPOSCart(product, variant, sectionName);
    }
    triggerClickFeedback(product.id, variant);
    setPortionPickerState(null);
    if (mode === 'pos') {
      setTimeout(() => posSearchInputRef.current?.focus(), 20);
    }
  };

  const confirmPortionRef = useRef(confirmPortionSelection);
  confirmPortionRef.current = confirmPortionSelection;

  useEffect(() => {
    if (!portionPickerState?.product) return;
    const portions = getDishPortions(portionPickerState.product, portionPickerState.sectionName || '');
    const onPortionKey = (e) => {
      const key = e.key.toLowerCase();
      if (key === 'enter' || key === 'f') {
        e.preventDefault();
        confirmPortionRef.current(portions[0]?.key || 'Full');
      } else if (key === 'h' && portions.some(p => p.key === 'Half')) {
        e.preventDefault();
        confirmPortionRef.current('Half');
      } else if (['1', '2', '3', '4'].includes(key)) {
        const idx = parseInt(key, 10) - 1;
        if (portions[idx]) {
          e.preventDefault();
          confirmPortionRef.current(portions[idx].key);
        }
      } else if (key === 'escape') {
        e.preventDefault();
        setPortionPickerState(null);
      }
    };
    window.addEventListener('keydown', onPortionKey);
    return () => window.removeEventListener('keydown', onPortionKey);
  }, [portionPickerState]);

  const clearPOSCart = (preserveCustomer = false) => {
    setPosCart([]);
    setSelectedWaiterId('');
    setTableSuffix('');
    resetCheckoutExtras(preserveCustomer);
    setOrderEntryMode('dinein');
    setPosSearch('');
  };

  const cartTotal = posCart.reduce((sum, item) => sum + item.subtotal, 0);

  // Submit and create order from Billing POS
  const submitPOSBill = async () => {
    if (posCart.length === 0) return;

    const resolved = resolveCheckoutData(cartTotal);
    if (!resolved) return;

    try {
      const today = getLocalDateString();
      const nowIso = new Date().toISOString();
      // 1. Get next token number
      const { data: todayOrders } = await supabase
        .from('orders')
        .select('token_number')
        .eq('order_date', today)
        .not('token_number', 'is', null)
        .order('token_number', { ascending: false })
        .limit(1);

      let nextToken = 1;
      if (todayOrders && todayOrders.length > 0) {
        nextToken = Number(todayOrders[0].token_number) + 1;
      }
      localStorage.setItem(`max_token_${today}`, String(nextToken));

      const waiterObj = waiterList.find(w => w.id === selectedWaiterId);

      // 2. Insert Order (created directly by admin is auto-accepted/completed)
      const { data: newOrder, error: orderError } = await supabase
        .from('orders')
        .insert({
          token_number: nextToken,
          waiter_id: selectedWaiterId || null,
          waiter_name: waiterObj ? waiterObj.name : 'Self Service',
          table_number: selectedTable + tableSuffix,
          section: selectedSection,
          ...resolved,
          status: 'completed',
          order_date: today,
          accepted_at: nowIso,
          completed_at: nowIso,
          completed_time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
        })
        .select()
        .single();

      if (orderError) throw orderError;

      // 3. Insert Items
      const orderItems = posCart.map(item => ({
        order_id: newOrder.id,
        product_id: item.product.id,
        product_name: item.product.name,
        variant: item.variant,
        quantity: item.quantity,
        rate: item.rate,
        subtotal: item.subtotal
      }));

      const { error: itemsError } = await supabase
        .from('order_items')
        .insert(orderItems);

      if (itemsError) throw itemsError;

      await saveCustomerIfProvided(customerName, customerPhone);
      await applyAutomaticInventoryDeduction(orderItems);

      // 4. Trigger print layout
      void triggerReceiptPrint(newOrder, orderItems, { isReprint: false });

      clearPOSCart();
      resetCheckoutExtras();
      // Batch-refresh instead of firing 3 separate queries at once
      refreshAll();
    } catch (err) {
      console.error(err);
      triggerNetworkAlert('error', 'Error creating bill: ' + err.message);
    }
  };

  const triggerKOTReprint = async (order) => {
    const kotFiltered = sortPrintItemsByPriority(
      (order.order_items || []).filter(i => {
        const p = products.find(prod => prod.id === i.product_id);
        return p ? (p.print_kot !== false) : true;
      }),
      products,
      departmentPriorities
    ).map(i => ({
      product_id: i.product_id,
      product_name: i.product_name,
      variant: i.variant,
      quantity: i.quantity
    }));
    if (kotFiltered.length > 0) {
      if (order.id) {
        const nextKotCount = Number(order.kot_reprint_count || 0) + 1;
        const nextLogs = Array.isArray(order.reprint_logs) ? [...order.reprint_logs] : [];
        nextLogs.push({ type: 'kot', printed_at: new Date().toISOString() });
        await supabase.from('orders').update({ kot_reprint_count: nextKotCount, reprint_logs: nextLogs }).eq('id', order.id);
        fetchRevenueData();
      }
      enqueuePrintJobs([{
        type: 'kot',
        data: {
          token: order.token_number,
          table: order.table_number,
          section: order.section,
          is_cancellation: false,
          items: kotFiltered
        }
      }]);
    } else {
      triggerNetworkAlert('error', "No KOT items in this order!");
    }
  };

  const triggerReceiptPrint = async (order, items, options = {}) => {
    const isReprint = Boolean(options?.isReprint);
    const isPreBill = Boolean(options?.isPreBill);
    const itemsSnapshot = sortPrintItemsByPriority(items || [], products, departmentPriorities);
    let displayReprintCount = Number(order.reprint_count || 0);
    if (isReprint && order.id) {
      displayReprintCount += 1;
      const nowIso = new Date().toISOString();
      const nextLogs = Array.isArray(order.reprint_logs) ? [...order.reprint_logs] : [];
      nextLogs.push({ type: 'bill', printed_at: nowIso });
      setSelectedHistoryDay(prev => prev ? {
        ...prev,
        orders: prev.orders.map(o => o.id === order.id ? { ...o, reprint_count: displayReprintCount, reprint_logs: nextLogs } : o),
      } : prev);
      void supabase
        .from('orders')
        .update({ reprint_count: displayReprintCount, reprint_logs: nextLogs })
        .eq('id', order.id)
        .then(() => {
          fetchOngoingOrders();
          fetchRevenueData();
          fetchHistoryData();
        });
    }

    const payableAmount = Boolean(order.is_nc) ? 0 : Number(order.total_amount || 0);
    let upiQrDataUrl = '';
    const upiUri = buildUpiPaymentUri({
      upiMobileOrId: upiConfig.upi_mobile_or_id,
      upiHandle: upiConfig.upi_handle,
      payeeName: upiConfig.upi_payee_name || restaurantProfile.restaurant_name || posContext?.restaurantName || 'Dominal Restaurant',
      amount: payableAmount,
      token: order.token_number,
    });
    if (upiUri) {
      try {
        upiQrDataUrl = await QRCode.toDataURL(upiUri, { width: 140, margin: 1 });
      } catch (qrErr) {
        console.warn('UPI QR code generation failed:', qrErr);
      }
    }

    const waiterObj = waiterList.find(w => w.id === order.waiter_id);
    const billData = {
      header: {
        title: restaurantProfile.restaurant_name || posContext?.restaurantName || 'Dominal Restaurant',
        branch: posContext?.outletName || 'Main Branch',
        address: restaurantProfile.restaurant_address || '',
        phone: restaurantProfile.restaurant_phone ? `MOB: ${restaurantProfile.restaurant_phone}` : '',
        gstin: restaurantProfile.restaurant_gstin || '',
        footer: restaurantProfile.receipt_footer || 'Thank you, Visit Again!',
        section: order.section
      },
      token: order.token_number,
      waiter: order.waiter_name || (waiterObj ? waiterObj.name : 'Self Service'),
      table: order.table_number,
      customer_name: order.customer_name || '',
      customer_phone: order.customer_phone || '',
      items: itemsSnapshot,
      subtotal: Number(order.subtotal ?? itemsSnapshot.reduce((s, x) => s + Number(x.subtotal || 0), 0)),
      discount_amount: Number(order.discount_amount || 0),
      discount_reason: order.discount_reason || '',
      container_charge: Number(order.container_charge || 0),
      taxable_amount: Number(order.taxable_amount || 0),
      cgst_amount: Number(order.cgst_amount || 0),
      sgst_amount: Number(order.sgst_amount || 0),
      gst_amount: Number(order.gst_amount ?? order.tax_amount ?? 0),
      gst_rate: Number(order.gst_rate ?? order.tax_rate ?? 0),
      gst_mode: order.gst_mode || order.tax_mode || 'exclusive',
      is_nc: Boolean(order.is_nc),
      nc_value: Number(order.nc_value || 0),
      nc_reason: order.nc_reason || '',
      is_prebill: isPreBill,
      reprint_count: isReprint ? displayReprintCount : 0,
      total: order.total_amount,
      payment_method: order.payment_method,
      upi_qr_data_url: upiQrDataUrl,
      upi_vpa_label: upiConfig.upi_mobile_or_id
        ? (upiConfig.upi_mobile_or_id.includes('@') ? upiConfig.upi_mobile_or_id : `${upiConfig.upi_mobile_or_id}${upiConfig.upi_handle || '@ybl'}`)
        : '',
    };

    const jobs = [{ type: 'bill', data: billData }];
    const afterKotItems = sortPrintItemsByPriority(options?.afterKotItems || [], products, departmentPriorities)
      .filter(i => {
        const p = products.find(prod => prod.id === i.product_id);
        return p ? (p.print_kot !== false) : true;
      })
      .map(i => ({
        product_id: i.product_id,
        product_name: i.product_name,
        variant: i.variant,
        quantity: i.quantity,
      }));
    if (afterKotItems.length > 0) {
      jobs.push({
        type: 'kot',
        data: {
          token: order.token_number,
          table: order.table_number,
          section: order.section,
          is_cancellation: false,
          items: afterKotItems,
        }
      });
    }
    enqueuePrintJobs(jobs);
  };

  const triggerKOTPrint = () => {
    if (posCart.length === 0) return;

    const kotFilteredItems = sortPrintItemsByPriority(
      posCart.filter(i => i.product.print_kot !== false).map(i => ({
        product_id: i.product.id,
        product_name: i.product.name,
        variant: i.variant,
        quantity: i.quantity
      })),
      products,
      departmentPriorities
    );

    if (kotFilteredItems.length === 0) {
      triggerNetworkAlert('error', "No KOT items to print!");
      return;
    }

    enqueuePrintJobs([{
      type: 'kot',
      data: {
        token: selectedOngoingOrder?.token_number || "Draft KOT",
        table: activeOrderTable === 'Parcel' ? 'Parcel' : (selectedTable + tableSuffix),
        section: activeOrderTable === 'Parcel' ? 'Parcel' : selectedSection,
        is_cancellation: false,
        items: kotFilteredItems
      }
    }]);
  };

  // Waiter Real-Time approvals action
  const approveWaiterOrder = async (order, resultStatus) => {
    try {
      if (resultStatus === 'accepted') {
        // Fetch order items to print or view
        const { data: items } = await supabase
          .from('order_items')
          .select('*')
          .eq('order_id', order.id);

        // 1. Check if there is an existing ongoing order for the same table, section, and date
        const { data: existingOngoingOrder } = await supabase
          .from('orders')
          .select('*')
          .eq('table_number', order.table_number)
          .eq('section', order.section)
          .eq('status', 'accepted')
          .eq('order_date', getLocalDateString())
          .not('token_number', 'is', null)
          .maybeSingle();

        if ((existingOngoingOrder || order.parent_order_id) && order.table_number !== 'Parcel') {
          const targetOrderId = order.parent_order_id || existingOngoingOrder.id;

          // Verify parent status
          const { data: parentOrder } = await supabase
            .from('orders')
            .select('*')
            .eq('id', targetOrderId)
            .single();

          if (parentOrder && parentOrder.status === 'completed') {
            triggerNetworkAlert('error', "This table was already checked out by Admin!");
            // delete the pending request since it is invalid
            await supabase.from('orders').delete().eq('id', order.id);
            setIncomingOrderModal(null);
            fetchPendingOrders();
            fetchOngoingOrders();
            return;
          }

          const targetOrderToken = parentOrder ? parentOrder.token_number : (order.token_number || (existingOngoingOrder ? existingOngoingOrder.token_number : null));

          // Insert new items into parent order
          if (items && items.length > 0) {
            const itemsToInsert = items.map(item => ({
              order_id: targetOrderId,
              product_id: item.product_id,
              product_name: item.product_name,
              variant: item.variant,
              quantity: item.quantity,
              rate: item.rate,
              subtotal: item.subtotal
            }));
            const { error: insErr } = await supabase.from('order_items').insert(itemsToInsert);
            if (insErr) throw insErr;
          }

          // Update parent order total amount
          const newTotal = Number(parentOrder.total_amount) + Number(order.total_amount);
          const { error: updErr } = await supabase
            .from('orders')
            .update({ total_amount: newTotal })
            .eq('id', targetOrderId);
          if (updErr) throw updErr;

          // Update status to accepted first so the waiter panel's real-time subscription receives an UPDATE event
          await supabase.from('orders').update({ status: 'accepted' }).eq('id', order.id);
          // Delete temporary pending request after a small delay
          setTimeout(async () => {
            await supabase.from('orders').delete().eq('id', order.id);
          }, 1000);

          // Print KOT for only the new items
          if (items && items.length > 0) {
            const kotFilteredItems = items.filter(i => {
              const p = products.find(prod => prod.id === i.product_id);
              return p ? (p.print_kot !== false) : true;
            }).map(i => ({
              product_name: i.product_name,
              variant: i.variant,
              quantity: i.quantity
            }));

            if (kotFilteredItems.length > 0) {
              enqueuePrintJobs([{
                type: 'kot',
                data: {
                  token: targetOrderToken,
                  table: parentOrder.table_number,
                  section: parentOrder.section,
                  is_cancellation: false,
                  items: sortPrintItemsByPriority(
                    items.filter(i => {
                      const p = products.find(prod => prod.id === i.product_id);
                      return p ? (p.print_kot !== false) : true;
                    }),
                    products,
                    departmentPriorities
                  )
                }
              }]);
            }
          }
        } else {
          // Standard accept: Assign a new token number
          const today = getLocalDateString();
          const { data: todayOrders } = await supabase
            .from('orders')
            .select('token_number')
            .eq('order_date', today)
            .not('token_number', 'is', null)
            .order('token_number', { ascending: false })
            .limit(1);

          let nextToken = 1;
          if (todayOrders && todayOrders.length > 0) {
            nextToken = Number(todayOrders[0].token_number) + 1;
          }

          const { error } = await supabase
            .from('orders')
            .update({
              status: 'accepted',
              order_date: today,
              token_number: nextToken
            })
            .eq('id', order.id);
          if (error) throw error;

          // Trigger Chef KOT without price (QT)
          if (items && items.length > 0) {
            const kotFilteredItems = items.filter(i => {
              const p = products.find(prod => prod.id === i.product_id);
              return p ? (p.print_kot !== false) : true;
            }).map(i => ({
              product_name: i.product_name,
              variant: i.variant,
              quantity: i.quantity
            }));

            if (kotFilteredItems.length > 0) {
              enqueuePrintJobs([{
                type: 'kot',
                data: {
                  token: nextToken,
                  table: order.table_number,
                  section: order.section,
                  is_cancellation: false,
                  items: sortPrintItemsByPriority(
                    items.filter(i => {
                      const p = products.find(prod => prod.id === i.product_id);
                      return p ? (p.print_kot !== false) : true;
                    }),
                    products,
                    departmentPriorities
                  )
                }
              }]);
            }
          }
        }
      } else {
        // Reject - first UPDATE to 'rejected' so waiter's real-time subscription fires
        await supabase.from('orders').update({ status: 'rejected' }).eq('id', order.id);
        // Then delete the row after a delay so the waiter sees the rejection notification
        setTimeout(async () => {
          await supabase.from('orders').delete().eq('id', order.id);
        }, 1500);
      }

      setIncomingOrderModal(null);
      fetchPendingOrders();
      // Debounced batch-refresh for ongoing/revenue/history
      refreshAll();
    } catch (err) {
      console.error(err);
    }
  };

  // Products CRUD handlers
  const saveProduct = async (e) => {
    e.preventDefault();
    if (!productForm.name || !productForm.serial_number || !productForm.rate_full) return;
    if (pricingMode === 'double' && !productForm.rate_half) {
      triggerNetworkAlert('error', 'Please enter Half Plate Rate.');
      return;
    }
    const c1Label = String(productForm.custom1_label || '').trim();
    const c1Rate = parseFloat(productForm.custom1_rate);
    const c2Label = String(productForm.custom2_label || '').trim();
    const c2Rate = parseFloat(productForm.custom2_rate);
    if ((c1Label && !(c1Rate > 0)) || (!c1Label && Number.isFinite(c1Rate) && c1Rate > 0)) {
      triggerNetworkAlert('error', 'Enter both Label & Rate for Optional Portion 1 (or leave both blank).');
      return;
    }
    if ((c2Label && !(c2Rate > 0)) || (!c2Label && Number.isFinite(c2Rate) && c2Rate > 0)) {
      triggerNetworkAlert('error', 'Enter both Label & Rate for Optional Portion 2 (or leave both blank).');
      return;
    }

    try {
      const payload = {
        name: productForm.name,
        department: productForm.department || 'General',
        food_type: productForm.food_type || 'Veg',
        serial_number: productForm.serial_number,
        rate_full: parseFloat(productForm.rate_full),
        rate_half: pricingMode === 'double' && productForm.rate_half ? parseFloat(productForm.rate_half) : null,
        custom1_label: c1Label || '',
        custom1_rate: c1Label && c1Rate > 0 ? c1Rate : null,
        custom2_label: c2Label || '',
        custom2_rate: c2Label && c2Rate > 0 ? c2Rate : null,
        section_rates: productForm.section_rates || {},
        is_best_selling: productForm.is_best_selling,
        print_kot: productForm.print_kot !== false
      };

      if (editingProduct) {
        await supabase.from('products').update(payload).eq('id', editingProduct.id);
      } else {
        await supabase.from('products').insert(payload);
      }

      setProductForm({ name: '', department: 'General', food_type: 'Veg', serial_number: '', rate_full: '', rate_half: '', custom1_label: '', custom1_rate: '', custom2_label: '', custom2_rate: '', section_rates: {}, is_best_selling: false, print_kot: true });
      setPricingMode('single');
      setEditingProduct(null);
      setIsDishModalOpen(false);
      setShowModalQuickDept(false);
      fetchProducts();
      triggerNetworkAlert('success', editingProduct ? `Updated "${payload.name}"` : `Added "${payload.name}" to ${payload.department}`);
    } catch (err) {
      console.error(err);
      triggerNetworkAlert('error', 'Error saving product. Serial number might be duplicate.');
    }
  };

  const openAddDishModal = (presetCategory = menuMgrCategory) => {
    const maxSerial = products.reduce((max, p) => {
      const n = parseInt(p.serial_number, 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 100);
    const defaultDept = presetCategory && presetCategory !== 'All' && presetCategory !== 'Best Sellers'
      ? presetCategory
      : (departmentsList[0] || 'General');
    setEditingProduct(null);
    setProductForm({
      name: '',
      department: defaultDept,
      food_type: 'Veg',
      serial_number: String(maxSerial + 1),
      rate_full: '',
      rate_half: '',
      custom1_label: '',
      custom1_rate: '',
      custom2_label: '',
      custom2_rate: '',
      section_rates: {},
      is_best_selling: false,
      print_kot: true
    });
    setPricingMode('single');
    setShowModalQuickDept(false);
    setModalQuickDeptInput('');
    setIsDishModalOpen(true);
  };

  const openEditDishModal = (p) => {
    setEditingProduct(p);
    setProductForm({
      name: p.name,
      department: p.department || 'General',
      food_type: p.food_type || 'Veg',
      serial_number: p.serial_number,
      rate_full: p.rate_full,
      rate_half: p.rate_half || '',
      custom1_label: p.custom1_label || '',
      custom1_rate: p.custom1_rate || '',
      custom2_label: p.custom2_label || '',
      custom2_rate: p.custom2_rate || '',
      section_rates: p.section_rates && typeof p.section_rates === 'object' ? { ...p.section_rates } : {},
      is_best_selling: p.is_best_selling,
      print_kot: p.print_kot !== false
    });
    setPricingMode(p.rate_half ? 'double' : 'single');
    setShowModalQuickDept(false);
    setModalQuickDeptInput('');
    setIsDishModalOpen(true);
  };

  const toggleProductBestSeller = async (p) => {
    try {
      await supabase.from('products').update({ is_best_selling: !p.is_best_selling }).eq('id', p.id);
      fetchProducts();
    } catch (err) {
      console.error('Failed to toggle best seller:', err);
    }
  };

  const deleteProduct = async (productOrId) => {
    const id = typeof productOrId === 'object' ? productOrId?.id : productOrId;
    const dishName = typeof productOrId === 'object' ? productOrId?.name : null;
    if (!id) return;
    await supabase.from('products').delete().eq('id', id);
    setDishDeleteModal(null);
    setSelectedMenuDishIds(prev => prev.filter(x => x !== id));
    fetchProducts();
    triggerNetworkAlert('success', dishName ? `Deleted dish "${dishName}" from menu.` : 'Dish deleted from menu.');
  };

  const toggleSelectMenuDish = (dishId) => {
    setSelectedMenuDishIds(prev =>
      prev.includes(dishId) ? prev.filter(id => id !== dishId) : [...prev, dishId]
    );
  };

  const toggleSelectAllVisibleDishes = (visibleDishes = []) => {
    const ids = visibleDishes.map(d => d.id);
    if (ids.length === 0) return;
    const allSelected = ids.every(id => selectedMenuDishIds.includes(id));
    if (allSelected) {
      setSelectedMenuDishIds(prev => prev.filter(id => !ids.includes(id)));
    } else {
      setSelectedMenuDishIds(prev => Array.from(new Set([...prev, ...ids])));
    }
  };

  const deleteSelectedProducts = async (dishList = []) => {
    const ids = (dishList || []).map(d => d.id).filter(Boolean);
    setBulkDishDeleteModal(null);
    if (ids.length === 0) return;
    try {
      const { error } = await supabase.from('products').delete().in('id', ids);
      if (error) throw error;
      const idSet = new Set(ids);
      setSelectedMenuDishIds(prev => prev.filter(id => !idSet.has(id)));
      fetchProducts();
      triggerNetworkAlert('success', `Deleted ${ids.length} dish(es) from menu.`);
    } catch (err) {
      console.error('Bulk dish delete error:', err);
      triggerNetworkAlert('error', 'Failed to delete selected dishes: ' + (err.message || 'Unknown error'));
    }
  };

  const mergeDiscoveredDepartments = async (incomingDepts = []) => {
    const merged = [...departmentsList];
    let addedCount = 0;
    incomingDepts.forEach(dept => {
      const clean = String(dept || '').trim();
      if (clean && !merged.includes(clean)) {
        merged.push(clean);
        addedCount += 1;
      }
    });
    if (addedCount > 0) {
      await supabase.from('settings').update({ departments: merged }).eq('id', 1);
      setDepartmentsList(merged);
      setSettingsObj(prev => ({ ...prev, departments: merged }));
    }
    return addedCount;
  };

  const handleSaveSectionRatesBatch = async (updates = []) => {
    try {
      await Promise.all(
        updates.map((u) =>
          supabase.from('products').update({ section_rates: u.section_rates || {} }).eq('id', u.id)
        )
      );
      await fetchProducts();
      triggerNetworkAlert('success', 'Section-wise dish rates saved across Menu & Waiter App!');
    } catch (err) {
      console.error('Error saving section rates:', err);
      triggerNetworkAlert('error', 'Failed to save section rates: ' + (err.message || 'Error'));
    }
  };

  const handleBulkExcelUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const {
        validRows,
        discoveredDepartments,
        departmentPriorities: excelPriorities,
        discoveredSections,
        tablesConfig,
        groceryRows,
        recipeRows,
        settingsPatch,
        waiterRows,
        errors,
      } = parseMenuExcelBuffer(buffer, products, getSectionsList());

      if (
        validRows.length === 0 &&
        !tablesConfig &&
        groceryRows.length === 0 &&
        recipeRows.length === 0 &&
        !settingsPatch &&
        waiterRows.length === 0
      ) {
        triggerNetworkAlert('error', errors[0] || 'No valid menu or setup rows found in this Excel file.');
        return;
      }

      const summaryParts = [];

      // 1. Upsert Menu Items (with section_rates)
      if (validRows.length > 0) {
        const { error } = await supabase
          .from('products')
          .upsert(validRows, { onConflict: 'serial_number' });
        if (error) throw error;
        summaryParts.push(`${validRows.length} dish(es)`);
      }

      // 2. Build unified Settings update (Departments, Priorities, Sections/Tables, Setup)
      const settingsUpdatePayload = {};
      if (discoveredDepartments.length > 0) {
        const mergedDepts = [...departmentsList];
        discoveredDepartments.forEach((d) => {
          if (d && !mergedDepts.includes(d)) mergedDepts.push(d);
        });
        settingsUpdatePayload.departments = mergedDepts;
      }
      if (excelPriorities && Object.keys(excelPriorities).length > 0) {
        settingsUpdatePayload.department_priorities = {
          ...departmentPriorities,
          ...excelPriorities,
        };
      }

      // Auto-discover dining sections (keep Parcel / Takeaway as order-type sections without creating dining hall tabs for them)
      const baseSecList = tablesConfig?.sections?.length
        ? [...tablesConfig.sections]
        : [...getSectionsList()];
      discoveredSections.forEach((sec) => {
        const low = String(sec || '').trim().toLowerCase();
        if (!low || low === 'parcel' || low === 'takeaway') return;
        if (!baseSecList.some((s) => s.toLowerCase() === low)) {
          baseSecList.push(sec);
        }
      });
      if (baseSecList.length > 0 && (tablesConfig || discoveredSections.length > 0)) {
        settingsUpdatePayload.sections = baseSecList;
      }
      if (tablesConfig?.tables?.length) {
        settingsUpdatePayload.tables = tablesConfig.tables;
        settingsUpdatePayload.table_sections = tablesConfig.table_sections;
        summaryParts.push(`${tablesConfig.sections.length} section(s) & ${tablesConfig.tables.length} table(s)`);
      }
      if (settingsPatch) {
        Object.assign(settingsUpdatePayload, settingsPatch);
        if (settingsPatch.payment_fees) {
          settingsUpdatePayload.payment_fees = { ...paymentFees, ...settingsPatch.payment_fees };
        }
        summaryParts.push('Tax/Profile settings');
      }
      if (Object.keys(settingsUpdatePayload).length > 0) {
        await supabase.from('settings').update(settingsUpdatePayload).eq('id', 1);
      }

      // 3. Import Grocery Stock items
      if (groceryRows.length > 0) {
        const { data: currentGroc } = await supabase.from('grocery_inventory').select('*');
        const grocList = currentGroc || [];
        const newGroups = new Set(groceryGroups);
        for (const gr of groceryRows) {
          if (gr.grocery_group) newGroups.add(gr.grocery_group);
          const match = grocList.find((g) => String(g.item_name || '').trim().toLowerCase() === gr.item_name.toLowerCase());
          if (match) {
            await supabase.from('grocery_inventory').update(gr).eq('id', match.id);
          } else {
            await supabase.from('grocery_inventory').insert(gr);
          }
        }
        await supabase.from('settings').update({ grocery_groups: Array.from(newGroups) }).eq('id', 1);
        summaryParts.push(`${groceryRows.length} grocery item(s)`);
      }

      // 4. Import Dish Recipes (resolve Dish Serial/Name -> product_id and Ingredient -> grocery_id)
      if (recipeRows.length > 0) {
        const [{ data: freshProds }, { data: freshGroc }, { data: existingRecipes }] = await Promise.all([
          supabase.from('products').select('*'),
          supabase.from('grocery_inventory').select('*'),
          supabase.from('dish_recipes').select('*'),
        ]);
        const prodList = freshProds || [];
        const grocList = freshGroc || [];
        const grouped = new Map();

        recipeRows.forEach((rr) => {
          const refLow = rr.dishRef.toLowerCase();
          const matchedProd =
            prodList.find((p) => String(p.serial_number || '').trim().toLowerCase() === refLow) ||
            prodList.find((p) => String(p.name || '').trim().toLowerCase() === refLow);
          const matchedGroc = grocList.find(
            (g) => String(g.item_name || '').trim().toLowerCase() === rr.ingredientName.toLowerCase()
          );
          if (!matchedProd || !matchedGroc) return;
          const mapKey = `${matchedProd.id}::${rr.portion || 'Full'}`;
          if (!grouped.has(mapKey)) {
            grouped.set(mapKey, {
              product_id: matchedProd.id,
              product_name: matchedProd.name,
              variant: rr.portion || 'Full',
              ingredients: [],
            });
          }
          grouped.get(mapKey).ingredients.push({
            grocery_id: matchedGroc.id,
            qty: rr.qty,
            unit: rr.unit || matchedGroc.unit || 'kg',
          });
        });

        for (const rec of grouped.values()) {
          const exist = (existingRecipes || []).find(
            (r) => String(r.product_id) === String(rec.product_id) && String(r.variant || 'Full') === String(rec.variant)
          );
          if (exist) {
            await supabase.from('dish_recipes').update({
              product_name: rec.product_name,
              ingredients: rec.ingredients,
              updated_at: new Date().toISOString(),
            }).eq('id', exist.id);
          } else {
            await supabase.from('dish_recipes').insert({
              ...rec,
              updated_at: new Date().toISOString(),
            });
          }
        }
        if (grouped.size > 0) summaryParts.push(`${grouped.size} recipe(s)`);
      }

      // 5. Import Waiters
      if (waiterRows.length > 0) {
        const { data: currentWaiters } = await supabase.from('waiters').select('*');
        const existingNames = new Set((currentWaiters || []).map((w) => String(w.name || '').trim().toLowerCase()));
        let addedW = 0;
        for (const wr of waiterRows) {
          if (!existingNames.has(wr.name.toLowerCase())) {
            await supabase.from('waiters').insert(wr);
            existingNames.add(wr.name.toLowerCase());
            addedW += 1;
          }
        }
        if (addedW > 0) summaryParts.push(`${addedW} waiter(s)`);
      }

      await Promise.all([
        fetchSettings(),
        fetchProducts(),
        fetchGrocery(),
        fetchDishRecipes(),
        fetchWaiters(),
      ]);

      const errNote = errors.length > 0 ? ` (${errors.length} skipped row(s))` : '';
      triggerNetworkAlert('success', `Excel Onboarding Imported: ${summaryParts.join(' · ')}${errNote}`);
    } catch (err) {
      console.error('Excel menu import error:', err);
      triggerNetworkAlert('error', 'Failed to parse Excel file: ' + (err.message || 'Invalid format'));
    }
  };

  const handleAddWaiter = async (e) => {
    e.preventDefault();
    const cleanName = newWaiterForm.name.trim();
    if (!cleanName) return;
    try {
      await supabase.from('waiters').insert({
        name: cleanName,
        mobile: newWaiterForm.mobile.trim(),
        passkey: newWaiterForm.passkey.trim() || '1234'
      });
      setNewWaiterForm({ name: '', mobile: '', passkey: '1234' });
      fetchWaiters();
      triggerNetworkAlert('success', `Waiter "${cleanName}" added locally${isPlan2 ? ' & synced to Waiter Panel' : ''}.`);
    } catch (err) {
      triggerNetworkAlert('error', 'Could not add waiter: ' + err.message);
    }
  };

  const handleDeleteWaiter = async (id) => {
    await supabase.from('waiters').delete().eq('id', id);
    fetchWaiters();
  };

  const handleSaveRestaurantProfile = async (e) => {
    e.preventDefault();
    await supabase.from('settings').update({
      restaurant_name: restaurantProfile.restaurant_name,
      restaurant_phone: restaurantProfile.restaurant_phone,
      restaurant_address: restaurantProfile.restaurant_address,
      restaurant_gstin: restaurantProfile.restaurant_gstin,
      receipt_footer: restaurantProfile.receipt_footer,
      upi_mobile_or_id: upiConfig.upi_mobile_or_id.trim(),
      upi_handle: upiConfig.upi_handle || '@ybl',
      upi_payee_name: upiConfig.upi_payee_name.trim() || restaurantProfile.restaurant_name,
    }).eq('id', 1);
    fetchSettings();
    triggerNetworkAlert('success', 'Restaurant receipt, UPI QR & branding saved locally.');
  };

  const handleExportLocalBackup = async () => {
    if (!window.localPosDb?.exportBackup) return;
    const res = await window.localPosDb.exportBackup();
    if (res && !res.canceled) {
      triggerNetworkAlert('success', 'Local PC database backup exported.');
    }
  };

  const handleImportLocalBackup = async () => {
    if (!window.localPosDb?.importBackup) return;
    const res = await window.localPosDb.importBackup();
    if (res && !res.canceled && res.data) {
      refreshDbFromRestore(res.data);
      refreshAll();
      triggerNetworkAlert('success', 'Local backup restored cleanly.');
    }
  };

  // Settings modification handlers
  const saveSettings = async (field, updatedArray) => {
    await supabase.from('settings').update({ [field]: updatedArray }).eq('id', 1);
    fetchSettings();
  };

  const addTable = () => {
    if (!newTableInput || tables.includes(newTableInput)) return;
    const updated = [...tables, newTableInput];
    saveSettings('tables', updated);
    setNewTableInput('');
  };

  const removeTable = (t) => {
    const updated = tables.filter(item => item !== t);
    saveSettings('tables', updated);
  };

  const addSection = () => {
    if (!newSectionInput || sections.includes(newSectionInput)) return;
    const updated = [...sections, newSectionInput];
    saveSettings('sections', updated);
    setNewSectionInput('');
  };

  const removeSection = (s) => {
    const updated = sections.filter(item => item !== s);
    saveSettings('sections', updated);
  };

  const addGroceryGroup = () => {
    if (!newGroceryGroupInput || groceryGroups.includes(newGroceryGroupInput)) return;
    const updated = [...groceryGroups, newGroceryGroupInput];
    saveSettings('grocery_groups', updated);
    setNewGroceryGroupInput('');
  };

  const removeGroceryGroup = (g) => {
    const updated = groceryGroups.filter(item => item !== g);
    saveSettings('grocery_groups', updated);
  };

  // Deleted updatePassword

  // Grocery Inventory CRUD handlers
  const saveGroceryOffline = (payload) => {
    let updatedList = [];
    if (editingGrocery) {
      updatedList = groceryItems.map(g => g.id === editingGrocery.id ? { ...g, ...payload } : g);
      queueOfflineAction({
        type: 'UPDATE_GROCERY',
        id: editingGrocery.id,
        payload
      });
    } else {
      const localId = 'local_grocery_' + Date.now();
      const newLocal = { id: localId, ...payload, created_at: new Date().toISOString() };
      updatedList = [newLocal, ...groceryItems];
      queueOfflineAction({
        type: 'CREATE_GROCERY',
        localId,
        payload
      });
    }

    setGroceryItems(updatedList);
    localStorage.setItem('chowpati_cache_grocery', JSON.stringify(updatedList));

    setGroceryForm({ item_name: '', unit: 'kg', current_stock: '', threshold_red: '', threshold_yellow: '', grocery_group: 'Grocery' });
    setEditingGrocery(null);
    setShowGroceryModal(false);
    // Do NOT call fetchGrocery() here — it would reload from cache and overwrite the local state we just set
  };

  const saveGrocery = async (e) => {
    e.preventDefault();
    if (!groceryForm.item_name || !groceryForm.current_stock) return;

    const payload = {
      item_name: groceryForm.item_name,
      unit: groceryForm.unit,
      current_stock: parseFloat(groceryForm.current_stock),
      threshold_red: parseFloat(groceryForm.threshold_red || 0),
      threshold_yellow: parseFloat(groceryForm.threshold_yellow || 0),
      grocery_group: groceryForm.grocery_group || 'Grocery'
    };

    if (!isAvailable()) {
      saveGroceryOffline(payload);
      return;
    }

    try {
      if (editingGrocery) {
        await supabase.from('grocery_inventory').update(payload).eq('id', editingGrocery.id);
      } else {
        await supabase.from('grocery_inventory').insert(payload);
      }

      setGroceryForm({ item_name: '', unit: 'kg', current_stock: '', threshold_red: '', threshold_yellow: '', grocery_group: 'Grocery' });
      setEditingGrocery(null);
      setShowGroceryModal(false);
      fetchGrocery();
    } catch (err) {
      console.error(err);
      saveGroceryOffline(payload);
    }
  };

  const handleAddNewStockOffline = (item, newStock) => {
    const updatedList = groceryItems.map(g => g.id === item.id ? { ...g, current_stock: newStock } : g);
    setGroceryItems(updatedList);
    localStorage.setItem('chowpati_cache_grocery', JSON.stringify(updatedList));

    queueOfflineAction({
      type: 'UPDATE_GROCERY',
      id: item.id,
      payload: { current_stock: newStock }
    });

    setAddedStockInputs(prev => ({ ...prev, [item.id]: '' }));
    // Do NOT call fetchGrocery() here — it would reload from cache and overwrite the local state we just set
  };

  const handleAddNewStock = async (item, mode = 'add') => {
    const rawAmount = parseFloat(addedStockInputs[item.id]) || 0;
    if (rawAmount === 0) return;
    const signedDelta = mode === 'deduct' ? -Math.abs(rawAmount) : Math.abs(rawAmount);
    const newStock = Math.round((Number(item.current_stock) + signedDelta) * 1000) / 1000;
    if (newStock < 0) {
      triggerNetworkAlert('error', "Stock level cannot be reduced below zero!");
      return;
    }

    if (!isAvailable()) {
      handleAddNewStockOffline(item, newStock);
      return;
    }

    try {
      const { error } = await supabase
        .from('grocery_inventory')
        .update({ current_stock: newStock })
        .eq('id', item.id);

      if (error) throw error;

      setAddedStockInputs(prev => ({ ...prev, [item.id]: '' }));
      fetchGrocery();
    } catch (err) {
      console.error("Error updating stock:", err);
      handleAddNewStockOffline(item, newStock);
    }
  };

  const deleteGroceryOffline = (id) => {
    const updatedList = groceryItems.filter(g => g.id !== id);
    setGroceryItems(updatedList);
    localStorage.setItem('chowpati_cache_grocery', JSON.stringify(updatedList));

    queueOfflineAction({
      type: 'DELETE_GROCERY',
      id
    });
    // Do NOT call fetchGrocery() here — it would reload from cache and overwrite the local state we just set
  };

  const deleteGrocery = async (id) => {
    if (!isAvailable()) {
      deleteGroceryOffline(id);
      return;
    }

    try {
      await supabase.from('grocery_inventory').delete().eq('id', id);
      fetchGrocery();
    } catch (err) {
      console.error(err);
      deleteGroceryOffline(id);
    }
  };

  const downloadLowStockPDF = () => {
    const lowStockItems = groceryItems.filter(item => {
      const col = getStatusColor(item);
      if (col === 'red' && pdfFilterRed) return true;
      if (col === 'yellow' && pdfFilterYellow) return true;
      return false;
    });

    if (lowStockItems.length === 0) {
      triggerNetworkAlert('error', "No items match the selected low stock criteria.");
      return;
    }

    try {
      const doc = new jsPDF();

      // Title
      doc.setFont("helvetica", "bold");
      doc.setFontSize(20);
      doc.setTextColor(31, 41, 55); // dark grey
      doc.text(restaurantProfile.restaurant_name || posContext?.restaurantName || 'Dominal Restaurant', 14, 20);

      // Subtitle
      doc.setFont("helvetica", "normal");
      doc.setFontSize(14);
      doc.setTextColor(107, 114, 128); // muted grey
      doc.text("Low Stock Inventory Report", 14, 28);

      // Metadata (Date/Time)
      const reportDate = new Date().toLocaleDateString('en-IN', { dateStyle: 'long' });
      const reportTime = new Date().toLocaleTimeString('en-IN', { timeStyle: 'short' });
      doc.setFontSize(10);
      doc.text(`Date: ${reportDate}   Time: ${reportTime}`, 14, 36);

      // Horizontal Rule
      doc.setDrawColor(209, 213, 219);
      doc.line(14, 40, 196, 40);

      // Table
      const headers = [['Item Name', 'Category', 'Current Stock', 'Red Alert', 'Yellow Alert', 'Status']];
      const body = lowStockItems.map(item => {
        const col = getStatusColor(item);
        const statusText = col === 'red' ? 'Critical (Red)' : 'Low (Yellow)';
        return [
          item.item_name,
          item.grocery_group || 'Grocery',
          `${item.current_stock} ${item.unit}`,
          `${item.threshold_red} ${item.unit}`,
          `${item.threshold_yellow} ${item.unit}`,
          statusText
        ];
      });

      autoTable(doc, {
        head: headers,
        body: body,
        startY: 45,
        theme: 'striped',
        headStyles: {
          fillColor: [31, 41, 55], // dark grey header
          textColor: [255, 255, 255],
          fontStyle: 'bold'
        },
        styles: {
          fontSize: 10,
          cellPadding: 6
        },
        columnStyles: {
          5: { fontStyle: 'bold' } // bold status column
        },
        didParseCell: function (data) {
          if (data.column.index === 5 && data.cell.section === 'body') {
            if (data.cell.raw.includes('Critical')) {
              data.cell.styles.textColor = [220, 38, 38]; // red text
            } else {
              data.cell.styles.textColor = [217, 119, 6]; // orange text
            }
          }
        }
      });

      // Footer
      const totalPages = doc.internal.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(156, 163, 175);
        doc.text(
          `Generated by Dominal Cloud POS (${restaurantProfile.restaurant_name || 'Local PC'}) - Page ${i} of ${totalPages}`,
          14,
          doc.internal.pageSize.height - 10
        );
      }

      // Save PDF file directly to download
      doc.save(`low_stock_report_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      console.error("PDF generation failed:", err);
      triggerNetworkAlert('error', "PDF generation failed: " + err.message);
    }
  };

  const saveExpenseOffline = (expenseData) => {
    const localId = 'local_expense_' + Date.now();
    const newLocalExpense = {
      id: localId,
      ...expenseData,
      created_at: new Date().toISOString()
    };

    // Update local state immediately — do NOT call fetchExpenses() or it will reload cache overwriting the local change
    const newExpensesList = [newLocalExpense, ...expenses];
    setExpenses(newExpensesList);
    localStorage.setItem('chowpati_cache_expenses', JSON.stringify(newExpensesList));

    queueOfflineAction({
      type: 'CREATE_EXPENSE',
      localId: localId,
      expense: expenseData
    });

    setExpenseForm({ expense_name: '', amount: '', payment_type: 'Cash' });
    // Update revenue dashboard with this offline expense applied to local state
    fetchRevenueData();
    fetchHistoryData();
  };

  const handleSaveTaxAndFees = async (e) => {
    e.preventDefault();
    await supabase.from('settings').update({
      gst_enabled: Boolean(taxConfig.gst_enabled),
      gst_rate: Number(taxConfig.gst_rate || 0),
      gst_mode: taxConfig.gst_mode,
      inventory_mode: inventoryMode === 'automatic' ? 'automatic' : 'manual',
      default_container_charge: Number(defaultContainerCharge || 0),
      payment_fees: {
        cash: Number(paymentFees.cash || 0),
        upi: Number(paymentFees.upi || 0),
        card: Number(paymentFees.card || 0),
      },
      departments: departmentsList,
      department_priorities: departmentPriorities,
    }).eq('id', 1);
    fetchSettings();
    triggerNetworkAlert('success', 'GST, Inventory Mode & Default Container settings saved!');
  };

  const addDepartment = (customName) => {
    const clean = String(typeof customName === 'string' ? customName : newDeptInput).trim();
    if (!clean) return null;
    const existing = departmentsList.find(d => d.toLowerCase() === clean.toLowerCase());
    if (existing) return existing;
    const updated = [...departmentsList, clean];
    saveSettings('departments', updated);
    if (typeof customName !== 'string') setNewDeptInput('');
    triggerNetworkAlert('success', `Category "${clean}" added`);
    return clean;
  };

  const requestDeleteCategory = (dept) => {
    if (!dept || dept === 'General') return;
    const count = products.filter(p => (p.department || 'General') === dept).length;
    setCategoryDeleteModal({ name: dept, count, step: 1 });
  };

  const removeDepartment = async (d) => {
    if (d === 'General') return;
    const updated = departmentsList.filter(item => item !== d);
    const affected = products.filter(p => (p.department || 'General') === d);
    if (affected.length > 0) {
      await Promise.all(
        affected.map(p => supabase.from('products').update({ department: 'General' }).eq('id', p.id))
      );
      fetchProducts();
    }
    if (menuMgrCategory === d) setMenuMgrCategory('All');
    saveSettings('departments', updated);
    setCategoryDeleteModal(null);
    triggerNetworkAlert('success', `Category "${d}" deleted${affected.length > 0 ? ` (${affected.length} dish moved to General)` : ''}.`);
  };

  const saveExpense = async (e) => {
    e.preventDefault();
    if (!expenseForm.expense_name || !expenseForm.amount) return;

    const today = getLocalDateString();
    const expenseData = {
      expense_name: expenseForm.expense_name,
      category: expenseForm.category || 'Grocery',
      amount: parseFloat(expenseForm.amount),
      payment_type: expenseForm.payment_type || 'Cash',
      date: today,
      expense_date: today,
    };

    try {
      await supabase.from('expenses').insert(expenseData);
      setExpenseForm({ expense_name: '', amount: '', payment_type: 'Cash', category: 'Grocery' });
      fetchExpenses();
      fetchRevenueData();
      fetchHistoryData();
    } catch (err) {
      console.error(err);
      triggerNetworkAlert('error', 'Failed saving expense: ' + err.message);
    }
  };

  const deleteExpenseOffline = (id) => {
    // Update local state immediately — do NOT call fetchExpenses() or it reloads cache overwriting the deletion
    const newExpensesList = expenses.filter(e => e.id !== id);
    setExpenses(newExpensesList);
    localStorage.setItem('chowpati_cache_expenses', JSON.stringify(newExpensesList));

    queueOfflineAction({
      type: 'DELETE_EXPENSE',
      id: id
    });

    fetchRevenueData();
    fetchHistoryData();
  };

  const deleteExpense = async (id) => {
    if (!isAvailable()) {
      deleteExpenseOffline(id);
      return;
    }

    try {
      await supabase.from('expenses').delete().eq('id', id);
      fetchExpenses();
      fetchRevenueData();
      fetchHistoryData();
    } catch (err) {
      console.error(err);
      deleteExpenseOffline(id);
    }
  };

  // History Range Inspector details
  const inspectHistoryDay = async (day) => {
    try {
      const { data: oData } = await supabase
        .from('orders')
        .select(`*, order_items(*)`)
        .eq('order_date', day.date)
        .in('status', ['accepted', 'completed']);

      const { data: eData } = await supabase
        .from('expenses')
        .select('*')
        .eq('date', day.date);

      const orders = oData || [];
      const expenses = eData || [];

      // Calculate payment method breakdowns
      const revCash = orders.reduce((sum, o) => {
        if (o.payment_method === 'Cash') return sum + Number(o.total_amount);
        if (o.payment_method && o.payment_method.startsWith('Split')) {
          const match = o.payment_method.match(/Cash:\s*([\d.]+)/);
          return sum + (match ? Number(match[1]) : 0);
        }
        return sum;
      }, 0);

      const revOnline = orders.reduce((sum, o) => {
        if (o.payment_method === 'Online') return sum + Number(o.total_amount);
        if (o.payment_method && o.payment_method.startsWith('Split')) {
          const match = o.payment_method.match(/Online:\s*([\d.]+)/);
          return sum + (match ? Number(match[1]) : 0);
        }
        return sum;
      }, 0);

      const expCash = expenses.filter(e => e.payment_type === 'Cash').reduce((sum, e) => sum + Number(e.amount), 0);
      const expOnline = expenses.filter(e => e.payment_type === 'Online').reduce((sum, e) => sum + Number(e.amount), 0);

      // Sort orders sequentially by Token number
      const sortedOrders = [...orders].sort((a, b) => Number(a.token_number) - Number(b.token_number));

      setSelectedHistoryDay({
        date: day.date,
        revenue: day.revenue,
        revenueCash: revCash,
        revenueOnline: revOnline,
        expense: day.expense,
        expenseCash: expCash,
        expenseOnline: expOnline,
        profit: day.profit,
        orders: sortedOrders,
        expenses: expenses
      });
    } catch (err) {
      console.error(err);
    }
  };

  // Filter grocery items list by selected group tab (Rolling History is strictly read-only)
  const filteredGrocery = groceryItems.filter(item => {
    if (selectedGroceryGroupTab === 'All') return true;
    return item.grocery_group === selectedGroceryGroupTab;
  });

  // Calculate Revenue Analytics totals for Today using unified payment buckets
  const totalRevenue = revenueOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  const revenueCash = revenueOrders.reduce((sum, o) => sum + parseOrderPaymentBuckets(o).cash, 0);
  const revenueOnline = revenueOrders.reduce((sum, o) => {
    const b = parseOrderPaymentBuckets(o);
    return sum + b.upi + b.card + b.otherOnline;
  }, 0);

  const totalExpense = revenueExpenses.reduce((sum, e) => sum + Number(e.amount), 0);
  const expenseCash = revenueExpenses.filter(e => e.payment_type === 'Cash').reduce((sum, e) => sum + Number(e.amount), 0);
  const expenseOnline = revenueExpenses.filter(e => e.payment_type !== 'Cash').reduce((sum, e) => sum + Number(e.amount), 0);

  const dailyProfit = totalRevenue - totalExpense;
  const cashProfit = revenueCash - expenseCash;
  const onlineProfit = revenueOnline - expenseOnline;

  // Filter today's list for Revenue View dashboard
  const filteredRevenueOrders = revenueOrders.filter(order => {
    // 1. Filter by Section
    if (revenueSectionFilter !== 'all' && order.section !== revenueSectionFilter) return false;
    // 2. Filter by Payment Method
    if (revenuePaymentFilter !== 'all') {
      if (revenuePaymentFilter === 'Cash') {
        if (order.payment_method !== 'Cash' && !order.payment_method?.includes('Cash:')) return false;
      } else if (revenuePaymentFilter === 'Online') {
        if (order.payment_method !== 'Online' && !order.payment_method?.includes('Online:')) return false;
      } else if (revenuePaymentFilter === 'Split') {
        if (!order.payment_method?.startsWith('Split')) return false;
      } else if (order.payment_method !== revenuePaymentFilter) {
        return false;
      }
    }
    // 3. Filter by Token Number
    if (revenueTokenFilter && !String(order.token_number).includes(revenueTokenFilter)) return false;
    // 4. Filter by Dish Name (checking order items)
    if (dishFilter) {
      const hasDish = order.order_items?.some(item =>
        item.product_name.toLowerCase().includes(dishFilter.toLowerCase())
      );
      if (!hasDish) return false;
    }
    return true;
  });

  // 100% Petpooja-Style Keyboard Navigation inside Admin Panel
  const adminKeysHandlerRef = useRef(null);
  adminKeysHandlerRef.current = (e) => {
    const isInput = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName || '');
    const keyLower = String(e.key || '').toLowerCase();

    if (portionPickerState?.product) return;

    if (cancelledKotChoiceModal) {
      if (e.key === 'Escape') { e.preventDefault(); setCancelledKotChoiceModal(null); return; }
      if (e.key === 'Enter' || keyLower === 'k') { e.preventDefault(); resolveCancelledKotChoice(true); return; }
      if (keyLower === 'j') { e.preventDefault(); resolveCancelledKotChoice(false); return; }
      return;
    }

    if (cancelConfirmOrder) {
      if (e.key === 'Escape') { e.preventDefault(); setCancelConfirmOrder(null); return; }
      if (e.key === 'Enter') { e.preventDefault(); executeCancelOrder(cancelConfirmOrder, cancelReason, true); return; }
      if ((!isInput || e.altKey) && keyLower === 'k') { e.preventDefault(); executeCancelOrder(cancelConfirmOrder, cancelReason, true); return; }
      if ((!isInput || e.altKey) && keyLower === 'j') { e.preventDefault(); executeCancelOrder(cancelConfirmOrder, cancelReason, false); return; }
      return;
    }

    if (bulkCancelConfirmList) {
      if (e.key === 'Escape') { e.preventDefault(); setBulkCancelConfirmList(null); return; }
      if (e.key === 'Enter') { e.preventDefault(); executeBulkCancelOrders(bulkCancelConfirmList, cancelReason, true); return; }
      if ((!isInput || e.altKey) && keyLower === 'k') { e.preventDefault(); executeBulkCancelOrders(bulkCancelConfirmList, cancelReason, true); return; }
      if ((!isInput || e.altKey) && keyLower === 'j') { e.preventDefault(); executeBulkCancelOrders(bulkCancelConfirmList, cancelReason, false); return; }
      return;
    }

    if (bulkDishDeleteModal && bulkDishDeleteModal.length > 0) {
      if (e.key === 'Escape') { e.preventDefault(); setBulkDishDeleteModal(null); return; }
      if (e.key === 'Enter') { e.preventDefault(); deleteSelectedProducts(bulkDishDeleteModal); return; }
      return;
    }

    if (dishDeleteModal) {
      if (e.key === 'Escape') { e.preventDefault(); setDishDeleteModal(null); return; }
      if (e.key === 'Enter') { e.preventDefault(); deleteProduct(dishDeleteModal); return; }
      return;
    }

    if (preBilledTablePrompt?.order) {
      if (e.key === 'Escape') { e.preventDefault(); setPreBilledTablePrompt(null); return; }
      if (keyLower === 'e') {
        e.preventDefault();
        openPreBilledEdit(preBilledTablePrompt.order, preBilledTablePrompt.table, preBilledTablePrompt.section);
        return;
      }
      if (keyLower === 's' || e.key === 'Enter') {
        e.preventDefault();
        openPreBilledSettle(preBilledTablePrompt.order);
        return;
      }
      return;
    }

    if (directCheckoutOrder) {
      if (e.key === 'Escape') {
        e.preventDefault();
        const keepCust = Boolean(directCheckoutOrder?.is_takeaway_combo);
        setDirectCheckoutOrder(null);
        resetCheckoutExtras(keepCust);
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        submitDirectCheckout('Cash');
        return;
      }
      if (e.ctrlKey && keyLower === 's') {
        e.preventDefault();
        submitDirectCheckoutSaveOnly();
        return;
      }
      if ((!isInput || e.altKey) && ['1', '2', '3', '4', '5'].includes(e.key)) {
        const modeMap = { '1': 'Cash', '2': 'UPI', '3': 'Card', '4': 'Split', '5': 'No Charge (NC)' };
        const chosen = modeMap[e.key];
        if (chosen) {
          e.preventDefault();
          setPaymentMethod(chosen);
          return;
        }
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        submitDirectCheckout();
        return;
      }
      return;
    }

    if (transferDishModal) {
      if (e.key === 'Escape' && !isTransferringDish) { e.preventDefault(); setTransferDishModal(null); }
      return;
    }

    if (categoryDeleteModal) {
      if (e.key === 'Escape') { e.preventDefault(); setCategoryDeleteModal(null); }
      return;
    }

    if (isDishModalOpen) {
      if (e.key === 'Escape') { e.preventDefault(); setIsDishModalOpen(false); }
      return;
    }

    if (isOwnerModalOpen) {
      if (e.key === 'Escape') { e.preventDefault(); setIsOwnerModalOpen(false); setPendingTabName(null); }
      return;
    }

    if (eyePreviewOrder || eyePreviewParcel) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setEyePreviewOrder(null);
        setEyePreviewParcel(null);
      }
      return;
    }

    if (incomingOrderModal) {
      if (e.key === 'Escape') { e.preventDefault(); setIncomingOrderModal(null); return; }
      if (keyLower === 'y') { e.preventDefault(); approveWaiterOrder(incomingOrderModal, 'accepted'); return; }
      if (keyLower === 'n') { e.preventDefault(); approveWaiterOrder(incomingOrderModal, 'rejected'); return; }
      return;
    }

    if (showShortcutHelp) {
      if (e.key === 'Escape' || e.key === 'F1' || (e.key === '?' && !isInput)) {
        e.preventDefault();
        setShowShortcutHelp(false);
      }
      return;
    }

    // Global Shortcut Help: F1 or Shift + ?
    if (e.key === 'F1' || (e.key === '?' && !isInput)) {
      e.preventDefault();
      setShowShortcutHelp(prev => !prev);
      return;
    }

    // Global Owner Lock / Unlock: Alt + L
    if (e.altKey && keyLower === 'l') {
      e.preventDefault();
      if (isOwnerUnlocked) {
        setIsOwnerUnlocked(false);
        triggerNetworkAlert('success', 'Owner section locked.');
      } else {
        setPendingTabName(activeTab);
        setIsOwnerModalOpen(true);
      }
      return;
    }

    // Global New Parcel shortcut: Alt + N
    if (e.altKey && keyLower === 'n') {
      e.preventDefault();
      if (activeTab !== 'billing') handleTabSwitchProtected('billing');
      openNewParcelCard();
      return;
    }

    // Global Tab Switching: Alt + 1..9 or Alt + B/P/O/W/G/E/R/H/S
    if (e.altKey) {
      const tabByKey = {
        '1': 'billing', b: 'billing',
        '2': 'parcel', p: 'parcel',
        '3': 'ongoing', o: 'ongoing', c: 'ongoing',
        '4': 'kds', w: 'kds',
        '5': 'grocery', g: 'grocery',
        '6': 'expenses', e: 'expenses',
        '7': 'revenue', r: 'revenue',
        '8': 'history', h: 'history',
        '9': 'settings', s: 'settings',
      };
      if (tabByKey[keyLower]) {
        e.preventDefault();
        handleTabSwitchProtected(tabByKey[keyLower]);
        return;
      }
    }

    // Focus Dish Search Bar: F2 or Ctrl + /
    if ((e.key === 'F2' || (e.ctrlKey && e.key === '/')) && ((activeTab === 'billing' && activeOrderTable !== null) || (activeTab === 'parcel' && activeParcelId !== null))) {
      e.preventDefault();
      posSearchInputRef.current?.focus();
      posSearchInputRef.current?.select();
      return;
    }

    // Let ReportsPanel own single-key navigation when in Reports (14)
    if (activeTab === 'revenue') return;

    // Settings / Grocery Sub-Tab Switching: Alt + Arrows or [ / ] (when not typing)
    if (activeTab === 'settings' && (!isInput || e.altKey)) {
      const subTabs = ['menu', 'sectionRates', 'tables', 'tax', 'staff', 'branding'];
      const curIdx = Math.max(0, subTabs.indexOf(settingsSubTab));
      if ((e.altKey && e.key === 'ArrowRight') || (!isInput && e.key === ']')) {
        e.preventDefault();
        setSettingsSubTab(subTabs[(curIdx + 1) % subTabs.length]);
        return;
      }
      if ((e.altKey && e.key === 'ArrowLeft') || (!isInput && e.key === '[')) {
        e.preventDefault();
        setSettingsSubTab(subTabs[(curIdx - 1 + subTabs.length) % subTabs.length]);
        return;
      }
    }
    if (activeTab === 'grocery' && (!isInput || e.altKey)) {
      if ((e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) || (!isInput && (e.key === '[' || e.key === ']'))) {
        e.preventDefault();
        setGrocerySubTab(prev => prev === 'stock' ? 'recipes' : 'stock');
        return;
      }
    }

    // ---------------- ORDERING WORKSPACE (TABLE / TAKEAWAY / PARCEL) ----------------
    const inOrderingWorkspace =
      (activeTab === 'billing' && activeOrderTable !== null) ||
      (activeTab === 'parcel' && activeParcelId !== null);

    if (inOrderingWorkspace) {
      const isParcelOrTakeaway = activeOrderTable === 'Parcel' || activeTab === 'parcel';

      // Quick Diet Filters: Alt+A (All), Alt+V (Veg), Alt+N (Non-Veg), Alt+D (Cycle)
      if (e.altKey && ['a', 'v', 'n', 'd'].includes(keyLower)) {
        e.preventDefault();
        if (keyLower === 'a') setActiveFoodTypeFilter('All');
        else if (keyLower === 'v') setActiveFoodTypeFilter(prev => prev === 'Veg' ? 'All' : 'Veg');
        else if (keyLower === 'n') setActiveFoodTypeFilter(prev => prev === 'Non-Veg' ? 'All' : 'Non-Veg');
        else if (keyLower === 'd') {
          const idx = FOOD_TYPE_OPTIONS.indexOf(activeFoodTypeFilter);
          setActiveFoodTypeFilter(FOOD_TYPE_OPTIONS[(idx + 1) % FOOD_TYPE_OPTIONS.length]);
        }
        setSelectedProductIndex(0);
        return;
      }

      // Category Cycling: PageUp/PageDown (anywhere) or [ / ] (when not typing)
      if (e.key === 'PageDown' || e.key === 'PageUp' || (!isInput && (e.key === '[' || e.key === ']'))) {
        e.preventDefault();
        const cats = ['All', 'Best Sellers', ...departmentsList];
        const curCatIdx = Math.max(0, cats.indexOf(activeDepartmentFilter));
        const step = (e.key === 'PageDown' || e.key === ']') ? 1 : -1;
        setActiveDepartmentFilter(cats[(curCatIdx + step + cats.length) % cats.length]);
        setSelectedProductIndex(0);
        return;
      }

      // Save Table (F3 / Ctrl+S), KOT (F4 / Ctrl+K), Reprint KOT (F5), Pre-Bill (F8), Bill Out (F9 / Ctrl+Enter), Instant Cash (F10)
      if (e.key === 'F3' || (e.ctrlKey && keyLower === 's')) {
        e.preventDefault();
        if (posCart.length > 0 || selectedOngoingOrder) {
          saveOrderToTableAction(false);
        }
        return;
      }
      if (e.key === 'F4' || (e.ctrlKey && keyLower === 'k')) {
        e.preventDefault();
        if (orderEntryMode === 'takeaway') {
          if (posCart.length > 0) triggerKOTPrint();
        } else if (posCart.length > 0 || selectedOngoingOrder) {
          saveOrderToTableAction(true);
        }
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        if (posCart.length > 0) triggerKOTPrint();
        return;
      }
      if (e.key === 'F8' || (e.ctrlKey && keyLower === 'p')) {
        e.preventDefault();
        if (orderEntryMode !== 'takeaway' && activeOrderTable !== 'Parcel' && (posCart.length > 0 || selectedOngoingOrder)) {
          handlePreBillAction();
        }
        return;
      }
      if (e.key === 'F9' || (e.ctrlKey && e.key === 'Enter')) {
        e.preventDefault();
        if (orderEntryMode === 'takeaway') {
          handleTakeawayCheckoutAction();
        } else if (isParcelOrTakeaway) {
          handleParcelCheckoutAction();
        } else {
          handleTableCheckoutAction();
        }
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        if (posCart.length === 0 && !selectedOngoingOrder) return;
        autoCashSettleRef.current = true;
        setPaymentMethod('Cash');
        if (orderEntryMode === 'takeaway') {
          handleTakeawayCheckoutAction();
        } else if (isParcelOrTakeaway) {
          handleParcelCheckoutAction();
        } else {
          handleTableCheckoutAction();
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (e.ctrlKey) {
          clearPOSCart();
          return;
        }
        attemptExitOrderingWorkspace();
        return;
      }

      // Grid Navigation & Quick Cart Edits (when not inside input/select)
      if (!isInput) {
        const filtered = filterPosProducts(products, activeDepartmentFilter, activeFoodTypeFilter, posSearch);
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault();
          const dir = e.key.replace('Arrow', '').toLowerCase();
          setSelectedProductIndex(prev => moveDomGridCursor('data-product-idx', filtered.length, prev, dir));
          return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && !document.activeElement?.closest('.product-fast-card, button, select')) {
          if (filtered.length > 0) {
            e.preventDefault();
            handleDishCardSelect(filtered[selectedProductIndex] || filtered[0], 'pos');
            return;
          }
        }
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          adjustLastItemQty(1);
          return;
        }
        if (e.key === '-') {
          e.preventDefault();
          adjustLastItemQty(-1);
          return;
        }
        if (e.key === '/' || e.key === '\\') {
          e.preventDefault();
          toggleLastItemVariant();
          return;
        }
        if ((e.key === 'Delete' || e.key === 'Backspace') && posCart.length > 0) {
          e.preventDefault();
          const lastIdx = posCart.length - 1;
          adjustPOSQty(lastIdx, -posCart[lastIdx].quantity);
          return;
        }
      }
      return;
    }

    // Legacy inline ongoing drawer if active
    if (selectedOngoingOrder) {
      if (e.key === 'Escape') { e.preventDefault(); setSelectedOngoingOrder(null); return; }
      if (e.ctrlKey && keyLower === 'k') { e.preventDefault(); printOngoingKOT(); return; }
      if (e.ctrlKey && keyLower === 's') { e.preventDefault(); saveOngoingOrderChanges(); return; }
      return;
    }

    // ---------------- BILLING DASHBOARD KEYBOARD CONTROL ----------------
    if (activeTab === 'billing' && activeOrderTable === null) {
      if (e.key === 'Escape') {
        if (isAdminMoveMode) {
          e.preventDefault();
          setIsAdminMoveMode(false);
          setAdminTapSourceTable(null);
          return;
        }
        if (isBatchCancelMode) {
          e.preventDefault();
          setIsBatchCancelMode(false);
          clearOrderSelection();
          return;
        }
      }

      if (e.key === 'F6') {
        e.preventDefault();
        openTakeawayOrdering();
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        openTransferDishModal();
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        setIsAdminMoveMode(prev => !prev);
        setAdminTapSourceTable(null);
        setAdminDragOverTarget(null);
        return;
      }

      if (!isInput && dashboardCards.length > 0) {
        const clampedIdx = Math.max(0, Math.min(dashboardCards.length - 1, focusedDashboardIdx));
        const focusedCard = dashboardCards[clampedIdx];

        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault();
          const dir = e.key.replace('Arrow', '').toLowerCase();
          setFocusedDashboardIdx(prev => moveDomGridCursor('data-dash-idx', dashboardCards.length, prev, dir));
          return;
        }

        if ((e.key === 'Enter' || e.key === ' ') && !document.activeElement?.closest('button, select, input')) {
          e.preventDefault();
          if (focusedCard?.kind === 'table') {
            openDashboardTableCard(focusedCard.table, focusedCard.section, focusedCard.activeOrder);
          } else if (focusedCard?.kind === 'new_parcel') {
            openNewParcelCard();
          } else if (focusedCard?.kind === 'parcel') {
            openExistingParcelCard(focusedCard.activeOrder);
          }
          return;
        }

        if ((keyLower === 'k' || e.key === 'F5') && focusedCard?.activeOrder) {
          e.preventDefault();
          printKOTForOrder(focusedCard.activeOrder);
          return;
        }
        if ((keyLower === 'c' || e.key === 'F9') && focusedCard?.activeOrder) {
          e.preventDefault();
          openPreBilledSettle(focusedCard.activeOrder);
          return;
        }
        if (keyLower === 'v' && focusedCard?.activeOrder) {
          e.preventDefault();
          setEyePreviewOrder(focusedCard.activeOrder);
          return;
        }
        if (e.key === 'Delete' && focusedCard?.activeOrder) {
          e.preventDefault();
          setCancelConfirmOrder(focusedCard.activeOrder);
          return;
        }

        const isDigit = /^[0-9]$/.test(e.key);
        const isBufferLetter = tableJumpBufferRef.current.length > 0 && /^[a-zA-Z]$/.test(e.key) && !['k', 'c', 'v'].includes(keyLower);
        if (isDigit || isBufferLetter) {
          tableJumpBufferRef.current += e.key.toLowerCase();
          if (tableJumpTimerRef.current) clearTimeout(tableJumpTimerRef.current);
          tableJumpTimerRef.current = setTimeout(() => {
            tableJumpBufferRef.current = '';
          }, 900);
          const q = tableJumpBufferRef.current;
          const matchIdx = dashboardCards.findIndex(c => c.kind === 'table' && String(c.table).toLowerCase() === q);
          const prefixIdx = matchIdx !== -1 ? matchIdx : dashboardCards.findIndex(c => c.kind === 'table' && String(c.table).toLowerCase().startsWith(q));
          if (prefixIdx !== -1) {
            e.preventDefault();
            setFocusedDashboardIdx(prefixIdx);
          }
          return;
        }
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e) => adminKeysHandlerRef.current?.(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="app-container">
      {/* 79mm Print layouts wrapper - HIDDEN by default except in browser printer flow */}
      {printBillData && (
        <div className="thermal-print-wrapper bill-print">
          <div className="thermal-header">
            {logoDataUrl && restaurantProfile.restaurant_name.toLowerCase().includes('chowpati') ? (
              <img
                src={logoDataUrl}
                alt={printBillData.header.title}
                style={{
                  width: '120px',
                  height: 'auto',
                  display: 'block',
                  margin: '0 auto 3mm auto',
                  filter: 'brightness(0)'
                }}
              />
            ) : (
              <div className="thermal-title">{printBillData.header.title}</div>
            )}
            {printBillData.header.branch && <div className="thermal-subtitle">{printBillData.header.branch}</div>}
            {printBillData.header.address && <div className="thermal-subtitle">{printBillData.header.address}</div>}
            {printBillData.header.phone && <div className="thermal-subtitle">{printBillData.header.phone}</div>}
            {printBillData.header.gstin && <div className="thermal-subtitle">GSTIN: {printBillData.header.gstin}</div>}
            <div className="thermal-section">
              {isParcel(printBillData.header.section) ? 'SECTION: PARCEL' : 'SECTION: ' + (printBillData.header.section?.toUpperCase() || '')}
            </div>
            {printBillData.is_prebill && (
              <div style={{ marginTop: '3px', fontWeight: 800, fontSize: '0.84rem', letterSpacing: '0.05em', border: '1.5px dashed #000', padding: '2px 8px', display: 'inline-block' }}>
                PRE-BILL · ESTIMATE ONLY
              </div>
            )}
            {printBillData.reprint_count > 0 && (
              <div style={{ marginTop: '2px', fontWeight: 800, fontSize: '0.82rem', letterSpacing: '0.04em', border: '1px dashed #000', padding: '1px 4px', display: 'inline-block' }}>
                DUPLICATE BILL · REPRINT #{printBillData.reprint_count}
              </div>
            )}
            {printBillData.is_nc && (
              <div style={{ marginTop: '3px', fontWeight: 800, fontSize: '0.8rem', letterSpacing: '0.04em', border: '1px solid #000', padding: '1px 6px', display: 'inline-block' }}>
                NO CHARGE · COMPLIMENTARY
              </div>
            )}
          </div>
          <div className="thermal-meta">
            <div className="thermal-meta-row">
              <span style={{ fontWeight: 'bold', fontSize: '1.05em' }}>Token: #{printBillData.token}</span>
              {!isParcel(printBillData.header.section) && printBillData.table && printBillData.table !== 'Takeaway' && (
                <span>Table: {printBillData.table}</span>
              )}
            </div>
            <div className="thermal-meta-row">
              <span>Waiter: {printBillData.waiter}</span>
              <span>Date: {new Date().toLocaleDateString()} {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            {(printBillData.customer_name || printBillData.customer_phone) && (
              <div className="thermal-meta-row" style={{ marginTop: '2px' }}>
                <span>Guest: {printBillData.customer_name || 'Guest'}</span>
                {printBillData.customer_phone && <span>Mob: {printBillData.customer_phone}</span>}
              </div>
            )}
          </div>
          <table className="thermal-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Qty</th>
                <th className="num">Price</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {printBillData.items.map((item, idx) => (
                <tr key={idx}>
                  <td>{item.product_name}{item.variant ? ` (${item.variant})` : ''}</td>
                  <td className="num">{item.quantity}</td>
                  <td className="num">₹{item.rate}</td>
                  <td className="num">₹{item.subtotal}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="thermal-divider"></div>
          {(printBillData.discount_amount > 0 || printBillData.container_charge > 0 || printBillData.gst_amount > 0) && (
            <div style={{ fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: '2px', marginBottom: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Item Subtotal:</span>
                <span>₹{printBillData.subtotal ?? printBillData.total}</span>
              </div>
              {printBillData.discount_amount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Discount{printBillData.discount_reason ? ` (${printBillData.discount_reason})` : ''}:</span>
                  <span>-₹{printBillData.discount_amount}</span>
                </div>
              )}
              {printBillData.container_charge > 0 && !printBillData.is_nc && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Container Charge:</span>
                  <span>+₹{printBillData.container_charge}</span>
                </div>
              )}
              {printBillData.gst_amount > 0 && !printBillData.is_nc && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{printBillData.gst_mode === 'inclusive' ? 'Taxable Value (GST Incl.):' : 'Taxable Value:'}</span>
                    <span>₹{printBillData.taxable_amount}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>CGST ({round2((printBillData.gst_rate || 5) / 2)}%):</span>
                    <span>₹{printBillData.cgst_amount}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>SGST ({round2((printBillData.gst_rate || 5) / 2)}%):</span>
                    <span>₹{printBillData.sgst_amount}</span>
                  </div>
                </>
              )}
            </div>
          )}
          <div className="thermal-total-row">
            <span>{printBillData.is_nc ? 'Payable (NC):' : (printBillData.is_prebill ? 'Estimated Total:' : 'Total Amount:')}</span>
            <span>₹{printBillData.is_nc ? 0 : printBillData.total}</span>
          </div>
          {printBillData.is_nc && printBillData.nc_reason && (
            <div style={{ fontSize: '0.76rem', marginTop: '4px' }}>
              NC Reason: {printBillData.nc_reason}
            </div>
          )}
          {printBillData.payment_method && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginTop: '6px', fontWeight: '500', color: 'var(--text-main)' }}>
              <span>Pay Mode:</span>
              <span>{printBillData.payment_method}</span>
            </div>
          )}
          {printBillData.upi_qr_data_url && !printBillData.is_nc && Number(printBillData.total || 0) > 0 && (
            <div className="upi-qr-box">
              <img
                src={printBillData.upi_qr_data_url}
                alt="UPI Payment QR"
                style={{ width: '110px', height: '110px', imageRendering: 'pixelated' }}
              />
              <div style={{ fontSize: '0.72rem', fontWeight: 700, marginTop: '2px' }}>
                Scan &amp; Pay ₹{printBillData.total} via UPI
              </div>
              {printBillData.upi_vpa_label && (
                <div style={{ fontSize: '0.66rem', color: '#475569' }}>
                  {printBillData.upi_vpa_label}
                </div>
              )}
            </div>
          )}
          <div className="thermal-footer" style={{ fontSize: '0.82rem', lineHeight: '1.4' }}>
            <p style={{ margin: '0', fontWeight: 'bold' }}>{printBillData.header.footer || 'Thank you, Visit Again!'}</p>
          </div>
        </div>
      )}

      {printKOTData && (
        <div className="thermal-print-wrapper kot-print">
          <div className="thermal-header">
            <div className="thermal-title">{printKOTData.is_cancellation ? 'CANCELLATION KOT' : 'KOT'}</div>
            {printKOTData.is_cancellation && (
              <div className="kot-cancelled-badge">ITEMS CANCELLED / CUT</div>
            )}
            <div className="thermal-title" style={{ marginTop: '1.5mm' }}>Token: {printKOTData.token}</div>
            <div style={{ fontSize: '0.85rem', marginTop: '1mm', fontWeight: '500' }}>
              Date: {new Date().toLocaleDateString()} {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </div>
            {/* Table & Section — critical for kitchen staff */}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.5mm', fontSize: '0.9rem', fontWeight: '700' }}>
              {printKOTData.table && !isParcel(printKOTData.section) && (
                <span>Table: {printKOTData.table}</span>
              )}
              {printKOTData.section && (
                <span>Section: {printKOTData.section?.toUpperCase()}</span>
              )}
            </div>
          </div>
          <table className="thermal-table" style={{ marginTop: '2mm' }}>
            <thead>
              <tr>
                <th>Product Name</th>
                <th className="num">Variant</th>
                <th className="num">Qty</th>
              </tr>
            </thead>
            <tbody>
              {printKOTData.items.map((item, idx) => (
                <tr key={idx} className={printKOTData.is_cancellation ? 'kot-cancelled-row' : ''}>
                  <td className="kot-product-name">
                    {item.product_name}
                    {printKOTData.is_cancellation && (
                      <span className="kot-cut-mark"> [X CUT]</span>
                    )}
                  </td>
                  <td className="num">{item.variant}</td>
                  <td className="num">{printKOTData.is_cancellation ? `-${item.quantity}` : item.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="thermal-divider"></div>
        </div>
      )}

      {/* ─── In-App Cancel Order Confirm Dialog ─────────────────────── */}

      {cancelConfirmOrder && (
        <div className="modal-backdrop" style={{ zIndex: 2000 }}>
          <div className="modal-content" style={{ maxWidth: '380px', padding: '26px', textAlign: 'center' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'var(--danger-light)', color: 'var(--danger)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
              <AlertTriangle size={22} />
            </div>
            <h3 style={{ margin: '0 0 8px', fontSize: '1.1rem', color: 'var(--text-main)' }}>
              Cancel Order?
            </h3>
            <p style={{ margin: '0 0 12px', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              Cancel order for <strong>{cancelConfirmOrder.table_number === 'Parcel' ? `Parcel #${cancelConfirmOrder.token_number}` : `Table ${cancelConfirmOrder.table_number}`}</strong>? This will be logged in Cancelled Orders Report.
            </p>
            <div style={{ textAlign: 'left', marginBottom: '16px' }}>
              <label className="form-label" style={{ fontSize: '0.75rem' }}>Cancellation Reason</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '6px' }}>
                {['Customer Changed Mind', 'Wrong Entry', 'Delay / Kitchen Out', 'Duplicate KOT'].map(r => (
                  <button
                    key={r}
                    type="button"
                    className={`btn btn-xs ${cancelReason === r ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setCancelReason(r)}
                    style={{ fontSize: '0.72rem', padding: '3px 8px' }}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                type="text"
                className="input-field"
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                placeholder="Type reason (optional)..."
                style={{ fontSize: '0.85rem', padding: '7px 10px' }}
              />
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => executeCancelOrder(cancelConfirmOrder, cancelReason, false)}
                style={{ flex: 1, minWidth: '130px' }}
              >
                Just Cancel (J)
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => executeCancelOrder(cancelConfirmOrder, cancelReason, true)}
                autoFocus
                style={{ flex: 1, minWidth: '165px', fontWeight: 700 }}
              >
                <Printer size={14} /> Print Cancelled KOT (K)
              </button>
            </div>
            <div style={{ marginTop: '10px', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Press <kbd className="key-badge">Esc</kbd> or ✕ to keep this order active
            </div>
          </div>
        </div>
      )}

      {/* ====== MULTI-ORDER BULK CANCEL CONFIRM MODAL ====== */}
      {bulkCancelConfirmList && bulkCancelConfirmList.length > 0 && (
        <div className="modal-backdrop" style={{ zIndex: 2000 }} onClick={() => { setBulkCancelConfirmList(null); setCancelReason(''); }}>
          <div className="modal-content" style={{ maxWidth: '470px', padding: '26px', textAlign: 'center', position: 'relative' }} onClick={e => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close"
              onClick={() => { setBulkCancelConfirmList(null); setCancelReason(''); }}
              style={{ position: 'absolute', top: '14px', right: '14px' }}
              aria-label="Keep orders"
            >✕</button>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'var(--danger-light)', color: 'var(--danger)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '12px' }}>
              <AlertTriangle size={22} />
            </div>
            <h3 style={{ margin: '0 0 8px', fontSize: '1.12rem', color: 'var(--danger)' }}>
              Cancel {bulkCancelConfirmList.length} Selected Orders?
            </h3>
            <p style={{ margin: '0 0 12px', color: 'var(--text-muted)', fontSize: '0.86rem' }}>
              Are you sure you want to cancel these <strong>{bulkCancelConfirmList.length} orders</strong>? Tables &amp; parcels will be freed and logged in Cancelled Orders Report.
            </p>
            <div style={{
              maxHeight: '140px',
              overflowY: 'auto',
              background: 'var(--bg-app)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: '10px 14px',
              marginBottom: '12px',
              textAlign: 'left',
              fontSize: '0.85rem'
            }}>
              {bulkCancelConfirmList.map(order => (
                <div key={order.id} className="tabular-nums" style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px dashed var(--border)' }}>
                  <span style={{ fontWeight: '600' }}>
                    {order.table_number === 'Parcel' ? `Parcel #${order.token_number}` : `Table ${order.table_number}`} {order.section ? `(${order.section})` : ''}
                  </span>
                  <span style={{ fontWeight: '700', color: 'var(--accent)' }}>
                    ₹{order.total_amount}
                  </span>
                </div>
              ))}
            </div>
            <div style={{ textAlign: 'left', marginBottom: '16px' }}>
              <input
                type="text"
                className="input-field"
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                placeholder="Reason for bulk cancel (optional, e.g. End of Day Reset)"
                style={{ fontSize: '0.85rem', padding: '7px 10px' }}
              />
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => executeBulkCancelOrders(bulkCancelConfirmList, cancelReason, false)}
                style={{ flex: 1, minWidth: '130px' }}
              >
                Just Cancel (J)
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => executeBulkCancelOrders(bulkCancelConfirmList, cancelReason, true)}
                autoFocus
                style={{ flex: 1, minWidth: '175px', fontWeight: 700 }}
              >
                <Printer size={14} /> Print Cancelled KOT (K)
              </button>
            </div>
            <div style={{ marginTop: '10px', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Press <kbd className="key-badge">Esc</kbd> or ✕ to keep these orders
            </div>
          </div>
        </div>
      )}

      {/* ====== TAKEN-BACK DISH CANCELLATION KOT CHOICE MODAL ====== */}
      {cancelledKotChoiceModal && (
        <div className="modal-backdrop" style={{ zIndex: 2050 }} onClick={() => setCancelledKotChoiceModal(null)}>
          <div className="modal-content" style={{ maxWidth: '470px', padding: '24px', position: 'relative' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#fef2f2', color: '#dc2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Printer size={18} />
                </span>
                <div>
                  <h3 className="modal-title" style={{ margin: 0, fontSize: '1.04rem', color: '#b91c1c' }}>
                    {cancelledKotChoiceModal.isEmptyCart ? 'All Dishes Taken Back — Cancel Table?' : 'Dishes Taken Back / Reduced'}
                  </h3>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {cancelledKotChoiceModal.table === 'Parcel'
                      ? `Parcel #${cancelledKotChoiceModal.token}`
                      : `Table ${cancelledKotChoiceModal.table}${cancelledKotChoiceModal.section ? ` (${cancelledKotChoiceModal.section})` : ''} · Token #${cancelledKotChoiceModal.token}`}
                  </div>
                </div>
              </div>
              <button type="button" className="modal-close" onClick={() => setCancelledKotChoiceModal(null)} aria-label="Keep editing">✕</button>
            </div>

            {cancelledKotChoiceModal.removedItems && cancelledKotChoiceModal.removedItems.length > 0 && (
              <div style={{ maxHeight: '160px', overflowY: 'auto', background: '#fff8f8', border: '1px solid #fecaca', borderRadius: '8px', padding: '10px 12px', marginBottom: '12px' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#b91c1c', marginBottom: '6px' }}>
                  Taken Back Items (Kitchen Cut KOT)
                </div>
                {cancelledKotChoiceModal.removedItems.map((it, idx) => (
                  <div key={idx} className="tabular-nums" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', padding: '3px 0', borderBottom: '1px dashed #fee2e2' }}>
                    <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                      {it.product_name}{it.variant ? ` (${it.variant})` : ''}
                    </span>
                    <span style={{ fontWeight: 700, color: '#dc2626' }}>-{it.quantity}×</span>
                  </div>
                ))}
              </div>
            )}

            <p style={{ margin: '0 0 16px 0', fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Do you want to print a <strong>Cancelled KOT</strong> slip for the kitchen, or update the order without printing?
            </p>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => resolveCancelledKotChoice(false)}
                style={{ flex: 1, minWidth: '130px' }}
              >
                Just Cancel (J)
              </button>
              <button
                type="button"
                className="btn btn-danger"
                autoFocus
                onClick={() => resolveCancelledKotChoice(true)}
                style={{ flex: 1, minWidth: '175px', fontWeight: 700 }}
              >
                <Printer size={14} /> Print Cancelled KOT (K)
              </button>
            </div>
            <div style={{ marginTop: '10px', fontSize: '0.73rem', color: 'var(--text-muted)', textAlign: 'center' }}>
              Press <kbd className="key-badge">Esc</kbd> or ✕ to continue editing items
            </div>
          </div>
        </div>
      )}

      {/* Floating Sidebar Toggle Button */}
      <div
        className="sidebar-toggle-btn"
        onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
        style={{ left: sidebarCollapsed ? '8px' : '186px' }}
      >
        {sidebarCollapsed ? '>' : '<'}
      </div>

      {/* Main Collapsible Left Sidebar */}
      <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="sidebar-header" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '34px', height: '34px', borderRadius: '10px',
            background: 'var(--primary)',
            color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontWeight: 700, fontSize: '1rem', flexShrink: 0
          }}>
            {(restaurantProfile.restaurant_name || 'D').slice(0, 1).toUpperCase()}
          </div>
          <div className="brand-details" style={{ overflow: 'hidden' }}>
            <div className="brand-logo" style={{ fontSize: '1.05rem', lineHeight: '1.15', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {restaurantProfile.restaurant_name || 'Dominal POS'}
            </div>
            <div className="brand-tagline" style={{ fontSize: '0.68rem', marginTop: '2px' }}>
              {posContext?.restaurantCode || 'Local Terminal'}
            </div>
          </div>
        </div>

        <ul className="sidebar-menu">
          <li
            className={`sidebar-item ${activeTab === 'billing' ? 'active' : ''}`}
            onClick={() => handleTabSwitchProtected('billing')}
          >
            <ShoppingBag size={20} />
            <span className="sidebar-item-text">Billing (POS)</span>
          </li>

          <li
            className={`sidebar-item ${activeTab === 'parcel' ? 'active' : ''}`}
            onClick={() => handleTabSwitchProtected('parcel')}
          >
            <Package size={20} />
            <span className="sidebar-item-text">Parcel Orders</span>
          </li>

          <li
            className={`sidebar-item ${activeTab === 'ongoing' ? 'active' : ''}`}
            onClick={() => handleTabSwitchProtected('ongoing')}
          >
            <Layers size={20} />
            <span className="sidebar-item-text">Completed Orders</span>
          </li>

          <li
            className={`sidebar-item ${activeTab === 'kds' ? 'active' : ''}`}
            onClick={() => handleTabSwitchProtected('kds')}
          >
            <ChefHat size={20} />
            <span className="sidebar-item-text">
              Waiter &amp; KDS{pendingOrders.length > 0 ? ` (${pendingOrders.length})` : ''}
            </span>
          </li>

          <li
            className={`sidebar-item ${activeTab === 'grocery' ? 'active' : ''}`}
            onClick={() => handleTabSwitchProtected('grocery')}
          >
            <Carrot size={24} />
            <span className="sidebar-item-text">Grocery Inventory</span>
          </li>

          <li
            className={`sidebar-item ${activeTab === 'expenses' ? 'active' : ''}`}
            onClick={() => handleTabSwitchProtected('expenses')}
          >
            <CreditCard size={20} />
            <span className="sidebar-item-text">Expenses Log</span>
          </li>

          <li
            className={`sidebar-item ${activeTab === 'revenue' ? 'active' : ''}`}
            onClick={() => handleTabSwitchProtected('revenue')}
          >
            <BarChart2 size={20} />
            <span className="sidebar-item-text">Reports (14)</span>
          </li>

          <li
            className={`sidebar-item ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => handleTabSwitchProtected('history')}
          >
            <History size={20} />
            <span className="sidebar-item-text">Rolling History</span>
          </li>

          <li
            className={`sidebar-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => handleTabSwitchProtected('settings')}
          >
            <SettingsIcon size={20} />
            <span className="sidebar-item-text">App Settings</span>
          </li>
        </ul>

        <div className="sidebar-footer" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{
            fontSize: '0.7rem',
            fontWeight: 700,
            textAlign: 'center',
            padding: '5px 8px',
            borderRadius: '8px',
            background: isPlan2 ? 'rgba(15, 118, 110, 0.12)' : 'rgba(184, 124, 20, 0.12)',
            color: isPlan2 ? '#0f766e' : '#92400e',
            border: `1px solid ${isPlan2 ? 'rgba(15,118,110,0.25)' : 'rgba(184,124,20,0.25)'}`
          }}>
            {isPlan2 ? 'Plan 2 · Waiter Relay' : 'Plan 1 · Local PC POS'}
          </div>
          <button
            onClick={handleExportLocalBackup}
            className="btn btn-secondary btn-sm btn-full"
            title="Save a JSON copy of all bills, menu, and expenses from this PC"
            style={{ fontSize: '0.75rem' }}
          >
            Backup PC Data
          </button>
          <button
            onClick={handleAdminLogout}
            className="btn btn-secondary btn-sm btn-full"
            title="Switch / Reset Restaurant Terminal (Developer Password Required)"
            style={{ fontSize: '0.74rem', opacity: 0.85 }}
          >
            Switch Restaurant
          </button>
        </div>
      </aside>

      {/* Main Admin Workspace content */}
      <main className="admin-workspace">
        {['billing', 'parcel', 'ongoing'].includes(activeTab) && (
          <div className="workspace-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <h2 className="workspace-title" style={{ textTransform: 'capitalize', marginBottom: '4px' }}>
                {activeTab === 'ongoing' ? 'Completed Orders' : activeTab === 'parcel' ? 'Parcel Dashboard' : 'Billing Dashboard'}
              </h2>

              {isOwnerUnlocked && !['expenses', 'revenue', 'history', 'settings'].includes(activeTab) && (
                <div
                  className="owner-lock-banner"
                  onClick={() => setIsOwnerUnlocked(false)}
                  title="Owner sections are unlocked. Click to lock."
                  style={{
                    position: 'static',
                    transform: 'none',
                    width: 'auto',
                    height: 'auto',
                    padding: '6px 12px',
                    fontSize: '0.78rem',
                    borderRadius: '8px',
                    boxShadow: '0 4px 12px rgba(239, 68, 68, 0.25)',
                    margin: 0,
                    animation: 'lockBannerShakeInline 4s ease-in-out infinite'
                  }}
                >
                  <div className="lock-banner-content">
                    <Lock size={13} style={{ marginRight: '5px' }} />
                    <span>OWNER UNLOCKED · CLICK TO LOCK</span>
                  </div>
                </div>
              )}
            </div>

            {/* Centered Restaurant Brand Title in Header */}
            <div style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'column'
            }}>
              <div style={{
                fontFamily: 'Outfit, sans-serif',
                fontWeight: 800,
                fontSize: '1.25rem',
                letterSpacing: '-0.02em',
                color: 'var(--text-main)'
              }}>
                {restaurantProfile.restaurant_name || posContext?.restaurantName || 'Dominal POS'}
              </div>
              <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--accent)', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                {posContext?.outletName || 'Main Branch'} · {posContext?.restaurantCode || 'LOCAL'}
              </div>
            </div>

            {/* Dynamic Date, Clock & Local PC Storage Bar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '0.85rem' }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: 'var(--bg-input)',
                padding: '4px 10px',
                borderRadius: '20px',
                border: '1px solid var(--border)',
                boxShadow: 'var(--shadow-sm)'
              }}>
                <HardDrive size={13} color="#0f766e" />
                <span style={{ fontSize: '0.78rem', fontWeight: '700', color: '#0f766e' }}>
                  Local PC DB
                </span>
              </div>

              <span className="tabular-nums" style={{ fontSize: '0.84rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
              </span>
              <div className="tabular-nums" style={{ fontWeight: '600', color: 'var(--text-main)', fontFamily: 'var(--font-mono)' }}>
                {clockRef.current}
              </div>
              <button
                className="btn btn-secondary btn-sm"
                style={{ padding: '6px 8px', display: 'flex', alignItems: 'center', cursor: 'pointer', color: soundEnabled ? 'var(--accent)' : 'var(--text-muted)', background: 'var(--bg-input)', border: '1px solid var(--border)' }}
                onClick={toggleSound}
                title={soundEnabled ? "Mute Notification Sounds" : "Unmute Notification Sounds"}
              >
                {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
              <style>{`
                @keyframes spin-anim {
                  0% { transform: rotate(0deg); }
                  100% { transform: rotate(360deg); }
                }
                .sync-spinner {
                  animation: spin-anim 1.5s linear infinite;
                }
              `}</style>
              {isPlan2 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--bg-input)', padding: '4px 8px', borderRadius: '4px', border: '1px solid var(--border)' }}>
                  <span style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: netStatus.online ? '#22c55e' : '#eab308',
                    display: 'inline-block'
                  }} />
                  <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-muted)' }}>
                    {netStatus.online ? 'Waiter Relay: Live' : 'Waiter Offline'}
                  </span>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'rgba(184,124,20,0.08)', padding: '4px 8px', borderRadius: '4px', border: '1px solid rgba(184,124,20,0.2)' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#92400e' }}>
                    Plan 1 · Counter POS
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* -------------------- BILLING (POS) TARIFF (TABLES GRID DASHBOARD) -------------------- */}
        {activeTab === 'billing' && (
          <div style={{ padding: '16px 20px' }}>
            {/* Table Action Bar */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--bg-panel)',
              padding: '10px 16px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)',
              marginBottom: '20px',
              boxShadow: 'var(--shadow-sm)',
              flexWrap: 'wrap',
              gap: '10px',
            }}>
              <div className="tabular-nums" style={{ display: 'flex', gap: '12px', alignItems: 'center', fontSize: '0.84rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                <span>
                  Running Tables:{' '}
                  <strong style={{ color: 'var(--text-main)' }}>
                    {ongoingOrders.filter(o => o.status === 'accepted' && o.table_number !== 'Parcel').length}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Active Parcels:{' '}
                  <strong style={{ color: 'var(--text-main)' }}>
                    {ongoingOrders.filter(o => o.status === 'accepted' && o.table_number === 'Parcel').length}
                  </strong>
                </span>
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setIsBatchCancelMode(prev => !prev);
                    if (isBatchCancelMode) clearOrderSelection();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: isBatchCancelMode ? '2px solid var(--danger)' : '1px solid var(--border)',
                    background: isBatchCancelMode ? 'var(--danger-light)' : 'var(--bg-panel)',
                    color: isBatchCancelMode ? 'var(--danger)' : 'var(--text-main)',
                    fontWeight: '700',
                    fontSize: '0.875rem',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <Trash2 size={16} />
                  <span>{isBatchCancelMode ? 'Exit Batch Cancel' : 'Batch Cancel'}</span>
                </button>

                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setIsAdminMoveMode(prev => !prev);
                    setAdminTapSourceTable(null);
                    setAdminDragOverTarget(null);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: isAdminMoveMode ? '2px solid #f59e0b' : '1px solid var(--border)',
                    background: isAdminMoveMode ? '#fef3c7' : 'var(--bg-panel)',
                    color: isAdminMoveMode ? '#b45309' : 'var(--text-main)',
                    fontWeight: '700',
                    fontSize: '0.875rem',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <Move size={16} />
                  <span>{isAdminMoveMode ? 'Exit Move Mode' : 'Move Table'}</span>
                </button>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={openTransferDishModal}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  title="Shift specific dishes and quantities from one running table to another"
                >
                  <ArrowLeftRight size={16} /> Transfer Dish
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={openTakeawayOrdering}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  title="Instant Takeaway order: settles Bill and prints KOT together"
                >
                  <ShoppingBag size={15} /> Takeaway
                </button>
              </div>
            </div>

            {(isBatchCancelMode || ongoingOrders.filter(o => o.status === 'accepted' && selectedOrderIds.includes(o.id)).length > 0) && (
              <div style={{
                marginBottom: '20px',
                padding: '12px 18px',
                background: 'var(--danger-light, #fff1f2)',
                border: '2px dashed var(--danger)',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
                boxShadow: '0 4px 14px rgba(190, 18, 60, 0.12)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--danger)', fontWeight: '700', fontSize: '0.9rem' }}>
                  <Trash2 size={18} />
                  <span>
                    Batch Cancel Mode: Select occupied tables (Yellow 🟡) or active Parcels to cancel in bulk.
                    {ongoingOrders.filter(o => o.status === 'accepted' && selectedOrderIds.includes(o.id)).length > 0 && (
                      <span style={{ marginLeft: '8px', background: 'var(--danger)', color: '#fff', padding: '2px 8px', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                        {ongoingOrders.filter(o => o.status === 'accepted' && selectedOrderIds.includes(o.id)).length} Selected
                      </span>
                    )}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  {ongoingOrders.filter(o => o.status === 'accepted').length > 0 && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => selectAllInList(ongoingOrders.filter(o => o.status === 'accepted'))}
                      style={{ fontSize: '0.8rem', fontWeight: '600' }}
                    >
                      {ongoingOrders.filter(o => o.status === 'accepted').every(o => selectedOrderIds.includes(o.id)) ? 'Deselect All Active' : 'Select All Active'}
                    </button>
                  )}
                  {ongoingOrders.filter(o => o.status === 'accepted' && selectedOrderIds.includes(o.id)).length > 0 && (
                    <button
                      className="btn btn-sm"
                      onClick={() => promptBulkCancelForList(ongoingOrders.filter(o => o.status === 'accepted'))}
                      style={{ background: 'var(--danger)', color: '#fff', border: 'none', fontWeight: '700', padding: '6px 14px', display: 'flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Trash2 size={14} /> Cancel Selected ({ongoingOrders.filter(o => o.status === 'accepted' && selectedOrderIds.includes(o.id)).length})
                    </button>
                  )}
                  {isBatchCancelMode && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setIsBatchCancelMode(false);
                        clearOrderSelection();
                      }}
                      style={{ fontSize: '0.8rem' }}
                    >
                      ✕ Exit
                    </button>
                  )}
                </div>
              </div>
            )}

            {isAdminMoveMode && (
              <div style={{
                marginBottom: '20px',
                padding: '12px 16px',
                background: '#fef3c7',
                border: '2px dashed #f59e0b',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                boxShadow: '0 4px 12px rgba(245, 158, 11, 0.12)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#b45309', fontWeight: '700', fontSize: '0.9rem' }}>
                  <Move size={18} />
                  <span>
                    {adminTapSourceTable ? (
                      <span style={{ color: 'var(--accent)' }}>
                        Selected Source: Table {adminTapSourceTable.table} ({adminTapSourceTable.section}) 🟡 → Now click destination table below!
                      </span>
                    ) : (
                      'Move Table Mode Active: Drag any occupied table (Yellow 🟡) onto a target table, or tap source table then tap destination.'
                    )}
                  </span>
                </div>
                <button
                  className="btn btn-sm"
                  style={{ padding: '4px 10px', fontSize: '0.75rem', background: '#ffffff', color: '#b45309', border: '1px solid #fde68a', cursor: 'pointer', fontWeight: '600' }}
                  onClick={() => {
                    setIsAdminMoveMode(false);
                    setAdminTapSourceTable(null);
                  }}
                >
                  ✕ Close Mode
                </button>
              </div>
            )}

            {getSectionsList().map(secName => {
              const secTables = tables.filter(t => {
                const map = getTableSectionMap();
                return map[t] === secName;
              });

              return (
                <div key={secName} style={{ marginBottom: '32px' }}>
                  <h3 style={{ borderBottom: '2px solid var(--border)', paddingBottom: '6px', marginBottom: '16px', color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: '1.1rem' }}>
                    {secName}
                  </h3>
                  {secTables.length === 0 ? (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', fontStyle: 'italic', paddingLeft: '10px' }}>
                      No tables in this section. Go to App Settings -&gt; Tables &amp; Halls to add tables.
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '16px' }}>
                      {secTables.map(tName => {
                        const activeOrder = getOngoingOrderForTable(tName, secName);
                        const isYellow = !!activeOrder;

                        const isTapSource = adminTapSourceTable?.table === tName && adminTapSourceTable?.section === secName;
                        const isDragTarget = adminDragOverTarget?.table === tName && adminDragOverTarget?.section === secName;
                        const dashIdx = dashboardCards.findIndex(c => c.kind === 'table' && c.table === tName && c.section === secName);
                        const isDashFocused = dashIdx !== -1 && focusedDashboardIdx === dashIdx;

                        return (
                          <div
                            key={tName}
                            data-dash-idx={dashIdx >= 0 ? dashIdx : undefined}
                            draggable={isAdminMoveMode && isYellow}
                            onDragStart={(e) => {
                              if (!isAdminMoveMode || !isYellow) return;
                              e.dataTransfer.setData('text/plain', JSON.stringify({ table: tName, section: secName }));
                              setAdminDraggedTable({ table: tName, section: secName });
                            }}
                            onDragOver={(e) => {
                              if (!isAdminMoveMode) return;
                              e.preventDefault();
                              if (adminDraggedTable && (adminDraggedTable.table !== tName || adminDraggedTable.section !== secName)) {
                                setAdminDragOverTarget({ table: tName, section: secName });
                              }
                            }}
                            onDragLeave={() => setAdminDragOverTarget(null)}
                            onDrop={(e) => {
                              if (!isAdminMoveMode) return;
                              e.preventDefault();
                              setAdminDragOverTarget(null);
                              const raw = e.dataTransfer.getData('text/plain');
                              if (raw) {
                                try {
                                  const src = JSON.parse(raw);
                                  initiateAdminTableMove(src.table, src.section, tName, secName);
                                } catch (err) {}
                              } else if (adminDraggedTable) {
                                initiateAdminTableMove(adminDraggedTable.table, adminDraggedTable.section, tName, secName);
                              }
                            }}
                            onClick={() => {
                              if (dashIdx >= 0) setFocusedDashboardIdx(dashIdx);
                              openDashboardTableCard(tName, secName, activeOrder);
                            }}
                            className={`dashboard-table-card ${activeOrder?.is_prebilled ? 'prebilled-card' : ''} ${isDashFocused ? 'keyboard-selected-table' : ''}`}
                            style={{
                              background: isTapSource
                                ? 'var(--warning-light)'
                                : isDragTarget
                                  ? 'var(--accent-light)'
                                  : activeOrder?.is_prebilled
                                    ? '#fff1f2'
                                    : (isYellow ? '#f0fdfa' : '#ffffff'),
                              border: selectedOrderIds.includes(activeOrder?.id)
                                ? '1.5px dashed var(--danger)'
                                : isTapSource
                                  ? '1.5px dashed var(--warning)'
                                  : activeOrder?.is_prebilled
                                    ? '1.5px dashed #dc2626'
                                    : (isDragTarget || isYellow)
                                      ? '1.5px dashed var(--accent)'
                                      : (isAdminMoveMode ? '1.5px dashed #cbd5e1' : '1.5px dashed #94a3b8'),
                              borderRadius: 'var(--radius-md)',
                              padding: '12px',
                              textAlign: 'center',
                              cursor: isAdminMoveMode ? (isYellow ? 'grab' : (adminTapSourceTable ? 'pointer' : 'default')) : 'pointer',
                              position: 'relative',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              minHeight: '128px',
                              boxShadow: selectedOrderIds.includes(activeOrder?.id) || activeOrder?.is_prebilled
                                ? '0 0 0 2px rgba(220, 38, 38, 0.14)'
                                : 'none',
                              transition: 'border-color 0.15s ease, background-color 0.15s ease'
                            }}
                          >
                            {activeOrder && (isBatchCancelMode || selectedOrderIds.includes(activeOrder.id)) && (
                              <div
                                style={{
                                  position: 'absolute',
                                  top: '6px',
                                  right: '6px',
                                  zIndex: 10,
                                  background: 'rgba(255,255,255,0.95)',
                                  borderRadius: '4px',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  boxShadow: '0 1px 4px rgba(0,0,0,0.15)'
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSelectOrder(activeOrder.id, e);
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={selectedOrderIds.includes(activeOrder.id)}
                                  onChange={(e) => toggleSelectOrder(activeOrder.id, e)}
                                  onClick={(e) => e.stopPropagation()}
                                  style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: 'var(--danger)' }}
                                />
                              </div>
                            )}

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: '700', fontSize: '1.1rem', color: activeOrder?.is_prebilled ? '#991b1b' : 'var(--text-main)' }}>
                                {tName}
                              </span>
                              {activeOrder?.is_prebilled && (
                                <span style={{ fontSize: '0.6rem', fontWeight: 800, background: '#dc2626', color: '#fff', padding: '1px 5px', borderRadius: '4px', letterSpacing: '0.03em' }}>
                                  PRE-BILLED
                                </span>
                              )}
                              {isYellow && !activeOrder?.is_prebilled && activeOrder?.kds_status === 'ready' && (
                                <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#16a34a' }} title="Kitchen Ready" />
                              )}
                            </div>

                            {isYellow ? (
                              <div className="tabular-nums" style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '3px' }}>
                                <span style={{ fontWeight: '800', color: activeOrder?.is_prebilled ? '#b91c1c' : 'var(--accent)', fontSize: '1rem' }}>
                                  ₹{activeOrder.total_amount}
                                </span>
                                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: '600', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                                  #{activeOrder.token_number} · <Clock size={10} /> {getElapsedMinutes(activeOrder.created_at)}
                                </span>
                              </div>
                            ) : (
                              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '6px' }}>
                                Available
                              </div>
                            )}

                            {isYellow && (
                              <div
                                style={{
                                  display: 'grid',
                                  gridTemplateColumns: '1fr 1fr 1fr',
                                  gap: '5px',
                                  marginTop: '8px',
                                  borderTop: '1px solid var(--border)',
                                  paddingTop: '7px'
                                }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div
                                  onClick={() => setEyePreviewOrder(activeOrder)}
                                  style={{
                                    background: 'var(--bg-app)',
                                    color: 'var(--text-main)',
                                    borderRadius: '6px',
                                    padding: '5px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer'
                                  }}
                                  title="Preview items"
                                >
                                  <Eye size={16} />
                                </div>
                                <div
                                  onClick={() => printKOTForOrder(activeOrder)}
                                  style={{
                                    background: '#fef3c7',
                                    color: '#92400e',
                                    borderRadius: '6px',
                                    padding: '5px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer'
                                  }}
                                  title="Print KOT"
                                >
                                  <Printer size={16} />
                                </div>
                                <div
                                  onClick={() => {
                                    resetCheckoutExtras(true);
                                    setCustomerPhone(activeOrder.customer_phone || '');
                                    setCustomerName(activeOrder.customer_name || '');
                                    setOrderPax(activeOrder.pax ? String(activeOrder.pax) : '1');
                                    setDirectCheckoutOrder(activeOrder);
                                  }}
                                  style={{
                                    background: 'var(--primary-light)',
                                    color: 'var(--primary)',
                                    borderRadius: '6px',
                                    padding: '5px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer'
                                  }}
                                  title="Checkout Table"
                                >
                                  <CreditCard size={16} />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {/* PARCEL SECTION */}
            <div style={{ marginBottom: '32px' }}>
              <h3 style={{ borderBottom: '2px solid var(--border)', paddingBottom: '6px', marginBottom: '16px', color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.5px', fontSize: '1.1rem' }}>
                PARCEL
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '16px' }}>
                {/* + Box to add new parcel */}
                {(() => {
                  const newParcelDashIdx = dashboardCards.findIndex(c => c.kind === 'new_parcel');
                  const isNewParcelFocused = newParcelDashIdx !== -1 && focusedDashboardIdx === newParcelDashIdx;
                  return (
                    <div
                      data-dash-idx={newParcelDashIdx >= 0 ? newParcelDashIdx : undefined}
                      onClick={() => {
                        if (newParcelDashIdx >= 0) setFocusedDashboardIdx(newParcelDashIdx);
                        openNewParcelCard();
                      }}
                      className={`dashboard-table-card ${isNewParcelFocused ? 'keyboard-selected-table' : ''}`}
                      style={{
                        background: 'var(--bg-panel)',
                        border: '2px dashed var(--primary)',
                        borderRadius: 'var(--radius-md)',
                        padding: '16px',
                        textAlign: 'center',
                        cursor: 'pointer',
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        alignItems: 'center',
                        height: '125px',
                        transition: 'all 0.2s ease',
                        gap: '8px'
                      }}
                    >
                      <Plus size={32} style={{ color: 'var(--primary)' }} />
                      <div style={{ fontWeight: '700', fontSize: '0.95rem', color: 'var(--primary)' }}>
                        New Parcel
                      </div>
                    </div>
                  );
                })()}

                {/* Existing active parcels */}
                {ongoingOrders.filter(o => o.status === 'accepted' && o.table_number === 'Parcel').map(order => {
                  const parcelDashIdx = dashboardCards.findIndex(c => c.kind === 'parcel' && c.activeOrder?.id === order.id);
                  const isParcelFocused = parcelDashIdx !== -1 && focusedDashboardIdx === parcelDashIdx;
                  return (
                    <div
                      key={order.id}
                      data-dash-idx={parcelDashIdx >= 0 ? parcelDashIdx : undefined}
                      onClick={() => {
                        if (parcelDashIdx >= 0) setFocusedDashboardIdx(parcelDashIdx);
                        openExistingParcelCard(order);
                      }}
                      className={`dashboard-table-card ${isParcelFocused ? 'keyboard-selected-table' : ''}`}
                      style={{
                        background: '#f0fdfa',
                        border: selectedOrderIds.includes(order.id) ? '1.5px dashed var(--danger)' : '1.5px dashed var(--accent)',
                        borderRadius: 'var(--radius-md)',
                        padding: '12px',
                        textAlign: 'center',
                        cursor: 'pointer',
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        minHeight: '128px',
                        boxShadow: 'none',
                        transition: 'border-color 0.15s ease, background-color 0.15s ease'
                      }}
                    >
                      {(isBatchCancelMode || selectedOrderIds.includes(order.id)) && (
                        <div
                          style={{
                            position: 'absolute',
                            top: '6px',
                            right: '6px',
                            zIndex: 10,
                            background: 'rgba(255,255,255,0.95)',
                            borderRadius: '4px',
                            padding: '2px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 1px 4px rgba(0,0,0,0.15)'
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectOrder(order.id, e);
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={selectedOrderIds.includes(order.id)}
                            onChange={(e) => toggleSelectOrder(order.id, e)}
                            onClick={(e) => e.stopPropagation()}
                            style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: 'var(--danger)' }}
                          />
                        </div>
                      )}

                      <div className="tabular-nums" style={{ fontWeight: '700', fontSize: '1.05rem', color: 'var(--text-main)' }}>
                        Parcel #{order.token_number}
                      </div>

                      <div className="tabular-nums" style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '4px' }}>
                        <span style={{ fontWeight: '800', color: 'var(--accent)', fontSize: '1rem' }}>
                          ₹{order.total_amount}
                        </span>
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: '600', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                          <Clock size={10} /> {getElapsedMinutes(order.created_at)}
                        </span>
                      </div>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr 1fr 1fr',
                          gap: '5px',
                          marginTop: '8px',
                          borderTop: '1px solid var(--border)',
                          paddingTop: '7px'
                        }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div
                          onClick={() => setEyePreviewOrder(order)}
                          style={{
                            background: 'var(--bg-app)',
                            color: 'var(--text-main)',
                            borderRadius: '6px',
                            padding: '5px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer'
                          }}
                          title="Preview items"
                        >
                          <Eye size={16} />
                        </div>
                        <div
                          onClick={() => printKOTForOrder(order)}
                          style={{
                            background: '#fef3c7',
                            color: '#92400e',
                            borderRadius: '6px',
                            padding: '5px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer'
                          }}
                          title="Print KOT"
                        >
                          <Printer size={16} />
                        </div>
                        <div
                          onClick={() => {
                            resetCheckoutExtras(true);
                            if (defaultContainerCharge > 0) setContainerCharge(String(defaultContainerCharge));
                            setCustomerPhone(order.customer_phone || '');
                            setCustomerName(order.customer_name || '');
                            setDirectCheckoutOrder(order);
                          }}
                          style={{
                            background: 'var(--primary-light)',
                            color: 'var(--primary)',
                            borderRadius: '6px',
                            padding: '5px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer'
                          }}
                          title="Checkout Parcel"
                        >
                          <CreditCard size={16} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* -------------------- BILLING (POS) TARIFF (FULL-PAGE ORDERING WORKSPACE) -------------------- */}
        {activeTab === 'billing' && activeOrderTable !== null && (
          <div className="pos-fullpage-shell">
            <div className="pos-fullpage-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-dark btn-sm"
                  onClick={attemptExitOrderingWorkspace}
                >
                  <ArrowLeft size={14} /> Back to Tables
                </button>
                <h3 className="modal-title" style={{ margin: 0 }}>
                  {orderEntryMode === 'takeaway'
                    ? 'Takeaway Order · Instant Bill + KOT'
                    : activeOrderTable === 'Parcel'
                      ? `Ordering: Parcel ${activeParcelId === 'new' ? 'New' : (selectedOngoingOrder?.token_number ? '#' + selectedOngoingOrder.token_number : '')}`
                      : `Ordering: Table ${activeOrderTable}${tableSuffix} (${activeOrderSection})`}
                </h3>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={attemptExitOrderingWorkspace}
              >✕</button>
            </div>
            <div className="pos-fullpage-body">
              <div className="pos-grid" style={{ height: '100%', margin: 0 }}>
                  <div className="pos-menu-column">
                    {/* Search Menu Panel */}
                    <div className="search-bar-container">
                      <div className="search-input-wrapper">
                        <Search className="search-input-icon" size={16} />
                        <input
                          ref={posSearchInputRef}
                          type="text"
                          className="input-field search-input"
                          placeholder="Scan product Serial Number or type name..."
                          value={posSearch}
                          onChange={handlePOSBarcodeSearch}
                          onKeyDown={handlePOSInputKeyDown}
                          autoFocus
                        />
                      </div>
                      <DietFilterBar value={activeFoodTypeFilter} onChange={setActiveFoodTypeFilter} />
                    </div>

                    {/* Left Department Rail + Dish Tiles */}
                    <div className="pos-menu-split">
                      <div className="pos-dept-rail">
                        {['All', 'Best Sellers', ...departmentsList].map(dept => (
                          <button
                            key={dept}
                            type="button"
                            className={`pos-dept-rail-btn ${activeDepartmentFilter === dept ? 'active' : ''}`}
                            onClick={() => setActiveDepartmentFilter(dept)}
                          >
                            {dept}
                          </button>
                        ))}
                      </div>

                      <div className="products-scroll-grid">
                        {filterPosProducts(products, activeDepartmentFilter, activeFoodTypeFilter, posSearch).map((p, pIdx) => (
                          <PosProductCard
                            key={p.id}
                            product={p}
                            sectionName={activePricingSection}
                            cardIndex={pIdx}
                            isSelected={pIdx === selectedProductIndex}
                            isClicked={clickedFeedback?.id === p.id}
                            inCartQty={inCartQtyMap.get(p.id) || 0}
                            onAdd={() => handleDishCardSelect(p, 'pos')}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Pending Waiter Approval Tickets */}
                    {pendingOrders.length > 0 && (
                      <div style={{ background: 'var(--bg-panel)', padding: '16px', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)', marginTop: '20px' }}>
                        <h3 style={{ fontSize: '1rem', marginBottom: '10px', color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <AlertTriangle size={18} /> Waiter Order Requests Pending ({pendingOrders.length})
                        </h3>
                        <div style={{ display: 'flex', gap: '10px', overflowX: 'auto', paddingBottom: '6px' }}>
                          {pendingOrders.map(order => (
                            <div
                              key={order.id}
                              className="incoming-order-alert"
                              style={{
                                background: 'var(--bg-card)',
                                border: '1px solid var(--border)',
                                padding: '10px 14px',
                                borderRadius: 'var(--radius-md)',
                                cursor: 'pointer',
                                minWidth: '200px'
                              }}
                              onClick={() => setIncomingOrderModal(order)}
                            >
                              <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Table {order.table_number} ({order.section})</div>
                              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Waiter: {order.waiter_name}</div>
                              <div style={{ fontSize: '0.85rem', color: 'var(--accent)', fontWeight: 600, marginTop: '4px' }}>₹{order.total_amount}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right side cart billing editor */}
                  <div className="pos-cart-column">
                    <div className="cart-header" style={{ paddingBottom: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', margin: '0 0 4px 0' }}>
                        <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--accent)', fontWeight: '700' }}>
                          {orderEntryMode === 'takeaway'
                            ? 'Takeaway Counter'
                            : activeOrderTable === 'Parcel'
                              ? `Ordering: Parcel ${activeParcelId === 'new' ? 'New' : (selectedOngoingOrder?.token_number ? '#' + selectedOngoingOrder.token_number : '')}`
                              : `Ordering: Table ${activeOrderTable}${tableSuffix} (${activeOrderSection})`}
                        </h3>
                        {selectedOngoingOrder?.token_number && activeOrderTable !== 'Parcel' && orderEntryMode !== 'takeaway' && (
                          <span style={{ background: 'var(--accent-light)', color: 'var(--accent)', fontWeight: '800', fontSize: '0.85rem', padding: '2px 10px', borderRadius: '20px', border: '1px solid var(--accent)', letterSpacing: '0.03em' }}>
                            Token #{selectedOngoingOrder.token_number}
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                        {orderEntryMode !== 'takeaway' && activeOrderTable !== 'Parcel' && (
                          <div style={{ flex: 1 }}>
                            <label className="form-label" style={{ fontSize: '0.75rem' }}>Suffix</label>
                            <select
                              className="input-field"
                              value={tableSuffix}
                              onChange={e => setTableSuffix(e.target.value)}
                              style={{ padding: '6px 10px', fontSize: '0.9rem' }}
                            >
                              <option value="">None</option>
                              <option value="A">A</option>
                              <option value="B">B</option>
                              <option value="C">C</option>
                              <option value="D">D</option>
                            </select>
                          </div>
                        )}
                        <div style={{ flex: 2 }}>
                          <label className="form-label" style={{ fontSize: '0.75rem' }}>Attending Waiter</label>
                          <select
                            className="input-field"
                            value={selectedWaiterId}
                            onChange={e => setSelectedWaiterId(e.target.value)}
                            style={{ padding: '6px 10px', fontSize: '0.9rem' }}
                          >
                            <option value="">Self Service</option>
                            {waiterList.map(w => (
                              <option key={w.id} value={w.id}>{w.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div style={{ marginTop: '8px' }}>
                        <CustomerLookupFields
                          compact
                          customers={customers}
                          customerPhone={customerPhone}
                          setCustomerPhone={setCustomerPhone}
                          customerName={customerName}
                          setCustomerName={setCustomerName}
                        />
                      </div>
                    </div>

                    {/* Cart items listing */}
                    <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0, overflow: 'hidden' }}>
                      <div className="cart-scroll-items">
                        {posCart.length === 0 ? (
                          <div style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '40px' }}>
                            Cart is empty. Click menu products or enter serial keys.
                          </div>
                        ) : (
                          posCart.map((item, index) => (
                            <PosCartItemRow
                              key={index}
                              item={item}
                              index={index}
                              sectionName={activePricingSection}
                              onAdjustQty={adjustPOSQty}
                              onSwitchVariant={(idx, nextVariant) =>
                                setPosCart(prev => switchPosCartVariant(prev, idx, nextVariant, activePricingSection))
                              }
                            />
                          ))
                        )}
                      </div>

                      <div className="cart-footer">
                        <div className="cart-totals-row">
                          <span>Grand Total:</span>
                          <span className="cart-total-value">₹{cartTotal}</span>
                        </div>

                        {orderEntryMode === 'takeaway' ? (
                          <div className="cart-action-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={handleTakeawayCheckoutAction}
                              disabled={posCart.length === 0}
                              style={{ gridColumn: 'span 2', padding: '10px 14px', fontWeight: 700 }}
                            >
                              <Printer size={15} /> Settle &amp; Print (Bill + KOT)
                            </button>
                            <button
                              type="button"
                              className="btn btn-kot btn-sm"
                              onClick={triggerKOTPrint}
                              disabled={posCart.length === 0}
                            >
                              Draft KOT Only
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                clearPOSCart();
                                setActiveOrderTable(null);
                                setSelectedOngoingOrder(null);
                              }}
                            >
                              Discard
                            </button>
                          </div>
                        ) : (
                        <div className="cart-action-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <button className="btn btn-secondary btn-sm" onClick={() => saveOrderToTableAction(false)} disabled={posCart.length === 0 && !selectedOngoingOrder}>
                            Add Table
                          </button>
                          <button className="btn btn-kot btn-sm" onClick={() => saveOrderToTableAction(true)} disabled={posCart.length === 0 && !selectedOngoingOrder}>
                            Add &amp; Print KOT
                          </button>

                          {activeOrderTable === 'Parcel' ? (
                            <>
                              {selectedOngoingOrder && (
                                <button
                                  className="btn btn-sm"
                                  onClick={triggerKOTPrint}
                                  style={{ color: '#92400e', background: '#fef3c7', border: '1px solid #fcd34d', fontWeight: '600', padding: '8px 12px' }}
                                >
                                  KOT Reprint
                                </button>
                              )}
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={handleParcelCheckoutAction}
                                disabled={posCart.length === 0}
                                style={{ background: 'var(--accent)', border: 'none', padding: '8px 12px', gridColumn: selectedOngoingOrder ? '' : 'span 2' }}
                              >
                                Bill Out
                              </button>
                              {selectedOngoingOrder && (
                                <button
                                  className="btn btn-sm"
                                  onClick={cancelOngoingOrder}
                                  style={{ background: 'var(--danger-light)', color: 'var(--danger)', border: '1px solid var(--danger-light)', padding: '8px 12px', gridColumn: 'span 2' }}
                                >
                                  Cancel Order
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={handlePreBillAction}
                                disabled={posCart.length === 0 && !selectedOngoingOrder}
                                style={{ color: '#b91c1c', background: '#fff1f2', border: '1px solid #fca5a5', fontWeight: '700', padding: '8px 12px' }}
                                title="Print Proforma Pre-Bill estimate & turn table red until settled"
                              >
                                <Printer size={14} /> Pre-Bill
                              </button>
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={handleTableCheckoutAction}
                                disabled={posCart.length === 0 && !selectedOngoingOrder}
                                style={{ background: 'var(--accent)', border: 'none', padding: '8px 12px' }}
                              >
                                Bill Out
                              </button>
                              {selectedOngoingOrder && (
                                <button
                                  className="btn btn-sm"
                                  onClick={triggerKOTPrint}
                                  style={{ color: '#92400e', background: '#fef3c7', border: '1px solid #fcd34d', fontWeight: '600', padding: '8px 12px' }}
                                >
                                  KOT Reprint
                                </button>
                              )}
                              {selectedOngoingOrder && (
                                <button
                                  className="btn btn-sm"
                                  onClick={cancelOngoingOrder}
                                  style={{ background: 'var(--danger-light)', color: 'var(--danger)', border: '1px solid var(--danger-light)', padding: '8px 12px' }}
                                >
                                  Cancel Order
                                </button>
                              )}
                            </>
                          )}
                        </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
        )}

        {/* -------------------- ONGOING TABLES DASHBOARD (COMPLETED ORDERS) -------------------- */}
        {activeTab === 'ongoing' && (() => {
          const completedOrdersList = [...ongoingOrders.filter(o => o.status === 'completed')]
            .sort((a, b) => Number(b.token_number) - Number(a.token_number));
          const selectedInCompleted = completedOrdersList.filter(o => selectedOrderIds.includes(o.id));
          const allCompletedSelected = completedOrdersList.length > 0 && completedOrdersList.every(o => selectedOrderIds.includes(o.id));

          return (
            <div>
              {/* Completed Orders Action Bar */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'var(--bg-panel)',
                padding: '10px 16px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)',
                marginBottom: '18px',
                boxShadow: 'var(--shadow-sm)'
              }}>
                <span className="tabular-nums" style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                  Today&apos;s Settled Bills: <strong style={{ color: 'var(--text-main)' }}>{completedOrdersList.length}</strong>
                </span>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  {selectedInCompleted.length > 0 && (
                    <>
                      <span className="badge badge-red tabular-nums">
                        {selectedInCompleted.length} Selected
                      </span>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => promptBulkCancelForList(completedOrdersList)}
                      >
                        <Trash2 size={14} /> Cancel Selected ({selectedInCompleted.length})
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={clearOrderSelection}
                      >
                        Clear
                      </button>
                    </>
                  )}
                  <button className="btn btn-secondary btn-sm" onClick={fetchOngoingOrders}>
                    <RefreshCw size={14} /> Refresh
                  </button>
                </div>
              </div>

              {completedOrdersList.length === 0 ? (
                <div style={{ background: 'var(--bg-panel)', padding: '40px', borderRadius: 'var(--radius-lg)', textAlign: 'center', border: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                  No completed orders logged yet today.
                </div>
              ) : (
                <div className="table-container">
                  <table className="app-table">
                    <thead>
                      <tr>
                        <th style={{ width: '40px', textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={allCompletedSelected}
                            onChange={() => selectAllInList(completedOrdersList)}
                            style={{ cursor: 'pointer', width: '16px', height: '16px', accentColor: 'var(--danger)' }}
                            title={allCompletedSelected ? "Deselect All" : "Select All"}
                          />
                        </th>
                        <th>Token #</th>
                        <th>Order Type</th>
                        <th>Section</th>
                        <th>Total Amt</th>
                        <th>Payment</th>
                        <th>Waiter</th>
                        <th>Time Completed</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {completedOrdersList.map(order => {
                        const completedTime = order.completed_time
                          ? order.completed_time
                          : order.created_at
                            ? new Date(order.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
                            : '';
                        const isParcel = order.table_number === 'Parcel';
                        const isSelected = selectedOrderIds.includes(order.id);

                        return (
                          <tr key={order.id} style={isSelected ? { background: 'var(--danger-light, rgba(190, 18, 60, 0.06))' } : {}}>
                            <td style={{ textAlign: 'center' }}>
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => toggleSelectOrder(order.id, e)}
                                style={{ cursor: 'pointer', width: '16px', height: '16px', accentColor: 'var(--danger)' }}
                              />
                            </td>
                            <td style={{ fontWeight: '700' }}>#{order.token_number}</td>
                            <td>
                              <span className={`badge ${isParcel ? 'badge-warning' : 'badge-success'}`}>
                                {isParcel ? 'Parcel' : 'Table ' + order.table_number}
                              </span>
                            </td>
                            <td>{order.section}</td>
                            <td style={{ fontWeight: '700', color: 'var(--accent)' }}>₹{order.total_amount}</td>
                            <td>{order.payment_method}</td>
                            <td>{order.waiter_name}</td>
                            <td>{completedTime}</td>
                            <td style={{ textAlign: 'right', display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                              <button
                                className="btn btn-secondary btn-xs"
                                onClick={() => setEyePreviewOrder(order)}
                                style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px' }}
                                title="View Items"
                              >
                                <Eye size={12} /> View
                              </button>
                              <button
                                className="btn btn-primary btn-xs"
                                onClick={() => triggerReceiptPrint(order, order.order_items || [], { isReprint: true })}
                                style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px' }}
                              >
                                <Printer size={12} /> Bill
                              </button>
                              <button
                                className="btn btn-secondary btn-xs"
                                onClick={() => triggerKOTReprint(order)}
                                style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px' }}
                              >
                                <Printer size={12} /> KOT
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}

        {/* -------------------- PARCEL ORDERS TAB -------------------- */}
        {activeTab === 'parcel' && activeParcelId === null && (() => {
          const activeParcelsList = ongoingOrders.filter(o => o.status === 'accepted' && o.table_number === 'Parcel');
          const selectedInActiveParcels = activeParcelsList.filter(o => selectedOrderIds.includes(o.id));
          const allActiveParcelsSelected = activeParcelsList.length > 0 && activeParcelsList.every(o => selectedOrderIds.includes(o.id));

          const completedParcelsList = ongoingOrders.filter(o => o.status === 'completed' && o.table_number === 'Parcel');
          const selectedInCompletedParcels = completedParcelsList.filter(o => selectedOrderIds.includes(o.id));
          const allCompletedParcelsSelected = completedParcelsList.length > 0 && completedParcelsList.every(o => selectedOrderIds.includes(o.id));

          return (
            <div style={{ padding: '16px 20px' }}>
              {/* Parcel Actions Toolbar */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'var(--bg-panel)',
                padding: '10px 16px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)',
                marginBottom: '18px',
                boxShadow: 'var(--shadow-sm)',
                flexWrap: 'wrap',
                gap: '10px',
              }}>
                <div className="segmented-group">
                  <button
                    type="button"
                    className={`segmented-btn tabular-nums ${parcelActiveTab === 'active' ? 'active' : ''}`}
                    onClick={() => setParcelActiveTab('active')}
                  >
                    Active Parcels ({activeParcelsList.length})
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn tabular-nums ${parcelActiveTab === 'completed' ? 'active' : ''}`}
                    onClick={() => setParcelActiveTab('completed')}
                  >
                    Completed Parcels ({completedParcelsList.length})
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  {parcelActiveTab === 'active' && activeParcelsList.length > 0 && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => selectAllInList(activeParcelsList)}
                    >
                      {allActiveParcelsSelected ? 'Deselect All' : `Select All (${activeParcelsList.length})`}
                    </button>
                  )}

                  {parcelActiveTab === 'active' && selectedInActiveParcels.length > 0 && (
                    <>
                      <span className="badge badge-red tabular-nums">
                        {selectedInActiveParcels.length} Selected
                      </span>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => promptBulkCancelForList(activeParcelsList)}
                      >
                        <Trash2 size={14} /> Cancel Selected ({selectedInActiveParcels.length})
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={clearOrderSelection}
                      >
                        Clear
                      </button>
                    </>
                  )}

                  {parcelActiveTab === 'active' && (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setPosCart([]);
                        setTableSuffix('');
                        setSelectedTable('Parcel');
                        setSelectedSection('Parcel');
                        setActiveOrderTable('Parcel');
                        setActiveOrderSection('Parcel');
                        setActiveParcelId('new');
                        setSelectedOngoingOrder(null);
                        setOriginalOrderItems([]);
                        setPosSearch('');
                      }}
                    >
                      <Plus size={15} /> New Parcel
                    </button>
                  )}
                </div>
              </div>

              {parcelActiveTab === 'active' ? (
                <div>
                  {activeParcelsList.length === 0 ? (
                    <div style={{ background: 'var(--bg-panel)', padding: '40px', borderRadius: 'var(--radius-lg)', textAlign: 'center', border: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                      No active parcels right now. Click "+ New Parcel" to start one.
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '16px' }}>
                      {activeParcelsList.map(order => {
                        const isSelected = selectedOrderIds.includes(order.id);
                        return (
                          <div
                            key={order.id}
                            className="dashboard-table-card"
                            onClick={() => {
                              setSelectedOngoingOrder(order);
                              setOriginalOrderItems(order.order_items || []);
                              const mapped = (order.order_items || []).map(item => {
                                const prod = products.find(p => p.id === item.product_id) || {
                                  id: item.product_id,
                                  name: item.product_name,
                                  rate_full: item.rate,
                                  rate_half: null,
                                  print_kot: true
                                };
                                return {
                                  product: prod,
                                  variant: item.variant,
                                  quantity: item.quantity,
                                  rate: item.rate,
                                  subtotal: item.subtotal
                                };
                              });
                              setPosCart(mapped);
                              setTableSuffix('');
                              setSelectedTable('Parcel');
                              setSelectedSection('Parcel');
                              setActiveOrderTable('Parcel');
                              setActiveOrderSection('Parcel');
                              setActiveParcelId(order.id);
                              setPosSearch('');
                            }}
                            style={{
                              background: '#ffffff',
                              border: isSelected ? '2px solid var(--danger)' : '1px solid var(--border)',
                              borderLeft: isSelected ? undefined : '4px solid var(--accent)',
                              borderRadius: 'var(--radius-md)',
                              padding: '12px',
                              textAlign: 'center',
                              cursor: 'pointer',
                              position: 'relative',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              minHeight: '124px',
                              boxShadow: isSelected ? '0 0 0 3px rgba(220, 38, 38, 0.16)' : 'var(--shadow-sm)',
                              transition: 'border-color 0.15s ease'
                            }}
                          >
                            <div
                              style={{
                                position: 'absolute',
                                top: '6px',
                                right: '6px',
                                zIndex: 10,
                                background: 'rgba(255,255,255,0.95)',
                                borderRadius: '4px',
                                padding: '2px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxShadow: '0 1px 4px rgba(0,0,0,0.15)'
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelectOrder(order.id, e);
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => toggleSelectOrder(order.id, e)}
                                onClick={(e) => e.stopPropagation()}
                                style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: 'var(--danger)' }}
                              />
                            </div>

                            <div className="tabular-nums" style={{ fontWeight: '700', fontSize: '1.05rem', color: 'var(--text-main)' }}>
                              Parcel #{order.token_number}
                            </div>

                            <div className="tabular-nums" style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '4px' }}>
                              <span style={{ fontWeight: '800', color: 'var(--accent)', fontSize: '1rem' }}>
                                ₹{order.total_amount}
                              </span>
                              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: '600', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                                <Clock size={10} /> {getElapsedMinutes(order.created_at)}
                              </span>
                            </div>

                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'center',
                                gap: '16px',
                                borderTop: '1px solid rgba(0,0,0,0.06)',
                                paddingTop: '6px',
                                marginTop: '6px'
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Eye
                                size={16}
                                style={{ color: '#4b5563', cursor: 'pointer' }}
                                title="Preview items"
                                onClick={() => setEyePreviewOrder(order)}
                              />
                              <Printer
                                size={16}
                                style={{ color: '#d97706', cursor: 'pointer' }}
                                title="Print KOT"
                                onClick={() => printKOTForOrder(order)}
                              />
                              <Printer
                                size={16}
                                style={{ color: 'var(--accent)', cursor: 'pointer' }}
                                title="Checkout Parcel"
                                onClick={() => setDirectCheckoutOrder(order)}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  {selectedInCompletedParcels.length > 0 && (
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '16px' }}>
                      <span style={{ fontSize: '0.85rem', fontWeight: '700', color: 'var(--danger)', background: 'var(--danger-light)', padding: '4px 10px', borderRadius: '12px' }}>
                        {selectedInCompletedParcels.length} Selected
                      </span>
                      <button
                        className="btn btn-sm"
                        onClick={() => promptBulkCancelForList(completedParcelsList)}
                        style={{ background: 'var(--danger)', color: '#fff', border: 'none', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px' }}
                      >
                        <Trash2 size={14} /> Cancel Selected ({selectedInCompletedParcels.length})
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={clearOrderSelection}
                        style={{ fontSize: '0.8rem' }}
                      >
                        Clear
                      </button>
                    </div>
                  )}

                  {completedParcelsList.length === 0 ? (
                    <div style={{ background: 'var(--bg-panel)', padding: '40px', borderRadius: 'var(--radius-lg)', textAlign: 'center', border: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                      No completed parcels logged today.
                    </div>
                  ) : (
                    <div className="table-container">
                      <table className="app-table">
                        <thead>
                          <tr>
                            <th style={{ width: '40px', textAlign: 'center' }}>
                              <input
                                type="checkbox"
                                checked={allCompletedParcelsSelected}
                                onChange={() => selectAllInList(completedParcelsList)}
                                style={{ cursor: 'pointer', width: '16px', height: '16px', accentColor: 'var(--danger)' }}
                                title={allCompletedParcelsSelected ? "Deselect All" : "Select All"}
                              />
                            </th>
                            <th>Parcel #</th>
                            <th>Total Amt</th>
                            <th>Payment</th>
                            <th>Waiter</th>
                            <th>Time Completed</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {completedParcelsList.map(order => {
                            const completedTime = order.created_at
                              ? new Date(order.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
                              : '';
                            const isSelected = selectedOrderIds.includes(order.id);

                            return (
                              <tr key={order.id} style={isSelected ? { background: 'var(--danger-light, rgba(190, 18, 60, 0.06))' } : {}}>
                                <td style={{ textAlign: 'center' }}>
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(e) => toggleSelectOrder(order.id, e)}
                                    style={{ cursor: 'pointer', width: '16px', height: '16px', accentColor: 'var(--danger)' }}
                                  />
                                </td>
                                <td style={{ fontWeight: '700' }}>Parcel #{order.token_number}</td>
                                <td style={{ fontWeight: '700', color: 'var(--accent)' }}>₹{order.total_amount}</td>
                                <td>{order.payment_method}</td>
                                <td>{order.waiter_name}</td>
                                <td>{completedTime}</td>
                                <td style={{ textAlign: 'right', display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                                  <button
                                    className="btn btn-secondary btn-xs"
                                    onClick={() => setEyePreviewOrder(order)}
                                    style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px' }}
                                    title="View Items"
                                  >
                                    <Eye size={12} /> View
                                  </button>
                                  <button
                                    className="btn btn-primary btn-xs"
                                    onClick={() => triggerReceiptPrint(order, order.order_items || [], { isReprint: true })}
                                    style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px' }}
                                  >
                                    <Printer size={12} /> Bill
                                  </button>
                                  <button
                                    className="btn btn-secondary btn-xs"
                                    onClick={() => triggerKOTReprint(order)}
                                    style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px' }}
                                  >
                                    <Printer size={12} /> KOT
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* -------------------- PARCEL ORDERING WORKSPACE (FULL PAGE) -------------------- */}
        {activeTab === 'parcel' && activeParcelId !== null && (
          <div className="pos-fullpage-shell">
            <div className="pos-fullpage-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-dark btn-sm"
                  onClick={attemptExitOrderingWorkspace}
                >
                  <ArrowLeft size={14} /> Back to Parcels
                </button>
                <h3 className="modal-title" style={{ margin: 0 }}>
                  Ordering: Parcel #{selectedOngoingOrder ? selectedOngoingOrder.token_number : 'New'}
                </h3>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={attemptExitOrderingWorkspace}
              >✕</button>
            </div>
            <div className="pos-fullpage-body">
              <div className="pos-grid" style={{ height: '100%', margin: 0 }}>
            <div className="pos-menu-column">
              {/* Search Menu Panel */}
              <div className="search-bar-container">
                <div className="search-input-wrapper">
                  <Search className="search-input-icon" size={16} />
                  <input
                    ref={posSearchInputRef}
                    type="text"
                    className="input-field search-input"
                    placeholder="Scan product Serial Number or type name..."
                    value={posSearch}
                    onChange={handlePOSBarcodeSearch}
                    onKeyDown={handlePOSInputKeyDown}
                    autoFocus
                  />
                </div>
                <DietFilterBar value={activeFoodTypeFilter} onChange={setActiveFoodTypeFilter} />
              </div>

              {/* Left Department Rail + Dish Tiles */}
              <div className="pos-menu-split">
                <div className="pos-dept-rail">
                  {['All', 'Best Sellers', ...departmentsList].map(dept => (
                    <button
                      key={dept}
                      type="button"
                      className={`pos-dept-rail-btn ${activeDepartmentFilter === dept ? 'active' : ''}`}
                      onClick={() => setActiveDepartmentFilter(dept)}
                    >
                      {dept}
                    </button>
                  ))}
                </div>

                <div className="products-scroll-grid">
                  {filterPosProducts(products, activeDepartmentFilter, activeFoodTypeFilter, posSearch).map((p, pIdx) => (
                    <PosProductCard
                      key={p.id}
                      product={p}
                      sectionName="Parcel"
                      cardIndex={pIdx}
                      isSelected={pIdx === selectedProductIndex}
                      isClicked={clickedFeedback?.id === p.id}
                      inCartQty={inCartQtyMap.get(p.id) || 0}
                      onAdd={() => handleDishCardSelect(p, 'pos')}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Right side cart billing editor */}
            <div className="pos-cart-column">
              <div className="cart-header">
                <h3 style={{ margin: '0 0 10px 0', fontSize: '1.15rem', color: 'var(--accent)', fontWeight: '700' }}>
                  Ordering: Parcel #{selectedOngoingOrder ? selectedOngoingOrder.token_number : 'New'}
                </h3>

                <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div>
                    <label className="form-label" style={{ fontSize: '0.75rem' }}>Attending Waiter</label>
                    <select
                      className="input-field"
                      value={selectedWaiterId}
                      onChange={e => setSelectedWaiterId(e.target.value)}
                      style={{ padding: '6px 10px', fontSize: '0.9rem' }}
                    >
                      <option value="">Self Service</option>
                      {waiterList.map(w => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  </div>
                  <CustomerLookupFields
                    compact
                    customers={customers}
                    customerPhone={customerPhone}
                    setCustomerPhone={setCustomerPhone}
                    customerName={customerName}
                    setCustomerName={setCustomerName}
                  />
                </div>
              </div>

              {/* Cart items listing */}
              <div className="pos-cart-column" style={{ border: 'none', borderRadius: 0, flexGrow: 1 }}>
                <div className="cart-scroll-items">
                  {posCart.length === 0 ? (
                    <div style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '40px' }}>
                      Cart is empty. Click menu products or enter serial keys.
                    </div>
                  ) : (
                    posCart.map((item, index) => (
                      <PosCartItemRow
                        key={index}
                        item={item}
                        index={index}
                        sectionName="Parcel"
                        onAdjustQty={adjustPOSQty}
                        onSwitchVariant={(idx, nextVariant) =>
                          setPosCart(prev => switchPosCartVariant(prev, idx, nextVariant, 'Parcel'))
                        }
                      />
                    ))
                  )}
                </div>

                <div className="cart-footer">
                  <div className="cart-totals-row">
                    <span>Grand Total:</span>
                    <span className="cart-total-value">₹{cartTotal}</span>
                  </div>

                  <div className="cart-action-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <button className="btn btn-secondary" onClick={() => saveOrderToTableAction(false)} disabled={posCart.length === 0 && !selectedOngoingOrder}>
                      Add Parcel
                    </button>
                    <button className="btn btn-kot" onClick={() => saveOrderToTableAction(true)} disabled={posCart.length === 0 && !selectedOngoingOrder}>
                      Add &amp; Print KOT
                    </button>
                    {selectedOngoingOrder && (
                      <button
                        className="btn"
                        onClick={triggerKOTPrint}
                        style={{ color: '#92400e', background: '#fef3c7', border: '1px solid #fcd34d', fontWeight: '600', padding: '8px 12px' }}
                      >
                        KOT Reprint
                      </button>
                    )}
                    <button className="btn btn-primary" onClick={handleParcelCheckoutAction} disabled={posCart.length === 0} style={{ gridColumn: selectedOngoingOrder ? '' : 'span 2' }}>
                      Bill (Checkout)
                    </button>
                    <button className="btn btn-dark btn-sm" onClick={attemptExitOrderingWorkspace} style={{ gridColumn: 'span 2' }}>
                      <ArrowLeft size={14} /> Back to Parcels
                    </button>
                  </div>
                </div>
              </div>
            </div>
              </div>
            </div>
          </div>
        )}

        {/* -------------------- GROCERY INVENTORY -------------------- */}
        {activeTab === 'grocery' && (
          <div>
            {/* Inventory Mode & View Switcher Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px', background: 'var(--bg-panel)', padding: '12px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>Inventory Mode:</span>
                <div className="segmented-group">
                  <button
                    type="button"
                    className={`segmented-btn ${inventoryMode === 'manual' ? 'active' : ''}`}
                    onClick={async () => {
                      setInventoryMode('manual');
                      setGrocerySubTab('stock');
                      await supabase.from('settings').update({ inventory_mode: 'manual' }).eq('id', 1);
                      triggerNetworkAlert('success', 'Grocery Inventory switched to Manual mode (+Add / -Deduct).');
                    }}
                  >
                    Manual Mode
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${inventoryMode === 'automatic' ? 'active' : ''}`}
                    onClick={async () => {
                      setInventoryMode('automatic');
                      await supabase.from('settings').update({ inventory_mode: 'automatic' }).eq('id', 1);
                      triggerNetworkAlert('success', 'Grocery Inventory set to Automatic Per-Dish Deduction.');
                    }}
                  >
                    Automatic (Per Dish / Portion)
                  </button>
                </div>
              </div>

              <div className="segmented-group">
                <button
                  type="button"
                  className={`segmented-btn ${grocerySubTab === 'stock' ? 'active' : ''}`}
                  onClick={() => setGrocerySubTab('stock')}
                >
                  Stock Levels ({groceryItems.length})
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${grocerySubTab === 'recipes' ? 'active' : ''}`}
                  onClick={() => setGrocerySubTab('recipes')}
                >
                  Dish Deduction Recipes ({dishRecipes.length})
                </button>
              </div>
            </div>

            {grocerySubTab === 'recipes' ? (
              <DishRecipeMapper
                products={products}
                groceryItems={groceryItems}
                dishRecipes={dishRecipes}
                onSaveRecipe={handleSaveDishRecipe}
                onDeleteRecipe={handleDeleteDishRecipe}
              />
            ) : (
            <>
            {/* Control Header Row */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '15px' }}>
              {/* Category Pills on Left */}
              <div className="filters-row" style={{ overflowX: 'auto', display: 'flex', gap: '8px', margin: 0 }}>
                <button
                  className={`filter-pill-btn ${selectedGroceryGroupTab === 'All' ? 'active' : ''}`}
                  onClick={() => setSelectedGroceryGroupTab('All')}
                >
                  All Stocks
                </button>
                {groceryGroups.map(group => (
                  <button
                    key={group}
                    className={`filter-pill-btn ${selectedGroceryGroupTab === group ? 'active' : ''}`}
                    onClick={() => setSelectedGroceryGroupTab(group)}
                  >
                    {group}
                  </button>
                ))}
              </div>

              {/* Action Buttons on Right */}
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                {/* PDF Low Stock Export Panel */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: 'var(--bg-panel)', padding: '6px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: '600', color: 'var(--text-muted)' }}>Low Stock Export:</span>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.85rem', cursor: 'pointer', color: 'var(--text-main)', margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={pdfFilterRed}
                      onChange={e => setPdfFilterRed(e.target.checked)}
                      style={{ cursor: 'pointer' }}
                    />
                    Critical (Red)
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.85rem', cursor: 'pointer', color: 'var(--text-main)', margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={pdfFilterYellow}
                      onChange={e => setPdfFilterYellow(e.target.checked)}
                      style={{ cursor: 'pointer' }}
                    />
                    Low (Yellow)
                  </label>
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '6px 10px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}
                    onClick={downloadLowStockPDF}
                  >
                    <Download size={14} /> Download PDF
                  </button>
                </div>

                <button
                  className="btn btn-primary"
                  onClick={() => {
                    setEditingGrocery(null);
                    setGroceryForm({ item_name: '', unit: 'kg', current_stock: '', threshold_red: '', threshold_yellow: '', grocery_group: 'Grocery' });
                    setShowGroceryModal(true);
                  }}
                >
                  + Add Grocery Item
                </button>
              </div>
            </div>

            {/* Raw Materials Inventory Table List */}
            <div className="table-container">
              <table className="app-table">
                <thead>
                  <tr>
                    <th>Material</th>
                    <th>Stock Level</th>
                    <th>Alert Thresholds</th>
                    <th>Add / Deduct Stock</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGrocery.map(item => {
                    const col = getStatusColor(item);
                    const rowStyle = col === 'red'
                      ? { backgroundColor: 'rgba(239, 68, 68, 0.12)' }
                      : col === 'yellow'
                        ? { backgroundColor: 'rgba(245, 158, 11, 0.12)' }
                        : {};
                    return (
                      <tr key={item.id} style={rowStyle}>
                        <td style={{ fontWeight: 600 }}>
                          {item.item_name}
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: 400 }}>
                            {item.grocery_group || 'Grocery'}
                          </span>
                        </td>
                        <td style={{ fontWeight: 600 }}>
                          {item.current_stock} {item.unit}
                          {addedStockInputs[item.id] && (
                            <span style={{
                              color: Number(addedStockInputs[item.id]) >= 0 ? 'var(--primary)' : 'var(--danger)',
                              fontWeight: 'bold',
                              marginLeft: '6px'
                            }}>
                              (±{Math.abs(Number(addedStockInputs[item.id]) || 0)} {item.unit})
                            </span>
                          )}
                        </td>
                        <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          Red: {item.threshold_red} | Yellow: {item.threshold_yellow}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="Qty"
                              className="input-field"
                              style={{ width: '80px', padding: '6px 10px', fontSize: '0.85rem', margin: 0 }}
                              value={addedStockInputs[item.id] || ''}
                              onChange={e => setAddedStockInputs({ ...addedStockInputs, [item.id]: e.target.value })}
                            />
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                              onClick={() => handleAddNewStock(item, 'add')}
                            >
                              + Add
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '6px 10px', fontSize: '0.8rem', color: 'var(--danger)', borderColor: '#fecaca', background: '#fff1f2' }}
                              onClick={() => handleAddNewStock(item, 'deduct')}
                            >
                              - Deduct
                            </button>
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            style={{ marginRight: '6px' }}
                            onClick={() => {
                              setEditingGrocery(item);
                              setGroceryForm({
                                item_name: item.item_name,
                                unit: item.unit,
                                current_stock: item.current_stock,
                                threshold_red: item.threshold_red,
                                threshold_yellow: item.threshold_yellow,
                                grocery_group: item.grocery_group || 'Grocery'
                              });
                              setShowGroceryModal(true);
                            }}
                          >
                            Edit
                          </button>
                          <button className="btn btn-danger btn-sm" onClick={() => deleteGrocery(item.id)}>
                            <Trash2 size={12} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
            )}
          </div>
        )}

        {/* -------------------- EXPENSES LOG -------------------- */}
        {activeTab === 'expenses' && (
          <div>
            {/* Financial Daily Summary Grid */}
            <div className="analytics-grid">
              <div className="analytic-card">
                <span className="analytic-label">Today's Total Sales</span>
                <span className="analytic-value" style={{ color: 'var(--accent)' }}>₹{totalRevenue}</span>
                <div className="analytic-subvalue-row">
                  <span>Cash: <strong className="analytic-subvalue cash">₹{revenueCash}</strong></span>
                  <span>Online: <strong className="analytic-subvalue online">₹{revenueOnline}</strong></span>
                </div>
              </div>

              <div className="analytic-card">
                <span className="analytic-label">Today's Raw Expenses</span>
                <span className="analytic-value" style={{ color: 'var(--danger)' }}>₹{totalExpense}</span>
                <div className="analytic-subvalue-row">
                  <span>Cash: <strong>₹{expenseCash}</strong></span>
                  <span>Online: <strong>₹{expenseOnline}</strong></span>
                </div>
              </div>

              <div className="analytic-card">
                <span className="analytic-label">Today's Remaining Net Profit</span>
                <span className="analytic-value" style={{ color: dailyProfit >= 0 ? 'var(--accent)' : 'var(--danger)' }}>
                  ₹{dailyProfit}
                </span>
                <div className="analytic-subvalue-row">
                  <span>Cash Net: <strong>₹{cashProfit}</strong></span>
                  <span>Online Net: <strong>₹{onlineProfit}</strong></span>
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.8fr', gap: '30px' }}>
              {/* Add Expense Form */}
              <div style={{ background: 'var(--bg-panel)', padding: '24px', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)' }}>
                <h3>Record Expense</h3>
                <form onSubmit={saveExpense} style={{ marginTop: '20px' }}>
                  <div className="form-group">
                    <label className="form-label">Expense Description</label>
                    <input
                      type="text"
                      className="input-field"
                      value={expenseForm.expense_name}
                      onChange={e => setExpenseForm({ ...expenseForm, expense_name: e.target.value })}
                      required
                      placeholder="e.g. Milk packet purchase"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Amount (₹)</label>
                    <input
                      type="number"
                      className="input-field"
                      value={expenseForm.amount}
                      onChange={e => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                      required
                      placeholder="e.g. 150"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Category</label>
                    <select
                      className="input-field"
                      value={expenseForm.category || 'Raw Material'}
                      onChange={e => setExpenseForm({ ...expenseForm, category: e.target.value })}
                    >
                      {expenseCategories.map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Paid Via</label>
                    <select
                      className="input-field"
                      value={expenseForm.payment_type}
                      onChange={e => setExpenseForm({ ...expenseForm, payment_type: e.target.value })}
                    >
                      <option value="Cash">Cash (Physical Drawer)</option>
                      <option value="UPI">UPI / QR Scan</option>
                      <option value="Card">Card / Bank</option>
                      <option value="Online">Online (General)</option>
                    </select>
                  </div>
                  <button type="submit" className="btn btn-danger btn-full">
                    Record Transaction
                  </button>
                </form>
              </div>

              {/* Today's Expense Log table list */}
              <div>
                <h3 style={{ marginBottom: '16px' }}>Logged Raw Material / Daily Expenses</h3>
                <div className="table-container">
                  <table className="app-table">
                    <thead>
                      <tr>
                        <th>Expense Detail</th>
                        <th>Category</th>
                        <th>Amount</th>
                        <th>Account Type</th>
                        <th>Date</th>
                        <th style={{ textAlign: 'right' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenses.filter(e => e.date === getLocalDateString()).map(exp => (
                        <tr key={exp.id}>
                          <td style={{ fontWeight: 500 }}>{exp.expense_name}</td>
                          <td><span className="badge badge-blue">{exp.category || 'General'}</span></td>
                          <td style={{ color: 'var(--danger)', fontWeight: 600 }}>-₹{exp.amount}</td>
                          <td>
                            <span className={`badge ${exp.payment_type === 'Cash' ? 'badge-yellow' : 'badge-green'}`}>
                              {exp.payment_type}
                            </span>
                          </td>
                          <td>{exp.date}</td>
                          <td style={{ textAlign: 'right' }}>
                            <button className="btn btn-danger btn-sm" onClick={() => deleteExpense(exp.id)}>
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* -------------------- KITCHEN KDS & WAITER PANEL -------------------- */}
        {activeTab === 'kds' && (
          <KdsWaiterPanel
            isPlan2={isPlan2}
            posContext={posContext}
            waiterList={waiterList}
            ongoingOrders={ongoingOrders}
            pendingOrders={pendingOrders}
            onlineStatus={netStatus.online}
            onSyncWaiterCatalog={async () => {
              await triggerImmediateWaiterCatalogSync();
              triggerNetworkAlert('success', 'Menu, tables & waiter PINs synced to Waiter PWA!');
            }}
            onApproveWaiterOrder={approveWaiterOrder}
            onUpdateKdsStatus={handleUpdateKdsStatus}
            onReprintKOT={triggerKOTReprint}
            onOpenSettings={() => handleTabSwitchProtected('settings')}
          />
        )}

        {/* -------------------- REVENUE & REPORTS SUITE (14 REPORTS) -------------------- */}
        {activeTab === 'revenue' && (
          <ReportsPanel
            orders={allReportOrders}
            expenses={expenses}
            products={products}
            settings={settingsObj}
            restaurantName={restaurantProfile.restaurant_name || posContext?.restaurantName || 'Dominal Restaurant'}
            resetNonce={reportsOpenNonce}
          />
        )}

        {/* -------------------- ROLLING HISTORY LOGS (READ-ONLY) -------------------- */}
        {activeTab === 'history' && (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: selectedHistoryDay ? '1.35fr 1.65fr' : '1fr', gap: '24px', alignItems: 'start' }}>
              <div>
                <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <Calendar size={18} />
                  <span>Start:</span>
                  <input type="date" className="input-field" style={{ padding: '6px 12px', width: 'auto' }} value={historyRange.start} onChange={e => setHistoryRange({ ...historyRange, start: e.target.value })} />
                  <span>End:</span>
                  <input type="date" className="input-field" style={{ padding: '6px 12px', width: 'auto' }} value={historyRange.end} onChange={e => setHistoryRange({ ...historyRange, end: e.target.value })} />
                  <button className="btn btn-secondary btn-sm" onClick={fetchHistoryData}>Query Date Range</button>
                  <span style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    Audit Protected · Bills cannot be deleted
                  </span>
                </div>

                <div className="table-container">
                  <table className="app-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Orders Count</th>
                        <th>Total Revenue</th>
                        <th>Total Expense</th>
                        <th>Net Profit</th>
                        <th style={{ textAlign: 'right' }}>Inspect</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyDays.map(day => (
                        <tr key={day.date} style={selectedHistoryDay?.date === day.date ? { background: 'var(--accent-light)' } : undefined}>
                          <td style={{ fontWeight: 600 }}>{day.date}</td>
                          <td>{day.ordersCount}</td>
                          <td style={{ color: 'var(--accent)', fontWeight: 600 }}>₹{day.revenue}</td>
                          <td style={{ color: 'var(--danger)' }}>₹{day.expense}</td>
                          <td style={{ color: day.profit >= 0 ? 'var(--accent)' : 'var(--danger)', fontWeight: 600 }}>
                            ₹{day.profit}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button className="btn btn-primary btn-sm" onClick={() => inspectHistoryDay(day)}>
                              Open Day
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {selectedHistoryDay && (
                <div style={{ background: 'var(--bg-panel)', padding: '20px', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                    <h4 style={{ margin: 0 }}>Bills &amp; Summary · {selectedHistoryDay.date}</h4>
                    <button className="modal-close" onClick={() => setSelectedHistoryDay(null)}>✕</button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginBottom: '16px', fontSize: '0.88rem', background: 'var(--bg-input)', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                    <div>Revenue: <strong style={{ color: 'var(--accent)' }}>₹{selectedHistoryDay.revenue}</strong> <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>(Cash: ₹{selectedHistoryDay.revenueCash}, Online: ₹{selectedHistoryDay.revenueOnline})</span></div>
                    <div>Expenses: <strong style={{ color: 'var(--danger)' }}>₹{selectedHistoryDay.expense}</strong> <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>(Cash: ₹{selectedHistoryDay.expenseCash}, Online: ₹{selectedHistoryDay.expenseOnline})</span></div>
                    <div>Net Profit: <strong style={{ color: selectedHistoryDay.profit >= 0 ? 'var(--accent)' : 'var(--danger)' }}>₹{selectedHistoryDay.profit}</strong></div>
                  </div>

                  <h5 style={{ borderBottom: '1px solid var(--border)', paddingBottom: '6px', marginBottom: '10px' }}>
                    Completed Bills ({selectedHistoryDay.orders.length})
                  </h5>
                  <div style={{ maxHeight: '320px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {selectedHistoryDay.orders.map(o => {
                      const billLogs = (Array.isArray(o.reprint_logs) ? o.reprint_logs : []).filter(l => !l.type || l.type === 'bill');
                      const repCount = Math.max(Number(o.reprint_count || 0), billLogs.length);
                      return (
                        <div key={o.id} style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '10px 12px', background: '#fff' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <div>
                              <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>#{o.token_number}</span>
                              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginLeft: '6px' }}>
                                {o.table_number === 'Parcel' ? 'Parcel' : o.table_number === 'Takeaway' ? 'Takeaway' : `Table ${o.table_number}`} · {o.payment_method}
                              </span>
                              {o.customer_name && (
                                <span style={{ fontSize: '0.75rem', color: '#475569', marginLeft: '6px' }}>· {o.customer_name}</span>
                              )}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <strong className="tabular-nums" style={{ color: 'var(--accent)', fontSize: '0.92rem' }}>₹{o.total_amount}</strong>
                              <button
                                type="button"
                                className="btn btn-secondary btn-xs"
                                onClick={() => setEyePreviewOrder(o)}
                                title="View Bill Items"
                              >
                                <Eye size={12} /> View
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-xs"
                                onClick={() => void triggerReceiptPrint(o, o.order_items || [], { isReprint: true })}
                                title="Reprint Customer Bill & log timestamp"
                              >
                                <Printer size={12} /> Reprint
                              </button>
                            </div>
                          </div>
                          {repCount > 0 && (
                            <div style={{ marginTop: '6px', paddingTop: '5px', borderTop: '1px dashed var(--border)', fontSize: '0.74rem', color: '#b45309', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                              <span style={{ fontWeight: 700, background: '#fef3c7', padding: '1px 6px', borderRadius: '4px' }}>
                                Reprinted {repCount}×
                              </span>
                              {billLogs.map((log, li) => (
                                <span key={li} style={{ color: '#78350f' }}>
                                  #{li + 1} at {new Date(log.printed_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <h5 style={{ borderBottom: '1px solid var(--border)', paddingBottom: '4px', marginTop: '16px', marginBottom: '8px' }}>Expenses logged</h5>
                  <div style={{ maxHeight: '130px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.84rem' }}>
                    {selectedHistoryDay.expenses.map(exp => (
                      <div key={exp.id}>
                        {exp.expense_name}: <strong style={{ color: 'var(--danger)' }}>-₹{exp.amount}</strong> ({exp.payment_type})
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* -------------------- APP SETTINGS -------------------- */}
        {activeTab === 'settings' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              style={{ display: 'none' }}
              onChange={handleBulkExcelUpload}
            />
            {/* Clean 6-Section Settings Navigator */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700 }}>Settings</h2>
              <div className="segmented-group" style={{ flexWrap: 'wrap' }}>
                {[
                  { id: 'menu', label: 'Menu & Categories' },
                  { id: 'sectionRates', label: 'Section Rates' },
                  { id: 'tables', label: 'Tables & Halls' },
                  { id: 'tax', label: 'GST & Gateway Fees' },
                  { id: 'staff', label: 'Waiters & Security' },
                  { id: 'branding', label: 'Receipt & Backups' },
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`segmented-btn ${settingsSubTab === tab.id ? 'active' : ''}`}
                    onClick={() => setSettingsSubTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {settingsSubTab === 'menu' && (
              <div className="menu-studio-shell">
                {/* One-Frame Top Toolbar */}
                <div className="menu-studio-topbar">
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700 }}>Menu &amp; Categories</h3>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {products.length} Dishes · {departmentsList.length} Categories
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {selectedMenuDishIds.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setBulkDishDeleteModal(products.filter(p => selectedMenuDishIds.includes(p.id)))}
                        title={`Delete ${selectedMenuDishIds.length} selected dish(es)`}
                      >
                        <Trash2 size={14} /> Delete Selected ({selectedMenuDishIds.length})
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => downloadSampleMenuExcel({
                        sections: getSectionsList(),
                        tables,
                        tableSections: getTableSectionMap(),
                        departmentPriorities,
                        groceryItems,
                        dishRecipes,
                        settings: settingsObj,
                        waiters: waiterList,
                      })}
                      title="Download full multi-sheet onboarding & Section Rates Excel template"
                    >
                      <FileSpreadsheet size={14} /> Template
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => exportMenuToExcel(products, restaurantProfile.restaurant_name, {
                        sections: getSectionsList(),
                        tables,
                        tableSections: getTableSectionMap(),
                        departmentPriorities,
                        groceryItems,
                        dishRecipes,
                        settings: settingsObj,
                        waiters: waiterList,
                      })}
                      title="Export all dishes, Section Rates, tables & setup to Excel (.xlsx)"
                    >
                      <Download size={14} /> Export
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => excelInputRef.current?.click()}
                      title="Bulk import Menu, Section Rates, Tables, Grocery & Settings from Excel (.xlsx)"
                    >
                      <Upload size={14} /> Import Excel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openAddDishModal(menuMgrCategory)}
                    >
                      <Plus size={15} /> Add Dish
                    </button>
                  </div>
                </div>

                {/* One-Frame Split: Left Categories | Right Dishes */}
                <div className="menu-studio-split">
                  {/* Categories Rail with inline Add Category */}
                  <div className="menu-cat-sidebar">
                    <div className="menu-cat-addbar">
                      <input
                        type="text"
                        className="input-field"
                        placeholder="New category..."
                        value={newDeptInput}
                        onChange={e => setNewDeptInput(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const added = addDepartment();
                            if (added) setMenuMgrCategory(added);
                          }
                        }}
                        style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                      />
                      <button
                        type="button"
                        className="btn btn-dark btn-xs"
                        onClick={() => {
                          const added = addDepartment();
                          if (added) setMenuMgrCategory(added);
                        }}
                        style={{ flexShrink: 0, padding: '6px 10px' }}
                      >
                        + Add
                      </button>
                    </div>

                    <div className="menu-cat-list">
                      <button
                        type="button"
                        className={`menu-cat-row ${menuMgrCategory === 'All' ? 'active' : ''}`}
                        onClick={() => setMenuMgrCategory('All')}
                      >
                        <span>All Dishes</span>
                        <span className="menu-cat-count">{products.length}</span>
                      </button>
                      <button
                        type="button"
                        className={`menu-cat-row ${menuMgrCategory === 'Best Sellers' ? 'active' : ''}`}
                        onClick={() => setMenuMgrCategory('Best Sellers')}
                      >
                        <span>Best Sellers</span>
                        <span className="menu-cat-count">{products.filter(p => p.is_best_selling).length}</span>
                      </button>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', padding: '8px 10px 4px' }}>
                        <span>Categories</span>
                        <span title="Serial Priority for KOT & Bill printing (1 prints first)">KOT Print #</span>
                      </div>

                      {departmentsList.map(dept => {
                        const deptCount = products.filter(p => (p.department || 'General') === dept).length;
                        return (
                          <div
                            key={dept}
                            onClick={() => setMenuMgrCategory(dept)}
                            className={`menu-cat-row ${menuMgrCategory === dept ? 'active' : ''}`}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{dept}</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                              <input
                                type="number"
                                min="1"
                                max="99"
                                placeholder="#"
                                title={`Print serial priority for ${dept} (1 prints first on KOT & Bill)`}
                                value={departmentPriorities?.[dept] || ''}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => saveCategoryPriority(dept, e.target.value)}
                                className="input-field tabular-nums"
                                style={{ width: '40px', padding: '2px 4px', fontSize: '0.72rem', textAlign: 'center', margin: 0, height: '24px' }}
                              />
                              <span className="menu-cat-count">{deptCount}</span>
                              {dept !== 'General' && (
                                <button
                                  type="button"
                                  className="menu-cat-delete-btn"
                                  title={`Delete category ${dept}`}
                                  aria-label={`Delete category ${dept}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    requestDeleteCategory(dept);
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Dishes Pane */}
                  <div className="menu-dishes-pane">
                    {(() => {
                      const visibleDishes = filterPosProducts(products, menuMgrCategory, menuMgrFoodFilter, menuMgrSearch);
                      const allVisibleSelected = visibleDishes.length > 0 && visibleDishes.every(d => selectedMenuDishIds.includes(d.id));
                      return (
                        <>
                          <div className="menu-dishes-filterbar">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 220px' }}>
                              <label
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-main)', cursor: 'pointer', padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--border)', background: '#fff', flexShrink: 0 }}
                                title="Select or deselect all currently visible dishes for bulk deletion"
                              >
                                <input
                                  type="checkbox"
                                  checked={allVisibleSelected}
                                  onChange={() => toggleSelectAllVisibleDishes(visibleDishes)}
                                  style={{ width: '15px', height: '15px', accentColor: 'var(--primary)', cursor: 'pointer' }}
                                />
                                <span>Select ({visibleDishes.length})</span>
                              </label>
                              <div className="search-input-wrapper" style={{ flex: 1, minWidth: '180px' }}>
                                <Search className="search-input-icon" size={14} />
                                <input
                                  type="text"
                                  className="input-field search-input"
                                  placeholder={`Search in ${menuMgrCategory}...`}
                                  value={menuMgrSearch}
                                  onChange={e => setMenuMgrSearch(e.target.value)}
                                  style={{ paddingTop: '6px', paddingBottom: '6px', fontSize: '0.84rem' }}
                                />
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              {selectedMenuDishIds.length > 0 && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-xs"
                                  onClick={() => setSelectedMenuDishIds([])}
                                >
                                  Clear ({selectedMenuDishIds.length})
                                </button>
                              )}
                              <DietFilterBar value={menuMgrFoodFilter} onChange={setMenuMgrFoodFilter} />
                            </div>
                          </div>

                          <div className="menu-dishes-list">
                            {visibleDishes.length === 0 ? (
                              <div style={{ textAlign: 'center', padding: '48px 20px', color: 'var(--text-muted)' }}>
                                <div style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-main)' }}>
                                  No dishes in {menuMgrCategory}
                                </div>
                                <div style={{ fontSize: '0.8rem', marginTop: '4px', marginBottom: '14px' }}>
                                  Add a dish directly to this category or clear filters.
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => openAddDishModal(menuMgrCategory)}
                                >
                                  <Plus size={14} /> Add Dish to {menuMgrCategory === 'All' ? 'General' : menuMgrCategory}
                                </button>
                              </div>
                            ) : (
                              visibleDishes.map(p => {
                                const isDishChecked = selectedMenuDishIds.includes(p.id);
                                return (
                                  <div
                                    key={p.id}
                                    className="menu-dish-row"
                                    style={isDishChecked ? { background: '#f0fdfa', borderColor: 'var(--primary)' } : undefined}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                                      <input
                                        type="checkbox"
                                        checked={isDishChecked}
                                        onChange={() => toggleSelectMenuDish(p.id)}
                                        aria-label={`Select ${p.name}`}
                                        style={{ width: '15px', height: '15px', accentColor: 'var(--primary)', cursor: 'pointer', flexShrink: 0 }}
                                      />
                                      <FoodTypeMark type={p.food_type} />
                                      <span className="tabular-nums" style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', background: '#f1f5f9', border: '1px solid #e2e8f0', padding: '2px 7px', borderRadius: '5px', flexShrink: 0 }}>
                                        {p.serial_number}
                                      </span>
                                      <div style={{ minWidth: 0 }}>
                                        <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                          <span>{p.name}</span>
                                          <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#475569', background: '#f1f5f9', padding: '1px 7px', borderRadius: '999px' }}>
                                            {p.department || 'General'}
                                          </span>
                                          {p.print_kot === false && (
                                            <span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#b45309', background: '#fef3c7', padding: '1px 6px', borderRadius: '999px' }}>
                                              No KOT
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                                      <div className="tabular-nums" style={{ textAlign: 'right', minWidth: '105px' }}>
                                        <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-main)' }}>₹{p.rate_full}</div>
                                        {p.rate_half ? (
                                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Half ₹{p.rate_half}</div>
                                        ) : null}
                                        {(p.custom1_label && p.custom1_rate) || (p.custom2_label && p.custom2_rate) ? (
                                          <div style={{ fontSize: '0.68rem', color: '#475569' }}>
                                            {[
                                              p.custom1_label && p.custom1_rate ? `${p.custom1_label} ₹${p.custom1_rate}` : null,
                                              p.custom2_label && p.custom2_rate ? `${p.custom2_label} ₹${p.custom2_rate}` : null,
                                            ].filter(Boolean).join(' · ')}
                                          </div>
                                        ) : null}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => toggleProductBestSeller(p)}
                                        title={p.is_best_selling ? 'Remove from Best Sellers' : 'Pin to Best Sellers'}
                                        style={{
                                          border: '1px solid var(--border)',
                                          background: p.is_best_selling ? '#f0fdfa' : '#ffffff',
                                          borderRadius: '6px',
                                          padding: '5px 7px',
                                          cursor: 'pointer',
                                          display: 'inline-flex',
                                          alignItems: 'center'
                                        }}
                                      >
                                        <Star size={14} style={{ color: p.is_best_selling ? 'var(--primary)' : '#94a3b8', fill: p.is_best_selling ? 'var(--primary)' : 'none' }} />
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-xs"
                                        onClick={() => openEditDishModal(p)}
                                      >
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-danger btn-xs"
                                        onClick={() => setDishDeleteModal(p)}
                                        title={`Delete ${p.name}`}
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}

            {settingsSubTab === 'sectionRates' && (
              <SectionRatesManager
                products={products}
                sections={getSectionsList()}
                departments={departmentsList}
                onSaveSectionRatesBatch={handleSaveSectionRatesBatch}
                onDownloadTemplate={() => downloadSampleMenuExcel({
                  sections: getSectionsList(),
                  tables,
                  tableSections: getTableSectionMap(),
                  departmentPriorities,
                  groceryItems,
                  dishRecipes,
                  settings: settingsObj,
                  waiters: waiterList,
                })}
                onExportExcel={() => exportMenuToExcel(products, restaurantProfile.restaurant_name, {
                  sections: getSectionsList(),
                  tables,
                  tableSections: getTableSectionMap(),
                  departmentPriorities,
                  groceryItems,
                  dishRecipes,
                  settings: settingsObj,
                  waiters: waiterList,
                })}
                onImportExcelClick={() => excelInputRef.current?.click()}
              />
            )}

            {settingsSubTab === 'tables' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div style={{
                  background: 'var(--bg-panel)',
                  borderRadius: '14px',
                  border: '1px solid var(--border)',
                  boxShadow: 'var(--shadow-sm)',
                  overflow: 'hidden'
                }}>
                  {/* Visual Layout Manager Header (Pic 1 inside Settings -> Tables & Halls) */}
                  <div style={{
                    padding: '16px 22px',
                    borderBottom: '1px solid var(--border)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px',
                    background: '#ffffff'
                  }}>
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: '700', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
                        <Layers size={20} style={{ color: 'var(--primary)' }} />
                        Restaurant Layout &amp; Table Manager
                      </h3>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '3px 0 0 0' }}>
                        Manage all floors, dining sections, and tables in one visual canvas.
                      </p>
                    </div>

                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setIsAddingSectionInline(true);
                        setNewSectionNameInput('');
                      }}
                      style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', fontWeight: '600' }}
                    >
                      <Plus size={16} /> Add New Section
                    </button>
                  </div>

                  <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px', background: 'var(--bg-app)' }}>
                    {isAddingSectionInline && (
                      <div style={{
                        background: 'var(--bg-panel)',
                        border: '2px dashed var(--primary)',
                        borderRadius: '12px',
                        padding: '14px 18px',
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px',
                        boxShadow: 'var(--shadow-sm)'
                      }}>
                        <span style={{ fontWeight: '700', fontSize: '0.88rem', color: 'var(--primary)' }}>New Section Name:</span>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="e.g. Rooftop, Family Hall, Garden Area"
                          value={newSectionNameInput}
                          onChange={e => setNewSectionNameInput(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleAddNewSection();
                            if (e.key === 'Escape') setIsAddingSectionInline(false);
                          }}
                          autoFocus
                          style={{ maxWidth: '300px', padding: '7px 12px' }}
                        />
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => handleAddNewSection()}>
                          Save Section
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsAddingSectionInline(false)}>
                          Cancel
                        </button>
                      </div>
                    )}

                    {getSectionsList().map(secName => {
                      const map = getTableSectionMap();
                      const secTables = tables.filter(t => map[t] === secName);
                      const isEditingThisSec = editingSectionName === secName;

                      return (
                        <div
                          key={secName}
                          style={{
                            background: 'var(--bg-panel)',
                            border: '1px solid var(--border)',
                            borderRadius: '14px',
                            padding: '18px',
                            boxShadow: 'var(--shadow-sm)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '14px'
                          }}
                        >
                          <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '10px',
                            borderBottom: '1px solid var(--border)',
                            paddingBottom: '12px'
                          }}>
                            {isEditingThisSec ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <input
                                  type="text"
                                  className="input-field"
                                  value={renameSectionInput}
                                  onChange={e => setRenameSectionInput(e.target.value)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') handleSaveRenameSection(secName, renameSectionInput);
                                    if (e.key === 'Escape') setEditingSectionName(null);
                                  }}
                                  autoFocus
                                  style={{ padding: '6px 12px', fontSize: '0.96rem', fontWeight: '700' }}
                                />
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => handleSaveRenameSection(secName, renameSectionInput)}
                                >
                                  <Check size={14} /> Save
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setEditingSectionName(null)}
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <h4 style={{
                                  fontSize: '1.05rem',
                                  fontWeight: '700',
                                  color: 'var(--accent)',
                                  letterSpacing: '0.5px',
                                  textTransform: 'uppercase',
                                  margin: 0
                                }}>
                                  {secName}
                                </h4>
                                <span style={{
                                  fontSize: '0.76rem',
                                  fontWeight: '600',
                                  background: 'var(--primary-light)',
                                  color: 'var(--primary)',
                                  padding: '2px 10px',
                                  borderRadius: '12px'
                                }}>
                                  {secTables.length} {secTables.length === 1 ? 'Table' : 'Tables'}
                                </span>
                              </div>
                            )}

                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              {!isEditingThisSec && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    setEditingSectionName(secName);
                                    setRenameSectionInput(secName);
                                  }}
                                  style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '0.8rem' }}
                                >
                                  <Edit2 size={13} /> Rename
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setAddingTableSection(secName);
                                  setNewTableNameInput('');
                                }}
                                style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 12px', fontSize: '0.8rem', background: 'var(--primary-light)', color: 'var(--primary)', borderColor: 'var(--primary)' }}
                              >
                                <Plus size={14} /> Add Table
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleDeleteSection(secName)}
                                style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '5px 10px', fontSize: '0.8rem', color: 'var(--danger)', borderColor: 'rgba(239, 68, 68, 0.25)' }}
                              >
                                <Trash2 size={13} /> Delete Section
                              </button>
                            </div>
                          </div>

                          <div style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))',
                            gap: '12px',
                            alignItems: 'stretch'
                          }}>
                            {secTables.map(tName => (
                              <div
                                key={tName}
                                style={{
                                  background: 'var(--bg-card)',
                                  border: '1.5px solid var(--border)',
                                  borderRadius: '10px',
                                  padding: '12px 10px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  minHeight: '100px',
                                  boxShadow: 'var(--shadow-sm)'
                                }}
                              >
                                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                  Table
                                </span>
                                <span style={{ fontSize: '1.3rem', fontWeight: '800', color: 'var(--text-main)', margin: '4px 0' }}>
                                  {tName}
                                </span>

                                <div style={{ display: 'flex', gap: '6px', width: '100%', marginTop: '6px' }}>
                                  <button
                                    type="button"
                                    onClick={() => setEditingTableObj({ oldName: tName, newName: tName, secName })}
                                    style={{
                                      flex: 1,
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: '3px',
                                      background: 'var(--bg-input)',
                                      border: '1px solid var(--border)',
                                      borderRadius: '6px',
                                      padding: '4px 0',
                                      cursor: 'pointer',
                                      fontSize: '0.72rem',
                                      color: 'var(--text-main)',
                                      fontWeight: '600'
                                    }}
                                  >
                                    <Edit2 size={11} /> Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTableDirect(tName)}
                                    style={{
                                      flex: 1,
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: '3px',
                                      background: '#fee2e2',
                                      border: '1px solid #fecaca',
                                      borderRadius: '6px',
                                      padding: '4px 0',
                                      cursor: 'pointer',
                                      fontSize: '0.72rem',
                                      color: '#b91c1c',
                                      fontWeight: '600'
                                    }}
                                  >
                                    <Trash2 size={11} /> Delete
                                  </button>
                                </div>
                              </div>
                            ))}

                            {addingTableSection === secName ? (
                              <div
                                style={{
                                  background: 'var(--bg-panel)',
                                  border: '2px solid var(--primary)',
                                  borderRadius: '10px',
                                  padding: '10px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '8px',
                                  justifyContent: 'center',
                                  minHeight: '100px'
                                }}
                              >
                                <input
                                  type="text"
                                  className="input-field"
                                  placeholder="e.g. 7, T7"
                                  value={newTableNameInput}
                                  onChange={e => setNewTableNameInput(e.target.value)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') handleAddTableDirect(secName, newTableNameInput);
                                    if (e.key === 'Escape') setAddingTableSection(null);
                                  }}
                                  autoFocus
                                  style={{ padding: '6px 8px', fontSize: '0.85rem', textAlign: 'center', fontWeight: '700' }}
                                />
                                <div style={{ display: 'flex', gap: '4px' }}>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => handleAddTableDirect(secName, newTableNameInput)}
                                    style={{ flex: 1, padding: '4px', fontSize: '0.75rem' }}
                                  >
                                    Add
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => setAddingTableSection(null)}
                                    style={{ flex: 1, padding: '4px', fontSize: '0.75rem' }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div
                                onClick={() => {
                                  setAddingTableSection(secName);
                                  setNewTableNameInput('');
                                }}
                                style={{
                                  border: '2px dashed #cbd5e1',
                                  borderRadius: '10px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '4px',
                                  minHeight: '100px',
                                  cursor: 'pointer',
                                  color: 'var(--text-muted)',
                                  background: '#ffffff'
                                }}
                                title={`Add table to ${secName}`}
                              >
                                <Plus size={20} />
                                <span style={{ fontSize: '0.8rem', fontWeight: '600' }}>+ Add Table</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {!isAddingSectionInline && (
                      <div
                        onClick={() => {
                          setIsAddingSectionInline(true);
                          setNewSectionNameInput('');
                        }}
                        style={{
                          border: '2px dashed var(--primary)',
                          borderRadius: '14px',
                          padding: '20px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px',
                          cursor: 'pointer',
                          color: 'var(--primary)',
                          background: 'var(--primary-light)',
                          fontWeight: '700',
                          fontSize: '0.96rem',
                          boxShadow: 'var(--shadow-sm)'
                        }}
                      >
                        <Plus size={20} />
                        <span>Add Another Floor / Dining Section</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Compact Grocery Groups card */}
                <div className="settings-box">
                  <h3 style={{ margin: '0 0 12px 0' }}>Grocery Groups / Categories</h3>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="e.g. Bakery"
                      value={newGroceryGroupInput}
                      onChange={e => setNewGroceryGroupInput(e.target.value)}
                    />
                    <button type="button" className="btn btn-primary" onClick={addGroceryGroup}>Add Group</button>
                  </div>
                  <div className="settings-list-tags">
                    {groceryGroups.map(g => (
                      <span key={g} className="settings-tag">
                        {g}
                        <button type="button" className="settings-tag-remove" onClick={() => removeGroceryGroup(g)}>✕</button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {settingsSubTab === 'staff' && (
              <div className="settings-box" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                <div>
                  <h3>System Security</h3>

                  <div className="form-group" style={{ marginTop: '16px' }}>
                    <label className="form-label">Admin Password (Waiters' Access)</label>
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                      <input
                        type="text"
                        className="input-field"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        style={{
                          flex: 1,
                          filter: showAdminPass ? 'none' : 'blur(6px)',
                          transition: 'filter 0.2s',
                          cursor: 'pointer',
                          userSelect: showAdminPass ? 'auto' : 'none'
                        }}
                        onClick={() => setShowAdminPass(true)}
                        placeholder="Admin Password"
                      />
                      {showAdminPass ? (
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              if (!adminPassword.trim()) {
                                triggerNetworkAlert('error', 'Password cannot be empty!');
                                return;
                              }
                              if (hasSqlInjectionRisk(adminPassword)) {
                                triggerNetworkAlert('error', 'Security Alert: Unsafe input detected! Avoid quotes or SQL keywords.');
                                return;
                              }
                              await supabase.from('settings').update({
                                admin_password: adminPassword,
                                pos_password_updated_at: new Date().toISOString(),
                                pending_password_sync: true,
                              }).eq('id', 1);
                              void syncLocalPasswordsToCloud({ posAdminPassword: adminPassword });
                              triggerNetworkAlert('success', 'Admin password updated & synced!');
                              setShowAdminPass(false);
                            }}
                          >
                            Save
                          </button>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setShowAdminPass(false);
                              fetchSettings();
                            }}
                          >
                            Hide
                          </button>
                        </div>
                      ) : (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setShowAdminPass(true)}
                        >
                          Show
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="form-group" style={{ marginTop: '20px' }}>
                    <label className="form-label">Owner Password (Protected Tabs Access)</label>
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                      <input
                        type="text"
                        className="input-field"
                        value={ownerPassword}
                        onChange={(e) => setOwnerPassword(e.target.value)}
                        style={{
                          flex: 1,
                          filter: showOwnerPass ? 'none' : 'blur(6px)',
                          transition: 'filter 0.2s',
                          cursor: 'pointer',
                          userSelect: showOwnerPass ? 'auto' : 'none'
                        }}
                        onClick={() => setShowOwnerPass(true)}
                        placeholder="Owner Password"
                      />
                      {showOwnerPass ? (
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              if (!ownerPassword.trim()) {
                                triggerNetworkAlert('error', 'Password cannot be empty!');
                                return;
                              }
                              if (hasSqlInjectionRisk(ownerPassword)) {
                                triggerNetworkAlert('error', 'Security Alert: Unsafe input detected! Avoid quotes or SQL keywords.');
                                return;
                              }
                              await supabase.from('settings').update({
                                owner_password: ownerPassword,
                                pos_password_updated_at: new Date().toISOString(),
                                pending_password_sync: true,
                              }).eq('id', 1);
                              void syncLocalPasswordsToCloud({ posOwnerPassword: ownerPassword });
                              triggerNetworkAlert('success', 'Owner password updated & synced!');
                              setShowOwnerPass(false);
                            }}
                          >
                            Save
                          </button>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setShowOwnerPass(false);
                              fetchSettings();
                            }}
                          >
                            Hide
                          </button>
                        </div>
                      ) : (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setShowOwnerPass(true)}
                        >
                          Show
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: '24px' }}>
                  <h3>Waiters / Captains {isPlan2 ? '(Synced to Waiter PWA)' : '(Counter Bills)'}</h3>
                  <form onSubmit={handleAddWaiter} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 100px auto', gap: '8px', marginTop: '12px', alignItems: 'end' }}>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>Waiter Name</label>
                      <input
                        type="text"
                        className="input-field"
                        placeholder="e.g. Raju"
                        value={newWaiterForm.name}
                        onChange={e => setNewWaiterForm({ ...newWaiterForm, name: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>Mobile (Optional)</label>
                      <input
                        type="text"
                        className="input-field"
                        placeholder="9876543210"
                        value={newWaiterForm.mobile}
                        onChange={e => setNewWaiterForm({ ...newWaiterForm, mobile: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>Waiter PIN</label>
                      <input
                        type="text"
                        className="input-field"
                        placeholder="1234"
                        value={newWaiterForm.passkey}
                        onChange={e => setNewWaiterForm({ ...newWaiterForm, passkey: e.target.value })}
                      />
                    </div>
                    <button type="submit" className="btn btn-primary">Add</button>
                  </form>
                  <div className="settings-list-tags" style={{ marginTop: '10px' }}>
                    {waiterList.map(w => (
                      <span key={w.id} className="settings-tag">
                        {w.name}{w.mobile ? ` · ${w.mobile}` : ''} (PIN: {w.passkey || '1234'})
                        <button className="settings-tag-remove" onClick={() => handleDeleteWaiter(w.id)}>✕</button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {settingsSubTab === 'branding' && (
              <div className="settings-box" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                <div>
                  <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent)' }}>
                    <RotateCcw size={18} />
                    <span>Automatic Overnight Order Reset</span>
                  </h3>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between', marginTop: '12px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: '600', fontSize: '0.88rem' }}>
                      <input
                        type="checkbox"
                        checked={autoResetOrders}
                        onChange={async (e) => {
                          const val = e.target.checked;
                          setAutoResetOrders(val);
                          try {
                            await supabase.from('settings').update({ auto_reset_orders: val }).eq('id', 1);
                            triggerNetworkAlert('success', `Auto-reset on day change ${val ? 'Enabled' : 'Disabled'}`);
                          } catch (err) {
                            console.error("Error updating auto-reset setting:", err);
                          }
                        }}
                        style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: 'var(--accent)' }}
                      />
                      Auto-Reset Lingering Orders on Next Day
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => checkAndAutoResetPreviousDayOrders(true)}
                      disabled={isAutoResetting}
                    >
                      {isAutoResetting ? 'Checking & Resetting...' : 'Reset Lingering Orders Now'}
                    </button>
                  </div>
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: '24px' }}>
                  <h3>Receipt Branding &amp; Local Backups</h3>
                  <form onSubmit={handleSaveRestaurantProfile} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '12px' }}>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Restaurant Name (printed on bill)"
                      value={restaurantProfile.restaurant_name}
                      onChange={e => setRestaurantProfile({ ...restaurantProfile, restaurant_name: e.target.value })}
                    />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <input
                        type="text"
                        className="input-field"
                        placeholder="Phone Number"
                        value={restaurantProfile.restaurant_phone}
                        onChange={e => setRestaurantProfile({ ...restaurantProfile, restaurant_phone: e.target.value })}
                      />
                      <input
                        type="text"
                        className="input-field"
                        placeholder="GSTIN (Optional)"
                        value={restaurantProfile.restaurant_gstin}
                        onChange={e => setRestaurantProfile({ ...restaurantProfile, restaurant_gstin: e.target.value })}
                      />
                    </div>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Address"
                      value={restaurantProfile.restaurant_address}
                      onChange={e => setRestaurantProfile({ ...restaurantProfile, restaurant_address: e.target.value })}
                    />
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Thermal Bill Footer Message"
                      value={restaurantProfile.receipt_footer}
                      onChange={e => setRestaurantProfile({ ...restaurantProfile, receipt_footer: e.target.value })}
                    />

                    <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px', marginTop: '4px' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '4px' }}>UPI QR Code on Every Bill</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
                        Enter your UPI Mobile # or full UPI ID. An amount-locked QR code will automatically print on Bills &amp; Pre-Bills.
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr 1fr', gap: '8px' }}>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.72rem' }}>UPI Mobile or Full UPI ID</label>
                          <input
                            type="text"
                            className="input-field"
                            placeholder="e.g. 9876543210 or shop@okaxis"
                            value={upiConfig.upi_mobile_or_id}
                            onChange={e => setUpiConfig(prev => ({ ...prev, upi_mobile_or_id: e.target.value }))}
                          />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.72rem' }}>Handle (if mobile #)</label>
                          <select
                            className="input-field"
                            value={upiConfig.upi_handle}
                            onChange={e => setUpiConfig(prev => ({ ...prev, upi_handle: e.target.value }))}
                          >
                            <option value="@ybl">@ybl (PhonePe)</option>
                            <option value="@paytm">@paytm</option>
                            <option value="@okaxis">@okaxis (GPay)</option>
                            <option value="@okicici">@okicici</option>
                            <option value="@ibl">@ibl</option>
                            <option value="@upi">@upi</option>
                          </select>
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: '0.72rem' }}>Payee Display Name</label>
                          <input
                            type="text"
                            className="input-field"
                            placeholder="e.g. Turkish Zaika"
                            value={upiConfig.upi_payee_name}
                            onChange={e => setUpiConfig(prev => ({ ...prev, upi_payee_name: e.target.value }))}
                          />
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button type="submit" className="btn btn-primary btn-sm">Save Receipt Details</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportLocalBackup}>Export PC Backup (.json)</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleImportLocalBackup}>Restore Backup (.json)</button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {settingsSubTab === 'tax' && (
              <div className="settings-box">
                <h3 style={{ margin: '0 0 4px 0' }}>GST Billing Mode &amp; Gateway Fees</h3>
                <p style={{ margin: '0 0 14px 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Choose whether this restaurant charges no GST, adds GST on top of menu rates, or includes GST inside MRP.
                </p>
                <form onSubmit={handleSaveTaxAndFees} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <label className="form-label" style={{ marginBottom: '8px', display: 'block' }}>GST Billing Type</label>
                    <div className="gst-mode-pills">
                      {[
                        { id: 'none', title: 'No GST', sub: 'Non-GST restaurant (0% tax on bills)' },
                        { id: 'exclusive', title: 'GST Excluded', sub: '+GST added on top of menu price' },
                        { id: 'inclusive', title: 'GST Included', sub: 'GST already included inside price' },
                      ].map(opt => {
                        const activeMode = !taxConfig.gst_enabled ? 'none' : taxConfig.gst_mode === 'inclusive' ? 'inclusive' : 'exclusive';
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`gst-mode-card ${activeMode === opt.id ? 'active' : ''}`}
                            onClick={() => {
                              if (opt.id === 'none') {
                                setTaxConfig(prev => ({ ...prev, gst_enabled: false }));
                              } else {
                                setTaxConfig(prev => ({ ...prev, gst_enabled: true, gst_mode: opt.id, gst_rate: prev.gst_rate || 5 }));
                              }
                            }}
                          >
                            <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{opt.title}</div>
                            <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>{opt.sub}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {taxConfig.gst_enabled && (
                    <div style={{ maxWidth: '220px' }}>
                      <label className="form-label">GST Rate % (Split CGST + SGST)</label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="28"
                        className="input-field"
                        value={taxConfig.gst_rate}
                        onChange={e => setTaxConfig(prev => ({ ...prev, gst_rate: Number(e.target.value) || 0 }))}
                      />
                    </div>
                  )}

                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: '14px' }}>
                    <label className="form-label" style={{ marginBottom: '8px', display: 'block' }}>Payment Gateway Fees % (Used in Report #4)</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
                      <div>
                        <label className="form-label" style={{ fontSize: '0.72rem' }}>Cash Fee %</label>
                        <input
                          type="number"
                          step="0.1"
                          className="input-field"
                          value={paymentFees.cash}
                          onChange={e => setPaymentFees(prev => ({ ...prev, cash: Number(e.target.value) || 0 }))}
                        />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: '0.72rem' }}>UPI Fee %</label>
                        <input
                          type="number"
                          step="0.1"
                          className="input-field"
                          value={paymentFees.upi}
                          onChange={e => setPaymentFees(prev => ({ ...prev, upi: Number(e.target.value) || 0 }))}
                        />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: '0.72rem' }}>Card Fee %</label>
                        <input
                          type="number"
                          step="0.1"
                          className="input-field"
                          value={paymentFees.card}
                          onChange={e => setPaymentFees(prev => ({ ...prev, card: Number(e.target.value) || 0 }))}
                        />
                      </div>
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: '14px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', alignItems: 'end' }}>
                    <div>
                      <label className="form-label" style={{ marginBottom: '6px', display: 'block' }}>Grocery Inventory Deduction Mode</label>
                      <div className="segmented-group">
                        <button
                          type="button"
                          className={`segmented-btn ${inventoryMode === 'manual' ? 'active' : ''}`}
                          onClick={() => setInventoryMode('manual')}
                        >
                          Manual (+Add / -Deduct)
                        </button>
                        <button
                          type="button"
                          className={`segmented-btn ${inventoryMode === 'automatic' ? 'active' : ''}`}
                          onClick={() => setInventoryMode('automatic')}
                        >
                          Automatic (Per Dish / Portion)
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>Default Container Charge ₹ (Parcel &amp; Takeaway)</label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        className="input-field"
                        placeholder="0"
                        value={defaultContainerCharge}
                        onChange={e => setDefaultContainerCharge(Number(e.target.value) || 0)}
                      />
                    </div>
                  </div>

                  <div>
                    <button type="submit" className="btn btn-primary btn-sm">Save GST, Inventory &amp; Fee Settings</button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}
      </main>



      {/* -------------------- INCOMING WAITER ORDER APPROVAL MODAL -------------------- */}
      {incomingOrderModal && (
        <div className="modal-backdrop">
          <div className="modal-content incoming-order-alert">
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: 'var(--warning)' }}>New Waiter Order Request</h3>
              <button className="modal-close" onClick={() => setIncomingOrderModal(null)}>✕</button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.95rem' }}>
              <div><strong>Table Number:</strong> {incomingOrderModal.table_number}</div>
              <div><strong>Section:</strong> {incomingOrderModal.section}</div>
              <div><strong>Submitted By:</strong> {incomingOrderModal.waiter_name}</div>
              <div><strong>Amount Total:</strong> ₹{incomingOrderModal.total_amount}</div>

              <div style={{ marginTop: '12px', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                <strong style={{ display: 'block', marginBottom: '6px' }}>Order Items:</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '160px', overflowY: 'auto' }}>
                  {incomingOrderModal.order_items?.map((item, idx) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>{item.product_name}{item.variant ? ` (${item.variant})` : ''}</span>
                      <span>x{item.quantity}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="modal-footer" style={{ borderTop: '1px solid var(--border)', paddingTop: '16px' }}>
              <button
                className="btn btn-danger"
                onClick={() => approveWaiterOrder(incomingOrderModal, 'rejected')}
              >
                Reject (N)
              </button>
              <button
                className="btn btn-accent"
                onClick={() => approveWaiterOrder(incomingOrderModal, 'accepted')}
              >
                Accept Order (Y)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- MANAGE ONGOING GUEST ORDER MODAL -------------------- */}
      {selectedOngoingOrder && (
        <div className="modal-backdrop" style={{ zIndex: 1000, background: 'rgba(255, 255, 255, 0.85)' }}>
          <div className="modal-content manage-table-modal" style={{ width: showAddSection ? '90%' : '520px', maxWidth: showAddSection ? '90%' : '520px', height: showAddSection ? '90%' : 'auto', maxHeight: showAddSection ? '90vh' : '85vh', display: 'flex', flexDirection: 'column', transition: 'all 0.25s ease-in-out' }}>
            <div className="modal-header" style={{ flexShrink: 0 }}>
              <h3 className="modal-title">
                Manage Table {selectedOngoingOrder.table_number} (Token #{selectedOngoingOrder.token_number})
              </h3>
              <button className="modal-close" onClick={() => setSelectedOngoingOrder(null)}>✕</button>
            </div>

            <div style={showAddSection ? { display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '24px', flex: 1, minHeight: 0 } : { display: 'grid', gridTemplateColumns: '1fr', gap: '20px', maxHeight: '480px', overflowY: 'auto' }}>

              {/* Left Column: Edit Order Items */}
              <div style={showAddSection ? { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 } : {}}>
                <h4 style={{ marginBottom: '10px', fontSize: '0.9rem', color: 'var(--text-main)', flexShrink: 0 }}>Order Items List</h4>
                <div style={showAddSection ? { display: 'flex', flexDirection: 'column', gap: '10px', flex: 1, overflowY: 'auto', paddingRight: '4px' } : { display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '240px', overflowY: 'auto', paddingRight: '4px' }} className="modal-scroll-area">
                  {ongoingOrderItems.length === 0 ? (
                    <div style={{ color: 'var(--text-muted)', fontSize: '1rem', padding: '20px 0' }}>
                      No items. Add items using the selector.
                    </div>
                  ) : (
                    ongoingOrderItems.map((item, index) => {
                      const matchedProd = products.find(pr => pr.id === item.product_id);
                      const ordSec = selectedOngoingOrder?.section || '';
                      const portions = getDishPortions(matchedProd, ordSec);
                      return (
                        <div key={index} style={{ background: 'var(--bg-input)', padding: '12px 16px', borderRadius: '8px', border: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', flexShrink: 0 }}>
                          <div style={{ flex: 1, marginRight: '8px' }}>
                            <div style={{ fontWeight: '700', fontSize: '1.05rem', color: 'var(--text-main)' }}>{item.product_name}</div>
                            {portions.length > 1 ? (
                              <div className="cart-variant-toggle" style={{ flexWrap: 'wrap' }}>
                                {portions.map((por) => {
                                  const isActive = (item.variant || 'Full') === por.key;
                                  return (
                                    <button
                                      key={por.key}
                                      type="button"
                                      className={`cart-variant-btn ${isActive ? 'active' : ''}`}
                                      onClick={() => setOngoingOrderItems(prev => switchOngoingVariant(prev, index, por.key, matchedProd, ordSec))}
                                    >
                                      {por.shortLabel} ₹{por.rate}
                                    </button>
                                  );
                                })}
                                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginLeft: '8px' }}>Qty: {item.quantity}</span>
                              </div>
                            ) : (
                              <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                                {item.variant ? `${item.variant} • ` : ''}₹{item.rate} each • <strong>Qty: {item.quantity}</strong>
                              </div>
                            )}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center' }}>
                            <button
                              className="cart-qty-btn"
                              style={{ background: 'var(--danger-light)', color: 'var(--danger)', width: '32px', height: '32px', borderRadius: '6px', padding: 0, display: 'flex', justifyContent: 'center', alignItems: 'center' }}
                              onClick={() => removeOngoingItem(index)}
                              title="Remove item"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div style={{ marginTop: '12px', borderTop: '1px solid var(--border)', paddingTop: '12px', flexShrink: 0 }}>
                  <CheckoutControls
                    compact
                    subtotal={ongoingOrderItems.reduce((sum, item) => sum + item.subtotal, 0)}
                    isParcelOrTakeaway={
                      selectedOngoingOrder.table_number === 'Parcel' ||
                      selectedOngoingOrder.table_number === 'Takeaway' ||
                      selectedOngoingOrder.section === 'Parcel' ||
                      selectedOngoingOrder.section === 'Takeaway'
                    }
                    containerCharge={containerCharge}
                    setContainerCharge={setContainerCharge}
                    customerPhone={customerPhone}
                    setCustomerPhone={setCustomerPhone}
                    customerName={customerName}
                    setCustomerName={setCustomerName}
                    customers={customers}
                    taxConfig={taxConfig}
                    paymentMethod={paymentMethod}
                    setPaymentMethod={setPaymentMethod}
                    discountType={discountType}
                    setDiscountType={setDiscountType}
                    discountValue={discountValue}
                    setDiscountValue={setDiscountValue}
                    discountReason={discountReason}
                    setDiscountReason={setDiscountReason}
                    ncReason={ncReason}
                    setNcReason={setNcReason}
                    orderPax={orderPax}
                    setOrderPax={setOrderPax}
                    splitCashAmount={splitCashAmount}
                    setSplitCashAmount={setSplitCashAmount}
                    splitOnlineAmount={splitOnlineAmount}
                    setSplitOnlineAmount={setSplitOnlineAmount}
                    splitCardAmount={splitCardAmount}
                    setSplitCardAmount={setSplitCardAmount}
                  />
                </div>

                {/* Visual Action Buttons */}
                <div style={{ marginTop: '16px', borderTop: '1px solid var(--border)', paddingTop: '12px', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button className="btn btn-kot btn-sm" style={{ flex: 1 }} onClick={saveOngoingOrderChanges}>
                      Save &amp; Print KOT
                    </button>
                    <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={checkoutOngoingOrder}>
                      Checkout / Bill Out
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => setShowAddSection(!showAddSection)}
                    >
                      {showAddSection ? 'Hide Dishes' : 'Add Dishes'}
                    </button>
                    <button
                      className="btn btn-sm"
                      style={{ flex: 1, background: 'var(--danger-light)', color: 'var(--danger)', border: '1px solid var(--danger-light)' }}
                      onClick={cancelOngoingOrder}
                    >
                      Cancel Order
                    </button>
                  </div>
                </div>
              </div>

              {/* Right Column: Search & Add Products */}
              {showAddSection && (
                <div style={{ borderLeft: '1px solid var(--border)', paddingLeft: '24px', display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
                  <h4 style={{ marginBottom: '10px', fontSize: '0.9rem', color: 'var(--text-main)', flexShrink: 0 }}>Add Dish to Table</h4>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="Search products..."
                    value={ongoingProductSearch}
                    onChange={e => setOngoingProductSearch(e.target.value)}
                    style={{ marginBottom: '12px', padding: '10px 14px', fontSize: '0.95rem', flexShrink: 0 }}
                  />

                  <div className="products-scroll-grid" style={{ flex: 1, overflowY: 'auto', gap: '12px', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', padding: '10px 6px 14px' }}>
                    {products
                      .filter(p => matchSearchQuery(p, ongoingProductSearch))
                      .map(p => (
                        <PosProductCard
                          key={p.id}
                          product={p}
                          sectionName={selectedOngoingOrder?.section || ''}
                          isClicked={clickedFeedback?.id === p.id}
                          inCartQty={ongoingQtyMap.get(p.id) || 0}
                          onAdd={() => handleDishCardSelect(p, 'ongoing')}
                        />
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* -------------------- DIRECT CHECKOUT PAYMENT SELECTOR MODAL -------------------- */}
      {directCheckoutOrder && (
        <div className="modal-backdrop" style={{ zIndex: 1060 }}>
          <div className="modal-content" style={{ maxWidth: '450px', width: '90%' }}>
            <div className="modal-header">
              <h3 className="modal-title">
                Checkout - {directCheckoutOrder.table_number === 'Parcel'
                  ? `Parcel ${directCheckoutOrder.token_number ? '#' + directCheckoutOrder.token_number : ''}`
                  : directCheckoutOrder.table_number === 'Takeaway'
                    ? 'Takeaway (Bill + KOT)'
                    : 'Table ' + directCheckoutOrder.table_number}
              </h3>
              <button className="modal-close" onClick={() => {
                const keepCust = Boolean(directCheckoutOrder?.is_takeaway_combo);
                setDirectCheckoutOrder(null);
                resetCheckoutExtras(keepCust);
              }}>✕</button>
            </div>
            <div className="modal-body" style={{ padding: '16px' }}>
              {/* Items Preview List */}
              <div style={{ maxHeight: '180px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '10px', marginBottom: '16px', background: 'var(--bg-input)' }} className="modal-scroll-area">
                <table style={{ width: '100%', fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                      <th style={{ textAlign: 'left', paddingBottom: '6px' }}>Item</th>
                      <th style={{ textAlign: 'center', paddingBottom: '6px' }}>Qty</th>
                      <th style={{ textAlign: 'right', paddingBottom: '6px' }}>Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {directCheckoutOrder.order_items?.map((item, idx) => (
                      <tr key={idx}>
                        <td style={{ padding: '4px 0', color: 'var(--text-main)' }}>
                          {item.product_name} {item.variant ? `(${item.variant})` : ''}
                        </td>
                        <td style={{ textAlign: 'center', padding: '4px 0', color: 'var(--text-main)', fontWeight: '600' }}>{item.quantity}</td>
                        <td style={{ textAlign: 'right', padding: '4px 0', color: 'var(--text-main)' }}>₹{item.subtotal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <CheckoutControls
                subtotal={Number(directCheckoutOrder.subtotal ?? directCheckoutOrder.total_amount ?? 0)}
                isParcelOrTakeaway={
                  directCheckoutOrder.table_number === 'Parcel' ||
                  directCheckoutOrder.table_number === 'Takeaway' ||
                  directCheckoutOrder.section === 'Parcel' ||
                  directCheckoutOrder.section === 'Takeaway'
                }
                containerCharge={containerCharge}
                setContainerCharge={setContainerCharge}
                customerPhone={customerPhone}
                setCustomerPhone={setCustomerPhone}
                customerName={customerName}
                setCustomerName={setCustomerName}
                customers={customers}
                taxConfig={taxConfig}
                paymentMethod={paymentMethod}
                setPaymentMethod={setPaymentMethod}
                discountType={discountType}
                setDiscountType={setDiscountType}
                discountValue={discountValue}
                setDiscountValue={setDiscountValue}
                discountReason={discountReason}
                setDiscountReason={setDiscountReason}
                ncReason={ncReason}
                setNcReason={setNcReason}
                orderPax={orderPax}
                setOrderPax={setOrderPax}
                splitCashAmount={splitCashAmount}
                setSplitCashAmount={setSplitCashAmount}
                splitOnlineAmount={splitOnlineAmount}
                setSplitOnlineAmount={setSplitOnlineAmount}
                splitCardAmount={splitCardAmount}
                setSplitCardAmount={setSplitCardAmount}
              />
            </div>

            <div className="modal-footer" style={{ display: 'flex', gap: '10px', marginTop: '10px', flexWrap: 'wrap' }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const keepCust = Boolean(directCheckoutOrder?.is_takeaway_combo);
                  setDirectCheckoutOrder(null);
                  resetCheckoutExtras(keepCust);
                }}
              >
                Close
              </button>
              <button
                className="btn btn-success btn-sm"
                onClick={submitDirectCheckoutSaveOnly}
                style={{ flex: 1 }}
                title="Complete order without printing bill"
              >
                <Check size={14} /> Save
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={submitDirectCheckout}
                style={{ flex: 1 }}
              >
                <Printer size={14} /> {directCheckoutOrder.is_takeaway_combo ? 'Settle (Bill + KOT)' : 'Print & Check Out'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- EYE PREVIEW ITEMS MODAL -------------------- */}
      {eyePreviewOrder && (
        <div className="modal-backdrop" style={{ zIndex: 1060 }}>
          <div className="modal-content" style={{ maxWidth: '450px', width: '90%' }}>
            <div className="modal-header">
              <h3 className="modal-title">
                {eyePreviewOrder.table_number === 'Parcel' ? 'Parcel Order Preview' : 'Table ' + eyePreviewOrder.table_number + ' Order Preview'}
              </h3>
              <button className="modal-close" onClick={() => setEyePreviewOrder(null)}>✕</button>
            </div>
            <div className="modal-body" style={{ padding: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', background: 'var(--bg-input)', borderRadius: '8px', padding: '10px 14px', border: '1px solid var(--border)' }}>
                <span style={{ fontWeight: '800', fontSize: '1.1rem', color: 'var(--accent)' }}>🎫 Token #{eyePreviewOrder.token_number}</span>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Section: {eyePreviewOrder.section}</span>
              </div>
              <div style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '10px' }}>
                <table style={{ width: '100%', fontSize: '0.9rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)' }}>
                      <th style={{ textAlign: 'left', paddingBottom: '6px' }}>Item</th>
                      <th style={{ textAlign: 'center', paddingBottom: '6px' }}>Qty</th>
                      <th style={{ textAlign: 'right', paddingBottom: '6px' }}>Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {eyePreviewOrder.order_items?.map((item, idx) => (
                      <tr key={idx}>
                        <td style={{ padding: '6px 0' }}>
                          {item.product_name} {item.variant ? `(${item.variant})` : ''}
                        </td>
                        <td style={{ textAlign: 'center', padding: '6px 0' }}>{item.quantity}</td>
                        <td style={{ textAlign: 'right', padding: '6px 0' }}>₹{item.subtotal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '16px', fontWeight: 'bold', fontSize: '1.05rem', color: 'var(--accent)' }}>
                <span>Grand Total:</span>
                <span>₹{eyePreviewOrder.total_amount}</span>
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '10px' }}>
              {eyePreviewOrder.table_number !== 'Parcel' && (
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    const cleanTable = eyePreviewOrder.table_number.replace(/[A-D]$/, '');
                    setEyePreviewOrder(null);
                    setIsAdminMoveMode(true);
                    setAdminTapSourceTable({ table: cleanTable, section: eyePreviewOrder.section });
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: '4px', fontWeight: '600' }}
                >
                  <Move size={14} /> Move Table
                </button>
              )}
              <button
                className="btn btn-kot btn-sm"
                onClick={() => printKOTForOrder(eyePreviewOrder)}
              >
                <Printer size={15} /> Print KOT
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => setEyePreviewOrder(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- EDIT TABLE MODAL (SETTINGS TABLES & HALLS) -------------------- */}
      {editingTableObj && (
        <div className="modal-backdrop" style={{ zIndex: 2100 }} onClick={() => setEditingTableObj(null)}>
          <div className="modal-content" style={{ maxWidth: '420px', width: '90%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">Edit Table {editingTableObj.oldName}</h3>
              <button className="modal-close" onClick={() => setEditingTableObj(null)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', fontWeight: '600' }}>
                  Table Name / Number:
                </label>
                <input
                  type="text"
                  className="input-field"
                  value={editingTableObj.newName}
                  onChange={e => setEditingTableObj(prev => ({ ...prev, newName: e.target.value }))}
                  style={{ width: '100%', padding: '8px 12px' }}
                  autoFocus
                />
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.85rem', fontWeight: '600' }}>
                  Assign to Section / Floor:
                </label>
                <select
                  className="input-field"
                  value={editingTableObj.secName}
                  onChange={e => setEditingTableObj(prev => ({ ...prev, secName: e.target.value }))}
                  style={{ width: '100%', padding: '8px 12px' }}
                >
                  {getSectionsList().map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-secondary btn-sm" onClick={() => setEditingTableObj(null)}>Cancel</button>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => handleSaveEditTable(editingTableObj.oldName, editingTableObj.newName, editingTableObj.secName)}
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- TRANSFER DISH BETWEEN TABLES MODAL -------------------- */}
      {transferDishModal && (() => {
        const runningOrders = getRunningDiningOrders();
        const sourceOrder = runningOrders.find(o => o.id === transferDishModal.sourceOrderId) || runningOrders[0];
        const destOptions = getTransferDestOptions(sourceOrder);
        const selectedDest = destOptions.find(d => d.key === transferDishModal.destKey) || destOptions[0];
        const destOrder = selectedDest?.existingOrder || null;

        const preview = sourceOrder
          ? transferDishesBetweenOrders({
              sourceItems: sourceOrder.order_items || [],
              transferQtyMap: transferDishModal.qtyByIdx || {},
              destItems: destOrder?.order_items || [],
              products,
              destSection: selectedDest?.section || '',
              repriceToDestSection: Boolean(transferDishModal.repriceToDestSection) && selectedDest?.section !== sourceOrder.section,
            })
          : { movedItems: [], remainingSourceItems: [], movedSubtotal: 0, remainingSourceTotal: 0, newDestTotal: 0 };

        const srcOriginalTotal = sourceOrder ? Number(sourceOrder.total_amount || 0) : 0;
        const destOriginalTotal = destOrder ? Number(destOrder.total_amount || 0) : 0;

        return (
          <div
            className="modal-backdrop"
            style={{ zIndex: 1300 }}
            onClick={() => !isTransferringDish && setTransferDishModal(null)}
          >
            <div
              className="modal-content"
              style={{ maxWidth: '640px', width: '95%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: '22px' }}
              onClick={e => e.stopPropagation()}
            >
              <div className="modal-header" style={{ marginBottom: '12px', flexShrink: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ArrowLeftRight size={19} style={{ color: 'var(--primary)' }} />
                  <h3 className="modal-title" style={{ margin: 0 }}>Transfer Dish Between Tables</h3>
                </div>
                <button
                  type="button"
                  className="modal-close"
                  onClick={() => !isTransferringDish && setTransferDishModal(null)}
                >✕</button>
              </div>

              {!sourceOrder ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No running table orders available to transfer.
                </div>
              ) : (
                <>
                  {/* Source & Destination Table Selectors */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', flexShrink: 0 }}>
                    <div>
                      <label className="form-label">From Table (Running)</label>
                      <select
                        className="input-field"
                        value={sourceOrder.id}
                        onChange={e => {
                          const nextSrc = runningOrders.find(o => String(o.id) === String(e.target.value));
                          const nextDests = getTransferDestOptions(nextSrc);
                          setTransferDishModal({
                            sourceOrderId: nextSrc?.id || '',
                            qtyByIdx: {},
                            destKey: nextDests[0]?.key || '',
                          });
                        }}
                      >
                        {runningOrders.map(o => (
                          <option key={o.id} value={o.id}>
                            Table {o.table_number} ({o.section}) · ₹{o.total_amount}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="form-label">To Table</label>
                      <select
                        className="input-field"
                        value={selectedDest?.key || ''}
                        onChange={e => setTransferDishModal(prev => ({ ...prev, destKey: e.target.value }))}
                      >
                        {destOptions.map(opt => (
                          <option key={opt.key} value={opt.key}>
                            Table {opt.table} ({opt.section}) {opt.existingOrder ? `· Running ₹${opt.existingOrder.total_amount} (Merge)` : '· Available'}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Dishes Selection List */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '14px', marginBottom: '6px', flexShrink: 0 }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>
                      Select Dishes to Shift from Table {sourceOrder.table_number}
                    </span>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => {
                          const allMap = {};
                          (sourceOrder.order_items || []).forEach((it, idx) => {
                            allMap[idx] = Number(it.quantity || 0);
                          });
                          setTransferDishModal(prev => ({ ...prev, destKey: selectedDest?.key || '', qtyByIdx: allMap }));
                        }}
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => setTransferDishModal(prev => ({ ...prev, destKey: selectedDest?.key || '', qtyByIdx: {} }))}
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div style={{ flex: 1, overflowY: 'auto', minHeight: '140px', maxHeight: '280px', display: 'flex', flexDirection: 'column', gap: '7px', paddingRight: '2px' }}>
                    {(sourceOrder.order_items || []).map((item, idx) => {
                      const maxQty = Number(item.quantity || 0);
                      const chosenQty = Math.max(0, Math.min(maxQty, Number(transferDishModal.qtyByIdx?.[idx] || 0)));
                      const shiftAmt = Math.round((chosenQty * Number(item.rate || 0)) * 100) / 100;
                      return (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                            padding: '10px 12px',
                            borderRadius: '8px',
                            border: chosenQty > 0 ? '1.5px solid #0f766e' : '1px solid var(--border)',
                            background: chosenQty > 0 ? '#f0fdfa' : '#ffffff',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)' }}>
                              {item.product_name} {item.variant ? `(${item.variant})` : ''}
                            </div>
                            <div className="tabular-nums" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                              ₹{item.rate} each · On table: <strong>{maxQty}</strong>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                            <button
                              type="button"
                              className="cart-qty-btn"
                              disabled={chosenQty <= 0}
                              onClick={() =>
                                setTransferDishModal(prev => ({
                                  ...prev,
                                  destKey: selectedDest?.key || '',
                                  qtyByIdx: { ...prev.qtyByIdx, [idx]: Math.max(0, chosenQty - 1) },
                                }))
                              }
                            >
                              -
                            </button>
                            <span className="tabular-nums" style={{ minWidth: '40px', textAlign: 'center', fontWeight: 700, fontSize: '0.86rem' }}>
                              {chosenQty} / {maxQty}
                            </span>
                            <button
                              type="button"
                              className="cart-qty-btn"
                              disabled={chosenQty >= maxQty}
                              onClick={() =>
                                setTransferDishModal(prev => ({
                                  ...prev,
                                  destKey: selectedDest?.key || '',
                                  qtyByIdx: { ...prev.qtyByIdx, [idx]: Math.min(maxQty, chosenQty + 1) },
                                }))
                              }
                            >
                              +
                            </button>
                            <div className="tabular-nums" style={{ minWidth: '58px', textAlign: 'right', fontWeight: 700, color: chosenQty > 0 ? '#0f766e' : 'var(--text-muted)' }}>
                              ₹{shiftAmt}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {selectedDest && sourceOrder && selectedDest.section !== sourceOrder.section && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px', padding: '8px 12px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', fontSize: '0.8rem', fontWeight: 600, color: '#92400e', cursor: 'pointer', flexShrink: 0 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(transferDishModal.repriceToDestSection)}
                        onChange={(e) => setTransferDishModal(prev => ({ ...prev, repriceToDestSection: e.target.checked }))}
                      />
                      Recalculate shifted items from {sourceOrder.section} rates to {selectedDest.section} rates
                    </label>
                  )}

                  {/* Live Accurate Bill Preview */}
                  <div
                    className="tabular-nums"
                    style={{
                      marginTop: '12px',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      background: '#f8fafc',
                      border: '1px solid var(--border)',
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '10px',
                      fontSize: '0.82rem',
                      flexShrink: 0,
                    }}
                  >
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>Table {sourceOrder.table_number} Bill</div>
                      <div style={{ fontWeight: 700, marginTop: '2px' }}>
                        ₹{srcOriginalTotal} →{' '}
                        <span style={{ color: preview.remainingSourceItems.length === 0 ? '#64748b' : 'var(--text-main)' }}>
                          {preview.remainingSourceItems.length === 0 ? '₹0 (Becomes Available)' : `₹${preview.remainingSourceTotal}`}
                        </span>
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)' }}>
                        Table {selectedDest?.table || '-'} Bill
                      </div>
                      <div style={{ fontWeight: 700, marginTop: '2px', color: '#0f766e' }}>
                        ₹{destOriginalTotal} → ₹{preview.newDestTotal}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '14px', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setTransferDishModal(null)}
                      disabled={isTransferringDish}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => executeDishTransfer(selectedDest?.key)}
                      disabled={preview.movedItems.length === 0 || !selectedDest || isTransferringDish}
                    >
                      {isTransferringDish ? 'Transferring...' : `Confirm Transfer (₹${preview.movedSubtotal})`}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* -------------------- ADD/EDIT GROCERY MODAL -------------------- */}
      {showGroceryModal && (
        <div className="modal-backdrop" style={{ zIndex: 1000 }}>
          <div className="modal-content" style={{ maxWidth: '500px', width: '90%' }}>
            <div className="modal-header">
              <h3 className="modal-title">{editingGrocery ? 'Edit Raw Material' : 'Add Raw Material'}</h3>
              <button className="modal-close" onClick={() => {
                setShowGroceryModal(false);
                setEditingGrocery(null);
                setGroceryForm({ item_name: '', unit: 'kg', current_stock: '', threshold_red: '', threshold_yellow: '', grocery_group: 'Grocery' });
              }}>✕</button>
            </div>

            <form onSubmit={saveGrocery} style={{ marginTop: '10px' }}>
              <div className="form-group">
                <label className="form-label">Material Name</label>
                <input
                  type="text"
                  className="input-field"
                  value={groceryForm.item_name}
                  onChange={e => setGroceryForm({ ...groceryForm, item_name: e.target.value })}
                  required
                  placeholder="e.g. Tomato"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Unit of Measure</label>
                <select
                  className="input-field"
                  value={groceryForm.unit}
                  onChange={e => setGroceryForm({ ...groceryForm, unit: e.target.value })}
                >
                  <option value="kg">kg (Kilogram)</option>
                  <option value="unit">unit (Count)</option>
                  <option value="ltr">ltr (Liter)</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Grocery Group / Category</label>
                <select
                  className="input-field"
                  value={groceryForm.grocery_group}
                  onChange={e => setGroceryForm({ ...groceryForm, grocery_group: e.target.value })}
                >
                  {groceryGroups.map(group => (
                    <option key={group} value={group}>{group}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Current Stock</label>
                <input
                  type="number"
                  step="1"
                  className="input-field"
                  value={groceryForm.current_stock}
                  onChange={e => setGroceryForm({ ...groceryForm, current_stock: e.target.value })}
                  required
                  placeholder="e.g. 12"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Red Alert Threshold (Critical)</label>
                <input
                  type="number"
                  step="1"
                  className="input-field"
                  value={groceryForm.threshold_red}
                  onChange={e => setGroceryForm({ ...groceryForm, threshold_red: e.target.value })}
                  placeholder="e.g. 5"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Yellow Alert Threshold (Low)</label>
                <input
                  type="number"
                  step="1"
                  className="input-field"
                  value={groceryForm.threshold_yellow}
                  onChange={e => setGroceryForm({ ...groceryForm, threshold_yellow: e.target.value })}
                  placeholder="e.g. 15"
                />
              </div>
              <div className="modal-footer" style={{ borderTop: '1px solid var(--border)', paddingTop: '16px', marginTop: '16px', display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setShowGroceryModal(false);
                    setEditingGrocery(null);
                    setGroceryForm({ item_name: '', unit: 'kg', current_stock: '', threshold_red: '', threshold_yellow: '', grocery_group: 'Grocery' });
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* -------------------- PRINTABLE GROCERY LOW STOCK REPORT -------------------- */}
      {printGroceryData && (
        <div className="grocery-print-wrapper">
          <div className="print-report-header">
            <h2 className="print-report-title">{restaurantProfile.restaurant_name || 'Dominal Restaurant'}</h2>
            <h3 className="print-report-subtitle">Low Stock Inventory Report</h3>
            <div className="print-report-meta">
              <span>Date: {printGroceryData.date}</span>
              <span>Time: {printGroceryData.time}</span>
            </div>
          </div>
          <table className="print-report-table">
            <thead>
              <tr>
                <th>Item Name</th>
                <th>Category</th>
                <th>Current Stock</th>
                <th>Red Threshold</th>
                <th>Yellow Threshold</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {printGroceryData.items.map(item => {
                const col = getStatusColor(item);
                return (
                  <tr key={item.id}>
                    <td><strong>{item.item_name}</strong></td>
                    <td>{item.grocery_group || 'Grocery'}</td>
                    <td>{item.current_stock} {item.unit}</td>
                    <td>{item.threshold_red} {item.unit}</td>
                    <td>{item.threshold_yellow} {item.unit}</td>
                    <td>
                      <span className={col === 'red' ? 'print-status-red' : 'print-status-yellow'}>
                        {col === 'red' ? 'Critical (Red)' : 'Low Stock (Yellow)'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="print-report-footer">
            Generated by Dominal Cloud POS ({restaurantProfile.restaurant_name || 'Local PC'})
          </div>
        </div>
      )}

      <PasswordModal
        isOpen={isOwnerModalOpen}
        title="Owner Verification"
        onClose={() => {
          setIsOwnerModalOpen(false);
          setPendingTabName(null);
        }}
        onSubmit={() => {
          setIsOwnerUnlocked(true);
          setActiveTab(pendingTabName);
          if (pendingTabName === 'history') {
            fetchHistoryData();
          } else if (pendingTabName === 'revenue') {
            fetchRevenueData();
          } else if (pendingTabName === 'expenses') {
            fetchExpenses();
          } else if (pendingTabName === 'settings') {
            fetchSettings();
          }
          setIsOwnerModalOpen(false);
          setPendingTabName(null);
        }}
        correctPassword={ownerPassword}
        lockoutKey="chowpati_owner_lockout"
      />
      {networkAlert && (
        <div
          className={`network-alert-popup ${networkAlert.type}`}
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            padding: '16px 20px',
            borderRadius: '8px',
            background: networkAlert.type === 'error' ? 'var(--danger)' : '#10b981',
            color: '#ffffff',
            boxShadow: '0 10px 25px rgba(0, 0, 0, 0.25)',
            zIndex: 10009,
            display: 'flex',
            alignItems: 'center',
            animation: 'slideIn 0.3s ease-out',
            fontWeight: '600',
            fontSize: '0.95rem'
          }}
        >
          <span>{networkAlert.message}</span>
        </div>
      )}

      {showShortcutHelp && (
        <div className="modal-backdrop" style={{ zIndex: 1080 }} onClick={() => setShowShortcutHelp(false)}>
          <div className="modal-content" style={{ maxWidth: '860px', width: '92%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Layers size={20} /> Petpooja-Style Keyboard Navigation Reference
              </h3>
              <button className="modal-close" onClick={() => setShowShortcutHelp(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ padding: '18px 22px', maxHeight: '72vh', overflowY: 'auto' }}>
              <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 0, marginBottom: '14px' }}>
                Operate the entire POS without touching the mouse. Press <kbd className="key-badge">F1</kbd> or <kbd className="key-badge">Shift</kbd> + <kbd className="key-badge">?</kbd> anytime to open/close this guide.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '18px' }}>
                <div>
                  <h4 style={{ color: 'var(--accent)', borderBottom: '1px solid var(--border)', paddingBottom: '6px', marginBottom: '8px', fontSize: '0.92rem' }}>1. Global &amp; Sidebar Tabs</h4>
                  <table style={{ width: '100%', fontSize: '0.81rem', borderSpacing: '0 6px' }}>
                    <tbody>
                      <tr><td>Keyboard Reference Guide</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F1</kbd> / <kbd className="key-badge">Shift+?</kbd></td></tr>
                      <tr><td>Switch Primary Tabs (1–9)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Alt+1</kbd> … <kbd className="key-badge">Alt+9</kbd></td></tr>
                      <tr><td>Billing / Parcel / Completed</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Alt+B</kbd> / <kbd className="key-badge">Alt+P</kbd> / <kbd className="key-badge">Alt+O</kbd></td></tr>
                      <tr><td>Waiter &amp; KDS / Grocery / Expenses</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Alt+W</kbd> / <kbd className="key-badge">Alt+G</kbd> / <kbd className="key-badge">Alt+E</kbd></td></tr>
                      <tr><td>Reports / History / Settings</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Alt+R</kbd> / <kbd className="key-badge">Alt+H</kbd> / <kbd className="key-badge">Alt+S</kbd></td></tr>
                      <tr><td>Settings / Grocery Sub-Tabs</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Alt+←/→</kbd> or <kbd className="key-badge">[</kbd>/<kbd className="key-badge">]</kbd></td></tr>
                      <tr><td>Lock / Unlock Owner PIN</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Alt+L</kbd></td></tr>
                      <tr><td>Open New Parcel Directly</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Alt+N</kbd></td></tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h4 style={{ color: 'var(--accent)', borderBottom: '1px solid var(--border)', paddingBottom: '6px', marginBottom: '8px', fontSize: '0.92rem' }}>2. Tables Dashboard Controls</h4>
                  <table style={{ width: '100%', fontSize: '0.81rem', borderSpacing: '0 6px' }}>
                    <tbody>
                      <tr><td>Move Highlight Across Tables</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">↑ ↓ ← →</kbd></td></tr>
                      <tr><td>Open Highlighted Table / Parcel</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Enter</kbd></td></tr>
                      <tr><td>Jump by Table # (e.g. 1, 1A, 4)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">0–9</kbd> then <kbd className="key-badge">Enter</kbd></td></tr>
                      <tr><td>Takeaway (Bill + KOT)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F6</kbd></td></tr>
                      <tr><td>Transfer Dish Modal</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F7</kbd></td></tr>
                      <tr><td>Toggle Move Table Mode</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F8</kbd></td></tr>
                      <tr><td>Occupied Table: Print KOT / Bill Out</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">K</kbd> / <kbd className="key-badge">C</kbd> or <kbd className="key-badge">F9</kbd></td></tr>
                      <tr><td>Occupied Table: Preview / Cancel</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">V</kbd> / <kbd className="key-badge">Delete</kbd></td></tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h4 style={{ color: 'var(--accent)', borderBottom: '1px solid var(--border)', paddingBottom: '6px', marginBottom: '8px', fontSize: '0.92rem' }}>3. Ordering Screen (Petpooja Flow)</h4>
                  <table style={{ width: '100%', fontSize: '0.81rem', borderSpacing: '0 6px' }}>
                    <tbody>
                      <tr><td>Focus Dish Search / Serial Box</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F2</kbd> / <kbd className="key-badge">Ctrl+/</kbd></td></tr>
                      <tr><td>Exact Serial Fast-Add / Selected Add</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Enter</kbd></td></tr>
                      <tr><td>Move Highlight Across Dishes</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">↑ ↓ ← →</kbd></td></tr>
                      <tr><td>Cycle Left Categories</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">[</kbd> / <kbd className="key-badge">]</kbd> or <kbd className="key-badge">PgUp/PgDn</kbd></td></tr>
                      <tr><td>Diet Filter (All / Veg / Non-Veg / Cycle)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Alt+A/V/N/D</kbd></td></tr>
                      <tr><td>Last Cart Item Qty (+1 / -1 / Remove)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">+</kbd> / <kbd className="key-badge">-</kbd> / <kbd className="key-badge">Del</kbd></td></tr>
                      <tr><td>Cycle Portion Variant (Half/Full)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">/</kbd> or <kbd className="key-badge">\</kbd></td></tr>
                      <tr><td>Save Table (No KOT Print)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F3</kbd> / <kbd className="key-badge">Ctrl+S</kbd></td></tr>
                      <tr><td>Save &amp; Print KOT</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F4</kbd> / <kbd className="key-badge">Ctrl+K</kbd></td></tr>
                      <tr><td>Reprint KOT</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F5</kbd></td></tr>
                      <tr><td>Print Pre-Bill (Turns Red)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F8</kbd> / <kbd className="key-badge">Ctrl+P</kbd></td></tr>
                      <tr><td>Open Checkout / Bill Out</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F9</kbd> / <kbd className="key-badge">Ctrl+Enter</kbd></td></tr>
                      <tr><td>Instant Cash Settle &amp; Print</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F10</kbd></td></tr>
                      <tr><td>Back to Tables (Prompts Taken-Back KOT)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Esc</kbd></td></tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h4 style={{ color: 'var(--accent)', borderBottom: '1px solid var(--border)', paddingBottom: '6px', marginBottom: '8px', fontSize: '0.92rem' }}>4. Popups, Payments &amp; Reports</h4>
                  <table style={{ width: '100%', fontSize: '0.81rem', borderSpacing: '0 6px' }}>
                    <tbody>
                      <tr><td>Portion Popup: Select Size</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">F/Enter</kbd>, <kbd className="key-badge">H</kbd>, <kbd className="key-badge">1–4</kbd></td></tr>
                      <tr><td>Pre-Billed Red Popup: Edit / Settle</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">E</kbd> / <kbd className="key-badge">S / Enter</kbd></td></tr>
                      <tr><td>Cancel KOT Choice: Print KOT / Just Cancel</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">K / Enter</kbd> / <kbd className="key-badge">J</kbd></td></tr>
                      <tr><td>Checkout Payment Mode (1–5 / Alt+1–5)</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">1</kbd> Cash <kbd className="key-badge">2</kbd> UPI <kbd className="key-badge">3</kbd> Card <kbd className="key-badge">4</kbd> Split <kbd className="key-badge">5</kbd> NC</td></tr>
                      <tr><td>Checkout: Print Bill / Save / Cash</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Enter</kbd> / <kbd className="key-badge">Ctrl+S</kbd> / <kbd className="key-badge">F10</kbd></td></tr>
                      <tr><td>Waiter Request: Approve / Reject</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">Y</kbd> / <kbd className="key-badge">N</kbd></td></tr>
                      <tr><td>14-Report Hub: Navigate &amp; Export</td><td style={{ textAlign: 'right' }}><kbd className="key-badge">↑↓←→</kbd>, <kbd className="key-badge">Enter</kbd>, <kbd className="key-badge">1–9</kbd>, <kbd className="key-badge">Ctrl+E</kbd></td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary btn-sm" onClick={() => setShowShortcutHelp(false)}>Close Reference (Esc)</button>
            </div>
          </div>
        </div>
      )}
      {/* -------------------- ADMIN MOVE TABLE CONFIRMATION POPUP MODAL -------------------- */}
      {adminMoveModalData && (
        <div className="modal-overlay" style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10005,
          backdropFilter: 'blur(2px)'
        }}>
          <div style={{
            background: 'var(--bg-card)',
            padding: '24px',
            borderRadius: '16px',
            maxWidth: '420px',
            width: '90%',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.3)',
            textAlign: 'center',
            border: '1px solid var(--border)'
          }}>
            <div style={{ width: '52px', height: '52px', borderRadius: '50%', background: '#fef3c7', color: '#b45309', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px auto' }}>
              <ArrowLeftRight size={26} />
            </div>

            <h3 style={{ fontSize: '1.25rem', margin: '0 0 8px 0', color: 'var(--text-main)', fontWeight: '700' }}>
              Move Table Confirmation
            </h3>

            <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: '0 0 16px 0' }}>
              Are you sure you want to move this active order?
            </p>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-around',
              background: 'var(--bg-panel)',
              padding: '14px',
              borderRadius: '12px',
              border: '1px solid var(--border)',
              marginBottom: '16px'
            }}>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>From Table</div>
                <div style={{ fontWeight: '700', fontSize: '1.15rem', color: '#dc2626', marginTop: '2px' }}>
                  Table {adminMoveModalData.sourceTable}
                </div>
                <span style={{ fontSize: '0.75rem', background: '#fee2e2', color: '#991b1b', padding: '2px 6px', borderRadius: '4px', fontWeight: '600' }}>
                  {adminMoveModalData.sourceSection}
                </span>
              </div>

              <ArrowRight size={20} style={{ color: 'var(--text-muted)' }} />

              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>To Table</div>
                <div style={{ fontWeight: '700', fontSize: '1.15rem', color: '#16a34a', marginTop: '2px' }}>
                  Table {adminMoveModalData.destTable}
                </div>
                <span style={{ fontSize: '0.75rem', background: adminMoveModalData.isDestOccupied ? '#fef08a' : '#dcfce7', color: adminMoveModalData.isDestOccupied ? '#854d0e' : '#166534', padding: '2px 6px', borderRadius: '4px', fontWeight: '600' }}>
                  {adminMoveModalData.destSection} {adminMoveModalData.isDestOccupied ? '(Merge)' : '(Free)'}
                </span>
              </div>
            </div>

            {adminMoveModalData.isDestOccupied && (
              <div style={{ fontSize: '0.8rem', background: '#fef3c7', color: '#92400e', padding: '8px 12px', borderRadius: '8px', marginBottom: '12px', textAlign: 'left' }}>
                <strong>Note:</strong> Table {adminMoveModalData.destTable} ({adminMoveModalData.destSection}) is currently occupied. Moving will add/merge the order items into Table {adminMoveModalData.destTable}.
              </div>
            )}

            {adminMoveModalData.sourceSection !== adminMoveModalData.destSection && (
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', borderRadius: '8px', background: '#f8fafc', border: '1px solid var(--border)', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '14px', textAlign: 'left', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(adminMoveModalData.repriceToDestSection)}
                  onChange={(e) => setAdminMoveModalData(prev => ({ ...prev, repriceToDestSection: e.target.checked }))}
                />
                <span>Recalculate bill items from {adminMoveModalData.sourceSection} to {adminMoveModalData.destSection} section rates</span>
              </label>
            )}

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <button
                className="btn btn-secondary"
                style={{ flex: 1, padding: '10px 16px' }}
                onClick={() => setAdminMoveModalData(null)}
                disabled={isExecutingAdminMove}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                style={{ flex: 1 }}
                onClick={confirmAdminMoveTable}
                disabled={isExecutingAdminMove}
              >
                {isExecutingAdminMove ? 'Moving...' : 'Move Table'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- PRE-BILLED RED TABLE ACTION MODAL -------------------- */}
      {preBilledTablePrompt?.order && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1200 }}
          onClick={() => setPreBilledTablePrompt(null)}
        >
          <div className="modal-content" style={{ maxWidth: '410px', padding: '24px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, background: '#dc2626', color: '#fff', padding: '3px 8px', borderRadius: '6px' }}>
                  PRE-BILLED
                </span>
                <h3 className="modal-title" style={{ margin: 0 }}>
                  Table {preBilledTablePrompt.table} ({preBilledTablePrompt.section})
                </h3>
              </div>
              <button type="button" className="modal-close" onClick={() => setPreBilledTablePrompt(null)}>✕</button>
            </div>

            <div style={{ background: '#fff1f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '12px 14px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#991b1b' }}>
                  Token #{preBilledTablePrompt.order.token_number}
                </div>
                {preBilledTablePrompt.order.customer_name && (
                  <div style={{ fontSize: '0.78rem', color: '#7f1d1d', marginTop: '2px' }}>
                    Guest: {preBilledTablePrompt.order.customer_name} {preBilledTablePrompt.order.customer_phone ? `(${preBilledTablePrompt.order.customer_phone})` : ''}
                  </div>
                )}
              </div>
              <div className="tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 800, color: '#b91c1c' }}>
                ₹{preBilledTablePrompt.order.total_amount}
              </div>
            </div>

            <p style={{ margin: '0 0 16px 0', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
              A Pre-Bill has been printed for this table. Choose whether to edit items or proceed to settle payment:
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => openPreBilledEdit(preBilledTablePrompt.order, preBilledTablePrompt.table, preBilledTablePrompt.section)}
              >
                <Edit2 size={14} /> Edit Order (E)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                autoFocus
                onClick={() => openPreBilledSettle(preBilledTablePrompt.order)}
              >
                <CreditCard size={14} /> Settle Bill (S)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- PORTION SELECTOR POPUP (DYNAMIC ALL PORTIONS) -------------------- */}
      {portionPickerState?.product && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1200 }}
          onClick={() => setPortionPickerState(null)}
        >
          <div className="modal-content portion-modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FoodTypeMark type={portionPickerState.product.food_type} />
                <h3 className="modal-title" style={{ margin: 0, fontSize: '1.08rem' }}>
                  {portionPickerState.product.name}
                </h3>
                <span className="tabular-nums" style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', background: '#f1f5f9', padding: '2px 7px', borderRadius: '5px' }}>
                  {portionPickerState.product.serial_number}
                </span>
              </div>
              <button type="button" className="modal-close" onClick={() => setPortionPickerState(null)}>✕</button>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Select portion size to add to order{portionPickerState.sectionName ? ` (${portionPickerState.sectionName} Rate)` : ''}:
            </div>
            <div className="portion-choice-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
              {getDishPortions(portionPickerState.product, portionPickerState.sectionName || '').map((por, idx) => (
                <button
                  key={por.key}
                  type="button"
                  className="portion-choice-btn"
                  onClick={() => confirmPortionSelection(por.key)}
                >
                  <span className="portion-choice-title">{por.label}</span>
                  <span className="portion-choice-price">₹{por.rate}</span>
                  <span className="portion-choice-hint">
                    Press {por.key === 'Full' ? 'F / Enter' : por.key === 'Half' ? 'H' : idx + 1}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* -------------------- ADD / EDIT DISH MODAL (SETTINGS) -------------------- */}
      {isDishModalOpen && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1200 }}
          onClick={() => setIsDishModalOpen(false)}
        >
          <div className="modal-content" style={{ maxWidth: '520px', padding: '24px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '14px' }}>
              <h3 className="modal-title" style={{ margin: 0 }}>
                {editingProduct ? `Edit Dish ${editingProduct.serial_number}` : 'Add New Dish'}
              </h3>
              <button type="button" className="modal-close" onClick={() => setIsDishModalOpen(false)}>✕</button>
            </div>

            <form onSubmit={saveProduct} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: '10px' }}>
                <div>
                  <label className="form-label">Dish Name</label>
                  <input
                    type="text"
                    className="input-field"
                    value={productForm.name}
                    onChange={e => setProductForm({ ...productForm, name: e.target.value })}
                    required
                    autoFocus
                    placeholder="e.g. Paneer Tikka Masala"
                  />
                </div>
                <div>
                  <label className="form-label">Serial #</label>
                  <input
                    type="text"
                    className="input-field tabular-nums"
                    value={productForm.serial_number}
                    onChange={e => setProductForm({ ...productForm, serial_number: e.target.value })}
                    required
                    placeholder="151"
                  />
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <label className="form-label" style={{ margin: 0 }}>Category</label>
                  <button
                    type="button"
                    onClick={() => setShowModalQuickDept(v => !v)}
                    style={{ border: 'none', background: 'transparent', color: 'var(--primary)', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                  >
                    {showModalQuickDept ? 'Cancel' : '+ New Category'}
                  </button>
                </div>
                {showModalQuickDept ? (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="e.g. South Indian, Fast Food"
                      value={modalQuickDeptInput}
                      onChange={e => setModalQuickDeptInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-dark btn-sm"
                      onClick={() => {
                        const created = addDepartment(modalQuickDeptInput);
                        if (created) {
                          setProductForm(prev => ({ ...prev, department: created }));
                          setModalQuickDeptInput('');
                          setShowModalQuickDept(false);
                        }
                      }}
                    >
                      Create
                    </button>
                  </div>
                ) : (
                  <select
                    className="input-field"
                    value={productForm.department || 'General'}
                    onChange={e => setProductForm({ ...productForm, department: e.target.value })}
                  >
                    {departmentsList.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="form-label" style={{ marginBottom: '6px', display: 'block' }}>Dietary Food Type</label>
                <div className="diet-filter-bar" style={{ display: 'inline-flex' }}>
                  {['Veg', 'Non-Veg', 'Egg'].map(opt => {
                    const cls = opt === 'Veg' ? 'diet-pill-veg' : opt === 'Non-Veg' ? 'diet-pill-nonveg' : 'diet-pill-egg';
                    return (
                      <button
                        key={opt}
                        type="button"
                        className={`diet-filter-pill ${cls} ${productForm.food_type === opt ? 'active' : ''}`}
                        onClick={() => setProductForm({ ...productForm, food_type: opt })}
                      >
                        <FoodTypeMark type={opt} />
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="form-label" style={{ marginBottom: '6px', display: 'block' }}>Portion &amp; Pricing</label>
                <div style={{ display: 'flex', gap: '16px', marginBottom: '8px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', fontSize: '0.86rem' }}>
                    <input
                      type="radio"
                      name="modalPricingMode"
                      checked={pricingMode === 'single'}
                      onChange={() => {
                        setPricingMode('single');
                        setProductForm(prev => ({ ...prev, rate_half: '' }));
                      }}
                      style={{ marginRight: '6px' }}
                    />
                    Single Price
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', fontSize: '0.86rem' }}>
                    <input
                      type="radio"
                      name="modalPricingMode"
                      checked={pricingMode === 'double'}
                      onChange={() => setPricingMode('double')}
                      style={{ marginRight: '6px' }}
                    />
                    Half &amp; Full Plate
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: pricingMode === 'double' ? '1fr 1fr' : '1fr', gap: '10px' }}>
                  <div>
                    <label className="form-label">{pricingMode === 'single' ? 'Rate (₹)' : 'Full Plate Rate (₹)'}</label>
                    <input
                      type="number"
                      className="input-field"
                      value={productForm.rate_full}
                      onChange={e => setProductForm({ ...productForm, rate_full: e.target.value })}
                      required
                      placeholder="e.g. 240"
                    />
                  </div>
                  {pricingMode === 'double' && (
                    <div>
                      <label className="form-label">Half Plate Rate (₹)</label>
                      <input
                        type="number"
                        className="input-field"
                        value={productForm.rate_half}
                        onChange={e => setProductForm({ ...productForm, rate_half: e.target.value })}
                        required
                        placeholder="e.g. 140"
                      />
                    </div>
                  )}
                </div>

                {/* Optional 2 Custom Key/Value Portions (Goal 7) */}
                <div style={{ marginTop: '10px', padding: '10px', borderRadius: '8px', background: '#f8fafc', border: '1px dashed var(--border)' }}>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>
                    Optional Extra Portion Sizes (Up to 2 · Key &amp; Rate)
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: '8px', marginBottom: '6px' }}>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Option 1 Name (e.g. Family / Quarter)"
                      value={productForm.custom1_label || ''}
                      onChange={e => setProductForm({ ...productForm, custom1_label: e.target.value })}
                      style={{ padding: '6px 8px', fontSize: '0.82rem' }}
                    />
                    <input
                      type="number"
                      min="1"
                      className="input-field"
                      placeholder="₹ Rate"
                      value={productForm.custom1_rate || ''}
                      onChange={e => setProductForm({ ...productForm, custom1_rate: e.target.value })}
                      style={{ padding: '6px 8px', fontSize: '0.82rem' }}
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: '8px' }}>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Option 2 Name (e.g. Jumbo / Medium)"
                      value={productForm.custom2_label || ''}
                      onChange={e => setProductForm({ ...productForm, custom2_label: e.target.value })}
                      style={{ padding: '6px 8px', fontSize: '0.82rem' }}
                    />
                    <input
                      type="number"
                      min="1"
                      className="input-field"
                      placeholder="₹ Rate"
                      value={productForm.custom2_rate || ''}
                      onChange={e => setProductForm({ ...productForm, custom2_rate: e.target.value })}
                      style={{ padding: '6px 8px', fontSize: '0.82rem' }}
                    />
                  </div>
                </div>
              </div>

                {/* Optional Section Rate Overrides inside Dish Modal */}
                <div style={{ marginTop: '10px', padding: '10px', borderRadius: '8px', background: '#f0fdfa', border: '1px dashed #99f6e4' }}>
                  <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#0f766e', marginBottom: '6px' }}>
                    Optional Section Rate Overrides (Leave blank to use Base Rate)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                    {Array.from(new Set([...getSectionsList(), 'Parcel', 'Takeaway'])).map(sec => {
                      const ov = productForm.section_rates?.[sec] || {};
                      const updateSecField = (field, val) => {
                        const num = val === '' ? '' : Number(val);
                        setProductForm(prev => {
                          const nextRates = { ...(prev.section_rates || {}) };
                          const secObj = { ...(nextRates[sec] || {}) };
                          if (num === '' || !Number.isFinite(num) || num <= 0) delete secObj[field];
                          else secObj[field] = num;
                          if (Object.keys(secObj).length === 0) delete nextRates[sec];
                          else nextRates[sec] = secObj;
                          return { ...prev, section_rates: nextRates };
                        });
                      };
                      return (
                        <div key={sec} style={{ display: 'grid', gridTemplateColumns: '95px 1fr 1fr', gap: '6px', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#134e4a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sec}</span>
                          <input
                            type="number"
                            min="1"
                            className="input-field tabular-nums"
                            placeholder={`Full ₹${productForm.rate_full || '-'}`}
                            value={ov.rate_full ?? ''}
                            onChange={e => updateSecField('rate_full', e.target.value)}
                            style={{ padding: '4px 6px', fontSize: '0.76rem', margin: 0 }}
                          />
                          {pricingMode === 'double' ? (
                            <input
                              type="number"
                              min="1"
                              className="input-field tabular-nums"
                              placeholder={`Half ₹${productForm.rate_half || '-'}`}
                              value={ov.rate_half ?? ''}
                              onChange={e => updateSecField('rate_half', e.target.value)}
                              style={{ padding: '4px 6px', fontSize: '0.76rem', margin: 0 }}
                            />
                          ) : <div />}
                        </div>
                      );
                    })}
                  </div>
                </div>

              <div style={{ display: 'flex', gap: '20px', paddingTop: '4px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '7px', cursor: 'pointer', fontSize: '0.86rem' }}>
                  <input
                    type="checkbox"
                    checked={productForm.is_best_selling}
                    onChange={e => setProductForm({ ...productForm, is_best_selling: e.target.checked })}
                  />
                  Pin to Best Sellers
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '7px', cursor: 'pointer', fontSize: '0.86rem' }}>
                  <input
                    type="checkbox"
                    checked={productForm.print_kot !== false}
                    onChange={e => setProductForm({ ...productForm, print_kot: e.target.checked })}
                  />
                  Print Kitchen KOT
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px', paddingTop: '12px', borderTop: '1px solid var(--border)' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setIsDishModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  {editingProduct ? 'Save Dish Changes' : 'Add Dish to Menu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* -------------------- DELETE CATEGORY POP-UP & CONFIRMATION POP-UP -------------------- */}
      {categoryDeleteModal && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1250 }}
          onClick={() => setCategoryDeleteModal(null)}
        >
          <div className="modal-content" style={{ maxWidth: '410px', padding: '24px' }} onClick={e => e.stopPropagation()}>
            {categoryDeleteModal.step === 1 ? (
              <>
                <div className="modal-header" style={{ marginBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#fee2e2', color: '#dc2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Trash2 size={17} />
                    </span>
                    <h3 className="modal-title" style={{ margin: 0, fontSize: '1.05rem' }}>
                      Delete Category
                    </h3>
                  </div>
                  <button type="button" className="modal-close" onClick={() => setCategoryDeleteModal(null)}>✕</button>
                </div>

                <div style={{ fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
                  Selected category: <strong>&ldquo;{categoryDeleteModal.name}&rdquo;</strong>
                </div>
                <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '8px', background: '#f8fafc', border: '1px solid var(--border)', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  {categoryDeleteModal.count > 0
                    ? `${categoryDeleteModal.count} dish(es) inside this category will be moved safely to "General" (no dishes will be deleted).`
                    : 'This empty category will be permanently removed from Menu & Billing.'}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setCategoryDeleteModal(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => setCategoryDeleteModal(prev => (prev ? { ...prev, step: 2 } : null))}
                  >
                    <Trash2 size={14} /> Delete Category
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="modal-header" style={{ marginBottom: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #fecaca' }}>
                      <AlertTriangle size={18} />
                    </span>
                    <h3 className="modal-title" style={{ margin: 0, fontSize: '1.05rem', color: '#b91c1c' }}>
                      Final Confirmation
                    </h3>
                  </div>
                  <button type="button" className="modal-close" onClick={() => setCategoryDeleteModal(null)}>✕</button>
                </div>

                <p style={{ margin: '6px 0 0 0', fontSize: '0.88rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
                  Are you sure you want to permanently remove the <strong>&ldquo;{categoryDeleteModal.name}&rdquo;</strong> category?
                </p>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setCategoryDeleteModal(null)}
                  >
                    No, Keep Category
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => removeDepartment(categoryDeleteModal.name)}
                  >
                    Yes, Confirm Delete
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* -------------------- DELETE DISH CONFIRMATION POP-UP -------------------- */}
      {dishDeleteModal && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1250 }}
          onClick={() => setDishDeleteModal(null)}
        >
          <div className="modal-content" style={{ maxWidth: '410px', padding: '24px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#fee2e2', color: '#dc2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Trash2 size={17} />
                </span>
                <h3 className="modal-title" style={{ margin: 0, fontSize: '1.05rem', color: '#b91c1c' }}>
                  Delete Dish?
                </h3>
              </div>
              <button type="button" className="modal-close" onClick={() => setDishDeleteModal(null)}>✕</button>
            </div>

            <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#f8fafc', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <FoodTypeMark type={dishDeleteModal.food_type} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-main)' }}>
                    {dishDeleteModal.serial_number} · {dishDeleteModal.name}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {dishDeleteModal.department || 'General'}
                  </div>
                </div>
              </div>
              <div className="tabular-nums" style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-main)', flexShrink: 0 }}>
                ₹{dishDeleteModal.rate_full}{dishDeleteModal.rate_half ? ` / ₹${dishDeleteModal.rate_half}` : ''}
              </div>
            </div>

            <p style={{ margin: '12px 0 0 0', fontSize: '0.86rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Are you sure you want to remove this dish from your POS menu?
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDishDeleteModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => deleteProduct(dishDeleteModal)}
              >
                <Trash2 size={14} /> Yes, Delete Dish
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- MULTI-DISH BULK DELETE CONFIRMATION MODAL -------------------- */}
      {bulkDishDeleteModal && bulkDishDeleteModal.length > 0 && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1260 }}
          onClick={() => setBulkDishDeleteModal(null)}
        >
          <div className="modal-content" style={{ maxWidth: '460px', padding: '24px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#fee2e2', color: '#dc2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Trash2 size={17} />
                </span>
                <h3 className="modal-title" style={{ margin: 0, fontSize: '1.05rem', color: '#b91c1c' }}>
                  Delete {bulkDishDeleteModal.length} Selected Dishes?
                </h3>
              </div>
              <button type="button" className="modal-close" onClick={() => setBulkDishDeleteModal(null)}>✕</button>
            </div>

            <div style={{ maxHeight: '180px', overflowY: 'auto', borderRadius: '8px', background: '#f8fafc', border: '1px solid var(--border)', padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {bulkDishDeleteModal.map(d => (
                <div key={d.id} className="tabular-nums" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.84rem', borderBottom: '1px dashed var(--border)', paddingBottom: '4px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                    <FoodTypeMark type={d.food_type} />
                    <span style={{ fontWeight: 700, color: 'var(--text-muted)' }}>{d.serial_number}</span>
                    <span style={{ fontWeight: 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
                  </div>
                  <span style={{ fontWeight: 700, flexShrink: 0 }}>₹{d.rate_full}</span>
                </div>
              ))}
            </div>

            <p style={{ margin: '12px 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Confirm removing these <strong>{bulkDishDeleteModal.length}</strong> dishes permanently from your POS menu?
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setBulkDishDeleteModal(null)}
              >
                Cancel (Esc)
              </button>
              <button
                type="button"
                className="btn btn-danger"
                autoFocus
                onClick={() => deleteSelectedProducts(bulkDishDeleteModal)}
              >
                <Trash2 size={14} /> Yes, Delete {bulkDishDeleteModal.length} Dishes (Enter)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
