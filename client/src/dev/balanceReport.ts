// A hero balance run as one self-contained HTML file (the balance page's "Download report"):
// every table size of the run (a switcher at the top: all sizes, 4 players, 5...), each with the
// summary, the hero table with edge bars, each hero's details and power chart (hexagon),
// click-to-sort columns, and the data itself (in a <script type="application/json">), so it
// opens anywhere, offline.

/** The power chart's six stats (per game): what each axis measures. Shared with the page. */
export const POWER = [
  { key: "kills", label: "Attack", hint: "kills" },
  { key: "avoided", label: "Defense", hint: "damage avoided (dodges, armor, Nullify on themselves)" },
  { key: "drawn", label: "IQ", hint: "cards drawn" },
  { key: "turns", label: "Endurance", hint: "rounds survived (turns taken)" },
  { key: "given", label: "Support", hint: "cards given to others" },
  { key: "healed", label: "Heal", hint: "HP healed" },
] as const;
export type PowerKey = (typeof POWER)[number]["key"];
export type PowerStats = Partial<Record<PowerKey, number>>;

/** Each stat's best value among `heroes`: the chart's outer ring. */
export function powerMax(heroes: PowerStats[]): Record<PowerKey, number> {
  const m = Object.fromEntries(POWER.map((a) => [a.key, 0])) as Record<PowerKey, number>;
  for (const h of heroes) for (const a of POWER) m[a.key] = Math.max(m[a.key], h[a.key] ?? 0);
  return m;
}

export interface ReportHero {
  id: string;
  name: string;
  kingdom: string;
  games: number;
  wins: number;
  win_rate: number;
  edge: number;
  edge_ci: number;
  by_role: Record<string, { games: number; wins: number }>;
  dealt: number;
  taken: number;
  kills: number;
  healed: number;
  avoided?: number;
  drawn?: number;
  given?: number;
  turns?: number;
  survived: number;
  died_turn: number | null;
  skills: { id: string; title: string; perGame: number; was?: number }[];
  /** edge in the compared run, if there is one */
  before?: number;
  /** the power stats in the compared run (the chart's dashed outline) */
  beforePower?: PowerStats;
}

/** One table size's results ("all" = every size together). */
export interface ReportView {
  key: string; // "all", "4", "5"...
  label: string; // "All sizes", "4 players"...
  games: number;
  sides: Record<string, number>;
  roles: { id: string; name: string; rate: number }[];
  players: Record<string, number>;
  errors: number[];
  capped: number;
  heroes: ReportHero[];
}

export interface Report {
  run: string;
  started: string;
  params: Record<string, unknown>;
  compareWith: string | null;
  views: ReportView[];
  /** the view shown when it opens (the one on screen when it was saved) */
  initial: string;
  generated: string;
}

const SIDE_LABEL: Record<string, string> = { lord: "Lord side", rebel: "Rebels", spy: "Spy", draw: "Draw", error: "Crashed" };
const SIDE_COLOR: Record<string, string> = { lord: "#b8352a", rebel: "#6b625a", spy: "#3f4a7a", draw: "#806457", error: "#f4b4a6" };
const KINGDOM: Record<string, string> = {
  wei: "#5b7bbd", shu: "#c5503f", wu: "#4f9a80", qun: "#b88d45", red: "#d42a4c", blue: "#2f6fe0", purple: "#8b4fc9",
};
const SCALE = 0.2; // edge bars span -20%..+20%

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const pct = (x: number, d = 1) => `${(100 * x).toFixed(d)}%`;
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${(100 * Math.abs(x)).toFixed(1)}`;

function edgeBar(edge: number, ci: number): string {
  const at = (x: number) => 50 + (50 * Math.max(-SCALE, Math.min(SCALE, x))) / SCALE;
  const sure = Math.abs(edge) > ci;
  const color = sure ? (edge > 0 ? "#46a383" : "#b8352a") : "#806457";
  const from = Math.min(at(0), at(edge));
  const w = Math.abs(at(edge) - at(0));
  const lo = at(edge - ci);
  const hi = at(edge + ci);
  return `<span class="bar"><span class="mid"></span><span class="fill" style="left:${from}%;width:${w}%;background:${color}"></span><span class="wh" style="left:${lo}%;width:${hi - lo}%"></span></span>`;
}

/** A hero's hexagon power chart, as SVG markup (the same drawing as the balance page's). */
export function powerSvg(h: PowerStats, max: Record<PowerKey, number>, color: string, was?: PowerStats): string {
  const R = 78;
  const C = 150;
  const CY = 112;
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / POWER.length;
  const pt = (i: number, r: number) => [C + r * Math.cos(angle(i)), CY + r * Math.sin(angle(i))];
  const frac = (x: PowerStats, k: PowerKey) => (max[k] > 0 ? Math.min(1, (x[k] ?? 0) / max[k]) : 0);
  const poly = (f: (i: number) => number) => POWER.map((_, i) => pt(i, f(i)).map((n) => n.toFixed(1)).join(",")).join(" ");
  const grid = [0.25, 0.5, 0.75, 1].map((f) => `<polygon points="${poly(() => R * f)}" class="pg"/>`).join("");
  const spokes = POWER.map((_, i) => {
    const [x, y] = pt(i, R);
    return `<line x1="${C}" y1="${CY}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="pg"/>`;
  }).join("");
  const shape = (x: PowerStats) => poly((i) => R * frac(x, POWER[i].key));
  const corners = POWER.map((a, i) => {
    const [x, y] = pt(i, R * frac(h, a.key));
    const [lx, ly] = pt(i, R + 16);
    const v = h[a.key] ?? 0;
    const tip = esc(`${a.label}: ${v.toFixed(2)} ${a.hint} per game${was ? ` (was ${(was[a.key] ?? 0).toFixed(2)})` : ""}`);
    const anchor = Math.abs(lx - C) < 4 ? "middle" : lx > C ? "start" : "end";
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="${color}" stroke="#24130f" stroke-width="2"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="12" fill="transparent"><title>${tip}</title></circle><text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="middle" class="pl"><title>${tip}</title>${a.label} <tspan class="pv">${v.toFixed(1)}</tspan></text>`;
  }).join("");
  const label = POWER.map((a) => `${a.label} ${(h[a.key] ?? 0).toFixed(2)}`).join(", ");
  return `<svg class="power" viewBox="0 0 300 224" role="img" aria-label="Power: ${esc(label)}">${grid}${spokes}${was ? `<polygon points="${shape(was)}" class="pw"/>` : ""}<polygon points="${shape(h)}" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>${corners}</svg>`;
}

/** One table size: its summary cards and hero table (hidden unless it's the one selected). */
function viewHtml(v: ReportView, r: Report, shown: boolean): string {
  const roleIds = v.roles.map((x) => x.id);
  const total = Math.max(1, v.games);
  const sides = Object.entries(v.sides).filter(([, n]) => n);
  const hasCompare = r.compareWith != null;
  const max = powerMax(v.heroes);
  const head = [
    `<th data-k="name" data-t="s">Hero</th>`,
    `<th data-k="games">Games</th>`,
    `<th data-k="win">Win</th>`,
    `<th data-k="edge" class="sorted desc">Edge</th>`,
    hasCompare ? `<th data-k="delta">Δ edge</th>` : "",
    ...v.roles.map((x) => `<th data-k="role_${esc(x.id)}">${esc(x.name)}</th>`),
    `<th data-k="dealt">Dmg</th>`,
    `<th data-k="taken">Taken</th>`,
    `<th data-k="kills">Kills</th>`,
    `<th data-k="alive">Alive</th>`,
  ].join("");

  const rows = v.heroes
    .map((h) => {
      const sure = Math.abs(h.edge) > h.edge_ci;
      const cls = sure ? (h.edge > 0 ? "up" : "down") : "unsure";
      const delta = h.before !== undefined ? h.edge - h.before : null;
      const color = KINGDOM[h.kingdom] ?? "#b88d45";
      const roleCells = roleIds
        .map((id) => {
          const rs = h.by_role[id];
          const val = rs?.games ? rs.wins / rs.games : -1;
          return `<td class="num" data-v="${val}">${rs?.games ? `${pct(val, 0)} <small>(${rs.games})</small>` : "<small>—</small>"}</td>`;
        })
        .join("");
      const skills = h.skills
        .map((sk) => `<li><span>${esc(sk.title)}</span><b>${sk.perGame.toFixed(2)}${sk.was !== undefined ? ` <small>(was ${sk.was.toFixed(2)})</small>` : ""}</b></li>`)
        .join("");
      const sortKeys = `data-name="${esc(h.name.toLowerCase())}" data-games="${h.games}" data-win="${h.win_rate}" data-edge="${h.edge}" data-delta="${delta ?? -99}" data-dealt="${h.dealt}" data-taken="${h.taken}" data-kills="${h.kills}" data-alive="${h.survived}" ${roleIds
        .map((id) => {
          const rs = h.by_role[id];
          return `data-role_${esc(id)}="${rs?.games ? rs.wins / rs.games : -1}"`;
        })
        .join(" ")}`;
      return `<tbody class="hero" ${sortKeys}>
<tr class="row"><td class="name"><i style="background:${color}"></i>${esc(h.name)}</td>
<td class="num">${h.games}</td><td class="num">${pct(h.win_rate)}</td>
<td>${edgeBar(h.edge, h.edge_ci)}<span class="${cls}">${signed(h.edge)} <small>±${(100 * h.edge_ci).toFixed(1)}</small></span></td>
${hasCompare ? `<td class="num ${delta == null ? "" : delta > 0 ? "up" : "down"}">${delta == null ? "—" : signed(delta)}</td>` : ""}
${roleCells}
<td class="num">${h.dealt.toFixed(2)}</td><td class="num">${h.taken.toFixed(2)}</td><td class="num">${h.kills.toFixed(2)}</td><td class="num">${pct(h.survived, 0)}</td></tr>
<tr class="more"><td colspan="99"><div class="morebody">
<div><h4>Power</h4>${powerSvg(h, max, color, h.beforePower)}<p class="muted">Each stat per game, against the best hero at it at this table size.</p></div>
<div><h4>Skill uses per game</h4><ul>${skills || "<li><span>(no skills)</span></li>"}</ul><p class="muted">Passive skills never "go off", so they show 0.</p></div>
<div><h4>Per game</h4><ul>
<li><span>Healing done</span><b>${h.healed.toFixed(2)}</b></li>
<li><span>Dies on turn (when they die)</span><b>${h.died_turn != null ? h.died_turn.toFixed(1) : "—"}</b></li>
<li><span>Wins / games</span><b>${h.wins} / ${h.games}</b></li>
${h.before !== undefined ? `<li><span>Edge in ${esc(r.compareWith)}</span><b>${signed(h.before)}</b></li>` : ""}
</ul></div></div></td></tr></tbody>`;
    })
    .join("\n");

  return `<section class="view" data-view="${esc(v.key)}"${shown ? "" : " hidden"}>
<div class="cards">
<div class="card"><h3>Winning side</h3><div class="sidebar">${sides.map(([k, n]) => `<span style="flex-grow:${n};background:${SIDE_COLOR[k] ?? "#806457"}"></span>`).join("")}</div>
<ul class="legend">${sides.map(([k, n]) => `<li><i style="background:${SIDE_COLOR[k] ?? "#806457"}"></i>${esc(SIDE_LABEL[k] ?? k)} ${pct(n / total)}</li>`).join("")}</ul></div>
<div class="card"><h3>Win rate by role</h3><ul class="rl">${v.roles.map((x) => `<li><span>${esc(x.name)}</span><b>${pct(x.rate)}</b></li>`).join("")}</ul></div>
<div class="card"><h3>Games</h3><p class="big">${v.games}</p><p class="muted">${Object.entries(v.players).map(([n, g]) => `${esc(n)}p ${g}`).join(" · ")}</p>
${v.errors.length || v.capped ? `<p class="warn">${v.errors.length ? `${v.errors.length} crashed (seeds ${v.errors.slice(0, 6).join(", ")}${v.errors.length > 6 ? "…" : ""}). ` : ""}${v.capped ? `${v.capped} hit the turn cap.` : ""}</p>` : ""}</div>
</div>
<div class="wrap"><table class="t"><thead><tr>${head}</tr></thead>
${rows}
</table></div>
</section>`;
}

export function reportHtml(r: Report): string {
  const hasCompare = r.compareWith != null;
  const first = r.views.some((v) => v.key === r.initial) ? r.initial : (r.views[0]?.key ?? "all");
  const paramText = [
    r.params.games !== undefined && `${r.params.games} games`,
    r.params.players && `${r.params.players} players`,
    r.params.seed !== undefined && `seed ${r.params.seed}`,
    r.params.level && `${r.params.level} bots`,
    r.params.battle && "Battle cards",
    Array.isArray(r.params.custom_cards) && r.params.custom_cards.length && `custom cards: ${r.params.custom_cards.join(", ")}`,
    Array.isArray(r.params.heroes) && r.params.heroes.length && `${r.params.heroes.length} heroes`,
  ]
    .filter(Boolean)
    .join(" · ");
  const picker =
    r.views.length > 1
      ? `<div class="sizes" role="group" aria-label="Table size">${r.views
          .map((v) => `<button type="button" data-show="${esc(v.key)}" aria-pressed="${v.key === first}">${esc(v.label)} <small>${v.games}</small></button>`)
          .join("")}</div>`
      : "";

  const data = JSON.stringify(r).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hero balance: ${esc(r.run)}</title>
<style>
:root{color-scheme:dark}
body{margin:0;padding:24px;background:#130908;color:#efe6d2;font:14px/1.45 Inter,"Noto Sans SC",system-ui,sans-serif}
h1{margin:0;font:700 30px Georgia,"Noto Serif SC",serif;color:#d9b36c}
.meta{color:#c4b293;margin:4px 0 16px}
.note{max-width:900px;color:#c4b293;margin:0 0 16px}
.sizes{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 16px}
.sizes button{font:600 13px Inter,sans-serif;color:#c4b293;background:#2e1813;border:1px solid rgba(201,163,90,.28);border-radius:999px;padding:5px 14px;cursor:pointer}
.sizes button:hover{color:#f6ecd8}
.sizes button[aria-pressed="true"]{color:#130908;background:#d9b36c;border-color:#d9b36c}
.sizes button[aria-pressed="true"] small{color:#3a2a12}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:16px}
.card{padding:12px;border-radius:8px;background:#2e1813;border:1px solid rgba(201,163,90,.28)}
.card h3{margin:0 0 8px;font:600 12px Inter,sans-serif;text-transform:uppercase;letter-spacing:.06em;color:#c4b293}
.sidebar{display:flex;height:14px;border-radius:7px;overflow:hidden;margin-bottom:8px}
.legend,.rl,.morebody ul{list-style:none;margin:0;padding:0}
.legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px}
.rl li,.morebody li{display:flex;justify-content:space-between;gap:12px;padding:2px 0;border-bottom:1px dashed rgba(201,163,90,.28)}
.big{font:700 30px Georgia,serif;margin:0}
.warn{color:#f4b4a6;font-size:12px}
.muted,small{color:#a8977a;font-size:12px}
.wrap{overflow-x:auto;background:#24130f;border:1px solid rgba(201,163,90,.28);border-radius:12px;padding:8px}
table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
th{position:sticky;top:0;background:#24130f;text-align:left;font-weight:600;color:#c4b293;padding:6px;border-bottom:1px solid rgba(201,163,90,.55);white-space:nowrap;cursor:pointer;user-select:none}
th:hover{color:#f6ecd8}th.sorted.desc::after{content:" ▼";font-size:9px}th.sorted.asc::after{content:" ▲";font-size:9px}
td{padding:5px 6px;border-bottom:1px solid rgba(201,163,90,.12);white-space:nowrap}
.row{cursor:pointer}.row:hover td{background:rgba(217,179,108,.06)}
.name{font-weight:600;color:#f6ecd8}.name i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:8px}
.num{text-align:right}.up{color:#c4f0da}.down{color:#f4b4a6}.unsure{color:#c4b293}
.bar{position:relative;display:inline-block;width:110px;height:14px;margin-right:8px;vertical-align:middle;border-radius:3px;background:rgba(255,255,255,.04)}
.mid{position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#a8977a}
.fill{position:absolute;top:3px;bottom:3px;border-radius:2px}
.wh{position:absolute;top:6px;height:2px;background:#f6ecd8;opacity:.7}
.wh::before,.wh::after{content:"";position:absolute;top:-3px;width:1px;height:8px;background:inherit}.wh::before{left:0}.wh::after{right:0}
.more{display:none}.hero.open .more{display:table-row}.hero.open .row td{background:rgba(217,179,108,.1)}
.more td{background:rgba(0,0,0,.18);white-space:normal}
.morebody{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:24px;max-width:1000px;padding:8px 8px 12px}
.morebody h4{margin:0 0 6px;font:600 12px Inter,sans-serif;color:#d9b36c}
.power{display:block;width:100%;max-width:320px;overflow:visible}
.pg{fill:none;stroke:rgba(201,163,90,.28);stroke-width:1}
.pw{fill:none;stroke:#a8977a;stroke-width:1.5;stroke-dasharray:4 3}
.pl{fill:#efe6d2;font:600 11px Inter,sans-serif}.pv{fill:#a8977a;font-weight:400}
footer{margin-top:16px;color:#a8977a;font-size:12px}
</style></head><body>
<h1>Hero balance: ${esc(r.run)}</h1>
<p class="meta">${esc(paramText)}${r.started ? ` · run ${esc(r.started)}` : ""}${hasCompare ? ` · compared with ${esc(r.compareWith)}` : ""}</p>
<p class="note"><b>Edge</b> is how much more (or less) often a hero won than the average player in the same roles; the whisker is its 95% margin, so a bar whose whisker crosses the middle line could just be luck (grey). Pick a table size above the results. Click a column to sort it, a hero for their details and power chart.</p>
${picker}
${r.views.map((v) => viewHtml(v, r, v.key === first)).join("\n")}
<footer>Exported from the hero balance page on ${esc(r.generated)}. The data is in this file (script#data).</footer>
<script type="application/json" id="data">${data}</script>
<script>
(function(){
  document.addEventListener("click",function(e){
    var b=e.target.closest("[data-show]");
    if(b){var k=b.dataset.show;
      [].forEach.call(document.querySelectorAll("section.view"),function(s){s.hidden=s.dataset.view!==k;});
      [].forEach.call(document.querySelectorAll("[data-show]"),function(x){x.setAttribute("aria-pressed",String(x===b));});
      return;}
    var t=e.target.closest("table.t");if(!t)return;
    var th=e.target.closest("th");
    if(th){var k2=th.dataset.k,cur=t.dataset.cur||"edge",dir=+(t.dataset.dir||-1);
      dir=k2===cur?-dir:(th.dataset.t==="s"?1:-1);t.dataset.cur=k2;t.dataset.dir=dir;
      var bodies=[].slice.call(t.tBodies);
      bodies.sort(function(a,c){var x=a.dataset[k2],y=c.dataset[k2];
        if(th.dataset.t!=="s"){x=+x;y=+y;}return (x<y?-1:x>y?1:0)*dir;});
      bodies.forEach(function(x){t.appendChild(x);});
      [].forEach.call(t.querySelectorAll("th"),function(h){h.classList.remove("sorted","asc","desc");});
      th.classList.add("sorted",dir===1?"asc":"desc");return;}
    var row=e.target.closest("tr.row");if(row)row.parentNode.classList.toggle("open");
  });
})();
</script>
</body></html>
`;
}
