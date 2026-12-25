// 화면 그리기와 입력 처리. 게임 규칙은 game.js에 있고 여기서는 보여 주기만 한다.
import { getVolume, setMood, setVolume } from "./audio.js";
import { INJURY_PENALTY } from "./battle.js";
import { DB, ensureLateData } from "./data.js";
import { eventView } from "./events.js";
import { Game } from "./game.js";
import { bonusFor, equipmentBonus, gearGimmick, itemGrade, itemName, sellableView, stockView } from "./market.js";
import {
  buyContent, buildWing, buyGate, sideOpen, manorOpen, refundGate, gateCost, manorLevels, manorSize, buyProvision, buyUpgrade, extraSlots, legacyAvailable, legacyPowers, dropLegacy, upgradeLegacy, loadCheckpoint, loadEventLog, loadMeta, nextReward, openLegacy, refundProvision, setUpgradeUse, upgradeUse,
  toggleContent, unlockOrigin, unlockTrait, upgradeLevel, resetSetupChoices, canLeaveLegacy, sameLegacy, difficultyOpen,
} from "./meta.js";
import {
  ALIGNMENTS, benefitText, pathPerks, byname, fameRank, getChapterInfo, getMonth, getYear, marketTurns, nextSlotThreshold,
  originSect, veteranBonus, personalize, sectWord, fullName, realmProgress, traitSlots, realmPerks, activeCompanions, MAX_COMPANIONS,
  DEFAULT_DIFFICULTY, difficultyOf, quirkText, getChapter } from "./rules.js";
import { MAX_TURN } from "./character.js";
import { shell } from "./platform.js";
import { storage } from "./storage.js";
import { askAccount, askMode, cancelAccount, chooseGuest, cloud, codeOf, confirmAccount, keepLocal, linked, removeCloud, restore, resumeCloud, signOutCloud } from "./cloud.js";
import { halpun, josa } from "./josa.js";
import { artOn, setArt, portraitOf, enemyArt, companionArt, castArt, sceneOf, backdrop, turnScene, npcOf, npcPortrait } from "./art.js";

const game = new Game();
const ui = {
  screen: "title", setupTab: "origin", origin: loadSetup().origin, traits: new Set(loadSetup().traits), difficulty: loadSetup().difficulty,
  modals: [], popsToIgnore: 0, traitFilter: "전체", codexQuery: "", codexFilter: "전체", codexRead: null, legacy: new Set(), legacyDrop: null, shopGroup: {}, person: loadPerson(), shopTab: "origin", shopFrom: "title", modal: null, tab: "enemies", statusTab: "stats", lastTyped: "", bars: null,
};
const app = () => document.getElementById("app");

const esc = (value) => String(value ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const TIER_NAMES = { 일반: "일반", 난적: "난적", 강적: "강적", 보스: "마두" };
const percent = (part, whole) => Math.min(100, Math.trunc(part / whole * 100));

// ---------- 그림 ----------
// 변수로 넘긴 url()은 스타일 파일 기준으로 풀리므로 문서 기준의 절대 주소로 넘긴다
const cssUrl = (url) => `url('${new URL(url, document.baseURI).href.replace(/'/g, "%27")}')`;
/** 사건이나 달의 배경 띠. npc가 있으면 그 사람의 그림을 곁에 세운다 */
function sceneBand(bg, npc = null, cls = "") {
  if (!bg && !npc) return "";
  return `<figure class="scene${cls ? ` ${cls}` : ""}"${bg ? ` style="--scene:${cssUrl(bg)}"` : ""}>${bg ? `<img class="scene-img" src="${esc(bg)}" alt="" decoding="async" data-zoom="${esc(bg)}">` : ""}${npc ? `<img class="scene-npc" src="${esc(npc)}" alt="" decoding="async" data-zoom="${esc(npc)}">` : ""}</figure>`;
}
/** 그림 하나. 누르면 크게 본다 */
const avatar = (url, cls = "avatar", caption = "") => (url ? `<img class="${cls}" src="${esc(url)}" alt="${esc(caption)}" loading="lazy" decoding="async" data-zoom="${esc(url)}"${caption ? ` data-caption="${esc(caption)}"` : ""}>` : "");

/** 그림을 화면 가득 보인다. 아무 데나 누르거나 Esc로 닫는다 */
function openZoom(url, caption = "") {
  closeZoom();
  const view = document.createElement("figure");
  view.className = "zoom-view";
  view.setAttribute("role", "dialog");
  view.setAttribute("aria-label", caption || "그림 크게 보기");
  view.innerHTML = `<img src="${esc(url)}" alt="${esc(caption)}"><button class="zoom-close" aria-label="닫기">✕</button>${caption ? `<figcaption>${esc(caption)}</figcaption>` : ""}`;
  view.addEventListener("click", closeZoom);
  document.body.appendChild(view);
}
function closeZoom() {
  const view = document.querySelector(".zoom-view");
  if (!view) return false;
  view.remove();
  return true;
}
const playerPortrait = (p) => portraitOf(p.originKey, p.person?.gender);
const originFace = (key) => avatar(portraitOf(key, DB.origins.origins[key].gender || ui.person.gender), "pick-portrait", DB.origins.origins[key].name);
/** 화면 전체의 흐린 배경. 넓은 화면에서 양옆을 채운다 */
function setBackdrop(url) {
  const style = document.body.style;
  if (url) style.setProperty("--backdrop", cssUrl(url));
  else style.removeProperty("--backdrop");
}

// ---------- 공통 조각 ----------

function modalShell(id, title, body) {
  // 창 위에 창을 열 수 있다. 나중에 연 창이 위에 온다
  const level = ui.modals.indexOf(id);
  return `<div class="modal-overlay${level >= 0 ? " open" : ""}" id="${id}" role="dialog" aria-label="${esc(title)}"${level > 0 ? ` style="z-index:${100 + level}"` : ""}>
    <div class="modal-box">
      <div class="modal-head"><h2>${esc(title)}</h2><button class="modal-close" data-act="close-modal" aria-label="닫기">✕</button></div>
      ${body}
    </div></div>`;
}

// ---------- 강호록 ----------

const GRADE_LIST = ["기본", "명품", "상승", "일절", "신공"];

/** 사건의 갈래 이름. 분류와 표시에 함께 쓴다. */
function eventKind(e) {
  if (e.chain) return "이어지는 인연";
  if (e.kind === "story" || e.kind === "final") return "줄거리";
  if (e.requires?.unlocked) return "카르마 인연";
  if (e.requires?.origin) return "출신 이야기";
  if (e.requires?.sect || e.requires?.no_sect) return "소속";
  return "강호 사건";
}

function skillDetail(s) {
  const lines = [];
  if (s.type === "공격무공") {
    lines.push(`위력 ${s.base_multiplier}배, 내력 ${s.qi_cost}`);
    if (s.forms?.length) lines.push(`초식: ${s.forms.join(", ")}`);
    if (s.secret_technique) lines.push(`비기 ${s.secret_technique.name}: ${s.secret_technique.unlock_grade} 품계, 성취 ${s.secret_technique.unlock_mastery}, 위력 ${s.secret_technique.multiplier}배, 내력 ${s.secret_technique.qi_cost}`);
  } else if (s.type === "심공") {
    const e = s.effect;
    lines.push(`체력 ${halpun(e.heal_hp_pct)}, 내력 ${halpun(e.heal_qi_pct)} 회복${e.atk_buff_pct ? `, ${e.buff_rounds}합 동안 위력 +${halpun(e.atk_buff_pct)}` : ""}`);
  } else {
    const e = s.effect;
    lines.push(`회피 ${halpun(Math.min(90, e.evade))}, 다음 공격 +${halpun(e.counter_pct)}, 도주 +${halpun(e.flee_bonus)}, 내력 ${s.qi_cost}`);
  }
  if (s.gimmick) lines.push(`묘리 ${s.gimmick.name}(상승 품계부터): ${s.gimmick.text}`);
  if (s.origin) lines.push(`${DB.origins.origins[s.origin].name} 전용`);
  return lines;
}

function enemyDetail(e) {
  const lines = [`체력 ${e.hp}, 위력 ${e.attack}${e.armor ? `, 방어 ${e.armor}` : ""}`];
  const arts = [...new Set([...(e.specials || []), ...(e.phases || []).flatMap((ph) => ph.specials || [])].map((x) => x.name))];
  if (arts.length) lines.push(`필살기: ${arts.join(", ")}`);
  for (const q of e.quirks || []) lines.push(`괴공 ${quirkText(q)}`);
  for (const ph of e.phases || []) {
    for (const q of ph.quirks || []) lines.push(`괴공 ${quirkText(q)} (체력 ${halpun(ph.hp_pct)} 아래부터)`);
  }
  if (e.requires?.difficulty_min) lines.push(`${DB.difficulty.levels[e.requires.difficulty_min].name} 이상의 강호에서 나온다`);
  if (e.chapters?.length) lines.push(`나오는 곳: ${e.chapters.join(", ")}장`);
  return lines;
}

/** 탭마다 줄 목록과 분류 이름을 만든다. */
function codexRows(tab, meta) {
  if (tab === "enemies") {
    return {
      total: Object.keys(DB.enemies).length, filterLabel: "갈래", filters: ["일반", "난적", "강적", "마두"], empty: "적을 만나면 다음 달에 이곳에 기록됩니다.",
      rows: meta.global_codex.filter((k) => DB.enemies[k]).map((k) => {
        const e = DB.enemies[k];
        const tier = TIER_NAMES[e.tier] || e.tier;
        return { key: k, name: e.title ? `${e.title} ${e.name}` : e.name, meta: `${tier}, ${e.realm} 경지`, desc: e.desc, more: enemyDetail(e), cats: [tier], img: enemyArt({ key: k, name: e.name }) };
      }),
    };
  }
  if (tab === "skills") {
    const cats = [...new Set(Object.values(DB.skills).map((s) => s.category))];
    return {
      total: Object.values(DB.skills).filter((s) => !s.reserved).length, filterLabel: "갈래", filters: [...cats, ...GRADE_LIST], empty: "무공을 익히면 이곳에 기록됩니다.",
      rows: meta.known_skills.filter((k) => DB.skills[k]).map((k) => {
        const s = DB.skills[k];
        return { key: k, name: s.name, meta: `${s.category}, ${s.grade} 품계`, desc: s.desc, more: skillDetail(s), cats: [s.category, s.grade] };
      }),
    };
  }
  if (tab === "items") {
    const cats = [...new Set(Object.values(DB.market).map((i) => categoryName(i.category)))];
    return {
      total: Object.keys(DB.market).length, filterLabel: "종류", filters: cats, empty: "장터에서 사거나 쓴 물건이 이곳에 기록됩니다.",
      rows: meta.known_items.filter((k) => DB.market[k]).map((k) => {
        const i = DB.market[k];
        return { key: k, name: i.name, meta: `${categoryName(i.category)}, ${i.grade ?? "비급"}`, desc: i.gimmick ? `${i.desc} 영기 ${i.gimmick.name}: ${i.gimmick.text}` : i.desc, cats: [categoryName(i.category)] };
      }),
    };
  }
  if (tab === "events") {
    const kinds = ["줄거리", "강호 사건", "출신 이야기", "소속", "이어지는 인연", "카르마 인연"];
    return {
      total: Object.keys(DB.events).length, filterLabel: "갈래", filters: kinds, empty: "강호에서 겪은 사건이 이곳에 기록됩니다.",
      rows: meta.known_events.filter((k) => DB.events[k]).map((k) => {
        const e = DB.events[k];
        const kind = eventKind(e);
        const log = loadEventLog()[k];
        const picks = log ? Object.keys(log.picks).length : 0;
        const label = e.chain ? `${kind}, ${DB.chains[e.chain.id].title} ${e.chain.index + 1}/${e.chain.total}편` : kind;
        return { key: k, name: e.title, meta: `${label}${picks ? `, 고른 선택 ${picks}가지` : ""}`, desc: e.text.split(/(?<=[.?!"])\s/)[0], read: true, cats: [kind], search: `${e.text} ${log ? JSON.stringify(log) : ""}`, img: sceneOf(e.title, e.text), wide: true };
      }),
    };
  }
  if (tab === "gallery") return { gallery: true, rows: [], filters: [], empty: "" };
  if (tab === "achievements") {
    return {
      total: DB.karma.achievements.filter((a) => !a.hidden).length, filterLabel: "상태", filters: ["이룸", "아직"], empty: "",
      rows: DB.karma.achievements.filter((a) => !a.hidden || meta.achievements.includes(a.key)).map((a) => {
        const done = meta.achievements.includes(a.key);
        return { key: a.key, name: `${done ? "✓ " : ""}${a.name}`, meta: a.karma ? `카르마 +${a.karma}` : "", desc: a.desc, cats: [done ? "이룸" : "아직"] };
      }),
    };
  }
  if (tab === "endings") {
    // 외전의 결말은 그 외전을 연 뒤에 목록에 오른다
    const sideOf = (k) => DB.endings.side?.[k];
    const keys = Object.keys(DB.endings.titles).filter((k) => (k !== "생사경" || meta.endings_seen.includes(k)) && (!sideOf(k) || meta.unlocked_origins.includes(sideOf(k))));
    return {
      total: keys.length - (meta.endings_seen.includes("생사경") ? 1 : 0), filterLabel: "", filters: [], empty: "",
      rows: keys.map((k) => {
        const seen = meta.endings_seen.includes(k);
        const from = sideOf(k) ? `외전 ${DB.origins.origins[sideOf(k)].name}, ` : "";
        return { key: k, name: seen ? DB.endings.titles[k] : "아직 보지 못한 결말", meta: k === "사망" ? "도달한 장만큼 카르마" : `${from}카르마 +${DB.endings.karma[k]}`, desc: seen ? DB.endings.text[k] : "", cats: [] };
      }),
    };
  }
  return {
    total: meta.total_runs, filterLabel: "", filters: [], empty: "강호행을 끝내면 이곳에 기록됩니다.",
    note: `끝낸 강호행 ${meta.total_runs}번, 천마를 꺾은 일 ${meta.total_wins || 0}번, 가장 오래 걸은 강호행 ${meta.best_turn || 0}달`,
    rows: meta.runs.map((r, i) => ({ key: i, name: DB.endings.titles[r.ending] || r.ending, meta: `${r.difficulty && r.difficulty !== DEFAULT_DIFFICULTY ? `${DB.difficulty.levels[r.difficulty]?.name ?? ""}, ` : ""}${r.origin}, ${r.realm}, ${r.title}`, desc: `${r.turn}달을 걸었고 ${r.kills}명을 쓰러뜨렸다`, cats: [] })),
  };
}

function codexRowHtml(row) {
  const more = row.more ? `<details class="codex-more"><summary>자세히</summary>${row.more.map((l) => `<p>${esc(l)}</p>`).join("")}</details>` : "";
  const read = row.read ? `<button class="mini-btn codex-read" data-act="codex-read" data-key="${esc(row.key)}">다시 읽기</button>` : "";
  const body = `<div class="codex-name">${esc(row.name)}</div><div class="codex-meta">${esc(row.meta)}</div>${row.desc ? `<div>${esc(row.desc)}</div>` : ""}${more}${read}`;
  if (!row.img) return `<div class="codex-item">${body}</div>`;
  return `<div class="codex-item with-art">${avatar(row.img, `codex-thumb${row.wide ? " wide" : ""}`, row.name)}<div>${body}</div></div>`;
}

/** 화첩: 연 출신의 초상, 만난 사람, 지나온 곳의 그림을 모아 본다 */
function galleryHtml(meta) {
  if (!artOn()) return `<p class="codex-empty">설정에서 그림 보기를 켜면 볼 수 있습니다.</p>`;
  const tile = (url, name) => `<figure>${avatar(url, "", name)}<figcaption>${esc(name)}</figcaption></figure>`;
  const heroes = [...DB.origins.order, ...DB.origins.side_order].filter((k) => meta.unlocked_origins.includes(k)).flatMap((k) => {
    const o = DB.origins.origins[k];
    return (o.gender ? [o.gender] : ["남", "여"]).map((g) => tile(portraitOf(k, g), `${o.name}${o.gender ? "" : g === "남" ? ", 남" : ", 여"}`));
  });
  const seen = new Set();
  const people = [];
  const meet = (url, name) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    people.push(tile(url, name));
  };
  for (const k of meta.global_codex) {
    const e = DB.enemies[k];
    if (e) meet(enemyArt({ key: k, name: e.name }), e.title ? `${e.title} ${e.name}` : e.name);
  }
  // 사건에서 만난 사람과 겨룬 상대. 강호록에 남은 본문과 고른 선택으로 찾는다
  const log = loadEventLog();
  const places = new Map();
  for (const k of meta.known_events) {
    const e = DB.events[k];
    if (!e) continue;
    const url = sceneOf(e.title, e.text);
    if (url && !places.has(url)) places.set(url, e.title);
    const entry = log[k];
    for (const text of entry?.texts?.length ? entry.texts : [e.text]) {
      const person = npcPortrait(e.title, text);
      if (person) meet(person.url, person.name);
    }
    const picked = new Set(Object.keys(entry?.picks || {}));
    for (const choice of [...e.choices, ...(e.variants || []).flatMap((v) => v.choices || [])]) {
      if (!picked.has(choice.label)) continue;
      for (const outcome of choice.outcomes) {
        const { foe, battle } = outcome.effects || {};
        if (foe && battle) meet(enemyArt({ key: battle, name: foe }), foe);
      }
    }
  }
  const part = (title, items, wide = false) => `<h3 class="gallery-title">${title} <span class="group-count">${items.length}</span></h3>${items.length ? `<div class="gallery${wide ? " wide" : ""}">${items.join("")}</div>` : `<p class="codex-empty">아직 없습니다.</p>`}`;
  return `<p class="codex-meta">그림을 누르면 크게 볼 수 있습니다.</p>${part("출신", heroes)}${part("만난 사람과 짐승", people)}${part("지나온 곳", [...places].map(([url, title]) => tile(url, title)), true)}`;
}

function codexListHtml(data) {
  if (data.gallery) return galleryHtml(loadMeta());
  const query = ui.codexQuery.trim().toLowerCase();
  const rows = data.rows.filter((r) => (ui.codexFilter === "전체" || r.cats.includes(ui.codexFilter))
    && (!query || `${r.name} ${r.meta} ${r.desc || ""} ${r.search || ""} ${(r.more || []).join(" ")}`.toLowerCase().includes(query)));
  if (!data.rows.length) return `<p class="codex-empty">${data.empty}</p>`;
  if (!rows.length) return `<p class="codex-empty">찾는 기록이 없습니다.</p>`;
  return `<p class="codex-count">${rows.length}개</p>${rows.map(codexRowHtml).join("")}`;
}

/** 사건이 다른 모습을 보이는 때를 짧게 적는다 */
function whenText(r = {}) {
  const parts = [];
  if (r.origin) parts.push(`${DB.origins.origins[r.origin]?.name ?? r.origin} 출신일 때`);
  if (r.sect) parts.push(`${DB.sects[r.sect]?.name ?? r.sect}에 몸담았을 때`);
  if (r.dominant) parts.push(`${[].concat(r.dominant).join(", ")}의 길을 걸을 때`);
  if (r.min_fame) parts.push("이름이 알려진 뒤");
  if (r.max_fame !== undefined) parts.push("이름이 나기 전");
  if (r.realm_min) parts.push(`${r.realm_min}에 오른 뒤`);
  if (r.gender === "여") parts.push("여인일 때");
  if (r.trait) parts.push(`${DB.traits[r.trait]?.name ?? r.trait} 자질이 있을 때`);
  if (r.traits) parts.push(`${r.traits.map((k) => DB.traits[k]?.name ?? k).join(", ")} 가운데 한 자질이 있을 때`);
  if (r.item) parts.push(`${DB.market[r.item]?.name ?? r.item}을 지녔을 때`);
  if (r.main_category) parts.push(`${r.main_category}을 쓸 때`);
  if (r.difficulty_min) parts.push(`${DB.difficulty.levels[r.difficulty_min]?.name ?? r.difficulty_min} 강호에서`);
  return parts.length ? parts.join(", ") : "다른 때에는";
}

/** 한 사건에서 본 모든 문장과 고른 선택의 결과를 다시 읽는다. */
function codexReader(key) {
  const e = DB.events[key];
  const log = loadEventLog()[key];
  // 사건의 기본 모습을 먼저 보이고, 겪은 다른 모습은 어떤 때였는지와 함께 덧붙인다. 그 판의 출신이나 명성으로 굳지 않는다
  const seen = log?.texts || [];
  const others = (e.variants || []).filter((v) => v.text && v.text !== e.text && seen.includes(v.text));
  const picks = log ? Object.entries(log.picks) : [];
  const allChoices = new Set([...e.choices, ...(e.variants || []).flatMap((v) => v.choices || [])].map((c) => c.label));
  const left = [...allChoices].filter((l) => !log?.picks[l]).length;
  return `<button class="mini-btn" data-act="codex-back">← 목록으로</button>
    <h3 class="codex-title">${esc(e.title)}</h3>
    <p class="codex-meta">${esc(eventKind(e))}${e.chain ? `, ${esc(DB.chains[e.chain.id].title)} ${e.chain.index + 1}/${e.chain.total}편` : ""}</p>
    <p class="codex-body-text">${esc(e.text)}</p>
    ${others.map((v) => `<p class="codex-meta">${esc(whenText(v.requires))}</p><p class="codex-body-text">${esc(v.text)}</p>`).join("")}
    ${picks.length ? picks.map(([label, results]) => `<div class="codex-pick"><div class="codex-pick-label">${esc(label)}</div>${results.map((r) => `<p>${esc(r)}</p>`).join("")}</div>`).join("") : `<p class="codex-empty">이 사건의 선택은 아직 기록되지 않았습니다. 다시 겪으면 이곳에 남습니다.</p>`}
    ${left ? `<p class="codex-meta">아직 고르지 않은 선택 ${left}가지가 더 있습니다.</p>` : `<p class="codex-meta">이 사건의 선택을 모두 보았습니다.</p>`}`;
}

function codexBody() {
  if (ui.codexRead && DB.events[ui.codexRead]) return codexReader(ui.codexRead);
  const meta = loadMeta();
  const titles = { enemies: "인물", gallery: "화첩", skills: "무공", items: "물건", events: "사건", achievements: "공적", endings: "결말", runs: "강호행" };
  const data = codexRows(ui.tab, meta);
  const tabCount = (key) => {
    if (key === "enemies") return `${meta.global_codex.filter((k) => DB.enemies[k]).length}/${Object.keys(DB.enemies).length}`;
    if (key === "skills") return `${meta.known_skills.filter((k) => DB.skills[k]).length}/${Object.values(DB.skills).filter((s) => !s.reserved).length}`;
    if (key === "items") return `${meta.known_items.filter((k) => DB.market[k]).length}/${Object.keys(DB.market).length}`;
    if (key === "events") return `${meta.known_events.filter((k) => DB.events[k]).length}/${Object.keys(DB.events).length}`;
    if (key === "achievements") return `${meta.achievements.length}`;
    return "";
  };
  const searchable = !["endings", "runs", "gallery"].includes(ui.tab);
  return `<div class="tabs codex-tabs">${Object.entries(titles).map(([key, label]) => `<button class="tab-btn${ui.tab === key ? " active" : ""}" data-act="tab" data-tab="${key}">${esc(label)} ${tabCount(key)}</button>`).join("")}</div>
    ${data.note ? `<p class="codex-meta">${esc(data.note)}</p>` : ""}
    ${searchable ? `<div class="codex-tools"><input type="search" id="codex-search" class="codex-search" placeholder="이름이나 문장으로 찾기" value="${esc(ui.codexQuery)}" aria-label="강호록 찾기">
      ${data.filters.length ? `<select id="codex-filter" class="codex-select" aria-label="${esc(data.filterLabel)}"><option value="전체">${esc(data.filterLabel)} 전체</option>${data.filters.map((f) => `<option value="${esc(f)}" ${ui.codexFilter === f ? "selected" : ""}>${esc(f)}</option>`).join("")}</select>` : ""}</div>` : ""}
    <div class="codex-list tab-panel active">${codexListHtml(data)}</div>`;
}

/** 강호록은 열 때만 그린다. 창이 닫혀 있으면 내용을 만들지 않는다. */
function codexModal() {
  return modalShell("codex-modal", "강호록", `<div class="codex-body">${ui.modal === "codex-modal" ? codexBody() : ""}</div>`);
}

function refreshCodex() {
  const body = document.querySelector("#codex-modal .codex-body");
  if (body) body.innerHTML = codexBody();
  personalizeDom(body);
}

function refreshCodexList() {
  const list = document.querySelector("#codex-modal .codex-list");
  if (list) list.innerHTML = codexListHtml(codexRows(ui.tab, loadMeta()));
  personalizeDom(list);
}

function helpModal() {
  const section = (title, lines) => `<div class="modal-section"><h3>${title}</h3>${lines.map((l) => `<p class="help-line">${l}</p>`).join("")}</div>`;
  const pages = {
    처음: `${section("목표", ["열 해 뒤 겨울, 천마봉에 올라 천마를 쓰러뜨립니다.", "도중에 쓰러져도 <b>카르마</b>가 남습니다. 카르마로 출신과 자질을 사 두면 다음 강호행을 더 든든히 준비할 수 있습니다."])}
${section("한 달", [
    "<b>탐색</b>: 싸움이나 사건, 기연을 만납니다. 가장 크게 자라지만 그만큼 위험합니다.",
    "<b>수련</b>: 외공과 무리, 주무공과 경공이 자랍니다.",
    "<b>운기</b>: 내공과 심경, 심법이 자라고 내력을 되찾습니다.",
    "<b>요양</b>: 체력과 내력을 채우고 내상을 다스립니다.",
    "해마다 마지막 달에는 장터가 열립니다."])}
${section("알아 두면 좋은 것", ["달이 시작할 때 저절로 저장됩니다.", ...(cloud.ready ? ["구글 계정으로 로그인하면 기록이 계정에도 저장됩니다. 로그인은 휴대전화에 연결된 플레이 게임즈 계정으로 하고, 다른 계정을 쓰려면 휴대전화 설정의 플레이 게임에서 계정을 바꿉니다."] : []), "그림을 누르면 크게 봅니다. 만난 사람과 지나온 곳은 강호록의 화첩에 모입니다.", "1할은 열에 하나, 1푼은 백에 하나입니다."])}`,
    경지: `${section("경지", ["일류, 절정, 초절정, 화경, 현경 순으로 오릅니다. 기량과 <b>실전</b>이 모두 차야 돌파할 수 있고, 무엇이 모자란지는 화면 위 띠에 나옵니다.", "경지마다 기량이 오를 수 있는 끝이 있습니다. 끝에 막혀 오르지 못한 몫은 쌓여 있다가 경지가 오르면 한꺼번에 풀립니다.", "경지가 오르면 특전이 하나씩 붙고, 지난 특전도 깊어집니다."])}
${section("실전", ["싸울수록 쌓이고, 쌓일수록 싸움에 강해집니다. 여러 무공을 깊이 익혀 둘수록 돌파에 드는 실전이 줄어듭니다."])}
${section("생사경", ["현경 너머의 숨은 경지입니다. 돌파로는 오르지 못하고, 천마를 쓰러뜨린 그 순간에만 판가름 납니다.", "네 기량을 끝까지 닦고 숱한 싸움을 겪은 무인이 여력을 넉넉히 남긴 채 천마를 넘어서면 이릅니다."])}`,
    무공: `${section("품계", ["<b>기본</b>, <b>명품</b>, <b>상승</b>, <b>일절</b>, <b>신공</b> 순입니다. 성취가 100을 넘으면 다음 품계로 오르고, 상승부터는 무공마다 다른 <b>묘리</b>가 깨어납니다.", "<b>신공</b>은 출신의 이야기에서 얻습니다. 성취를 다 채운 일절 무공이 큰 깨달음을 얻어 신공에 오르기도 합니다."])}
${section("쓰는 무공", ["공격, 심법, 경공을 하나씩 골라 씁니다. 새 무공을 얻어도 저절로 바꿔 쓰지는 않으니, 신상의 무공 칸에서 바꿔 주세요.", "쓰지 않는 무공도 조금씩 힘을 보탭니다. 주무공과 같은 계열이면 더 크게 보태고 주무공의 성취도 빨라집니다.", "성취는 다른 무공으로 옮길 수 있습니다. 높은 품계에서 낮은 품계로 옮길수록 더 많이 옮겨 갑니다."])}
${section("위력", ["<b>위력 N배</b>는 맨손을 1배로 친 값입니다. 실제 피해는 네 기량과 병기, 경지에 따라 달라집니다."])}`,
    전투: `${section("싸움", [
    "무공은 내력을 씁니다. 내력이 떨어지면 맨손으로 싸웁니다.",
    "적의 필살기는 한 합 앞서 예고됩니다. 그때 <b>경공</b>으로 흘려내면 다음 공격이 강해집니다.",
    "<b>운기</b>로 기운을 되찾고 점혈을 풉니다. 위험하면 <b>도주</b>할 수 있지만, 줄거리의 싸움과 결전에서는 물러설 수 없습니다.",
    "약이나 도구는 한 합에 하나까지는 합을 넘기지 않고 쓸 수 있습니다. 하나 더 쓰면 합이 지나갑니다.",
    "내상은 싸움이 끝나도 남아 힘을 깎습니다. 요양으로 다스립니다."])}
${section("선천진기", ["강호행마다 한 번, 쓰러지는 순간 마지막 힘을 끌어모아 다시 일어섭니다."])}
${section("비무", ["칼끝을 멈추는 겨룸입니다. 져도 죽지 않지만, 얻는 것도 없습니다."])}
${section("결전에 달려오는 사람", [`인연을 끝까지 맺은 사람은 천마와의 결전에 달려와 돕습니다. 한 번에 ${MAX_COMPANIONS}명까지 옵니다.`])}`,
    강호: `${section("성향", ["싸움과 선택에 따라 정도, 사도, 마도가 쌓입니다. 가장 높은 길에 따라 받는 혜택이 다르고, 한 길이 깊어질 때마다 그 길의 깨달음을 얻습니다.", "명성이 오르면 강호가 나를 알아보고, 만나는 사람과 적의 태도도 달라집니다."])}
${section("소속", ["문파나 세력을 도우면 함께하자는 제안이 오고, 받아들이면 그곳에 몸담게 됩니다. 한 번 몸담으면 다른 곳에는 들어가지 않습니다.", "소속 없이 3년 차 늦봄에 이르면 스스로 문을 두드릴 수 있습니다.", "남궁과 하북팽가는 멸문하여 들어갈 수 없고 출신으로만 고를 수 있습니다. 소림은 남자만, 아미는 여자만 받습니다."])}
${section("적", ["내 경지와 가까운 적을 자주 만나고, 성향과 명성에 따라 찾아오는 적도 다릅니다. 이름 있는 자는 쓰러뜨리면 다시 나오지 않습니다.", "깊은 강호의 적은 흡혈, 광기, 반탄 같은 <b>괴공</b>을 지니기도 합니다. 싸움을 시작할 때 알려 줍니다."])}
${section("강호의 깊이", [`처음은 <b>${esc(DB.difficulty.levels[DB.difficulty.order[0]].name)}</b>입니다. 천마를 쓰러뜨리면 더 깊은 강호가 열립니다.`, ...DB.difficulty.order.slice(1).map((key) => `<b>${esc(DB.difficulty.levels[key].name)}</b>: ${esc(DB.difficulty.levels[key].desc)}`), "깊을수록 적이 강하고 거두는 것이 줄지만, 카르마를 더 받습니다."])}
${section("출신의 이야기", ["출신마다 그 출신만의 이야기가 있고, 조건을 채우면 반드시 찾아옵니다. 출신의 신공을 주는 이야기는 상점에서 그 출신의 신공 인연을 사야 열립니다."])}`,
    장터: `${section("장터", ["해마다 마지막 달에 열리고, 달을 쓰지 않습니다. 해가 갈수록 좋은 물건이 나옵니다.", "약과 도구, 쓰지 않는 병장기는 되팔 수 있습니다."])}
${section("물건", ["품계는 범품, 양품, 명품, 보물, 신물 순입니다. 명품 이상의 병장기에는 <b>영기</b>가 있고, 병기의 영기는 주무공과 계열이 맞아야 깨어납니다.", "계열이 정해진 도구는 맞지 않으면 절반만 듣습니다."])}
${section("수상한 누군가", ["결전 직전 마지막 달에는 장터 대신 수상한 누군가가 보따리를 풉니다. 귀한 것만 비싸게 팝니다."])}`,
    카르마: `${section("얻는 길", ["멀리 갈수록, 높은 경지에 오를수록, 좋은 결말에 이를수록 많이 받습니다. 이름값, 꺾은 고수, 끝맺은 인연, 소속의 인정처럼 강호에 남긴 자취도 카르마가 됩니다. 공적을 처음 이루거나 깊은 강호를 걸으면 더 받습니다.", "카르마를 써도 누적은 줄지 않고, 누적이 쌓일 때마다 보상을 저절로 받습니다."])}
${section("상점", ["<b>출신</b>은 새 출신을, <b>자질</b>은 골라 끼우는 타고난 바탕을, <b>기틀</b>은 늘 적용되는 바탕을, <b>인연</b>은 새 이야기와 결전에 달려올 사람을, <b>채비</b>는 다음 강호행 한 번에만 쓰는 준비물을 엽니다.", "출신 전용 항목은 미리 살펴볼 수 있고, 그 출신을 열면 살 수 있습니다."])}
${section("외전", ["생사경 결말을 한 번 보면 외전 칸이 열립니다. 천마봉이 아니라 같은 강호의 같은 십 년을 저마다의 목표로 걷는 이야기이고, 길은 본편보다 거칩니다."])}
${section("장원", [`쌓은 카르마가 ${DB.karma.manor.need_total}에 이르면 열립니다. 카르마로 채를 올려 키우고, 문패를 챙겨 떠난 강호행에 나타납니다. 장원이 있으면 장원의 일이 찾아오고 장원으로 푸는 길도 열립니다.`])}
${section("전설의 유산", ["천마를 한 번 쓰러뜨리면 열립니다. 강호행을 끝맺을 때 무공이나 병장기 하나를 남기고, 다음 강호행의 첫 해 안에 그 자취를 찾아 이어받습니다. 상점에서 강화할수록 더 온전히 이어집니다."])}`,
  };
  const page = pages[ui.helpPage] ? ui.helpPage : "처음";
  return modalShell("help-modal", "강호 입문서", `<div class="tabs help-tabs">${Object.keys(pages).map((name) => `<button class="tab-btn${page === name ? " active" : ""}" data-act="help-page" data-key="${name}">${name}</button>`).join("")}</div>
    ${pages[page]}
    <label class="guide-off"><input type="checkbox" id="guide-off" class="toggle" ${storage.get("wuxia-show-guide") === "off" ? "checked" : ""}> 강호행을 시작할 때 이 안내문을 보지 않기</label>`);
}

function settingsModal() {
  const speed = storage.get("wuxia-speed") ?? "18";
  const font = storage.get("wuxia-font") ?? "normal";
  const option = (value, label, current) => `<option value="${value}"${value === current ? " selected" : ""}>${label}</option>`;
  // 안드로이드의 파일 앱은 기록 파일의 종류를 다르게 알리기도 해서 고를 때 거르지 않는다. 가져올 때 내용을 검사한다
  return `${modalShell("settings-modal", "설정", `
    <div class="setting-row"><label for="set-volume">배경 음악</label>
      <input type="range" id="set-volume" min="0" max="100" step="5" value="${getVolume()}"></div>
    <div class="setting-row"><label for="set-speed">글자 나오는 속도</label>
      <select id="set-speed">${option("0", "바로 표시", speed)}${option("35", "느리게", speed)}${option("18", "보통", speed)}${option("7", "빠르게", speed)}</select></div>
    <div class="setting-row"><label for="set-font">글자 크기</label>
      <select id="set-font">${option("small", "작게", font)}${option("normal", "보통", font)}${option("large", "크게", font)}</select></div>
    <div class="setting-row"><label for="set-art">그림 보기<br><small class="muted">끄면 그림 없이 글로만 진행합니다</small></label>
      <input type="checkbox" id="set-art" class="toggle" ${artOn() ? "checked" : ""}></div>
    ${cloudRow()}
    <div class="setting-row"><label for="set-guide">강호행 시작 때 안내문 보기</label>
      <input type="checkbox" id="set-guide" class="toggle" ${storage.get("wuxia-show-guide") === "off" ? "" : "checked"}></div>
    <div class="setting-row"><span>입문서</span><button class="mini-btn" data-act="open" data-modal="help-modal">보기</button></div>
    ${game.active && game.player.alive ? `<div class="setting-row danger-row"><span>이번 강호행 포기<br><small class="muted">카르마와 강호록은 남습니다</small></span>
      <button class="mini-btn danger-mini" data-act="open" data-modal="reset-modal">포기하기</button></div>` : ""}
    ${ui.appVersion ? `<p class="section-note app-version">강호행 판 ${esc(ui.appVersion)}</p>` : ""}`)}${cloudModals()}`;
}

// ---------- 구글 계정 ----------

const when = (at) => {
  if (!at) return "아직 없음";
  const d = new Date(at);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours()}시 ${String(d.getMinutes()).padStart(2, "0")}분`;
};
const accountName = () => (cloud.name ? `구글 계정 ${esc(cloud.name)}` : "이 구글 계정");
// 구글이 자주 주는 오류 번호의 까닭. 번호는 문의할 때 쓰도록 함께 적는다
const CLOUD_REASONS = {
  4: "다시 로그인해 주세요",
  7: "인터넷 연결을 확인해 주세요",
  8: "구글 쪽에 잠시 문제가 생겼습니다. 조금 있다가 다시 해 주세요",
  10: "게임의 플레이 게임즈 설정이 맞지 않습니다",
  13: "구글 쪽에 잠시 문제가 생겼습니다. 조금 있다가 다시 해 주세요",
  16: "로그인을 그만두었습니다",
  15: "응답이 너무 늦습니다. 조금 있다가 다시 해 주세요",
};
const withCode = (text, code) => {
  if (code === null || code === undefined) return `${text}.`;
  const reason = CLOUD_REASONS[code];
  return reason ? `${text}. ${reason}(오류 번호 ${code}).` : `${text}(오류 번호 ${code}).`;
};
const cloudNote = () => {
  const text = cloud.busy ? "구글 계정과 연결하는 중입니다." : cloud.note;
  return text ? `<p class="account-line">${esc(text)}</p>` : "";
};

/** 설정의 구글 계정 줄. 앱 안에서 플레이 게임즈를 쓸 수 있을 때만 보인다 */
function cloudRow() {
  if (!cloud.ready) return "";
  const off = cloud.busy ? " disabled" : "";
  if (!linked()) {
    // 구글 계정으로 하기로 했는데 로그인되지 않았으면 로그인을 다시 권하고, 그만 쓰려면 로그아웃할 수 있게 한다
    const lapsed = cloud.mode === "google";
    return `<div class="setting-row"><span>구글 계정<br><small class="muted">${lapsed ? "로그인이 풀렸습니다. 다시 로그인하면 이어서 저장합니다" : "로그인하면 기록이 계정에도 저절로 저장됩니다"}</small></span>
      <span class="setting-buttons"><button class="mini-btn" data-act="cloud-sign-in"${off}>로그인</button>${lapsed ? `<button class="mini-btn" data-act="cloud-sign-out"${off}>로그아웃</button>` : ""}</span></div>${cloudNote()}`;
  }
  const state = cloud.off ? "계정 저장을 꺼 두었습니다"
    : cloud.offer ? "계정에 저장된 기록을 불러올지 정해 주세요"
    : cloud.synced ? `마지막 저장: ${when(cloud.lastAt)}` : "계정의 기록을 아직 확인하지 못했습니다";
  const who = cloud.name ? `${esc(cloud.name)}${josa(cloud.name, "으로/로")} 로그인되어 있습니다` : "로그인되어 있습니다";
  return `<div class="setting-row"><span>구글 계정<br><small class="muted">${who}</small></span>
      <button class="mini-btn" data-act="cloud-sign-out"${off}>로그아웃</button></div>
    <div class="setting-row"><span>계정 저장<br><small class="muted">${esc(state)}</small></span>
      <span class="setting-buttons"><button class="mini-btn" data-act="open" data-modal="${cloud.offer ? "cloud-offer-modal" : "cloud-load-modal"}"${off}>불러오기</button>
      ${cloud.off ? `<button class="mini-btn" data-act="cloud-resume"${off}>다시 켜기</button>` : `<button class="mini-btn danger-mini" data-act="open" data-modal="cloud-remove-modal"${off}>지우기</button>`}</span></div>${cloudNote()}`;
}

// 플레이 게임즈는 기기에 연결된 계정 하나로만 로그인한다. 다른 계정은 기기 설정에서 고른다
const OTHER_ACCOUNT = "다른 계정을 쓰려면 휴대전화의 설정에서 구글 → 모든 서비스 → 플레이 게임으로 들어가 이 게임에 쓸 계정을 바꾼 뒤 다시 로그인해 주세요. 메뉴 이름은 기기마다 조금 다를 수 있습니다.";
const pendingName = () => (cloud.pending?.name ? `<b>${esc(cloud.pending.name)}</b>` : "이 기기에 연결된 계정");
const confirmText = () => `<p class="modal-text">플레이 게임즈에 연결된 계정은 ${pendingName()}입니다. 이 계정으로 로그인할까요?</p>
    ${cloud.pending?.changed ? `<p class="modal-text">이 기기에서 쓰던 계정과 다릅니다. 이 계정으로 하면 이 계정에 저장된 기록과 새로 맞춥니다.${cloud.mode === "google" ? " 그만두면 로그아웃되어 기록은 이 기기에만 저장됩니다." : ""}</p>` : ""}
    <p class="modal-text muted">${OTHER_ACCOUNT}</p>`;

function cloudModals() {
  if (!cloud.ready) return "";
  return `${askMode() ? modalShell("account-modal", cloud.pending ? "이 계정으로 시작할까요?" : "어떻게 시작할까요?", cloud.pending ? `
    ${confirmText()}
    <button class="next-btn" data-act="account-confirm"${cloud.busy ? " disabled" : ""}>이 계정으로 시작</button>
    <button class="quiet-btn" data-act="account-guest"${cloud.busy ? " disabled" : ""}>로그인 없이 시작</button>
    ${cloudNote()}` : `
    <p class="modal-text">구글 계정으로 로그인하면 기록이 계정에도 저장되어, 기기를 바꾸거나 앱을 다시 설치해도 이어서 할 수 있습니다. 한 번 로그인해 두면 로그아웃하기 전까지는 다시 로그인할 필요가 없습니다.</p>
    <p class="modal-text muted">로그인 없이 시작하면 기록은 이 기기에만 저장됩니다. 로그인과 로그아웃은 나중에 설정에서 언제든 할 수 있습니다.</p>
    <button class="next-btn" data-act="account-google"${cloud.busy ? " disabled" : ""}>구글 계정으로 시작</button>
    <button class="quiet-btn" data-act="account-guest"${cloud.busy ? " disabled" : ""}>로그인 없이 시작</button>
    ${cloudNote()}`) : ""}
  ${cloud.pending ? modalShell("cloud-confirm-modal", "이 계정으로 로그인할까요?", `
    ${confirmText()}
    <button class="next-btn" data-act="cloud-confirm">이 계정으로 로그인</button>
    <button class="quiet-btn" data-act="close-modal">그만두기</button>`) : ""}
  ${cloud.offer ? modalShell("cloud-offer-modal", "기록을 불러올까요?", `
    <p class="modal-text">${accountName()}에 저장된 기록이 있습니다. 내 계정이 맞다면 불러오세요.</p>
    <p class="modal-text muted">불러오지 않으면 이 기기의 기록이 계정의 기록 위에 저장됩니다. 정하기 전까지는 계정에 저장하지 않습니다.</p>
    <button class="next-btn" data-act="cloud-offer-load">불러온다</button>
    <button class="quiet-btn" data-act="cloud-offer-keep">불러오지 않는다</button>`) : ""}
  ${modalShell("cloud-load-modal", "기록을 불러올까요?", `
    <p class="modal-text">${accountName()}에 저장된 기록을 불러옵니다. 내 계정이 맞는지 확인해 주세요.</p>
    <p class="modal-text muted">지금 이 기기의 기록은 계정의 기록으로 바뀝니다.</p>
    <button class="danger-btn" data-act="cloud-load">불러온다</button>`)}
  ${modalShell("cloud-remove-modal", "계정의 기록을 지울까요?", `
    <p class="modal-text">${accountName()}에 저장된 강호행 기록을 지웁니다. 이 기기의 기록은 지워지지 않습니다.</p>
    <p class="modal-text muted">지운 뒤에는 설정에서 계정 저장을 다시 켜기 전까지 계정에 저장하지 않습니다.</p>
    <button class="danger-btn" data-act="cloud-remove">지운다</button>`)}`;
}

const loginFailed = (error) => (error
  ? withCode("로그인은 했지만 계정의 기록을 확인하지 못했습니다", codeOf(error))
  : withCode("로그인하지 못했습니다", cloud.error));

/** 기다리는 동안 단추를 막고, 끝나면 계정 줄 아래에 결과를 적는다. failed는 실패한 까닭(오류)을 받아 문장을 만든다 */
async function cloudTask(task, done, failed) {
  cloud.busy = true;
  cloud.note = "";
  render();
  try {
    cloud.note = (await task()) === false ? failed(null) : done;
  } catch (error) {
    cloud.note = failed(error);
  } finally {
    cloud.busy = false;
    render();
  }
}

// ---------- 메인 화면 ----------

function renderTitle() {
  document.body.className = "home title-screen";
  setBackdrop(backdrop("천마봉"));
  setMood("calm");
  const meta = loadMeta();
  const hasSave = loadCheckpoint() !== null;
  const save = hasSave ? loadCheckpoint().player : null;
  app().innerHTML = `<div class="title-wrap">
    <h1 class="title-name">강호행</h1>
    <p class="hero-line">십 년 뒤 겨울, 천마봉에서 누군가 기다린다.<br>그때까지 어떤 무인이 될지는 당신이 정한다.</p>
    <div class="title-actions">
      ${hasSave ? `<button class="start-btn" data-act="continue">이어하기<small>${save.person ? `${esc(fullName(save.person))}, ` : ""}${esc(save.realm)}, ${Math.min(save.turn, MAX_TURN)}달째</small></button>` : ""}
      <button class="${hasSave ? "continue-btn" : "start-btn"}" data-act="setup">새 강호행</button>
    </div>
    <p class="karma-display">카르마 ${meta.current_karma} (누적 ${meta.total_karma})${nextReward(meta) ? `<small class="block">다음 누적 보상까지 ${nextReward(meta).at - meta.total_karma}</small>` : ""}</p>
    <div class="title-links">
      <button class="link-btn" data-act="shop">카르마 상점${affordableCount(meta) ? ` (살 수 있는 것 ${affordableCount(meta)})` : ""}</button>
      <button class="link-btn" data-act="open" data-modal="help-modal">입문서</button>
      <button class="link-btn" data-act="open" data-modal="codex-modal">강호록</button>
      <button class="link-btn" data-act="open" data-modal="settings-modal">설정</button>
    </div>
  </div>
  ${helpModal()}${codexModal()}${settingsModal()}`;
}

function statBars(o) {
  const bar = (label, value) => `<span class="mini-stat"><span>${label}</span><span class="mini-track"><span style="width:${value / 5}%"></span></span><span>${value}</span></span>`;
  return `<span class="mini-stats">${bar("외공", o.external)}${bar("내공", o.internal)}${bar("무리", o.martial)}${bar("심경", o.mind)}</span>`;
}

function originDetail(key) {
  const o = DB.origins.origins[key];
  const skillNames = o.choose_start ? "첫 병기에 맞는 무공과 고른 심법" : o.skills.map((k) => DB.skills[k].name).join(", ");
  const sect = originSect(key) ? DB.sects[originSect(key)] : null;
  return `<span class="pick-desc block">${esc(o.desc)}</span>${statBars(o)}
    <span class="pick-stats block">시작 무공: ${esc(skillNames)}</span>
    ${o.bonus_text ? `<span class="pick-stats block">출신의 힘: ${esc(o.bonus_text)}</span>` : ""}
    ${Object.keys(o.alignment || {}).length ? `<span class="pick-stats block">시작 성향: ${Object.entries(o.alignment).map(([k, v]) => `${esc(k)} ${v}`).join(", ")}</span>` : ""}
    ${sect ? `<span class="pick-stats block">${sectWord(originSect(key))}: ${esc(sect.name)}</span>` : ""}
    ${o.side ? `<span class="pick-stats block">목표: ${esc(o.goal)}</span><span class="pick-stats block">${o.end_turn}달에 끝나는 외전</span>` : ""}`;
}

const traitName = (t) => `${esc(t.name)}<span class="rarity rarity-${esc(t.rarity)}">${esc(t.rarity)}</span>`;

const RARITY_ORDER = ["일반", "희귀", "전설"];

/** 자질을 등급별 칸으로 묶어 그린다. 칸 안의 순서는 traits.json의 순서를 따른다. */
function byRarity(keys, row) {
  const common = RARITY_ORDER.map((rarity) => {
    const rows = keys.filter((key) => DB.traits[key].rarity === rarity && !DB.traits[key].origin);
    return rows.length ? `<h3 class="shop-group">${rarity}</h3>${rows.map(row).join("")}` : "";
  }).join("");
  const own = byOrigin(keys.filter((key) => DB.traits[key].origin), (key) => DB.traits[key].origin);
  return common + (own.length ? `<h3 class="shop-group">출신 전용</h3>${own.map(row).join("")}` : "");
}

/** 출신 전용 항목은 출신 차례대로 모은다. 같은 출신끼리는 원래 순서를 지킨다. */
function byOrigin(keys, originOf) {
  const all = [...DB.origins.order, ...DB.origins.side_order];
  const rank = (key) => all.indexOf(originOf(key));
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

function filterRow() {
  return `<div class="filter-row">${["전체", "능력", "물건과 무공", "사건 반응", "출신 전용"].map((r) => `<button class="filter-btn${ui.traitFilter === r ? " on" : ""}" data-act="trait-filter" data-key="${r}">${r}</button>`).join("")}</div>`;
}

/** 기틀, 인연, 채비를 갈래로 걸러 보는 줄 */
function groupFilter(tab, groups) {
  const on = ui.shopGroup[tab] && groups.includes(ui.shopGroup[tab]) ? ui.shopGroup[tab] : "전체";
  return { on, row: `<div class="filter-row">${["전체", ...groups].map((g) => `<button class="filter-btn${on === g ? " on" : ""}" data-act="shop-group" data-tab="${tab}" data-key="${esc(g)}">${esc(g)}</button>`).join("")}</div>` };
}

const GIFT_EFFECTS = ["start_item", "start_armor", "start_skill", "start_style_weapon", "start_style_tool", "start_battle_tool", "start_style_skill"];

/** 자질의 갈래. 고르는 화면과 상점의 분류에 쓴다. */
function traitKind(t) {
  if (t.origin) return "출신 전용";
  if (t.reacts) return "사건 반응";
  if (t.effects.some((e) => GIFT_EFFECTS.includes(e.type))) return "물건과 무공";
  return "능력";
}

const visibleTraits = (origin = null) => Object.keys(DB.traits).filter((key) => {
  const t = DB.traits[key];
  if (t.hidden || (origin && t.origin && t.origin !== origin)) return false;
  return ui.traitFilter === "전체" || traitKind(t) === ui.traitFilter;
});

const originOnly = (key, meta) => {
  if (!key) return "";
  const name = esc(DB.origins.origins[key].name);
  return meta && !meta.unlocked_origins.includes(key)
    ? `<span class="pick-stats block warn">${name} 전용. 이 출신을 해금하면 살 수 있습니다.</span>`
    : `<span class="pick-stats block">${name} 전용</span>`;
};

function shopRow(name, desc, act, key, cost, meta, label = "해금", shut = false) {
  return `<div class="pick-row locked"><div class="pick-main"><div class="pick-name">${name}</div>${desc}</div>
    <button class="unlock-btn" data-act="${act}" data-key="${esc(key)}" ${shut || meta.current_karma < cost ? "disabled" : ""}>카르마 ${cost}<br>${label}</button></div>`;
}

const emptyNote = (text) => `<p class="codex-empty">${text}</p>`;

function shopPanels(meta) {
  // 잠긴 출신의 전용 항목도 보여 주되, 그 출신을 해금해야 살 수 있다
  const open = (origin) => !origin || meta.unlocked_origins.includes(origin);
  const pips = (level, max) => `<span class="pips">${Array.from({ length: max }, (_, i) => `<i class="${i < level ? "on" : ""}"></i>`).join("")}</span>`;
  const origins = DB.origins.order.filter((k) => !meta.unlocked_origins.includes(k))
    .map((k) => shopRow(esc(DB.origins.origins[k].name), originDetail(k), "unlock-origin", k, DB.origins.origins[k].cost, meta)).join("");
  // 외전의 출신은 문파와 세가의 것과 그 밖의 것으로 나누어 보인다
  const sideRow = (k) => shopRow(esc(DB.origins.origins[k].name), originDetail(k), "unlock-origin", k, DB.origins.origins[k].cost, meta, "해금", !sideOpen(meta));
  const lockedSides = DB.origins.side_order.filter((k) => !meta.unlocked_origins.includes(k));
  // 외전의 출신은 처음 걷는 길의 성향에 따라 정파, 사파, 마도로 나누어 보인다
  const leanOf = (k) => Object.entries(DB.origins.origins[k].alignment || {}).sort((x, y) => y[1] - x[1])[0]?.[0] || "정도";
  const sideRows = [["정도", "정파"], ["사도", "사파"], ["마도", "마도"]].map(([lean, label]) => {
    const rows = lockedSides.filter((k) => leanOf(k) === lean).map(sideRow).join("");
    return rows ? `<h3 class="shop-group">${label}</h3>${rows}` : "";
  }).join("");
  // 해금한 외전은 본 결말의 수와 함께 보여 준다
  const ownedSides = DB.origins.side_order.filter((k) => meta.unlocked_origins.includes(k)).map((k) => {
    const o = DB.origins.origins[k];
    const endings = Object.keys(DB.endings.side).filter((e) => DB.endings.side[e] === k);
    const seen = endings.filter((e) => meta.endings_seen.includes(e)).length;
    return `<div class="pick-row"><div class="pick-main"><div class="pick-name">${esc(o.name)} <span class="rarity">결말 ${seen}/${endings.length}</span></div><p class="pick-desc">${esc(o.goal)}</p></div></div>`;
  }).join("");
  const sides = `<p class="section-note">외전의 출신은 천마봉으로 가지 않고, 같은 강호의 같은 십 년을 저마다의 목표로 걷습니다. 길은 본편보다 거칩니다.</p>${sideOpen(meta) ? "" : `<p class="section-note">생사경 결말을 한 번이라도 보면 열립니다.</p>`}${sideRows || emptyNote("모든 외전을 해금했습니다.")}${ownedSides ? `<h3 class="shop-group">해금한 외전</h3>${ownedSides}` : ""}`;
  const levels = manorLevels(meta);
  const gate = gateCost(meta);
  const gateRow = meta.manor_gate
    ? `<div class="pick-row"><div class="pick-main"><div class="pick-name">장원의 문패 <span class="rarity">챙겨 둠</span></div><p class="pick-desc">다음 강호행에 장원이 나타난다.</p></div>
      <button class="unlock-btn" data-act="refund-gate">카르마 ${meta.manor_gate}<br>물리기</button></div>`
    : `<div class="pick-row ${manorSize(meta) ? "locked" : ""}"><div class="pick-main"><div class="pick-name">장원의 문패</div><p class="pick-desc">${manorSize(meta) ? "챙기면 다음 강호행 한 번에 장원이 나타난다. 장원이 클수록 값이 오른다." : "채를 하나라도 올려야 문패를 챙길 수 있다."}</p></div>
      <button class="unlock-btn" data-act="buy-gate" ${!manorSize(meta) || meta.current_karma < gate ? "disabled" : ""}>카르마 ${gate}<br>챙기기</button></div>`;
  const wingRow = ([key, w]) => {
    const level = levels[key];
    const cost = w.costs[level];
    const steps = w.levels.map((text, i) => `<span class="pick-stats block${i < level ? "" : " dim"}">${i + 1}단계: ${esc(text)}</span>`).join("");
    const name = `${esc(w.name)} ${pips(level, w.costs.length)}`;
    const body = `<p class="pick-desc">${esc(w.desc)}</p>${steps}`;
    return cost === undefined
      ? `<div class="pick-row"><div class="pick-main"><div class="pick-name">${name}</div>${body}</div></div>`
      : shopRow(name, body, "build-wing", key, cost, meta, "올리기", !manorOpen(meta));
  };
  const manor = `<p class="section-note">${esc(DB.karma.manor.note)}</p>${manorOpen(meta) ? "" : `<p class="section-note">쌓은 카르마가 ${DB.karma.manor.need_total}에 이르면 열립니다. 지금 ${meta.total_karma}입니다.</p>`}${gateRow}<h3 class="shop-group">장원의 채</h3>${Object.entries(DB.karma.manor.wings).map(wingRow).join("")}`;
  const traits = byRarity(visibleTraits().filter((k) => !meta.unlocked_traits.includes(k)),
    (k) => shopRow(traitName(DB.traits[k]), `<p class="pick-desc">${esc(DB.traits[k].desc)}</p>${originOnly(DB.traits[k].origin, meta)}`, "unlock-trait", k, DB.traits[k].cost, meta, "해금", !open(DB.traits[k].origin)));
  const groups = [...new Set(Object.values(DB.karma.upgrades).map((u) => u.group))];
  const upgradeEntries = (g) => {
    const entries = Object.entries(DB.karma.upgrades).filter(([, u]) => u.group === g);
    const sorted = g === "출신 전용" ? byOrigin(entries, ([, u]) => u.origin) : entries;
    // 다 올린 것은 아래로 내린다
    const done = ([key, u]) => upgradeLevel(key, meta) >= u.costs.length;
    return [...sorted.filter((e) => !done(e)), ...sorted.filter(done)];
  };
  const groupHead = (g) => {
    const entries = Object.entries(DB.karma.upgrades).filter(([, u]) => u.group === g);
    const have = entries.reduce((n, [key]) => n + upgradeLevel(key, meta), 0);
    const all = entries.reduce((n, [, u]) => n + u.costs.length, 0);
    return `<h3 class="shop-group">${esc(g)} <span class="group-count">${have}/${all}</span></h3>`;
  };
  const upgradeRow = ([key, u]) => {
    const level = upgradeLevel(key, meta);
    const cost = u.costs[level];
    const name = `${esc(u.name)} ${pips(level, u.costs.length)}`;
    const desc = `<p class="pick-desc">${esc(u.desc)}</p>${originOnly(u.origin, meta)}`;
    if (cost === undefined) return `<div class="pick-row done"><div class="pick-main"><div class="pick-name">${name}</div>${desc}</div><span class="pick-stats">다 올림</span></div>`;
    return shopRow(name, desc, "buy-upgrade", key, cost, meta, "올리기", !open(u.origin));
  };
  const upgradeFilter = groupFilter("upgrade", groups);
  const upgrades = upgradeFilter.row + groups.filter((g) => upgradeFilter.on === "전체" || upgradeFilter.on === g)
    .filter((g) => upgradeEntries(g).length)
    .map((g) => `${groupHead(g)}${upgradeEntries(g).map(upgradeRow).join("")}`).join("");
  const contentRow = ([k, c]) => shopRow(esc(c.name), `<p class="pick-desc">${esc(c.desc)}</p>${originOnly(c.origin, meta)}`, "buy-content", k, c.cost, meta, "해금", !open(c.origin));
  const contentLeft = Object.entries(DB.karma.content).filter(([k]) => !meta.content.includes(k));
  const contentGroups = [...new Set(Object.values(DB.karma.content).map((c) => c.group))];
  const contentFilter = groupFilter("content", contentGroups);
  const contentList = contentGroups.filter((g) => contentFilter.on === "전체" || contentFilter.on === g).map((g) => {
    const entries = contentLeft.filter(([, c]) => c.group === g);
    const sorted = g === "출신 전용" ? byOrigin(entries, ([, c]) => c.origin) : entries;
    return sorted.length ? `<h3 class="shop-group">${esc(g)}</h3>${sorted.map(contentRow).join("")}` : "";
  }).join("");
  const content = contentLeft.length ? contentFilter.row + contentList : "";
  const legacy = legacyShop(meta);
  const provisionGroups = [...new Set(Object.values(DB.karma.provisions).map((p) => p.group))];
  const provisionRow = ([key, p]) => {
    const desc = `<p class="pick-desc">${esc(p.desc)}</p>`;
    if (!meta.provisions.includes(key)) return shopRow(esc(p.name), desc, "buy-provision", key, p.cost, meta, "챙기기");
    return `<div class="pick-row"><div class="pick-main"><div class="pick-name">${esc(p.name)} <span class="rarity">챙겨 둠</span></div>${desc}</div>
      <button class="unlock-btn" data-act="refund-provision" data-key="${esc(key)}">카르마 ${p.cost}<br>물리기</button></div>`;
  };
  const provisionFilter = groupFilter("provision", provisionGroups);
  const provisions = provisionFilter.row + provisionGroups.filter((g) => provisionFilter.on === "전체" || provisionFilter.on === g).map((g) => `<h3 class="shop-group">${esc(g)}</h3>${Object.entries(DB.karma.provisions).filter(([, p]) => p.group === g).map(provisionRow).join("")}`).join("");
  return {
    provision: `<p class="section-note">채비는 다음 강호행 한 번에만 쓰이고, 떠나기 전에는 물릴 수 있습니다.</p>${provisions}`,
    origin: origins || emptyNote("모든 출신을 해금했습니다."),
    side: sides,
    manor,
    trait: filterRow() + (traits || emptyNote("이 갈래의 자질을 모두 해금했습니다.")),
    upgrade: `<p class="section-note">기틀은 장착하지 않아도 모든 강호행에 적용됩니다. 출신 전용 항목은 그 출신을 해금하면 살 수 있습니다.</p>${upgrades}`,
    content: `<p class="section-note">인연은 본편의 강호행에서 찾아옵니다. 출신 전용 인연은 그 출신으로 걷는 강호행에서만 찾아오고, 외전 출신의 인연은 그 외전에서 찾아옵니다. 그 출신을 해금하면 살 수 있습니다.</p>${content || emptyNote("모든 인연을 해금했습니다.")}`,
    legacy,
    reward: rewardPanel(meta),
  };
}

/** 상점의 유산 칸: 여는 값, 강화 단계, 보관한 유산 */
function legacyShop(meta) {
  const { cost, upgrades } = DB.karma.legacy;
  const note = `<p class="section-note">천마를 쓰러뜨리거나 외전을 끝맺은 강호행을 마칠 때 무공이나 병장기, 귀한 물건(명품 이상의 도구, 영약, 서책) 하나를 남깁니다. 다음 강호행의 첫 해 안에 한꺼번에 이어받고, 이어받아도 사라지지 않습니다.</p>`;
  if (!meta.legacy_open) {
    return note + (legacyAvailable(meta) ? shopRow("전설의 유산", `<p class="pick-desc">유산을 남기고 이어받을 수 있게 됩니다.</p>`, "open-legacy", "", cost, meta) : emptyNote("천마를 한 번 쓰러뜨리면 살 수 있습니다."));
  }
  const level = meta.legacy_level || 0;
  const steps = upgrades.map((u, i) => {
    if (i < level) return `<div class="pick-row"><div class="pick-main"><div class="pick-name">${i + 1}단계 ${esc(u.name)} <span class="rarity">이룸</span></div><p class="pick-desc">${esc(u.desc)}</p></div></div>`;
    if (i === level) return shopRow(`${i + 1}단계 ${esc(u.name)}`, `<p class="pick-desc">${esc(u.desc)}</p>`, "upgrade-legacy", "", u.cost, meta);
    return `<div class="pick-row"><div class="pick-main"><div class="pick-name">${i + 1}단계 ${esc(u.name)} <span class="rarity">아직 닫힘</span></div><p class="pick-desc">${esc(u.desc)}</p></div></div>`;
  }).join("");
  const stored = meta.legacies.map((l, i) => `<div class="pick-row"><div class="pick-main"><div class="pick-name">${esc(l.label)}</div><p class="pick-desc">${esc(l.from)}, ${esc(l.origin)}</p></div>
    <button class="unlock-btn" data-act="drop-legacy" data-key="${i}">지운다</button></div>`).join("");
  const powers = legacyPowers(meta);
  return `${note}<h3 class="shop-group">강화</h3>${steps}<h3 class="shop-group">보관한 유산 (${meta.legacies.length}/${powers.shelf})</h3>${stored || emptyNote("아직 남겨 둔 유산이 없습니다.")}`;
}

/** 누적 카르마 보상과 카르마를 얻는 길을 한눈에 보여 준다. */
function rewardPanel(meta) {
  const next = nextReward(meta);
  const last = DB.karma.rewards[DB.karma.rewards.length - 1].at;
  const rows = DB.karma.rewards.map((r) => {
    const done = meta.total_karma >= r.at;
    return `<div class="reward-row${done ? " done" : ""}"><span class="reward-at">${r.at}</span><span class="reward-main"><b>${done ? "✓ " : ""}${esc(r.name)}</b><span class="pick-desc block">${esc(r.desc)}</span></span></div>`;
  }).join("");
  return `<p class="section-note">누적 카르마가 쌓이면 저절로 받습니다.</p>
    <div class="reward-progress"><div class="reward-track"><span style="width:${percent(Math.min(meta.total_karma, last), last)}%"></span></div>
      <p>누적 카르마 <b>${meta.total_karma}</b>${next ? `, 다음 ${esc(next.name)}까지 ${next.at - meta.total_karma}` : ", 보상은 모두 받았습니다. 카르마는 계속 쌓이고 상점에서 쓸 수 있습니다"}</p></div>
    ${rows}`;
}

function affordableCount(meta) {
  const k = meta.current_karma;
  const origins = [...DB.origins.order, ...(sideOpen(meta) ? DB.origins.side_order : [])].filter((o) => !meta.unlocked_origins.includes(o) && DB.origins.origins[o].cost <= k).length;
  const ready = (origin) => !origin || meta.unlocked_origins.includes(origin);
  const traits = Object.keys(DB.traits).filter((t) => !DB.traits[t].hidden && !meta.unlocked_traits.includes(t) && DB.traits[t].cost <= k && ready(DB.traits[t].origin)).length;
  const ups = Object.entries(DB.karma.upgrades).filter(([key, u]) => u.costs[upgradeLevel(key, meta)] <= k && ready(u.origin)).length;
  const content = Object.entries(DB.karma.content).filter(([key, c]) => !meta.content.includes(key) && c.cost <= k && ready(c.origin)).length;
  return origins + traits + ups + content;
}

function renderShop() {
  document.body.className = "home setup-screen";
  setBackdrop(backdrop("산정_일출"));
  setMood("calm");
  const meta = loadMeta();
  const tabs = [["origin", "출신"], ["side", "외전"], ["trait", "자질"], ["upgrade", "기틀"], ["content", "인연"], ["provision", "채비"], ["manor", "장원"], ["legacy", "유산"], ["reward", "누적"]];
  app().innerHTML = `<div class="setup-head">
      <button class="back-btn" data-act="shop-back" aria-label="뒤로">←</button>
      <h1>카르마 상점</h1>
      <span class="setup-karma">카르마 ${meta.current_karma}</span>
    </div>
    <div class="setup-tabs">${tabs.map(([key, label]) => `<button class="tab-btn${ui.shopTab === key ? " active" : ""}" data-act="shop-tab" data-tab="${key}">${label}</button>`).join("")}</div>
    <div class="home-wrap">${shopPanels(meta)[ui.shopTab]}</div>`;
}

function chosenLegacy(meta) { return [...ui.legacy].map((i) => meta.legacies[i]).filter(Boolean); }

function contentSetup(meta) {
  const rows = meta.content.filter((key) => !DB.karma.content[key].origin || DB.karma.content[key].origin === ui.origin)
    .sort((a, b) => Number(!!DB.karma.content[a].origin) - Number(!!DB.karma.content[b].origin)).map((key) => `<div class="pick-row"><div class="pick-main"><div class="pick-name">${esc(DB.karma.content[key].name)}</div><p class="pick-desc">${esc(DB.karma.content[key].desc)}</p></div>
    <label class="content-toggle"><input type="checkbox" class="toggle" data-content="${esc(key)}" ${meta.content_off.includes(key) ? "" : "checked"}> 등장</label></div>`).join("");
  return rows ? `<p class="section-note">이번 강호행에 만날 인연을 고릅니다. 켜 둔 인연은 조금 더 자주 찾아옵니다.</p>${rows}` : emptyNote("아직 해금한 인연이 없습니다. 카르마 상점에서 살 수 있습니다.");
}

/** 산 기틀 중 이번 강호행에 쓸 단계를 고른다. */
function upgradeSetup(meta) {
  const rows = Object.entries(DB.karma.upgrades)
    .filter(([key, u]) => upgradeLevel(key, meta) > 0 && (!u.origin || u.origin === ui.origin))
    .map(([key, u]) => {
      const level = upgradeLevel(key, meta);
      const use = upgradeUse(key, meta);
      return `<div class="pick-row"><div class="pick-main"><div class="pick-name">${esc(u.name)}</div><p class="pick-desc">${esc(u.desc)}</p></div>
        <div class="step-box"><button class="mini-btn" data-act="upgrade-use" data-key="${esc(key)}" data-level="${use - 1}" ${use <= 0 ? "disabled" : ""} aria-label="내리기">−</button><span class="step-num">${use}/${level}</span><button class="mini-btn" data-act="upgrade-use" data-key="${esc(key)}" data-level="${use + 1}" ${use >= level ? "disabled" : ""} aria-label="올리기">+</button></div></div>`;
    }).join("");
  return rows ? `<p class="section-note">이번에 쓸 단계만 남길 수 있습니다. 내려도 산 단계는 그대로이고 언제든 되돌릴 수 있습니다.</p>${rows}` : emptyNote("아직 올린 기틀이 없습니다. 카르마 상점에서 살 수 있습니다.");
}

function keepSetup() { return storage.get("wuxia-keep-setup") !== "off"; }

/** 지난번에 고른 출신과 자질. 이어 쓰기를 끄면 처음 상태로 돌아간다 */
function loadSetup() {
  try {
    const saved = keepSetup() ? JSON.parse(storage.get("wuxia-setup") || "{}") : {};
    return { origin: saved.origin || "무림초출", traits: Array.isArray(saved.traits) ? saved.traits : [], legacy: Array.isArray(saved.legacy) ? saved.legacy : [], difficulty: saved.difficulty || DEFAULT_DIFFICULTY };
  } catch {
    return { origin: "무림초출", traits: [], legacy: [], difficulty: DEFAULT_DIFFICULTY };
  }
}

function saveSetup() {
  if (!keepSetup()) return;
  // 유산은 보관함의 자리가 바뀌어도 이어지도록 무엇인지로 적어 둔다
  const legacies = loadMeta().legacies;
  const legacy = [...ui.legacy].map((i) => legacies[i]).filter(Boolean).map((l) => ({ kind: l.kind, key: l.key }));
  storage.set("wuxia-setup", JSON.stringify({ origin: ui.origin, traits: [...ui.traits], legacy, difficulty: ui.difficulty }));
}

/** 이어 쓰기로 적어 둔 유산을 지금 보관함의 자리로 되살린다 */
function restoreLegacy() {
  const legacies = loadMeta().legacies;
  const take = legacyPowers().take;
  const picks = loadSetup().legacy.map((s) => legacies.findIndex((l) => sameLegacy(l, s))).filter((i) => i >= 0);
  return new Set([...new Set(picks)].slice(0, take));
}

/** 이어 쓰기를 끈 채 새로 고르면 출신은 무림초출, 자질과 이름은 비우고, 기틀은 산 단계를 모두 쓰고 인연은 모두 켠다 */
function resetSetup() {
  ui.origin = "무림초출";
  ui.traits = new Set();
  ui.legacy = new Set();
  ui.person = { gender: "남", surname: "", given: "" };
  storage.set("wuxia-person", JSON.stringify(ui.person));
  storage.set("wuxia-setup", "{}");
  resetSetupChoices();
}

/** 지난번에 쓴 성별과 이름 */
function loadPerson() {
  if (storage.get("wuxia-keep-setup") === "off") return { gender: "남", surname: "", given: "" };
  try {
    return { gender: "남", surname: "", given: "", ...JSON.parse(storage.get("wuxia-person") || "{}") };
  } catch {
    return { gender: "남", surname: "", given: "" };
  }
}

/** 성별과 이름을 정하는 칸. 가문 출신은 성씨가 고정이다 */
function personSetup() {
  const fixed = DB.origins.origins[ui.origin]?.surname;
  const onlyGender = DB.origins.origins[ui.origin]?.gender;
  const radio = (value) => `<label class="person-gender"><input type="radio" name="person-gender" value="${value}" ${(onlyGender || ui.person.gender) === value ? "checked" : ""} ${onlyGender && onlyGender !== value ? "disabled" : ""}> ${value === "남" ? "남성" : "여성"}</label>`;
  return `<div class="person-setup">
      <div class="person-row">${radio("남")}${radio("여")}</div>
      ${onlyGender ? `<p class="section-note">이 출신은 ${onlyGender === "남" ? "남성" : "여성"}으로만 시작합니다.</p>` : ""}
      <div class="person-row person-names">
        <label>성씨<input id="person-surname" maxlength="2" autocomplete="off" value="${esc(fixed || ui.person.surname)}" ${fixed ? "disabled" : ""} placeholder="비우면 저절로"></label>
        <label>이름<input id="person-given" maxlength="3" autocomplete="off" value="${esc(ui.person.given)}" placeholder="비우면 저절로"></label>
      </div>
      ${fixed ? `<p class="section-note">가문의 성씨는 바꿀 수 없습니다.</p>` : ""}
      <label class="person-keep"><input type="checkbox" id="keep-setup" class="toggle" ${keepSetup() ? "checked" : ""}> 지난 설정 이어 쓰기</label>
    </div>`;
}

function legacySetup(meta) {
  if (!meta.legacy_open) return emptyNote("전설의 유산은 카르마 상점에서 열 수 있습니다.");
  const powers = legacyPowers(meta);
  const full = ui.legacy.size >= powers.take;
  const rows = meta.legacies.map((l, i) => {
    const on = ui.legacy.has(i);
    return `<div class="pick-row"><label class="pick-label"><input type="checkbox" name="legacy" value="${i}" ${on ? "checked" : ""} ${!on && full ? "disabled" : ""}>
    <span class="pick-main"><span class="pick-name">${esc(l.label)}</span><span class="pick-desc block">${esc(l.from)}, ${esc(l.origin)}</span></span></label></div>`;
  }).join("");
  const worn = [powers.keepGrade ? "" : "무공은 한 품계 낮아지고", powers.keepGear ? "" : "병장기는 낮은 단계로 돌아옵니다."].filter(Boolean).join(" ");
  return `<p class="section-note">${powers.take}개까지 고를 수 있습니다. 첫 해 안에 그 자취를 찾아 한꺼번에 이어받습니다.</p>
    ${rows || emptyNote("아직 남겨 둔 유산이 없습니다.")}`;
}

/** 어느 강호로 나설지. 앞의 강호에서 천마를 꺾어야 다음 강호가 열린다 */
function difficultySetup(meta) {
  if (!DB.difficulty.levels[ui.difficulty] || !difficultyOpen(ui.difficulty, meta)) ui.difficulty = DEFAULT_DIFFICULTY;
  const level = DB.difficulty.levels[ui.difficulty];
  const buttons = DB.difficulty.order.map((key) => {
    const open = difficultyOpen(key, meta);
    const cleared = (meta.difficulty_cleared || []).includes(key);
    return `<button class="world-btn${ui.difficulty === key ? " active" : ""}" data-act="world" data-key="${esc(key)}" ${open ? "" : "disabled"}>${esc(DB.difficulty.levels[key].name)}${cleared ? "<small>천마 격파</small>" : open ? "" : "<small>잠김</small>"}</button>`;
  }).join("");
  const next = DB.difficulty.order[DB.difficulty.order.indexOf(ui.difficulty) + 1];
  const lock = next && !difficultyOpen(next, meta) ? `<p class="world-lock">${esc(DB.difficulty.levels[next].name)}: ${esc(DB.difficulty.levels[next].lock)}</p>` : "";
  return `<div class="world-setup"><div class="world-row">${buttons}</div>
    <p class="world-desc">${esc(level.desc)}</p>${worldTerms(level)}${lock}</div>`;
}

/** 그 강호가 얼마나 가혹한지와 카르마만 짧게 */
function worldTerms(level) {
  if (level.karma <= 1) return "";
  return `<p class="world-terms">${esc(level.harsh || "더 가혹한 강호")}, 카르마 ${level.karma}배.</p>`;
}

function renderSetup() {
  document.body.className = "home setup-screen";
  setBackdrop(backdrop("산정_일출"));
  setMood("calm");
  const meta = loadMeta();
  const slots = traitSlots(meta.total_karma) + extraSlots(meta);
  const next = nextSlotThreshold(meta.total_karma);
  const hasSave = loadCheckpoint() !== null;
  ui.traits = new Set([...ui.traits].filter((t) => meta.unlocked_traits.includes(t) && (!DB.traits[t].origin || DB.traits[t].origin === ui.origin)).slice(0, slots));
  if (!meta.unlocked_origins.includes(ui.origin)) ui.origin = "무림초출";

  const origins = DB.origins.order.filter((key) => meta.unlocked_origins.includes(key)).map((key) => `<div class="pick-row"><label class="pick-label"><input type="radio" name="origin" value="${esc(key)}" ${ui.origin === key ? "checked" : ""}>
      ${originFace(key)}<span class="pick-main"><span class="pick-name">${esc(DB.origins.origins[key].name)}${meta.origin_wins.includes(key) ? ` <span class="rarity">천마 격파</span>` : ""}</span>${originDetail(key)}</span></label></div>`).join("")
    + (DB.origins.side_order.some((key) => meta.unlocked_origins.includes(key)) ? `<h3 class="shop-group">외전</h3>${DB.origins.side_order.filter((key) => meta.unlocked_origins.includes(key)).map((key) => `<div class="pick-row"><label class="pick-label"><input type="radio" name="origin" value="${esc(key)}" ${ui.origin === key ? "checked" : ""}>
      ${originFace(key)}<span class="pick-main"><span class="pick-name">${esc(DB.origins.origins[key].name)}${meta.side_done.includes(key) ? ` <span class="rarity">끝맺음</span>` : ""}</span>${originDetail(key)}</span></label></div>`).join("")}` : "");

  const ownedTraits = byRarity(visibleTraits(ui.origin).filter((key) => meta.unlocked_traits.includes(key)),
    (key) => `<div class="pick-row"><label class="pick-label"><input type="checkbox" name="trait" value="${esc(key)}" ${ui.traits.has(key) ? "checked" : ""} ${!ui.traits.has(key) && ui.traits.size >= slots ? "disabled" : ""}>
        <span class="pick-main"><span class="pick-name">${traitName(DB.traits[key])}</span><span class="pick-desc block">${esc(DB.traits[key].desc)}</span></span></label></div>`);
  const traits = ownedTraits || emptyNote("이 갈래에 해금한 자질이 없습니다. 카르마 상점에서 살 수 있습니다.");

  const originName = DB.origins.origins[ui.origin].name;
  app().innerHTML = `<div class="setup-head">
      <button class="back-btn" data-act="title" aria-label="뒤로">←</button>
      <h1>어떤 무인으로 시작할까</h1>
      <button class="shop-link" data-act="shop">카르마 ${meta.current_karma}, 상점</button>
    </div>
    ${personSetup()}
    ${difficultySetup(meta)}
    <div class="setup-tabs">
      <button class="tab-btn${ui.setupTab === "origin" ? " active" : ""}" data-act="setup-tab" data-tab="origin">출신</button>
      <button class="tab-btn${ui.setupTab === "trait" ? " active" : ""}" data-act="setup-tab" data-tab="trait">자질 ${ui.traits.size}/${slots}</button>
      <button class="tab-btn${ui.setupTab === "upgrade" ? " active" : ""}" data-act="setup-tab" data-tab="upgrade">기틀</button>
      <button class="tab-btn${ui.setupTab === "content" ? " active" : ""}" data-act="setup-tab" data-tab="content">인연</button>
      <button class="tab-btn${ui.setupTab === "legacy" ? " active" : ""}" data-act="setup-tab" data-tab="legacy">유산</button>
    </div>
    <div class="home-wrap">
      ${ui.setupTab === "upgrade" ? upgradeSetup(meta) : ui.setupTab === "content" ? contentSetup(meta) : ui.setupTab === "legacy" ? legacySetup(meta) : ui.setupTab === "origin" ? origins : `<p class="section-note">${next ? `자질을 ${slots}개 장착할 수 있습니다. 누적 카르마 ${next}에 하나 더 열립니다.` : "자질 칸이 모두 열렸습니다."}</p>${filterRow()}${traits}`}
    </div>
    <div class="setup-bar"><div class="setup-summary">${ui.difficulty !== DEFAULT_DIFFICULTY ? `${esc(DB.difficulty.levels[ui.difficulty].name)}, ` : ""}${esc(originName)}${ui.traits.size ? `, 자질 ${ui.traits.size}개` : ""}${chosenLegacy(meta).length ? `, 유산 ${chosenLegacy(meta).length}개` : ""}${meta.provisions.length ? `, 채비 ${meta.provisions.length}개` : ""}${meta.manor_gate ? ", 장원의 문패" : ""}</div>
      <button class="start-btn" data-act="${hasSave ? "confirm-start" : "start"}">강호로 나선다</button></div>
    ${modalShell("confirm-start-modal", "새 강호행을 시작할까요?", `
      <p class="modal-text">저장된 진행이 사라집니다. 카르마와 강호록은 남습니다.</p>
      <button class="danger-btn" data-act="start">새로 시작</button>`)}`;
}

// ---------- 게임 화면 ----------

function sidebar() {
  const bag = Object.values(game.player.inventory).reduce((a, b) => a + b, 0);
  return `<div class="sidebar">
    <button data-act="open-status" data-tab="stats"><span class="sb-label">신상</span></button>
    <button data-act="open-status" data-tab="skills"><span class="sb-label">무공</span></button>
    <button data-act="open-status" data-tab="bag"><span class="sb-label">행낭${bag ? ` ${bag}` : ""}</span></button>
    <button data-act="open" data-modal="codex-modal"><span class="sb-label">강호록</span></button>
    <button data-act="open" data-modal="settings-modal"><span class="sb-label">설정</span></button>
  </div>`;
}

function chronicleList(p) {
  return p.chronicle.map((c) => `<div class="chronicle-row"><span class="chronicle-date">${getYear(c.turn)}년차 ${getMonth(c.turn)}월</span><span>${esc(c.text)}</span></div>`).join("");
}

function companionList(p) {
  const rows = activeCompanions(p);
  return rows.length ? `<div class="modal-section"><h3>결전에 달려올 사람</h3>${rows.map((c) => `<div class="skill-row companion-row">${avatar(companionArt(c.key), "row-portrait", c.name)}<span>${esc(c.name)}<span class="skill-meta block">${esc(c.help_text)}</span></span></div>`).join("")}</div>` : "";
}

/** 든 병장기를 내려놓는 단추 */
function unequipButton(p, slot) {
  if (!p[slot] || game.battle || !p.alive) return "";
  return `<button class="mini-btn" data-act="unequip-gear" data-key="${slot}">내려놓기</button>`;
}

function gimmickLine(p, slot) {
  const g = DB.market[p[slot]]?.gimmick;
  if (!g) return "";
  const on = gearGimmick(p, slot);
  return `<p class="skill-meta">영기 ${esc(g.name)}${on ? "" : " (주무공과 맞지 않아 잠들어 있다)"}: ${esc(g.text)}</p>`;
}

/** 챙겨 둔 병장기. 싸우지 않을 때 바꿔 든다 */
function spareGear(p) {
  if (!p.gear.length) return "";
  return `<div class="modal-section"><h3>챙겨 둔 병장기</h3>${p.gear.filter((k) => DB.market[k]).map((key) => `<div class="skill-row"><div class="skill-head">
    <span>${esc(DB.market[key].name)} <span class="skill-meta">${esc(itemGrade(key))}</span><br><span class="skill-meta">${esc(DB.market[key].desc)}${DB.market[key].gimmick ? ` 영기 ${esc(DB.market[key].gimmick.name)}: ${esc(DB.market[key].gimmick.text)}` : ""}</span></span>
    ${!game.battle && p.alive ? `<button class="mini-btn" data-act="equip-gear" data-key="${esc(key)}">들기</button>` : ""}</div></div>`).join("")}</div>`;
}

function statusModal() {
  const p = game.player;
  const row = (label, value) => `<div class="stat-row"><span>${esc(label)}</span><span>${esc(value)}</span></div>`;
  const cap = p.statCap();
  const statRow = (name, key, note) => {
    const value = p[key];
    const pent = p.pent[key] ? `<small class="pent">+${p.pent[key]}</small>` : "";
    return `<div class="stat-line${value >= cap ? " capped" : ""}"><span class="stat-name">${name}<small>${note}</small></span>
    <span class="stat-track"><span style="width:${Math.min(value / 10, 100)}%"></span><i style="left:${Math.min(cap / 10, 100)}%"></i></span><span class="stat-value">${value}${pent}</span></div>`;
  };
  const sect = DB.sects[p.sect];
  const progress = realmProgress(p);
  const weapon = itemName(p.weapon);
  const armor = itemName(p.armor);
  const main = p.bestSkill();
  const inventory = Object.entries(p.inventory).filter(([k]) => DB.market[k]);
  const traits = p.traits.map((k) => DB.traits[k]).filter((t) => t && !t.hidden);

  const skills = p.skills.map((s) => {
    const inUse = { 공격무공: main, 심공: p.bestOfType("심공"), 경공: p.bestOfType("경공") }[s.type];
    const isMain = inUse?.key === s.key;
    const names = { 공격무공: "주무공", 심공: "쓰는 심법", 경공: "쓰는 경공" };
    const button = !game.battle
      ? `<button class="mini-btn${isMain ? " on" : ""}" data-act="main-skill" data-key="${esc(s.key)}" ${isMain ? "disabled" : ""}>${isMain ? names[s.type] : `${names[s.type]}으로`}</button>` : "";
    const moved = !game.battle && p.alive ? s.masteryFor(inUse) : 0;
    const pulled = !game.battle && p.alive && inUse ? inUse.masteryFor(s) : 0;
    const transfer = (moved ? `<button class="mini-btn transfer-btn" data-act="transfer-mastery" data-key="${esc(s.key)}">${names[s.type]}에 성취 +${moved} 옮기기</button>` : "")
      + (pulled ? `<button class="mini-btn transfer-btn" data-act="transfer-mastery" data-pull="1" data-key="${esc(s.key)}">${esc(inUse.name)}의 성취 +${pulled} 받아 오기</button>` : "");
    const secret = s.secretName
      ? `<div class="skill-meta">비기 ${esc(s.secretName)}: ${s.secretUnlocked ? "터득함" : `${esc(s.secretUnlockGrade)} 품계, 성취 ${s.secretUnlockMastery}에 터득`}</div>` : "";
    return `<div class="skill-row"><div class="skill-head"><span>${esc(s.name)} <span class="skill-meta">${esc(s.type === "심공" ? "심법" : s.type)}, ${esc(s.grade)}</span></span>${button}</div>
      <div class="mastery"><span class="stat-track"><span style="width:${s.mastery}%"></span></span><span class="skill-meta">성취 ${s.mastery}${s.mastery >= 100 ? (s.canEvolve() ? ", 다음 성취에 승급" : ", 더 오르지 않음") : ""}</span></div>
      ${secret}${s.type === "경공" && DB.realms.movement_tiers[s.grade] ? `<div class="skill-meta">경공의 경지 ${esc(DB.realms.movement_tiers[s.grade][0])}: ${esc(DB.realms.movement_tiers[s.grade][1])}</div>` : ""}${s.gimmick ? `<div class="skill-meta">묘리 ${esc(s.gimmick.name)}${s.activeGimmick() ? "" : " (상승 품계에 깨침)"}: ${esc(s.gimmick.text)}</div>` : ""}<div class="skill-meta">${esc(s.desc)}</div>${transfer}</div>`;
  }).join("") || `<p class="codex-empty">아직 익힌 무공이 없습니다.</p>`;

  const bag = inventory.map(([key, count]) => `<div class="skill-row"><div class="skill-head">
    <span>${esc(DB.market[key].name)} ${count}개 <span class="skill-meta">${esc(itemGrade(key))}</span><br><span class="skill-meta">${esc(DB.market[key].desc)}</span></span>
    ${!game.battle && p.alive && !DB.market[key].battle_only ? `<button class="mini-btn" data-act="use-item" data-key="${esc(key)}">사용</button>` : ""}</div></div>`).join("")
    || `<p class="codex-empty">아직 지닌 상비약과 도구가 없습니다. 장터에서 살 수 있습니다.</p>`;

  const vet = veteranBonus(p);
  const panels = {
    stats: `${playerPortrait(p) ? `<div class="status-hero">${avatar(playerPortrait(p), "status-portrait", fullName(p.person))}<div><b>${esc(fullName(p.person))}</b><span class="skill-meta block">${esc(p.realm)}, ${esc(byname(p))}</span><span class="skill-meta block">${esc(p.origin)}</span></div></div>` : ""}<div class="modal-section">
        ${statRow("외공", "external", "체력, 위력")}${statRow("내공", "internal", "내력, 체력, 비기 위력")}
        ${statRow("무리", "martial", "위력, 명중, 성취")}${statRow("심경", "mind", "회심의 일격, 받는 피해, 수련, 돌파")}
        ${cap < 999 ? `<p class="stat-cap-note">${esc(p.realm)}의 기량은 ${cap}에서 막힙니다.${p.cappedStats().length ? ` 막힌 기량 하나마다 나머지가 ${halpun(p.cappedStats().length * DB.realms.cap_boost.per_capped)} 더 빨리 오릅니다.` : ""}${Object.values(p.pent).some(Boolean) ? " 막힌 동안 쌓인 몫은 경지가 오르면 풀립니다." : ""}</p>` : ""}
      </div>
      <div class="modal-section">
        ${row("출신", `${p.origin}${DB.origins.origins[p.originKey]?.bonus_text ? ` (${DB.origins.origins[p.originKey].bonus_text.replace(/\.$/, "")})` : ""}`)}${row(sect ? sectWord(p.sect) : "소속", sect ? sect.name : "없음")}
        ${row("명성", `${p.fame} (${fameRank(p)})`)}
        ${p.injury ? row("내상", `${p.injury}단계, 주는 피해가 ${halpun(p.injury * INJURY_PENALTY)} 줄었다. 요양하면 낫는다`) : ""}
        ${row("실전 경험", `${p.battles} (쓰러뜨린 적 ${p.kills})`)}
        ${vet.step ? row(vet.name, `주는 피해가 ${halpun(vet.damage)} 늘고 받는 피해가 ${halpun(vet.reduce)} 준다${vet.next ? `. 실전 ${vet.next}에 더 깊어진다` : ""}`) : row("실전의 손", `실전 ${vet.next}부터 노련해진다`)}
        ${row("선천진기", `${p.revives}번`)}
      </div>
      ${progress ? `<div class="modal-section"><h3>다음 경지: ${esc(progress.next)}</h3>
        ${row("평균 기량", `${progress.avg} / ${progress.avgRequired}`)}
        ${row("최저 기량", `${progress.min} / ${progress.minRequired}`)}
        ${row("실전 경험", `${progress.battles} / ${progress.battlesRequired}`)}</div>` : ""}
      <div class="modal-section"><h3>성향과 별호: ${esc(byname(p))}</h3>
        ${ALIGNMENTS.map((name) => `<div class="align-row"><span>${name}</span><div class="align-track"><div class="a-${name}" style="width:${Math.min(p.alignment[name] / 10, 100)}%"></div></div><span>${p.alignment[name]}</span></div>`).join("")}
        <p class="skill-meta">${esc(benefitText(p.alignment))}</p>
        ${pathPerks(p).map((k) => `<div class="skill-row">${esc(k.path)}, ${esc(k.name)}<div class="skill-meta">${esc(k.desc)}</div></div>`).join("")}
      </div>
      ${companionList(p)}${realmPerks(p.realm, main?.category).length ? `<div class="modal-section"><h3>경지의 특전</h3>${realmPerks(p.realm, main?.category).map((k) => `<div class="skill-row">${esc(k.realm)}, ${esc(k.name)}<div class="skill-meta">${esc(k.desc)}</div>${k.grown.map((g) => `<div class="skill-meta">${esc(g.realm)}에 올라: ${esc(g.desc)}</div>`).join("")}</div>`).join("")}</div>` : ""}
      ${traits.length ? `<div class="modal-section"><h3>자질</h3>${traits.map((t) => `<div class="skill-row">${esc(t.name)}<div class="skill-meta">${esc(t.desc)}</div></div>`).join("")}</div>` : ""}`,
    skills: skills + idleArtsNote(p),
    history: chronicleList(p) || `<p class="codex-empty">아직 남길 만한 일이 없습니다.</p>`,
    bag: `<div class="modal-section">
        ${row("은자", p.silver)}
        ${row("병기", weapon ? `${weapon}, ${itemGrade(p.weapon)} (위력 +${equipmentBonus(p, "weapon")})` : "없음")}
        ${gimmickLine(p, "weapon")}${unequipButton(p, "weapon")}
        ${row("호신구", armor ? `${armor}, ${itemGrade(p.armor)} (받는 피해 -${equipmentBonus(p, "armor")})` : "없음")}
        ${gimmickLine(p, "armor")}${unequipButton(p, "armor")}
      </div>${spareGear(p)}<div class="modal-section"><h3>상비약과 도구</h3>${bag}</div>`,
  };
  const tabs = [["stats", "기량"], ["skills", "무공"], ["bag", "행낭"], ["history", "기록"]];
  return modalShell("status-modal", "신상", `
    <div class="tabs">${tabs.map(([key, label]) => `<button class="tab-btn${ui.statusTab === key ? " active" : ""}" data-act="status-tab" data-tab="${key}">${label}</button>`).join("")}</div>
    <div class="tab-panel active">${panels[ui.statusTab]}</div>`);
}

function gameModals() {
  return `${statusModal()}${codexModal()}${settingsModal()}${helpModal()}
  ${modalShell("reset-modal", "이번 강호행을 포기할까요?", `
    <p class="modal-text">이번 강호행의 진행이 사라지고 첫 화면으로 돌아갑니다. 카르마와 강호록은 남습니다.</p>
    <button class="danger-btn" data-act="restart">포기하고 첫 화면으로</button>`)}
  ${shell ? modalShell("leave-modal", "강호를 잠시 떠날까요?", `
    <p class="modal-text">다시 열면 이번 달의 처음부터 이어집니다.</p>
    <button class="danger-btn" data-act="leave">떠난다</button>`) : ""}`;
}

/** 쓰러지는 순간 화면 가운데에 뜨는 선택 */
function standBox(p, b) {
  const talk = DB.flavor.last_stand;
  const side = p.dominantAlignment();
  const line = talk.origin[p.originKey] || (side && talk.side[side]) || talk.기본;
  return `<div class="stand-overlay" role="dialog" aria-modal="true"><div class="stand-box">
      <h2>${esc(b.enemy.name)} 앞에서 쓰러진다</h2>
      <p>${esc(line)}</p>
      <p class="stand-note">선천진기를 일으키면 체력과 내력이 최대의 절반까지 차오르고, 이 싸움이 끝날 때까지 위력이 오르고 받는 피해가 줄어듭니다. 남은 선천진기 ${p.revives}번.</p>
      <button class="next-btn" data-act="stand" data-gather="1">선천진기를 일으킨다</button>
      <button class="danger-btn" data-act="stand" data-gather="">여기서 눈을 감는다</button>
    </div></div>`;
}

/** 이름 있는 적과 칼을 섞기 전에 마주 서는 자리 */
function renderBattlePrelude() {
  const b = game.battle;
  const { called, intro, affix } = b.prelude;
  const lines = [b.enemy.desc, intro, ...(affix || [])].filter(Boolean);
  const foe = enemyArt(b.enemy);
  return `<div class="stage" tabindex="0"><div class="stage-inner">${sceneBand(ui.scene, foe, "scene-foe")}<div class="event-sheet">
      <h1 class="event-title">${esc(called)}</h1>
      <div class="event-body">${lines.map((l) => `<p class="event-text">${esc(l)}</p>`).join("")}
        <p class="section-note">${esc(b.enemy.realm)}${b.spar ? ", 비무" : ""}</p>
        <button class="choice-btn" data-act="battle" data-action="기본공격" data-begin="1">맞선다</button>
        ${b.isFinal || b.noFlee ? "" : `<button class="choice-btn" data-act="battle" data-action="도주">물러선다<small> 실패하면 공격받음</small></button>`}
      </div></div></div></div>`;
}

function renderBattle() {
  document.body.className = "in-battle";
  setMood("battle");
  const { player: p, battle: b, gauntlet } = game;
  if (!ui.scene) ui.scene = turnScene("탐색", getChapter(p.turn));
  setBackdrop(ui.scene);
  if (b.prelude) {
    app().innerHTML = `${topbar()}${renderBattlePrelude()}${sidebar()}${gameModals()}`;
    return;
  }
  const skill = p.bestSkill();
  const mindset = p.bestOfType("심공");
  const movement = p.bestOfType("경공");
  const warning = b.nextSpecialWarning();
  const secretReady = skill?.secretUnlocked && p.qi >= skill.secretQiCost && !b.sealed;
  const state = [`제 ${b.roundNum + 1} 합`];
  if (gauntlet) state.push(`${gauntlet.name} ${gauntlet.round}/${gauntlet.total}전`);
  const tags = [];
  if (b.poison) tags.push(["bad", `중독 ${b.poison.rounds}`]);
  if (b.sealed) tags.push(["bad", "혈도 봉쇄"]);
  if (p.injury) tags.push(["bad", `내상 ${p.injury}`]);
  if (b.atkBuff) tags.push(["good", `위력 +${halpun(b.atkBuff.percent)}`]);
  if (b.counterPct) tags.push(["good", `반격 +${halpun(b.counterPct)}`]);
  if (b.enemyPoison) tags.push(["good", "적 중독"]);
  for (const c of b.companions) tags.push(["good", c.name]);
  const lowHp = p.hp < p.maxHp() * 0.3;

  const secretNote = !skill ? "무공 없음"
    : skill.secretUnlocked ? `내력 ${skill.secretQiCost}`
      : `${skill.secretUnlockGrade}, 성취 ${skill.secretUnlockMastery} 터득`;
  const items = Object.entries(p.inventory).filter(([k]) => DB.market[k]);
  const attackNote = !skill ? "내력 소모 없음"
    : b.sealed ? "혈도가 막혀 맨손 공격"
      : p.qi < b.artCost(skill) ? "내력이 모자라 맨손 공격" : `내력 ${b.artCost(skill)}`;

  const actName = b.isFinal ? `천마와의 결전, 제${["일", "이", "삼"][b.enemy.phase] ?? "삼"}막` : "전투";
  const interlude = b.interlude ? `<div class="battle-panel interlude">
      <h2 class="interlude-title">${esc(b.interlude.title)}</h2>
      <p class="interlude-text">${esc(b.interlude.text)}</p>
      ${b.interlude.choices.map((c, i) => `<button class="choice-btn${c.tag ? " special" : ""}" data-act="interlude" data-key="${i}">${c.tag ? `<span class="choice-tag">${esc(c.tag)}</span> ` : ""}${esc(c.label)}</button>`).join("")}
    </div>` : null;
  app().innerHTML = `<div class="battle-top">
      <h1 class="battle-title">${actName}<small>${esc(state.join(", "))}</small></h1>
      <button class="round-menu" data-act="open-status" data-tab="stats" aria-label="신상 보기">신상</button>
    </div>
    <div class="vs-row">
      <div class="combatant" data-side="player">${avatar(playerPortrait(p), "fighter", fullName(p.person))}<div class="name">${esc(fullName(p.person))}</div>
        <div class="hpbar-outer${lowHp ? " danger" : ""}"><div class="hpbar-inner mine" data-bar="player" style="width:${percent(p.hp, p.maxHp())}%"></div></div>
        <div class="hpnum">체력 <b>${p.hp}</b>/${p.maxHp()}</div>
        <div class="qibar"><div style="width:${percent(p.qi, p.maxQi())}%"></div></div>
        <div class="hpnum">내력 ${p.qi}/${p.maxQi()}</div></div>
      <div class="vs-mark">대</div>
      <div class="combatant" data-side="enemy">${avatar(enemyArt(b.enemy), "fighter", b.enemy.title ? `${b.enemy.title} ${b.enemy.name}` : b.enemy.name)}${b.enemy.title ? `<div class="enemy-title">${esc(b.enemy.title)}</div>` : ""}<div class="name">${esc(b.enemy.name)}</div>
        <div class="hpbar-outer"><div class="hpbar-inner enemy" data-bar="enemy" style="width:${percent(b.enemy.hp, b.enemy.maxHp)}%"></div></div>
        <div class="hpnum">체력 <b>${b.enemy.hp}</b>/${b.enemy.maxHp}</div>
        ${b.enemy.barrier ? `<div class="hpnum">강기 ${b.enemy.barrier}</div>` : ""}
        <div class="enemy-tier">${esc(b.enemy.realm)}, ${esc(TIER_NAMES[b.enemy.tier] || b.enemy.tier)}${b.enemy.armor ? `, 방어 ${b.enemy.armor}` : ""}</div>
        ${b.enemy.quirks.length ? `<div class="enemy-tier">괴공 ${esc(b.enemy.quirks.map((q) => q.name ?? DB.difficulty.quirks[q.type]?.name ?? q.type).join(", "))}${b.enemy.rage ? `, 위력 +${halpun(b.enemy.rage)}` : ""}</div>` : ""}</div>
    </div>
    ${tags.length ? `<div class="battle-tags">${tags.map(([kind, label]) => `<span class="tag ${kind}">${esc(label)}</span>`).join("")}</div>` : ""}
    ${warning ? `<p class="battle-warning">다음 합은 ${esc(warning)}${b.nextBreakNeed() ? `. 이번 합에 ${b.nextBreakNeed()} 넘게 깎으면 꺾인다` : ""}${movement ? ". 경공으로 흘려낼 수 있다" : ""}</p>` : ""}
    ${b.standPending ? standBox(p, b) : ""}
    <div class="battle-log" aria-live="polite">${b.roundNum === 0 ? `<p class="enemy-desc">${esc(b.enemy.desc)}</p>` : ""}${game.log.slice(-12).map((l) => `<p>${esc(l)}</p>`).join("")}</div>
    ${interlude ?? `<div class="battle-panel">
      <button class="bt-btn main" data-act="battle" data-action="기본공격">${skill ? esc(skill.name) : "맨손 공격"}<small>${esc(attackNote)}</small></button>
      <div class="battle-actions">
        <button class="bt-btn" data-act="battle" data-action="비기" ${secretReady ? "" : "disabled"}>${skill?.secretUnlocked ? esc(skill.secretName) : "비기"}<small>${esc(secretNote)}</small></button>
        <button class="bt-btn${b.sealed ? " suggest" : ""}" data-act="battle" data-action="심법" ${mindset ? "" : "disabled"}>${mindset ? esc(mindset.name) : "심법"}<small>${mindset ? "회복, 점혈 해제" : "익힌 심법 없음"}</small></button>
        <button class="bt-btn${warning && movement ? " suggest" : ""}" data-act="battle" data-action="경공" ${movement && p.qi >= movement.qiCost ? "" : "disabled"}>${movement ? esc(movement.name) : "경공"}<small>${movement ? `내력 ${movement.qiCost}, 회피 ${halpun(b.evadeChance(movement))}` : "익힌 경공 없음"}</small></button>
        ${b.isFinal || b.noFlee ? "" : `<button class="bt-btn flee" data-act="battle" data-action="도주">도주<small>실패하면 공격받음</small></button>`}
      </div>
      ${items.length ? `<p class="item-hint">${b.freeItemUsed ? "이번 합에 도구를 썼다. 하나 더 쓰면 합이 지나간다" : "도구 하나는 합을 쓰지 않는다"}</p><div class="battle-items">${items.map(([key, count]) => `<button class="item-btn${lowHp && DB.market[key].effects.some((e) => e.type === "heal") ? " suggest" : ""}" data-act="battle" data-action="소비품" data-key="${esc(key)}">${esc(DB.market[key].name)} ${count}개</button>`).join("")}</div>` : ""}
    </div>`}${gameModals()}`;
  const log = document.querySelector(".battle-log");
  if (log) log.scrollTop = log.scrollHeight;
  animateBars(p.hp, p.maxHp(), b.enemy.hp, b.enemy.maxHp, b);
}

/** 체력 막대가 깎이는 모습과 피해 숫자를 보여 준다. */
function animateBars(playerHp, playerMax, enemyHp, enemyMax, battle) {
  const previous = ui.bars?.battle === battle ? ui.bars : null;
  ui.bars = { battle, playerHp, enemyHp };
  if (!previous || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const apply = (side, before, after, max) => {
    const bar = document.querySelector(`[data-bar="${side}"]`);
    if (!bar || before === after) return;
    const target = bar.style.width;
    bar.style.transition = "none";
    bar.style.width = `${percent(Math.max(before, 0), max)}%`;
    void bar.offsetWidth;
    bar.style.transition = "";
    bar.style.width = target;
    const float = document.createElement("span");
    float.className = `float ${after < before ? "down" : "up"}`;
    float.textContent = after < before ? `-${before - after}` : `+${after - before}`;
    document.querySelector(`[data-side="${side}"]`)?.appendChild(float);
  };
  apply("player", previous.playerHp, playerHp, playerMax);
  apply("enemy", previous.enemyHp, enemyHp, enemyMax);
}

function chainStrip(p) {
  if (!p.chains.length) return "";
  return `<div class="chain-strip">${p.chains.map((c) => {
    const months = Math.max(0, c.due - p.turn);
    return `${esc(DB.chains[c.id].title)} ${c.next + 1 > DB.chains[c.id].keys.length ? "" : `${c.next + 1}/${DB.chains[c.id].keys.length}편`} ${months ? `${months}달 뒤` : "이번 달"}`;
  }).join("<br>")}</div>`;
}

function goalStrip() {
  const p = game.player;
  const progress = realmProgress(p);
  const side = DB.origins.origins[p.originKey]?.side ? DB.origins.origins[p.originKey] : null;
  if (!progress) return `<div class="goal">${side ? esc(side.goal_short) : "천마봉"}까지 ${Math.max(0, p.maxTurn - p.turn)}개월</div>`;
  const part = (label, now, need) => `<span class="${now >= need ? "done" : ""}">${label} ${now}/${need}</span>`;
  return `<div class="goal"><b>${esc(progress.next)}까지</b>
    ${part("평균", progress.avg, progress.avgRequired)}${part("최저", progress.min, progress.minRequired)}${part("실전 경험", progress.battles, progress.battlesRequired)}</div>`;
}

function topbar() {
  const p = game.player;
  const turn = Math.min(p.turn, p.maxTurn);
  return `<div class="topbar"><div class="topbar-inner">
    <div class="topbar-row1">
      ${avatar(playerPortrait(p), "avatar", fullName(p.person))}<span class="turn-info">${getYear(turn)}년차 ${getMonth(turn)}월<small>${p.difficulty !== DEFAULT_DIFFICULTY ? `${esc(difficultyOf(p).name)}, ` : ""}${esc(getChapterInfo(turn, p).title)}, ${p.turn}/${p.maxTurn}달</small></span>
      <span class="realm-info">${esc(p.realm)}<small>${esc(fullName(p.person))}${byname(p) === "이름 없는 무인" ? "" : `, ${esc(byname(p))}`}</small></span>
    </div>
    <div class="turn-track"><span style="width:${percent(turn, p.maxTurn)}%"></span></div>
    <div class="topbar-row2">
      <div class="resource${p.hp < p.maxHp() * 0.35 ? " danger" : ""}"><span class="label">체력</span><div class="bar-track"><div class="bar-fill bar-hp" style="width:${percent(p.hp, p.maxHp())}%"></div></div><span class="num">${p.hp}/${p.maxHp()}</span></div>
      <div class="resource"><span class="label">내력</span><div class="bar-track"><div class="bar-fill bar-qi" style="width:${percent(p.qi, p.maxQi())}%"></div></div><span class="num">${p.qi}/${p.maxQi()}</span></div>
    </div>
    <div class="topbar-stats">
      <span>외공 <b>${p.external}</b></span><span>내공 <b>${p.internal}</b></span>
      <span>무리 <b>${p.martial}</b></span><span>심경 <b>${p.mind}</b></span>
      <span class="silver">은자 <b>${p.silver}</b></span>
      ${p.injury ? `<span class="injury">내상 <b>${p.injury}</b></span>` : ""}
    </div>
    <div class="topbar-stats topbar-align">
      <span class="align-jeong">정도 <b>${Math.round(p.alignment.정도 || 0)}</b></span><span class="align-sa">사도 <b>${Math.round(p.alignment.사도 || 0)}</b></span><span class="align-ma">마도 <b>${Math.round(p.alignment.마도 || 0)}</b></span>
    </div>
    ${p.alive ? goalStrip() + chainStrip(p) : ""}</div></div>`;
}

function legacyPanel() {
  const { ending } = game;
  const meta = loadMeta();
  if (!meta.legacy_open) return "";
  if (ending.legacyLeft) return `<p class="legacy-note">${esc(ending.legacyLeft)}${josa(esc(ending.legacyLeft), "을/를")} 남겼습니다. 다음 강호행에서 이어받을 수 있습니다.</p>`;
  if (!canLeaveLegacy(ending.key)) return `<p class="legacy-note">전설의 유산은 천마를 쓰러뜨리거나 외전을 끝맺은 사람만 남길 수 있습니다.</p>`;
  const options = game.legacyOptions();
  if (!options.length) return `<p class="legacy-note">남길 만한 것이 없습니다. 이미 보관한 무공과 물건은 다시 남기지 않습니다.</p>`;
  const { shelf } = legacyPowers(meta);
  const full = meta.legacies.length >= shelf;
  // 보관이 가득 찼으면 무엇을 지울지 먼저 고른다
  if (full && ui.legacyDrop === null) {
    return `<div class="legacy-panel"><h3>전설의 유산: 보관함이 가득 찼습니다</h3><p class="section-note">새로 남기려면 하나를 지워야 합니다. 지운 유산은 돌아오지 않습니다.</p>
      ${meta.legacies.map((l, i) => `<button class="choice-btn" data-act="legacy-drop-pick" data-key="${i}">${esc(l.label)} 지우기<small> ${esc(l.from)}</small></button>`).join("")}</div>`;
  }
  const dropped = full ? `<p class="section-note">${esc(meta.legacies[ui.legacyDrop]?.label ?? "")}${josa(esc(meta.legacies[ui.legacyDrop]?.label ?? ""), "을/를")} 지우고 남깁니다. <button class="link-btn" data-act="legacy-drop-pick" data-key="">다시 고르기</button></p>` : "";
  return `<div class="legacy-panel"><h3>전설의 유산: 하나를 남긴다</h3>${dropped}
    ${options.map((o, i) => `<button class="choice-btn" data-act="leave-legacy" data-key="${i}">${esc(o.label)}</button>`).join("")}</div>`;
}

function renderEnding() {
  const p = game.player;
  const { ending } = game;
  const meta = loadMeta();
  const endScene = backdrop(ending.key === "사망" ? "무덤" : DB.origins.origins[p.originKey]?.side ? "산정_일출" : "천마봉_정상");
  return `<div class="stage" tabindex="0"><div class="stage-inner ending-sheet">${sceneBand(endScene, playerPortrait(p), "scene-ending")}
      <div class="seal seal-${esc(ending.key)}">${esc(ending.seal)}</div>
      <h1 class="ending-title">${esc(ending.title)}</h1>
      ${ending.difficulty && ending.difficulty !== DEFAULT_DIFFICULTY ? `<p class="ending-world">${esc(DB.difficulty.levels[ending.difficulty]?.title ?? "")}</p>` : ""}
      <p class="ending-name">${esc(fullName(p.person))}</p>
      <p class="ending-text">${esc(ending.text)}</p>
      ${ending.epilogue.map((l) => `<p class="epilogue">${esc(l)}</p>`).join("")}
      ${p.chronicle.length ? `<details class="chronicle"><summary>이번 강호행 돌아보기</summary>${chronicleList(p)}</details>` : ""}
      ${legacyPanel()}
      ${ending.key === "생사경" ? `<div class="run-facts saengsa-stats"><div><b>${p.external}</b>외공</div><div><b>${p.internal}</b>내공</div><div><b>${p.martial}</b>무리</div><div><b>${p.mind}</b>심경</div></div>` : ""}
      <p class="karma-gain">카르마 +${ending.karma} (보유 ${meta.current_karma}, 누적 ${meta.total_karma})</p>
      <p class="karma-lines">${(ending.karmaLines || []).map(esc).join(", ")}</p>
      <p class="ending-hint">첫 화면의 카르마 상점에서 출신과 자질, 기틀, 인연, 유산을 갖추어 다시 길을 나설 수 있습니다.</p>
      <div class="run-facts">
        <div><b>${esc(p.realm)}</b>경지</div><div><b>${esc(byname(p))}</b>별호</div>
        <div><b>${Math.min(p.turn, p.maxTurn)}달</b>걸어온 날</div><div><b>${p.kills}명</b>쓰러뜨린 적</div>
        <div><b>${esc(fameRank(p))}</b>명성</div>
      </div></div></div>
    <div class="action-area"><div class="action-inner"><button class="next-btn" data-act="restart">다시 강호로</button></div></div>`;
}

function compareNote(player, key) {
  const effect = DB.market[key].effects.find((e) => e.type === "equip");
  if (!effect) {
    if (player.inventory[key]) return `행낭에 ${player.inventory[key]}개`;
    const skill = DB.market[key].effects.find((e) => e.type === "skill");
    const main = player.bestSkill();
    return skill && DB.skills[skill.skill].category === main?.category ? "주무공과 같은 계열" : "";
  }
  const label = effect.slot === "weapon" ? "위력" : "호신력";
  const note = `지금 ${label} +${equipmentBonus(player, effect.slot)} → +${bonusFor(player, key)}`;
  if (effect.slot !== "weapon" || !effect.style) return note;
  return player.bestSkill()?.category === effect.style ? `${note}, 주무공과 맞음` : `${note}, 주무공과 계열이 달라 7할 5푼만 듣는다`;
}

const CATEGORY_NAMES = { 무기: "병기", 방어구: "호신구", 소비품: "상비약" };
const categoryName = (c) => CATEGORY_NAMES[c] || c;

/** 내 짐. 들고 있지 않은 병장기는 바꿔 들 수 있고, 약과 도구와 함께 되팔 수 있다. */
function sellSection(player) {
  const views = sellableView(player);
  if (!views.length && !player.weapon && !player.armor) return "";
  const rows = views.map((v) => `<div class="market-item"><div class="item-info">
      <div class="item-name">${esc(v.name)}<span class="item-category">${esc(categoryName(v.category))}, ${esc(v.grade)}${v.count > 1 ? `, ${v.count}개` : ""}</span></div>
      <div class="item-desc">${esc(v.desc)}</div></div>
      <div class="item-actions">${v.kind === "gear" ? `<button class="buy-btn" data-act="equip-gear" data-key="${esc(v.key)}">들기</button>` : ""}<button class="buy-btn" data-act="sell" data-key="${esc(v.key)}">팔기 ${v.price}</button></div></div>`).join("");
  const worn = ["weapon", "armor"].filter((slot) => player[slot]).map((slot) => `<div class="market-item"><div class="item-info">
      <div class="item-name">${esc(DB.market[player[slot]].name)}<span class="item-category">들고 있음</span></div></div>
      <div class="item-actions">${unequipButton(player, slot)}</div></div>`).join("");
  return `<h3 class="market-group">내 짐 팔기</h3>${worn}${rows}`;
}

function renderMarket() {
  const { market, player } = game;
  const GROUPS = [["병장기", ["무기", "방어구"]], ["비급", ["비급"]], ["약", ["소비품", "영약"]], ["서책", ["서책"]], ["도구", ["도구"]]];
  const main = player.bestSkill()?.category;
  const views = stockView(player, market);
  const fits = (item) => (compareNote(player, item.key).includes("맞음") || compareNote(player, item.key).includes("같은 계열") || (DB.market[item.key].effects[0]?.style === main) ? 0 : 1);
  const row = (item) => {
    const label = item.sold ? "품절" : item.blocked === "효과 없음" ? "필요 없음" : item.karma ? `카르마 ${item.karma}` : `은자 ${item.price}`;
    const note = item.sold ? "" : compareNote(player, item.key);
    return `<div class="market-item${item.sold ? " sold" : ""}"><div class="item-info">
      <div class="item-name">${esc(item.name)}<span class="item-category">${esc(categoryName(item.category))}, ${esc(item.grade)}${item.stackable && !item.sold ? `, ${item.left}개 남음` : ""}</span></div>
      <div class="item-desc">${esc(item.desc)}</div>${DB.market[item.key].gimmick ? `<div class="item-note">영기 ${esc(DB.market[item.key].gimmick.name)}: ${esc(DB.market[item.key].gimmick.text)}</div>` : ""}${note ? `<div class="item-note">${esc(note)}</div>` : ""}</div>
      <button class="buy-btn${item.blocked === "은자 부족" ? " poor" : ""}" data-act="buy" data-key="${esc(item.key)}" ${item.sold || item.blocked ? "disabled" : ""}>${label}</button></div>`;
  };
  const known = GROUPS.flatMap(([, cats]) => cats);
  const sections = GROUPS.map(([title, cats]) => {
    const list = views.filter((v) => cats.includes(v.category)).sort((a, b) => fits(a) - fits(b));
    return list.length ? `<h3 class="market-group">${title}</h3>${list.map(row).join("")}` : "";
  });
  const rest = views.filter((v) => !known.includes(v.category));
  const specials = rest.length ? `<h3 class="market-group">특별한 물건</h3>${rest.map(row).join("")}` : "";
  const stock = specials + sections.join("");
  const marketScene = market.special ? sceneBand(backdrop("대나무숲"), castArt("수상한누군가")) : sceneBand(backdrop("장터"), castArt("장터상인"));
  ui.scene = backdrop(market.special ? "대나무숲" : "장터");
  return `<div class="stage market-stage${market.special ? " market-special" : ""}"><div class="market-inner">${marketScene}
      <h1 class="market-title">${esc(market.name)}</h1>
      <p class="market-sub">${market.special ? "결전을 앞둔 밤, 누군가 말없이 보따리를 풀어 놓는다." : "달을 쓰지 않습니다. 다음 장터는 일 년 뒤입니다."}</p>
      ${market.special ? `<p class="market-karma">은자 <b>${player.silver}</b>, 카르마 <b>${loadMeta().current_karma}</b></p>` : ""}
      ${market.message ? `<p class="market-message">${esc(market.message)}</p>` : ""}
      ${stock}${sellSection(player)}</div></div>
    <div class="action-area"><div class="action-inner"><button class="next-btn" data-act="leave-market">${market.special ? "떠나서 결전으로" : `장터를 떠난다 (은자 ${player.silver})`}</button></div></div>`;
}

/** 첫 달 전에 쓸 무공을 고르는 화면. 시간이 지나지 않는다. */
function renderArtsPick() {
  const p = game.player;
  const names = { 공격무공: "주무공", 심공: "심법", 경공: "경공" };
  const groups = Object.entries(names).filter(([type]) => p.skillsOfType(type).length).map(([type, label]) => {
    const inUse = type === "공격무공" ? p.bestSkill() : p.bestOfType(type);
    const rows = p.skillsOfType(type).map((s) => {
      const on = inUse?.key === s.key;
      const stat = s.type === "공격무공" ? `위력 ${s.effectiveMultiplier().toFixed(2)}배, 내력 ${s.qiCost}` : "";
      return `<button class="choice-btn${on ? " special" : ""}" data-act="main-skill" data-key="${esc(s.key)}" ${on ? "disabled" : ""}>${on ? `<span class="choice-tag">쓰는 무공</span>` : ""}${esc(s.name)} <small>${esc(s.grade)}${stat ? `, ${esc(stat)}` : ""}<br>${esc(s.desc)}</small></button>`;
    }).join("");
    return `<h3 class="market-group">${label}</h3>${rows}`;
  }).join("");
  return `<div class="stage" tabindex="0"><div class="stage-inner"><div class="event-sheet">
      <h1 class="event-title">쓸 무공을 정한다</h1>
      <div class="event-body"><p class="event-text">무공을 여럿 지니고 길을 나선다. 무엇을 앞세울지 먼저 정한다. 병기와 도구, 성취는 주무공에 맞춰 받는다.</p>
      ${groups}</div></div></div></div>
    <div class="action-area"><div class="action-inner"><button class="next-btn" data-act="finish-arts">이대로 나선다</button><p class="hint flush">달이 지나지 않는 번외 시간입니다. 나중에도 신상에서 바꿀 수 있습니다.</p></div></div>`;
}

function renderEvent() {
  const p = game.player;
  const view = eventView(p, game.event.key);
  const chapterScene = DB.art?.chapter?.[String(getChapter(p.turn))];
  ui.scene = sceneOf(view.title, view.text, chapterScene);
  return `<div class="stage" tabindex="0"><div class="stage-inner">${sceneBand(ui.scene, npcOf(view.title, view.text))}<div class="event-sheet">
      ${game.notice ? `<div class="event-notice">${game.notice.map((l) => `<p>${esc(l)}</p>`).join("")}</div>` : ""}
      <h1 class="event-title">${esc(view.title)}</h1>
      <div class="event-body"><p class="event-text" data-type>${esc(view.text)}</p>
        ${view.choices.map((c) => `<button class="choice-btn${c.tag ? " special" : ""}" data-act="choose" data-index="${c.index}" ${c.locked ? "disabled" : ""}>${c.tag ? `<span class="choice-tag">${esc(c.tag)}</span>` : ""}${esc(c.label)}${c.locked ? `<small>${esc(c.locked)}</small>` : ""}</button>`).join("")}
      </div></div></div></div>
    <div class="action-area"><div class="action-inner"><p class="hint flush">${DB.events[game.event.key].chain ? `이어지는 인연 ${esc(view.chain)}입니다. 한 편마다 그달을 씁니다. 시작하면 손을 떼거나 죽지 않는 한 천마봉 전에 끝납니다.` : DB.events[game.event.key].prelude ? "십 년 전, 사부의 문하에 든 날의 일입니다. 달이 지나지 않습니다. 고른 병기와 심법을 십 년 갈고닦은 채로 산을 내려갑니다." : p.turn >= p.maxTurn ? "이 선택 뒤에는 돌아갈 수 없다." : "선택지의 결과는 고르기 전까지 알 수 없다."}</p></div></div>`;
}

const MAJOR_LINE = /(경지 돌파|품계에 올랐다|비기 .+ 깨쳤다|묘리를 깨쳤다|제패했다|새 무공|마주쳤다|비무를 겨룬다|마지막 결전|기세를 끌어올린다|경지의 특전|불리기 시작했다|기가 역류한다)/;
const RESULT_PART = /[+-]\d|단계|완치|입문|획득|장착|새 무공|받았지만|불리기/;

/** "외공+2, 은자+10" 같은 결과 줄은 표로, 나머지는 문장으로 보여 준다. */
function logLine(line, isLast) {
  const text = line.replace(/^성장: /, "");
  const parts = text.split(", ");
  if (parts.length && parts.every((p) => RESULT_PART.test(p) && p.length < 34)) {
    const chips = parts.map((part) => {
      const kind = /-\d/.test(part) ? "down" : /\+\d|입문|획득|장착|새 무공|완치|호전/.test(part) ? "up" : "";
      return `<span class="chip ${kind}">${esc(part)}</span>`;
    }).join("");
    return `<p class="chips">${chips}</p>`;
  }
  const major = MAJOR_LINE.test(line);
  const title = /^.*$/.test(line);
  return `<p class="log-line${major ? " major" : ""}${title ? " log-title" : ""}${isLast && !major ? " latest" : ""}" data-type>${esc(line)}</p>`;
}

function renderTurn() {
  const p = game.player;
  const lines = game.log.slice(-12);
  const nextMarket = marketTurns().find((t) => t >= p.turn);
  const body = lines.length
    ? lines.map((l, i) => logLine(l, i === lines.length - 1)).join("")
    : `<p class="log-line muted">강호의 첫걸음을 내딛으려 한다...</p>`;
  const lowHp = p.hp < p.maxHp() * 0.45;
  const lowQi = p.qi < p.maxQi() * 0.25;
  const needRest = lowHp || lowQi || p.injury >= 2;
  const advice = lowHp ? "체력이 낮습니다. 탐색하기 전에 요양해 두는 편이 안전합니다."
    : p.injury >= 2 ? "내상이 깊습니다. 요양하면 나아집니다."
      : lowQi ? "내력이 부족합니다. 요양이나 운기로 채우세요." : null;
  const action = (value, label, note, extra = "") => `<button class="act-btn${extra}" data-act="action" data-action="${value}">${label}<small>${note}</small></button>`;
  const market = nextMarket ? (nextMarket === p.turn ? "이번 달 말에 장터가 열립니다." : `다음 장터까지 ${nextMarket - p.turn}개월`) : "";
  const controls = game.pendingNext
    ? `<button class="next-btn" data-act="next">${nextMarket === p.turn ? "장터로" : "다음 달로"}</button>`
    : `${advice ? `<p class="advice">${advice}</p>` : ""}<div class="actions">
        ${action("탐색", "탐색", "전투, 사건, 기연")}${action("수련", "수련", "외공, 무리, 성취")}
        ${action("명상", "운기", "내공, 심경, 내력")}${action("휴식", "요양", "체력, 내력, 내상", needRest ? " suggest" : "")}
      </div>
      ${market ? `<p class="hint">${market}</p>` : ""}`;
  ui.scene = turnScene(ui.lastAction, getChapter(p.turn));
  return `<div class="stage" tabindex="0" aria-live="polite"><div class="stage-inner"><h1 class="sr-only">${getYear(p.turn)}년차 ${getMonth(p.turn)}월</h1>${sceneBand(ui.scene, null, "scene-sm")}${body}</div></div>
    <div class="action-area"><div class="action-inner">${controls}</div></div>`;
}

function renderPlay() {
  document.body.className = "play";
  setMood(game.market ? "market" : "calm");
  let middle;
  if (!game.player.alive) middle = renderEnding();
  else if (game.pickingArts) middle = renderArtsPick();
  else if (game.market) middle = renderMarket();
  else if (game.event) middle = renderEvent();
  else middle = renderTurn();
  app().innerHTML = `${topbar()}${middle}${sidebar()}${gameModals()}`;
  setBackdrop(ui.scene);
}

// ---------- 글자 효과 ----------

/** 기록이 길면 가장 최근 줄이 보이도록 내려 준다. */
function followLog() {
  const stage = document.querySelector('.stage[aria-live="polite"]');
  if (stage) stage.scrollTop = stage.scrollHeight;
}

/** 쓰지 않고 익혀 둔 무공이 보태는 것 */
function idleArtsNote(p) {
  const realm = realmProgress(p);
  const req = realm ? DB.realms.requirements[realm.next].battles : 0;
  const parts = [
    ["위력", p.idleBonus("공격무공")], ["최대 내력", p.idleBonus("심공")], ["회피", p.idleBonus("경공")], ["주무공 성취 속도", p.sameStyleMasteryRate()],
  ].filter(([, v]) => v > 0).map(([label, v]) => `${label} +${halpun(v)}`);
  const relief = req ? p.loreRelief(req) : 0;
  if (relief) parts.push(`돌파에 드는 실전 -${relief}`);
  return parts.length ? `<div class="modal-section"><h3>익혀 둔 무공의 보탬</h3><p class="skill-meta">${parts.join(", ")}</p></div>` : "";
}

/** 지금 무인의 호칭과 몸담은 곳의 이름 */
const currentPerson = () => (game.player ? { ...game.player.person, sectWord: sectWord(game.player.sect) } : ui.person);
/** 강호록은 어느 판의 무인도 아닌 사람으로 읽는다 */
const CODEX_PERSON = { gender: "남", surname: "○", given: "○○" };
const personFor = (node) => ((node.nodeType === 1 ? node : node.parentElement)?.closest?.(".codex-body") ? CODEX_PERSON : currentPerson());

/** 화면에 나온 글의 호칭 자리표시를 지금 무인의 성별과 이름으로 바꾼다 */
function personalizeDom(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue.includes("〈")) node.nodeValue = personalize(node.nodeValue, personFor(node));
  }
}

/** 입문서와 도감처럼 따로 그리는 창의 글도 같은 호칭을 쓴다 */
export function watchPerson() {
  new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === 1) personalizeDom(node);
      else if (node.nodeType === 3 && node.nodeValue.includes("〈")) node.nodeValue = personalize(node.nodeValue, personFor(node));
    }
  }).observe(document.body, { childList: true, subtree: true });
}

function typeText() {
  const nodes = [...document.querySelectorAll("[data-type]")];
  const delay = parseInt(storage.get("wuxia-speed") ?? "18", 10);
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!nodes.length) return;
  const full = nodes.map((n) => n.textContent);
  const signature = full.join("|");
  if (signature === ui.lastTyped) return;
  ui.lastTyped = signature;
  if (!delay || reduced) return;

  // 글자가 다 나왔을 때의 높이를 미리 잡아 두어 누르는 사이 버튼이 밀리지 않게 한다
  nodes.forEach((n) => { n.style.minHeight = `${n.offsetHeight}px`; });
  nodes.forEach((n) => { n.textContent = ""; });
  document.body.classList.add("typing");
  let index = 0;
  let count = 0;
  const finish = () => {
    clearInterval(timer);
    document.body.classList.remove("typing");
    nodes.forEach((n, k) => { n.textContent = full[k]; });
    followLog();
    document.removeEventListener("pointerdown", finish, true);
    document.removeEventListener("keydown", finish, true);
  };
  document.addEventListener("pointerdown", finish, true);
  document.addEventListener("keydown", finish, true);
  const timer = setInterval(() => {
    if (index >= nodes.length) {
      finish();
      return;
    }
    count += 1;
    nodes[index].textContent = full[index].slice(0, count);
    followLog();
    if (count >= full[index].length) {
      index += 1;
      count = 0;
    }
  }, delay);
}

// ---------- 그리기 ----------

export function render() {
  const stage = document.querySelector(".market-stage");
  const scroll = stage ? stage.scrollTop : 0;
  const box = document.querySelector(".modal-overlay.open .modal-box");
  const boxScroll = box ? box.scrollTop : 0;
  const homeScroll = document.body.classList.contains("home") ? window.scrollY : 0;
  if (!game.active) (ui.screen === "shop" ? renderShop : ui.screen === "setup" ? renderSetup : renderTitle)();
  else if (game.battle) renderBattle();
  else renderPlay();
  const nextStage = document.querySelector(".market-stage");
  if (nextStage) nextStage.scrollTop = scroll;
  const nextBox = document.querySelector(".modal-overlay.open .modal-box");
  if (nextBox) nextBox.scrollTop = boxScroll;
  if (document.body.classList.contains("home")) window.scrollTo(0, homeScroll);
  else if (!document.body.classList.contains("in-battle")) window.scrollTo(0, 0);
  personalizeDom(app());
  typeText();
  followLog();
  // 처음 열었으면 구글 계정으로 할지 한 번 묻는다
  if (askMode() && !ui.accountAsked && !game.active) {
    ui.accountAsked = true;
    openModal("account-modal");
  }
  // 앱을 열거나 돌아왔을 때 이 기기에서 쓰던 계정과 다른 계정이 왔으면 그 계정으로 할지 묻는다
  if (cloud.pending && ui.pendingAsked !== cloud.pending && !askMode()) {
    ui.pendingAsked = cloud.pending;
    openModal("cloud-confirm-modal");
  }
  // 다른 기기에서 나중에 남긴 기록이 있으면 그 기록마다 한 번 묻는다
  if (cloud.offer && ui.cloudAsked !== cloud.offer) {
    ui.cloudAsked = cloud.offer;
    openModal("cloud-offer-modal");
  }
}

// ---------- 입력 ----------

const topModal = () => ui.modals[ui.modals.length - 1] ?? null;

function openModal(id) {
  if (topModal() === id) return;
  ui.modals = [...ui.modals.filter((m) => m !== id), id];
  ui.modal = id;
  if (id === "codex-modal") refreshCodex();
  // 안드로이드 뒤로 가기로 창을 닫을 수 있게 기록을 하나 남긴다
  history.pushState({ modal: id }, "");
  const el = document.getElementById(id);
  if (el) {
    el.classList.add("open");
    el.style.zIndex = String(100 + ui.modals.length - 1);
  }
}

/** 맨 위 창을 닫는다. 아래에 창이 있으면 그 창으로 돌아간다. */
function dropTopModal() {
  const id = topModal();
  if (!id) return;
  // 계정을 묻는 창을 닫으면 그 계정을 쓰지 않는다
  if (id === "cloud-confirm-modal" && cloud.pending) cancelAccount();
  document.getElementById(id)?.classList.remove("open");
  ui.modals = ui.modals.slice(0, -1);
  ui.modal = topModal();
  cloud.note = "";
}

function closeModal() {
  if (!topModal()) return;
  dropTopModal();
  if (history.state?.modal) {
    ui.popsToIgnore += 1;
    history.back();
  }
}

/** 외전의 사건이 필요한 일(강호행을 시작하거나 이어 하기)은 그 자료를 다 받은 뒤에 한다 */
function whenLate(fn) {
  if (DB.lateReady) return fn();
  document.body.classList.add("waiting");
  return ensureLateData()
    .then(fn, () => { app().insertAdjacentHTML("afterbegin", `<p class="boot-message" role="alert">이야기를 다 불러오지 못했습니다. 다시 눌러 주세요.</p>`); })
    .finally(() => document.body.classList.remove("waiting"));
}

const actions = {
  open: (el) => { openModal(el.dataset.modal); },
  "close-modal": closeModal,
  tab: (el) => {
    ui.tab = el.dataset.tab;
    ui.codexFilter = "전체";
    ui.codexQuery = "";
    refreshCodex();
  },
  "codex-read": (el) => {
    ui.codexRead = el.dataset.key;
    refreshCodex();
    document.querySelector("#codex-modal .modal-box").scrollTop = 0;
  },
  "codex-back": () => {
    ui.codexRead = null;
    refreshCodex();
  },
  "open-status": (el) => {
    ui.statusTab = el.dataset.tab;
    render();
    openModal("status-modal");
  },
  "status-tab": (el) => { ui.statusTab = el.dataset.tab; render(); },
  "trait-filter": (el) => { ui.traitFilter = el.dataset.key; render(); },
  "shop-group": (el) => { ui.shopGroup[el.dataset.tab] = el.dataset.key; render(); },
  "setup-tab": (el) => { ui.setupTab = el.dataset.tab; render(); window.scrollTo(0, 0); },
  world: (el) => { if (difficultyOpen(el.dataset.key)) ui.difficulty = el.dataset.key; saveSetup(); render(); },
  setup: () => { if (!keepSetup()) resetSetup(); else ui.legacy = restoreLegacy(); ui.setupTab = "origin"; ui.screen = "setup"; render(); window.scrollTo(0, 0); },
  shop: () => { ui.shopFrom = ui.screen; ui.screen = "shop"; render(); window.scrollTo(0, 0); },
  "shop-back": () => { ui.screen = ui.shopFrom || "title"; render(); window.scrollTo(0, 0); },
  "shop-tab": (el) => { ui.shopTab = el.dataset.tab; render(); window.scrollTo(0, 0); },
  title: () => { ui.screen = "title"; render(); },
  start: () => whenLate(() => {
    closeModalQuietly();
    saveSetup();
    game.start(ui.origin, [...ui.traits], [...ui.legacy], ui.person, ui.difficulty);
    ui.legacy = new Set();
    ui.screen = "title";
    render();
    // 처음 하는 사람에게는 입문서를 먼저 보여 준다
    if (storage.get("wuxia-show-guide") !== "off") openModal("help-modal");
  }),
  "confirm-start": () => { openModal("confirm-start-modal"); },
  continue: () => whenLate(() => { game.continueFromSave(); render(); }),
  "upgrade-use": (el) => { setUpgradeUse(el.dataset.key, Number(el.dataset.level)); render(); },
  "buy-upgrade": (el) => { buyUpgrade(el.dataset.key); render(); },
  "buy-content": (el) => { buyContent(el.dataset.key); render(); },
  "buy-provision": (el) => { buyProvision(el.dataset.key); render(); },
  "build-wing": (el) => { buildWing(el.dataset.key); render(); },
  "buy-gate": () => { buyGate(); render(); },
  "refund-gate": () => { refundGate(); render(); },
  "refund-provision": (el) => { refundProvision(el.dataset.key); render(); },
  "open-legacy": () => { openLegacy(); render(); },
  "upgrade-legacy": () => { upgradeLegacy(); render(); },
  "drop-legacy": (el) => { dropLegacy(Number(el.dataset.key)); ui.legacy = new Set(); render(); },
  "legacy-drop-pick": (el) => { ui.legacyDrop = el.dataset.key === "" ? null : Number(el.dataset.key); render(); },
  "leave-legacy": (el) => { if (game.leaveLegacy(Number(el.dataset.key), ui.legacyDrop)) ui.legacyDrop = null; render(); },
  "unlock-origin": (el) => { unlockOrigin(el.dataset.key, DB.origins.origins[el.dataset.key].cost); render(); },
  "unlock-trait": (el) => { unlockTrait(el.dataset.key, DB.traits[el.dataset.key].cost); render(); },
  action: (el) => { ui.lastAction = el.dataset.action; game.action(el.dataset.action); render(); },
  next: () => { game.advanceTurn(); render(); },
  choose: (el) => { game.chooseEvent(Number(el.dataset.index)); render(); },
  battle: (el) => {
    if (el.dataset.begin) game.beginBattle();
    else game.battleAction(el.dataset.action, el.dataset.key ?? null);
    render();
  },
  interlude: (el) => { game.battleInterlude(Number(el.dataset.key)); render(); },
  buy: (el) => { game.marketBuy(el.dataset.key); render(); },
  sell: (el) => { game.marketSell(el.dataset.key); render(); },
  "equip-gear": (el) => { game.equipGear(el.dataset.key); render(); },
  "unequip-gear": (el) => { game.unequipGear(el.dataset.key); render(); },
  "help-page": (el) => { ui.helpPage = el.dataset.key; render(); },
  "leave-market": () => { game.marketLeave(); render(); },
  "finish-arts": () => { game.finishArtsPick(); render(); },
  "main-skill": (el) => { game.setMainSkill(el.dataset.key); render(); },
  "transfer-mastery": (el) => { game.transferMastery(el.dataset.key, el.dataset.pull === "1"); render(); },
  stand: (el) => { game.battleStand(!!el.dataset.gather); render(); },
  "use-item": (el) => { game.useItem(el.dataset.key); render(); },
  restart: () => {
    closeModalQuietly();
    game.restart();
    render();
  },
  // 로그인 단추는 연결된 계정을 보여 주고 그 계정으로 할지 묻는다(같은 계정으로 다시 로그인할 때만 묻지 않는다)
  "cloud-sign-in": () => cloudTask(async () => {
    const ok = await askAccount();
    if (ok && cloud.pending) openModal("cloud-confirm-modal");
    return ok;
  }, "", loginFailed),
  // 창을 닫으면 묻던 계정을 버리므로(dropTopModal) 닫기 전에 받아 둔다
  "cloud-confirm": () => {
    const status = cloud.pending;
    cloud.pending = null;
    closeModal();
    cloudTask(() => confirmAccount(status), "", loginFailed);
  },
  "cloud-sign-out": () => cloudTask(signOutCloud, "로그아웃했습니다. 이제 기록은 이 기기에만 저장됩니다. 다시 로그인할 때는 연결된 계정을 먼저 보여 드립니다.", () => "로그아웃하지 못했습니다."),
  // 처음 묻는 창. 로그인하지 못하면 창을 다시 열어 까닭을 보이고, 로그인했으면 그 계정으로 할지 같은 창에서 묻는다
  "account-google": async () => {
    closeModal();
    await cloudTask(askAccount, "", loginFailed);
    if (cloud.mode !== "google") openModal("account-modal");
  },
  "account-confirm": async () => {
    closeModal();
    await cloudTask(confirmAccount, "", loginFailed);
    if (cloud.mode !== "google") openModal("account-modal");
  },
  "account-guest": () => { closeModal(); cancelAccount(); chooseGuest(); },
  "cloud-load": () => { closeModal(); cloudTask(restore, "", (error) => (error ? withCode("계정의 기록을 불러오지 못했습니다", codeOf(error)) : "계정에 저장된 기록이 없습니다.")); },
  "cloud-remove": () => { closeModal(); cloudTask(removeCloud, "계정에 저장된 기록을 지웠습니다.", (error) => withCode("기록을 지우지 못했습니다", codeOf(error))); },
  "cloud-resume": () => cloudTask(resumeCloud, "계정 저장을 다시 켰습니다.", (error) => withCode("계정에 저장하지 못했습니다", codeOf(error))),
  "cloud-offer-load": () => { closeModal(); cloudTask(() => restore(cloud.offer.text), "", (error) => withCode("기록을 불러오지 못했습니다", codeOf(error))); },
  "cloud-offer-keep": () => { closeModal(); keepLocal(); },
  leave: () => { shell?.close(); },
};

function closeModalQuietly() {
  ui.modals = [];
  ui.modal = null;
  cloud.note = "";
}

export function installInput() {
  // 그림을 누르면 크게 본다. 그림이 고르기 칸 안에 있어도 고르지 않고 그림만 연다
  document.addEventListener("click", (event) => {
    const art = event.target.closest?.("[data-zoom]");
    if (!art || art.closest(".zoom-view")) return;
    event.preventDefault();
    event.stopPropagation();
    openZoom(art.dataset.zoom, art.dataset.caption || art.alt || "");
  }, true);
  document.addEventListener("click", (event) => {
    const overlay = event.target.classList?.contains("modal-overlay");
    if (overlay) {
      closeModal();
      return;
    }
    const el = event.target.closest("[data-act]");
    if (!el || el.disabled) return;
    actions[el.dataset.act]?.(el);
  });

  document.addEventListener("input", (event) => {
    if (event.target.id === "codex-search") {
      ui.codexQuery = event.target.value;
      refreshCodexList();
    }
  });

  document.addEventListener("change", async (event) => {
    const { target } = event;
    if (target.id === "codex-filter") {
      ui.codexFilter = target.value;
      refreshCodexList();
      return;
    }
    if (target.name === "origin") {
      ui.origin = target.value;
      saveSetup();
      render();
    } else if (target.id === "keep-setup") {
      storage.set("wuxia-keep-setup", target.checked ? "on" : "off");
      if (target.checked) saveSetup();
      else resetSetup();
      render();
    } else if (target.name === "person-gender") {
      ui.person.gender = target.value;
      storage.set("wuxia-person", JSON.stringify(ui.person));
      render();
    } else if (target.name === "trait") {
      if (target.checked) ui.traits.add(target.value);
      else ui.traits.delete(target.value);
      saveSetup();
      render();
    } else if (target.id === "set-speed") {
      storage.set("wuxia-speed", target.value);
    } else if (target.name === "legacy") {
      const index = Number(target.value);
      if (target.checked) ui.legacy.add(index);
      else ui.legacy.delete(index);
      saveSetup();
      render();
    } else if (target.dataset.content) {
      toggleContent(target.dataset.content);
    } else if (target.id === "set-guide") {
      storage.set("wuxia-show-guide", target.checked ? "on" : "off");
    } else if (target.id === "guide-off") {
      storage.set("wuxia-show-guide", target.checked ? "off" : "on");
      const other = document.getElementById("set-guide");
      if (other) other.checked = !target.checked;
    } else if (target.id === "set-art") {
      setArt(target.checked);
      render();
    } else if (target.id === "set-font") {
      storage.set("wuxia-font", target.value);
      document.documentElement.dataset.font = target.value;
    }
  });

  document.addEventListener("input", (event) => {
    if (event.target.id === "person-surname" || event.target.id === "person-given") {
      ui.person[event.target.id === "person-surname" ? "surname" : "given"] = event.target.value;
      storage.set("wuxia-person", JSON.stringify(ui.person));
    }
    if (event.target.id === "set-volume") setVolume(parseInt(event.target.value, 10));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !closeZoom()) closeModal();
  });

  // 앱의 뒤로 가기: 크게 본 그림과 열린 창을 차례로 닫고, 강호행 중이면 떠날지 묻는다
  // 앱 안이면 판 번호를 설정 아래에 적는다. 문의할 때 어느 판인지 알 수 있게 한다
  shell?.version?.().then((version) => { ui.appVersion = version; render(); }).catch(() => {});
  shell?.onBack(() => {
    if (closeZoom()) return;
    if (topModal()) { closeModal(); return; }
    if (game.active && document.getElementById("leave-modal")) { openModal("leave-modal"); return; }
    shell.close();
  });

  window.addEventListener("popstate", () => {
    // 코드에서 닫으며 되돌린 기록은 무시하고, 뒤로 가기를 눌렀을 때만 창을 닫는다
    if (ui.popsToIgnore > 0) {
      ui.popsToIgnore -= 1;
      return;
    }
    dropTopModal();
  });
}

export function applySavedFont() {
  document.documentElement.dataset.font = storage.get("wuxia-font") ?? "normal";
}
