// A hero balance run as one self-contained HTML file (the balance page's "Download report"):
// the summary, the hero table with edge bars, each hero's details, click-to-sort columns, and
// the data itself (in a <script type="application/json">), so it opens anywhere, offline.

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
  survived: number;
  died_turn: number | null;
  skills: { id: string; title: string; perGame: number; was?: number }[];
  /** edge in the compared run, if there is one */
  before?: number;
}

export interface Report {
  run: string;
  started: string;
  params: Record<string, unknown>;
  tableSize: string; // "All sizes" or "5 players"
  compareWith: string | null;
  games: number;
  sides: Record<string, number>;
  roles: { id: string; name: string; rate: number }[];
  players: Record<string, number>;
  errors: number[];
  capped: number;
  heroes: ReportHero[];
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

export function reportHtml(r: Report): string {
  const roleIds = r.roles.map((x) => x.id);
  const total = Math.max(1, r.games);
  const sides = Object.entries(r.sides).filter(([, n]) => n);
  const hasCompare = r.compareWith != null;
  const paramText = [
    `${r.params.games ?? r.games} games`,
    r.params.players && `${r.params.players} players`,
    r.params.seed !== undefined && `seed ${r.params.seed}`,
    r.params.level && `${r.params.level} bots`,
    r.params.battle && "Battle cards",
    Array.isArray(r.params.heroes) && r.params.heroes.length && `${r.params.heroes.length} heroes`,
  ]
    .filter(Boolean)
    .join(" · ");

  const head = [
    `<th data-k="name" data-t="s">Hero</th>`,
    `<th data-k="games">Games</th>`,
    `<th data-k="win">Win</th>`,
    `<th data-k="edge" class="sorted desc">Edge</th>`,
    hasCompare ? `<th data-k="delta">Δ edge</th>` : "",
    ...r.roles.map((x) => `<th data-k="role_${esc(x.id)}">${esc(x.name)}</th>`),
    `<th data-k="dealt">Dmg</th>`,
    `<th data-k="taken">Taken</th>`,
    `<th data-k="kills">Kills</th>`,
    `<th data-k="alive">Alive</th>`,
  ].join("");

  const rows = r.heroes
    .map((h) => {
      const sure = Math.abs(h.edge) > h.edge_ci;
      const cls = sure ? (h.edge > 0 ? "up" : "down") : "unsure";
      const delta = h.before !== undefined ? h.edge - h.before : null;
      const roleCells = roleIds
        .map((id) => {
          const rs = h.by_role[id];
          const v = rs?.games ? rs.wins / rs.games : -1;
          return `<td class="num" data-v="${v}">${rs?.games ? `${pct(v, 0)} <small>(${rs.games})</small>` : "<small>—</small>"}</td>`;
        })
        .join("");
      const skills = h.skills
        .map((s) => `<li><span>${esc(s.title)}</span><b>${s.perGame.toFixed(2)}${s.was !== undefined ? ` <small>(was ${s.was.toFixed(2)})</small>` : ""}</b></li>`)
        .join("");
      const sortKeys = `data-name="${esc(h.name.toLowerCase())}" data-games="${h.games}" data-win="${h.win_rate}" data-edge="${h.edge}" data-delta="${delta ?? -99}" data-dealt="${h.dealt}" data-taken="${h.taken}" data-kills="${h.kills}" data-alive="${h.survived}" ${roleIds.map((id) => { const rs = h.by_role[id]; return `data-role_${esc(id)}="${rs?.games ? rs.wins / rs.games : -1}"`; }).join(" ")}`;
      return `<tbody class="hero" ${sortKeys}>
<tr class="row"><td class="name"><i style="background:${KINGDOM[h.kingdom] ?? "#b88d45"}"></i>${esc(h.name)}</td>
<td class="num">${h.games}</td><td class="num">${pct(h.win_rate)}</td>
<td>${edgeBar(h.edge, h.edge_ci)}<span class="${cls}">${signed(h.edge)} <small>±${(100 * h.edge_ci).toFixed(1)}</small></span></td>
${hasCompare ? `<td class="num ${delta == null ? "" : delta > 0 ? "up" : "down"}">${delta == null ? "—" : signed(delta)}</td>` : ""}
${roleCells}
<td class="num">${h.dealt.toFixed(2)}</td><td class="num">${h.taken.toFixed(2)}</td><td class="num">${h.kills.toFixed(2)}</td><td class="num">${pct(h.survived, 0)}</td></tr>
<tr class="more"><td colspan="99"><div class="morebody">
<div><h4>Skill uses per game</h4><ul>${skills || "<li><span>(no skills)</span></li>"}</ul><p class="muted">Passive skills never "go off", so they show 0.</p></div>
<div><h4>Per game</h4><ul>
<li><span>Healing done</span><b>${h.healed.toFixed(2)}</b></li>
<li><span>Dies on turn (when they die)</span><b>${h.died_turn != null ? h.died_turn.toFixed(1) : "—"}</b></li>
<li><span>Wins / games</span><b>${h.wins} / ${h.games}</b></li>
${h.before !== undefined ? `<li><span>Edge in ${esc(r.compareWith)}</span><b>${signed(h.before)}</b></li>` : ""}
</ul></div></div></td></tr></tbody>`;
    })
    .join("\n");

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
.morebody{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:24px;max-width:760px;padding:8px 8px 12px}
.morebody h4{margin:0 0 6px;font:600 12px Inter,sans-serif;color:#d9b36c}
footer{margin-top:16px;color:#a8977a;font-size:12px}
</style></head><body>
<h1>Hero balance: ${esc(r.run)}</h1>
<p class="meta">${esc(paramText)}${r.started ? ` · run ${esc(r.started)}` : ""} · ${esc(r.tableSize)}${hasCompare ? ` · compared with ${esc(r.compareWith)}` : ""}</p>
<p class="note"><b>Edge</b> is how much more (or less) often a hero won than the average player in the same roles; the whisker is its 95% margin, so a bar whose whisker crosses the middle line could just be luck (grey). Click a column to sort it, a hero for their details.</p>
<div class="cards">
<div class="card"><h3>Winning side</h3><div class="sidebar">${sides.map(([k, n]) => `<span style="flex-grow:${n};background:${SIDE_COLOR[k] ?? "#806457"}"></span>`).join("")}</div>
<ul class="legend">${sides.map(([k, n]) => `<li><i style="background:${SIDE_COLOR[k] ?? "#806457"}"></i>${esc(SIDE_LABEL[k] ?? k)} ${pct(n / total)}</li>`).join("")}</ul></div>
<div class="card"><h3>Win rate by role</h3><ul class="rl">${r.roles.map((x) => `<li><span>${esc(x.name)}</span><b>${pct(x.rate)}</b></li>`).join("")}</ul></div>
<div class="card"><h3>Games</h3><p class="big">${r.games}</p><p class="muted">${Object.entries(r.players).map(([n, g]) => `${esc(n)}p ${g}`).join(" · ")}</p>
${r.errors.length || r.capped ? `<p class="warn">${r.errors.length ? `${r.errors.length} crashed (seeds ${r.errors.slice(0, 6).join(", ")}${r.errors.length > 6 ? "…" : ""}). ` : ""}${r.capped ? `${r.capped} hit the turn cap.` : ""}</p>` : ""}</div>
</div>
<div class="wrap"><table id="t"><thead><tr>${head}</tr></thead>
${rows}
</table></div>
<footer>Exported from the hero balance page on ${esc(r.generated)}. The data is in this file (script#data).</footer>
<script type="application/json" id="data">${data}</script>
<script>
(function(){
  var t=document.getElementById("t"),cur="edge",dir=-1;
  t.addEventListener("click",function(e){
    var th=e.target.closest("th");
    if(th){var k=th.dataset.k;dir=k===cur?-dir:(th.dataset.t==="s"?1:-1);cur=k;
      var bodies=[].slice.call(t.tBodies);
      bodies.sort(function(a,b){var x=a.dataset[k],y=b.dataset[k];
        if(th.dataset.t!=="s"){x=+x;y=+y;}return (x<y?-1:x>y?1:0)*dir;});
      bodies.forEach(function(b){t.appendChild(b);});
      [].forEach.call(t.querySelectorAll("th"),function(h){h.classList.remove("sorted","asc","desc");});
      th.classList.add("sorted",dir===1?"asc":"desc");return;}
    var row=e.target.closest("tr.row");if(row)row.parentNode.classList.toggle("open");
  });
})();
</script>
</body></html>
`;
}
