import { cardTitle, rankText, SUIT_SYMBOL } from "../content";
import { play } from "../sound";
import { fxSpeed } from "./stage";
import s from "./NukeResult.module.css";

/*
 * Kim's Nuclear Threat, settled: a red-alert panel in the middle of the table, for everyone.
 * Both players' named suits face each other, the judgment card flips up between them, the
 * suit that matched lights up, and the verdict lands: who wins (the other takes 3 damage) or
 * a stand-off (nothing happens).
 */

/** Length at speed 1 (ms). NUKE_RESULT_MS in server/net/pacing.py must match. */
export const NUKE_RESULT_MS = 2000;

export interface NukeShow {
  kim: number;
  target: number;
  suits: Record<string, string>;
  card: { name: string; suit: string; rank: number };
  winner: number | null;
  name: (seat: number) => string;
  /** the panel's words, in the table's language */
  words: { title: string; named: string; judged: string; wins: string; standOff: string };
  zh: boolean;
}

const RED = new Set(["heart", "diamond"]);

function el(parent: Element, cls: string, text?: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  if (text != null) e.textContent = text;
  parent.appendChild(e);
  return e;
}

/** (reduced motion: no panel, just the verdict's sound) */
export function nukeResultSound(winner: number | null): void {
  play(winner == null ? "judgeMiss" : "boom");
}

export function nukeResult(layer: HTMLElement, show: NukeShow): Promise<void> {
  const total = NUKE_RESULT_MS / fxSpeed();
  play("judgeHit", (total * 0.3) / 1000); // the card turns over
  play(show.winner == null ? "judgeMiss" : "boom", (total * 0.55) / 1000);

  const root = el(layer, `${s.panel} nuke-result`);
  root.style.setProperty("--life", `${total}ms`);
  if (show.zh) root.lang = "zh-CN";
  el(root, s.title, `☢ ${show.words.title} ☢`);

  const row = el(root, s.row);
  const judged = String(show.card.suit);
  const player = (seat: number) => {
    const suit = show.suits[String(seat)] ?? "";
    const right = suit === judged;
    const col = el(row, `${s.player} ${right ? s.right : s.wrong}`);
    el(col, s.name, show.name(seat));
    el(col, s.label, show.words.named);
    el(col, `${s.suit} ${RED.has(suit) ? s.red : ""}`, SUIT_SYMBOL[suit] ?? "?");
    el(col, s.mark, right ? "✓" : "✗");
    return col;
  };
  player(show.kim);
  // the judgment card, turning over in the middle
  const mid = el(row, s.judge);
  el(mid, s.label, show.words.judged);
  const card = el(mid, s.card);
  el(card, s.back, "☢");
  const front = el(card, `${s.front} ${RED.has(judged) ? s.red : ""}`);
  el(front, s.corner, `${rankText(show.card.rank)}${SUIT_SYMBOL[judged] ?? ""}`);
  el(front, s.big, SUIT_SYMBOL[judged] ?? "?");
  el(front, s.cardName, cardTitle(show.card.name));
  player(show.target);

  const verdict =
    show.winner == null ? show.words.standOff : show.words.wins.replace("{name}", show.name(show.winner));
  el(root, `${s.verdict} ${show.winner == null ? s.calm : s.blast} nuke-verdict`, verdict);

  return new Promise((done) => {
    window.setTimeout(() => {
      root.remove();
      done();
    }, total);
  });
}
