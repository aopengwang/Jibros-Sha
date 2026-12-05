import { useEffect, useState } from "react";
import { cardInfo, cardText, cardTitle, reasonTitle, sealChar, skillText, skillTitle } from "../content";
import { play } from "../sound";
import { joinList, serverText, t, tMaybe } from "../i18n";
import { answer } from "../net";
import { EMPTY, buildAnswer, chooseSkill, complete, hint, type Selection } from "../selection";
import type { ActiveRequest, Card, GameRequest, GameView, RespondReq } from "../types";
import { TimerRing } from "../ui/Bits";
import { Button, SealButton } from "../ui/Button";
import { Card as CardFace } from "../ui/Card";
import s from "./ActionBar.module.css";
import { KEY } from "./shortcuts";

type NameFn = (seat: number | null | undefined) => string;

/** Responses where not answering means taking damage (= engine UNDER_ATTACK): "card:reason". */
const UNDER_ATTACK = new Set(["dodge:strike", "dodge:arrows", "strike:duel", "strike:barbarians"]);

/** A choice's label: its own text, or a card's name (Leather Jacket picks an armor). */
export const optionLabel = (c: string): string => tMaybe(`opt.${c}`) ?? (cardInfo(c) ? cardTitle(c) : c);

/** A response prompt; when a Tariff demands 2 copies, it says which one this is. */
export function respondText(r: RespondReq, name: NameFn, you: number): string {
  const ctx = r.context as { copies?: boolean; need?: number; got?: number };
  const base = respondBase(r, name, you);
  return ctx.copies ? `${base} ${t("resp.copies", { n: (ctx.got ?? 0) + 1, need: ctx.need ?? 2 })}` : base;
}

function respondBase(r: RespondReq, name: NameFn, you: number): string {
  const by = name(r.about);
  const ctx = r.context as {
    card?: Card; target?: number; cancelled?: boolean; victim?: number; source?: number; need?: number; got?: number;
  };
  const nth = (ctx.got ?? 0) + 1; // against someone who demands two: which one this is
  switch (`${r.card_name}:${r.reason}`) {
    case "dodge:strike":
      return ctx.need === 2 ? t("resp.dodgeStrikeDouble", { name: by, n: nth }) : t("resp.dodgeStrike", { name: by });
    case "dodge:arrows":
      return t("resp.dodgeArrows", { name: by });
    case "dodge:guard_the_throne":
      return t("resp.dodgeForLord", { name: by, skill: reasonTitle(r.reason) });
    case "strike:call_to_arms":
      return t("resp.strikeForLord", { name: by, skill: reasonTitle(r.reason) });
    case "strike:duel":
      return ctx.need === 2 ? t("resp.strikeDuelDouble", { name: by, n: nth }) : t("resp.strikeDuel", { name: by });
    case "strike:barbarians":
      return t("resp.strikeBarbarians", { name: by });
    case "strike:borrowed_sword":
      return t("resp.strikeBorrowed", { name: by, source: name(ctx.source) });
    case "strike:dragon_glaive":
      return t("resp.strikeGlaive", { name: by });
    case "peach:save":
      return r.about === you ? t("resp.peachSelf") : t("resp.peachOther", { name: by });
  }
  if (r.card_name === "nullify" && ctx.card) {
    // "on you", not "on You": the target is the object of the sentence here.
    const target = ctx.target === you ? t("name.youObject") : name(ctx.target);
    const params = { card: cardText(ctx.card), name: target };
    return ctx.cancelled ? t("resp.unNullify", params) : t("resp.nullify", params);
  }
  return t("resp.generic", { card: cardTitle(r.card_name), reason: reasonTitle(r.reason) });
}

export function actionTitle(r: GameRequest, name: NameFn, you: number): string {
  switch (r.kind) {
    case "play":
      if (r.reason) {
        // a play offered by a skill outside your play phase (Safety: answer their card with yours)
        const ctx = r.context as { card?: Card };
        const params = { name: name(r.about), card: ctx.card ? cardText(ctx.card) : "", own: ctx.card ? cardTitle(ctx.card.name) : "" };
        return tMaybe(`playFor.${r.reason}`, params) ?? t("act.useConfirm", { reason: reasonTitle(r.reason) });
      }
      return t("act.playPhase");
    case "respond":
      return respondText(r, name, you);
    case "discard": {
      if (r.reason === "discard_phase") return t("act.discardPhase", { n: r.count });
      const suit = String(r.context?.suit ?? "");
      return (
        tMaybe(`pick.${r.reason}`, { name: name(r.about), suit: tMaybe(`opt.${suit}`) ?? suit, n: r.count }) ??
        t("act.discardFor", { reason: reasonTitle(r.reason), n: r.count })
      );
    }
    case "choose_card":
      if (r.reason === "fire_attack" && r.context?.step) {
        const ctx = r.context as { step: string; source?: number; target?: number; suit?: string };
        return ctx.step === "show"
          ? t("fireAttack.show", { name: name(ctx.source) })
          : t("fireAttack.discard", { name: name(ctx.target), suit: tMaybe(`opt.${ctx.suit}`) ?? String(ctx.suit) });
      }
      return (
        tMaybe(`chooseCard.${r.reason}`, { card: cardTitle(String(r.context?.card ?? "")), name: name(r.about) }) ??
        (r.about != null && r.about !== you
          ? t("act.chooseTheirCard", { reason: reasonTitle(r.reason), name: name(r.about) })
          : t("act.chooseCard", { reason: reasonTitle(r.reason) }))
      );
    case "confirm": {
      const ctx = r.context as { again?: boolean; step?: string; suit?: string };
      if (ctx.again) return t("act.again", { reason: reasonTitle(r.reason) });
      // a later step of a skill (Probabilistic Model: judge?), with the suit it's about
      const stepText =
        ctx.step && tMaybe(`confirm.${r.reason}.${ctx.step}`, { suit: ctx.suit ? tMaybe(`opt.${ctx.suit}`) ?? ctx.suit : "" });
      if (stepText) return stepText;
      return tMaybe(`confirm.${r.reason}`, { name: name(r.about) }) ?? t("act.useConfirm", { reason: reasonTitle(r.reason) });
    }
    case "choose_player":
      return (
        // (a second pick in the same skill, about the first: "choose.<reason>.to")
        (r.about != null ? tMaybe(`choose.${r.reason}.to`, { name: name(r.about) }) : undefined) ??
        tMaybe(`choose.${r.reason}`, { name: name(r.about) }) ??
        (r.about != null
          ? t("act.choosePlayerFor", { reason: reasonTitle(r.reason), name: name(r.about) })
          : t("act.choosePlayer", { reason: reasonTitle(r.reason) }))
      );
    case "choose_option":
      return (
        tMaybe(`option.${r.reason}`, { name: name(r.about) }) ??
        (r.about != null
          ? t("act.chooseOptionFrom", { reason: reasonTitle(r.reason), name: name(r.about) })
          : t("act.chooseOption", { reason: reasonTitle(r.reason) }))
      );
    case "choose_hero":
      return t("act.chooseHero");
    case "arrange":
      return t("arrange.title", { reason: reasonTitle(r.reason) });
  }
}

/** The judgment a skill is about to change (Omen re-judges, Bend Fate replaces the card). */
function judgmentHint(r: GameRequest, name: NameFn): string | null {
  if ((r.kind !== "confirm" && r.kind !== "choose_card") || !r.context || !("judge_reason" in r.context)) return null;
  const ctx = r.context as { judge_reason: string; card: Card; would_hit: boolean; seat?: number };
  const params = {
    reason: reasonTitle(ctx.judge_reason),
    name: name(ctx.seat ?? r.about),
    card: cardText(ctx.card),
    result: t(ctx.would_hit ? "act.hit" : "act.miss"),
  };
  return t(r.kind === "confirm" ? "act.omen" : "act.bendFate", params);
}

/** Seal character for a skill or a converting card (Serpent Spear is a card, Burning Fleet a skill). */
const sealFor = (id: string) => (cardInfo(id) ? sealChar("card", id, "last") : sealChar("skill", id, "last"));

interface Props {
  request: ActiveRequest | null;
  view: GameView;
  sel: Selection;
  setSel: (s: Selection) => void;
  name: NameFn;
  waitingText: string;
}

/** Woodblock ticks for the last five seconds of your decision. */
function useCountdownTicks(deadline: number | null) {
  useEffect(() => {
    if (deadline == null) return;
    let last = -1;
    const id = window.setInterval(() => {
      const secs = Math.ceil((deadline - Date.now()) / 1000);
      if (secs !== last && secs >= 1 && secs <= 5) play(secs === 1 ? "tickLast" : "tick");
      last = secs;
    }, 200);
    return () => window.clearInterval(id);
  }, [deadline]);
}

/**
 * Requests that get the paper edict in the middle of the table instead of the floating pill:
 * picking cards that aren't in your hand, picking between options that need explaining (a
 * skill's choice, Leather Jacket's armors), a judgment you may change, and saving someone
 * who is dying.
 */
export function isEdict(r: GameRequest | null | undefined): boolean {
  if (!r) return false;
  switch (r.kind) {
    case "choose_card":
    case "choose_option":
      return true;
    case "confirm":
      return !!r.context && "judge_reason" in r.context;
    case "respond":
      return r.card_name === "peach" && r.reason === "save";
    default:
      return false;
  }
}

/** A card name offered as an option, as a card face (Leather Jacket: which armor to wear it as). */
const optionCard = (name: string, i: number): Card => ({ id: -1 - i, name, suit: "none", rank: 0, virtual: true });

/** The judgment card a skill may change (Omen: judge again? Bend Fate: replace it with which?). */
const judgedCard = (r: GameRequest): Card | null =>
  (r.kind === "confirm" || r.kind === "choose_card") && r.context && "judge_reason" in r.context
    ? ((r.context as { card?: Card }).card ?? null)
    : null;

/**
 * The prompt: what the game is asking you, a timer ring, and your options. Usually a pill
 * floating over the bottom of the table; for the big moments (isEdict) a rice-paper edict
 * in the middle of it, with the cards to pick from and the skill's rules.
 */
export function ActionBar({ request, view, sel, setSel, name, waitingText }: Props) {
  useCountdownTicks(request?.deadline ?? null);
  // A card about to be wasted (a Strike the target's armor stops): the play warned about,
  // so a second click goes ahead with it.
  const [warnedFor, setWarnedFor] = useState<string | null>(null);
  if (!request) {
    return (
      <div className={`${s.bar} ${s.idle} action-bar idle`} role="status">
        <span className={s.waiting}>{waitingText}</span>
      </div>
    );
  }
  const r = request.req;
  const edict = isEdict(r);
  const shown = r.kind === "choose_card" ? r.shown ?? [] : [];
  const findCard = (id: number): Card | undefined =>
    [...shown, ...view.hand, ...view.processing, ...view.players.flatMap((p) => [...p.equips, ...p.judge])].find((c) => c.id === id);
  const judgment = judgmentHint(r, name);
  // Targets the picked card would be wasted on (their armor stops it outright).
  const pickedOption =
    r.kind === "play" && sel.mode?.type === "card" ? r.options.find((o) => sel.mode?.type === "card" && o.card_id === sel.mode.cardId) : undefined;
  const wasted = (pickedOption?.futile ?? []).filter(([seat]) => sel.targets.includes(seat));
  const warnKey = `${request.id}:${pickedOption?.card_id}:${sel.targets.join(",")}`;
  const warning = wasted.length > 0 && warnedFor === warnKey;
  const submit = () => {
    if (wasted.length > 0 && !warning) {
      setWarnedFor(warnKey); // first click: say why it would be wasted, ask again
      return;
    }
    answer(buildAnswer(r, sel));
  };
  const ready = complete(r, sel);
  const skillOn = (skill: string) => sel.mode?.type === "skill" && sel.mode.skill === skill;
  // A recastable card (Iron Chain) picked with no targets is recast: discard it, draw 1.
  const picked = sel.mode?.type === "card" ? view.hand.find((c) => sel.mode?.type === "card" && c.id === sel.mode.cardId) : undefined;
  const recastable = !!picked && !!cardInfo(picked.name)?.recast;
  const recast = recastable && sel.targets.length === 0;
  // under attack (a Strike to Dodge, a Duel...): not answering means taking the damage
  const underAttack = r.kind === "respond" && UNDER_ATTACK.has(`${r.card_name}:${r.reason}`);
  // asked with nothing to play (the server still asks when you're under attack)
  const nothingToPlay = r.kind === "respond" && r.options.length === 0 && r.conversions.length === 0;
  const hintText =
    r.kind === "play" || r.kind === "respond" || r.kind === "discard" || r.kind === "choose_player"
      ? [
          nothingToPlay
            ? t("act.nothingToPlay", { card: cardTitle(r.card_name) })
            : hint(r, sel) || (r.kind === "respond" ? t("act.hintRespond") : ""),
          recastable ? t("act.recastHint") : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "";

  const title = actionTitle(r, name, view.you);
  const cardChoices = r.kind === "choose_option" && r.choices.every((c) => !!cardInfo(c));
  const judged = judgedCard(r);
  const controls = (
      <div className={`${s.buttons} action-buttons`}>
        {r.kind === "play" && (
          <>
            {r.conversions.map((c) => {
              // the seal says which skill; the button just says what the card becomes
              // (the full "Skill: card" on hover and for screen readers), so a hero with
              // several conversions keeps the pill on one row
              const full = t("act.convert", { skill: reasonTitle(c.skill), card: cardTitle(c.as_name) });
              return (
                <SealButton
                  key={`${c.skill}:${c.as_name}`}
                  char={sealFor(c.skill)}
                  label={cardTitle(c.as_name)}
                  title={full}
                  aria-label={full}
                  active={sel.mode?.type === "skill" && sel.mode.skill === c.skill && sel.mode.as === c.as_name}
                  onClick={() => setSel(chooseSkill(sel, c.skill, c.as_name))}
                />
              );
            })}
            {r.skills.map((sk) => (
              <SealButton
                key={sk.skill}
                char={sealFor(sk.skill)}
                label={skillTitle(sk.skill)}
                active={skillOn(sk.skill)}
                onClick={() => setSel(chooseSkill(sel, sk.skill))}
              />
            ))}
            {sel.mode && (
              <>
                <Button variant="primary" disabled={!ready} onClick={submit} shortcut={KEY.main}>
                  {recast ? t("act.recast") : warning ? t("act.useAnyway") : t("act.use")}
                </Button>
                <Button onClick={() => setSel(EMPTY)} shortcut={KEY.back}>
                  {t("act.cancel")}
                </Button>
              </>
            )}
            {r.reason ? (
              <Button variant="ghost" className="pass-play" onClick={() => answer(null)} shortcut={KEY.end}>
                {t("act.pass")}
              </Button>
            ) : (
              <Button variant="ghost" className="end-phase" onClick={() => answer(null)} shortcut={KEY.end}>
                {t("act.endPhase")}
              </Button>
            )}
          </>
        )}

        {r.kind === "respond" && (
          <>
            {r.conversions.map((c) => (
              <SealButton
                key={c.skill}
                char={sealFor(c.skill)}
                label={t("act.useSkill", { skill: reasonTitle(c.skill) })}
                active={skillOn(c.skill)}
                onClick={() => setSel(chooseSkill(sel, c.skill))}
              />
            ))}
            {/* (nothing to play: no Play button, just the choice to take it) */}
            {!nothingToPlay && (
              <Button variant="primary" disabled={!ready} onClick={submit} shortcut={KEY.main}>
                {t("act.play")}
              </Button>
            )}
            <Button
              variant={nothingToPlay ? "primary" : "secondary"}
              className="dont-play"
              onClick={() => answer(null)}
              shortcut={nothingToPlay ? KEY.main : KEY.back}
            >
              {underAttack ? t("act.takeDamage") : t("act.dontPlay")}
            </Button>
          </>
        )}

        {(r.kind === "discard" || r.kind === "choose_player") && (
          <Button variant="primary" disabled={!ready} onClick={submit} shortcut={KEY.main}>
            {(r.kind === "discard" && tMaybe(`pickBtn.${r.reason}`)) || t("act.confirm")}
          </Button>
        )}
        {/* ended the play phase by mistake: back to it (only before anything else happens) */}
        {r.kind === "discard" && r.can_undo && (
          <Button className="back-to-play" onClick={() => answer("back")} shortcut={KEY.back}>
            {t("act.backToPlay")}
          </Button>
        )}
        {r.kind === "choose_player" && r.optional && (
          <Button onClick={() => answer(null)} shortcut={KEY.back}>
            {tMaybe(`skip.${r.reason}`) ?? t("act.none")}
          </Button>
        )}

        {r.kind === "confirm" && (
          <>
            <Button variant="primary" onClick={() => answer(true)} shortcut={KEY.main}>
              {t("act.yes")}
            </Button>
            <Button onClick={() => answer(false)} shortcut={KEY.back}>
              {t("act.no")}
            </Button>
          </>
        )}

        {r.kind === "choose_option" &&
          (cardChoices ? (
            // the options are cards (Leather Jacket's armors): show them, rules on hover
            <div className={`${s.choices} choice-cards`}>
              {r.choices.map((c, i) => (
                <CardFace key={c} card={optionCard(c, i)} clickable onClick={() => answer(c)} />
              ))}
            </div>
          ) : (
            r.choices.map((c, i) => (
              <Button key={c} variant={i === 0 ? "primary" : "secondary"} onClick={() => answer(c)} shortcut={i === 0 ? KEY.main : undefined}>
                {optionLabel(c)}
              </Button>
            ))
          ))}

        {r.kind === "choose_card" && (
          <>
            <div className={`${s.choices} choice-cards`}>
              {r.options.map((id) => {
                const c = findCard(id);
                return c ? <CardFace key={id} card={c} clickable onClick={() => answer(id)} /> : null;
              })}
            </div>
            {r.hidden_count > 0 && <Button onClick={() => answer("hand")}>{t("act.randomHand", { n: r.hidden_count })}</Button>}
            {r.optional && (
              <Button variant="ghost" className="skip-card" onClick={() => answer(null)} shortcut={KEY.back}>
                {tMaybe(`skipCard.${r.reason}`) ?? t("act.none")}
              </Button>
            )}
          </>
        )}
      </div>
  );
  const notes = (
    <>
      {r.error && <div className={s.error}>{serverText(r.error)}</div>}
      {warning && (
        <div className={`${s.error} waste-warning`} role="alert">
          {t("act.wastedStrike", {
            armor: cardTitle(wasted[0][1]),
            names: joinList(wasted.map(([seat]) => name(seat))),
            card: picked ? cardTitle(picked.name) : "",
          })}
        </div>
      )}
      {judgment && <div className={s.hint}>{judgment}</div>}
      {hintText && <div className={s.hint}>{hintText}</div>}
    </>
  );

  if (!edict) {
    return (
      <div className={`${s.bar} ${s.active} action-bar active`} role="group" aria-label={title}>
        <TimerRing deadline={request.deadline} total={request.total} size={40} />
        <div className={s.text}>
          <div className={`${s.title} action-title`}>{title}</div>
          {notes}
        </div>
        {controls}
      </div>
    );
  }

  // The edict: a rice-paper slip in the middle of the table. A skill's choice shows its rules.
  const dying = r.kind === "respond";
  const reason = "reason" in r ? String(r.reason) : "";
  const rules = !dying && r.kind !== "confirm" && reason ? skillText(reason) : undefined;
  // the brush character heading the edict: the first of the skill's (or card's) Chinese name
  const glyph = dying ? sealChar("card", "peach") : sealChar(cardInfo(reason) ? "card" : "skill", reason);
  return (
    <div className={`${s.edict} action-bar active edict`} role="group" aria-label={title}>
      <div className={s.edictHead}>
        <span className={s.edictGlyph} lang="zh-CN" aria-hidden="true">
          {glyph}
        </span>
        <div className={s.text}>
          <div className={`${s.edictTitle} action-title`}>{title}</div>
          {rules && <div className={s.rules}>{rules}</div>}
          {notes}
        </div>
        <TimerRing deadline={request.deadline} total={request.total} size={40} />
      </div>
      {judged && (
        <div className={s.choices}>
          <CardFace card={judged} />
        </div>
      )}
      {controls}
    </div>
  );
}
