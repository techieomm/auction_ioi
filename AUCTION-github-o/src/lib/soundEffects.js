// Lightweight synthesized broadcast audio using Web Audio API (no external mp3 dependencies)

let audioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration, type = 'sine', gainPeak = 0.14, delay = 0) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export function playBidSound(muted = false) {
  if (muted) return;
  playTone(660, 0.11, 'triangle', 0.14, 0);
  playTone(990, 0.16, 'sine', 0.12, 0.06);
}

export function playTickSound(muted = false) {
  if (muted) return;
  playTone(880, 0.07, 'square', 0.055, 0);
}

export function playRevealSound(muted = false) {
  if (muted) return;
  playTone(392, 0.14, 'triangle', 0.1, 0);
  playTone(523.25, 0.22, 'triangle', 0.12, 0.08);
}

export function playSoldSound(muted = false) {
  if (muted) return;
  // Bright victory fanfare + gavel punch
  playTone(523.25, 0.18, 'triangle', 0.16, 0);
  playTone(659.25, 0.18, 'triangle', 0.16, 0.09);
  playTone(783.99, 0.22, 'triangle', 0.16, 0.18);
  playTone(1046.5, 0.45, 'sine', 0.18, 0.27);
}

export function playUnsoldSound(muted = false) {
  if (muted) return;
  playTone(310, 0.22, 'sawtooth', 0.08, 0);
  playTone(230, 0.34, 'sawtooth', 0.08, 0.16);
}
