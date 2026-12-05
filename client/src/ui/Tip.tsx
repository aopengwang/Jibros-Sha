import * as T from "@radix-ui/react-tooltip";
import { useEffect, useRef, useState, type PointerEvent, type ReactElement, type ReactNode, type SyntheticEvent } from "react";
import s from "./Tip.module.css";

/** Wrap the app once so tooltips share timing (hovering from one to the next is instant). */
export function TipProvider({ children }: { children: ReactNode }) {
  return (
    <T.Provider delayDuration={300} skipDelayDuration={200}>
      {children}
    </T.Provider>
  );
}

/** How long a finger must rest on something to show its tooltip (touch screens: hover). */
export const HOLD_MS = 450;
const SLOP = 10; // px a finger may wander while holding

/**
 * A rules tooltip. `children` must be a single DOM element (it becomes the trigger).
 * With a mouse it opens on hover. On a touch screen, holding a finger on it does the same:
 * it opens after HOLD_MS, stays open once the finger lifts, and the next touch anywhere
 * closes it. That hold isn't a tap (a held card isn't selected or played).
 */
export function Tip({ content, children, side = "top" }: { content: ReactNode; children: ReactElement; side?: "top" | "bottom" | "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const [held, setHeld] = useState(false); // opened by a long press (not hover)
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const swallowClick = useRef(false);

  const cancel = () => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);
  // A long-pressed tip stays up until the next touch anywhere.
  useEffect(() => {
    if (!held) return;
    const close = (e: Event) => {
      // (touching or scrolling the tip itself: a long one scrolls, it doesn't close)
      if (e.target instanceof Element && e.target.closest("[data-tip-scroll]")) return;
      setHeld(false);
      setOpen(false);
    };
    // (from the next event loop turn: not the very touch that opened it)
    const id = window.setTimeout(() => {
      document.addEventListener("pointerdown", close, true);
      window.addEventListener("scroll", close, true);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("pointerdown", close, true);
      window.removeEventListener("scroll", close, true);
    };
  }, [held]);

  if (content == null || content === false) return children;

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    cancel();
    swallowClick.current = false;
    start.current = { x: e.clientX, y: e.clientY };
    timer.current = window.setTimeout(() => {
      timer.current = null;
      swallowClick.current = true; // the lift that ends this hold isn't a tap
      setHeld(true);
      setOpen(true);
    }, HOLD_MS);
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = start.current;
    if (timer.current != null && p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP) cancel();
  };
  const onClickCapture = (e: SyntheticEvent) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  };
  const onContextMenu = (e: SyntheticEvent) => {
    if (swallowClick.current || timer.current != null) e.preventDefault(); // (Android's long-press menu)
  };

  return (
    <T.Root
      open={open}
      // (Radix closes on any press of the trigger: a held tip stays until the next touch)
      onOpenChange={(o) => {
        if (!o && held) return;
        setOpen(o);
      }}
    >
      <T.Trigger
        asChild
        data-tip=""
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onClickCapture={onClickCapture}
        onContextMenu={onContextMenu}
      >
        {children}
      </T.Trigger>
      <T.Portal>
        <T.Content side={side} sideOffset={6} collisionPadding={10} className={s.tip}>
          {/* a long tip (a hero with long skills, in English) scrolls inside */}
          <div className={s.scroll} data-tip-scroll="">
            {content}
          </div>
          <T.Arrow className={s.arrow} width={12} height={6} />
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

/** Standard tooltip body: a title line, optional tags, rules text. */
export function TipBody({ title, tags, text }: { title: ReactNode; tags?: string[]; text?: ReactNode }) {
  return (
    <div className={s.body}>
      <div className={s.head}>
        <span className={s.title}>{title}</span>
        {tags?.map((t) => (
          <span key={t} className={s.tag}>
            {t}
          </span>
        ))}
      </div>
      {text && <div className={s.text}>{text}</div>}
    </div>
  );
}
