// Every captured game moment, rendered by the real UI: layout checks + screenshot baselines.
// Update baselines after an intended visual change: npm run e2e -- --update-snapshots
import { readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { settleFonts } from "./helpers";

// A fixture renders in a second or two: fail fast rather than wait out the 3-minute
// default meant for the full-game tests.
test.describe.configure({ timeout: 60_000 });

const FIXTURES = readdirSync(new URL("../src/dev/fixtures", import.meta.url))
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.replace(/\.json$/, ""))
  .sort();

const VIEWS = [
  { name: "desktop-en", lang: "en", size: { width: 1440, height: 900 } },
  { name: "phone-zh", lang: "zh", size: { width: 390, height: 844 } },
] as const;

/** Clickable things whose centre is covered by something else (the "click swallowed" bug). */
function blockedClickables(): string[] {
  const overlay = document.querySelector(".overlay");
  const scope: ParentNode = overlay ?? document;
  const selector = ".card.clickable, .seat.clickable, .action-bar button, .hero-card, .lang-toggle";
  const blocked: string[] = [];
  for (const el of Array.from(scope.querySelectorAll<HTMLElement>(selector))) {
    el.scrollIntoView({ block: "center", inline: "center" });
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || !(hit === el || el.contains(hit))) {
      blocked.push(`${el.className.trim()} "${(el.textContent ?? "").trim().slice(0, 30)}" covered by ${hit?.className ?? "nothing"}`);
    }
  }
  window.scrollTo(0, 0);
  return blocked;
}

test("fixtures exist", () => {
  expect(FIXTURES.length).toBeGreaterThanOrEqual(10);
});

for (const id of FIXTURES) {
  for (const view of VIEWS) {
    test(`${id} · ${view.name}`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.setViewportSize(view.size);
      // Freeze the clock so countdown timers render identically on every run (no masking).
      await page.clock.setFixedTime(new Date("2026-01-01T12:00:00Z"));
      await page.goto(`/?gallery=${id}&lang=${view.lang}`);
      await page.locator(".table-screen").waitFor();
      await page.waitForLoadState("networkidle");
      await settleFonts(page);

      expect(await page.evaluate(blockedClickables)).toEqual([]);
      // Every card on screen is a playing card: 5:7, whatever its size or place.
      const offRatio = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>(".card"))
          .map((el) => ({ el, w: el.offsetWidth, h: el.offsetHeight }))
          .filter(({ w, h }) => w > 0 && Math.abs(h / w - 1.4) > 0.015)
          .map(({ el, w, h }) => `${el.getAttribute("aria-label")} ${w}x${h}`),
      );
      expect(offRatio, "cards not at 5:7").toEqual([]);
      if (view.name.startsWith("desktop")) {
        // The table is pinned to the window: content changes must never resize the page
        // (a growing page made the whole table jump up and down mid-game).
        const fit = await page.evaluate(() => ({
          table: Math.round(document.querySelector(".table-screen")!.getBoundingClientRect().height),
          page: document.documentElement.scrollHeight,
          window: window.innerHeight,
        }));
        expect(fit).toEqual({ table: view.size.height, page: view.size.height, window: view.size.height });
        // The floating prompt pill keeps to its lane: it never covers a seat (yours included,
        // rising out of the dock) or the battlefield.
        // (The edict is meant to sit over the middle of the table.)
        const covered = await page.evaluate(() => {
          const bar = document.querySelector(".action-bar:not(.edict)");
          if (!bar) return [];
          const b = bar.getBoundingClientRect();
          return Array.from(document.querySelectorAll<HTMLElement>(".seat-slot, .center, .dock-self"))
            .map((el) => ({ el, r: el.getBoundingClientRect() }))
            .filter(({ r }) => b.left < r.right - 1 && r.left < b.right - 1 && b.top < r.bottom - 1 && r.top < b.bottom - 1)
            .map(({ el }) => `${el.className} ${(el.textContent ?? "").slice(0, 20)}`);
        });
        expect(covered, "the prompt pill covers part of the table").toEqual([]);
        // Your seat (equipment slots included) and the recent events end inside the window:
        // a taller seat rises out of the dock, it never pushes the dock off the bottom.
        const below = await page.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLElement>(".dock-self, .log-ticker, .ticker-open"))
            .filter((el) => el.getBoundingClientRect().bottom > window.innerHeight + 1)
            .map((el) => `${el.className} ends at ${Math.round(el.getBoundingClientRect().bottom)}`),
        );
        expect(below, "off the bottom of the window").toEqual([]);
        // ...and every opponent's plaque fits on the table (none cut off by the top bar or dock).
        const clipped = await page.evaluate(() => {
          const table = document.querySelector(".table-main")!.getBoundingClientRect();
          return Array.from(document.querySelectorAll<HTMLElement>(".seat-slot"))
            .map((el) => ({ el, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.top < table.top - 1 || r.bottom > table.bottom + 1)
            .map(({ el, r }) => `${el.textContent?.slice(0, 20)} ${Math.round(r.top)}-${Math.round(r.bottom)}`);
        });
        expect(clipped).toEqual([]);
      }
      if (view.name.startsWith("phone")) {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, "page scrolls sideways on a phone").toBeLessThanOrEqual(0);
      }
      await settleFonts(page); // (the clickable check above scrolled things into view)
      await expect(page).toHaveScreenshot(`${id}-${view.name}.png`, { fullPage: true });
      expect(errors).toEqual([]);
    });
  }
}

for (const lang of ["en", "zh"] as const) {
  test(`component showcase · ${lang}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && !m.text().startsWith("Failed to load resource") && errors.push(m.text()));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.setFixedTime(new Date("2026-01-01T12:00:00Z"));
    await page.goto(`/?gallery&lang=${lang}`);
    await page.getByText("Seat plaques").waitFor();
    await page.waitForLoadState("networkidle");
    // Web fonts arrive in slices, each fetched once its characters are on screen. Scroll
    // the whole (tall) page first so every slice is in before the full-page capture.
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) {
        window.scrollTo(0, y);
        await new Promise((r) => requestAnimationFrame(() => r(null)));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForLoadState("networkidle");
    await settleFonts(page);
    await expect(page).toHaveScreenshot(`showcase-${lang}.png`, { fullPage: true });
    expect(errors).toEqual([]);
  });
}

test("hero cards: 5:7 art, skills only on hover", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?gallery=play_strike&lang=en");
  await page.locator(".table-screen").waitFor();
  const faces = page.locator(".seat .hero-face");
  // every hero card (opponents and yours) is a 5:7 card
  for (const r of await faces.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height / el.getBoundingClientRect().width))) {
    expect(Math.abs(r - 1.4)).toBeLessThan(0.02);
  }
  // skill names aren't printed on the seat...
  const seat = page.locator(".seat-slot").first();
  const tip = page.getByRole("tooltip");
  await expect(tip).toHaveCount(0);
  // ...they show when you hover its hero card, with the full rules
  await seat.locator(".hero-face").hover();
  await expect(tip).toBeVisible();
  expect(((await tip.textContent()) ?? "").length).toBeGreaterThan(30);
  const firstSkill = ((await tip.locator("b, strong, [class*=title]").first().textContent()) ?? "").trim();
  expect(firstSkill.length).toBeGreaterThan(0);
  expect(await seat.locator(".seat").textContent()).not.toContain(firstSkill);
});

test("the full log is the whole right-hand column; closed, recent events show in the dock", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?gallery=play_strike&lang=en");
  await page.locator(".table-screen").waitFor();
  const box = (sel: string) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
  // closed by default: the last few events at the dock's right
  await expect(page.locator(".log-panel")).toBeHidden();
  await expect(page.locator(".log-ticker .ticker-line")).not.toHaveCount(0);
  // opened: top bar to the bottom edge, beside both the table and the dock
  await page.locator(".log-ticker").getByRole("button", { name: "Full log" }).click();
  await expect(page.locator(".log-ticker")).toHaveCount(0);
  const [log, top, dock, arena] = [await box(".log-panel"), await box(".topbar"), await box(".dock"), await box(".arena")];
  expect(Math.round(log.top)).toBe(Math.round(top.bottom));
  expect(Math.round(log.bottom)).toBe(900);
  expect(Math.round(log.right)).toBe(1440);
  expect(dock.right).toBeLessThanOrEqual(log.left + 1);
  expect(arena.right).toBeLessThanOrEqual(log.left + 1);
  // no Log button in the top bar on a wide window: the side panel's own bar takes you back
  await expect(page.locator(".log-toggle")).toBeHidden();
  await page.locator(".side-close").click();
  await expect(page.locator(".log-panel")).toBeHidden();
  await expect(page.locator(".log-ticker")).toBeVisible();
});

test("the hand is a sorted stack; pointing at a card thins the stack there", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?gallery=play_strike&lang=en");
  const slots = page.locator(".hand .hand-slot");
  await expect(slots).not.toHaveCount(0);
  // sorted by type: basic cards first, then tricks, then equipment
  const order = { basic: 0, trick: 1, equipment: 2 } as Record<string, number>;
  const types = await page.locator(".hand .hand-slot .card").evaluateAll((els) => els.map((el) => el.getAttribute("data-type") ?? ""));
  const ranks = types.map((tp) => order[tp] ?? 0);
  expect(types.length).toBeGreaterThan(1);
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  // the gap after a card widens when you point at it, so it shows whole
  const lefts = () => slots.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
  const before = await lefts();
  await slots.nth(1).hover({ position: { x: 10, y: 40 } });
  await expect.poll(async () => (await lefts())[2] - (await lefts())[1]).toBeGreaterThan(before[2] - before[1]);
});

test("arranging the top of the deck: move cards to the bottom and reorder", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?gallery=arrange_deck&lang=en");
  const top = page.locator(".arrange-top .arrange-card");
  const bottom = page.locator(".arrange-bottom .arrange-card");
  const ids = async (loc: typeof top) => loc.evaluateAll((els) => els.map((el) => el.getAttribute("data-card")));
  await expect(top).not.toHaveCount(0);
  const before = await ids(top);
  await top.first().getByRole("button", { name: "To bottom" }).click();
  expect(await ids(bottom)).toEqual([before[0]]);
  expect(await ids(top)).toEqual(before.slice(1));
  await top.first().getByRole("button", { name: "Move later" }).click(); // swap the first two
  expect(await ids(top)).toEqual([before[2], before[1], ...before.slice(3)]);
  await bottom.first().getByRole("button", { name: "To top" }).click();
  await expect(bottom).toHaveCount(0);
  expect((await ids(top)).at(-1)).toBe(before[0]); // back on top, at the end
});

test("gallery index lists every fixture in both languages", async ({ page }) => {
  await page.goto("/?gallery");
  for (const id of FIXTURES) {
    await expect(page.locator(`a[href="?gallery=${id}&lang=en"]`)).toHaveCount(1);
    await expect(page.locator(`a[href="?gallery=${id}&lang=zh"]`)).toHaveCount(1);
  }
});
