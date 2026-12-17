// Lightweight Web Audio API chimes for immediate hands-free voice feedback (no external files)

let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioCtx) audioCtx = new AudioContextClass();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playBeep(freq, durationMs, delayMs = 0, gainVal = 0.08, type = 'sine') {
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const start = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(gainVal, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationMs / 1000 + 0.02);
  } catch {
    // ignore if browser blocks audio before gesture
  }
}

/** Crisp ascending gold chime when "Suprema" or "Torito" wake word arms command listening */
export function playWakeChime() {
  playBeep(587.33, 90, 0, 0.08); // D5
  playBeep(880.0, 130, 85, 0.08); // A5
}

/** Quick single confirm blip when a command is captured */
export function playAcceptChime() {
  playBeep(740.0, 80, 0, 0.06); // F#5
}

/** Gentle descending tone when 5s timeout expires and Suprema returns to standby */
export function playStandbyChime() {
  playBeep(523.25, 100, 0, 0.06); // C5
  playBeep(392.0, 140, 95, 0.05); // G4
}
