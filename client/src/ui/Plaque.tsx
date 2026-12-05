import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { cardInfo, cardTitle, heroInfo, kingdomName, roleName, sealChar, skillText, skillTitle, useContent } from "../content";
import { getLang, t, tMaybe } from "../i18n";
import type { Card as CardData, PlayerView } from "../types";
import { Beads, Portrait, RoleSeal } from "./Bits";
import { CardTip } from "./Card";
import { CardGlyph } from "./CardGlyph";
import { Tip, TipBody } from "./Tip";
import s from "./Plaque.module.css";

interface Props {
  player: PlayerView;
  name: string;
  variant?: "seat" | "self";
  isYou?: boolean;
  isCurrent?: boolean;
  isWaitedOn?: boolean;
  offline?: boolean;
  clickable?: boolean;
  selected?: boolean;
  onClick?: () => void;
  /** Your attack range (shown on your own plaque). */
  range?: number;
  /** Your own equipment as pickable cards (your seat only). */
  equipPick?: EquipPick;
}

/** True for a moment after HP drops (drives the shake). */
function useHit(hp: number): boolean {
  const last = useRef(hp);
  const [hit, setHit] = useState(false);
  useEffect(() => {
    const dropped = hp < last.current;
    last.current = hp;
    if (!dropped) return;
    setHit(true);
    const id = setTimeout(() => setHit(false), 450);
    return () => clearTimeout(id);
  }, [hp]);
  return hit;
}

const SLOT_ORDER = ["weapon", "armor", "plus_horse", "minus_horse"] as const;

const SLOT_ICON: Record<(typeof SLOT_ORDER)[number], ReactElement> = {
  weapon: <path d="M3 13 11 5M10 3l3 3M5 9l2 2M2 14l2-2" />,
  armor: <path d="M8 2 13 4v4c0 3-2 5-5 6-3-1-5-3-5-6V4Z" />,
  plus_horse: <path d="M4 8h8M8 4v8" />,
  minus_horse: <path d="M4 8h8" />,
};

/** Lets you pick your own equipment as a card (when a skill can spend it). */
export interface EquipPick {
  clickable: (cardId: number) => boolean;
  selected: (cardId: number) => boolean;
  onClick: (cardId: number) => void;
}

function EquipSlots({ equips, pick }: { equips: CardData[]; pick?: EquipPick }) {
  const bySlot = new Map(equips.map((c) => [cardInfo(c.name)?.slot ?? "", c]));
  return (
    <div className={s.slots}>
      {SLOT_ORDER.map((slot) => {
        const card = bySlot.get(slot);
        const icon = (
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {SLOT_ICON[slot]}
          </svg>
        );
        const slotName = tMaybe(`slot.${slot}`) ?? slot;
        if (!card) {
          return (
            <span key={slot} className={s.slot} role="img" aria-label={`${slotName}: ${t("slot.empty")}`}>
              {icon}
            </span>
          );
        }
        const range = cardInfo(card.name)?.range;
        // a card worn as other equipment (Leather Jacket) shows as that, and says what it really is
        const worn = card.real ? t("slot.wornAs", { card: cardTitle(card.real), via: card.via ? skillTitle(card.via) : "" }) : "";
        const label = `${slotName}: ${cardTitle(card.name)}${worn ? ` (${worn})` : ""}`;
        const tip = (
          <>
            <CardTip name={card.name} />
            {worn && <span className={s.wornNote}>{worn}</span>}
          </>
        );
        const inner = (
          <>
            {icon}
            {slot === "weapon" && range ? <span>{range}</span> : null}
          </>
        );
        if (pick?.clickable(card.id)) {
          const on = pick.selected(card.id);
          return (
            <Tip key={slot} content={tip}>
              <button
                type="button"
                data-card={card.name}
                data-real={card.real}
                className={`${s.slot} ${s.slotFull} ${worn ? s.slotWorn : ""} ${on ? s.slotPicked : s.slotPick} equip-pick`}
                aria-pressed={on}
                aria-label={label}
                onClick={() => pick.onClick(card.id)}
              >
                {inner}
              </button>
            </Tip>
          );
        }
        return (
          <Tip key={slot} content={tip}>
            <span
              className={`${s.slot} ${s.slotFull} ${worn ? s.slotWorn : ""} equip-slot`}
              data-card={card.name}
              data-real={card.real}
              role="img"
              aria-label={label}
            >
              {inner}
            </span>
          </Tip>
        );
      })}
    </div>
  );
}

/**
 * The column down the card's left edge: markers first (chained), then the delayed tricks
 * waiting in the judgment area (Indulgence, Supply Shortage...), stacked one under another.
 * From the top-left corner, or under the kingdom seal when the card wears one.
 */
function JudgeCards({ cards, lead, belowSeal }: { cards: CardData[]; lead?: ReactNode; belowSeal: boolean }) {
  if (!cards.length && !lead) return null;
  const zh = getLang() === "zh";
  return (
    <div className={`${s.judge} ${belowSeal ? s.judgeBelowSeal : ""} left-markers`}>
      {lead}
      {cards.map((c) => (
        <Tip key={c.id} content={<CardTip name={c.name} />}>
          <span className={`${s.judgeCard} judge-card`} role="img" aria-label={cardTitle(c.name)} lang={zh ? "zh-CN" : undefined}>
            {zh ? sealChar("card", c.name) : <CardGlyph name={c.name} type="trick" size={18} />}
          </span>
        </Tip>
      ))}
    </div>
  );
}

// One seal character per token (shown in both languages, like the other seals).
const TOKEN_CHAR: Record<string, string> = {
  aura: "气", beijing: "京", slippery: "滑", golden_oil: "金", launch: "射",
  sanction_strike: "裁", sanction_trick: "裁", sanction_equipment: "裁",
  island: "岛", island_away: "远", playing_dead: "诈",
  asleep: "睡", li: "里",
};
/** Tokens that stack: their count shows on the chip. */
const COUNTED = new Set(["aura", "li", "ram"]);

/** Tokens drawn as a little picture instead of a seal character. */
const TOKEN_ICON: Record<string, ReactNode> = {
  // Sam Altman's RAM Overflow: a RAM stick (green board, black chips, gold pins, the notch)
  ram: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M2 7h20v9h-9.2v-1.6h-1.6V16H2z" fill="#2f8a4a" stroke="#0e2a18" strokeWidth="1" strokeLinejoin="round" />
      <rect x="4" y="9" width="3.4" height="4" rx="0.5" fill="#15171a" />
      <rect x="8.6" y="9" width="3.4" height="4" rx="0.5" fill="#15171a" />
      <rect x="13.8" y="9" width="3.4" height="4" rx="0.5" fill="#15171a" />
      <path d="M3.6 16v2.4M5.6 16v2.4M7.6 16v2.4M9.6 16v2.4M14.4 16v2.4M16.4 16v2.4M18.4 16v2.4M20.4 16v2.4" stroke="#e8c45a" strokeWidth="1.2" />
    </svg>
  ),
};

/**
 * Two kinds of chips (the server keeps both in a player's `tokens`):
 * - tokens: a hero's own counters and states (Aura, Li, asleep, Golden Baby Oil...), in a
 *   column down the card's right edge, gold;
 * - markers: debuffs other players put on them (Slippery, Sanctioned, the Island), down the
 *   left edge with the chain and the delayed tricks, vermilion.
 */
const MARKERS = new Set(["slippery", "sanction_strike", "sanction_trick", "sanction_equipment", "island", "island_away"]);
export const isMarker = (k: string) => MARKERS.has(k);

function TokenChip({ k, n, marker }: { k: string; n: number; marker: boolean }) {
  const title = tMaybe(`token.${k}`) ?? k;
  const label = n > 1 ? `${title} ×${n}` : title;
  return (
    <Tip content={<TipBody title={label} text={tMaybe(`token.${k}Hint`) ?? ""} />}>
      <span
        className={`${s.token} ${marker ? s.marker : ""} token ${marker ? "marker" : ""}`}
        data-token={k}
        data-count={n}
        role="img"
        aria-label={label}
        lang="zh-CN"
      >
        {TOKEN_ICON[k] ?? TOKEN_CHAR[k] ?? title.slice(0, 1)}
        {COUNTED.has(k) && <span className={s.tokenCount}>{n}</span>}
      </span>
    </Tip>
  );
}

const present = (tokens?: Record<string, number>) => Object.entries(tokens ?? {}).filter(([, n]) => n > 0);

/** A hero's own tokens (Aura, Li...): seal chips down the right edge, rules on hover. */
function Tokens({ tokens }: { tokens?: Record<string, number> }) {
  const list = present(tokens).filter(([k]) => !isMarker(k));
  if (!list.length) return null;
  return (
    <span className={s.tokens}>
      {list.map(([k, n]) => (
        <TokenChip key={k} k={k} n={n} marker={false} />
      ))}
    </span>
  );
}

/** Markers others put on the player (Slippery, Sanctioned...): for the left column. */
function Markers({ tokens }: { tokens?: Record<string, number> }) {
  return (
    <>
      {present(tokens)
        .filter(([k]) => isMarker(k))
        .map(([k, n]) => (
          <TokenChip key={k} k={k} n={n} marker />
        ))}
    </>
  );
}

/**
 * What's up Beijing!: a little Great Wall along the bottom edge of the card while the
 * marker lasts. It builds left to right when it appears; its towers fly red flags.
 */
function BeijingWall() {
  return (
    <span className={`${s.wall} beijing-wall`} aria-hidden="true">
      <span className={s.wallHaze} />
      <span className={s.wallBody} />
      <span className={`${s.tower} ${s.towerL}`} />
      <span className={`${s.tower} ${s.towerR}`} />
    </span>
  );
}

/**
 * Away on the Island (Jeffery's The Island): a little beach along the card's bottom edge while
 * the player is away, like What's up Beijing!'s wall: sea lapping at a strip of sand, a palm
 * tree at each end (swaying), a straw beach hut and a parasol, a crab scuttling along.
 */
const PALM = (
  <svg viewBox="0 0 30 40" aria-hidden="true">
    <path d="M13 40 Q12 26 17 11" fill="none" stroke="#7a5230" strokeWidth="3" strokeLinecap="round" />
    <path d="M13.4 34 h2.4 M13 28 h2.6 M13.8 22 h2.6 M15 16 h2.4" stroke="#5a3a20" strokeWidth="0.9" />
    <g fill="#3f9a4a" stroke="#1f4a24" strokeWidth="0.8" strokeLinejoin="round">
      <path d="M17 11 Q8 3 1 9 Q9 7 17 13 Z" />
      <path d="M17 11 Q25 1 30 7 Q23 6 17 13 Z" />
      <path d="M17 11 Q10 13 6 22 Q12 15 17 13 Z" />
      <path d="M17 11 Q24 13 27 21 Q22 15 17 13 Z" />
      <path d="M17 11 Q15 2 19 0 Q18 6 18 12 Z" />
    </g>
    <circle cx="16" cy="13" r="1.6" fill="#6b4a22" />
    <circle cx="18.4" cy="13.4" r="1.6" fill="#7a5628" />
  </svg>
);
function IslandAway() {
  return (
    <span className={`${s.island} island-away`} aria-hidden="true">
      {/* the sea and the sand (stretched to the card's width) */}
      <svg className={s.beach} viewBox="0 0 100 24" preserveAspectRatio="none">
        <path className={s.sea} d="M0 6 Q6 3 12 6 T24 6 T36 6 T48 6 T60 6 T72 6 T84 6 T96 6 T108 6 V24 H0 Z" />
        <path className={s.foam} d="M0 9 Q6 7 12 9 T24 9 T36 9 T48 9 T60 9 T72 9 T84 9 T96 9 T108 9" />
        <path d="M0 24 V15 Q14 10 30 13 Q50 9 70 13 Q86 10 100 14 V24 Z" fill="#e8cf8a" stroke="#b8975a" strokeWidth="0.6" />
      </svg>
      <span className={`${s.palm} ${s.palmL}`}>{PALM}</span>
      <span className={`${s.palm} ${s.palmR}`}>{PALM}</span>
      {/* a straw beach hut */}
      <svg className={s.hut} viewBox="0 0 24 20" aria-hidden="true">
        <rect x="5" y="9" width="14" height="11" fill="#c9a06a" stroke="#6b4a22" strokeWidth="0.8" />
        <rect x="10" y="13" width="4" height="7" fill="#5a3a20" />
        <path d="M1 10 L12 1 L23 10 Z" fill="#e0c27a" stroke="#8a6a30" strokeWidth="0.8" strokeLinejoin="round" />
        <path d="M4 9 L12 2.5 M8 9.5 L13 3 M16 9.5 L12 3 M20 9 L13 2.5" stroke="#b08a40" strokeWidth="0.6" />
      </svg>
      {/* a beach parasol */}
      <svg className={s.parasol} viewBox="0 0 20 20" aria-hidden="true">
        <path d="M10 6 L10 20" stroke="#6b4a22" strokeWidth="1.2" />
        <path d="M1 8 Q10 -2 19 8 Z" fill="#e3624b" stroke="#8a2a1c" strokeWidth="0.7" />
        <path d="M7 8 Q10 0 13 8 Z" fill="#fff6e0" />
      </svg>
      {/* a crab, scuttling */}
      <svg className={s.crab} viewBox="0 0 14 8" aria-hidden="true">
        <ellipse cx="7" cy="5" rx="4" ry="2.4" fill="#d9483a" />
        <path d="M3 5 L0.5 3 M11 5 L13.5 3 M4 7 L2.5 8 M10 7 L11.5 8" stroke="#a8301f" strokeWidth="0.9" strokeLinecap="round" />
        <circle cx="5.6" cy="2.6" r="0.8" fill="#1a1a1a" />
        <circle cx="8.4" cy="2.6" r="0.8" fill="#1a1a1a" />
      </svg>
    </span>
  );
}

/** A kingdom as one seal character (both languages, like the other seals). */
const KINGDOM_CHAR: Record<string, string> = {
  wei: "魏", shu: "蜀", wu: "吴", qun: "群", red: "红", blue: "蓝", purple: "混",
};

/** The role a fallen player turned out to have, as the seal pressed onto their card. */
const ROLE_CHAR: Record<string, string> = { lord: "主", loyalist: "忠", rebel: "反", spy: "内" };

/**
 * A kingdom as a small rounded-square seal with its character (the name on hover). Seats
 * wear it below the card beside the hand count; the hero list and hero pick wear it top-left.
 */
function KingdomSeal({ kingdom, className }: { kingdom: string; className?: string }) {
  const name = kingdomName(kingdom);
  return (
    <Tip content={<span>{name}</span>}>
      <span className={`${s.kingdomDot} ${className ?? ""} kingdom-dot`} role="img" aria-label={name} lang="zh-CN">
        {/* SVG text centred on the seal's middle (em box, both ways), so the character
            sits the same in every seal wherever it lands on the pixel grid; the viewBox
            scales it with the seal */}
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <text x="10" y="9.5" textAnchor="middle" dominantBaseline="central">
            {KINGDOM_CHAR[kingdom] ?? name.slice(0, 1)}
          </text>
        </svg>
      </span>
    </Tip>
  );
}

/**
 * The rail down the right edge of a hero card: the HP beads hanging like a scroll's cord.
 */
function Rail({ hp, max, dying, large }: { hp: number; max: number; dying: boolean; large: boolean }) {
  return (
    <span className={`${s.rail} seat-rail`}>
      <Beads hp={hp} max={max} size={large ? "lg" : "md"} dying={dying} vertical />
    </span>
  );
}

/** Screen-reader name for a seat's card: the skills, since they're no longer printed. */
const skillsLabel = (p: PlayerView) => `${t("seat.skills")}: ${p.skills.map((sk) => skillTitle(sk.id)).join(", ")}`;

/** A hero's skills, full rules: shown when you hover or focus a hero card. */
export function SkillsTip({ skills, spent = [] }: { skills: PlayerView["skills"]; spent?: string[] }) {
  return (
    <span className={s.skillsTip}>
      {skills.map((sk) => {
        const tags = sk.tags.map((tag) => tMaybe(`tag.${tag}`) ?? tag);
        if (spent.includes(sk.id)) tags.push(t("seat.used"));
        return <TipBody key={sk.id} title={skillTitle(sk.id)} tags={tags} text={skillText(sk.id) ?? sk.text} />;
      })}
    </span>
  );
}

/**
 * The face of a hero card: art across the whole 5:7 card (your portrait, or the ink scene
 * with the hero's brush character), kingdom badge top-left, role seal top-right, and a
 * frosted name strip along the bottom. Used by seats and by hero pick.
 */
export function HeroFace({
  hero,
  portrait,
  kingdom,
  role,
  title,
  subtitle,
  badges,
  judge,
  markers,
  children,
  className,
  chip = true,
}: {
  /** markers at the top of the left column, above the judgment cards (chained) */
  markers?: ReactNode;
  hero: string;
  /** an alternate portrait a skill switched to (see Portrait) */
  portrait?: string | null;
  kingdom: string;
  /** the kingdom seal top-left (seats wear theirs on the rail instead) */
  chip?: boolean;
  role?: string | null;
  title: ReactNode;
  subtitle?: ReactNode;
  badges?: ReactNode;
  judge?: CardData[];
  children?: ReactNode;
  className?: string;
}) {
  return (
    <span className={`${s.face} ${s[kingdom] ?? ""} ${className ?? ""} hero-face`}>
      <Portrait hero={hero} variant={portrait} width="100%" height="100%" charSize="58cqw" />
      {kingdom && chip && <KingdomSeal kingdom={kingdom} className={s.cornerSeal} />}
      {role !== undefined && (
        <span className={s.role}>
          <RoleSeal role={role} abbr />
        </span>
      )}
      {(judge || markers) && <JudgeCards cards={judge ?? []} lead={markers} belowSeal={!!kingdom && chip} />}
      <span className={s.nameplate}>
        <span className={s.nameRow}>
          <span className={s.name}>{title}</span>
          {badges}
        </span>
        {subtitle && <span className={s.heroName}>{subtitle}</span>}
      </span>
      {children}
    </span>
  );
}

/**
 * A player's seat: the 5:7 hero card with a status tag on its bottom edge, the rail beside
 * it (HP beads), then kingdom seal, hand count, distance, and the four equipment slots.
 * Skills appear on hover (SkillsTip). The rail and the rows under the card have fixed
 * sizes (PLAQUE_RAIL_W, PLAQUE_INFO_H): nothing a player gains makes a seat grow, and
 * seats never shift.
 */
export function Plaque({ player: p, name, variant = "seat", isYou, isCurrent, isWaitedOn, offline, clickable, selected, onClick, range, equipPick }: Props) {
  useContent();
  const hero = heroInfo(p.hero);
  const hit = useHit(p.hp);
  const dying = p.alive && p.hp <= 0;
  const self = variant === "self";
  const cls = [
    s.plaque,
    s[p.kingdom] ?? "",
    self ? s.self : "",
    isCurrent ? s.current : "",
    isWaitedOn ? s.waited : "",
    clickable ? s.clickable : "",
    selected ? s.selected : "",
    dying ? s.dying : "",
    hit ? s.hit : "",
    p.alive ? "" : s.dead,
    // stable hooks for tests / layout
    "seat",
    clickable ? "clickable" : "",
    selected ? "selected" : "",
    isCurrent ? "current" : "",
    p.alive ? "" : "dead",
  ].join(" ");

  // things on the card's bottom edge while a marker lasts (the wall lifts the name strip; the
  // island sits in the strip's empty right-hand side)
  const beijing = p.alive && (p.tokens?.beijing ?? 0) > 0;
  const away = p.alive && (p.tokens?.island_away ?? 0) > 0;
  const wall =
    beijing || away ? (
      <>
        {beijing && <BeijingWall />}
        {away && <IslandAway />}
      </>
    ) : null;
  // Fake Death: playing dead, the card goes pale and ghostly until their next turn
  const ghost = p.alive && (p.tokens?.playing_dead ?? 0) > 0;
  // Sleepy Joe: asleep, the hero card lies face down (dark, the art barely showing)
  const asleep = p.alive && (p.tokens?.asleep ?? 0) > 0;
  // Golden Baby Oil: Diddy stays shiny (a gold glow, light sweeping over the card) while it lasts
  const golden = p.alive && (p.tokens?.golden_oil ?? 0) > 0;
  // what's happening to this seat, as a tag on the card's bottom edge (most urgent first)
  const status: { key: string; text: string } | null = !p.alive
    ? null
    : dying
      ? { key: "dying", text: t("seat.tag.dying") }
      : selected
        ? { key: "target", text: t("seat.tag.target") }
        : isCurrent
          ? { key: "turn", text: t(isYou ? "seat.tag.yourTurn" : "seat.tag.turn") }
          : isWaitedOn
            ? { key: "waiting", text: t("seat.tag.waiting") }
            : null;
  const zh = getLang() === "zh";
  const face = (
    <HeroFace
      hero={p.hero}
      portrait={p.portrait}
      kingdom={p.kingdom}
      chip={false}
      role={p.role}
      judge={p.judge}
      className={
        [beijing || away ? s.walled : "", ghost ? `${s.ghost} playing-dead` : "", asleep ? `${s.faceDown} face-down` : "", golden ? `${s.golden} golden` : ""]
          .join(" ")
          .trim() || undefined
      }
      title={name}
      subtitle={hero ? hero.name : t("seat.choosing")}
      badges={
        <>
          {isYou && <span className={s.badge}>{t("badge.you")}</span>}
          {offline && <span className={`${s.badge} ${s.badgeWarn}`}>{t("badge.offline")}</span>}
        </>
      }
      markers={
        p.alive && (p.chained || present(p.tokens).some(([k]) => isMarker(k))) ? (
          <>
            {p.chained && (
              <Tip content={<TipBody title={t("seat.chained")} text={t("seat.chainedHint")} />}>
                <span className={`${s.chain} chained`} role="img" aria-label={t("seat.chained")}>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <rect x="1.5" y="5" width="7" height="5" rx="2.5" transform="rotate(-35 5 7.5)" />
                    <rect x="7.5" y="6" width="7" height="5" rx="2.5" transform="rotate(-35 11 8.5)" />
                  </svg>
                </span>
              </Tip>
            )}
            <Markers tokens={p.tokens} />
          </>
        ) : undefined
      }
    >
      {golden && <span className={`${s.goldSheen} golden-sheen`} aria-hidden="true" />}
      {p.alive && <Tokens tokens={p.tokens} />}
      {!p.alive &&
        (p.role && ROLE_CHAR[p.role] ? (
          // the seal of the role they turned out to have, pressed onto the card
          <span
            className={`${s.stamp} ${s.roleStamp} death-stamp`}
            role="img"
            aria-label={`${t("seat.fallen")}: ${roleName(p.role)}`}
            lang="zh-CN"
          >
            {ROLE_CHAR[p.role]}
          </span>
        ) : (
          <span className={`${s.stamp} death-stamp`} lang={zh ? "zh-CN" : undefined}>
            {t("seat.fallen")}
          </span>
        ))}
    </HeroFace>
  );

  const inner = (
    <>
      <span className={s.body}>
        {/* hover or focus the card for the hero's skills */}
        {p.skills.length > 0 ? (
          <Tip content={<SkillsTip skills={p.skills} spent={p.spent} />} side="right">
            <span className={s.faceWrap} tabIndex={clickable ? undefined : 0} role="group" aria-label={skillsLabel(p)}>
              {face}
              {wall}
            </span>
          </Tip>
        ) : (
          <span className={s.faceWrap}>
            {face}
            {wall}
          </span>
        )}
        <Rail hp={p.hp} max={p.max_hp} dying={dying} large={self} />
        {status && (
          <span className={`${s.tag} ${s[`tag_${status.key}`] ?? ""} seat-tag`} data-status={status.key}>
            {status.text}
          </span>
        )}
      </span>
      <div className={s.info}>
        <div className={s.stats}>
          {p.kingdom && <KingdomSeal kingdom={p.kingdom} />}
          <span className={s.stat} title={t("seat.handCount")} aria-label={`${t("seat.handCount")}: ${p.hand_count}`}>
            <svg width="11" height="13" viewBox="0 0 11 13" aria-hidden="true">
              <rect x="0.75" y="0.75" width="9.5" height="11.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </svg>
            {p.hand_count}
          </span>
          {p.distance != null && (
            <span className={s.stat} title={t("seat.distance")} aria-label={`${t("seat.distance")}: ${p.distance}`}>
              ↔ {p.distance}
            </span>
          )}
          {range != null && (
            <span className={s.stat} title={t("table.range", { n: range })} aria-label={t("table.range", { n: range })}>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                {SLOT_ICON.weapon}
              </svg>
              {range}
            </span>
          )}
        </div>
        {/* (no buttons inside a seat that is itself a button) */}
        <EquipSlots equips={p.equips} pick={clickable && onClick ? undefined : equipPick} />
      </div>
    </>
  );

  if (clickable && onClick) {
    return (
      <button type="button" className={cls} onClick={onClick} aria-pressed={!!selected} aria-label={name}>
        {inner}
      </button>
    );
  }
  return <div className={cls}>{inner}</div>;
}
