// Synthesized Web Audio API sound effects & ambient background dhun
let audioCtx = null;
let bgTimer = null;
let bgEnabled = false;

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
  const ctx = getCtx();
  if (ctx && bgEnabled && !bgTimer) {
    scheduleBgLoop();
  }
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
  osc.stop(startTime + duration + 0.015);
}

// 1. Realistic Multi-Stage Card Shuffle (riffle + bridge + cut)
export function playShuffleSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  // Two riffle passes
  for (let pass = 0; pass < 2; pass++) {
    const base = now + pass * 0.52;
    for (let i = 0; i < 16; i++) {
      const t = base + i * 0.026;
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 0.028);

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1450 + (i % 5) * 320, t);
      filter.Q.setValueAtTime(2.0, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(0.20, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.026);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t);
      src.stop(t + 0.028);
    }
  }

  // Final deck tap/cut
  const tapTime = now + 1.05;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(135, tapTime);
  osc.frequency.exponentialRampToValueAtTime(55, tapTime + 0.08);
  g.gain.setValueAtTime(0.22, tapTime);
  g.gain.exponentialRampToValueAtTime(0.001, tapTime + 0.09);
  osc.connect(g);
  g.connect(ctx.destination);
  osc.start(tapTime);
  osc.stop(tapTime + 0.1);
}

// 2. Crisp Card Deal Slide (for 5-4-4 dealing waves)
export function playDealTickSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = createNoiseBuffer(ctx, 0.045);

  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.setValueAtTime(1900, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.14, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.045);
}

// 3. Realistic Card Throw onto Felt (paper flick + soft felt thud)
export function playCardSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  // Layer A: crisp paper snap/whoosh
  const src = ctx.createBufferSource();
  src.buffer = createNoiseBuffer(ctx, 0.065);

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(2400, now);
  filter.frequency.exponentialRampToValueAtTime(950, now + 0.055);
  filter.Q.setValueAtTime(1.2, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.28, now + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.065);

  // Layer B: soft felt thump
  const thud = ctx.createOscillator();
  const thudGain = ctx.createGain();
  thud.type = "sine";
  thud.frequency.setValueAtTime(125, now + 0.015);
  thud.frequency.exponentialRampToValueAtTime(48, now + 0.075);
  thudGain.gain.setValueAtTime(0.001, now + 0.015);
  thudGain.gain.exponentialRampToValueAtTime(0.18, now + 0.022);
  thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
  thud.connect(thudGain);
  thudGain.connect(ctx.destination);
  thud.start(now + 0.015);
  thud.stop(now + 0.085);
}

// 4. Normal Trick Win Sound
export function playTrickWinSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, 523.25, now, 0.14, "triangle", 0.12);
  playTone(ctx, 659.25, now + 0.09, 0.22, "triangle", 0.14);
}

// 5. Mindi (10) Captured — Winning Team Fanfare Dhun
export function playMindiWinFanfare() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = [
    { f: 523.25, t: 0.00, d: 0.16 },
    { f: 659.25, t: 0.11, d: 0.16 },
    { f: 783.99, t: 0.22, d: 0.18 },
    { f: 1046.5, t: 0.34, d: 0.50 },
  ];
  notes.forEach(n => {
    playTone(ctx, n.f, now + n.t, n.d, "triangle", 0.20);
    playTone(ctx, n.f * 1.5, now + n.t, n.d * 0.8, "sine", 0.06);
  });
}

// 6. Mindi (10) Lost — Losing Team Sound
export function playMindiLoseSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = [
    { f: 392.00, t: 0.00, d: 0.20 },
    { f: 369.99, t: 0.18, d: 0.20 },
    { f: 349.23, t: 0.36, d: 0.22 },
    { f: 311.13, t: 0.54, d: 0.45 },
  ];
  notes.forEach(n => {
    playTone(ctx, n.f, now + n.t, n.d, "sawtooth", 0.09);
  });
}

// 7. Continuous Soft Background Game Dhun (pentatonic ambient loop)
const BG_MELODY = [
  261.63, 329.63, 392.00, 440.00,
  392.00, 329.63, 293.66, 329.63,
  261.63, 392.00, 523.25, 440.00,
  392.00, 329.63, 293.66, 261.63,
];

function scheduleBgLoop() {
  if (!bgEnabled) return;
  const ctx = getCtx();
  if (!ctx || ctx.state !== "running") return;

  const now = ctx.currentTime;
  const stepSec = 0.42;
  BG_MELODY.forEach((freq, idx) => {
    const t = now + idx * stepSec;
    playTone(ctx, freq, t, 0.36, "sine", 0.035);
    if (idx % 4 === 0) {
      playTone(ctx, freq / 2, t, 0.9, "triangle", 0.025);
    }
  });

  clearTimeout(bgTimer);
  bgTimer = setTimeout(scheduleBgLoop, BG_MELODY.length * stepSec * 1000);
}

export function startBgMusic() {
  bgEnabled = true;
  if (!bgTimer) scheduleBgLoop();
}

export function stopBgMusic() {
  bgEnabled = false;
  clearTimeout(bgTimer);
  bgTimer = null;
}

// 8. Victory Applause / Clapping Sound (layered realistic claps)
export function playApplauseSound() {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  // 28 staggered hand-claps over ~2.2 seconds
  for (let i = 0; i < 28; i++) {
    const t = now + i * 0.075 + (Math.random() * 0.03);
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, 0.055);

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1100 + Math.random() * 900, t);
    filter.Q.setValueAtTime(1.3, t);

    const gain = ctx.createGain();
    const fade = i > 20 ? (28 - i) / 8 : 1;
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.18 * fade, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.055);
  }
}
