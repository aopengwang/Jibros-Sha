import { useSyncExternalStore } from "react";

/*
 * Table sounds, synthesized with Web Audio (no audio files: small, ours, and in key with
 * each other). Paper and wood for cards, a temple bell for your turn, a gong for a fall.
 * Volume and mute live in Settings and are remembered per browser.
 *
 * Browsers only allow audio after the player interacts with the page, so the audio
 * context starts on the first click or key press; sounds before that are skipped.
 */
export type SoundName =
  | "card"
  | "equip"
  | "select"
  | "tick"
  | "tickLast"
  | "damage"
  | "heal"
  | "turn"
  | "slam"
  | "emote"
  | "judgeHit"
  | "judgeMiss"
  | "tariff"
  | "shuffle"
  | "launch"
  | "eject"
  | "whoosh"
  | "splat"
  | "aura"
  | "auraBig"
  | "missile"
  | "boom"
  | "anvil"
  | "beijing"
  | "death"
  | "victory"
  | "defeat";

const KEY = "sgs.sound";
type Prefs = { volume: number; muted: boolean };

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Prefs> | null;
    if (p) return { volume: Math.min(1, Math.max(0, Number(p.volume ?? 0.6))), muted: !!p.muted };
  } catch {
    // storage blocked or bad JSON: defaults
  }
  return { volume: 0.6, muted: false };
}

let prefs = loadPrefs();
const listeners = new Set<() => void>();

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = prefs.muted ? 0 : prefs.volume;
  master.connect(ctx.destination);
  return ctx;
}

/** Start audio on the first interaction (browser autoplay rules). Call once at startup. */
export function initSound(): void {
  const unlock = () => {
    const c = audio();
    if (c && c.state !== "running") void c.resume();
    if (c?.state === "running") {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    }
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

// ---------------------------------------------------------------- building blocks

let scheduledEnd = 0;
function noteEnd(at: number) {
  if (at > scheduledEnd) scheduledEnd = at;
}

/** A tone with an attack/decay envelope. `bend` glides the pitch to that frequency. */
function tone(c: AudioContext, at: number, freq: number, dur: number, gain: number, type: OscillatorType = "sine", bend?: number) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (bend) o.frequency.exponentialRampToValueAtTime(bend, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(master!);
  o.start(at);
  const stopAt = at + dur + 0.05;
  o.stop(stopAt);
  noteEnd(stopAt);
}

let noiseBuf: AudioBuffer | null = null;
/** A burst of filtered noise (paper, cloth, impacts). */
function noise(c: AudioContext, at: number, dur: number, gain: number, from: number, to: number, q = 0.9) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = q;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(master!);
  src.start(at);
  const stopAt = at + dur + 0.05;
  src.stop(stopAt);
  noteEnd(stopAt);
}

/** A struck bell or gong: inharmonic partials that decay at different rates. */
function bell(c: AudioContext, at: number, freq: number, dur: number, gain: number, partials: [number, number][]) {
  for (const [ratio, level] of partials) tone(c, at, freq * ratio, dur / Math.sqrt(ratio), gain * level);
}

// pentatonic notes (Hz)
const N = { D4: 293.7, E4: 329.6, G4: 392, A4: 440, C5: 523.3, D5: 587.3, E5: 659.3, G5: 784, A5: 880, C6: 1046.5, E6: 1318.5, A6: 1760 };

const SOUNDS: Record<SoundName, (c: AudioContext, t: number) => void> = {
  // a card slid onto the table: paper swish + a soft wooden tap
  card: (c, t) => {
    noise(c, t, 0.14, 0.32, 3200, 900);
    tone(c, t + 0.07, 190, 0.08, 0.18, "triangle", 120);
  },
  // gear fastened on: a metallic clink
  equip: (c, t) => {
    tone(c, t, 2200, 0.25, 0.12);
    tone(c, t + 0.02, 3310, 0.18, 0.08);
    noise(c, t, 0.05, 0.12, 5000, 3000, 2);
  },
  // picking up a card: a tiny paper tick
  select: (c, t) => noise(c, t, 0.05, 0.16, 4500, 2500, 1.5),
  // the countdown's last seconds: woodblock, higher on the final one
  tick: (c, t) => tone(c, t, 1150, 0.06, 0.22, "triangle", 900),
  tickLast: (c, t) => tone(c, t, 1550, 0.09, 0.28, "triangle", 1200),
  // a hit: low thud and a crack
  damage: (c, t) => {
    tone(c, t, 150, 0.3, 0.7, "sine", 48);
    noise(c, t, 0.08, 0.35, 1400, 500);
  },
  // healing: two jade chimes
  heal: (c, t) => {
    bell(c, t, N.E6, 0.6, 0.12, [[1, 1], [2.76, 0.3]]);
    bell(c, t + 0.11, N.A6, 0.7, 0.1, [[1, 1], [2.76, 0.3]]);
  },
  // your turn: a small temple bell
  turn: (c, t) => bell(c, t, N.C5, 1.6, 0.22, [[1, 1], [2, 0.5], [2.76, 0.35], [5.4, 0.15]]),
  // a killing blow lands: a heavy body-blow thump and a crack
  slam: (c, t) => {
    tone(c, t, 95, 0.55, 0.95, "sine", 34);
    tone(c, t, 190, 0.14, 0.4, "triangle", 70);
    noise(c, t, 0.22, 0.55, 2400, 260, 0.7);
  },
  // an emote pops up: a light two-note woodblock
  emote: (c, t) => {
    tone(c, t, 880, 0.09, 0.12, "triangle", 760);
    tone(c, t + 0.07, 1320, 0.11, 0.1, "triangle", 1180);
  },
  // a judgment hits: the seal's tap, then a rising pair of jade chimes
  judgeHit: (c, t) => {
    noise(c, t, 0.06, 0.3, 1800, 700);
    bell(c, t + 0.04, N.A5, 0.7, 0.12, [[1, 1], [2.76, 0.3]]);
    bell(c, t + 0.15, N.E6, 0.9, 0.11, [[1, 1], [2.76, 0.3]]);
  },
  // a judgment misses: the seal thuds down over a low, falling drum
  judgeMiss: (c, t) => {
    tone(c, t, 120, 0.4, 0.6, "sine", 52);
    noise(c, t, 0.12, 0.4, 1600, 300);
    tone(c, t + 0.05, N.E4, 0.5, 0.09, "triangle", N.D4 * 0.7);
  },
  // a Tariff stamp lands: a heavy wooden thud, then a cash-register ching
  tariff: (c, t) => {
    tone(c, t, 82, 0.6, 1.0, "sine", 30);
    tone(c, t, 170, 0.16, 0.45, "triangle", 85);
    noise(c, t, 0.26, 0.6, 2000, 220, 0.7);
    bell(c, t + 0.16, N.E6, 0.55, 0.09, [[1, 1], [2.76, 0.3]]);
    bell(c, t + 0.24, N.A6, 0.7, 0.08, [[1, 1], [2.76, 0.3]]);
  },
  // the discards shuffled into a new deck: two riffles (a run of quick paper flicks) and a tap
  shuffle: (c, t) => {
    for (const [start, n] of [[0.35, 12], [0.75, 10]] as const) {
      for (let i = 0; i < n; i++) noise(c, t + start + i * 0.018, 0.03, 0.12, 5200 - i * 120, 2600, 1.4);
    }
    tone(c, t + 1.12, 210, 0.08, 0.16, "triangle", 140);
  },
  // a rocket launch: ignition crackle, a deep rumble, then a roar that climbs away
  launch: (c, t) => {
    for (let i = 0; i < 6; i++) noise(c, t + i * 0.05, 0.06, 0.25, 3000, 1200, 1.2); // ignition
    tone(c, t + 0.1, 46, 2.2, 0.7, "sine", 70); // the rumble
    noise(c, t + 0.1, 2.3, 0.55, 160, 120, 0.5);
    noise(c, t + 0.6, 1.9, 0.4, 500, 2600, 0.6); // the roar, rising as it climbs
  },
  // gear jettisoned from the rocket: separation charges popping, a metal clunk each
  eject: (c, t) => {
    for (let i = 0; i < 3; i++) {
      noise(c, t + i * 0.09, 0.09, 0.35, 2400, 600, 0.8);
      tone(c, t + i * 0.09, 320 - i * 40, 0.12, 0.18, "square", 140);
    }
  },
  // something thrown: air rushing past, rising then falling
  whoosh: (c, t) => {
    noise(c, t, 0.35, 0.22, 600, 2600, 1.6);
    noise(c, t + 0.3, 0.3, 0.16, 2600, 900, 1.6);
  },
  // a bottle of oil bursting: a glassy pop, then a wet, low splat
  splat: (c, t) => {
    tone(c, t, 1700, 0.05, 0.1, "triangle", 900);
    noise(c, t, 0.32, 0.5, 900, 140, 0.6);
    tone(c, t + 0.01, 140, 0.25, 0.4, "sine", 60);
    noise(c, t + 0.08, 0.2, 0.18, 500, 250, 2);
  },
  // a little aura: an airy shimmer rising, three high chimes climbing
  aura: (c, t) => {
    noise(c, t, 0.6, 0.12, 1800, 6000, 1.2);
    [N.E5, N.A5, N.E6].forEach((f, i) => bell(c, t + 0.06 + i * 0.09, f, 0.7, 0.07, [[1, 1], [2.76, 0.25]]));
  },
  // the full aura: a deep swell, a long rising rush of air, a shining chord and a bright bell
  auraBig: (c, t) => {
    tone(c, t, 55, 1.8, 0.75, "sine", 110);
    noise(c, t, 1.8, 0.3, 300, 5200, 0.8);
    [N.A4, N.E5, N.A5, N.C6].forEach((f, i) => tone(c, t + 0.25 + i * 0.07, f, 1.6, 0.07, "triangle"));
    bell(c, t + 0.4, N.A6, 1.4, 0.1, [[1, 1], [2.76, 0.3], [5.4, 0.12]]);
  },
  // a missile fired: a sharp ignition pop and a hiss that streaks away
  missile: (c, t) => {
    noise(c, t, 0.05, 0.3, 2500, 1200, 1);
    noise(c, t + 0.02, 0.55, 0.2, 2200, 6000, 1.5);
  },
  // a missile hits: a crack and a deep boom
  boom: (c, t) => {
    noise(c, t, 0.08, 0.5, 3000, 800, 0.7);
    tone(c, t, 70, 0.7, 0.9, "sine", 30);
    noise(c, t + 0.02, 0.6, 0.45, 600, 90, 0.5);
  },
  // the hammer strikes: a metallic clang on an anvil, ringing out
  anvil: (c, t) => {
    noise(c, t, 0.04, 0.4, 5000, 2000, 1);
    bell(c, t, 880, 0.9, 0.16, [[1, 1], [2.4, 0.45], [3.9, 0.3], [5.6, 0.15]]);
    tone(c, t, 150, 0.2, 0.3, "sine", 80);
  },
  // a player falls: a deep gong
  // What's up Beijing! (until a sound file is dropped in): a gong, then a bright rising call
  beijing: (c, t) => {
    bell(c, t, 130.8, 2.2, 0.4, [[1, 1], [1.48, 0.55], [2.2, 0.35], [3.3, 0.18]]);
    [N.D5, N.E5, N.G5, N.A5].forEach((f, i) => tone(c, t + 0.25 + i * 0.09, f, 0.45, 0.13, "triangle"));
  },
  death: (c, t) => {
    bell(c, t, 98, 2.6, 0.45, [[1, 1], [1.48, 0.6], [2.2, 0.4], [3.3, 0.2]]);
    noise(c, t, 0.4, 0.12, 400, 120);
  },
  victory: (c, t) => [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6].forEach((f, i) => tone(c, t + i * 0.11, f, 0.5, 0.16, "triangle")),
  defeat: (c, t) => [N.A4, N.G4, N.E4, N.D4].forEach((f, i) => tone(c, t + i * 0.2, f, 0.7, 0.13, "triangle")),
};

/**
 * Play a sound now (or `delay` seconds from now). Silent when muted or not yet unlocked.
 * A file in client/public/sfx named after the sound (card.mp3, shuffle.mp3...) replaces the
 * built-in one; until the list of files has loaded, the built-in one plays.
 * Resolves once the sound finishes playing.
 */
export function play(name: SoundName, delay = 0): Promise<void> {
  if (prefs.muted || prefs.volume === 0) return Promise.resolve();
  const c = audio();
  if (!c || c.state !== "running") return Promise.resolve();
  const file = sfxKnown?.[name];
  if (file) {
    return playFile(c, name, file, delay);
  }
  if (sfxKnown === null) void sfxManifest(); // (load the list for next time)
  return playBuiltin(c, name, delay);
}

function playBuiltin(c: AudioContext, name: SoundName, delay: number): Promise<void> {
  const startAt = c.currentTime + 0.01 + delay;
  scheduledEnd = startAt;
  SOUNDS[name](c, startAt);
  // test hook: what played (browser tests check the right sounds fire)
  const w = window as unknown as { __sgsSounds?: string[] };
  (w.__sgsSounds ??= []).push(name);
  if (w.__sgsSounds.length > 100) w.__sgsSounds.shift();
  const ms = Math.max(0, (scheduledEnd - c.currentTime) * 1000);
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function waitForSource(c: AudioContext, src: AudioBufferSourceNode, startAt: number, duration: number): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve();
    };
    const maxWaitMs = Math.max(0, (startAt - c.currentTime + duration + 0.25) * 1000);
    const timer = window.setTimeout(finish, maxWaitMs);
    src.onended = finish;
  });
}

// ---------------------------------------------------------------- dropped-in sound files

/*
 * Skill sound effects from client/public/sfx (served at /sfx, listed by /api/sfx): a file
 * named after the skill replaces its built-in sound. Loaded once, played through the same
 * volume and mute as everything else.
 */
let sfxList: Promise<Record<string, string>> | null = null;
/** The files present, once the list has loaded (null before). */
let sfxKnown: Record<string, string> | null = null;
const sfxBuffers = new Map<string, Promise<AudioBuffer | null>>();

function sfxManifest(): Promise<Record<string, string>> {
  sfxList ??= fetch("/api/sfx")
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
    .catch(() => ({}))
    .then((list) => (sfxKnown = list));
  return sfxList;
}

/** Play a dropped-in sound file (decoded once), falling back to the built-in sound. The
 *  file's leading silence is skipped, so the sound lands when it's scheduled. */
function playFile(c: AudioContext, name: SoundName, url: string, delay: number): Promise<void> {
  const w = window as unknown as { __sgsSounds?: string[] };
  const when = c.currentTime + 0.01 + delay; // (fixed now: decoding mustn't push it later)
  return sfxBuffer(c, url).then((buf) => {
    if (!buf) {
      return playBuiltin(c, name, Math.max(0, when - c.currentTime - 0.01));
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(master!);
    const offset = sfxAudible.get(url)?.start ?? 0;
    const startAt = Math.max(when, c.currentTime);
    src.start(startAt, offset);
    (w.__sgsSounds ??= []).push(`sfx:${name}`);
    return waitForSource(c, src, startAt, Math.max(0, buf.duration - offset));
  });
}

/** Where each decoded file's sound actually is (seconds): it may open and end in silence. */
const sfxAudible = new Map<string, { start: number; length: number }>();

/** The audible part of a sound: from the first to the last sample above a whisper. */
export function audibleSpan(data: Float32Array, rate: number, threshold = 0.02): { start: number; length: number } {
  let first = -1;
  let last = -1;
  for (let i = 0; i < data.length; i++) {
    if (Math.abs(data[i]) >= threshold) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return { start: 0, length: data.length / rate };
  return { start: first / rate, length: (last - first + 1) / rate };
}

function sfxBuffer(c: AudioContext, url: string): Promise<AudioBuffer | null> {
  let b = sfxBuffers.get(url);
  if (!b) {
    b = fetch(url)
      .then((r) => r.arrayBuffer())
      .then((data) => c.decodeAudioData(data))
      .then((buf) => {
        sfxAudible.set(url, audibleSpan(buf.getChannelData(0), buf.sampleRate));
        return buf;
      })
      .catch(() => null);
    sfxBuffers.set(url, b);
  }
  return b;
}

/**
 * Play skill `name`'s sound file if there is one, otherwise the built-in `fallback`.
 * `volume`: how loud this file plays, relative to the rest (1 = as recorded).
 * Resolves once the sound finishes playing.
 */
export function playSfx(name: string, fallback: SoundName, delay = 0, volume = 1): Promise<void> {
  if (prefs.muted || prefs.volume === 0) return Promise.resolve();
  const c = audio();
  if (!c || c.state !== "running") return Promise.resolve();
  const w = window as unknown as { __sgsSounds?: string[] };
  const when = c.currentTime + 0.01 + delay;
  return sfxManifest().then(async (list) => {
    const url = list[name];
    const buf = url ? await sfxBuffer(c, url) : null;
    if (!buf) {
      return play(fallback, Math.max(0, when - c.currentTime - 0.01));
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    if (volume !== 1) {
      const gain = c.createGain();
      gain.gain.value = volume;
      src.connect(gain).connect(master!);
    } else {
      src.connect(master!);
    }
    const startAt = Math.max(when, c.currentTime);
    src.start(startAt);
    (w.__sgsSounds ??= []).push(`sfx:${name}`);
    return waitForSource(c, src, startAt, buf.duration);
  });
}

/**
 * A kill streak of `level` kills: one war-drum beat per kill (in time with the banner's
 * marks), then a gong that rises with the streak; from five kills a brass blare joins in,
 * and seven brings a full fanfare.
 */
export function playStreak(level: number, delay = 0.26): void {
  if (prefs.muted || prefs.volume === 0) return;
  const c = audio();
  if (!c || c.state !== "running") return;
  const t0 = c.currentTime + 0.01 + delay;
  const beat = 0.11;
  for (let i = 0; i < level; i++) {
    const at = t0 + i * beat;
    tone(c, at, 72 + i * 7, 0.34, 0.85, "sine", 38); // the drum's body
    noise(c, at, 0.07, 0.35, 900, 300); // the skin
  }
  const hit = t0 + level * beat + 0.05;
  bell(c, hit, 98 * Math.pow(1.122, level - 2), 2.6, 0.38 + level * 0.03, [[1, 1], [1.48, 0.6], [2.2, 0.4], [3.3, 0.2]]);
  noise(c, hit, 0.5, 0.18, 500, 120);
  if (level >= 5) {
    const root = level >= 7 ? N.A4 : N.E4;
    [1, 1.5, 2].forEach((r, i) => tone(c, hit + 0.02 * i, root * r, 0.9 + level * 0.08, 0.1, "sawtooth"));
  }
  if (level >= 7) [N.C5, N.E5, N.A5, N.C6].forEach((f, i) => tone(c, hit + 0.35 + i * 0.09, f, 0.8, 0.12, "triangle"));
  const w = window as unknown as { __sgsSounds?: string[] };
  (w.__sgsSounds ??= []).push(`streak${level}`);
  if (w.__sgsSounds.length > 100) w.__sgsSounds.shift();
}

/** Play a batch (several log entries at once): each distinct sound once, staggered. (The
 *  card sound isn't played from here: each card animation plays its own as it starts.) */
export function playAll(names: SoundName[]): void {
  [...new Set(names)].forEach((n, i) => play(n, i * 0.07));
}

// ---------------------------------------------------------------- settings

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // not remembered, fine
  }
  if (master && ctx) master.gain.setTargetAtTime(prefs.muted ? 0 : prefs.volume, ctx.currentTime, 0.02);
  listeners.forEach((l) => l());
}

export function setVolume(v: number): void {
  prefs = { ...prefs, volume: Math.min(1, Math.max(0, v)), muted: v > 0 ? false : prefs.muted };
  save();
}

export function setMuted(muted: boolean): void {
  prefs = { ...prefs, muted };
  save();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** For the background music (music.ts), which the mute button silences too. */
export const soundMuted = (): boolean => prefs.muted;
export const onSoundChange = subscribe;

export function useSoundPrefs(): Prefs {
  return useSyncExternalStore(subscribe, () => prefs);
}
