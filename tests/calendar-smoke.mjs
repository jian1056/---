/* 日历版交互冒烟测试（需要 8123 服务 + 9225 CDP） */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CDP = "http://127.0.0.1:9225";
const list = await (await fetch(CDP + "/json/list")).json();
const target = list.find(t => t.type === "page" && t.url.includes("127.0.0.1")) || list.find(t => t.type === "page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.addEventListener("open", r); ws.addEventListener("error", j); });
let id = 0; const pending = new Map();
ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, m => m.error ? rej(new Error(m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async expression => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};
const wait = ms => new Promise(r => setTimeout(r, ms));
const click = async sel => { const ok = await evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.click();return true})()`); if (!ok) throw new Error("no " + sel); await wait(350); };
const setVal = async (sel, v) => { const ok = await evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`); if (!ok) throw new Error("no input " + sel); };
let pass = 0, fail = 0;
const ok = (cond, name, detail) => { if (cond) { pass++; console.log("  ok  " + name); } else { fail++; console.log("  FAIL " + name + (detail ? " — " + detail : "")); } };

await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");
await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
await send("Page.navigate", { url: "http://127.0.0.1:8123/?demo=calendar&qa=1&t=" + Date.now() + "#calendar" });
await wait(1200);
await click('[data-action="navigate"][data-route="home"]');
ok(await evalJs("document.querySelector('.context-card') !== null"), "首页出现本周节奏卡");
ok(await evalJs("document.querySelector('.tabbar [data-route=\"calendar\"]') !== null"), "底部出现日历 tab");
await click('[data-action="navigate"][data-route="calendar"]');

await click('[data-action="open-event"]');
ok(await evalJs("document.querySelector('#event-title') !== null"), "打开日程弹层");
await setVal("#event-title", "测试聚餐");
await setVal("#event-date", "2026-11-28");
await click('[data-action="save-event"]');
ok(await evalJs("document.querySelector('.sheet-body') === null"), "保存日程后关闭");

await click('[data-action="open-timetable"]');
ok(await evalJs("document.querySelector('#tt-start') !== null"), "打开课表设置");
await click('[data-action="open-course"]');
await setVal("#course-name", "测试课程");
await setVal("#course-start", "18:00");
await setVal("#course-end", "19:30");
await click('[data-action="save-course"]');
ok(await evalJs("document.body.innerText.includes('测试课程')"), "手动添加课程");

// 关闭课表弹层，点击今天
await click('[data-action="close-sheet"]');
await evalJs("location.hash='calendar'"); await wait(500);
await click('.cal-day.today');
ok(await evalJs("document.querySelector('.day-courses') !== null"), "打开某日详情");

await click('[data-action="close-sheet"]');
await click('[data-action="navigate"][data-route="profile"]');
ok(await evalJs("document.body.innerText.includes('隐私与保密')"), "我的页出现隐私入口");
await click('[data-action="open-privacy"]');
ok(await evalJs("document.body.innerText.includes('隐私模式')"), "打开隐私中心");
await click('[data-action="toggle-privacy"]');
ok(await evalJs("document.body.classList.contains('privacy-hide')"), "隐私模式模糊金额");
await click('[data-action="close-sheet"]');
await click('[data-action="open-lock-setup"]');
await setVal("#lock-new", "2468");
await setVal("#lock-confirm", "2468");
await click('[data-action="save-lock"]');
await wait(800);
ok(await evalJs("document.body.innerText.includes('立即锁定')"), "应用锁设置成功");
await click('[data-action="lock-now"]');
ok(await evalJs("document.querySelector('.lock-screen') !== null"), "锁定后显示锁屏");
await setVal("#lock-pin", "2468");
await click('[data-action="unlock"]');
await wait(700);
ok(await evalJs("document.querySelector('.lock-screen') === null"), "正确密码可解锁");

// ICS 导入需要真实文件选择器，浏览器自动化下不稳定；此处保留手动课程测试。
// 真实 .ics 解析在 parseTimetableText 中，建议在手机上手动验证。

console.log(`\n通过 ${pass}，失败 ${fail}`);
if (fail) process.exit(1);
ws.close();
