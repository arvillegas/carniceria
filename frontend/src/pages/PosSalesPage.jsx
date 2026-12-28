import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  CheckCircle2,
  AlertTriangle,
  Printer,
  User,
  History,
  XCircle,
  Beef,
  Package,
  CreditCard,
  Banknote,
  ArrowRightLeft,
  ChevronUp,
  X,
  Tag,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useVoiceAgent } from '../context/VoiceAgentContext';
import { formatCurrency, formatNumber, formatDateTime } from '../utils/format';
import { getBestUnitPricing, getDisplayOfferForProduct, formatOfferBadge } from '../utils/pricing';
import Modal from '../components/Modal';

export default function PosSalesPage() {
  const { refreshAlerts } = useAuth();
  const { registerPosBridge } = useVoiceAgent();
  const [activeTab, setActiveTab] = useState('pos'); // 'pos' | 'history'

  // POS state
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [activeOffers, setActiveOffers] = useState([]);
  const [mainGroup, setMainGroup] = useState('Todos'); // 'Todos' | 'Res' | 'Cerdo' | 'Varios'
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState([]); // [{ product, quantity, forceWholesale?: boolean }]
  const [selectedCustomerId, setSelectedCustomerId] = useState(''); // Optional! Default = Público General
  const [paymentMethod, setPaymentMethod] = useState('Efectivo');
  const [discount, setDiscount] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [receiptSale, setReceiptSale] = useState(null);

  // Mobile/Tablet Floating Cart Sheet state
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // History state
  const [salesHistory, setSalesHistory] = useState([]);
  const [historySearch, setHistorySearch] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadCatalogs = async () => {
    try {
      const [pRes, cRes, oRes] = await Promise.all([
        api.get('/products'),
        api.get('/customers'),
        api.get('/offers/active'),
      ]);
      setProducts(pRes.data);
      setCustomers(cRes.data);
      setActiveOffers(oRes.data);
    } catch (err) {
      console.error(err);
    }
  };

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const { data } = await api.get('/sales', { params: { search: historySearch || undefined } });
      setSalesHistory(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadCatalogs();
  }, []);

  useEffect(() => {
    if (activeTab === 'history') loadHistory();
  }, [activeTab]);

  const selectedCustomer = useMemo(() => {
    if (!selectedCustomerId) return null;
    return customers.find((c) => String(c.id) === String(selectedCustomerId)) || null;
  }, [selectedCustomerId, customers]);

  const selectedCustomerName = selectedCustomer ? selectedCustomer.name : 'Público General';

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (mainGroup !== 'Todos') {
        if (mainGroup === 'Varios') {
          if (p.category !== 'Varios' && p.main_group !== 'Productos Extras') return false;
        } else if (p.category !== mainGroup && p.main_group !== mainGroup) {
          return false;
        }
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, mainGroup, search]);

  // Enriched cart lines with live Offer & Wholesale pricing!
  const pricedCart = useMemo(() => {
    return cart.map((item) => {
      const pricing = getBestUnitPricing(item.product, item.quantity, {
        customer: selectedCustomer,
        activeOffers,
        forceWholesale: Boolean(item.forceWholesale),
      });
      const lineTotal = Number((item.quantity * pricing.unitPrice).toFixed(2));
      const lineSavings = Number((item.quantity * pricing.savingsPerUnit).toFixed(2));
      return { ...item, pricing, lineTotal, lineSavings };
    });
  }, [cart, selectedCustomer, activeOffers]);

  const subtotal = useMemo(() => pricedCart.reduce((acc, item) => acc + item.lineTotal, 0), [pricedCart]);
  const totalAutoSavings = useMemo(() => pricedCart.reduce((acc, item) => acc + item.lineSavings, 0), [pricedCart]);
  const discValue = Math.min(subtotal, Math.max(0, Number(discount || 0)));
  const total = Math.max(0, subtotal - discValue);
  const paidNum = amountPaid !== '' ? Number(amountPaid) : total;
  const change = Math.max(0, paidNum - total);

  const addToCart = (product) => {
    setError('');
    if (product.stock <= 0) {
      setError(`"${product.name}" no tiene stock disponible.`);
      return;
    }
    const step = product.unit === 'kg' ? 0.5 : 1;
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        const nextQty = Number((existing.quantity + step).toFixed(3));
        if (nextQty > product.stock) {
          setError(`Stock máximo disponible para ${product.name}: ${product.stock} ${product.unit}`);
          return prev;
        }
        return prev.map((i) => (i.product.id === product.id ? { ...i, quantity: nextQty } : i));
      }
      const initialQty = Math.min(product.stock, 1);
      return [...prev, { product, quantity: initialQty, forceWholesale: false }];
    });
  };

  const updateCartQty = (productId, newQty) => {
    const qty = Number(newQty);
    if (isNaN(qty)) return;
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          if (qty <= 0) return null;
          if (qty > item.product.stock) {
            setError(`Solo hay ${item.product.stock} ${item.product.unit} de ${item.product.name}`);
            return { ...item, quantity: item.product.stock };
          }
          setError('');
          return { ...item, quantity: Number(qty.toFixed(3)) };
        })
        .filter(Boolean)
    );
  };

  const toggleItemWholesale = (productId) => {
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId ? { ...item, forceWholesale: !item.forceWholesale } : item
      )
    );
  };

  const removeFromCart = (productId) => {
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
  };

  // Live refs so Suprema voice agent always reads/writes fresh POS state
  const stateRef = useRef({});
  stateRef.current = {
    products,
    customers,
    activeOffers,
    selectedCustomer,
    cart,
    pricedCart,
    selectedCustomerId,
    paymentMethod,
    discount,
    amountPaid,
    notes,
    subtotal,
    discValue,
    total,
    change,
  };

  useEffect(() => {
    const computeTotal = (nextCart, nextDisc) => {
      const s = stateRef.current;
      const sub = nextCart.reduce((acc, i) => {
        const pr = getBestUnitPricing(i.product, i.quantity, {
          customer: s.selectedCustomer,
          activeOffers: s.activeOffers,
          forceWholesale: Boolean(i.forceWholesale),
        });
        return acc + i.quantity * pr.unitPrice;
      }, 0);
      const d = Math.min(sub, Math.max(0, Number(nextDisc || 0)));
      return Number(Math.max(0, sub - d).toFixed(2));
    };

    const bridge = {
      getProducts: () => stateRef.current.products,
      getCustomers: () => stateRef.current.customers,
      getSnapshot: () => ({
        cart: stateRef.current.cart,
        subtotal: stateRef.current.subtotal,
        discount: stateRef.current.discValue,
        total: stateRef.current.total,
        paymentMethod: stateRef.current.paymentMethod,
        amountPaid: stateRef.current.amountPaid,
        change: stateRef.current.change,
      }),
      addItemByVoice: (prodInput, qty) => {
        const liveProd = stateRef.current.products.find((p) => p.id === prodInput.id) || prodInput;
        const q = Number(Number(qty).toFixed(3));
        if (!liveProd || liveProd.stock <= 0) {
          return { ok: false, error: `${liveProd?.name || 'Ese producto'} no tiene stock disponible.` };
        }
        const currentCart = stateRef.current.cart;
        const existing = currentCart.find((i) => i.product.id === liveProd.id);
        const nextQty = existing ? Number((existing.quantity + q).toFixed(3)) : q;
        if (nextQty > liveProd.stock) {
          return {
            ok: false,
            error: `Stock insuficiente para ${liveProd.name}. Solo hay ${liveProd.stock} ${liveProd.unit}.`,
          };
        }
        const nextCart = existing
          ? currentCart.map((i) => (i.product.id === liveProd.id ? { ...i, product: liveProd, quantity: nextQty } : i))
          : [...currentCart, { product: liveProd, quantity: nextQty, forceWholesale: false }];
        setActiveTab('pos');
        setError('');
        setCart(nextCart);
        stateRef.current.cart = nextCart;
        return { ok: true, newTotal: computeTotal(nextCart, stateRef.current.discount) };
      },
      removeItemByVoice: (productId) => {
        const nextCart = stateRef.current.cart.filter((i) => i.product.id !== productId);
        setCart(nextCart);
        stateRef.current.cart = nextCart;
        return { newTotal: computeTotal(nextCart, stateRef.current.discount) };
      },
      clearCartByVoice: () => {
        setCart([]);
        stateRef.current.cart = [];
      },
      setCustomerByVoice: (custId) => {
        setSelectedCustomerId(custId ? String(custId) : '');
      },
      setDiscountByVoice: (disc) => {
        const dStr = String(Math.max(0, Number(disc || 0)));
        setDiscount(dStr);
        return { newTotal: computeTotal(stateRef.current.cart, dStr) };
      },
      setPaymentByVoice: (method, amt) => {
        setPaymentMethod(method);
        const amtStr = amt !== '' && amt !== null && amt !== undefined ? String(amt) : '';
        setAmountPaid(amtStr);
        const curTotal = stateRef.current.total;
        const paid = amtStr !== '' ? Number(amtStr) : curTotal;
        return { total: curTotal, change: Number(Math.max(0, paid - curTotal).toFixed(2)) };
      },
      checkoutByVoice: async () => {
        const s = stateRef.current;
        if (!s.pricedCart.length) return { ok: false, error: 'El carrito está vacío.' };
        setSubmitting(true);
        setError('');
        try {
          const payload = {
            customer_id: s.selectedCustomerId ? Number(s.selectedCustomerId) : null,
            items: s.pricedCart.map((i) => ({
              product_id: i.product.id,
              quantity: i.quantity,
              unit_price: i.pricing.unitPrice,
              original_price: i.pricing.originalPrice,
              pricing_tier: i.pricing.tier,
              offer_name: i.pricing.offerName,
            })),
            discount: s.discValue,
            payment_method: s.paymentMethod,
            amount_paid: s.paymentMethod === 'Efectivo' && s.amountPaid !== '' ? Number(s.amountPaid) : s.total,
            notes: s.notes || 'Venta registrada con Suprema Voz',
          };
          const { data } = await api.post('/sales', payload);
          setMobileCartOpen(false);
          setReceiptSale(data);
          setCart([]);
          setSelectedCustomerId('');
          setDiscount('');
          setAmountPaid('');
          setNotes('');
          await Promise.all([loadCatalogs(), refreshAlerts()]);
          return { ok: true, sale: data };
        } catch (err) {
          const msg = err.response?.data?.error || 'Error al procesar la venta.';
          setError(msg);
          return { ok: false, error: msg };
        } finally {
          setSubmitting(false);
        }
      },
    };

    return registerPosBridge(bridge);
  }, [registerPosBridge, refreshAlerts]);

  const handleCompleteSale = async () => {
    if (pricedCart.length === 0) return;
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
        items: pricedCart.map((i) => ({
          product_id: i.product.id,
          quantity: i.quantity,
          unit_price: i.pricing.unitPrice,
          original_price: i.pricing.originalPrice,
          pricing_tier: i.pricing.tier,
          offer_name: i.pricing.offerName,
        })),
        discount: discValue,
        payment_method: paymentMethod,
        amount_paid: paymentMethod === 'Efectivo' && amountPaid !== '' ? Number(amountPaid) : total,
        notes,
      };
      const { data } = await api.post('/sales', payload);
      setMobileCartOpen(false);
      setReceiptSale(data);
      setCart([]);
      setSelectedCustomerId('');
      setDiscount('');
      setAmountPaid('');
      setNotes('');
      await Promise.all([loadCatalogs(), refreshAlerts()]);
    } catch (err) {
      setError(err.response?.data?.error || 'Error al procesar la venta.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewSaleDetail = async (saleId) => {
    try {
      const { data } = await api.get(`/sales/${saleId}`);
      setReceiptSale(data);
    } catch (err) {
      console.error(err);
    }
  };

  const handleCancelSale = async (sale) => {
    if (!window.confirm(`¿Cancelar la venta ${sale.folio} y devolver los productos al inventario?`)) return;
    try {
      await api.post(`/sales/${sale.id}/cancel`);
      await Promise.all([loadHistory(), loadCatalogs(), refreshAlerts()]);
    } catch (err) {
      alert(err.response?.data?.error || 'Error al cancelar venta');
    }
  };

  // Shared Cart Body used both in Desktop Sticky Panel and Mobile/Tablet Slide-Up Drawer
  const renderCartBody = (isDrawer = false) => (
    <div className={`flex flex-col ${isDrawer ? 'h-full' : ''}`}>
      {/* Header */}
      <div className="px-5 py-3.5 bg-[#0A0A0A] text-white flex items-center justify-between border-b border-[#E5A93C]/40 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-gradient-to-br from-[#F5C84C] to-[#C8841E]">
            <ShoppingCart className="w-4 h-4 text-[#080808] stroke-[2.5]" />
          </div>
          <div>
            <h2 className="font-bold text-sm sm:text-base leading-tight">Ticket de Venta</h2>
            <p className="text-[11px] text-[#E5A93C] font-semibold">
              {cart.length} {cart.length === 1 ? 'artículo' : 'artículos'} · {selectedCustomerName}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="text-xs text-stone-300 hover:text-rose-400 px-2 py-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
              title="Vaciar carrito"
            >
              Limpiar
            </button>
          )}
          {isDrawer && (
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Middle Section */}
      <div className={`p-4 space-y-4 overflow-y-auto ${isDrawer ? 'flex-1' : 'max-h-[calc(100vh-220px)]'}`}>
        {/* Optional Customer Selector */}
        <div>
          <label className="flex items-center gap-1.5 text-xs font-bold text-stone-600 uppercase tracking-wide mb-1.5">
            <User className="w-3.5 h-3.5 text-rose-700" />
            <span>Cliente (Opcional)</span>
          </label>
          <select
            value={selectedCustomerId}
            onChange={(e) => setSelectedCustomerId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white focus:border-rose-700 outline-none text-sm"
          >
            <option value="">Público General (Mostrador)</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.customer_type})
              </option>
            ))}
          </select>
          {selectedCustomer &&
            (selectedCustomer.customer_type === 'Mayorista' || selectedCustomer.customer_type === 'Restaurante') && (
              <p className="text-[11px] font-bold text-emerald-700 mt-1">
                ✓ Tarifa de Mayoreo activa automáticamente para {selectedCustomer.customer_type}.
              </p>
            )}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Cart Items */}
        <div className="max-h-64 overflow-y-auto divide-y divide-stone-100 border border-stone-200/80 rounded-xl bg-white">
          {pricedCart.length === 0 ? (
            <div className="py-8 px-4 text-center text-stone-400 text-sm">
              Selecciona cortes o productos extras para agregarlos al ticket.
            </div>
          ) : (
            pricedCart.map(({ product, quantity, forceWholesale, pricing, lineTotal }) => {
              const step = product.unit === 'kg' ? 0.25 : 1;
              return (
                <div key={product.id} className="p-3 flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-stone-900 truncate">{product.name}</p>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        {pricing.tier !== 'regular' ? (
                          <>
                            <span className="text-xs line-through text-stone-400">
                              {formatCurrency(pricing.originalPrice)}
                            </span>
                            <span className="text-xs font-extrabold text-emerald-700">
                              {formatCurrency(pricing.unitPrice)} / {product.unit}
                            </span>
                            <span
                              className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-md ${
                                pricing.tier === 'oferta'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-[#FEF5DA] text-[#87520E]'
                              }`}
                            >
                              {pricing.label}
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-stone-500">
                            {formatCurrency(pricing.unitPrice)} / {product.unit}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => removeFromCart(product.id)}
                      className="p-1 text-stone-400 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateCartQty(product.id, quantity - step)}
                        className="w-7 h-7 rounded-lg bg-stone-100 hover:bg-stone-200 flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        step={product.unit === 'kg' ? '0.05' : '1'}
                        min="0.05"
                        max={product.stock}
                        value={quantity}
                        onChange={(e) => updateCartQty(product.id, e.target.value)}
                        className="w-16 text-center py-1 rounded-lg border border-stone-200 text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => updateCartQty(product.id, quantity + step)}
                        className="w-7 h-7 rounded-lg bg-stone-100 hover:bg-stone-200 flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-xs text-stone-400 ml-1">{product.unit}</span>

                      {pricing.hasWholesaleAvailable && (
                        <button
                          type="button"
                          onClick={() => toggleItemWholesale(product.id)}
                          title="Alternar precio de mayoreo manual"
                          className={`ml-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                            forceWholesale || pricing.tier === 'mayoreo'
                              ? 'bg-[#0A0A0A] text-[#F5C84C] border-[#E5A93C]'
                              : 'bg-stone-50 text-stone-500 border-stone-200 hover:border-stone-400'
                          }`}
                        >
                          Mayoreo
                        </button>
                      )}
                    </div>
                    <span className="text-sm font-extrabold text-stone-900">{formatCurrency(lineTotal)}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Payment method */}
        <div>
          <label className="block text-xs font-bold text-stone-600 uppercase tracking-wide mb-1.5">
            Método de Pago
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'Efectivo', icon: Banknote },
              { id: 'Tarjeta', icon: CreditCard },
              { id: 'Transferencia', icon: ArrowRightLeft },
            ].map((pm) => {
              const Icon = pm.icon;
              return (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`flex flex-col items-center gap-1 py-2 px-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                    paymentMethod === pm.id
                      ? 'bg-rose-50 border-rose-700 text-rose-800'
                      : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{pm.id}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Discount & Cash received */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-stone-600 mb-1">Descuento Extra ($)</label>
            <input
              type="number"
              min="0"
              step="1"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              placeholder="0.00"
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm outline-none focus:border-rose-700"
            />
          </div>
          {paymentMethod === 'Efectivo' && (
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">Paga con ($)</label>
              <input
                type="number"
                min="0"
                step="1"
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                placeholder={total.toFixed(2)}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm outline-none focus:border-rose-700"
              />
            </div>
          )}
        </div>

        {/* Totals Summary */}
        <div className="bg-stone-50 rounded-xl p-3.5 space-y-1.5 border border-stone-200">
          <div className="flex justify-between text-xs text-stone-600">
            <span>Subtotal</span>
            <span>{formatCurrency(subtotal)}</span>
          </div>
          {totalAutoSavings > 0 && (
            <div className="flex justify-between text-xs font-bold text-emerald-700">
              <span>Ahorro (Ofertas / Mayoreo)</span>
              <span>-{formatCurrency(totalAutoSavings)}</span>
            </div>
          )}
          {discValue > 0 && (
            <div className="flex justify-between text-xs text-emerald-700">
              <span>Descuento adicional</span>
              <span>-{formatCurrency(discValue)}</span>
            </div>
          )}
          <div className="flex justify-between text-lg font-extrabold text-stone-900 pt-1.5 border-t border-stone-200">
            <span>Total a Cobrar</span>
            <span className="text-rose-800">{formatCurrency(total)}</span>
          </div>
          {paymentMethod === 'Efectivo' && amountPaid !== '' && paidNum >= total && (
            <div className="flex justify-between text-xs font-bold text-emerald-700 pt-1">
              <span>Cambio</span>
              <span>{formatCurrency(change)}</span>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={cart.length === 0 || submitting}
          onClick={handleCompleteSale}
          className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#F5C84C] via-[#E5A93C] to-[#C8841E] hover:from-[#FDE073] hover:to-[#E5A93C] disabled:opacity-50 text-[#080808] font-black text-sm shadow-lg shadow-black/15 flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
          <span>{submitting ? 'Registrando...' : `Cobrar ${formatCurrency(total)}`}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Punto de Venta (POS)</h1>
          <p className="text-sm text-stone-500">
            Carne y Extras ligados a inventario · Ofertas y Mayoreo automáticos · Cliente opcional.
          </p>
        </div>
        <div className="inline-flex bg-white p-1 rounded-xl border border-stone-200 self-start shadow-2xs">
          <button
            onClick={() => setActiveTab('pos')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
              activeTab === 'pos' ? 'bg-rose-800 text-white' : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <ShoppingCart className="w-4 h-4" />
            <span>Caja / POS</span>
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
              activeTab === 'history' ? 'bg-rose-800 text-white' : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Historial de Ventas</span>
          </button>
        </div>
      </div>

      {activeTab === 'pos' ? (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start pb-24 xl:pb-0">
            {/* Left: Full-Width Product Catalog */}
            <div className="xl:col-span-8 2xl:col-span-9 space-y-4">
              {/* Search & Group Filter Bar */}
              <div className="bg-white p-3.5 rounded-2xl border border-stone-200 flex flex-col sm:flex-row gap-3 shadow-2xs">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar corte, producto extra o código SKU..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-stone-200 focus:border-rose-700 outline-none text-sm"
                  />
                </div>
                <div className="inline-flex bg-stone-100 p-1 rounded-xl shrink-0">
                  {[
                    { id: 'Todos', label: 'Todos', icon: null },
                    { id: 'Res', label: 'Res', icon: Beef },
                    { id: 'Cerdo', label: 'Cerdo', icon: Beef },
                    { id: 'Varios', label: 'Varios', icon: Package },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setMainGroup(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer ${
                          mainGroup === tab.id
                            ? 'bg-rose-800 text-white shadow-2xs'
                            : 'text-stone-700 hover:text-stone-950'
                        }`}
                      >
                        {Icon && <Icon className="w-3.5 h-3.5" />}
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Error banner visible on mobile/tablet while browsing products */}
              {error && !mobileCartOpen && (
                <div className="xl:hidden p-3 rounded-xl bg-rose-50 border border-rose-300 text-xs font-semibold text-rose-800 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-700" />
                    {error}
                  </span>
                  <button onClick={() => setError('')} className="text-rose-700 cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Dense Responsive Product Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-3">
                {filteredProducts.map((p) => {
                  const outOfStock = p.stock <= 0;
                  const lowStock = p.stock > 0 && p.stock <= p.min_stock;
                  const inCart = cart.find((c) => c.product.id === p.id);
                  const displayOffer = getDisplayOfferForProduct(p, activeOffers);

                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={outOfStock}
                      onClick={() => addToCart(p)}
                      className={`text-left p-3.5 sm:p-4 rounded-2xl border transition relative flex flex-col justify-between ${
                        outOfStock
                          ? 'bg-stone-100 border-stone-200 opacity-55 cursor-not-allowed'
                          : inCart
                          ? 'bg-rose-50/80 border-rose-700 ring-2 ring-rose-700/20 shadow-sm cursor-pointer'
                          : 'bg-white border-stone-200 hover:border-rose-400 hover:shadow-md cursor-pointer'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-1.5">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full truncate ${
                              p.main_group === 'Carne'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {p.category}
                          </span>
                          <span
                            className={`text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                              outOfStock
                                ? 'bg-stone-200 text-stone-600'
                                : lowStock
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {formatNumber(p.stock)} {p.unit}
                          </span>
                        </div>
                        <h3 className="text-xs sm:text-sm font-bold text-stone-900 mt-2 leading-snug line-clamp-2">
                          {p.name}
                        </h3>
                        {displayOffer && (
                          <span className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                            <Tag className="w-2.5 h-2.5" />
                            {formatOfferBadge(displayOffer)}
                            {displayOffer.min_quantity > 1 ? ` (≥${displayOffer.min_quantity})` : ''}
                          </span>
                        )}
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-stone-100 space-y-1">
                        <div className="flex items-end justify-between gap-1">
                          <div>
                            {displayOffer && displayOffer.min_quantity <= 1 ? (
                              <div className="flex items-baseline gap-1.5">
                                <span className="text-base sm:text-lg font-extrabold text-emerald-700">
                                  {formatCurrency(displayOffer.preview_price)}
                                </span>
                                <span className="text-[11px] line-through text-stone-400">
                                  {formatCurrency(p.sale_price)}
                                </span>
                              </div>
                            ) : (
                              <div>
                                <span className="text-base sm:text-lg font-extrabold text-rose-800">
                                  {formatCurrency(p.sale_price)}
                                </span>
                                <span className="text-[11px] text-stone-400 ml-0.5">/{p.unit}</span>
                              </div>
                            )}
                          </div>
                          {inCart && (
                            <span className="px-2 py-0.5 rounded-lg bg-rose-800 text-[#F3D285] text-[11px] font-extrabold shrink-0">
                              {formatNumber(inCart.quantity)} {p.unit}
                            </span>
                          )}
                        </div>
                        {p.wholesale_price && (
                          <p className="text-[10px] font-semibold text-stone-500">
                            Mayoreo: <strong className="text-stone-800">{formatCurrency(p.wholesale_price)}</strong> (≥
                            {formatNumber(p.wholesale_min_qty)} {p.unit})
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Desktop Sticky Cart Panel (visible on xl+ only) */}
            <div className="hidden xl:block xl:col-span-4 2xl:col-span-3 bg-white rounded-2xl border border-stone-200 shadow-md sticky top-[124px] overflow-hidden">
              {renderCartBody(false)}
            </div>
          </div>

          {/* Mobile & Tablet ALWAYS-VISIBLE Floating Bottom Cart Bar (< xl) */}
          <div className="xl:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-3 pt-2 bg-gradient-to-t from-[#F7F5F0] via-[#F7F5F0]/95 to-transparent pointer-events-none no-print">
            <div className="pointer-events-auto bg-[#0A0A0A] text-white rounded-2xl shadow-2xl shadow-black/50 border border-[#E5A93C]/60 px-4 py-3 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setMobileCartOpen(true)}
                className="flex items-center gap-3 min-w-0 text-left flex-1 cursor-pointer"
              >
                <div className="relative w-11 h-11 rounded-xl bg-[#1C1B19] flex items-center justify-center shrink-0 ring-1 ring-[#E5A93C]/60">
                  <ShoppingCart className="w-5 h-5 text-[#F5C84C]" />
                  <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-gradient-to-r from-[#F5C84C] to-[#D18D24] text-[#080808] text-[11px] font-black flex items-center justify-center shadow">
                    {cart.length}
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-stone-300 truncate">
                    {cart.length === 0
                      ? 'Carrito vacío · Selecciona productos'
                      : `${cart.length} ${cart.length === 1 ? 'producto' : 'productos'} · ${selectedCustomerName}`}
                  </p>
                  <p className="text-xl sm:text-2xl font-black text-[#FDE073] leading-tight tracking-tight">
                    {formatCurrency(total)}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMobileCartOpen(true)}
                className="shrink-0 inline-flex items-center gap-1.5 px-4 sm:px-5 py-3 rounded-xl bg-gradient-to-r from-[#F5C84C] via-[#E5A93C] to-[#C8841E] hover:from-[#FDE073] hover:to-[#E5A93C] text-[#080808] text-xs sm:text-sm font-black shadow-lg transition cursor-pointer"
              >
                <span>{cart.length > 0 ? 'Ver Ticket / Cobrar' : 'Ver Ticket'}</span>
                <ChevronUp className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
          </div>

          {/* Mobile & Tablet Slide-Up Cart Sheet Drawer */}
          {mobileCartOpen && (
            <div className="xl:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/65 backdrop-blur-xs">
              <div className="flex-1" onClick={() => setMobileCartOpen(false)} />
              <div className="bg-white rounded-t-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden border-t-2 border-[#E5A93C]">
                {renderCartBody(true)}
              </div>
            </div>
          )}
        </>
      ) : (
        /* Sales History Tab */
        <div className="bg-white rounded-2xl border border-stone-200 shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-stone-100 flex flex-col sm:flex-row gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadHistory()}
                placeholder="Buscar por folio o cliente..."
                className="w-full pl-10 pr-4 py-2 rounded-xl border border-stone-200 text-sm outline-none focus:border-rose-700"
              />
            </div>
            <button
              onClick={loadHistory}
              className="px-4 py-2 rounded-xl bg-stone-900 text-white text-sm font-semibold hover:bg-stone-800 cursor-pointer"
            >
              Buscar
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Folio</th>
                  <th className="text-left px-4 py-3">Fecha</th>
                  <th className="text-left px-4 py-3">Cliente</th>
                  <th className="text-left px-4 py-3">Pago</th>
                  <th className="text-right px-4 py-3">Total</th>
                  <th className="text-center px-4 py-3">Estado</th>
                  <th className="text-right px-4 py-3">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {loadingHistory ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-stone-400">
                      Cargando historial...
                    </td>
                  </tr>
                ) : salesHistory.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-stone-400">
                      No se encontraron ventas.
                    </td>
                  </tr>
                ) : (
                  salesHistory.map((s) => (
                    <tr key={s.id} className="hover:bg-stone-50">
                      <td className="px-4 py-3 font-bold text-stone-900">{s.folio}</td>
                      <td className="px-4 py-3 text-stone-600">{formatDateTime(s.sale_date)}</td>
                      <td className="px-4 py-3 font-medium text-stone-800">{s.customer_name}</td>
                      <td className="px-4 py-3 text-stone-600">{s.payment_method}</td>
                      <td className="px-4 py-3 text-right font-extrabold text-stone-900">
                        {formatCurrency(s.total)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            s.status === 'completada'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <button
                          onClick={() => handleViewSaleDetail(s.id)}
                          className="text-xs font-semibold text-stone-700 hover:text-rose-700 cursor-pointer"
                        >
                          Ticket
                        </button>
                        {s.status === 'completada' && (
                          <button
                            onClick={() => handleCancelSale(s)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:text-rose-900 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Cancelar</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Receipt Modal */}
      <Modal
        open={!!receiptSale}
        onClose={() => setReceiptSale(null)}
        title={`Ticket de Venta · ${receiptSale?.folio || ''}`}
        subtitle={receiptSale ? formatDateTime(receiptSale.sale_date) : ''}
        size="sm"
      >
        {receiptSale && (
          <div className="space-y-4">
            <div className="text-center pb-3 border-b border-dashed border-stone-300">
              <h4 className="font-black text-lg text-rose-900 tracking-tight">CARNICERÍA SUPREMA</h4>
              <p className="text-[11px] text-amber-700 font-semibold uppercase tracking-widest">Cortes Selectos</p>
              <p className="text-xs text-stone-500 mt-1">Cliente: {receiptSale.customer_name}</p>
              <p className="text-xs text-stone-500">Pago: {receiptSale.payment_method}</p>
            </div>

            <div className="space-y-2 text-sm">
              {(receiptSale.items || []).map((it, idx) => (
                <div key={idx} className="flex justify-between gap-2">
                  <div>
                    <p className="font-semibold text-stone-800">{it.product_name}</p>
                    <p className="text-xs text-stone-500">
                      {formatNumber(it.quantity)} {it.unit} × {formatCurrency(it.unit_price)}
                      {it.pricing_tier && it.pricing_tier !== 'regular' && (
                        <span className="ml-1.5 text-[10px] font-bold text-emerald-700 uppercase">
                          ({it.pricing_tier === 'oferta' ? it.offer_name || 'Oferta' : 'Mayoreo'})
                        </span>
                      )}
                    </p>
                  </div>
                  <span className="font-bold text-stone-900">{formatCurrency(it.subtotal)}</span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-dashed border-stone-300 space-y-1 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal</span>
                <span>{formatCurrency(receiptSale.subtotal)}</span>
              </div>
              {receiptSale.discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Descuento</span>
                  <span>-{formatCurrency(receiptSale.discount)}</span>
                </div>
              )}
              <div className="flex justify-between font-extrabold text-lg text-stone-900 pt-1">
                <span>TOTAL</span>
                <span className="text-rose-800">{formatCurrency(receiptSale.total)}</span>
              </div>
              {receiptSale.change_amount > 0 && (
                <div className="flex justify-between text-xs text-stone-500">
                  <span>Cambio entregado</span>
                  <span>{formatCurrency(receiptSale.change_amount)}</span>
                </div>
              )}
            </div>

            {receiptSale.low_stock_warnings?.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <p className="font-bold flex items-center gap-1.5 mb-1">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Alerta de inventario generada:
                </p>
                {receiptSale.low_stock_warnings.map((w) => (
                  <p key={w.id}>
                    • {w.name}: quedan {formatNumber(w.new_stock)} {w.unit} (mín. {formatNumber(w.min_stock)})
                  </p>
                ))}
              </div>
            )}

            <div className="flex gap-2 pt-2 no-print">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir</span>
              </button>
              <button
                onClick={() => setReceiptSale(null)}
                className="flex-1 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-semibold cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
