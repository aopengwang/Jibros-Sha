import { describe, expect, it } from "vitest";
import { powerMax, reportHtml, type ReportHero, type ReportView } from "./balanceReport";

const hero = (id: string, kills: number, drawn: number): ReportHero => ({
  id,
  name: id,
  kingdom: "wei",
  games: 10,
  wins: 5,
  win_rate: 0.5,
  edge: 0.02,
  edge_ci: 0.05,
  by_role: { lord: { games: 2, wins: 1 } },
  dealt: 1,
  taken: 1,
  kills,
  healed: 0.5,
  avoided: 1,
  drawn,
  given: 0,
  turns: 6,
  survived: 0.4,
  died_turn: 12,
  skills: [],
});
const view = (key: string, label: string, heroes: ReportHero[]): ReportView => ({
  key,
  label,
  games: 10,
  sides: { lord: 6, rebel: 4 },
  roles: [{ id: "lord", name: "Lord", rate: 0.6 }],
  players: { "4": 5, "5": 5 },
  errors: [],
  capped: 0,
  heroes,
});

describe("balance report", () => {
  const html = reportHtml({
    run: "r1",
    started: "",
    params: { games: 10 },
    compareWith: null,
    views: [view("all", "All sizes", [hero("a", 2, 10), hero("b", 1, 5)]), view("4", "4 players", [hero("a", 1, 8)])],
    initial: "4",
    generated: "now",
  });

  it("has a switcher for every table size, opening on the saved one", () => {
    expect(html.match(/data-show="/g)).toHaveLength(2);
    expect(html).toMatch(/<section class="view" data-view="4">/);
    expect(html).toMatch(/<section class="view" data-view="all" hidden>/);
  });

  it("draws a power chart for each hero in each view", () => {
    expect(html.match(/<svg class="power"/g)).toHaveLength(3);
    for (const axis of ["Attack", "Defense", "IQ", "Endurance", "Support", "Heal"]) expect(html).toContain(axis);
  });

  it("scales each stat to the best hero at it", () => {
    expect(powerMax([{ kills: 2, drawn: 10 }, { kills: 1, drawn: 5 }])).toMatchObject({ kills: 2, drawn: 10, given: 0 });
  });
});
