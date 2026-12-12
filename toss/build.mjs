// www를 토스 미니앱용 묶음(toss/dist)으로 옮긴다. 그다음 `ait build`가 dist를 .ait로 싼다.
//   cd toss && npm install && npm run build
import { cpSync, existsSync, readFileSync, rmSync, statSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";

const here = new URL(".", import.meta.url).pathname;
const www = join(here, "..", "www");
const dist = join(here, "dist");

rmSync(dist, { recursive: true, force: true });
// 토스 앱이 실행과 저장을 맡으므로 서비스 워커와 설치 정보는 빼고 옮긴다
const skip = new Set(["sw.js", "asset-list.json", "manifest.webmanifest"]);
cpSync(www, dist, { recursive: true, filter: (src) => !skip.has(src.slice(www.length + 1)) });

execFileSync("node", [join(here, "..", "tools", "minify_data.js"), join(dist, "data")], { stdio: "inherit" });

await build({
  entryPoints: [join(here, "bridge.js")],
  outfile: join(dist, "js", "toss-bridge.js"),
  bundle: true,
  format: "iife",
  target: "es2019",
  minify: true,
  legalComments: "none",
});

const indexPath = join(dist, "index.html");
let html = readFileSync(indexPath, "utf-8");
html = html.replace(/\s*<link rel="manifest"[^>]*>/, "");
const entry = '<script type="module" src="js/main.js"></script>';
if (!html.includes(entry)) throw new Error("index.html에서 main.js를 찾지 못했습니다");
html = html.replace(entry, `<script src="js/toss-bridge.js"></script>\n${entry}`);
writeFileSync(indexPath, html);

const bridge = readFileSync(join(dist, "js", "toss-bridge.js"), "utf-8");
if (/\beval\(|new Function\(/.test(bridge)) console.warn("주의: 묶은 토스 다리에 eval이나 new Function이 있습니다. 검수에서 반려될 수 있습니다.");

function size(dir) {
  return readdirSync(dir).reduce((sum, name) => {
    const path = join(dir, name);
    return sum + (statSync(path).isDirectory() ? size(path) : statSync(path).size);
  }, 0);
}
console.log(`토스 묶음 준비: ${dist} (${(size(dist) / 1048576).toFixed(1)}MB)`);
if (!existsSync(join(dist, "js", "main.js"))) throw new Error("main.js가 빠졌습니다");
