import { play } from "../sound";
import { fxSpeed } from "./stage";
import s from "./Seats.module.css";

/*
 * Two players change places (Mao's Long March): a little seating plan pops up in the middle
 * of the table. Everyone sits round a circle in turn order, the way they sit at the table
 * (you at the bottom, the next player on your right, round anticlockwise). The two who swap
 * glide round the circle into each other's places (the one who moved in red), then it goes.
 *
 * Drawn on the effects layer (positioned divs, moved by script); the table never moves.
 */

/** Length at speed 1 (ms). SWAP_MS in server/net/pacing.py must match. */
export const SWAP_MS = 1800;
/** When the two move (fractions of the whole length). */
const MOVE = [0.24, 0.7] as const;

function div(parent: Element, cls: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
}

export interface SeatSwap {
  /** the seating before and after: seats in turn order round the table */
  before: number[];
  after: number[];
  /** who moved (clockwise: against turn order, past everyone they changed places with) */
  mover: number;
  /** whose view (sits at the bottom) */
  you: number;
  name: (seat: number) => string;
  /** the hero each player is using (under their name) */
  hero: (seat: number) => string;
  title: string;
  zh: boolean;
}

/** Where the plan's place `slot` is (degrees, screen coordinates: 90 = the bottom), with
 *  `youSlot` at the bottom and turn order running anticlockwise from there. */
export const slotAngle = (slot: number, youSlot: number, n: number): number => 90 - ((slot - youSlot + n) % n) * (360 / n);

export function seatSwap(layer: HTMLElement, show: SeatSwap): Promise<void> {
  const k = 1 / fxSpeed();
  const total = SWAP_MS * k;
  const { before, after } = show;
  const n = before.length;
  const step = 360 / n;
  const youSlot = Math.max(0, before.indexOf(show.you));
  // px: an oval like the table itself (wide, and short enough to stay clear of the prompt)
  const RX = 165;
  const RY = 128;

  const root = div(layer, `${s.seats} seat-swap-fx`);
  root.style.setProperty("--life", `${total}ms`);
  const panel = div(root, s.panel);
  div(panel, `${s.title} ${show.zh ? s.zh : ""}`).textContent = show.title;
  const ring = div(panel, s.ring);
  div(ring, s.table);

  const place = (el: HTMLElement, deg: number) => {
    const a = (deg * Math.PI) / 180;
    el.style.transform = `translate(calc(-50% + ${(Math.cos(a) * RX).toFixed(1)}px), calc(-50% + ${(Math.sin(a) * RY).toFixed(1)}px))`;
  };
  const moving: { el: HTMLElement; from: number; to: number }[] = [];
  before.forEach((slotSeat, slot) => {
    const seat = slotSeat;
    const now = after.indexOf(seat);
    const moved = now !== slot;
    const cls = seat === show.mover ? s.mover : moved ? s.other : "";
    const node = div(ring, `${s.node} ${cls} ${seat === show.you ? s.you : ""}`);
    // a mini hero card: their portrait as it is on the table right now (alternate art too)
    const card = div(node, s.card);
    const art = document.querySelector(`[data-seat="${seat}"]`)?.querySelector(".hero-face")?.firstElementChild;
    if (art) card.appendChild(art.cloneNode(true));
    div(node, s.name).textContent = show.name(seat);
    div(node, s.hero).textContent = show.hero(seat);
    const from = slotAngle(slot, youSlot, n);
    place(node, from);
    if (!moved) return;
    // The marcher goes clockwise, back past those he changes places with (his angle grows);
    // each of them steps on round the other way into the place he left.
    const to =
      seat === show.mover
        ? from + ((slot - now + n) % n) * step
        : from - ((now - slot + n) % n) * step;
    moving.push({ el: node, from, to });
  });

  const t0 = performance.now();
  let raf = 0;
  let swished = false;
  const tick = (now: number) => {
    const x = Math.min(1, Math.max(0, ((now - t0) / total - MOVE[0]) / (MOVE[1] - MOVE[0])));
    if (x > 0 && !swished) {
      swished = true;
      play("whoosh");
    }
    const e = x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
    for (const m of moving) place(m.el, m.from + (m.to - m.from) * e);
    if (x < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return new Promise((done) => {
    window.setTimeout(() => {
      cancelAnimationFrame(raf);
      root.remove();
      done();
    }, total);
  });
}
