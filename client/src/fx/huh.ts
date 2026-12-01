import { playSfx } from "../sound";
import { fxSpeed } from "./stage";
import s from "./Huh.module.css";

/*
 * Biden's Dementia, as he Strikes someone wearing armor or a horse (it doesn't register): a
 * big "?" pops up over his hero card and a ring of little ones bob and wobble round his head,
 * then drift off. Sound: client/public/sfx/dementia.* if present.
 *
 * Drawn on the effects layer over his card; the table never moves.
 */

/** Length at speed 1 (ms). HUH_MS in server/net/pacing.py must match. */
export const HUH_MS = 1300;

const LITTLE = 5;

function div(parent: Element, cls: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
}

export function huhSound(): void {
  playSfx("dementia", "emote");
}

export function huh(layer: HTMLElement, seat: number): Promise<void> {
  const k = 1 / fxSpeed();
  const total = HUH_MS * k;
  huhSound();
  const face = document.querySelector(`[data-seat="${seat}"]`)?.querySelector(".hero-face");
  const base = layer.getBoundingClientRect();
  const r = face?.getBoundingClientRect();
  if (!r || !r.width) return Promise.resolve();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size

  const root = div(layer, `${s.huh} huh-fx`);
  Object.assign(root.style, {
    left: `${(r.left - base.left) / zoom}px`,
    top: `${(r.top - base.top) / zoom}px`,
    width: `${r.width / zoom}px`,
    height: `${r.height / zoom}px`,
  });
  root.style.setProperty("--life", `${total}ms`);
  div(root, `${s.big} huh-mark`).textContent = "?";
  // little ones in an arc over the top of the card
  for (let i = 0; i < LITTLE; i++) {
    const q = div(root, s.little);
    q.textContent = "?";
    const a = Math.PI * (1.1 + (0.8 * i) / (LITTLE - 1)); // from the left side, over, to the right
    q.style.setProperty("--x", `${50 + Math.cos(a) * 62}%`);
    q.style.setProperty("--y", `${36 + Math.sin(a) * 40}%`);
    q.style.setProperty("--d", (0.08 + i * 0.06).toFixed(2));
    q.style.setProperty("--tilt", `${(i % 2 ? 1 : -1) * (14 + i * 3)}deg`);
  }

  return new Promise((done) => {
    window.setTimeout(() => {
      root.remove();
      done();
    }, total);
  });
}
