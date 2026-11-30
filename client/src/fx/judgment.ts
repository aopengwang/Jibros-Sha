import { play } from "../sound";
import { fxSpeed, TABLE_FX_SPEED } from "./stage";
import s from "./Judgment.module.css";

/*
 * A judgment, announced like a reveal: a panel in the middle of the table titled with what
 * is being judged ("Lin's judgment: Lightning"); the judgment card rises face down, turns
 * over, and a seal stamps onto it: "Hit" or "Miss", and what that means. Always the same
 * colours, whatever was judged: a hit is green (with a chime), a miss is red (with a thud,
 * and the judged seat shakes).
 *
 * Drawn on the effects layer with a copy of the judgment card from the battlefield, so the
 * table itself never moves. It plays in the stage queue, so a Lightning's judgment still
 * finishes before the death it causes.
 */

/**
 * Timings: `total` is how long it's up (ms) at the table's speed, like a one-card reveal
 * (2s + 0.5s a card: the server waits as long, net/pacing.py); `stamp` is when the seal
 * lands (fraction of `total`).
 */
export const JUDGE = { total: 2500, stamp: 0.46 } as const;

type Rect = { x: number; y: number; w: number; h: number };

function rectIn(layer: HTMLElement, el: Element | null): Rect | null {
  if (!el) return null;
  const base = layer.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (!r.width) return null;
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size
  return { x: (r.left + r.width / 2 - base.left) / zoom, y: (r.top + r.height / 2 - base.top) / zoom, w: r.width / zoom, h: r.height / zoom };
}

function div(parent: HTMLElement, cls: string, text?: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  if (text != null) e.textContent = text;
  parent.appendChild(e);
  return e;
}

export interface JudgmentShow {
  seat: number;
  hit: boolean;
  /** "Hit" / "Miss" in the current language. */
  word: string;
  /** What was judged ("Indulgence", "Eight Trigrams"...). */
  reason: string;
  /** The panel's title: whose judgment, for what. */
  title: string;
  /** What the outcome means ("It takes effect" / "No effect"). */
  note: string;
  zh: boolean;
  /** A copy of the judgment card as drawn on the battlefield, if it was there... */
  cardEl: Element | null;
  /** ...and its size then (layer pixels): a detached copy can't be measured. */
  cardSize?: { w: number; h: number } | null;
}

export function judgment(layer: HTMLElement, j: JudgmentShow): Promise<void> {
  const seatEl = document.querySelector(`[data-seat="${j.seat}"]`);
  // in the middle of the table (the arena), like the reveals
  const at = rectIn(layer, document.querySelector(".arena")) ?? rectIn(layer, layer);
  if (!at) return Promise.resolve();
  // a fixed length to read, like a reveal (the lab's slower speeds still stretch it)
  const total = JUDGE.total * Math.max(1, TABLE_FX_SPEED / fxSpeed());
  const root = div(layer, `${s.judgment} ${j.hit ? s.hit : s.miss} judgment-fx`);
  root.dataset.result = j.hit ? "hit" : "miss";
  Object.assign(root.style, { left: `${at.x}px`, top: `${at.y}px` });
  root.style.setProperty("--life", `${total}ms`);

  const title = div(root, `${s.title} judgment-title`, j.title);
  if (j.zh) title.lang = "zh-CN";

  const cardW = 120;
  root.style.setProperty("--w", `${cardW}px`);
  const stage = div(root, s.stage);
  const card = div(stage, s.card);
  const back = div(card, s.back);
  div(back, s.backMark, "判");
  const front = div(card, s.front);
  if (j.cardEl && j.cardSize) {
    const copy = j.cardEl.cloneNode(true) as HTMLElement;
    const fit = cardW / j.cardSize.w;
    Object.assign(copy.style, { transform: `scale(${fit})`, transformOrigin: "top left", margin: "0" });
    front.appendChild(copy);
  } else {
    // no card to copy (it scrolled off the battlefield): a plain face with the outcome
    front.classList.add(s.blank);
  }
  div(stage, s.ring);

  const seal = div(stage, `${s.seal} judgment-seal`);
  const word = div(seal, s.word, j.word);
  if (j.zh) word.lang = "zh-CN";
  div(seal, s.reason, j.note);

  return new Promise((done) => {
    window.setTimeout(() => play("card"), total * 0.16); // the card turning over (CSS: 14-28%)
    window.setTimeout(() => {
      play(j.hit ? "judgeHit" : "judgeMiss");
      if (!j.hit) {
        seatEl?.querySelector(".seat")?.animate(
          [
            { transform: "none" },
            { transform: "translate(-4px, 2px)" },
            { transform: "translate(3px, -2px)" },
            { transform: "translate(-2px, 1px)" },
            { transform: "none" },
          ],
          { duration: 320 / fxSpeed(), easing: "ease-out" },
        );
      }
    }, total * JUDGE.stamp);
    window.setTimeout(() => {
      root.remove();
      done();
    }, total);
  });
}
