// 앱인토스 설정. appName은 콘솔에 등록한 이름과 같아야 하며 app.json에서 고친다.
import { readFileSync } from "node:fs";
import { defineConfig } from "@apps-in-toss/web-framework/config";

const app = JSON.parse(readFileSync(new URL("./app.json", import.meta.url), "utf-8"));

export default defineConfig({
  appName: app.appName,
  permissions: [],
  navigationBar: {
    withBackButton: true,
    withHomeButton: false,
    theme: "dark",
  },
  webView: {
    bounces: false,
    pullToRefreshEnabled: false,
    overScrollMode: "never",
    allowsBackForwardNavigationGestures: false,
  },
  webBundleDir: "dist",
});
