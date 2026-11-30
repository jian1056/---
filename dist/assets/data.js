/* 轻账 · 数据层与规则引擎 */
(function () {
  const QZ = (window.QZ = window.QZ || {});
  const STORAGE_KEY = "qz_state_v1";

  const CATEGORIES = {
    food: { key: "food", label: "餐饮", icon: "bowl", color: "#ee8b5c", tint: "#fdeee6" },
    transport: { key: "transport", label: "交通", icon: "bus", color: "#7aa2f7", tint: "#eaf1ff" },
    study: { key: "study", label: "学习", icon: "book", color: "#a48af5", tint: "#f1ecff" },
    shopping: { key: "shopping", label: "购物", icon: "bag", color: "#e4b34e", tint: "#fdf4dd" },
    fun: { key: "fun", label: "娱乐", icon: "game", color: "#ee7da6", tint: "#fdecf3" },
    housing: { key: "housing", label: "居住", icon: "house", color: "#6fc3a2", tint: "#e9f7f1" },
    telecom: { key: "telecom", label: "通讯", icon: "phone", color: "#69b8c9", tint: "#e8f6f8" },
    health: { key: "health", label: "医疗", icon: "heart", color: "#e27474", tint: "#fdecec" },
    social: { key: "social", label: "基本社交", icon: "gift", color: "#d28ec6", tint: "#f9ecf7" },
    other: { key: "other", label: "其他", icon: "dots", color: "#9b9f91", tint: "#f0efe8" },
    allowance: { key: "allowance", label: "生活费", icon: "wallet", color: "#7d9b32", tint: "#eef7d3" },
    parttime: { key: "parttime", label: "兼职", icon: "trending-up", color: "#2f9e67", tint: "#e7f6ed" },
    scholarship: { key: "scholarship", label: "奖学金", icon: "target", color: "#c69c31", tint: "#fbf3db" },
    refund: { key: "refund", label: "退款", icon: "rotate-ccw", color: "#3d9fbf", tint: "#e8f6fa" },
    other_income: { key: "other_income", label: "其他收入", icon: "arrow-down-left", color: "#5a9f7c", tint: "#eaf6f0" },
    transfer: { key: "transfer", label: "转账", icon: "transfer", color: "#8b8f83", tint: "#f1f0ea" },
    debt: { key: "debt", label: "还款", icon: "credit-card", color: "#c4543e", tint: "#fbeae5" },
    borrow: { key: "borrow", label: "借款", icon: "wallet", color: "#a56a18", tint: "#fbf0d8" },
    neutral: { key: "neutral", label: "不计收支", icon: "minus", color: "#8b8f83", tint: "#f1f0ea" }
  };

  const EXPENSE_CATS = ["food", "transport", "study", "shopping", "fun", "housing", "telecom", "health", "social", "other"];
  const INCOME_CATS = ["allowance", "parttime", "scholarship", "refund", "other_income"];

  const SOURCES = {
    wechat: { key: "wechat", label: "微信", full: "微信支付", logo: "微" },
    alipay: { key: "alipay", label: "支付宝", full: "支付宝", logo: "支" },
    bank: { key: "bank", label: "银行卡", full: "银行卡", logo: "卡" },
    manual: { key: "manual", label: "手动", full: "手动记账", logo: "手" },
    auto: { key: "auto", label: "智能补记", full: "智能补记", logo: "补" }
  };

  const CITY_TIERS = {
    tier1: { key: "tier1", label: "一线", hint: "北上广深", living: 2500, meals: { breakfast: 6, lunch: 18, dinner: 16 }, buffer: 500 },
    tier2: { key: "tier2", label: "新一线 / 二线", hint: "杭州 · 成都 · 武汉", living: 2000, meals: { breakfast: 5, lunch: 15, dinner: 14 }, buffer: 400 },
    tier3: { key: "tier3", label: "三线及以下", hint: "地级市 · 县城", living: 1500, meals: { breakfast: 4, lunch: 12, dinner: 11 }, buffer: 300 }
  };

  const DEFAULT_FIXED = [
    { id: "fx-phone", name: "手机套餐", amount: 39, day: 5, cat: "telecom" },
    { id: "fx-dorm", name: "宿舍水电", amount: 50, day: 10, cat: "housing" },
    { id: "fx-video", name: "视频会员", amount: 15, day: 18, cat: "fun" }
  ];

  function defaultState() {
    return {
      version: 1,
      schemaVersion: 2,
      hasOnboarded: false,
      demo: false,
      profile: {
        name: "同学",
        cityTier: "tier2",
        monthlyBudget: 2000,
        monthStartDay: 1,
        meals: { breakfast: 5, lunch: 15, dinner: 14 },
        fixedExpenses: DEFAULT_FIXED.map(x => Object.assign({}, x)),
        savingsGoal: 200,
        reminderEnabled: true,
        reminderTime: "21:30",
        notifications: false,
        autoConfirm: true,
        autoFillWeekend: false,
        socialBudget: 200,
        funBudget: 300,
        debtStrategy: "avalanche",
        protectedCategories: ["food", "transport", "health", "social"],
        privacy: { pinHash: "", salt: "", hideAmounts: false },
        createdAt: new Date().toISOString()
      },
      debts: [],
      context: {
        semesterStart: dateKey(startOfWeek(new Date())),
        totalWeeks: 18,
        classLoadThreshold: 20,
        courses: [],
        events: []
      },
      transactions: [],
      imports: [],
      lastNotified: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  function uid(prefix) {
    return (prefix || "tx") + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return migrate(parsed);
    } catch (e) {
      console.warn("轻账：读取本地数据失败", e);
      return defaultState();
    }
  }
  function migrate(saved) {
    const base = defaultState();
    const s = Object.assign(base, saved || {});
    s.schemaVersion = 2;
    s.profile = Object.assign(base.profile, (saved && saved.profile) || {});
    s.profile.monthlyBudget = Math.max(0, Number(s.profile.monthlyBudget) || 0);
    s.profile.meals = Object.assign({ breakfast: 5, lunch: 15, dinner: 14 }, (s.profile && s.profile.meals) || {});
    s.profile.fixedExpenses = Array.isArray(s.profile.fixedExpenses) ? s.profile.fixedExpenses : base.profile.fixedExpenses;
    s.profile.privacy = Object.assign({ pinHash: "", salt: "", hideAmounts: false }, (saved && saved.profile && saved.profile.privacy) || {});
    s.profile.protectedCategories = Array.isArray(s.profile.protectedCategories) ? s.profile.protectedCategories : ["food", "transport", "health", "social"];
    s.debts = Array.isArray(s.debts) ? s.debts : [];
    s.debts.forEach(d => {
      d.dueDay = Math.max(1, Math.min(31, Number(d.dueDay) || 1));
      if (!d.dueDate || isNaN(parseDate(d.dueDate).getTime())) d.dueDate = dateKey(nextDebtDue(d.dueDay, new Date()));
      d.principal = Math.max(0, Number(d.principal) || 0);
      d.balance = Math.max(0, Number(d.balance) || 0);
      d.paid = Math.max(0, Number(d.paid) || 0);
      d.minPayment = Math.max(0, Number(d.minPayment) || 0);
      d.apr = Math.max(0, Number(d.apr) || 0);
      d.reconcileAdjustment = isFinite(Number(d.reconcileAdjustment)) ? Number(d.reconcileAdjustment) : 0;
    });
    s.context = Object.assign(base.context, (saved && saved.context) || {});
    s.context.courses = Array.isArray(s.context.courses) ? s.context.courses : [];
    s.context.events = Array.isArray(s.context.events) ? s.context.events : [];
    s.transactions = Array.isArray(s.transactions) ? s.transactions : [];
    s.imports = Array.isArray(s.imports) ? s.imports : [];
    s.transactions.forEach(t => {
      if (!t.id) t.id = uid("tx");
      if (!t.status) t.status = "confirmed";
      if (typeof t.includeInBudget !== "boolean") t.includeInBudget = t.type === "income" ? true : false;
      if (!t.category) t.category = t.type === "transfer" ? "transfer" : t.type === "income" ? "other_income" : t.type === "borrow" ? "borrow" : t.type === "neutral" ? "neutral" : "other";
      if (!t.source) t.source = "manual";
      if (!t.scene) t.scene = "";
      if (!Array.isArray(t.imageIds)) t.imageIds = [];
    });
    return s;
  }
  function save(state) {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.warn("轻账：保存失败", e);
      try { window.dispatchEvent(new CustomEvent("qz-save-error", { detail: e })); } catch (e2) {}
      return false;
    }
  }
  function clearStorage() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
  }

  /* ---------- 日期与金额 ---------- */
  function pad2(n) { return String(n).padStart(2, "0"); }
  function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function endOfDay(d) { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function dateKey(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function parseDate(s) {
    if (s instanceof Date) return new Date(s);
    if (!s) return new Date(NaN);
    const d = new Date(s);
    return isNaN(d.getTime()) ? new Date(NaN) : d;
  }
  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
  function startOfWeek(d) {
    const x = startOfDay(d || new Date());
    const day = x.getDay() || 7;
    return addDays(x, 1 - day);
  }
  function weekIndexFor(date, semesterStart) {
    const start = startOfWeek(parseDate(semesterStart) || new Date());
    return Math.floor((startOfWeek(date) - start) / 604800000) + 1;
  }
  function weekMatches(spec, week) {
    if (spec == null || spec === "" || spec === "全部" || spec === "全周") return true;
    return String(spec).split(/[,，、;；]/).some(part => {
      const s = part.trim();
      const m = s.match(/^(\d+)\s*[-~到]\s*(\d+)$/);
      if (m) return week >= +m[1] && week <= +m[2];
      return Number(s) === week;
    });
  }
  function courseActive(course, week) {
    if (!course) return false;
    if (!weekMatches(course.weeks, week)) return false;
    if (course.oddEven === "odd" && week % 2 === 0) return false;
    if (course.oddEven === "even" && week % 2 === 1) return false;
    return true;
  }
  function weekdayCN(d) { return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()]; }
  function monthCN(d) { return (d.getMonth() + 1) + "月"; }
  function dateLabel(d) {
    const today = startOfDay(new Date());
    const x = startOfDay(d);
    const diff = Math.round((today - x) / 86400000);
    if (diff === 0) return "今天";
    if (diff === 1) return "昨天";
    if (diff === 2) return "前天";
    return (d.getMonth() + 1) + "月" + d.getDate() + "日";
  }
  function fullDateLabel(d) {
    return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + weekdayCN(d);
  }
  function monthDay(d) { return (d.getMonth() + 1) + "/" + d.getDate(); }
  function timeHM(d) { return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }

  function fmtMoney(n, decimals) {
    const v = Number(n) || 0;
    const d = decimals == null ? 2 : decimals;
    return v.toLocaleString("zh-CN", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function fmtSmart(n) {
    const v = Math.round((Number(n) || 0) * 100) / 100;
    return v.toLocaleString("zh-CN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  }
  function parseAmountInput(v) {
    const n = Number(String(v == null ? "" : v).replace(/[^\d.-]/g, ""));
    return isFinite(n) ? n : NaN;
  }
  function roundMoney(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function roundHalf(n) { return Math.round((Number(n) || 0) * 2) / 2; }

  /* ---------- 账期 ---------- */
  function cycleFor(ref, startDay) {
    const now = startOfDay(ref || new Date());
    const sd = Math.max(1, Math.min(28, Number(startDay) || 1));
    let y = now.getFullYear(), m = now.getMonth();
    let start = new Date(y, m, Math.min(sd, daysInMonth(y, m)));
    if (now < start) {
      m -= 1;
      start = new Date(y, m, Math.min(sd, daysInMonth(y, m)));
    }
    const nextM = m + 1;
    let end = new Date(y, nextM, Math.min(sd, daysInMonth(y, nextM)));
    end = addDays(end, -1);
    const totalDays = Math.round((end - start) / 86400000) + 1;
    const elapsed = Math.round((now - start) / 86400000) + 1;
    return {
      start, end, totalDays,
      dayIndex: Math.max(1, Math.min(totalDays, elapsed)),
      daysLeft: Math.max(0, totalDays - Math.max(1, elapsed) + 1),
      label: (start.getMonth() + 1) + "月"
    };
  }

  function inRange(t, start, end) {
    const d = parseDate(t.date);
    return !isNaN(d) && d >= start && d <= end;
  }
  function isCounted(t) { return t.status === "confirmed" && !t.exclude && t.type !== "neutral"; }
  function isPending(t) { return t.status === "pending" && !t.exclude; }

  /* ---------- 预算计算 ---------- */
  function computeStats(state, ref) {
    const now = ref ? new Date(ref) : new Date();
    const profile = state.profile;
    const cycle = cycleFor(now, profile.monthStartDay);
    const txs = state.transactions || [];
    const cycleTx = txs.filter(t => inRange(t, cycle.start, endOfDay(cycle.end)));
    const counted = cycleTx.filter(isCounted);
    const spent = roundMoney(counted.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0));
    const pendingSpent = roundMoney(cycleTx.filter(t => t.type === "expense" && isPending(t)).reduce((s, t) => s + t.amount, 0));
    const income = roundMoney(counted.filter(t => t.type === "income" && t.includeInBudget).reduce((s, t) => s + t.amount, 0));
    const incomeAll = roundMoney(counted.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0));
    const debtPaid = roundMoney(counted.filter(t => t.type === "debt").reduce((s, t) => s + t.amount, 0));
    const budget = Math.max(0, Number(profile.monthlyBudget) || 0);
    const available = roundMoney(budget + income - spent - debtPaid);
    const base = budget + income;
    const percent = base > 0 ? Math.max(0, Math.min(100, spent / base * 100)) : 0;

    const fixed = (profile.fixedExpenses || []).reduce((s, f) => s + (Number(f.amount) || 0), 0);
    const todayDay = now.getDate();
    const todayKey = dateKey(now);
    const upcomingFixed = (profile.fixedExpenses || []).reduce((s, f) => {
      const d = Math.max(1, Math.min(31, Number(f.day) || 1));
      let fixedDate = new Date(cycle.start.getFullYear(), cycle.start.getMonth(), Math.min(d, daysInMonth(cycle.start.getFullYear(), cycle.start.getMonth())));
      if (fixedDate < cycle.start) fixedDate = new Date(cycle.start.getFullYear(), cycle.start.getMonth() + 1, Math.min(d, daysInMonth(cycle.start.getFullYear(), cycle.start.getMonth() + 1)));
      const paidToday = txs.some(t => t.type === "expense" && t.status === "confirmed" && dateKey(parseDate(t.date)) === todayKey && t.category === f.cat && Number(t.amount) >= Number(f.amount) - 0.01);
      const shouldReserve = fixedDate > startOfDay(now) || (dateKey(fixedDate) === todayKey && !paidToday);
      return s + (shouldReserve && fixedDate <= cycle.end ? (Number(f.amount) || 0) : 0);
    }, 0);
    const reserve = Math.max(0, upcomingFixed);
    const safeDaily = cycle.daysLeft > 0 ? Math.max(0, (available - reserve) / cycle.daysLeft) : 0;

    const today = startOfDay(now);
    const todayTx = txs.filter(t => inRange(t, today, endOfDay(today)));
    const todaySpent = roundMoney(todayTx.filter(t => t.type === "expense" && isCounted(t)).reduce((s, t) => s + t.amount, 0));
    const todayMeals = roundMoney(todayTx.filter(t => t.type === "expense" && isCounted(t) && t.category === "food").reduce((s, t) => s + t.amount, 0));
    const todayPending = todayTx.filter(t => isPending(t)).length;

    const mealDaily = (Number(profile.meals.breakfast) || 0) + (Number(profile.meals.lunch) || 0) + (Number(profile.meals.dinner) || 0);
    const unmarked = txs.filter(isPending).sort((a, b) => parseDate(b.date) - parseDate(a.date));

    const cats = {};
    counted.filter(t => t.type === "expense").forEach(t => {
      const c = CATEGORIES[t.category] ? t.category : "other";
      if (!cats[c]) cats[c] = { key: c, amount: 0, count: 0 };
      cats[c].amount += t.amount; cats[c].count++;
    });
    const breakdown = Object.values(cats).map(c => Object.assign({}, c, CATEGORIES[c.key], { pct: spent > 0 ? c.amount / spent * 100 : 0 })).sort((a, b) => b.amount - a.amount);

    const week = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      const total = roundMoney(txs.filter(t => t.type === "expense" && isCounted(t) && inRange(t, startOfDay(d), endOfDay(d))).reduce((s, t) => s + t.amount, 0));
      week.push({ date: d, label: ["日", "一", "二", "三", "四", "五", "六"][d.getDay()], total, today: i === 0 });
    }
    const weekMax = Math.max(1, ...week.map(w => w.total));

    const monthSpent = roundMoney(txs.filter(t => t.type === "expense" && isCounted(t) && inRange(t, startOfMonth(now), endOfDay(cycle.end))).reduce((s, t) => s + t.amount, 0));

    return {
      cycle, spent, pendingSpent, income, incomeAll, debtPaid, budget, available, percent, fixed,
      upcomingFixed: roundMoney(upcomingFixed), reserve: roundMoney(reserve), safeDaily: roundMoney(safeDaily),
      todaySpent, todayMeals, todayPending, mealDaily, unmarked, breakdown, week, weekMax,
      daysLeft: cycle.daysLeft, dayIndex: cycle.dayIndex,
      status: available < 0 ? "over" : percent >= 82 ? "tight" : "ok",
      extraIncome: income
    };
  }

  /* ---------- 日历、课表与习惯 ---------- */
  function courseHours(course) {
    const m1 = String(course.start || "08:00").split(":").map(Number);
    const m2 = String(course.end || "09:40").split(":").map(Number);
    return Math.max(0, (m2[0] * 60 + m2[1] - m1[0] * 60 - m1[1]) / 60);
  }
  function classLoadForWeek(state, ref) {
    const ctx = state.context || {};
    const start = startOfWeek(ref || new Date());
    const week = weekIndexFor(start, ctx.semesterStart);
    const courses = (ctx.courses || []).filter(c => courseActive(c, week));
    const days = {};
    let hours = 0;
    courses.forEach(c => {
      const h = courseHours(c);
      hours += h;
      days[c.day] = (days[c.day] || 0) + h;
    });
    const threshold = Number(ctx.classLoadThreshold) || 20;
    return {
      week, start, courses,
      hours: Math.round(hours * 10) / 10,
      days: Object.keys(days).length,
      byDay: days,
      threshold,
      level: hours >= threshold ? "high" : hours >= threshold * 0.65 ? "medium" : "light"
    };
  }
  function eventsForDate(state, date) {
    const key = dateKey(parseDate(date));
    return (state.context && state.context.events || []).filter(e => e.date === key).sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  }
  function socialEventsInMonth(state, ref) {
    const now = ref ? new Date(ref) : new Date();
    const prefix = now.getFullYear() + "-" + pad2(now.getMonth() + 1);
    return (state.context && state.context.events || []).filter(e => e.type === "social" && String(e.date).startsWith(prefix));
  }
  function computeHabit(state, ref) {
    const now = ref ? new Date(ref) : new Date();
    const stats = computeStats(state, now);
    const today = startOfDay(now);
    const tx = (state.transactions || []).filter(isCounted);
    const weekLoad = classLoadForWeek(state, now);
    const socialEvents = socialEventsInMonth(state, now);
    const socialFromScene = new Set(tx.filter(t => t.type === "expense" && t.scene === "social").map(t => dateKey(parseDate(t.date))));
    const socialCount = socialEvents.length || socialFromScene.size;
    const socialSpend = roundMoney(tx.filter(t => t.type === "expense" && (t.scene === "social" || t.category === "social") && t.date.slice(0, 7) === dateKey(now).slice(0, 7)).reduce((s, t) => s + t.amount, 0));
    const funSpend = roundMoney(tx.filter(t => t.type === "expense" && (t.category === "fun" || t.category === "social" || t.scene === "social") && t.date.slice(0, 7) === dateKey(now).slice(0, 7)).reduce((s, t) => s + t.amount, 0));
    const weekdayTotal = { sum: 0, days: 0 };
    const weekendTotal = { sum: 0, days: 0 };
    const dataDays = new Set();
    for (let i = 0; i < 28; i++) {
      const d = addDays(today, -i);
      const total = tx.filter(t => t.type === "expense" && inRange(t, startOfDay(d), endOfDay(d))).reduce((s, t) => s + t.amount, 0);
      if (total > 0) dataDays.add(dateKey(d));
      if (d.getDay() === 0 || d.getDay() === 6) { weekendTotal.sum += total; weekendTotal.days++; }
      else { weekdayTotal.sum += total; weekdayTotal.days++; }
    }
    const recent = [];
    for (let i = 0; i < 14; i++) {
      const d = addDays(today, -i);
      recent.push(tx.filter(t => t.type === "expense" && inRange(t, startOfDay(d), endOfDay(d))).reduce((s, t) => s + t.amount, 0));
    }
    const recentDaily = recent.reduce((s, x) => s + x, 0) / 14;
    const projected = roundMoney(stats.spent + recentDaily * Math.max(0, stats.daysLeft - 1));
    const weekendSpend = [];
    for (let w = 1; w <= 4; w++) {
      const sat = addDays(startOfWeek(today), -7 * w + 5);
      const sun = addDays(sat, 1);
      weekendSpend.push(tx.filter(t => t.type === "expense" && (inRange(t, startOfDay(sat), endOfDay(sat)) || inRange(t, startOfDay(sun), endOfDay(sun)))).reduce((s, t) => s + t.amount, 0));
    }
    const weekendAvg = weekendSpend.length ? weekendSpend.reduce((s, x) => s + x, 0) / weekendSpend.length : 0;
    const weekendForecast = roundMoney(weekendAvg * (weekLoad.level === "high" ? 1.15 : 1));
    const nextSat = (() => {
      const d = new Date(today);
      const delta = (6 - d.getDay() + 7) % 7;
      return addDays(d, delta);
    })();
    const nextSun = addDays(nextSat, 1);
    const funBudget = Number(state.profile.funBudget) || 300;
    const socialBudget = Number(state.profile.socialBudget) || 200;
    const funRemaining = roundMoney(funBudget - funSpend);
    const socialRemaining = roundMoney(socialBudget - socialSpend);
    const cap = Math.max(30, Math.min(120, Math.round((Math.max(0, stats.available - stats.reserve) / Math.max(1, stats.daysLeft)) * 0.8 / 10) * 10));
    let nudge;
    if (weekLoad.level === "high" && stats.available > 0) {
      nudge = {
        kind: "weekend",
        title: "这周辛苦了，周末可以放松",
        body: `本周 ${weekLoad.hours} 节课，${socialCount ? "本月已经聚餐 " + socialCount + " 次；" : ""}如果周六聚餐，人均控制在 ¥${cap} 以内，月底大约还能留下 ¥${Math.max(0, Math.round(stats.available - Math.min(stats.available, cap) - stats.reserve))}。`,
        reasons: [`本周课时 ${weekLoad.hours}h`, socialCount ? `本月聚餐 ${socialCount} 次` : "暂未记录聚餐", `本月可用 ¥${fmtMoney(stats.available)}`]
      };
    } else if (projected > stats.budget && stats.budget > 0) {
      nudge = {
        kind: "forecast",
        title: "按现在节奏，月底可能会紧一点",
        body: `已花 ¥${fmtMoney(stats.spent)}，按最近两周节奏预计月底约 ¥${fmtMoney(projected)}，比预算多 ¥${fmtMoney(projected - stats.budget)}。可以先把接下来的聚餐人均控制在 ¥${cap} 内。`,
        reasons: [`近两周日均 ¥${fmtMoney(recentDaily)}`, `本月预算 ¥${fmtMoney(stats.budget, 0)}`, `剩余 ${stats.daysLeft} 天`]
      };
    } else if (socialCount >= 3) {
      nudge = {
        kind: "social",
        title: "最近社交节奏有点密",
        body: `本月已经聚餐 ${socialCount} 次，社交支出 ¥${fmtMoney(socialSpend)}。本月还可以放松，但可以把下一次人均控制在 ¥${Math.max(30, Math.min(80, cap))} 左右。`,
        reasons: [`聚餐 ${socialCount} 次`, `社交预算剩余 ¥${fmtMoney(Math.max(0, socialRemaining))}`, `娱乐预算剩余 ¥${fmtMoney(Math.max(0, funRemaining))}`]
      };
    } else {
      nudge = {
        kind: "steady",
        title: "本周节奏平稳",
        body: `本周 ${weekLoad.hours} 节课，本月可用 ¥${fmtMoney(stats.available)}。按自己的节奏来，不需要刻意压缩生活。`,
        reasons: [`本周课时 ${weekLoad.hours}h`, `本月聚餐 ${socialCount} 次`, `日均可用 ¥${fmtMoney(stats.safeDaily)}`]
      };
    }
    return {
      now, stats, weekLoad, socialCount, socialSpend, funSpend,
      socialBudget, socialRemaining, funBudget, funRemaining,
      weekdayAvg: roundMoney(weekdayTotal.sum / Math.max(1, weekdayTotal.days)),
      weekendAvg: roundMoney(weekendTotal.sum / Math.max(1, weekendTotal.days)),
      weekendForecast, recentDaily: roundMoney(recentDaily), projected,
      projectedGap: roundMoney(projected - stats.budget), cap,
      nextSat, nextSun,
      confidence: dataDays.size >= 8 ? "ok" : dataDays.size >= 4 ? "warm" : "cold",
      dataDays: dataDays.size,
      nudge
    };
  }

  /* ---------- 债务与还款计划 ---------- */
  const DEBT_PROTECTED = ["food", "transport", "health", "social"];
  const FLEX_CATEGORIES = ["shopping", "fun", "other"];

  function activeDebts(state) {
    return (state.debts || []).filter(d => Number(d.balance) > 0);
  }
  function nextDebtDue(day, ref) {
    const now = startOfDay(ref || new Date());
    const d = Math.max(1, Math.min(31, Number(day) || 1));
    let x = new Date(now.getFullYear(), now.getMonth(), Math.min(d, daysInMonth(now.getFullYear(), now.getMonth())));
    if (x < now) x = new Date(now.getFullYear(), now.getMonth() + 1, Math.min(d, daysInMonth(now.getFullYear(), now.getMonth() + 1)));
    return x;
  }
  function debtDueDate(debt, ref) {
    if (debt && debt.dueDate) {
      const d = parseDate(debt.dueDate);
      if (!isNaN(d.getTime())) return d;
    }
    return nextDebtDue(debt && debt.dueDay, ref || new Date());
  }
  function debtSummary(state, ref) {
    const now = ref ? new Date(ref) : new Date();
    const stats = computeStats(state, now);
    const debts = activeDebts(state);
    const totalBalance = roundMoney(debts.reduce((s, d) => s + Number(d.balance || 0), 0));
    const totalPrincipal = roundMoney(debts.reduce((s, d) => s + Number(d.principal || d.balance || 0), 0));
    const totalPaid = roundMoney((state.debts || []).reduce((s, d) => s + Number(d.paid || 0), 0));
    const minTotal = roundMoney(debts.reduce((s, d) => s + Math.max(0, Number(d.minPayment) || 0), 0));
    const capacity = Math.max(0, roundMoney(stats.available - stats.reserve));
    const gap = Math.max(0, roundMoney(minTotal - capacity));
    const protectedKeys = (state.profile.protectedCategories || DEBT_PROTECTED).filter(k => CATEGORIES[k]);
    const protectedLabels = protectedKeys.map(k => CATEGORIES[k].label);
    const monthStart = addDays(startOfDay(now), -30);
    const flex = [];
    let flexTotal = 0;
    FLEX_CATEGORIES.forEach(k => {
      const amount = roundMoney((state.transactions || []).filter(t => t.type === "expense" && t.status === "confirmed" && t.category === k && inRange(t, monthStart, endOfDay(now))).reduce((s, t) => s + t.amount, 0));
      if (amount > 0) { flex.push({ key: k, label: CATEGORIES[k].label, amount, cut: 0, target: amount }); flexTotal += amount; }
    });
    flex.sort((a, b) => b.amount - a.amount);
    let remainingGap = gap;
    if (remainingGap > 0 && flexTotal > 0) {
      flex.forEach(f => {
        if (remainingGap <= 0) return;
        const maxCut = roundMoney(f.amount * 0.5);
        const cut = Math.min(maxCut, remainingGap);
        f.cut = Math.max(0, Math.min(maxCut, Math.ceil(cut)));
        f.target = roundMoney(Math.max(0, f.amount - f.cut));
        remainingGap = roundMoney(remainingGap - f.cut);
      });
    }
    const totalCuts = roundMoney(flex.reduce((s, f) => s + f.cut, 0));
    const capacityAfter = roundMoney(capacity + totalCuts);
    const feasible = capacityAfter >= minTotal || minTotal === 0;
    const payment = feasible ? Math.max(minTotal, capacityAfter) : 0;
    const payoff = feasible && debts.length && payment > 0 ? simulatePayoff(debts, payment, state.profile.debtStrategy || "avalanche") : null;
    const dueList = debts.map(d => Object.assign({}, d, { nextDue: debtDueDate(d, now) })).sort((a, b) => a.nextDue - b.nextDue);
    return {
      stats, debts, dueList, totalBalance, totalPrincipal, totalPaid, minTotal,
      capacity, gap, feasible, payment, capacityAfter, protectedKeys, protectedLabels,
      flex, flexTotal, totalCuts, unresolved: Math.max(0, roundMoney(remainingGap)),
      strategy: state.profile.debtStrategy || "avalanche", payoff,
      progress: totalPrincipal > 0 ? Math.min(100, totalPaid / totalPrincipal * 100) : 0
    };
  }
  function simulatePayoff(debts, monthlyPayment, strategy) {
    const list = debts.map(d => ({
      id: d.id, creditor: d.creditor, principal: Number(d.principal) || 0,
      balance: Number(d.balance) || 0, apr: Number(d.apr) || 0,
      minPayment: Math.max(0, Number(d.minPayment) || 0), dueDay: d.dueDay
    }));
    let totalInterest = 0, months = 0;
    const schedule = [];
    while (list.some(d => d.balance > 0.01) && months < 360) {
      let interest = 0;
      list.forEach(d => {
        if (d.balance <= 0) return;
        const i = d.balance * d.apr / 1200;
        d.balance += i; interest += i;
      });
      totalInterest += interest;
      let pay = Math.max(0, monthlyPayment);
      // 先满足最低还款，避免逾期
      for (const d of list) {
        if (pay <= 0) break;
        if (d.balance <= 0) continue;
        const p = Math.min(pay, d.minPayment, d.balance);
        d.balance -= p; pay -= p;
      }
      // 剩余金额按策略集中还一笔
      const order = list.filter(d => d.balance > 0).sort((a, b) => strategy === "snowball" ? a.balance - b.balance : (b.apr - a.apr) || a.balance - b.balance);
      for (const d of order) {
        if (pay <= 0) break;
        const p = Math.min(pay, d.balance);
        d.balance -= p; pay -= p;
      }
      months++;
      schedule.push({ month: months, payment: roundMoney(monthlyPayment), interest: roundMoney(interest), remaining: roundMoney(list.reduce((s, d) => s + Math.max(0, d.balance), 0)) });
      if (monthlyPayment <= 0) break;
    }
    return {
      months, totalInterest: roundMoney(totalInterest), schedule: schedule.slice(0, 12),
      priority: list.slice().sort((a, b) => strategy === "snowball" ? a.balance - b.balance : b.apr - a.apr),
      unclear: months >= 360
    };
  }
  function debtsDueOn(state, date) {
    const d = parseDate(date);
    if (isNaN(d)) return [];
    const key = dateKey(d);
    return activeDebts(state).filter(x => dateKey(debtDueDate(x, d)) === key);
  }

  /* ---------- 分类规则 ---------- */
  const RULES = [
    { cat: "food", words: ["食堂", "饭堂", "餐厅", "餐饮", "外卖", "美团外卖", "饿了么", "米线", "麻辣烫", "冒菜", "火锅", "烧烤", "炸鸡", "汉堡", "麦当劳", "肯德基", "必胜客", "瑞幸", "星巴克", "蜜雪", "奶茶", "咖啡", "水果", "果切", "便利店", "全家", "罗森", "7-11", "零食", "面包", "早餐", "午餐", "晚餐", "夜宵", "小吃", "粉面", "面馆", "饺子", "馄饨", "煲仔饭", "黄焖鸡", "沙县", "兰州拉面", "食堂消费", "食品", "热卤", "现捞", "羊杂", "烘焙", "烤鸭", "小碗菜", "烤盘", "炒饭", "浇头", "铁板", "烤肉", "自助", "饮品", "凉皮", "火鸡面", "方便面", "米粉", "河粉", "炒面", "拌面", "拉面", "牛肉面", "盖饭", "拌饭", "包子", "绿豆饼", "点餐", "菜品", "饭", "幸运咖", "1点点", "一点点", "小面", "鲍师傅", "小笼", "大包", "鲜果园", "柠檬水", "薯条", "饮料", "嘻可鸭", "串山烧"] },
    { cat: "transport", words: ["地铁", "公交", "滴滴", "打车", "出租车", "高德打车", "曹操出行", "高铁", "火车", "12306", "航班", "机场", "机票", "共享单车", "哈啰", "青桔", "美团单车", "加油", "中石化", "中石油", "停车", "过路费", "交通卡", "车费", "出行", "船票", "汽车票"] },
    { cat: "study", words: ["打印", "复印", "书店", "图书", "教材", "文具", "课程", "网课", "培训", "考试", "报名费", "学费", "知网", "论文", "实验", "学术", "四六级", "雅思", "托福", "证书", "资料", "教育考试院", "CET"] },
    { cat: "shopping", words: ["淘宝", "天猫", "京东", "拼多多", "唯品会", "苏宁", "商场", "服装", "鞋", "帽子", "化妆", "护肤", "日用", "超市", "百货", "家居", "数码", "耳机", "手机壳", "快递", "菜鸟", "盒马", "名创优品", "无印良品", "优衣库", "抖音电商", "好想来", "赵一鸣", "充电宝", "盲盒", "潮玩"] },
    { cat: "fun", words: ["电影", "影院", "游戏", "steam", "valve", "视频会员", "音乐会员", "腾讯视频", "爱奇艺", "优酷", "哔哩哔哩", "b站", "ktv", "剧本杀", "桌游", "旅游", "门票", "景区", "健身", "游泳", "球馆", "演唱会", "展览", "密室", "乐园", "会员", "点券", "无畏", "腾讯", "网易buff", "buff", "鹰角", "米哈游", "网吧", "网费", "三角洲", "明日方舟"] },
    { cat: "housing", words: ["房租", "宿舍", "水费", "电费", "燃气", "物业", "宽带", "住宿", "酒店", "民宿", "维修", "生活缴费"] },
    { cat: "telecom", words: ["话费", "流量", "手机套餐", "中国移动", "中国联通", "中国电信", "充值话费", "校园网"] },
    { cat: "health", words: ["医院", "药店", "药房", "诊所", "挂号", "体检", "医保", "牙科", "口腔", "眼镜", "医疗", "药品"] },
    { cat: "social", words: ["礼物", "请客", "份子", "聚餐", "生日", "人情", "伴手礼", "花束"] }
  ];

  const HINT_MAP = [
    ["food", ["餐饮", "美食", "食品", "外卖", "咖啡", "茶饮"]],
    ["transport", ["交通", "出行", "打车", "地铁", "公交"]],
    ["study", ["学习", "教育", "图书", "文具", "培训"]],
    ["shopping", ["购物", "日用", "百货", "服饰", "数码", "电商"]],
    ["fun", ["娱乐", "休闲", "游戏", "影音", "会员", "旅游"]],
    ["housing", ["居住", "房租", "水电", "物业"]],
    ["telecom", ["通讯", "通信", "话费"]],
    ["health", ["医疗", "健康", "药品"]],
    ["social", ["人情", "社交", "礼物"]]
  ];

  function classify(text, hint) {
    const t = String(text || "").toLowerCase();
    const h = String(hint || "");
    if (h) {
      for (const [cat, words] of HINT_MAP) {
        if (words.some(w => h.indexOf(w) >= 0)) return { category: cat, confidence: 0.92, reason: "账单分类：" + h };
      }
    }
    let best = { category: "other", score: 0, word: "" };
    for (const rule of RULES) {
      let score = 0, hit = "";
      for (const w of rule.words) {
        if (t.indexOf(w.toLowerCase()) >= 0) {
          score += Math.min(6, w.length) + (t.indexOf(w.toLowerCase()) < 6 ? 1 : 0);
          if (!hit || w.length > hit.length) hit = w;
        }
      }
      if (score > best.score) best = { category: rule.cat, score, word: hit };
    }
    if (!best.score) return { category: "other", confidence: 0.25, reason: "未匹配到商户特征" };
    const confidence = best.score >= 8 ? 0.94 : best.score >= 4 ? 0.86 : 0.78;
    return { category: best.category, confidence, reason: "识别到「" + best.word + "」" };
  }

  function incomeCategory(text) {
    const t = String(text || "");
    if (/退款|退货|退回/.test(t)) return "refund";
    if (/兼职|工资|劳务|稿费|实习|助管|勤工|值班/.test(t)) return "parttime";
    if (/奖学金|助学金|补助|补贴/.test(t)) return "scholarship";
    if (/生活费|转账|红包|妈妈|爸爸|家里/.test(t)) return "allowance";
    return "other_income";
  }

  function enrich(tx, profile) {
    const t = Object.assign({}, tx);
    t.amount = roundMoney(Math.abs(Number(t.amount) || 0));
    t.type = t.type || (t.direction === "income" ? "income" : "expense");
    t.source = t.source || "manual";
    t.status = t.status || "pending";
    t.exclude = !!t.exclude;
    if (t.type === "transfer") {
      t.category = "transfer";
      t.includeInBudget = false;
      if (t.status !== "excluded") t.status = "pending";
      t.reviewReason = t.reviewReason || "转账需要确认是否计入收支";
      return t;
    }
    if (t.type === "income") {
      if (!t.category || !CATEGORIES[t.category] || EXPENSE_CATS.includes(t.category)) t.category = incomeCategory(t.merchant + " " + t.description);
      if (typeof t.includeInBudget !== "boolean") t.includeInBudget = t.category !== "allowance";
      if (t.confidence == null) t.confidence = 0.72;
      if (!t.status) t.status = "confirmed";
      if (t.status !== "excluded" && t.status !== "confirmed") {
        const autoConfirm = !profile || profile.autoConfirm !== false;
        t.status = (autoConfirm && t.confidence >= 0.55) ? "confirmed" : "pending";
      }
      t.reviewReason = t.reviewReason || (t.status === "pending" ? "收入类型需要确认" : "");
      return t;
    }
    // 支出
    t.type = "expense";
    const res = classify([t.merchant, t.description, t.categoryHint, t.rawStatus].filter(Boolean).join(" "), t.categoryHint);
    if (!t.category || !CATEGORIES[t.category] || INCOME_CATS.includes(t.category)) {
      t.category = res.category;
      t.confidence = t.confidence == null ? res.confidence : t.confidence;
      t.reviewReason = res.reason;
    }
    if (t.confidence == null) t.confidence = res.confidence;
    if (t.status !== "excluded" && t.status !== "confirmed") {
      const autoConfirm = !profile || profile.autoConfirm !== false;
      const low = t.confidence < 0.7 || t.category === "other" || t.needsReview;
      t.status = (autoConfirm && !low) ? "confirmed" : "pending";
    }
    if (t.status === "pending" && !t.reviewReason) t.reviewReason = "分类置信度较低，需要确认";
    if (typeof t.includeInBudget !== "boolean") t.includeInBudget = false;
    return t;
  }

  function makeDedupe(tx) {
    if (tx.dedupeKey) return tx.dedupeKey;
    const src = tx.source || "manual";
    const dt = parseDate(tx.date);
    const stamp = isNaN(dt) ? String(tx.date) : dateKey(dt) + "T" + pad2(dt.getHours()) + ":" + pad2(dt.getMinutes()) + ":" + pad2(dt.getSeconds());
    return src + "|" + stamp + "|" + Number(tx.amount).toFixed(2) + "|" + String(tx.merchant || "").replace(/\s/g, "") + "|" + tx.type;
  }

  /* ---------- 智能补记 ---------- */
  function hashString(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rngFor(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function mealAmount(base, rng, low, high) {
    return Math.max(1, roundHalf(base * (low + rng() * (high - low))));
  }

  function generateDay(date, profile, includeWeekend) {
    const meals = profile.meals || { breakfast: 5, lunch: 15, dinner: 14 };
    const seed = hashString(dateKey(date) + "|" + meals.breakfast + "|" + meals.lunch + "|" + meals.dinner + "|" + (includeWeekend ? "w" : "n"));
    const rng = rngFor(seed);
    const items = [];
    const day = date.getDay();
    const isWeekend = day === 0 || day === 6;
    const push = (category, merchant, amount, hour, minute, desc) => {
      if (amount <= 0) return;
      items.push({ category, merchant, amount: roundHalf(amount), date: dateKey(date) + "T" + pad2(hour) + ":" + pad2(minute) + ":00", description: desc || "" });
    };

    if (rng() > 0.14) push("food", "一食堂 · 早餐", mealAmount(meals.breakfast, rng, 0.82, 1.12), 7, 25, "早餐");
    push("food", "二食堂 · 自选餐", mealAmount(meals.lunch, rng, 0.9, 1.18), 12, 10, "午餐");
    push("food", "一食堂 · 晚餐", mealAmount(meals.dinner, rng, 0.86, 1.14), 17, 45, "晚餐");

    if (rng() > 0.62) push("food", rng() > 0.5 ? "蜜雪冰城" : "水果店", roundHalf(3 + rng() * 7), 15, 20, "饮料 / 水果");
    if (!isWeekend && rng() > 0.34) push("transport", "地铁 / 公交", roundHalf(2 + rng() * 4), 8, 5, "通勤");
    if (rng() > 0.82) push("study", "校园打印店", roundHalf(3 + rng() * 18), 14, 30, "打印资料");
    if (isWeekend && includeWeekend && rng() > 0.5) push("fun", "周末小聚 / 电影", roundHalf(25 + rng() * 45), 19, 30, "周末弹性消费");

    const total = roundMoney(items.reduce((s, i) => s + i.amount, 0));
    return { date, items, total };
  }

  function missingDays(state, ref) {
    const now = ref ? new Date(ref) : new Date();
    const stats = computeStats(state, now);
    const end = addDays(startOfDay(now), -1);
    // 只补记“开始使用轻账之后”的空白天，避免把安装前的日子也编出来
    const createdRaw = parseDate(state.profile.createdAt || state.createdAt);
    const created = isNaN(createdRaw) ? stats.cycle.start : startOfDay(createdRaw);
    const start = created > stats.cycle.start ? created : stats.cycle.start;
    const filled = new Set(state.transactions.filter(t => t.type === "expense" && t.status !== "excluded").map(t => dateKey(parseDate(t.date))));
    const days = [];
    for (let d = new Date(start); d <= end && days.length < 21; d = addDays(d, 1)) {
      const k = dateKey(d);
      if (!filled.has(k)) days.push(new Date(d));
    }
    // 今日 20:30 后仍无支出，也可补记
    if (now.getHours() > 20 || (now.getHours() === 20 && now.getMinutes() >= 30)) {
      const k = dateKey(now);
      if (!filled.has(k)) days.push(startOfDay(now));
    }
    return days.slice(-14);
  }

  function buildAutoTransactions(state, options) {
    const opts = options || {};
    const days = missingDays(state);
    const existing = new Set(state.transactions.filter(t => t.auto).map(t => t.autoDate));
    const generated = [];
    days.forEach(d => {
      const preview = generateDay(d, state.profile, !!opts.includeWeekend);
      preview.items.forEach(item => {
        const key = dateKey(d) + "|" + item.merchant + "|" + item.amount;
        if (existing.has(key)) return;
        generated.push(Object.assign({
          id: uid("auto"),
          type: "expense",
          source: "auto",
          status: "pending",
          category: item.category,
          confidence: 0.6,
          note: "智能补记草稿，请核对",
          auto: true,
          autoDate: key,
          reviewReason: "智能补记，尚未核对",
          includeInBudget: false,
          createdAt: new Date().toISOString()
        }, item, { dedupeKey: "auto|" + key }));
      });
    });
    return generated;
  }

  function autoPreview(state, options) {
    const days = missingDays(state);
    return days.map(d => generateDay(d, state.profile, !!(options && options.includeWeekend)));
  }

  /* ---------- 示例数据 ---------- */
  function seedDemo(state) {
    const s = state || defaultState();
    const now = new Date();
    const today = startOfDay(now);
    s.hasOnboarded = true;
    s.demo = true;
    s.profile = Object.assign(defaultState().profile, {
      name: "小何",
      cityTier: "tier2",
      monthlyBudget: 2200,
      monthStartDay: 1,
      meals: { breakfast: 5, lunch: 15, dinner: 14 },
      fixedExpenses: [
        { id: "fx-phone", name: "手机套餐", amount: 39, day: 5, cat: "telecom" },
        { id: "fx-dorm", name: "宿舍水电", amount: 50, day: 10, cat: "housing" },
        { id: "fx-video", name: "视频会员", amount: 15, day: 18, cat: "fun" }
      ],
      savingsGoal: 300,
      reminderEnabled: true,
      reminderTime: "21:30",
      autoConfirm: true,
      createdAt: new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
    });
    const txs = [];
    const add = (o) => txs.push(Object.assign({
      id: uid("demo"), demo: true, status: "confirmed", includeInBudget: false, source: "wechat", note: "", createdAt: now.toISOString()
    }, o));
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    let from = addDays(today, -11);
    if (from < start) from = start;
    const rng = rngFor(hashString(dateKey(now) + "demo-v2"));
    const sources = ["wechat", "alipay", "wechat", "alipay", "bank"];

    for (let d = new Date(from); d <= today; d = addDays(d, 1)) {
      const day = d.getDay();
      const weekend = day === 0 || day === 6;
      const ds = dateKey(d);
      const pick = () => sources[Math.floor(rng() * sources.length)];
      if (rng() > 0.28) add({ date: ds + "T07:42:00", amount: roundHalf(4 + rng() * 2.5), type: "expense", merchant: "一食堂 · 早餐", description: "豆浆 + 包子", category: "food", source: pick() });
      add({ date: ds + "T12:08:00", amount: roundHalf(12 + rng() * 6), type: "expense", merchant: rng() > 0.5 ? "二食堂 · 自选餐" : "三食堂 · 盖浇饭", description: "午餐", category: "food", source: pick() });
      if (rng() > 0.1) add({ date: ds + "T17:52:00", amount: roundHalf(11 + rng() * 6), type: "expense", merchant: "一食堂 · 晚餐", description: "晚餐", category: "food", source: pick() });
      if (rng() > 0.66) add({ date: ds + "T15:26:00", amount: roundHalf(4 + rng() * 9), type: "expense", merchant: rng() > 0.45 ? "蜜雪冰城" : "鲜果盒子", description: rng() > 0.5 ? "柠檬水" : "水果", category: "food", source: pick() });
      if (!weekend && rng() > 0.55) add({ date: ds + "T08:12:00", amount: roundHalf(2 + rng() * 4), type: "expense", merchant: "地铁出行", description: "校区通勤", category: "transport", source: pick() });
      if (rng() > 0.86) add({ date: ds + "T14:20:00", amount: roundHalf(5 + rng() * 20), type: "expense", merchant: "校园打印店", description: "课程资料打印", category: "study", source: pick() });
      if (weekend && rng() > 0.62) add({ date: ds + "T19:10:00", amount: roundHalf(32 + rng() * 40), type: "expense", merchant: rng() > 0.5 ? "校园影院" : "大学城小聚", description: "周末放松", category: "fun", source: pick() });
    }

    add({ date: dateKey(addDays(today, -7)) + "T21:18:00", amount: 79, type: "expense", merchant: "淘宝 · 桌面收纳", description: "宿舍收纳盒", category: "shopping", source: "alipay" });
    add({ date: dateKey(addDays(today, -4)) + "T10:05:00", amount: 39, type: "expense", merchant: "中国移动", description: "手机套餐", category: "telecom", source: "bank" });
    add({ date: dateKey(addDays(today, -2)) + "T18:35:00", amount: 42, type: "expense", merchant: "大学城理发店", description: "理发", category: "other", source: "wechat", status: "pending", reviewReason: "未识别商户类型" });
    add({ date: dateKey(today) + "T11:52:00", amount: 26, type: "expense", merchant: "ONEBOX 盲盒", description: "线上支付", category: "other", source: "alipay", status: "pending", reviewReason: "分类置信度较低，需要确认" });
    add({ date: dateKey(today) + "T09:15:00", amount: 100, type: "transfer", merchant: "转账给 陈同学", description: "班费代收", category: "transfer", source: "wechat", status: "pending", transferDirection: "out", reviewReason: "转账需要确认是否计入收支" });
    add({ date: dateKey(addDays(today, -1)) + "T20:30:00", amount: 66, type: "transfer", merchant: "微信红包 · 室友", description: "生日红包", category: "transfer", source: "wechat", status: "pending", transferDirection: "out", reviewReason: "转账需要确认是否计入收支" });

    add({ date: dateKey(addDays(today, -6)) + "T16:00:00", amount: 300, type: "income", merchant: "校园助管 · 兼职", description: "本月值班补贴", category: "parttime", source: "bank", includeInBudget: true });
    add({ date: dateKey(addDays(today, -10)) + "T09:00:00", amount: 2000, type: "transfer", merchant: "妈妈 · 生活费", description: "11 月生活费", category: "transfer", source: "wechat", status: "confirmed", transferDirection: "in" });

    s.transactions = txs.sort((a, b) => parseDate(b.date) - parseDate(a.date));
    s.imports = [
      { id: uid("imp"), demo: true, filename: "微信支付账单_2026-11.csv", platform: "wechat", importedAt: addDays(today, -3).toISOString(), count: 28, pending: 3 },
      { id: uid("imp"), demo: true, filename: "alipay_record_2026-11.csv", platform: "alipay", importedAt: addDays(today, -8).toISOString(), count: 19, pending: 1 }
    ];
    return s;
  }

  function seedCalendarDemo() {
    const s = seedDemo();
    const now = new Date();
    const today = startOfDay(now);
    s.profile.name = "小满";
    s.profile.cityTier = "tier2";
    s.profile.monthlyBudget = 2400;
    s.profile.meals = { breakfast: 5, lunch: 16, dinner: 15 };
    s.profile.fixedExpenses = [
      { id: "fx-phone", name: "手机套餐", amount: 39, day: 5, cat: "telecom" },
      { id: "fx-dorm", name: "宿舍水电", amount: 50, day: 10, cat: "housing" },
      { id: "fx-video", name: "视频会员", amount: 15, day: 18, cat: "fun" }
    ];
    s.profile.socialBudget = 220;
    s.profile.funBudget = 320;
    s.calendarDemo = true;
    const semesterStart = startOfWeek(addDays(today, -70));
    const colors = ["#ee8b5c", "#7aa2f7", "#a48af5", "#e4b34e", "#6fc3a2", "#69b8c9"];
    let courseSeq = 0;
    const course = (name, day, start, end, weeks, i) => ({
      id: "course_" + (++courseSeq), name, day, start, end, weeks, oddEven: "all", color: colors[i % colors.length]
    });
    s.context = Object.assign(s.context || {}, {
      semesterStart: dateKey(semesterStart),
      totalWeeks: 18,
      classLoadThreshold: 20,
      courses: [
        course("高等数学", 1, "08:00", "09:40", "1-16", 0),
        course("大学英语", 1, "10:00", "11:40", "1-16", 1),
        course("程序设计", 1, "14:00", "15:40", "1-16", 2),
        course("大学物理", 2, "08:00", "09:40", "1-16", 3),
        course("物理实验", 2, "10:00", "12:00", "3-16", 4),
        course("体育", 2, "14:00", "15:30", "1-16", 5),
        course("专业导论", 3, "08:00", "11:40", "1-16", 0),
        course("思政", 3, "14:00", "15:40", "1-16", 1),
        course("数据结构", 4, "08:00", "09:40", "1-16", 2),
        course("大学英语", 4, "10:00", "11:40", "1-16", 1),
        course("讲座", 4, "16:00", "17:30", "5-16", 3),
        course("高等数学", 5, "08:00", "09:40", "1-16", 0),
        course("大学物理", 5, "10:00", "11:40", "1-16", 3)
      ],
      events: []
    });
    const socialDates = [addDays(today, -2), addDays(today, -9), addDays(today, -16)];
    socialDates.forEach((d, i) => {
      s.context.events.push({
        id: "event_social_" + (i + 1),
        date: dateKey(d),
        type: "social",
        title: ["和室友聚餐", "社团小聚", "朋友生日饭"][i],
        note: "本周满课后的放松",
        amount: [68, 55, 82][i]
      });
    });
    s.context.events.push({
      id: "event_rest_1",
      date: dateKey(addDays(today, 5)),
      type: "rest",
      title: "周六 · 留给自己",
      note: "不排课，睡到自然醒"
    });
    s.context.events.push({
      id: "event_exam_1",
      date: dateKey(addDays(today, 2)),
      type: "exam",
      title: "随堂小测",
      note: "高数第 5 章"
    });
    s.debts = [
      { id: "debt_demo_1", creditor: "平台借款", principal: 8000, balance: 6800, apr: 18.25, minPayment: 1200, dueDay: 5, dueDate: dateKey(addDays(today, 5)), paid: 1200, reconcileAdjustment: 0, note: "高息，优先处理" },
      { id: "debt_demo_2", creditor: "信用卡", principal: 3500, balance: 2480, apr: 12, minPayment: 500, dueDay: 20, dueDate: dateKey(addDays(today, 20)), paid: 1020, reconcileAdjustment: 0, note: "" },
      { id: "debt_demo_3", creditor: "朋友", principal: 4500, balance: 3200, apr: 0, minPayment: 400, dueDay: 15, dueDate: dateKey(addDays(today, 15)), paid: 1300, reconcileAdjustment: 0, note: "无息，可以后还" }
    ];
    s.transactions.forEach(t => {
      if (t.type === "expense" && socialDates.some(d => dateKey(d) === String(t.date).slice(0, 10)) && (t.category === "fun" || t.category === "food")) {
        t.scene = "social";
      }
    });
    s.demo = true;
    s.hasOnboarded = true;
    s.createdAt = now.toISOString();
    return s;
  }

  function freshName() {
    const h = new Date().getHours();
    if (h < 5) return "夜深了";
    if (h < 11) return "早上好";
    if (h < 14) return "中午好";
    if (h < 18) return "下午好";
    return "晚上好";
  }

  function fixedTotal(profile) {
    return roundMoney((profile.fixedExpenses || []).reduce((s, f) => s + (Number(f.amount) || 0), 0));
  }
  function suggestedBudget(profile) {
    const p = profile || {};
    const meals = p.meals || { breakfast: 5, lunch: 15, dinner: 14 };
    const mealMonth = (Number(meals.breakfast) + Number(meals.lunch) + Number(meals.dinner)) * 30;
    const tier = CITY_TIERS[p.cityTier] || CITY_TIERS.tier2;
    const raw = mealMonth + fixedTotal(p) + tier.buffer;
    return Math.round(raw / 50) * 50;
  }

  /* ---------- 导出与提醒 ---------- */
  function exportCSV(state) {
    const head = ["日期", "类型", "金额", "分类", "商户", "说明", "来源", "状态", "备注"];
    const esc = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const rows = state.transactions
      .slice()
      .sort((a, b) => parseDate(a.date) - parseDate(b.date))
      .map(t => [t.date.replace("T", " "), t.type === "expense" ? "支出" : t.type === "income" ? "收入" : t.type === "debt" ? "还款" : t.type === "borrow" ? "借款" : t.type === "neutral" ? "不计收支" : "转账", t.amount.toFixed(2), (CATEGORIES[t.category] || CATEGORIES.other).label, t.merchant, t.description, (SOURCES[t.source] || SOURCES.manual).full, t.status === "pending" ? "待确认" : t.status === "excluded" ? "已排除" : "已确认", t.note].map(esc).join(","));
    return "\uFEFF" + head.map(esc).join(",") + "\n" + rows.join("\n");
  }

  function buildICS(profile, now) {
    const time = (profile.reminderTime || "21:30").split(":");
    const hh = pad2(time[0] === "" || time[0] == null ? 21 : Number(time[0]));
    const mm = pad2(time[1] === "" || time[1] == null ? 30 : Number(time[1]));
    const d = addDays(now || new Date(), 1);
    const start = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "T" + hh + mm + "00";
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//QingZhang//Student Budget//CN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:qingzhang-daily-" + (profile.reminderTime || "2130").replace(":", "") + "@local",
      "DTSTAMP:" + stamp,
      "DTSTART:" + start,
      "RRULE:FREQ=DAILY",
      "SUMMARY:轻账 · 花 1 分钟记一笔",
      "DESCRIPTION:看看今天的钱花在哪，确认待分类账目。",
      "BEGIN:VALARM",
      "TRIGGER:-PT5M",
      "ACTION:DISPLAY",
      "DESCRIPTION:轻账提醒：今天还没记账",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR"
    ].join("\r\n");
  }

  function reminderDue(state, now) {
    const p = state.profile;
    if (!p.reminderEnabled) return false;
    const n = now || new Date();
    const time = (p.reminderTime || "21:30").split(":");
    const th = time[0] === "" || time[0] == null ? 21 : Number(time[0]);
    const tm = time[1] === "" || time[1] == null ? 30 : Number(time[1]);
    const target = new Date(n); target.setHours(th, tm, 0, 0);
    if (n < target) return false;
    if (state.lastNotified === dateKey(n)) return false;
    const today = startOfDay(n);
    return !state.transactions.some(t => t.type === "expense" && isCounted(t) && inRange(t, today, endOfDay(today)));
  }

  QZ.data = {
    STORAGE_KEY, CATEGORIES, EXPENSE_CATS, INCOME_CATS, SOURCES, CITY_TIERS, DEFAULT_FIXED,
    defaultState, load, save, clearStorage, migrate, uid, clone,
    startOfDay, endOfDay, addDays, dateKey, parseDate, daysInMonth, startOfMonth, startOfWeek,
    weekdayCN, monthCN, dateLabel, fullDateLabel, monthDay, timeHM, pad2,
    weekIndexFor, weekMatches, courseActive, courseHours, classLoadForWeek,
    eventsForDate, socialEventsInMonth, computeHabit,
    debtSummary, simulatePayoff, debtsDueOn, nextDebtDue, debtDueDate,
    fmtMoney, fmtSmart, parseAmountInput, roundMoney, roundHalf,
    cycleFor, computeStats, classify, incomeCategory, enrich, makeDedupe,
    generateDay, missingDays, buildAutoTransactions, autoPreview,
    seedDemo, seedCalendarDemo, freshName, fixedTotal, suggestedBudget,
    exportCSV, buildICS, reminderDue
  };
})();
