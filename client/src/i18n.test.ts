import { afterEach, describe as group, expect, it } from "vitest";
import { setContent } from "./content";
import { describe } from "./describe";
import { _DICTS_FOR_TESTS, _setLangForTests, memberName as i18nMemberName, serverText, t } from "./i18n";
import { actionTitle, optionLabel, respondText } from "./components/ActionBar";
import type { RespondReq } from "./types";

afterEach(() => _setLangForTests("en"));

const zhContent = {
  lang: "zh",
  cards: { strike: { title: "击", type: "basic" as const, text: "" }, dodge: { title: "闪", type: "basic" as const, text: "" } },
  heroes: [],
  skills: { iron_edict: { id: "iron_edict", tags: [], text: "", title: "铁令" } },
};

group("translation basics", () => {
  it("fills placeholders in both languages", () => {
    expect(t("table.turn", { n: 3 })).toBe("Turn 3");
    _setLangForTests("zh");
    expect(t("table.turn", { n: 3 })).toBe("第3回合");
  });

  it("every Chinese string is filled in and keeps the English placeholders", () => {
    // `zh` is typed against `en`, so a missing key already fails the TS build; this also
    // catches empty strings, dropped {placeholders}, and English left untranslated.
    const { en, zh } = _DICTS_FOR_TESTS;
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    const sameOk = new Set(["act.convert", "log.to"]); // only placeholders / symbols
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(zh[key], key).toBeTruthy();
      expect(vars(zh[key]), key).toEqual(vars(en[key]));
      if (!sameOk.has(key)) expect(zh[key], `${key} looks untranslated`).not.toBe(en[key]);
    }
  });

  it("shows bot names in the current language, human names untouched", () => {
    expect(i18nMemberName({ name: "Bot 3", bot: true }, 2)).toBe("Bot 3");
    _setLangForTests("zh");
    expect(i18nMemberName({ name: "Bot 3", bot: true }, 2)).toBe("电脑3");
    expect(i18nMemberName({ name: "Bot 3", bot: false }, 2)).toBe("Bot 3"); // a human called "Bot 3"
    expect(i18nMemberName({ name: "小明", bot: false }, 0)).toBe("小明");
    expect(i18nMemberName(undefined, 4)).toBe("玩家5");
  });

  it("translates known server errors and wraps unknown ones", () => {
    expect(serverText("the room is full")).toBe("The room is full.");
    _setLangForTests("zh");
    expect(serverText("the room is full")).toBe("房间已满。");
    expect(serverText("need 4-8 players")).toBe("需要4-8名玩家。");
    expect(serverText("choose exactly 1 target(s)")).toContain("choose exactly 1 target(s)");
  });
});

group("game text in Chinese", () => {
  it("log lines use Chinese wording and card names", () => {
    _setLangForTests("zh");
    setContent(zhContent);
    const name = (s: number | null | undefined) => `玩家${s}`;
    const strike = { id: 1, name: "strike", suit: "spade" as const, rank: 7 };
    expect(describe({ type: "use", seat: 0, card: strike, targets: [2] }, name)?.text).toBe("玩家0使用了击 ♠7 → 玩家2");
    expect(describe({ type: "damage", source: 0, target: 2, amount: 1, nature: "fire", hp: 2 }, name)?.text).toBe(
      "玩家2受到玩家0造成的1点火焰伤害（体力2）",
    );
    expect(describe({ type: "death", seat: 1, role: "rebel" }, name)?.text).toBe("玩家1阵亡，身份是反贼");
    expect(describe({ type: "skill", seat: 0, skill: "iron_edict", targets: [] }, name)?.text).toBe("玩家0发动了铁令");
  });

  it("Leather Jacket: a card worn as armor, and the armor choice, in both languages", () => {
    const content = (lang: string, strike: string, shield: string) => ({
      lang,
      cards: {
        strike: { title: strike, type: "basic" as const, text: "" },
        benevolent_shield: { title: shield, type: "equipment" as const, slot: "armor", text: "" },
      },
      heroes: [],
      skills: {},
    });
    const name = (s: number | null | undefined) => `P${s}`;
    const worn = { id: 1, name: "benevolent_shield", real: "strike", suit: "spade" as const, rank: 7 };
    setContent(content("en", "Strike", "Benevolent Shield"));
    expect(describe({ type: "equip", seat: 0, card: worn, slot: "armor" }, name)?.text).toBe("P0 wears Strike ♠7 as Benevolent Shield");
    expect(optionLabel("benevolent_shield")).toBe("Benevolent Shield"); // a card choice shows the card's name
    expect(optionLabel("let_draw")).toBe("Let them draw 1 card");
    _setLangForTests("zh");
    setContent(content("zh", "击", "仁王盾"));
    expect(describe({ type: "equip", seat: 0, card: worn, slot: "armor" }, name)?.text).toBe("P0将击 ♠7当作仁王盾置入装备区");
    expect(optionLabel("benevolent_shield")).toBe("仁王盾");
    expect(t("option.leather_jacket")).toBe("皮衣：将此牌当作哪种防具？");
  });

  it("Safety's offer to play reads as an offer, not as your play phase", () => {
    const strike = { id: 4, name: "strike", suit: "spade" as const, rank: 7 };
    const offer = {
      kind: "play" as const, seat: 1, error: null, options: [], conversions: [], skills: [],
      reason: "safety", about: 0, context: { card: strike, targets: [2] },
    };
    setContent({ lang: "en", cards: { strike: { title: "Strike", type: "basic" as const, text: "" } }, heroes: [], skills: {} });
    const name = (s: number | null | undefined) => `P${s}`;
    expect(actionTitle(offer, name, 1)).toBe("Safety: P0 uses Strike ♠7. Cancel it and use your own Strike instead? Pick it, then its targets.");
    expect(actionTitle({ ...offer, reason: null }, name, 1)).toBe("Your turn: play phase");
    _setLangForTests("zh");
    setContent({ lang: "zh", cards: { strike: { title: "杀", type: "basic" as const, text: "" } }, heroes: [], skills: {} });
    expect(actionTitle(offer, name, 1)).toBe("安全：P0使用了杀 ♠7。是否令其无效，改由你使用你的杀？请选择此牌及其目标。");
  });

  it("prompts are translated", () => {
    _setLangForTests("zh");
    setContent(zhContent);
    const req: RespondReq = {
      kind: "respond", seat: 1, error: null, card_name: "dodge", reason: "strike", about: 0,
      options: [5], conversions: [], context: {},
    };
    expect(respondText(req, (s) => (s === 0 ? "小明" : "你"), 1)).toBe("小明对你使用了击，是否打出闪？");
  });
});
