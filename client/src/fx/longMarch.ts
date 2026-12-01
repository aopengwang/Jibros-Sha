import { play } from "../sound";
import { fxSpeed } from "./stage";
import s from "./LongMarch.module.css";

/*
 * Mao's Long March milestones: a map of China pops up over the table, with the route of the
 * march snaking from Ruijin in Jiangxi to northern Shaanxi. Each milestone (every 5,000 li)
 * marches the dotted line another fifth of the way: the part already marched shows at once,
 * then the new fifth draws itself behind a red star. At 25,000 li the line arrives; two more
 * arrows sweep in (the other two armies joining the Grand Reunion), and rays of light burst
 * from the destination.
 *
 * Drawn on the effects layer (one inline SVG + CSS; the star is moved along the route by
 * script); the table never moves. The map is a simplified outline, for show, not geography.
 */

/** Lengths at speed 1 (ms). MARCH_MS / REUNION_MS in server/net/pacing.py must match. */
export const LONG_MARCH = { march: 3200, reunion: 4400 } as const;
/** When the line draws (fractions of the whole length), for a march and for the reunion: a
 *  quick march, then the milestone's name holds the stage. */
const DRAW = { march: [0.12, 0.34], reunion: [0.08, 0.24] } as const;

const SVG = "http://www.w3.org/2000/svg";

/** lon/lat -> map units (a plain equirectangular projection: 10 units a degree). */
const P = (lon: number, lat: number): [number, number] => [(lon - 73) * 10, (54 - lat) * 10];

// A rough outline of China (lon, lat), clockwise from the far west.
const OUTLINE: [number, number][] = [
  [73.5, 39.5], [75, 37], [78, 35.5], [79, 32.5], [81, 30], [85, 28.2], [88, 27.9], [89, 28.1],
  [92, 27.8], [95, 29], [97.5, 28.2], [98.6, 27], [98, 24.5], [99.5, 22.1], [101.5, 21.2],
  [103, 22.6], [106.5, 22.4], [108, 21.5], [109.7, 21.5], [110.5, 20.3], [111, 21.5], [113.5, 22.2],
  [116, 22.9], [117.5, 23.7], [119.5, 25.5], [120.5, 27.5], [122, 29.5], [121.8, 31], [120.8, 32.5],
  [119.3, 34.7], [120.3, 36], [122.5, 37.2], [121, 37.8], [119, 37.2], [118, 38.5], [117.7, 39],
  [119.5, 39.9], [121.5, 40.9], [122.2, 40.4], [121.2, 39], [124.3, 39.9], [126, 41], [128, 41.9],
  [130.5, 42.6], [131, 44.8], [133, 45], [135, 48.4], [132, 47.7], [130.5, 48.9], [127.5, 49.8],
  [126, 52.8], [123.5, 53.5], [121, 53.2], [119.5, 50], [117.8, 49.5], [116, 47.9], [119.7, 47.1],
  [118, 46.7], [115.5, 45.4], [112, 45.1], [111, 43.5], [108, 42.5], [105, 41.6], [101, 42.5],
  [96.3, 42.7], [95.3, 44.3], [91, 45], [90.8, 46.8], [88, 48.4], [87, 49.1], [85.7, 47.1],
  [82.8, 47.2], [80.2, 45], [80, 42], [76.6, 40.4],
];
const HAINAN: [number, number][] = [[108.6, 19.2], [109.6, 18.2], [110.8, 18.6], [111, 19.8], [110.1, 20.1], [108.7, 19.8]];
const TAIWAN: [number, number][] = [[120.1, 23.2], [121, 21.9], [121.9, 24.6], [121.5, 25.3], [120.7, 24.6]];

// The march: Ruijin, across the Xiang River, the Chishui crossings round Zunyi, the Jinsha at
// Jiaopingdu, Luding, the snow mountains and grasslands, on to Wuqi in northern Shaanxi.
const ROUTE: [number, number][] = [
  [116.0, 25.9], [114.4, 25.1], [112.6, 25.5], [111.1, 25.9], [109.6, 26.2], [108.1, 26.6],
  [106.9, 27.7], [105.8, 28.4], [106.3, 27.9], [105.7, 28.2], [106.5, 27.4], [106.4, 26.4],
  [104.6, 25.5], [103.2, 25.7], [102.4, 26.1], [102.2, 27.9], [102.2, 29.9], [102.7, 30.8],
  [102.4, 31.6], [102.9, 33.0], [103.8, 34.0], [104.6, 35.2], [106.2, 35.6], [108.2, 36.9],
];
// The other two armies of the Grand Reunion: from western Hunan, and from northern Sichuan.
const SECOND_ARMY: [number, number][] = [[110.2, 29.4], [107.6, 29.6], [105.2, 31.2], [104.8, 33.8], [106.6, 35.9], [108.0, 36.7]];
const FOURTH_ARMY: [number, number][] = [[107.2, 31.9], [104.4, 31.2], [101.6, 32.4], [102.6, 34.6], [105.6, 36.4], [107.9, 36.95]];

const poly = (pts: [number, number][]) => `M${pts.map(([lo, la]) => P(lo, la).map((v) => v.toFixed(1)).join(" ")).join(" L")}Z`;

/** A smooth curve through the points (Catmull-Rom as cubic Béziers). */
function smooth(pts: [number, number][]): string {
  const q = pts.map(([lo, la]) => P(lo, la));
  let d = `M${q[0][0].toFixed(1)} ${q[0][1].toFixed(1)}`;
  for (let i = 0; i < q.length - 1; i++) {
    const [p0, p1, p2, p3] = [q[i - 1] ?? q[i], q[i], q[i + 1], q[i + 2] ?? q[i + 1]];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1.map((v) => v.toFixed(1)).join(" ")} ${c2.map((v) => v.toFixed(1)).join(" ")} ${p2.map((v) => v.toFixed(1)).join(" ")}`;
  }
  return d;
}

function el<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attrs: Record<string, string> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent.appendChild(e);
  return e;
}

function div(parent: Element, cls: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
}

const STAR = "M0 -9 L2.6 -2.8 L9.2 -2.8 L3.9 1.2 L5.9 7.6 L0 3.6 L-5.9 7.6 L-3.9 1.2 L-9.2 -2.8 L-2.6 -2.8 Z";

export interface MarchShow {
  /** Li tokens now (1-5): the line reaches n fifths of the way */
  n: number;
  /** heading: "The Long March" */
  title: string;
  /** "5,000 li" */
  li: string;
  /** the milestone's name ("the Xiang River Breakout"), under the map as the line arrives */
  place: string;
  /** what it does, under its name */
  effect?: string;
  start: string;
  end: string;
  zh: boolean;
}

let seq = 0;

export function longMarch(layer: HTMLElement, show: MarchShow): Promise<void> {
  const k = 1 / fxSpeed();
  const n = Math.max(1, Math.min(5, show.n));
  const reunion = n === 5;
  const total = (reunion ? LONG_MARCH.reunion : LONG_MARCH.march) * k;
  const [drawFrom, drawTo] = reunion ? DRAW.reunion : DRAW.march;
  const id = `lm${++seq}`;
  play("turn");

  const root = div(layer, `${s.march} ${reunion ? s.reunion : ""} long-march-fx`);
  root.style.setProperty("--life", `${total}ms`);
  div(root, s.backdrop);
  const panel = div(root, s.panel);
  const head = div(panel, s.head);
  div(head, `${s.title} ${show.zh ? s.zh : ""}`).textContent = show.title;
  div(head, s.li).textContent = show.li;

  const svg = el(div(panel, s.map), "svg", { viewBox: "0 -10 620 380", class: s.svg });
  // the milestone, under the map: it stamps in as the line reaches its mark
  const caption = div(panel, s.caption);
  caption.style.setProperty("--at", String(drawTo));
  div(caption, `${s.place} ${show.zh ? s.zh : ""}`).textContent = show.place;
  if (show.effect) div(caption, s.effect).textContent = show.effect;
  const defs = el(svg, "defs");
  for (const [suffix, colour] of [["a", "#d98a12"], ["b", "#2f6fb0"]]) {
    const arrow = el(defs, "marker", { id: `${id}${suffix}`, viewBox: "0 0 10 10", refX: "5", refY: "5", markerWidth: "4", markerHeight: "4", orient: "auto" });
    el(arrow, "path", { d: "M0 0 L10 5 L0 10 Z", fill: colour });
  }
  const ray = el(defs, "radialGradient", { id: `${id}r` });
  el(ray, "stop", { offset: "0", "stop-color": "#fff4c2", "stop-opacity": "0.95" });
  el(ray, "stop", { offset: "1", "stop-color": "#ffcf4a", "stop-opacity": "0" });

  el(svg, "path", { d: poly(OUTLINE), class: s.land });
  el(svg, "path", { d: poly(HAINAN), class: s.land });
  el(svg, "path", { d: poly(TAIWAN), class: s.land });

  const routeD = smooth(ROUTE);
  el(svg, "path", { d: routeD, class: s.ghost }); // the way still to go, faint
  // the route marched so far: a dotted line, uncovered by a mask that grows along it
  const mask = el(defs, "mask", { id: `${id}m`, maskUnits: "userSpaceOnUse", x: "-20", y: "-30", width: "660", height: "420" });
  const reveal = el(mask, "path", { d: routeD, class: s.reveal, pathLength: "1" });
  el(svg, "path", { d: routeD, class: s.route, mask: `url(#${id}m)` });

  // the five milestones along the way
  const routePath = el(svg, "path", { d: routeD, fill: "none", stroke: "none" });
  const len = routePath.getTotalLength();
  const dots: SVGCircleElement[] = [];
  for (let i = 1; i <= 5; i++) {
    const pt = routePath.getPointAtLength((len * i) / 5);
    const c = el(svg, "circle", { cx: pt.x.toFixed(1), cy: pt.y.toFixed(1), r: "4.5", class: i < n ? `${s.stop} ${s.stopDone}` : s.stop });
    dots.push(c);
  }
  const [sx, sy] = P(...ROUTE[0]);
  const [ex, ey] = P(...ROUTE[ROUTE.length - 1]);
  el(svg, "circle", { cx: String(sx), cy: String(sy), r: "5", class: s.home });
  const startLabel = el(svg, "text", { x: String(sx + 9), y: String(sy + 5), class: s.label });
  startLabel.textContent = show.start;
  const endLabel = el(svg, "text", { x: String(ex + 10), y: String(ey - 6), class: s.label });
  endLabel.textContent = show.end;

  // the reunion: two more armies arrive, then rays from the destination
  if (reunion) {
    for (const [pts, cls, head] of [
      [SECOND_ARMY, s.armyA, "a"],
      [FOURTH_ARMY, s.armyB, "b"],
    ] as const) {
      const army = el(svg, "path", { d: smooth(pts as [number, number][]), class: `${s.army} ${cls}`, pathLength: "1" });
      army.addEventListener("animationend", () => army.setAttribute("marker-end", `url(#${id}${head})`)); // (head on arrival)
    }
    // (the destination is placed by the outer group; CSS scales and spins the inner ones about it)
    const at = el(svg, "g", { transform: `translate(${ex} ${ey})` });
    const burst = el(at, "g", { class: s.rays });
    const spin = el(burst, "g", { class: s.raysSpin });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const w = 0.09;
      const R = 150;
      const pts = [
        [0, 0],
        [Math.cos(a - w) * R, Math.sin(a - w) * R],
        [Math.cos(a + w) * R, Math.sin(a + w) * R],
      ];
      el(spin, "path", { d: `M${pts.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join(" L")}Z`, fill: `url(#${id}r)` });
    }
    el(burst, "circle", { r: "16", class: s.sunCore });
  }

  const star = el(svg, "path", { d: STAR, class: s.star });

  // March the star (and the mask) along the new fifth of the route.
  const from = (n - 1) / 5;
  const to = n / 5;
  const place = (f: number) => {
    reveal.style.strokeDashoffset = String(1 - f);
    const pt = routePath.getPointAtLength(len * f);
    star.setAttribute("transform", `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
  };
  place(from);
  const t0 = performance.now();
  let raf = 0;
  let reached = false;
  const tick = (now: number) => {
    const x = Math.min(1, Math.max(0, ((now - t0) / total - drawFrom) / (drawTo - drawFrom)));
    const eased = x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
    place(from + (to - from) * eased);
    if (x >= 1 && !reached) {
      reached = true;
      dots[n - 1]?.classList.add(s.stopDone, s.stopNow);
      play(reunion ? "auraBig" : "judgeHit");
    }
    if (x < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return new Promise((done) => {
    window.setTimeout(() => {
      cancelAnimationFrame(raf);
      root.remove();
      done();
    }, total);
  });
}
