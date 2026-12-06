import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { cardInfo, cardText, faceOf, heroName, useContent } from "../content";
import { playCardIds, recentPlays, type TablePlay } from "../describe";
import { joinList, memberName, t, tMaybe, useLang } from "../i18n";
import { PROMPT_RESERVE, handRow, opponentOrder, sizeTier, tableLayout } from "../layout";
import { leave, type NetState } from "../net";
import { EMPTY, cardClickable, clickCard, clickSeat, seatClickable, type Selection } from "../selection";
import { Button } from "../ui/Button";
import { Card, CardBack } from "../ui/Card";
import { useFlyingToPile } from "../pileFlights";
import { Modal } from "../ui/Modal";
import { Plaque } from "../ui/Plaque";
import { useSize, useWindowSize } from "../useSize";
import { setTableMode, useUiScale } from "../uiScale";
import { setMusicActive } from "../music";
import { play } from "../sound";
import { MuteButton, SettingsButton } from "./Settings";
import { ActionBar, isEdict } from "./ActionBar";
import { Arrange } from "./Arrange";
import { ChatBox, useBubbles } from "./Chat";
import { EmoteButton, EmotePop, useEmotePops } from "./Emotes";
import { Effects, TO_DISCARD, type ToDiscard } from "./Effects";
import { useShortcuts } from "./shortcuts";
import { TestPanel } from "./TestPanel";
import { LangToggle } from "./LangToggle";
import { GameOver, HeroPick, LogPanel, LogTicker } from "./Overlays";
import { RoleReveal, useRoleFlip } from "./RoleReveal";
import { NukeShowdown } from "./NukeShowdown";

// (a new key: the full log used to open by default on wide screens; now it starts closed,
// with the recent events at the dock's right, so everyone starts with the open table)
const LOG_KEY = "sgs.logPanel";

/**
 * Cards leaving the table (the phase ended, or newer plays pushed them off) for the discard
 * pile: tells the effects layer where each lay, so it can fly them onto the pile. (Only cards
 * that really went there: a played horse is in its owner's gear, a stolen card in a hand.)
 */
function useCardsToDiscard(plays: TablePlay[], discardCards: { id: number }[] | undefined) {
  const lay = useRef(new Map<string, ToDiscard[]>()); // where each play's cards lay, by key
  const keys = plays.map((p) => p.key).join("|");
  useLayoutEffect(() => {
    const inPile = new Set((discardCards ?? []).map((c) => c.id));
    const now = new Set(plays.map((p) => p.key));
    const leaving: ToDiscard[] = [];
    for (const [key, cards] of lay.current) if (!now.has(key)) leaving.push(...cards.filter((c) => inPile.has(c.card.id)));
    // where this table's cards lie now, for next time
    const next = new Map<string, ToDiscard[]>();
    for (const p of plays) {
      const r = document.querySelector(`[data-play-key="${p.key}"] .card`)?.getBoundingClientRect();
      if (!r || !r.width) continue;
      const real = p.from ?? [p.card];
      next.set(p.key, real.map((card) => ({ card, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width })));
    }
    lay.current = next;
    if (leaving.length) window.dispatchEvent(new CustomEvent<ToDiscard[]>(TO_DISCARD, { detail: leaving }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);
}

/**
 * The cards on the table slide to their new spots when the (centred) row changes, a new play
 * making room or an old one leaving, instead of jumping there: each is shown back where it
 * was, then glides into place.
 */
function useSlidingPlays(keys: string) {
  const was = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const now = new Map<string, { x: number; y: number }>();
    for (const el of document.querySelectorAll<HTMLElement>(".plays .play-slot[data-play-key]")) {
      const r = el.getBoundingClientRect();
      const zoom = el.offsetWidth ? r.width / el.offsetWidth : 1; // (screen pixels -> its own)
      const key = el.dataset.playKey!;
      const old = was.current.get(key);
      // (where it is laid out, not where a slide still running shows it)
      const slide = el.getAnimations().find((a) => a.id === "slide");
      const shift = slide ? new DOMMatrix(getComputedStyle(el).transform) : null;
      const at = { x: r.left - (shift?.e ?? 0) * zoom, y: r.top - (shift?.f ?? 0) * zoom };
      now.set(key, at);
      if (!old) continue;
      const dx = (old.x - at.x) / zoom;
      const dy = (old.y - at.y) / zoom;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      slide?.cancel();
      const a = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: 260,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      });
      a.id = "slide";
    }
    was.current = now;
  }, [keys]);
}

/** The hand is sorted by card type, in this order. */
const TYPE_ORDER: Record<string, number> = { basic: 0, trick: 1, equipment: 2 };
const TAB_KEY = "sgs.sideTab";
const MINI_TAB_KEY = "sgs.miniTab";

/** A small setting remembered per browser (nothing breaks if storage is blocked). */
function useRemembered<T extends string>(key: string, initial: () => T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved != null) return saved as T;
    } catch {
      // storage unavailable (private mode): the default
    }
    return initial();
  });
  const set = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      // not remembered, that's fine
    }
  };
  return [value, set];
}

/** Side panel (full log / chat) open or closed. Closed by default: the dock shows recent events. */
function useLogOpen() {
  const [open, setOpen] = useRemembered<"1" | "0">(LOG_KEY, () => "0");
  return [open === "1", (v: boolean) => setOpen(v ? "1" : "0")] as const;
}

/** Pixel box as CSS custom properties (the stylesheet decides whether to use them). */
function boxVars(prefix: string, b: { left: number; top: number; width: number; height: number }): CSSProperties {
  return {
    [`--${prefix}-l`]: `${b.left}px`,
    [`--${prefix}-t`]: `${b.top}px`,
    [`--${prefix}-w`]: `${b.width}px`,
    [`--${prefix}-h`]: `${b.height}px`,
  } as CSSProperties;
}

export function Table({ net }: { net: NetState }) {
  useLang();
  useContent();
  const { room, view, request, waiting, log } = net;
  const [selState, setSelState] = useState<{ id: number | null; sel: Selection }>({ id: null, sel: EMPTY });
  const [showLog, setShowLog] = useLogOpen();
  const [tab, setTab] = useRemembered<"log" | "chat">(TAB_KEY, () => "log");
  // the mini panel at the dock's right (while the full one is closed): recent log or mini chat
  const [miniTab, setMiniTab] = useRemembered<"log" | "chat">(MINI_TAB_KEY, () => "log");
  const [hideResultFor, setHideResultFor] = useState<number | null>(null);
  const [arenaRef, arena] = useSize<HTMLDivElement>();
  const [handRef, hand] = useSize<HTMLDivElement>();
  // where the pointer is along the hand (px from the row's left edge), or null
  const [handPointer, setHandPointer] = useState<number | null>(null);
  const win = useWindowSize();
  const scale = useUiScale(); // the window in the app's own (zoomed) pixels picks card sizes
  const tier = sizeTier(win.width / scale, win.height / scale);
  useShortcuts();
  // The table is exactly one window tall. When the interface is shrunk to fit (a phone on
  // its side), browsers still measure the page at its unshrunk height and let it scroll
  // into empty space below the table: the stylesheet stops that while we're here.
  useEffect(() => {
    document.documentElement.classList.add("on-table");
    setTableMode(true);
    setMusicActive(true);
    return () => {
      document.documentElement.classList.remove("on-table");
      setTableMode(false);
      setMusicActive(false);
    };
  }, []);

  // Chat: unread count while it's out of sight, bubbles over the speakers, T to type.
  const chat = net.chat;
  const lastChat = chat.length ? chat[chat.length - 1].id : 0;
  const [seenChat, setSeenChat] = useState(lastChat);
  // (on show in the full panel's Chat tab, or in the mini chat while the full panel is closed)
  // (the mini panel is hidden on windows 1000px wide or less: styles.css)
  const chatVisible = showLog ? tab === "chat" : miniTab === "chat" && win.width > 1000;
  useEffect(() => {
    if (chatVisible) setSeenChat(lastChat);
  }, [chatVisible, lastChat]);
  const unread = chatVisible ? 0 : chat.filter((m) => m.id > seenChat && m.seat !== view?.you).length;
  const bubbles = useBubbles(chat);
  const pops = useEmotePops(net.emotes);
  const chatInput = useRef<HTMLInputElement>(null);
  const openChat = useRef(() => {});
  openChat.current = () => {
    setShowLog(true);
    setTab("chat");
    requestAnimationFrame(() => chatInput.current?.focus());
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "t" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest?.("input, textarea, select, [contenteditable=true]") || document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      openChat.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!room || !view) return null;

  const req = request?.req ?? null;
  const nuke = req?.kind === "choose_option" && req.reason === "nuclear_threat";
  const sel = request && selState.id === request.id ? selState.sel : EMPTY;
  const setSel = (s: Selection) => setSelState({ id: request?.id ?? null, sel: s });
  const nameOf = (seat: number) => memberName(room.members[seat], seat);
  // Test room: answering for a bot. The table stays yours; the dock shows the bot's hand,
  // and the prompt speaks to the bot ("you" = the bot).
  const actor = request?.asView ?? null;
  const acting = actor ? { ...view, you: actor.you, hand: actor.hand, attack_range: actor.attack_range } : view;
  const nameFor = (you: number) => (seat: number | null | undefined) => (seat == null ? "?" : seat === you ? t("name.you") : nameOf(seat));
  const name = nameFor(view.you);
  const actName = nameFor(acting.you); // the prompt you're answering
  // the hand, sorted by type (basic, trick, equipment), keeping the order within each type
  const typeOf = (c: (typeof acting.hand)[number]) => TYPE_ORDER[cardInfo(faceOf(c))?.type ?? "basic"] ?? 0;
  const handCards = acting.hand
    .map((c, i) => ({ c, i, g: typeOf(c) }))
    .sort((a, b) => a.g - b.g || a.i - b.i);

  const n = view.players.length;
  const opponents = opponentOrder(view.you, n, view.order);
  // Null until measured, and when the table is too small for the seats-in-a-row layout:
  // then the stylesheet stacks the seats and the table scrolls inside. Portrait phones
  // always use their own grid (styles.css .phone: one screen, 3 or 4 seats to a row, the
  // prompt between the table and your hand), at any interface size.
  const phone = win.width <= 760;
  const phoneCols = Math.min(4, Math.max(3, opponents.length));
  // (your seat matches the others; it may rise out of the dock, whose inside is dockH - 20)
  const layout =
    arena.width > 0 && !phone
      ? tableLayout(opponents.length, arena.width, arena.height, tier.centerH, PROMPT_RESERVE, tier.dockH - 20)
      : null;
  const restRow = handRow(handCards.length, hand.width, tier.handW);
  // (a pure function of where the pointer is: the same spot always gives the same spread)
  const row = handPointer == null ? restRow : handRow(handCards.length, hand.width, tier.handW, handPointer);
  /** The middle of a card's visible strip at rest (where a keyboard focus "points"). */
  const stripMiddle = (i: number) => {
    const l = restRow.lefts[i];
    return l + Math.min(tier.handW, (restRow.lefts[i + 1] ?? l + tier.handW) - l) / 2;
  };
  /** The pointer's spot along the row, in the row's own px (the interface may be zoomed). */
  const pointerAt = (e: MouseEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    return r.width > 0 ? ((e.clientX - r.left) * el.offsetWidth) / r.width : null;
  };
  // The floating prompt stays between the outermost seats (they can reach the table's bottom
  // edge), clear of your own seat rising out of the dock on the left and of the recent
  // events rising on the right (250 wide + the dock's padding + a gap).
  const promptSide = layout ? Math.max(layout.plaqueWidth + 28, showLog ? 0 : 278) : 0;
  const promptMax = layout ? Math.max(380, arena.width - 2 * promptSide) : null;
  /** Which side of the table a seat touches (emotes and chat bubbles there turn inward). */
  const edgeOf = (i: number): "left" | "right" | null => {
    const b = layout?.seats[i];
    if (!b) return null;
    if (b.left + b.width > arena.width - 40) return "right";
    return b.left < 40 ? "left" : null;
  };
  const me = view.players[view.you];
  const lordSeat = view.players.find((p) => p.role === "lord")?.seat;

  const seatProps = (seat: number) => ({
    clickable: seatClickable(req, sel, seat),
    selected: sel.targets.includes(seat),
    onClick: req ? () => setSel(clickSeat(req, sel, seat)) : undefined,
    isCurrent: view.current === seat && !view.result,
    isWaitedOn: (waiting?.seat === seat && !request) || actor?.you === seat,
    offline: !room.members[seat]?.connected,
  });
  // Your equipment as pickable cards, when a request can spend it (the bot's, when acting for one).
  const equipPick = req
    ? {
        clickable: (id: number) => cardClickable(req, sel, id),
        selected: (id: number) => sel.cards.includes(id),
        onClick: (id: number) => {
          play("select");
          setSel(clickCard(req, sel, id));
        },
      }
    : undefined;

  const waitingText = view.result
    ? t("table.over")
    : waiting?.seat != null
      ? t("table.waitingFor", { name: name(waiting.seat), what: tMaybe(`wait.${waiting.kind}`) ?? "" })
      : t("table.waitingOthers");

  // As many of this phase's plays as fit beside the piles (one row): the rest, and everything
  // once the phase is over, show on the discard pile instead (if that's where they went).
  const playRoom = layout ? Math.max(1, Math.floor((layout.center.width - 210) / (tier.playW + 8))) : 4;
  const plays = recentPlays(log).slice(-playRoom);
  const onTable = new Set(plays.flatMap(playCardIds));
  const flying = useFlyingToPile(); // (still on their way to the pile: shown once they land)
  const discardCards = view.discard_cards;
  const pile = discardCards ? discardCards.filter((c) => !onTable.has(c.id) && !flying.has(c.id)) : [];
  const pileTop = pile.length ? pile[pile.length - 1] : null;
  const pileCount = discardCards ? pile.length : view.discard_pile;
  const [showDiscards, setShowDiscards] = useState(false);
  useCardsToDiscard(plays, discardCards);
  useSlidingPlays(plays.map((p) => p.key).join("|"));
  const resultKey = view.result ? log.length : null;
  const roleFlip = useRoleFlip(me?.role ?? null, log, !!view.result);

  return (
    <div
      className={`table-screen ${showLog ? "log-open" : ""} ${phone ? "phone" : ""}`}
      style={
        {
          // phones: the seats in a grid, 3 or 4 to a row (styles.css)
          "--phone-cols": phoneCols,
          "--phone-rows": Math.ceil(opponents.length / phoneCols),
          "--dock-h": `${tier.dockH}px`,
          "--hand-w": `${tier.handW}px`,
          "--hand-h": `${tier.handH}px`,
          // your seat: the same size as the others (and the recent events, as tall as it)
          ...(layout ? { "--self-w": `${layout.plaqueWidth}px`, "--self-h": `${layout.plaqueHeight}px` } : {}),
        } as CSSProperties
      }
    >
      <header className="topbar">
        <span className="brand">{t("app.title")}</span>
        <span className="pill room-pill">{t("table.room", { code: room.code })}</span>
        <span className="pill turn-pill">{t("table.turn", { n: view.turn })}</span>
        {view.phase && (
          <span className="pill">{t("table.phase", { name: name(view.current), phase: tMaybe(`phase.${view.phase}`) ?? view.phase })}</span>
        )}
        {net.conn !== "open" && <span className="pill warn">{t("conn.reconnecting")}</span>}
        <span className="spacer" />
        {room.sandbox && !view.result && <TestPanel room={room} view={view} name={name} />}
        <EmoteButton />
        <MuteButton />
        <SettingsButton />
        <LangToggle />
        {/* (only on narrow windows, where the dock has no mini log/chat panel with its own
            button: styles.css hides this one elsewhere) */}
        <Button shape="pill" className="log-toggle" onClick={() => setShowLog(!showLog)} aria-expanded={showLog}>
          {showLog ? t("table.hideLog") : t("table.log")}
          {unread > 0 && (
            <span className="unread" aria-label={t("chat.unread", { n: unread })}>
              {unread}
            </span>
          )}
        </Button>
        <Button shape="pill" variant="ghost" onClick={() => window.confirm(t("table.leaveConfirm")) && leave()}>
          {t("table.leave")}
        </Button>
      </header>

      <div className="table-main">
        <div
          ref={arenaRef}
          className={`arena ${layout ? "placed" : "stacked"}`}
        >
          {opponents.map((seat, i) => (
            // The slot does the positioning, so the seat's own transforms (press, shake) can't move it.
            <div key={seat} className="seat-slot" data-seat={seat} style={layout ? boxVars("seat", layout.seats[i]) : undefined}>
              <Plaque
                player={view.players[seat]}
                name={nameOf(seat)}
                {...seatProps(seat)}
                equipPick={actor?.you === seat ? equipPick : undefined}
              />
              {bubbles.get(seat) && (
                <span className={`chat-bubble ${edgeOf(i) ? `at-${edgeOf(i)}` : ""}`}>{bubbles.get(seat)!.text}</span>
              )}
              {pops.get(seat) && (
                <EmotePop
                  key={pops.get(seat)!.key}
                  event={pops.get(seat)!}
                  side={!layout ? "inside" : edgeOf(i) === "right" ? "left" : "right"}
                />
              )}
            </div>
          ))}
          <div className="center" style={layout ? boxVars("center", layout.center) : undefined}>
            <div className="piles">
              <span className="pile" data-pile="draw">
                <CardBack size="sm" label={t("table.drawPile")} />
                <span>{t("table.deck", { n: view.draw_pile })}</span>
              </span>
              {/* the discard pile: its latest card on top; click it to look through the lot */}
              <button
                type="button"
                className="pile pile-discard"
                data-pile="discard"
                onClick={() => setShowDiscards(true)}
                disabled={!pile.length}
                aria-label={t("table.discardOpen", { n: pileCount })}
              >
                {pileTop ? <Card card={pileTop} size="sm" tip={false} /> : <span className="pile-empty" aria-hidden="true" />}
                <span>{t("table.discard", { n: pileCount })}</span>
              </button>
            </div>
            <Modal open={showDiscards} title={t("table.discardHistory", { n: pile.length })} onClose={() => setShowDiscards(false)} wide>
              {/* newest first */}
              <div className="discard-history">
                {[...pile].reverse().map((c) => (
                  <Card key={c.id} card={c} size="sm" />
                ))}
              </div>
              <div className="discard-history-actions">
                <Button onClick={() => setShowDiscards(false)}>{t("table.close")}</Button>
              </div>
            </Modal>
            <div className="plays">
              {plays.length === 0 && (
                <span className="turn-note">
                  {view.current === view.you ? t("table.yourTurn") : t("table.theirTurn", { name: name(view.current) })}
                </span>
              )}
              {plays.map((p) => (
                <div key={p.key} className="play-slot" data-play-key={p.key} data-label={p.label}>
                  {p.from ? (
                    // Played as another card: the real card(s) underneath, what it became on top, see-through
                    <div
                      className="play-converted"
                      role="img"
                      aria-label={t("table.playedAs", { card: cardText(p.card), from: joinList(p.from.map(cardText)) })}
                      style={{ "--spare": p.from.length - 1 } as CSSProperties}
                    >
                      {p.from.slice(1, 3).map((c, n) => (
                        <div key={c.id} className="play-under" style={{ "--n": n + 1 } as CSSProperties} aria-hidden="true">
                          <Card card={c} size={tier.playSize} tip={false} />
                        </div>
                      ))}
                      <div className="play-real">
                        <Card card={p.from[0]} size={tier.playSize} />
                      </div>
                      <div className="play-as">
                        {/* hover it for the rules of what it was played as */}
                        <Card card={p.card} size={tier.playSize} />
                      </div>
                    </div>
                  ) : (
                    <Card card={p.card} size={tier.playSize} />
                  )}
                  <span className="play-by">{p.seat != null ? name(p.seat) : ""}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* The prompt floats over the table: a pill at the bottom, or the edict in the middle. */}
        <div
          className={`prompt-layer ${isEdict(req) ? "at-center" : ""}`}
          style={promptMax ? ({ "--prompt-max": `${promptMax}px` } as CSSProperties) : undefined}
        >
          {nuke ? null : (
            <ActionBar request={request} view={acting} sel={sel} setSel={setSel} name={actName} waitingText={waitingText} />
          )}
        </div>
        {/* Kim's Nuclear Threat: the stand-off takes over the screen (both players at once) */}
        {nuke && request && <NukeShowdown key={request.id} request={request} view={acting} name={actName} />}
      </div>

      <footer className={`dock ${showLog ? "" : "with-ticker"}`}>
        <div className="dock-self" data-seat={view.you}>
          {bubbles.get(view.you) && <span className="chat-bubble">{bubbles.get(view.you)!.text}</span>}
          {pops.get(view.you) && <EmotePop key={pops.get(view.you)!.key} event={pops.get(view.you)!} />}
          <Plaque
            player={me}
            name={nameOf(view.you)}
            variant="self"
            isYou
            {...seatProps(view.you)}
            offline={false}
            range={view.attack_range}
            equipPick={actor ? undefined : equipPick}
          />
        </div>
        <div className="dock-main">
          <div
            ref={handRef}
            className={`hand ${actor ? "acting" : ""}`}
            aria-label={actor ? t("test.botHand", { name: nameOf(actor.you) }) : t("table.hand")}
          >
            {actor && (
              <span className="acting-tag">
                {t("test.actingAs", { name: nameOf(actor.you), hero: heroName(view.players[actor.you].hero) })}
              </span>
            )}
            {handCards.length === 0 && <span className="turn-note">{t("table.noCards")}</span>}
            {/* A straight, sorted stack that spreads out from the pointer (layout.ts handRow). */}
            <div
              className="hand-row"
              style={{ width: row.width }}
              onMouseMove={(e) => setHandPointer(pointerAt(e))}
              onMouseLeave={() => setHandPointer(null)}
              // a finger on the hand spreads it just like a mouse over it (and holding a card shows its rules)
              onPointerDown={(e) => e.pointerType !== "mouse" && setHandPointer(pointerAt(e))}
              onPointerMove={(e) => e.pointerType !== "mouse" && setHandPointer(pointerAt(e))}
              onBlur={() => setHandPointer(null)}
            >
              {handCards.map(({ c }, i) => {
                const clickable = cardClickable(req, sel, c.id);
                const selected = sel.cards.includes(c.id) || (sel.mode?.type === "card" && sel.mode.cardId === c.id);
                return (
                  // The slot places the card in the stack; the card's own lift (picked) stays separate.
                  <span
                    key={c.id}
                    className={`hand-slot ${selected ? "is-selected" : ""}`}
                    style={{ left: row.lefts[i] }}
                    // keyboard focus spreads the stack there too (a click's focus doesn't move it)
                    onFocus={(e) => e.target.matches(":focus-visible") && setHandPointer(stripMiddle(i))}
                  >
                    <Card
                      card={c}
                      size="lg" /* (the width comes from the tier: --hand-w) */
                      clickable={clickable}
                      selected={selected}
                      dim={!!req && !clickable && req.kind !== "choose_hero"}
                      onClick={() => {
                        if (!req) return;
                        play("select");
                        setSel(clickCard(req, sel, c.id));
                      }}
                    />
                  </span>
                );
              })}
            </div>
          </div>
        </div>
        {!showLog && (
          <LogTicker
            log={log}
            name={(seat) => (seat == null ? "?" : nameOf(seat))}
            tab={miniTab}
            onTab={setMiniTab}
            chat={<ChatBox messages={chat} you={view.you} className="mini-chat" />}
            unread={unread}
            onOpen={() => {
              setTab(miniTab); // the full panel opens on the same tab
              setShowLog(true);
            }}
          />
        )}
      </footer>

      {/* The full log and chat: the whole right-hand column, top bar to bottom edge. */}
      <aside className={`log-panel ${showLog ? "open" : ""}`}>
        {tab === "log" ? (
          // Log lines are third-person sentences ("X draws 2"), so use real names there.
          <LogPanel log={log} name={(seat) => (seat == null ? "?" : nameOf(seat))} />
        ) : (
          <ChatBox messages={chat} you={view.you} inputRef={chatInput} className="side-chat" />
        )}
        {/* along the bottom, like the mini panel: Log | Chat, and back to the table */}
        <div className="side-foot">
          <div className="mini-tabs" role="tablist" aria-label={t("table.sidePanel")}>
            <button type="button" role="tab" aria-selected={tab === "log"} onClick={() => setTab("log")}>
              {t("table.logTab")}
            </button>
            <button type="button" role="tab" aria-selected={tab === "chat"} className="chat-tab" onClick={() => setTab("chat")}>
              {t("chat.title")}
              {unread > 0 && <span className="unread">{unread}</span>}
            </button>
          </div>
          <Button
            shape="pill"
            className="side-close"
            onClick={() => {
              setMiniTab(tab); // collapse to the same tab (log or chat)
              setShowLog(false);
            }}
          >
            {t("table.collapse")}
          </Button>
        </div>
      </aside>

      <Effects
        log={log}
        you={view.you}
        aimFrom={acting.you}
        aim={sel.targets}
        playSize={tier.playSize}
        nameOf={nameOf}
        hand={view.hand}
        sleepers={view.players.filter((p) => p.alive && (p.tokens?.asleep ?? 0) > 0).map((p) => p.seat)}
        heroOf={(seat) => heroName(view.players[seat]?.hero ?? "")}
      />
      {/* (your role card flips first: the hero pick opens once it's done) */}
      {req?.kind === "choose_hero" && !roleFlip.role && (
        <HeroPick
          req={req}
          role={me.role}
          isLordPick={lordSeat === view.you}
          lordHero={lordSeat != null ? view.players[lordSeat]?.hero : null}
          lordMaxHp={lordSeat != null ? view.players[lordSeat]?.max_hp : null}
        />
      )}
      {req?.kind === "arrange" && <Arrange key={request!.id} req={req} />}
      {roleFlip.role && <RoleReveal key={roleFlip.key} role={roleFlip.role} onDone={roleFlip.done} />}
      {view.result && hideResultFor !== resultKey && (
        <GameOver view={view} room={room} name={nameOf} onClose={() => setHideResultFor(resultKey)} />
      )}
      <Toasts toasts={net.toasts} />
    </div>
  );
}

export function Toasts({ toasts }: { toasts: { id: number; text: string }[] }) {
  return (
    <div className="toasts" role="status">
      {toasts.map((toast) => (
        <div key={toast.id} className="toast">
          {toast.text}
        </div>
      ))}
    </div>
  );
}
