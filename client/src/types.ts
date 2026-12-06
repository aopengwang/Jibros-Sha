// Mirrors server/engine/view.py, server/engine/requests.py and server/net/room.py.

export type Suit = "spade" | "heart" | "club" | "diamond" | "none";

export interface Card {
  id: number;
  name: string;
  suit: Suit;
  rank: number;
  virtual?: boolean;
  color?: "red" | "black" | "none";
  /** In a judgment area: the card's own name when it sits there *as* `name` (e.g. a Diamond as Indulgence). */
  real?: string;
  /** the skill that put it in as something else (Leather Jacket, Gigafactory) */
  via?: string;
  /** Damage nature of a Strike: "fire" / "thunder" (absent = ordinary). */
  nature?: string;
}

export interface SkillInfo {
  id: string;
  tags: string[];
  text: string;
  title?: string;
  zh?: string; // Chinese name, sent in both languages (seal characters)
}

export interface PlayerView {
  seat: number;
  hero: string;
  /** An alternate portrait the hero switched to (art: heroes/<hero>@<portrait>.png), or null. */
  portrait?: string | null;
  kingdom: string;
  gender: string;
  skills: SkillInfo[];
  spent: string[];
  skill_uses: Record<string, number>;
  distance: number | null;
  hp: number;
  max_hp: number;
  alive: boolean;
  /** Bound by an Iron Chain: fire/thunder damage to one chained player reaches all of them. */
  chained?: boolean;
  /** Public counters and markers: "aura" tokens, a "tariff", "slippery"... (name -> count). */
  tokens?: Record<string, number>;
  hand_count: number;
  equips: Card[];
  judge: Card[];
  role: string | null;
}

export interface GameView {
  you: number;
  turn: number;
  current: number;
  phase: string | null;
  draw_pile: number;
  discard_pile: number;
  /** The discard pile's cards, oldest first (older servers and fixtures: absent). */
  discard_cards?: Card[];
  processing: Card[];
  attack_range: number;
  /** Seats round the table in turn order (a skill can swap places); absent: seat order. */
  order?: number[];
  players: PlayerView[];
  hand: Card[];
  result: { side: string; winners: number[] } | null;
}

export interface Waiting {
  seat: number | null;
  kind: string;
}

export interface RoomMember {
  name: string;
  bot: boolean;
  level: string | null; // bot difficulty ("easy" | "medium"), null for humans
  connected: boolean;
}

export interface RoomInfo {
  code: string;
  status: "lobby" | "playing" | "finished";
  you: number | null;
  host: number | null;
  members: RoomMember[];
  min_players: number;
  max_players: number;
  bot_levels?: string[];
  /** This room's game options (seconds); the host changes them in the lobby. */
  options?: GameOptions;
  /** Allowed [min, max] per option, from the server. */
  option_limits?: Record<keyof GameOptions, [number, number]>;
  /** Heroes the host has left out of the draft (ids). */
  disabled_heroes?: string[];
  /** Playing with the Battle expansion's 52 cards. */
  battle?: boolean;
  /** Our own cards are shuffled in (those not in disabled_cards). */
  custom_cards?: boolean;
  /** Custom cards the host has left out of the deck (names). */
  disabled_cards?: string[];
  /** Test room: bots fill the table, no draft, and a Test panel changes heroes/cards/HP. */
  sandbox?: boolean;
  /** Test room: bots end their turns and never respond. */
  passive_bots?: boolean;
  /** Test room: a player is playing the bots' turns (their requests go to that player)... */
  control_bots?: boolean;
  /** ...and it's you. */
  you_control?: boolean;
  /** New players need a password to join. */
  locked?: boolean;
  /** The password itself: only ever sent to the host. */
  password?: string;
}

export interface GameOptions {
  play_timeout: number;
  response_timeout: number;
  hero_timeout: number;
  bot_delay: number;
}

// ---- requests (the `kind` field discriminates)

interface Base {
  seat: number;
  error: string | null;
}

export interface PlayOption {
  card_id: number;
  target_count: number;
  candidates: number[];
  min_targets: number | null;
  /** Targets this card would be wasted on: [seat, the armor that stops it outright]. */
  futile?: [number, string][];
}

export interface ConvertOption {
  skill: string;
  as_name: string;
  count: number;
  cards: number[];
  target_count: number;
  candidates: number[];
  min_targets: number | null;
}

export interface SkillOption {
  skill: string;
  min_cards: number;
  max_cards: number;
  cards: number[];
  min_targets: number;
  target_count: number;
  candidates: number[];
}

export interface PlayReq extends Base {
  kind: "play";
  options: PlayOption[];
  conversions: ConvertOption[];
  skills: SkillOption[];
  /** Set when a skill offers a play outside your play phase (Safety); null in your own. */
  reason?: string | null;
  about?: number | null;
  context?: Record<string, unknown>;
}

export interface RespondReq extends Base {
  kind: "respond";
  card_name: string;
  reason: string;
  about: number | null;
  options: number[];
  conversions: ConvertOption[];
  context: Record<string, unknown>;
}

export interface DiscardReq extends Base {
  kind: "discard";
  count: number;
  options: number[];
  reason: string;
  about?: number | null; // a skill may use it to pick cards for another use (False Letter: whom they go to)
  context?: Record<string, unknown>;
  /** just after ending the play phase (nothing happened since): may answer "back" to return to it */
  can_undo?: boolean;
}

export interface ChooseCardReq extends Base {
  kind: "choose_card";
  reason: string;
  about: number | null;
  options: number[];
  hidden_count: number;
  optional: boolean;
  /** Faces of cards only you are being shown (e.g. from the top of the deck). */
  shown?: Card[];
  context?: Record<string, unknown>;
}

export interface ArrangeReq extends Base {
  kind: "arrange";
  reason: string;
  /** Card ids, top of the deck first. */
  options: number[];
  cards: Card[];
  allow_bottom: boolean;
}

export interface ConfirmReq extends Base {
  kind: "confirm";
  reason: string;
  about: number | null;
  context: Record<string, unknown>;
}

export interface ChoosePlayerReq extends Base {
  kind: "choose_player";
  reason: string;
  about: number | null;
  options: number[];
  /** May choose nobody (answer null). */
  optional?: boolean;
}

export interface ChooseOptionReq extends Base {
  kind: "choose_option";
  reason: string;
  about: number | null;
  choices: string[];
}

export interface ChooseHeroReq extends Base {
  kind: "choose_hero";
  options: string[];
}

export type GameRequest =
  | PlayReq
  | RespondReq
  | DiscardReq
  | ChooseCardReq
  | ConfirmReq
  | ChoosePlayerReq
  | ChooseOptionReq
  | ChooseHeroReq
  | ArrangeReq;

export interface ActiveRequest {
  id: number;
  req: GameRequest;
  deadline: number; // Date.now() ms
  total: number; // ms
  /** Test room: you're answering for this bot; what it sees (its hand) to choose from. */
  asView?: GameView;
}

export type LogEntry = { type: string } & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// ---- content (/api/content)

export interface CardInfo {
  title: string;
  type: "basic" | "trick" | "equipment";
  text: string;
  slot?: string;
  range?: number;
  zh?: string; // Chinese name, sent in both languages (seal / brush characters)
  recast?: boolean; // with no targets, it's recast (discard it, draw 1)
  custom?: boolean; // one of our own cards (off unless a room / run turns it on)
}

/** One of our own cards a room can shuffle in, and the suit and rank of each copy. */
export interface CustomCardInfo {
  name: string;
  copies: { suit: Suit; rank: number }[];
}

export interface HeroInfo {
  id: string;
  name: string;
  zh?: string;
  kingdom: string;
  max_hp: number;
  gender: string;
  /** One of our table's own heroes: grouped apart in the lobby. */
  custom?: boolean;
  skills: SkillInfo[];
}

export interface Content {
  lang?: string;
  cards: Record<string, CardInfo>;
  heroes: HeroInfo[];
  skills: Record<string, SkillInfo>;
  /** Roles dealt for each player count ("5" -> ["lord", "loyalist", "rebel", "rebel", "spy"]). */
  roles?: Record<string, string[]>;
  /** Our own cards (the lobby's card picker). */
  custom_cards?: CustomCardInfo[];
}
