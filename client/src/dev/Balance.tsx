// Hero balance (developer tool): /?balance. Starts bot-only runs on the server (server/net/
// balance.py, the same as `python -m tools.balance`), shows their progress, and each hero's
// results: win rate by role and "edge" (wins above the average for the roles played), with
// its 95% margin. Compare two runs to see what a change did. English only, like the other
// developer tools; it only works on the machine running the server (localhost).
import { useCallback, useEffect, useMemo, useState } from "react";
import { heroInfo, heroName, loadContent, roleName, skillTitle, useContent } from "../content";
import { HeroPoolPicker } from "../components/HeroPool";
import { CardPoolPicker } from "../components/CardPool";
import { Button } from "../ui/Button";
import s from "./Balance.module.css";
import { POWER, type PowerKey, powerMax as bestOf, type Report, type ReportView, reportHtml } from "./balanceReport";

interface RoleStat {
  games: number;
  wins: number;
}
interface HeroStat {
  id: string;
  games: number;
  wins: number;
  win_rate: number;
  edge: number;
  edge_ci: number;
  by_role: Record<string, RoleStat>;
  dealt: number;
  taken: number;
  kills: number;
  healed: number;
  /** (power chart: harm avoided, cards drawn, cards given, turns taken; per game. 0 in older runs) */
  avoided?: number;
  drawn?: number;
  given?: number;
  turns?: number;
  survived: number;
  died_turn: number | null;
  skills: Record<string, number>;
}
interface Stats {
  games: number;
  sides: Record<string, number>;
  errors: number[];
  capped: number;
  players: Record<string, number>;
  roles: Record<string, RoleStat & { rate: number }>;
  heroes: HeroStat[];
}
interface Params {
  games?: number;
  players?: string;
  seed?: number;
  level?: string;
  battle?: boolean;
  custom_cards?: string[];
  heroes?: string[];
  started?: string;
}
interface RunInfo {
  name: string;
  params: Params;
  started: string;
  games: number;
  done: number;
  status: string;
}
interface RunDetail {
  name: string;
  params: Params;
  status: string;
  done: number;
  games: number;
  stats: Stats | null;
  error?: string | null;
}

const ROLES = ["lord", "loyalist", "rebel", "spy"] as const;
const SIDES = ["lord", "rebel", "spy", "draw", "error"] as const;
const SIDE_LABEL: Record<string, string> = { lord: "Lord side", rebel: "Rebels", spy: "Spy", draw: "Draw", error: "Crashed" };
const EDGE_SCALE = 0.2; // the edge bar spans -20%..+20%

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  if (!r.ok) {
    let msg = `${r.status}`;
    try {
      msg = (await r.json()).detail ?? msg;
    } catch {
      /* (not JSON) */
    }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}

const pct = (x: number, digits = 1) => `${(100 * x).toFixed(digits)}%`;
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${(100 * Math.abs(x)).toFixed(1)}`;

type SortKey = "edge" | "win" | "games" | "name" | "dealt" | "taken" | "kills" | "survived" | "delta" | (typeof ROLES)[number];

export default function Balance() {
  const content = useContent();
  useEffect(() => {
    loadContent();
  }, []);
  const allHeroes = content.heroes;

  // ---- runs
  const [runs, setRuns] = useState<RunInfo[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [compare, setCompare] = useState<string>("");
  const [players, setPlayers] = useState<string>("");
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [compareDetail, setCompareDetail] = useState<RunDetail | null>(null);

  const refreshRuns = useCallback(async () => {
    try {
      const list = await api<RunInfo[]>("/api/balance/runs");
      setRuns(list);
      setListError(null);
      setSelected((cur) => cur ?? list[0]?.name ?? null);
    } catch (e) {
      setListError(String((e as Error).message));
    }
  }, []);
  useEffect(() => {
    void refreshRuns();
  }, [refreshRuns]);
  const anyRunning = runs.some((r) => r.status === "running");
  useEffect(() => {
    if (!anyRunning) return;
    const id = window.setInterval(() => void refreshRuns(), 1500);
    return () => window.clearInterval(id);
  }, [anyRunning, refreshRuns]);

  const q = players ? `?players=${players}` : "";
  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    let live = true;
    let timer = 0;
    const load = async () => {
      try {
        const d = await api<RunDetail>(`/api/balance/runs/${encodeURIComponent(selected)}${q}`);
        if (!live) return;
        setDetail(d);
        if (d.status === "running") timer = window.setTimeout(load, 1500);
      } catch {
        if (live) setDetail(null);
      }
    };
    void load();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [selected, q]);
  useEffect(() => {
    if (!compare || compare === selected) {
      setCompareDetail(null);
      return;
    }
    let live = true;
    api<RunDetail>(`/api/balance/runs/${encodeURIComponent(compare)}${q}`)
      .then((d) => live && setCompareDetail(d))
      .catch(() => live && setCompareDetail(null));
    return () => {
      live = false;
    };
  }, [compare, selected, q, detail?.done]);

  // ---- new run form
  const [form, setForm] = useState({ name: "", games: 2000, players: "4-8", seed: 0, level: "medium", battle: false, maxTurns: 300 });
  const [custom, setCustom] = useState(false); // our own cards in the deck...
  const [cardsOff, setCardsOff] = useState<string[]>([]); // ...but these
  const customList = content.custom_cards ?? [];
  const [pool, setPool] = useState<Set<string> | null>(null); // null: every hero
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const start = async () => {
    setStarting(true);
    setStartError(null);
    try {
      const body = {
        name: form.name.trim(),
        games: form.games,
        players: form.players,
        seed: form.seed,
        level: form.level,
        battle: form.battle,
        max_turns: form.maxTurns,
        heroes: pool ? [...pool] : [],
        custom_cards: custom ? customList.map((c) => c.name).filter((n) => !cardsOff.includes(n)) : [],
      };
      const { name } = await api<{ name: string }>("/api/balance/runs", { method: "POST", body: JSON.stringify(body) });
      setForm((f) => ({ ...f, name: "" }));
      await refreshRuns();
      setSelected(name);
    } catch (e) {
      setStartError(String((e as Error).message));
    } finally {
      setStarting(false);
    }
  };
  const stop = async (name: string) => {
    await api(`/api/balance/runs/${encodeURIComponent(name)}/stop`, { method: "POST" }).catch(() => {});
    await refreshRuns();
  };
  const remove = async (name: string) => {
    if (!window.confirm(`Delete the run "${name}" and its records?`)) return;
    await api(`/api/balance/runs/${encodeURIComponent(name)}`, { method: "DELETE" }).catch(() => {});
    if (selected === name) setSelected(null);
    if (compare === name) setCompare("");
    await refreshRuns();
  };

  // ---- results table
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "edge", dir: -1 });
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const stats = detail?.stats ?? null;
  const before = useMemo(() => new Map((compareDetail?.stats?.heroes ?? []).map((h) => [h.id, h])), [compareDetail]);
  // the power chart's scale: each stat against the best hero at it in this run
  const powerMax = useMemo(() => bestOf(stats?.heroes ?? []), [stats]);
  const rows = useMemo(() => {
    if (!stats) return [];
    const roleRate = (h: HeroStat, r: string) => (h.by_role[r]?.games ? h.by_role[r].wins / h.by_role[r].games : -1);
    const key = (h: HeroStat): number | string => {
      switch (sort.key) {
        case "name":
          return heroName(h.id).toLowerCase();
        case "win":
          return h.win_rate;
        case "games":
          return h.games;
        case "dealt":
        case "taken":
        case "kills":
        case "survived":
          return h[sort.key];
        case "delta": {
          const b = before.get(h.id);
          return b ? h.edge - b.edge : -99;
        }
        case "edge":
          return h.edge;
        default:
          return roleRate(h, sort.key);
      }
    };
    const needle = search.trim().toLowerCase();
    return stats.heroes
      .filter((h) => !needle || h.id.includes(needle) || heroName(h.id).toLowerCase().includes(needle))
      .sort((a, b) => {
        const x = key(a);
        const y = key(b);
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, sort, search, before, content]);
  const sortBy = (k: SortKey) => setSort((cur) => (cur.key === k ? { key: k, dir: (-cur.dir as 1 | -1) } : { key: k, dir: k === "name" ? 1 : -1 }));
  const th = (k: SortKey, label: string, title?: string) => (
    <th className={s.sortable} onClick={() => sortBy(k)} title={title} aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      {label}
      {sort.key === k && <span className={s.arrow}>{sort.dir === 1 ? "▲" : "▼"}</span>}
    </th>
  );

  const sizes = Object.keys(stats?.players ?? detail?.stats?.players ?? {});

  /** Save this run as one HTML file: every table size (a switcher in the file, opening on the one on
   * screen), with the comparison if one is picked. */
  const [saving, setSaving] = useState(false);
  const download = async () => {
    if (!detail || !stats || saving) return;
    setSaving(true);
    try {
      const keys = ["", ...Object.keys(stats.players ?? {})];
      const get = (run: string, n: string) =>
        api<RunDetail>(`/api/balance/runs/${encodeURIComponent(run)}${n ? `?players=${n}` : ""}`)
          .then((d) => d.stats)
          .catch(() => null);
      const cmp = compareDetail?.name ?? null;
      const views: ReportView[] = [];
      for (const n of keys) {
        const [st, old] = await Promise.all([get(detail.name, n), cmp ? get(cmp, n) : Promise.resolve(null)]);
        if (!st || !st.games) continue;
        const was = new Map((old?.heroes ?? []).map((h) => [h.id, h]));
        views.push({
          key: n || "all",
          label: n ? `${n} players` : "All sizes",
          games: st.games,
          sides: st.sides,
          roles: ROLES.filter((r) => st.roles[r]).map((r) => ({ id: r, name: roleName(r), rate: st.roles[r].rate })),
          players: st.players,
          errors: st.errors,
          capped: st.capped,
          heroes: st.heroes.map((h) => {
            const b = was.get(h.id);
            return {
              ...h,
              name: heroName(h.id),
              kingdom: heroInfo(h.id)?.kingdom ?? "",
              skills: Object.entries(h.skills).map(([id, v]) => ({ id, title: skillTitle(id), perGame: v, ...(b?.skills[id] !== undefined ? { was: b.skills[id] } : {}) })),
              ...(b ? { before: b.edge, beforePower: Object.fromEntries(POWER.map((a) => [a.key, b[a.key] ?? 0])) } : {}),
            };
          }),
        });
      }
      const report: Report = {
        run: detail.name,
        started: detail.params.started ?? "",
        params: detail.params as Record<string, unknown>,
        compareWith: cmp,
        views,
        initial: players || "all",
        generated: new Date().toLocaleString(),
      };
      const blob = new Blob([reportHtml(report)], { type: "text/html" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `balance-${detail.name}${cmp ? `-vs-${cmp}` : ""}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } finally {
      setSaving(false);
    }
  };
  const others = runs.filter((r) => r.name !== selected);

  return (
    <div className={s.page}>
      <header className={s.header}>
        <h1>Hero balance</h1>
        <p className={s.lede}>
          Bots play each other with random heroes and roles. <b>Edge</b> is how much more (or less) often a hero won than the average
          player in the same roles; the whisker is its 95% margin, so a bar whose whisker crosses the middle line could just be luck.
          Results reflect how the chosen bot level plays each hero.
        </p>
      </header>

      <div className={s.layout}>
        <aside className={s.side}>
          <section className={s.panel}>
            <h2>New run</h2>
            <div className={s.fields}>
              <label>
                <span>Name (optional)</span>
                <input value={form.name} placeholder="date and time" onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label>
                <span>Games</span>
                <input type="number" min={1} max={20000} step={100} value={form.games} onChange={(e) => setForm({ ...form, games: Number(e.target.value) })} />
              </label>
              <label>
                <span>Players</span>
                <select value={form.players} onChange={(e) => setForm({ ...form, players: e.target.value })}>
                  <option value="4-8">4–8 (mixed)</option>
                  {[4, 5, 6, 7, 8].map((n) => (
                    <option key={n} value={String(n)}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>First seed</span>
                <input type="number" min={0} value={form.seed} onChange={(e) => setForm({ ...form, seed: Number(e.target.value) })} />
              </label>
              <label>
                <span>Bots</span>
                <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                  <option value="easy">Easy</option>
                </select>
              </label>
              <label>
                <span>Turn cap</span>
                <input type="number" min={20} value={form.maxTurns} onChange={(e) => setForm({ ...form, maxTurns: Number(e.target.value) })} />
              </label>
              <label className={s.check}>
                <input type="checkbox" checked={form.battle} onChange={(e) => setForm({ ...form, battle: e.target.checked })} />
                <span>Battle expansion cards</span>
              </label>
            </div>
            <div className={s.poolBox}>
              <CardPoolPicker on={custom} disabled={cardsOff} editable onToggle={setCustom} onChange={setCardsOff} />
            </div>
            <div className={s.poolBox}>
              <HeroPoolPicker
                disabled={pool ? allHeroes.filter((h) => !pool.has(h.id)).map((h) => h.id) : []}
                editable
                players={form.players === "4-8" ? 8 : Number(form.players)}
                onChange={(disabled) => {
                  const off = new Set(disabled);
                  setPool(off.size ? new Set(allHeroes.filter((h) => !off.has(h.id)).map((h) => h.id)) : null);
                }}
              />
            </div>
            <Button variant="primary" onClick={start} disabled={starting || anyRunning || pool?.size === 0}>
              {anyRunning ? "A run is going" : starting ? "Starting…" : "Start run"}
            </Button>
            {startError && <p className={s.error}>{startError}</p>}
          </section>

          <section className={s.panel}>
            <h2>Runs</h2>
            {listError && <p className={s.error}>Can't reach the balance API: {listError}. It only works on the machine running the server.</p>}
            {!listError && runs.length === 0 && <p className={s.muted}>No runs yet: start one above.</p>}
            <ul className={s.runs}>
              {runs.map((r) => (
                <li key={r.name} className={`${s.run} ${r.name === selected ? s.runOn : ""}`}>
                  <button type="button" className={s.runMain} onClick={() => setSelected(r.name)}>
                    <span className={s.runName}>{r.name}</span>
                    <span className={s.runMeta}>
                      {[
                        `${r.games} games`,
                        r.params.players && `${r.params.players} players`,
                        r.params.seed !== undefined && `seed ${r.params.seed}`,
                        r.params.level && r.params.level !== "medium" && `${r.params.level} bots`,
                        r.params.battle && "Battle cards",
                        r.params.custom_cards?.length && `custom: ${r.params.custom_cards.join(", ")}`,
                        r.params.heroes?.length && `${r.params.heroes.length} heroes`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {r.status !== "done" && (
                      <span className={s.bar} aria-label={`${r.done} of ${r.games}`}>
                        <span style={{ width: `${(100 * r.done) / Math.max(1, r.games)}%` }} />
                      </span>
                    )}
                    <span className={`${s.badge} ${s[`st_${r.status}`] ?? ""}`}>{r.status === "running" ? `${r.done}/${r.games}` : r.status}</span>
                  </button>
                  <div className={s.runActions}>
                    {r.status === "running" && (
                      <button type="button" className={s.link} onClick={() => stop(r.name)}>
                        stop
                      </button>
                    )}
                    <button type="button" className={s.link} onClick={() => remove(r.name)}>
                      delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>

        <main className={s.main}>
          {!detail && <p className={s.muted}>Pick a run to see its results.</p>}
          {detail && (
            <>
              <div className={s.toolbar}>
                <h2>{detail.name}</h2>
                {detail.status === "running" && (
                  <span className={s.bar} style={{ width: 160 }}>
                    <span style={{ width: `${(100 * detail.done) / Math.max(1, detail.games)}%` }} />
                  </span>
                )}
                <span className={s.muted}>
                  {detail.done}/{detail.games} games
                  {detail.params.started ? ` · ${detail.params.started}` : ""}
                </span>
                <span className={s.spacer} />
                <div className={s.seg} role="group" aria-label="Table size">
                  <button type="button" aria-pressed={!players} onClick={() => setPlayers("")}>
                    All sizes
                  </button>
                  {(sizes.length ? sizes : []).map((n) => (
                    <button key={n} type="button" aria-pressed={players === n} onClick={() => setPlayers(n)}>
                      {n}p
                    </button>
                  ))}
                </div>
                <label className={s.compare}>
                  <span>Compare with</span>
                  <select value={compare} onChange={(e) => setCompare(e.target.value)}>
                    <option value="">—</option>
                    {others.map((r) => (
                      <option key={r.name} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                {stats && (
                  <Button shape="small" className="balance-download" onClick={() => void download()} disabled={saving} title="Save this run as one HTML file (every table size, with the comparison)">
                    Download report
                  </Button>
                )}
              </div>
              {detail.error && <p className={s.error}>The run failed: {detail.error}</p>}

              {!stats && <p className={s.muted}>{detail.status === "running" ? "The first games are being played…" : "No games recorded."}</p>}
              {stats && (
                <>
                  <div className={s.cards}>
                    <div className={s.statCard}>
                      <h3>Winning side</h3>
                      <div className={s.sideBar}>
                        {SIDES.filter((k) => stats.sides[k]).map((k) => (
                          <span key={k} className={s[`side_${k}`]} style={{ flexGrow: stats.sides[k] }} title={`${SIDE_LABEL[k]}: ${stats.sides[k]}`} />
                        ))}
                      </div>
                      <ul className={s.legend}>
                        {SIDES.filter((k) => stats.sides[k]).map((k) => (
                          <li key={k}>
                            <i className={s[`side_${k}`]} />
                            {SIDE_LABEL[k]} {pct(stats.sides[k] / Math.max(1, stats.games))}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className={s.statCard}>
                      <h3>Win rate by role</h3>
                      <ul className={s.roleList}>
                        {ROLES.filter((r) => stats.roles[r]).map((r) => (
                          <li key={r}>
                            <span>{roleName(r)}</span>
                            <b>{pct(stats.roles[r].rate)}</b>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className={s.statCard}>
                      <h3>Games</h3>
                      <p className={s.big}>{stats.games}</p>
                      <p className={s.muted}>
                        {Object.entries(stats.players)
                          .map(([n, g]) => `${n}p ${g}`)
                          .join(" · ")}
                      </p>
                      {(stats.errors.length > 0 || stats.capped > 0) && (
                        <p className={s.warn}>
                          {stats.errors.length > 0 && `${stats.errors.length} crashed (seeds ${stats.errors.slice(0, 6).join(", ")}${stats.errors.length > 6 ? "…" : ""}). `}
                          {stats.capped > 0 && `${stats.capped} hit the turn cap.`}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className={s.tableTools}>
                    <input className={s.search} placeholder="Find a hero" value={search} onChange={(e) => setSearch(e.target.value)} />
                    {compareDetail?.stats && (
                      <span className={s.muted}>
                        Δ edge = this run − <b>{compareDetail.name}</b>
                      </span>
                    )}
                  </div>
                  <div className={s.tableWrap}>
                    <table className={s.table}>
                      <thead>
                        <tr>
                          {th("name", "Hero")}
                          {th("games", "Games")}
                          {th("win", "Win")}
                          {th("edge", "Edge", "Wins above the average for the roles played, with its 95% margin")}
                          {compareDetail?.stats && th("delta", "Δ edge", "Change in edge from the compared run")}
                          {ROLES.map((r) => th(r, roleName(r), `Win rate as ${roleName(r)} (games)`))}
                          {th("dealt", "Dmg", "Damage dealt per game")}
                          {th("taken", "Taken", "Damage taken per game")}
                          {th("kills", "Kills", "Kills per game")}
                          {th("survived", "Alive", "Alive at the end of the game")}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((h) => {
                          const info = heroInfo(h.id);
                          const sure = Math.abs(h.edge) > h.edge_ci;
                          const b = before.get(h.id);
                          const isOpen = open === h.id;
                          return [
                            <tr key={h.id} className={`${s.row} ${isOpen ? s.rowOpen : ""}`} onClick={() => setOpen(isOpen ? null : h.id)}>
                              <td className={s.hero}>
                                <i className={s.dot} style={{ background: `var(--ik-${info?.kingdom ?? "qun"})` }} />
                                {heroName(h.id)}
                              </td>
                              <td className={s.num}>{h.games}</td>
                              <td className={s.num}>{pct(h.win_rate)}</td>
                              <td>
                                <EdgeBar edge={h.edge} ci={h.edge_ci} />
                                <span className={`${s.edgeNum} ${sure ? (h.edge > 0 ? s.up : s.down) : s.unsure}`}>
                                  {signed(h.edge)} <small>±{(100 * h.edge_ci).toFixed(1)}</small>
                                </span>
                              </td>
                              {compareDetail?.stats && (
                                <td className={`${s.num} ${b ? (h.edge - b.edge > 0 ? s.up : s.down) : ""}`}>{b ? signed(h.edge - b.edge) : "—"}</td>
                              )}
                              {ROLES.map((r) => {
                                const rs = h.by_role[r];
                                return (
                                  <td key={r} className={s.num}>
                                    {rs?.games ? (
                                      <>
                                        {pct(rs.wins / rs.games, 0)} <small className={s.muted}>({rs.games})</small>
                                      </>
                                    ) : (
                                      <span className={s.muted}>—</span>
                                    )}
                                  </td>
                                );
                              })}
                              <td className={s.num}>{h.dealt.toFixed(2)}</td>
                              <td className={s.num}>{h.taken.toFixed(2)}</td>
                              <td className={s.num}>{h.kills.toFixed(2)}</td>
                              <td className={s.num}>{pct(h.survived, 0)}</td>
                            </tr>,
                            isOpen && (
                              <tr key={`${h.id}-more`} className={s.more}>
                                <td colSpan={99}>
                                  <div className={s.moreBody}>
                                    <div>
                                      <h4>Power</h4>
                                      <PowerChart h={h} was={b} max={powerMax} color={`var(--ik-${info?.kingdom ?? "qun"})`} />
                                      <p className={s.muted}>Each stat per game, against the best hero at it in this run.</p>
                                    </div>
                                    <div>
                                      <h4>Skill uses per game</h4>
                                      <ul className={s.skillList}>
                                        {Object.entries(h.skills).map(([id, n]) => {
                                          const was = b?.skills[id];
                                          return (
                                            <li key={id}>
                                              <span>{skillTitle(id)}</span>
                                              <b>{n.toFixed(2)}</b>
                                              {was !== undefined && <small className={s.muted}> (was {was.toFixed(2)})</small>}
                                            </li>
                                          );
                                        })}
                                      </ul>
                                      <p className={s.muted}>Passive skills never "go off", so they show 0.</p>
                                    </div>
                                    <div>
                                      <h4>Per game</h4>
                                      <ul className={s.skillList}>
                                        <li>
                                          <span>Healing done</span>
                                          <b>{h.healed.toFixed(2)}</b>
                                        </li>
                                        <li>
                                          <span>Dies on turn (when they die)</span>
                                          <b>{h.died_turn != null ? h.died_turn.toFixed(1) : "—"}</b>
                                        </li>
                                        <li>
                                          <span>Wins / games</span>
                                          <b>
                                            {h.wins} / {h.games}
                                          </b>
                                        </li>
                                        {b && (
                                          <li>
                                            <span>Edge in {compareDetail?.name}</span>
                                            <b>
                                              {signed(b.edge)} ±{(100 * b.edge_ci).toFixed(1)}
                                            </b>
                                          </li>
                                        )}
                                      </ul>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            ),
                          ];
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

/**
 * A hexagonal power chart: one axis per stat, out to the best hero in the run. The hero is the
 * filled shape; the compared run's numbers (if any), a dashed outline. Hover a corner for its value.
 */
function PowerChart({ h, was, max, color }: { h: HeroStat; was?: HeroStat; max: Record<PowerKey, number>; color: string }) {
  const R = 78;
  const C = 150; // centre across (the box is 300 wide: room for the labels either side)
  const CY = 112;
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / POWER.length;
  const pt = (i: number, r: number) => [C + r * Math.cos(angle(i)), CY + r * Math.sin(angle(i))] as const;
  const frac = (x: HeroStat, k: PowerKey) => (max[k] > 0 ? Math.min(1, (x[k] ?? 0) / max[k]) : 0);
  const shape = (x: HeroStat) => POWER.map((a, i) => pt(i, R * frac(x, a.key)).join(",")).join(" ");
  const ring = (f: number) => POWER.map((_, i) => pt(i, R * f).join(",")).join(" ");
  return (
    <svg className={s.power} viewBox="0 0 300 224" role="img" aria-label={`Power: ${POWER.map((a) => `${a.label} ${(h[a.key] ?? 0).toFixed(2)}`).join(", ")}`}>
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon key={f} points={ring(f)} className={s.powerGrid} />
      ))}
      {POWER.map((a, i) => {
        const [x, y] = pt(i, R);
        return <line key={a.key} x1={C} y1={CY} x2={x} y2={y} className={s.powerGrid} />;
      })}
      {was && <polygon points={shape(was)} className={s.powerWas} />}
      <polygon points={shape(h)} fill={color} fillOpacity={0.2} stroke={color} strokeWidth={2} strokeLinejoin="round" />
      {POWER.map((a, i) => {
        const [x, y] = pt(i, R * frac(h, a.key));
        const [lx, ly] = pt(i, R + 16);
        const v = h[a.key] ?? 0;
        const tip = `${a.label}: ${v.toFixed(2)} ${a.hint} per game${was ? ` (was ${(was[a.key] ?? 0).toFixed(2)})` : ""}`;
        return (
          <g key={a.key}>
            <circle cx={x} cy={y} r={4} fill={color} stroke="var(--ik-surface, #fff)" strokeWidth={2} />
            <circle cx={x} cy={y} r={12} fill="transparent">
              <title>{tip}</title>
            </circle>
            <text x={lx} y={ly} textAnchor={Math.abs(lx - C) < 4 ? "middle" : lx > C ? "start" : "end"} dominantBaseline="middle" className={s.powerLabel}>
              <title>{tip}</title>
              {a.label} <tspan className={s.powerValue}>{v.toFixed(1)}</tspan>
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** The edge as a bar out from the middle line (−20%..+20%), with its 95% margin as a whisker. */
function EdgeBar({ edge, ci }: { edge: number; ci: number }) {
  const at = (x: number) => 50 + (50 * Math.max(-EDGE_SCALE, Math.min(EDGE_SCALE, x))) / EDGE_SCALE;
  const sure = Math.abs(edge) > ci;
  const from = Math.min(at(0), at(edge));
  const width = Math.abs(at(edge) - at(0));
  return (
    <span className={s.edgeBar} aria-hidden="true">
      <span className={s.mid} />
      <span className={`${s.fill} ${sure ? (edge > 0 ? s.fillUp : s.fillDown) : s.fillUnsure}`} style={{ left: `${from}%`, width: `${width}%` }} />
      <span className={s.whisker} style={{ left: `${at(edge - ci)}%`, width: `${at(edge + ci) - at(edge - ci)}%` }} />
    </span>
  );
}
