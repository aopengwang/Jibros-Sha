/**
 * The dev log: what changed in each version, newest first, in both languages (players read
 * it: the "What's new" pop-up the first time they open a new version, and the Dev log button).
 *
 * Every commit adds an entry at the top: the next version (beta 1.0, 1.1, 1.2...), the date,
 * and what changed, written for players (not code changes they'd never notice).
 */
export interface DevLogEntry {
  /** "1.0", "1.1"...: shown as "Beta 1.0" (devlog.version) */
  version: string;
  date: string; // YYYY-MM-DD
  en: string[];
  zh: string[];
}

export const DEVLOG: DevLogEntry[] = [
  {
    version: "1.1",
    date: "2026-12-02",
    en: [
      "Biden reworked (Blue, 3 HP, no longer a Lord). Dementia: once a turn, discard a card and use the top card of the deck on the spot (a Dodge is thrown away). Sleepy Joe: he falls asleep as his turn ends; asleep, Barbarians and Arrows can't target him; anyone losing HP wakes him. Beauty Sleep: slept through a whole round with more than 2 players alive? Recover 1 HP.",
      "Diddy's Baby Oil can now be used on himself as Golden Baby Oil: his Strikes deal 1 extra damage for the rest of the turn. With its own golden animation.",
      "Kim now has 3 HP, and Mr. Liang 4 HP.",
      "Hard bots retrained for Biden, Diddy, Kim and Mr. Liang.",
    ],
    zh: [
      "败登重做（蓝，3体力，不再是主公武将）。老年痴呆：出牌阶段限一次，弃置一张牌，然后立即使用牌堆顶的牌（若为闪则弃置）。瞌睡乔：回合结束时入睡；入睡期间不能成为南蛮入侵和万箭齐发的目标；任意角色失去体力后醒来。美容觉：睡满一整轮且存活角色多于2名时，回复1点体力。",
      "迪迪的婴儿油现在可以对自己使用，成为黄金婴儿油：本回合剩余时间内其使用的击伤害+1。附带专属金色动画。",
      "金三胖体力改为3，梁武锋体力改为4。",
      "困难电脑重新训练了败登、迪迪、金三胖和梁武锋。",
    ],
  },
  {
    version: "1.0",
    date: "2026-12-02",
    en: [
      "First numbered beta! From now on, every update is listed here.",
      "New hero Biden (Blue, 3 HP): Sleepy Joe / Dark Brandon naps through a play phase to heal and draw, then wakes with an extra Strike; Dementia ignores other players' armor and horses; Presidential Pardon (Lord) saves a Blue hero once a round.",
      "New hero Mao (Red, 4 HP): Long March pays a card to move a seat clockwise (2 with 7+ players) and earns a Li token, with a milestone at each one up to the Grand Reunion; 25,000 Li draws 2 more; Great Famine (Lord) gives everyone else a Supply Shortage.",
      "New animations: the Great Famine's drought, the Long March map of China, a seating plan when players change places, Biden falling asleep and waking up, and Dementia's question marks.",
      "Jeffery's Fake Death reworked: it now skips your draw phase (you still play your turn), and each damage it prevents draws you 2 cards.",
      "Bot levels are now Easy / Medium / Hard. Hard is new: it plays each hero with choices trained over many thousands of games.",
      "On phones, hold a card, hero, skill or token to see its rules, like hovering with a mouse.",
      "Animations now always show on top: over your own hero card and your hand.",
    ],
    zh: [
      "第一个编号测试版！今后每次更新都会记录在这里。",
      "新武将败登（蓝，3体力）：瞌睡与觉醒可在出牌阶段入睡，回复体力并摸牌，下回合醒来化身黑暗布兰登，多使用一张击；老年痴呆无视其他角色的防具和坐骑；赦免（主公技）每轮可救下一名蓝势力角色。",
      "新武将毛（红，4体力）：长征弃置一张牌顺时针移动一个座位（7人及以上为两位）并获得“里”标记，每个标记都有一个里程碑，直到三军大会师；两万五千里多摸两张牌；大饥荒（主公技）令其他所有角色获得兵粮寸断。",
      "新动画：大饥荒的旱灾龟裂、长征的中国地图、换座时的座位示意图、败登入睡与醒来、老年痴呆的问号。",
      "杰弗里的诈死重做：改为跳过摸牌阶段（仍可正常出牌），每防止一次伤害摸两张牌。",
      "电脑难度改为简单／中等／困难。困难为新难度：每个武将的取舍都经过数千局对局训练。",
      "手机上长按牌、武将、技能或标记即可查看说明，与鼠标悬停相同。",
      "动画现在总是显示在最上层：不会再被你自己的武将牌和手牌挡住。",
    ],
  },
];

export const CURRENT_VERSION = DEVLOG[0].version;
