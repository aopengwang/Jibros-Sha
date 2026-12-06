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
    version: "2.0",
    date: "2026-12-07",
    en: [
      "Custom cards: the host can shuffle our own cards into the deck (lobby: Custom cards), and pick which ones from a card picker like the hero list.",
      "First custom card: the Tesla Roadster (♠K), a -1 horse that cuts your distance to everyone by 99, so you are 1 from every player.",
      "Phones: the table now fits on one screen. Seats sit four to a row, the prompt sits just above your hand, and a phone on its side gets a smaller table that fits.",
      "Kim's Nuclear Threat is once per turn again. The result panel now turns the judgment card over itself (no separate judgment flip first), and hearts and diamonds show in red.",
    ],
    zh: [
      "自定义卡牌：房主可以将原创卡牌加入牌堆（大厅：自定义卡牌），并像选择武将一样挑选加入哪些卡牌。",
      "第一张自定义卡牌：特斯拉跑车（♠K），-1马，你计算与其他角色的距离-99，即与所有角色的距离均为1。",
      "手机：牌桌现在可以完整显示在一屏内。座位每行四个，提示栏位于手牌上方；横屏时牌桌会缩小以完整显示。",
      "金三胖的核威慑改回出牌阶段限一次。结果面板直接翻开判定牌（不再先播放普通判定动画），红桃和方块显示为红色。",
    ],
  },
  {
    version: "1.9",
    date: "2026-12-06",
    en: [
      "Jeffery's The Island: a whole beach along the bottom of the away player's card, with palm trees, a hut, a parasol and a crab.",
      "Sam Altman's RAM Overflow: RAM sticks spill out of the top of his card each time he gains one.",
      "Bigger whale for Mr. Liang's Distillation and a bigger pixel buddy for Dario; Donald's sanction seal is easier to read.",
      "Fake Death now floats on your own turn too, and Diddy's golden glow stays on during his turn.",
      "Marks' Communism: no longer set off by the 2 cards everyone draws in their draw phase; anything else counts (a trick, a skill's cards, taking cards), while he has fewer cards than his HP.",
    ],
    zh: [
      "杰弗里的小岛：离岛角色的卡牌底部出现整片海滩，有棕榈树、小屋、遮阳伞和螃蟹。",
      "奥特曼的内存溢出：每获得一根内存条，就有内存条从他的卡牌顶部溢出。",
      "梁武锋蒸馏的鲸鱼与达里奥的像素小伙伴变大了；川建国的制裁印章更清晰易读。",
      "诈死在自己的回合也会漂浮；滴滴的金光在他的回合也不会消失。",
      "马克思的共产主义：其他角色摸牌阶段正常摸的两张牌不再触发；其他获得牌的方式（锦囊、技能给予、获得他人的牌等）均可触发，仍需手牌数小于体力值。",
    ],
  },
  {
    version: "1.8",
    date: "2026-12-05",
    en: ["Mr. Liang's whale and Sam Altman's Probabilistic Model spin now use their real pictures."],
    zh: ["梁武锋的鲸鱼与奥特曼的概率模型旋转动画现在使用正式图片。"],
  },
  {
    version: "1.7",
    date: "2026-12-05",
    en: [
      "4-player games are back to 1 Lord, 1 Loyalist and 2 Rebels (the Lord still gets no extra HP at 4 players).",
      "Ended your turn by mistake? If you have to discard, a \"Back to play\" button takes you back to your play phase (as long as nothing else has happened yet).",
      "Kim's Nuclear Threat: a red-alert showdown to pick your suit, a result panel with both suits and the judgment, and on a hit a nuke flies across the board and goes off in a mushroom cloud.",
      "New animations: Mr. Liang's whale (DeepSeek, Distillation), Sam Altman's RAM tokens and Probabilistic Model spin, Jensen Huang's jacket, spy and GPUs, Dario's little pixel buddy, and Diddy stays golden while his Golden Baby Oil lasts.",
      "Long skill descriptions now scroll inside their pop-up.",
    ],
    zh: [
      "四人局恢复为1主公、1忠臣、2反贼（四人局主公仍不额外加体力）。",
      "误点结束回合？若需要弃牌，可以点“返回出牌”回到出牌阶段（只要期间没有发生其他事情）。",
      "金三胖的核威慑：红色警报对决界面选择花色，结果面板展示双方花色与判定牌；若命中，核弹飞越牌桌并升起蘑菇云。",
      "新动画：梁武锋的鲸鱼（深度求索、蒸馏），奥特曼的内存条标记与概率模型旋转，黄仁勋的皮衣、间谍与显卡，达里奥的像素小伙伴，以及滴滴在黄金婴儿油生效期间保持金光闪闪。",
      "较长的技能描述现在可以在弹窗内滚动。",
    ],
  },
  {
    version: "1.6",
    date: "2026-12-04",
    en: [
      "Kim's Nuclear Threat has no limit: use it as many times as you like in your play phase, even after it has gone off.",
      "Mao's Long March: the Snow Mountains (4th Li) now discard all his equipment, then he recovers 1 HP.",
    ],
    zh: [
      "金三胖的核威慑不再限次：出牌阶段可以使用任意次，引爆后也可以继续使用。",
      "毛的长征：雪山草地（第4枚“里”）改为弃置装备区内所有牌，然后回复1点体力。",
    ],
  },
  {
    version: "1.5",
    date: "2026-12-04",
    en: [
      "Biden's Dementia has no limit: use it as many times as you like in your play phase.",
      "On phones, the host can now add bots from the lobby.",
    ],
    zh: [
      "败登的老年痴呆不再限次：出牌阶段可以使用任意次。",
      "手机上，房主现在也可以在大厅添加电脑玩家。",
    ],
  },
  {
    version: "1.4",
    date: "2026-12-03",
    en: [
      "Mao's Long March: the Jinsha River (3rd Li) now only moves him 1 more place (no card drawn), and the Snow Mountains (4th Li) cost 1 HP whether or not he wears armor.",
      "Biden's Dementia: a Dodge or Nullify turned up now goes into his hand instead of being thrown away.",
      "Test room: switch heroes by clicking their cards, laid out like the lobby's hero list.",
    ],
    zh: [
      "毛的长征：巧渡金沙江（第3枚“里”）现在只额外移动一位（不再摸牌）；雪山草地（第4枚“里”）无论有无防具都失去1点体力。",
      "败登的老年痴呆：亮出的闪或无懈可击现在收入手牌，不再弃置。",
      "测试房间：点击武将牌即可更换武将，布局与大厅的武将列表相同。",
    ],
  },
  {
    version: "1.3",
    date: "2026-12-03",
    en: [
      "4-player games now deal a Lord, a Loyalist, a Rebel and a Spy (instead of two Rebels).",
      "At 4 players the Lord no longer gets 1 extra HP (larger tables keep it).",
      "Hard bots play the Rebel and Spy as a team while the Lord's side is ahead: a lone Rebel leaves the likely Spy alone, and the Spy helps and saves the Rebels and goes after the Loyalists instead of shielding a healthy Lord.",
      "Hard bots retrained for Biden and Diddy.",
    ],
    zh: [
      "4人局的身份改为主公、忠臣、反贼、内奸各一名（不再是两名反贼）。",
      "4人局主公不再额外获得1点体力（人数更多的牌局不变）。",
      "困难电脑在主公一方占优时会让反贼和内奸联手：孤身的反贼不再攻击疑似内奸的角色；内奸会帮助并救援反贼、攻击忠臣，不再保护体力充足的主公。",
      "困难电脑重新训练了败登和迪迪。",
    ],
  },
  {
    version: "1.2",
    date: "2026-12-03",
    en: [
      "Your role is now revealed with its own animation as the game starts: the role card flips over and a seal stamps on your goal.",
      "Hero pick: the Lord's chosen hero is shown beside your options, and your role is shown while you choose.",
      "Seats tidied up: debuffs others put on you (Slippery, Sanctioned, the Island) now sit down the card's left edge with the chain and delayed tricks; the kingdom seal moved under the card beside the hand count.",
      "Background music now only plays at the game table (not on the home or lobby screens), is a little softer, and fades out while What's up Beijing! plays.",
      "Do Nothing, Win's animation now shows a shorter title that fits beside the card.",
    ],
    zh: [
      "游戏开始时，你的身份会以专属动画揭晓：身份牌翻开，印章盖上你的胜利条件。",
      "选将：主公所选的武将会显示在你的可选武将旁，选将时也会显示你的身份。",
      "座位整理：其他角色施加给你的效果（润滑、制裁、岛上）现在与铁索和延时锦囊一起排在武将牌左侧；势力印章移到牌下方，位于手牌数旁边。",
      "背景音乐现在只在牌桌上播放（主页和大厅不再播放），音量稍低，并会在“我在北京”播放时淡出。",
      "躺赢的动画标题变短，能显示在武将牌旁边。",
    ],
  },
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
