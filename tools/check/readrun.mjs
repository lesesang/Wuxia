// 봇이 걷는 한 판을 화면의 글 그대로 받아 적는다. 되풀이되는 문장이나 앞뒤가 어긋나는 흐름을 읽어 찾을 때 쓴다
//   node tools/check/readrun.mjs 출신 강호 씨앗 > 기록.txt
//   GENDER=여 STYLE="탐색 위주" MANOR=1 node tools/check/readrun.mjs ...   (여성, 걷는 방식, 장원을 연 판)
//   BASE=첫판이면 자질과 기틀 없이 시작한다. 마지막 결전은 합까지 받아 적는다
import { play, unlockAll, ALL_UPGRADES } from "../simulate.js";
import { DB } from "../../www/js/data.js";
import { rng } from "../../www/js/rng.js";
import { eventView } from "../../www/js/events.js";
import { personalize, getYear, getMonth } from "../../www/js/rules.js";
const [origin = "무림초출", world = "강호", seed = "1"] = process.argv.slice(2);
// 게임은 rng.random을 쓰므로 둘 다 같은 씨앗으로 돌린다. 같은 씨앗이면 같은 판이 나온다
let s = (Number(seed) * 2654435761) >>> 0;
Math.random = rng.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
unlockAll();
const { loadMeta, saveMeta } = await import("../../www/js/meta.js");
if (process.env.MANOR) {
  const m = loadMeta();
  m.manor = Object.fromEntries(Object.keys(DB.karma.manor.wings).map((k) => [k, 2]));
  m.manor_gate = DB.karma.manor.gate.costs[0];
  m.total_karma = Math.max(m.total_karma, DB.karma.manor.need_total);
  saveMeta(m);
}
const out = [];
let lastLog = "", lastEvent = null, lastTurn = 0;
const P = (p, t) => personalize(t, { ...p.person, sectWord: "사문" });
let lastGame = null;
const observe = (g) => {
  lastGame = g;
  const p = g.player;
  if (p.turn !== lastTurn) { out.push(`\n── ${getYear(p.turn)}년차 ${getMonth(p.turn)}월 (${p.turn}달) ${p.realm} 명성 ${p.fame}`); lastTurn = p.turn; }
  if (g.event && g.event.key !== lastEvent) {
    lastEvent = g.event.key;
    const v = eventView(p, g.event.key);
    out.push(`[사건 ${g.event.key}] ${v.title || ""}\n  ${P(p, v.text || "")}\n  선택지: ${v.choices.filter((c) => !c.locked).map((c) => P(p, c.label)).join(" / ")}`);
  }
  if (!g.event) lastEvent = null;
  // 마지막 결전은 합과 막간까지 받아 적는다
  if (g.battle?.isFinal) {
    const log = g.log.join("\n");
    if (log !== lastLog) { const prev = lastLog.split("\n"); for (const l of g.log.filter((l, i) => prev[i] !== l)) out.push("  » " + P(p, l)); lastLog = log; }
  }
  if (!g.battle) {
    const log = g.log.join("\n");
    if (log !== lastLog) {
      const prev = lastLog.split("\n");
      const fresh = g.log.filter((l, i) => prev[i] !== l);
      for (const l of fresh) out.push("  · " + P(p, l));
      lastLog = log;
    }
  }
};
const FIRST = process.env.BASE === "첫판";
const r = play({ origin, world, style: (process.env.STYLE || "섞어서").replace(/_/g, " "), person: { gender: process.env.GENDER || "남" }, total: FIRST ? 0 : 120, traits: FIRST ? [] : ["천생근골"], upgrades: FIRST ? {} : { 강골: 2, 혜안: 2, 원기: 2, 명경: 2, 감각: 2 }, observe });
// 끝나는 순간의 기록(쓰러진 싸움, 결말 직전의 문장)도 받아 적는다
if (lastGame) observe(lastGame);
out.push(`\n== 끝: ${r.ending} ${r.player.turn}달 ${r.player.realm} 성별 ${r.player.person?.gender} 장원 ${r.player.manor ? "있음" : "없음"}`);
console.log(out.join("\n"));
