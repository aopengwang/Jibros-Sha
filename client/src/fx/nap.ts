import { playSfx } from "../sound";
import { fxSpeed } from "./stage";
import s from "./Nap.module.css";

/*
 * Biden's Sleepy Joe.
 * - Falling asleep: the snooze sound (client/public/sfx/snooze.* if present), and big
 *   "Z"s drift up off his hero card one after another as it darkens. (Small ones keep
 *   floating over the card for as long as he's asleep: Plaque.tsx.)
 * - Waking up (someone lost HP, or his turn came round): the card jolts, red laser eyes flash across it, a shock ring
 *   bursts out and a "!" pops up (client/public/sfx/wake.* if present).
 *
 * Drawn on the effects layer; the table never moves (apart from the card's little jolt).
 */

/** Length at speed 1 (ms). NAP_MS in server/net/pacing.py must match. */
export const NAP_MS = 1400;

function div(parent: Element, cls: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
}

export function nap(layer: HTMLElement, seat: number, waking: boolean): Promise<void> {
  const k = 1 / fxSpeed();
  const total = NAP_MS * k;
  napSound(waking);
  const seatEl = document.querySelector(`[data-seat="${seat}"]`);
  const face = seatEl?.querySelector(".hero-face") ?? seatEl;
  const base = layer.getBoundingClientRect();
  const r = face?.getBoundingClientRect();
  if (!r || !r.width) return Promise.resolve();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size

  const root = div(layer, `${s.nap} ${waking ? s.wake : s.sleep} ${waking ? "wake-fx" : "sleep-fx"}`);
  Object.assign(root.style, {
    left: `${(r.left - base.left) / zoom}px`,
    top: `${(r.top - base.top) / zoom}px`,
    width: `${r.width / zoom}px`,
    height: `${r.height / zoom}px`,
  });
  root.style.setProperty("--life", `${total}ms`);

  if (waking) {
    div(root, s.flash);
    div(root, s.ring);
    const eyes = div(root, s.eyes);
    div(eyes, s.laser);
    div(eyes, `${s.laser} ${s.laserR}`);
    div(root, s.bang).textContent = "!";
    seatEl?.querySelector(".seat")?.animate(
      [
        { transform: "none" },
        { transform: "translate(-3px, 0) rotate(-1.5deg)" },
        { transform: "translate(3px, -1px) rotate(1.5deg)" },
        { transform: "translate(-2px, 0) rotate(-1deg)" },
        { transform: "none" },
      ],
      { duration: 360 * k, easing: "ease-out" },
    );
  } else {
    for (let i = 0; i < 3; i++) {
      const z = div(root, s.z);
      z.textContent = "Z";
      z.style.setProperty("--i", String(i));
    }
  }

  return new Promise((done) => {
    window.setTimeout(() => {
      root.remove();
      done();
    }, total);
  });
}

/** How loud the snooze file plays (it's a loud recording next to the table's other sounds). */
export const SNOOZE_VOLUME = 0.35;

/** The sound (also on its own, when effects are off). */
export function napSound(waking: boolean): void {
  if (waking) playSfx("wake", "slam");
  else playSfx("snooze", "heal", 0, SNOOZE_VOLUME);
}
