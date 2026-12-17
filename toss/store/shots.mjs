// 앱인토스 콘솔과 구글 플레이에 올릴 미리 보기 그림을 게임 화면에서 찍는다.
//   node toss/store/shots.mjs        앱인토스: 세로 636x1048, 가로 1504x741 (toss/store/out)
//   node toss/store/shots.mjs play   구글 플레이: 세로 1080x1920, 가로 1920x1080 (play/store/out)
// 세로는 다섯 장(첫 화면, 출신, 사건, 싸움, 신상)이다. 가로는 앱인토스에 한 장(싸움),
// 구글 플레이에는 태블릿 화면으로 넉 장(첫 화면, 사건, 싸움, 신상)을 찍는다.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const TARGET = process.argv[2] === "play" ? "play" : "toss";
const OUT = join(ROOT, TARGET, "store", "out");
// 화면 크기와 배율. 곱하면 올릴 그림의 크기가 된다
const SIZE = TARGET === "play"
  ? { tall: [{ width: 360, height: 640 }, 3], wide: [{ width: 1280, height: 720 }, 1.5] }
  : { tall: [{ width: 318, height: 524 }, 2], wide: [{ width: 1128, height: 556 }, 4 / 3] };
mkdirSync(OUT, { recursive: true });
const PORT = 8600 + Math.floor(Math.random() * 300);
const BASE = `http://localhost:${PORT}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LEGEND = { current_karma: 120, total_karma: 340, unlocked_origins: ["무림초출", "남궁세가", "하북팽가"], endings_seen: ["기본"] };

const srv = spawn("python3", ["-m", "http.server", String(PORT), "-d", join(ROOT, "www")], { stdio: "ignore" });
let browser;
try {
  await sleep(1000);
  browser = await chromium.launch({ args: ["--no-proxy-server"] });
  const open = async (viewport, scale) => {
    const cx = await browser.newContext({ viewport, deviceScaleFactor: scale, isMobile: true, hasTouch: true });
    await cx.addInitScript((legend) => {
      if (!localStorage.getItem("wuxia-legend")) localStorage.setItem("wuxia-legend", JSON.stringify(legend));
      localStorage.setItem("wuxia-speed", "0");
      localStorage.setItem("wuxia-show-guide", "off");
    }, LEGEND);
    const pg = await cx.newPage();
    await pg.goto(BASE); await pg.waitForSelector(".start-btn"); await sleep(800);
    return pg;
  };
  // web.mjs처럼 달을 넘기며 둘러보다가 볼 화면이 나오면 멈춘다
  const play = async (pg, want, limit = 3000) => {
    for (let i = 0; i < limit; i++) {
      if (await want()) return true;
      if (await pg.locator(".stand-box").count()) { await pg.locator(".stand-box button").first().tap(); continue; }
      if (await pg.locator(".event-title").count()) { await pg.locator(".choice-btn:not([disabled])").first().tap(); continue; }
      if (await pg.locator(".market-title").count()) { await pg.locator(".next-btn").tap(); continue; }
      if (await pg.locator("[data-act=interlude]").count()) { await pg.locator("[data-act=interlude]").last().tap(); continue; }
      if (await pg.locator(".battle-panel").count()) { await pg.tap("[data-action=기본공격]"); continue; }
      if (await pg.locator("[data-act=next]").count()) { await pg.tap("[data-act=next]"); continue; }
      if (await pg.locator(".modal-overlay.open").count()) { await pg.keyboard.press("Escape"); continue; }
      if (await pg.locator(".act-btn.suggest").count()) await pg.tap("[data-action=휴식]");
      else await pg.tap("[data-action=탐색]");
    }
    return false;
  };
  const inBattle = (pg, lines) => async () =>
    (await pg.locator(".battle-panel").count()) > 0 && (await pg.locator(".battle-log p").count()) >= lines;
  const settle = () => sleep(700);

  const pg = await open(...SIZE.tall);
  const shot = (name) => pg.screenshot({ path: join(OUT, `preview-${name}.png`) });
  await shot("1-title");
  await pg.tap("[data-act=setup]"); await pg.waitForSelector(".setup-bar");
  // 첫 출신 칸이 고정된 갈래 단추 바로 아래에서 시작하게 내린다
  await pg.evaluate(() => {
    const row = document.querySelector(".pick-row");
    row.scrollIntoView({ block: "start" });
    // 위에 붙는 머리와 갈래 단추에 가리지 않게 그만큼 되올린다
    let box = row.parentElement;
    while (box && box.scrollHeight <= box.clientHeight) box = box.parentElement;
    const scroller = box || document.scrollingElement;
    const tabs = document.querySelector(".setup-tabs").getBoundingClientRect();
    scroller.scrollTop -= tabs.bottom - row.getBoundingClientRect().top + 8;
  });
  await settle(); await shot("2-setup");
  await pg.tap(".setup-bar .start-btn");
  await pg.waitForSelector(".event-title"); await settle();
  await shot("3-event");
  await play(pg, inBattle(pg, 5)); await settle();
  await shot("4-battle");
  await play(pg, async () => !!(await pg.locator("[data-act=open-status][data-tab=stats]").count()));
  await pg.locator("[data-act=open-status][data-tab=stats]").tap();
  await pg.waitForSelector("#status-modal.open"); await settle();
  await shot("5-status");

  const wide = await open(...SIZE.wide);
  const wideShot = (name) => wide.screenshot({ path: join(OUT, `${name}.png`) });
  const tablet = TARGET === "play";
  if (tablet) await wideShot("tablet-1-title");
  await wide.tap("[data-act=setup]"); await wide.waitForSelector(".setup-bar");
  await wide.tap(".setup-bar .start-btn"); await wide.waitForSelector(".event-title");
  if (tablet) { await settle(); await wideShot("tablet-2-event"); }
  await play(wide, inBattle(wide, 5)); await settle();
  await wideShot(tablet ? "tablet-3-battle" : "preview-wide");
  if (tablet) {
    await play(wide, async () => !!(await wide.locator("[data-act=open-status][data-tab=stats]").count()));
    await wide.locator("[data-act=open-status][data-tab=stats]").first().tap();
    await wide.waitForSelector("#status-modal.open"); await settle();
    await wideShot("tablet-4-status");
  }
} finally {
  await browser?.close();
  srv.kill();
}
