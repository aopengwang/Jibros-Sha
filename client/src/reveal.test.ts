import { beforeEach, describe, expect, it } from "vitest";
import { REVEAL_BASE_MS, REVEAL_PER_CARD_MS, launchedAt, launchedHit, revealMsFor, revealOf } from "./components/Effects";
import { _setLangForTests } from "./i18n";
import type { Card } from "./types";

const card = (id: number, suit: Card["suit"], name = "strike"): Card => ({ id, name, suit, rank: 7 });
const names = (seat: number) => ["You", "Bob", "Cy", "Di"][seat];

describe("cards shown to the table", () => {
  beforeEach(() => _setLangForTests("en"));

  it("Fire Attack: the shown card, and a word for the attacker who has no card of its suit", () => {
    const e = { type: "show", seat: 1, card: card(5, "heart"), reason: "fire_attack", source: 0 };
    const stuck = revealOf(e, 0, [card(1, "spade"), card(2, "club")], names)!;
    expect(stuck.title).toBe("Bob shows a card (Fire Attack)");
    expect(stuck.cards.map((c) => c.id)).toEqual([5]);
    expect(stuck.note).toBe("You have no ♥ Hearts card: your Fire Attack does nothing.");
    expect(revealOf(e, 0, [card(1, "heart")], names)!.note).toBeNull(); // you can go on
    expect(revealOf(e, 2, [], names)!.note).toBeNull(); // not your Fire Attack: just the card
  });

  it("What's up Beijing!: the whole hand, or a note that it's empty", () => {
    const e = { type: "show_hand", seat: 0, cards: [card(1, "spade"), card(2, "heart")], reason: "whats_up_beijing" };
    const r = revealOf(e, 2, [], names)!;
    expect(r.title).toMatch(/^You shows their hand \(.+\)$/);
    expect(r.cards).toHaveLength(2);
    expect(revealOf({ ...e, cards: [] }, 2, [], names)!.note).toBe("No hand cards");
  });

  it("knows when Yilong Ma is launched (his Strikes fire missiles then)", () => {
    const strike = { type: "use", seat: 1, card: card(9, "spade"), targets: [2] };
    const log = [
      { type: "turn_start", seat: 1 },
      strike, // 1: before the launch
      { type: "token", seat: 1, token: "launch", count: 1, delta: 1 },
      { type: "token", seat: 3, token: "launch", count: 0, delta: -1 }, // (someone else's: no matter)
      strike, // 4: launched
      { type: "token", seat: 1, token: "launch", count: 0, delta: -1 },
      strike, // 6: the extra phase is over
      { type: "turn_start", seat: 2 },
      { ...strike, seat: 2 }, // 8: someone else's turn
    ];
    expect([1, 4, 6, 8].map((i) => launchedAt(log, i, log[i].seat))).toEqual([false, true, false, false]);
  });

  it("a launched Strike fires its missile only when it hits", () => {
    const hit = (source: number, name = "strike", extra = {}) => ({
      type: "damage", source, target: 2, amount: 1, nature: "normal", hp: 3, card: card(9, "spade", name), ...extra,
    });
    const log = [
      { type: "turn_start", seat: 1 },
      { type: "token", seat: 1, token: "launch", count: 1, delta: 1 },
      { type: "use", seat: 1, card: card(9, "spade"), targets: [2] }, // 2: the Strike used...
      { type: "respond", seat: 2, card: card(4, "heart", "dodge") }, // 3: ...Dodged: nothing fires
      hit(1), // 4: a launched Strike that hits: the missile
      hit(1, "duel"), // 5: a Duel's damage: no missile
      hit(1, "strike", { chained: true }), // 6: chain damage passed on: no missile
      hit(3), // 7: someone else's Strike
    ];
    expect([2, 3, 4, 5, 6, 7].map((i) => launchedHit(log, i))).toEqual([false, false, true, false, false, false]);
  });

  it("the top of the deck turned up for everyone (Harvest, DeepSeek)", () => {
    const e = { type: "reveal", cards: [card(1, "spade"), card(2, "heart"), card(3, "club")], reason: "harvest" };
    const r = revealOf(e, 0, [], names)!;
    expect(r.title).toMatch(/^The top of the deck is revealed \(.+\)$/);
    expect(r.cards).toHaveLength(3);
  });

  it("a card drawn face up for everyone (Probabilistic Model), but not your own private draws", () => {
    const shown = { type: "draw", seat: 1, count: 1, cards: [card(4, "heart")], shown: true, reason: "probabilistic_model" };
    expect(revealOf(shown, 0, [], names)!.title).toMatch(/^Bob draws a card for everyone to see/);
    expect(revealOf({ ...shown, shown: undefined }, 1, [], names)).toBeNull(); // your own draw: just yours
  });

  it("the judgment cards a run won, together (Rippling Steps)", () => {
    const e = { type: "keep", seat: 2, cards: [card(1, "spade"), card(2, "club")], reason: "rippling_steps" };
    const r = revealOf(e, 0, [], names)!;
    expect(r.title).toMatch(/^Cy keeps 2 judgment card\(s\)/);
    expect(r.cards).toHaveLength(2);
  });

  it("stays up 2s plus half a second per card (the server waits as long)", () => {
    expect(REVEAL_BASE_MS).toBe(2000);
    expect(REVEAL_PER_CARD_MS).toBe(500);
    expect(revealMsFor(0)).toBeGreaterThanOrEqual(2000);
    expect(revealMsFor(4) - revealMsFor(0)).toBeGreaterThanOrEqual(2000);
  });

  it("other entries show nothing", () => {
    expect(revealOf({ type: "use", seat: 0, card: card(1, "spade") }, 0, [])).toBeNull();
  });
});
