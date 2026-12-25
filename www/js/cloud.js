// 구글 계정(플레이 게임즈)에 기록을 남기고 불러온다. 앱 안에서만 쓰인다(platform.js의 shell.cloud).
// 앱을 열면 로그인을 확인하고, 계정의 기록과 맞춘 뒤에야 이 기기의 기록(카르마, 강호록, 진행 중인 달)을 남긴 때(saved_at), 이름(save_id)과 함께 남긴다.
// 이 기기는 마지막으로 보거나 남긴 계정의 기록 이름(wuxia-cloud의 seen)을 둔다. 계정의 기록이 그 기록이 아니면(그사이 다른 기기가 남겼으면)
// 내용이 같지 않은 한 계정 이름을 보여 주고 불러올지 묻는다. 기기의 시계는 서로 어긋날 수 있어 남긴 때로 가리지 않는다(이름이 없는 예전 기록만 때로 가린다).
// 남길 때도 계정의 기록이 그 기록일 때만 덮어쓰고(PlayGamesPlugin.save의 expect), 앱으로 돌아올 때마다 계정의 기록을 다시 살핀다.
// 계정의 기록을 지우면 이 기기에서는 다시 남기기를 고를 때까지 남기지 않는다(wuxia-cloud의 off).
// 처음 연 사람에게는 구글 계정으로 할지 로그인 없이 할지 묻고(wuxia-cloud의 mode), 구글 계정으로 했으면 로그아웃할 때까지
// 앱을 열 때마다 로그인한다. 플레이 게임즈에는 로그아웃도 계정 고르기도 없어서(계정은 기기 설정에서 바꾼다),
// 로그아웃은 이 게임이 계정을 쓰지 않게 하는 것이고, 로그인 단추를 누르면 연결된 계정을 보여 주고 그 계정으로 할지 묻는다(pending).
// 이 기기가 맞춘 계정(wuxia-cloud의 who)과 다른 계정으로 로그인하면, 그 계정과는 처음 맞추는 것으로 본다.
// 앱을 열 때와 앱으로 돌아올 때마다 로그인한 계정을 다시 살펴, 그사이 기기 설정에서 계정을 바꿨으면 쓰기 전에 그 계정으로 할지 묻는다.
// 그 계정으로 하면 새 계정과 처음부터 맞추고, 그만두면 로그아웃한다.
import { exportRecords, flushEventLog, importRecords, loadMeta } from "./meta.js";
import { shell } from "./platform.js";
import { storage } from "./storage.js";

const STAMP_KEY = "wuxia-cloud";
const AUTO_SAVE_MS = 5 * 60 * 1000;

/**
 * 화면이 읽는 상태. mode는 고른 방식("google", "guest", 아직 고르지 않았으면 ""), signedIn은 플레이 게임즈에 로그인되었는지,
 * synced는 이번에 연 뒤 계정과 맞췄는지, offer는 불러올지 물을 계정의 기록, off는 이 기기에서 남기기를 멈췄는지,
 * note는 마지막 일의 결과, error는 구글이 준 오류 번호
 */
export const cloud = { ready: false, mode: "", signedIn: false, name: "", id: "", lastAt: 0, off: false, synced: false, busy: false, offer: null, pending: null, note: "", error: null };
/** 구글 계정으로 하기로 했고 로그인되어 있다 */
export const linked = () => cloud.mode === "google" && cloud.signedIn;
/** 처음 열어서 어떻게 할지 물어야 한다 */
export const askMode = () => cloud.ready && !cloud.mode;
let bridge = null;
let redraw = () => {};
let reopen = () => location.reload();
let lastText = null;
let queue = Promise.resolve();

const api = () => bridge?.cloud || null;
function readStamp() {
  try {
    const data = JSON.parse(storage.get(STAMP_KEY) || "{}");
    const at = Number(data?.at) || 0;
    const mode = ["google", "guest"].includes(data?.mode) ? data.mode : "";
    // 계정 선택이 생기기 전에 계정에 남긴 적이 있으면 구글 계정을 고른 것으로 본다(PlayGamesPlugin.chosen과 같게)
    const text = (v) => (typeof v === "string" ? v : "");
    return { at, off: !!data?.off, mode: mode || (at > 0 ? "google" : ""), who: text(data?.who), seen: text(data?.seen) };
  } catch {
    return { at: 0, off: false, mode: "", who: "", seen: "" };
  }
}
function writeStamp(change) {
  const next = { ...readStamp(), ...change };
  cloud.lastAt = next.at;
  cloud.off = next.off;
  cloud.mode = next.mode;
  storage.set(STAMP_KEY, JSON.stringify(next));
}

/** 거절에 붙은 구글의 오류 번호 */
export function codeOf(error) {
  const code = parseInt(error?.code, 10);
  return Number.isFinite(code) ? code : null;
}

// 구글이 로그인이 필요하다고 답하는 번호(CommonStatusCodes.SIGN_IN_REQUIRED)
const SIGN_IN_REQUIRED = 4;

/** 계정과 주고받는 일은 하나씩 차례로 한다. 그사이 로그인이 풀렸으면 풀린 것으로 보인다 */
function inTurn(task) {
  const run = queue.then(task, task).catch((error) => {
    if (codeOf(error) === SIGN_IN_REQUIRED && cloud.signedIn) {
      cloud.signedIn = false;
      cloud.synced = false;
      redraw();
    }
    throw error;
  });
  queue = run.catch(() => {});
  return run;
}

/** 남길 때마다 붙이는 이름 */
function newSaveId() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  } catch {
    // 아래의 이름을 쓴다
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 이 기기의 기록 한 벌. 남긴 때와 이름은 따로 붙인다 */
function localRecords() {
  flushEventLog();
  return exportRecords();
}

/** 계정에 남긴 기록의 요약. 게임 기록이 아니면 null */
export function recordSummary(text) {
  try {
    const data = JSON.parse(text);
    if (data?.format !== "wuxia-records") return null;
    return {
      karma: data.legend?.total_karma ?? 0, runs: data.legend?.runs?.length ?? 0, at: Number(data.saved_at) || 0,
      playing: !!data.save, id: typeof data.save_id === "string" ? data.save_id : "",
    };
  } catch {
    return null;
  }
}

/** 계정의 기록이 이 기기의 기록과 같은지. 남긴 때와 이름은 빼고 견준다 */
function sameRecords(text, local) {
  try {
    const remote = JSON.parse(text);
    delete remote.saved_at;
    delete remote.save_id;
    return JSON.stringify(remote) === JSON.stringify(JSON.parse(local));
  } catch {
    return false;
  }
}

/**
 * 계정의 기록을 살핀다. 비었거나, 이 기기가 마지막으로 보거나 남긴 그 기록이거나, 내용이 같으면 맞춘 것으로 하고 true.
 * 그사이 다른 기기가 남긴 기록이면 불러올지 물을 것으로 두고 false
 */
function judge(text) {
  const remote = text ? recordSummary(text) : null;
  if (!remote) return true;
  const stamp = readStamp();
  const local = localRecords();
  if (sameRecords(text, local)) {
    writeStamp({ seen: remote.id, at: remote.at || stamp.at });
    lastText = local;
    return true;
  }
  if (remote.id ? remote.id === stamp.seen : remote.at <= stamp.at) {
    writeStamp({ seen: remote.id });
    return true;
  }
  cloud.offer = { text, ...remote };
  cloud.synced = false;
  redraw();
  return false;
}

function apply(status) {
  cloud.signedIn = !!status.signedIn;
  cloud.name = status.name || "";
  cloud.error = status.error ?? null;
  const id = cloud.signedIn ? String(status.id || "") : "";
  if (!id || id === cloud.id) return;
  cloud.id = id;
  const { who } = readStamp();
  if (who === id) return;
  if (!who) {
    writeStamp({ who: id });
    return;
  }
  // 다른 계정이다. 그 계정과는 처음 맞추고, 지난 계정에서 멈춘 것도 풀린다
  writeStamp({ who: id, at: 0, off: false, seen: "" });
  cloud.synced = false;
  cloud.offer = null;
  lastText = null;
}

/** 플레이 게임즈가 알려 온 계정을 받는다. 구글 계정으로 하던 기기에 이 기기가 맞춰 온 계정이 아닌 계정이 왔으면 쓰지 않고 묻는다 */
function arrive(status) {
  const { who } = readStamp();
  const id = String(status?.id || "");
  if (cloud.mode === "google" && status?.signedIn && id && who && id !== who) {
    cloud.pending = { ...status, changed: true };
    cloud.signedIn = false;
    cloud.synced = false;
    cloud.offer = null;
    return;
  }
  apply(status);
}

/**
 * 앱을 열 때 한 번 부른다. 플레이 게임즈가 저절로 로그인한 뒤 계정과 맞춘다.
 * options.bridge와 options.reopen은 시험에서 앱 다리와 다시 열기를 바꿔 끼울 때 쓴다.
 */
export async function startCloud(onChange, options = {}) {
  Object.assign(cloud, { ready: false, mode: "", signedIn: false, name: "", id: "", synced: false, busy: false, offer: null, pending: null, note: "", error: null });
  redraw = onChange;
  bridge = options.bridge === undefined ? shell : options.bridge;
  if (options.reopen) reopen = options.reopen;
  lastText = null;
  queue = Promise.resolve();
  if (!api()) return;
  writeStamp({});
  try {
    const status = await api().status();
    if (!status.configured) return;
    cloud.ready = true;
    arrive(status);
  } catch {
    return;
  }
  redraw();
  // 구글 계정으로 하기로 했는데 저절로 로그인되지 않았으면 한 번 로그인 창을 띄운다
  if (cloud.mode === "google" && !cloud.signedIn && !cloud.pending) {
    try {
      arrive(await api().signIn());
    } catch {
      // 로그인하지 못하면 설정에 로그인 단추가 남는다
    }
    redraw();
  }
  await sync().catch(() => {});
  // 앱을 내릴 때 남기고, 돌아오면 못 맞춘 것을 다시 맞춘다. 오래 켜 두면 틈틈이 남긴다
  bridge.onActive?.((active) => (active ? refresh() : saveToCloud()).catch(() => {}));
  if (options.timer !== false) setInterval(() => { (cloud.synced ? saveToCloud() : sync()).catch(() => {}); }, AUTO_SAVE_MS);
}

/** 앱이 앞으로 돌아왔을 때. 그사이 로그인되었거나, 기기 설정에서 계정을 바꿨거나, 인터넷이 돌아왔을 수 있다 */
async function refresh() {
  if (cloud.mode !== "google" || cloud.pending) return;
  const before = `${cloud.signedIn}:${cloud.id}:${cloud.name}`;
  arrive(await api().status());
  if (cloud.pending || `${cloud.signedIn}:${cloud.id}:${cloud.name}` !== before) redraw();
  if (!cloud.signedIn) return;
  // 그사이 다른 기기에서 남겼을 수 있어 맞춘 뒤에도 다시 살핀다
  await sync(true);
}

/** 계정의 기록과 이 기기의 기록을 맞춘다. 맞추기 전에는 계정에 남기지 않는다. recheck면 맞춘 뒤에도 다시 살핀다 */
async function sync(recheck = false) {
  if (!linked() || cloud.offer || cloud.off || (cloud.synced && !recheck)) return;
  const ok = await inTurn(async () => judge(await api().load()));
  if (!ok || !linked() || cloud.off) return;
  cloud.synced = true;
  await saveToCloud();
}

/**
 * 로그인 단추(처음 묻는 창의 구글 계정으로 시작과 설정의 로그인). 플레이 게임즈의 로그인 창을 띄운다. 로그인하지 못하면 false.
 * 플레이 게임즈는 기기에 연결된 계정으로 묻지 않고 로그인하므로, 이 기기가 맞춰 온 그 계정이 아니면 바로 쓰지 않고
 * 그 계정으로 할지 물을 것으로 둔다(cloud.pending). 화면은 묻는 창을 띄우고 confirmAccount나 cancelAccount를 부른다
 */
export async function askAccount() {
  if (!api()) return false;
  cloud.pending = null;
  const status = await api().signIn();
  if (!status?.signedIn) {
    apply(status || {});
    redraw();
    return false;
  }
  const { mode, who } = readStamp();
  const id = String(status.id || "");
  // 구글 계정으로 하던 중에 로그인이 풀려 같은 계정으로 다시 로그인했으면 묻지 않고 이어 간다
  if (mode === "google" && id && id === who) return adopt(status);
  cloud.pending = { ...status, changed: !!(who && id && id !== who) };
  cloud.error = null;
  redraw();
  return true;
}

/** 묻는 창에서 그 계정으로 하기로 했을 때. 창을 먼저 닫는 화면은 닫기 전에 받아 둔 계정을 넘긴다 */
export async function confirmAccount(status = cloud.pending) {
  if (!status) return false;
  return adopt(status);
}

/** 묻는 창에서 그만두었을 때. 계정을 쓰지 않는다. 구글 계정으로 하던 기기면 로그아웃한다(다음에 열 때 그 계정으로 저절로 로그인하지 않게) */
export function cancelAccount() {
  if (!cloud.pending) return;
  cloud.pending = null;
  if (cloud.mode === "google") {
    writeStamp({ mode: "guest" });
    cloud.synced = false;
    cloud.offer = null;
    lastText = null;
  }
  redraw();
}

async function adopt(status) {
  cloud.pending = null;
  apply(status);
  writeStamp({ mode: "google" });
  redraw();
  await sync();
  return true;
}

/** 묻지 않고 바로 로그인한다(시험과 예전 부름). 묻는 창을 띄울 수 없는 곳에서만 쓴다 */
export async function signInCloud() {
  if (!(await askAccount())) return false;
  return cloud.pending ? confirmAccount() : true;
}

/** 처음 묻는 창에서 로그인 없이 시작 */
export function chooseGuest() {
  writeStamp({ mode: "guest" });
  redraw();
}

/** 로그아웃. 마지막으로 계정에 남기고, 이 기기에서는 다시 로그인할 때까지 계정을 쓰지 않는다 */
export async function signOutCloud() {
  if (linked()) await saveToCloud().catch(() => {});
  writeStamp({ mode: "guest" });
  cloud.synced = false;
  cloud.offer = null;
  cloud.pending = null;
  lastText = null;
  redraw();
  return true;
}

/** 계정에 남긴다. force가 아니면 바뀐 것이 있을 때만. 계정과 맞추기 전이나 묻는 중, 멈춘 동안에는 남기지 않는다 */
export function saveToCloud(force = false) {
  if (!api() || !linked() || !cloud.synced || cloud.offer || cloud.off) return Promise.resolve(false);
  return inTurn(async () => {
    const records = localRecords();
    if (!force && records === lastText) return false;
    const at = Date.now();
    const id = newSaveId();
    const data = JSON.stringify({ ...JSON.parse(records), saved_at: at, save_id: id });
    const meta = loadMeta();
    const result = await api().save(data, `카르마 ${meta.total_karma}, 강호행 ${meta.runs.length}번`, readStamp().seen);
    // 그사이 다른 기기가 남겼으면 덮어쓰지 않고 묻는다(내용이 같으면 그대로 맞춘다)
    if (result?.conflict) return judge(result.data);
    lastText = records;
    writeStamp({ at, seen: id });
    redraw();
    return true;
  });
}

/** 계정의 기록으로 이 기기의 기록을 바꾸고 다시 연다. 계정에 기록이 없으면 false */
export async function restore(text = null) {
  const data = text || await inTurn(() => api().load());
  if (!data || !importRecords(data)) return false;
  const remote = recordSummary(data);
  writeStamp({ at: remote?.at || Date.now(), seen: remote?.id || "" });
  cloud.offer = null;
  await storage.settled();
  reopen();
  return true;
}

/** 묻는 창에서 불러오지 않기로 했을 때. 그 기록은 다시 묻지 않고, 이 기기에서 기록이 바뀌면 그때 계정에 남긴다 */
export function keepLocal() {
  if (cloud.offer) writeStamp({ at: cloud.offer.at, seen: cloud.offer.id });
  cloud.offer = null;
  cloud.synced = true;
  lastText = localRecords();
  redraw();
}

/** 계정의 기록을 지우고, 이 기기에서는 다시 남기기를 고를 때까지 남기지 않는다 */
export async function removeCloud() {
  if (!api() || !linked()) return false;
  await inTurn(() => api().remove());
  lastText = null;
  writeStamp({ at: 0, off: true, seen: "" });
  redraw();
  return true;
}

/** 지운 뒤 다시 남기기. 그사이 다른 기기가 남긴 기록이 있을 수 있어 계정과 다시 맞춘다 */
export async function resumeCloud() {
  writeStamp({ off: false });
  cloud.synced = false;
  lastText = null;
  await sync();
  return cloud.synced || !!cloud.offer;
}
