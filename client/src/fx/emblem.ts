import { play, type SoundName } from "../sound";
import { fxSpeed } from "./stage";
import s from "./Emblem.module.css";

/*
 * A skill's emblem struck onto a hero card: the symbol slams in a touch too big with a
 * flash of its colour and a shock ring, settles with the skill's name under it, then fades.
 * The same shape as Marks' hammer and sickle (hammer.ts), one symbol per skill (EMBLEMS).
 */

/** Length at speed 1 (ms); the table plays at TABLE_FX_SPEED, so in games ~2.9 s (they queue,
 * one at a time). The server's pause for it: server/net/pacing.py. */
export const EMBLEM_MS = 1300;

export interface EmblemSpec {
  /** an SVG (viewBox 0 0 100 100) */
  svg: string;
  /** the glow behind it, and the shock ring */
  glow: string;
  ring: string;
  sound: SoundName;
  /** who it lands on: the skill's user, or its (first) target */
  on: "self" | "target";
}

const OUTLINE = 'stroke="#1c1410" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';

export const EMBLEMS: Record<string, EmblemSpec> = {
  // Jeffery, The Island: a palm-tree island lands on the invited player
  the_island: {
    on: "target",
    glow: "rgba(60, 170, 230, 0.8)",
    ring: "rgba(160, 225, 255, 0.95)",
    sound: "whoosh",
    svg: `<svg viewBox="0 0 100 100" aria-hidden="true">
      <ellipse cx="50" cy="80" rx="42" ry="9" fill="#3fa8e0" ${OUTLINE}/>
      <path d="M22 78 Q50 58 78 78 Z" fill="#e8cf8a" ${OUTLINE}/>
      <path d="M50 72 Q46 46 54 26" fill="none" stroke="#7a5230" stroke-width="6" stroke-linecap="round"/>
      <g fill="#3f9a4a" ${OUTLINE} stroke-width="2.5">
        <path d="M54 26 Q36 14 20 26 Q38 22 54 30 Z"/><path d="M54 26 Q70 12 86 24 Q70 22 56 30 Z"/>
        <path d="M54 26 Q42 32 36 46 Q48 34 56 30 Z"/><path d="M54 26 Q68 32 72 46 Q62 34 54 30 Z"/>
      </g>
    </svg>`,
  },
  // Jeffery, Fake Death: a little tombstone (he'll be back)
  fake_death: {
    on: "self",
    glow: "rgba(170, 170, 190, 0.8)",
    ring: "rgba(230, 230, 245, 0.95)",
    sound: "slam",
    svg: `<svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M26 88 L26 40 Q26 14 50 14 Q74 14 74 40 L74 88 Z" fill="#b9b9c4" ${OUTLINE}/>
      <path d="M14 88 H86" stroke="#1c1410" stroke-width="5" stroke-linecap="round"/>
      <path d="M50 30 V62 M38 42 H62" stroke="#5a5a66" stroke-width="6" stroke-linecap="round"/>
    </svg>`,
  },
  // Yilong Ma, Gigafactory: a factory with smokestacks
  gigafactory: {
    on: "self",
    glow: "rgba(230, 80, 60, 0.75)",
    ring: "rgba(255, 170, 140, 0.95)",
    sound: "anvil",
    svg: `<svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M10 86 V50 L30 62 V50 L50 62 V50 L70 62 V24 H84 V86 Z" fill="#d7d9de" ${OUTLINE}/>
      <rect x="18" y="70" width="10" height="10" fill="#e3624b"/><rect x="38" y="70" width="10" height="10" fill="#e3624b"/><rect x="58" y="70" width="10" height="10" fill="#e3624b"/>
      <circle cx="78" cy="14" r="6" fill="#9a9aa4"/><circle cx="88" cy="6" r="4" fill="#bdbdc6"/>
    </svg>`,
  },
  // Donald, Tax: a bag of coins
  tax: {
    on: "self",
    glow: "rgba(240, 200, 60, 0.85)",
    ring: "rgba(255, 235, 140, 0.95)",
    sound: "tariff",
    svg: `<svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M38 24 Q50 32 62 24 L58 14 Q50 18 42 14 Z" fill="#a8742a" ${OUTLINE}/>
      <path d="M38 26 Q12 56 22 80 Q50 94 78 80 Q88 56 62 26 Z" fill="#c99236" ${OUTLINE}/>
      <text x="50" y="72" text-anchor="middle" font-size="34" font-weight="800" fill="#fff3b0" stroke="#1c1410" stroke-width="2">$</text>
    </svg>`,
  },
};

function div(parent: HTMLElement, cls: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
}

/** Strike `skill`'s emblem onto `seat`'s hero card, with `title` under it. */
export function emblem(layer: HTMLElement, seat: number, skill: string, title: string): Promise<void> {
  const spec = EMBLEMS[skill];
  if (!spec) return Promise.resolve();
  const k = 1 / fxSpeed();
  const seatEl = document.querySelector(`[data-seat="${seat}"]`);
  const face = seatEl?.querySelector(".hero-face") ?? seatEl;
  const base = layer.getBoundingClientRect();
  const r = face?.getBoundingClientRect();
  play(spec.sound);
  if (!r || !r.width) return Promise.resolve();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size
  const total = EMBLEM_MS * k;

  const root = div(layer, `${s.emblemFx} emblem-fx`);
  root.dataset.skill = skill;
  Object.assign(root.style, { left: `${(r.left + r.width / 2 - base.left) / zoom}px`, top: `${(r.top + r.height / 2 - base.top) / zoom}px` });
  root.style.setProperty("--life", `${total}ms`);
  root.style.setProperty("--size", `${(Math.min(r.width, r.height) / zoom) * 0.9}px`);
  root.style.setProperty("--glow", spec.glow);
  root.style.setProperty("--ring", spec.ring);

  const glow = div(root, s.glow);
  div(glow, s.ring);
  div(root, `${s.symbol} emblem-symbol`).innerHTML = spec.svg;
  div(root, s.caption).textContent = title;

  return new Promise((done) => {
    window.setTimeout(() => {
      root.remove();
      done();
    }, total);
  });
}
