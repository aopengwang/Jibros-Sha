import { artUrl } from "../art";
import { playSfx } from "../sound";
import { fxSpeed } from "./stage";
import s from "./ProbSpin.module.css";

/*
 * Sam Altman's Probabilistic Model: his picture appears on top of the draw pile, holds still
 * for a moment, then spins — fast at first, slowing down until it stops — and is gone.
 *
 * The picture is client/public/art/fx/probabilistic_model.png (or .webp / .jpg) if that file
 * exists, square-ish, on a transparent background; otherwise our own little drawn die.
 * Sound: client/public/sfx/probabilistic_model.* if present (else a card shuffle).
 */

/** Length at speed 1 (ms): ~2 s at the table's speed. SPIN_MS in server/net/pacing.py must match. */
export const SPIN_MS = 900;

const DIE_SVG = `<svg viewBox="0 0 100 100" aria-hidden="true">
  <rect x="10" y="10" width="80" height="80" rx="16" fill="#f4efff" stroke="#1c1410" stroke-width="4"/>
  <g fill="#5a2fb0"><circle cx="30" cy="30" r="8"/><circle cx="70" cy="30" r="8"/><circle cx="50" cy="50" r="8"/><circle cx="30" cy="70" r="8"/><circle cx="70" cy="70" r="8"/></g>
</svg>`;

export function probSpinSound(): void {
  playSfx("probabilistic_model", "shuffle");
}

export function probSpin(layer: HTMLElement): Promise<void> {
  const total = SPIN_MS / fxSpeed();
  probSpinSound();
  const pile = document.querySelector('[data-pile="draw"]');
  const base = layer.getBoundingClientRect();
  const r = pile?.getBoundingClientRect();
  if (!r || !r.width) return Promise.resolve();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size

  const root = document.createElement("div");
  root.className = `${s.spin} prob-spin`;
  Object.assign(root.style, {
    left: `${(r.left - base.left + r.width / 2) / zoom}px`,
    top: `${(r.top - base.top + r.height / 2) / zoom}px`,
  });
  root.style.setProperty("--life", `${total}ms`);
  const body = document.createElement("div");
  body.className = s.body;
  const img = artUrl("fx", "probabilistic_model");
  if (img) {
    const pic = document.createElement("img");
    pic.src = img;
    pic.alt = "";
    pic.className = s.pic;
    body.appendChild(pic);
  } else {
    body.innerHTML = DIE_SVG;
  }
  root.appendChild(body);
  layer.appendChild(root);

  return new Promise((done) => {
    window.setTimeout(() => {
      root.remove();
      done();
    }, total);
  });
}
