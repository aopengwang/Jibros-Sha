import { play } from "../sound";
import { fxSpeed } from "./stage";

/*
 * Sam Altman's RAM Overflow (each time it gains a RAM token): RAM sticks burst out of the top of
 * his hero card, as if it can't hold any more, tumbling up and out over the edges and falling
 * away. Drawn on the effects layer (Web Animations); the table never moves.
 */

/** Length at speed 1 (ms). RAM_MS in server/net/pacing.py must match. */
export const RAM_MS = 1200;

/** A RAM stick (the same as the token's): green board, black chips, gold pins, the notch. */
const RAM_SVG = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true">
  <path d="M2 7h20v9h-9.2v-1.6h-1.6V16H2z" fill="#2f8a4a" stroke="#0e2a18" stroke-width="1" stroke-linejoin="round"/>
  <rect x="4" y="9" width="3.4" height="4" rx="0.5" fill="#15171a"/>
  <rect x="8.6" y="9" width="3.4" height="4" rx="0.5" fill="#15171a"/>
  <rect x="13.8" y="9" width="3.4" height="4" rx="0.5" fill="#15171a"/>
  <path d="M3.6 16v2.4M5.6 16v2.4M7.6 16v2.4M9.6 16v2.4M14.4 16v2.4M16.4 16v2.4M18.4 16v2.4M20.4 16v2.4" stroke="#e8c45a" stroke-width="1.2"/>
</svg>`;

export const ramSpillSound = () => play("eject");

export function ramSpill(layer: HTMLElement, seat: number, count = 1): Promise<void> {
  const total = RAM_MS / fxSpeed();
  ramSpillSound();
  const seatEl = document.querySelector(`[data-seat="${seat}"]`);
  const r = (seatEl?.querySelector(".hero-face") ?? seatEl)?.getBoundingClientRect();
  if (!r || !r.width) return Promise.resolve();
  const base = layer.getBoundingClientRect();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size
  const left = (r.left - base.left) / zoom;
  const top = (r.top - base.top) / zoom;
  const w = r.width / zoom;

  const root = document.createElement("div");
  Object.assign(root.style, { position: "absolute", inset: "0", zIndex: "5", pointerEvents: "none" });
  layer.appendChild(root);

  // a glow along the top edge, where it spills over
  const lip = document.createElement("div");
  Object.assign(lip.style, {
    position: "absolute",
    left: `${left}px`,
    top: `${top - 6}px`,
    width: `${w}px`,
    height: "12px",
    borderRadius: "50%",
    background: "radial-gradient(ellipse, rgba(120, 230, 140, 0.85), rgba(47, 138, 74, 0) 70%)",
  });
  root.appendChild(lip);
  lip.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: total, fill: "both" });

  // the sticks: more the more RAM he has (4 + 2 a token)
  const n = 4 + 2 * Math.max(1, Math.min(3, count));
  for (let i = 0; i < n; i++) {
    const stick = document.createElement("div");
    stick.innerHTML = RAM_SVG;
    Object.assign(stick.style, { position: "absolute", left: "0", top: "0", width: "30px", height: "30px", filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.5))" });
    root.appendChild(stick);
    const u = n === 1 ? 0.5 : i / (n - 1); // across the top edge
    const x0 = left + w * (0.15 + 0.7 * u);
    const y0 = top + 4;
    const out = (u - 0.5) * 2; // -1 (left) .. 1 (right)
    const dx = out * (40 + (i % 3) * 18) + (i % 2 ? 8 : -8);
    const peak = 50 + ((i * 7) % 5) * 12;
    const spin = (out >= 0 ? 1 : -1) * (200 + (i % 4) * 90);
    const frames: Keyframe[] = [];
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      const x = x0 + dx * t;
      const y = y0 - peak * 4 * t * (1 - t) + 40 * t * t; // up, over, and down past the edge
      frames.push({
        transform: `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${spin * t}deg) scale(${t === 0 ? 0.3 : 1})`,
        opacity: t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25,
      });
    }
    stick.animate(frames, { duration: total * 0.85, delay: total * 0.04 * (i % 4), easing: "linear", fill: "both" });
  }

  return new Promise((done) =>
    window.setTimeout(() => {
      root.remove();
      done();
    }, total),
  );
}
