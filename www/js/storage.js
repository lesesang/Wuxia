// 저장소. 브라우저에서는 localStorage를, 안드로이드 앱 안에서는 앱의 기기 저장소를 쓴다.
// 기기 저장소는 비동기라 시작할 때 한 번에 읽어 메모리에 두고, 쓸 때는 메모리에 먼저 쓰고 뒤에서 넘긴다.
import { shell } from "./platform.js";

const memory = new Map();
const INDEX_KEY = "wuxia-keys";
let native = null;

function backend() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function nativeIndex() {
  return [...memory.keys()].filter((key) => key !== INDEX_KEY);
}

// 같은 열쇠에 잇달아 쓸 때 차례가 뒤바뀌지 않게 하나씩 넘긴다
let queue = Promise.resolve();
function pushNative(task) {
  queue = queue.then(task).catch(() => { /* 기기 저장이 실패해도 게임은 계속된다 */ });
  return queue;
}

/** 시작할 때 한 번 부른다. 앱 안이면 기기 저장소의 값을 메모리로 읽어 온다 */
// 기기 저장소가 답하지 않으면 기다리지 않고 이 웹뷰의 저장소로 시작한다
const withTimeout = (promise) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 4000))]);

export async function prepareStorage() {
  if (!shell?.storage) return;
  try {
    const keys = JSON.parse((await withTimeout(shell.storage.get(INDEX_KEY))) || "[]");
    const values = await withTimeout(Promise.all(keys.map((key) => shell.storage.get(key))));
    keys.forEach((key, i) => { if (values[i] !== null && values[i] !== undefined) memory.set(key, values[i]); });
    native = shell.storage;
    // 기기 저장소가 비었는데 이 웹뷰에 남은 값이 있으면 옮겨 둔다
    if (!keys.length) {
      const store = backend();
      for (let i = 0; store && i < store.length; i += 1) {
        const key = store.key(i);
        if (key?.startsWith("wuxia-") && key !== INDEX_KEY) storage.set(key, store.getItem(key));
      }
    }
  } catch {
    native = null;
  }
}

export const storage = {
  get(key) {
    if (native) return memory.has(key) ? memory.get(key) : null;
    try {
      const store = backend();
      if (store) return store.getItem(key);
    } catch { /* 아래 메모리 값을 쓴다 */ }
    return memory.has(key) ? memory.get(key) : null;
  },
  set(key, value) {
    const isNew = !memory.has(key);
    memory.set(key, value);
    try { backend()?.setItem(key, value); } catch { /* 저장 공간이 없어도 게임은 계속된다 */ }
    if (native) {
      pushNative(() => native.set(key, value));
      if (isNew) pushNative(() => native.set(INDEX_KEY, JSON.stringify(nativeIndex())));
    }
  },
  remove(key) {
    memory.delete(key);
    try { backend()?.removeItem(key); } catch { /* 무시 */ }
    if (native) {
      pushNative(() => native.remove(key));
      pushNative(() => native.set(INDEX_KEY, JSON.stringify(nativeIndex())));
    }
  },
  clearMemory() { memory.clear(); },
  /** 기기 저장소로 넘기던 것이 모두 끝나기를 기다린다(다시 열기 전에) */
  settled() { return queue; },
};
