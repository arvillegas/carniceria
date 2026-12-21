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
import { playWakeChime, playAcceptChime, playStandbyChime } from '../utils/voiceAudio';

const VoiceAgentContext = createContext(null);

const ARMED_TIMEOUT_MS = 5000; // 5 seconds waiting for command after "Suprema" / "Torito"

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
  // voiceStatus: 'off' | 'standby' | 'armed' | 'active'
  const [voiceStatus, setVoiceStatus] = useState('off');
  const [voiceMode, setVoiceMode] = useState('pos'); // 'pos' | 'inventory'
  const [expectingSlot, setExpectingSlot] = useState(null);
  const [pendingDraft, setPendingDraft] = useState(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [bufferedTranscript, setBufferedTranscript] = useState('');
  const [lastHeard, setLastHeard] = useState('');
  const [lastReply, setLastReply] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micError, setMicError] = useState('');
  const [panelOpen, setPanelOpen] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [commandLog, setCommandLog] = useState([]);

  // Configurable pause buffer between spoken command segments (ms)
  const [pauseDelayMs, setPauseDelayMs] = useState(750);
  // Live countdown (0..5000 ms) while in 'armed' state after saying Suprema/Torito
  const [armedRemainingMs, setArmedRemainingMs] = useState(0);

  // Synced Refs for native SpeechRecognition & timers
  const statusRef = useRef('off');
  const modeRef = useRef('pos');
  const expectingRef = useRef(null);
  const draftRef = useRef(null);
  const isSpeakingRef = useRef(false);
  const suppressUntilRef = useRef(0);
  const voiceMutedRef = useRef(false);
  const pauseDelayRef = useRef(750);
  const recognitionRef = useRef(null);
  const restartTimerRef = useRef(null);
  const locationRef = useRef(location.pathname);

  // Utterance aggregation buffer refs
  const utteranceBufferRef = useRef('');
  const lastInterimRef = useRef('');
  const wakeChimedForInterimRef = useRef(false);
  const flushTimerRef = useRef(null);

  // 5-second armed countdown refs
  const armedDeadlineRef = useRef(0);
  const armedIntervalRef = useRef(null);
  const resumeArmedAfterTtsRef = useRef(false);

  // Page Bridges
  const posBridgeRef = useRef(null);
  const invBridgeRef = useRef(null);

  // Cached catalog
  const productsCacheRef = useRef([]);
  const customersCacheRef = useRef([]);

  useEffect(() => {
    locationRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    pauseDelayRef.current = pauseDelayMs;
  }, [pauseDelayMs]);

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
      {
        id: Date.now() + Math.random(),
        speaker,
        text,
        time: new Date().toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      },
      ...prev.slice(0, 24),
    ]);
  }, []);

  // --- 5-Second Armed Window Timer ---
  const clearArmedTimer = useCallback(() => {
    clearInterval(armedIntervalRef.current);
    armedIntervalRef.current = null;
    armedDeadlineRef.current = 0;
    resumeArmedAfterTtsRef.current = false;
    setArmedRemainingMs(0);
  }, []);

  const startArmedCountdown = useCallback(
    (playChime = false) => {
      clearInterval(armedIntervalRef.current);
      if (playChime && !voiceMutedRef.current) {
        playWakeChime();
      }
      updateStatus('armed');

      // If Suprema is currently speaking TTS, wait until TTS ends before ticking down the 5s!
      if (isSpeakingRef.current) {
        resumeArmedAfterTtsRef.current = true;
        setArmedRemainingMs(ARMED_TIMEOUT_MS);
        return;
      }

      armedDeadlineRef.current = Date.now() + ARMED_TIMEOUT_MS;
      setArmedRemainingMs(ARMED_TIMEOUT_MS);

      armedIntervalRef.current = setInterval(() => {
        if (statusRef.current !== 'armed') {
          clearInterval(armedIntervalRef.current);
          armedIntervalRef.current = null;
          setArmedRemainingMs(0);
          return;
        }
        // Pause countdown while user is actively speaking or TTS is talking
        if (isSpeakingRef.current || utteranceBufferRef.current) {
          armedDeadlineRef.current = Date.now() + ARMED_TIMEOUT_MS;
          setArmedRemainingMs(ARMED_TIMEOUT_MS);
          return;
        }
        const remaining = armedDeadlineRef.current - Date.now();
        if (remaining <= 0) {
          clearInterval(armedIntervalRef.current);
          armedIntervalRef.current = null;
          armedDeadlineRef.current = 0;
          setArmedRemainingMs(0);
          // 5 seconds elapsed without a command -> return cleanly to standby!
          updateExpecting(null);
          updateDraft(null);
          updateStatus('standby');
          if (!voiceMutedRef.current) playStandbyChime();
          setLastReply('Tiempo de espera agotado (5s). Volví a modo espera.');
          appendLog('suprema', 'Sin comando en 5 segundos — volví a modo espera.');
        } else {
          setArmedRemainingMs(remaining);
        }
      }, 100);
    },
    [appendLog, updateDraft, updateExpecting, updateStatus]
  );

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
    (text, { armAfterSpeak = false } = {}) => {
      setLastReply(text);
      appendLog('suprema', text);

      if (armAfterSpeak) {
        resumeArmedAfterTtsRef.current = true;
      }

      if (voiceMutedRef.current || typeof window === 'undefined' || !window.speechSynthesis) {
        if (armAfterSpeak && statusRef.current !== 'off') {
          startArmedCountdown(false);
        }
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'es-MX';
        utter.rate = 1.08;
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
        const finishTts = () => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          suppressUntilRef.current = Date.now() + 420;
          if (resumeArmedAfterTtsRef.current && statusRef.current !== 'off') {
            resumeArmedAfterTtsRef.current = false;
            setTimeout(() => {
              if (statusRef.current === 'off') return;
              if (statusRef.current === 'armed' || armAfterSpeak) {
                startArmedCountdown(false);
              }
            }, 430);
          }
        };
        utter.onend = finishTts;
        utter.onerror = finishTts;
        window.speechSynthesis.speak(utter);
      } catch {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
      }
    },
    [appendLog, startArmedCountdown]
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

      await Promise.all([refreshCatalogCache(), refreshAlerts(), invBridgeRef.current?.reload?.()]);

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
      if (wholesale_price !== null && wholesale_price !== undefined) {
        parts.push(`precio mayoreo ${speakableMoney(wholesale_price)}`);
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

  // --- Stop Microphone ---
  const stopMicrophone = useCallback(() => {
    clearTimeout(restartTimerRef.current);
    clearTimeout(flushTimerRef.current);
    clearArmedTimer();
    utteranceBufferRef.current = '';
    lastInterimRef.current = '';
    wakeChimedForInterimRef.current = false;
    setBufferedTranscript('');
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
  }, [clearArmedTimer, updateDraft, updateExpecting, updateStatus]);

  // --- Core Command Dispatcher ---
  const handleTranscript = useCallback(
    async (rawText, { fromTypedInput = false } = {}) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      const norm = normalizeText(cleaned);
      const { hasWakeWord, commandText } = stripWakeWord(cleaned);
      const cmd = hasWakeWord ? commandText : norm;
      const wasStandby = statusRef.current === 'standby';
      const wasArmed = statusRef.current === 'armed';

      // Ignore background chatter in standby if no wake word and not typed manually
      if (wasStandby && !hasWakeWord && !fromTypedInput) {
        return;
      }

      setLastHeard(cleaned);
      appendLog('user', cleaned);

      // CASE 1: User ONLY spoke the wake word ("Suprema" / "Torito") -> ARM 5-second command window!
      if (hasWakeWord && !cmd) {
        if (statusRef.current === 'off' && fromTypedInput) {
          startArmedCountdown(true);
        } else {
          startArmedCountdown(true);
        }
        setLastReply('Te escucho... Di tu comando (5s).');
        appendLog('suprema', 'Suprema lista — esperando comando (5 segundos)...');
        return;
      }

      // If we received a command while armed, play quick accept chime & clear 5s timer during execution
      if (wasArmed || (wasStandby && hasWakeWord)) {
        clearArmedTimer();
        if (!voiceMutedRef.current) playAcceptChime();
      }

      // Track whether this command came from a one-shot wake (standby/armed) vs persistent 'active' session
      const shouldRearmAfter = (wasStandby || wasArmed) && statusRef.current !== 'active';

      // If typed while off, set active gracefully
      if (statusRef.current === 'off' && fromTypedInput) {
        updateStatus('active');
      }

      // Helper to decide post-command state:
      // - If expecting a multi-step slot, stay actively listening (no 5s abort mid-wizard).
      // - If started from standby/armed (one-shot wake), re-arm 5s follow-up window so user can chain another command OR auto-return to standby after 5s!
      const finalizeCommand = (replyText, { keepActiveSession = false } = {}) => {
        if (keepActiveSession) {
          clearArmedTimer();
          updateStatus('active');
          speak(replyText);
          return;
        }
        if (expectingRef.current) {
          // Multi-step slot active (e.g. waiting for kilos, product, or confirmation): keep listening!
          clearArmedTimer();
          updateStatus('active');
          speak(replyText);
          return;
        }
        if (shouldRearmAfter) {
          speak(replyText, { armAfterSpeak: true });
        } else {
          speak(replyText);
        }
      };

      // 2. GLOBAL ALWAYS-AVAILABLE COMMANDS
      if (/\b(?:desactivar|desactiva|dormir|descansar|pausar|silencio)\b/.test(cmd) && (hasWakeWord || wasArmed || fromTypedInput)) {
        clearArmedTimer();
        updateExpecting(null);
        updateDraft(null);
        updateStatus('standby');
        if (!voiceMutedRef.current) playStandbyChime();
        speak('Suprema en espera. Di Suprema o Torito cuando me necesites.');
        return;
      }

      if (/\b(?:apagar|apaga)\b/.test(cmd) && (hasWakeWord || wasArmed || fromTypedInput)) {
        updateExpecting(null);
        updateDraft(null);
        stopMicrophone();
        speak('Suprema apagada.');
        return;
      }

      if (/\b(?:cancelar|cancela|olvidalo|olvida)\b/.test(cmd) && (expectingRef.current || draftRef.current || wasArmed)) {
        updateExpecting(null);
        updateDraft(null);
        finalizeCommand('Operación cancelada.');
        return;
      }

      // Explicit Mode Switching / Activation Commands
      if (/\b(?:activar|abrir|modo|ir\s+a)\s+(?:el\s+)?inventario\b/.test(cmd)) {
        updateMode('inventory');
        updateExpecting(null);
        updateDraft(null);
        if (locationRef.current !== '/productos') navigate('/productos');
        refreshCatalogCache();
        finalizeCommand(
          'Modo inventario activado. Di actualizar inventario o menciona un producto.',
          { keepActiveSession: true }
        );
        return;
      }

      if (
        /\b(?:activar|abrir|modo|ir\s+a)\s+(?:el\s+)?(?:punto\s+de\s+venta|ventas|caja|pos)\b/.test(cmd) ||
        /^activar(?:\s+ahora)?$/.test(cmd) ||
        /^iniciar$/.test(cmd)
      ) {
        updateMode('pos');
        updateExpecting(null);
        updateDraft(null);
        if (locationRef.current !== '/ventas') navigate('/ventas');
        refreshCatalogCache();
        finalizeCommand('Suprema activada en punto de venta. Te escucho.', { keepActiveSession: true });
        return;
      }

      if (/\b(?:finalizar|terminar|concluir|cerrar|salir\s+de)\s+(?:el\s+|la\s+)?(?:actualizacion\s+de\s+)?inventario\b/.test(cmd)) {
        updateExpecting(null);
        updateDraft(null);
        updateMode('pos');
        invBridgeRef.current?.clearFilter?.();

        // Check if there's an open inventory update session -> finish it, lock editing, create pending payable, and read summary!
        try {
          const { data: activeRes } = await api.get('/inventory-sessions/active');
          if (activeRes?.session) {
            const { data: summary } = await api.post(`/inventory-sessions/${activeRes.session.id}/finish`, {
              notes: 'Finalizado por voz (Suprema)',
            });
            invBridgeRef.current?.showSessionSummary?.(summary);
            const cnt = summary.items?.length || 0;
            const totalCost = summary.session?.total_cost || 0;
            const payablesTxt =
              summary.payables?.length > 0
                ? ` Se registró cuenta pendiente de pago folio ${summary.payables.map((p) => p.folio).join(', ')}.`
                : '';
            finalizeCommand(
              `Proceso de inventario ${summary.session.folio} finalizado. Se agregaron ${cnt} ${
                cnt === 1 ? 'producto' : 'productos'
              } por un total de ${speakableMoney(totalCost)}.${payablesTxt} Edición bloqueada nuevamente.`
            );
            return;
          }
        } catch {
          // fallback if session finish fails
        }

        finalizeCommand('No había una actualización de inventario abierta. Sesión cerrada.');
        return;
      }

      if (/\b(?:ayuda|comandos|que\s+puedes\s+hacer)\b/.test(cmd)) {
        setPanelOpen(true);
        finalizeCommand(
          'Di Suprema o Torito seguido de tu comando. Por ejemplo: agregar arrachera dos kilos y medio, pago con 500, total, cobrar, o activar inventario.'
        );
        return;
      }

      // 3. MULTI-STEP SLOT HANDLERS (NO WAKE WORD NEEDED WHILE WAITING FOR DATA!)

      // 3A. Waiting for POS product name
      if (expectingRef.current === 'pos_product' && !hasWakeWord) {
        const products = getProductsList();
        const { value: qty, cleanedText } = parseQuantityAndWeight(cmd);
        const match = findBestMatch(cleanedText || cmd, products);
        if (!match) {
          speak('No encontré ese producto. Repite el nombre o di cancelar.');
          return;
        }
        if (qty && qty > 0) {
          const result = posBridgeRef.current?.addItemByVoice?.(match.item, qty);
          updateExpecting(null);
          updateDraft(null);
          if (result?.ok) {
            finalizeCommand(
              `Agregado ${qty} ${speakableUnit(qty, match.item.unit)} de ${match.item.name}. Total: ${speakableMoney(result.newTotal)}.`
            );
          } else {
            finalizeCommand(result?.error || 'No se pudo agregar el producto.');
          }
        } else {
          updateDraft({ type: 'pos_add', product: match.item });
          updateExpecting('pos_qty');
          speak(`¿Qué peso o cantidad de ${match.item.name} deseas agregar?`);
        }
        return;
      }

      // 3B. Waiting for POS quantity/weight
      if (expectingRef.current === 'pos_qty' && !hasWakeWord) {
        const draft = draftRef.current;
        const { value: qty } = parseQuantityAndWeight(cmd);
        if (!qty || qty <= 0) {
          speak(
            `No entendí la cantidad. Dime los kilos o piezas de ${draft?.product?.name}, por ejemplo dos kilos y medio, o di cancelar.`
          );
          return;
        }
        if (locationRef.current !== '/ventas') navigate('/ventas');
        const result = posBridgeRef.current?.addItemByVoice?.(draft.product, qty);
        updateExpecting(null);
        updateDraft(null);
        if (result?.ok) {
          finalizeCommand(
            `Agregué ${qty} ${speakableUnit(qty, draft.product.unit)} de ${draft.product.name}. El total es ${speakableMoney(result.newTotal)}.`
          );
        } else {
          finalizeCommand(result?.error || 'No pude agregar el producto al carrito.');
        }
        return;
      }

      // 3C. Waiting for Cash Payment Amount
      if (expectingRef.current === 'pos_payment_amount' && !hasWakeWord) {
        if (/\b(?:exacto|justo|completo)\b/.test(cmd)) {
          const snap = posBridgeRef.current?.getSnapshot?.();
          posBridgeRef.current?.setPaymentByVoice?.('Efectivo', snap?.total || '');
          updateExpecting(null);
          finalizeCommand(`Pago en efectivo exacto de ${speakableMoney(snap?.total || 0)}. Di cobrar para finalizar.`);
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
            finalizeCommand(
              `Anoté ${speakableMoney(amt)}, pero el total es ${speakableMoney(res.total)}. Faltan ${speakableMoney(res.total - amt)}.`
            );
          } else {
            finalizeCommand(
              `Pago en efectivo con ${speakableMoney(amt)}. El cambio es de ${speakableMoney(res.change)}. Di cobrar para terminar.`
            );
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
            const changeTxt =
              res.sale.change_amount > 0 ? ` Cambio a entregar: ${speakableMoney(res.sale.change_amount)}.` : '';
            finalizeCommand(
              `Venta ${res.sale.folio} cobrada por ${speakableMoney(res.sale.total)}.${changeTxt} Inventario actualizado.`
            );
          } else {
            finalizeCommand(res?.error || 'No se pudo completar el cobro.');
          }
          return;
        }
        if (/\b(?:no|cancelar|espera|detener)\b/.test(cmd)) {
          updateExpecting(null);
          finalizeCommand('Cobro cancelado. Puedes seguir editando el ticket.');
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

        const draft = {
          type: 'inv_update',
          product: prod,
          movement_type: 'entrada',
          quantity: null,
          sale_price: null,
          cost_price: null,
          wholesale_price: null,
          wholesale_cost: null,
        };

        const priceMatch = cmd.match(/\bprecio(?:\s+de)?(?:\s+(venta|costo|mayoreo))?\s+([a-z0-9.\s]+)$/);
        if (priceMatch) {
          const pVal = parseMoneyAmount(priceMatch[2]);
          if (pVal !== null) {
            if (priceMatch[1] === 'costo') draft.cost_price = pVal;
            else if (priceMatch[1] === 'mayoreo') draft.wholesale_price = pVal;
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
          if (draft.quantity !== null)
            summary.push(`${draft.movement_type} de ${draft.quantity} ${speakableUnit(draft.quantity, prod.unit)}`);
          if (draft.sale_price !== null) summary.push(`precio ${speakableMoney(draft.sale_price)}`);
          speak(
            `${prod.name} seleccionado con ${summary.join(' y ')}. ¿Deseas cambiar precio o kilos, o di guardar para aplicar?`
          );
        } else {
          speak(
            `${prod.name}. Stock actual: ${prod.stock} ${speakableUnit(prod.stock, prod.unit)}, precio ${speakableMoney(prod.sale_price)}. Dime los kilos o cantidad, el nuevo precio, o di guardar.`
          );
        }
        return;
      }

      // 3F. Waiting for Inventory Details
      if (expectingRef.current === 'inv_details') {
        const draft = draftRef.current;

        if (/\b(?:guardar|guarda|aplicar|aplica|confirmar|confirma|listo|terminar\s+producto)\b/.test(cmd)) {
          await commitInventoryDraft();
          return;
        }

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
              wholesale_price: null,
              wholesale_cost: null,
            });
            speak(
              `Cambiado a ${prod.name}. Stock actual ${prod.stock} ${speakableUnit(prod.stock, prod.unit)}, precio ${speakableMoney(prod.sale_price)}. Dime la cantidad o el precio.`
            );
            return;
          }
        }

        const nextDraft = { ...draft };
        const updatesSpoken = [];

        const hasPriceWord = /\b(?:precio|costo|cuesta|vale|pesos)\b/.test(cmd);
        const hasQtyWord =
          /\b(?:kilo|kilos|kilogramo|gramo|gramos|pieza|piezas|paquete|bolsa|bolsas|cantidad|stock|entrada|salida|merma|fijar|ajuste|sumar|restar|medio|cuarto)\b/.test(
            cmd
          );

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

        if (hasQtyWord || !hasPriceWord) {
          const qtySegment = hasPriceWord ? cmd.slice(0, cmd.search(/\b(?:precio|cuesta|vale|costo)\b/)) : cmd;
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
            `Sigo esperando datos de ${draft.product.name}. Puedes decir 20 kilos, precio 310, precio mayoreo 260, o di guardar.`
          );
        }
        return;
      }

      // 4. STANDARD COMMANDS (Work from 'active', 'armed', OR directly with wake word from 'standby'!)

      // --- INVENTORY COMMANDS ---
      if (
        /\b(?:iniciar|empezar|comenzar|arrancar|actualizar|modificar|capturar)\s+(?:el\s+|la\s+)?(?:proceso\s+de\s+)?(?:actualizacion\s+de\s+)?inventario\b/.test(
          cmd
        )
      ) {
        updateMode('inventory');
        if (locationRef.current !== '/productos') navigate('/productos');
        await refreshCatalogCache();
        updateDraft(null);
        updateExpecting('inv_product');

        let folioMsg = '';
        try {
          const { data: ses } = await api.post('/inventory-sessions/start', {
            notes: 'Iniciada por voz (Suprema)',
          });
          if (ses?.session?.folio) {
            folioMsg = ses.already_open
              ? ` La sesión ${ses.session.folio} ya está abierta.`
              : ` Sesión ${ses.session.folio} iniciada y edición habilitada.`;
          }
          invBridgeRef.current?.reloadSession?.();
        } catch {
          // continue gracefully
        }

        finalizeCommand(`Proceso de actualización de inventario activo.${folioMsg} ¿Qué producto deseas actualizar?`, {
          keepActiveSession: true,
        });
        return;
      }

      if (/\b(?:ofertas|promociones)\b/.test(cmd)) {
        try {
          const { data: activeOffers } = await api.get('/offers/active');
          if (/\b(?:ir\s+a|abrir|ver)\b/.test(cmd)) {
            navigate('/ofertas');
          }
          if (!activeOffers.length) {
            finalizeCommand('Actualmente no hay ofertas vigentes.');
          } else {
            const list = activeOffers
              .slice(0, 4)
              .map((o) => o.name)
              .join(', ');
            finalizeCommand(`Hay ${activeOffers.length} ofertas vigentes: ${list}.`);
          }
        } catch {
          finalizeCommand('No pude consultar las ofertas en este momento.');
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
            finalizeCommand('Excelente, no hay productos con falta de stock.');
          } else {
            const top = alerts
              .slice(0, 5)
              .map((a) => `${a.name} con ${a.stock} ${speakableUnit(a.stock, a.unit)}`)
              .join(', ');
            finalizeCommand(`Hay ${alerts.length} productos con stock bajo: ${top}.`);
          }
        } catch {
          finalizeCommand('No pude consultar las alertas en este momento.');
        }
        return;
      }

      if (/\b(?:consultar|cuanto\s+hay|cuanto\s+queda|stock\s+de|existencia)\b/.test(cmd)) {
        const match = findBestMatch(cmd, getProductsList());
        if (!match) {
          finalizeCommand('No encontré ese producto para consultar stock.');
        } else {
          const p = match.item;
          finalizeCommand(
            `${p.name} tiene ${p.stock} ${speakableUnit(p.stock, p.unit)} en inventario y su precio es ${speakableMoney(p.sale_price)}.`
          );
        }
        return;
      }

      if (
        (modeRef.current === 'inventory' || locationRef.current === '/productos') &&
        /\b(?:producto|actualizar)\b/.test(cmd)
      ) {
        if (locationRef.current !== '/productos') navigate('/productos');
        // Require an open inventory session before allowing edits!
        try {
          const { data: activeRes } = await api.get('/inventory-sessions/active');
          if (!activeRes?.session) {
            finalizeCommand(
              'La edición de inventario está bloqueada. Primero di Suprema iniciar inventario para habilitar cambios.'
            );
            return;
          }
        } catch {
          // continue if offline check fails
        }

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
          wholesale_price: null,
          wholesale_cost: null,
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
        finalizeCommand(
          `${prod.name} seleccionado. Stock actual ${prod.stock} ${speakableUnit(prod.stock, prod.unit)}, precio ${speakableMoney(prod.sale_price)}. Dime los kilos o cantidad, el nuevo precio, o di guardar.`,
          { keepActiveSession: true }
        );
        return;
      }

      // --- POS COMMANDS ---
      if (/\b(?:agregar|agrega|anadir|anade|poner|pon|meter|mete)\b/.test(cmd)) {
        updateMode('pos');
        if (locationRef.current !== '/ventas') {
          navigate('/ventas');
          await new Promise((r) => setTimeout(r, 350));
        }
        const products = getProductsList();
        const { value: qty, cleanedText } = parseQuantityAndWeight(cmd);
        const match = findBestMatch(cleanedText || cmd, products);

        if (!match) {
          clearArmedTimer();
          updateStatus('active');
          updateExpecting('pos_product');
          speak('¿Qué producto deseas agregar al carrito?');
          return;
        }

        if (qty && qty > 0) {
          const res = posBridgeRef.current?.addItemByVoice?.(match.item, qty);
          if (res?.ok) {
            finalizeCommand(
              `Agregado ${qty} ${speakableUnit(qty, match.item.unit)} de ${match.item.name}. Total: ${speakableMoney(res.newTotal)}.`
            );
          } else {
            finalizeCommand(res?.error || 'No se pudo agregar al carrito.');
          }
        } else {
          clearArmedTimer();
          updateStatus('active');
          updateDraft({ type: 'pos_add', product: match.item });
          updateExpecting('pos_qty');
          speak(`¿Cuántos ${speakableUnit(2, match.item.unit)} de ${match.item.name} deseas agregar?`);
        }
        return;
      }

      if (/\b(?:quitar|quita|eliminar|elimina|sacar|saca|borrar|borra)\b/.test(cmd)) {
        if (/\b(?:todo|carrito|ticket)\b/.test(cmd)) {
          posBridgeRef.current?.clearCartByVoice?.();
          finalizeCommand('Carrito vaciado.');
          return;
        }
        const snap = posBridgeRef.current?.getSnapshot?.();
        const cartProducts = (snap?.cart || []).map((c) => c.product);
        const match = findBestMatch(cmd, cartProducts);
        if (!match) {
          finalizeCommand('No encontré ese producto dentro del carrito.');
        } else {
          const res = posBridgeRef.current?.removeItemByVoice?.(match.item.id);
          finalizeCommand(`Quité ${match.item.name} del ticket. Nuevo total: ${speakableMoney(res?.newTotal || 0)}.`);
        }
        return;
      }

      if (/\b(?:vaciar|limpiar)\s+(?:el\s+)?(?:carrito|ticket)\b/.test(cmd)) {
        posBridgeRef.current?.clearCartByVoice?.();
        finalizeCommand('Carrito vaciado.');
        return;
      }

      if (/\bcliente\b/.test(cmd)) {
        if (/\b(?:publico|general|mostrador|ninguno)\b/.test(cmd)) {
          posBridgeRef.current?.setCustomerByVoice?.(null);
          finalizeCommand('Cliente cambiado a Público General.');
          return;
        }
        const match = findBestMatch(cmd, getCustomersList());
        if (!match) {
          finalizeCommand('No encontré ese cliente en el catálogo.');
        } else {
          posBridgeRef.current?.setCustomerByVoice?.(match.item.id);
          finalizeCommand(`Cliente seleccionado: ${match.item.name}.`);
        }
        return;
      }

      if (/\bdescuento\b/.test(cmd)) {
        const disc = parseMoneyAmount(cmd);
        if (disc === null) {
          finalizeCommand('Dime el monto del descuento en pesos.');
        } else {
          const res = posBridgeRef.current?.setDiscountByVoice?.(disc);
          finalizeCommand(`Descuento de ${speakableMoney(disc)} aplicado. Nuevo total: ${speakableMoney(res?.newTotal || 0)}.`);
        }
        return;
      }

      if (/\b(?:pago|paga|pagar)\s+con\b/.test(cmd) || /\b(?:tarjeta|transferencia|efectivo)\b/.test(cmd)) {
        if (/\btarjeta\b/.test(cmd)) {
          const res = posBridgeRef.current?.setPaymentByVoice?.('Tarjeta', '');
          finalizeCommand(`Método de pago en tarjeta. Total a cobrar: ${speakableMoney(res?.total || 0)}.`);
          return;
        }
        if (/\btransferencia\b/.test(cmd)) {
          const res = posBridgeRef.current?.setPaymentByVoice?.('Transferencia', '');
          finalizeCommand(`Método de pago por transferencia. Total a cobrar: ${speakableMoney(res?.total || 0)}.`);
          return;
        }
        const amt = parseMoneyAmount(cmd);
        if (amt && amt > 0) {
          const res = posBridgeRef.current?.setPaymentByVoice?.('Efectivo', amt);
          if (res) {
            if (amt < res.total) {
              finalizeCommand(
                `Pago en efectivo con ${speakableMoney(amt)}. Faltan ${speakableMoney(res.total - amt)} para cubrir el total.`
              );
            } else {
              finalizeCommand(`Pago en efectivo con ${speakableMoney(amt)}. El cambio es de ${speakableMoney(res.change)}.`);
            }
          }
          return;
        }
        posBridgeRef.current?.setPaymentByVoice?.('Efectivo', '');
        clearArmedTimer();
        updateStatus('active');
        updateExpecting('pos_payment_amount');
        speak('Pago en efectivo seleccionado. ¿Con cuánto paga el cliente? O di exacto.');
        return;
      }

      if (/\b(?:leer\s+carrito|que\s+lleva|resumen)\b/.test(cmd)) {
        const snap = posBridgeRef.current?.getSnapshot?.();
        if (!snap?.cart?.length) {
          finalizeCommand('El carrito está vacío.');
        } else {
          const list = snap.cart
            .map((c) => `${c.quantity} ${speakableUnit(c.quantity, c.product.unit)} de ${c.product.name}`)
            .join(', ');
          finalizeCommand(`El ticket lleva: ${list}. Total: ${speakableMoney(snap.total)}.`);
        }
        return;
      }

      if (/\b(?:total|cuanto\s+es|cuenta)\b/.test(cmd)) {
        const snap = posBridgeRef.current?.getSnapshot?.();
        if (!snap?.cart?.length) {
          finalizeCommand('El carrito está vacío, el total es cero pesos.');
        } else {
          finalizeCommand(
            `El total es de ${speakableMoney(snap.total)} con ${snap.cart.length} ${snap.cart.length === 1 ? 'producto' : 'productos'}.`
          );
        }
        return;
      }

      if (/\b(?:cobrar|cobra|finalizar\s+venta|terminar\s+venta)\b/.test(cmd)) {
        const snap = posBridgeRef.current?.getSnapshot?.();
        if (!snap?.cart?.length) {
          finalizeCommand('No hay productos en el carrito para cobrar.');
          return;
        }
        if (/\b(?:ahora|directo|ya|sin\s+confirmar)\b/.test(cmd)) {
          const res = await posBridgeRef.current?.checkoutByVoice?.();
          if (res?.ok) {
            const changeTxt = res.sale.change_amount > 0 ? ` Cambio: ${speakableMoney(res.sale.change_amount)}.` : '';
            finalizeCommand(`Venta ${res.sale.folio} cobrada por ${speakableMoney(res.sale.total)}.${changeTxt}`);
          } else {
            finalizeCommand(res?.error || 'Error al cobrar la venta.');
          }
        } else {
          clearArmedTimer();
          updateStatus('active');
          updateExpecting('pos_confirm_checkout');
          speak(
            `¿Confirmas cobrar ${speakableMoney(snap.total)} con ${snap.paymentMethod}? Di sí para confirmar o cancelar.`
          );
        }
        return;
      }

      if (hasWakeWord || wasArmed || fromTypedInput) {
        finalizeCommand('No reconocí ese comando. Di Suprema ayuda para ver la lista.');
      }
    },
    [
      appendLog,
      clearArmedTimer,
      commitInventoryDraft,
      navigate,
      refreshCatalogCache,
      speak,
      startArmedCountdown,
      stopMicrophone,
      updateDraft,
      updateExpecting,
      updateMode,
      updateStatus,
    ]
  );

  // --- Utterance Buffer Flush (waits pauseDelayMs between spoken command chunks) ---
  const flushUtteranceBuffer = useCallback(() => {
    clearTimeout(flushTimerRef.current);
    flushTimerRef.current = null;
    const fullPhrase = utteranceBufferRef.current.trim();
    utteranceBufferRef.current = '';
    setBufferedTranscript('');
    if (fullPhrase) {
      handleTranscript(fullPhrase, { fromTypedInput: false });
    }
  }, [handleTranscript]);

  // --- SpeechRecognition Engine with Utterance Buffer & Auto-Restart ---
  const startMicrophone = useCallback(
    (initialStatus = 'standby', initialMode = null) => {
      if (!SpeechRecognitionAPI) {
        setMicError(
          'Tu navegador no soporta reconocimiento de voz (usa Chrome o Edge). Puedes usar el cuadro de comandos de texto.'
        );
        setPanelOpen(true);
        return;
      }

      setMicError('');
      clearArmedTimer();
      clearTimeout(flushTimerRef.current);
      utteranceBufferRef.current = '';
      setBufferedTranscript('');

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
          // Anti-echo guard while Suprema is speaking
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

          const cleanInterim = interim.trim();
          lastInterimRef.current = cleanInterim;
          setInterimTranscript(cleanInterim);

          // Immediate wake-word arming even while user pauses right after saying "Suprema" or "Torito"
          if (cleanInterim) {
            const interimWake = stripWakeWord(cleanInterim);
            if (
              interimWake.hasWakeWord &&
              !wakeChimedForInterimRef.current &&
              (statusRef.current === 'standby' || (statusRef.current === 'active' && !expectingRef.current))
            ) {
              wakeChimedForInterimRef.current = true;
              startArmedCountdown(true);
            }

            // While user is still speaking, extend the utterance flush delay & refresh the 5s timer
            if (flushTimerRef.current) {
              clearTimeout(flushTimerRef.current);
              flushTimerRef.current = setTimeout(flushUtteranceBuffer, pauseDelayRef.current);
            }
            if (statusRef.current === 'armed') {
              armedDeadlineRef.current = Date.now() + ARMED_TIMEOUT_MS;
              setArmedRemainingMs(ARMED_TIMEOUT_MS);
            }
          }

          if (finalStr.trim()) {
            const finalClean = finalStr.trim();
            lastInterimRef.current = '';
            const combined = `${utteranceBufferRef.current} ${finalClean}`.trim();
            const wakeCheck = stripWakeWord(combined);

            // In standby, ignore non-wake background noise immediately without buffering
            if (statusRef.current === 'standby' && !wakeCheck.hasWakeWord) {
              setInterimTranscript('');
              wakeChimedForInterimRef.current = false;
              return;
            }

            // If the finalized chunk is ONLY the wake word ("Suprema" / "Torito") with no command yet:
            // Immediately arm the 5-second command wait window (no extra wait, no lost command!)
            if (wakeCheck.hasWakeWord && !wakeCheck.commandText && !utteranceBufferRef.current) {
              clearTimeout(flushTimerRef.current);
              flushTimerRef.current = null;
              setBufferedTranscript('');
              setInterimTranscript('');
              const shouldChime = !wakeChimedForInterimRef.current;
              wakeChimedForInterimRef.current = false;
              setLastHeard(finalClean);
              appendLog('user', finalClean);
              startArmedCountdown(shouldChime);
              setLastReply('Te escucho... Di tu comando (5s).');
              appendLog('suprema', 'Suprema lista — esperando comando (5 segundos)...');
              return;
            }

            wakeChimedForInterimRef.current = false;
            utteranceBufferRef.current = combined;
            setBufferedTranscript(combined);
            setInterimTranscript('');

            clearTimeout(flushTimerRef.current);
            flushTimerRef.current = setTimeout(flushUtteranceBuffer, pauseDelayRef.current);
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
          // Rescue single-word wake phrases ("Suprema" / "Torito") if Chrome ended before marking isFinal
          const leftoverInterim = lastInterimRef.current;
          lastInterimRef.current = '';
          if (leftoverInterim && statusRef.current !== 'off') {
            const lw = stripWakeWord(leftoverInterim);
            if (lw.hasWakeWord && !lw.commandText) {
              const shouldChime = !wakeChimedForInterimRef.current;
              wakeChimedForInterimRef.current = false;
              startArmedCountdown(shouldChime);
              setLastReply('Te escucho... Di tu comando (5s).');
            } else if (lw.hasWakeWord && lw.commandText) {
              wakeChimedForInterimRef.current = false;
              handleTranscript(leftoverInterim, { fromTypedInput: false });
            }
          }
          wakeChimedForInterimRef.current = false;

          if (statusRef.current !== 'off') {
            clearTimeout(restartTimerRef.current);
            restartTimerRef.current = setTimeout(() => {
              if (statusRef.current !== 'off') startLoop();
            }, 180);
          }
        };

        recognitionRef.current = rec;
        try {
          rec.start();
        } catch {
          // ignore
        }
      };

      startLoop();
      if (initialStatus === 'active') {
        speak(
          targetMode === 'inventory'
            ? 'Suprema activada en inventario. Te escucho.'
            : 'Suprema activada. Te escucho.'
        );
      } else if (initialStatus === 'armed') {
        startArmedCountdown(true);
      } else if (initialStatus === 'standby') {
        setLastReply('Modo espera activo. Di "Suprema" o "Torito" seguido de tu comando.');
      }
    },
    [
      SpeechRecognitionAPI,
      appendLog,
      clearArmedTimer,
      flushUtteranceBuffer,
      handleTranscript,
      speak,
      startArmedCountdown,
      stopMicrophone,
      updateMode,
      updateStatus,
    ]
  );

  useEffect(() => {
    return () => {
      clearTimeout(restartTimerRef.current);
      clearTimeout(flushTimerRef.current);
      clearInterval(armedIntervalRef.current);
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
        bufferedTranscript,
        lastHeard,
        lastReply,
        isSpeaking,
        micError,
        panelOpen,
        setPanelOpen,
        voiceMuted,
        toggleMute,
        pauseDelayMs,
        setPauseDelayMs,
        armedRemainingMs,
        armedTimeoutMs: ARMED_TIMEOUT_MS,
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
