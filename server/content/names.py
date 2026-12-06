"""Display names + rules text for clients, in English or Chinese.

Content ids stay English snake_case everywhere; only what players read is localized.
English comes from CARD_NAMES / class docstrings / Hero.name; Chinese from content/i18n.py.
"""
from __future__ import annotations

from typing import Any

from engine import ROLE_TABLE, EquipDef, Ruleset
from engine.hero import skill_info

from .heroes import GAINED_SKILLS
from .i18n import LANGS, ZH_CARD_VARIANTS, ZH_CARDS, ZH_HEROES, ZH_SKILLS

CARD_NAMES: dict[str, str] = {
    "strike": "Strike", "dodge": "Dodge", "peach": "Peach",
    "ex_nihilo": "Something from Nothing", "dismantle": "Dismantle", "snatch": "Snatch",
    "duel": "Duel", "barbarians": "Barbarian Invasion", "arrows": "Arrow Barrage",
    "peach_garden": "Peach Garden", "harvest": "Bountiful Harvest", "nullify": "Nullify",
    "borrowed_sword": "Borrowed Sword", "indulgence": "Indulgence", "lightning": "Lightning",
    "crossbow": "Repeating Crossbow", "piercing_sword": "Piercing Sword", "twin_swords": "Twin Swords",
    "frost_blade": "Frost Blade", "dragon_glaive": "Dragon Glaive", "stone_axe": "Stone Axe",
    "serpent_spear": "Serpent Spear", "halberd": "Sky Halberd", "kirin_bow": "Kirin Bow",
    "eight_trigrams": "Eight Trigrams", "benevolent_shield": "Benevolent Shield",
    "plus_horse": "+1 Horse", "minus_horse": "-1 Horse",
    # Battle expansion
    "wine": "Wine", "fire_attack": "Fire Attack", "iron_chain": "Iron Chain",
    "supply_shortage": "Supply Shortage", "ancient_blade": "Ancient Blade",
    "vermilion_fan": "Vermilion Fan", "silver_lion": "Silver Lion", "rattan_armor": "Rattan Armor",
    # custom cards
    "tesla_roadster": "Tesla Roadster",
}

# How a Strike with a damage nature shows (it's still a "strike" to the rules): face id ->
# (title, rules text). Clients show `<nature>_strike` faces for them.
CARD_VARIANTS: dict[str, tuple[str, str]] = {
    "fire_strike": ("Fire Strike", "A Strike that deals fire damage."),
    "thunder_strike": ("Thunder Strike", "A Strike that deals thunder damage."),
}


# English skill titles that title-casing the id gets wrong (small words, apostrophes).
SKILL_NAMES: dict[str, str] = {
    "profit_from_loss": "Profit from Loss", "guard_the_throne": "Guard the Throne",
    "tit_for_tat": "Tit for Tat", "blood_for_blood": "Blood for Blood",
    "heavens_will": "Heaven's Will", "call_to_arms": "Call to Arms",
    "nothing_to_hide": "Nothing to Hide", "pirates_raid": "Pirate's Raid",
    "do_nothing_win": "Do Nothing, Win", "whats_up_beijing": "What's up Beijing!",
    "dodged_a_bullet": "Dodged a Bullet", "spacex": "SpaceX", "deepseek": "DeepSeek",
    "live_by_the_sword": "Live and Die by the Sword",
    "sanction_strike": "Sanctioned: Strikes", "sanction_trick": "Sanctioned: Tricks",
    "sanction_equipment": "Sanctioned: Equipment",
    "golden_oil": "Golden Baby Oil", "twenty_five_thousand_li": "25,000 Li",
}


def skill_title(skill_id: str) -> str:
    return SKILL_NAMES.get(skill_id) or skill_id.replace("_", " ").title()


def _clean(text: str) -> str:
    """One paragraph of rules text from a docstring: its wrapped lines joined back up, except
    that a line starting with "•" starts a new line (a list, shown one item to a line)."""
    out: list[str] = []
    for line in text.splitlines():
        line = " ".join(line.split())
        if not line:
            continue
        if line.startswith("•") or not out:
            out.append(line)
        else:
            out[-1] += " " + line
    return "\n".join(out)


def content_info(ruleset: Ruleset, lang: str = "en") -> dict[str, Any]:
    """Everything a client needs to render cards and heroes, in `lang` ("en" or "zh")."""
    if lang not in LANGS:
        lang = "en"
    zh = lang == "zh"
    cards = {}
    for name, d in ruleset.card_defs.items():
        title, text = CARD_NAMES.get(name, name), _clean(type(d).__doc__ or "")
        if zh and name in ZH_CARDS:
            title, text = ZH_CARDS[name]
        info: dict[str, Any] = {"title": title, "type": str(d.type), "text": text}
        if name in ZH_CARDS:
            info["zh"] = ZH_CARDS[name][0]  # always sent: seal / brush characters in both languages
        if isinstance(d, EquipDef):
            info["slot"] = str(d.slot)
            if d.attack_range is not None:
                info["range"] = d.attack_range
        cards[name] = info
        if getattr(d, "recastable", False):
            info["recast"] = True
    for face, (title, text) in CARD_VARIANTS.items():
        info = {"title": title, "type": "basic", "text": text, "zh": ZH_CARD_VARIANTS[face][0]}
        if zh:
            info["title"], info["text"] = ZH_CARD_VARIANTS[face]
        cards[face] = info
    heroes = []
    skills: dict[str, dict[str, Any]] = {}
    for h in ruleset.heroes.values():
        hd = h.to_dict()
        hd["zh"] = ZH_HEROES.get(h.id, h.name)  # brush-character portraits in both languages
        if zh and h.id in ZH_HEROES:
            hd["name"] = ZH_HEROES[h.id]
        for s in hd["skills"]:
            s["title"], s["text"] = skill_title(s["id"]), _clean(s["text"])
            if s["id"] in ZH_SKILLS:
                s["zh"] = ZH_SKILLS[s["id"]][0]
            if zh and s["id"] in ZH_SKILLS:
                s["title"], s["text"] = ZH_SKILLS[s["id"]]
            skills[s["id"]] = s
        heroes.append(hd)
    # Skills gained mid-game (e.g. Seize Power) aren't on any hero's starting list.
    for skill in GAINED_SKILLS:
        s = skill_info(skill)
        s["title"], s["text"] = skill_title(s["id"]), _clean(s["text"])
        if s["id"] in ZH_SKILLS:
            s["zh"] = ZH_SKILLS[s["id"]][0]
        if zh and s["id"] in ZH_SKILLS:
            s["title"], s["text"] = ZH_SKILLS[s["id"]]
        skills.setdefault(s["id"], s)
    # Which roles a game of N players deals (the lobby shows it before you start).
    roles = {str(n): [str(r) for r in table] for n, table in ROLE_TABLE.items()}
    # Our own cards a room can shuffle in (the lobby's card picker): each copy's suit and rank.
    from .standard import CUSTOM_SPEC  # (here: standard imports this module's neighbours)

    custom = [
        {"name": name, "copies": [{"suit": str(suit), "rank": r} for suit, ranks, _ in lines for r in ranks]}
        for name, lines in CUSTOM_SPEC.items()
    ]
    for c in custom:
        cards[c["name"]]["custom"] = True
    return {"lang": lang, "cards": cards, "heroes": heroes, "skills": skills, "roles": roles, "custom_cards": custom}
