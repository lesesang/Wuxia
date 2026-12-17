// 게임이 쓰는 토스 기능만 골라 globalThis.AppShell로 내놓는다(www/js/platform.js). build.mjs가 하나의 스크립트로 묶는다.
import { Screen, Storage, File, graniteEvent } from "@apps-in-toss/web-framework";

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// 토스 앱 밖에서 부르면 곧바로 예외가 나므로 늘 약속(Promise)으로 돌려 게임이 멈추지 않게 한다
const safe = (fn) => (...args) => {
  try { return Promise.resolve(fn(...args)); } catch (error) { return Promise.reject(error); }
};

globalThis.AppShell = {
  kind: "toss",
  storage: {
    get: safe((key) => Storage.getItem(key)),
    set: safe((key, value) => Storage.setItem(key, value)),
    remove: safe((key) => Storage.removeItem(key)),
  },
  /** 시스템과 상단 막대의 뒤로 가기를 받는다 */
  onBack(handler) {
    try {
      return graniteEvent.addEventListener("backEvent", { onEvent: handler, onError: () => {} });
    } catch {
      return () => {};
    }
  },
  close: safe(() => Screen.close()),
  /** 기록 파일을 기기에 저장한다 */
  async saveFile(fileName, text) {
    if (File.saveBase64.isSupported && !File.saveBase64.isSupported()) throw new Error("unsupported");
    await File.saveBase64({ data: toBase64(text), fileName, mimeType: "application/json" });
  },
};
