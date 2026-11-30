/**
 * Where opponents sit around the table. You are at the bottom (in the dock). Turn order
 * runs counter-clockwise from your point of view: the next player sits on your right,
 * the one before you on your left.
 */
export function opponentOrder(you: number, n: number): number[] {
  return Array.from({ length: n - 1 }, (_, i) => (you + 1 + i) % n);
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TableLayout {
  /** One box per opponent, in opponentOrder (index 0 = the player on your right). */
  seats: Box[];
  /** The battlefield: draw/discard piles and the latest plays. */
  center: Box;
  /** Size of every opponent's seat: a 5:7 hero card plus its info rows (never grows). */
  plaqueWidth: number;
  plaqueHeight: number;
}

/**
 * Height of the rows under a hero card (HP + hand count, then the equipment slots).
 * Fixed, so a seat's height is just card + this. Must match Plaque.module.css (.info).
 */
export const PLAQUE_INFO_H = 52;

/**
 * Width of the rail beside a hero card: the kingdom circle over the HP beads, hanging down
 * the card's right edge. A seat is card + rail wide. Must match Plaque.module.css (.rail).
 */
export const PLAQUE_RAIL_W = 22;

/** Fixed sizes the layout is built from. */
export const LAYOUT = {
  pad: 8, // table edge to seats
  gap: 10, // between a seat and the battlefield
  plaqueMinW: 86 + PLAQUE_RAIL_W, // narrower than this and the seats stack instead
  plaqueMaxW: 144 + PLAQUE_RAIL_W,
  centerH: 126,
  centerMaxW: 600,
  centerMinW: 300,
} as const;

/** A seat's height for its width: the 5:7 hero card (beside its rail) plus the info rows. */
export const plaqueHeightFor = (w: number): number => Math.ceil(((w - PLAQUE_RAIL_W) * 7) / 5) + PLAQUE_INFO_H;

export interface SizeTier {
  name: "compact" | "roomy" | "large";
  /** hand card size */
  handW: number;
  handH: number;
  /** dock height: your seat (5:7 card + info rows) + padding; the fanned hand fits beside it.
   *  (The prompt floats over the table: PROMPT_RESERVE.) */
  dockH: number;
  /** battlefield height and the size of the cards played on it */
  centerH: number;
  playSize: "sm" | "md";
  playW: number;
}

/** Card height for a width: every card is a playing card, 5:7 (see Card.module.css). */
export const cardHeight = (w: number): number => Math.ceil((w * 7) / 5);

/** Dock height for your seat's width: its card + info rows + the dock's padding. */
const dockFor = (selfW: number) => cardHeight(selfW) + PLAQUE_INFO_H + 20;

/**
 * Hand card width that fills the dock's height: the dock's padding (20) and the room above
 * the cards for a picked card's lift (20) aside, with a few px to spare at the bottom.
 */
export const handCardFor = (dockH: number): number => Math.floor(((dockH - 20 - 20 - 4) * 5) / 7);

function tier(name: SizeTier["name"], selfW: number, rest: Pick<SizeTier, "centerH" | "playSize" | "playW">): SizeTier {
  const dockH = dockFor(selfW);
  const handW = handCardFor(dockH);
  return { name, handW, handH: cardHeight(handW), dockH, ...rest };
}

const TIERS: SizeTier[] = [
  tier("compact", 112, { centerH: 126, playSize: "sm", playW: 64 }),
  tier("roomy", 128, { centerH: 160, playSize: "md", playW: 88 }),
  tier("large", 140, { centerH: 160, playSize: "md", playW: 88 }),
];

/** Phones: the compact tier, with hand cards that fit a narrow screen. */
const PHONE: SizeTier = { ...TIERS[0], handW: 88, handH: cardHeight(88) };

/** Room kept clear under the battlefield for the floating prompt (ActionBar's pill). */
export const PROMPT_RESERVE = 76;

/**
 * Card sizes for a window. Picked from the window size alone (never from what's on the
 * table), so they only change when you resize the window, not while you play. Phones
 * (<= 760 wide) keep the compact size, with hand cards sized for a narrow screen rather
 * than to fill the dock's height (their page scrolls instead).
 */
export function sizeTier(windowW: number, windowH: number): SizeTier {
  if (windowW <= 760) return PHONE;
  if (windowH < 820) return TIERS[0];
  return windowH < 1000 ? TIERS[1] : TIERS[2];
}

/**
 * Lay the table out in pixels for an arena of `w` x `h`. Pure and size-only: what's on
 * the plaques never moves anything. Seats spread in one row (none overlap), the middle
 * ones level at the top and the outer ones curving down the sides like a table edge;
 * the battlefield sits under the middle seats, as wide as the curved seats allow, and
 * `reserve` px above the bottom edge (the floating prompt's lane).
 */
export function tableLayout(
  count: number,
  w: number,
  h: number,
  centerH: number = LAYOUT.centerH,
  reserve = 0,
): TableLayout | null {
  const L = LAYOUT;
  // Seat width: as wide as fits across the table, and short enough that a seat (5:7 card
  // + info rows) still leaves room for the battlefield underneath.
  const byWidth = (w - L.pad * (count + 1)) / Math.max(count, 1);
  const byHeight = ((h - reserve - L.pad - L.gap - centerH - PLAQUE_INFO_H) * 5) / 7 + PLAQUE_RAIL_W;
  const pw = Math.floor(Math.min(L.plaqueMaxW, byWidth, byHeight));
  // Too narrow or short for one row of seats over the battlefield: the caller stacks them.
  if (pw < L.plaqueMinW) return null;
  const plaqueHeight = plaqueHeightFor(pw);

  // How far the outermost seats may drop: down to the bottom of the table.
  const drop = Math.max(0, Math.min(h - plaqueHeight - 2 * L.pad, 260));
  const seats: Box[] = [];
  for (let i = 0; i < count; i++) {
    // u: 1 (far right) .. -1 (far left); a lone opponent sits in the middle, two sit apart.
    const u = count === 1 ? 0 : count === 2 ? (i === 0 ? 0.6 : -0.6) : 1 - (2 * i) / (count - 1);
    const x = w / 2 + u * (w / 2 - L.pad - pw / 2);
    const bend = Math.max(0, (Math.abs(u) - 0.5) / 0.5); // the inner half stays level
    seats.push({ left: Math.round(x - pw / 2), top: Math.round(L.pad + drop * bend * bend), width: pw, height: plaqueHeight });
  }

  // Battlefield: centred in the space under the level seats, as wide as the seats that
  // curve down beside it allow; if that's too narrow, tucked up right under the top row.
  const highest = L.pad + plaqueHeight + L.gap;
  const widthAt = (top: number) => {
    let half = L.centerMaxW / 2;
    for (const s of seats) {
      const overlapsV = s.top + s.height + L.gap > top && s.top < top + centerH + L.gap;
      if (!overlapsV) continue;
      const dist = s.left + s.width / 2 < w / 2 ? w / 2 - (s.left + s.width) : s.left - w / 2;
      half = Math.min(half, dist - L.gap);
    }
    return Math.floor(half * 2);
  };
  let top = Math.max(highest, Math.round((highest + h - reserve - L.pad - centerH) / 2));
  if (widthAt(top) < L.centerMinW) top = highest;
  const cw = Math.max(L.centerMinW, widthAt(top));
  return { seats, center: { left: Math.round(w / 2 - cw / 2), top, width: cw, height: centerH }, plaqueWidth: pw, plaqueHeight };
}

/** True if two boxes overlap (touching edges don't count). For tests. */
export function overlaps(a: Box, b: Box): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}

/**
 * How much of each card the next one covers: a few cards lie almost side by side, a big hand
 * crowds together (from 4% for two cards up to 45%).
 */
export const handOverlap = (n: number): number => Math.min(0.45, Math.max(0.04, 0.04 + (n - 2) * 0.04));

/** The least of a card that ever shows: its corner seal (rank and suit). */
export const HAND_MIN_STEP = 26;
/** At rest the hand squeezes to this before it overflows (pointing at a card opens it up). */
const HAND_REST_STEP = 40;

/**
 * The hand as a straight stack (sorted by type, Table.tsx): cards overlap more the more you
 * hold (handOverlap) and squeeze to fit the room. Pointing at a card (`focus`) thins the
 * stack there: the next card moves aside so the one you point at shows in full, and when
 * there's no room for that, every other gap gives a little (down to a corner seal each) so
 * the row keeps its width. Returns each card's left edge and the row's width (px).
 */
export function handRow(n: number, width: number, cardW = 88, focus: number | null = null): { lefts: number[]; width: number } {
  if (n <= 0) return { lefts: [], width: 0 };
  // the hand's width less its side padding (not measured yet: as much as it likes, so the
  // cards don't start squeezed and then slide apart)
  const room = width > 0 ? Math.max(cardW, width - 16) : Infinity;
  const natural = Math.round(cardW * (1 - handOverlap(n)));
  const fit = n > 1 ? (room - cardW) / (n - 1) : natural;
  const base = Math.floor(Math.max(HAND_REST_STEP, Math.min(natural, fit)));
  const gaps = Array.from({ length: n - 1 }, () => base);

  // Thin the stack where you point: the card after it moves aside to show it whole.
  if (focus != null && focus >= 0 && focus < n - 1 && gaps[focus] < cardW + 4) {
    gaps[focus] = cardW + 4;
    let over = gaps.reduce((a, b) => a + b, 0) + cardW - Math.max(room, (n - 1) * base + cardW);
    // ...taken evenly from the other gaps, none below a corner seal
    let others = gaps.map((_, i) => i).filter((i) => i !== focus && gaps[i] > HAND_MIN_STEP);
    while (over > 0.5 && others.length) {
      const each = over / others.length;
      for (const i of others) {
        const take = Math.min(each, gaps[i] - HAND_MIN_STEP);
        gaps[i] -= take;
        over -= take;
      }
      others = others.filter((i) => gaps[i] > HAND_MIN_STEP + 0.01);
    }
  }

  const lefts = [0];
  for (let i = 1; i < n; i++) lefts.push(lefts[i - 1] + gaps[i - 1]);
  return { lefts: lefts.map(Math.round), width: Math.round(lefts[n - 1] + cardW) };
}
