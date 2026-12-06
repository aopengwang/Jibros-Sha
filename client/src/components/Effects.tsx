import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { cardInfo, cardTitle, reasonTitle, sealChar, skillTitle } from "../content";
import { judgment, type JudgmentShow } from "../fx/judgment";
import { holdDeath, killBlow } from "../fx/killBlow";
import { fxSpeed, Stage, TABLE_FX_SPEED } from "../fx/stage";
import { killStreak, streakAt } from "../fx/streak";
import { holdTariff, tariffStamp } from "../fx/tariff";
import { launch, type RenderCard } from "../fx/launch";
import { babyOil, holdSlippery } from "../fx/babyOil";
import { aura } from "../fx/aura";
import { hammer } from "../fx/hammer";
import { famine } from "../fx/famine";
import { longMarch } from "../fx/longMarch";
import { nap, napSound } from "../fx/nap";
import napStyles from "../fx/Nap.module.css";
import { huh, huhSound } from "../fx/huh";
import { WHALE_SVG, whale, whaleSound } from "../fx/whale";
import { artUrl } from "../art";
import { probSpin, probSpinSound } from "../fx/probSpin";
import { distill, distillSound } from "../fx/distill";
import { ramSpill, ramSpillSound } from "../fx/ramSpill";
import { safetyJail, safetySound, tokenRain, tokenResetSound } from "../fx/claude";
import { gpuFlySound, gpuToDeck, honeypot, honeypotSound, jacket, jacketSound } from "../fx/jensen";
import { nukeResult, nukeResultSound } from "../fx/nukeResult";
import { nukeStrike, nukeStrikeSound } from "../fx/nukeStrike";
import { seatSwap } from "../fx/seats";
import { EMBLEMS, emblem } from "../fx/emblem";
import { missile } from "../fx/missile";
import { createRoot } from "react-dom/client";
import { getLang, t, tMaybe } from "../i18n";
import { duckMusic } from "../music";
import { play, playAll, playSfx, playStreak, type SoundName } from "../sound";
import { setFlyingToPile } from "../pileFlights";
import type { Card as CardData, LogEntry } from "../types";
import { Card, CardBack } from "../ui/Card";
import s from "./Effects.module.css";

/*
 * Motion for what just happened at the table, drawn on a layer over it (never in the
 * layout, so nothing moves):
 *   - a played card flies from the player's seat to its spot on the battlefield,
 *   - an ink stroke runs from the player to each target,
 *   - damage / healing float up over the seat as numbers,
 *   - your turn opens with a brush banner,
 *   - a judgment flips its card over the judged seat and stamps Hit / Miss on it
 *     (fx/judgment.ts),
 *   - a death plays the killing blow (fx/killBlow.ts), and from a player's second kill a
 *     kill streak banner (fx/streak.ts); these big moments queue on a Stage.
 * Only entries that arrive while you watch animate: a reconnect, a rejoin or the gallery
 * shows the table at rest. Positions come from the DOM ([data-seat], [data-play-key]),
 * so this works for every layout (seats in a row, stacked, phone).
 */

type Pt = { x: number; y: number };
type Fx =
  // (slot: the play's [data-play-key], followed while flying; ghost: it lands on the see-through copy)
  | { id: number; kind: "flight"; card: LogEntry["card"]; from: Pt; to: Pt; scale?: number; opacity?: number; slot: string; ghost: boolean }
  | { id: number; kind: "line"; from: Pt; to: Pt }
  | { id: number; kind: "number"; at: Pt; text: string; heal: boolean }
  | { id: number; kind: "skill"; at: Pt; char: string; img?: string; title: string; delay: number; gear: boolean }
  | { id: number; kind: "banner"; text: string }
  // a card changing hands: face up if you may see it, else face down
  // (toPile: flying onto the discard pile, which shows the card only once it has landed)
  | {
      id: number;
      kind: "transfer";
      card: CardData | null;
      from: Pt;
      to: Pt;
      delay: number;
      toPile?: boolean;
      /** (onto the pile) its size at the start, as a share of the pile card's; and if it fades in */
      fromScale?: number;
      fadeIn?: boolean;
    }
  // the discard pile shuffled into a new deck (the deck ran out)
  | { id: number; kind: "shuffle"; from: Pt; at: Pt };

/** An effect before it has an id (Omit applied to each member of the union). */
type NewFx = Fx extends infer F ? (F extends Fx ? Omit<F, "id"> : never) : never;

/** Effect lengths (ms); the CSS animations use the same numbers. */
// (a shuffle's last card starts SHUFFLE_CARDS × 30 ms after the first)
/** The see-through copy over a card played as another (styles.css .play-as): a flight ends as it. */
const GHOST = { scale: 0.86, opacity: 0.62 } as const;
const LIFE = { flight: 520, line: 1100, number: 1200, banner: 1500, skill: 1500, transfer: 760, shuffle: 1700 } as const;
// Draws after a reshuffle wait for it: the new deck is dealt from once it's shuffled.
const SHUFFLE_DEAL = 1250;
const SHUFFLE_CARDS = 7;
// Cards on the move leave one after another, this far apart (ms).
const TRANSFER_STAGGER = 160;

/**
 * The card sound: one for every card animation that starts moving (a card flying to the
 * battlefield, or changing hands), the moment it starts, so sound and motion are 1 to 1.
 * (animationstart bubbles: only the flying element's own animation counts, not its contents'.)
 */
const cardMoveStarted = (ev: React.AnimationEvent<HTMLElement>) => {
  if (ev.target === ev.currentTarget) play("card");
};
// Two skills of the same player in one moment take turns in the same spot (the next one
// lands as the last one fades), at most three in a row.
const SKILL_STAGGER = 950;
const MAX_CASTS = 3;
const MISSILE_STAGGER = 180; // a Strike on several targets: one missile after another

/** Is `seat` launched (SpaceX, until the end of that play phase) as log entry `i` happens? The "launch" marker
 * is set as the phase starts and cleared as it ends; nothing carries over between turns. */
export function launchedAt(log: LogEntry[], i: number, seat: number): boolean {
  for (let j = i - 1; j >= 0; j--) {
    const e = log[j];
    if (e.type === "turn_start") return false;
    if (e.type === "token" && e.token === "launch" && e.seat === seat) return e.count > 0;
  }
  return false;
}

/** Is log entry `i` a launched Yilong Ma's Strike hitting its target (the damage it deals)?
 * Only hits fire a missile: a Strike that's Dodged, blocked or cancelled doesn't. */
export function launchedHit(log: LogEntry[], i: number): boolean {
  const e = log[i];
  return (
    e?.type === "damage" && e.card?.name === "strike" && !e.chained && e.source != null && launchedAt(log, i, e.source)
  );
}

// Skills whose own animation replaces the usual seal (SpaceX's rocket, the Chairman's aura).
/** Skills whose seal shows a picture instead of a character (DeepSeek: the whale, art/fx/whale.png or ours). */
const SEAL_IMG: Record<string, () => string> = {
  deepseek: () => artUrl("fx", "whale") ?? `data:image/svg+xml,${encodeURIComponent(WHALE_SVG.trim())}`,
};
const OWN_EFFECT = new Set(["probabilistic_model", "distillation", "spacex", "aura_farmer", "do_nothing_win", "communism", "sharing", ...Object.keys(EMBLEMS)]);
// Marks' skills: the hammer and sickle flashes on his card.
const MARKS = new Set(["communism", "sharing"]);
const MAX_LIVE = 40; // fast bot games: drop effects rather than pile them up (a deal to 8 is 32 cards)

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** A card leaving the table for the discard pile, and where it lay (screen pixels, its centre). */
export interface ToDiscard {
  card: CardData;
  x: number;
  y: number;
  /** its width there (screen pixels) */
  w: number;
}
/** The window event Table sends with the cards (ToDiscard[]) that just left the table. */
export const TO_DISCARD = "sgs:to-discard";

/** Most cards one move shows flying (a huge discard shouldn't go on for seconds). */
const MAX_CARD_MOVES = 8;

/** The sounds for a batch of new log entries (exported for unit tests). Never the card
 *  sound: that comes from the card animations themselves (see cardMoveStarted). */
export function soundsFor(entries: LogEntry[], you: number): SoundName[] {
  const out: SoundName[] = [];
  for (const e of entries) {
    if (e.type === "equip") out.push("equip");
    else if (e.type === "damage") out.push("damage");
    else if (e.type === "recover") out.push("heal");
    else if (e.type === "death") out.push("death");
    else if (e.type === "turn_start" && e.seat === you) out.push("turn");
    else if (e.type === "reshuffle") out.push("shuffle");
    else if (e.type === "game_over" && Array.isArray(e.winners)) out.push((e.winners as number[]).includes(you) ? "victory" : "defeat");
  }
  return out;
}

/** Cards a player shows the whole table, held up in the middle for a moment. */
export interface Reveal {
  title: string;
  cards: CardData[];
  /** A word for you alone (e.g. "you have no ♥ card"), or null. */
  note: string | null;
}

/**
 * How long a reveal stays up in games (ms): 2s, plus half a second for each card shown. It's
 * information to read, so its own length rather than the table's animation speed (the lab's
 * slower speeds still stretch it). The server waits exactly this long (net/pacing.py reveal_s).
 */
export const REVEAL_BASE_MS = 2000;
export const REVEAL_PER_CARD_MS = 500;
export const revealMsFor = (cards: number) =>
  (REVEAL_BASE_MS + REVEAL_PER_CARD_MS * cards) * Math.max(1, TABLE_FX_SPEED / fxSpeed());

/** The reveal a log entry calls for, if any (exported for unit tests). */
export function revealOf(e: LogEntry, you: number, hand: CardData[], nameOf?: (seat: number) => string): Reveal | null {
  const who = nameOf ? nameOf(e.seat) : "";
  const reason = reasonTitle(String(e.reason ?? ""));
  if (e.type === "show" && e.card) {
    const suit = String(e.card.suit);
    // Fire Attack: you need a card of the shown suit to go on. Say so when you have none.
    const stuck = e.reason === "fire_attack" && e.source === you && !hand.some((c) => c.suit === suit);
    return {
      title: t("reveal.shows", { name: who, reason }),
      cards: [e.card],
      note: stuck ? t("reveal.noSuit", { suit: tMaybe(`opt.${suit}`) ?? suit }) : null,
    };
  }
  if (e.type === "show_hand" && Array.isArray(e.cards)) {
    return {
      title: t("reveal.hand", { name: who, reason }),
      cards: e.cards as CardData[],
      note: e.cards.length ? null : t("reveal.emptyHand"),
    };
  }
  // cards turned up from the deck for everyone (Harvest, DeepSeek)
  if (e.type === "reveal" && Array.isArray(e.cards)) {
    return {
      title: e.seat != null && nameOf ? t("reveal.reveals", { name: who, reason }) : t("reveal.deck", { reason }),
      cards: e.cards as CardData[],
      note: null,
    };
  }
  // a card drawn face up, shown to everyone, and kept (Probabilistic Model)
  if (e.type === "draw" && e.shown && Array.isArray(e.cards)) {
    return { title: t("reveal.draws", { name: who, reason }), cards: e.cards as CardData[], note: null };
  }
  // the judgment cards a run of judgments won, together (Rippling Steps, Probabilistic Model)
  if (e.type === "keep" && Array.isArray(e.cards)) {
    return { title: t("reveal.keeps", { name: who, reason, n: e.cards.length }), cards: e.cards as CardData[], note: null };
  }
  return null;
}

/** Draws a card face into a plain DOM element (for effects drawn outside React's tree). */
const renderCard: RenderCard = (el, card) => {
  const root = createRoot(el);
  root.render(<Card card={card} size="sm" tip={false} />); // (drawn by the time it's shown)
  return () => window.setTimeout(() => root.unmount()); // (never during another render)
};

/** Centre of an element, relative to the effects layer. */
function centreIn(layer: HTMLElement, el: Element | null): Pt | null {
  if (!el) return null;
  const base = layer.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (!r.width) return null;
  // Rects are in screen pixels; the layer's CSS pixels are zoomed by the interface size.
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1;
  return { x: (r.left + r.width / 2 - base.left) / zoom, y: (r.top + r.height / 2 - base.top) / zoom };
}

/** Quadratic path with a slight bow, like a brush stroke rather than a ruler line. */
function strokePath(from: Pt, to: Pt): string {
  const mx = (from.x + to.x) / 2 - (to.y - from.y) * 0.12;
  const my = (from.y + to.y) / 2 + (to.x - from.x) * 0.12;
  return `M${from.x},${from.y} Q${mx},${my} ${to.x},${to.y}`;
}

/**
 * @param aim seats you have selected as targets right now: a dashed ink line runs from
 *            your plaque to each, until you play or cancel.
 */
export function Effects({
  log,
  you,
  aimFrom = you,
  aim,
  playSize = "sm",
  nameOf,
  hand = [],
  sleepers = [],
  heroOf,
}: {
  /** The name of the hero a seat is playing (the seating plan shows who's who). */
  heroOf?: (seat: number) => string;
  /** Seats asleep (Sleepy Joe): little Zs keep drifting up off their cards, over everything. */
  sleepers?: number[];
  log: LogEntry[];
  you: number;
  /** Where your aim lines start: your seat, or the bot you're playing for (test room). */
  aimFrom?: number;
  aim: number[];
  playSize?: "sm" | "md";
  /** A seat's display name (the kill streak banner names the killer). */
  nameOf?: (seat: number) => string;
  /** Your hand (a Fire Attack reveal tells you when you have no card of the shown suit). */
  hand?: CardData[];
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [reveal, setReveal] = useState<(Reveal & { id: number; ms: number }) | null>(null);
  const revealTimer = useRef<number | undefined>(undefined);
  // Reveals play one after another (the server waits for all of them), each for 2s + 0.5s a card.
  const revealQueue = useRef<Reveal[]>([]);
  const revealing = useRef(false);
  const nextReveal = () => {
    const r = revealQueue.current.shift();
    if (!r) {
      revealing.current = false;
      setReveal(null);
      return;
    }
    revealing.current = true;
    const ms = revealMsFor(r.cards.length);
    setReveal({ ...r, id: nextId.current++, ms });
    revealTimer.current = window.setTimeout(nextReveal, ms);
  };
  const showReveal = (r: Reveal) => {
    revealQueue.current.push(r);
    if (!revealing.current) nextReveal();
  };
  useEffect(() => () => window.clearTimeout(revealTimer.current), []);
  const seen = useRef(log.length); // entries already on the table when we mounted
  const nextId = useRef(1);
  const [fx, setFx] = useState<Fx[]>([]);
  const [aimPaths, setAimPaths] = useState<string[]>([]);
  const [resizes, setResizes] = useState(0);
  const stage = useRef<Stage | null>(null);
  stage.current ??= new Stage();
  const aimKey = aim.join(",");

  useEffect(() => () => stage.current?.clear(), []);

  // Where the sleepers' cards are (the Zs float off their top-right corners), measured after
  // every change to the table: seats move as the layout does.
  const sleepKey = sleepers.join(",");
  const [snores, setSnores] = useState<{ seat: number; x: number; y: number; w: number }[]>([]);
  useLayoutEffect(() => {
    const el = layer.current;
    if (!el) return;
    const base = el.getBoundingClientRect();
    const zoom = el.offsetWidth ? base.width / el.offsetWidth : 1;
    const next = sleepers.flatMap((seat) => {
      const r = document.querySelector(`[data-seat="${seat}"]`)?.querySelector(".hero-face")?.getBoundingClientRect();
      if (!r || !r.width) return [];
      return [{ seat, x: (r.right - base.left) / zoom - (r.width / zoom) * 0.14, y: (r.top - base.top) / zoom + (r.height / zoom) * 0.32, w: r.width / zoom }];
    });
    setSnores((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sleepKey, resizes, log.length]);

  useEffect(() => {
    const onResize = () => setResizes((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useLayoutEffect(() => {
    const el = layer.current;
    if (!el) return;
    const from = centreIn(el, document.querySelector(`[data-seat="${aimFrom}"]`));
    const paths: string[] = [];
    for (const seat of aimKey ? aimKey.split(",").map(Number) : []) {
      const to = centreIn(el, document.querySelector(`[data-seat="${seat}"]`));
      if (from && to && seat !== aimFrom) paths.push(strokePath(from, to));
    }
    setAimPaths((old) => (old.join("|") === paths.join("|") ? old : paths));
  }, [aimKey, aimFrom, resizes]);

  useLayoutEffect(() => {
    const start = seen.current;
    seen.current = log.length;
    if (log.length <= start) return;
    const el = layer.current;
    const motion = !!el && !reducedMotion();
    const deaths: number[] = [];
    const judged: number[] = [];
    const tariffs: number[] = []; // Total Sanctions put on a player: the stamp falls on them
    const launches: number[] = []; // SpaceX: a rocket lifts off from the seat
    const oils: number[] = []; // Baby Oil: a bottle is thrown at the target
    const auras: number[] = []; // Do Nothing, Win: the full aura (Aura Farmer's little one doesn't queue)
    const mao: number[] = []; // Great Famine's drought, Long March's map
    for (let i = start; i < log.length; i++) {
      const e = log[i];
      if (e.type === "death") deaths.push(i);
      // (Kim's Nuclear Threat has no judgment flip: its result panel reveals the card, nuke_result)
      if (e.type === "judge_result" && e.reason !== "nuclear_threat") judged.push(i);
      if (e.type === "token" && String(e.token).startsWith("sanction_") && e.delta > 0) tariffs.push(i);
      // Baby Oil (thrown on purpose, or at whoever hurt Diddy): the player is made Slippery
      if (e.type === "token" && (e.token === "slippery" || e.token === "golden_oil") && e.delta > 0) oils.push(i);
      if (e.type === "skill" && e.skill === "spacex") launches.push(i); // Yilong Ma lifts off
      if (e.type === "skill" && e.skill === "do_nothing_win") auras.push(i); // the Chairman's big aura
      if (e.type === "famine" || e.type === "milestone") mao.push(i); // Mao: the drought, the map of the march
      // Biden: nods off (zzz) / wakes up (Sleepy Joe)
      if (e.type === "token" && e.token === "asleep" && e.delta !== 0) mao.push(i);
      if (e.type === "skill" && e.skill === "dementia") mao.push(i); // Biden, confused: "?"
      if (e.type === "skill" && e.skill === "deepseek") mao.push(i); // Mr. Liang: the whale dives into the deck
      // Mr. Liang's Distillation: the whale fetches the trick from their card
      if (e.type === "skill" && e.skill === "distillation" && typeof e.of === "number") mao.push(i);
      // Jensen: the jacket goes on his card / the spy takes three GPUs
      if (e.type === "skill" && (e.skill === "leather_jacket" || e.skill === "honeypot")) mao.push(i);
      // Dario: the pixel buddy jails the target's card (Safety) / smiles under falling tokens
      if (e.type === "skill" && (e.skill === "safety" || e.skill === "token_reset")) mao.push(i);
      if (e.type === "skill" && e.skill === "probabilistic_model") mao.push(i);
      // Sam: RAM Overflow gains a token, RAM sticks spill out of the top of his card
      if (e.type === "token" && e.token === "ram" && e.delta > 0) mao.push(i); // Sam: his picture spins on the deck
      if (e.type === "nuke_result") mao.push(i); // Kim's Nuclear Threat: both suits, the card, who won
      if (e.type === "swap_places" && Array.isArray(e.order)) mao.push(i); // the seating plan
    }
    // Sounds play even with reduced motion (that setting is about movement, not audio).
    // A killing blow sounds its own gong when it lands; a kill streak its own fanfare.
    playAll(soundsFor(log.slice(start), you).filter((n) => !(motion && deaths.length && n === "death")));
    // the Chairman's What's up Beijing!: client/public/sfx/whats_up_beijing.* if present
    if (log.slice(start).some((e) => e.type === "skill" && e.skill === "whats_up_beijing")) {
      duckMusic(playSfx("whats_up_beijing", "beijing", 0.1));
    }
    // Cards shown to everyone (Fire Attack, What's up Beijing!) go up in the middle of the
    // table for a few seconds, motion or not: it's information, not decoration.
    for (let i = start; i < log.length; i++) {
      const r = revealOf(log[i], you, hand, nameOf);
      if (r) showReveal(r);
    }
    const judgeOf = (i: number): JudgmentShow => {
      const e = log[i];
      const reason = String(e.reason ?? "");
      const who = nameOf ? nameOf(e.seat) : "";
      return {
        seat: e.seat,
        hit: !!e.hit,
        word: t(e.hit ? "fx.judgeHit" : "fx.judgeMiss"),
        reason: reason ? reasonTitle(reason) : "",
        // the panel's title: whose judgment, for what ("Lin's judgment: Lightning")
        title: reason ? t("fx.judgeTitle", { name: who, reason: reasonTitle(reason) }) : t("fx.judgeTitleBare", { name: who }),
        note: t(e.hit ? "fx.judgeHitNote" : "fx.judgeMissNote"),
        zh: getLang() === "zh",
        cardEl: document.querySelector(`[data-play-key="${i}"]`),
      };
    };
    if (!motion || !el) {
      for (const i of judged) play(log[i].hit ? "judgeHit" : "judgeMiss", 0.15);
      for (const i of deaths) if (streakAt(log, i) >= 2) playStreak(streakAt(log, i), 0.4);
      if (tariffs.length) play("tariff", 0.1);
      if (launches.length) play("launch", 0.1);
      if (oils.length) play("splat", 0.1);
      if (auras.length) play("auraBig", 0.1);
      for (const i of mao) {
        const e = log[i];
        if (e.type === "token") napSound(e.delta < 0);
        else if (e.type === "skill") huhSound();
        else if (e.type === "swap_places") play("whoosh", 0.1);
        else play(e.type === "famine" ? "boom" : "turn", 0.1);
      }
      if (log.slice(start).some((e) => e.type === "skill" && e.skill === "aura_farmer")) play("aura", 0.1);
      const fired = log.slice(start).some((_, n) => launchedHit(log, start + n));
      if (fired) play("boom", 0.1);
      if (log.slice(start).some((e) => MARKS.has(String(e.type === "skill" ? e.skill : e.via)))) play("anvil", 0.1);
      return;
    }
    // Big moments take the stage in the order they happened (a Lightning judgment, then
    // the death it caused).
    const merged = new Set<number>(); // swaps shown together with the one before
    for (const i of [...judged, ...deaths, ...tariffs, ...launches, ...oils, ...auras, ...mao].sort((a, b) => a - b)) {
      const d = log[i];
      if (d.type === "token" && d.token === "asleep") {
        const waking = d.delta < 0;
        stage.current!.add({ run: () => nap(el, d.seat, waking), skip: () => napSound(waking) });
        continue;
      }
      if (d.type === "swap_places") {
        if (merged.has(i)) continue;
        // One move of several places (the Jinsha River: 2 at once) is a run of swaps by the
        // same player, logged together: one seating plan for all of them.
        let last = i;
        while (log[last + 1]?.type === "swap_places" && log[last + 1].seat === d.seat && Array.isArray(log[last + 1].order)) {
          merged.add(++last);
        }
        const first = d.order as number[];
        const before = first.map((x) => (x === d.seat ? d.target : x === d.target ? d.seat : x));
        const show = {
          before,
          after: log[last].order as number[],
          mover: d.seat as number,
          you,
          name: (seat: number) => (seat === you ? t("name.you") : nameOf ? nameOf(seat) : String(seat)),
          hero: (seat: number) => heroOf?.(seat) ?? "",
          title: t("fx.seatsSwapped"),
          zh: getLang() === "zh",
        };
        stage.current!.add({ run: () => seatSwap(el, show), skip: () => play("whoosh") });
        continue;
      }
      if (d.type === "skill" && d.skill === "dementia") {
        stage.current!.add({ run: () => huh(el, d.seat), skip: huhSound });
        continue;
      }
      if (d.type === "skill" && d.skill === "deepseek") {
        stage.current!.add({ run: () => whale(el), skip: whaleSound });
        continue;
      }
      if (d.type === "skill" && d.skill === "safety") {
        const on = Array.isArray(d.targets) && d.targets.length ? d.targets[0] : d.seat;
        stage.current!.add({ run: () => safetyJail(el, d.seat, on), skip: safetySound });
        continue;
      }
      if (d.type === "skill" && d.skill === "token_reset") {
        stage.current!.add({ run: () => tokenRain(el, d.seat), skip: tokenResetSound });
        continue;
      }
      if (d.type === "skill" && d.skill === "leather_jacket") {
        stage.current!.add({ run: () => jacket(el, d.seat), skip: jacketSound });
        continue;
      }
      if (d.type === "skill" && d.skill === "honeypot") {
        stage.current!.add({ run: () => honeypot(el, d.seat), skip: honeypotSound });
        continue;
      }
      if (d.type === "skill" && d.skill === "distillation") {
        stage.current!.add({ run: () => distill(el, d.seat, d.of, d.trick), skip: distillSound });
        continue;
      }
      if (d.type === "token" && d.token === "ram") {
        stage.current!.add({ run: () => ramSpill(el, d.seat, d.count), skip: ramSpillSound });
        continue;
      }
      if (d.type === "skill" && d.skill === "probabilistic_model") {
        stage.current!.add({ run: () => probSpin(el), skip: probSpinSound });
        continue;
      }
      if (d.type === "nuke_result") {
        const winner = typeof d.winner === "number" ? d.winner : null;
        const show = {
          kim: d.seat,
          target: d.target,
          suits: d.suits ?? {},
          card: d.card,
          winner,
          name: (seat: number) => (seat === you ? t("name.you") : nameOf ? nameOf(seat) : String(seat)),
          words: {
            title: t("nuke.title"),
            named: t("nuke.named"),
            judged: t("nuke.judged"),
            wins: t("nuke.wins", { name: "{name}" }),
            standOff: t("nuke.standOff"),
          },
          zh: getLang() === "zh",
        };
        stage.current!.add({ run: () => nukeResult(el, show), skip: () => nukeResultSound(winner) });
        // it went off: the warhead flies from the middle of the board to the loser's card
        if (winner != null) {
          const loser = winner === d.seat ? d.target : d.seat;
          stage.current!.add({ run: () => nukeStrike(el, loser), skip: nukeStrikeSound });
        }
        continue;
      }
      if (d.type === "famine") {
        const show = { targets: Array.isArray(d.targets) ? d.targets : [], title: t("fx.famine"), zh: getLang() === "zh" };
        stage.current!.add({ run: () => famine(el, show), skip: () => play("boom") });
        continue;
      }
      if (d.type === "milestone") {
        const n = Number(d.n);
        const show = {
          n,
          title: t("fx.longMarch"),
          li: t("fx.liMarched", { li: (n * 5000).toLocaleString() }),
          place: tMaybe(`milestone.${n}`) ?? "",
          effect: tMaybe(`milestoneFx.${n}`) ?? "",
          start: t("fx.ruijin"),
          end: t("fx.northShaanxi"),
          zh: getLang() === "zh",
        };
        stage.current!.add({ run: () => longMarch(el, show), skip: () => play("turn") });
        if (n === 5) {
          // the Grand Reunion: once the map is done, the big aura bursts from his card
          // (in two lines, so it fits by a seat at the edge of the screen)
          const burst = () => aura(el, d.seat, "big", t("fx.reunionAura"), show.zh);
          stage.current!.add({ run: burst, skip: () => play("auraBig") });
        }
        continue;
      }
      if (d.type === "skill" && d.skill === "do_nothing_win") {
        const show = () => aura(el, d.seat, "big", t("fx.doNothingWinAura"), getLang() === "zh");
        stage.current!.add({ run: show, skip: () => play("auraBig") });
        continue;
      }
      if (d.type === "token" && (d.token === "slippery" || d.token === "golden_oil")) {
        // the thrower: whoever's Baby Oil went off just before
        let from: number | null = null;
        for (let j = i - 1; j >= Math.max(0, i - 12) && from == null; j--) {
          if (log[j].type === "skill" && log[j].skill === "baby_oil") from = log[j].seat;
        }
        const golden = d.token === "golden_oil"; // Diddy oiled himself: Golden Baby Oil
        const release = holdSlippery(d.seat, String(d.token)); // before this paints: the chip shows on impact
        stage.current!.add({ run: () => babyOil(el, { from, seat: d.seat, release, golden }), skip: release });
        continue;
      }
      if (d.type === "skill") {
        // the equipment it gave up (logged just after), to show flying off the rocket
        const gave = log.slice(i + 1, i + 8).find((e) => e.type === "discard" && e.reason === "spacex" && e.seat === d.seat);
        const gear: CardData[] = Array.isArray(gave?.cards) ? gave.cards : [];
        stage.current!.add({ run: () => launch(el, d.seat, gear, renderCard), skip: () => play("launch") });
        continue;
      }
      if (d.type === "token") {
        const release = holdTariff(d.seat); // before this paints: the chip appears on impact
        const show = { seat: d.seat, label: tMaybe(`token.${d.token}`) ?? "", release };
        stage.current!.add({ run: () => tariffStamp(el, show), skip: release });
        continue;
      }
      if (d.type === "judge_result" && d.reason !== "nuclear_threat") {
        // Copy the card now: the battlefield may have moved on by the time it plays.
        const show = judgeOf(i);
        const face = show.cardEl?.querySelector(".card") ?? null;
        const box = face?.getBoundingClientRect();
        const zoom = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
        show.cardEl = face ? (face.cloneNode(true) as Element) : null;
        show.cardSize = box?.width ? { w: box.width / zoom, h: box.height / zoom } : null;
        stage.current!.add({ run: () => judgment(el, show), skip: () => play(show.hit ? "judgeHit" : "judgeMiss") });
        // Supply Chain came up black: a GPU flies off Jensen's card into the deck
        if (d.reason === "supply_chain" && d.hit) stage.current!.add({ run: () => gpuToDeck(el, d.seat), skip: gpuFlySound });
        continue;
      }
      const release = holdDeath(d.seat); // before this paints: the victim falls on impact
      const killer = typeof d.killer === "number" ? d.killer : null;
      stage.current!.add({ run: () => killBlow(el, killer, d.seat, release), skip: release });
      const level = streakAt(log, i);
      if (level >= 2 && killer != null) {
        const who = nameOf ? nameOf(killer) : "";
        const run = () => killStreak(el, level, t(`streak.${level}` as "streak.2"), who, getLang() === "zh");
        stage.current!.add({ run, skip: () => playStreak(level) });
      }
    }
    const centre = (target: Element | null) => centreIn(el, target);
    const seat = (n: number | null | undefined) => (n == null ? null : centre(document.querySelector(`[data-seat="${n}"]`)));

    const made: Fx[] = [];
    const add = (f: NewFx) => made.push({ ...f, id: nextId.current++ } as Fx);
    // A skill (or a piece of gear) going off: its seal stamps onto the player's hero card.
    const castsAt = new Map<number, number>(); // seat -> skills already shown this moment
    let missilesNow = 0; // (several hits at once, e.g. a Halberd Strike: one missile after another)
    const cast = (who: number, id: string) => {
      const at = centre(document.querySelector(`[data-seat="${who}"] .hero-face`)) ?? seat(who);
      if (!at) return;
      const n = castsAt.get(who) ?? 0;
      if (n >= MAX_CASTS) return;
      castsAt.set(who, n + 1);
      const gear = !!cardInfo(id);
      add({
        kind: "skill",
        at,
        char: sealChar(gear ? "card" : "skill", id, "last"),
        img: SEAL_IMG[id]?.(),
        title: gear ? cardTitle(id) : skillTitle(id),
        delay: n * SKILL_STAGGER,
        gear,
      });
    };
    // Cards changing hands fly from one seat to the other (or from the middle of the table).
    const middle = () => centre(document.querySelector(".center .plays") ?? document.querySelector(".center"));
    // (each pile: its card or empty slot first, then its count)
    const deck = () => centre(document.querySelector('[data-pile="draw"] > :first-child'));
    const discards = () => centre(document.querySelector('[data-pile="discard"] > :first-child'));
    let wait = 0; // after a reshuffle in this batch, later cards wait for the new deck
    // Cards leave one after another across the whole batch, TRANSFER_STAGGER apart; the
    // opening deal goes to everyone at once (so the first player's own draw isn't held up).
    let queued = 0; // cards already sent flying in this batch
    const transfer = (cards: (CardData | null)[], from: Pt | null, to: Pt | null, together = false) => {
      if (!from || !to) return;
      cards.slice(0, MAX_CARD_MOVES).forEach((card, n) => {
        const k = together ? n : queued++;
        add({ kind: "transfer", card, from, to, delay: wait + k * TRANSFER_STAGGER });
      });
    };
    for (let i = start; i < log.length; i++) {
      const e = log[i];
      if (e.type === "reshuffle") {
        const from = discards();
        const at = deck();
        if (from && at) {
          add({ kind: "shuffle", from, at });
          wait = SHUFFLE_DEAL;
        }
      }
      // Drawn cards leave the deck for the drawer: face up for your own (you see them), else face down.
      if (e.type === "draw" && typeof e.count === "number" && e.count > 0) {
        const cards: (CardData | null)[] = Array.isArray(e.cards) ? e.cards : Array.from({ length: e.count }, () => null);
        transfer(cards, deck(), seat(e.seat), e.reason === "deal");
      }
      if (e.type === "take") {
        const cards: (CardData | null)[] = Array.isArray(e.cards) ? e.cards : [e.card ?? null];
        transfer(cards, e.target != null ? seat(e.target) : middle(), seat(e.seat));
      }
      if (e.type === "give") transfer([e.card ?? null], seat(e.seat), seat(e.target));
      // Discarded cards fly face up from the player onto the table (each to its own spot there;
      // straight to the discard pile if the table has no room for it). They go on to the pile
      // as they leave the table (see the "sgs:to-discard" listener).
      if (e.type === "discard" && Array.isArray(e.cards))
        (e.cards as CardData[]).forEach((card, n) => {
          const spot = document.querySelector(`[data-play-key="${i}:${n}"] .card`);
          const from = seat(e.seat);
          const to = spot ? centre(spot) : discards();
          if (!from || !to) return;
          const delay = wait + queued++ * TRANSFER_STAGGER;
          // (from a seat straight onto the pile: it grows from small and fades in, as other flights do)
          add({ kind: "transfer", card, from, to, delay, ...(spot ? {} : { toPile: true, fromScale: 0.6, fadeIn: true }) });
        });
      if (e.type === "pick" && e.card) transfer([e.card], middle(), seat(e.seat)); // a Harvest pick
      // Yilong Ma launched (SpaceX, for the rest of the play phase): each Strike of his that
      // hits sends a missile into its target (a Dodged or blocked one doesn't)
      if (launchedHit(log, i)) {
        const n = missilesNow++;
        void missile(el, e.source, e.target, n * MISSILE_STAGGER);
      }
      // Aura Farmer: a quick aura over the Chairman's card (it doesn't wait its turn on the stage)
      if (e.type === "skill" && e.skill === "aura_farmer") void aura(el, e.seat, "small");
      // (these have their own effects instead of a seal)
      if (e.type === "skill" && typeof e.skill === "string" && !OWN_EFFECT.has(e.skill)) cast(e.seat, e.skill);
      // (Distillation: the whale fetches the trick, and its name is stamped on his card too)
      if (e.type === "skill" && e.skill === "distillation") cast(e.seat, e.skill);
      if ((e.type === "use" || e.type === "respond") && typeof e.via === "string" && !OWN_EFFECT.has(e.via)) cast(e.seat, e.via);
      const marks = e.type === "skill" ? e.skill : e.type === "use" || e.type === "respond" ? e.via : null;
      if (typeof marks === "string" && MARKS.has(marks)) void hammer(el, e.seat);
      // The newer heroes' skills: their own emblem struck onto the card (or onto the target's).
      // They take the stage one at a time, so two in a row don't blur into each other.
      if (e.type === "skill" && typeof e.skill === "string" && EMBLEMS[e.skill]) {
        const id = e.skill;
        const on = EMBLEMS[id].on === "target" && Array.isArray(e.targets) && e.targets.length ? e.targets[0] : e.seat;
        stage.current!.add({ run: () => emblem(el, on, id, skillTitle(id)), skip: () => play(EMBLEMS[id].sound) });
      }
      if (e.type === "use" || e.type === "respond") {
        const from = seat(e.seat);
        // Land exactly on the card in the play area (not the slot, which has the name under it).
        // A card played as another lands on its see-through copy: up and right, a size smaller.
        const slot = document.querySelector(`[data-play-key="${i}"]`);
        const ghost = slot?.querySelector(".play-as .card");
        const to = centre(ghost ?? slot?.querySelector(".card") ?? slot ?? null);
        if (from && to)
          add({
            kind: "flight",
            card: e.card,
            from,
            to,
            slot: `${i}`,
            ghost: !!ghost,
            ...(ghost ? { scale: GHOST.scale, opacity: GHOST.opacity } : {}),
          });
      }
      if ((e.type === "use" || e.type === "skill") && Array.isArray(e.targets)) {
        const from = seat(e.seat);
        for (const tg of e.targets as number[]) {
          const to = seat(tg);
          if (from && to && tg !== e.seat) add({ kind: "line", from, to });
        }
      }
      if (e.type === "damage" || e.type === "recover") {
        const at = seat(e.type === "damage" ? e.target : e.seat);
        const heal = e.type === "recover";
        if (at) add({ kind: "number", at, heal, text: `${heal ? "+" : "−"}${e.amount}` });
      }
      if (e.type === "turn_start" && e.seat === you) add({ kind: "banner", text: t("table.yourTurn") });
    }
    startFx(made);
  }, [log, you]);

  // Cards leaving the table (the phase ended, or newer ones pushed them off) that went to
  // the discard pile fly there from where they lay (Table.tsx sends where that was).
  useEffect(() => {
    const onLeave = (ev: Event) => {
      const el = layer.current;
      if (!el || reducedMotion()) return;
      const pileCard = document.querySelector('[data-pile="discard"] > :first-child');
      const to = centreIn(el, pileCard);
      const pileW = pileCard?.getBoundingClientRect().width;
      if (!to || !pileW) return;
      const base = el.getBoundingClientRect();
      const zoom = el.offsetWidth ? base.width / el.offsetWidth : 1;
      const made: Fx[] = [];
      (ev as CustomEvent<ToDiscard[]>).detail.slice(-MAX_CARD_MOVES).forEach(({ card, x, y, w }, n) => {
        const from = { x: (x - base.left) / zoom, y: (y - base.top) / zoom };
        // it starts the size it lay on the table, and lands the pile card's size
        made.push({ id: nextId.current++, kind: "transfer", card, from, to, delay: n * TRANSFER_STAGGER, toPile: true, fromScale: w / pileW });
      });
      startFx(made);
    };
    window.addEventListener(TO_DISCARD, onLeave);
    return () => window.removeEventListener(TO_DISCARD, onLeave);
  }, []);

  function startFx(made: Fx[]) {
    if (!made.length) return;
    // cards flying onto the discard pile: the pile leaves them out until they land
    const toPile = made.flatMap((f) => (f.kind === "transfer" && f.toPile && f.card ? [f.card.id] : []));
    setFlyingToPile(toPile, true);
    setFx((live) => [...live, ...made].slice(-MAX_LIVE));
    const ids = new Set(made.map((f) => f.id));
    const longest = Math.max(...made.map((f) => LIFE[f.kind] + ("delay" in f ? f.delay : 0)));
    window.setTimeout(() => {
      setFx((live) => live.filter((f) => !ids.has(f.id)));
      setFlyingToPile(toPile, false); // (in case a flight never finished: dropped, or the tab hidden)
    }, longest / fxSpeed() + 50);
  }

  /**
   * A played card's flight keeps aiming at its spot on the table while it flies: a quicker
   * play arriving behind it makes room in the (centred) row and moves that spot, and the card
   * must still land on it. Each frame it re-reads where the spot is; where it took off from
   * stays put (--dx/--dy are measured from the spot).
   */
  const followers = useRef(new Map<number, number>()); // flight id -> its frame request
  const followSlot = (f: Extract<Fx, { kind: "flight" }>) => (node: HTMLSpanElement | null) => {
    if (!node) {
      cancelAnimationFrame(followers.current.get(f.id) ?? 0);
      followers.current.delete(f.id);
      return;
    }
    if (followers.current.has(f.id)) return;
    const until = performance.now() + LIFE.flight / fxSpeed() + 100;
    const step = () => {
      const lay = layer.current;
      const slot = document.querySelector(`[data-play-key="${f.slot}"]`);
      const target = (f.ghost ? slot?.querySelector(".play-as .card") : null) ?? slot?.querySelector(".card") ?? null;
      const to = lay ? centreIn(lay, target) : null;
      if (to) {
        node.style.left = `${to.x}px`;
        node.style.top = `${to.y}px`;
        node.style.setProperty("--dx", `${f.from.x - to.x}px`);
        node.style.setProperty("--dy", `${f.from.y - to.y}px`);
      }
      if (performance.now() < until) followers.current.set(f.id, requestAnimationFrame(step));
    };
    followers.current.set(f.id, requestAnimationFrame(step));
  };

  /** A card flying onto the discard pile has landed: the pile shows it now. */
  const landed = (f: Fx) => (ev: React.AnimationEvent<HTMLElement>) => {
    if (ev.target === ev.currentTarget && f.kind === "transfer" && f.toPile && f.card) setFlyingToPile([f.card.id], false);
  };

  return (
    <div ref={layer} className={`${s.layer} fx-layer`} aria-hidden="true">
      {snores.map((z) => (
        <span
          key={z.seat}
          className={`${napStyles.snore} zzz`}
          style={{ left: z.x, top: z.y, ["--w" as string]: `${z.w}px` }}
        >
          <i>z</i>
          <i>z</i>
          <i>Z</i>
        </span>
      ))}
      {(aimPaths.length > 0 || fx.some((f) => f.kind === "line")) && (
        <svg className={s.lines}>
          {aimPaths.map((d) => (
            <path key={d} className={`${s.aim} aim-line`} d={d} />
          ))}
          {fx.map((f) => {
            if (f.kind !== "line") return null;
            const len = Math.hypot(f.to.x - f.from.x, f.to.y - f.from.y);
            return (
              <path
                key={f.id}
                className={s.line}
                d={strokePath(f.from, f.to)}
                style={{ "--len": `${Math.ceil(len * 1.1)}` } as CSSProperties}
              />
            );
          })}
        </svg>
      )}
      {fx.map((f) => {
        if (f.kind === "flight") {
          const style = {
            left: f.to.x,
            top: f.to.y,
            "--dx": `${f.from.x - f.to.x}px`,
            "--dy": `${f.from.y - f.to.y}px`,
            "--end-scale": f.scale ?? 1,
            "--end-opacity": f.opacity ?? 1,
          } as CSSProperties;
          return (
            <span
              key={f.id}
              ref={followSlot(f)}
              className={`${s.flight} card-flight`}
              style={style}
              onAnimationStart={cardMoveStarted}
            >
              <Card card={f.card} size={playSize} tip={false} />
            </span>
          );
        }
        if (f.kind === "transfer") {
          const style = {
            left: f.to.x,
            top: f.to.y,
            "--dx": `${f.from.x - f.to.x}px`,
            "--dy": `${f.from.y - f.to.y}px`,
            "--delay": `${f.delay / fxSpeed()}ms`,
            ...(f.toPile ? { "--from-scale": f.fromScale ?? 1, "--from-opacity": f.fadeIn ? 0 : 1 } : {}),
          } as CSSProperties;
          return (
            <span
              key={f.id}
              className={`${s.transfer} ${f.toPile ? s.toPile : ""} card-transfer`}
              style={style}
              data-face={f.card ? "up" : "down"}
              onAnimationStart={cardMoveStarted}
              onAnimationEnd={landed(f)}
            >
              {f.card ? <Card card={f.card} size="sm" tip={false} /> : <CardBack size="sm" />}
            </span>
          );
        }
        if (f.kind === "shuffle") {
          // the discards gather onto the deck, are riffled twice, and settle as the new deck
          return (
            <span key={f.id} className={`${s.shuffle} deck-shuffle`} style={{ left: f.at.x, top: f.at.y }}>
              {Array.from({ length: SHUFFLE_CARDS }, (_, i) => (
                <span
                  key={i}
                  className={s.shuffleCard}
                  style={
                    {
                      "--dx": `${f.from.x - f.at.x}px`,
                      "--dy": `${f.from.y - f.at.y}px`,
                      "--side": i % 2 ? 1 : -1,
                      "--i": i,
                    } as CSSProperties
                  }
                >
                  <CardBack size="sm" />
                </span>
              ))}
            </span>
          );
        }
        if (f.kind === "number") {
          return (
            <span key={f.id} className={`${s.number} ${f.heal ? s.heal : ""}`} style={{ left: f.at.x, top: f.at.y }}>
              {f.text}
            </span>
          );
        }
        if (f.kind === "skill") {
          const style = { left: f.at.x, top: f.at.y, "--delay": `${f.delay / fxSpeed()}ms` } as CSSProperties;
          return (
            <span key={f.id} className={`${s.cast} ${f.gear ? s.gear : ""} skill-cast`} style={style} data-title={f.title}>
              <span className={s.castSeal} lang="zh-CN">
                {f.img ? <img className={s.castImg} src={f.img} alt="" /> : f.char}
              </span>
              <span className={s.castName} lang={getLang() === "zh" ? "zh-CN" : undefined}>
                {f.title}
              </span>
            </span>
          );
        }
        if (f.kind === "banner") {
          return (
            <span key={f.id} className={`${s.banner} turn-banner`}>
              <span className={s.bannerText} lang={getLang() === "zh" ? "zh-CN" : undefined}>
                {f.text}
              </span>
            </span>
          );
        }
        return null;
      })}
      {reveal && (
        <div key={reveal.id} className={`${s.reveal} card-reveal`} style={{ "--reveal": `${reveal.ms}ms` } as CSSProperties}>
          <span className={`${s.revealTitle} reveal-title`}>{reveal.title}</span>
          {reveal.cards.length > 0 && (
            <span className={s.revealCards}>
              {reveal.cards.map((c) => (
                <Card key={c.id} card={c} size="lg" tip={false} />
              ))}
            </span>
          )}
          {reveal.note && <span className={`${s.revealNote} reveal-note`}>{reveal.note}</span>}
        </div>
      )}
    </div>
  );
}
