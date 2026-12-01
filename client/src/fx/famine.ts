import { play } from "../sound";
import { fxSpeed } from "./stage";
import s from "./Famine.module.css";

/*
 * Mao's Great Famine: a drought falls on the table. A hot ochre haze settles over the board,
 * dry cracks split out across it from the middle, then each player who gets a Supply
 * Shortage has their hero card parched: it browns, cracks open from its centre and dust
 * blows off it. The skill's name is stamped in the middle, and it all fades as the
 * Supply Shortages land.
 *
 * Drawn on the effects layer (one SVG of crack paths over the whole table + CSS); the table
 * never moves.
 */

/** Length at speed 1 (ms). FAMINE_MS in server/net/pacing.py must match. */
export const FAMINE_MS = 2600;

const SVG = "http://www.w3.org/2000/svg";

function div(parent: Element, cls: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
}

interface Pt {
  x: number;
  y: number;
}

/**
 * Crack paths spreading out from `o`: `arms` jagged arms, each forking now and then. Every
 * path comes with how far from the origin it starts (0..1), so the cracks can grow outwards.
 */
export function crackPaths(o: Pt, arms: number, reach: number, rand: () => number = Math.random): { d: string; at: number; w: number }[] {
  const out: { d: string; at: number; w: number }[] = [];
  const grow = (from: Pt, angle: number, len: number, depth: number, at: number) => {
    let p = from;
    const pts = [p];
    let a = angle;
    let gone = 0;
    while (gone < len) {
      const step = 8 + rand() * 16;
      a += (rand() - 0.5) * 0.9; // jagged, but heading out
      p = { x: p.x + Math.cos(a) * step, y: p.y + Math.sin(a) * step };
      pts.push(p);
      gone += step;
      if (depth < 2 && rand() < 0.16) {
        const side = rand() < 0.5 ? -1 : 1;
        grow(p, a + side * (0.5 + rand() * 0.6), (len - gone) * (0.35 + rand() * 0.3), depth + 1, at + (gone / len) * (1 - at) * 0.9);
      }
    }
    out.push({ d: `M${pts.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(" L")}`, at, w: depth === 0 ? 2.6 : depth === 1 ? 1.7 : 1.1 });
  };
  for (let i = 0; i < arms; i++) {
    const angle = (i / arms) * Math.PI * 2 + (rand() - 0.5) * 0.7;
    grow(o, angle, reach * (0.65 + rand() * 0.35), 0, 0);
  }
  return out;
}

function addCracks(svg: SVGSVGElement, paths: { d: string; at: number; w: number }[], start: number, span: number): void {
  for (const c of paths) {
    for (const [cls, extra] of [
      [s.crackEdge, 1.6],
      [s.crack, 0],
    ] as const) {
      const p = document.createElementNS(SVG, "path");
      p.setAttribute("d", c.d);
      p.setAttribute("pathLength", "1");
      p.setAttribute("class", cls);
      p.style.strokeWidth = `${c.w + extra}px`;
      p.style.setProperty("--at", (start + c.at * span).toFixed(3)); // fraction of --life
      svg.appendChild(p);
    }
  }
}

export interface FamineShow {
  /** the players getting a Supply Shortage */
  targets: number[];
  /** the skill's name, stamped in the middle */
  title: string;
  zh: boolean;
}

export function famine(layer: HTMLElement, show: FamineShow): Promise<void> {
  const k = 1 / fxSpeed();
  const total = FAMINE_MS * k;
  const base = layer.getBoundingClientRect();
  const zoom = layer.offsetWidth ? base.width / layer.offsetWidth : 1; // the interface size
  const W = layer.offsetWidth || base.width;
  const H = layer.offsetHeight || base.height;
  play("boom");

  const root = div(layer, `${s.famine} famine-fx`);
  root.style.setProperty("--life", `${total}ms`);
  div(root, s.haze);
  div(root, s.sun);

  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", s.cracks);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width", String(W));
  svg.setAttribute("height", String(H));
  root.appendChild(svg);
  // the board splits from its middle...
  addCracks(svg, crackPaths({ x: W / 2, y: H * 0.45 }, 9, Math.max(W, H) * 0.55), 0.08, 0.42);

  // ...and each starving player's card dries out and splits from its centre
  show.targets.forEach((seat, i) => {
    const face = document.querySelector(`[data-seat="${seat}"]`)?.querySelector(".hero-face");
    const r = face?.getBoundingClientRect();
    if (!r || !r.width) return;
    const box = { x: (r.left - base.left) / zoom, y: (r.top - base.top) / zoom, w: r.width / zoom, h: r.height / zoom };
    const at = 0.22 + (i / Math.max(1, show.targets.length)) * 0.2;
    const parched = div(root, `${s.parched} famine-parched`);
    Object.assign(parched.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
    parched.style.setProperty("--at", at.toFixed(3));
    for (let d = 0; d < 5; d++) {
      const dust = div(parched, s.dust);
      dust.style.setProperty("--dx", `${(d - 2) * 0.22 * box.w}px`);
      dust.style.setProperty("--d", (d * 0.03).toFixed(3));
    }
    addCracks(svg, crackPaths({ x: box.x + box.w / 2, y: box.y + box.h / 2 }, 6, Math.max(box.w, box.h) * 0.62), at, 0.22);
    window.setTimeout(() => play("slam"), total * at);
  });

  const title = div(root, `${s.title} ${show.zh ? s.titleZh : ""} famine-title`);
  title.textContent = show.title;

  return new Promise((done) => {
    window.setTimeout(() => {
      root.remove();
      done();
    }, total);
  });
}
