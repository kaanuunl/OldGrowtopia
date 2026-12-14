"use client";

/**
 * Animation and sound helpers of the chance games.
 *
 * Animations run on requestAnimationFrame (not CSS transitions) so a game can
 * react while something moves: tick when a roulette tile passes the marker,
 * flick the wheel's pointer, play a sound when a ball hits a pin. "Fast" mode
 * shortens every animation; reduced motion skips them.
 *
 * Sounds are synthesised with WebAudio (no files to download). The player
 * turns them off with the sound switch; both switches are remembered in this
 * browser only.
 */

export const prefs = { sound: true, turbo: false, instant: false };

const KEY = "ogt-games-prefs";

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) Object.assign(prefs, JSON.parse(raw));
  } catch {
    /* private mode: defaults */
  }
  return { ...prefs };
}

export function savePrefs(next: Partial<typeof prefs>) {
  Object.assign(prefs, next);
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

export const reduceMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The duration after "fast" mode and reduced motion. */
export function dur(ms: number) {
  if (reduceMotion() || prefs.instant) return 0; // @note "no animations": every round shows its result at once
  return prefs.turbo ? Math.round(ms * 0.35) : ms;
}

export const ease = {
  linear: (t: number) => t,
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  outQuart: (t: number) => 1 - (1 - t) ** 4,
  outQuint: (t: number) => 1 - (1 - t) ** 5,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
  /** Fast start, long slow tail: the roulette strip and the case reel. */
  reel: (t: number) => 1 - (1 - t) ** 4.2,
};

/** Runs `frame(progress 0..1)` for `ms` (already scaled by dur()); resolves at the end. */
export function tween(ms: number, frame: (p: number, raw: number) => void, easing: (t: number) => number = ease.outCubic) {
  return new Promise<void>((resolve) => {
    if (ms <= 0) {
      frame(1, 1);
      resolve();
      return;
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const raw = Math.min(1, (now - t0) / ms);
      frame(easing(raw), raw);
      if (raw < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

export const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* Sounds                                                              */
/* ------------------------------------------------------------------ */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function audio() {
  if (!prefs.sound || typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.22;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, ms: number, type: OscillatorType = "square", vol = 0.5, slideTo?: number, delay = 0) {
  const a = audio();
  if (!a || !master) return;
  const t = a.currentTime + delay / 1000;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + ms / 1000);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + ms / 1000);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + ms / 1000 + 0.02);
}

function noise(ms: number, vol = 0.6, lowpass = 1200) {
  const a = audio();
  if (!a || !master) return;
  const len = Math.floor((a.sampleRate * ms) / 1000);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = lowpass;
  const g = a.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start();
}

let lastTick = 0;
export const sfx = {
  /** A reel/wheel tick; throttled so a fast strip does not buzz. */
  tick(pitch = 1) {
    const now = performance.now();
    if (now - lastTick < 28) return;
    lastTick = now;
    tone(1400 * pitch, 35, "square", 0.18);
  },
  pin(pitch = 1) {
    tone(900 * pitch + Math.random() * 120, 60, "triangle", 0.25);
  },
  click() {
    tone(660, 45, "square", 0.2);
  },
  start() {
    tone(330, 90, "square", 0.25, 660);
  },
  gem(step = 0) {
    const f = 700 * 2 ** (Math.min(step, 12) / 12);
    tone(f, 120, "triangle", 0.4);
    tone(f * 1.5, 160, "sine", 0.25, undefined, 60);
  },
  win(big = false) {
    const notes = big ? [523, 659, 784, 1047, 1319] : [523, 659, 784];
    notes.forEach((n, i) => tone(n, 180, "triangle", 0.4, undefined, i * 85));
  },
  lose() {
    tone(260, 260, "sawtooth", 0.22, 110);
  },
  boom() {
    noise(650, 0.9, 900);
    tone(120, 400, "sine", 0.6, 40);
  },
  cash() {
    tone(1568, 70, "square", 0.25);
    tone(2093, 140, "square", 0.25, undefined, 70);
  },
  whoosh() {
    noise(380, 0.35, 2600);
  },
};
