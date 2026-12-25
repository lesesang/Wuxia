// 한 생의 진행을 맡는 상태 기계. 화면(ui.js)은 이 객체의 상태를 그리고 메서드를 부른다.
import { Battle, enemyPool, Enemy, statureEnemy, useConsumable } from "./battle.js";
import { GRADE_ORDER, Player, Skill, STAT_NAMES } from "./character.js";
import { DB } from "./data.js";
import {
  grantStartGear, grantStartSkills, advanceChain, applyEffects, failChain, checkRequires, dueChainEvent, enemyIntro, LAST_CHAIN_TURN, pickActionEvent, pickFortune, pickRandomEvent, sectBarred, resolveChoice, reactiveLine, startChain, storyEventForTurn, dueOriginEvent, dueManorEvent, pendingOriginEvents, playable,
} from "./events.js";
import { buy, openMarket, sell } from "./market.js";
import {
  activeContent, addKarma, claimAchievements, clearCheckpoint, extraSlots, loadCheckpoint, loadMeta, readMeta, recordRun, saveCheckpoint, legacyPowers, storeLegacy, canLeaveLegacy, beatFinal, sideEnding, rewardTraits, upgradeTraits, sameLegacy, takeProvisions, takeGate, updateGlobalCodex, updateKnown, difficultyOpen, recordDifficultyClear,
} from "./meta.js";
import { pick, pickWeighted, randInt, rng } from "./rng.js";
import {
  ALIGNMENT_CAP, alignTier, applyGrowth, byname, CHAPTER_STARTS, checkBreakthrough, checkGoodEnding, checkSaengsa,
  scaledGrowth, hasEffect, fameRank, FOCUS_DRIFT, focusedSide, getChapter, getChapterInfo, getMonth, getYear, isMarketTurn, auraText, isNamed, perkTrait, realmFit, enemyRealmIndex, returnedLine, standIn, realmIndex, sideOrigin, sideDeepLine, difficultyRank, sumEffect, talkPool, traitSlots,
  personalize, DEFAULT_DIFFICULTY, difficultyOf,
  ALIGNMENTS, ALIGN_STEPS,
} from "./rules.js";
import { halpun, josa } from "./josa.js";

const SIDE_WEAKEN_CAP = 30; // 외전의 마지막 상대는 인연으로 이만큼까지 약해진다
const FINAL_UNLEASH_FROM = 880; // 평균 기량이 이보다 높으면 천마가 숨긴 힘을 꺼낸다
const FINAL_UNLEASH_HP = 0.7;
const FINAL_UNLEASH_ATTACK = 0.33;
const NATURAL_REGEN = 5;
const MAX_TURN_REGEN = 30;
const EXPLORE_BATTLE = 0.35; // 나머지는 사건과 기연
const EXPLORE_EVENT = 0.57;
const SPARRING_CHANCE = 0.65;
const TRAIN_BONUS_BASE = 0.05;
const TRAIN_GROWTH = [12, 16]; // 수련과 운기로 오르는 기량
const REST_HEAL = [40, 50]; // 요양의 체력과 내력 회복(할푼)
const ACTION_EVENT_RATE = 0.55; // 수련, 운기, 요양 중에 그 일에 얽힌 사건을 만날 확률
const SIDE_LATE_ACTION_RATE = 0.7; // 외전의 4장과 5장에서는 줄거리가 성글어 그 일에 얽힌 사건을 더 자주 만난다
const CALM_ACTION_RATE = 0.85; // 지난달이 조용했으면 수련, 운기, 요양 중의 사건을 이만큼 만난다
const DEEP_MONTH_RATE = 0.25; // 깊은 강호의 소식이 달의 문장에 끼는 확률
const DEEP_BOSSES = ["천마"];
const OWN_SCALE = ["천마", "혈마", "혈마미완"];
const LORE_RATE = 0.2; // 강호의 오랜 내력이 귀에 들어오는 확률
const TRAIN_MASTERY_RATE = 2; // 수련이 주무공에
const MIND_MASTERY_RATE = 5; // 운기가 심법에
const INSIGHT_MASTERY_RATE = 1.5;
const ART_TRAIN_RATE = 4; // 수련이 경공에
const INSIGHT_CHANCE = 0.3;
const GAUNTLET_REST = 20;
const LOG_LIMIT = 40;
const LEGACY_LAST_TURN = 12; // 이어받을 유산은 첫 해 안에 찾는다
const LEGACY_FIND_RATE = 0.25;
const VALID_ACTIONS = ["수련", "명상", "탐색", "휴식"];
const SAME_SIDE_WEIGHT = 0.3;
// 외전의 길에서는 본편 줄거리의 큰 이름(십이마장, 무림맹, 천마의 측근과 신교 장로)이 덜 나온다. 같은 강호이니 없애지는 않는다
export const SIDE_MAIN_CAST_RATE = 0.3;
const MAIN_CAST = /십이마장|무림맹|천마/;
const VALID_BATTLE_ACTIONS = ["기본공격", "비기", "심법", "경공", "소비품", "도주"];

/** 돌파의 대사. 경지마다 본문이 있고 출신, 성향, 주무공에 따른 반응이 한 줄씩 붙는다. */
function breakthroughLines(p, next) {
  const data = DB.realms.breakthrough?.[next];
  if (!data) return [];
  const lines = [...data.text];
  const side = p.dominantAlignment();
  const category = p.bestSkill()?.category;
  const fame = p.fame >= 300 ? data.fame?.높음 : p.fame < 50 ? data.fame?.낮음 : null;
  for (const line of [data.flourish && pick(data.flourish), data.origin?.[p.originKey], p.sect && data.sect?.[p.sect], side && data.side?.[side], category && data.category?.[category], fame]) {
    if (line) lines.push(auraText(line, category));
  }
  return lines;
}

const MONTH_TALK_RATE = 0.2;
const SAENGSA_STAT = 1000;

/** 사건의 결과 문장이 이미 하는 말을 싸움의 끝에서 한 번 더 하지 않게 한다 */
function quietRepeats(enemy, text) {
  if (!text) return;
  const said = (line) => typeof line === "string" && [...line.matchAll(/"([^"]{4,})"/g)].some((m) => text.includes(m[1]));
  if (said(enemy.outro)) enemy.outro = null;
  if (said(enemy.sparOutro)) enemy.sparOutro = null;
  enemy.outros = (enemy.outros || []).filter((o) => !said(o.text));
}

export class Game {
  constructor() { this.reset(); }

  reset() {
    this.player = null;
    this.recent = {};           // 갈래마다 최근에 쓴 문장. 같은 문장이 잇달아 되풀이되지 않게 한다
    this.log = [];
    this.battle = null;
    this.market = null;
    this.event = null;          // {key, forced}
    this.gauntlet = null;
    this.ending = null;
    this.pendingNext = false;
    this.afterBattle = null;    // 이기면 적용할 사건의 결과
    this.offerAfterBattle = null; // 이기면 이어지는 소속 제안
    this.pickingArts = false;   // 첫 달 전에 쓸 무공을 고르는 중
    this.giftsDone = false;
  }

  get active() { return this.player !== null; }

  get busy() {
    return !!(this.battle || this.market || this.event || this.pendingNext || this.pickingArts || !this.player?.alive);
  }

  setLog(lines) { this.log = lines.slice(-LOG_LIMIT); }
  addLog(lines) { this.setLog([...this.log, ...lines]); }

  // ---------- 시작과 복구 ----------

  /** 새 강호행 시작. 잠긴 출신이면 false */
  start(originKey = "무림초출", selectedTraits = [], legacyPicks = [], person = {}, difficulty = DEFAULT_DIFFICULTY) {
    const meta = loadMeta();
    if (!meta.unlocked_origins.includes(originKey) || !DB.origins.origins[originKey]) return false;
    if (!DB.difficulty.levels[difficulty] || !difficultyOpen(difficulty, meta)) return false;
    const traits = [...new Set(selectedTraits)]
      .filter((t) => meta.unlocked_traits.includes(t) && (!DB.traits[t].origin || DB.traits[t].origin === originKey))
      .slice(0, traitSlots(meta.total_karma) + extraSlots(meta));

    this.reset();
    const provisions = takeProvisions();
    const manor = takeGate();
    const side = DB.origins.origins[originKey].side ? DB.origins.origins[originKey] : null;
    const world = DB.traits[`강호_${difficulty}`] ? [`강호_${difficulty}`] : [];
    this.player = new Player(originKey, [...traits, ...upgradeTraits(meta, originKey), ...rewardTraits(meta), ...provisions.map((k) => `채비_${k}`), ...world]);
    this.player.difficulty = difficulty;
    // 카르마로 산 인연은 본편의 것이다. 외전은 그 출신의 이야기가 끝나는 달에 끝난다
    // 외전에는 그 외전의 신공 인연만 찾아오고, 본편에는 외전의 것이 나오지 않는다
    this.player.content = activeContent(meta).filter((key) => (side ? DB.karma.content[key]?.side && DB.karma.content[key].origin === originKey : !DB.karma.content[key]?.side));
    if (side) this.player.maxTurn = side.end_turn;
    // 문패를 챙긴 강호행에만 장원이 길 위에 나타난다
    this.player.manor = manor;
    this.player.person = settlePerson(originKey, person);
    const giftLines = DB.origins.origins[originKey].choose_start ? [] : grantStartSkills(this.player);
    // 고른 유산은 바로 받지 않는다. 첫 해 안에 한 자리에서 한꺼번에 찾아낸다
    if (meta.legacy_open) this.player.pendingLegacy = legacyPicks.map((i) => meta.legacies[i])
      .filter((e, i, all) => e && (e.kind === "skill" ? DB.skills[e.key] : DB.market[e.key]) && all.findIndex((x) => x && sameLegacy(x, e)) === i)
      .slice(0, legacyPowers(meta).take);
    updateKnown(this.player.skills.map((s) => s.key));
    const intro = getChapterInfo(1, this.player);
    const provisionLines = [
      ...(provisions.length ? [`챙겨 온 채비: ${provisions.map((k) => DB.karma.provisions[k].name).join(", ")}`] : []),
      ...(manor ? ["품에 장원의 문패가 있다."] : []),
    ];
    const deep = side ? sideDeepLine(this.player, 1) : difficultyOf(this.player).chapters?.["1"];
    this.enterTurn([`${intro.title}, 1년차. ${intro.desc}`, ...(deep ? [deep] : []), ...provisionLines, ...giftLines]);
    return true;
  }

  /** 이번 강호행에서 유산으로 남길 수 있는 것들 */
  legacyOptions() {
    const p = this.player;
    if (!this.ending || !canLeaveLegacy(this.ending.key)) return [];
    const stored = loadMeta().legacies;
    const { divine } = legacyPowers();
    // 신공은 유산을 끝까지 강화해야 남길 수 있다
    const skills = p.skills.filter((s) => GRADE_ORDER.indexOf(s.grade) >= 1 && (divine || s.grade !== "신공"))
      .sort((a, b) => GRADE_ORDER.indexOf(b.grade) - GRADE_ORDER.indexOf(a.grade)).slice(0, 5)
      .map((s) => ({ kind: "skill", key: s.key, grade: s.grade, label: `${s.name} (${s.grade} 품계)` }));
    const gear = [p.weapon, p.armor, ...p.gear].filter((k, i, all) => DB.market[k] && DB.market[k].grade !== "범품" && all.indexOf(k) === i)
      .map((k) => ({ kind: "gear", key: k, label: `${DB.market[k].name} (${DB.market[k].grade})` }));
    // 병장기 말고도 행낭의 귀한 물건(명품 이상의 도구, 영약, 서책)을 남길 수 있다
    const items = Object.entries(p.inventory).filter(([k, n]) => n > 0 && DB.market[k] && ["명품", "보물", "신물"].includes(DB.market[k].grade) && !DB.market[k].karma_price)
      .map(([k]) => ({ kind: "item", key: k, label: `${DB.market[k].name} (${DB.market[k].grade})` }));
    // 이미 보관한 것은 다시 남기지 않는다
    return [...skills, ...gear, ...items].filter((o) => !stored.some((l) => sameLegacy(l, o)));
  }

  /** 끝날 때 유산을 남긴다. 보관이 가득 찼으면 지울 것을 골라야 한다 */
  leaveLegacy(index, dropIndex = null) {
    if (!this.ending || this.ending.legacyLeft || !loadMeta().legacy_open) return false;
    const option = this.legacyOptions()[index];
    if (!option) return false;
    const name = byname(this.player);
    const entry = { kind: option.kind, key: option.key, grade: option.grade, label: option.label, from: name === "이름 없는 무인" ? "무명객" : name, origin: this.player.origin };
    if (!storeLegacy(entry, dropIndex)) return false;
    this.ending.legacyLeft = option.label;
    return true;
  }

  /** 새 달 공통 처리: 체크포인트를 저장하고 줄거리 이벤트를 연다. */
  enterTurn(log) {
    this.setLog(log);
    saveCheckpoint(this.player.toDict(), this.log);
    this.openStoryEvent();
  }

  /** 그달의 일을 마쳤다. 저장은 다음 달로 넘어갈 때 하므로, 그 전에 다시 열면 이 달의 처음으로 돌아간다. */
  finishMonth() {
    this.pendingNext = true;
  }

  /** 그달의 줄거리와 연계 인카운터를 연다. 천마봉 전에는 남은 연계를 먼저 끝낸다. */
  openStoryEvent() {
    const p = this.player;
    const urgent = p.turn >= LAST_CHAIN_TURN && p.chains.length > 0;
    let story = urgent ? null : storyEventForTurn(p);
    // 고를 길이 하나도 남지 않은 줄거리는 지나간다
    if (story && !playable(p, story)) story = null;
    if (p.turn === 1 && !this.giftsDone && !(story && DB.events[story].prelude)) {
      // 번외 선택이 끝나면 쓸 무공을 먼저 정하고, 그에 맞는 행장을 받는다
      if (hasArtChoices(p)) {
        this.pickingArts = true;
        return;
      }
      this.settleGifts();
    }
    if (story) {
      this.event = { key: story, forced: true };
      return;
    }
    // 첫 해가 저물도록 못 찾았으면 달이 시작할 때 흔적이 먼저 찾아온다. 연계보다 앞서고, 늦어도 첫 해의 끝 달에는 찾는다
    if (p.pendingLegacy.length && p.turn >= LEGACY_LAST_TURN - 1) {
      this.event = { key: "유산_발길", forced: true };
      return;
    }
    const chainKey = dueChainEvent(p);
    // 연계 한 편은 그달을 쓴다. 다만 마지막 달에 몰리면 달을 쓰지 않는다.
    if (chainKey) {
      this.event = { key: chainKey, forced: urgent };
      return;
    }
    // 출신의 이야기는 조건을 채우면 반드시 찾아온다
    const originKey = [dueOriginEvent(p)].find((k) => playable(p, k));
    if (originKey) {
      p.originTurn = p.turn;
      this.event = { key: originKey, forced: true };
      return;
    }
    // 문패를 챙긴 강호행에는 장원의 일이 때맞춰 찾아온다
    const manorKey = [dueManorEvent(p)].find((k) => playable(p, k));
    if (manorKey) {
      p.manorTurn = p.turn;
      this.event = { key: manorKey, forced: true };
    }
  }

  settleGifts() {
    this.giftsDone = true;
    const lines = grantStartGear(this.player);
    if (lines.length) this.addLog([lines.join(", ")]);
  }

  /** 쓸 무공을 다 골랐다. */
  finishArtsPick() {
    if (!this.pickingArts) return;
    this.pickingArts = false;
    this.settleGifts();
    this.openStoryEvent();
  }

  /** 저장된 달 시작 지점에서 이어 한다. 없으면 false */
  continueFromSave() {
    const checkpoint = loadCheckpoint();
    if (!checkpoint) return false;
    this.reset();
    try {
      this.player = Player.fromDict(checkpoint.player);
      const p = this.player;
      if (!DB.origins.origins[p.originKey] || !p.alive || !Number.isInteger(p.turn) || p.turn < 1 || p.turn > p.maxTurn) throw new Error("망가진 저장");
    } catch {
      // 망가진 저장은 버리고 첫 화면으로 돌아간다
      this.reset();
      clearCheckpoint();
      return false;
    }
    this.setLog(checkpoint.log);
    this.openStoryEvent();
    return true;
  }

  restart() {
    this.reset();
    clearCheckpoint();
  }

  // ---------- 행동 ----------

  action(name) {
    if (this.pickingArts) this.finishArtsPick();
    if (!this.active || this.busy || !VALID_ACTIONS.includes(name)) return;
    this.setLog([]);
    const p = this.player;
    if (name === "수련") {
      const ext = this.grow("external");
      const mar = this.grow("martial");
      this.addLog([this.freshLine("수련", DB.flavor.actions.수련, 6), [ext, mar].filter(Boolean).join(", ")].filter(Boolean));
      if (rng.random() < SPARRING_CHANCE) {
        const silver = p.gainSilver(randInt(6, 10) * getChapter(p.turn));
        p.battles += 1;
        // 이름이 높아지면 지나던 무인 대신 가르침을 청하는 사람이 찾아온다
        const tier = realmIndex(p.realm) >= realmIndex("초절정") ? "high" : "low";
        this.addLog([`${this.freshLine(`대련_${tier}`, DB.flavor.sparring[tier], 3)} (실전 경험 +1, 은자 +${silver})`]);
      }
      const skill = p.bestSkill();
      if (skill) this.addLog(skill.gainMastery(p.masteryGainAmount() * TRAIN_MASTERY_RATE * (1 + p.sameStyleMasteryRate() / 100)));
      // 수련하는 동안 걸음도 함께 닦인다
      const steps = p.bestOfType("경공");
      if (steps) this.addLog(steps.gainMastery(p.masteryGainAmount() * ART_TRAIN_RATE));
    } else if (name === "명상") {
      const internal = this.grow("internal");
      const mind = this.grow("mind");
      const [, qi] = p.healPercent(0, 15);
      this.addLog([this.freshLine("명상", DB.flavor.actions.명상, 6), [internal, mind, qi ? `내력+${qi}` : ""].filter(Boolean).join(", ")]);
      const skill = p.bestOfType("심공");
      if (skill) this.addLog(skill.gainMastery(p.masteryGainAmount() * MIND_MASTERY_RATE));
      // 고요한 중에 깨달음이 오면 주무공도 함께 깊어진다
      if (rng.random() < INSIGHT_CHANCE && p.bestSkill()) {
        this.addLog([this.freshLine("깨달음", DB.flavor.insight), ...p.bestSkill().gainMastery(Math.round(p.masteryGainAmount() * INSIGHT_MASTERY_RATE))]);
      }
    } else if (name === "휴식") {
      const rate = 1 + sumEffect(p.traits, "heal_rate", "percent") / 100;
      const [hp, qi] = p.healPercent(REST_HEAL[0] * rate, REST_HEAL[1] * rate);
      const parts = [hp ? `체력+${hp}` : "", qi ? `내력+${qi}` : ""];
      if (p.injury) {
        p.addInjury(-1);
        parts.push(`내상 ${p.injury ? `${p.injury}단계로 호전` : "완치"}`);
      }
      const result = parts.filter(Boolean).join(", ");
      this.addLog([this.freshLine("휴식", DB.flavor.actions.휴식, 6), result].filter(Boolean));
      // 몸을 돌보는 동안 숨도 고르게 된다
      const mind = p.bestOfType("심공");
      if (mind) this.addLog(mind.gainMastery(p.masteryGainAmount()));
    } else {
      this.explore();
    }
    if (!this.battle && !this.event) {
      // 지난달이 아무 일 없이 지나갔으면 이번 달에는 그 일에 얽힌 사건을 더 잘 만난다
      const base = sideOrigin(p) && getChapter(p.turn) >= 4 ? SIDE_LATE_ACTION_RATE : ACTION_EVENT_RATE;
      const rate = (this.recent.calm || 0) >= 1 ? Math.max(base, CALM_ACTION_RATE) : base;
      const quiet = name !== "탐색" && rng.random() < rate ? pickActionEvent(p, name) : null;
      this.recent.calm = name === "탐색" || quiet ? 0 : (this.recent.calm || 0) + 1;
      if (this.legacyFound()) this.event = { key: `유산_${name}`, forced: false };
      // 수련, 운기, 요양 중에 그 일에 얽힌 사건을 만난다. 그달의 수련 기록은 남긴다
      else if (quiet) this.event = { key: quiet, forced: false, keep: true };
      else this.finishMonth();
    }
  }

  /** 이어받기로 한 유산의 흔적을 이번 달에 찾아내는가. 첫 해가 끝나기 전에는 반드시 찾는다 */
  legacyFound() {
    if (!this.player.pendingLegacy.length) return false;
    return this.player.turn >= LEGACY_LAST_TURN - 2 || rng.random() < LEGACY_FIND_RATE;
  }

  grow(stat) {
    const p = this.player;
    let amount = randInt(...TRAIN_GROWTH);
    if (rng.random() < TRAIN_BONUS_BASE + p.mind / 5000) amount += randInt(8, 13); // 심경이 높으면 두 배 오를 때가 많아진다
    return p.gainStatText(stat, applyGrowth(scaledGrowth(amount, p.turn), p.traits, stat));
  }

  explore() {
    // 돌아다니는 동안 걸음이 닦인다
    const steps = this.player.bestOfType("경공");
    if (steps) this.addLog(steps.gainMastery(this.player.masteryGainAmount()));
    const roll = rng.random();
    const bonus = sumEffect(this.player.traits, "fortune_rate", "percent") / 100;
    if (roll < bonus) return this.fortune();
    if (roll < EXPLORE_BATTLE + bonus) return this.startBattle(this.pickEnemy());
    if (roll < EXPLORE_BATTLE + EXPLORE_EVENT) {
      const key = pickRandomEvent(this.player);
      if (key) {
        this.event = { key, forced: false };
        return undefined;
      }
    }
    return this.fortune();
  }

  /** 같은 갈래의 문장이 잇달아 되풀이되지 않게, 최근에 쓴 줄을 빼고 고른다. keep을 주지 않으면 한 바퀴를 다 돌기 전에는 되풀이하지 않는다 */
  freshLine(kind, list, keep = null) {
    if (!list?.length) return null;
    const used = ((this.recent ||= {})[kind] ||= []);
    const pool = list.filter((line) => !used.includes(line));
    const line = pick(pool.length ? pool : list);
    used.push(line);
    while (used.length > Math.max(0, keep ?? list.length - 1)) used.shift();
    return line;
  }

  fortune() {
    const p = this.player;
    // 같은 기연이 잇달아 찾아오지 않게 최근의 것을 피한다
    const seen = ((this.recent ||= {}).fortune ||= []);
    const fortune = pickFortune(p, seen);
    seen.push(fortune.text);
    while (seen.length > 8) seen.shift();
    const summary = applyEffects(p, fortune.effects);
    const silver = p.gainSilver(randInt(6, 12) * getChapter(p.turn));
    this.addLog([`기연. ${fortune.text}`, [...summary, `은자+${silver}`].join(", ")]);
  }

  pickEnemy() {
    const p = this.player;
    // 성향과 명성에 따라 찾아오는 적이 있다. 같은 편은 덜 덤빈다
    const chapter = getChapter(p.turn);
    // 깊은 강호에서는 다음 장의 적이 조금 일찍 내려오고, 나보다 높은 경지의 적을 더 자주 만난다
    const encounter = difficultyOf(p).encounter || {};
    const here = enemyPool(chapter);
    const ahead = encounter.ahead && chapter < 5 ? enemyPool(chapter + 1).filter((k) => !here.includes(k)) : [];
    const pool = [...here, ...ahead].filter((k) => checkRequires(p, DB.enemies[k].requires));
    const mine = p.dominantAlignment() || DB.sects[p.sect]?.alignment;
    const climb = (k) => (1 + (encounter.realm_up || 0)) ** Math.max(0, enemyRealmIndex(DB.enemies[k].realm) - enemyRealmIndex(p.realm));
    // 지금 시점(장)이 나올 수 있는 적을 정하고, 그중에서 내 경지와 가까운 적을 더 자주 만난다
    const weightOf = (k) => (mine && DB.enemies[k].side === mine ? SAME_SIDE_WEIGHT : 1) * DB.enemies[k].weight * realmFit(p.realm, DB.enemies[k].realm)
      * climb(k) * (ahead.includes(k) ? encounter.ahead : 1) * (sideOrigin(p) && MAIN_CAST.test(DB.enemies[k].title || "") ? SIDE_MAIN_CAST_RATE : 1);
    // 정도를 걷는 무인을 정파가 까닭 없이 치지 않고, 제 소속은 제 사람을 치지 않는다
    // 혈교와 손잡은 무인은 혈교도 치지 않고, 무너진 혈교는 다시 나오지 않는다
    const allies = p.hasFlag("혈해_맹약") || p.hasFlag("혈교_멸문") ? "혈교" : null;
    const fitting = pool.filter((k) => !(mine === "정도" && DB.enemies[k].side === "정도") && DB.enemies[k].faction !== p.sect && DB.enemies[k].faction !== allies
      && !(isNamed(k) && p.slain.includes(k)) // 쓰러뜨린 이름 있는 적은 다시 만나지 않는다
      && !sideOrigin(p)?.shun?.includes(k)); // 외전의 줄거리에서 만날 사람은 길에서 먼저 마주치지 않는다
    const list = fitting.length ? fitting : pool;
    const key = pickWeighted(list, list.map(weightOf));
    this.reachChapter = ahead.includes(key) ? chapter + 1 : null;
    return key;
  }

  /** foe를 주면 그 사건만의 상대다. 수치는 기존 적을 따르고 이름과 대사는 사건을 따른다. foeLine은 그 사건의 첫 대사다 */
  startBattle(key, spar = false, foe = null, foeLine = null, fromEvent = false) {
    this.preBattleLog = [...this.log]; // 싸움이 끝나면 싸움의 합은 지우고 뒷이야기만 남긴다
    // 지금 장에 어울리지 않는 적이면 같은 갈래에서 위상이 맞는 적으로 나온다
    // 이미 쓰러뜨린 이름 있는 적의 자리에는 대신할 적이 나온다. 그래도 없으면 그가 돌아온다. 비무 상대는 산 사람이다
    // 다음 장에서 일찍 내려온 적은 그 장의 위상 그대로 나온다
    const stature = statureEnemy(key, Math.max(getChapter(this.player.turn), this.reachChapter ?? 0));
    this.reachChapter = null;
    const fitting = spar || foe ? stature : standIn(this.player, stature);
    const enemy = new Enemy(fitting, this.player.turn);
    const affix = this.deepen(enemy, spar);
    if (!foe) this.player.recordEnemyEncounter(fitting); // 사건만의 상대를 다른 이름의 적으로 도감에 적지 않는다
    this.battle = new Battle(this.player, enemy);
    this.battle.spar = spar;
    this.battle.askStand = true;
    if (foe) {
      enemy.name = foe;
      enemy.title = null;
      enemy.desc = "";
      enemy.outro = null; // 사건만의 상대는 그 사건의 문장으로 끝난다
      enemy.outros = [];
      enemy.sparOutro = null;
      this.battle.oneOff = true;
    }
    const back = !spar && !foe && isNamed(fitting) && this.player.slain.includes(fitting);
    const intro = foeLine && fitting === stature ? foeLine : foe ? null : back ? returnedLine(fitting) : enemyIntro(this.player, fitting);
    const called = enemy.title ? `${enemy.title} ${enemy.name}` : enemy.name;
    // 이름 있는 적은 사건이 아니어도 칼을 섞기 전에 먼저 마주 선다
    if (!fromEvent && !this.gauntlet && !foe && (enemy.title || isNamed(fitting))) {
      this.battle.prelude = { called, intro, affix };
    }
    this.addLog([spar ? `${called}${josa(called, "과/와")} 비무를 겨룬다. (${enemy.realm}, 져도 목숨은 잃지 않는다)` : `${called}${josa(called, "과/와")} 마주쳤다. (${enemy.realm})`, ...(intro ? [intro] : []), ...affix, ...this.battle.log]);
    this.battle.log = [];
  }

  /** 깊은 강호의 적은 더 강하고, 때로 혈교의 혈계나 천마의 겁화를 받아 괴공을 지닌다. 그것을 알리는 문장을 돌려준다 */
  deepen(enemy, spar) {
    const level = difficultyOf(this.player);
    // 천마는 깊은 강호에서 한층 더 강해진다. 혈마는 단계마다 꺼내는 괴공이 그 몫을 한다
    const boss = DEEP_BOSSES.includes(enemy.key);
    enemy.maxHp = Math.max(1, Math.round(enemy.maxHp * level.enemy.hp * (boss ? level.enemy.boss_hp ?? 1 : 1)));
    enemy.hp = enemy.maxHp;
    enemy.attack = Math.max(1, Math.round(enemy.attack * level.enemy.attack * (boss ? level.enemy.boss_attack ?? 1 : 1)));
    // 초절정 이상의 고수는 깊은 강호일수록 더 단단하다. 천마와 혈마, 외전의 마지막 상대는 그만의 수치를 따른다
    const tough = !OWN_SCALE.includes(enemy.key) && !enemy.key.startsWith("외전_") && level.enemy.realm?.[enemy.realm];
    if (tough) {
      enemy.maxHp = Math.max(1, Math.round(enemy.maxHp * tough.hp));
      enemy.hp = enemy.maxHp;
      enemy.armor = Math.round(enemy.armor * tough.armor);
    }
    // 외전의 길은 생사경을 본 무인이 걷는 길이라 본편보다 거칠다
    if (sideOrigin(this.player)) {
      // 그 이야기만의 상대는 그보다도 한층 강하다
      // 깊은 강호에서는 그 강호의 몫(level.side)을 따른다. 깊이와 외전의 거칢이 다 겹치면 걸을 수 없는 길이 된다
      const side = level.side || DB.difficulty.side;
      const rough = enemy.key.startsWith("외전_") ? side.final : side.enemy;
      enemy.maxHp = Math.max(1, Math.round(enemy.maxHp * rough.hp));
      enemy.hp = enemy.maxHp;
      enemy.attack = Math.max(1, Math.round(enemy.attack * rough.attack));
      // 출신의 인연으로 그 이야기만의 상대를 미리 흔들어 두었다
      const weaken = enemy.key.startsWith("외전_") ? Math.min(this.player.bossWeaken, SIDE_WEAKEN_CAP) : 0;
      if (weaken && !spar) {
        enemy.maxHp = Math.max(1, Math.round(enemy.maxHp * (100 - weaken) / 100));
        enemy.hp = enemy.maxHp;
      }
    }
    // 깊은 강호의 천마가 더 지닌 괴공. 같은 괴공은 깊은 쪽으로 바꾼다
    for (const q of enemy.key === "천마" ? level.final_quirks || [] : []) {
      enemy.quirks = [...enemy.quirks.filter((own) => own.type !== q.type), { ...q }];
    }
    // 그 강호에서만 지니는 괴공. 지금 강호와 같거나 얕은 것 가운데 가장 깊은 것을 지닌다
    const own = Object.keys(DB.enemies[enemy.key].deep_quirks || {}).filter((k) => difficultyRank(k) <= difficultyRank(this.player.difficulty))
      .sort((a, b) => difficultyRank(b) - difficultyRank(a))[0];
    if (own && !spar) {
      for (const q of DB.enemies[enemy.key].deep_quirks[own].quirks) enemy.quirks = [...enemy.quirks.filter((x) => x.type !== q.type), { ...q }];
      return [DB.enemies[enemy.key].deep_quirks[own].text];
    }
    const { affix } = level;
    if (!affix || spar || enemy.beast || enemy.tier === "보스" || enemy.side === "정도" || enemy.quirks.length) return [];
    // 경지가 높을수록 깊은 힘을 받는다. 이름 있는 자는 그 힘을 내리는 세력의 사람일 때만 받는다
    const named = Boolean(enemy.title || isNamed(enemy.key));
    const at = realmIndex(enemy.realm);
    const fits = affix.pool.map((k) => DB.difficulty.affixes[k]).filter((a) => at >= realmIndex(a.realm_min || "이류")
      && at <= realmIndex(a.realm_max || "생사경") && (a.factions ? a.factions.includes(enemy.faction) : !named)
      && !a.not_factions?.includes(enemy.faction));
    if (!fits.length) return [];
    const data = fits.reduce((best, a) => (realmIndex(a.realm_min || "이류") > realmIndex(best.realm_min || "이류") ? a : best));
    if (rng.random() >= (data.chance ?? affix.chance)) return [];
    enemy.quirks = data.quirks.map((q) => ({ ...q }));
    enemy.expReward += data.exp ?? 1;
    // 같은 문장이 싸움마다 되풀이되지 않게 적의 이름과 달로 고른다(난수는 쓰지 않는다)
    const texts = [data.text].flat();
    const pick = [...enemy.name].reduce((n, ch) => n + ch.charCodeAt(0), this.player.turn) % texts.length;
    return [texts[pick]];
  }

  startFinalBattle() {
    const p = this.player;
    this.preBattleLog = [...this.log];
    const enemy = new Enemy("천마");
    this.deepen(enemy, false);
    // 천마는 상대의 기량을 보고 숨겨 둔 힘을 꺼낸다
    const mean = (p.external + p.internal + p.martial + p.mind) / 4;
    const unleashed = Math.max(0, (mean - FINAL_UNLEASH_FROM) / 100);
    if (unleashed) {
      enemy.maxHp = Math.trunc(enemy.maxHp * (1 + unleashed * FINAL_UNLEASH_HP));
      enemy.hp = enemy.maxHp;
      enemy.attack = Math.trunc(enemy.attack * (1 + unleashed * FINAL_UNLEASH_ATTACK));
    }
    const weaken = p.bossWeaken;
    if (weaken) {
      const percent = Math.min(weaken, 60);
      enemy.maxHp = Math.trunc(enemy.maxHp * (100 - percent) / 100);
      enemy.hp = enemy.maxHp;
      this.addLog([`천마의 기세가 꺾인 채 싸움이 시작된다. (체력 ${halpun(percent)} 감소)`]);
    }
    if (unleashed > 0.3) this.addLog(["천마가 눈을 가늘게 뜬다. 내 기량을 보고 앉은 채 숨겨 두었던 힘을 끌어올린다."]);
    p.recordEnemyEncounter("천마");
    this.battle = new Battle(p, enemy, true);
    this.battle.askStand = true;
    for (const c of this.battle.companions) {
      this.battle.log.push(reactiveLine(p, c.joins, c.join));
      p.note(`결전에 ${c.name}${josa(c.name, "이/가")} 달려왔다.`);
    }
    const intro = enemyIntro(p, "천마");
    const deep = difficultyOf(p).final_intro;
    this.addLog(["강호행의 마지막 결전이 시작된다. 천마는 생사경의 경지에 있다.", ...(intro ? [intro] : []), ...(deep ? [deep] : []), ...this.battle.log]);
    this.battle.log = [];
  }

  // ---------- 이벤트 ----------

  chooseEvent(index) {
    this.notice = null;
    if (!this.event) return;
    const state = this.event;
    const result = resolveChoice(this.player, state.key, index);
    if (!result) return;

    // lead가 붙은 문장은 싸움에 들어가는 말이고, 나머지는 싸움이 끝난 뒤의 이야기다
    const lines = [`${DB.events[state.key].title}`, ...(!result.deferred || result.lead ? [result.text] : [])];
    if (result.deferred) this.afterBattle = { key: state.key, text: result.lead ? null : result.text, effects: result.effects, forced: state.forced };
    if (DB.events[state.key].kind === "story") this.player.note(`${DB.events[state.key].title}: ${result.label}`);
    if (result.summary.length) lines.push(result.summary.join(", "));
    this.setLog(state.forced || state.keep ? [...this.log, ...lines] : lines);
    this.event = null;

    const { effects } = result;
    const { chain } = DB.events[state.key];
    if (chain) {
      if (effects.chain_start) startChain(this.player, chain.id);
      // 비무가 걸린 편은 승패가 난 뒤에 넘어간다
      else if (chain.index > 0 && effects.spar && effects.battle) this.afterBattle.chainId = chain.id;
      else if (chain.index > 0) advanceChain(this.player, chain.id, !!effects.chain_abandon);
    }
    if (effects.ending) {
      this.finishGame(true, effects.ending);
      return;
    }
    // 한 사건 안에서 이어지는 다음 장면. 달을 더 쓰지 않는다
    if (effects.next && !effects.battle) {
      this.event = { key: sceneKey(state.key, effects.next), forced: state.forced, rest: state.forced };
      return;
    }
    // 도운 뒤에 받는 소속 제안. 받아야 소속이 된다
    if (effects.sect_offer && !effects.battle && this.player.sect === null && !sectBarred(this.player, effects.sect_offer)) {
      this.event = { key: `제안_${effects.sect_offer}`, forced: state.forced };
      return;
    }
    if (effects.final_battle) {
      this.startFinalBattle();
    } else if (effects.battle) {
      // 상대의 이름과 첫 대사는 내 주무공 계열에 맞춰 고를 수 있다
      const style = (v) => (v && typeof v === "object" ? v[this.player.bestSkill()?.category] ?? v.기본 ?? null : v);
      this.startBattle(effects.battle, !!effects.spar, style(effects.foe), style(effects.foe_line), true);
      if (this.battle) quietRepeats(this.battle.enemy, result.text);
      // 처음 든 병기와 같은 계통의 무공을 쓰는 상대
      const own = effects.foe_style?.[this.player.startStyle ?? this.player.bestSkill()?.category];
      if (own && this.battle) {
        this.battle.enemy.specials = own.specials.map((sp) => ({ ...sp }));
        this.addLog([own.line]);
      }
    } else if (effects.gauntlet) {
      const { enemies, reward, name, spar } = effects.gauntlet;
      this.gauntlet = { name, enemies: enemies.slice(1), reward, round: 1, total: enemies.length, spar: !!spar };
      this.startBattle(enemies[0], !!spar, null, null, true);
    }
    // 줄거리의 싸움에서는 물러설 수 없다
    if (this.battle && isStory(DB.events[state.key])) {
      this.battle.noFlee = true;
      if (!this.battle.spar) this.addLog(["물러설 수 없는 싸움이다."]);
    }
    if (this.battle) return;
    // 달을 쓰지 않는 사건 뒤에는 그달의 다음 사건으로 바로 이어진다
    if (state.forced) this.openStoryEvent();
    else if (this.chainsMustFinish()) this.openStoryEvent();
    else this.finishMonth();
  }

  // ---------- 전투 ----------

  /** 결전 막간의 선택 */
  battleInterlude(index) {
    if (!this.battle?.chooseInterlude(index)) return;
    this.addLog(this.battle.log);
    this.battle.log = [];
  }

  /** 마주 선 자리에서 칼을 뽑는다. 합은 지나지 않는다 */
  beginBattle() {
    if (this.battle) this.battle.prelude = null;
  }

  battleAction(action = "기본공격", itemKey = null) {
    if (!this.battle || !VALID_BATTLE_ACTIONS.includes(action)) return;
    const { battle, player } = this;
    if (action === "도주" && (battle.isFinal || battle.noFlee)) return;
    // 막간을 고르지 않고 합을 진행하면 첫 선택지를 따른다
    if (battle.interlude) this.battleInterlude(0);

    // 선천진기를 고르지 않고 합을 진행하면 일으킨다
    if (battle.standPending) {
      this.battleStand(true);
      return;
    }

    battle.prelude = null;
    const result = battle.runRound(action, player.bestSkill(), itemKey);
    this.takeBattleLog(battle, result);
    if (result) this.closeBattle(battle, result);
  }

  /** 싸우는 동안은 합의 기록을 쌓고, 싸움이 끝나면 합은 지우고 뒷이야기만 남긴다 */
  takeBattleLog(battle, result) {
    if (result) this.setLog([...(this.preBattleLog || []), ...battle.log.slice(battle.resultFrom ?? battle.log.length)]);
    else this.addLog(battle.log);
    battle.log = [];
  }

  /** 쓰러지는 순간의 선택. 선천진기를 일으킬지, 여기서 눈을 감을지 */
  battleStand(gather) {
    const { battle } = this;
    if (!battle?.standPending) return;
    const result = battle.answerStand(gather);
    this.takeBattleLog(battle, result);
    if (result) this.closeBattle(battle, result);
  }

  closeBattle(battle, result) {
    const { player } = this;
    this.battle = null;
    this.settleAfterBattle(result);
    if (result.victory && this.gauntlet && !battle.isFinal) {
      if (this.continueGauntlet()) return;
    } else {
      this.gauntlet = null;
    }

    if (result.victory && !battle.spar && (["강적", "보스"].includes(battle.enemy.tier) || isNamed(battle.enemy.key))) player.note(`${battle.enemy.name}${josa(battle.enemy.name, "을/를")} 쓰러뜨렸다.`);
    if (!result.victory && !result.fled) player.note(battle.spar ? `${battle.enemy.name}에게 비무에서 졌다.` : `${battle.enemy.name}에게 쓰러졌다.`);
    if (result.fled) this.addLog(["가까스로 전장을 벗어났다."]);

    if (this.offerAfterBattle && player.hp > 0) {
      this.event = { key: this.offerAfterBattle, forced: false };
      this.offerAfterBattle = null;
    } else if (battle.isFinal || player.hp <= 0) this.finishGame(result.victory);
    else if (this.chainsMustFinish()) this.openStoryEvent();
    else this.finishMonth();
  }

  /** 싸움이 걸린 사건의 결과를 정리한다. 달아나면 나중에 다시 만날 수 있다. */
  settleAfterBattle(result) {
    const after = this.afterBattle;
    this.afterBattle = null;
    if (!after) return;
    const { player } = this;
    if (after.chainId) {
      if (result.victory) advanceChain(player, after.chainId);
      else {
        failChain(player, after.chainId);
        this.addLog([`${DB.chains[after.chainId].title} 일은 여기서 어그러졌다.`]);
      }
    }
    if (result.victory) {
      const summary = applyEffects(player, after.effects);
      this.addLog([...(after.text ? [after.text] : []), ...(summary.length ? [summary.join(", ")] : [])]);
      if (after.effects.next) this.offerAfterBattle = sceneKey(after.key, after.effects.next);
      else if (after.effects.sect_offer && player.sect === null && !sectBarred(player, after.effects.sect_offer)) this.offerAfterBattle = `제안_${after.effects.sect_offer}`;
    } else if (after.effects.lose_flags && player.hp > 0) {
      // 겨룸에 져도 줄거리는 이어진다
      for (const flag of after.effects.lose_flags) if (!player.hasFlag(flag)) player.flags.push(flag);
    }
    if (result.victory) {
      // 이긴 뒤의 일은 위에서 정했다
    } else if (after.effects.lose_next && player.hp > 0) {
      // 져도 이야기가 이어지는 겨룸
      this.offerAfterBattle = sceneKey(after.key, after.effects.lose_next);
    } else if (result.fled && !DB.events[after.key].chain && !DB.events[after.key].turn) {
      player.seenEvents = player.seenEvents.filter((k) => k !== after.key);
    }
  }

  /** 천마봉 앞에서 끝나지 않은 연계가 남아 있으면 달을 넘기지 않는다. */
  chainsMustFinish() {
    const p = this.player;
    return p.turn >= LAST_CHAIN_TURN && (p.chains.length > 0 || pendingOriginEvents(p).length > 0);
  }

  continueGauntlet() {
    const { gauntlet, player } = this;
    if (gauntlet.enemies.length) {
      const next = gauntlet.enemies.shift();
      gauntlet.round += 1;
      player.healPercent(GAUNTLET_REST, GAUNTLET_REST);
      this.addLog([`잠시 숨을 고른다. (${gauntlet.name} ${gauntlet.round}/${gauntlet.total}전)`]);
      this.startBattle(next, gauntlet.spar);
      return true;
    }
    const summary = applyEffects(player, gauntlet.reward);
    player.note(`${gauntlet.name}${josa(gauntlet.name, "을/를")} 제패했다.`);
    this.addLog([`${gauntlet.name}${josa(gauntlet.name, "을/를")} 제패했다. 강호가 그 이름을 외친다.`, summary.join(", ")]);
    this.gauntlet = null;
    return false;
  }

  useItem(key) {
    if (DB.market[key]?.battle_only) return;
    if (!this.active || this.battle || !this.player.alive) return;
    if (DB.market[key] && this.player.inventory[key] > 0) {
      const name = DB.market[key].name;
      updateKnown([], [key]);
      const notes = useConsumable(this.player, key);
      this.addLog([`${name}${josa(name, "을/를")} 썼다.`, ...notes]);
    }
  }

  /** 무공의 성취 일부를 같은 갈래의 쓰는 무공으로 옮긴다. 옮긴 무공의 성취는 0이 된다. */
  transferMastery(key, pull = false) {
    if (!this.active || this.battle || !this.player.alive) return;
    const p = this.player;
    const skill = p.getSkill(key);
    const inUse = skill && (skill.type === "공격무공" ? p.bestSkill() : p.bestOfType(skill.type));
    // 쓰지 않는 무공에서 쓰는 무공으로 옮기거나, 쓰는 무공의 성취를 그 무공으로 받아 온다
    const [from, main] = pull ? [inUse, skill] : [skill, inUse];
    const amount = from?.masteryFor(main);
    if (!amount) return;
    from.mastery = 0;
    this.addLog([`${from.name}의 이치를 ${main.name}에 녹였다. (성취 +${amount})`, ...main.gainMastery(amount)]);
  }

  setMainSkill(key) {
    if (!this.active || this.battle) return;
    const skill = this.player.getSkill(key);
    if (skill?.type === "공격무공") this.player.mainSkill = key;
    else if (skill) this.player.chosenArts[skill.type] = key;
  }

  // ---------- 달 넘김과 시장 ----------

  advanceTurn() {
    if (!this.active || !this.pendingNext || this.market) return;
    if (isMarketTurn(this.player.turn)) {
      this.market = openMarket(this.player.turn, this.player);
      return;
    }
    this.startNextTurn();
  }

  startNextTurn() {
    const p = this.player;
    const realm = this.checkRealm();
    const lines = [...this.commitCodex(), ...realm];
    p.turn += 1;
    // 외전은 마지막 고비를 넘긴 달에 끝난다. 끝을 고르지 못하고 달이 넘어가면 그 출신의 담담한 끝으로 맺는다
    if (sideOrigin(p) && p.turn > p.maxTurn) {
      this.addLog(lines);
      this.finishGame(true, sideOrigin(p).fallback_ending);
      return;
    }
    // 달마다 저절로 차는 양에도 끝이 있어 요양할 일이 남는다
    const monthCap = hasEffect(p.traits, "regen_unbound") ? Infinity : MAX_TURN_REGEN;
    const hp = Math.min(monthCap, NATURAL_REGEN + sumEffect(p.traits, "turn_regen", "hp_pct"));
    const qi = Math.min(monthCap, NATURAL_REGEN + sumEffect(p.traits, "turn_regen", "qi_pct"));
    p.healPercent(hp, qi);
    lines.push(...this.alignmentMonth());
    if (CHAPTER_STARTS.includes(p.turn)) {
      const info = getChapterInfo(p.turn, p);
      const deep = sideOrigin(p) ? sideDeepLine(p, getChapter(p.turn)) : difficultyOf(p).chapters?.[String(getChapter(p.turn))];
      lines.push(`${info.title}, ${getYear(p.turn)}년차. ${info.desc}`, ...(deep ? [deep] : []), ...this.chapterGrowth());
    }
    if (getMonth(p.turn) === 1) lines.push(...this.yearRest());
    // 내상은 단계가 바뀌었거나 석 달이 지났을 때만 다시 알린다
    const hurt = this.recent.injury;
    if (p.injury && (!hurt || hurt.level !== p.injury || p.turn - hurt.turn >= 3)) {
      lines.push(`가슴 안쪽이 욱신거린다. (내상 ${p.injury}단계, 요양으로 낫는다)`);
      this.recent.injury = { level: p.injury, turn: p.turn };
    } else if (!p.injury) this.recent.injury = null;
    // 달의 문장은 그달의 문장을 한 바퀴 다 돌기 전에는 되풀이하지 않는다
    lines.push(this.freshLine(`달_${getMonth(p.turn)}`, DB.flavor.months[String(getMonth(p.turn))]));
    const rumors = difficultyOf(p).months;
    if (rumors?.length && rng.random() < DEEP_MONTH_RATE) lines.push(this.freshLine("깊은강호", rumors));
    else if (rng.random() < LORE_RATE) lines.push(...this.loreRumor());
    if (rng.random() < MONTH_TALK_RATE) {
      const talk = this.freshLine("말투", talkPool(p, "month"), 8);
      if (talk) lines.push(talk);
    }
    this.pendingNext = false;
    this.enterTurn(lines);
    // 그달이 사건으로 바로 열리면 기록이 가려지므로, 경지에 오른 소식을 사건 위에 따로 보인다
    this.notice = this.event && realm.length ? realm : null;
  }

  /** 그 장에 떠도는 강호의 오랜 이야기 가운데 아직 듣지 못한 한 줄 */
  loreRumor() {
    const p = this.player;
    const chapter = String(getChapter(p.turn));
    const list = (DB.flavor.rumors?.[chapter] || []).map((r, i) => ({ i, r: typeof r === "string" ? { text: r } : r }))
      .filter(({ i, r }) => !p.rumors.includes(`${chapter}-${i}`) && (!r.flag || p.hasFlag(r.flag)) && (!r.not_flag || !p.hasFlag(r.not_flag)));
    if (!list.length) return [];
    const { i, r } = pick(list);
    p.rumors.push(`${chapter}-${i}`);
    return [r.text];
  }

  /** 한 길에 집중한 무인은 달마다 그 길이 깊어진다. 단계가 오르면 알린다. */
  alignmentMonth() {
    const p = this.player;
    const side = focusedSide(p.alignment);
    if (side) p.alignment[side] = Math.min(ALIGNMENT_CAP, p.alignment[side] + FOCUS_DRIFT);
    const gains = this.alignMilestones();
    const tier = alignTier(p.alignment);
    const mark = tier ? `${tier.side}${tier.step}` : null;
    if (!tier || p.alignMark === mark) {
      p.alignMark = mark;
      return gains;
    }
    p.alignMark = mark;
    // 성향이 경계를 오르내려도 한 번 불린 이름은 다시 알리지 않는다
    if (tier.step === 0 || p.alignCalled.includes(mark)) return gains;
    p.alignCalled.push(mark);
    const called = personalize(tier.name, p.person);
    p.note(`강호가 ${called}${josa(called, "이라고/라고")} 부르기 시작했다.`);
    return [`강호가 ${called}${josa(called, "이라고/라고")} 부르기 시작했다.`, ...gains];
  }

  /** 정, 사, 마 어느 길이든 그 수치가 단계를 넘을 때마다 한 번 얻는다 */
  alignMilestones() {
    const p = this.player;
    const lines = [];
    for (const side of ALIGNMENTS) {
      const reached = ALIGN_STEPS.filter((at) => (p.alignment[side] || 0) >= at).length;
      while ((p.alignMilestones[side] ?? 0) < reached) {
        const step = (p.alignMilestones[side] ?? 0) + 1;
        p.alignMilestones[side] = step;
        const key = `길_${side}_${step}`;
        if (!p.traits.includes(key)) p.traits.push(key);
        const perk = DB.traits[key];
        lines.push(`${perk.path}에서 깨달음을 얻었다. ${perk.name}: ${perk.desc}`);
      }
    }
    return lines;
  }

  /** 새 장이 열릴 때의 성장 */
  chapterGrowth() {
    const p = this.player;
    const growth = sumEffect(p.traits, "chapter_growth", "amount");
    if (!growth) return [];
    for (const stat of Object.keys(STAT_NAMES)) p.gainStat(stat, growth);
    return [`대기만성: 모든 기량 +${growth}`];
  }

  /** 새해가 밝으면 쌓인 상처를 모두 털어 낸다. */
  yearRest() {
    const p = this.player;
    const hadInjury = p.injury > 0;
    p.injury = 0;
    p.hp = p.maxHp();
    p.qi = p.maxQi();
    return [`${getYear(p.turn)}년차가 밝았다. 몸을 추슬러 체력과 내력이 가득 차고 ${hadInjury ? "내상이 말끔히 나았다" : "몸이 가뿐하다"}.`];
  }

  /** 직전 달의 조우와 습득을 영구 도감에 반영한다. */
  commitCodex() {
    const added = this.player.commitPendingEncounters();
    // 이미 강호록에 있는 인물은 다시 알리지 않는다
    const known = readMeta().global_codex;
    const fresh = added.filter((key) => !known.includes(key));
    updateGlobalCodex(fresh);
    updateKnown(this.player.skills.map((s) => s.key));
    return fresh.map((key) => `강호록에 ${DB.enemies[key]?.name ?? key}${josa(DB.enemies[key]?.name ?? key, "이/가")} 기록되었다.`);
  }

  checkRealm() {
    const p = this.player;
    const next = checkBreakthrough(p);
    if (!next) return [];
    const lines = [`경지 돌파. ${p.realm} → ${next}`, ...breakthroughLines(p, next)];
    p.realm = next;
    p.note(`${next}의 경지에 올랐다.`);
    const released = p.releasePent();
    if (Object.keys(released).length) lines.push(`막혀 있던 기량이 풀렸다. ${Object.entries(released).map(([k, v]) => `${STAT_NAMES[k]}+${v}`).join(", ")}`);
    const perk = DB.realms.perks[next];
    if (perk) {
      if (!p.traits.includes(perkTrait(next))) p.traits.push(perkTrait(next));
      const category = p.bestSkill()?.category;
      lines.push(`경지의 특전 ${auraText(perk.name, category)}: ${auraText(perk.desc, category)}`);
      // 지난 경지의 특전도 함께 깊어진다
      for (const [name, older] of Object.entries(DB.realms.perks)) {
        const growth = older.growth?.[next];
        if (!growth) continue;
        p.traits.push(`${perkTrait(name)}_${next}`);
        lines.push(`${name}의 특전이 깊어졌다. ${auraText(growth.desc, category)}`);
      }
    }
    // 심경이 충분히 높지 않으면 돌파가 거칠어 내상을 입는다
    if (rng.random() < Math.max(0, 600 - p.mind) * 0.001) {
      p.healPercent(-25, -25);
      lines.push("심경이 흔들려 기가 역류했다. 간신히 돌파했지만 기혈이 상했다. (체력과 내력 -2할 5푼)");
    } else {
      p.healPercent(50, 50);
      lines.push("막혀 있던 혈맥이 뚫리며 온몸에 기운이 찬다. (체력과 내력 회복)");
    }
    return lines;
  }

  marketBuy(key) {
    if (!this.market) return;
    const [success, message] = buy(this.player, this.market, key);
    this.market.message = message;
    if (success) updateKnown([], [key]);
  }

  marketSell(key) {
    if (!this.market) return;
    const [, message] = sell(this.player, key);
    this.market.message = message;
  }

  /** 지닌 병장기로 바꿔 든다. 싸우는 중에는 못 바꾼다. */
  equipGear(key) {
    if (!this.active || this.battle || !this.player.gear.includes(key)) return;
    this.player.equipGear(key);
    if (this.market) this.market.message = `${DB.market[key].name}${josa(DB.market[key].name, "을/를")} 들었다.`;
  }

  /** 든 병장기를 내려놓는다. 싸우는 중에는 못 한다. */
  unequipGear(slot) {
    if (!this.active || this.battle || !this.player.unequipGear(slot)) return;
    if (this.market) this.market.message = "병장기를 내려놓았다.";
  }

  marketLeave() {
    if (!this.market) return;
    this.market = null;
    this.startNextTurn();
  }

  // ---------- 엔딩 ----------

  finishGame(victory, forced = null) {
    const p = this.player;
    this.addLog(this.commitCodex());
    const key = forced
      || ((!victory || p.hp <= 0) ? "사망"
        : checkSaengsa(p) ? "생사경"
          : checkGoodEnding(p) ? "기본" : "배드");
    const { endings } = DB;
    const gain = karmaGain(p, key, victory);
    // 깊은 강호에서 천마를 꺾으면 다음 강호가 열린다
    const opened = beatFinal(key) ? recordDifficultyClear(p.difficulty) : null;
    const fresh = claimAchievements(p, key, victory && key !== "귀순" && !sideEnding(key));
    for (const item of fresh) {
      gain.lines.push(`공적 ${item.name}${item.karma ? ` +${item.karma}` : ""}`);
      gain.total += item.karma;
    }
    if (opened) gain.lines.push(`새 강호 ${DB.difficulty.levels[opened].name}${josa(DB.difficulty.levels[opened].name, "이/가")} 열렸다.`);
    const before = loadMeta().total_karma;
    addKarma(gain.total);
    for (const reward of DB.karma.rewards) {
      if (before < reward.at && before + gain.total >= reward.at) gain.lines.push(`누적 보상 ${reward.name}${josa(reward.name, "을/를")} 받았다.`);
    }
    // 생사경은 천마를 넘어선 그 순간에만 이르는 경지다
    if (key === "생사경") {
      p.realm = "생사경";
      // 마지막 장면의 연출이다. 네 기량이 모두 끝을 넘어선다
      for (const stat of Object.keys(STAT_NAMES)) p[stat] = SAENGSA_STAT;
    }
    p.alive = false;
    this.ending = {
      key, title: endings.titles[key], seal: endings.seals[key], karma: gain.total, karmaLines: gain.lines,
      text: endings.text[key], epilogue: buildEpilogue(p, key), difficulty: p.difficulty,
    };
    recordRun({
      ending: key, origin: p.origin, realm: p.realm, turn: Math.min(p.turn, p.maxTurn),
      kills: p.kills, title: byname(p), fame: fameRank(p), difficulty: p.difficulty,
    });
    this.pendingNext = false;
    this.battle = null;
    this.event = null;
    this.market = null;
    clearCheckpoint();
  }
}

/** 같은 갈래의 무공을 둘 이상 들고 있는가 */
function hasArtChoices(player) {
  return ["공격무공", "심공", "경공"].some((type) => player.skillsOfType(type).length > 1);
}

/** 천마까지 가지 못하면 도달한 장의 값을, 천마까지 갔으면 그 결과의 값을 받고 경지를 더한다. 생사경은 경지이자 결말이라 값 하나로 끝난다. */
/** 강호에 남긴 자취가 주는 카르마: 명성 25마다 1(999까지), 쓰러뜨린 이름 있는 적 하나마다 1(20까지), 끝맺은 인연마다 3, 소속의 인정마다 3(둘까지) */
export const KARMA_TRACE = { famePer: 25, fameCap: 999, slainCap: 20, chain: 3, sect: 3 };

function karmaGain(player, key, victory) {
  const lines = [];
  let total = 0;
  const add = (label, amount) => {
    if (amount > 0) {
      total += amount;
      lines.push(`${label} +${amount}`);
    }
  };
  if (key === "사망") add("도달한 장", getChapter(Math.min(player.turn, player.maxTurn)));
  else add(DB.endings.titles[key], DB.endings.karma[key]);
  if (key !== "생사경") add("경지", realmIndex(player.realm));
  // 강호에 남긴 자취도 카르마가 된다
  add("이름값", Math.floor(Math.min(player.fame, KARMA_TRACE.fameCap) / KARMA_TRACE.famePer));
  add("꺾은 고수", Math.min(player.slain.length, KARMA_TRACE.slainCap));
  add("맺은 인연", player.chainsDone * KARMA_TRACE.chain);
  add("소속의 인정", Math.min(player.flags.filter((f) => f.endsWith("_인정")).length, 2) * KARMA_TRACE.sect);
  // 깊은 강호일수록 얻는 카르마가 많다
  const level = difficultyOf(player);
  if (level.karma > 1) add(`${level.name}의 강호`, Math.round(total * (level.karma - 1)));
  return { total, lines };
}

/** 줄거리 사건과 그 안의 장면 */
const isStory = (e) => !!e && (e.kind === "story" || isStory(DB.events[e.scene_of]));

/** 다음 장면의 키. 같은 사건의 장면 이름이면 그 사건 아래에서 찾는다 */
function sceneKey(from, next) {
  if (DB.events[next]) return next;
  const root = DB.events[from]?.scene_of || from;
  return `${root}:${next}`;
}

/** 성별과 이름을 정한다. 가문의 성씨는 고정이고 비워 둔 칸은 저절로 정한다 */
export function settlePerson(originKey, person = {}) {
  // 소림과 아미의 외전처럼 성별이 정해진 출신은 그 성별로만 시작한다
  const fixed = DB.origins.origins[originKey]?.gender;
  const gender = fixed || (person.gender === "여" ? "여" : "남");
  const names = DB.flavor.names;
  const clean = (text, limit) => String(text ?? "").replace(/[<>&"'`\s]/g, "").slice(0, limit);
  const surname = DB.origins.origins[originKey]?.surname || clean(person.surname, 2) || pick(names.surnames);
  return { gender, surname, given: clean(person.given, 3) || pick(gender === "여" ? names.female : names.male) };
}

export function buildEpilogue(player, ending) {
  // 묶음마다 주제가 하나다. 조건이 맞는 첫 문장만 쓰므로 같은 주제의 문장이 부딪치지 않는다
  return DB.endings.frames[ending].flatMap((group) => {
    if (Array.isArray(group)) {
      const line = reactiveLine(player, group);
      return line ? [line] : [];
    }
    return group.rows.filter((row) => checkRequires(player, row.requires)).slice(0, group.many).map((row) => row.text);
  });
}

export { Skill, STAT_NAMES };
