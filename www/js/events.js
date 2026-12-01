// 이벤트. 정해진 달의 줄거리와 탐색 중 사건을 JSON으로 관리한다. 형식은 docs/콘텐츠-가이드.md 참고.
import { GRADE_ORDER, HOME_ART_MASTERY, Skill, STAT_NAMES, STAT_SCALE } from "./character.js";
import { DB } from "./data.js";
import { bonusFor, ITEM_GRADES, styleWeight, weightsByStyle } from "./market.js";
import { legacyPowers, readMeta, recordEventPick, updateKnown } from "./meta.js";
import { pick, pickWeighted, rng } from "./rng.js";
import { ALIGNMENTS, CHAPTER_STARTS, MAX_FAME, applyGrowth, difficultyRank, eventToll, scaledGrowth, fameRankChanged, getChapter, realmIndex, sumEffect, fitsStory, sideOrigin,
} from "./rules.js";
import { josa } from "./josa.js";

const EVENT_STAT_SCALE = 3; // 사건과 기연의 기량 상승 배율. 데이터에 적힌 값의 세 배가 오른다

/** 만족하지 못한 첫 조건의 설명. 모두 만족하면 null */
function unmetReason(player, requires) {
  if (!requires) return null;
  const r = requires;
  if (r.origin && player.originKey !== r.origin) return "출신이 다르다";
  if (r.side !== undefined && !!r.side !== !!sideOrigin(player)) return "다른 이야기의 일이다";
  if (r.manor !== undefined && !hasManor(player, r.manor)) return "장원에 그만한 채가 없다";
  // 깊은 강호에서만 일어나는 일이 있다
  if (r.difficulty_min && difficultyRank(player.difficulty) < difficultyRank(r.difficulty_min)) return "이 강호에서는 일어나지 않는 일이다";
  if (r.difficulty_max && difficultyRank(player.difficulty) > difficultyRank(r.difficulty_max)) return "이 강호에서는 일어나지 않는 일이다";
  if (r.not_origin?.includes(player.originKey)) return "그곳과는 씻지 못할 원한이 있다";
  if (r.no_dominant && player.dominantAlignment()) return "이미 한 길에 들어섰다";
  if (r.not_dominant?.includes(player.dominantAlignment())) return "그 길에는 어울리지 않는다";
  if (r.dominant_in && !r.dominant_in.includes(player.dominantAlignment())) return "그 길이 아니다";
  if (r.flag && !player.hasFlag(r.flag)) return "아직 인연이 닿지 않았다";
  if (r.after && !player.seenEvents.includes(r.after)) return "앞선 일이 아직 없었다";
  if (r.flag_any && !r.flag_any.some((f) => player.hasFlag(f))) return "아직 그런 일이 없었다";
  if (r.not_flag && [].concat(r.not_flag).some((f) => player.hasFlag(f))) return "이미 지나간 일이다";
  if (r.not_slain && player.slain.includes(r.not_slain)) return "이미 지나간 일이다";
  if (r.slain && !player.slain.includes(r.slain)) return "아직 일어나지 않은 일이다";
  if (r.not_chain && player.chains.some((c) => c.id === r.not_chain)) return "다른 일이 한창이다";
  if (r.any_flag && !r.any_flag.some((f) => player.hasFlag(f))) return "아직 인연이 닿지 않았다";
  if (r.min_silver && player.silver < r.min_silver) return `은자 ${r.min_silver} 필요`;
  if (r.realm_min && realmIndex(player.realm) < realmIndex(r.realm_min)) return `${r.realm_min} 이상 필요`;
  if (r.skill && !player.hasSkill(r.skill)) return "필요한 무공이 없다";
  if (r.no_skill && player.hasSkill(r.no_skill)) return "이미 익혔다";
  if (r.sect && player.sect !== r.sect) return "다른 문파의 일이다";
  if (r.no_sect && (player.sect || sideOrigin(player)?.bound)) return "이미 몸담은 곳이 있다";
  if (r.gender && player.person?.gender !== r.gender) return "해당하지 않는다";
  if (r.not_sect?.includes(player.sect)) return "사문과 맞지 않는 일이다";
  if (r.has_sect && !player.sect) return "몸담은 곳이 없다";
  // 세가는 사문이 아니다. 문파의 법도로 하는 일은 세가의 무인에게 보이지 않는다
  if (r.no_house && DB.sects[player.sect]?.house) return "사문의 일이 아니다";
  // sect_side: 사문이 없거나, 사문의 성향이 이 값일 때만 그 세력에 설 수 있다
  if (r.sect_side && player.sect && DB.sects[player.sect]?.alignment !== r.sect_side) return "사문이 허락하지 않는다";
  if (r.item && !(player.inventory[r.item] > 0)) return `${DB.market[r.item].name} 필요`;
  if (r.equip && player.weapon !== r.equip && player.armor !== r.equip) return `${DB.market[r.equip].name} 필요`;
  if (r.any_skill && !r.any_skill.some((k) => player.hasSkill(k))) return "필요한 무공이 없다";
  if (r.injured && !player.injury) return "내상이 없다";
  if (r.ascend_ready && !ascendTarget(player, r.ascend_ready)) return "아직 그 무공이 끝에 이르지 않았다";
  if (r.main_category && player.bestSkill()?.category !== r.main_category) return `${r.main_category}${josa(r.main_category, "을/를")} 쓰는 무인이 아니다`;
  if (r.start_style && (player.startStyle ?? player.bestSkill()?.category) !== r.start_style) return `처음 든 병기가 ${r.start_style}의 것이 아니다`;
  if (r.trait && !player.traits.includes(r.trait)) return "타고난 바가 다르다";
  if (r.traits && !r.traits.some((k) => player.traits.includes(k))) return "타고난 바가 다르다";
  if (r.unlocked && !player.content.includes(r.unlocked)) return "아직 인연이 닿지 않았다";
  if (r.dominant && player.dominantAlignment() !== r.dominant) return `${r.dominant}의 길이 아니다`;
  if (r.min_turn && player.turn < r.min_turn) return "아직 때가 아니다";
  if (r.main_skill && (!player.bestSkill() || player.getSkill(r.main_skill)?.key !== player.bestSkill().key)) return "쓰는 무공이 다르다";
  if (r.main_grade && player.bestSkill()?.grade !== r.main_grade) return "쓰는 무공의 품계가 다르다";
  if (r.mindset_grade && player.bestOfType("심공")?.grade !== r.mindset_grade) return "쓰는 심법의 품계가 다르다";
  if (r.movement_grade && player.bestOfType("경공")?.grade !== r.movement_grade) return "쓰는 경공의 품계가 다르다";
  if (r.hp_below && player.hp * 100 >= player.maxHp() * r.hp_below) return "아직 몸이 성하다";
  if (r.hp_above && player.hp * 100 <= player.maxHp() * r.hp_above) return "몸이 성치 않다";
  if (r.min_kills && player.kills < r.min_kills) return "쓰러뜨린 적이 모자라다";
  if (r.max_kills !== undefined && player.kills > r.max_kills) return "쓰러뜨린 적이 많다";
  if (r.min_chapter && getChapter(player.turn) < r.min_chapter) return "아직 때가 아니다";
  if (r.min_fame && player.fame < r.min_fame) return `명성 ${r.min_fame} 필요`;
  if (r.max_fame !== undefined && player.fame > r.max_fame) return "이미 이름이 너무 알려졌다";
  if (r.realm_max && realmIndex(player.realm) > realmIndex(r.realm_max)) return "경지가 이미 높다";
  for (const [name, value] of Object.entries(r.max_alignment || {})) {
    if ((player.alignment[name] || 0) > value) return `${name}의 기운이 너무 짙다`;
  }
  for (const [stat, value] of Object.entries(r.stat_min || {})) {
    if (player[stat] < value) return `${STAT_NAMES[stat]} ${value} 필요`;
  }
  for (const [stat, value] of Object.entries(r.stat_max || {})) {
    if (player[stat] > value) return `${STAT_NAMES[stat]}${josa(STAT_NAMES[stat], "이/가")} 이미 높다`;
  }
  for (const [name, value] of Object.entries(r.alignment_min || {})) {
    const current = player.alignment[name] || 0;
    if (current < value) return `${name} ${value} 필요 (현재 ${current})`;
  }
  return null;
}

/** 일절의 끝(성취 100)에 이른 그 갈래의 쓰는 무공 */
function ascendTarget(player, type) {
  const skill = type === "공격무공" ? player.bestSkill() : player.bestOfType(type);
  return skill && skill.grade === "일절" && skill.mastery >= 100 ? skill : null;
}

export const checkRequires = (player, requires) => unmetReason(player, requires) === null;

export function storyEventForTurn(player) {
  const open = Object.entries(DB.storyEvents)
    .filter(([key, event]) => !player.seenEvents.includes(key) && checkRequires(player, event.requires))
    // 외전의 무인에게는 그 출신의 줄거리만 찾아온다
    .filter(([, event]) => !sideOrigin(player) || event.requires?.origin === player.originKey);
  // 정해진 달의 줄거리가 먼저다
  const fixed = open.find(([, event]) => event.turn === player.turn);
  if (fixed) return fixed[0];
  // 여러 달 가운데 어느 달에 찾아오는 줄거리는 마지막 달에 반드시 찾아온다
  const ranged = open.filter(([, event]) => event.turn_range && player.turn >= event.turn_range[0] && player.turn <= event.turn_range[1]);
  const due = ranged.find(([, event]) => event.turn_range[1] === player.turn);
  if (due) return due[0];
  const rolled = ranged.find(([, event]) => rng.random() < 1 / (event.turn_range[1] - player.turn + 1));
  return rolled ? rolled[0] : null;
}

// ---------- 연계 인카운터 ----------

export const LAST_CHAIN_TURN = 119; // 천마봉(120달) 전에 모든 연계가 끝나야 한다
const CHAIN_SLACK = 2;              // 줄거리 전투로 달이 밀려도 끝낼 수 있게 남겨 두는 달
const MAX_ACTIVE_CHAINS = 2;

/** 지금 시작해도 남은 달 안에 끝까지 갈 수 있는 연계인가 */
export function canStartChain(player, id) {
  if (player.chains.length >= MAX_ACTIVE_CHAINS) return false;
  const occupied = player.chains.reduce((sum, c) => sum + DB.chains[c.id].keys.length - c.next, 0);
  return player.turn + DB.chains[id].span + occupied + CHAIN_SLACK <= LAST_CHAIN_TURN;
}

/** 다음 편의 달. 남은 편수만큼 달을 남기도록 당겨 잡는다. */
function nextDue(player, id, next) {
  const left = DB.chains[id].keys.length - next;
  return Math.min(player.turn + DB.chains[id].gaps[next], LAST_CHAIN_TURN - left + 1);
}

export function startChain(player, id) {
  player.chains.push({ id, next: 1, due: nextDue(player, id, 1) });
  player.note(`${DB.chains[id].title} 일에 발을 들였다.`);
}

/** 비무에서 져서 이어지던 일이 어그러졌다. */
export function failChain(player, id) {
  if (!player.chains.some((c) => c.id === id)) return;
  player.chains = player.chains.filter((c) => c.id !== id);
  player.note(`${DB.chains[id].title} 일은 비무에 져서 끝내 어그러졌다.`);
}

export function advanceChain(player, id, abandoned = false) {
  const chain = player.chains.find((c) => c.id === id);
  if (!chain) return;
  const finished = chain.next >= DB.chains[id].keys.length;
  if (abandoned || finished) {
    player.chains = player.chains.filter((c) => c.id !== id);
    if (!abandoned) player.chainsDone += 1;
    player.note(abandoned ? `${DB.chains[id].title} 일에서 손을 뗐다.` : `${DB.chains[id].title} 일을 끝맺었다.`);
    return;
  }
  chain.due = nextDue(player, id, chain.next);
}

/** 이번 달에 찾아와야 할 연계 편. 천마봉이 코앞이면 남은 것을 모두 불러낸다. */
export function dueChainEvent(player) {
  const urgent = player.turn >= LAST_CHAIN_TURN;
  const due = player.chains.filter((c) => urgent || c.due <= player.turn).sort((a, b) => a.due - b.due)[0];
  if (!due) return null;
  const key = DB.chains[due.id].keys[due.next];
  due.next += 1;
  return key;
}

/** 연계 데이터가 규칙을 지키는지 검사한다. */
export function validateChains() {
  const errors = [];
  for (const [id, chain] of Object.entries(DB.chains)) {
    chain.keys.forEach((key, i) => {
      const { choices } = DB.events[key];
      if (!choices.some((c) => !c.requires)) errors.push(`${key}: 조건 없는 선택지가 없다`);
      const last = i === chain.keys.length - 1;
      const has = (name) => choices.some((c) => c.outcomes.some((o) => o.effects?.[name]));
      if (i === 0 && !has("chain_start")) errors.push(`${key}: 시작 선택지가 없다`);
      if (i > 0 && !last && !has("chain_abandon")) errors.push(`${key}: 포기 선택지가 없다`);
      if (i > 0 && chain.gaps[i] < 1) errors.push(`${key}: 간격은 1달 이상`);
    });
    const latest = Math.max(...DB.events[chain.keys[0]].chapters) * 24;
    if (latest > 120) errors.push(`${id}: 장 범위 오류`);
  }
  return errors;
}

// ---------- 출신의 이야기 ----------

const ORIGIN_EVENT_WEIGHT = 8;  // 출신의 이야기는 탐색에서 더 자주 찾아온다

/** 아직 만나지 못한 출신 전용 이야기 가운데 지금 조건을 채운 것. 조건을 못 채웠으면 나오지 않는다. */
// 출신마다 그 출신 전용 사건의 키를 한 번만 모아 둔다. 사건 목록을 새로 읽으면 다시 모은다
let originIndex = { source: null, byOrigin: null };
function originEventKeys(origin) {
  if (originIndex.source !== DB.randomEvents) {
    const byOrigin = {};
    for (const [key, event] of Object.entries(DB.randomEvents)) {
      const o = event.requires?.origin;
      if (o) (byOrigin[o] ||= []).push(key);
    }
    originIndex = { source: DB.randomEvents, byOrigin };
  }
  return originIndex.byOrigin[origin] || [];
}

export function pendingOriginEvents(player) {
  return originEventKeys(player.originKey).filter((key) => {
    const event = DB.randomEvents[key];
    if (event.requires?.origin !== player.originKey || player.seenEvents.includes(key)) return false;
    if (event.chain && !canStartChain(player, event.chain.id)) return false;
    return checkRequires(player, lateRelaxed(player, event.requires));
  });
}

const ORIGIN_RELAX_TURN = 97; // 마지막 장에 들면 출신의 이야기는 경지가 모자라도 찾아온다
/** 출신의 이야기는 10년 안에 반드시 만나야 한다. 마지막 장에서는 경지 조건을 묻지 않는다. */
function lateRelaxed(player, requires) {
  if (player.turn < ORIGIN_RELAX_TURN || !requires?.realm_min) return requires;
  const { realm_min, ...rest } = requires;
  return rest;
}

const ORIGIN_GAP = 4; // 출신의 이야기가 몰리지 않게 띄우는 달
const ORIGIN_GRACE = 6; // 장에 든 뒤 탐색으로 먼저 만날 수 있게 기다리는 달
const chapterStart = (chapter) => (chapter <= 1 ? 1 : CHAPTER_STARTS[chapter - 2]);

/** 출신의 이야기는 조건을 채우면 반드시 찾아온다.
 *  그 장에 들어섰고 조건을 채운 이야기를, 지난 이야기에서 몇 달 띄워 연다. 그 장이 저물어 가면 띄우지 않고 연다. */
export function dueOriginEvent(player) {
  if (player.turn > LAST_CHAIN_TURN) return null;
  const chapter = getChapter(player.turn);
  // 그 장에 든 지 몇 달은 탐색으로 만날 틈을 준다
  const opens = (key) => chapterStart(Math.min(...(DB.randomEvents[key].chapters || [1]))) + ORIGIN_GRACE;
  const ready = pendingOriginEvents(player).filter((key) => opens(key) <= player.turn);
  if (!ready.length) return null;
  const chapterEnd = chapter < 5 ? CHAPTER_STARTS[chapter - 1] - 1 : LAST_CHAIN_TURN;
  const closing = ready.filter((key) => Math.max(...(DB.randomEvents[key].chapters || [5])) <= chapter);
  if (closing.length && chapterEnd - player.turn < closing.length * 2) return closing[0];
  if (closing.length && Math.max(...(DB.randomEvents[closing[0]].chapters || [5])) < chapter) return closing[0];
  return player.turn - (player.originTurn ?? -99) >= ORIGIN_GAP ? ready[0] : null;
}

/** 장원의 채가 조건만큼 섰는가. true는 문패만, 이름은 그 채 1단계, 묶음은 채마다의 단계와 모두 더한 크기(size) */
export function hasManor(player, need) {
  const m = player.manor;
  if (!m) return false;
  if (need === true) return true;
  const wants = typeof need === "string" ? { [need]: 1 } : need;
  const size = Object.values(m).reduce((a, b) => a + b, 0);
  return Object.entries(wants).every(([wing, level]) => (wing === "size" ? size : m[wing] || 0) >= level);
}

const MANOR_FIRST = 3; // 장원의 첫 일이 찾아오는 달
const MANOR_REWARD_STEP = 0.08; // 채를 한 단계 올릴 때마다 장원에서 얻는 것이 이만큼 커진다
const MANOR_GAP = 7;   // 장원의 일이 몰리지 않게 띄우는 달
/** 문패를 챙긴 강호행에는 장원의 일이 차례로 찾아온다. 그 장의 일 가운데 채가 갖춰진 것을 띄엄띄엄 연다 */
export function dueManorEvent(player) {
  if (!player.manor || player.turn < MANOR_FIRST || player.turn >= Math.min(player.maxTurn, LAST_CHAIN_TURN)) return null;
  if (player.turn - (player.manorTurn ?? -99) < MANOR_GAP) return null;
  const chapter = getChapter(player.turn);
  return Object.keys(DB.events_manor).find((key) => {
    const event = DB.events_manor[key];
    return !player.seenEvents.includes(key) && fitsStory(player, event) && (event.chapters || [1, 2, 3, 4, 5]).includes(chapter) && checkRequires(player, event.requires);
  }) ?? null;
}

const ALONE_FLAG = "홀로_간다";
const ALONE_GATE_RATE = 0.15;
const BOUGHT_EVENT_WEIGHT = 5;

/** 제 소속의 큰일(문파대사_소속)이 그 소속 무인에게 찾아오는 비중 */
export const OWN_SECT_AFFAIR_WEIGHT = 40;

// 장마다 탐색에 나올 수 있는 사건, 수련 종류와 장마다 그 중에 만나는 사건의 키를 한 번만 모아 둔다.
// 사건 목록을 새로 읽으면 다시 모으고, 키의 차례는 사건 목록의 차례를 따른다
let pickIndex = { source: null };
function eventsFor(kind, chapter) {
  if (pickIndex.source !== DB.randomEvents) {
    const explore = {}, action = {};
    for (const [key, event] of Object.entries(DB.randomEvents)) {
      if (event.action) {
        for (const c of event.chapters || [1, 2, 3, 4, 5]) ((action[event.action] ||= {})[c] ||= []).push(key);
      } else if (!event.legacy_find && !event.manor_event) {
        // 유산의 흔적과 장원의 일은 정해진 자리에서만 나온다
        for (const c of event.chapters || []) (explore[c] ||= []).push(key);
      }
    }
    pickIndex = { source: DB.randomEvents, explore, action };
  }
  return (kind === "탐색" ? pickIndex.explore : pickIndex.action[kind] || {})[chapter] || [];
}

export function pickRandomEvent(player) {
  const chapter = getChapter(player.turn);
  const options = eventsFor("탐색", chapter).filter((key) => {
    const event = DB.randomEvents[key];
    if (event.chain && !canStartChain(player, event.chain.id)) return false;
    if (!fitsStory(player, event) || sideOrigin(player)?.skip?.includes(key)) return false;
    // 받지 않는 성별의 문파에 드는 일은 찾아오지 않는다
    const joining = key.match(/^(.+)_입문$/)?.[1] || key.match(/^제안_(.+)$/)?.[1];
    if (joining && sectBarred(player, joining)) return false;
    return !player.seenEvents.includes(key) && checkRequires(player, event.requires);
  });
  if (!options.length) return null;
  // 인연이 이어지는 이벤트를 먼저 만날 가능성을 높인다
  const alone = player.hasFlag(ALONE_FLAG);
  return pickWeighted(options, options.map((k) => {
    const event = DB.randomEvents[k];
    // 카르마로 산 인연은 일반 인연보다 조금 더 자주 찾아온다
    const base = event.weight ?? (event.requires?.origin ? ORIGIN_EVENT_WEIGHT : event.requires?.unlocked ? BOUGHT_EVENT_WEIGHT : event.requires || event.chain ? 3 : 1);
    // 제 소속의 큰일은 그 소속의 무인에게 먼저 닿는다
    if (k === `문파대사_${player.sect}`) return base * OWN_SECT_AFFAIR_WEIGHT;
    // 홀로 가기로 한 무인에게는 문파의 손길이 드물게 닿는다
    return alone && DB.randomEvents[k].sect_gate ? base * ALONE_GATE_RATE : base;
  }));
}

/** 수련, 운기(명상), 요양(휴식) 중에 만나는 사건 */
export function pickActionEvent(player, action) {
  const chapter = getChapter(player.turn);
  const options = eventsFor(action, chapter).filter((key) => {
    const event = DB.randomEvents[key];
    return fitsStory(player, event) && !player.seenEvents.includes(key) && checkRequires(player, event.requires);
  });
  if (!options.length) return null;
  // 깊은 강호에서만 만나는 일은 조금 더 자주 찾아온다
  return pickWeighted(options, options.map((k) => DB.randomEvents[k].weight ?? (DB.randomEvents[k].requires?.difficulty_min ? 3 : 1)));
}

/** 그 장에 맞는 기연. avoid에 든 문장(최근에 만난 기연)은 다른 것이 남아 있으면 피한다 */
export function pickFortune(player, avoid = []) {
  const chapter = getChapter(player.turn);
  const list = DB.fortunes.filter((f) => (f.chapters || [1, 2, 3, 4, 5]).includes(chapter) && checkRequires(player, f.requires));
  const fresh = list.filter((f) => !avoid.includes(f.text));
  return pick(fresh.length ? fresh : list);
}

/**
 * 상황별 반응(variants)을 반영한 선택지 목록.
 * 조건이 맞는 반응의 선택지가 기본 선택지 앞에 붙는다. 선택 번호는 이 목록 기준이다.
 */
function eventChoices(player, key) {
  const event = DB.events[key];
  const extra = (event.variants || [])
    .filter((v) => v.choices && checkRequires(player, v.requires))
    .flatMap((v) => v.choices.map((c) => ({ ...c, tag: c.tag ?? v.tag ?? null })));
  // 받지 않는 성별의 문파로 들어가는 선택지는 보이지 않는다
  return [...extra, ...event.choices].filter((c) => !c.outcomes.some((o) => [o.effects?.join_sect, o.effects?.sect_offer].some((s) => s && sectBarred(player, s))));
}

/** 소림은 남자만, 아미는 여자만 문하에 받는다(sects.json의 gender) */
export function sectBarred(player, sect) {
  const gender = DB.sects[sect]?.gender;
  return Boolean(gender && (player.person?.gender ?? "남") !== gender);
}

/** 조건이 맞는 첫 반응의 본문. 없으면 기본 본문. */
function eventText(player, key) {
  const event = DB.events[key];
  if (event.legacy_find && player.pendingLegacy.length) return legacyScene(player, event);
  const variant = (event.variants || []).find((v) => v.text && checkRequires(player, v.requires));
  return variant ? variant.text : event.text;
}

/** 유산의 흔적을 찾는 장면. 같은 달에는 같은 장면이 나온다 */
function legacyScene(player, event) {
  const entries = player.pendingLegacy;
  const seed = [...`${entries[0].key}${player.turn}`].reduce((total, c) => (total * 31 + c.codePointAt(0)) % 100003, 7);
  const finds = DB.karma.legacy.finds;
  // 여러 강호행의 별호가 한 자리에 함께 묻혀 있다
  const names = [...new Set(entries.map((e) => e.from))];
  const lines = [event.scenes[seed % event.scenes.length].replaceAll("〈별호〉", names[0])];
  if (names.length > 1) lines.push(finds.many.replaceAll("〈별호들〉", names.slice(1).map((n) => `'${n}'`).join(", ")));
  entries.forEach((entry, i) => {
    const list = finds[entry.kind];
    const name = entry.kind === "skill" ? DB.skills[entry.key].name : DB.market[entry.key].name;
    // 유산의 이름에 받침이 있고 없음에 따라 조사를 맞춘다
    lines.push(list[(seed + i) % list.length].replace(/〈유산(?::([^〉]+))?〉/g, (_, particle) => name + (particle ? josa(name, particle) : "")));
  });
  if (entries.some((e) => e.origin === player.origin)) lines.push(finds.same_origin);
  return lines.join(" ");
}

/** 유산 무공은 한 품계 낮아지고 상승을 넘지 않는다. 강화하면 그대로 온다 */
function inheritedGrade(grade, powers) {
  if (powers.keepGrade) return grade;
  const index = Math.max(0, GRADE_ORDER.indexOf(grade) - 1);
  return GRADE_ORDER[Math.min(index, GRADE_ORDER.indexOf("상승"))];
}

/** 유산 병장기는 같은 종류의 낮은 단계로 돌아온다. 강화하면 그대로 온다 */
function inheritedGear(key, powers) {
  if (powers.keepGear) return key;
  const effect = DB.market[key].effects.find((e) => e.type === "equip");
  const same = Object.keys(DB.market).filter((k) => {
    const e = DB.market[k].effects.find((x) => x.type === "equip");
    return e && DB.market[k].markets.length && e.slot === effect.slot && e.style === effect.style;
  }).sort((a, b) => DB.market[a].price - DB.market[b].price);
  const at = same.indexOf(key);
  const tier = DB.karma.legacy.gear_tier - 1;
  return same[at < 0 ? Math.min(tier, same.length - 1) : Math.min(at, tier)];
}

/** 찾아낸 유산 하나를 거둔다 */
function takeFoundLegacy(player) {
  const lines = [];
  while (player.pendingLegacy.length) lines.push(...takeOneLegacy(player, player.pendingLegacy.shift()));
  return lines;
}

function takeOneLegacy(player, entry) {
  const powers = legacyPowers(readMeta());
  let name;
  let worn = false;
  if (entry.kind === "skill") {
    const grade = inheritedGrade(entry.grade, powers);
    const skill = Skill.fromDict({ key: entry.key, grade, mastery: 0 });
    worn = grade !== entry.grade;
    name = skill.name;
    // 이미 익혔으면 유산은 성취가 된다
    player.learnSkill(skill);
  } else if (entry.kind === "item") {
    // 물건은 세월에 바래지 않는다
    name = DB.market[entry.key].name;
    player.addItem(entry.key);
  } else {
    const key = inheritedGear(entry.key, powers);
    worn = key !== entry.key;
    name = DB.market[key].name;
    const { slot } = DB.market[key].effects.find((e) => e.type === "equip");
    if (player.ownsGear(key)) {
      const silver = player.gainSilver(spareGearSilver(key));
      player.note(`${entry.from}${josa(entry.from, "이/가")} 남긴 ${name}${josa(name, "은/는")} 이미 지닌 것과 같았다.`);
      return [`${name}${josa(name, "은/는")} 이미 지니고 있다. 은자+${silver}`];
    }
    if (!player[slot]) player.equipGear(key);
    else player.gear.push(key);
  }
  player.note(`${entry.from}${josa(entry.from, "이/가")} 남긴 ${name}${josa(name, "을/를")} 이어받았다.`);
  return [`${name}${josa(name, "을/를")} 거두었다${worn ? ". 세월에 조금 바랬지만 아직 쓸 만하다" : ""}`];
}

/** 깊은 강호에서 같은 사건에 덧붙는 문장. 지금 걷는 강호와 같거나 그보다 얕은 강호의 것 가운데 가장 깊은 것을 쓴다 */
function deeperLine(player, event) {
  if (!event.deeper) return null;
  const rank = difficultyRank(player.difficulty);
  const keys = Object.keys(event.deeper).filter((k) => difficultyRank(k) <= rank).sort((a, b) => difficultyRank(b) - difficultyRank(a));
  return keys.length ? event.deeper[keys[0]] : null;
}

/** 사건 끝에 붙는 한 줄. 그 사건에 맞게 쓴 반응만 쓴다. 같은 달의 같은 사건에는 같은 줄이 붙는다. */
function eventTalk(player, key) {
  const event = DB.events[key];
  const seed = [...`${key}${player.turn}`].reduce((total, c) => (total * 31 + c.codePointAt(0)) % 100003, 7);
  const own = (event.reacts || []).filter((r) => checkRequires(player, r.requires));
  return own.length ? own[seed % own.length].text : null;
}

/** 고를 수 있는 선택지가 하나라도 있는 사건인가 */
export const playable = (player, key) => !!key && eventView(player, key).choices.some((c) => !c.locked);

export function eventView(player, key) {
  const event = DB.events[key];
  const choices = [];
  eventChoices(player, key).forEach((choice, index) => {
    const locked = unmetReason(player, choice.requires);
    // hidden 선택지는 조건이 맞을 때만 보여 준다
    if (locked && choice.hidden) return;
    choices.push({ index, label: choice.label, locked, tag: choice.tag || null });
  });
  const title = event.chain ? `${event.title} (${event.chain.index + 1}/${event.chain.total})` : event.title;
  const talk = eventTalk(player, key);
  // 지난 일에 따라 같은 사건에 덧붙는 한 줄(lines). 맞는 첫 줄을 쓴다
  const text = [eventText(player, key), reactiveLine(player, event.lines), deeperLine(player, event), talk].filter(Boolean).join(" ");
  return { key, title, text, choices, chain: event.chain ? DB.chains[event.chain.id].title : null };
}

/** 조건에 맞는 첫 대사. 없으면 기본 대사 */
export function reactiveLine(player, list, fallback = null) {
  const special = (list || []).find((i) => checkRequires(player, i.requires));
  return special ? special.text : fallback;
}

// 출신, 자질, 무공처럼 그 사람만의 사정에 닿는 대사가 먼저고, 성향과 명성 대사는 맞는 것 가운데 하나가 나온다
const COMMON_TALK = ["dominant", "alignment_min", "min_fame", "max_fame", "no_dominant", "not_dominant"];
const isCommonTalk = (item) => Object.keys(item.requires || {}).every((k) => COMMON_TALK.includes(k));

export function enemyIntro(player, enemyKey) {
  const data = DB.enemies[enemyKey];
  const fit = (data.intros || []).filter((i) => checkRequires(player, i.requires));
  const own = fit.find((i) => !isCommonTalk(i));
  if (own) return own.text;
  return fit.length ? pick(fit).text : (data.intro || null);
}

/** 선택을 처리하고 {text, summary, effects, deferred, lead}를 돌려준다. 고를 수 없으면 null */
export function resolveChoice(player, key, index) {
  const choice = eventChoices(player, key)[index];
  if (!choice || !checkRequires(player, choice.requires)) return null;
  // 결과에도 조건을 둘 수 있다. 기량이나 경지에 맞는 결과만 남긴다
  const fits = choice.outcomes.filter((o) => checkRequires(player, o.requires));
  const pool = fits.length ? fits : choice.outcomes;
  const outcome = pickWeighted(pool, pool.map((o) => o.weight ?? 1));
  const effects = outcome.effects || {};
  // 지는 것이 정해진 일도 내 경지에 따라 그 모습이 다르다. 맞는 가장 높은 경지의 문장을 쓴다
  const tier = (outcome.realm_text || []).filter((t) => realmIndex(player.realm) >= realmIndex(t.realm_min)).pop();
  const text = tier?.text ?? outcome.text;
  if (!DB.events[key].prelude) recordEventPick(key, eventText(player, key), choice.label, text);
  // 싸움이 걸린 결과는 이긴 뒤에 적용한다. 달아나면 얻는 것도 잃는 것도 없다
  const deferred = !!effects.battle;
  const summary = deferred ? [] : applyEffects(player, effects);
  // again이 붙은 선택은 그 일을 뒤로 미룬다. 나중에 다시 찾아온다
  if (!effects.again && !DB.events[key].legacy_find && !player.seenEvents.includes(key)) player.seenEvents.push(key);
  if (!DB.events[key].prelude) updateKnown([], [], [key]);
  return { text, label: choice.label, summary, effects, deferred, lead: !!outcome.lead };
}

/** 비급으로 파는 공격무공 중 하나를 고른다. 익힌 계열이 나올 가능성이 높다. */
function randomBookSkill(player, maxGrade) {
  const limit = GRADE_ORDER.indexOf(maxGrade);
  const keys = Object.keys(DB.market).filter((k) => {
    const effect = DB.market[k].effects.find((e) => e.type === "skill");
    const skill = effect && DB.skills[effect.skill];
    return skill && skill.type === "공격무공" && !DB.market[k].dominant
      && GRADE_ORDER.indexOf(skill.grade) <= limit && !player.hasSkill(effect.skill);
  });
  if (!keys.length) return null;
  const key = pickWeighted(keys, weightsByStyle(keys, (k) => styleWeight(player, k)));
  return new Skill(DB.market[key].effects.find((e) => e.type === "skill").skill);
}

function equipReward(player, key) {
  const effect = DB.market[key].effects.find((e) => e.type === "equip");
  const name = DB.market[key].name;
  updateKnown([], [key]);
  if (!player[effect.slot]) {
    player.equipGear(key);
    return [`${name} 장착`];
  }
  // 같은 것을 이미 지녔으면 그 값을 은자로 받는다
  if (player.ownsGear(key)) return [`${name}${josa(name, "은/는")} 이미 지니고 있다. 은자+${player.gainSilver(spareGearSilver(key))}`];
  player.gear.push(key);
  return [`${name}${josa(name, "을/를")} 챙겼다`];
}

/** 겹친 병장기를 은자로 돌릴 때의 값 */
const spareGearSilver = (key) => SPARE_GEAR_SILVER * (ITEM_GRADES.indexOf(DB.market[key].grade ?? "범품") + 1);

const STARTER_WEAPONS = {
  검법: "낡은검", 도법: "낡은도", 창법: "낡은창", 봉법: "낡은곤봉", 권법: "낡은권대", 장법: "낡은장갑", 암기: "낡은비도",
};
const STARTER_SKILLS = {
  검법: "기초검법", 도법: "기초도법", 창법: "기초창법", 봉법: "기초봉법", 권법: "육합권", 장법: "기초장법", 암기: "유엽비도",
};

/** 시작 무기를 고른다. 계열이 다르면 그 계열의 기초 무공을 익혀 주무공으로 삼는다. */
function takeStartWeapon(player, style) {
  // 강호초출은 고른 병기에 맞는 무공 하나로 시작한다
  const key = STARTER_SKILLS[style];
  player.startStyle = style;
  // 유산이나 채비로 받은 무공은 그대로 두고 출신의 기본 무공만 바꾼다
  const defaults = DB.origins.origins[player.originKey].skills || [];
  player.skills = player.skills.filter((s) => s.type !== "공격무공" || !defaults.includes(s.key));
  player.mainSkill = null;
  const skill = new Skill(key);
  // 십 년을 갈고닦은 무공이라 처음부터 성취가 있다
  skill.mastery = HOME_ART_MASTERY;
  const summary = [`십 년을 갈고닦은 무공 ${skill.name}`, ...player.learnSkill(skill)];
  player.mainSkill = key;
  return [...summary, ...equipReward(player, STARTER_WEAPONS[style]), ...grantStartSkills(player)];
}

/** 강호초출의 첫 심법을 정한다. */
function takeStartMindset(player, key) {
  // 고른 심법으로 바꾼다. 자질로 받은 심법은 그대로 둔다
  const defaults = DB.origins.origins[player.originKey].skills || [];
  player.skills = player.skills.filter((s) => s.type !== "심공" || !defaults.includes(s.key));
  const skill = new Skill(key);
  skill.mastery = HOME_ART_MASTERY;
  player.learnSkill(skill);
  player.chosenArts.심공 = key;
  return [`십 년을 쉰 숨 ${skill.name}`];
}

const REWARD_BONUSES = [10, 26, 50, 80]; // 보상 병기의 네 단계

/** 주무공 계열에 맞는 무기를 단계(1~4)에 따라 준다. */
function styleWeaponReward(player, tier) {
  const style = player.bestSkill()?.category;
  const weapons = Object.keys(DB.market)
    .filter((k) => DB.market[k].markets.length && DB.market[k].effects.some((e) => e.slot === "weapon" && e.style === style && REWARD_BONUSES.includes(e.bonus)))
    .sort((a, b) => DB.market[a].price - DB.market[b].price);
  if (!weapons.length) return [`은자+${player.gainSilver(DB.market.운철보검.price)}`];
  return equipReward(player, weapons[Math.min(tier, weapons.length) - 1]);
}

/** 그 품계의 병장기를 준다. 병기는 주무공 계열에 맞춘다. 이미 지녔으면 은자로 돌아온다. */
function gradeGearReward(player, { grade, slot = "weapon", origin }) {
  const style = player.bestSkill()?.category;
  const pool = Object.keys(DB.market).filter((k) => {
    const item = DB.market[k];
    const e = item.effects.find((x) => x.type === "equip");
    // 출신의 이야기는 그 출신의 병기를 내 계열에 맞춰 준다
    const owner = origin ? item.origin === origin : !item.origin;
    return e && item.grade === grade && e.slot === slot && (slot !== "weapon" || e.style === style) && owner && !player.ownsGear(k);
  });
  if (!pool.length) return [`은자+${player.gainSilver(SPARE_GEAR_SILVER * (ITEM_GRADES.indexOf(grade) + 1))}`];
  return equipReward(player, pick(pool));
}

/** 그 품계의 약이나 도구를 준다 */
function gradeItemReward(player, { grade, category }) {
  const pool = Object.keys(DB.market).filter((k) => {
    const item = DB.market[k];
    return item.grade === grade && item.category === category && item.consumable && !item.origin;
  });
  if (!pool.length) return [`은자+${player.gainSilver(SPARE_GEAR_SILVER)}`];
  const key = pick(pool);
  player.addItem(key);
  updateKnown([], [key]);
  return [`${DB.market[key].name} 획득`];
}

/** 주무공 계열에 맞는 도구. kind는 mastery(수련) 또는 atk_buff(전투) */
function styleTool(style, kind) {
  return Object.keys(DB.market).find((k) => DB.market[k].effects.some((e) => e.type === kind && e.style === style));
}

const giftEffects = (player) => player.traits.flatMap((k) => DB.traits[k]?.effects || []);
const MAX_START_WEAPON_TIER = 3;
const SPARE_WEAPON_SILVER = 60;   // 넘치는 병기는 은자로 돌아온다
const SPARE_GEAR_SILVER = 120;    // 줄 물건이 없으면 은자로 돌아온다
const SPARE_BOOK_MASTERY = 30;    // 겹친 비급은 주무공 성취가 된다

/** 시작 선물 중 무공. 주무공을 고르기 전에 받는다. 겹쳐도 품계마다 한 권이다. */
export function grantStartSkills(player) {
  const lines = [];
  const style = player.bestSkill()?.category;
  if (!style) return lines;
  const grades = [...new Set(giftEffects(player).filter((e) => e.type === "start_style_skill").map((e) => e.grade))];
  for (const grade of grades) {
    const keys = Object.keys(DB.skills).filter((k) => {
      const s = DB.skills[k];
      return s.type === "공격무공" && s.category === style && s.grade === grade && !s.origin && !s.school && !player.hasSkill(k);
    });
    if (keys.length) {
      const skill = new Skill(pick(keys));
      player.learnSkill(skill);
      lines.push(`새 무공 ${skill.name}`);
    }
  }
  return lines;
}

/** 길을 나서기 전에는 챙긴 것 가운데 가장 좋은 병장기를 든다. 그 뒤로는 플레이어가 고른다 */
export function equipBestGear(player) {
  for (const slot of ["weapon", "armor"]) {
    const owned = [player[slot], ...player.gear].filter((k) => k && DB.market[k]?.effects.some((e) => e.type === "equip" && e.slot === slot));
    const best = owned.sort((a, b) => bonusFor(player, b) - bonusFor(player, a))[0];
    if (best && best !== player[slot]) player.equipGear(best);
  }
}

export function grantStartGear(player) {
  const lines = [];
  const effects = giftEffects(player);
  const main = player.bestSkill();
  const style = main?.category;
  if (!style) return lines;
  const total = (type, field) => effects.filter((e) => e.type === type).reduce((sum, e) => sum + (e[field] || 0), 0);
  const weaponTier = total("start_style_weapon", "tier");
  if (weaponTier) lines.push(...styleWeaponReward(player, Math.min(MAX_START_WEAPON_TIER, weaponTier)));
  const spare = Math.max(0, weaponTier - MAX_START_WEAPON_TIER);
  if (spare) {
    player.silver += spare * SPARE_WEAPON_SILVER;
    lines.push(`은자+${spare * SPARE_WEAPON_SILVER}`);
  }
  for (const [type, kind] of [["start_style_tool", "mastery"], ["start_battle_tool", "atk_buff"]]) {
    const amount = total(type, "amount");
    const tool = amount && styleTool(style, kind);
    if (tool) {
      player.addItem(tool, amount);
      updateKnown([], [tool]);
      lines.push(`${DB.market[tool].name} ${amount}개 획득`);
    }
  }
  const books = effects.filter((e) => e.type === "start_style_skill").length;
  const mastery = total("start_mastery", "amount") + Math.max(0, books - 1) * SPARE_BOOK_MASTERY;
  if (mastery) lines.push(...main.gainMastery(mastery));
  // 숨을 먼저 익힌 무인은 심법의 성취를 쌓은 채로 시작한다
  const breath = total("start_mindset_mastery", "amount");
  const mind = breath && player.bestOfType("심공");
  if (mind) lines.push(...mind.gainMastery(breath));
  equipBestGear(player);
  return lines;
}

export const grantStartGifts = (player) => [...grantStartSkills(player), ...grantStartGear(player)];

const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);

/** 전투·엔딩을 제외한 효과를 적용하고 요약 문구 목록을 돌려준다. */
export function applyEffects(player, effects) {
  const summary = [];
  // 장원에서 얻는 것은 장원이 클수록 크다
  const manorRate = effects.manor_scale && player.manor ? 1 + MANOR_REWARD_STEP * Object.values(player.manor).reduce((a, b) => a + b, 0) : 1;

  for (const [stat, amount] of Object.entries(effects.stats || {})) {
    if (amount >= 0) {
      const rate = EVENT_STAT_SCALE * manorRate * (100 + sumEffect(player.traits, "event_growth", "percent")) / 100;
      const scaled = Math.max(1, Math.round(amount * rate));
      const amountNow = effects.full_growth ? scaled : Math.max(1, scaledGrowth(scaled, player.turn));
      summary.push(player.gainStatText(stat, applyGrowth(amountNow, player.traits, stat)) || `${STAT_NAMES[stat]}${josa(STAT_NAMES[stat], "은/는")} 더 오르지 않는다`);
    } else {
      const lost = amount * STAT_SCALE;
      player[stat] = Math.max(1, player[stat] + lost);
      summary.push(`${STAT_NAMES[stat]}${lost}`);
    }
  }
  player.clampVitals();

  if ("hp_pct" in effects || "qi_pct" in effects) {
    // 잃는 쪽은 경지와 기량만큼 덜 축난다
    const toll = eventToll(player);
    const scaled = (value = 0) => (value < 0 ? Math.min(-1, Math.ceil(value * toll)) : value);
    const [hp, qi] = player.healPercent(scaled(effects.hp_pct), scaled(effects.qi_pct));
    if (hp) summary.push(`체력${signed(hp)}`);
    if (qi) summary.push(`내력${signed(qi)}`);
  }

  if ("set_silver" in effects) {
    const lost = player.silver - effects.set_silver;
    player.silver = effects.set_silver;
    if (lost) summary.push(`은자-${lost}`);
  }

  if ("silver" in effects) {
    if (effects.silver >= 0) {
      summary.push(`은자+${player.gainSilver(Math.round(effects.silver * manorRate))}`);
    } else {
      const spent = Math.min(player.silver, -effects.silver);
      player.silver -= spent;
      summary.push(`은자-${spent}`);
    }
  }

  const leaning = { ...player.alignment };
  for (const [name, amount] of Object.entries(effects.alignment || {})) player.adjustAlignment(name, amount);
  for (const name of ALIGNMENTS) {
    const change = (player.alignment[name] || 0) - (leaning[name] || 0);
    if (change) summary.push(`${name}${signed(change)}`);
  }

  for (const flag of effects.flags || []) player.addFlag(flag);
  if (effects.boss_weaken) player.bossWeaken += effects.boss_weaken;
  // 외전의 마지막 상대를 미리 흔들어 둔다. 본편의 준비와 섞이지 않게 이름을 달리 둔다
  if (effects.final_weaken) player.bossWeaken += effects.final_weaken;

  if ("fame" in effects) {
    const before = player.fame;
    player.fame = Math.max(0, Math.min(MAX_FAME, player.fame + effects.fame));
    if (player.fame !== before) summary.push(`명성${signed(player.fame - before)}`);
    const rank = fameRankChanged(player, before, player.fame);
    if (rank) {
      summary.push(`강호에서 ${rank}${josa(rank, "으로")} 불리기 시작했다`);
      player.note(`강호에서 ${rank}${josa(rank, "으로")} 불리기 시작했다.`);
    }
  }

  if ("injury" in effects) {
    const before = player.injury;
    player.addInjury(effects.injury);
    if (player.injury !== before) summary.push(`내상${signed(player.injury - before)}`);
  }

  if (effects.join_sect && !player.sect) {
    player.sect = effects.join_sect;
    summary.push(`${DB.sects[player.sect].name} ${DB.sects[player.sect].house ? "가솔이 됨" : "입문"}`);
    player.note(`${DB.sects[player.sect].name}에 들어갔다.`);
  }

  if (effects.leave_sect && player.sect) {
    summary.push(`${DB.sects[player.sect].name}${josa(DB.sects[player.sect].name, "을/를")} 떠남`);
    player.note(`${DB.sects[player.sect].name}${josa(DB.sects[player.sect].name, "을/를")} 떠났다.`);
    player.sect = null;
  }

  if (effects.consume_item && player.inventory[effects.consume_item] > 0) {
    player.inventory[effects.consume_item] -= 1;
    if (player.inventory[effects.consume_item] <= 0) delete player.inventory[effects.consume_item];
    summary.push(`${DB.market[effects.consume_item].name} 사용`);
  }

  if (effects.mastery) {
    const skill = player.bestSkill();
    if (skill) {
      const messages = skill.gainMastery(effects.mastery);
      summary.push(`${skill.name} 성취+${effects.mastery}`, ...messages);
    }
  }

  if (effects.battles) {
    player.battles += effects.battles;
    summary.push(`실전 경험+${effects.battles}`);
  }

  // 심법이나 경공처럼 쓰는 무공 하나를 깊게 한다
  for (const [type, amount] of Object.entries(effects.art_mastery || {})) {
    const art = player.bestOfType(type);
    if (art) summary.push(`${art.name} 성취+${amount}`, ...art.gainMastery(amount));
  }

  if (effects.skill) {
    const skill = new Skill(effects.skill);
    const known = player.hasSkill(skill.key);
    const messages = player.learnSkill(skill);
    if (!known) summary.push(`새 무공 ${skill.name}`);
    summary.push(...messages);
  }

  if (effects.main_skill && player.hasSkill(effects.main_skill)) player.mainSkill = effects.main_skill;

  if (effects.random_skill) {
    const skill = randomBookSkill(player, effects.random_skill.max_grade);
    if (skill) {
      summary.push(`새 무공 ${skill.name}`, ...player.learnSkill(skill));
    } else {
      summary.push(player.gainStatText("martial", 2));
    }
  }

  if (effects.style_skill) {
    const main = player.bestSkill()?.category;
    const wanted = effects.style_skill.grade;
    const list = Object.keys(DB.skills).filter((k) => {
      const s = DB.skills[k];
      if (s.category !== main || s.grade !== wanted || s.reserved || player.hasSkill(k)) return false;
      // 출신 이야기는 그 출신의 신공을 내 병기에 맞춰 준다
      if (effects.style_skill.origin) return s.origin === effects.style_skill.origin;
      // 신공은 출신의 이야기에서만 나온다
      return wanted !== "신공" && s.legend;
    });
    if (list.length) {
      const skill = new Skill(list[Math.floor(rng.random() * list.length)]);
      summary.push(`새 무공 ${skill.name}`, ...player.learnSkill(skill));
      player.note(`${wanted} ${skill.name}${josa(skill.name, "을/를")} 얻었다.`);
    } else {
      summary.push(player.gainStatText("martial", 4));
    }
  }

  // 큰 깨달음. 일절의 끝에 이른 무공이 신공의 경지에 오른다
  if (effects.ascend) {
    const skill = ascendTarget(player, effects.ascend);
    if (skill?.ascend()) {
      summary.push(`${skill.name}${josa(skill.name, "이/가")} 신공의 경지에 올랐다`);
      player.note(`${skill.name}${josa(skill.name, "이/가")} 신공의 경지에 올랐다.`);
    }
  }

  if (effects.take_legacy) summary.push(...takeFoundLegacy(player));
  if (effects.style_gear) summary.push(...gradeGearReward(player, effects.style_gear));
  if (effects.grade_item) summary.push(...gradeItemReward(player, effects.grade_item));

  if (effects.start_weapon) summary.push(...takeStartWeapon(player, effects.start_weapon));
  if (effects.start_mindset) summary.push(...takeStartMindset(player, effects.start_mindset));
  if (effects.style_weapon) summary.push(...styleWeaponReward(player, effects.style_weapon));
  if (effects.equip) summary.push(...equipReward(player, effects.equip));

  if (effects.item) {
    player.addItem(effects.item);
    summary.push(`${DB.market[effects.item].name} 획득`);
  }

  return summary;
}

/** 데이터 오류를 찾아 목록으로 돌려준다. */
export function validateEvents() {
  const errors = [];
  const checkEffects = (where, effects) => {
    if (effects.battle && !DB.enemies[effects.battle]) errors.push(`${where}: 없는 적 ${effects.battle}`);
    for (const enemy of effects.gauntlet?.enemies || []) {
      if (!DB.enemies[enemy]) errors.push(`${where}: 없는 적 ${enemy}`);
    }
    if (effects.gauntlet) checkEffects(where, effects.gauntlet.reward);
    if (effects.skill && !DB.skills[effects.skill]) errors.push(`${where}: 없는 무공 ${effects.skill}`);
    if (effects.item && !DB.market[effects.item]) errors.push(`${where}: 없는 품목 ${effects.item}`);
    if (effects.equip && !DB.market[effects.equip]) errors.push(`${where}: 없는 품목 ${effects.equip}`);
    if (effects.join_sect && !DB.sects[effects.join_sect]) errors.push(`${where}: 없는 문파 ${effects.join_sect}`);
    if (effects.sect_offer && !DB.events[`제안_${effects.sect_offer}`]) errors.push(`${where}: 제안 사건이 없다 ${effects.sect_offer}`);
    for (const type of Object.keys(effects.art_mastery || {})) {
      if (!["심공", "경공"].includes(type)) errors.push(`${where}: 없는 갈래 ${type}`);
    }
    for (const stat of Object.keys(effects.stats || {})) {
      if (!STAT_NAMES[stat]) errors.push(`${where}: 없는 기량 ${stat}`);
    }
    for (const name of Object.keys(effects.alignment || {})) {
      if (!ALIGNMENTS.includes(name)) errors.push(`${where}: 없는 성향 ${name}`);
    }
  };
  const checkRequiresData = (where, r = {}) => {
    for (const item of [r.item, r.equip].filter(Boolean)) {
      if (!DB.market[item]) errors.push(`${where}: 없는 품목 ${item}`);
    }
    for (const skill of [r.skill, r.no_skill, ...(r.any_skill || [])].filter(Boolean)) {
      if (!DB.skills[skill]) errors.push(`${where}: 없는 무공 ${skill}`);
    }
    if (r.sect && !DB.sects[r.sect]) errors.push(`${where}: 없는 문파 ${r.sect}`);
    if (r.origin && !DB.origins.origins[r.origin]) errors.push(`${where}: 없는 출신 ${r.origin}`);
    if (r.trait && !DB.traits[r.trait]) errors.push(`${where}: 없는 자질 ${r.trait}`);
  };
  for (const [key, event] of Object.entries(DB.events)) {
    checkRequiresData(key, event.requires);
    const allChoices = [...event.choices, ...(event.variants || []).flatMap((v) => v.choices || [])];
    for (const variant of event.variants || []) checkRequiresData(key, variant.requires);
    for (const choice of allChoices) {
      checkRequiresData(key, choice.requires);
      for (const outcome of choice.outcomes) {
        checkEffects(key, outcome.effects || {});
        checkRequiresData(key, outcome.requires);
        const item = outcome.effects?.consume_item;
        if (item && !DB.market[item]) errors.push(`${key}: 없는 품목 ${item}`);
      }
    }
  }
  for (const [key, enemy] of Object.entries(DB.enemies)) {
    for (const intro of enemy.intros || []) checkRequiresData(key, intro.requires);
  }
  DB.fortunes.forEach((fortune, i) => checkEffects(`기연 ${i}`, fortune.effects));
  return errors;
}
