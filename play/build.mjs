// www를 안드로이드 앱에 넣을 묶음(play/web)으로 옮긴다. 그다음 `cap sync android`가 android 프로젝트에 넣는다.
//   cd play && npm install && npm run sync
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";

const here = new URL(".", import.meta.url).pathname;
const www = join(here, "..", "www");
const web = join(here, "web");

rmSync(web, { recursive: true, force: true });
// 앱이 실행과 저장을 맡으므로 서비스 워커와 설치 정보, 웹 전용 문서는 빼고 옮긴다
const skip = new Set(["sw.js", "asset-list.json", "manifest.webmanifest"]);
cpSync(www, web, { recursive: true, filter: (src) => !skip.has(src.slice(www.length + 1)) });

execFileSync("node", [join(here, "..", "tools", "minify_data.js"), join(web, "data")], { stdio: "inherit" });

await build({
  entryPoints: [join(here, "bridge.js")],
  outfile: join(web, "js", "app-shell.js"),
  bundle: true,
  format: "iife",
  target: "es2019",
  minify: true,
  legalComments: "none",
});

const indexPath = join(web, "index.html");
let html = readFileSync(indexPath, "utf-8");
html = html.replace(/\s*<link rel="manifest"[^>]*>/, "");
const entry = '<script type="module" src="js/main.js"></script>';
if (!html.includes(entry)) throw new Error("index.html에서 main.js를 찾지 못했습니다");
html = html.replace(entry, `<script src="js/app-shell.js"></script>\n${entry}`);
writeFileSync(indexPath, html);
if (!existsSync(join(web, "js", "main.js"))) throw new Error("main.js가 빠졌습니다");
console.log(`안드로이드 묶음 준비: ${web}`);
