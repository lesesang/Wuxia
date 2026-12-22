// 구글 계정(플레이 게임즈)에 기록을 남기고 불러온다. 앱 안에서만 쓰인다(platform.js의 shell.cloud).
// 남기는 것은 설정의 기록 옮기기와 같은 기록(카르마, 강호록, 진행 중인 달)이고, 남긴 때(saved_at)를 함께 적는다.
// 이 기기가 마지막으로 계정과 맞춘 때를 기억해 두고(wuxia-cloud), 그 뒤에 다른 기기가 남긴 기록이 있으면 불러올지 묻는다.
import { exportRecords, flushEventLog, importRecords, loadCheckpoint, loadMeta } from "./meta.js";
import { shell } from "./platform.js";
import { storage } from "./storage.js";

const STAMP_KEY = "wuxia-cloud";
const AUTO_SAVE_MS = 5 * 60 * 1000;

/** 화면이 읽는 상태. offer는 불러올지 물을 계정의 기록 */
export const cloud = { ready: false, signedIn: false, name: "", lastAt: 0, busy: false, offer: null, error: false };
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

/** 기록의 요약. 묻는 창에 보인다 */
export function recordSummary(text) {
  try {
    const data = JSON.parse(text);
    return { karma: data.legend?.total_karma ?? 0, runs: data.legend?.runs?.length ?? 0, at: data.saved_at || 0, playing: !!data.save };
  } catch {
    return null;
  }
}
export const localSummary = () => ({ karma: loadMeta().total_karma, runs: loadMeta().runs.length, at: cloud.lastAt, playing: !!loadCheckpoint() });

const fresh = () => { const m = loadMeta(); return !m.total_karma && !m.runs.length && !loadCheckpoint(); };

/** 앱을 열 때 한 번 부른다. 로그인되어 있으면 계정과 맞춘다 */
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
    cloud.error = true;
  }
  // 앱을 내릴 때와 오래 켜 둘 때 남긴다
  shell.onActive?.((active) => { if (!active) saveToCloud().catch(() => {}); });
  setInterval(() => { saveToCloud().catch(() => {}); }, AUTO_SAVE_MS);
}

function apply(status) {
  cloud.signedIn = !!status.signedIn;
  cloud.name = status.name || "";
}

export async function signInCloud() {
  if (!api()) return;
  apply(await api().signIn());
  if (cloud.signedIn) await reconcile();
}

/** 계정의 기록과 이 기기의 기록을 맞춘다 */
async function reconcile() {
  const text = await api().load();
  const remote = text && recordSummary(text);
  if (!remote) { await saveToCloud(true); return; }
  if (fresh()) { await restore(text); return; }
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

/** 묻는 창에서 이 기기의 기록을 남기기로 했을 때 */
export async function keepLocal() {
  cloud.offer = null;
  await saveToCloud(true);
}

export async function removeCloud() {
  if (!api() || !cloud.signedIn) return;
  await api().remove();
  lastText = null;
  setStamp(0);
  redraw();
}
