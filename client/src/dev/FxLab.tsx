// Animation lab (developer tool): /?fx[=effect]&lang=zh, sorted into Game board, Skills and Heroes (a hero picked like the lobby's) (effects: kill, streak, double, fate, strike, heal, skill, skillCard, judge, judgeMiss, judgeKill, reveal, transfer, draw, reshuffle, launch, missile, aura, auraBig, hammer, babyOil, goldenOil, tariff, sleep, dementia, whale, distill, safety, tokenReset, jacket, honeypot, supplyChain, probSpin, ramToken, nuke, nukeStandOff, famine, seats, longMarch, reunion, emblems, island, fakeDeath, turn). Replays table effects on a real
// captured table, with the seats and speed you choose, so an animation can be tuned in
// seconds instead of playing games until the moment comes up. Press P to replay.
import { useEffect, useRef, useState } from "react";
import { heroInfo, useContent } from "../content";
import { HeroChooser } from "../components/HeroPool";
import { Table } from "../components/Table";
import { TABLE_FX_SPEED, setFxSpeed } from "../fx/stage";
import { EMBLEMS } from "../fx/emblem";
import { useLang } from "../i18n";
import type { NetState } from "../net";
import type { GameView, LogEntry } from "../types";
import { FIXTURES, fixtureNet } from "./fixtures";
import s from "./FxLab.module.css";

type Seats = { killer: number; victim: number; second: number; you: number };
type Step = { entries: LogEntry[]; view?: (v: GameView) => GameView; after?: number };
type Role = "killer" | "victim" | "second";

let nextCardId = 9000;
const use = (seat: number, name: string, targets: number[]): LogEntry => ({
  type: "use",
  seat,
  card: { id: nextCardId++, name, suit: "spade", rank: 7 },
  targets,
});
const damage = (source: number | null, target: number, hp: number, nature = "normal"): LogEntry => ({
  type: "damage",
  source,
  target,
  amount: 1,
  nature,
  hp,
});
const death = (v: GameView, seat: number, killer: number | null): LogEntry => ({
  type: "death",
  seat,
  role: v.players[seat].role ?? "rebel",
  killer,
});
const judged = (seat: number, reason: string, suit: string, rank: number, hit: boolean): LogEntry => ({
  type: "judge_result",
  seat,
  reason,
  card: { id: nextCardId++, name: suit === "heart" ? "peach" : "dodge", suit, rank },
  hit,
});
const setHp = (seats: number[], hp: number) => (v: GameView) => ({
  ...v,
  players: v.players.map((p) => (seats.includes(p.seat) ? { ...p, hp } : p)),
});
const dies = (seats: number[]) => (v: GameView) => ({
  ...v,
  players: v.players.map((p) => (seats.includes(p.seat) ? { ...p, hp: 0, alive: false, role: p.role ?? "rebel" } : p)),
});

const killSteps = ({ killer, victim }: Seats, v: GameView): Step[] => [
  {
    entries: [use(killer, "strike", [victim]), damage(killer, victim, 0), { type: "dying", seat: victim, hp: 0 }],
    view: setHp([victim], 0),
    after: 900,
  },
  { entries: [death(v, victim, killer)], view: dies([victim]) },
];

interface Effect {
  label: string;
  uses: Role[];
  steps: (s: Seats, v: GameView) => Step[];
  /** Earlier events already in the log when it starts (counted, not replayed). */
  prelude?: (s: Seats, v: GameView, kills: number) => LogEntry[];
  /** Offers a "kills so far" choice. */
  streak?: boolean;
}

/** Each effect as the log entries a real game would send, in steps (`after`: ms to the next). */
const EFFECTS: Record<string, Effect> = {
  kill: { label: "Killing blow", uses: ["killer", "victim"], steps: killSteps },
  streak: {
    label: "Kill streak",
    uses: ["killer", "victim"],
    streak: true,
    // the killer's earlier kills this game, so this one makes the chosen streak
    prelude: ({ killer, victim }, v, kills) => {
      const others = v.players.map((p) => p.seat).filter((s) => s !== killer && s !== victim);
      return Array.from({ length: kills - 1 }, (_, i) => death(v, others[i % others.length], killer));
    },
    steps: killSteps,
  },
  double: {
    label: "Two fall at once (they queue)",
    uses: ["killer", "victim", "second"],
    steps: ({ killer, victim, second }, v) => [
      {
        entries: [use(killer, "arrows", [victim, second]), damage(killer, victim, 0), damage(killer, second, 0)],
        view: setHp([victim, second], 0),
        after: 900,
      },
      { entries: [death(v, victim, killer), death(v, second, killer)], view: dies([victim, second]) },
    ],
  },
  fate: {
    label: "Death with no killer (Lightning)",
    uses: ["victim"],
    steps: ({ victim }, v) => [
      { entries: [damage(null, victim, 0, "thunder")], view: setHp([victim], 0), after: 700 },
      { entries: [death(v, victim, null)], view: dies([victim]) },
    ],
  },
  strike: {
    label: "Strike and damage",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }, v) => {
      const hp = Math.max(1, v.players[victim].hp - 1);
      return [{ entries: [use(killer, "strike", [victim]), damage(killer, victim, hp)], view: setHp([victim], hp) }];
    },
  },
  heal: {
    label: "Peach (healing)",
    uses: ["victim"],
    steps: ({ victim }, v) => {
      const hp = v.players[victim].hp + 1;
      return [{ entries: [use(victim, "peach", []), { type: "recover", seat: victim, amount: 1, hp }], view: setHp([victim], hp) }];
    },
  },
  skill: {
    label: "Skill goes off (their hero's first skill)",
    uses: ["victim"],
    steps: ({ victim }, v) => [{ entries: [{ type: "skill", seat: victim, skill: v.players[victim].skills[0]?.id ?? "dashing" }] }],
  },
  skillCard: {
    label: "Skill makes a card, then gear helps (two seals)",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }, v) => [
      {
        entries: [
          {
            type: "use", seat: killer, card: { id: nextCardId++, name: "strike", suit: "diamond", rank: 9, virtual: true }, targets: [victim],
            via: v.players[killer].skills[0]?.id ?? "warrior_saint",
            subcards: [{ id: nextCardId++, name: "peach", suit: "diamond", rank: 9 }], // (the real card spent on it)
          },
          { type: "respond", seat: victim, card: { id: nextCardId++, name: "dodge", suit: "heart", rank: 4 }, via: "eight_trigrams" },
          { type: "skill", seat: victim, skill: v.players[victim].skills[0]?.id ?? "dashing" },
        ],
      },
    ],
  },
  judge: {
    label: "Judgment hits (Indulgence): green",
    uses: ["victim"],
    steps: ({ victim }) => [{ entries: [judged(victim, "indulgence", "spade", 9, true)] }],
  },
  judgeMiss: {
    label: "Judgment misses (Lightning): red",
    uses: ["victim"],
    steps: ({ victim }) => [{ entries: [judged(victim, "lightning", "heart", 12, false)] }],
  },
  reveal: {
    label: "Cards shown to everyone (a hand, What's up Beijing!)",
    uses: ["victim"],
    steps: ({ victim }) => [
      {
        entries: [
          {
            type: "show_hand",
            seat: victim,
            reason: "whats_up_beijing",
            cards: [
              { id: nextCardId++, name: "strike", suit: "spade", rank: 7 },
              { id: nextCardId++, name: "peach", suit: "heart", rank: 12 },
              { id: nextCardId++, name: "dodge", suit: "diamond", rank: 2 },
            ],
          },
        ],
      },
    ],
  },
  judgeKill: {
    label: "Judgment: Lightning hits and kills (they queue)",
    uses: ["victim"],
    steps: ({ victim }, v) => [
      {
        entries: [judged(victim, "lightning", "spade", 5, true), { ...damage(null, victim, 0, "thunder"), amount: 3 }],
        view: setHp([victim], 0),
        after: 600,
      },
      { entries: [death(v, victim, null)], view: dies([victim]) },
    ],
  },
  transfer: {
    label: "Cards change hands (a Snatch you see, then a hidden give)",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) => [
      {
        entries: [
          use(killer, "snatch", [victim]),
          { type: "take", seat: killer, target: victim, zone: "hand", card: { id: nextCardId++, name: "peach", suit: "heart", rank: 3 } },
        ],
        after: 1000,
      },
      { entries: [{ type: "give", seat: killer, target: victim, reason: "open_hand" }] }, // and back, unseen
    ],
  },
  draw: {
    label: "Drawing: yours face up, theirs face down",
    uses: ["victim"],
    steps: ({ victim, you }) => [
      {
        entries: [
          {
            type: "draw", seat: you, count: 2, reason: "draw",
            cards: [
              { id: nextCardId++, name: "peach", suit: "heart", rank: 7 },
              { id: nextCardId++, name: "duel", suit: "spade", rank: 1 },
            ],
          },
        ],
        after: 1100,
      },
      { entries: [{ type: "draw", seat: victim, count: 2, reason: "draw" }] },
    ],
  },
  reshuffle: {
    label: "Deck runs out: discards shuffled into a new deck, then dealt",
    uses: ["victim"],
    steps: ({ victim }) => [
      {
        entries: [
          { type: "reshuffle", draw_pile: 92 },
          { type: "draw", seat: victim, count: 2, reason: "draw" },
        ],
      },
    ],
  },
  launch: {
    label: "SpaceX: a rocket lifts off from the seat",
    uses: ["victim"],
    steps: ({ victim }) => [
      {
        entries: [
          { type: "skill", seat: victim, skill: "spacex" },
          {
            type: "discard", seat: victim, reason: "spacex",
            cards: [
              { id: nextCardId++, name: "plus_horse", suit: "spade", rank: 5 },
              { id: nextCardId++, name: "eight_trigrams", suit: "club", rank: 2 },
            ],
          },
        ],
      },
    ],
  },
  missile: {
    label: "Launched (SpaceX): a Strike that hits fires a missile",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }, v) => {
      const hp = Math.max(1, v.players[victim].hp - 1);
      const strike = use(killer, "strike", [victim]);
      return [
        {
          entries: [
            { type: "token", seat: killer, token: "launch", count: 1, delta: 1 },
            strike,
            { ...damage(killer, victim, hp), card: strike.card }, // (it hit: only hits fire)
          ],
          view: (w) => ({
            ...setHp([victim], hp)(w),
            players: setHp([victim], hp)(w).players.map((p) => (p.seat === killer ? { ...p, tokens: { ...p.tokens, launch: 1 } } : p)),
          }),
        },
      ];
    },
  },
  aura: {
    label: "Aura Farmer: a quick aura as the Chairman earns a token",
    uses: ["victim"],
    steps: ({ victim }) => [
      {
        entries: [
          { type: "skill", seat: victim, skill: "aura_farmer" },
          { type: "token", seat: victim, token: "aura", count: 2, delta: 1 },
        ],
        view: (v) => ({
          ...v,
          players: v.players.map((p) => (p.seat === victim ? { ...p, tokens: { ...p.tokens, aura: 2 } } : p)),
        }),
      },
    ],
  },
  auraBig: {
    label: "Do Nothing, Win: the full aura as the Chairman spends one",
    uses: ["victim"],
    steps: ({ victim }) => [
      {
        entries: [
          { type: "skill", seat: victim, skill: "do_nothing_win", targets: [], cards: 0 },
          { type: "token", seat: victim, token: "aura", count: 1, delta: -1 },
        ],
        view: (v) => ({
          ...v,
          players: v.players.map((p) => (p.seat === victim ? { ...p, tokens: { ...p.tokens, aura: 1 } } : p)),
        }),
      },
    ],
  },
  hammer: {
    label: "Marks (Sharing): the hammer and sickle flashes on his card",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) => [
      { entries: [{ type: "skill", seat: killer, skill: "sharing", targets: [victim, killer], cards: 0 }] },
    ],
  },
  babyOil: {
    label: "Baby Oil: a bottle thrown at the target splashes on their card",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) => [
      {
        entries: [
          { type: "skill", seat: killer, skill: "baby_oil", targets: [victim], cards: 1 },
          { type: "discard", seat: killer, reason: "baby_oil", cards: [{ id: nextCardId++, name: "dodge", suit: "diamond", rank: 2 }] },
          { type: "token", seat: victim, token: "slippery", count: 1, delta: 1 },
        ],
        view: (v) => ({
          ...v,
          players: v.players.map((p) => (p.seat === victim ? { ...p, tokens: { ...p.tokens, slippery: 1 } } : p)),
        }),
      },
    ],
  },
  goldenOil: {
    label: "Golden Baby Oil: Diddy oils himself in gold (his Strikes deal 1 extra damage this turn)",
    uses: ["killer"],
    steps: ({ killer }) => [
      {
        entries: [
          { type: "skill", seat: killer, skill: "baby_oil", targets: [killer], cards: 1 },
          { type: "discard", seat: killer, reason: "baby_oil", cards: [{ id: nextCardId++, name: "dodge", suit: "spade", rank: 2 }] },
          { type: "token", seat: killer, token: "golden_oil", count: 1, delta: 1 },
        ],
        view: (v) => ({
          ...v,
          players: v.players.map((p) => (p.seat === killer ? { ...p, tokens: { ...p.tokens, golden_oil: 1 } } : p)),
        }),
      },
    ],
  },
  tariff: {
    label: "Total Sanctions: a giant stamp falls on the target",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) => [
      {
        entries: [
          { type: "skill", seat: killer, skill: "total_sanctions", targets: [victim] },
          { type: "token", seat: victim, token: "sanction_strike", count: 1, delta: 1 },
        ],
        view: (v) => ({
          ...v,
          players: v.players.map((p) => (p.seat === victim ? { ...p, tokens: { ...p.tokens, sanction_strike: 1 } } : p)),
        }),
      },
    ],
  },
  sleep: {
    label: "Biden's Sleepy Joe: he nods off (zzz) as his turn ends, and wakes when someone loses HP",
    uses: ["killer"],
    steps: ({ killer }) => [
      {
        entries: [{ type: "token", seat: killer, token: "asleep", count: 1, delta: 1 }],
        view: (v) => ({ ...v, players: v.players.map((p) => (p.seat === killer ? { ...p, tokens: { ...p.tokens, asleep: 1 } } : p)) }),
        after: 3200,
      },
      {
        entries: [{ type: "token", seat: killer, token: "asleep", count: 0, delta: -1 }],
        view: (v) => ({
          ...v,
          players: v.players.map((p) => {
            if (p.seat !== killer) return p;
            const { asleep: _gone, ...rest } = p.tokens ?? {};
            return { ...p, tokens: rest };
          }),
        }),
      },
    ],
  },
  dementia: {
    label: "Biden's Dementia: he throws away a card and uses whatever's on top of the deck (?)",
    uses: ["killer"],
    steps: ({ killer }) => [{ entries: [{ type: "skill", seat: killer, skill: "dementia" }] }],
  },
  nuke: {
    label: "Kim's Nuclear Threat, settled: both suits, the judgment card, who wins",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) => [
      {
        entries: [
          {
            type: "nuke_result",
            seat: killer,
            target: victim,
            suits: { [String(killer)]: "spade", [String(victim)]: "heart" },
            card: { id: nextCardId++, name: "strike", suit: "spade", rank: 7 },
            winner: killer,
          },
        ],
      },
    ],
  },
  nukeStandOff: {
    label: "Kim's Nuclear Threat, a stand-off: neither suit comes up",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) => [
      {
        entries: [
          {
            type: "nuke_result",
            seat: killer,
            target: victim,
            suits: { [String(killer)]: "spade", [String(victim)]: "heart" },
            card: { id: nextCardId++, name: "peach", suit: "diamond", rank: 3 },
            winner: null,
          },
        ],
      },
    ],
  },
  whale: {
    label: "Mr. Liang's DeepSeek: a whale breaches and dives into the draw pile",
    uses: ["killer"],
    steps: ({ killer }) => [{ entries: [{ type: "skill", seat: killer, skill: "deepseek" }] }],
  },
  safety: {
    label: "Dario's Safety: the little pixel buddy hops over and puts the target's card behind bars",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) => [{ entries: [{ type: "skill", seat: killer, skill: "safety", targets: [victim] }] }],
  },
  tokenReset: {
    label: "Dario's Token Reset: the pixel buddy smiles as tokens rain on it",
    uses: ["killer"],
    steps: ({ killer }) => [{ entries: [{ type: "skill", seat: killer, skill: "token_reset" }] }],
  },
  jacket: {
    label: "Jensen Huang's Leather Jacket: a black leather jacket goes on his card",
    uses: ["killer"],
    steps: ({ killer }) => [{ entries: [{ type: "skill", seat: killer, skill: "leather_jacket" }] }],
  },
  honeypot: {
    label: "Jensen Huang's Honeypot: a spy appears and takes three of his GPUs",
    uses: ["killer"],
    steps: ({ killer }) => [{ entries: [{ type: "skill", seat: killer, skill: "honeypot" }] }],
  },
  supplyChain: {
    label: "Jensen Huang's Supply Chain: the judgment is black, a GPU flies into the deck",
    uses: ["killer"],
    steps: ({ killer }) => [
      { entries: [{ type: "skill", seat: killer, skill: "supply_chain" }, judged(killer, "supply_chain", "club", 7, true)] },
    ],
  },
  distill: {
    label: "Mr. Liang's Distillation: the whale dives into their card and brings the trick back",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) => [
      { entries: [{ type: "skill", seat: killer, skill: "distillation", of: victim, trick: "duel" }] },
    ],
  },
  probSpin: {
    label: "Sam Altman's Probabilistic Model: his picture spins on the draw pile",
    uses: ["killer"],
    steps: ({ killer }) => [{ entries: [{ type: "skill", seat: killer, skill: "probabilistic_model" }] }],
  },
  ramToken: {
    label: "Sam Altman's RAM Overflow: RAM sticks on his card, one per extra card he may keep",
    uses: ["killer"],
    steps: ({ killer }) =>
      [1, 2, 3].map((n) => ({
        entries: [
          { type: "skill", seat: killer, skill: "ram_overflow" },
          { type: "token", seat: killer, token: "ram", count: n, delta: 1 },
        ],
        view: (v: GameView) => ({
          ...v,
          players: v.players.map((p) => (p.seat === killer ? { ...p, tokens: { ...p.tokens, ram: n } } : p)),
        }),
        after: 900,
      })),
  },
  famine: {
    label: "Mao's Great Famine: drought cracks the board, each target's card parches",
    uses: ["killer", "victim"],
    steps: ({ killer }, v) => [
      {
        entries: [
          { type: "skill", seat: killer, skill: "great_famine", targets: [], cards: 0 },
          { type: "famine", seat: killer, targets: v.players.map((p) => p.seat).filter((s) => s !== killer), cards: [] },
        ],
      },
    ],
  },
  seats: {
    label: "Long March: the seating plan, the marcher changing places with the player before them",
    uses: ["killer"],
    steps: ({ killer }, v) => {
      const n = v.players.length;
      const order = v.players.map((p) => p.seat);
      // the Jinsha River: 2 places at once (two swaps, one seating plan)
      const a = (killer - 1 + n) % n;
      const b = (killer - 2 + n) % n;
      const once = [...order];
      [once[killer], once[a]] = [once[a], once[killer]];
      const twice = [...once];
      [twice[a], twice[b]] = [twice[b], twice[a]];
      return [
        {
          entries: [
            { type: "swap_places", seat: killer, target: a, order: once },
            { type: "swap_places", seat: killer, target: b, order: twice },
          ],
          view: (w) => ({ ...w, order: twice }),
        },
      ];
    },
  },
  longMarch: {
    label: "Mao's Long March: the map, marched a fifth further (5,000 li)",
    uses: ["killer"],
    steps: ({ killer }) => [{ entries: [{ type: "milestone", seat: killer, skill: "long_march", n: 3 }] }],
  },
  reunion: {
    label: "Mao's Long March at 25,000 li: the Grand Reunion",
    uses: ["killer"],
    steps: ({ killer }) => [{ entries: [{ type: "milestone", seat: killer, skill: "long_march", n: 5 }] }],
  },
  emblems: {
    label: "New heroes' skill emblems, one after another",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) =>
      Object.keys(EMBLEMS).map((skill) => ({
        entries: [{ type: "skill", seat: killer, skill, targets: [victim] }],
        after: 1500,
      })),
  },
  island: {
    label: "Jeffery's The Island: the guest stays away (an island under their card)",
    uses: ["killer", "victim"],
    steps: ({ killer, victim }) => [
      { entries: [{ type: "skill", seat: killer, skill: "the_island", targets: [victim] }], after: 1400 },
      {
        entries: [{ type: "token", seat: victim, token: "island_away", count: 1, delta: 1 }],
        view: (v) => ({
          ...v,
          players: v.players.map((p) => (p.seat === victim ? { ...p, tokens: { ...p.tokens, island_away: 1 } } : p)),
        }),
      },
    ],
  },
  fakeDeath: {
    label: "Jeffery's Fake Death: a tombstone, then a ghostly card",
    uses: ["victim"],
    steps: ({ victim }) => [
      {
        entries: [
          { type: "skill", seat: victim, skill: "fake_death" },
          { type: "token", seat: victim, token: "playing_dead", count: 1, delta: 1 },
        ],
        view: (v) => ({
          ...v,
          players: v.players.map((p) => (p.seat === victim ? { ...p, tokens: { ...p.tokens, playing_dead: 1 } } : p)),
        }),
      },
    ],
  },
  turn: {
    label: "Your turn banner",
    uses: [],
    steps: ({ you }) => [{ entries: [{ type: "turn_start", seat: you, turn: 99 }] }],
  },
};

/*
 * The lab's categories: the game board (cards, damage, judgments, the deck: any game), skills
 * in general (any hero's), and each hero's own animations, picked by hero like the lobby.
 */
type Category = "board" | "skills" | "heroes";
const CATEGORIES: [Category, string][] = [
  ["board", "Game board"],
  ["skills", "Skills"],
  ["heroes", "Heroes"],
];
const SKILL_FX = new Set(["skill", "skillCard", "emblems"]);
/** Whose animation it is (it plays on that hero's card: the lab gives them the source seat). */
const HERO_FX: Record<string, string> = {
  launch: "yilong_ma",
  missile: "yilong_ma",
  aura: "chairman",
  auraBig: "chairman",
  hammer: "marks",
  babyOil: "diddy",
  goldenOil: "diddy",
  tariff: "donald",
  sleep: "biden",
  dementia: "biden",
  nuke: "kim",
  nukeStandOff: "kim",
  whale: "mr_liang",
  distill: "mr_liang",
  jacket: "jensen_huang",
  safety: "dario",
  tokenReset: "dario",
  honeypot: "jensen_huang",
  supplyChain: "jensen_huang",
  probSpin: "sam_altman",
  ramToken: "sam_altman",
  famine: "mao",
  seats: "mao",
  longMarch: "mao",
  reunion: "mao",
  island: "jeffery",
  fakeDeath: "jeffery",
};
/** Hero animations played on the "victim / target" seat (the hero is that one, not the source). */
const ON_TARGET = new Set(["launch", "aura", "auraBig", "fakeDeath"]);
const categoryOf = (id: string): Category => (id in HERO_FX ? "heroes" : SKILL_FX.has(id) ? "skills" : "board");
const LAB_HEROES = [...new Set(Object.values(HERO_FX))];

const ROLE_LABEL: Record<Role, string> = { killer: "Killer / source", victim: "Victim / target", second: "Second victim" };
/** Speeds relative to a real game: 1× plays exactly as players see it (TABLE_FX_SPEED). */
const SPEEDS = [1.25, 1, 0.75] as const;

/** A table at rest: a real six-player moment, nobody asked anything. */
function baseNet(): NetState {
  const fx = FIXTURES.find((f) => f.id === "play_strike") ?? FIXTURES[0];
  return { ...fixtureNet(fx), request: null, waiting: null };
}

export default function FxLab({ initial }: { initial: string }) {
  useLang();
  useContent();
  const [base] = useState(baseNet);
  const view = base.view!;
  const [net, setNet] = useState(base);
  const [run, setRun] = useState(0); // remounts the table: every replay starts from the same moment
  const [effect, setEffect] = useState(initial in EFFECTS ? initial : "kill");
  const [category, setCategory] = useState<Category>(() => categoryOf(initial in EFFECTS ? initial : "kill"));
  const [hero, setHero] = useState(() => HERO_FX[initial] ?? LAB_HEROES[0]);
  const [choosing, setChoosing] = useState(false);
  const inCategory = (c: Category, h = hero) =>
    Object.keys(EFFECTS).filter((id) => categoryOf(id) === c && (c !== "heroes" || HERO_FX[id] === h));
  const pickCategory = (c: Category) => {
    setCategory(c);
    setEffect(inCategory(c)[0]);
  };
  const pickHero = (h: string) => {
    setHero(h);
    setEffect(inCategory("heroes", h)[0]);
    setChoosing(false);
  };
  const [seats, setSeats] = useState<Seats>(() => {
    const others = view.players.filter((p) => p.alive && p.seat !== view.you).map((p) => p.seat);
    return { you: view.you, killer: others[0], victim: others[1], second: others[3] ?? others[2] };
  });
  const [speed, setSpeed] = useState<number>(1);
  const [kills, setKills] = useState(3);
  const [open, setOpen] = useState(true);
  const timers = useRef<number[]>([]);

  const fxSpeed = speed * TABLE_FX_SPEED; // (what the effects actually run at)
  useEffect(() => setFxSpeed(fxSpeed), [fxSpeed]);
  useEffect(() => () => setFxSpeed(1), []);

  const replay = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const prelude = EFFECTS[effect].prelude?.(seats, view, kills) ?? [];
    // a hero's own animation plays on that hero: the seat it's about becomes them
    const own = HERO_FX[effect];
    const heroSeat = ON_TARGET.has(effect) ? seats.victim : seats.killer;
    const start = own
      ? {
          ...view,
          players: view.players.map((p) =>
            p.seat === heroSeat ? { ...p, hero: own, kingdom: heroInfo(own)?.kingdom ?? p.kingdom, portrait: null } : p,
          ),
        }
      : view;
    setNet({ ...base, view: start, log: [...base.log, ...prelude] });
    setRun((r) => r + 1);
    let at = 150; // the fresh table mounts and measures first
    for (const st of EFFECTS[effect].steps(seats, view)) {
      timers.current.push(
        window.setTimeout(() => setNet((n) => ({ ...n, log: [...n.log, ...st.entries], view: st.view ? st.view(n.view!) : n.view })), at),
      );
      at += (st.after ?? 0) / fxSpeed;
    }
  };
  const replayRef = useRef(replay);
  replayRef.current = replay;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "p" || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as Element).closest("input, select, textarea")) return;
      e.preventDefault();
      replayRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const seatName = (seat: number) => {
    const hero = heroInfo(view.players[seat].hero)?.name ?? view.players[seat].hero;
    return `${seat === view.you ? "You" : `Seat ${seat}`} · ${hero}`;
  };

  return (
    <>
      <Table key={run} net={net} />
      <section className={`${s.panel} fx-lab`} aria-label="Animation lab">
        <div className={s.head}>
          <b className={s.title}>Animation lab</b>
          <a className={s.link} href="?gallery">Gallery</a>
          <button type="button" className={s.toggle} onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? "Hide" : "Show"}
          </button>
        </div>
        {open && (
          <div className={s.body}>
            <div className={s.field}>
              <span>Category</span>
              <div className={s.speeds} role="group" aria-label="Category">
                {CATEGORIES.map(([c, label]) => (
                  <button key={c} type="button" aria-pressed={category === c} onClick={() => pickCategory(c)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {category === "heroes" && (
              <div className={s.field}>
                <span>Hero</span>
                <button type="button" className={`${s.heroPick} fx-hero-pick`} onClick={() => setChoosing(true)}>
                  {heroInfo(hero)?.name ?? hero} <small>change…</small>
                </button>
              </div>
            )}
            <label className={s.field}>
              <span>Effect</span>
              <select value={effect} onChange={(e) => setEffect(e.target.value)} aria-label="Effect">
                {inCategory(category).map((id) => (
                  <option key={id} value={id}>
                    {EFFECTS[id].label}
                  </option>
                ))}
              </select>
            </label>
            {EFFECTS[effect].uses.map((role) => (
              <label key={role} className={s.field}>
                <span>{ROLE_LABEL[role]}</span>
                <select
                  value={seats[role]}
                  onChange={(e) => setSeats({ ...seats, [role]: Number(e.target.value) })}
                  aria-label={ROLE_LABEL[role]}
                >
                  {view.players.map((p) => (
                    <option key={p.seat} value={p.seat}>
                      {seatName(p.seat)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {EFFECTS[effect].streak && (
              <label className={s.field}>
                <span>Kills</span>
                <select value={kills} onChange={(e) => setKills(Number(e.target.value))} aria-label="Kills">
                  {[2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className={s.field}>
              <span>Speed</span>
              <div className={s.speeds} role="group" aria-label="Speed">
                {SPEEDS.map((sp) => (
                  <button key={sp} type="button" aria-pressed={speed === sp} onClick={() => setSpeed(sp)}>
                    {sp === 1 ? "1× (game)" : `${sp}×`}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" className={s.play} onClick={replay}>
              Play <kbd>P</kbd>
            </button>
          </div>
        )}
      </section>
      {/* the same hero cards as the lobby: only heroes with animations of their own */}
      <HeroChooser
        open={choosing}
        title="Animations of…"
        current={hero}
        ids={LAB_HEROES}
        onPick={pickHero}
        onClose={() => setChoosing(false)}
      />
    </>
  );
}
