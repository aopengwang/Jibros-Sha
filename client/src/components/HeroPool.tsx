import { useContent } from "../content";
import { t, useLang } from "../i18n";
import { send } from "../net";
import type { HeroInfo, RoomInfo } from "../types";
import { Button } from "../ui/Button";
import { HeroFace, SkillsTip } from "../ui/Plaque";
import { useState, type ReactNode } from "react";
import { Modal } from "../ui/Modal";
import { Tip } from "../ui/Tip";
import s from "./HeroPool.module.css";
import sc from "./Screens.module.css";

/**
 * Which heroes can be picked in this room's draft: every hero as a small card, skills on
 * hover, in two groups (the classic heroes, and our table's custom ones). The host clicks a
 * card to leave that hero out (or put it back), or uses a group's buttons to play with only
 * that group, or to add / remove it as a whole; everyone else sees the choice.
 */
export function HeroPool({ room }: { room: RoomInfo }) {
  if (!room.disabled_heroes) return null;
  return (
    <HeroPoolPicker
      disabled={room.disabled_heroes}
      editable={room.you === room.host && room.status !== "playing"}
      players={room.members.length}
      onChange={(disabled) => send({ type: "heroes", disabled })}
    />
  );
}

/**
 * The hero draft picker on its own (the lobby's, and the balance page's): `disabled` lists the
 * heroes left out; `onChange` gets the new list. `players`: warn when fewer heroes are in.
 */
export function HeroPoolPicker({
  disabled,
  editable,
  players = 0,
  onChange,
}: {
  disabled: string[];
  editable: boolean;
  players?: number;
  onChange: (disabled: string[]) => void;
}) {
  useLang();
  const { heroes } = useContent();
  const [open, setOpen] = useState(false);
  if (!heroes.length) return null;
  const off = new Set(disabled);
  const on = heroes.filter((h) => !off.has(h.id)).length;
  const send_ = onChange;
  const groups = [
    { key: "classic", list: heroes.filter((h) => !h.custom) },
    { key: "custom", list: heroes.filter((h) => h.custom) },
  ].filter((g) => g.list.length);

  const card = (h: HeroInfo) => {
    const enabled = !off.has(h.id);
    const cls = `${s.hero} ${enabled ? "" : `${s.off} is-off`} pool-hero`;
    const hpText = t("heroes.hp", { n: h.max_hp });
    const face = <HeroTile h={h} />;
    return (
      <li key={h.id}>
        <Tip content={<SkillsTip skills={h.skills} />} side="top">
          {editable ? (
            <button
              type="button"
              className={cls}
              data-hero={h.id}
              aria-label={`${h.name}, ${hpText}`}
              aria-pressed={enabled}
              onClick={() => send_(enabled ? [...off, h.id] : [...off].filter((id) => id !== h.id))}
            >
              {face}
            </button>
          ) : (
            <span className={cls} data-hero={h.id} tabIndex={0} role="group" aria-label={`${h.name}, ${hpText}: ${t(enabled ? "heroes.on" : "heroes.off")}`}>
              {face}
            </span>
          )}
        </Tip>
      </li>
    );
  };
  const body = <PoolBody editable={editable} off={off} heroes={heroes} groups={groups} on={on} send_={send_} card={card} />;

  const count = <span className={sc.count}>{t("heroes.count", { n: on, total: heroes.length })}</span>;
  const tooFew = on < players && <span className={`${sc.note} ${s.warn}`}>{t("heroes.tooFew", { n: players })}</span>;
  return (
    // in the side panel: how many heroes are in, and a button opening the full draft in a pop-up
    <div className={`${s.launcher} hero-pool-launcher`}>
      <h2 className={sc.subhead}>
        {t("heroes.title")} {count}
      </h2>
      {tooFew}
      <Button shape="small" className={`${s.open} hero-pool-open`} onClick={() => setOpen(true)}>
        {t(editable ? "heroes.openEdit" : "heroes.openView")}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} wide title={<>{t("heroes.title")} {count}</>}>
        <div className={`${s.pool} hero-pool`}>
          {tooFew}
          {body}
          <Button variant="primary" className={`${s.done} hero-pool-done`} onClick={() => setOpen(false)}>
            {t("heroes.done")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

/** A small hero card with HP beads under the name (the lobby's pool, the test room's picker). */
function HeroTile({ h }: { h: HeroInfo }) {
  const hpText = t("heroes.hp", { n: h.max_hp });
  // health under the name: one jade bead per HP
  const hp = (
    <span className={`${s.hp} pool-hp`} role="img" aria-label={hpText} data-hp={h.max_hp}>
      {Array.from({ length: h.max_hp }, (_, i) => (
        <span key={i} className={s.bead} />
      ))}
    </span>
  );
  return <HeroFace hero={h.id} kingdom={h.kingdom} title={h.name} subtitle={hp} />;
}

/**
 * Pick one hero, laid out like the lobby's pool (classic and custom groups of small cards,
 * skills on hover): the test room's "become this hero". `current` is marked.
 */
export function HeroChooser({
  open,
  title,
  current,
  ids,
  onPick,
  onClose,
}: {
  open: boolean;
  title: ReactNode;
  current?: string;
  /** only these heroes (the animation lab: heroes with animations of their own) */
  ids?: string[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  useLang();
  const all = useContent().heroes;
  const heroes = ids ? all.filter((h) => ids.includes(h.id)) : all;
  const groups = [
    { key: "classic", list: heroes.filter((h) => !h.custom) },
    { key: "custom", list: heroes.filter((h) => h.custom) },
  ].filter((g) => g.list.length);
  return (
    <Modal open={open} onClose={onClose} wide title={title}>
      <div className={`${s.pool} hero-chooser`}>
        {groups.map((g) => {
          const name = t(g.key === "custom" ? "heroes.custom" : "heroes.classic");
          return (
            <div key={g.key} className={`${s.group} hero-group`} data-group={g.key} role="group" aria-label={name}>
              <h3 className={s.groupTitle}>{name}</h3>
              <ul className={s.grid}>
                {g.list.map((h) => (
                  <li key={h.id}>
                    <Tip content={<SkillsTip skills={h.skills} />} side="top">
                      <button
                        type="button"
                        className={`${s.hero} ${h.id === current ? s.current : ""} pool-hero`}
                        data-hero={h.id}
                        aria-label={`${h.name}, ${t("heroes.hp", { n: h.max_hp })}`}
                        aria-pressed={h.id === current}
                        onClick={() => onPick(h.id)}
                      >
                        <HeroTile h={h} />
                      </button>
                    </Tip>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

function PoolBody({ editable, off, heroes, groups, on, send_, card }: BodyProps) {
  return (
    <>
      <div className={s.head}>
        {editable && (
          <div className={s.actions}>
            {off.size > 0 && (
              <Button shape="small" variant="ghost" onClick={() => send_([])}>
                {t("heroes.all")}
              </Button>
            )}
            {on > 0 && (
              <Button shape="small" variant="ghost" onClick={() => send_(heroes.map((h) => h.id))}>
                {t("heroes.none")}
              </Button>
            )}
          </div>
        )}
      </div>
      <p className={sc.note}>{editable ? t("heroes.hostHint") : t("heroes.guestHint")}</p>
      {groups.map((g) => {
        const ids = g.list.map((h) => h.id);
        const inGroup = new Set(ids);
        const groupOn = ids.filter((id) => !off.has(id)).length;
        const name = t(g.key === "custom" ? "heroes.custom" : "heroes.classic");
        const others = heroes.filter((h) => !inGroup.has(h.id)).map((h) => h.id);
        const onlyThese = groupOn === ids.length && others.every((id) => off.has(id));
        return (
          <div key={g.key} className={`${s.group} hero-group`} data-group={g.key} role="group" aria-label={name}>
            <div className={s.groupHead}>
              <h3 className={s.groupTitle}>
                {name} <span className={sc.count}>{t("heroes.count", { n: groupOn, total: ids.length })}</span>
              </h3>
              {editable && (
                <div className={s.actions}>
                  {!onlyThese && (
                    <Button shape="small" variant="ghost" onClick={() => send_(others)}>
                      {t("heroes.only")}
                    </Button>
                  )}
                  {groupOn < ids.length && (
                    <Button shape="small" variant="ghost" onClick={() => send_([...off].filter((id) => !inGroup.has(id)))}>
                      {t("heroes.addGroup")}
                    </Button>
                  )}
                  {groupOn > 0 && (
                    <Button shape="small" variant="ghost" onClick={() => send_([...new Set([...off, ...ids])])}>
                      {t("heroes.removeGroup")}
                    </Button>
                  )}
                </div>
              )}
            </div>
            <ul className={s.grid}>{g.list.map(card)}</ul>
          </div>
        );
      })}
    </>
  );
}

type BodyProps = {
  editable: boolean;
  off: Set<string>;
  heroes: HeroInfo[];
  groups: { key: string; list: HeroInfo[] }[];
  on: number;
  send_: (disabled: string[]) => void;
  card: (h: HeroInfo) => ReactNode;
};
