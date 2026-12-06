import { beforeEach, describe as group, expect, it } from "vitest";
import { setContent } from "./content";
import { _setLangForTests } from "./i18n";
import { describe, recentPlays } from "./describe";
import { HAND_MIN_STEP, LAYOUT, PROMPT_RESERVE, handRow, opponentOrder, overlaps, plaqueHeightFor, sizeTier, tableLayout } from "./layout";
import { soundsFor } from "./components/Effects";
import { audibleSpan } from "./sound";
import { PHONE_SCALE, SCALE, autoScale } from "./uiScale";
import { _reset, getState, onMessage } from "./net";
import {
  EMPTY,
  buildAnswer,
  cardClickable,
  chooseSkill,
  clickCard,
  clickSeat,
  complete,
  seatClickable,
} from "./selection";
import type { DiscardReq, PlayReq, RespondReq } from "./types";

beforeEach(() => _setLangForTests("en")); // these tests check the English wording

const play: PlayReq = {
  kind: "play",
  seat: 0,
  error: null,
  options: [
    { card_id: 10, target_count: 1, candidates: [1, 3], min_targets: null }, // strike
    { card_id: 11, target_count: 0, candidates: [], min_targets: null }, // peach
    { card_id: 12, target_count: 3, candidates: [1, 2, 3], min_targets: 1 }, // halberd strike
  ],
  conversions: [{ skill: "burning_fleet", as_name: "arrows", count: 2, cards: [10, 11, 13], target_count: 0, candidates: [], min_targets: null }],
  skills: [{ skill: "iron_edict", min_cards: 1, max_cards: 1, cards: [10, 11, 13], min_targets: 1, target_count: 1, candidates: [1, 2, 3] }],
};

group("selection: play phase", () => {
  it("only playable cards are clickable until a skill is chosen", () => {
    expect(cardClickable(play, EMPTY, 10)).toBe(true);
    expect(cardClickable(play, EMPTY, 13)).toBe(false);
    const s = chooseSkill(EMPTY, "iron_edict");
    expect(cardClickable(play, s, 13)).toBe(true);
  });

  it("card then target builds a play answer", () => {
    let s = clickCard(play, EMPTY, 10);
    expect(complete(play, s)).toBe(false);
    expect(seatClickable(play, s, 2)).toBe(false); // out of range
    s = clickSeat(play, s, 3);
    expect(complete(play, s)).toBe(true);
    expect(buildAnswer(play, s)).toEqual({ card_id: 10, targets: [3] });
    s = clickSeat(play, s, 1); // single target: replaces
    expect(s.targets).toEqual([1]);
  });

  it("untargeted cards are complete immediately; clicking again deselects", () => {
    const s = clickCard(play, EMPTY, 11);
    expect(complete(play, s)).toBe(true);
    expect(clickCard(play, s, 11)).toEqual(EMPTY);
  });

  it("multi-target ranges respect min and max", () => {
    let s = clickCard(play, EMPTY, 12);
    for (const t of [1, 2, 3]) s = clickSeat(play, s, t);
    expect(s.targets).toEqual([1, 2, 3]);
    expect(complete(play, s)).toBe(true);
  });

  it("conversions need exactly `count` cards", () => {
    let s = chooseSkill(EMPTY, "burning_fleet");
    s = clickCard(play, s, 10);
    expect(complete(play, s)).toBe(false);
    s = clickCard(play, s, 13);
    expect(complete(play, s)).toBe(true);
    expect(clickCard(play, s, 11).cards).toEqual([10, 13]); // can't exceed count
    expect(buildAnswer(play, s)).toEqual({ skill: "burning_fleet", cards: [10, 13], targets: [] });
  });

  it("a skill with two conversions: each keeps its own targets, and the answer says which", () => {
    const base = { skill: "live_by_the_sword", count: 1, cards: [13], min_targets: null };
    const r: PlayReq = {
      ...play,
      conversions: [
        { ...base, as_name: "peach", target_count: 0, candidates: [] },
        { ...base, as_name: "duel", target_count: 1, candidates: [2] },
      ],
    };
    const peach = clickCard(r, chooseSkill(EMPTY, "live_by_the_sword", "peach"), 13);
    expect(complete(r, peach)).toBe(true);
    let duel = chooseSkill(peach, "live_by_the_sword", "duel"); // switches, doesn't toggle off
    duel = clickCard(r, duel, 13);
    expect(complete(r, duel)).toBe(false); // needs a target
    expect(buildAnswer(r, clickSeat(r, duel, 2))).toEqual({ skill: "live_by_the_sword", cards: [13], targets: [2], as_name: "duel" });
    expect(chooseSkill(duel, "live_by_the_sword", "duel")).toEqual(EMPTY);
  });

  it("active skills need cards and targets", () => {
    let s = chooseSkill(EMPTY, "iron_edict");
    s = clickSeat(play, clickCard(play, s, 13), 2);
    expect(buildAnswer(play, s)).toEqual({ skill: "iron_edict", cards: [13], targets: [2] });
    expect(chooseSkill(s, "iron_edict")).toEqual(EMPTY); // toggling the skill off
  });
});

group("selection: responses and discards", () => {
  const respond: RespondReq = {
    kind: "respond",
    seat: 0,
    error: null,
    card_name: "strike",
    reason: "barbarians",
    about: 2,
    options: [5],
    conversions: [{ skill: "serpent_spear", as_name: "strike", count: 2, cards: [5, 6, 7], target_count: 0, candidates: [], min_targets: null }],
    context: {},
  };

  it("respond with a real card or a conversion", () => {
    expect(cardClickable(respond, EMPTY, 6)).toBe(false);
    expect(buildAnswer(respond, clickCard(respond, EMPTY, 5))).toBe(5);
    let s = chooseSkill(EMPTY, "serpent_spear");
    s = clickCard(respond, clickCard(respond, s, 6), 7);
    expect(buildAnswer(respond, s)).toEqual({ skill: "serpent_spear", cards: [6, 7] });
  });

  it("discard exactly N", () => {
    const d: DiscardReq = { kind: "discard", seat: 0, error: null, count: 2, options: [1, 2, 3], reason: "discard_phase" };
    let s = clickCard(d, EMPTY, 1);
    expect(complete(d, s)).toBe(false);
    s = clickCard(d, clickCard(d, s, 2), 3);
    expect(s.cards).toEqual([1, 2]);
    expect(buildAnswer(d, s)).toEqual([1, 2]);
  });
});

group("layout", () => {
  it("next player sits on your right, previous on your left", () => {
    expect(opponentOrder(2, 5)).toEqual([3, 4, 0, 1]);
    // places swapped round the table (Long March): seats follow the table order
    expect(opponentOrder(2, 5, [1, 0, 2, 3, 4])).toEqual([3, 4, 1, 0]);
    expect(opponentOrder(0, 4, [1, 0, 2, 3])).toEqual([2, 3, 1]);
    const { seats } = tableLayout(4, 1200, 500)!;
    expect(seats[0].left).toBeGreaterThan(600);
    expect(seats[3].left + seats[3].width).toBeLessThan(600);
    expect(seats[1].top).toBeLessThan(seats[0].top); // outer seats curve down the sides
  });

  // Desktop table sizes: laptop to big monitor, log open or not.
  const SIZES: [number, number][] = [];
  for (const w of [700, 880, 1000, 1150, 1300, 1600, 1900]) for (const h of [322, 360, 420, 520, 700]) SIZES.push([w, h]);

  it("seats and the battlefield never overlap and stay on the table", () => {
    for (let count = 1; count <= 7; count++) {
      for (const [w, h] of SIZES) {
       for (const centerH of [126, 160]) {
        const layout = tableLayout(count, w, h, centerH);
        const where = `${count} opponents at ${w}x${h}, battlefield ${centerH}`;
        // Only very narrow tables with many players fall back to the stacked layout. (The
        // big battlefield is only used on tall windows: tables 460+ high.)
        if ((w >= 1000 || count <= 5) && (centerH === 126 || h >= 420)) expect(layout, where).not.toBeNull();
        if (!layout) continue;
        const { seats, center } = layout;
        const boxes = [...seats, center];
        for (const b of boxes) {
          expect(b.left, where).toBeGreaterThanOrEqual(0);
          expect(b.top, where).toBeGreaterThanOrEqual(0);
          expect(b.left + b.width, where).toBeLessThanOrEqual(w);
          expect(b.top + b.height, where).toBeLessThanOrEqual(h);
        }
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i], boxes[j]), `${where}: ${i} vs ${j}`).toBe(false);
       }
      }
    }
  });

  it("card sizes depend on the window only, and fit the table they leave", () => {
    expect(sizeTier(1440, 700).name).toBe("compact");
    expect(sizeTier(1440, 900).name).toBe("roomy");
    expect(sizeTier(1920, 1080).name).toBe("large");
    expect(sizeTier(390, 844).name).toBe("compact"); // phones
    expect(sizeTier(1406, 650).name).toBe("short"); // a phone on its side (844x390 at 60%)
    // ...whose seats still fit in a row over the battlefield, 8 players or 4
    for (const n of [3, 7]) {
      const tier = sizeTier(1406, 650);
      expect(tableLayout(n, 1406 - 16, 650 - 48 - tier.dockH, tier.centerH, PROMPT_RESERVE), `${n}`).not.toBeNull();
    }
    // the bigger tiers still leave room for seats over the big battlefield (48px top bar)
    for (const [w, h] of [[1280, 820], [1440, 900], [1920, 1000], [1920, 1080]]) {
      const tier = sizeTier(w, h);
      expect(tableLayout(5, w - 300, h - 48 - tier.dockH, tier.centerH, PROMPT_RESERVE), `${w}x${h}`).not.toBeNull();
    }
  });

  it("depends only on the table size, never on what's on the plaques", () => {
    expect(tableLayout(5, 1200, 500)).toEqual(tableLayout(5, 1200, 500));
    expect(new Set(tableLayout(7, 1200, 500)!.seats.map((s) => s.height)).size).toBe(1);
    expect(tableLayout(7, 600, 500)).toBeNull();
    // a seat is a 5:7 hero card plus the fixed info rows
    for (const [n, w, h] of [[3, 1100, 540], [7, 1100, 540], [5, 1300, 322]]) {
      const l = tableLayout(n, w, h)!;
      for (const s of l.seats) expect(s.height).toBe(plaqueHeightFor(s.width));
    }
  });

  const gapsOf = (lefts: number[]) => lefts.slice(1).map((l, i) => l - lefts[i]);

  it("the hand is a straight stack that fits its room", () => {
    expect(handRow(0, 700).lefts).toEqual([]);
    expect(handRow(1, 700)).toEqual({ lefts: [0], width: 88 });
    for (const n of [4, 8, 12, 15]) {
      const row = handRow(n, 700);
      expect(row.width).toBeLessThanOrEqual(700 - 16); // fits (the hand's padding aside)
      expect(new Set(gapsOf(row.lefts)).size).toBe(1); // evenly stacked, no gaps
      expect(gapsOf(row.lefts)[0]).toBeGreaterThanOrEqual(40); // at rest, plenty of each card shows
    }
  });

  it("cards overlap more as the hand grows", () => {
    const steps = [2, 4, 6, 8, 10].map((n) => gapsOf(handRow(n, 3000).lefts)[0]); // (room to spare)
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThan(steps[i - 1]);
    expect(steps[0]).toBeGreaterThanOrEqual(84); // two cards: barely touching
  });

  it("pointing at a crowded hand spreads it outward from the pointer, smoothly", () => {
    const rest = handRow(15, 700); // 15 cards: squeezed to fit
    const s = gapsOf(rest.lefts)[0];
    const at = (i: number) => rest.lefts[i] + s / 2; // the middle of card i's visible strip
    const spread = handRow(15, 700, 88, at(7));
    const gaps = gapsOf(spread.lefts);
    expect(Math.round(gaps[7])).toBeGreaterThanOrEqual(91); // the card under the pointer shows whole
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(HAND_MIN_STEP - 1); // corner seals still show
    // outward: cards to the left moved left, cards to the right moved right
    expect(spread.lefts[5]).toBeLessThan(rest.lefts[5]);
    expect(spread.lefts[9]).toBeGreaterThan(rest.lefts[9]);
    // and the row stays within the room
    const margin = (700 - 16 - rest.width) / 2;
    expect(spread.lefts[0]).toBeGreaterThanOrEqual(-margin - 1);
    expect(spread.lefts[14] + 88).toBeLessThanOrEqual(rest.width + margin + 1);
    // smooth: a pixel of pointer movement never jumps a card more than a few pixels
    for (let x = at(3); x < at(11); x += 1) {
      const a = handRow(15, 700, 88, x).lefts;
      const b = handRow(15, 700, 88, x + 1).lefts;
      for (let i = 0; i < 15; i++) expect(Math.abs(a[i] - b[i])).toBeLessThanOrEqual(4);
    }
    // two cards are already nearly side by side: pointing barely moves them
    const two = handRow(2, 3000);
    handRow(2, 3000, 88, 50).lefts.forEach((l, i) => expect(Math.abs(l - two.lefts[i])).toBeLessThanOrEqual(8));
  });

  it("your seat matches the others, rising out of the dock; the corner seats keep clear of it", () => {
    for (const n of [3, 5, 7]) {
      const free = tableLayout(n, 1140, 560, 160, PROMPT_RESERVE)!;
      const l = tableLayout(n, 1140, 560, 160, PROMPT_RESERVE, 200)!;
      expect(l.plaqueWidth).toBe(free.plaqueWidth); // the same seats
      expect(l.rise).toBe(Math.max(0, l.plaqueHeight - 200));
      // every seat ends above your seat's top (which is `rise` above the table's bottom edge)
      for (const s of l.seats) expect(s.top + s.height).toBeLessThanOrEqual(560 - LAYOUT.pad - l.rise);
    }
    expect(tableLayout(5, 1140, 560, 160, PROMPT_RESERVE)!.rise).toBe(0); // no dock limit: nothing rises
  });

  it("keeps the battlefield out of the floating prompt's lane", () => {
    for (const n of [3, 5, 7]) {
      const l = tableLayout(n, 1140, 560, 160, PROMPT_RESERVE)!;
      expect(l.center.top + l.center.height).toBeLessThanOrEqual(560 - PROMPT_RESERVE);
    }
  });
});

group("interface size (auto)", () => {
  it("grows on big screens, shrinks to fit small ones, 75% on portrait phones", () => {
    expect(autoScale(1440, 900)).toBe(1);
    expect(autoScale(1366, 650)).toBe(1); // laptops: unchanged
    expect(autoScale(1280, 720)).toBe(1);
    expect(autoScale(2560, 1400)).toBeGreaterThanOrEqual(1.5); // big monitor
    expect(autoScale(390, 844, true)).toBe(PHONE_SCALE); // portrait phone at the table: stacked, 3 to a row
    expect(autoScale(390, 844, false)).toBe(1); // ...but its home and lobby forms stay full size
    expect(autoScale(844, 390)).toBe(0.6); // phone on its side: the whole table fits
    expect(autoScale(1024, 768)).toBe(0.9); // small tablet
    expect(autoScale(568, 640, true)).toBe(PHONE_SCALE); // (narrow: portrait rules)
    expect(autoScale(800, 300)).toBe(SCALE.min); // never smaller than the minimum
    // whatever Auto picks, the table it leaves is at least the size it's laid out for
    for (const [w, h] of [[844, 390], [932, 430], [1024, 600], [1180, 820]]) {
      const s = autoScale(w, h);
      expect(h / s, `${w}x${h}`).toBeGreaterThanOrEqual(600);
    }
  });
});

group("sounds", () => {
  it("each kind of event has its sound; your turn and the result are yours alone", () => {
    const e = (type: string, more: Record<string, unknown> = {}) => ({ type, ...more });
    expect(
      soundsFor([e("use"), e("respond"), e("equip"), e("damage"), e("recover"), e("death"), e("draw"), e("turn_start", { seat: 2 })], 2),
    ).toEqual(["equip", "damage", "heal", "death", "turn"]);
    expect(soundsFor([e("turn_start", { seat: 1 })], 2)).toEqual([]); // someone else's turn: no bell
    // cards moving never sound from the log: each card animation plays its own as it starts
    expect(soundsFor([e("draw", { seat: 1, count: 2 }), e("discard", { seat: 1 }), e("take"), e("give")], 2)).toEqual([]);
    expect(soundsFor([e("reshuffle", { draw_pile: 80 })], 2)).toEqual(["shuffle"]);
    expect(soundsFor([e("game_over", { winners: [0, 2] })], 2)).toEqual(["victory"]);
    expect(soundsFor([e("game_over", { winners: [0, 1] })], 2)).toEqual(["defeat"]);
  });

  it("a sound file's audible part", () => {
    // its leading and trailing silence trimmed
    const data = new Float32Array(100);
    data.fill(0.5, 20, 50);
    expect(audibleSpan(data, 100)).toEqual({ start: 0.2, length: 0.3 });
  });
});

group("log text", () => {
  setContent({ cards: { strike: { title: "Strike", type: "basic", text: "" } }, heroes: [], skills: {} });
  const name = (s: number | null | undefined) => `P${s}`;
  const strike = { id: 1, name: "strike", suit: "spade" as const, rank: 7 };

  it("describes common events", () => {
    expect(describe({ type: "use", seat: 0, card: strike, targets: [2] }, name)?.text).toBe("P0 uses Strike ♠7 → P2");
    expect(describe({ type: "damage", source: 0, target: 2, amount: 1, nature: "fire", hp: 2 }, name)).toEqual({
      text: "P2 takes 1 fire damage from P0 (HP 2)",
      tone: "damage",
    });
    expect(describe({ type: "phase", seat: 0 }, name)).toBeNull();
  });

  it("recent plays stop at the turn boundary", () => {
    const log = [
      { type: "use", seat: 0, card: strike, targets: [1] },
      { type: "turn_start", seat: 1, turn: 2 },
      { type: "use", seat: 1, card: strike, targets: [0] },
      { type: "respond", seat: 0, card: { ...strike, name: "dodge" } },
    ];
    expect(recentPlays(log).map((p) => p.seat)).toEqual([1, 0]);
  });

  it("discards go on the table, one per card, and everything clears as the phase ends", () => {
    const dodge = { ...strike, id: 2, name: "dodge" };
    const log = [
      { type: "phase", seat: 0, phase: "play" },
      { type: "use", seat: 0, card: strike, targets: [1] },
      { type: "discard", seat: 1, cards: [strike, dodge], reason: "dismantle" },
    ];
    expect(recentPlays(log).map((p) => [p.key, p.card.id, p.label])).toEqual([
      ["1", 1, "use"],
      ["2:0", 1, "discard"],
      ["2:1", 2, "discard"],
    ]);
    expect(recentPlays([...log, { type: "phase", seat: 0, phase: "discard" }])).toEqual([]); // a new phase: a clear table
  });
});

group("net message handling", () => {
  it("accumulates log, resets on start=0, and tracks requests", () => {
    _reset();
    onMessage({ type: "log", start: 0, entries: [{ type: "a" }] });
    onMessage({ type: "log", start: 1, entries: [{ type: "b" }] });
    expect(getState().log.map((e) => e.type)).toEqual(["a", "b"]);
    onMessage({ type: "log", start: 0, entries: [{ type: "c" }] });
    expect(getState().log.map((e) => e.type)).toEqual(["c"]);
    onMessage({ type: "request", id: 7, request: { kind: "confirm" }, timeout: 10 });
    expect(getState().request?.id).toBe(7);
    onMessage({ type: "timeout", id: 6 });
    expect(getState().request?.id).toBe(7);
  });

  it("keeps the chat: history on connecting, then live messages (only those make bubbles)", () => {
    _reset();
    const m = (id: number, text: string) => ({ id, seat: 1, name: "Bo", text, time: 0 });
    onMessage({ type: "chat_history", messages: [m(1, "hi"), m(2, "ready?")] });
    onMessage({ type: "chat", ...m(3, "go!") });
    expect(getState().chat.map((c) => [c.text, !!c.live])).toEqual([["hi", false], ["ready?", false], ["go!", true]]);
    expect(getState().chat[2]).not.toHaveProperty("type");
  });
});
