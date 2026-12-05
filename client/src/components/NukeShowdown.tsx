import { useEffect, useState } from "react";
import { SUIT_SYMBOL } from "../content";
import { getLang, t } from "../i18n";
import { answer } from "../net";
import { play } from "../sound";
import type { ActiveRequest, GameView } from "../types";
import { TimerRing } from "../ui/Bits";
import { HeroFace } from "../ui/Plaque";
import s from "./NukeShowdown.module.css";

/*
 * Kim's Nuclear Threat: both players are asked for a suit at the same time, so each gets this
 * stand-off over the whole table instead of the usual prompt. Red alert, hazard stripes, the
 * two heroes face to face with a VS between them and warheads on either side; pick a suit,
 * then press the big red button. (What happens next is the judgment, as usual.)
 */

const SUITS = ["spade", "heart", "club", "diamond"] as const;
const RED = new Set(["heart", "diamond"]);

/** One warhead (our own drawing): nose up, fins, a radiation trefoil on the body. */
function Nuke({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 100" aria-hidden="true">
      <path d="M20 2 C30 14 32 26 32 38 L32 72 L8 72 L8 38 C8 26 10 14 20 2 Z" fill="#c9cdd4" stroke="#2b2f36" strokeWidth="2" />
      <path d="M20 2 C26 9 29 16 30.5 24 L9.5 24 C11 16 14 9 20 2 Z" fill="#d23a2a" stroke="#2b2f36" strokeWidth="2" />
      <path d="M8 60 L0 82 L8 78 Z M32 60 L40 82 L32 78 Z" fill="#8d939c" stroke="#2b2f36" strokeWidth="2" />
      <rect x="8" y="72" width="24" height="6" fill="#6b717a" stroke="#2b2f36" strokeWidth="2" />
      <circle cx="20" cy="48" r="9" fill="#ffd21f" stroke="#2b2f36" strokeWidth="1.5" />
      <g fill="#1d1d1d">
        <circle cx="20" cy="48" r="1.8" />
        <path d="M20 48 L16.2 41.4 A7.6 7.6 0 0 1 23.8 41.4 Z" />
        <path d="M20 48 L27.6 48 A7.6 7.6 0 0 1 23.8 54.6 Z" />
        <path d="M20 48 L16.2 54.6 A7.6 7.6 0 0 1 12.4 48 Z" />
      </g>
      <path className={s.flame} d="M12 78 C14 90 18 96 20 99 C22 96 26 90 28 78 Z" fill="#ff9d2e" />
    </svg>
  );
}

export function NukeShowdown({ request, view, name }: { request: ActiveRequest; view: GameView; name: (seat: number) => string }) {
  const r = request.req;
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => {
    play("missile"); // (the siren of it: the stand-off is on)
  }, []);
  if (r.kind !== "choose_option") return null;
  const me = view.you;
  const them = r.about ?? me;
  const zh = getLang() === "zh";
  const lang = zh ? "zh-CN" : undefined;
  const side = (seat: number, mine: boolean) => {
    const p = view.players[seat];
    return (
      <div className={`${s.side} ${mine ? s.mine : s.theirs}`}>
        <Nuke className={`${s.nuke} ${s.nukeA}`} />
        <div className={s.hero}>
          {p && <HeroFace hero={p.hero} kingdom={p.kingdom} title={name(seat)} />}
        </div>
        <Nuke className={`${s.nuke} ${s.nukeB}`} />
      </div>
    );
  };
  return (
    <div className={`${s.overlay} nuke-showdown`} role="dialog" aria-modal="true" aria-label={t("nuke.title")}>
      <div className={s.alarm} aria-hidden="true" />
      <div className={`${s.stripes} ${s.top}`} aria-hidden="true" />
      <div className={`${s.stripes} ${s.bottom}`} aria-hidden="true" />
      <div className={s.panel}>
        <div className={s.head}>
          <h2 className={s.title} lang={lang}>
            ☢ {t("nuke.title")} ☢
          </h2>
          <TimerRing deadline={request.deadline} total={request.total} size={40} />
        </div>
        <div className={s.faceOff}>
          {side(me, true)}
          <div className={s.vs} aria-hidden="true">
            VS
          </div>
          {side(them, false)}
        </div>
        <p className={s.rule} lang={lang}>
          {t("nuke.rule", { name: name(them) })}
        </p>
        <div className={s.suits} role="radiogroup" aria-label={t("nuke.pick")}>
          {SUITS.filter((x) => r.choices.includes(x)).map((x) => (
            <button
              key={x}
              type="button"
              role="radio"
              aria-checked={pick === x}
              aria-label={t(`opt.${x}`)}
              className={`${s.suit} ${RED.has(x) ? s.red : ""} ${pick === x ? s.picked : ""} nuke-suit`}
              data-suit={x}
              onClick={() => {
                setPick(x);
                play("select");
              }}
            >
              {SUIT_SYMBOL[x]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`${s.launch} nuke-launch`}
          disabled={!pick}
          onClick={() => {
            if (!pick) return;
            play("launch");
            answer(pick);
          }}
        >
          <span lang={lang}>{pick ? t("nuke.launch") : t("nuke.pick")}</span>
        </button>
      </div>
    </div>
  );
}
