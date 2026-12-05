import { play } from "../sound";
import { fxSpeed } from "./stage";
import s from "./Jensen.module.css";

/*
 * Jensen Huang's skills on the table (all drawn on the effects layer; the table never moves):
 * - Leather Jacket: a black leather jacket drops onto his hero card and wraps it, with a glint.
 * - Honeypot: a spy appears at his card's side and three GPUs hop off his card into her hands.
 * - Supply Chain: when the judgment comes up black, a GPU flies off his card into the deck.
 * The GPU (GPU_SVG) is our own drawing of a graphics card: no maker's logo.
 */

/** Lengths at speed 1 (ms). server/net/pacing.py has the same numbers. */
export const JACKET_MS = 1300;
export const HONEYPOT_MS = 2000;
export const GPU_FLY_MS = 1000;

/** A graphics card: black shroud, green trim, two fans, gold contacts, the metal bracket. */
export const GPU_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 52" width="100%" height="100%" aria-hidden="true">
  <rect x="2" y="4" width="6" height="40" rx="1" fill="#b9bec6" stroke="#5a5f66" stroke-width="1"/>
  <rect x="8" y="6" width="88" height="36" rx="5" fill="#1b1d20" stroke="#76b900" stroke-width="2"/>
  <path d="M8 34 H96" stroke="#76b900" stroke-width="2"/>
  <g fill="#2c3035" stroke="#4a4f56" stroke-width="1.5">
    <circle cx="32" cy="20" r="11"/><circle cx="70" cy="20" r="11"/>
  </g>
  <g fill="#555b63">
    <path d="M32 20 L32 10 Q38 13 34 19 Z M32 20 L42 20 Q39 26 33 22 Z M32 20 L32 30 Q26 27 30 21 Z M32 20 L22 20 Q25 14 31 18 Z"/>
    <path d="M70 20 L70 10 Q76 13 72 19 Z M70 20 L80 20 Q77 26 71 22 Z M70 20 L70 30 Q64 27 68 21 Z M70 20 L60 20 Q63 14 69 18 Z"/>
  </g>
  <circle cx="32" cy="20" r="2.5" fill="#76b900"/><circle cx="70" cy="20" r="2.5" fill="#76b900"/>
  <rect x="24" y="42" width="56" height="6" fill="#2a5a10"/>
  <path d="M27 42v6M31 42v6M35 42v6M39 42v6M43 42v6M47 42v6M55 42v6M59 42v6M63 42v6M67 42v6M71 42v6M75 42v6" stroke="#e8c45a" stroke-width="2"/>
</svg>`;

/** A black leather jacket, open at the front: collar, zip, pockets, a shine on the leather. */
const JACKET_SVG = `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
  <path d="M30 8 L50 18 L70 8 L92 20 L98 70 L82 72 L80 96 L20 96 L18 72 L2 70 L8 20 Z" fill="#141210" stroke="#3a332c" stroke-width="2" stroke-linejoin="round"/>
  <path d="M30 8 L42 40 L50 18 M70 8 L58 40 L50 18" fill="#221d19" stroke="#4a4038" stroke-width="2" stroke-linejoin="round"/>
  <path d="M50 22 V96" stroke="#9a9a9a" stroke-width="1.5" stroke-dasharray="2 2"/>
  <path d="M26 66 H40 M60 66 H74" stroke="#9a9a9a" stroke-width="1.5"/>
  <path d="M18 72 L18 60 M82 72 L82 60" stroke="#3a332c" stroke-width="2"/>
  <path d="M14 26 Q20 46 16 64" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="4" stroke-linecap="round"/>
  <path d="M62 30 Q70 50 66 80" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="5" stroke-linecap="round"/>
</svg>`;

/** Our own spy: wide-brimmed hat, dark glasses, long hair, a belted trench coat. */
const SPY_SVG = `<svg viewBox="0 0 60 100" width="100%" height="100%" aria-hidden="true">
  <path d="M14 40 Q10 62 14 74 L22 74 L22 44 Z M46 40 Q50 62 46 74 L38 74 L38 44 Z" fill="#3a2418"/>
  <path d="M12 52 L20 40 L40 40 L48 52 L52 96 L8 96 Z" fill="#8a6a3e" stroke="#3d2c18" stroke-width="1.5" stroke-linejoin="round"/>
  <path d="M30 42 L24 70 M30 42 L36 70" stroke="#3d2c18" stroke-width="1.5"/>
  <rect x="10" y="68" width="40" height="5" fill="#3d2c18"/>
  <rect x="27" y="67" width="6" height="7" fill="none" stroke="#c9a35a" stroke-width="1.5"/>
  <ellipse cx="30" cy="28" rx="9.5" ry="11" fill="#f0c9a6"/>
  <path d="M20 26 Q18 44 22 50 L24 30 Z M40 26 Q42 44 38 50 L36 30 Z" fill="#3a2418"/>
  <rect x="21" y="25" width="8" height="4.5" rx="2" fill="#111"/>
  <rect x="31" y="25" width="8" height="4.5" rx="2" fill="#111"/>
  <path d="M29 27 H31" stroke="#111" stroke-width="1.5"/>
  <path d="M27 34.5 Q30 36.5 33 34.5" fill="none" stroke="#c0261c" stroke-width="2" stroke-linecap="round"/>
  <ellipse cx="30" cy="18" rx="22" ry="4.5" fill="#1d1a17"/>
  <path d="M19 18 Q20 6 30 6 Q40 6 41 18 Z" fill="#1d1a17"/>
  <path d="M19.5 15 H40.5" stroke="#8a1c14" stroke-width="2.5"/>
</svg>`;

type Box = { x: number; y: number; w: number; h: number };

/** An element's box (centre and size), in layer pixels. */
function box(layer: HTMLElement, el: Element | null | undefined): Box | null {
  const r = el?.getBoundingClientRect();
  if (!r || !r.width) return null;
  const base = layer.getBoundingClientRect();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size
  return {
    x: (r.left + r.width / 2 - base.left) / zoom,
    y: (r.top + r.height / 2 - base.top) / zoom,
    w: r.width / zoom,
    h: r.height / zoom,
  };
}
const heroCard = (layer: HTMLElement, seat: number) => {
  const el = document.querySelector(`[data-seat="${seat}"]`);
  return box(layer, el?.querySelector(".hero-face") ?? el);
};

function div(parent: Element, cls: string, html?: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  if (html) e.innerHTML = html;
  parent.appendChild(e);
  return e;
}

function finish(root: HTMLElement, total: number): Promise<void> {
  return new Promise((done) =>
    window.setTimeout(() => {
      root.remove();
      done();
    }, total),
  );
}

/** A high hop from p to q, as Web Animation keyframes (with a tumble and a squash). */
function hop(p: { x: number; y: number }, q: { x: number; y: number }, lift: number, spin: number): Keyframe[] {
  const c = { x: (p.x + q.x) / 2, y: Math.min(p.y, q.y) - lift };
  const frames: Keyframe[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const x = (1 - t) ** 2 * p.x + 2 * (1 - t) * t * c.x + t ** 2 * q.x;
    const y = (1 - t) ** 2 * p.y + 2 * (1 - t) * t * c.y + t ** 2 * q.y;
    frames.push({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${spin * t}deg) scale(${1 - 0.35 * t})` });
  }
  return frames;
}

export const jacketSound = () => play("equip");
export const honeypotSound = () => play("whoosh");
export const gpuFlySound = () => play("card");

/** Leather Jacket: the jacket drops onto his card and wraps it. */
export function jacket(layer: HTMLElement, seat: number): Promise<void> {
  const total = JACKET_MS / fxSpeed();
  jacketSound();
  const b = heroCard(layer, seat);
  if (!b) return Promise.resolve();
  const root = div(layer, `${s.jacket} jacket-fx`);
  Object.assign(root.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
  root.style.setProperty("--life", `${total}ms`);
  div(root, s.jacketBody, JACKET_SVG);
  div(root, s.glint);
  return finish(root, total);
}

/** Honeypot: a spy appears at his card and three of his GPUs hop over to her. */
export function honeypot(layer: HTMLElement, seat: number): Promise<void> {
  const total = HONEYPOT_MS / fxSpeed();
  honeypotSound();
  const b = heroCard(layer, seat);
  if (!b) return Promise.resolve();
  const root = div(layer, `${s.honeypot} honeypot-fx`);
  root.style.setProperty("--life", `${total}ms`);
  // she stands at the card's right edge (inside the layer)
  const right = b.x + b.w / 2 + 20 < layer.offsetWidth - 30;
  const her = { x: b.x + (right ? 1 : -1) * (b.w / 2 + 4), y: b.y + b.h * 0.08 };
  const spy = div(root, s.spy, SPY_SVG);
  Object.assign(spy.style, { left: `${her.x}px`, top: `${her.y}px`, height: `${Math.max(90, b.h * 0.85)}px` });
  // three GPUs, one after another, from the card into her arms
  for (let i = 0; i < 3; i++) {
    const g = div(root, s.gpu, GPU_SVG);
    const from = { x: b.x + (i - 1) * b.w * 0.2, y: b.y + b.h * 0.15 };
    const to = { x: her.x, y: her.y + 6 };
    const start = total * (0.25 + i * 0.16);
    g.animate([{ opacity: 0, transform: `translate(${from.x}px, ${from.y}px) translate(-50%, -50%) scale(0.4)` }, { opacity: 1, transform: `translate(${from.x}px, ${from.y}px) translate(-50%, -50%) scale(1)` }], {
      duration: total * 0.06,
      delay: start - total * 0.06,
      fill: "backwards",
    });
    g.animate(hop(from, to, 50 + i * 12, (right ? 1 : -1) * 360), {
      duration: total * 0.18,
      delay: start,
      easing: "ease-in-out",
      fill: "both",
    });
    g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: total * 0.04, delay: start + total * 0.18, fill: "forwards" });
    play("card", start / 1000);
  }
  return finish(root, total);
}

/** Supply Chain (the judgment came up black): a GPU flies off his card into the deck. */
export function gpuToDeck(layer: HTMLElement, seat: number): Promise<void> {
  const total = GPU_FLY_MS / fxSpeed();
  gpuFlySound();
  const a = heroCard(layer, seat);
  const d = box(layer, document.querySelector('[data-pile="draw"] > :first-child') ?? document.querySelector('[data-pile="draw"]'));
  if (!a || !d) return Promise.resolve();
  const root = div(layer, `${s.supply} supply-fx`);
  const g = div(root, s.gpu, GPU_SVG);
  g.animate(hop(a, d, 90, 0), { duration: total * 0.8, easing: "ease-in-out", fill: "both" });
  g.animate(
    [
      { opacity: 0, offset: 0 },
      { opacity: 1, offset: 0.08 },
      { opacity: 1, offset: 0.72 },
      { opacity: 0, offset: 0.85 },
      { opacity: 0, offset: 1 },
    ],
    { duration: total, fill: "both" },
  );
  // a green flash on the deck as it goes in
  const flash = div(root, s.deckFlash);
  Object.assign(flash.style, { left: `${d.x}px`, top: `${d.y}px`, width: `${d.w}px`, height: `${d.h}px` });
  flash.style.setProperty("--life", `${total}ms`);
  play("shuffle", (total * 0.78) / 1000);
  return finish(root, total);
}
