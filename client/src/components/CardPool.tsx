import { useState } from "react";
import { useContent } from "../content";
import { t, useLang } from "../i18n";
import { send } from "../net";
import type { CustomCardInfo, RoomInfo } from "../types";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Modal } from "../ui/Modal";
import s from "./HeroPool.module.css";
import sc from "./Screens.module.css";

/**
 * The lobby's custom cards: our own cards, off unless the host turns them on, then each one
 * in the deck unless the host leaves it out (picked from a pop-up of the cards themselves,
 * like the hero draft). Everyone else sees the choice.
 */
export function CardPool({ room }: { room: RoomInfo }) {
  if (room.custom_cards == null) return null;
  return (
    <CardPoolPicker
      on={room.custom_cards}
      disabled={room.disabled_cards ?? []}
      editable={room.you === room.host && room.status !== "playing"}
      onToggle={(on) => send({ type: "custom_cards", on })}
      onChange={(disabled) => send({ type: "custom_cards", disabled })}
    />
  );
}

/** The custom card picker on its own (the lobby's, and the balance page's). */
export function CardPoolPicker({
  on,
  disabled,
  editable,
  onToggle,
  onChange,
}: {
  on: boolean;
  disabled: string[];
  editable: boolean;
  onToggle: (on: boolean) => void;
  onChange: (disabled: string[]) => void;
}) {
  useLang();
  const list = useContent().custom_cards ?? [];
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  const off = new Set(disabled);
  const inCount = list.filter((c) => !off.has(c.name)).length;
  const copies = list.filter((c) => !off.has(c.name)).reduce((n, c) => n + c.copies.length, 0);
  const count = <span className={sc.count}>{t("heroes.count", { n: inCount, total: list.length })}</span>;

  const tile = (c: CustomCardInfo) => {
    const enabled = !off.has(c.name);
    const cls = `${s.cardTile} ${enabled ? "" : `${s.off} is-off`} pool-card`;
    const faces = (
      <span className={s.cardFaces}>
        {c.copies.map((cp, i) => (
          <Card key={i} card={{ id: -1 - i, name: c.name, suit: cp.suit, rank: cp.rank }} size="md" />
        ))}
      </span>
    );
    return (
      <li key={c.name}>
        {editable ? (
          <button
            type="button"
            className={cls}
            data-card={c.name}
            aria-pressed={enabled}
            onClick={() => onChange(enabled ? [...off, c.name] : [...off].filter((n) => n !== c.name))}
          >
            {faces}
          </button>
        ) : (
          <span className={cls} data-card={c.name}>
            {faces}
          </span>
        )}
      </li>
    );
  };

  return (
    <div className={`${s.launcher} card-pool-launcher`}>
      <h2 className={sc.subhead}>
        {t("cards.title")} {on && count}
      </h2>
      <div className={sc.option}>
        <label htmlFor="opt-custom-cards">{t("cards.use")}</label>
        {editable ? (
          <select id="opt-custom-cards" value={on ? "on" : "off"} onChange={(e) => onToggle(e.target.value === "on")}>
            <option value="off">{t("cards.off")}</option>
            <option value="on">{t("cards.on", { n: copies })}</option>
          </select>
        ) : (
          <output id="opt-custom-cards" className={sc.optionValue}>
            {on ? t("cards.on", { n: copies }) : t("cards.off")}
          </output>
        )}
      </div>
      {on && (
        <Button shape="small" className={`${s.open} card-pool-open`} onClick={() => setOpen(true)}>
          {t(editable ? "cards.openEdit" : "cards.openView")}
        </Button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} wide title={<>{t("cards.title")} {count}</>}>
        <div className={`${s.pool} card-pool`}>
          {editable && (
            <div className={s.actions}>
              {off.size > 0 && (
                <Button shape="small" variant="ghost" onClick={() => onChange([])}>
                  {t("heroes.all")}
                </Button>
              )}
              {inCount > 0 && (
                <Button shape="small" variant="ghost" onClick={() => onChange(list.map((c) => c.name))}>
                  {t("heroes.none")}
                </Button>
              )}
            </div>
          )}
          <p className={sc.note}>{editable ? t("cards.hostHint") : t("cards.guestHint")}</p>
          <ul className={s.cardGrid}>{list.map(tile)}</ul>
          <Button variant="primary" className={`${s.done} card-pool-done`} onClick={() => setOpen(false)}>
            {t("heroes.done")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
