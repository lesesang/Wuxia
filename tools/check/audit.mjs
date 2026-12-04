// 사건 검증: 사건 형식 검사(validateEvents), 없는 자질이나 무공, 물건, 적을 가리키는 참조, 세우기만 하거나 세우지 않는 깃발,
// 쓰이지 않는 적과 물건, 얻을 길 없는 무공, 계열별 공격 무공 수를 본다. 문제가 있으면 1로 끝난다. 요구 조건과 효과의 쓰임 수, 장별 사건 수는 참고로 찍는다.
//   node tools/check/audit.mjs
import {readFileSync} from "node:fs";
import {loadData,DB} from "../../www/js/data.js";
import {validateEvents,validateChains} from "../../www/js/events.js";
await loadData(async n=>JSON.parse(readFileSync(`${decodeURIComponent(new URL("../../", import.meta.url).pathname)}www/data/${n}.json`,"utf8")));
let bad=0;const warn=(...a)=>{bad++;console.log(...a)};
const vErr=[...(validateEvents?.()||[]),...(validateChains?.()||[])];
if(vErr.length)warn("사건 형식 오류",vErr.length,vErr.slice(0,20));
const setFlags=new Map(), useFlags=new Map();
const add=(m,k,w)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(w)};
const probs=[];
const refs={skill:new Set(),item:new Set(),enemy:new Set(),trait:new Set()};
function scan(n,w){
  if(Array.isArray(n))return n.forEach(x=>scan(x,w));
  if(!n||typeof n!=="object")return;
  for(const[k,v]of Object.entries(n)){
    if(k==="flags"&&Array.isArray(v))v.forEach(f=>add(setFlags,f,w));
    if(k==="flag"&&typeof v==="string")add(useFlags,v,w);
    if(k==="no_flag"&&typeof v==="string")add(useFlags,v,w);
    if(k==="flags_any"||k==="flags_all"){(v||[]).forEach(f=>add(useFlags,f,w))}
    if(k==="trait"&&typeof v==="string"&&!DB.traits[v])probs.push(["없는 자질",v,w]);
    if(k==="origin"&&typeof v==="string"&&!DB.origins.origins[v]&&!["origin"].includes(v))probs.push(["없는 출신",v,w]);
    if((k==="skill"||k==="no_skill")&&typeof v==="string"&&!DB.skills[v])probs.push(["없는 무공",v,w]);
    if((k==="item"||k==="equip"||k==="consume_item"||k==="has_item")&&typeof v==="string"&&!DB.market[v])probs.push(["없는 물건",k,v,w]);
    if(k==="battle"&&typeof v==="string"&&!DB.enemies[v])probs.push(["없는 적",v,w]);
    if(k==="unlocked"&&!DB.karma.content[v])probs.push(["없는 인연",v,w]);
    scan(v,w);
  }
}
for(const[k,e]of Object.entries(DB.events))scan(e,"ev:"+k);
for(const[k,e]of Object.entries(DB.enemies))scan(e,"en:"+k);
scan(DB.endings,"endings");scan(DB.fortunes,"fortunes");
if(probs.length)warn("없는 것을 가리키는 참조",probs);
const onlySet=[...setFlags.keys()].filter(f=>!useFlags.has(f)),neverSet=[...useFlags.keys()].filter(f=>!setFlags.has(f));
if(onlySet.length)console.log("세우기만 하는 깃발(결말 문장이나 코드에서 읽는지 볼 것)",onlySet.length,onlySet.join(" "));
if(neverSet.length)warn("세우지 않는데 요구하는 깃발",neverSet.map(f=>f+":"+useFlags.get(f)[0]).join(" "));
// 요구 키 종류
const reqKeys=new Map();function rq(n){if(Array.isArray(n))return n.forEach(rq);if(!n||typeof n!=="object")return;for(const[k,v]of Object.entries(n)){if(k==="requires"&&v&&typeof v==="object")for(const a of Object.keys(v))reqKeys.set(a,(reqKeys.get(a)||0)+1);rq(v)}}
rq(DB.events);console.log("요구 조건의 쓰임",[...reqKeys].join(" "));
const eff=new Map();function ef(n){if(Array.isArray(n))return n.forEach(ef);if(!n||typeof n!=="object")return;for(const[k,v]of Object.entries(n)){if(k==="effects"&&v&&!Array.isArray(v))for(const a of Object.keys(v))eff.set(a,(eff.get(a)||0)+1);ef(v)}}
ef(DB.events);ef(DB.enemies);console.log("효과의 쓰임",[...eff].join(" "));
// 적이 사건에서 쓰이는데 장 범위
// 게임 코드가 직접 부르는 적(천마 같은)도 쓰이는 것으로 친다
const CODE=["game.js","battle.js","events.js","rules.js"].map(f=>readFileSync(decodeURIComponent(new URL("../../", import.meta.url).pathname)+"www/js/"+f,"utf8")).join("\n");
const unusedEnemies=Object.keys(DB.enemies).filter(k=>!JSON.stringify(DB.events).includes(`"${k}"`)&&!(DB.enemies[k].chapters||[]).length&&!CODE.includes(`"${k}"`));
if(unusedEnemies.length)warn("쓰이지 않는 적",unusedEnemies);
// 출신 이야기는 그 출신의 무공과 병기를 키가 아니라 계열과 출신으로 골라 준다(style_skill, style_weapon, style_gear의 origin)
const EVJ=JSON.stringify(DB.events);
const byOrigin=(o)=>o&&new RegExp(`"style_(skill|weapon|gear)":\\{[^}]*"origin":"${o}"`).test(EVJ);
const allJ=JSON.stringify(DB.events)+JSON.stringify(DB.enemies)+JSON.stringify(DB.fortunes)+JSON.stringify(DB.karma)+JSON.stringify(DB.traits)+JSON.stringify(DB.origins);
const unusedItems=(Object.keys(DB.market).filter(k=>!(DB.market[k].markets||[]).length&&!byOrigin(DB.market[k].origin)&&!allJ.includes(`"${k}"`)&&!readFileSync(decodeURIComponent(new URL("../../", import.meta.url).pathname) + "www/js/events.js","utf8").includes(k)));
const noWay=(Object.keys(DB.skills).filter(k=>{const s=JSON.stringify(k);return !byOrigin(DB.skills[k].origin)&&!allJ.includes(s)&&!Object.values(DB.market).some(i=>i.effects?.some(e=>e.skill===k))&&!Object.values(DB.sects).some(x=>JSON.stringify(x).includes(s))&&!readFileSync(decodeURIComponent(new URL("../../", import.meta.url).pathname) + "www/js/events.js","utf8").includes(k)}));
// 문파 무공 등
// 무기 계열마다 같아야 하는 공격 무공 수. 외전 출신의 무공은 세지 않는다
const SIDE=new Set(DB.origins.side_order);
const cats={};for(const[k,s]of Object.entries(DB.skills))if(s.type==="공격무공"&&!SIDE.has(s.origin)){cats[s.category]=(cats[s.category]||0)+1}
if(unusedItems.length)warn("쓰이지 않는 물건",unusedItems);
if(noWay.length)warn("얻을 길 없는 무공",noWay);
if(new Set(Object.values(cats)).size!==1)warn("계열별 공격 무공 수가 다르다(외전 출신 무공 뺌)",cats);
// 장별 사건 수와 계열
const ch={1:0,2:0,3:0,4:0,5:0};for(const e of Object.values(DB.randomEvents))for(const c of e.chapters||[])ch[c]++;console.log("장별 무작위 사건",ch);
// 사건 형태 이상
for(const[k,e]of Object.entries(DB.events)){
 if(!e.title||!e.text)warn("제목본문없음",k);
 for(const c of e.choices||[]){if(!c.label)warn("라벨없음",k);if(!c.outcomes?.length)warn("결과없음",k,c.label);
  for(const o of c.outcomes||[])if(!o.text)warn("결과문장없음",k,c.label)}
 // 같은 이름의 선택지는 조건까지 같을 때만 문제다(서로 다른 조건 아래 같은 말을 쓰는 것은 괜찮다)
 const labels=(e.choices||[]).map(c=>c.label+"|"+JSON.stringify(c.requires||null));if(new Set(labels).size!==labels.length)warn("같은 라벨",k);
 for(const v of e.variants||[]){if(!v.requires)warn("조건없는변형",k);if(!v.text&&!v.choices)warn("빈변형",k)}
}
console.log(bad?`문제 ${bad}가지`:"깨끗");
if(bad)process.exitCode=1;
