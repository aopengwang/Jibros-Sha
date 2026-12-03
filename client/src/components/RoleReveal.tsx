import { useEffect, useRef, useState } from "react";
import type { LogEntry } from "../types";
import { roleName } from "../content";
import { getLang, t, tMaybe } from "../i18n";
import { play } from "../sound";
import s from "./RoleReveal.module.css";

/*
 * Your role, dealt as the game starts: announced like a judgment. A panel in the middle of the
 * screen ("Your role"); a role card rises face down (身), turns over to show the role's big
 * character in its colours (主 Lord, 忠 Loyal Minister, 反 Rebel, 内 Spy), and a seal stamps
 * onto it with the role's name and what it has to do to win.
 *
 * Only to look at: it never blocks a click (the hero pick under it works straight away).
 */

/** How long it's up (ms); the seal lands at `stamp` (fraction of `total`), as in judgment.ts. */
export const ROLE_FLIP = { total: 3400, stamp: 0.46 } as const;

const ROLE_CHAR: Record<string, string> = { lord: "主", loyalist: "忠", rebel: "反", spy: "内" };

/**
 * When to flip your role card: once per game, as soon as you know your role, if the game
 * hasn't really started yet (no turn taken: joining a game already under way doesn't replay
 * it). A new game in the same room (the log starts again) flips it again.
 */
export function useRoleFlip(role: string | null, log: LogEntry[], over: boolean) {
  const [shown, setShown] = useState<{ role: string; key: number } | null>(null);
  const played = useRef(false);
  const lastLen = useRef(log.length);
  const fresh = !over && !log.some((e) => e.type === "turn_start");
  useEffect(() => {
    if (log.length < lastLen.current) played.current = false; // a new game: its own roles
    lastLen.current = log.length;
    if (fresh && role && !played.current) {
      played.current = true;
      setShown({ role, key: Date.now() });
    }
  }, [fresh, role, log.length]);
  return { role: shown?.role ?? null, key: shown?.key ?? 0, done: () => setShown(null) };
}

export function RoleReveal({ role, onDone }: { role: string; onDone: () => void }) {
  useEffect(() => {
    const flip = window.setTimeout(() => play("card"), ROLE_FLIP.total * 0.16); // (CSS: 14-28%)
    const stamp = window.setTimeout(() => play("judgeHit"), ROLE_FLIP.total * ROLE_FLIP.stamp);
    const done = window.setTimeout(onDone, ROLE_FLIP.total);
    return () => {
      window.clearTimeout(flip);
      window.clearTimeout(stamp);
      window.clearTimeout(done);
    };
    // (plays once, for the role it was shown with)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const zh = getLang() === "zh";
  const lang = zh ? "zh-CN" : undefined;
  return (
    <div
      className={`${s.reveal} ${s[role] ?? ""} role-reveal`}
      data-role={role}
      style={{ ["--life" as string]: `${ROLE_FLIP.total}ms` }}
      aria-live="polite"
    >
      <div className={s.title} lang={lang}>
        {t("roleReveal.title")}
      </div>
      <div className={s.stage}>
        <div className={s.card}>
          <div className={s.back}>
            <span className={s.backMark}>身</span>
          </div>
          <div className={s.front}>
            <span className={s.glyph}>{ROLE_CHAR[role] ?? "?"}</span>
            <span className={s.cardName} lang={lang}>
              {roleName(role)}
            </span>
          </div>
        </div>
        <div className={s.ring} />
        <div className={s.seal}>
          <span className={s.word} lang={lang}>
            {roleName(role)}
          </span>
        </div>
      </div>
      <div className={s.goal} lang={lang}>
        {tMaybe(`goal.${role}`) ?? ""}
      </div>
    </div>
  );
}
