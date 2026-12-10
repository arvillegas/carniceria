import { useState } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  X,
  Send,
  Sparkles,
  CheckCircle2,
  BookOpen,
  MessageSquare,
  Radio,
  PauseCircle,
} from 'lucide-react';
import { useVoiceAgent } from '../context/VoiceAgentContext';
import { formatCurrency, formatNumber } from '../utils/format';

const EXPECTING_LABELS = {
  pos_product: 'Esperando nombre del producto para agregar...',
  pos_qty: 'Esperando peso o cantidad (ej. "dos kilos y medio", "750 gramos")...',
  pos_payment_amount: 'Esperando monto recibido (ej. "500 pesos" o "exacto")...',
  pos_confirm_checkout: 'Esperando confirmación de cobro ("Sí" o "Cancelar")...',
  inv_product: 'Esperando producto a actualizar en inventario...',
  inv_details: 'Esperando kilos/cantidad, precio o "Guardar"...',
};

const POS_GUIDE = [
  { cmd: 'Suprema activar', desc: 'Activa el asistente en Punto de Venta' },
  { cmd: 'Suprema / Torito agregar [producto] [peso]', desc: 'Ej: "Torito agregar arrachera dos kilos y medio" o "750 gramos"' },
  { cmd: 'Suprema agregar [producto]', desc: 'Espera tu respuesta con el peso/cantidad sin cortarse' },
  { cmd: 'Suprema quitar [producto] / vaciar carrito', desc: 'Elimina un artículo o limpia todo el ticket' },
  { cmd: 'Suprema cliente [nombre]', desc: 'Asigna un cliente o "público general"' },
  { cmd: 'Suprema descuento [monto]', desc: 'Aplica descuento en pesos' },
  { cmd: 'Suprema pago con [efectivo / tarjeta / 500]', desc: 'Define método de pago o monto y calcula cambio' },
  { cmd: 'Suprema total / leer carrito', desc: 'Lee en voz alta el total o el detalle de artículos' },
  { cmd: 'Suprema cobrar', desc: 'Pide confirmación ("Sí") y completa la venta' },
  { cmd: 'Suprema desactivar', desc: 'Pasa a modo espera (reactivable con "Suprema activar")' },
];

const INV_GUIDE = [
  { cmd: 'Suprema activar inventario', desc: 'Abre la pantalla de Inventario en modo voz' },
  { cmd: 'Suprema actualizar inventario', desc: 'Inicia captura guiada paso a paso' },
  { cmd: 'Suprema producto [nombre]', desc: 'Selecciona un producto y lee su stock y precio' },
  { cmd: '[N] kilos / merma [N] kilos / fijar stock [N]', desc: 'Registra entrada, salida, merma o stock exacto' },
  { cmd: 'Precio [monto] / precio costo [monto]', desc: 'Actualiza precio de venta o costo del producto' },
  { cmd: 'Guardar / Aplicar', desc: 'Guarda cambios en PostgreSQL y espera el siguiente producto' },
  { cmd: 'Suprema consultar [producto]', desc: 'Lee stock disponible y precio actual' },
  { cmd: 'Suprema alertas', desc: 'Lee los productos con falta de stock y filtra la tabla' },
  { cmd: 'Suprema cerrar inventario', desc: 'Cierra la sesión guiada de inventario' },
];

export default function SupremaVoiceDock() {
  const {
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
    cancelPending,
  } = useVoiceAgent();

  const [typedCmd, setTypedCmd] = useState('');
  const [panelTab, setPanelTab] = useState('live'); // 'live' | 'guide'

  const handleSendTyped = (e) => {
    e.preventDefault();
    if (!typedCmd.trim()) return;
    processTextCommand(typedCmd.trim());
    setTypedCmd('');
  };

  const expectingLabel = expectingSlot ? EXPECTING_LABELS[expectingSlot] : null;

  return (
    <>
      {/* Live Floating Mini-Bar when Suprema is listening (standby or active) & full panel closed */}
      {voiceStatus !== 'off' && !panelOpen && (
        <div className="fixed bottom-24 xl:bottom-5 right-4 z-40 max-w-sm w-[calc(100vw-2rem)] no-print">
          <div className="bg-[#0A0A0A]/95 backdrop-blur-md text-white rounded-2xl shadow-2xl shadow-black/50 border border-[#E5A93C]/70 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPanelOpen(true)}
                className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
              >
                <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F5C84C] to-[#C8841E] text-[#080808]">
                  {voiceStatus === 'active' && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-xl bg-[#F5C84C] opacity-40" />
                  )}
                  <Mic className="w-4 h-4 relative stroke-[2.5]" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-black uppercase tracking-wider text-[#FDE073]">
                      Suprema
                    </span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        voiceStatus === 'active'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      }`}
                    >
                      {voiceStatus === 'active'
                        ? voiceMode === 'inventory'
                          ? 'Inventario'
                          : 'POS Activo'
                        : 'En Espera'}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-300 truncate">
                    {interimTranscript
                      ? `“${interimTranscript}”`
                      : expectingLabel ||
                        (voiceStatus === 'standby'
                          ? 'Di "Suprema activar" o "Suprema activar inventario"'
                          : lastReply || 'Escuchando comandos...')}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setPanelOpen(true)}
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-[#F5C84C] cursor-pointer"
                >
                  Abrir
                </button>
                <button
                  type="button"
                  onClick={stopMicrophone}
                  title="Apagar micrófono"
                  className="p-1.5 rounded-lg text-stone-400 hover:text-red-400 hover:bg-white/10 cursor-pointer"
                >
                  <MicOff className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Active Waiting Slot Prompt */}
            {expectingLabel && (
              <div className="p-2.5 rounded-xl bg-[#E5A93C]/15 border border-[#E5A93C]/50 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#FDE073] leading-snug">
                  {pendingDraft?.product ? `${pendingDraft.product.name}: ` : ''}
                  {expectingLabel}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {pendingDraft?.type === 'inv_update' && (
                    <button
                      type="button"
                      onClick={commitInventoryDraft}
                      className="px-2 py-1 rounded-lg bg-[#E5A93C] text-[#080808] text-[10px] font-black cursor-pointer"
                    >
                      Guardar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={cancelPending}
                    className="px-2 py-1 rounded-lg bg-white/10 text-stone-200 text-[10px] font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full Expandable Suprema Assistant Drawer */}
      {panelOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs no-print">
          <div className="flex-1" onClick={() => setPanelOpen(false)} />
          <div className="w-full max-w-md bg-[#0E0E0D] text-white h-full shadow-2xl border-l border-[#E5A93C]/50 flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 bg-[#070707] border-b border-[#E5A93C]/35 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="relative w-10 h-10 rounded-xl bg-gradient-to-br from-[#F5C84C] via-[#E5A93C] to-[#B8731C] flex items-center justify-center text-[#080808]">
                  {voiceStatus === 'active' && (
                    <span className="animate-ping absolute inset-0 rounded-xl bg-[#F5C84C] opacity-30" />
                  )}
                  <Sparkles className="w-5 h-5 relative stroke-[2.3]" />
                </div>
                <div>
                  <h2 className="text-base font-black tracking-tight text-white">
                    Agente de Voz <span className="text-[#F5C84C]">Suprema</span>
                  </h2>
                  <p className="text-[11px] text-stone-400">
                    {voiceStatus === 'active'
                      ? `Escucha continua activa · ${voiceMode === 'inventory' ? 'Inventario' : 'Punto de Venta'}`
                      : voiceStatus === 'standby'
                      ? 'En espera · Di "Suprema activar"'
                      : 'Micrófono apagado'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  title={voiceMuted ? 'Activar respuesta de voz' : 'Silenciar respuesta de voz'}
                  className="p-2 rounded-xl text-stone-300 hover:bg-white/10 cursor-pointer"
                >
                  {voiceMuted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-[#F5C84C]" />}
                </button>
                <button
                  type="button"
                  onClick={() => setPanelOpen(false)}
                  className="p-2 rounded-xl text-stone-300 hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Mic Controls */}
            <div className="p-4 border-b border-stone-800 space-y-3 bg-[#141413]">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => startMicrophone('active')}
                  className={`py-2.5 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    voiceStatus === 'active'
                      ? 'bg-gradient-to-r from-[#F5C84C] to-[#D18D24] text-[#080808] shadow-md'
                      : 'bg-white/10 text-stone-200 hover:bg-white/15'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Activar</span>
                </button>
                <button
                  type="button"
                  onClick={() => startMicrophone('standby')}
                  className={`py-2.5 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    voiceStatus === 'standby'
                      ? 'bg-amber-500/25 text-[#FDE073] border border-[#E5A93C]'
                      : 'bg-white/10 text-stone-200 hover:bg-white/15'
                  }`}
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>En Espera</span>
                </button>
                <button
                  type="button"
                  onClick={stopMicrophone}
                  className={`py-2.5 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    voiceStatus === 'off'
                      ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                      : 'bg-white/10 text-stone-200 hover:bg-red-500/20 hover:text-red-300'
                  }`}
                >
                  <MicOff className="w-3.5 h-3.5" />
                  <span>Apagar</span>
                </button>
              </div>

              {micError && (
                <div className="p-2.5 rounded-xl bg-red-950/70 border border-red-500/40 text-xs text-red-200">
                  {micError}
                </div>
              )}

              {!isSupported && (
                <div className="p-2.5 rounded-xl bg-amber-950/60 border border-amber-500/40 text-xs text-amber-200">
                  Reconocimiento de voz nativo disponible en Chrome / Edge. También puedes escribir comandos abajo.
                </div>
              )}

              {/* Tabs */}
              <div className="grid grid-cols-2 bg-black/50 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setPanelTab('live')}
                  className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    panelTab === 'live' ? 'bg-[#E5A93C] text-[#080808]' : 'text-stone-400 hover:text-white'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Consola en Vivo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPanelTab('guide')}
                  className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    panelTab === 'guide' ? 'bg-[#E5A93C] text-[#080808]' : 'text-stone-400 hover:text-white'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Guía de Comandos</span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {panelTab === 'live' ? (
                <>
                  {/* Waiting Slot Status Card */}
                  {expectingLabel && (
                    <div className="p-3.5 rounded-2xl bg-[#E5A93C]/15 border border-[#E5A93C]/60 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#FDE073]">
                          <Radio className="w-3.5 h-3.5 animate-pulse" />
                          Esperando Dato
                        </span>
                        <button
                          type="button"
                          onClick={cancelPending}
                          className="text-[11px] text-stone-300 hover:text-white underline cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                      <p className="text-xs text-white font-semibold">{expectingLabel}</p>

                      {/* Live Inventory Draft Card */}
                      {pendingDraft?.type === 'inv_update' && (
                        <div className="bg-black/60 rounded-xl p-3 space-y-1.5 border border-stone-700 text-xs">
                          <p className="font-bold text-[#F5C84C]">{pendingDraft.product.name}</p>
                          <div className="grid grid-cols-2 gap-2 text-stone-300">
                            <div>
                              <span className="text-stone-500 block text-[10px]">Stock actual</span>
                              <strong>
                                {formatNumber(pendingDraft.product.stock)} {pendingDraft.product.unit}
                              </strong>
                            </div>
                            <div>
                              <span className="text-stone-500 block text-[10px]">Movimiento ({pendingDraft.movement_type})</span>
                              <strong className="text-emerald-400">
                                {pendingDraft.quantity !== null
                                  ? `${formatNumber(pendingDraft.quantity)} ${pendingDraft.product.unit}`
                                  : 'Sin cambio'}
                              </strong>
                            </div>
                            <div>
                              <span className="text-stone-500 block text-[10px]">Precio venta</span>
                              <strong className="text-[#FDE073]">
                                {formatCurrency(pendingDraft.sale_price ?? pendingDraft.product.sale_price)}
                              </strong>
                            </div>
                            <div>
                              <span className="text-stone-500 block text-[10px]">Precio costo</span>
                              <strong>
                                {formatCurrency(pendingDraft.cost_price ?? pendingDraft.product.cost_price)}
                              </strong>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={commitInventoryDraft}
                            className="w-full mt-2 py-2 rounded-lg bg-gradient-to-r from-[#F5C84C] to-[#D18D24] text-[#080808] font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Aplicar y Guardar Cambios</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Interim Live Speech */}
                  {(interimTranscript || isSpeaking) && (
                    <div className="p-3 rounded-xl bg-white/5 border border-stone-700 text-xs">
                      <span className="text-[10px] font-bold uppercase text-[#E5A93C] block mb-1">
                        {isSpeaking ? 'Suprema hablando...' : 'Escuchando en vivo...'}
                      </span>
                      <p className="text-stone-200 italic">{interimTranscript || lastReply}</p>
                    </div>
                  )}

                  {/* Quick Test Chips */}
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500 mb-2">
                      Atajos rápidos (clic para probar)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'Suprema activar',
                        'Torito agregar arrachera dos kilos y medio',
                        'Suprema total',
                        'Suprema pago con 1000',
                        'Suprema activar inventario',
                        'Suprema actualizar inventario',
                        'Suprema alertas',
                      ].map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          onClick={() => processTextCommand(sample)}
                          className="text-[11px] px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-[#E5A93C]/20 border border-stone-800 hover:border-[#E5A93C]/50 text-stone-300 hover:text-[#FDE073] transition cursor-pointer"
                        >
                          {sample}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Conversation Log */}
                  <div className="space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                      Historial reciente
                    </p>
                    {commandLog.length === 0 ? (
                      <p className="text-xs text-stone-500 py-6 text-center">
                        Activa el micrófono y di <strong>“Suprema activar”</strong> o escribe un comando abajo.
                      </p>
                    ) : (
                      commandLog.map((entry) => (
                        <div
                          key={entry.id}
                          className={`p-3 rounded-xl text-xs ${
                            entry.speaker === 'user'
                              ? 'bg-white/8 border border-stone-700 ml-6'
                              : 'bg-[#E5A93C]/12 border border-[#E5A93C]/35 mr-6'
                          }`}
                        >
                          <div className="flex justify-between text-[10px] text-stone-400 mb-1">
                            <span className="font-bold uppercase">
                              {entry.speaker === 'user' ? 'Tú' : 'Suprema'}
                            </span>
                            <span>{entry.time}</span>
                          </div>
                          <p className="text-stone-100 leading-relaxed">{entry.text}</p>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                /* Command Guide Tab */
                <div className="space-y-5">
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-[#F5C84C] mb-2">
                      1. Punto de Venta (POS)
                    </h3>
                    <div className="space-y-2">
                      {POS_GUIDE.map((item) => (
                        <div key={item.cmd} className="p-2.5 rounded-xl bg-white/5 border border-stone-800">
                          <p className="text-xs font-bold text-[#FDE073]">“{item.cmd}”</p>
                          <p className="text-[11px] text-stone-400 mt-0.5">{item.desc}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-[#F5C84C] mb-2">
                      2. Inventario (Espera continua de datos)
                    </h3>
                    <div className="space-y-2">
                      {INV_GUIDE.map((item) => (
                        <div key={item.cmd} className="p-2.5 rounded-xl bg-white/5 border border-stone-800">
                          <p className="text-xs font-bold text-[#FDE073]">“{item.cmd}”</p>
                          <p className="text-[11px] text-stone-400 mt-0.5">{item.desc}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Typed Command Bar */}
            <form onSubmit={handleSendTyped} className="p-3 bg-[#070707] border-t border-stone-800 flex gap-2">
              <input
                type="text"
                value={typedCmd}
                onChange={(e) => setTypedCmd(e.target.value)}
                placeholder={
                  expectingSlot ? 'Escribe el dato esperado...' : 'Escribe un comando (ej. Suprema total)...'
                }
                className="flex-1 px-3 py-2 rounded-xl bg-[#181817] border border-stone-700 text-xs text-white focus:border-[#E5A93C] outline-none"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F5C84C] to-[#D18D24] text-[#080808] font-black text-xs flex items-center gap-1 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
