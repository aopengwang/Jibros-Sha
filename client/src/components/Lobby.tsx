import { useEffect, useState } from "react";
import { roleName, rolesFor, useContent } from "../content";
import { getLang, memberName, t, tMaybe, useLang } from "../i18n";
import { createRoom, joinRoom, leave, roomLocked, send, type NetState } from "../net";
import { ChatBox } from "./Chat";
import type { Card as CardData } from "../types";
import { RoleSeal } from "../ui/Bits";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { GameSettings } from "./GameSettings";
import { HeroPool } from "./HeroPool";
import { CardPool } from "./CardPool";
import { LangToggle } from "./LangToggle";
import { DevLogButton, WhatsNew } from "./DevLog";
import { SettingsButton } from "./Settings";
import s from "./Screens.module.css";

const NAME_KEY = "cardgame_name";
const ROLES = ["lord", "loyalist", "rebel", "spy"] as const;

function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

const levelName = (level: string) => tMaybe(`level.${level}`) ?? level;

/** The title: brush characters in Chinese, the display face in English. */
function Brand() {
  const zh = getLang() === "zh";
  return (
    <h1 className={s.brand} lang={zh ? "zh-CN" : undefined}>
      <span className={s.brandSeal} lang="zh-CN" aria-hidden="true">
        三国
      </span>
      {t("app.title")}
    </h1>
  );
}

// A few real cards fanned out as decoration on the home page.
const FAN: CardData[] = [
  { id: -1, name: "strike", suit: "spade", rank: 7 },
  { id: -2, name: "peach", suit: "heart", rank: 3 },
  { id: -3, name: "nullify", suit: "club", rank: 12 },
];

export function Home({ error, initialCode, needsPassword = false }: { error: string | null; initialCode: string; needsPassword?: boolean }) {
  useLang();
  useContent();
  const [name, setName] = useState(savedName);
  const [code, setCode] = useState(initialCode);
  const [password, setPassword] = useState("");
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  // A full room code: ask the server whether that room has a password, to show the field.
  useEffect(() => {
    setLocked(false);
    if (code.trim().length !== 5) return;
    let live = true;
    void roomLocked(code).then((l) => live && setLocked(!!l));
    return () => {
      live = false;
    };
  }, [code]);
  const askPassword = locked || needsPassword;
  const remember = () => {
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch {
      /* ignore */
    }
  };
  const run = async (fn: () => Promise<void>) => {
    remember();
    setBusy(true);
    await fn();
    setBusy(false);
  };
  const canJoin = !busy && !!name.trim() && code.trim().length === 5;
  return (
    <div className={s.screen}>
      <div className={s.corner}>
        <DevLogButton />
        <SettingsButton />
        <LangToggle />
      </div>
      <WhatsNew />
      <div className={s.homeGrid}>
        <header className={s.head}>
          <Brand />
          <p className={s.tagline}>{t("home.tagline")}</p>
        </header>
        <section className={s.intro}>
          <div className={s.fan} aria-hidden="true">
            {FAN.map((c, i) => (
              <span key={c.id} className={s.fanCard} style={{ transform: `rotate(${(i - 1) * 9}deg) translateY(${i === 1 ? -10 : 0}px)` }}>
                <Card card={c} size="lg" tip={false} />
              </span>
            ))}
          </div>
          <h2 className={s.subhead}>{t("home.rolesTitle")}</h2>
          <ul className={s.roles}>
            {ROLES.map((r) => (
              <li key={r} className={s.roleRow}>
                <RoleSeal role={r} />
                <span>
                  <b className={s.roleName}>{roleName(r)}</b> {t(`goal.${r}`)}
                </span>
              </li>
            ))}
          </ul>
          <p className={s.note}>{t("home.hidden")}</p>
        </section>

        <section className={`${s.panel} ${s.form}`}>
          <label className={s.field}>
            {t("home.name")}
            <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder={t("home.namePlaceholder")} autoFocus />
          </label>
          <Button variant="primary" className={s.wide} disabled={busy || !name.trim()} onClick={() => run(() => createRoom(name))}>
            {t("home.create")}
          </Button>
          <div className={s.divider}>
            <span>{t("home.or")}</span>
          </div>
          <form
            className={s.joinForm}
            onSubmit={(e) => {
              e.preventDefault();
              if (canJoin) void run(() => joinRoom(code, name, askPassword ? password : ""));
            }}
          >
            <div className={s.joinRow}>
              <input
                value={code}
                maxLength={5}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder={t("home.codePlaceholder")}
                aria-label={t("home.codeLabel")}
                className={`${s.codeInput} code-input`}
              />
              <Button type="submit" disabled={!canJoin}>
                {t("home.join")}
              </Button>
            </div>
            {askPassword && (
              <input
                type="password"
                value={password}
                maxLength={40}
                autoComplete="off"
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("home.passwordPlaceholder")}
                aria-label={t("home.password")}
                className="room-password"
              />
            )}
          </form>
          {error && <div className="error-line">{error}</div>}
        </section>
      </div>
    </div>
  );
}

export function Lobby({ net }: { net: NetState }) {
  useLang();
  useContent();
  const room = net.room!;
  const [copied, setCopied] = useState(false);
  const levels = room.bot_levels ?? ["easy", "medium", "hard"];
  const [level, setLevel] = useState(levels.includes("medium") ? "medium" : levels[0]);
  const isHost = room.you === room.host;
  const n = room.members.length;
  const link = `${location.origin}/?room=${room.code}`;
  const help = tMaybe(`levelHelp.${level}`);
  const roles = rolesFor(n);
  const short = room.sandbox ? 0 : Math.max(0, room.min_players - n); // players still needed to start
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the link is visible to copy by hand */
    }
  };
  return (
    <div className={s.screen}>
      <div className={s.corner}>
        {net.conn !== "open" && <span className="pill warn">{t("conn.reconnecting")}</span>}
        <DevLogButton />
        <SettingsButton />
        <LangToggle />
      </div>
      <WhatsNew />
      <div className={s.lobbyGrid}>
        <section className={`${s.panel} lobby`}>
          <h1 className={`${s.roomTitle} room-title`}>{t("lobby.room", { code: room.code })}</h1>
          <div className={s.invite}>
            <div className={`${s.codeSeal} room-code`} aria-hidden="true">
              {room.code.split("").map((ch, i) => (
                <span key={i}>{ch}</span>
              ))}
            </div>
            <div className={s.inviteText}>
              <b>{t("lobby.invite")}</b>
              <span className={s.note}>{t("lobby.inviteHint")}</span>
              {room.locked && <span className={`${s.note} locked-note`}>{t("lobby.passwordHint")}</span>}
              <span className={s.linkRow}>
                {/* (the link itself is long and noisy: it's in the button's tooltip, and copied) */}
                <Button shape="small" onClick={copy} title={link} data-link={link} className="invite-link">
                  {copied ? t("lobby.copied") : t("lobby.copy")}
                </Button>
              </span>
            </div>
          </div>

          <div className={s.seatsHead}>
            <h2 className={s.subhead}>
              {t("lobby.seats")} <span className={s.count}>{t("lobby.players", { n, max: room.max_players })}</span>
            </h2>
            {/* how full the table is: one pip per seat, the minimum marked; filled pips are players */}
            <div
              className={`${s.meter} player-meter ${short > 0 ? s.meterShort : s.meterReady}`}
              role="img"
              aria-label={t("lobby.meter", { min: room.min_players, max: room.max_players, n })}
            >
              {Array.from({ length: room.max_players }, (_, i) => (
                <span key={i} className={`${s.pip} ${i < n ? s.pipOn : ""} ${i < room.min_players ? s.pipNeed : ""} ${i === room.min_players - 1 ? s.pipMin : ""}`} />
              ))}
              <span className={s.meterText}>
                {short > 0 ? t("lobby.needCount", { k: short }) : t("lobby.readyRange", { min: room.min_players, max: room.max_players })}
              </span>
            </div>
            {/* the host picks how strong the bots they add from an open seat are */}
            {isHost && (
              <div className={`${s.segmented} ${s.segSmall}`} role="radiogroup" aria-label={t("lobby.botLevel")} title={help ?? undefined}>
                {levels.map((l) => (
                  <button key={l} type="button" role="radio" aria-checked={level === l} className={level === l ? s.segOn : ""} onClick={() => setLevel(l)}>
                    {levelName(l)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className={s.seats}>
            <ol className={`${s.members} members`}>
              {room.members.map((m, i) => (
                <li key={i} className={`${s.member} member ${m.connected ? "" : `${s.offline} offline`}`}>
                  <span className={s.seatNo}>{i + 1}</span>
                  <span className={s.memberBody}>
                    <span className={`${s.memberName} member-name`}>{memberName(m, i)}</span>
                    <span className={s.badges}>
                      {m.bot && (
                        <span className={`badge level-${m.level ?? "easy"}`}>
                          {m.level ? t("badge.levelBot", { level: levelName(m.level) }) : t("badge.bot")}
                        </span>
                      )}
                      {i === room.host && <span className="badge">{t("badge.host")}</span>}
                      {i === room.you && <span className="badge">{t("badge.you")}</span>}
                      {!m.connected && <span className="badge warn">{t("badge.offline")}</span>}
                    </span>
                  </span>
                  {isHost && i !== room.host && (
                    <Button shape="small" variant="ghost" className="member-remove" onClick={() => send({ type: "remove", seat: i })}>
                      {t("lobby.remove")}
                    </Button>
                  )}
                </li>
              ))}
            </ol>
            {Array.from({ length: Math.max(0, room.max_players - n) }, (_, i) => {
              // seats below the minimum are needed before the game can start: marked as such
              const needed = n + i < room.min_players && !room.sandbox;
              const cls = `${s.open} ${needed ? `${s.needed} seat-needed` : ""}`;
              const label = <span className={s.openLabel}>{t(needed ? "lobby.seatNeeded" : "lobby.seatOptional")}</span>;
              // the first open seat: the host fills it with a bot from here
              return isHost && i === 0 ? (
                <button key="open0" type="button" className={`${cls} ${s.addBot} add-bot`} onClick={() => send({ type: "add_bot", level })}>
                  <span className={s.seatNo}>+</span>
                  <span className={s.openBody}>
                    {t("lobby.addBot")}
                    {label}
                  </span>
                </button>
              ) : (
                <div key={`open${i}`} className={cls}>
                  <span className={s.seatNo}>{n + i + 1}</span>
                  <span className={s.openBody}>
                    {t("lobby.openSeat")}
                    {label}
                  </span>
                </div>
              );
            })}
          </div>

          <h2 className={s.subhead}>{t("chat.title")}</h2>
          <ChatBox messages={net.chat} you={room.you} className={s.lobbyChat} />
        </section>

        <aside className={`${s.panel} ${s.side}`}>
          {roles.length > 0 && (
            <div>
              <h2 className={s.subhead}>{t("lobby.rolesFor", { n })}</h2>
              <div className={s.rolePreview}>
                {roles.map((r, i) => (
                  <span key={i} className={s.rolePill}>
                    <RoleSeal role={r} />
                  </span>
                ))}
              </div>
            </div>
          )}

          <HeroPool room={room} />
          <CardPool room={room} />
          <GameSettings room={room} />

          {isHost ? (
            <>
              <Button variant="primary" className={`${s.wide} ${s.start}`} disabled={short > 0} onClick={() => send({ type: "start" })}>
                {short > 0
                  ? t("lobby.needCount", { k: short })
                  : room.status === "finished"
                    ? t("lobby.rematch")
                    : room.sandbox
                      ? t("lobby.startTest")
                      : t("lobby.start")}
              </Button>
              {short > 0 && <p className={`${s.note} ${s.needNote}`}>{t("lobby.needHint", { min: room.min_players, max: room.max_players })}</p>}
            </>
          ) : (
            <p className={s.waiting}>{t("lobby.waitHost")}</p>
          )}
          <Button variant="ghost" shape="small" className={`${s.leave} leave-room`} onClick={() => leave()}>
            {t("lobby.leave")}
          </Button>
        </aside>
      </div>
    </div>
  );
}
