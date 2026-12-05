import { play } from "../sound";
import { fxSpeed } from "./stage";
import s from "./NukeStrike.module.css";

/*
 * Kim's Nuclear Threat goes off (after the result panel): a warhead lifts off from the
 * middle of the board, arcs high and comes down on the loser's hero card. On impact: a white
 * flash over everything, a fireball, shock rings racing out, and a mushroom cloud rising off
 * the card while the whole screen shakes. Then the smoke thins away.
 *
 * Drawn on the effects layer; the flight is computed (Web Animations), the blast is CSS.
 */

/** Timings at speed 1 (ms). NUKE_STRIKE_MS in server/net/pacing.py must match the total. */
export const NUKE_STRIKE = { flight: 550, blast: 950 } as const;
export const NUKE_STRIKE_MS = NUKE_STRIKE.flight + NUKE_STRIKE.blast;

// our own warhead, pointing right (turned along its path): fins, body, red nose, the trefoil
const WARHEAD = `<svg viewBox="0 0 100 40" width="100%" height="100%" aria-hidden="true">
  <path d="M28 8 L6 0 L12 8 Z M28 32 L6 40 L12 32 Z" fill="#8d939c" stroke="#2b2f36" stroke-width="2"/>
  <path d="M22 8 L72 8 C86 8 96 14 98 20 C96 26 86 32 72 32 L22 32 Z" fill="#c9cdd4" stroke="#2b2f36" stroke-width="2"/>
  <path d="M76 8 C88 9 96 14 98 20 C96 26 88 31 76 32 Z" fill="#d23a2a" stroke="#2b2f36" stroke-width="2"/>
  <circle cx="50" cy="20" r="9" fill="#ffd21f" stroke="#2b2f36" stroke-width="1.5"/>
  <g fill="#1d1d1d">
    <circle cx="50" cy="20" r="1.8"/>
    <path d="M50 20 L56.6 16.2 A7.6 7.6 0 0 1 56.6 23.8 Z"/>
    <path d="M50 20 L43.4 23.8 A7.6 7.6 0 0 1 50 27.6 Z"/>
    <path d="M50 20 L50 12.4 A7.6 7.6 0 0 1 43.4 16.2 Z"/>
  </g>
</svg>`;

function div(parent: HTMLElement, cls: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
}

/** In layer pixels: the middle of the board, and a seat's hero card. */
function point(layer: HTMLElement, el: Element | null | undefined): { x: number; y: number } | null {
  const r = el?.getBoundingClientRect();
  if (!r || !r.width) return null;
  const base = layer.getBoundingClientRect();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size
  return { x: (r.left + r.width / 2 - base.left) / zoom, y: (r.top + r.height / 2 - base.top) / zoom };
}

/** (reduced motion: just the blast's sound) */
export function nukeStrikeSound(): void {
  play("boom");
}

export function nukeStrike(layer: HTMLElement, target: number): Promise<void> {
  const k = 1 / fxSpeed();
  const flight = NUKE_STRIKE.flight * k;
  const blast = NUKE_STRIKE.blast * k;
  const seatEl = document.querySelector(`[data-seat="${target}"]`);
  const b = point(layer, seatEl?.querySelector(".hero-face") ?? seatEl);
  const a = point(layer, document.querySelector(".arena")) ?? { x: layer.offsetWidth / 2, y: layer.offsetHeight / 2 };
  if (!b) {
    nukeStrikeSound();
    return Promise.resolve();
  }

  // a high arc: up from the board, over, and down onto the card
  const c = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - Math.max(140, Math.hypot(b.x - a.x, b.y - a.y) * 0.6) };
  const at = (t: number) => ({
    x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t ** 2 * b.x,
    y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t ** 2 * b.y,
  });
  const heading = (t: number) => {
    const dx = 2 * (1 - t) * (c.x - a.x) + 2 * t * (b.x - c.x);
    const dy = 2 * (1 - t) * (c.y - a.y) + 2 * t * (b.y - c.y);
    return (Math.atan2(dy, dx) * 180) / Math.PI;
  };

  const root = div(layer, `${s.strike} nuke-strike`);
  root.style.setProperty("--flight", `${flight}ms`);
  root.style.setProperty("--blast", `${blast}ms`);

  // the exhaust trail it leaves
  const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2); // slow lift-off, fast dive
  for (let i = 1; i <= 26; i++) {
    const u = i / 27;
    const p = at(ease(u));
    const puff = div(root, s.trail);
    Object.assign(puff.style, { left: `${p.x}px`, top: `${p.y}px` });
    puff.style.setProperty("--t", `${u * flight}ms`);
  }

  const warhead = div(root, `${s.warhead} nuke-warhead`);
  warhead.innerHTML = WARHEAD;
  div(warhead, s.exhaust);
  const frames: Keyframe[] = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    const t = ease(u);
    const p = at(t);
    frames.push({
      transform: `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${heading(Math.min(Math.max(t, 0.001), 0.999))}deg) scale(${0.6 + 0.6 * Math.sin(Math.PI * Math.min(u, 0.85))})`,
      opacity: u === 0 ? 0 : 1,
    });
  }
  warhead.animate(frames, { duration: flight, easing: "linear", fill: "both" });

  // the blast, on the card
  const boom = div(root, `${s.boom} nuke-boom`);
  Object.assign(boom.style, { left: `${b.x}px`, top: `${b.y}px` });
  div(root, s.whiteout); // (the whole screen)
  div(boom, s.fireball);
  div(boom, s.ring);
  div(boom, `${s.ring} ${s.ring2}`);
  const cloud = div(boom, `${s.cloud} nuke-cloud`);
  div(cloud, s.stem);
  div(cloud, s.cap);
  div(cloud, `${s.cap} ${s.capTop}`);
  div(cloud, s.skirt);

  play("launch");
  return new Promise((done) => {
    window.setTimeout(() => {
      warhead.remove();
      play("boom");
      play("death", 0.05);
      // the whole screen shakes (Web Animations: a re-render can't strip it mid-shake)
      const screen = document.querySelector(".table-screen") ?? document.body;
      screen.animate(
        [
          { transform: "none" },
          { transform: "translate(-12px, 7px) rotate(-0.4deg)" },
          { transform: "translate(11px, -8px) rotate(0.4deg)" },
          { transform: "translate(-9px, -5px)" },
          { transform: "translate(8px, 6px) rotate(0.2deg)" },
          { transform: "translate(-5px, 3px)" },
          { transform: "translate(4px, -2px)" },
          { transform: "translate(-2px, 1px)" },
          { transform: "none" },
        ],
        { duration: 800 * k, easing: "ease-out" },
      );
    }, flight);
    window.setTimeout(() => {
      root.remove();
      done();
    }, flight + blast);
  });
}
