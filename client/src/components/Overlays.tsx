import { useEffect, useRef, type ReactNode } from "react";
import { heroInfo, heroName, useContent } from "../content";
import { describe, type LogLine } from "../describe";
import { getLang, serverText, t, tMaybe, useLang } from "../i18n";
import { answer, send } from "../net";
import type { ChooseHeroReq, GameView, LogEntry, RoomInfo } from "../types";
import { Beads, RoleSeal } from "../ui/Bits";
import { HeroFace } from "../ui/Plaque";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import s from "./Overlays.module.css";

export function HeroPick({
  req,
  role,
  isLordPick,
  lordHero,
  lordMaxHp,
}: {
  req: ChooseHeroReq;
  role?: string | null;
  isLordPick: boolean;
  lordHero?: string | null;
  lordMaxHp?: number | null;
}) {
  useContent();
  const hasLordHero = !isLordPick && !!lordHero && lordHero !== "blank" && !!heroInfo(lordHero);
  // Everyone but the Lord picks at the same time, knowing who the Lord chose.
  const note = isLordPick
    ? t("hero.lordNote")
    : hasLordHero
      ? t("hero.otherNoteLord", { hero: heroName(lordHero!) })
      : t("hero.otherNote");
  const description = (
    <span className={s.pickDesc}>
      <span>{note}</span>
      {role && (
        <span className={`${s.pickRole} pick-role`}>
          <span className={s.pickRoleLabel}>{t("hero.yourRole")}</span>
          <RoleSeal role={role} onDark />
        </span>
      )}
    </span>
  );
  const options = (
    <div className={s.heroGrid}>
      {req.options.map((id) => (
        <HeroCard key={id} id={id} onClick={() => answer(id)} />
      ))}
    </div>
  );
  return (
    <Modal open wide dismissible={false} title={t("hero.choose")} description={description}>
      {req.error && <div className={s.error}>{serverText(req.error)}</div>}
      {hasLordHero ? (
        <div className={s.heroPickSplit}>
          <section className={`${s.lordPanel} lord-pick-panel`} aria-label={t("hero.lordPick")}>
            <h3 className={s.pickLabel}>{t("hero.lordPick")}</h3>
            <HeroCard id={lordHero!} role="lord" maxHp={lordMaxHp ?? undefined} />
          </section>
          <section className={s.optionsPanel} aria-label={t("hero.yourOptions")}>
            <h3 className={s.pickLabel}>{t("hero.yourOptions")}</h3>
            {options}
          </section>
        </div>
      ) : (
        options
      )}
    </Modal>
  );
}

/** A hero to choose: portrait, name, kingdom, HP, skills (hero pick; also Lord's pick preview). */
export function HeroCard({ id, onClick, role, maxHp }: { id: string; onClick?: () => void; role?: string; maxHp?: number }) {
  useContent();
  const h = heroInfo(id);
  if (!h) return null;
  const hp = maxHp ?? h.max_hp;
  const body = (
    <>
      {/* the same hero card as at the table; here the skills are listed underneath */}
      <HeroFace hero={id} kingdom={h.kingdom} role={role} title={h.name} />
      <span className={s.heroBody}>
        <span className={s.heroMeta}>
          <Beads hp={hp} max={hp} />
          <span>{tMaybe(`gender.${h.gender}`) ?? h.gender}</span>
        </span>
        {h.skills.map((sk) => (
          <span key={sk.id} className={s.skill}>
            <span className={s.skillHead}>
              <b className={s.skillName}>{sk.title ?? sk.id}</b>
              {sk.tags.map((tag) => (
                <span key={tag} className={s.tag}>
                  {tMaybe(`tag.${tag}`) ?? tag}
                </span>
              ))}
            </span>
            <span className={s.skillText}>{sk.text}</span>
          </span>
        ))}
      </span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={`${s.heroCard} hero-card`} data-hero={id} onClick={onClick}>
        {body}
      </button>
    );
  }
  return (
    <div className={`${s.heroCard} ${s.heroPreview} lord-hero-card`} data-hero={id}>
      {body}
    </div>
  );
}

export function GameOver({ view, room, name, onClose }: { view: GameView; room: RoomInfo; name: (s: number) => string; onClose: () => void }) {
  useContent();
  const result = view.result!;
  const isHost = room.you === room.host;
  const won = result.winners.includes(view.you);
  const zh = getLang() === "zh";
  const groups = [
    { key: "winners", label: t("over.winners"), players: view.players.filter((p) => result.winners.includes(p.seat)) },
    { key: "losers", label: t("over.losers"), players: view.players.filter((p) => !result.winners.includes(p.seat)) },
  ].filter((g) => g.players.length);
  return (
    <Modal
      open
      title={won ? t("over.victory") : t("over.defeat")}
      description={`${t("over.wins", { side: tMaybe(`side.${result.side}`) ?? result.side })} ${t("over.turns", { n: view.turn })}`}
      onClose={onClose}
      className={`${s.over} ${won ? s.won : s.lost} game-over`}
    >
      {/* the verdict, pressed like a seal: 胜 / 败 */}
      <span className={s.verdict} lang="zh-CN" aria-hidden="true">
        {won ? "胜" : "败"}
      </span>
      {groups.map((g) => (
        <section key={g.key} className={s.group}>
          <h3 className={s.groupLabel}>{g.label}</h3>
          <ul className={s.results}>
            {g.players.map((p) => {
              const kingdom = heroInfo(p.hero)?.kingdom ?? "";
              return (
                <li
                  key={p.seat}
                  className={`${s.result} ${g.key === "winners" ? s.winner : ""} ${p.seat === view.you ? s.mine : ""} ${s[kingdom] ?? ""}`}
                >
                  <RoleSeal role={p.role} />
                  <span className={s.resultName}>
                    {name(p.seat)}
                    {p.seat === view.you && <span className={s.youBadge}>{t("badge.you")}</span>}
                  </span>
                  <span className={s.resultHero} lang={zh ? "zh-CN" : undefined}>
                    {heroName(p.hero)}
                  </span>
                  <span className={`${s.resultState} ${p.alive ? "" : s.fallen}`}>{p.alive ? t("over.alive") : t("over.fallen")}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className={s.actions}>
        {isHost ? (
          <Button variant="primary" onClick={() => send({ type: "start" })}>
            {t("lobby.rematch")}
          </Button>
        ) : (
          <span className={s.wait}>{t("over.waitRematch")}</span>
        )}
        <Button onClick={onClose}>{t("over.look")}</Button>
      </div>
    </Modal>
  );
}

/**
 * The last few things that happened, at the dock's right while the full log is closed: so
 * the table keeps its width, and nobody has to read a side panel to follow the game.
 */
export function LogTicker({
  log,
  name,
  onOpen,
  tab,
  onTab,
  chat,
  unread = 0,
  count = 9, // (as many as fit; the oldest clip off the top)
}: {
  log: LogEntry[];
  name: (s: number | null | undefined) => string;
  /** open the full side panel (on the same tab) */
  onOpen: () => void;
  /** which the mini panel shows: the latest log lines, or a mini chat */
  tab: "log" | "chat";
  onTab: (tab: "log" | "chat") => void;
  /** the chat box to show on the Chat tab */
  chat: ReactNode;
  /** chat messages not seen yet (shown on the Chat tab) */
  unread?: number;
  count?: number;
}) {
  useContent();
  useLang();
  const lines: (LogLine & { key: number })[] = [];
  // newest first, until we have enough (describing the whole log every render is wasteful)
  for (let i = log.length - 1; tab === "log" && i >= 0 && lines.length < count; i--) {
    const l = describe(log[i], name);
    if (l) lines.unshift({ ...l, key: i });
  }
  return (
    <aside className="log-ticker" aria-label={t(tab === "log" ? "table.recentLog" : "chat.title")}>
      {tab === "log" ? (
        <div className="log-ticker-lines" aria-live="polite">
          {lines.map((l) => (
            <div key={l.key} className={`ticker-line log-line tone-${l.tone}`}>
              {l.text}
            </div>
          ))}
        </div>
      ) : (
        chat
      )}
      <div className="ticker-foot">
        <div className="mini-tabs" role="tablist" aria-label={t("table.sidePanel")}>
          <button type="button" role="tab" aria-selected={tab === "log"} onClick={() => onTab("log")}>
            {t("table.logTab")}
          </button>
          <button type="button" role="tab" aria-selected={tab === "chat"} className="mini-chat-tab" onClick={() => onTab("chat")}>
            {t("chat.title")}
            {unread > 0 && <span className="unread">{unread}</span>}
          </button>
        </div>
        <Button shape="pill" className="ticker-open" onClick={onOpen}>
          {t("table.expand")}
        </Button>
      </div>
    </aside>
  );
}

export function LogPanel({ log, name }: { log: LogEntry[]; name: (s: number | null | undefined) => string }) {
  useContent();
  useLang();
  const ref = useRef<HTMLDivElement>(null);
  const lines: (LogLine & { key: number })[] = [];
  log.forEach((e, i) => {
    const l = describe(e, name);
    if (l) lines.push({ ...l, key: i });
  });
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log.length]);
  return (
    <div className="log" ref={ref} aria-live="polite">
      {lines.map((l) => (
        <div key={l.key} className={`log-line tone-${l.tone}`}>
          {l.text}
        </div>
      ))}
    </div>
  );
}
