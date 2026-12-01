// Settings: interface size (whole-app zoom) and the host's game settings.
import { expect, test, type Page } from "@playwright/test";
import { collectErrors, EN, openHeroPool, step } from "./helpers";

/** Everything that must hold at any interface size. */
async function checkFits(page: Page, height: number) {
  const r = await page.evaluate(() => ({
    table: Math.round(document.querySelector(".table-screen")!.getBoundingClientRect().height),
    page: document.documentElement.scrollHeight,
  }));
  expect(r, "the table fills exactly one window, no page scroll").toEqual({ table: height, page: height });
  // nothing covers a clickable thing (same check as the gallery)
  const blocked = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".card.clickable, .seat.clickable, .action-bar button"))) {
      const b = el.getBoundingClientRect();
      if (!b.width) continue;
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!hit || !(hit === el || el.contains(hit))) out.push(el.className);
    }
    return out;
  });
  expect(blocked).toEqual([]);
}

test("interface size: scales everything, still fits the window, and is remembered", async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?gallery=play_strike&lang=en");
  await page.locator(".table-screen").waitFor();
  const cardWidth = () => page.locator(".hand .card").first().evaluate((el) => el.getBoundingClientRect().width);
  const before = await cardWidth();

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "150%" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ui-scale").trim())).toBe("1.5");
  expect(await cardWidth()).toBeGreaterThan(before * 1.15); // the hand got visibly bigger
  await checkFits(page, 900);

  // Tooltips sit right next to what they describe (they're drawn outside the zoomed app,
  // so a wrong zoom would push them away). Here: a hero card's skills, shown beside it.
  const card = page.locator(".seat-slot .hero-face").first();
  await card.hover();
  const tip = page.locator("[data-radix-popper-content-wrapper]");
  await tip.waitFor();
  const [a, b] = [(await card.boundingBox())!, (await tip.boundingBox())!];
  const gapX = Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
  const gapY = Math.max(0, b.y - (a.y + a.height), a.y - (b.y + b.height));
  expect(Math.max(gapX, gapY), "tooltip touches its hero card").toBeLessThan(16);
  expect(Math.min(gapX, gapY), "tooltip is beside the card, not off diagonally").toBe(0);

  await page.reload();
  await page.locator(".table-screen").waitFor();
  expect(await page.evaluate(() => localStorage.getItem("sgs.uiScale"))).toBe("1.5");
  await checkFits(page, 900);
  expect(errors).toEqual([]);
});

test("interface size: Auto makes a big monitor's table bigger", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1400 });
  await page.goto("/?gallery=eight_players&lang=en");
  await page.locator(".table-screen").waitFor();
  const scale = Number(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ui-scale")));
  expect(scale).toBeGreaterThanOrEqual(1.5);
  await checkFits(page, 1400);
});

test("interface size: Auto shrinks the table to fit a phone on its side", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/?gallery=play_strike&lang=en");
  await page.locator(".table-screen").waitFor();
  const scale = Number(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ui-scale")));
  expect(scale).toBe(0.6);
  // The whole table in one window, and the page can't be scrolled off it...
  const fit = await page.evaluate(() => {
    window.scrollTo(0, 10_000);
    return {
      table: Math.round(document.querySelector(".table-screen")!.getBoundingClientRect().height),
      scrolled: window.scrollY,
    };
  });
  expect(fit).toEqual({ table: 390, scrolled: 0 });
  // ...with every seat, the prompt and the hand on screen.
  await expect(page.locator(".seat-slot").first()).toBeInViewport();
  await expect(page.locator(".seat-slot").last()).toBeInViewport();
  await expect(page.locator(".action-bar")).toBeInViewport();
  await expect(page.locator(".hand .card").first()).toBeInViewport();
});

test("host chooses the heroes in the draft; guests see it; the hero pick only offers those", async ({ browser }) => {
  const errors: string[] = [];
  const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  collectErrors(host, errors);
  await host.goto("/?lang=en");
  await host.getByPlaceholder("e.g. Jason").fill("Alice");
  await host.getByRole("button", { name: "Create a room" }).click();
  const heading = host.getByRole("heading", { name: /^Room [A-Z]{5}$/ });
  await heading.waitFor();
  const code = ((await heading.textContent()) ?? "").slice(5);
  const guest = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  collectErrors(guest, errors);
  await guest.goto(`/?room=${code}&lang=en`);
  await guest.getByPlaceholder("e.g. Jason").fill("Bob");
  await guest.getByRole("button", { name: "Join" }).click();
  await openHeroPool(host);
  await openHeroPool(guest);

  const heroes = host.locator(".hero-pool button.pool-hero");
  const total = 36; // the standard 25 + 11 custom heroes
  await expect(heroes).toHaveCount(total);
  await expect(host.locator(".hero-pool button.pool-hero[aria-pressed=false]")).toHaveCount(0);
  const ids = await heroes.evaluateAll((els) => els.map((el) => el.getAttribute("data-hero")!));

  // hovering a hero shows its skills, with their rules
  await heroes.first().hover();
  const tip = host.getByRole("tooltip");
  await expect(tip).toBeVisible();
  expect(((await tip.textContent()) ?? "").length).toBeGreaterThan(30);

  // Deselect all, then put four back: one click each, waiting for the room to agree.
  await host.getByRole("button", { name: "Deselect all" }).click();
  await expect(host.locator(".hero-pool button.pool-hero[aria-pressed=true]")).toHaveCount(0);
  await expect(host.getByRole("button", { name: "Deselect all" })).toHaveCount(0); // nothing left to deselect
  await expect(host.locator(".hero-pool")).toContainText("2 players need at least 2 heroes in the draft.");
  for (const id of ids.slice(total - 4)) {
    const card = host.locator(`.hero-pool [data-hero="${id}"]`);
    await card.click();
    await expect(card).toHaveAttribute("aria-pressed", "true");
  }

  // The guest sees the same pool, read-only.
  await expect(guest.locator(".hero-pool .is-off")).toHaveCount(total - 4);
  await expect(guest.locator(".hero-pool button.pool-hero")).toHaveCount(0);
  await expect(guest.locator(".hero-pool .pool-hero")).toHaveCount(total);
  await expect(guest.locator(".hero-pool")).toContainText("The host chooses which heroes can be picked.");

  // Six heroes for five players: start, and every hero offered is one of the six.
  await host.getByRole("button", { name: "Enable all" }).click();
  await expect(host.locator(".hero-pool .is-off")).toHaveCount(0);
  for (const id of ids.slice(0, total - 6)) {
    const card = host.locator(`.hero-pool [data-hero="${id}"]`);
    await card.click();
    await expect(card).toHaveAttribute("aria-pressed", "false");
  }
  const allowed = new Set(ids.slice(total - 6));
  await host.getByRole("button", { name: "Done" }).click();
  await expect(host.locator(".hero-pool")).toHaveCount(0);
  await expect(host.locator(".hero-pool-launcher h2")).toContainText("6 of 36");
  for (let i = 0; i < 3; i++) await host.getByRole("button", { name: "Add bot" }).click();
  await host.locator(".members li").nth(4).waitFor();
  await host.getByRole("button", { name: "Start game" }).click();
  const offered = new Set<string>();
  await expect(async () => {
    for (const page of [host, guest]) {
      for (const id of await page.locator(".hero-card").evaluateAll((els) => els.map((el) => el.getAttribute("data-hero")!))) offered.add(id);
    }
    await step(guest, EN); // the guest picks when asked (the host may be asked first)
    expect(await host.locator(".hero-card").count()).toBeGreaterThan(0);
  }).toPass({ timeout: 60_000, intervals: [100] });
  for (const id of await host.locator(".hero-card").evaluateAll((els) => els.map((el) => el.getAttribute("data-hero")!))) offered.add(id);
  expect(offered.size).toBeGreaterThan(0);
  for (const id of offered) expect(allowed, `${id} was offered`).toContain(id);
  expect(errors).toEqual([]);
});

test("hero pool: classic and custom heroes in their own groups, each selectable on its own", async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?lang=en");
  await page.getByPlaceholder("e.g. Jason").fill("Alice");
  await page.getByRole("button", { name: "Create a room" }).click();
  await openHeroPool(page);
  const classic = page.locator('.hero-group[data-group="classic"]');
  const custom = page.locator('.hero-group[data-group="custom"]');
  await expect(classic.locator(".pool-hero")).toHaveCount(25);
  await expect(custom.locator(".pool-hero")).toHaveCount(11);
  await expect(custom).toContainText("Custom heroes");
  // each card shows the hero's health: one bead per HP
  await expect(page.locator('.hero-pool [data-hero="dario"] .pool-hp')).toHaveAttribute("data-hp", "3");
  await expect(page.locator('.hero-pool [data-hero="dario"] .pool-hp > span')).toHaveCount(3);
  await expect(page.locator('.hero-pool [data-hero="cao_cao"] .pool-hp')).toHaveAttribute("aria-label", "4 HP");

  // Only the custom heroes...
  await custom.getByRole("button", { name: "Only these" }).click();
  await expect(classic.locator(".pool-hero[aria-pressed=true]")).toHaveCount(0);
  await expect(custom.locator(".pool-hero[aria-pressed=true]")).toHaveCount(11);
  await expect(custom.getByRole("button", { name: "Only these" })).toHaveCount(0); // already just these
  // ...then only the classic ones...
  await classic.getByRole("button", { name: "Only these" }).click();
  await expect(classic.locator(".pool-hero[aria-pressed=true]")).toHaveCount(25);
  await expect(custom.locator(".pool-hero[aria-pressed=true]")).toHaveCount(0);
  // ...then add the custom group back, and remove the classic one.
  await custom.getByRole("button", { name: "Add all" }).click();
  await expect(custom.locator(".pool-hero[aria-pressed=true]")).toHaveCount(11);
  await classic.getByRole("button", { name: "Remove all" }).click();
  await expect(classic.locator(".pool-hero[aria-pressed=true]")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toContainText("11 of 36");
  await page.keyboard.press("Escape"); // closes, like Done
  await expect(page.locator(".hero-pool-launcher h2")).toContainText("11 of 36");
  expect(errors).toEqual([]);
});

test("host sets the game's timers; everyone sees them; the game uses them", async ({ browser }) => {
  const errors: string[] = [];
  const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  collectErrors(host, errors);
  await host.goto("/?lang=en");
  await host.getByPlaceholder("e.g. Jason").fill("Alice");
  await host.getByRole("button", { name: "Create a room" }).click();
  const heading = host.getByRole("heading", { name: /^Room [A-Z]{5}$/ });
  await heading.waitFor();
  const code = ((await heading.textContent()) ?? "").slice(5);

  const guest = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  collectErrors(guest, errors);
  await guest.goto(`/?room=${code}&lang=en`);
  await guest.getByPlaceholder("e.g. Jason").fill("Bob");
  await guest.getByRole("button", { name: "Join" }).click();

  await host.getByLabel("Turn time").selectOption("45");
  await host.getByLabel("Time to respond").selectOption("10");
  await expect(guest.locator(".game-settings")).toContainText("45s");
  await expect(guest.locator(".game-settings")).toContainText("10s");
  await expect(guest.locator(".game-settings select")).toHaveCount(0); // read-only for guests

  await host.getByLabel("Hero pick & discard").selectOption("30");
  await expect(guest.locator(".game-settings")).toContainText("30s");

  // The Battle expansion: on unless the host turns it off.
  await expect(guest.locator(".game-settings")).toContainText("On (160 cards)");
  await host.getByLabel("Battle expansion").selectOption("off");
  await expect(guest.locator(".game-settings")).toContainText("Off (108 cards)");
  await host.getByLabel("Battle expansion").selectOption("on");
  await expect(guest.locator(".game-settings")).toContainText("On (160 cards)");

  // The game uses them. Every player's first prompt is the hero pick: 30 seconds.
  for (let i = 0; i < 2; i++) await host.getByRole("button", { name: "Add bot" }).click();
  await host.getByRole("button", { name: "Start game" }).click();
  const timer = host.locator(".action-bar.active [role=timer]");
  await expect(async () => {
    await step(guest, EN); // the guest keeps the game moving (it may pick first)
    await expect(host.locator(".hero-card").first()).toBeVisible({ timeout: 200 });
  }).toPass({ timeout: 60_000, intervals: [100] });
  const heroSecs = Number(await timer.textContent());
  expect(heroSecs).toBeGreaterThan(20);
  expect(heroSecs).toBeLessThanOrEqual(30);
  await host.locator(".hero-card").first().click();

  // The host's next prompt, whatever it is, runs on its own timer: 45s for the play
  // phase, 30s for a discard, 10s for a response.
  let checked = "";
  await expect(async () => {
    await step(guest, EN);
    if (!(await host.locator(".action-bar.active").isVisible().catch(() => false))) throw new Error("waiting for the host's turn to answer");
    const secs = Number(await timer.textContent());
    const title = (await host.locator(".action-title").textContent()) ?? "";
    const play = (await host.locator(".action-bar.active .end-phase").count()) > 0;
    const limit = play ? 45 : /discard/i.test(title) ? 30 : 10;
    expect(secs, `"${title}"`).toBeLessThanOrEqual(limit);
    expect(secs, `"${title}"`).toBeGreaterThan(limit - 10);
    checked = title;
  }).toPass({ timeout: 90_000, intervals: [100] });
  expect(checked).not.toBe("");
  expect(errors).toEqual([]);
});

test("background music: pick a track, mute silences it, and the choice is remembered", async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto("/?gallery=play_strike&lang=en");
  await page.locator(".table-screen").waitFor();
  const bgm = page.locator("audio.bgm");
  const state = () => bgm.evaluate((a: HTMLAudioElement) => ({ track: a.dataset.track ?? null, paused: a.paused, loop: a.loop, volume: a.volume }));
  await expect(bgm).toHaveCount(0); // off by default

  await page.getByRole("button", { name: "Settings" }).click();
  const music = page.locator(".bgm-settings");
  await expect(music.locator(".bgm-option")).toHaveText(["Off", "Play all", "First Song", "Second Song"]);
  await music.getByRole("button", { name: "Second Song" }).click();
  await expect.poll(state).toMatchObject({ track: "Second_Song.wav", paused: false, loop: true });
  await music.locator(".music-volume").fill("0.2");
  await expect.poll(state).toMatchObject({ volume: 0.2 });

  // "Play all" moves on when a track ends
  await music.getByRole("button", { name: "Play all" }).click();
  await expect.poll(state).toMatchObject({ track: "First_Song.wav", loop: false });
  await expect.poll(async () => (await state()).track).toBe("Second_Song.wav");

  await page.getByRole("button", { name: "Done" }).click();
  await page.locator(".mute-toggle").click();
  await expect.poll(state).toMatchObject({ paused: true });
  await page.locator(".mute-toggle").click();
  await expect.poll(state).toMatchObject({ paused: false });

  await page.reload();
  await page.locator(".table-screen").waitFor();
  await page.locator(".table-screen").click({ position: { x: 5, y: 5 } }); // (sound needs a click)
  await expect.poll(state).toMatchObject({ paused: false, volume: 0.2 });

  await page.getByRole("button", { name: "Settings" }).click();
  await page.locator(".bgm-settings").getByRole("button", { name: "Off", exact: true }).click();
  await expect.poll(state).toMatchObject({ track: null, paused: true });
  // (switching tracks or turning music off cancels a track still loading: that's expected)
  expect(errors.filter((e) => !/\/music\/.*ERR_ABORTED/.test(e))).toEqual([]);
});

test("theme: light repaints the table, and the choice is remembered", async ({ page }) => {
  await page.goto("/?gallery=play_strike&lang=en");
  await page.locator(".table-screen").waitFor();
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await theme()).toBe("dark"); // the default
  const dark = await bg();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.locator(".theme-settings").getByRole("button", { name: "Light" }).click();
  expect(await theme()).toBe("light");
  expect(await bg()).not.toBe(dark);
  await page.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await page.locator(".table-screen").waitFor();
  expect(await theme()).toBe("light");
  // Jade felt: a green table, also remembered
  await page.getByRole("button", { name: "Settings" }).click();
  await page.locator(".theme-settings").getByRole("button", { name: "Jade felt" }).click();
  expect(await theme()).toBe("jade");
  expect(await bg()).not.toBe(dark);
  await page.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await page.locator(".table-screen").waitFor();
  expect(await theme()).toBe("jade");
});
