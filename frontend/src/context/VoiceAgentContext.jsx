import { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from './AuthContext';
import {
  normalizeText,
  parseQuantityAndWeight,
  parseMoneyAmount,
  findBestMatch,
  stripWakeWord,
} from '../utils/spanishParser';

const VoiceAgentContext = createContext(null);

function speakableMoney(amount) {
  const num = Number(amount || 0);
  const pesos = Math.floor(num);
  const centavos = Math.round((num - pesos) * 100);
  if (centavos > 0) {
    return `${pesos} pesos con ${centavos} centavos`;
  }
  return `${pesos} pesos`;
}

function speakableUnit(qty, unit) {
  const n = Number(qty);
  if (unit === 'kg') return n === 1 ? 'kilo' : 'kilos';
  if (unit === 'pza') return n === 1 ? 'pieza' : 'piezas';
  if (unit === 'paquete') return n === 1 ? 'paquete' : 'paquetes';
  if (unit === 'bolsa') return n === 1 ? 'bolsa' : 'bolsas';
  return unit || 'unidades';
}

export function VoiceAgentProvider({ children }) {
  const { user, refreshAlerts } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const SpeechRecognitionAPI =
    typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const isSupported = Boolean(SpeechRecognitionAPI);

  // Public UI State
  const [voiceStatus, setVoiceStatus] = useState('off'); // 'off' | 'standby' | 'active'
  const [voiceMode, setVoiceMode] = useState('pos'); // 'pos' | 'inventory'
  const [expectingSlot, setExpectingSlot] = useState(null);
  // expectingSlot values:
  // null | 'pos_product' | 'pos_qty' | 'pos_payment_amount' | 'pos_confirm_checkout'
  // | 'inv_product' | 'inv_details'
  const [pendingDraft, setPendingDraft] = useState(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastHeard, setLastHeard] = useState('');
  const [lastReply, setLastReply] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micError, setMicError] = useState('');
  const [panelOpen, setPanelOpen] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [commandLog, setCommandLog] = useState([]);

  // Synced Refs for native SpeechRecognition callbacks
  const statusRef = useRef('off');
  const modeRef = useRef('pos');
  const expectingRef = useRef(null);
  const draftRef = useRef(null);
  const isSpeakingRef = useRef(false);
  const suppressUntilRef = useRef(0);
  const voiceMutedRef = useRef(false);
  const recognitionRef = useRef(null);
  const restartTimerRef = useRef(null);
  const locationRef = useRef(location.pathname);

  // Page Bridges (registered by PosSalesPage & ProductsInventoryPage)
  const posBridgeRef = useRef(null);
  const invBridgeRef = useRef(null);

  // Cached catalog for fast matching even across routes
  const productsCacheRef = useRef([]);
  const customersCacheRef = useRef([]);

  useEffect(() => {
    locationRef.current = location.pathname;
  }, [location.pathname]);

  const updateStatus = useCallback((next) => {
    statusRef.current = next;
    setVoiceStatus(next);
  }, []);

  const updateMode = useCallback((next) => {
    modeRef.current = next;
    setVoiceMode(next);
  }, []);

  const updateExpecting = useCallback((next) => {
    expectingRef.current = next;
    setExpectingSlot(next);
  }, []);

  const updateDraft = useCallback((next) => {
    draftRef.current = next;
    setPendingDraft(next);
  }, []);

  const appendLog = useCallback((speaker, text) => {
    setCommandLog((prev) => [
      { id: Date.now() + Math.random(), speaker, text, time: new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) },
      ...prev.slice(0, 24),
    ]);
  }, []);

  const refreshCatalogCache = useCallback(async () => {
    if (!localStorage.getItem('carniceria_token')) return;
    try {
      const [pRes, cRes] = await Promise.all([api.get('/products'), api.get('/customers')]);
      productsCacheRef.current = pRes.data || [];
      customersCacheRef.current = cRes.data || [];
    } catch {
      // ignore silently
    }
  }, []);

  useEffect(() => {
    if (user) refreshCatalogCache();
  }, [user, refreshCatalogCache]);

  const speak = useCallback(
    (text) => {
      setLastReply(text);
      appendLog('suprema', text);
      if (voiceMutedRef.current || typeof window === 'undefined' || !window.speechSynthesis) return;

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'es-MX';
        utter.rate = 1.06;
        utter.pitch = 1.0;

        const voices = window.speechSynthesis.getVoices();
        const esVoice =
          voices.find((v) => /es-MX/i.test(v.lang)) ||
          voices.find((v) => /es-US|es-ES|es/i.test(v.lang));
        if (esVoice) utter.voice = esVoice;

        utter.onstart = () => {
          isSpeakingRef.current = true;
          setIsSpeaking(true);
        };
        utter.onend = () => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          suppressUntilRef.current = Date.now() + 380;
        };
        utter.onerror = () => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          suppressUntilRef.current = Date.now() + 250;
        };
        window.speechSynthesis.speak(utter);
      } catch {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
      }
    },
    [appendLog]
  );

  // Register live page bridges
  const registerPosBridge = useCallback((bridge) => {
    posBridgeRef.current = bridge;
    if (bridge?.getProducts) {
      const prods = bridge.getProducts();
      if (prods?.length) productsCacheRef.current = prods;
    }
    return () => {
      if (posBridgeRef.current === bridge) posBridgeRef.current = null;
    };
  }, []);

  const registerInventoryBridge = useCallback((bridge) => {
    invBridgeRef.current = bridge;
    if (bridge?.getProducts) {
      const prods = bridge.getProducts();
      if (prods?.length) productsCacheRef.current = prods;
    }
    return () => {
      if (invBridgeRef.current === bridge) invBridgeRef.current = null;
    };
  }, []);

  const getProductsList = () => {
    if (posBridgeRef.current?.getProducts?.()?.length) return posBridgeRef.current.getProducts();
    if (invBridgeRef.current?.getProducts?.()?.length) return invBridgeRef.current.getProducts();
    return productsCacheRef.current;
  };

  const getCustomersList = () => {
    if (posBridgeRef.current?.getCustomers?.()?.length) return posBridgeRef.current.getCustomers();
    return customersCacheRef.current;
  };

  // --- Commit Inventory Draft to Backend ---
  const commitInventoryDraft = useCallback(async () => {
    const draft = draftRef.current;
    if (!draft?.product) {
      speak('No hay ningún producto seleccionado para guardar.');
      return;
    }

    const { product, movement_type, quantity, sale_price, cost_price, wholesale_price, wholesale_cost } = draft;
    const hasStockChange = quantity !== null && quantity !== undefined && Number(quantity) >= 0 && movement_type;
    const hasPriceChange =
      (sale_price !== null && sale_price !== undefined && Number(sale_price) !== Number(product.sale_price)) ||
      (cost_price !== null && cost_price !== undefined && Number(cost_price) !== Number(product.cost_price)) ||
      (wholesale_price !== null && wholesale_price !== undefined) ||
      (wholesale_cost !== null && wholesale_cost !== undefined);

    if (!hasStockChange && !hasPriceChange) {
      speak(
        `Aún no has indicado nuevos kilos, cantidad ni precio para ${product.name}. Dime la cantidad o el precio, o di cancelar.`
      );
      return;
    }

    try {
      const res = await api.post(`/products/${product.id}/adjust-stock`, {
        movement_type: hasStockChange ? movement_type : 'solo_precio',
        quantity: hasStockChange ? Number(quantity) : 0,
        cost_price: cost_price ?? product.cost_price,
        sale_price: sale_price ?? product.sale_price,
        wholesale_cost: wholesale_cost ?? product.wholesale_cost,
        wholesale_price: wholesale_price ?? product.wholesale_price,
        notes: 'Actualización por voz (Suprema)',
      });
      const updatedStock = res.data.new_stock;

      await Promise.all([
        refreshCatalogCache(),
        refreshAlerts(),
        invBridgeRef.current?.reload?.(),
      ]);

      const parts = [];
      if (hasStockChange) {
        parts.push(`nuevo stock de ${updatedStock} ${speakableUnit(updatedStock, product.unit)}`);
      }
      if (sale_price !== null && sale_price !== undefined) {
        parts.push(`precio de venta ${speakableMoney(sale_price)}`);
      }
      if (cost_price !== null && cost_price !== undefined) {
        parts.push(`precio costo ${speakableMoney(cost_price)}`);
      }

      updateDraft(null);
      updateExpecting('inv_product');
      speak(
        `${product.name} actualizado con ${parts.join(' y ')}. Dime el siguiente producto o di Suprema cerrar inventario.`
      );
    } catch (err) {
      speak(err.response?.data?.error || 'Hubo un problema al actualizar el inventario.');
    }
  }, [refreshAlerts, refreshCatalogCache, speak, updateDraft, updateExpecting]);

  // --- Core Command Dispatcher ---
  const handleTranscript = useCallback(
    async (rawText, { fromTypedInput = false } = {}) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      setLastHeard(cleaned);
      appendLog('user', cleaned);

      const norm = normalizeText(cleaned);
      const { hasWakeWord, commandText } = stripWakeWord(cleaned);
      const cmd = hasWakeWord ? commandText : norm;

      // 1. STANDBY MODE: only respond to activation wake commands (unless typed manually)
      if (statusRef.current === 'standby' && !fromTypedInput) {
        if (!hasWakeWord) return;
        if (/\b(?:activar|iniciar|despertar|prende|enciende|abrir)\b/.test(cmd)) {
          if (/\binventario/.test(cmd)) {
            updateStatus('active');
            updateMode('inventory');
            updateExpecting(null);
            updateDraft(null);
            if (locationRef.current !== '/productos') navigate('/productos');
            refreshCatalogCache();
            speak('Suprema inventario activado. Puedes decir actualizar inventario, consultar un producto o revisar alertas.');
          } else {
            updateStatus('active');
            updateMode('pos');
            updateExpecting(null);
            updateDraft(null);
            if (locationRef.current !== '/ventas') navigate('/ventas');
            refreshCatalogCache();
            speak('Suprema activada en punto de venta. Te escucho.');
          }
        }
        return;
      }

      // If typed while off/standby, auto-activate gracefully
      if (statusRef.current !== 'active' && fromTypedInput) {
        updateStatus('active');
      }

      // 2. GLOBAL ALWAYS-AVAILABLE COMMANDS (even when waiting for a slot!)
      if (hasWakeWord && /\b(?:desactivar|desactiva|dormir|descansar|pausar|silencio)\b/.test(cmd)) {
        updateExpecting(null);
        updateDraft(null);
        updateStatus('standby');
        speak('Suprema en espera. Di Suprema activar cuando me necesites.');
        return;
      }

      if (hasWakeWord && /\b(?:apagar|apaga)\b/.test(cmd)) {
        updateExpecting(null);
        updateDraft(null);
        stopMicrophone();
        speak('Suprema apagada.');
        return;
      }

      if (/\b(?:cancelar|cancela|olvidalo|olvida)\b/.test(cmd) && (expectingRef.current || draftRef.current)) {
        updateExpecting(null);
        updateDraft(null);
        speak('Operación cancelada. Sigo escuchando.');
        return;
      }

      // Explicit Mode Switching / Activation Commands
      if (/\b(?:activar|abrir|modo|ir\s+a)\s+(?:el\s+)?inventario\b/.test(cmd)) {
        updateMode('inventory');
        updateExpecting(null);
        updateDraft(null);
        if (locationRef.current !== '/productos') navigate('/productos');
        refreshCatalogCache();
        speak('Modo inventario activado. Di Suprema actualizar inventario o menciona un producto.');
        return;
      }

      if (/\b(?:activar|abrir|modo|ir\s+a)\s+(?:el\s+)?(?:punto\s+de\s+venta|ventas|caja|pos)\b/.test(cmd) || (hasWakeWord && /^activar$/.test(cmd))) {
        updateMode('pos');
        updateExpecting(null);
        updateDraft(null);
        if (locationRef.current !== '/ventas') navigate('/ventas');
        refreshCatalogCache();
        speak('Suprema activa en punto de venta. Puedes decir agregar producto y peso.');
        return;
      }

      if (/\b(?:cerrar|salir\s+de|terminar)\s+(?:el\s+)?inventario\b/.test(cmd)) {
        updateExpecting(null);
        updateDraft(null);
        updateMode('pos');
        invBridgeRef.current?.clearFilter?.();
        speak('Sesión de inventario cerrada. Sigo activa por si necesitas algo más o di Suprema desactivar.');
        return;
      }

      if (/\b(?:ayuda|comandos|que\s+puedes\s+hacer)\b/.test(cmd)) {
        setPanelOpen(true);
        speak(
          'En punto de venta di: Suprema agregar producto y peso, Suprema pago con efectivo o tarjeta, Suprema total y Suprema cobrar. En inventario di: Suprema activar inventario, actualizar inventario, producto, kilos y precio.'
        );
        return;
      }

      // 3. MULTI-STEP SLOT HANDLERS (WHEN SUPREMA IS WAITING FOR SPECIFIC DATA!)
      // Notice: Here we DO NOT require the wake word so the user can answer naturally and Suprema NEVER stops listening!

      // 3A. Waiting for POS product name
      if (expectingRef.current === 'pos_product' && !hasWakeWord) {
        const products = getProductsList();
        const { value: qty, cleanedText } = parseQuantityAndWeight(cmd);
        const match = findBestMatch(cleanedText || cmd, products);
        if (!match) {
          speak('No encontré ese producto. Repite el nombre del producto o di cancelar.');
          return;
        }
        if (qty && qty > 0) {
          const result = posBridgeRef.current?.addItemByVoice?.(match.item, qty);
          updateExpecting(null);
          updateDraft(null);
          if (result?.ok) {
            speak(
              `Agregado ${qty} ${speakableUnit(qty, match.item.unit)} de ${match.item.name}. Total: ${speakableMoney(result.newTotal)}.`
            );
          } else {
            speak(result?.error || 'No se pudo agregar el producto.');
          }
        } else {
          updateDraft({ type: 'pos_add', product: match.item });
          updateExpecting('pos_qty');
          speak(`¿Qué peso o cantidad de ${match.item.name} deseas agregar?`);
        }
        return;
      }

      // 3B. Waiting for POS quantity/weight for already-chosen product
      if (expectingRef.current === 'pos_qty' && !hasWakeWord) {
        const draft = draftRef.current;
        const { value: qty } = parseQuantityAndWeight(cmd);
        if (!qty || qty <= 0) {
          speak(`No entendí la cantidad. Dime los kilos o piezas de ${draft?.product?.name}, por ejemplo dos kilos y medio, o di cancelar.`);
          return;
        }
        if (locationRef.current !== '/ventas') navigate('/ventas');
        const result = posBridgeRef.current?.addItemByVoice?.(draft.product, qty);
        updateExpecting(null);
        updateDraft(null);
        if (result?.ok) {
          speak(
            `Listo, agregué ${qty} ${speakableUnit(qty, draft.product.unit)} de ${draft.product.name}. El total es ${speakableMoney(result.newTotal)}.`
          );
        } else {
          speak(result?.error || 'No pude agregar el producto al carrito.');
        }
        return;
      }

      // 3C. Waiting for Cash Payment Amount
      if (expectingRef.current === 'pos_payment_amount' && !hasWakeWord) {
        if (/\b(?:exacto|justo|completo)\b/.test(cmd)) {
          const snap = posBridgeRef.current?.getSnapshot?.();
          posBridgeRef.current?.setPaymentByVoice?.('Efectivo', snap?.total || '');
          updateExpecting(null);
          speak(`Pago en efectivo exacto de ${speakableMoney(snap?.total || 0)}. Di Suprema cobrar para finalizar.`);
          return;
        }
        const amt = parseMoneyAmount(cmd);
        if (!amt || amt <= 0) {
          speak('No capté el monto. Dime con cuánto paga el cliente, por ejemplo quinientos pesos, o di exacto.');
          return;
        }
        const res = posBridgeRef.current?.setPaymentByVoice?.('Efectivo', amt);
        updateExpecting(null);
        if (res) {
          if (amt < res.total) {
            speak(`Anoté ${speakableMoney(amt)}, pero el total es ${speakableMoney(res.total)}. Faltan ${speakableMoney(res.total - amt)}.`);
          } else {
            speak(`Pago en efectivo con ${speakableMoney(amt)}. El cambio es de ${speakableMoney(res.change)}. Di Suprema cobrar para terminar.`);
          }
        }
        return;
      }

      // 3D. Waiting for POS Checkout Confirmation
      if (expectingRef.current === 'pos_confirm_checkout') {
        if (/\b(?:si|confirmo|confirmar|cobrar|listo|adelante|dale|proceder)\b/.test(cmd)) {
          updateExpecting(null);
          const res = await posBridgeRef.current?.checkoutByVoice?.();
          if (res?.ok) {
            const changeTxt = res.sale.change_amount > 0 ? ` Cambio a entregar: ${speakableMoney(res.sale.change_amount)}.` : '';
            speak(`Venta ${res.sale.folio} cobrada por ${speakableMoney(res.sale.total)}.${changeTxt} Inventario actualizado.`);
          } else {
            speak(res?.error || 'No se pudo completar el cobro.');
          }
          return;
        }
        if (/\b(?:no|cancelar|espera|detener)\b/.test(cmd)) {
          updateExpecting(null);
          speak('Cobro cancelado. Puedes seguir editando el ticket.');
          return;
        }
        speak('Di sí para confirmar el cobro o cancelar para volver al ticket.');
        return;
      }

      // 3E. Waiting for Inventory Product Selection
      if (expectingRef.current === 'inv_product' && !/\b(?:cerrar|actualizar\s+inventario|alertas)\b/.test(cmd)) {
        const products = getProductsList();
        const match = findBestMatch(cmd, products);
        if (!match) {
          speak('No encontré ese producto en el catálogo. Dime el nombre del producto o di Suprema cerrar inventario.');
          return;
        }
        const prod = match.item;
        invBridgeRef.current?.highlightProduct?.(prod.id);

        // Check if user already spoke quantity or price in the same sentence!
        const draft = {
          type: 'inv_update',
          product: prod,
          movement_type: 'entrada',
          quantity: null,
          sale_price: null,
          cost_price: null,
        };

        const priceMatch = cmd.match(/\bprecio(?:\s+de)?(?:\s+(venta|costo))?\s+([a-z0-9.\s]+)$/);
        if (priceMatch) {
          const pVal = parseMoneyAmount(priceMatch[2]);
          if (pVal !== null) {
            if (priceMatch[1] === 'costo') draft.cost_price = pVal;
            else draft.sale_price = pVal;
          }
        }

        const beforePrice = priceMatch ? cmd.slice(0, priceMatch.index) : cmd;
        const qtyRes = parseQuantityAndWeight(beforePrice);
        if (qtyRes.value !== null && qtyRes.value > 0) {
          draft.quantity = qtyRes.value;
          if (/\b(?:salida|restar|quitar)\b/.test(beforePrice)) draft.movement_type = 'salida';
          else if (/\b(?:merma|desperdicio)\b/.test(beforePrice)) draft.movement_type = 'merma';
          else if (/\b(?:fijar|exacto|ajuste|total|quedan|hay)\b/.test(beforePrice)) draft.movement_type = 'ajuste';
        }

        updateDraft(draft);
        updateExpecting('inv_details');

        if (draft.quantity !== null || draft.sale_price !== null) {
          const summary = [];
          if (draft.quantity !== null) summary.push(`${draft.movement_type} de ${draft.quantity} ${speakableUnit(draft.quantity, prod.unit)}`);
          if (draft.sale_price !== null) summary.push(`precio ${speakableMoney(draft.sale_price)}`);
          speak(
            `${prod.name} seleccionado con ${summary.join(' y ')}. ¿Deseas agregar o cambiar precio o kilos, o di guardar para aplicar?`
          );
        } else {
          speak(
            `${prod.name}. Stock actual: ${prod.stock} ${speakableUnit(prod.stock, prod.unit)}, precio ${speakableMoney(prod.sale_price)}. Dime los kilos o cantidad, el nuevo precio, o di guardar.`
          );
        }
        return;
      }

      // 3F. Waiting for Inventory Details (kilos/cantidad, tipo movimiento, precio, guardar)
      if (expectingRef.current === 'inv_details') {
        const draft = draftRef.current;

        // Allow saving immediately
        if (/\b(?:guardar|guarda|aplicar|aplica|confirmar|confirma|listo|terminar\s+producto)\b/.test(cmd)) {
          await commitInventoryDraft();
          return;
        }

        // Allow switching to another product explicitly ("Suprema producto ...")
        if (/\bproducto\b/.test(cmd)) {
          const match = findBestMatch(cmd, getProductsList());
          if (match) {
            const prod = match.item;
            invBridgeRef.current?.highlightProduct?.(prod.id);
            updateDraft({
              type: 'inv_update',
              product: prod,
              movement_type: 'entrada',
              quantity: null,
              sale_price: null,
              cost_price: null,
            });
            speak(
              `Cambiado a ${prod.name}. Stock actual ${prod.stock} ${speakableUnit(prod.stock, prod.unit)}, precio ${speakableMoney(prod.sale_price)}. Dime la cantidad o el precio.`
            );
            return;
          }
        }

        const nextDraft = { ...draft };
        const updatesSpoken = [];

        // Check price update ("precio 310", "precio venta 310", "precio costo 200")
        const hasPriceWord = /\b(?:precio|costo|cuesta|vale|pesos)\b/.test(cmd);
        const hasQtyWord = /\b(?:kilo|kilos|kilogramo|gramo|gramos|pieza|piezas|paquete|bolsa|bolsas|cantidad|stock|entrada|salida|merma|fijar|ajuste|sumar|restar|medio|cuarto)\b/.test(cmd);

        if (hasPriceWord) {
          const priceSegment = cmd.slice(cmd.search(/\b(?:precio|cuesta|vale|costo)\b/));
          const pVal = parseMoneyAmount(priceSegment);
          if (pVal !== null && pVal >= 0) {
            if (/\bcosto\b/.test(priceSegment) && /\bmayoreo\b/.test(priceSegment)) {
              nextDraft.wholesale_cost = pVal;
              updatesSpoken.push(`costo mayoreo ${speakableMoney(pVal)}`);
            } else if (/\bmayoreo\b/.test(priceSegment)) {
              nextDraft.wholesale_price = pVal;
              updatesSpoken.push(`precio mayoreo ${speakableMoney(pVal)}`);
            } else if (/\bcosto\b/.test(priceSegment)) {
              nextDraft.cost_price = pVal;
              updatesSpoken.push(`precio costo ${speakableMoney(pVal)}`);
            } else {
              nextDraft.sale_price = pVal;
              updatesSpoken.push(`precio de venta ${speakableMoney(pVal)}`);
            }
          }
        }

        // Check movement type & quantity
        if (hasQtyWord || !hasPriceWord) {
          const qtySegment = hasPriceWord ? cmd.slice(0, cmd.search(/\b(?:precio|cuesta|vale)\b/)) : cmd;
          if (/\b(?:merma|desperdicio)\b/.test(qtySegment)) nextDraft.movement_type = 'merma';
          else if (/\b(?:salida|restar|quitar)\b/.test(qtySegment)) nextDraft.movement_type = 'salida';
          else if (/\b(?:fijar|exacto|ajuste|quedan|dejar\s+en)\b/.test(qtySegment)) nextDraft.movement_type = 'ajuste';
          else if (/\b(?:entrada|sumar|agregar|entraron|llegaron)\b/.test(qtySegment)) nextDraft.movement_type = 'entrada';

          const { value: qVal } = parseQuantityAndWeight(qtySegment);
          if (qVal !== null && qVal >= 0) {
            nextDraft.quantity = qVal;
            const movLabel =
              nextDraft.movement_type === 'entrada'
                ? 'entrada de'
                : nextDraft.movement_type === 'salida'
                ? 'salida de'
                : nextDraft.movement_type === 'merma'
                ? 'merma de'
                : 'stock exacto en';
            updatesSpoken.push(`${movLabel} ${qVal} ${speakableUnit(qVal, draft.product.unit)}`);
          }
        }

        if (updatesSpoken.length > 0) {
          updateDraft(nextDraft);
          speak(`Anotado ${updatesSpoken.join(' y ')} para ${draft.product.name}. ¿Algo más o di guardar?`);
        } else {
          speak(
            `Sigo esperando datos de ${draft.product.name}. Puedes decir por ejemplo: 20 kilos, merma 2 kilos, precio 310, o di guardar.`
          );
        }
        return;
      }

      // 4. STANDARD ACTIVE COMMANDS (Require wake word OR recognized active command in current mode)

      // --- INVENTORY COMMANDS ---
      if (/\b(?:actualizar\s+inventario|modificar\s+inventario|capturar\s+inventario)\b/.test(cmd)) {
        updateMode('inventory');
        if (locationRef.current !== '/productos') navigate('/productos');
        await refreshCatalogCache();
        updateDraft(null);
        updateExpecting('inv_product');
        speak('Listo para actualizar inventario. ¿Qué producto deseas actualizar?');
        return;
      }

      if (/\b(?:ofertas|promociones)\b/.test(cmd)) {
        try {
          const { data: activeOffers } = await api.get('/offers/active');
          if (/\b(?:ir\s+a|abrir|ver)\b/.test(cmd)) {
            navigate('/ofertas');
          }
          if (!activeOffers.length) {
            speak('Actualmente no hay ofertas vigentes.');
          } else {
            const list = activeOffers.slice(0, 4).map((o) => o.name).join(', ');
            speak(`Hay ${activeOffers.length} ofertas vigentes: ${list}.`);
          }
        } catch {
          speak('No pude consultar las ofertas en este momento.');
        }
        return;
      }

      if (/\b(?:alertas|falta\s+de\s+productos|bajo\s+stock|que\s+falta|faltantes)\b/.test(cmd)) {
        try {
          const { data: alerts } = await api.get('/products/alerts/low-stock');
          if (locationRef.current === '/productos') {
            invBridgeRef.current?.showLowStockOnly?.();
          }
          if (!alerts.length) {
            speak('Excelente, no hay productos con falta de stock.');
          } else {
            const top = alerts
              .slice(0, 5)
              .map((a) => `${a.name} con ${a.stock} ${speakableUnit(a.stock, a.unit)}`)
              .join(', ');
            speak(`Hay ${alerts.length} productos con stock bajo: ${top}.`);
          }
        } catch {
          speak('No pude consultar las alertas en este momento.');
        }
        return;
      }

      if (/\b(?:consultar|cuanto\s+hay|cuanto\s+queda|stock\s+de|existencia)\b/.test(cmd)) {
        const match = findBestMatch(cmd, getProductsList());
        if (!match) {
          speak('No encontré ese producto para consultar stock.');
        } else {
          const p = match.item;
          speak(
            `${p.name} tiene ${p.stock} ${speakableUnit(p.stock, p.unit)} en inventario y su precio es ${speakableMoney(p.sale_price)}.`
          );
        }
        return;
      }

      // Direct "Suprema producto [Tal] [opcional kilos/precio]" while in Inventory mode or screen
      if (
        (modeRef.current === 'inventory' || locationRef.current === '/productos') &&
        /\b(?:producto|actualizar)\b/.test(cmd)
      ) {
        if (locationRef.current !== '/productos') navigate('/productos');
        const match = findBestMatch(cmd, getProductsList());
        if (!match) {
          updateExpecting('inv_product');
          speak('No reconocí el producto. ¿Cuál producto deseas actualizar?');
          return;
        }
        const prod = match.item;
        invBridgeRef.current?.highlightProduct?.(prod.id);

        const draft = {
          type: 'inv_update',
          product: prod,
          movement_type: 'entrada',
          quantity: null,
          sale_price: null,
          cost_price: null,
        };
        const priceIdx = cmd.search(/\bprecio\b/);
        if (priceIdx >= 0) {
          const pVal = parseMoneyAmount(cmd.slice(priceIdx));
          if (pVal !== null) draft.sale_price = pVal;
        }
        const qtySeg = priceIdx >= 0 ? cmd.slice(0, priceIdx) : cmd;
        const { value: qVal } = parseQuantityAndWeight(qtySeg);
        if (qVal !== null && qVal > 0) draft.quantity = qVal;

        updateDraft(draft);
        updateExpecting('inv_details');
        speak(
          `${prod.name} seleccionado. Stock actual ${prod.stock} ${speakableUnit(prod.stock, prod.unit)}, precio ${speakableMoney(prod.sale_price)}. Dime los kilos o cantidad, el nuevo precio, o di guardar.`
        );
        return;
      }

      // --- POS COMMANDS ---
      // 1. Agregar producto (e.g. "Suprema/Torito agregar arrachera peso 2.5 kilos")
      if (/\b(?:agregar|agrega|anadir|anade|poner|pon|meter|mete)\b/.test(cmd)) {
        updateMode('pos');
        if (locationRef.current !== '/ventas') {
          navigate('/ventas');
          // Wait briefly for POS bridge to mount
          await new Promise((r) => setTimeout(r, 350));
        }
        const products = getProductsList();
        const { value: qty, cleanedText } = parseQuantityAndWeight(cmd);
        const match = findBestMatch(cleanedText || cmd, products);

        if (!match) {
          updateExpecting('pos_product');
          speak('¿Qué producto deseas agregar al carrito?');
          return;
        }

        if (qty && qty > 0) {
          const res = posBridgeRef.current?.addItemByVoice?.(match.item, qty);
          if (res?.ok) {
            speak(
              `Agregado ${qty} ${speakableUnit(qty, match.item.unit)} de ${match.item.name}. Total: ${speakableMoney(res.newTotal)}.`
            );
          } else {
            speak(res?.error || 'No se pudo agregar al carrito.');
          }
        } else {
          // Wait continuously for weight / quantity!
          updateDraft({ type: 'pos_add', product: match.item });
          updateExpecting('pos_qty');
          speak(`¿Cuántos ${speakableUnit(2, match.item.unit)} de ${match.item.name} deseas agregar?`);
        }
        return;
      }

      // 2. Quitar / eliminar producto del carrito
      if (/\b(?:quitar|quita|eliminar|elimina|sacar|saca|borrar|borra)\b/.test(cmd)) {
        if (/\b(?:todo|carrito|ticket)\b/.test(cmd)) {
          posBridgeRef.current?.clearCartByVoice?.();
          speak('Carrito vaciado.');
          return;
        }
        const snap = posBridgeRef.current?.getSnapshot?.();
        const cartProducts = (snap?.cart || []).map((c) => c.product);
        const match = findBestMatch(cmd, cartProducts);
        if (!match) {
          speak('No encontré ese producto dentro del carrito.');
        } else {
          const res = posBridgeRef.current?.removeItemByVoice?.(match.item.id);
          speak(`Quité ${match.item.name} del ticket. Nuevo total: ${speakableMoney(res?.newTotal || 0)}.`);
        }
        return;
      }

      if (/\b(?:vaciar|limpiar)\s+(?:el\s+)?(?:carrito|ticket)\b/.test(cmd)) {
        posBridgeRef.current?.clearCartByVoice?.();
        speak('Carrito vaciado.');
        return;
      }

      // 3. Cliente opcional ("Suprema cliente El Mesón" / "Suprema cliente público general")
      if (/\bcliente\b/.test(cmd)) {
        if (/\b(?:publico|general|mostrador|ninguno)\b/.test(cmd)) {
          posBridgeRef.current?.setCustomerByVoice?.(null);
          speak('Cliente cambiado a Público General.');
          return;
        }
        const match = findBestMatch(cmd, getCustomersList());
        if (!match) {
          speak('No encontré ese cliente en el catálogo.');
        } else {
          posBridgeRef.current?.setCustomerByVoice?.(match.item.id);
          speak(`Cliente seleccionado: ${match.item.name}.`);
        }
        return;
      }

      // 4. Descuento ("Suprema descuento 20 pesos")
      if (/\bdescuento\b/.test(cmd)) {
        const disc = parseMoneyAmount(cmd);
        if (disc === null) {
          speak('Dime el monto del descuento en pesos.');
        } else {
          const res = posBridgeRef.current?.setDiscountByVoice?.(disc);
          speak(`Descuento de ${speakableMoney(disc)} aplicado. Nuevo total: ${speakableMoney(res?.newTotal || 0)}.`);
        }
        return;
      }

      // 5. Pago con (Efectivo / Tarjeta / Transferencia / $monto)
      if (/\b(?:pago|paga|pagar)\s+con\b/.test(cmd) || /\b(?:tarjeta|transferencia|efectivo)\b/.test(cmd)) {
        if (/\btarjeta\b/.test(cmd)) {
          const res = posBridgeRef.current?.setPaymentByVoice?.('Tarjeta', '');
          speak(`Método de pago en tarjeta. Total a cobrar: ${speakableMoney(res?.total || 0)}.`);
          return;
        }
        if (/\btransferencia\b/.test(cmd)) {
          const res = posBridgeRef.current?.setPaymentByVoice?.('Transferencia', '');
          speak(`Método de pago por transferencia. Total a cobrar: ${speakableMoney(res?.total || 0)}.`);
          return;
        }
        const amt = parseMoneyAmount(cmd);
        if (amt && amt > 0) {
          const res = posBridgeRef.current?.setPaymentByVoice?.('Efectivo', amt);
          if (res) {
            if (amt < res.total) {
              speak(`Pago en efectivo con ${speakableMoney(amt)}. Faltan ${speakableMoney(res.total - amt)} para cubrir el total.`);
            } else {
              speak(`Pago en efectivo con ${speakableMoney(amt)}. El cambio es de ${speakableMoney(res.change)}.`);
            }
          }
          return;
        }
        // Only said "pago con efectivo" without amount -> ask and wait!
        posBridgeRef.current?.setPaymentByVoice?.('Efectivo', '');
        updateExpecting('pos_payment_amount');
        speak('Pago en efectivo seleccionado. ¿Con cuánto paga el cliente? O di exacto.');
        return;
      }

      // 6. Leer carrito / Total ("Suprema total" / "Suprema leer carrito")
      if (/\b(?:leer\s+carrito|que\s+lleva|resumen)\b/.test(cmd)) {
        const snap = posBridgeRef.current?.getSnapshot?.();
        if (!snap?.cart?.length) {
          speak('El carrito está vacío.');
        } else {
          const list = snap.cart
            .map((c) => `${c.quantity} ${speakableUnit(c.quantity, c.product.unit)} de ${c.product.name}`)
            .join(', ');
          speak(`El ticket lleva: ${list}. Total: ${speakableMoney(snap.total)}.`);
        }
        return;
      }

      if (/\b(?:total|cuanto\s+es|cuenta)\b/.test(cmd)) {
        const snap = posBridgeRef.current?.getSnapshot?.();
        if (!snap?.cart?.length) {
          speak('El carrito está vacío, el total es cero pesos.');
        } else {
          speak(
            `El total es de ${speakableMoney(snap.total)} con ${snap.cart.length} ${snap.cart.length === 1 ? 'producto' : 'productos'}.`
          );
        }
        return;
      }

      // 7. Cobrar ("Suprema cobrar" / "Suprema cobrar ahora")
      if (/\b(?:cobrar|cobra|finalizar\s+venta|terminar\s+venta)\b/.test(cmd)) {
        const snap = posBridgeRef.current?.getSnapshot?.();
        if (!snap?.cart?.length) {
          speak('No hay productos en el carrito para cobrar.');
          return;
        }
        if (/\b(?:ahora|directo|ya|sin\s+confirmar)\b/.test(cmd)) {
          const res = await posBridgeRef.current?.checkoutByVoice?.();
          if (res?.ok) {
            const changeTxt = res.sale.change_amount > 0 ? ` Cambio: ${speakableMoney(res.sale.change_amount)}.` : '';
            speak(`Venta ${res.sale.folio} cobrada por ${speakableMoney(res.sale.total)}.${changeTxt}`);
          } else {
            speak(res?.error || 'Error al cobrar la venta.');
          }
        } else {
          updateExpecting('pos_confirm_checkout');
          speak(
            `¿Confirmas cobrar ${speakableMoney(snap.total)} con ${snap.paymentMethod}? Di sí para confirmar o cancelar.`
          );
        }
        return;
      }

      // Only respond "no entendí" if user explicitly invoked wake word or typed the command
      if (hasWakeWord || fromTypedInput) {
        speak('No reconocí ese comando. Puedes decir Suprema ayuda para ver los comandos disponibles.');
      }
    },
    [
      appendLog,
      commitInventoryDraft,
      navigate,
      refreshCatalogCache,
      speak,
      updateDraft,
      updateExpecting,
      updateMode,
      updateStatus,
    ]
  );

  // --- SpeechRecognition Engine with Continuous Auto-Restart ---
  const stopMicrophone = useCallback(() => {
    clearTimeout(restartTimerRef.current);
    updateStatus('off');
    updateExpecting(null);
    updateDraft(null);
    setInterimTranscript('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
  }, [updateDraft, updateExpecting, updateStatus]);

  const startMicrophone = useCallback(
    (initialStatus = 'active', initialMode = null) => {
      if (!SpeechRecognitionAPI) {
        setMicError('Tu navegador no soporta reconocimiento de voz (usa Chrome o Edge). Puedes usar el cuadro de comandos de texto.');
        setPanelOpen(true);
        return;
      }

      setMicError('');
      const targetMode = initialMode || (locationRef.current === '/productos' ? 'inventory' : 'pos');
      updateMode(targetMode);
      updateStatus(initialStatus);

      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }

      const startLoop = () => {
        if (statusRef.current === 'off') return;
        const rec = new SpeechRecognitionAPI();
        rec.lang = 'es-MX';
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onresult = (event) => {
          // Ignore mic input while Suprema itself is speaking (prevents echo loop)
          if (isSpeakingRef.current || Date.now() < suppressUntilRef.current) return;

          let interim = '';
          let finalStr = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const chunk = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              finalStr += chunk + ' ';
            } else {
              interim += chunk;
            }
          }
          setInterimTranscript(interim.trim());
          if (finalStr.trim()) {
            setInterimTranscript('');
            handleTranscript(finalStr.trim(), { fromTypedInput: false });
          }
        };

        rec.onerror = (e) => {
          if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
            setMicError('Permiso de micrófono denegado. Habilítalo en tu navegador para usar a Suprema.');
            stopMicrophone();
          } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
            setMicError(`Error de micrófono: ${e.error}`);
          }
        };

        rec.onend = () => {
          // Automatically keep listening seamlessly while active or standby!
          if (statusRef.current !== 'off') {
            clearTimeout(restartTimerRef.current);
            restartTimerRef.current = setTimeout(() => {
              if (statusRef.current !== 'off') startLoop();
            }, 220);
          }
        };

        recognitionRef.current = rec;
        try {
          rec.start();
        } catch {
          // ignore already-started race
        }
      };

      startLoop();
      if (initialStatus === 'active') {
        speak(
          targetMode === 'inventory'
            ? 'Suprema activada en inventario. Te escucho.'
            : 'Suprema activada. Te escucho.'
        );
      }
    },
    [SpeechRecognitionAPI, handleTranscript, speak, stopMicrophone, updateMode, updateStatus]
  );

  useEffect(() => {
    return () => {
      clearTimeout(restartTimerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const toggleMute = () => {
    voiceMutedRef.current = !voiceMutedRef.current;
    setVoiceMuted(voiceMutedRef.current);
    if (voiceMutedRef.current && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  };

  const processTextCommand = (text) => handleTranscript(text, { fromTypedInput: true });

  return (
    <VoiceAgentContext.Provider
      value={{
        isSupported,
        voiceStatus,
        voiceMode,
        expectingSlot,
        pendingDraft,
        interimTranscript,
        lastHeard,
        lastReply,
        isSpeaking,
        micError,
        panelOpen,
        setPanelOpen,
        voiceMuted,
        toggleMute,
        commandLog,
        startMicrophone,
        stopMicrophone,
        processTextCommand,
        commitInventoryDraft,
        cancelPending: () => {
          updateExpecting(null);
          updateDraft(null);
          speak('Cancelado.');
        },
        registerPosBridge,
        registerInventoryBridge,
      }}
    >
      {children}
    </VoiceAgentContext.Provider>
  );
}

export const useVoiceAgent = () => useContext(VoiceAgentContext);
