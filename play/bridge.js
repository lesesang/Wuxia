// 게임이 쓰는 안드로이드 기능만 골라 globalThis.AppShell로 내놓는다(www/js/platform.js). build.mjs가 하나의 스크립트로 묶는다.
import { registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Preferences } from "@capacitor/preferences";

// 구글 플레이 게임즈(android/.../PlayGamesPlugin.java)
const PlayGames = registerPlugin("PlayGames");

globalThis.AppShell = {
  kind: "android",
  storage: {
    get: async (key) => (await Preferences.get({ key })).value,
    set: (key, value) => Preferences.set({ key, value }),
    remove: (key) => Preferences.remove({ key }),
  },
  /** 시스템 뒤로 가기를 받는다. 받는 동안 앱이 스스로 닫히지 않는다 */
  onBack(handler) {
    App.addListener("backButton", () => handler());
  },
  onActive(handler) {
    App.addListener("appStateChange", ({ isActive }) => handler(isActive));
  },
  close: () => App.exitApp(),
  /** 플레이에 올린 판 번호(versionName) */
  version: async () => (await App.getInfo()).version,
  /** 구글 계정(플레이 게임즈). status와 signIn은 { configured, signedIn, name, id, error }를 준다(id는 계정을 가리는 번호, error는 구글의 오류 번호) */
  cloud: {
    status: () => PlayGames.status(),
    signIn: () => PlayGames.signIn(),
    load: async () => (await PlayGames.load()).data || null,
    /** expect는 이 기기가 마지막으로 본 계정의 기록 이름. 그사이 다른 기기가 남겼으면 { conflict, data }를 주고 덮어쓰지 않는다 */
    save: (data, description, expect) => PlayGames.save({ data, description, expect }),
    remove: () => PlayGames.remove(),
  },
};
