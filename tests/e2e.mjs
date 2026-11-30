/* 轻账 · Chrome DevTools 端到端测试
   前置：本机 8123 端口运行静态服务器，9223 端口运行 Edge 远程调试。
   运行：node tests/e2e.mjs [--shots]
*/
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CDP = "http://127.0.0.1:9223";
const BASE = "http://127.0.0.1:8123/";
const SHOTS = process.argv.includes("--shots");

class Client {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = new Map();
    ws.addEventListener("message", evt => {
      const msg = JSON.parse(evt.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      } else if (msg.method) {
        const list = this.events.get(msg.method) || [];
        this.events.delete(msg.method);
        list.forEach(fn => fn(msg.params));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  once(method, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("事件超时：" + method)), timeout);
      const fn = params => { clearTimeout(timer); resolve(params); };
      const list = this.events.get(method) || [];
      list.push(fn);
      this.events.set(method, list);
    });
  }
}

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, detail) {
  if (cond) { pass++; console.log("  ok  " + name); }
  else { fail++; failures.push(name + (detail ? " — " + detail : "")); console.log("  FAIL " + name + (detail ? " — " + detail : "")); }
}
function eq(a, b, name) { ok(a === b, name, `期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`); }

const list = await (await fetch(CDP + "/json/list")).json();
const target = list.find(t => t.type === "page");
if (!target) throw new Error("没有找到调试页面");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.addEventListener("open", resolve); ws.addEventListener("error", reject); });
const c = new Client(ws);

await c.send("Page.enable");
await c.send("Runtime.enable");
await c.send("DOM.enable");
await c.send("Network.enable");
await c.send("Network.setCacheDisabled", { cacheDisabled: true });
await c.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenWidth: 390, screenHeight: 844 });
await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

async function evaluate(expression, awaitPromise = true) {
  const res = await c.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise, userGesture: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception && res.exceptionDetails.exception.description || res.exceptionDetails.text);
  return res.result.value;
}
async function goto(url, settle = 700) {
  const loaded = c.once("Page.loadEventFired").catch(() => {});
  await c.send("Page.navigate", { url: BASE + url });
  await loaded;
  await new Promise(r => setTimeout(r, settle));
  const err = await evaluate("document.body && document.body.dataset ? document.body.dataset.jsError || '' : ''");
  if (err) throw new Error("页面 JS 错误：" + err);
}
async function state() {
  return evaluate("JSON.parse(localStorage.getItem('qz_state_v1') || 'null')");
}
async function click(selector) {
  const okc = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if(!el) return false; el.click(); return true; })()`);
  if (!okc) throw new Error("找不到可点击元素：" + selector);
  await new Promise(r => setTimeout(r, 450));
}
async function setValue(selector, value) {
  const okc = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if(!el) return false; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
  if (!okc) throw new Error("找不到输入框：" + selector);
}
async function shot(name, full = false) {
  let params = { format: "png", fromSurface: true, captureBeyondViewport: false };
  if (full) {
    const m = await c.send("Page.getLayoutMetrics");
    const h = Math.min(6000, Math.ceil(m.cssContentSize.height));
    params = { format: "png", fromSurface: true, captureBeyondViewport: true, clip: { x: 0, y: 0, width: 390, height: h, scale: 1 } };
  }
  const res = await c.send("Page.captureScreenshot", params);
  fs.writeFileSync(path.join(__dirname, name), Buffer.from(res.data, "base64"));
  console.log("  shot " + name);
}

console.log("\n[E2E 1] 首次引导 -> 开始记账");
await goto("?fresh=1&qa=1");
ok((await evaluate("document.querySelector('.onboard') !== null")), "首次打开显示引导");
await setValue("#ob-name", "阿禾");
await setValue("#ob-budget", "1800");
await click('[data-action="ob-next"]');
ok((await evaluate("document.querySelector('.ob-title').textContent.includes('定个餐标')")), "进入第 2 步");
await setValue('[data-ob-meal="lunch"]', "16");
await click('[data-action="ob-next"]');
ok((await evaluate("document.querySelector('.ob-title').textContent.includes('每天提醒')")), "进入第 3 步");
await click('[data-action="ob-next"]');
await new Promise(r => setTimeout(r, 600));
const onboarded = await state();
eq(onboarded.hasOnboarded, true, "引导完成写入状态");
eq(onboarded.profile.name, "阿禾", "昵称保存");
eq(onboarded.profile.monthlyBudget, 1800, "生活费保存");
eq(onboarded.profile.meals.lunch, 16, "餐标保存");
ok((await evaluate("document.querySelector('.hero-card') !== null")), "进入首页");

console.log("\n[E2E 2] 手动记一笔");
await goto("?demo=1&qa=1");
const beforeAdd = (await state()).transactions.length;
await click('[data-action="open-add"]');
await setValue("#add-amount", "12.5");
await setValue("#add-merchant", "测试奶茶");
await click('[data-action="save-add"]');
await new Promise(r => setTimeout(r, 500));
const afterAdd = await state();
eq(afterAdd.transactions.length, beforeAdd + 1, "新增一笔");
const added = afterAdd.transactions.find(t => t.merchant === "测试奶茶");
ok(!!added && added.amount === 12.5 && added.category === "food", "金额与分类正确");

console.log("\n[E2E 3] 待确认批量确认");
await goto("?demo=1&qa=1");
const beforeReview = (await state()).transactions.filter(t => t.status === "pending").length;
ok(beforeReview === 4, "示例有 4 笔待确认", String(beforeReview));
await click('[data-action="open-review"]');
await click('[data-action="review-all"]');
await new Promise(r => setTimeout(r, 500));
const afterReview = (await state()).transactions.filter(t => t.status === "pending").length;
eq(afterReview, 0, "全部确认后无待确认");

console.log("\n[E2E 4] 修改预算");
await goto("?demo=1&qa=1");
await click('[data-action="open-budget"]');
await setValue("#set-budget", "2600");
await click('[data-action="save-budget"]');
await new Promise(r => setTimeout(r, 400));
eq((await state()).profile.monthlyBudget, 2600, "预算写入");

console.log("\n[E2E 5] 导入微信 CSV（含去重）");
await goto("?demo=1&qa=1#import");
const beforeImport = (await state()).transactions.length;
const doc = await c.send("DOM.getDocument", { depth: 2 });
const q = await c.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#import-input" });
ok(q.nodeId > 0, "找到文件输入框");
await c.send("DOM.setFileInputFiles", { files: [path.join(ROOT, "samples", "wechat-sample.csv")], nodeId: q.nodeId });
await evaluate("document.querySelector('#import-input').dispatchEvent(new Event('change',{bubbles:true}))");
await new Promise(r => setTimeout(r, 1300));
const previewTitle = await evaluate("document.querySelector('.sheet-head h3') && document.querySelector('.sheet-head h3').textContent");
ok(previewTitle && previewTitle.includes("确认导入"), "显示导入预览", previewTitle);
const statText = await evaluate("Array.from(document.querySelectorAll('.import-stat b')).map(x=>x.textContent).join(',')");
console.log("      导入统计：" + statText);
await click('[data-action="import-confirm"]');
await new Promise(r => setTimeout(r, 700));
const importedState = await state();
ok(importedState.transactions.length >= beforeImport + 4, "账目数量增加", String(importedState.transactions.length));
ok(importedState.imports.length >= 3, "导入记录增加");
eq(importedState.transactions.filter(t => t.merchant === "二食堂").length >= 1, true, "导入食堂记录");

console.log("\n[E2E 6] 重复导入自动跳过");
await click('[data-action="navigate"][data-route="import"]');
await new Promise(r => setTimeout(r, 500));
const doc2 = await c.send("DOM.getDocument", { depth: 2 });
const q2 = await c.send("DOM.querySelector", { nodeId: doc2.root.nodeId, selector: "#import-input" });
await c.send("DOM.setFileInputFiles", { files: [path.join(ROOT, "samples", "wechat-sample.csv")], nodeId: q2.nodeId });
await evaluate("document.querySelector('#import-input').dispatchEvent(new Event('change',{bubbles:true}))");
await new Promise(r => setTimeout(r, 1000));
const dupText = await evaluate("Array.from(document.querySelectorAll('.import-stat b')).map(x=>x.textContent).join(',')");
console.log("      第二次导入统计：" + dupText);
const parts = dupText.split(",");
ok(Number(parts[0]) === 0 && Number(parts[1]) >= 4, "第二次全部识别为重复", dupText);

console.log("\n[E2E 7] 清空示例只删除示例，保留真实账目");
await goto("?demo=1&qa=1");
await click('[data-action="open-add"]');
await setValue("#add-amount", "9.9");
await setValue("#add-merchant", "保留测试");
await click('[data-action="save-add"]');
await new Promise(r => setTimeout(r, 500));
await click('[data-action="clear-demo"]');
await click('[data-action="clear-demo-confirm"]');
await new Promise(r => setTimeout(r, 500));
const cleared = await state();
ok(cleared.demo === false, "示例标记已关闭");
ok(cleared.transactions.length === 1 && cleared.transactions[0].merchant === "保留测试", "只保留用户记录", String(cleared.transactions.length));

console.log("\n[E2E 8] 提醒设置弹层");
await goto("?demo=1&qa=1");
await click('[data-action="open-reminder"]');
const remTitle = await evaluate("document.querySelector('.sheet-head h3') && document.querySelector('.sheet-head h3').textContent");
ok(remTitle && remTitle.includes("每日记账提醒"), "打开提醒设置", remTitle);
ok((await evaluate("document.querySelector('#reminder-time') !== null")), "提醒时间可编辑");
await click('[data-action="close-sheet"]');

console.log("\n[E2E 9] 全部弹层冒烟");
await goto("?demo=1&qa=1");
const homeSheets = [
  ["open-budget", "预算与目标"],
  ["open-reminder", "每日记账提醒"],
  ["open-autofill", "智能补记"],
  ["open-review", "待确认账目"],
  ["open-add", "记一笔"]
];
for (const [action, title] of homeSheets) {
  await click(`[data-action="${action}"]`);
  const got = await evaluate("document.querySelector('.sheet-head h3') && document.querySelector('.sheet-head h3').textContent");
  ok(got && got.includes(title), "打开：" + title, got || "无弹层");
  await click('[data-action="close-sheet"]');
}
await click('[data-action="navigate"][data-route="profile"]');
const profileSheets = [
  ["open-meals", "每日餐标"],
  ["open-fixed", "硬性支出"],
  ["open-profile", "个人资料"],
  ["open-about", "关于轻账"],
  ["open-import-help", "账单导出教程"],
  ["clear-data", "清空全部数据"]
];
for (const [action, title] of profileSheets) {
  await click(`[data-action="${action}"]`);
  const got = await evaluate("document.querySelector('.sheet-head h3') && document.querySelector('.sheet-head h3').textContent");
  ok(got && got.includes(title), "打开：" + title, got || "无弹层");
  await click('[data-action="close-sheet"]');
}
await click('[data-action="navigate"][data-route="ledger"]');
await click('[data-action="open-search"]');
ok((await evaluate("document.querySelector('#search-input') !== null")), "打开搜索");
await click('[data-action="close-sheet"]');
await click('.tx-row');
ok((await evaluate("document.querySelector('.detail-amount') !== null")), "打开账目详情");
await click('[data-action="close-sheet"]');
await click('[data-action="open-add"]');
await click('[data-action="add-type"][data-type="transfer"]');
ok((await evaluate("document.querySelector('.import-notice') !== null")), "新增转账提示");
await click('[data-action="close-sheet"]');
await click('[data-action="open-add"]');
await click('[data-action="add-type"][data-type="income"]');
ok((await evaluate("document.querySelectorAll('.category-option').length >= 5")), "新增收入分类");
await click('[data-action="close-sheet"]');

console.log("\n[E2E 10] PWA 清单与 Service Worker");
await goto("", 900);
const manifest = await c.send("Page.getAppManifest");
ok(manifest && manifest.data && !(manifest.errors || []).length, "manifest 可解析", (manifest.errors || []).map(e => e.message).join("; "));
ok(manifest.data && manifest.data.includes("轻账"), "manifest 名称正确");
const swReady = await evaluate("navigator.serviceWorker ? navigator.serviceWorker.ready.then(r => !!r.active).catch(() => false) : false");
ok(swReady === true, "Service Worker 已激活", String(swReady));
try {
  const install = await c.send("Page.getInstallabilityErrors");
  const errs = (install.installabilityErrors || []).map(e => e.errorId || e.error);
  ok(errs.length === 0, "PWA 可安装", errs.join("; "));
} catch (e) {
  console.log("      （当前浏览器不提供安装性检查，已跳过）");
}

console.log("\n[E2E 11] 离线重载");
await c.send("Page.reload");
await new Promise(r => setTimeout(r, 1200));
ok((await evaluate("!!navigator.serviceWorker.controller")), "页面已由 Service Worker 接管");
await c.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
const offLoaded = c.once("Page.loadEventFired").catch(() => {});
await c.send("Page.reload");
await offLoaded;
await new Promise(r => setTimeout(r, 1000));
ok((await evaluate("document.querySelector('.hero-card') !== null || document.querySelector('.onboard') !== null")), "离线仍能打开应用");
await c.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

if (SHOTS) {
  console.log("\n[截图]");
  await goto("?demo=1&qa=1", 900);
  await shot("shot-home.png");
  await shot("shot-home-full.png", true);
  await goto("?demo=1&qa=1#ledger", 700);
  await shot("shot-ledger.png");
  await goto("?demo=1&qa=1#import", 700);
  await shot("shot-import.png");
  await goto("?demo=1&qa=1#profile", 700);
  await shot("shot-profile.png");
  await goto("?fresh=1&qa=1", 700);
  await shot("shot-onboard.png");
}

console.log("\n--------------------------------");
console.log(`通过 ${pass}，失败 ${fail}`);
if (fail) { console.log("\n失败项：\n- " + failures.join("\n- ")); process.exit(1); }
ws.close();
