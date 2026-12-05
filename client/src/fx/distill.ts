import { artUrl } from "../art";
import { cardTitle } from "../content";
import { play, playSfx } from "../sound";
import { fxSpeed } from "./stage";
import { WHALE_SVG } from "./whale";
import s from "./Distill.module.css";

/*
 * Mr. Liang's Distillation: the DeepSeek whale leaps out of his hero card, arcs over and dives
 * into the card of the player whose trick he copies (a splash), comes back up out of it with
 * that trick card in its mouth, and carries it home, diving back into his own card.
 *
 * The whale is the same as DeepSeek's (whale.ts): client/public/art/fx/whale.png if present,
 * facing right; otherwise our drawn whale. Drawn on the effects layer (Web Animations).
 */

/** Length at speed 1 (ms). DISTILL_MS in server/net/pacing.py must match. */
export const DISTILL_MS = 1700;
/** The legs, as fractions of the whole: in at DIVE, out again at RISE, home at HOME. */
const DIVE = 0.38;
const RISE = 0.52;
const HOME = 0.94;
const DROPS = 6;

function div(parent: Element, cls: string, text?: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  if (text) e.textContent = text;
  parent.appendChild(e);
  return e;
}

/** A seat's hero card centre, in layer pixels. */
function point(layer: HTMLElement, seat: number): { x: number; y: number } | null {
  const seatEl = document.querySelector(`[data-seat="${seat}"]`);
  const r = (seatEl?.querySelector(".hero-face") ?? seatEl)?.getBoundingClientRect();
  if (!r || !r.width) return null;
  const base = layer.getBoundingClientRect();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size
  return { x: (r.left + r.width / 2 - base.left) / zoom, y: (r.top + r.height / 2 - base.top) / zoom };
}

export function distillSound(): void {
  playSfx("deepseek", "whoosh");
}

/** A splash (rings and drops) on a card, starting at `at` ms. */
function splash(root: HTMLElement, p: { x: number; y: number }, at: number, life: number): void {
  const at_ = div(root, s.splash);
  Object.assign(at_.style, { left: `${p.x}px`, top: `${p.y}px` });
  at_.style.setProperty("--at", `${at}ms`);
  at_.style.setProperty("--len", `${life}ms`);
  div(at_, s.ring);
  div(at_, `${s.ring} ${s.ring2}`);
  for (let i = 0; i < DROPS; i++) {
    const d = div(at_, s.drop);
    const a = Math.PI * (1.15 + (0.7 * i) / (DROPS - 1)); // a fan, up and out
    d.style.setProperty("--dx", `${Math.cos(a) * (30 + (i % 3) * 9)}px`);
    d.style.setProperty("--dy", `${Math.sin(a) * (36 + (i % 2) * 12)}px`);
  }
}

export function distill(layer: HTMLElement, from: number, to: number, trick?: string): Promise<void> {
  const total = DISTILL_MS / fxSpeed();
  const a = point(layer, from);
  const b = point(layer, to);
  distillSound();
  if (!a || !b) return Promise.resolve();
  play("splat", (total * DIVE) / 1000);
  play("whoosh", (total * RISE) / 1000);
  play("splat", (total * HOME) / 1000);

  const root = div(layer, `${s.distill} distill-fx`);
  const whale = div(root, `${s.whale} distill-whale`);
  const body = div(whale, s.body);
  const img = artUrl("fx", "whale");
  if (img) {
    const pic = document.createElement("img");
    pic.src = img;
    pic.alt = "";
    pic.className = s.pic;
    body.appendChild(pic);
  } else {
    body.innerHTML = WHALE_SVG;
  }
  // the trick card in its mouth, on the way home
  const card = div(whale, `${s.card} distill-card`);
  div(card, s.cardName, trick ? cardTitle(trick) : "?");

  // a high arc from p to q, and its heading
  const arc = (p: { x: number; y: number }, q: { x: number; y: number }) => {
    const c = { x: (p.x + q.x) / 2, y: Math.min(p.y, q.y) - Math.max(110, Math.hypot(q.x - p.x, q.y - p.y) * 0.45) };
    return {
      at: (t: number) => ({
        x: (1 - t) ** 2 * p.x + 2 * (1 - t) * t * c.x + t ** 2 * q.x,
        y: (1 - t) ** 2 * p.y + 2 * (1 - t) * t * c.y + t ** 2 * q.y,
      }),
      heading: (t: number) =>
        (Math.atan2(2 * (1 - t) * (c.y - p.y) + 2 * t * (q.y - c.y), 2 * (1 - t) * (c.x - p.x) + 2 * t * (q.x - c.x)) * 180) / Math.PI,
    };
  };
  const out = arc(a, b);
  const back = arc(b, a);
  const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
  const pose = (leg: ReturnType<typeof arc>, u: number, opacity: number): Keyframe => {
    const t = ease(u);
    const p = leg.at(t);
    const deg = leg.heading(Math.min(Math.max(t, 0.02), 0.98));
    const flip = Math.cos((deg * Math.PI) / 180) < 0 ? " scaleY(-1)" : ""; // belly down, either way
    const size = 0.45 + 0.55 * Math.sin(Math.PI * u); // small going in and out of a card
    return { transform: `translate(${p.x}px, ${p.y}px) rotate(${deg}deg)${flip} scale(${size})`, opacity };
  };

  const frames: Keyframe[] = [];
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    frames.push({ ...pose(out, u, u === 0 || u === 1 ? 0 : 1), offset: DIVE * u });
  }
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    frames.push({ ...pose(back, u, u === 0 || u === 1 ? 0 : 1), offset: RISE + (HOME - RISE) * u });
  }
  frames.push({ ...pose(back, 1, 0), offset: 1 });
  whale.animate(frames, { duration: total, easing: "linear", fill: "both" });
  // (the card only comes along on the way back)
  card.animate(
    [
      { opacity: 0, offset: 0 },
      { opacity: 0, offset: RISE },
      { opacity: 1, offset: RISE + 0.03 },
      { opacity: 1, offset: HOME - 0.02 },
      { opacity: 0, offset: HOME },
      { opacity: 0, offset: 1 },
    ],
    { duration: total, fill: "both" },
  );

  splash(root, b, total * DIVE, total * 0.36);
  splash(root, b, total * RISE, total * 0.3);
  splash(root, a, total * HOME, total * 0.3);

  return new Promise((done) => {
    window.setTimeout(() => {
      root.remove();
      done();
    }, total);
  });
}
