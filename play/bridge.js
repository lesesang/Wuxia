// 게임이 쓰는 안드로이드 기능만 골라 globalThis.AppShell로 내놓는다(www/js/platform.js). build.mjs가 하나의 스크립트로 묶는다.
import { registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Preferences } from "@capacitor/preferences";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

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
  /** 기록 파일을 앱 안에 쓰고 공유 창을 띄워 드라이브나 파일 앱에 남기게 한다. 그만두면 false */
  async saveFile(fileName, text) {
    const { uri } = await Filesystem.writeFile({ path: fileName, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try {
      await Share.share({ title: fileName, files: [uri] });
      return true;
    } catch (error) {
      if (/cancel/i.test(String(error?.message || error))) return false;
      throw error;
    }
  },
  /** 구글 계정(플레이 게임즈). status와 signIn은 { configured, signedIn, name }을 준다 */
  cloud: {
    status: () => PlayGames.status(),
    signIn: () => PlayGames.signIn(),
    load: async () => (await PlayGames.load()).data || null,
    save: (data, description) => PlayGames.save({ data, description }),
    remove: () => PlayGames.remove(),
  },
};
