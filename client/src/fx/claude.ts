import { play } from "../sound";
import { fxSpeed } from "./stage";
import s from "./Claude.module.css";

/*
 * Dario's skills, with a little orange pixel buddy (our own pixel sprite, LIL_CLAUDE):
 * - Safety: it hops from Dario's card onto the card of the player whose card he cancels and
 *   drops a set of jail bars over it (clang), then everything fades.
 * - Token Reset: it pops up beside Dario's card, its eyes bend into a smile (^ ^) and tokens
 *   rain down on it.
 * Drawn on the effects layer; the table never moves.
 */

/** Lengths at speed 1 (ms). server/net/pacing.py has the same numbers. */
export const SAFETY_MS = 1800;
export const RESET_MS = 1600;

const ORANGE = "#d97757";
const px = (x: number, y: number, w = 1, h = 1, fill = ORANGE) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;

/** The pixel buddy (16 x 12): body, arms, four little legs; both pairs of eyes, one hidden. */
const LIL_CLAUDE = `<svg viewBox="0 0 16 12" width="100%" height="100%" shape-rendering="crispEdges" aria-hidden="true">
  ${px(2, 1, 12, 8)}
  ${px(0, 4, 2, 2)}${px(14, 4, 2, 2)}
  ${px(3, 9, 1, 2)}${px(5, 9, 1, 2)}${px(10, 9, 1, 2)}${px(12, 9, 1, 2)}
  <g class="${s.eyesOpen}">${px(5, 3, 1, 2, "#1a1a1a")}${px(10, 3, 1, 2, "#1a1a1a")}</g>
  <g class="${s.eyesSmile}">${px(4, 4, 1, 1, "#1a1a1a")}${px(5, 3, 1, 1, "#1a1a1a")}${px(6, 4, 1, 1, "#1a1a1a")}${px(9, 4, 1, 1, "#1a1a1a")}${px(10, 3, 1, 1, "#1a1a1a")}${px(11, 4, 1, 1, "#1a1a1a")}</g>
</svg>`;

type Box = { x: number; y: number; w: number; h: number };

function box(layer: HTMLElement, el: Element | null | undefined): Box | null {
  const r = el?.getBoundingClientRect();
  if (!r || !r.width) return null;
  const base = layer.getBoundingClientRect();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size
  return { x: (r.left + r.width / 2 - base.left) / zoom, y: (r.top + r.height / 2 - base.top) / zoom, w: r.width / zoom, h: r.height / zoom };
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

const at = (x: number, y: number, extra = "") => `translate(${x}px, ${y}px) translate(-50%, -100%)${extra}`;

export const safetySound = () => play("slam");
export const tokenResetSound = () => play("shuffle");

/** Safety: the buddy hops onto the target's card and locks it behind bars. */
export function safetyJail(layer: HTMLElement, from: number, to: number): Promise<void> {
  const total = SAFETY_MS / fxSpeed();
  const a = heroCard(layer, from);
  const b = heroCard(layer, to);
  if (!a || !b) {
    safetySound();
    return Promise.resolve();
  }
  play("whoosh");
  play("slam", (total * 0.52) / 1000);
  const root = div(layer, `${s.claude} claude-fx`);
  root.style.setProperty("--life", `${total}ms`);

  // the bars, over the target's card
  const bars = div(root, `${s.bars} jail-bars`);
  Object.assign(bars.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });

  // the buddy: from Dario's card, a hop, onto the top edge of theirs
  const bud = div(root, `${s.bud} lil-claude`, LIL_CLAUDE);
  const p = { x: a.x, y: a.y - a.h * 0.1 };
  const q = { x: b.x, y: b.y - b.h / 2 + 4 };
  const c = { x: (p.x + q.x) / 2, y: Math.min(p.y, q.y) - Math.max(80, Math.hypot(q.x - p.x, q.y - p.y) * 0.35) };
  const frames: Keyframe[] = [
    { offset: 0, opacity: 0, transform: at(p.x, p.y, " scale(0.3)") },
    { offset: 0.1, opacity: 1, transform: at(p.x, p.y, " scale(1)") },
  ];
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    const x = (1 - t) ** 2 * p.x + 2 * (1 - t) * t * c.x + t ** 2 * q.x;
    const y = (1 - t) ** 2 * p.y + 2 * (1 - t) * t * c.y + t ** 2 * q.y;
    frames.push({ offset: 0.1 + 0.32 * t, opacity: 1, transform: at(x, y, t === 1 ? " scale(1.15, 0.8)" : "") });
  }
  frames.push(
    { offset: 0.47, opacity: 1, transform: at(q.x, q.y) },
    // (pushes the bars down: a little stomp as they land)
    { offset: 0.52, opacity: 1, transform: at(q.x, q.y, " scale(1.1, 0.85)") },
    { offset: 0.58, opacity: 1, transform: at(q.x, q.y - 6) },
    { offset: 0.64, opacity: 1, transform: at(q.x, q.y) },
    { offset: 0.86, opacity: 1, transform: at(q.x, q.y) },
    { offset: 1, opacity: 0, transform: at(q.x, q.y, " scale(0.8)") },
  );
  bud.animate(frames, { duration: total, easing: "linear", fill: "both" });
  return finish(root, total);
}

/** Token Reset: the buddy smiles beside Dario's card while tokens rain on it. */
export function tokenRain(layer: HTMLElement, seat: number): Promise<void> {
  const total = RESET_MS / fxSpeed();
  tokenResetSound();
  const a = heroCard(layer, seat);
  if (!a) return Promise.resolve();
  const root = div(layer, `${s.claude} ${s.happy} claude-fx`);
  root.style.setProperty("--life", `${total}ms`);
  // beside his card (the side with room), standing level with its lower half
  const right = a.x + a.w / 2 + 50 < layer.offsetWidth;
  const spot = { x: a.x + (right ? 1 : -1) * (a.w / 2 + 26), y: a.y + a.h * 0.3 };
  const bud = div(root, `${s.bud} ${s.budHappy} lil-claude`, LIL_CLAUDE);
  Object.assign(bud.style, { left: `${spot.x}px`, top: `${spot.y}px` });
  // the tokens, falling on it one after another
  for (let i = 0; i < 14; i++) {
    const t = div(root, s.token);
    const dx = ((i * 37) % 11) * 5 - 25; // spread across it (the same every time)
    Object.assign(t.style, { left: `${spot.x + dx}px`, top: `${spot.y - 24}px` });
    t.style.setProperty("--delay", `${total * (0.28 + (i % 7) * 0.065 + (i >= 7 ? 0.03 : 0))}ms`);
    t.style.setProperty("--fall", `${total * 0.26}ms`);
  }
  return finish(root, total);
}
