// Synthesized Web Audio API sound effects (zero external assets, instant playback)
let audioCtx = null;

function getCtx() {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio() {
  getCtx();
}

function createNoiseBuffer(ctx, durationSec) {
  const bufferSize = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

// 1. Card Shuffle / Deal Sound (rapid riffle bursts)
export function playShuffleSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const count = 14;

  for (let i = 0; i < count; i++) {
    const t = now + i * 0.048;
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, 0.035);

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1600 + (i % 4) * 350, t);
    filter.Q.setValueAtTime(1.8, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.16, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.032);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.035);
  }
}

// 2. Single Card Play Sound (crisp snap on felt)
export function playCardSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  const src = ctx.createBufferSource();
  src.buffer = createNoiseBuffer(ctx, 0.06);

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(2100, now);
  filter.Q.setValueAtTime(1.4, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.24, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.06);
}

function playTone(ctx, freq, startTime, duration, type = "triangle", volume = 0.14) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0.001, startTime);
  gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.01);
}

// 3. Normal Trick Win Sound
export function playTrickWinSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, 523.25, now, 0.14, "triangle", 0.12);       // C5
  playTone(ctx, 659.25, now + 0.09, 0.22, "triangle", 0.14); // E5
}

// 4. Mindi (10) Captured — Winning Team Fanfare Dhun
export function playMindiWinFanfare() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = [
    { f: 523.25, t: 0.00, d: 0.16 }, // C5
    { f: 659.25, t: 0.11, d: 0.16 }, // E5
    { f: 783.99, t: 0.22, d: 0.18 }, // G5
    { f: 1046.5, t: 0.34, d: 0.48 }, // C6
  ];
  notes.forEach(n => {
    playTone(ctx, n.f, now + n.t, n.d, "triangle", 0.18);
    playTone(ctx, n.f * 1.5, now + n.t, n.d * 0.8, "sine", 0.06);
  });
}

// 5. Mindi (10) Lost — Losing Team Sound
export function playMindiLoseSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = [
    { f: 392.00, t: 0.00, d: 0.20 }, // G4
    { f: 369.99, t: 0.18, d: 0.20 }, // F#4
    { f: 349.23, t: 0.36, d: 0.22 }, // F4
    { f: 311.13, t: 0.54, d: 0.45 }, // Eb4
  ];
  notes.forEach(n => {
    playTone(ctx, n.f, now + n.t, n.d, "sawtooth", 0.09);
  });
}
