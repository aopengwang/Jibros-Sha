import { artUrl } from "../art";
import { play, playSfx } from "../sound";
import { fxSpeed } from "./stage";
import s from "./Whale.module.css";

/*
 * Mr. Liang's DeepSeek: a blue whale breaches beside the draw pile, arcs over and dives
 * nose-first into it (to fetch the cards he's about to look at), with a splash of rings and
 * drops where it goes in. Sound: client/public/sfx/deepseek.* if present (else a whoosh),
 * then a splash as it dives.
 *
 * The whale is client/public/art/fx/whale.png (or .webp / .jpg) if that file exists, facing
 * right, on a transparent background; otherwise our own little drawn whale. Drawn on the
 * effects layer over the pile; the table never moves.
 */

/** Length at speed 1 (ms). WHALE_MS in server/net/pacing.py must match. */
export const WHALE_MS = 1500;
/** When the whale reaches the pile (fraction of WHALE_MS): the splash. Whale.module.css too. */
const DIVE = 0.68;
const DROPS = 7;

export const WHALE_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80" aria-hidden="true">
  <defs>
    <linearGradient id="whale-body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#6f8dff"/>
      <stop offset="1" stop-color="#3a55d9"/>
    </linearGradient>
  </defs>
  <!-- tail flukes -->
  <path d="M14 30 C6 22 2 14 4 8 C10 14 16 18 22 26 C24 18 30 12 38 10 C34 20 30 28 26 36 Z" fill="#3a55d9"/>
  <!-- body: round head on the right, tapering to the tail -->
  <path d="M22 34 C34 22 58 16 82 20 C104 23 116 38 112 52 C108 66 88 72 66 70 C44 68 30 56 22 34 Z" fill="url(#whale-body)"/>
  <!-- pale belly -->
  <path d="M46 62 C62 70 88 70 104 58 C98 66 84 71 68 70 C58 69 50 66 46 62 Z" fill="#dfe8ff"/>
  <!-- flipper -->
  <path d="M70 58 C66 66 58 70 52 70 C58 64 62 58 66 54 Z" fill="#2f47c2"/>
  <!-- eye and smile -->
  <circle cx="94" cy="40" r="3.4" fill="#0e1b4d"/>
  <circle cx="95.2" cy="38.8" r="1.1" fill="#fff"/>
  <path d="M100 52 C104 52 107 50 109 47" stroke="#0e1b4d" stroke-width="1.6" fill="none" stroke-linecap="round"/>
</svg>`;

function div(parent: Element, cls: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
}

export function whaleSound(): void {
  playSfx("deepseek", "whoosh");
}

export function whale(layer: HTMLElement): Promise<void> {
  const k = 1 / fxSpeed();
  const total = WHALE_MS * k;
  whaleSound();
  play("splat", (total * DIVE) / 1000);
  const pile = document.querySelector('[data-pile="draw"]');
  const base = layer.getBoundingClientRect();
  const r = pile?.getBoundingClientRect();
  if (!r || !r.width) return Promise.resolve();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size

  // centred on the pile; the whale and the splash are placed from there
  const root = div(layer, `${s.whale} whale-fx`);
  Object.assign(root.style, {
    left: `${(r.left - base.left + r.width / 2) / zoom}px`,
    top: `${(r.top - base.top + r.height / 2) / zoom}px`,
  });
  root.style.setProperty("--life", `${total}ms`);
  root.style.setProperty("--dive", String(DIVE));

  const body = div(root, `${s.body} whale-body`);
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
  div(root, s.ring);
  div(root, `${s.ring} ${s.ring2}`);
  for (let i = 0; i < DROPS; i++) {
    const d = div(root, s.drop);
    const a = Math.PI * (1.15 + (0.7 * i) / (DROPS - 1)); // a fan, up and out
    d.style.setProperty("--dx", `${Math.cos(a) * (34 + (i % 3) * 10)}px`);
    d.style.setProperty("--dy", `${Math.sin(a) * (40 + (i % 2) * 14)}px`);
  }

  return new Promise((done) => {
    window.setTimeout(() => {
      root.remove();
      done();
    }, total);
  });
}
