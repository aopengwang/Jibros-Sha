// Small Ink & Lacquer pieces: jade HP beads, role seals, the timer ring, hero portraits.
import { useEffect, useRef, useState } from "react";
import { heroInfo, roleName, sealChar, useContent } from "../content";
import { getLang, t } from "../i18n";
import { Art } from "../components/Art";
import { useArtUrl } from "../art";
import { Tip } from "./Tip";
import s from "./Bits.module.css";

// ---------------------------------------------------------------- HP beads

/** Remembers the previous HP so beads can crack (damage) or glow (healing). */
function useHpChange(hp: number): { prev: number; kind: "" | "hit" | "heal" } {
  const last = useRef(hp);
  const [change, setChange] = useState<{ prev: number; kind: "" | "hit" | "heal" }>({ prev: hp, kind: "" });
  useEffect(() => {
    if (hp === last.current) return;
    setChange({ prev: last.current, kind: hp < last.current ? "hit" : "heal" });
    last.current = hp;
    const id = setTimeout(() => setChange({ prev: hp, kind: "" }), 800);
    return () => clearTimeout(id);
  }, [hp]);
  return change;
}

export function Beads({
  hp,
  max,
  size = "md",
  dying,
  vertical,
}: {
  hp: number;
  max: number;
  size?: "md" | "lg";
  dying?: boolean;
  /** a column hanging down the side of a hero card, full beads at the top */
  vertical?: boolean;
}) {
  const { prev, kind } = useHpChange(hp);
  const cls = [s.beads, size === "lg" ? s.lg : "", dying ? s.dying : "", vertical ? s.vertical : "", max > 6 ? s.many : "", "hp"];
  return (
    <span className={cls.join(" ")} role="img" aria-label={t("seat.hp", { hp, max })}>
      {Array.from({ length: Math.max(max, 0) }, (_, i) => {
        const lost = kind === "hit" && i >= hp && i < prev;
        const gained = kind === "heal" && i < hp && i >= prev;
        return <span key={i} className={`${s.bead} ${i < hp ? s.on : ""} ${lost ? s.lost : ""} ${gained ? s.gained : ""}`} />;
      })}
    </span>
  );
}

// ---------------------------------------------------------------- role seals

const ROLE_ZH: Record<string, string> = { lord: "主", loyalist: "忠", rebel: "反", spy: "内" };
/** English role initials, for the seal on a hero card (Lord, loyal Minister, Rebel, Spy). */
const ROLE_EN_ABBR: Record<string, string> = { lord: "L", loyalist: "M", rebel: "R", spy: "S" };

/**
 * Role seal: a square seal character in Chinese, a seal-styled word in English; `abbr`
 * (on hero cards) shows just the English initial. The full name is always on hover.
 */
export function RoleSeal({
  role,
  size = "md",
  onDark,
  abbr,
}: {
  role: string | null;
  size?: "md" | "lg";
  onDark?: boolean;
  abbr?: boolean;
}) {
  const zh = getLang() === "zh";
  const name = role ? roleName(role) : t("seat.hiddenRole");
  const initial = !zh && abbr && role ? ROLE_EN_ABBR[role] : undefined;
  const cls = [
    s.seal,
    initial ? s.sealInitial : zh ? s.sealZh : s.sealEn, // (an initial: a square seal, like a character)
    size === "lg" ? s.sealLg : "",
    role ? s[role] ?? "" : s.hidden,
    onDark ? s.onDark : "",
    "role",
    role ? `role-${role}` : "role-hidden",
  ].join(" ");
  const text = role ? (zh ? ROLE_ZH[role] ?? name : initial ?? name) : "?";
  return (
    <Tip content={<span>{name}</span>}>
      <span className={cls} role="img" aria-label={name} lang={zh ? "zh-CN" : undefined}>
        {text}
      </span>
    </Tip>
  );
}

// ---------------------------------------------------------------- timer ring

export function TimerRing({ deadline, total, size = 42 }: { deadline: number; total: number; size?: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, deadline - now);
  const frac = total > 0 ? left / total : 0;
  const secs = Math.ceil(left / 1000);
  const stroke = Math.max(3, Math.round(size / 10));
  const r = size / 2 - stroke;
  const circ = 2 * Math.PI * r;
  return (
    <span
      className={`${s.timer} ${frac < 0.25 ? s.low : ""} timer`}
      style={{ width: size, height: size }}
      role="timer"
      aria-label={t("act.secondsLeft", { n: secs })}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className={s.ringTrack} cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle
          className={s.ringFill}
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - frac)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className={s.timerText}>{secs}</span>
    </span>
  );
}

// ---------------------------------------------------------------- portraits

/**
 * Hero portrait: /art/heroes/<id>.png if present, else a brush character on ink-wash paper.
 * `variant`: an alternate portrait a skill switched to (heroes/<id>@<variant>.png), used when
 * that image exists; the new image fades in.
 */
export function Portrait({
  hero,
  variant,
  width,
  height,
  charSize,
}: {
  hero: string;
  variant?: string | null;
  width: number | string;
  height: number | string;
  /** px, or any CSS length (e.g. "55cqw" to scale with a container). */
  charSize?: number | string;
}) {
  useContent();
  const altId = variant ? `${hero}@${variant}` : "";
  const alt = useArtUrl("heroes", altId);
  const artId = alt ? altId : hero;
  const known = !!heroInfo(hero);
  const char = known ? sealChar("hero", hero) : "?";
  return (
    <div className={s.portrait} style={{ width, height }} aria-hidden="true">
      <svg className={s.mountains} viewBox="0 0 150 104" preserveAspectRatio="none">
        <path d="M0 80C22 64 36 58 52 70c14 10 26-16 46-22 20-6 32 14 52 8v48H0Z" fill="rgba(28,23,20,0.15)" />
        <path d="M0 92c30-12 52-4 74-10 26-6 46 4 76-2v24H0Z" fill="rgba(28,23,20,0.25)" />
      </svg>
      <span className={s.brushChar} style={{ fontSize: charSize ?? (typeof height === "number" ? Math.round(height * 0.6) : 48) }} lang="zh-CN">
        {char}
      </span>
      {known && (
        <Art key={artId} kind="heroes" id={artId} fallback={null} className={alt ? `${s.portraitSwap} portrait-alt` : undefined} />
      )}
    </div>
  );
}
