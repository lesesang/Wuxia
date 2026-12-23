// 구글 계정(플레이 게임즈)에 기록을 남기고 불러온다. 앱 안에서만 쓰인다(platform.js의 shell.cloud).
// 앱을 열면 로그인을 확인하고, 로그인되어 있으면 기록(카르마, 강호록, 진행 중인 달)을 남긴 때(saved_at)와 함께 계정에 남긴다.
// 이 기기가 계정과 마지막으로 맞춘 때(wuxia-cloud)보다 나중에 남긴 기록이 계정에 있으면, 계정 이름을 보여 주고 불러올지 묻는다.
import { exportRecords, flushEventLog, importRecords, loadMeta } from "./meta.js";
import { shell } from "./platform.js";
import { storage } from "./storage.js";

const STAMP_KEY = "wuxia-cloud";
const AUTO_SAVE_MS = 5 * 60 * 1000;

/** 화면이 읽는 상태. offer는 불러올지 물을 계정의 기록, note는 마지막 일의 결과 */
export const cloud = { ready: false, signedIn: false, name: "", lastAt: 0, busy: false, offer: null, note: "", error: null };
let redraw = () => {};
let lastText = null;

const api = () => shell?.cloud || null;
const stamp = () => { try { return JSON.parse(storage.get(STAMP_KEY) || "{}")?.at || 0; } catch { return 0; } };
const setStamp = (at) => { cloud.lastAt = at; storage.set(STAMP_KEY, JSON.stringify({ at })); };

/** 이 기기의 기록 한 벌. 남긴 때는 따로 붙인다 */
function localRecords() {
  flushEventLog();
  return exportRecords();
}

/** 계정에 남긴 기록의 요약 */
export function recordSummary(text) {
  try {
    const data = JSON.parse(text);
    return { karma: data.legend?.total_karma ?? 0, runs: data.legend?.runs?.length ?? 0, at: data.saved_at || 0, playing: !!data.save };
  } catch {
    return null;
  }
}

/** 앱을 열 때 한 번 부른다. 플레이 게임즈가 저절로 로그인한 뒤 계정과 맞춘다 */
export async function startCloud(onChange) {
  redraw = onChange;
  if (!api()) return;
  cloud.lastAt = stamp();
  try {
    const status = await api().status();
    if (!status.configured) return;
    cloud.ready = true;
    apply(status);
    redraw();
    if (cloud.signedIn) await reconcile();
  } catch {
    // 인터넷이 없으면 기기의 기록만으로 한다
  }
  // 앱을 내릴 때와 오래 켜 둘 때 남긴다
  shell.onActive?.((active) => { if (!active) saveToCloud().catch(() => {}); });
  setInterval(() => { saveToCloud().catch(() => {}); }, AUTO_SAVE_MS);
}

function apply(status) {
  cloud.signedIn = !!status.signedIn;
  cloud.name = status.name || "";
  // 구글이 준 오류 번호. 로그인하지 못한 까닭을 화면에 적는다
  cloud.error = status.error ?? null;
}

/** 로그인 단추. 플레이 게임즈의 로그인 창을 띄운다 */
export async function signInCloud() {
  if (!api()) return false;
  apply(await api().signIn());
  if (cloud.signedIn) await reconcile();
  return cloud.signedIn;
}

/** 계정의 기록과 이 기기의 기록을 맞춘다 */
async function reconcile() {
  const text = await api().load();
  const remote = text && recordSummary(text);
  if (!remote) { await saveToCloud(true); return; }
  if (remote.at > stamp()) { cloud.offer = { text, ...remote }; redraw(); return; }
  await saveToCloud();
}

/** 계정에 남긴다. force가 아니면 바뀐 것이 있을 때만 */
export async function saveToCloud(force = false) {
  if (!api() || !cloud.signedIn || cloud.offer) return false;
  const records = localRecords();
  if (!force && records === lastText) return false;
  const at = Date.now();
  const data = JSON.stringify({ ...JSON.parse(records), saved_at: at });
  const meta = loadMeta();
  await api().save(data, `카르마 ${meta.total_karma}, 강호행 ${meta.runs.length}번`);
  lastText = records;
  setStamp(at);
  redraw();
  return true;
}

/** 계정의 기록으로 이 기기의 기록을 바꾸고 다시 연다 */
export async function restore(text = null) {
  const data = text || await api().load();
  if (!data || !importRecords(data)) return false;
  setStamp(recordSummary(data)?.at || Date.now());
  cloud.offer = null;
  await storage.settled();
  location.reload();
  return true;
}

/** 묻는 창에서 불러오지 않기로 했을 때. 다시 묻지 않고, 이 기기에서 기록이 바뀌면 그때 계정에 남긴다 */
export function keepLocal() {
  if (cloud.offer) setStamp(cloud.offer.at);
  cloud.offer = null;
  lastText = localRecords();
  redraw();
}

export async function removeCloud() {
  if (!api() || !cloud.signedIn) return;
  await api().remove();
  lastText = null;
  setStamp(0);
  redraw();
}
