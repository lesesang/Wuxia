// 시작점: 데이터를 읽고 첫 화면을 그린다.
import { installMusicTriggers } from "./audio.js";
import { ensureLateData, loadDataInBrowser } from "./data.js";
import { startCloud } from "./cloud.js";
import { flushEventLog } from "./meta.js";
import { shell } from "./platform.js";
import { prepareStorage } from "./storage.js";
import { applySavedFont, installInput, render, watchPerson } from "./ui.js";

async function boot() {
  await prepareStorage();
  applySavedFont();
  try {
    await loadDataInBrowser();
  } catch (error) {
    document.getElementById("app").innerHTML = `<div class="boot-message"><p>게임 데이터를 읽지 못했습니다.</p>
      <p>인터넷 연결을 확인한 뒤 다시 시도하세요.</p><button class="next-btn" id="boot-retry">다시 시도</button></div>`;
    document.getElementById("boot-retry").addEventListener("click", () => location.reload());
    throw error;
  }
  installInput();
  watchPerson();
  installMusicTriggers();
  render();
  // 외전의 사건은 첫 화면을 그린 뒤에 받아 둔다. 그사이 강호록을 열었으면 다 받은 뒤 다시 그린다
  ensureLateData().then(() => { if (document.querySelector("#codex-modal.open")) render(); }).catch(() => {});
  // 모아 둔 사건 기록은 화면을 떠날 때 남긴다
  addEventListener("pagehide", flushEventLog);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushEventLog(); });

  // 안드로이드 앱 안에서는 앱이 저장과 실행을 맡고, 구글 계정(플레이 게임즈)과 기록을 맞춘다
  if (shell) {
    startCloud(render);
    return;
  }
  // 기록이 브라우저 정리로 지워지지 않도록 요청하고, 오프라인 실행을 준비한다
  navigator.storage?.persist?.().catch(() => {});
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

boot();
