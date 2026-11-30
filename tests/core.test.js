/* 轻账 · 核心逻辑测试（Node）
   运行：node tests/core.test.js
*/
const fs = require("fs");
const path = require("path");

global.window = global.window || {};
global.localStorage = {
  _v: null,
  getItem() { return this._v; },
  setItem(k, v) { this._v = v; },
  removeItem() { this._v = null; }
};

require("../assets/parser.js");
require("../assets/data.js");
const P = window.QZ.parser;
const D = window.QZ.data;

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, detail) {
  if (cond) { pass++; console.log("  ok  " + name); }
  else { fail++; failures.push(name + (detail ? " — " + detail : "")); console.log("  FAIL " + name + (detail ? " — " + detail : "")); }
}
function eq(a, b, name) { ok(a === b, name, `期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`); }
function near(a, b, name, eps = 0.001) { ok(Math.abs(a - b) < eps, name, `期望 ${b}，实际 ${a}`); }

console.log("\n[1] 微信 CSV 解析");
const wxText = fs.readFileSync(path.join(__dirname, "../samples/wechat-sample.csv"), "utf8");
const wxRows = P.parseCSV(wxText, ",");
const wxFound = P.findHeader(wxRows);
ok(!!wxFound, "找到表头");
eq(wxFound.index, 6, "跳过 6 行说明文字");
const wx = P.parseRows(wxRows, { platform: "wechat", filename: "wechat.csv" });
eq(wx.transactions.length, 5, "有效交易 5 笔（失败交易被过滤，退款记为收入）");
eq(wx.transactions[3].type, "income", "退款作为收入");
eq(wx.platform, "wechat", "识别为微信");
eq(wx.transactions[0].merchant, "二食堂", "商户名");
near(wx.transactions[0].amount, 15, "金额去掉 ¥");
eq(wx.transactions[0].type, "expense", "支出方向");
eq(wx.transactions[1].type, "transfer", "转账识别");
eq(wx.transactions[2].merchant, "大学城, 麻辣烫", "引号内逗号");
near(wx.transactions[2].amount, 18.5, "小数金额");
ok(wx.transactions.every(t => t.reference), "保留交易单号");
ok(wx.warnings.length >= 1, "给出过滤提示");

console.log("\n[2] 支付宝 CSV + GBK");
const alipayBuf = fs.readFileSync(path.join(__dirname, "../samples/alipay-sample-gbk.csv"));
const decoded = P.decodeBuffer(alipayBuf);
eq(decoded.encoding, "GBK", "GBK 自动识别");
ok(decoded.text.includes("支付宝交易记录"), "GBK 解码内容正确");
const aliRows = P.parseCSV(decoded.text, ",");
const ali = P.parseRows(aliRows, { platform: "alipay", filename: "alipay.csv" });
eq(ali.transactions.length, 5, "支付宝 5 笔");
eq(ali.transactions[2].type, "transfer", "生活费转账被识别");
near(ali.transactions[2].amount, 2000, "转账金额");
eq(ali.transactions[0].categoryHint, "其他", "保留账单分类");
eq(ali.transactions[1].categoryHint, "餐饮美食", "餐饮分类");

console.log("\n[3] 银行卡 CSV（收入/支出两列）");
const bankText = fs.readFileSync(path.join(__dirname, "../samples/bank-sample.csv"), "utf8");
const bank = P.parseRows(P.parseCSV(bankText, ","), { platform: "bank", filename: "bank.csv" });
eq(bank.transactions.length, 5, "银行 5 笔");
eq(bank.transactions[0].direction, "expense", "支出列");
near(bank.transactions[0].amount, 39, "支出金额");
eq(bank.transactions[1].direction, "income", "收入列");
near(bank.transactions[1].amount, 300, "收入金额");
eq(bank.transactions[3].type, "transfer", "信用卡还款识别为转账");

console.log("\n[4] 去重键");
const wx2 = P.parseRows(wxRows, { platform: "wechat", filename: "wechat.csv" });
const keys = new Set(wx.transactions.map(D.makeDedupe));
ok(wx2.transactions.every(t => keys.has(D.makeDedupe(t))), "同文件重复解析键一致");

console.log("\n[5] 分类规则");
eq(D.classify("二食堂 自选餐").category, "food", "食堂 -> 餐饮");
eq(D.classify("地铁出行").category, "transport", "地铁 -> 交通");
eq(D.classify("淘宝 桌面收纳").category, "shopping", "淘宝 -> 购物");
eq(D.classify("蜜雪冰城 柠檬水").category, "food", "奶茶 -> 餐饮");
eq(D.classify("AURORA 补给站 线上支付").category, "other", "未知 -> 其他");
ok(D.classify("AURORA 补给站").confidence < 0.5, "未知置信度低");
eq(D.classify("一食堂", "餐饮美食").category, "food", "账单分类优先");

console.log("\n[6] enrich / 待确认");
const profile = D.defaultState().profile;
const imported = D.enrich(Object.assign({}, wx.transactions[0], { source: "wechat", status: "pending" }), profile);
eq(imported.category, "food", "导入后自动分类");
eq(imported.status, "confirmed", "高置信度自动确认");
const unknown = D.enrich(Object.assign({}, wx.transactions[0], { merchant: "AURORA 补给站", description: "线上支付", categoryHint: "其他", source: "alipay", status: "pending" }), profile);
eq(unknown.category, "other", "未知归类其他");
eq(unknown.status, "pending", "未知保持待确认");
const tr = D.enrich(Object.assign({}, wx.transactions[1], { source: "wechat", status: "pending" }), profile);
eq(tr.status, "pending", "转账保持待确认");
eq(tr.category, "transfer", "转账分类");
const inc = D.enrich({ type: "income", amount: 300, date: "2026-11-26T16:00:00", merchant: "校园助管", description: "兼职补贴", source: "bank", status: "pending" }, profile);
eq(inc.status, "confirmed", "收入自动确认");
eq(inc.category, "parttime", "兼职收入分类");
eq(inc.includeInBudget, true, "兼职收入计入可用");
const allow = D.enrich({ type: "income", amount: 2000, date: "2026-11-20T09:00:00", merchant: "妈妈", description: "生活费", source: "wechat", status: "pending" }, profile);
eq(allow.category, "allowance", "生活费分类");
eq(allow.includeInBudget, false, "生活费不重复计入预算");

console.log("\n[7] 预算计算");
const st = D.defaultState();
st.profile.monthlyBudget = 1000;
st.profile.fixedExpenses = [];
st.transactions = [
  { id: "1", type: "expense", amount: 200, date: "2026-11-02T12:00:00", category: "food", status: "confirmed", source: "manual" },
  { id: "2", type: "income", amount: 100, date: "2026-11-03T12:00:00", category: "parttime", status: "confirmed", includeInBudget: true, source: "manual" },
  { id: "3", type: "transfer", amount: 50, date: "2026-11-04T12:00:00", category: "transfer", status: "confirmed", source: "wechat" },
  { id: "4", type: "expense", amount: 30, date: "2026-11-05T12:00:00", category: "food", status: "pending", source: "alipay" }
];
const stats = D.computeStats(st, new Date(2026, 10, 15, 12, 0, 0));
near(stats.spent, 200, "只统计确认支出");
near(stats.income, 100, "计入预算的收入");
near(stats.available, 900, "可用 = 1000 + 100 - 200");
near(stats.pendingSpent, 30, "待确认单独统计");
eq(stats.unmarked.length, 1, "待确认列表");
eq(stats.cycle.daysLeft, 16, "11 月 15 日剩余 16 天");

const cross = D.defaultState();
cross.profile.monthStartDay = 25;
cross.profile.monthlyBudget = 1000;
cross.profile.fixedExpenses = [{ id: "fx", name: "房租", amount: 100, day: 5, cat: "housing" }];
cross.transactions = [];
const crossStats = D.computeStats(cross, new Date(2026, 11, 1, 12, 0, 0));
eq(crossStats.cycle.start.getMonth(), 10, "月周期从 11 月 25 日开始");
eq(crossStats.cycle.start.getDate(), 25, "月周期起始日");
near(crossStats.upcomingFixed, 100, "跨月后的 12 月 5 日硬性支出被预留");

console.log("\n[8] 智能补记");
const empty = D.defaultState();
empty.profile.createdAt = "2026-11-01T08:00:00";
empty.transactions = [];
const preview = D.autoPreview(empty, { includeWeekend: true });
ok(preview.length > 0, "能发现空白天");
ok(preview.every(d => d.items.length >= 2), "每天至少两笔");
ok(preview.every(d => d.items.every(i => i.amount > 0 && i.amount < 120)), "金额在现实范围");
ok(preview.every(d => d.items.some(i => i.category === "food")), "每天包含餐饮");
const auto = D.buildAutoTransactions(empty, { includeWeekend: false });
ok(auto.length > 0 && auto.every(t => t.status === "pending" && t.auto), "生成草稿且待确认");
ok(auto.every(t => t.source === "auto"), "来源为智能补记");
const fresh = D.defaultState();
fresh.profile.createdAt = "2026-11-30T08:00:00";
fresh.transactions = [];
eq(D.missingDays(fresh, new Date(2026, 10, 30, 12, 0)).length, 0, "不补记安装之前的日期");

console.log("\n[9] 示例数据与提醒");
const demo = D.seedDemo();
ok(demo.transactions.length >= 20, "示例账目数量");
ok(demo.transactions.some(t => t.status === "pending"), "示例包含待确认");
ok(D.computeStats(demo).available > 0, "示例可用余额为正");
const ics = D.buildICS(demo.profile, new Date(2026, 10, 30));
ok(ics.includes("RRULE:FREQ=DAILY"), "日历每天重复");
ok(ics.includes("VALARM"), "日历提醒");
ok(D.reminderDue({ profile: { reminderEnabled: true, reminderTime: "00:00" }, transactions: [], lastNotified: "" }, new Date(2026, 10, 30, 12, 0)), "到点且未记账 -> 提醒");

console.log("\n[10] 日历、课表与习惯");
const calendarState = D.seedCalendarDemo();
ok(calendarState.context.courses.length >= 10, "日历示范预置课表");
ok(calendarState.context.events.some(e => e.type === "social"), "预置社交日程");
const habit = D.computeHabit(calendarState, new Date(2026, 10, 30, 13, 0));
ok(habit.weekLoad.hours > 20, "满课周课时计算", String(habit.weekLoad.hours));
ok(habit.weekLoad.level === "high", "满课周级别");
eq(habit.socialCount, 3, "本月聚餐次数");
ok(habit.nudge.kind === "weekend", "满课周末给出放松提醒");
ok(habit.nudge.body.includes("人均控制在"), "提醒包含可执行的人均建议");
ok(!JSON.stringify(calendarState.transactions).includes("黄天宇"), "示范不含个人转账对象");
ok(!JSON.stringify(calendarState.transactions).includes("共青"), "示范不含个人商户信息");

console.log("\n[11] 债务还款计划");
const debtState = D.seedCalendarDemo();
const debtPlan = D.debtSummary(debtState, new Date(2026, 10, 30, 13, 0));
eq(debtPlan.totalBalance, 12480, "欠款总余额");
eq(debtPlan.minTotal, 2100, "最低还款合计");
ok(debtPlan.gap > 0, "本月存在还款缺口");
ok(debtPlan.protectedLabels.includes("基本社交"), "基本社交被标记为保护分类");
ok(debtPlan.flex.every(f => f.key !== "food" && f.key !== "transport" && f.key !== "health"), "保护分类不进入可优化列表");
ok(!debtPlan.feasible || debtPlan.payoff, "有缺口时不会伪造可还清计划");
const debtStats = D.computeStats(Object.assign({}, D.defaultState(), {
  profile: Object.assign(D.defaultState().profile, { monthlyBudget: 1000, fixedExpenses: [], monthStartDay: 1 }),
  debts: [], transactions: [
    { id: "d1", type: "debt", amount: 200, date: "2026-11-02T12:00:00", category: "debt", status: "confirmed", source: "manual" }
  ]
}), new Date(2026, 10, 15, 12, 0));
near(debtStats.debtPaid, 200, "还款金额单独统计");
near(debtStats.available, 800, "还款从可用额度扣除");
near(debtStats.spent, 0, "还款不进入消费统计");

const borrowState = Object.assign(D.defaultState(), {
  profile: Object.assign(D.defaultState().profile, { monthlyBudget: 1000, fixedExpenses: [] }),
  debts: [{ id: "b1", creditor: "测试借款", principal: 300, balance: 300, apr: 12, minPayment: 100, dueDay: 8, paid: 0 }],
  transactions: [{
    id: "b1tx", type: "borrow", amount: 300, date: "2026-11-02T12:00:00",
    category: "borrow", status: "confirmed", source: "manual", debtId: "b1"
  }]
});
const borrowStats = D.computeStats(borrowState, new Date(2026, 10, 15, 12, 0));
const borrowPlan = D.debtSummary(borrowState, new Date(2026, 10, 15, 12, 0));
near(borrowStats.available, 1000, "借款不增加本月可用");
near(borrowStats.spent, 0, "借款不进入消费统计");
eq(borrowStats.income, 0, "借款不计入收入");
eq(borrowPlan.totalBalance, 300, "借款增加欠款余额");

const neutralState = Object.assign(D.defaultState(), {
  profile: Object.assign(D.defaultState().profile, { monthlyBudget: 1000, fixedExpenses: [] }),
  transactions: [{
    id: "n1", type: "neutral", amount: 200, date: "2026-11-02T12:00:00",
    category: "neutral", status: "confirmed", source: "manual"
  }]
});
const neutralStats = D.computeStats(neutralState, new Date(2026, 10, 15, 12, 0));
near(neutralStats.available, 1000, "不计收支不改变可用");
near(neutralStats.spent, 0, "不计收支不进入支出");
eq(neutralStats.income, 0, "不计收支不进入收入");

console.log("\n[12] 生活费下限");
const negativeBudget = D.migrate({ profile: { monthlyBudget: -500 } });
eq(negativeBudget.profile.monthlyBudget, 0, "旧数据负数生活费归零");
const zeroBudgetState = Object.assign(D.defaultState(), {
  profile: Object.assign(D.defaultState().profile, { monthlyBudget: 0, fixedExpenses: [] }),
  transactions: []
});
const zeroBudgetStats = D.computeStats(zeroBudgetState, new Date(2026, 10, 15, 12, 0));
eq(zeroBudgetStats.budget, 0, "生活费最低统计为 0");
ok(zeroBudgetStats.available >= 0, "没有支出和欠款时可用不为负");

console.log("\n[13] CSV 导出");
const csv = D.exportCSV(demo);
ok(csv.startsWith("\uFEFF"), "带 BOM，Excel 中文不乱码");
ok(csv.includes("食堂"), "包含账目");

console.log("\n--------------------------------");
console.log(`通过 ${pass}，失败 ${fail}`);
if (fail) {
  console.log("\n失败项：\n- " + failures.join("\n- "));
  process.exit(1);
}
