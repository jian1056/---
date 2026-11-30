/* 图片凭证冒烟测试：需要 8123 服务 + 9226 CDP */
const list = await (await fetch("http://127.0.0.1:9226/json/list")).json();
const target = list.find(t => t.type === "page" && !t.url.startsWith("edge://") && !t.url.startsWith("chrome-extension://"));
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.addEventListener("open", r); ws.addEventListener("error", j); });
let id = 0; const pending = new Map();
ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, m => m.error ? rej(new Error(m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async expression => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const click = async sel => { const ok = await evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.click();return true})()`); if (!ok) throw new Error("no " + sel); await wait(400); };
const setVal = async (sel, v) => { const ok = await evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`); if (!ok) throw new Error("no input " + sel); };
let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n + (d ? " — " + d : "")); } };

await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");
await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
await send("Page.navigate", { url: "http://127.0.0.1:8123/?demo=calendar&qa=1&t=" + Date.now() + "#home" });
await wait(1200);
await click('[data-action="open-add"]');
const doc = await send("DOM.getDocument", { depth: 2 });
const q = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#add-images" });
ok(q.nodeId > 0, "找到图片输入框");
await send("DOM.setFileInputFiles", { files: ["C:\\Users\\jian\\Desktop\\记账软件\\icons\\icon-192.png"], nodeId: q.nodeId });
await evalJs("document.querySelector('#add-images').dispatchEvent(new Event('change',{bubbles:true}))");
await wait(1600);
ok(await evalJs("document.querySelectorAll('#add-image-strip .image-thumb').length === 1"), "添加一张凭证");
const src = await evalJs("document.querySelector('#add-image-strip img')?.src || ''");
ok(src.startsWith("blob:"), "缩略图生成", src.slice(0, 20));

// 重复上传同一张，应该仍只有一张
const doc2 = await send("DOM.getDocument", { depth: 2 });
const q2 = await send("DOM.querySelector", { nodeId: doc2.root.nodeId, selector: "#add-images" });
await send("DOM.setFileInputFiles", { files: ["C:\\Users\\jian\\Desktop\\记账软件\\icons\\icon-192.png"], nodeId: q2.nodeId });
await evalJs("document.querySelector('#add-images').dispatchEvent(new Event('change',{bubbles:true}))");
await wait(1200);
ok(await evalJs("document.querySelectorAll('#add-image-strip .image-thumb').length === 1"), "内容哈希去重");

await setVal("#add-amount", "22.5");
await setVal("#add-merchant", "图片测试");
await click('[data-action="save-add"]');
await wait(600);
const saved = await evalJs("JSON.parse(localStorage.getItem('qz_state_v1')||'{}').transactions.find(t=>t.merchant==='图片测试')");
ok(!!saved, "账目保存");
ok(Array.isArray(saved?.imageIds) && saved.imageIds.length === 1, "账目关联单个 imageId", JSON.stringify(saved?.imageIds));
const rowCount = await evalJs("Array.from(document.querySelectorAll('.tx-row')).some(r=>r.innerText.includes('图片测试') && r.innerText.includes('1'))");
ok(rowCount, "账目行显示凭证数量");

await click('[data-action="navigate"][data-route="calendar"]');
ok(await evalJs("document.querySelectorAll('.cal-day .cd-photo').length > 0"), "日历显示凭证标记");
await click('[data-action="calendar-day"].today');
await wait(500);
ok(await evalJs("document.querySelectorAll('.day-gallery .image-thumb').length > 0"), "日期详情显示凭证缩略图");
await click('.day-gallery .image-thumb');
await wait(500);
ok(await evalJs("document.querySelectorAll('.image-viewer img').length === 1"), "打开凭证大图");

console.log(`\n通过 ${pass}，失败 ${fail}`);
if (fail) process.exit(1);
ws.close();
