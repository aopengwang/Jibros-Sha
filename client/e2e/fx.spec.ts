// Big table moments, replayed in the animation lab (/?fx): no game needed, nothing random.
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });

/** Record every killing-blow card ever shown, and the most on screen at once. */
async function watchBlows(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __blows: { seen: number; most: number } };
    w.__blows = { seen: 0, most: 0 };
    const known = new WeakSet<Element>();
    new MutationObserver(() => {
      const cards = document.querySelectorAll(".kill-card");
      cards.forEach((el) => {
        if (!known.has(el)) w.__blows.seen++;
        known.add(el);
      });
      w.__blows.most = Math.max(w.__blows.most, cards.length);
    }).observe(document, { subtree: true, childList: true });
  });
}
const blows = (page: Page) => page.evaluate(() => (window as unknown as { __blows: { seen: number; most: number } }).__blows);
const sounds = (page: Page) => page.evaluate(() => [...((window as unknown as { __sgsSounds?: string[] }).__sgsSounds ?? [])]);

async function openLab(page: Page, effect: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?fx=${effect}&lang=en`);
  await page.locator(".table-screen").waitFor();
}

test("killing blow: the killer's card slams the victim, who falls on impact", async ({ page }) => {
  await watchBlows(page);
  await openLab(page, "kill");
  const killer = await page.getByLabel("Killer / source").inputValue();
  const victim = await page.getByLabel("Victim / target").inputValue();
  const victimSeat = page.locator(`[data-seat="${victim}"]`);
  await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)

  // The blow: a copy of the killer's own hero card, while the victim still looks alive.
  const card = page.locator(".kill-card");
  await expect(card).toBeVisible();
  await expect(card.locator(".hero-face")).toHaveCount(1);
  const killerHero = await page.locator(`[data-seat="${killer}"] .hero-face`).getAttribute("class");
  expect(await card.locator(".hero-face").getAttribute("class")).toBe(killerHero);
  await expect(victimSeat).toHaveAttribute("data-fx-hold", "");
  await expect(victimSeat.locator(".seat")).toHaveClass(/dead/); // dead in the game already...
  await expect(victimSeat.locator(".death-stamp")).toBeHidden(); // ...but not shown until impact

  // Impact and after: the stamp lands, the gong sounds after the slam, the layer clears.
  await expect(victimSeat.locator(".death-stamp")).toBeVisible();
  await expect(victimSeat).not.toHaveAttribute("data-fx-hold");
  await expect(card).toHaveCount(0);
  const heard = await sounds(page);
  expect(heard.indexOf("slam"), heard.join(",")).toBeGreaterThanOrEqual(0);
  expect(heard.indexOf("death")).toBeGreaterThan(heard.indexOf("slam"));
  expect(await page.locator(".fx-layer > *").count()).toBe(0);
});

test("two deaths at once play one after the other", async ({ page }) => {
  await watchBlows(page);
  await openLab(page, "double");
  const second = page.locator(`[data-seat="${await page.getByLabel("Second victim").inputValue()}"]`);
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(page.locator(".kill-card")).toBeVisible();
  // the second victim waits its turn, still looking alive
  await expect(second).toHaveAttribute("data-fx-hold", "");
  await expect(second.locator(".death-stamp")).toBeVisible({ timeout: 8000 });
  await expect(page.locator(".kill-card")).toHaveCount(0);
  expect(await blows(page)).toEqual({ seen: 2, most: 1 });
});

test("slow motion stretches the blow", async ({ page }) => {
  await openLab(page, "kill");
  await page.getByRole("button", { name: "0.25×" }).click();
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(page.locator(".kill-card")).toBeVisible();
  // at 1× the whole blow is over in about 2 s; at 0.25× it is still in the air
  await page.waitForTimeout(2500);
  await expect(page.locator(".kill-card")).toBeVisible();
});

test("kill streak: a banner after the blow, fiercer the more kills, with its fanfare", async ({ page }) => {
  await openLab(page, "streak");
  for (const [kills, title] of [
    ["2", "Double Kill"],
    ["7", "Unstoppable"],
  ] as const) {
    await page.getByLabel("Kills", { exact: true }).selectOption(kills);
    await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)
    const banner = page.locator(".kill-streak");
    await expect(page.locator(".kill-card")).toBeVisible(); // the killing blow comes first...
    await expect(banner).toBeVisible({ timeout: 5000 }); // ...then the streak
    await expect(page.locator(".kill-card")).toHaveCount(0);
    await expect(banner.locator(".streak-title")).toHaveText(title);
    await expect(banner).toHaveAttribute("data-level", kills);
    await expect(banner.locator("[class*=mark]")).toHaveCount(Number(kills) + 1); // (the marks row + one mark per kill)
    await expect(banner).toHaveCount(0, { timeout: 6000 });
    expect(await sounds(page)).toContain(`streak${kills}`);
  }
});

test("kill streak in Chinese", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?fx=streak&lang=zh");
  await page.locator(".table-screen").waitFor();
  await page.getByLabel("Kills", { exact: true }).selectOption("3");
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(page.locator(".kill-streak .streak-title")).toHaveText("三杀", { timeout: 5000 });
});

test("skills stamp their seal on the hero card", async ({ page }) => {
  await openLab(page, "skillCard");
  const killer = await page.getByLabel("Killer / source").inputValue();
  await page.getByRole("button", { name: /^Play/ }).click();
  const casts = page.locator(".skill-cast");
  await expect(casts).toHaveCount(3); // the converting skill, the armour, the victim's own skill
  await expect(casts.nth(1)).toHaveAttribute("data-title", "Eight Trigrams");
  // over the user's hero card
  const face = (await page.locator(`[data-seat="${killer}"] .hero-face`).boundingBox())!;
  const seal = (await casts.first().boundingBox())!;
  expect(Math.abs(seal.x + seal.width / 2 - (face.x + face.width / 2))).toBeLessThan(4);
  await expect(casts).toHaveCount(0, { timeout: 5000 });
});

test("judgment: a panel in the middle of the table says what's judged, the card turns over and a seal stamps the outcome", async ({ page }) => {
  await openLab(page, "judge");
  const arena = (await (page.locator(".arena").count() ? page.locator(".arena") : page.locator(".fx-layer, body").first()).boundingBox())!;
  // Always green for a hit and red for a miss, whatever was judged.
  for (const [effect, word, result, colour, sound] of [
    ["judge", "Hit!", "hit", "rgb(95, 179, 145)", "judgeHit"],
    ["judgeMiss", "Miss", "miss", "rgb(227, 98, 75)", "judgeMiss"],
  ] as const) {
    await page.getByLabel("Effect").selectOption(effect);
    await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)
    const fx = page.locator(".judgment-fx"); // the panel
    await expect(fx).toHaveCount(1);
    await expect(fx).toHaveAttribute("data-result", result);
    await expect(fx.locator(".judgment-title")).toContainText(/judgment/); // whose, for what
    await expect(fx.locator(".judgment-seal")).toContainText(word);
    await expect(fx.locator(".judgment-seal")).toHaveCSS("border-top-color", colour);
    const card = fx.locator(".card"); // a copy of the judgment card...
    await expect(card).toHaveCount(1);
    const box = (await card.boundingBox())!; // ...in the middle of the table
    expect(Math.abs(box.x + box.width / 2 - (arena.x + arena.width / 2))).toBeLessThan(12);
    await expect(fx).toHaveCount(0, { timeout: 10_000 });
    expect(await sounds(page)).toContain(sound);
  }
});

test("cards changing hands fly from seat to seat, face down when you may not see them", async ({ page }) => {
  await openLab(page, "transfer");
  const centreOf = async (seat: string) => {
    const b = (await page.locator(`[data-seat="${seat}"] .hero-face`).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const killer = await page.getByLabel("Killer / source").inputValue();
  const victim = await page.getByLabel("Victim / target").inputValue();
  await page.getByRole("button", { name: /^Play/ }).click();
  // The Snatch: the stolen card (you were shown it) flies from the victim to the thief...
  const fly = page.locator(".card-transfer");
  await expect(fly).toHaveCount(1);
  await expect(fly).toHaveAttribute("data-face", "up");
  // (it's placed at the thief and starts out offset back to the victim: the same direction)
  const offset = async (face: string) =>
    page.locator(`.card-transfer[data-face="${face}"]`).evaluate((el) => {
      const st = (el as HTMLElement).style;
      return { x: parseFloat(st.getPropertyValue("--dx")), y: parseFloat(st.getPropertyValue("--dy")) };
    });
  const [a, b] = [await centreOf(killer), await centreOf(victim)];
  const d = await offset("up");
  // how closely two directions agree: 1 = exactly the same way
  const same = (u: { x: number; y: number }, v: { x: number; y: number }) => (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y));
  expect(same(d, { x: b.x - a.x, y: b.y - a.y })).toBeGreaterThan(0.99);
  // ...then a hidden hand card goes back the other way, face down.
  await expect(page.locator('.card-transfer[data-face="down"]')).toHaveCount(1, { timeout: 3000 });
  const back = await offset("down");
  expect(same(back, { x: a.x - b.x, y: a.y - b.y })).toBeGreaterThan(0.99);
  await expect(fly).toHaveCount(0, { timeout: 3000 });
});

test("drawing: cards fly from the deck, face up to you and face down to others", async ({ page }) => {
  await openLab(page, "draw");
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(page.locator('.card-transfer[data-face="up"]')).toHaveCount(2); // yours
  await expect(page.locator('.card-transfer[data-face="down"]')).toHaveCount(2, { timeout: 3000 }); // theirs
  await expect(page.locator(".card-transfer")).toHaveCount(0, { timeout: 3000 });
  expect(await sounds(page)).toContain("card"); // cards moving make the card sound
});

test("the deck runs out: the discards are shuffled into a new deck before the draw", async ({ page }) => {
  await openLab(page, "reshuffle");
  await page.getByRole("button", { name: /^Play/ }).click();
  const shuffle = page.locator(".deck-shuffle");
  await expect(shuffle).toHaveCount(1);
  // over the deck
  const deck = (await page.locator('[data-pile="draw"] > :first-child').boundingBox())!;
  const at = (await shuffle.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }; // (a 0×0 anchor)
  expect(Math.hypot(at.x - (deck.x + deck.width / 2), at.y - (deck.y + deck.height / 2))).toBeLessThan(6);
  // the draw is dealt from the new deck: its cards wait for the shuffle
  const drawn = page.locator(".card-transfer");
  await expect(drawn).toHaveCount(2);
  expect(await drawn.first().evaluate((el) => parseFloat((el as HTMLElement).style.getPropertyValue("--delay")))).toBeGreaterThanOrEqual(1200);
  await expect(shuffle).toHaveCount(0, { timeout: 4000 });
  await expect(drawn).toHaveCount(0, { timeout: 4000 });
  expect(await sounds(page)).toContain("shuffle");
});

test("SpaceX: a rocket rises from the seat, lights up and climbs off the top of the table", async ({ page }) => {
  await openLab(page, "launch");
  const seat = page.locator(`[data-seat="${await page.getByLabel("Victim / target").inputValue()}"]`);
  await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)
  const rocket = page.locator(".launch-fx .launch-rocket");
  await expect(rocket).toHaveCount(1);
  // on the pad: over the hero card
  const face = (await seat.locator(".hero-face").boundingBox())!;
  await page.waitForTimeout(500);
  const pad = (await rocket.boundingBox())!;
  expect(Math.abs(pad.x + pad.width / 2 - (face.x + face.width / 2))).toBeLessThan(10);
  expect(pad.y).toBeLessThan(face.y + face.height);
  // As it lifts off, the equipment it gave up is jettisoned: the real cards, one each side.
  const gear = page.locator(".launch-fx .launch-eject");
  await expect(gear).toHaveCount(2);
  expect(await gear.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.card))).toEqual(["plus_horse", "eight_trigrams"]);
  await page.waitForTimeout(1000); // ≈ 1.5 s: hanging there, face up, to be read
  await expect(gear.nth(0).locator(".card")).toBeVisible();
  await expect(gear.nth(0).locator(".card")).toHaveAttribute("aria-label", /^\+1 Horse/);
  const [left, right] = [(await gear.nth(0).locator(".card").boundingBox())!, (await gear.nth(1).locator(".card").boundingBox())!];
  const mid = face.x + face.width / 2;
  expect(left.x + left.width).toBeLessThan(mid); // blown out to the left...
  expect(right.x).toBeGreaterThan(mid); // ...and to the right
  // then it climbs away: higher and higher, off the top
  await page.waitForTimeout(600);
  const up = await rocket.boundingBox();
  expect(up === null || up.y + up.height < pad.y).toBe(true);
  await expect(page.locator(".launch-fx")).toHaveCount(0, { timeout: 3000 });
  expect(await sounds(page)).toContain("launch");
});

test("launched Strikes fire a missile at the target; ordinary ones don't", async ({ page }) => {
  await openLab(page, "missile");
  const target = page.locator(`[data-seat="${await page.getByLabel("Victim / target").inputValue()}"] .hero-face`);
  await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)
  const fx = page.locator(".missile-fx");
  await expect(fx).toHaveCount(1);
  await expect(fx.locator(".missile")).toHaveCount(1); // in the air...
  await expect(fx.locator(".missile")).toHaveCount(0, { timeout: 2000 }); // ...then it hits
  // the blast is on the target's card
  const face = (await target.boundingBox())!;
  const boom = (await fx.locator(".missile-boom").boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }; // (a 0×0 anchor)
  expect(Math.hypot(boom.x - (face.x + face.width / 2), boom.y - (face.y + face.height / 2))).toBeLessThan(6);
  await expect(fx).toHaveCount(0, { timeout: 2000 });
  const heard = await sounds(page);
  expect(heard.indexOf("boom")).toBeGreaterThan(heard.indexOf("missile"));

  // an ordinary Strike: no missile
  await page.getByRole("button", { name: "Game board" }).click();
  await page.getByLabel("Effect").selectOption("strike");
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(page.locator(".fx-layer > *").first()).toBeAttached();
  await page.waitForTimeout(400);
  await expect(fx).toHaveCount(0);
});

test("the Chairman's aura: a quick one for Aura Farmer, a big one for Do Nothing, Win", async ({ page }) => {
  await openLab(page, "aura");
  const face = (await page.locator(`[data-seat="${await page.getByLabel("Victim / target").inputValue()}"] .hero-face`).boundingBox())!;
  await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)
  const fx = page.locator(".aura-fx");
  await expect(fx).toHaveCount(1);
  await expect(fx).toHaveAttribute("data-size", "small");
  const at = (await fx.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }; // (a 0×0 anchor at the card's centre)
  expect(Math.hypot(at.x - (face.x + face.width / 2), at.y - (face.y + face.height / 2))).toBeLessThan(6);
  await expect(page.locator(".skill-cast")).toHaveCount(0); // (the aura instead of the usual seal)
  await expect(fx).toHaveCount(0, { timeout: 3000 }); // quick: gone in about a second
  expect(await sounds(page)).toContain("aura");

  await page.getByLabel("Effect").selectOption("auraBig");
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(fx).toHaveAttribute("data-size", "big");
  await expect(fx.locator(".aura-title")).toHaveText("Do Nothing, Win");
  await page.waitForTimeout(1300);
  await expect(fx).toHaveCount(1); // the big one lasts longer
  await expect(fx).toHaveCount(0, { timeout: 3000 });
  expect(await sounds(page)).toContain("auraBig");
});

test("Marks: the hammer and sickle flashes once on his card when he uses a skill", async ({ page }) => {
  await openLab(page, "hammer");
  const face = (await page.locator(`[data-seat="${await page.getByLabel("Killer / source").inputValue()}"] .hero-face`).boundingBox())!;
  await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)
  const fx = page.locator(".hammer-fx");
  await expect(fx).toHaveCount(1);
  const at = (await fx.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }; // (a 0×0 anchor at the card's centre)
  expect(Math.hypot(at.x - (face.x + face.width / 2), at.y - (face.y + face.height / 2))).toBeLessThan(6);
  await expect(fx.locator(".hammer-emblem svg")).toBeAttached();
  await expect(page.locator(".skill-cast")).toHaveCount(0); // (instead of the usual seal)
  await expect(fx).toHaveCount(0, { timeout: 3000 });
  expect(await sounds(page)).toContain("anvil");
});

test("a card played as another shows the real card, with what it became see-through on top", async ({ page }) => {
  await openLab(page, "skillCard");
  await page.getByRole("button", { name: /^Play/ }).click();
  const played = page.locator(".play-converted");
  await expect(played).toHaveCount(1);
  await expect(played).toHaveAttribute("aria-label", /^Strike, played using Peach ♦9$/);
  await expect(played.locator(".play-real")).toContainText("Peach");
  const ghost = played.locator(".play-as");
  await expect(ghost).toContainText("Strike");
  expect(Number(await ghost.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(1);
});

test("a played card flies in and lands exactly on its spot (a converted one: on the see-through copy)", async ({ page }) => {
  await openLab(page, "skillCard");
  await page.getByRole("button", { name: /^Play/ }).click();
  await page.locator(".card-flight").first().waitFor();
  // Freeze each flight on its last frame, then compare it with the card it hands over to.
  const gaps = await page.evaluate(() => {
    const out: { converted: boolean; dx: number; dy: number; dw: number }[] = [];
    for (const f of Array.from(document.querySelectorAll<HTMLElement>(".card-flight"))) {
      for (const a of f.getAnimations()) {
        a.pause();
        a.currentTime = Number(a.effect!.getComputedTiming().endTime) - 1;
      }
      const flying = f.querySelector(".card")!.getBoundingClientRect();
      const name = f.querySelector(".card")!.getAttribute("aria-label") ?? "";
      const slots = Array.from(document.querySelectorAll<HTMLElement>("[data-play-key]"));
      const shown = (s: HTMLElement) => s.querySelector(".play-as .card") ?? s.querySelector(".card"); // (what the play became)
      const slot = slots.find((s) => (shown(s)?.getAttribute("aria-label") ?? "") === name);
      if (!slot) continue;
      const ghost = slot.querySelector(".play-as .card");
      const target = (ghost ?? slot.querySelector(".card"))!.getBoundingClientRect();
      out.push({
        converted: !!ghost,
        dx: Math.abs(flying.x + flying.width / 2 - (target.x + target.width / 2)),
        dy: Math.abs(flying.y + flying.height / 2 - (target.y + target.height / 2)),
        dw: Math.abs(flying.width - target.width),
      });
    }
    return out;
  });
  expect(gaps.length).toBeGreaterThanOrEqual(2);
  expect(gaps.some((g) => g.converted) && gaps.some((g) => !g.converted)).toBe(true);
  for (const g of gaps) {
    expect(g.dx, JSON.stringify(g)).toBeLessThan(3);
    expect(g.dy, JSON.stringify(g)).toBeLessThan(3);
    expect(g.dw, JSON.stringify(g)).toBeLessThan(3); // (the converted one shrinks to the copy's size)
  }
});

test("new heroes' skills strike their own emblem (on the user, or on the target) instead of a seal", async ({ page }) => {
  await openLab(page, "emblems");
  const killer = await page.getByLabel("Killer / source").inputValue();
  const victim = await page.getByLabel("Victim / target").inputValue();
  const centre = async (seat: string) => {
    const b = (await page.locator(`[data-seat="${seat}"] .hero-face`).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const [k, v] = [await centre(killer), await centre(victim)];
  await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)
  const seen: string[] = [];
  // Dario's Safety lands on the player whose card he cancels; the others on their user
  for (const [skill, on] of [["safety", v], ["token_reset", k], ["probabilistic_model", k]] as const) {
    const fx = page.locator(`.emblem-fx[data-skill="${skill}"]`);
    await expect(fx).toHaveCount(1, { timeout: 4000 });
    const at = (await fx.boundingBox()) ?? { x: 0, y: 0 };
    expect(Math.hypot(at.x - on.x, at.y - on.y), skill).toBeLessThan(6);
    await expect(fx.locator(".emblem-symbol svg")).toBeAttached();
    seen.push(skill);
  }
  await expect(page.locator(".skill-cast")).toHaveCount(0); // (instead of the usual seal)
  expect(seen).toHaveLength(3);
  expect(await sounds(page)).toContain("slam");
});

test("The Island: an island sits under the card of a player who stays away", async ({ page }) => {
  await openLab(page, "island");
  const victim = page.locator(`[data-seat="${await page.getByLabel("Victim / target").inputValue()}"]`);
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(page.locator('.emblem-fx[data-skill="the_island"]')).toHaveCount(1);
  await expect(victim.locator(".island-away")).toBeVisible({ timeout: 4000 });
});

test("Fake Death: a tombstone, then the card stays pale while playing dead", async ({ page }) => {
  await openLab(page, "fakeDeath");
  const victim = page.locator(`[data-seat="${await page.getByLabel("Victim / target").inputValue()}"]`);
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(page.locator('.emblem-fx[data-skill="fake_death"]')).toHaveCount(1);
  await expect(victim.locator(".hero-face.playing-dead")).toBeVisible();
});

test("baby oil: a bottle is thrown from Diddy at the target and splashes on their card", async ({ page }) => {
  await openLab(page, "babyOil");
  const from = page.locator(`[data-seat="${await page.getByLabel("Killer / source").inputValue()}"] .hero-face`);
  const seat = page.locator(`[data-seat="${await page.getByLabel("Victim / target").inputValue()}"]`);
  const chip = seat.locator('.token[data-token="slippery"]');
  await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)
  // The bottle leaves the thrower's card: it starts out nearer the thrower than the target...
  const bottle = page.locator(".oil-fx .oil-bottle");
  await expect(bottle).toHaveCount(1);
  const centre = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const dist = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y);
  const [a, b] = [centre((await from.boundingBox())!), centre((await seat.locator(".hero-face").boundingBox())!)];
  const start = centre((await bottle.boundingBox())!);
  expect(dist(start, a)).toBeLessThan(dist(start, b));
  await expect(chip).toBeHidden(); // (the marker waits for the oil)
  // ...and bursts on the target's: the splash over their card, and their Slippery chip.
  await expect(bottle).toHaveCount(0, { timeout: 3000 });
  await expect(chip).toBeVisible();
  const face = (await seat.locator(".hero-face").boundingBox())!;
  const splash = (await page.locator(".oil-fx .oil-splash").boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }; // (a 0×0 anchor)
  expect(Math.abs(splash.x - (face.x + face.width / 2))).toBeLessThan(6);
  await expect(page.locator(".oil-fx")).toHaveCount(0, { timeout: 3000 });
  const heard = await sounds(page);
  expect(heard.indexOf("splat")).toBeGreaterThan(heard.indexOf("whoosh"));
});

test("tariff: a giant stamp falls on the target; their Tariff chip shows on impact, with a thud", async ({ page }) => {
  await openLab(page, "tariff");
  const victim = await page.getByLabel("Victim / target").inputValue();
  const seat = page.locator(`[data-seat="${victim}"]`);
  const chip = seat.locator('.token[data-token="tariff"]');
  await page.getByRole("button", { name: /^Play/ }).click(); // (the click also unlocks audio)
  const fx = page.locator(".tariff-fx");
  await expect(fx).toHaveCount(1);
  await expect(chip).toHaveCount(1); // already in the game...
  await expect(chip).toBeHidden(); // ...but held back while the stamp is in the air
  // It lands on the target's hero card, and the chip appears.
  await expect(chip).toBeVisible({ timeout: 3000 });
  await expect(fx.locator(".tariff-imprint")).toContainText("税");
  const face = (await seat.locator(".hero-face").boundingBox())!;
  const imprint = (await fx.locator(".tariff-imprint").boundingBox())!;
  expect(Math.abs(imprint.x + imprint.width / 2 - (face.x + face.width / 2))).toBeLessThan(12);
  await expect(fx).toHaveCount(0, { timeout: 3000 });
  expect(await sounds(page)).toContain("tariff");
});

test("judgment before the death it causes (Lightning)", async ({ page }) => {
  await watchBlows(page);
  await openLab(page, "judgeKill");
  const victim = page.locator(`[data-seat="${await page.getByLabel("Victim / target").inputValue()}"]`);
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(page.locator(".judgment-fx")).toHaveCount(1);
  await expect(victim.locator(".death-stamp")).toBeHidden(); // the fall waits for the judgment
  await expect(page.locator(".judgment-fx")).toHaveCount(0, { timeout: 10_000 });
  await expect(victim.locator(".death-stamp")).toBeVisible({ timeout: 6000 });
  expect((await blows(page)).seen).toBe(0); // (no killer: only the impact)
});

test("reduced motion: no blow, the victim falls at once", async ({ browser }) => {
  const page = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await watchBlows(page);
  await openLab(page, "kill");
  const victim = page.locator(`[data-seat="${await page.getByLabel("Victim / target").inputValue()}"]`);
  await page.getByRole("button", { name: /^Play/ }).click();
  await expect(victim.locator(".death-stamp")).toBeVisible();
  await expect(victim).not.toHaveAttribute("data-fx-hold");
  expect((await blows(page)).seen).toBe(0);
  expect(await sounds(page)).toContain("death");
});
