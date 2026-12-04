// 게임 데이터(JSON) 저장소. 시작할 때 한 번 읽어 DB에 넣는다.
export const DB = {};

const FILES = ["skills", "enemies", "market", "traits", "sects", "flavor", "fortunes", "origins",
  "chapters", "realms", "endings", "balance", "karma", "companions", "difficulty", "events_chains", "events_story", "events_random", "events_sect", "events_jianghu",
  "events_action", "events_deep", "events_side", "events_manor", "art"];

// 늦게 받아도 되는 파일과, 받기 전에 그 자리에 둘 빈 모양. 외전의 사건은 외전을 고르거나 강호록을 열 때만 쓴다
const LATE = { events_side: () => ({ story: {}, random: {} }) };

/** read(파일이름)은 해당 JSON 내용을 돌려주는 비동기 함수. defer에 적은 파일은 빈 모양으로 두고 나중에 loadLate로 받는다 */
export async function loadData(read, { defer = [] } = {}) {
  const names = FILES.filter((name) => !defer.includes(name));
  const results = await Promise.all(names.map((name) => read(name)));
  names.forEach((name, i) => { DB[name] = results[i]; });
  for (const name of defer) DB[name] = LATE[name]();
  DB.lateReady = !defer.length;
  buildDB();
}

let lateLoad = null;
/** 미뤄 둔 파일을 받아 자료를 다시 엮는다. 이미 받았으면 바로 끝난다 */
export function loadLate(read) {
  if (DB.lateReady) return Promise.resolve();
  lateLoad ||= Promise.all(Object.keys(LATE).map((name) => read(name)))
    .then((results) => {
      Object.keys(LATE).forEach((name, i) => { DB[name] = results[i]; });
      buildDB();
      DB.lateReady = true;
    })
    .catch((error) => { lateLoad = null; throw error; });
  return lateLoad;
}

/** 읽어 둔 파일로 사건 목록과 숨은 특성을 엮는다. 몇 번을 다시 엮어도 결과가 같다 */
function buildDB() {
  // 외전의 줄거리와 외전에서만 만나는 사건
  DB.storyEvents = { ...DB.events_story, ...DB.events_side.story };
  for (const event of Object.values(DB.events_side.random)) if (!event.requires?.origin) event.side = true;
  // 수련, 운기, 요양 중의 사건(action)과 깊은 강호의 사건도 여기에 함께 둔다. 탐색에는 action 사건이 나오지 않는다
  DB.randomEvents = { ...DB.events_random, ...DB.events_sect, ...DB.events_jianghu, ...DB.events_action, ...DB.events_deep, ...DB.events_side.random, ...DB.events_manor };
  for (const event of Object.values(DB.events_manor)) event.manor_event = true;
  // 천마봉의 결전을 준비하는 일은 본편에서만 일어난다
  const MAIN_ONLY = /boss_weaken|천마봉|초대장|결전/;
  for (const event of Object.values(DB.randomEvents)) if (!event.side && MAIN_ONLY.test(JSON.stringify(event))) event.main_only = true;
  DB.events = { ...DB.storyEvents, ...DB.randomEvents };
  // 연계 인카운터: 첫 편만 탐색에 나오고 나머지는 정해진 달에 찾아온다
  DB.chains = {};
  for (const [id, chain] of Object.entries(DB.events_chains)) {
    const keys = chain.steps.map((_, i) => `연계_${id}_${i}`);
    DB.chains[id] = {
      title: chain.title, keys, gaps: chain.steps.map((s) => s.gap),
      span: chain.steps.reduce((sum, s) => sum + s.gap, 0),
    };
    chain.steps.forEach((step, i) => {
      const { gap, ...event } = step;
      const entry = { ...event, chain: { id, index: i, total: keys.length } };
      if (i === 0) {
        entry.chapters = chain.chapters;
        if (chain.requires) entry.requires = chain.requires;
        if (MAIN_ONLY.test(JSON.stringify(chain))) entry.main_only = true;
        DB.randomEvents[keys[i]] = entry;
      }
      DB.events[keys[i]] = entry;
    });
  }
  // 한 사건 안의 다음 장면. 그 사건의 키 뒤에 장면 이름을 붙인다. 탐색에는 나오지 않는다
  for (const [key, event] of Object.entries({ ...DB.events })) {
    for (const [scene, body] of Object.entries(event.parts || {})) {
      DB.events[`${key}:${scene}`] = { title: event.title, ...body, scene_of: key };
    }
  }
  // 경지 특전도 숨은 특성으로 적용한다
  for (const [realm, perk] of Object.entries(DB.realms.perks)) {
    DB.traits[`경지_${realm}`] = { name: perk.name, desc: perk.desc, hidden: true, effects: perk.effects };
    // 더 높은 경지에 오르면 지난 경지의 특전도 깊어진다
    for (const [next, growth] of Object.entries(perk.growth || {})) {
      DB.traits[`경지_${realm}_${next}`] = { name: perk.name, desc: growth.desc, hidden: true, effects: growth.effects };
    }
  }
  // 기틀과 누적 보상은 숨은 특성으로 등록해 특성과 같은 방식으로 적용한다
  for (const [key, upgrade] of Object.entries(DB.karma.upgrades)) {
    upgrade.costs.forEach((_, i) => {
      DB.traits[`환생_${key}_${i + 1}`] = { name: upgrade.name, desc: upgrade.desc, hidden: true, effects: upgrade.effects };
    });
  }
  for (const [key, item] of Object.entries(DB.karma.provisions)) {
    DB.traits[`채비_${key}`] = { name: item.name, desc: item.desc, hidden: true, effects: item.effects };
  }
  // 깊은 강호에서는 기량이 조금 더디게 오른다. 숨은 특성으로 적용한다
  for (const [key, level] of Object.entries(DB.difficulty.levels)) {
    if (!level.growth) continue;
    DB.traits[`강호_${key}`] = { name: level.name, desc: level.desc, hidden: true,
      effects: ["external", "internal", "martial", "mind"].map((stat) => ({ type: "growth_rate", stat, percent: level.growth })) };
  }
  // 한 길의 단계를 처음 넘을 때 얻는 깨달음도 숨은 특성으로 적용한다
  for (const [side, path] of Object.entries(DB.balance.paths)) {
    path.steps.forEach((step, i) => { DB.traits[`길_${side}_${i + 1}`] = { ...step, path: path.name, hidden: true }; });
  }
  for (const reward of DB.karma.rewards) {
    DB.traits[`누적_${reward.at}`] = { name: reward.name, desc: reward.desc, hidden: true, effects: reward.effects };
  }
}

async function fetchData(name) {
  const response = await fetch(`data/${name}.json`);
  if (!response.ok) throw new Error(`데이터를 읽지 못했습니다: ${name}`);
  return response.json();
}

/** 브라우저에서는 외전의 사건을 미뤄 두고 첫 화면부터 띄운다 */
export function loadDataInBrowser() {
  return loadData(fetchData, { defer: Object.keys(LATE) });
}

/** 외전의 사건이 필요할 때 부른다. 첫 화면을 그린 뒤 미리 받아 두므로 보통은 이미 끝나 있다 */
export const ensureLateData = () => loadLate(fetchData);
