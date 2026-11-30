/* 轻账 · 应用交互层 */
(function () {
  "use strict";
  const D = QZ.data;
  const icon = QZ.icon;
  const brand = QZ.brand;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  let state = D.load();
  const params = new URLSearchParams(location.search);
  if (params.get("demo") === "calendar") {
    state = D.seedCalendarDemo();
    D.save(state);
  } else if (params.get("demo") === "1") {
    state = D.seedDemo();
    D.save(state);
  } else if (params.get("fresh") === "1") {
    D.clearStorage();
    state = D.defaultState();
    D.save(state);
  }

  if (params.get("qa")) {
    const qaWidth = Math.max(320, Math.min(460, Number(params.get("w")) || 390));
    document.documentElement.style.setProperty("--app-width", qaWidth + "px");
  }

  const ui = {
    route: (location.hash || "#home").replace("#", ""),
    ledgerMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    calMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    calSelected: D.dateKey(new Date()),
    unlocked: !(state.profile.privacy && state.profile.privacy.pinHash),
    ledgerFilter: "all",
    ledgerSource: "all",
    ob: null,
    add: null,
    importDraft: null,
    pendingRestore: null,
    installPrompt: null,
    sheetOpen: false,
    lastScroll: 0,
    searchQuery: "",
    navStack: []
  };
  if (!["home", "ledger", "import", "calendar", "debt", "profile"].includes(ui.route)) ui.route = "home";
  if (params.get("action") === "import") ui.route = "import";
  if (!state.hasOnboarded) ui.ob = { step: 0, draft: draftFromProfile(state.profile) };
  if (ui.ob && params.get("obstep") != null) ui.ob.step = Math.max(0, Math.min(2, Number(params.get("obstep")) || 0));

  /* ---------------- 基础工具 ---------------- */
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }
  function catOf(key) { return D.CATEGORIES[key] || D.CATEGORIES.other; }
  function catIcon(key, sm) {
    const c = catOf(key);
    return `<span class="cat-icon ${sm ? "sm" : ""}" style="--tint:${c.tint};--tone:${c.color}">${icon(c.icon)}</span>`;
  }
  function srcOf(t) { return D.SOURCES[t.source] || D.SOURCES.manual; }
  function pendingList() { return state.transactions.filter(t => t.status === "pending" && !t.exclude).sort((a, b) => D.parseDate(b.date) - D.parseDate(a.date)); }
  function txById(id) { return state.transactions.find(t => t.id === id); }
  function typeLabel(t) { return t.type === "income" ? "收入" : t.type === "transfer" ? "转账" : t.type === "debt" ? "还款" : t.type === "borrow" ? "借款" : t.type === "neutral" ? "不计收支" : "支出"; }
  function signedAmount(t) { return (t.type === "expense" || t.type === "debt" ? "-" : t.type === "income" || t.type === "borrow" ? "+" : "") + "¥" + D.fmtMoney(t.amount); }
  function sourceClass(t) { return t.source === "auto" ? "auto" : t.source; }
  function localInputValue(d) {
    const x = d || new Date();
    return x.getFullYear() + "-" + D.pad2(x.getMonth() + 1) + "-" + D.pad2(x.getDate()) + "T" + D.pad2(x.getHours()) + ":" + D.pad2(x.getMinutes());
  }
  function monthKey(d) { return d.getFullYear() + "-" + D.pad2(d.getMonth() + 1); }
  function parseMonthInput(v) {
    const p = String(v || "").split("-");
    return new Date(+p[0], +p[1] - 1, 1);
  }
  function isToday(d) { return D.dateKey(d) === D.dateKey(new Date()); }

  function toast(msg, type) {
    const root = $("#toast-root");
    if (!root) return;
    const el = document.createElement("div");
    el.className = "toast" + (type === "error" ? " error" : "");
    el.innerHTML = icon(type === "error" ? "alert" : "check-circle") + "<span>" + esc(msg) + "</span>";
    root.appendChild(el);
    setTimeout(() => {
      el.classList.add("out");
      setTimeout(() => el.remove(), 260);
    }, 2600);
  }

  /* ---------------- 首次引导 ---------------- */
  function draftFromProfile(p) {
    return {
      name: p.name || "同学",
      cityTier: p.cityTier || "tier2",
      monthlyBudget: p.monthlyBudget == null ? 2000 : Math.max(0, Number(p.monthlyBudget) || 0),
      meals: Object.assign({ breakfast: 5, lunch: 15, dinner: 14 }, p.meals || {}),
      fixedExpenses: (p.fixedExpenses || D.DEFAULT_FIXED).map(x => Object.assign({}, x)),
      reminderEnabled: p.reminderEnabled !== false,
      reminderTime: p.reminderTime || "21:30",
      notifications: !!p.notifications,
      autoConfirm: p.autoConfirm !== false
    };
  }

  function renderOnboarding() {
    const root = $("#onboard-root");
    if (!root) return;
    if (state.hasOnboarded) { root.innerHTML = ""; document.body.style.overflow = ""; return; }
    if (!ui.ob) ui.ob = { step: 0, draft: draftFromProfile(state.profile) };
    const d = ui.ob.draft;
    const step = ui.ob.step;
    const tier = D.CITY_TIERS[d.cityTier] || D.CITY_TIERS.tier2;
    let body = "";

    if (step === 0) {
      const suggested = D.suggestedBudget({ cityTier: d.cityTier, meals: d.meals, fixedExpenses: d.fixedExpenses });
      body = `
        <div class="welcome-art">
          <div class="welcome-coin"><span class="sym">¥</span></div>
          <div class="welcome-chip a">${icon("bowl")} 食堂 ¥15</div>
          <div class="welcome-chip b">${icon("leaf")} 月底还有余</div>
          <div class="welcome-chip c">${icon("bus")} 地铁 ¥4</div>
          <div class="welcome-dots"></div>
        </div>
        <div class="ob-kicker">WELCOME TO QINGZHANG</div>
        <h1 class="ob-title">把生活费，<br><em>花得明白。</em></h1>
        <p class="ob-sub">不用手抄每一笔。导入微信、支付宝、银行卡账单，轻账帮你归类、提醒、补空白。</p>

        <div class="ob-section">
          <div class="ob-section-label">怎么称呼你</div>
          <input class="input" id="ob-name" maxlength="10" value="${esc(d.name)}" placeholder="例如：小何">
        </div>
        <div class="ob-section">
          <div class="ob-section-label">学校所在城市 <span>用于生成参考生活费</span></div>
          <div class="city-grid">
            ${Object.values(D.CITY_TIERS).map(t => `<button class="city-option ${d.cityTier === t.key ? "active" : ""}" data-action="ob-city" data-city="${t.key}"><b>${t.label}</b><span>${t.hint}</span></button>`).join("")}
          </div>
        </div>
        <div class="ob-section">
          <div class="ob-section-label">每月生活费 <span>之后随时可改</span></div>
          <div class="input-affix"><span class="prefix">¥</span><input class="input" id="ob-budget" inputmode="decimal" min="0" step="0.01" value="${Number(d.monthlyBudget || 0).toFixed(2)}" placeholder="${suggested}"></div>
          <div class="row between" style="margin-top:7px">
            <span class="tiny muted">${tier.label}参考：¥${D.fmtMoney(tier.living, 0)} / 月</span>
            <button class="tiny" style="font-weight:700;color:#52661a" data-action="ob-use-ref">按餐标估算 ¥${suggested}</button>
          </div>
        </div>`;
    } else if (step === 1) {
      const mealTotal = (Number(d.meals.breakfast) || 0) + (Number(d.meals.lunch) || 0) + (Number(d.meals.dinner) || 0);
      const suggested = D.suggestedBudget({ cityTier: d.cityTier, meals: d.meals, fixedExpenses: d.fixedExpenses });
      body = `
        <div class="ob-kicker">第 2 步 · 餐标与硬性支出</div>
        <h1 class="ob-title">按你的食堂价格，<br><em>定个餐标。</em></h1>
        <p class="ob-sub">这是智能补记的依据。没记的日子，会按这个标准生成合理范围的草稿，而不是随便编数字。</p>

        <div class="ob-section">
          <div class="ob-section-label">一日三餐 <span>按食堂常见价格填</span></div>
          <div class="meal-grid">
            <div class="meal-box"><label>${icon("sun")} 早餐</label><div class="meal-input"><span>¥</span><input data-ob-meal="breakfast" inputmode="decimal" value="${d.meals.breakfast}"></div></div>
            <div class="meal-box"><label>${icon("bowl")} 午餐</label><div class="meal-input"><span>¥</span><input data-ob-meal="lunch" inputmode="decimal" value="${d.meals.lunch}"></div></div>
            <div class="meal-box"><label>${icon("moon")} 晚餐</label><div class="meal-input"><span>¥</span><input data-ob-meal="dinner" inputmode="decimal" value="${d.meals.dinner}"></div></div>
          </div>
          <div class="meal-total"><span>一天餐费参考</span><b>¥${D.fmtMoney(mealTotal)}</b></div>
        </div>

        <div class="budget-preview">
          <div class="bp-label">根据餐标 + 硬性支出 + 弹性空间</div>
          <div class="bp-row"><div class="bp-val">¥${D.fmtMoney(suggested, 0)}<small> / 月</small></div><span class="pill lime" style="height:24px;font-size:9px">建议生活费</span></div>
          <div class="bp-note">含餐费 ¥${D.fmtMoney(mealTotal * 30, 0)}、硬性支出 ¥${D.fmtMoney(D.fixedTotal(d), 0)} 和约 ¥${tier.buffer} 弹性预算。你可以在上一步改成自己的数。</div>
        </div>

        <div class="ob-section">
          <div class="ob-section-label">每月硬性支出 <span>可留空</span></div>
          <div class="fixed-list">
            ${(d.fixedExpenses || []).map((f, i) => `
              <div class="fixed-item" data-fixed-id="${f.id || ("obf" + i)}">
                <span class="cat-icon sm" style="--tint:${catOf(f.cat).tint};--tone:${catOf(f.cat).color}">${icon(catOf(f.cat).icon)}</span>
                <div class="fi-main"><input class="input" data-fixed-name value="${esc(f.name)}" style="height:26px;padding:0;border:0;background:transparent;font-size:11.5px;font-weight:650"><span style="display:block;margin-top:1px">每月 ${Number(f.day) || 1} 号</span></div>
                <div class="fi-input"><span>¥</span><input data-fixed-amount inputmode="decimal" value="${Number(f.amount) || ""}" placeholder="0"></div>
                <button class="ic-btn sm plain" data-action="ob-remove-fixed" data-id="${f.id || ("obf" + i)}" aria-label="删除">${icon("x")}</button>
              </div>`).join("")}
          </div>
          <button class="fixed-add" data-action="ob-add-fixed">${icon("plus")} 添加一项硬性支出</button>
        </div>`;
    } else {
      body = `
        <div class="ob-kicker">第 3 步 · 每天 30 秒</div>
        <h1 class="ob-title">每天提醒一次，<br><em>月底不慌张。</em></h1>
        <p class="ob-sub">到点提醒你补上今天的账。数据只保存在本机，不需要注册，也不会上传。</p>

        <div class="reminder-card" style="margin-top:22px">
          <div class="rc-top">
            <span class="rc-ico">${icon("bell")}</span>
            <b>每日记账提醒</b>
            <button class="toggle ${d.reminderEnabled ? "on" : ""}" data-action="ob-toggle-reminder" aria-label="开关提醒"></button>
          </div>
          <p>${d.reminderEnabled ? "到点后会发一条本地提醒；如果当天已经记过账，就不会打扰。" : "关闭后仍可以在「我的」里重新打开。"}</p>
          <div class="rc-actions">
            <input class="input" id="ob-time" type="time" value="${d.reminderTime}" style="width:120px;height:36px;font-family:var(--num);font-size:12px">
            <button class="btn btn-paper" data-action="ob-notify" style="min-height:36px;font-size:10.5px">${d.notifications ? "通知已开启" : "开启系统通知"}</button>
          </div>
        </div>

        <div class="settings-group" style="margin-top:14px">
          <div class="settings-row" style="min-height:52px">
            <span class="settings-icon">${icon("sparkles")}</span>
            <div class="settings-main"><b>自动分类导入账目</b><span>高置信度的账单自动归类，拿不准的留给你确认</span></div>
            <button class="toggle ${d.autoConfirm ? "on" : ""}" data-action="ob-toggle-auto" aria-label="自动分类"></button>
          </div>
        </div>

        <div class="panel" style="margin-top:14px;display:flex;gap:10px;align-items:flex-start">
          <span class="settings-icon" style="background:#eef7d3;color:#52661a">${icon("shield-check")}</span>
          <div><b style="font-size:11.5px">本地优先</b><p class="tiny muted" style="margin-top:3px;line-height:1.55">账单文件由浏览器在本地解析，没有服务器，也没有广告追踪。建议定期在「我的」里备份。</p></div>
        </div>

        <button class="ob-sample" data-action="ob-demo">先载入示例数据看看 ${icon("arrow-right")}</button>`;
    }

    root.innerHTML = `
      <div class="onboard">
        <div class="onboard-inner">
          <div class="onboard-top">
            <div class="onboard-brand">${brand(31)}<b>轻账</b></div>
            ${step > 0 ? `<button class="onboard-skip" data-action="ob-back">上一步</button>` : `<button class="onboard-skip" data-action="ob-demo">先看看示例</button>`}
          </div>
          <div class="onboard-progress">${[0, 1, 2].map(i => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}</div>
          <div class="onboard-body">${body}</div>
          <div class="onboard-foot">
            <button class="btn btn-primary btn-block" data-action="ob-next">${step === 2 ? "开始记账" : "下一步"} ${icon("arrow-right")}</button>
            <div class="ob-fine">${step === 2 ? "点击即表示你同意在本机保存账目数据" : "预计还需要 " + (2 - step) + " 步 · 随时可以改"}</div>
          </div>
        </div>
      </div>`;
    document.body.style.overflow = "hidden";
    root.querySelector(".onboard").scrollTop = 0;
  }

  function collectOnboarding() {
    if (!ui.ob) return;
    const d = ui.ob.draft;
    const name = $("#ob-name"); if (name) d.name = name.value.trim() || "同学";
    const budget = $("#ob-budget"); if (budget) {
      const v = D.parseAmountInput(budget.value);
      d.monthlyBudget = isFinite(v) ? Math.max(0, v) : d.monthlyBudget;
    }
    $$("[data-ob-meal]").forEach(inp => {
      const v = D.parseAmountInput(inp.value);
      d.meals[inp.dataset.obMeal] = isFinite(v) && v >= 0 ? v : 0;
    });
    if (ui.ob.step === 1) {
      const seen = new Set();
      $$("[data-fixed-id]").forEach(row => {
        const id = row.dataset.fixedId;
        const nameInp = $("[data-fixed-name]", row);
        const amtInp = $("[data-fixed-amount]", row);
        const old = (d.fixedExpenses || []).find(f => f.id === id) || { id, name: "", amount: 0, day: 10, cat: "other" };
        old.name = nameInp ? nameInp.value.trim() : old.name;
        const v = amtInp ? D.parseAmountInput(amtInp.value) : NaN;
        old.amount = isFinite(v) ? Math.max(0, v) : 0;
        if (!old.cat) old.cat = "other";
        seen.add(id);
        if (!d.fixedExpenses.find(f => f.id === id)) d.fixedExpenses.push(old);
      });
      d.fixedExpenses = (d.fixedExpenses || []).filter(f => seen.has(f.id));
    }
    const time = $("#ob-time"); if (time) d.reminderTime = time.value || "21:30";
  }

  function onboardingNext() {
    collectOnboarding();
    const d = ui.ob.draft;
    if (ui.ob.step === 0) {
      if (!isFinite(Number(d.monthlyBudget))) d.monthlyBudget = 0;
      ui.ob.step = 1;
      renderOnboarding();
      return;
    }
    if (ui.ob.step === 1) {
      if (!d.meals.breakfast && !d.meals.lunch && !d.meals.dinner) {
        toast("至少填一个餐标，智能补记才有依据", "error");
        return;
      }
      d.fixedExpenses = (d.fixedExpenses || []).filter(f => f.name && Number(f.amount) > 0);
      ui.ob.step = 2;
      renderOnboarding();
      return;
    }
    startFromOnboarding();
  }

  function startFromOnboarding() {
    const d = ui.ob.draft;
    state.profile = Object.assign(state.profile, {
      name: d.name || "同学",
      cityTier: d.cityTier,
      monthlyBudget: Math.max(0, Number(d.monthlyBudget) || 0),
      meals: d.meals,
      fixedExpenses: d.fixedExpenses,
      reminderEnabled: d.reminderEnabled,
      reminderTime: d.reminderTime,
      notifications: d.notifications,
      autoConfirm: d.autoConfirm
    });
    state.hasOnboarded = true;
    state.demo = false;
    D.save(state);
    ui.ob = null;
    $("#onboard-root").innerHTML = "";
    document.body.style.overflow = "";
    go("home");
    toast("账本已建好，先记下今天的第一笔吧");
  }

  function seedDemoAndGo() {
    state = D.seedDemo();
    D.save(state);
    ui.ob = null;
    ui.ledgerMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    $("#onboard-root").innerHTML = "";
    document.body.style.overflow = "";
    go("home");
    toast("已载入示例账本，可以随意点点看");
  }

  /* ---------------- 页面渲染 ---------------- */
  function render() {
    if (!state.hasOnboarded) {
      $("#screen").style.display = "none";
      $("#tabbar").style.display = "none";
      renderOnboarding();
      return;
    }
    if (state.profile.privacy && state.profile.privacy.pinHash && !ui.unlocked) {
      renderLock();
      return;
    }
    $("#screen").style.display = "";
    $("#tabbar").style.display = "";
    $("#onboard-root").innerHTML = "";
    document.body.style.overflow = ui.sheetOpen ? "hidden" : "";
    applyPrivacyMode();
    if (!["home", "ledger", "import", "calendar", "debt", "profile"].includes(ui.route)) ui.route = "home";

    let html = "";
    if (ui.route === "home") html = homeHTML();
    else if (ui.route === "ledger") html = ledgerHTML();
    else if (ui.route === "import") html = importHTML();
    else if (ui.route === "calendar") html = calendarHTML();
    else if (ui.route === "debt") html = debtHTML();
    else html = profileHTML();
    $("#screen").innerHTML = html;
    renderTabbar();
    if (ui.route === "import") bindDropzone();
    if (ui.route === "debt") QZ.media.hydrate($("#screen")).catch(() => {});
    document.title = "轻账 · " + ({ home: "首页", ledger: "账目", import: "导入账单", calendar: "日历", debt: "欠款计划", profile: "我的" }[ui.route] || "记账");
  }

  function applyPrivacyMode() {
    if (!state.profile) return;
    const hide = !!(state.profile.privacy && state.profile.privacy.hideAmounts);
    document.body.classList.toggle("privacy-hide", hide);
  }

  function renderTabbar() {
    const pending = pendingList().length;
    const hasDebt = (state.debts || []).some(d => Number(d.balance) > 0);
    const items = [
      { route: "home", icon: "home", label: "首页" },
      { route: "ledger", icon: "receipt", label: "账目" },
      { add: true },
      { route: "calendar", icon: "calendar", label: "日历" },
      { route: "profile", icon: "user", label: "我的" }
    ];
    $("#tabbar").innerHTML = items.map(it => {
      if (it.add) return `<button class="tab-add ${hasDebt ? "debt-fab" : ""}" data-action="open-add" aria-label="记一笔${hasDebt ? "，当前有欠款" : ""}">${icon("plus")}</button>`;
      return `<button class="tab-item ${ui.route === it.route ? "active" : ""}" data-action="navigate" data-route="${it.route}">
        ${icon(it.icon)}<span>${it.label}</span>
        ${it.route === "ledger" && pending ? `<i class="nav-badge">${pending > 99 ? "99+" : pending}</i>` : ""}
      </button>`;
    }).join("");
  }

  function topbarHTML() {
    const now = new Date();
    const name = state.profile.name || "同学";
    const initial = name.slice(0, 1);
    return `<div class="topbar">
      <div>
        <div class="eyebrow"><span class="dot"></span>${now.getMonth() + 1}月${now.getDate()}日 · ${D.weekdayCN(now)}</div>
        <h1 class="greeting">${D.freshName()}，<em>${esc(name)}</em></h1>
      </div>
      <div class="top-actions">
        <button class="ic-btn bell-wrap" data-action="open-reminder" aria-label="提醒设置">${icon("bell")}<i class="badge-dot"></i></button>
        <button class="avatar-btn" data-action="navigate" data-route="profile" aria-label="我的">${esc(initial)}</button>
      </div>
    </div>`;
  }

  function demoStripHTML() {
    if (state.showcase) {
      return `<div class="demo-strip">${icon("file-text")}<span><b>我的账单示范</b> · 来自你上传的微信账单，转账对象已匿名化</span></div>`;
    }
    if (state.calendarDemo) {
      return `<div class="demo-strip">${icon("calendar")}<span><b>日历示范</b> · 数字、课表和日程均为模拟</span><button data-action="clear-demo">清空示例 ${icon("arrow-right")}</button></div>`;
    }
    if (!state.demo) return "";
    return `<div class="demo-strip">${icon("sparkles")}<span><b>示例账本</b> · 数字为模拟</span><button data-action="clear-demo">清空示例 ${icon("arrow-right")}</button></div>`;
  }

  function contextBriefHTML() {
    const h = D.computeHabit(state);
    const social = h.socialCount ? ` · 聚餐 ${h.socialCount} 次` : "";
    return `<button class="context-card" data-action="navigate" data-route="calendar">
      <div class="context-top">
        <span class="context-kicker">${icon("calendar")} 本周节奏</span>
        <span class="context-meta">${h.weekLoad.hours}h 课${social}</span>
      </div>
      <div class="context-title">${esc(h.nudge.title)}</div>
      <div class="context-body">${esc(h.nudge.body)}</div>
      <div class="context-foot"><span>${h.nudge.reasons.map(x => esc(x)).join(" · ")}</span><b>看日历 ${icon("chevron-right")}</b></div>
    </button>`;
  }

  function noDebtPosterHTML() {
    return `<section class="home-debt-card no-debt-poster">
      <div class="ndp-top"><span>当前欠款</span><b>0.00 <small>元</small></b></div>
      <div class="ndp-rule"></div>
      <div class="ndp-slogan">别把明天的<br><em>生活费</em>，<br>花在今天。</div>
      <div class="ndp-sub">不提前消费，不借钱撑面子。</div>
      <div class="ndp-stamp">不借贷<small>NO LOAN</small></div>
      <div class="ndp-foot">不欠钱的日子，才真正属于你。</div>
    </section>`;
  }

  function debtBriefHTML() {
    const p = D.debtSummary(state);
    if (!p.debts.length) return noDebtPosterHTML();
    const next = p.dueList[0];
    const nextWhen = next ? `${next.nextDue.getMonth() + 1}月${next.nextDue.getDate()}日` : "—";
    const gapLabel = p.gap > 0 ? "本月缺口" : "本月可多还";
    const gapValue = p.gap > 0 ? `¥${D.fmtMoney(p.gap)}` : `¥${D.fmtMoney(Math.max(0, p.capacity - p.minTotal))}`;
    const action = p.gap > 0 && p.flex.length
      ? p.flex.slice(0, 2).map(f => `${f.label} −¥${D.fmtMoney(f.cut)}`).join(" · ")
      : "先还高息，减少利息";
    return `<section class="home-debt-card">
      <button class="hd-top" data-action="navigate" data-route="debt">
        <span class="hd-badge">${icon("alert")} 债务红灯</span>
        <span class="hd-open">看还款计划 ${icon("chevron-right")}</span>
      </button>
      <div class="hd-total-row">
        <div><span class="hd-kicker">总欠款</span><b class="hd-total">¥${D.fmtMoney(p.totalBalance)}</b></div>
        <span class="hd-paid">已还 ¥${D.fmtMoney(p.totalPaid)} / 本金 ¥${D.fmtMoney(p.totalPrincipal)}</span>
      </div>
      <div class="hd-progress"><i style="width:${p.progress}%"></i></div>
      <div class="hd-stats">
        <div><span>每月最低</span><b>¥${D.fmtMoney(p.minTotal)}</b></div>
        <div><span>${gapLabel}</span><b class="${p.gap > 0 ? "bad" : "good"}">${gapValue}</b></div>
        <div><span>最近还款</span><b>${nextWhen}</b></div>
      </div>
      <div class="hd-scroll">
        <span class="hd-pill safe">${icon("shield-check")} 餐饮 · 交通 · 医疗 · 基本社交</span>
        <span class="hd-pill ${p.gap > 0 ? "warn" : ""}">${icon(p.gap > 0 ? "alert" : "trending-up")} ${esc(action)}</span>
      </div>
      <div class="hd-actions">
        <button class="hd-link" data-action="navigate" data-route="debt">看计划</button>
        <button class="hd-pay" data-action="open-debt-payment">${icon("check")} 记还款</button>
        <span class="hd-motto">先还债，再谈享受。</span>
      </div>
    </section>`;
  }

  function homeHTML() {
    const s = D.computeStats(state);
    const pending = s.unmarked;
    const recent = state.transactions.filter(t => t.status !== "excluded").sort((a, b) => D.parseDate(b.date) - D.parseDate(a.date)).slice(0, 5);
    const missing = D.missingDays(state);
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const [rh, rm] = (state.profile.reminderTime || "21:30").split(":").map(Number);
    const reminderPassed = nowMin >= (rh * 60 + rm);
    const needReminder = state.profile.reminderEnabled && reminderPassed && s.todaySpent === 0;
    const avail = Math.abs(s.available);
    const parts = D.fmtMoney(avail).split(".");
    const negative = s.available < 0;
    const mealPct = s.mealDaily > 0 ? Math.min(100, s.todayMeals / s.mealDaily * 100) : 0;

    let tip;
    if (missing.length > 0) {
      tip = `<div class="tip-card rise-2">
        <span class="tip-orb">${icon("wand")}</span>
        <div class="tip-main"><b>发现 ${missing.length} 个空白天</b><span>按你的餐标生成草稿，核对后才计入预算。</span></div>
        <button class="btn btn-primary" data-action="open-autofill">补记</button>
      </div>`;
    } else if (s.todaySpent === 0) {
      tip = `<div class="tip-card rise-2">
        <span class="tip-orb">${icon("sun")}</span>
        <div class="tip-main"><b>今天还是空白</b><span>花 20 秒记下第一笔，晚上就不用回想。</span></div>
        <button class="btn btn-primary" data-action="open-add">记一笔</button>
      </div>`;
    } else if (s.todayMeals < s.mealDaily * 0.7 && now.getHours() >= 15) {
      tip = `<div class="tip-card rise-2">
        <span class="tip-orb">${icon("bowl")}</span>
        <div class="tip-main"><b>今天餐饮 ¥${D.fmtMoney(s.todayMeals)} / 餐标 ¥${D.fmtMoney(s.mealDaily)}</b><span>如果还有一笔没记，现在补上刚好。</span></div>
        <button class="btn btn-paper" data-action="open-add" data-preset="food">补记</button>
      </div>`;
    } else {
      const save = Math.max(0, s.available - s.upcomingFixed);
      tip = `<div class="tip-card rise-2">
        <span class="tip-orb">${icon("leaf")}</span>
        <div class="tip-main"><b>按现在的节奏，月底还能剩下约 ¥${D.fmtMoney(save, 0)}</b><span>已为接下来的硬性支出预留 ¥${D.fmtMoney(s.upcomingFixed, 0)}。</span></div>
        <button class="btn btn-paper" data-action="navigate" data-route="ledger">看看</button>
      </div>`;
    }

    const pendingCard = pending.length ? `
      <section class="rise-3">
        <div class="section-head">
          <div class="section-title">${icon("alert")} 待确认</div>
          <button class="section-action" data-action="open-review">全部 ${pending.length} 笔 ${icon("chevron-right")}</button>
        </div>
        <div class="review-card">
          <div class="review-top">
            <div class="lead">${icon("sparkles")} 有 ${pending.length} 笔还没有标识</div>
            <span class="review-count">¥${D.fmtMoney(pending.reduce((a, t) => a + t.amount, 0))}</span>
          </div>
          ${pending.slice(0, 3).map(t => `
            <div class="review-item">
              <div class="r-main">
                <div class="r-title">${esc(t.merchant)}</div>
                <div class="r-meta">${esc((catOf(t.category)).label)} · ${esc(srcOf(t).label)} · ${D.dateLabel(D.parseDate(t.date))}</div>
              </div>
              <span class="r-amt">¥${D.fmtMoney(t.amount)}</span>
              <button class="r-go" data-action="open-tx" data-id="${t.id}" aria-label="处理">${icon("chevron-right")}</button>
            </div>`).join("")}
          <div class="review-all"><button data-action="open-review">逐笔确认，自动列出未标识账目 ${icon("arrow-right")}</button></div>
        </div>
      </section>` : "";

    const reminderCard = needReminder ? `
      <div class="reminder-card rise-2" style="margin-top:12px">
        <div class="rc-top"><span class="rc-ico">${icon("bell")}</span><b>今天还没记账</b><span class="rc-time">${esc(state.profile.reminderTime)}</span></div>
        <p>花 1 分钟补上今天的支出，别让账本断档。</p>
        <div class="rc-actions"><button class="btn btn-primary" data-action="open-add" style="min-height:34px;font-size:10.5px">现在补一笔</button><button class="btn btn-paper" data-action="open-autofill" style="min-height:34px;font-size:10.5px">按餐标补记</button></div>
      </div>` : "";

    return `
      ${demoStripHTML()}
      ${topbarHTML()}
      <section class="hero-card rise">
        <div class="hero-top">
          <span class="hero-label"><i class="dot"></i>${s.cycle.label}生活费</span>
          <button class="hero-menu" data-action="open-budget" aria-label="预算设置">${icon("settings")}</button>
        </div>
        <div class="hero-amount">
          <span class="cny">¥</span>
          <span class="val">${negative ? "-" : ""}${parts[0]}</span>
          <span class="dec">.${parts[1]}</span>
        </div>
        <div class="hero-caption"><span class="txt">本月可用 · 已花 <b>¥${D.fmtMoney(s.spent)}</b></span><span class="txt">预算 ¥${D.fmtMoney(s.budget, 2)}</span></div>
        <div class="progress ${s.status !== "ok" ? "warn" : ""}"><i style="width:${s.percent}%"></i></div>
        <div class="hero-stats">
          <div class="hero-stat accent"><b>¥${D.fmtMoney(s.safeDaily)}</b><span>日均可用</span></div>
          <div class="hero-stat"><b>¥${D.fmtMoney(s.upcomingFixed, 0)}</b><span>硬性预留</span></div>
          <div class="hero-stat"><b>${s.daysLeft} 天</b><span>本周期剩余</span></div>
        </div>
      </section>

      <div class="quick-grid rise-2">
        <div class="quick-card">
          <div class="quick-head"><span>今日餐饮</span>${icon("bowl")}</div>
          <div class="quick-val">¥${D.fmtMoney(s.todayMeals)}<small>/ ¥${D.fmtMoney(s.mealDaily)}</small></div>
          <div class="quick-bar"><i style="width:${mealPct}%;background:#ee8b5c"></i></div>
          <div class="quick-foot"><span>${s.todayMeals === 0 ? "还没开饭" : mealPct > 100 ? "超出餐标" : "餐标内"}</span><b>${s.todaySpent > 0 ? "今日 ¥" + D.fmtMoney(s.todaySpent) : "今日 ¥0"}</b></div>
        </div>
        <button class="quick-card" data-action="open-review" style="text-align:left">
          <div class="quick-head"><span>待确认</span>${icon("alert")}</div>
          <div class="quick-val">${pending.length}<small>笔</small></div>
          <div class="quick-bar"><i style="width:${pending.length ? Math.min(100, 18 + pending.length * 12) : 0}%;background:#f4b740"></i></div>
          <div class="quick-foot"><span>${pending.length ? "¥" + D.fmtMoney(s.pendingSpent) + " 待归类支出" : "账目很干净"}</span><b style="display:flex;align-items:center;gap:2px">去确认 ${icon("chevron-right")}</b></div>
        </button>
      </div>

      ${debtBriefHTML()}
      ${contextBriefHTML()}
      ${reminderCard}
      ${pendingCard}

      <section class="section rise-3">
        <div class="section-head">
          <div class="section-title">${icon("sparkles")} 今日建议</div>
          <span class="section-action">${state.profile.autoConfirm ? "智能分类已开启" : "手动确认模式"}</span>
        </div>
        ${tip}
      </section>

      <section class="section">
        <div class="section-head">
          <div class="section-title">${icon("receipt")} 最近账目</div>
          <button class="section-action" data-action="navigate" data-route="ledger">全部 ${icon("chevron-right")}</button>
        </div>
        ${recent.length ? `<div class="tx-list">${recent.map(txRowHTML).join("")}</div>` : `
          <div class="empty">
            <div class="empty-orb">${icon("receipt")}</div>
            <b>账本还是空的</b>
            <p>导入微信 / 支付宝 / 银行卡账单，或先手动记一笔。所有文件只在手机本地解析。</p>
            <button class="btn btn-primary" data-action="navigate" data-route="import">${icon("upload")} 导入第一份账单</button>
          </div>`}
      </section>

      <section class="section">
        <div class="section-head">
          <div class="section-title">${icon("chart")} 本周花销</div>
          <span class="section-action">共 ¥${D.fmtMoney(s.week.reduce((a, w) => a + w.total, 0))}</span>
        </div>
        <div class="panel">
          <div class="bars">
            ${s.week.map(w => `<div class="bar-col ${w.today ? "today" : ""}"><div class="bar-track"><div class="bar-fill" style="height:${Math.max(3, w.total / s.weekMax * 100)}%" title="¥${D.fmtMoney(w.total)}"></div></div><span class="bar-label">${w.label}</span></div>`).join("")}
          </div>
          <div class="row between" style="margin-top:11px;padding-top:11px;border-top:1px dashed var(--line)">
            <span class="tiny muted">${s.week.filter(w => w.total > s.mealDaily).length ? "有 " + s.week.filter(w => w.total > s.mealDaily).length + " 天花得比餐标高" : "本周都在餐标内"}</span>
            <button class="tiny" style="font-weight:700;display:inline-flex;align-items:center;gap:3px" data-action="navigate" data-route="ledger">看明细 ${icon("arrow-right")}</button>
          </div>
        </div>
      </section>

      ${s.breakdown.length ? `<section class="section">
        <div class="section-head"><div class="section-title">${icon("pie-chart")} 本月花在哪</div><span class="section-action">${s.breakdown.length} 个分类</span></div>
        <div class="panel cat-dist">
          ${s.breakdown.slice(0, 4).map(c => `<div class="cat-dist-row">${catIcon(c.key, true)}<div class="cat-dist-main"><div class="cat-dist-top"><b>${c.label}</b><span>¥${D.fmtMoney(c.amount)} · ${Math.round(c.pct)}%</span></div><div class="cat-dist-bar"><i style="width:${c.pct}%;--tone:${c.color}"></i></div></div></div>`).join("")}
        </div>
      </section>` : ""}

      <p class="footer-note">轻账 · 数据只保存在这台设备<br><b>没有账号，没有上传，没有广告</b></p>`;
  }

  function txRowHTML(t) {
    const c = catOf(t.category);
    const d = D.parseDate(t.date);
    const pending = t.status === "pending";
    const amountCls = t.type === "expense" || t.type === "debt" ? "expense" : t.type === "income" ? "income" : t.type === "borrow" ? "borrow" : "transfer";
    return `<button class="tx-row ${pending ? "pending" : ""}" data-action="open-tx" data-id="${t.id}">
      ${catIcon(t.category)}
      <div class="tx-main">
        <div class="tx-title">${esc(t.merchant)} ${pending ? '<span class="tag pending">待确认</span>' : ""}${t.auto ? '<span class="tag auto">补记</span>' : ""}</div>
        <div class="tx-meta"><span class="src ${sourceClass(t)}">${esc(srcOf(t).label)}</span><span class="sep"></span><span>${esc(c.label)}</span><span class="sep"></span><span>${D.timeHM(d)}</span>${(t.imageIds || []).length ? `<span class="image-count">${icon("camera")} ${t.imageIds.length}</span>` : ""}</div>
      </div>
      <div class="tx-amount"><b class="${amountCls}">${signedAmount(t)}</b><span>${t.type === "transfer" || t.type === "neutral" ? "不计收支" : t.type === "debt" ? "还款" : t.type === "borrow" ? "借款" : t.status === "excluded" ? "已排除" : "已记"}</span></div>
    </button>`;
  }

  /* ---------------- 日历与习惯 ---------------- */
  function coursesOn(date) {
    const ctx = state.context || {};
    const d = D.startOfDay(date);
    const day = d.getDay() || 7;
    const week = D.weekIndexFor(d, ctx.semesterStart);
    return (ctx.courses || []).filter(c => Number(c.day) === day && D.courseActive(c, week)).sort((a, b) => String(a.start).localeCompare(String(b.start)));
  }
  function hoursOn(date) {
    return D.roundMoney(coursesOn(date).reduce((s, c) => s + D.courseHours(c), 0));
  }
  function eventIcon(type) {
    return type === "social" ? "gift" : type === "exam" ? "book" : type === "rest" ? "sun" : "calendar";
  }
  function eventLabel(type) {
    return type === "social" ? "聚餐 / 社交" : type === "exam" ? "考试 / 截止" : type === "rest" ? "休息" : "其他";
  }

  function calendarHTML() {
    const h = D.computeHabit(state);
    const m = ui.calMonth;
    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    const total = D.daysInMonth(m.getFullYear(), m.getMonth());
    const offset = (first.getDay() + 6) % 7;
    const cellCount = offset + total > 35 ? 42 : 35;
    const cells = [];
    for (let i = 0; i < cellCount; i++) {
      const dayNum = i - offset + 1;
      const date = new Date(m.getFullYear(), m.getMonth(), dayNum);
      const inMonth = dayNum >= 1 && dayNum <= total;
      const key = D.dateKey(date);
      const tx = state.transactions.filter(t => t.type === "expense" && t.status === "confirmed" && D.dateKey(D.parseDate(t.date)) === key);
      const spend = D.roundMoney(tx.reduce((s, t) => s + t.amount, 0));
      const events = inMonth ? D.eventsForDate(state, date) : [];
      const courses = inMonth ? coursesOn(date) : [];
      const dues = inMonth ? D.debtsDueOn(state, date) : [];
      const imageCount = tx.reduce((s, t) => s + ((t.imageIds || []).length), 0);
      const isToday = key === D.dateKey(new Date());
      const selected = key === ui.calSelected;
      cells.push(`<button class="cal-day ${inMonth ? "" : "outside"} ${isToday ? "today" : ""} ${selected ? "selected" : ""} ${events.some(e => e.type === "social") ? "social" : ""} ${events.some(e => e.type === "exam") ? "exam" : ""}" ${inMonth ? `data-action="calendar-day" data-date="${key}"` : "disabled"}>
        <span class="cal-num">${inMonth ? dayNum : ""}</span>
        ${inMonth && spend > 0 ? `<span class="cal-spend">¥${D.fmtSmart(spend)}</span>` : ""}
        <span class="cal-dots">${courses.length ? `<i class="cd-class" title="${courses.length} 节课"></i>` : ""}${imageCount ? `<i class="cd-photo" title="${imageCount} 张凭证"></i>` : ""}${dues.length ? `<i class="cd-debt" title="还款日"></i>` : ""}${events.slice(0, 3).map(e => `<i class="cd-event ${e.type}"></i>`).join("")}</span>
      </button>`);
    }
    const social = h.socialCount;
    const monthTx = state.transactions.filter(t => t.type === "expense" && t.status === "confirmed" && D.dateKey(D.parseDate(t.date)).slice(0, 7) === D.dateKey(m).slice(0, 7));
    const monthSpend = D.roundMoney(monthTx.reduce((s, t) => s + t.amount, 0));
    const upcoming = (state.context.events || []).filter(e => e.date >= D.dateKey(new Date())).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
    const weekCourses = h.weekLoad.courses.slice().sort((a, b) => (a.day - b.day) || String(a.start).localeCompare(String(b.start)));

    return `
      <div class="page-head">
        <div><div class="eyebrow"><span class="dot"></span>课表 · 日程 · 消费节奏</div><h1 class="page-title">日历</h1></div>
        <div class="page-head-actions">
          <button class="ic-btn" data-action="open-event" aria-label="添加日程">${icon("plus")}</button>
          <button class="ic-btn dark" data-action="open-timetable" aria-label="课表设置">${icon("calendar")}</button>
        </div>
      </div>

      <section class="week-brief rise">
        <div class="wb-top">
          <div><span class="wb-kicker">${icon("calendar")} 第 ${h.weekLoad.week} 教学周</span><b>${h.weekLoad.hours}h 课 · ${h.weekLoad.days} 天有课</b></div>
          <span class="wb-level ${h.weekLoad.level}">${h.weekLoad.level === "high" ? "满课周" : h.weekLoad.level === "medium" ? "中等负荷" : "轻松周"}</span>
        </div>
        <div class="wb-bar"><i style="width:${Math.min(100, h.weekLoad.hours / h.weekLoad.threshold * 100)}%"></i></div>
        <div class="wb-stats">
          <div><b>${social}</b><span>本月聚餐</span></div>
          <div><b>¥${D.fmtMoney(h.stats.available)}</b><span>本月可用</span></div>
          <div><b>¥${D.fmtMoney(h.stats.safeDaily)}</b><span>日均可用</span></div>
        </div>
        <button class="wb-link" data-action="open-timetable">${icon("book")} 管理课表与节奏 ${icon("chevron-right")}</button>
      </section>

      <section class="nudge-card rise-2 ${h.nudge.kind}">
        <div class="nudge-top"><span class="nudge-orb">${icon(h.nudge.kind === "steady" ? "leaf" : "sparkles")}</span><div><b>${esc(h.nudge.title)}</b><span>${h.nudge.reasons.map(esc).join(" · ")}</span></div></div>
        <p>${esc(h.nudge.body)}</p>
        <div class="nudge-actions"><button class="btn btn-sm btn-paper" data-action="navigate" data-route="ledger">看预算</button><button class="btn btn-sm btn-primary" data-action="open-add">记一笔</button></div>
      </section>

      <section class="section">
        <div class="section-head"><div class="section-title">${icon("calendar")} ${m.getFullYear()}年${m.getMonth() + 1}月</div><span class="section-action">本月消费 ¥${D.fmtMoney(monthSpend)}</span></div>
        <div class="calendar-card">
          <div class="cal-weekdays">${["一", "二", "三", "四", "五", "六", "日"].map(x => `<span>${x}</span>`).join("")}</div>
          <div class="cal-grid">${cells.join("")}</div>
          <div class="cal-legend"><span><i class="lg-class"></i>有课</span><span><i class="lg-social"></i>聚餐</span><span><i class="lg-exam"></i>考试</span><span><i class="lg-spend"></i>有支出</span></div>
        </div>
        <div class="month-pager" style="margin-top:8px"><button data-action="cal-prev">${icon("chevron-left")} 上个月</button><button data-action="cal-next">下个月 ${icon("chevron-right")}</button></div>
      </section>

      <section class="section">
        <div class="section-head"><div class="section-title">${icon("chart")} 你的节奏</div><span class="section-action">${h.confidence === "ok" ? "基于近 4 周" : h.confidence === "warm" ? "数据还不多" : "刚开始记录"}</span></div>
        <div class="habit-grid">
          <div class="habit-card"><span>工作日日均</span><b>¥${D.fmtMoney(h.weekdayAvg)}</b><small>${h.dataDays} 天有记录</small></div>
          <div class="habit-card"><span>周末日均</span><b>¥${D.fmtMoney(h.weekendAvg)}</b><small>不评价，只观察</small></div>
          <div class="habit-card accent"><span>本月聚餐</span><b>${social} 次</b><small>社交 ¥${D.fmtMoney(h.socialSpend)}</small></div>
          <div class="habit-card"><span>周末预估</span><b>¥${D.fmtMoney(h.weekendForecast)}</b><small>${h.confidence === "ok" ? "按近 4 个周末" : "参考值"}</small></div>
        </div>
        <p class="tiny muted" style="margin-top:8px;line-height:1.6">这些只是你本机的统计，不做人格判断，也不会上传。任何提醒都可以在「我的」里关闭。</p>
      </section>

      <section class="section">
        <div class="section-head"><div class="section-title">${icon("book")} 本周课表</div><button class="section-action" data-action="open-timetable">导入 / 编辑 ${icon("chevron-right")}</button></div>
        ${weekCourses.length ? `<div class="week-course-list">${weekCourses.slice(0, 8).map(c => `<div class="week-course"><span class="wc-dot" style="background:${c.color || "#8fb7ff"}"></span><div><b>${esc(c.name)}</b><span>${["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"][c.day]} ${esc(c.start)}–${esc(c.end)}</span></div></div>`).join("")}</div>` : `<div class="empty" style="padding:22px"><div class="empty-orb">${icon("book")}</div><b>还没有课表</b><p>导入 ICS 或手动添加，才能根据满课程度给周末建议。</p><button class="btn btn-primary btn-sm" data-action="open-timetable">添加课表</button></div>`}
      </section>

      <section class="section">
        <div class="section-head"><div class="section-title">${icon("clock")} 即将到来</div><button class="section-action" data-action="open-event">添加 ${icon("plus")}</button></div>
        ${upcoming.length ? `<div class="event-list">${upcoming.map(e => `<button class="event-row" data-action="calendar-day" data-date="${e.date}"><span class="event-ico ${e.type}">${icon(eventIcon(e.type))}</span><div class="event-main"><b>${esc(e.title)}</b><span>${D.dateLabel(D.parseDate(e.date))} · ${eventLabel(e.type)}</span></div><span class="chev">${icon("chevron-right")}</span></button>`).join("")}</div>` : `<div class="panel" style="text-align:center;padding:20px"><p class="small muted">还没有日程。记下考试、聚餐或休息日，日历会更懂你的节奏。</p></div>`}
      </section>

      <section class="section">
        <div class="panel privacy-mini">${icon("shield-check")}<div><b>本地计算</b><p>课表、日程、消费习惯只保存在这台设备；没有网络请求，也没有云端画像。</p></div></div>
      </section>

      <input id="timetable-input" type="file" accept=".ics,.csv,.txt,text/calendar,text/csv" hidden>
      <p class="footer-note">轻账 · 日历与习惯<br><b>不评判你，只帮你看清节奏</b></p>`;
  }

  function openDaySheet(dateKeyStr) {
    const date = D.parseDate(dateKeyStr);
    const tx = state.transactions.filter(t => t.type !== "excluded" && D.dateKey(D.parseDate(t.date)) === dateKeyStr).sort((a, b) => D.parseDate(b.date) - D.parseDate(a.date));
    const events = D.eventsForDate(state, date);
    const courses = coursesOn(date);
    const dues = D.debtsDueOn(state, date);
    const spent = D.roundMoney(tx.filter(t => t.type === "expense" && t.status === "confirmed").reduce((s, t) => s + t.amount, 0));
    const imageIds = Array.from(new Set(tx.flatMap(t => t.imageIds || [])));
    openSheet({
      title: `${date.getMonth() + 1}月${date.getDate()}日 · ${D.weekdayCN(date)}`,
      sub: `支出 ¥${D.fmtMoney(spent)} · ${courses.length} 节课 · ${events.length} 个日程${imageIds.length ? " · " + imageIds.length + " 张凭证" : ""}${dues.length ? " · " + dues.length + " 笔还款" : ""}`,
      body: `<div class="day-courses">${courses.length ? courses.map(c => `<span class="course-chip" style="--tone:${c.color || "#8fb7ff"}">${esc(c.name)} <small>${esc(c.start)}–${esc(c.end)}</small></span>`).join("") : `<span class="tiny muted">今天没有课</span>`}</div>
        ${dues.length ? `<div class="debt-due-list">${dues.map(d => `<button class="debt-due-row" data-action="navigate" data-route="debt"><span class="debt-due-dot"></span><div><b>${esc(d.creditor)} 还款日</b><span>最低 ¥${D.fmtMoney(d.minPayment)} · 余额 ¥${D.fmtMoney(d.balance)}</span></div>${icon("chevron-right")}</button>`).join("")}</div>` : ""}
        ${imageIds.length ? `<div class="day-gallery">${imageIds.map(id => `<button class="image-thumb" data-action="view-image" data-id="${esc(id)}" aria-label="查看凭证"><img data-asset-id="${esc(id)}" alt="凭证"></button>`).join("")}</div>` : ""}
        ${events.length ? `<div class="event-list" style="margin-top:12px">${events.map(e => `<div class="event-row static"><span class="event-ico ${e.type}">${icon(eventIcon(e.type))}</span><div class="event-main"><b>${esc(e.title)}</b><span>${eventLabel(e.type)}${e.note ? " · " + esc(e.note) : ""}</span></div><button class="ic-btn sm plain" data-action="delete-event" data-id="${e.id}" aria-label="删除日程">${icon("x")}</button></div>`).join("")}</div>` : ""}
        <div class="detail-actions" style="margin-top:12px"><button class="btn btn-paper" data-action="open-event" data-date="${dateKeyStr}">${icon("plus")} 添加日程</button><button class="btn btn-primary" data-action="open-add" data-date="${dateKeyStr}">${icon("plus")} 记一笔</button></div>
        <div style="margin-top:14px">${tx.length ? `<div class="tx-list">${tx.map(txRowHTML).join("")}</div>` : `<div class="empty" style="padding:22px"><b>这天没有账目</b><p>没有消费也是完整的一天。</p></div>`}</div>`,
      onMount: () => { QZ.media.hydrate($(".day-gallery")).catch(() => {}); }
    });
  }

  function openEventSheet(date) {
    const initial = date || D.dateKey(new Date());
    openSheet({
      title: "添加日程",
      sub: "考试、聚餐、休息日，都会影响节奏判断",
      body: `<div class="form">
        <div class="choice-row" id="event-types">
          ${[["social", "聚餐 / 社交"], ["exam", "考试 / 截止"], ["rest", "休息"], ["other", "其他"]].map(([k, l], i) => `<button class="choice ${i === 0 ? "active" : ""}" data-action="event-type" data-type="${k}">${l}</button>`).join("")}
        </div>
        <div class="field"><label>标题</label><input class="input" id="event-title" maxlength="30" placeholder="例如：和室友聚餐"></div>
        <div class="field"><label>日期</label><input class="input" id="event-date" type="date" value="${initial}"></div>
        <div class="field"><label>备注 <span class="hint">选填</span></label><input class="input" id="event-note" maxlength="80" placeholder="例如：本周满课后的放松"></div>
        <div class="import-notice">${icon("shield-check")}<span>日程只保存在本机，不会读取系统日历，也不会同步到云端。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-event">保存日程</button>`,
      onMount: () => { ui.eventType = "social"; }
    });
  }

  function openTimetableSheet() {
    const ctx = state.context || {};
    const h = D.classLoadForWeek(state);
    openSheet({
      title: "课表与节奏",
      sub: `第 ${h.week} 教学周 · ${h.hours}h 课 · ${h.level === "high" ? "满课周" : "普通周"}`,
      body: `<div class="form">
        <div class="input-row">
          <div class="field"><label>学期开始</label><input class="input" id="tt-start" type="date" value="${ctx.semesterStart || D.dateKey(D.startOfWeek(new Date()))}"></div>
          <div class="field"><label>总周数</label><input class="input" id="tt-weeks" inputmode="numeric" value="${ctx.totalWeeks || 18}"></div>
        </div>
        <div class="field"><label>满课阈值 <span class="hint">每周课时</span></label><div class="input-affix"><input class="input has-suffix" id="tt-threshold" inputmode="numeric" value="${ctx.classLoadThreshold || 20}"><span class="suffix">小时</span></div></div>
        <div class="section-head" style="margin:4px 0 0"><div class="section-title" style="font-size:13px">我的课程</div><button class="section-action" data-action="open-course">${icon("plus")} 手动添加</button></div>
        <div class="course-edit-list">
          ${(ctx.courses || []).length ? ctx.courses.map(c => `<div class="course-edit"><span class="wc-dot" style="background:${c.color || "#8fb7ff"}"></span><div class="grow"><b>${esc(c.name)}</b><span>${["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"][c.day]} ${esc(c.start)}–${esc(c.end)} · ${esc(c.weeks || "全部")}${c.oddEven === "odd" ? " 单周" : c.oddEven === "even" ? " 双周" : ""}</span></div><button class="ic-btn sm plain" data-action="delete-course" data-id="${c.id}" aria-label="删除课程">${icon("x")}</button></div>`).join("") : `<p class="small muted" style="padding:8px 0">还没有课程。可以手动添加，也可以导入课表文件。</p>`}
        </div>
        <div class="detail-actions">
          <button class="btn btn-paper" data-action="pick-timetable">${icon("upload")} 导入 ICS / CSV</button>
          <button class="btn btn-paper" data-action="open-course">${icon("plus")} 添加课程</button>
        </div>
        <div class="import-notice">${icon("shield-check")}<span>只解析你主动选择的课表文件；读取后只保留星期、时间、周次和课程名，不上传文件。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-timetable">保存课表</button>`
    });
  }

  function openCourseSheet() {
    openSheet({
      title: "添加课程",
      body: `<div class="form">
        <div class="field"><label>课程名</label><input class="input" id="course-name" maxlength="20" placeholder="例如：高等数学"></div>
        <div class="input-row">
          <div class="field"><label>星期</label><select class="select" id="course-day">${["周一", "周二", "周三", "周四", "周五", "周六", "周日"].map((x, i) => `<option value="${i + 1}">${x}</option>`).join("")}</select></div>
          <div class="field"><label>周次</label><input class="input" id="course-weeks" value="1-16" placeholder="1-16 或 1,3,5"></div>
        </div>
        <div class="input-row">
          <div class="field"><label>开始</label><input class="input" id="course-start" type="time" value="08:00"></div>
          <div class="field"><label>结束</label><input class="input" id="course-end" type="time" value="09:40"></div>
        </div>
        <div class="field"><label>单双周</label><select class="select" id="course-odd"><option value="all">每周</option><option value="odd">单周</option><option value="even">双周</option></select></div>
        <div class="import-notice">${icon("shield-check")}<span>课程只存在本机，不会上传到学校系统。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-course">保存课程</button>`
    });
  }

  function parseTimetableText(text, filename) {
    const out = [];
    if (/BEGIN:VCALENDAR/i.test(text)) {
      const unfolded = text.replace(/\r?\n[ \t]/g, "");
      const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
      blocks.forEach(block => {
        const get = key => {
          const m = block.match(new RegExp("^" + key + "[^:\\r\\n]*:(.*)$", "mi"));
          return m ? m[1].trim() : "";
        };
        const name = get("SUMMARY").replace(/\\,/g, ",").replace(/\\n/g, " ");
        const ds = get("DTSTART").replace(/[^0-9T]/g, "");
        const de = get("DTEND").replace(/[^0-9T]/g, "");
        const rrule = get("RRULE");
        if (!name || ds.length < 8) return;
        const y = +ds.slice(0, 4), mo = +ds.slice(4, 6), da = +ds.slice(6, 8);
        const start = ds.length >= 13 ? ds.slice(9, 11) + ":" + ds.slice(11, 13) : "08:00";
        const end = de.length >= 13 ? de.slice(9, 11) + ":" + de.slice(11, 13) : "09:40";
        const day = new Date(y, mo - 1, da).getDay() || 7;
        const rawStartWeek = D.weekIndexFor(new Date(y, mo - 1, da), state.context?.semesterStart);
        const startWeek = Math.max(1, rawStartWeek);
        let weeks = String(startWeek);
        const count = rrule.match(/COUNT=(\d+)/i);
        const until = rrule.match(/UNTIL=(\d{8})/i);
        if (count) weeks = startWeek + "-" + (startWeek + Math.max(0, +count[1] - 1));
        else if (until) {
          const u = until[1];
          const endWeek = D.weekIndexFor(new Date(+u.slice(0, 4), +u.slice(4, 6) - 1, +u.slice(6, 8)), state.context?.semesterStart);
          weeks = startWeek + "-" + Math.max(startWeek, endWeek);
        } else if (/RRULE/i.test(rrule)) weeks = startWeek + "-" + (startWeek + 15);
        out.push({ name, day, start, end, weeks, oddEven: "all", source: filename || "ics" });
      });
    } else {
      const rows = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      const dayMap = { 周一: 1, 星期一: 1, 周二: 2, 星期二: 2, 周三: 3, 星期三: 3, 周四: 4, 星期四: 4, 周五: 5, 星期五: 5, 周六: 6, 星期六: 6, 周日: 7, 星期日: 7, 周天: 7, 星期天: 7, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7 };
      rows.forEach((line, idx) => {
        const cells = line.split(/[,，\t]/).map(x => x.trim());
        if (idx === 0 && /课程|星期|时间/.test(line)) return;
        if (cells.length < 4) return;
        const name = cells[0];
        const day = dayMap[cells[1]] || Number(cells[1]) || 0;
        if (!name || !day) return;
        const time = cells.slice(2).join(" ").match(/(\d{1,2}:\d{2}).*?(\d{1,2}:\d{2})/);
        out.push({ name, day, start: time ? time[1] : "08:00", end: time ? time[2] : "09:40", weeks: cells[4] || "1-16", oddEven: /单/.test(cells[5] || "") ? "odd" : /双/.test(cells[5] || "") ? "even" : "all", source: filename || "csv" });
      });
    }
    return out.map(c => Object.assign({ id: D.uid("course"), color: ["#ee8b5c", "#7aa2f7", "#a48af5", "#e4b34e", "#6fc3a2", "#69b8c9"][Math.floor(Math.random() * 6)] }, c));
  }

  function handleTimetableFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseTimetableText(String(reader.result || ""), file.name);
        if (!parsed.length) { toast("没有读到课程，请检查文件格式", "error"); return; }
        state.context.courses.push(...parsed);
        D.save(state);
        closeSheet();
        render();
        toast(`已导入 ${parsed.length} 门课程`);
      } catch (e) { toast("课表导入失败，请换一个文件", "error"); }
    };
    reader.readAsText(file);
  }

  /* ---------------- 欠款与还款计划 ---------------- */
  function debtHTML() {
    const p = D.debtSummary(state);
    const s = p.stats;
    const strategyLabel = p.strategy === "snowball" ? "雪球法" : "雪崩法";
    const head = `<div class="debt-head">
      <button class="ic-btn plain debt-back" data-action="navigate" data-route="profile" aria-label="返回">${icon("arrow-left")}</button>
      <div class="grow"><div class="debt-eyebrow">债务红灯 · 风险前置</div><h1>欠款计划</h1></div>
      <button class="ic-btn debt-add" data-action="open-debt" aria-label="添加欠款">${icon("plus")}</button>
    </div>`;
    if (!p.debts.length) {
      return `<div class="debt-page">${head}
        <div class="debt-empty">
          <div class="debt-empty-mark">${icon("shield-check")}</div>
          <b>没有记录欠款</b>
          <p>如果有需要还的钱，把它放进来，才能算清楚每月能还多少、哪里可以省。</p>
          <button class="btn btn-primary" data-action="open-debt">${icon("plus")} 添加一笔欠款</button>
        </div>
        <div class="debt-warning-note">${icon("alert")}<span>不要为了面子借钱，也不要用新债填旧债。如果已经逾期，优先联系债权人协商。</span></div>
      </div>`;
    }
    const gapText = p.gap > 0 ? `-¥${D.fmtMoney(p.gap)}` : `+¥${D.fmtMoney(Math.max(0, p.capacity - p.minTotal))}`;
    return `<div class="debt-page">
      ${head}
      <section class="debt-hero">
        <div class="debt-hero-top"><span class="debt-redbadge">${icon("alert")} 债务红灯</span><span class="debt-risk">风险优先</span></div>
        <div class="debt-total-label">总欠款</div>
        <div class="debt-total">¥${D.fmtMoney(p.totalBalance)}</div>
        <div class="debt-sub">已还 ¥${D.fmtMoney(p.totalPaid)} / 本金 ¥${D.fmtMoney(p.totalPrincipal)}</div>
        <div class="debt-progress"><i style="width:${p.progress}%"></i></div>
        <div class="debt-warning-slogan">借来的钱，<br><em>不是你的钱。</em></div>
        <div class="debt-slogan-sub">先还债，再谈享受。</div>
        <div class="debt-gap-row">
          <div><span>本月${p.gap > 0 ? "缺口" : "可多还"}</span><b class="${p.gap > 0 ? "bad" : "good"}">${gapText}</b></div>
          <div><span>最低还款</span><b>¥${D.fmtMoney(p.minTotal)}</b></div>
          <div><span>可还款</span><b>¥${D.fmtMoney(p.capacity)}</b></div>
        </div>
      </section>

      <section class="debt-panel">
        <div class="debt-panel-head"><div><span class="debt-mini">保护预算</span><b>这些不会被自动削减</b></div><span class="debt-protect-badge">${icon("shield-check")} 已保护</span></div>
        <div class="debt-chips">${p.protectedLabels.map(x => `<span>${icon("lock")} ${esc(x)}</span>`).join("")}</div>
        <p class="debt-note">餐饮、交通、医疗、基本社交是底线。系统只从购物、娱乐、其他里寻找可优化空间。</p>
      </section>

      <section class="debt-panel debt-plan-panel">
        <div class="debt-panel-head"><div><span class="debt-mini">本月行动</span><b>${p.gap > 0 ? "先补上缺口，再谈还款" : "有余力，可以加速还债"}</b></div><span class="debt-strategy">${strategyLabel}</span></div>
        ${p.gap > 0 ? `
          <div class="debt-gap-banner">${icon("alert")} 还差 <b>¥${D.fmtMoney(p.gap)}</b> 才能覆盖最低还款</div>
          ${p.flex.length ? `<div class="debt-actions">${p.flex.map(f => `<div class="debt-action-row"><span>${esc(f.label)}</span><span class="da-arrow">¥${D.fmtMoney(f.amount)} → ¥${D.fmtMoney(f.target)}</span><b>-¥${D.fmtMoney(f.cut)}</b></div>`).join("")}</div>` : `<p class="debt-note">近 30 天没有足够的弹性消费可压缩。需要考虑增加收入，或联系债权人协商延期。</p>`}
          ${p.unresolved > 0 ? `<div class="debt-unresolved">即使把弹性支出压到建议值，仍有 <b>¥${D.fmtMoney(p.unresolved)}</b> 缺口。</div>` : `<div class="debt-ok">按建议调整后，本月可以覆盖最低还款。</div>`}
        ` : `<div class="debt-surplus">${icon("trending-up")} 本月可多还 <b>¥${D.fmtMoney(Math.max(0, p.capacity - p.minTotal))}</b>，可以加速还清。</div>`}
        <div class="debt-protected-line">${icon("lock")} 餐饮 / 交通 / 医疗 / 基本社交：不参与削减</div>
      </section>

      <section class="debt-panel">
        <div class="debt-panel-head"><div><span class="debt-mini">债务优先级</span><b>${p.strategy === "snowball" ? "先还小额，获得进展" : "先还高息，减少利息"}</b></div><button class="debt-link" data-action="debt-strategy" data-strategy="${p.strategy === "snowball" ? "avalanche" : "snowball"}">切换 ${p.strategy === "snowball" ? "雪崩法" : "雪球法"}</button></div>
        <div class="debt-list">
          ${p.dueList.map((d, i) => `<button class="debt-row ${i === 0 ? "first" : ""}" data-action="edit-debt" data-id="${d.id}">
            <span class="debt-order">${i + 1}</span>
            <div class="debt-row-main"><b>${esc(d.creditor)}</b><span>余额 ¥${D.fmtMoney(d.balance)} · 年化 ${Number(d.apr) || 0}% · ${D.dateKey(d.nextDue)} 还款</span></div>
            <div class="debt-row-right"><b>最低 ¥${D.fmtMoney(d.minPayment)}</b><span>${i === 0 ? "优先" : ""}</span></div>
          </button>`).join("")}
        </div>
        ${p.payoff ? `<div class="debt-payoff">${icon("calendar")} 按当前计划，预计 <b>${p.payoff.months} 个月</b>还清${p.payoff.totalInterest > 0 ? `，利息约 ¥${D.fmtMoney(p.payoff.totalInterest)}` : ""}。</div>` : `<div class="debt-payoff bad">${icon("alert")} 当前还款能力不足，先处理本月缺口。</div>`}
      </section>

      <section class="debt-danger">
        <div class="debt-danger-title">${icon("alert")} 不要把明天的钱，花在今天。</div>
        <p>不要用新债填旧债。逾期不是小事，面子也不是。</p>
        <div class="debt-danger-actions"><button class="btn btn-danger" data-action="open-debt-payment">${icon("check")} 记一笔还款</button><button class="btn btn-paper" data-action="open-debt">${icon("plus")} 添加欠款</button></div>
      </section>

      <div class="debt-footer">债务数据只在本机 · 不提供借贷服务 · 如遇高息或逾期，请联系债权人或寻求专业帮助</div>
    </div>`;
  }

  function openDebtSheet(id) {
    const d = id ? (state.debts || []).find(x => x.id === id) : null;
    openSheet({
      title: d ? "编辑欠款" : "添加欠款",
      sub: "只记录，不提供借贷",
      body: `<div class="form debt-form">
        <div class="field"><label>债权人</label><input class="input" id="debt-creditor" maxlength="30" placeholder="例如：平台借款、信用卡、朋友" value="${esc(d ? d.creditor : "")}"></div>
        <div class="input-row">
          <div class="field"><label>欠款本金</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="debt-principal" inputmode="decimal" value="${d ? d.principal : ""}" placeholder="0"></div></div>
          <div class="field"><label>当前余额</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="debt-balance" inputmode="decimal" value="${d ? d.balance : ""}" placeholder="0"></div></div>
        </div>
        <div class="input-row">
          <div class="field"><label>年利率 <span class="hint">可选</span></label><div class="input-affix"><input class="input has-suffix" id="debt-apr" inputmode="decimal" value="${d ? d.apr : ""}" placeholder="0"><span class="suffix">%</span></div></div>
          <div class="field"><label>每月最低还款</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="debt-min" inputmode="decimal" value="${d ? d.minPayment : ""}" placeholder="0"></div></div>
        </div>
        <div class="input-row">
          <div class="field"><label>还款日 <span class="hint">年 / 月 / 日</span></label><input class="input" id="debt-date" type="date" value="${d ? D.dateKey(D.debtDueDate(d, new Date())) : D.dateKey(D.addDays(new Date(), 30))}"></div>
          <div class="field"><label>已还金额</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="debt-paid" inputmode="decimal" value="${d ? d.paid : ""}" placeholder="0"></div></div>
        </div>
        <div class="import-notice">${icon("alert")}<span>不要为了面子借钱。高息债务优先处理；如果已经逾期，先和债权人沟通。</span></div>
      </div>`,
      foot: `${d ? `<button class="btn btn-danger" data-action="delete-debt" data-id="${d.id}">删除</button>` : ""}<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-debt" data-id="${d ? d.id : ""}">保存</button>`
    });
  }

  function openDebtPaymentSheet(debtId) {
    const list = (state.debts || []).filter(d => Number(d.balance) > 0);
    if (!list.length) { toast("还没有需要还款的欠款", "error"); return; }
    const selected = debtId || list[0].id;
    openSheet({
      title: "记一笔还款",
      sub: "会减少欠款余额，不计入消费分类",
      body: `<div class="form">
        <div class="field"><label>还哪笔欠款</label><select class="select" id="pay-debt">${list.map(d => `<option value="${d.id}" ${d.id === selected ? "selected" : ""}>${esc(d.creditor)} · 余额 ¥${D.fmtMoney(d.balance)}</option>`).join("")}</select></div>
        <div class="money-input-wrap"><span class="cny">¥</span><input id="pay-amount" inputmode="decimal" placeholder="0.00"></div>
        <div class="quick-amounts">${[100, 200, 500, 1000].map(v => `<button data-action="pay-quick" data-amount="${v}">¥${v}</button>`).join("")}</div>
        <div class="input-row"><div class="field"><label>日期</label><input class="input" id="pay-date" type="datetime-local" value="${localInputValue(new Date())}" style="font-size:12px"></div><div class="field"><label>来源</label><select class="select" id="pay-source">${Object.values(D.SOURCES).filter(s => s.key !== "auto").map(s => `<option value="${s.key}">${s.label}</option>`).join("")}</select></div></div>
        <div class="field"><label>备注</label><input class="input" id="pay-note" placeholder="例如：最低还款"></div>
        <div class="import-notice">${icon("info")}<span>还款从本月可用余额扣除，但不会污染餐饮、购物等消费统计。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-danger" data-action="save-debt-payment">确认还款</button>`
    });
  }

  /* ---------------- 账目页 ---------------- */
  function ledgerHTML() {
    const m = ui.ledgerMonth;
    const start = new Date(m.getFullYear(), m.getMonth(), 1);
    const end = new Date(m.getFullYear(), m.getMonth() + 1, 0, 23, 59, 59);
    const monthTx = state.transactions.filter(t => {
      const d = D.parseDate(t.date);
      return d >= start && d <= end && t.status !== "excluded";
    });
    const spent = D.roundMoney(monthTx.filter(t => t.type === "expense" && t.status === "confirmed").reduce((a, t) => a + t.amount, 0));
    const income = D.roundMoney(monthTx.filter(t => t.type === "income" && t.status === "confirmed").reduce((a, t) => a + t.amount, 0));
    const pending = monthTx.filter(t => t.status === "pending");
    const now = new Date();
    const isCurrent = m.getFullYear() === now.getFullYear() && m.getMonth() === now.getMonth();
    const nextDisabled = m >= new Date(now.getFullYear(), now.getMonth(), 1);

    const counts = {
      all: monthTx.length,
      pending: pending.length,
      expense: monthTx.filter(t => t.type === "expense").length,
      income: monthTx.filter(t => t.type === "income").length,
      transfer: monthTx.filter(t => t.type === "transfer").length
    };
    let filtered = monthTx.slice();
    if (ui.ledgerFilter === "pending") filtered = filtered.filter(t => t.status === "pending");
    else if (ui.ledgerFilter !== "all") filtered = filtered.filter(t => t.type === ui.ledgerFilter);
    if (ui.ledgerSource !== "all") filtered = filtered.filter(t => t.source === ui.ledgerSource);
    filtered.sort((a, b) => D.parseDate(b.date) - D.parseDate(a.date));

    const groups = new Map();
    filtered.forEach(t => {
      const k = D.dateKey(D.parseDate(t.date));
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    });

    const groupHTML = Array.from(groups.entries()).map(([k, list]) => {
      const d = list[0] ? D.parseDate(list[0].date) : new Date(k);
      const dayExpense = D.roundMoney(list.filter(t => t.type === "expense" && t.status === "confirmed").reduce((a, t) => a + t.amount, 0));
      const dayIncome = D.roundMoney(list.filter(t => t.type === "income" && t.status === "confirmed").reduce((a, t) => a + t.amount, 0));
      return `<div class="ledger-date"><b>${D.dateLabel(d)}${D.dateLabel(d) === "今天" || D.dateLabel(d) === "昨天" ? "" : " · " + D.weekdayCN(d)}</b><span>${dayExpense ? "支出 ¥" + D.fmtMoney(dayExpense) : ""}${dayIncome ? (dayExpense ? " · " : "") + "收入 ¥" + D.fmtMoney(dayIncome) : ""}</span></div>
        <div class="ledger-list">${list.map(txRowHTML).join("")}</div>`;
    }).join("");

    return `
      <div class="page-head">
        <div><div class="eyebrow"><span class="dot"></span>每一笔，都有去处</div><h1 class="page-title">账目</h1></div>
        <div class="page-head-actions">
          <button class="ic-btn" data-action="open-search" aria-label="搜索">${icon("search")}</button>
          <button class="ic-btn" data-action="navigate" data-route="import" aria-label="导入账单">${icon("upload")}</button>
          <button class="ic-btn dark" data-action="open-add" aria-label="记一笔">${icon("plus")}</button>
        </div>
      </div>

      <div class="month-switch">
        <button data-action="ledger-prev" aria-label="上个月">${icon("chevron-left")}</button>
        <b>${m.getFullYear()}年${m.getMonth() + 1}月</b>
        <button data-action="ledger-next" ${nextDisabled ? "disabled style=opacity:.3" : ""} aria-label="下个月">${icon("chevron-right")}</button>
      </div>

      <div class="month-summary">
        <div class="ms main"><b>¥${D.fmtMoney(spent)}</b><span>本月支出</span></div>
        <div class="ms"><b>¥${D.fmtMoney(income)}</b><span>本月收入</span></div>
        <div class="ms"><b>${counts.all}</b><span>全部记录</span></div>
      </div>

      <div class="segmented">
        <button class="${ui.ledgerFilter === "all" ? "active" : ""}" data-action="ledger-filter" data-filter="all">全部</button>
        <button class="${ui.ledgerFilter === "pending" ? "active" : ""}" data-action="ledger-filter" data-filter="pending">待确认 ${pending.length ? `<span class="n">${pending.length}</span>` : ""}</button>
        <button class="${ui.ledgerFilter === "expense" ? "active" : ""}" data-action="ledger-filter" data-filter="expense">支出</button>
        <button class="${ui.ledgerFilter === "income" ? "active" : ""}" data-action="ledger-filter" data-filter="income">收入</button>
        <button class="${ui.ledgerFilter === "transfer" ? "active" : ""}" data-action="ledger-filter" data-filter="transfer">转账</button>
      </div>

      <div class="chip-scroll">
        ${[["all", "全部来源"], ["wechat", "微信"], ["alipay", "支付宝"], ["bank", "银行卡"], ["auto", "补记"], ["manual", "手动"]].map(([k, l]) => `<button class="chip ${ui.ledgerSource === k ? "active" : ""}" data-action="ledger-source" data-source="${k}">${l}</button>`).join("")}
      </div>

      ${pending.length ? `<div class="import-notice" style="margin:0 0 6px">${icon("alert")}<span>本月有 ${pending.length} 笔账目待确认，点开即可改分类或确认。</span><button style="margin-left:auto;font-weight:700;white-space:nowrap" data-action="ledger-filter" data-filter="pending">去处理</button></div>` : ""}

      ${groupHTML || `<div class="empty" style="margin-top:16px"><div class="empty-orb">${icon("receipt")}</div><b>${filtered.length === 0 && counts.all > 0 ? "这个筛选下没有账目" : "这个月还没有账目"}</b><p>${counts.all > 0 ? "换个筛选条件看看，或者记一笔新的。" : "从导入账单开始，微信、支付宝、银行卡都支持。"}</p><button class="btn btn-primary" data-action="${counts.all > 0 ? "ledger-filter" : "navigate"}" ${counts.all > 0 ? 'data-filter="all"' : 'data-route="import"'}>${counts.all > 0 ? "看全部账目" : "去导入账单"}</button></div>`}

      <div class="month-pager">
        <button data-action="ledger-prev">${icon("arrow-left")} 上个月</button>
        <button data-action="ledger-next" ${nextDisabled ? "disabled style=opacity:.3" : ""}>下个月 ${icon("arrow-right")}</button>
      </div>
      <p class="footer-note">${isCurrent ? "本月还有 " + D.computeStats(state).daysLeft + " 天" : "正在查看历史账目"} · 点击任意一笔可修改</p>`;
  }

  /* ---------------- 导入页 ---------------- */
  function importHTML() {
    const imports = state.imports || [];
    return `
      <div class="page-head">
        <div><div class="eyebrow"><span class="dot"></span>本地解析 · 自动去重</div><h1 class="page-title">导入账单</h1></div>
        <button class="ic-btn" data-action="open-import-help" aria-label="导入教程">${icon("info")}</button>
      </div>

      <section class="import-hero rise">
        <div class="platform-row">
          <span class="platform-pill"><i class="p-logo wechat">微</i>微信支付</span>
          <span class="platform-pill"><i class="p-logo alipay">支</i>支付宝</span>
          <span class="platform-pill"><i class="p-logo bank">卡</i>银行卡</span>
        </div>
        <h2>把账单拖进来，<br>剩下的交给<em>轻账</em>。</h2>
        <p>支持官方导出的 CSV / Excel。自动识别商户、分类、去重，拿不准的会列进「待确认」。</p>
        <div class="dropzone" id="dropzone">
          <div class="dz-orb">${icon("upload")}</div>
          <b>选择或拖入账单文件</b>
          <span>CSV / XLSX · 可一次选多个 · 最大 30MB</span>
          <button class="btn btn-lime" data-action="pick-import">${icon("file-text")} 选择文件</button>
          <input id="import-input" type="file" accept=".csv,.xlsx,.xlsm,.txt,text/csv" multiple hidden>
        </div>
        <div class="import-trust"><span>${icon("shield-check")} 不上传</span><span>${icon("check")} 自动去重</span><span>${icon("sparkles")} 智能分类</span></div>
      </section>

      <div class="import-steps rise-2">
        <div class="import-step"><span class="n">01</span><b>导出官方账单</b><span>微信 / 支付宝里申请账单，解压得到 CSV。</span></div>
        <div class="import-step"><span class="n">02</span><b>选择文件</b><span>支持 GBK 编码与表头前说明文字。</span></div>
        <div class="import-step"><span class="n">03</span><b>确认导入</b><span>重复记录自动跳过，待确认账目单独列出。</span></div>
      </div>

      <section class="section">
        <div class="section-head">
          <div class="section-title">${icon("clock")} 导入记录</div>
          <span class="section-action">${imports.length} 次</span>
        </div>
        ${imports.length ? `<div class="panel" style="padding-top:4px;padding-bottom:4px">
          ${imports.slice(0, 4).map(r => `<div class="history-item">
            <span class="history-file">${icon("file-text")}</span>
            <div class="history-main"><b>${esc(r.filename)}</b><span>${(D.SOURCES[r.platform] || { label: "账单" }).label} · ${new Date(r.importedAt).toLocaleDateString("zh-CN")}${r.pending ? " · " + r.pending + " 笔待确认" : ""}</span></div>
            <span class="history-count">+${r.count}</span>
          </div>`).join("")}
        </div>` : `<div class="empty" style="padding:26px 20px"><div class="empty-orb">${icon("file-text")}</div><b>还没有导入过账单</b><p>第一次导入后，这里会留下记录，方便你核对。</p></div>`}
      </section>

      <section class="section">
        <div class="section-head"><div class="section-title">${icon("shield")} 格式说明</div><button class="section-action" data-action="open-import-help">完整教程 ${icon("chevron-right")}</button></div>
        <div class="panel" style="display:flex;flex-direction:column;gap:10px">
          <div class="row gap-10"><span class="p-logo wechat" style="width:24px;height:24px;border-radius:8px;font-size:10px">微</span><div class="grow"><b style="font-size:11.5px">微信支付</b><p class="tiny muted">钱包 → 账单 → 常见问题 → 下载账单 → 用于个人对账</p></div></div>
          <div class="row gap-10"><span class="p-logo alipay" style="width:24px;height:24px;border-radius:8px;font-size:10px">支</span><div class="grow"><b style="font-size:11.5px">支付宝</b><p class="tiny muted">我的 → 账单 → 右上角 → 开具交易流水证明 → 导出 CSV</p></div></div>
          <div class="row gap-10"><span class="p-logo bank" style="width:24px;height:24px;border-radius:8px;font-size:10px">卡</span><div class="grow"><b style="font-size:11.5px">银行卡</b><p class="tiny muted">手机银行 → 交易明细 → 导出 CSV / Excel（支持收支两列）</p></div></div>
          <div style="border-top:1px dashed var(--line);padding-top:10px;display:flex;gap:7px;flex-wrap:wrap">
            <button class="chip" data-action="download-sample" data-kind="wechat">下载微信示例</button>
            <button class="chip" data-action="download-sample" data-kind="alipay">下载支付宝示例</button>
            <button class="chip" data-action="download-sample" data-kind="bank">下载银行示例</button>
          </div>
        </div>
        <p class="footer-note" style="text-align:left;margin-top:10px">说明：微信 / 支付宝没有向个人开放直接同步账单的接口，所以采用官方账单文件导入。任何声称能“直接读取”的第三方工具都需要谨慎授权。</p>
      </section>`;
  }

  /* ---------------- 我的 ---------------- */
  function profileHTML() {
    const s = D.computeStats(state);
    const name = state.profile.name || "同学";
    const total = state.transactions.filter(t => t.status !== "excluded").length;
    const tier = D.CITY_TIERS[state.profile.cityTier] || D.CITY_TIERS.tier2;
    const notifyLabel = state.profile.notifications ? "已开启" : "未开启";
    return `
      ${demoStripHTML()}
      <div class="page-head">
        <div><div class="eyebrow"><span class="dot"></span>预算 · 习惯 · 数据</div><h1 class="page-title">我的</h1></div>
        <button class="ic-btn" data-action="open-about" aria-label="关于">${icon("settings")}</button>
      </div>

      <section class="profile-card rise">
        <div class="profile-top">
          <div class="profile-avatar">${esc(name.slice(0, 1))}</div>
          <div class="grow"><div class="profile-name">${esc(name)}</div><div class="profile-sub">${icon("pin")} ${esc(tier.label)} · 校园账本</div></div>
          <button class="ic-btn plain" data-action="open-profile" aria-label="编辑资料" style="color:rgba(255,255,255,.6)">${icon("edit")}</button>
        </div>
        <div class="profile-metrics">
          <div><b>¥${D.fmtSmart(s.available)}</b><span>本月可用</span></div>
          <div><b>${total}</b><span>累计记账</span></div>
          <div><b>${s.unmarked.length}</b><span>待确认</span></div>
        </div>
      </section>

      <div class="settings-group">
        <div class="settings-label">预算与目标</div>
        ${settingsRow({ action: "open-budget", icon: "wallet", title: "每月生活费", sub: "本周期可用额度 · 最低 ¥0.00", val: "¥" + D.fmtMoney(Math.max(0, Number(state.profile.monthlyBudget) || 0), 2) })}
        ${settingsRow({ action: "open-meals", icon: "bowl", title: "每日餐标", sub: "早 / 午 / 晚", val: "¥" + D.fmtMoney(s.mealDaily) })}
        ${settingsRow({ action: "open-fixed", icon: "house", title: "硬性支出", sub: (state.profile.fixedExpenses || []).length + " 项 · 每月自动预留", val: "¥" + D.fmtMoney(D.fixedTotal(state.profile), 0) })}
        ${settingsRow({ action: "open-budget", icon: "target", title: "存钱目标", sub: "本月想留下的钱", val: "¥" + D.fmtMoney(state.profile.savingsGoal || 0, 0) })}
      </div>

      <div class="settings-group">
        <div class="settings-label">债务与还款</div>
        ${settingsRow({ action: "navigate", route: "debt", icon: "credit-card", title: "欠款与还款计划", sub: "保护基本生活，再安排还债", danger: (state.debts || []).some(d => Number(d.balance) > 0), val: (state.debts || []).length ? "¥" + D.fmtMoney(D.debtSummary(state).totalBalance) : "未记录" })}
      </div>

      <div class="settings-group">
        <div class="settings-label">记账习惯</div>
        <div class="settings-row">
          <span class="settings-icon">${icon("bell")}</span>
          <div class="settings-main"><b>每日记账提醒</b><span>${state.profile.reminderEnabled ? "每天 " + esc(state.profile.reminderTime) + " · 未记账时提醒" : "已关闭"}</span></div>
          <button class="toggle ${state.profile.reminderEnabled ? "on" : ""}" data-action="toggle-reminder" aria-label="每日提醒"></button>
        </div>
        <div class="settings-row">
          <span class="settings-icon">${icon("sparkles")}</span>
          <div class="settings-main"><b>导入后自动分类</b><span>高置信度直接确认，拿不准的留给你</span></div>
          <button class="toggle ${state.profile.autoConfirm ? "on" : ""}" data-action="toggle-auto-confirm" aria-label="自动分类"></button>
        </div>
        ${settingsRow({ action: "open-autofill", icon: "wand", title: "智能补记", sub: "为空白天生成符合餐标的草稿", val: D.missingDays(state).length + " 天空白" })}
        ${settingsRow({ action: "open-reminder", icon: "shield-check", title: "通知权限", sub: "系统级提醒需要浏览器授权", val: notifyLabel })}
      </div>

      <div class="settings-group">
        <div class="settings-label">计划与节奏</div>
        ${settingsRow({ action: "open-timetable", icon: "calendar", title: "课表与节奏", sub: "导入 ICS / 手动录入课程", val: (state.context.courses || []).length + " 门课" })}
        ${settingsRow({ action: "open-event", icon: "clock", title: "添加日程", sub: "聚餐、考试、休息日", val: (state.context.events || []).length + " 个" })}
        ${settingsRow({ action: "open-habit-budget", icon: "target", title: "社交 / 娱乐预算", sub: "用于周末与聚餐提醒", val: "¥" + D.fmtMoney((state.profile.socialBudget || 0) + (state.profile.funBudget || 0), 0) })}
      </div>

      <div class="settings-group">
        <div class="settings-label">隐私与保密</div>
        <div class="settings-row">
          <span class="settings-icon">${icon("eye-off")}</span>
          <div class="settings-main"><b>隐私模式</b><span>金额模糊显示，适合公共场合</span></div>
          <button class="toggle ${state.profile.privacy && state.profile.privacy.hideAmounts ? "on" : ""}" data-action="toggle-privacy" aria-label="隐私模式"></button>
        </div>
        <div class="settings-row">
          <span class="settings-icon">${icon("lock")}</span>
          <div class="settings-main"><b>应用锁</b><span>${state.profile.privacy && state.profile.privacy.pinHash ? "已开启 · 每次打开需解锁" : "未开启 · 可设置本机密码"}</span></div>
          <button class="btn btn-sm ${state.profile.privacy && state.profile.privacy.pinHash ? "btn-paper" : "btn-primary"}" data-action="${state.profile.privacy && state.profile.privacy.pinHash ? "open-remove-lock" : "open-lock-setup"}">${state.profile.privacy && state.profile.privacy.pinHash ? "管理" : "设置"}</button>
        </div>
        ${state.profile.privacy && state.profile.privacy.pinHash ? settingsRow({ action: "lock-now", icon: "shield", title: "立即锁定", sub: "离开座位或借出手机前" }) : ""}
        ${settingsRow({ action: "open-privacy", icon: "shield-check", title: "隐私与保密说明", sub: "本地存储 · 应用锁 · 无网络请求" })}
      </div>

      <div class="settings-group">
        <div class="settings-label">数据</div>
        ${settingsRow({ action: "navigate", route: "import", icon: "upload", title: "导入账单", sub: "微信 / 支付宝 / 银行卡" })}
        ${settingsRow({ action: "export-csv", icon: "download", title: "导出账目 CSV", sub: "可在 Excel / WPS 中打开" })}
        ${settingsRow({ action: "open-data-audit", icon: "shield-check", title: "数据体检", sub: "检查欠款对账、孤儿记录和异常金额" })}
        ${settingsRow({ action: "backup-json", icon: "save", title: "备份全部数据", sub: "换手机前建议备份；图片不包含在 JSON 中" })}
        ${settingsRow({ action: "restore-json", icon: "refresh", title: "恢复备份", sub: "选择之前下载的 JSON 文件" })}
        ${settingsRow({ action: "clear-data", icon: "trash", title: "清空全部数据", sub: "操作不可撤销，请先备份", danger: true })}
      </div>

      <div class="settings-group">
        <div class="settings-label">关于</div>
        ${settingsRow({ action: "open-import-help", icon: "info", title: "账单导出教程", sub: "微信、支付宝、银行卡" })}
        ${settingsRow({ action: "install-app", icon: "external-link", title: "安装到手机桌面", sub: "像 App 一样全屏使用" })}
        ${settingsRow({ action: "open-about", icon: "shield", title: "隐私与版本", sub: "本地存储 · 无服务器 · v1.0" })}
      </div>

      <p class="footer-note">轻账 v1.0 · 给大学生的第一本明白账<br><b>${state.transactions.length} 笔记录 · ${state.imports.length} 次导入</b></p>`;
  }

  function settingsRow(o) {
    return `<button class="settings-row" data-action="${o.action}" ${o.route ? `data-route="${o.route}"` : ""}>
      <span class="settings-icon" ${o.danger ? 'style="background:#fff0ec;color:#e45f4a"' : ""}>${icon(o.icon)}</span>
      <div class="settings-main"><b ${o.danger ? 'style="color:#c04f3d"' : ""}>${o.title}</b><span>${o.sub}</span></div>
      ${o.val ? `<span class="settings-val">${o.val}</span>` : ""}
      ${o.toggle == null ? `<span class="chev">${icon("chevron-right")}</span>` : ""}
    </button>`;
  }

  /* ---------------- 弹层基础 ---------------- */
  function openSheet(opts) {
    const root = $("#overlay-root");
    ui.sheetOpen = true;
    document.body.style.overflow = "hidden";
    root.innerHTML = `<div class="sheet-backdrop" data-action="close-sheet"></div>
      <section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(opts.title || "")}">
        <div class="sheet-grab"></div>
        <div class="sheet-head">
          <div class="grow"><h3>${opts.title || ""}${opts.sub ? `<div class="sub">${opts.sub}</div>` : ""}</h3></div>
          <button class="sheet-close" data-action="close-sheet" aria-label="关闭">${icon("x")}</button>
        </div>
        <div class="sheet-body">${opts.body || ""}</div>
        ${opts.foot ? `<div class="sheet-foot">${opts.foot}</div>` : ""}
      </section>`;
    if (opts.onMount) setTimeout(() => opts.onMount(), 20);
  }
  function closeSheet() {
    $("#overlay-root").innerHTML = "";
    ui.sheetOpen = false;
    document.body.style.overflow = state.hasOnboarded ? "" : "hidden";
  }

  async function hashPin(pin, salt) {
    const text = String(salt || "") + "::" + String(pin || "");
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
    }
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }
  function randomSalt() {
    if (window.crypto && crypto.getRandomValues) {
      const a = new Uint8Array(16); crypto.getRandomValues(a);
      return Array.from(a).map(b => b.toString(16).padStart(2, "0")).join("");
    }
    return String(Date.now()) + Math.random().toString(36).slice(2);
  }
  function renderLock() {
    ui.sheetOpen = false;
    $("#overlay-root").innerHTML = "";
    $("#screen").style.display = "";
    $("#tabbar").style.display = "none";
    document.body.style.overflow = "hidden";
    $("#screen").innerHTML = `<div class="lock-screen">
      <div class="lock-brand">${brand(38)}<b>轻账</b></div>
      <div class="lock-art">${icon("lock")}</div>
      <p class="lock-eyebrow">PRIVATE LEDGER</p>
      <h1>账本已锁定</h1>
      <p class="lock-sub">输入本机密码后才能查看账目、课表和习惯统计。</p>
      <div class="lock-field"><input id="lock-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="本机密码" aria-label="本机密码"></div>
      <button class="btn btn-primary btn-block" data-action="unlock">解锁</button>
      <p class="lock-error" id="lock-error"></p>
      <div class="lock-note">${icon("shield-check")} 密码只用于本机解锁，不会发送到任何服务器。</div>
    </div>`;
    setTimeout(() => { const el = $("#lock-pin"); if (el) el.focus(); }, 50);
  }
  async function tryUnlock() {
    const pin = $("#lock-pin") ? $("#lock-pin").value : "";
    const p = state.profile.privacy || {};
    const hash = await hashPin(pin, p.salt);
    if (hash === p.pinHash) {
      ui.unlocked = true;
      render();
      toast("已解锁");
    } else {
      const err = $("#lock-error");
      if (err) err.textContent = "密码不对，再试一次";
      const el = $("#lock-pin"); if (el) { el.value = ""; el.focus(); }
    }
  }
  function openLockSetup() {
    openSheet({
      title: "设置应用锁",
      sub: "每次打开或刷新时需要输入",
      body: `<div class="form">
        <div class="field"><label>本机密码 <span class="hint">4–8 位数字</span></label><input class="input" id="lock-new" type="password" inputmode="numeric" maxlength="8" placeholder="输入密码"></div>
        <div class="field"><label>再输一次</label><input class="input" id="lock-confirm" type="password" inputmode="numeric" maxlength="8" placeholder="确认密码"></div>
        <div class="import-notice">${icon("shield-check")}<span>应用锁只保护界面显示；本机账目仍保存在浏览器里。忘记密码无法找回，请记牢。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-lock">开启应用锁</button>`
    });
  }
  function openRemoveLock() {
    openSheet({
      title: "关闭应用锁",
      sub: "需要验证当前密码",
      body: `<div class="form"><div class="field"><label>当前密码</label><input class="input" id="lock-current" type="password" inputmode="numeric" maxlength="8" placeholder="输入当前密码"></div></div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-danger" data-action="remove-lock">关闭</button>`
    });
  }
  function openPrivacyCenter() {
    const hide = !!(state.profile.privacy && state.profile.privacy.hideAmounts);
    const hasLock = !!(state.profile.privacy && state.profile.privacy.pinHash);
    openSheet({
      title: "隐私与保密",
      sub: "本机优先，没有账号与云端",
      body: `<div class="form">
        <div class="settings-group" style="margin-top:0">
          <div class="settings-row">
            <span class="settings-icon">${icon("eye")}</span>
            <div class="settings-main"><b>隐私模式</b><span>首页 / 账目 / 报告里的金额模糊显示</span></div>
            <button class="toggle ${hide ? "on" : ""}" data-action="toggle-privacy" aria-label="隐私模式"></button>
          </div>
          <div class="settings-row">
            <span class="settings-icon">${icon("lock")}</span>
            <div class="settings-main"><b>应用锁</b><span>${hasLock ? "已开启 · 每次打开都需要密码" : "未开启"}</span></div>
            <button class="btn btn-sm ${hasLock ? "btn-paper" : "btn-primary"}" data-action="${hasLock ? "open-remove-lock" : "open-lock-setup"}">${hasLock ? "关闭" : "设置"}</button>
          </div>
          <div class="settings-row">
            <span class="settings-icon">${icon("wifi-off")}</span>
            <div class="settings-main"><b>离线运行</b><span>不请求网络；账单、课表、习惯都在本机</span></div>
            <span class="tag">本地</span>
          </div>
        </div>
        <div class="import-notice">${icon("shield-check")}<span>当前版本没有云同步，也没有分析埋点。应用锁只保护界面显示，数据仍由浏览器本地保存；共用设备时请配合系统锁屏。</span></div>
        <div class="import-notice" style="background:#eef7d3;color:#52661a">${icon("info")}<span>课表和日程只解析你主动选择的文件，不读取系统日历，不上传课程、老师和教室信息。</span></div>
      </div>`,
      foot: `<button class="btn btn-primary btn-block" data-action="close-sheet">知道了</button>`
    });
  }

  function openBudgetSheet() {
    const p = state.profile;
    openSheet({
      title: "预算与目标",
      sub: "可随时调整，历史账目不受影响",
      body: `<div class="form">
        <div class="field"><label>每月生活费 <span class="hint">最低 ¥0.00</span></label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="set-budget" inputmode="decimal" min="0" step="0.01" value="${Math.max(0, Number(p.monthlyBudget) || 0).toFixed(2)}"></div></div>
        <div class="field"><label>月周期开始日 <span class="hint">按发生活费的日子算</span></label>
          <select class="select" id="set-start">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${Number(p.monthStartDay) === i + 1 ? "selected" : ""}>每月 ${i + 1} 日</option>`).join("")}</select>
        </div>
        <div class="field"><label>本月存钱目标</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="set-save" inputmode="decimal" value="${p.savingsGoal || 0}"></div></div>
        <div class="panel" style="background:#eef7d3;border-color:#dbe8ae">
          <div class="row gap-10"><span class="settings-icon" style="background:rgba(255,255,255,.7)">${icon("info")}</span><div><b style="font-size:11.5px">按餐标估算 ¥${D.suggestedBudget(p)}</b><p class="tiny" style="color:#64732e;margin-top:2px">按当前餐标、硬性支出和城市弹性预算估算。</p></div></div>
        </div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-budget">保存</button>`
    });
  }

  function openMealsSheet() {
    const m = state.profile.meals;
    openSheet({
      title: "每日餐标",
      sub: "智能补记会以此为基准，上下浮动 10%–20%",
      body: `<div class="form">
        <div class="meal-grid">
          <div class="meal-box"><label>${icon("sun")} 早餐</label><div class="meal-input"><span>¥</span><input id="meal-b" inputmode="decimal" value="${m.breakfast}"></div></div>
          <div class="meal-box"><label>${icon("bowl")} 午餐</label><div class="meal-input"><span>¥</span><input id="meal-l" inputmode="decimal" value="${m.lunch}"></div></div>
          <div class="meal-box"><label>${icon("moon")} 晚餐</label><div class="meal-input"><span>¥</span><input id="meal-d" inputmode="decimal" value="${m.dinner}"></div></div>
        </div>
        <div class="panel"><div class="row between"><span class="small muted">一天餐费</span><b class="num" style="font-size:20px">¥${D.fmtMoney(Number(m.breakfast) + Number(m.lunch) + Number(m.dinner))}</b></div></div>
        <div class="panel" style="background:var(--paper-soft)"><div class="row gap-10"><span class="settings-icon">${icon("wand")}</span><div><b style="font-size:11.5px">一个真实例子</b><p class="tiny muted" style="margin-top:2px">午餐餐标 ¥15 时，草稿会在 ¥13.5–¥17.5 之间取值，而不是固定写 ¥15。</p></div></div></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-meals">保存</button>`
    });
  }

  function openHabitBudgetSheet() {
    openSheet({
      title: "社交 / 娱乐预算",
      sub: "用于周末和聚餐提醒，不限制你花钱",
      body: `<div class="form">
        <div class="field"><label>社交预算 / 月</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="set-social-budget" inputmode="decimal" value="${state.profile.socialBudget || 200}"></div></div>
        <div class="field"><label>娱乐预算 / 月</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="set-fun-budget" inputmode="decimal" value="${state.profile.funBudget || 300}"></div></div>
        <div class="import-notice">${icon("info")}<span>这些预算只用于给建议，不会自动扣款；真正扣减仍以你的账目为准。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-habit-budget">保存</button>`
    });
  }

  function openFixedSheet() {
    const list = (state.profile.fixedExpenses || []).slice();
    openSheet({
      title: "硬性支出",
      sub: "房租、水电、话费、会员等每月固定开销",
      body: `<div class="form">
        <div class="fixed-list" id="fixed-edit-list">
          ${list.length ? list.map(f => `<div class="fixed-item" data-edit-fixed-id="${f.id}">
            <span class="cat-icon sm" style="--tint:${catOf(f.cat).tint};--tone:${catOf(f.cat).color}">${icon(catOf(f.cat).icon)}</span>
            <div class="fi-main"><input class="input" data-ef-name value="${esc(f.name)}" style="height:24px;padding:0;border:0;background:transparent;font-size:11.5px;font-weight:650"><span style="display:block;margin-top:1px">每月 <input data-ef-day inputmode="numeric" value="${f.day || 10}" style="width:24px;border:0;background:transparent;font-family:var(--num);font-size:9px;color:var(--muted)"> 号</span></div>
            <div class="fi-input"><span>¥</span><input data-ef-amount inputmode="decimal" value="${f.amount}"></div>
            <button class="ic-btn sm plain" data-action="remove-fixed" data-id="${f.id}" aria-label="删除">${icon("x")}</button>
          </div>`).join("") : `<p class="small muted" style="text-align:center;padding:15px">还没有硬性支出</p>`}
        </div>
        <button class="fixed-add" data-action="add-fixed">${icon("plus")} 添加一项</button>
        <p class="tiny muted" style="text-align:center">每月会为今天之后的硬性支出预留额度，让「日均可用」更真实。</p>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-fixed">保存</button>`
    });
  }

  function collectFixedEditor() {
    const list = [];
    $$("[data-edit-fixed-id]").forEach(row => {
      const name = $("[data-ef-name]", row).value.trim();
      const amount = D.parseAmountInput($("[data-ef-amount]", row).value);
      const day = Number($("[data-ef-day]", row).value) || 10;
      if (name && isFinite(amount) && amount > 0) list.push({ id: row.dataset.editFixedId, name, amount: D.roundMoney(amount), day: Math.max(1, Math.min(28, day)), cat: "other" });
    });
    return list;
  }

  function openReminderSheet() {
    const p = state.profile;
    const supported = "Notification" in window;
    const permission = supported ? Notification.permission : "unsupported";
    openSheet({
      title: "每日记账提醒",
      sub: "到点提醒，已经记过账就不打扰",
      body: `<div class="form">
        <div class="reminder-card">
          <div class="rc-top"><span class="rc-ico">${icon("bell")}</span><b>开启每日提醒</b><button class="toggle ${p.reminderEnabled ? "on" : ""}" data-action="toggle-reminder" aria-label="每日提醒"></button></div>
          <p>${p.reminderEnabled ? "每天 " + esc(p.reminderTime) + " 检查一次，当天没有支出时提醒。" : "关闭后不会收到提醒。"}</p>
          <div class="rc-actions"><input class="input" id="reminder-time" type="time" value="${p.reminderTime}" style="width:120px;height:36px;font-family:var(--num);font-size:12px"></div>
        </div>
        <div class="settings-group" style="margin-top:0">
          <div class="settings-row">
            <span class="settings-icon">${icon("shield-check")}</span>
            <div class="settings-main"><b>系统通知权限</b><span>${supported ? (permission === "granted" ? "已授权，可收到系统通知" : permission === "denied" ? "已被浏览器拒绝，可在设置中恢复" : "未授权，仅在应用内提醒") : "当前浏览器不支持系统通知"}</span></div>
            <button class="btn btn-sm ${permission === "granted" ? "btn-paper" : "btn-primary"}" data-action="enable-notifications">${permission === "granted" ? "已开启" : "授权"}</button>
          </div>
          <div class="settings-row">
            <span class="settings-icon">${icon("calendar")}</span>
            <div class="settings-main"><b>写入系统日历</b><span>最可靠：每天重复 + 提前 5 分钟提醒</span></div>
            <button class="btn btn-sm btn-paper" data-action="download-ics">添加</button>
          </div>
        </div>
        <p class="tiny muted" style="text-align:center">Android 浏览器在应用完全关闭后无法保证后台定时通知。写入系统日历可以绕开这个限制。</p>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-reminder">保存时间</button>`
    });
  }

  function openProfileSheet() {
    const p = state.profile;
    openSheet({
      title: "个人资料",
      sub: "只保存在本机",
      body: `<div class="form">
        <div class="field"><label>称呼</label><input class="input" id="pf-name" maxlength="10" value="${esc(p.name)}"></div>
        <div class="field"><label>学校所在城市</label><div class="city-grid">${Object.values(D.CITY_TIERS).map(t => `<button class="city-option ${p.cityTier === t.key ? "active" : ""}" data-action="pf-city" data-city="${t.key}"><b>${t.label}</b><span>${t.hint}</span></button>`).join("")}</div></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="save-profile">保存</button>`
    });
  }

  function openAboutSheet() {
    openSheet({
      title: "关于轻账",
      sub: "v1.0 · 本地优先",
      body: `<div style="text-align:center;padding:4px 0 16px">${brand(64)}<h3 style="font-size:18px;margin-top:10px">轻账</h3><p class="small muted">把生活费，花得明白。</p></div>
        <div class="panel" style="display:flex;flex-direction:column;gap:12px">
          <div class="row gap-10"><span class="settings-icon">${icon("lock")}</span><div><b style="font-size:11.5px">没有服务器</b><p class="tiny muted">账目、预算和导入文件只存在这台设备的浏览器里，不会上传。</p></div></div>
          <div class="row gap-10"><span class="settings-icon">${icon("shield-check")}</span><div><b style="font-size:11.5px">不读取账号</b><p class="tiny muted">只解析你主动选择的官方账单文件，不索取微信 / 支付宝 / 银行密码。</p></div></div>
          <div class="row gap-10"><span class="settings-icon">${icon("info")}</span><div><b style="font-size:11.5px">识别边界</b><p class="tiny muted">不同银行导出格式差异很大，若导入失败，请另存为 CSV 或反馈样例。</p></div></div>
        </div>
        <p class="footer-note">建议每周在「我的」里备份一次 JSON。<br>清除浏览器数据会同时清除账本。</p>
        <div style="text-align:center;margin-top:6px"><button class="btn btn-paper btn-sm" data-action="close-sheet">知道了</button></div>`
    });
  }

  function openImportHelp() {
    openSheet({
      title: "账单导出教程",
      sub: "官方导出 · 不需要授权账号",
      body: `<div class="form">
        <div class="panel"><div class="row gap-10" style="margin-bottom:7px"><span class="p-logo wechat" style="width:26px;height:26px;border-radius:9px;font-size:11px">微</span><b>微信支付</b></div><p class="small muted" style="line-height:1.7">我 → 服务 → 钱包 → 账单 → 右上角「常见问题」→ 下载账单 → 用于个人对账 → 选择时间 → 邮箱收到加密压缩包 → 解压后导入 CSV。</p></div>
        <div class="panel"><div class="row gap-10" style="margin-bottom:7px"><span class="p-logo alipay" style="width:26px;height:26px;border-radius:9px;font-size:11px">支</span><b>支付宝</b></div><p class="small muted" style="line-height:1.7">我的 → 账单 → 右上角「…」→ 开具交易流水证明 → 用于个人对账 → 选择时间 → 邮箱下载 CSV。若为 GBK 编码，轻账会自动识别。</p></div>
        <div class="panel"><div class="row gap-10" style="margin-bottom:7px"><span class="p-logo bank" style="width:26px;height:26px;border-radius:9px;font-size:11px">卡</span><b>银行卡</b></div><p class="small muted" style="line-height:1.7">手机银行 → 交易明细 / 账单 → 导出。支持「收入 / 支出」两列，或「金额 + 借贷标志」。如果格式特殊，另存为 CSV 后重试。</p></div>
        <div class="import-notice">${icon("alert")}<span>微信 / 支付宝官方账单可能带密码压缩。请先在电脑或手机上解压，轻账不处理加密压缩包。</span></div>
        <div class="import-notice" style="background:#eef7d3;color:#52661a">${icon("shield-check")}<span>全程本地解析，不上传文件。若使用公共电脑，导入后记得删除原文件。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="download-sample" data-kind="wechat">下载示例</button><button class="btn btn-primary" data-action="close-sheet">知道了</button>`
    });
  }

  /* ---------------- 记一笔 ---------------- */
  async function addImagesToDraft(files) {
    if (!ui.add) return;
    toast("正在压缩并保存凭证…");
    const ids = new Set(ui.add.imageIds || []);
    for (const file of files) {
      try {
        const asset = await QZ.media.putFile(file);
        ids.add(asset.id);
      } catch (e) {
        toast(e.message || "图片保存失败", "error");
      }
    }
    ui.add.imageIds = Array.from(ids);
    renderAddSheet();
    toast(`已添加 ${ui.add.imageIds.length} 张凭证`);
  }

  async function addImagesToTx(txId, files) {
    const t = txById(txId);
    if (!t) return;
    toast("正在压缩并保存凭证…");
    const ids = new Set(t.imageIds || []);
    for (const file of files) {
      try {
        const asset = await QZ.media.putFile(file);
        ids.add(asset.id);
      } catch (e) {
        toast(e.message || "图片保存失败", "error");
      }
    }
    t.imageIds = Array.from(ids);
    D.save(state);
    openTxSheet(txId);
  }

  async function openImageViewer(assetId, txId) {
    const url = await QZ.media.getURL(assetId, false);
    if (!url) { toast("这张凭证已经不存在了", "error"); return; }
    const t = txId ? txById(txId) : null;
    openSheet({
      title: "消费凭证",
      sub: t ? `${t.merchant} · ¥${D.fmtMoney(t.amount)}` : "本地图片",
      body: `<div class="image-viewer"><img src="${url}" alt="消费凭证"></div>
        <div class="import-notice">${icon("shield-check")}<span>图片只在本机保存，不上传；已去除原始位置信息。</span></div>`,
      foot: txId ? `<button class="btn btn-danger" data-action="remove-tx-image" data-id="${esc(assetId)}" data-tx="${esc(txId)}">从这笔移除</button><button class="btn btn-paper" data-action="close-sheet">关闭</button>` : `<button class="btn btn-paper btn-block" data-action="close-sheet">关闭</button>`
    });
  }

  function openAddSheet(preset) {
    const now = new Date();
    let dateValue = localInputValue(now);
    if (preset && preset.date) {
      const parts = String(preset.date).split("-");
      if (parts.length === 3) dateValue = preset.date + "T" + D.pad2(now.getHours()) + ":" + D.pad2(now.getMinutes());
    }
    const active = (state.debts || []).filter(d => Number(d.balance) > 0);
    ui.add = {
      type: (preset && preset.type) || "expense",
      category: (preset && preset.category) || "food",
      amount: "",
      merchant: "",
      date: dateValue,
      note: "",
      scene: "",
      imageIds: [],
      source: "manual",
      debtMode: active.length ? "repay" : "borrow",
      debtId: active[0] ? active[0].id : "",
      debtCreditor: "",
      debtApr: "",
      debtMin: "",
      debtDate: D.dateKey(D.addDays(new Date(), 30))
    };
    renderAddSheet();
  }

  function captureAdd() {
    if (!ui.add) return;
    const a = $("#add-amount"); if (a) ui.add.amount = a.value;
    const m = $("#add-merchant"); if (m) ui.add.merchant = m.value;
    const d = $("#add-date"); if (d) ui.add.date = d.value;
    const n = $("#add-note"); if (n) ui.add.note = n.value;
    const s = $("#add-source"); if (s) ui.add.source = s.value;
    const sc = $("#add-scene"); if (sc) ui.add.scene = sc.value;
    const dc = $("#add-debt-creditor"); if (dc) ui.add.debtCreditor = dc.value;
    const da = $("#add-debt-apr"); if (da) ui.add.debtApr = da.value;
    const dm = $("#add-debt-min"); if (dm) ui.add.debtMin = dm.value;
    const dd = $("#add-debt-date"); if (dd) ui.add.debtDate = dd.value;
    const di = $("#add-debt-id"); if (di) ui.add.debtId = di.value;
  }

  function renderAddSheet() {
    const a = ui.add;
    const isDebt = a.type === "debt";
    const cats = a.type === "income" ? D.INCOME_CATS : D.EXPENSE_CATS;
    if (a.type === "transfer" && !cats.includes(a.category)) a.category = "transfer";
    const catHTML = isDebt ? "" : a.type === "transfer" ? `<div class="import-notice" style="margin-top:2px">${icon("transfer")}<span>转账默认不计入收支，保存后会进入「待确认」，可以再标记为支出或收入。</span></div>` :
      `<div class="category-grid">${cats.map(k => { const c = catOf(k); return `<button class="category-option ${a.category === k ? "active" : ""}" data-action="add-cat" data-cat="${k}"><span class="cat-icon" style="--tint:${c.tint};--tone:${c.color}">${icon(c.icon)}</span><span>${c.label}</span></button>`; }).join("")}</div>`;
    const imageHTML = `<div class="field"><label>凭证 <span class="hint">可多张 · 同一张图只存一份</span></label>
      <div id="add-image-strip" class="image-strip">${(a.imageIds || []).map(id => `<div class="image-thumb"><img data-asset-id="${esc(id)}" alt="凭证"><button class="rm" data-action="remove-add-image" data-id="${esc(id)}" aria-label="移除图片">${icon("x")}</button></div>`).join("")}</div>
      <div class="image-add-row"><button class="btn btn-paper" data-action="pick-add-image">${icon("upload")} 相册 / 文件</button><button class="btn btn-paper" data-action="pick-add-camera">${icon("external-link")} 拍照</button></div>
      <input id="add-images" type="file" accept="image/*" multiple hidden>
      <input id="add-camera" type="file" accept="image/*" capture="environment" hidden>
    </div>`;
    const activeDebts = (state.debts || []).filter(d => Number(d.balance) > 0);
    const selectedDebt = activeDebts.find(d => d.id === a.debtId) || activeDebts[0];
    if (selectedDebt && !a.debtId) a.debtId = selectedDebt.id;
    const debtFieldsHTML = isDebt ? `<div class="debt-add-box">
      <div class="segmented debt-mode-switch">
        <button class="${a.debtMode === "borrow" ? "active" : ""}" data-action="add-debt-mode" data-mode="borrow">借款</button>
        <button class="${a.debtMode === "repay" ? "active" : ""}" data-action="add-debt-mode" data-mode="repay" ${activeDebts.length ? "" : "disabled"}>还款</button>
      </div>
      ${a.debtMode === "borrow" ? `
        <div class="field"><label>债权人</label><input class="input" id="add-debt-creditor" maxlength="30" placeholder="例如：平台借款、信用卡、朋友" value="${esc(a.debtCreditor || "")}"></div>
        <div class="input-row">
          <div class="field"><label>年利率 <span class="hint">可选</span></label><div class="input-affix"><input class="input has-suffix" id="add-debt-apr" inputmode="decimal" placeholder="0" value="${esc(a.debtApr || "")}"><span class="suffix">%</span></div></div>
          <div class="field"><label>每月最低还款</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="add-debt-min" inputmode="decimal" placeholder="0" value="${esc(a.debtMin || "")}"></div></div>
        </div>
        <div class="field"><label>还款日 <span class="hint">年 / 月 / 日</span></label><input class="input" id="add-debt-date" type="date" value="${esc(a.debtDate || D.dateKey(D.addDays(new Date(), 30)))}"></div>
        <div class="import-notice debt-warn">${icon("alert")}<span>借款只增加负债：<b>不计收入，不增加本月可用</b>。它会让欠款计划和最低还款同步增加。</span></div>
      ` : activeDebts.length ? `
        <div class="field"><label>还哪笔欠款</label><select class="select" id="add-debt-id">${activeDebts.map(d => `<option value="${d.id}" ${selectedDebt && d.id === selectedDebt.id ? "selected" : ""}>${esc(d.creditor)} · 余额 ¥${D.fmtMoney(d.balance)}</option>`).join("")}</select></div>
        <div class="import-notice">${icon("credit-card")}<span>还款会减少欠款余额，并从本月可用扣除；<b>不计入餐饮 / 购物等消费</b>。</span></div>
      ` : `<div class="import-notice debt-warn">${icon("alert")}<span>还没有欠款，先切换到「借款」补录一笔，或去债务页添加。</span></div>`}
    </div>` : "";
    const quickValues = isDebt ? [100, 200, 500, 1000] : [5, 10, 15, 20, 30, 50];
    const merchantHTML = isDebt ? "" : `<div class="field" style="margin-top:2px"><label>商户 / 备注</label><input class="input" id="add-merchant" placeholder="${a.type === "transfer" ? "转给谁 / 谁转给你" : "例如：一食堂、地铁、淘宝"}" value="${esc(a.merchant)}"></div>`;
    const sceneHTML = a.type === "expense" ? `<div class="field"><label>场景 <span class="hint">用于习惯统计</span></label><select class="select" id="add-scene"><option value="">日常</option><option value="social" ${a.scene === "social" ? "selected" : ""}>聚餐 / 社交</option><option value="alone" ${a.scene === "alone" ? "selected" : ""}>独食</option><option value="study" ${a.scene === "study" ? "selected" : ""}>学习</option><option value="commute" ${a.scene === "commute" ? "selected" : ""}>通勤</option></select></div>` : "";
    const saveAction = isDebt ? "save-debt-add" : "save-add";
    openSheet({
      title: "记一笔",
      sub: "手动记录 · 也可以稍后导入账单",
      body: `<div class="form">
        <div class="segmented add-types" style="margin:0 0 2px">
          <button class="${a.type === "expense" ? "active" : ""}" data-action="add-type" data-type="expense">支出</button>
          <button class="${a.type === "income" ? "active" : ""}" data-action="add-type" data-type="income">收入</button>
          <button class="${a.type === "transfer" ? "active" : ""}" data-action="add-type" data-type="transfer">转账</button>
          <button class="debt-tab ${a.type === "debt" ? "active" : ""}" data-action="add-type" data-type="debt">借款/还款</button>
        </div>
        <div class="money-input-wrap"><span class="cny">¥</span><input id="add-amount" inputmode="decimal" placeholder="0.00" value="${esc(a.amount)}" autocomplete="off"></div>
        <div class="quick-amounts">${quickValues.map(v => `<button data-action="add-quick" data-amount="${v}">¥${v}</button>`).join("")}</div>
        ${debtFieldsHTML}
        ${catHTML}
        ${a.type === "income" ? `<div class="import-notice" style="margin-top:1px">${icon("info")}<span>「生活费」默认不计入可用额度，因为预算里已包含；兼职、奖学金等额外收入会计入。</span></div>` : ""}
        ${imageHTML}
        ${merchantHTML}
        ${sceneHTML}
        <div class="input-row">
          <div class="field"><label>时间</label><input class="input" id="add-date" type="datetime-local" value="${a.date}" style="font-size:12px"></div>
          <div class="field"><label>来源</label><select class="select" id="add-source" style="font-size:12px">${Object.values(D.SOURCES).filter(s => s.key !== "auto").map(s => `<option value="${s.key}" ${a.source === s.key ? "selected" : ""}>${s.label}</option>`).join("")}</select></div>
        </div>
        <div class="field"><label>补充说明 <span class="hint">选填</span></label><input class="input" id="add-note" placeholder="写点什么，之后更好找" value="${esc(a.note)}"></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn ${isDebt ? "debt-submit" : "btn-primary"}" data-action="${saveAction}">${icon("check")} ${isDebt ? (a.debtMode === "borrow" ? "记下借款" : "记下还款") : "保存这笔"}</button>`,
      onMount: () => { QZ.media.hydrate($("#add-image-strip")).catch(() => {}); }
    });
  }

  function saveAdd() {
    captureAdd();
    const a = ui.add;
    const amount = D.parseAmountInput(a.amount);
    if (!isFinite(amount) || amount <= 0) { toast("先填一个大于 0 的金额", "error"); return; }
    const date = a.date ? new Date(a.date) : new Date();
    if (isNaN(date.getTime())) { toast("时间格式不对", "error"); return; }
    const t = D.enrich({
      id: D.uid("tx"),
      type: a.type,
      amount,
      date: localInputValue(date),
      merchant: a.merchant.trim() || (a.type === "transfer" ? "转账" : (catOf(a.category).label + "支出")),
      description: a.note.trim(),
      category: a.type === "transfer" ? "transfer" : a.category,
      source: a.source || "manual",
      status: "confirmed",
      confidence: 1,
      includeInBudget: a.type === "income" ? a.category !== "allowance" : false,
      scene: a.type === "expense" ? (a.scene || "") : "",
      imageIds: (a.imageIds || []).slice(),
      note: a.note.trim(),
      createdAt: new Date().toISOString()
    }, state.profile);
    if (a.type === "transfer") t.status = "pending";
    else t.status = "confirmed";
    state.transactions.push(t);
    D.save(state);
    closeSheet();
    toast("已记下 ¥" + D.fmtMoney(amount));
    const back = ["home", "ledger", "calendar"].includes(ui.route) ? ui.route : "home";
    go(back);
  }

  function guardRepayment(amount, proceed) {
    const available = D.roundMoney(D.computeStats(state).available);
    if (amount <= available) { proceed(); return; }
    ui.repayProceed = proceed;
    const after = D.roundMoney(available - amount);
    openSheet({
      title: "可用金额不足",
      sub: "还款前先确认这笔钱从哪里来",
      body: `<div class="repay-warning">
        <div class="rw-big">¥${D.fmtMoney(amount)}</div>
        <p>本月可用只剩 <b>¥${D.fmtMoney(available)}</b>，这笔还款后可用会变成 <b class="bad">¥${D.fmtMoney(after)}</b>。</p>
        <div class="rw-note">${icon("alert")}<span>如果这笔钱来自存款或现金，可以继续；如果还没有着落，请先补记真实收入，或把还款金额改小。不要为了继续还款而虚构收入。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-paper" data-action="repay-add-income">添加收入</button><button class="btn btn-danger" data-action="repay-anyway">仍然还款</button>`
    });
  }

  function saveDebtAdd() {
    captureAdd();
    const a = ui.add;
    const amount = D.parseAmountInput(a.amount);
    if (!isFinite(amount) || amount <= 0) { toast("先填一个大于 0 的金额", "error"); return; }
    const date = a.date ? new Date(a.date) : new Date();
    if (isNaN(date.getTime())) { toast("时间格式不对", "error"); return; }
    const imageIds = (a.imageIds || []).slice();
    const note = (a.note || "").trim();
    const source = a.source || "manual";
    if (a.debtMode === "borrow") {
      const creditor = (a.debtCreditor || "").trim();
      if (!creditor) { toast("填一下债权人", "error"); return; }
      const apr = D.parseAmountInput(a.debtApr);
      const minPayment = D.parseAmountInput(a.debtMin);
      const dueObj = D.parseDate(a.debtDate || "");
      const dueDate = isNaN(dueObj.getTime()) ? D.dateKey(D.addDays(new Date(), 30)) : D.dateKey(dueObj);
      const debt = {
        id: D.uid("debt"), creditor,
        principal: D.roundMoney(amount), balance: D.roundMoney(amount),
        apr: isFinite(apr) ? Math.max(0, apr) : 0,
        minPayment: isFinite(minPayment) ? Math.max(0, minPayment) : 0,
        dueDay: Math.max(1, Math.min(31, D.parseDate(dueDate).getDate() || 1)),
        dueDate,
        paid: 0, reconcileAdjustment: 0, note, createdAt: new Date().toISOString()
      };
      state.debts.push(debt);
      state.transactions.push({
        id: D.uid("tx"), type: "borrow", amount: D.roundMoney(amount), date: localInputValue(date),
        merchant: "借款 · " + creditor, description: note || "借款", category: "borrow",
        source, status: "confirmed", includeInBudget: false, debtId: debt.id,
        imageIds, note, createdAt: new Date().toISOString()
      });
      D.save(state); closeSheet();
      toast(`已记下借款 ¥${D.fmtMoney(amount)}，不计入可用`);
      const back = ["home", "ledger", "calendar", "debt"].includes(ui.route) ? ui.route : "home";
      go(back);
      return;
    }
    const debt = (state.debts || []).find(d => d.id === a.debtId && Number(d.balance) > 0);
    if (!debt) { toast("没有可还的欠款，先切换到借款", "error"); return; }
    const real = Math.min(amount, Number(debt.balance) || amount);
    guardRepayment(real, () => {
      debt.balance = D.roundMoney(Math.max(0, Number(debt.balance || 0) - real));
      debt.paid = D.roundMoney((Number(debt.paid) || 0) + real);
      state.transactions.push({
        id: D.uid("tx"), type: "debt", amount: real, date: localInputValue(date),
        merchant: "还款 · " + debt.creditor, description: note || "还款", category: "debt",
        source, status: "confirmed", includeInBudget: false, debtId: debt.id,
        imageIds, note, createdAt: new Date().toISOString()
      });
      D.save(state); closeSheet();
      toast(`已记还款 ¥${D.fmtMoney(real)}`);
      const back = ["home", "ledger", "calendar", "debt"].includes(ui.route) ? ui.route : "home";
      go(back);
    });
  }

  /* ---------------- 账目详情 ---------------- */
  function openTxSheet(id) {
    const t = txById(id);
    if (!t) return;
    const c = catOf(t.category);
    const pending = t.status === "pending";
    const d = D.parseDate(t.date);
    const cats = t.type === "income" ? D.INCOME_CATS : D.EXPENSE_CATS;
    const categoryHTML = (t.type === "transfer" || t.type === "debt" || t.type === "borrow" || t.type === "neutral") ? "" : `<div class="category-grid" style="margin-top:2px">${cats.map(k => { const cc = catOf(k); return `<button class="category-option ${t.category === k ? "active" : ""}" data-action="set-tx-cat" data-id="${t.id}" data-cat="${k}"><span class="cat-icon" style="--tint:${cc.tint};--tone:${cc.color}">${icon(cc.icon)}</span><span>${cc.label}</span></button>`; }).join("")}</div>`;
    const transferActions = (t.type === "transfer" || t.type === "neutral") ? `<div class="detail-actions" style="flex-wrap:wrap">
      <button class="btn btn-paper" data-action="transfer-as" data-id="${t.id}" data-as="expense">算作支出</button>
      <button class="btn btn-paper" data-action="transfer-as" data-id="${t.id}" data-as="income">算作收入</button>
      <button class="btn btn-primary" data-action="transfer-as" data-id="${t.id}" data-as="neutral" style="flex-basis:100%">只是转账，不计收支</button>
    </div>` : "";
    const imageHTML = `<div class="field"><label>消费凭证 <span class="hint">同一张图可关联多笔</span></label>
      <div id="tx-image-strip" class="image-strip">${(t.imageIds || []).map(id => `<button class="image-thumb" data-action="view-image" data-id="${esc(id)}" data-tx="${t.id}" aria-label="查看凭证"><img data-asset-id="${esc(id)}" alt="凭证"><span class="rm">${icon("search")}</span></button>`).join("")}</div>
      <div class="image-add-row"><button class="btn btn-paper" data-action="pick-tx-image" data-id="${t.id}">${icon("upload")} 相册 / 文件</button><button class="btn btn-paper" data-action="pick-tx-camera" data-id="${t.id}">${icon("external-link")} 拍照</button></div>
      <input id="tx-images" type="file" accept="image/*" multiple hidden>
      <input id="tx-camera" type="file" accept="image/*" capture="environment" hidden>
    </div>`;
    openSheet({
      title: pending ? "确认这笔账" : "账目详情",
      sub: pending ? "自动列出未标识账目" : "修改后记得保存",
      body: `<div class="detail-top">
          <div class="detail-amount"><span class="cny">¥</span>${D.fmtMoney(t.amount)}</div>
          <div class="detail-type">${icon(t.type === "transfer" ? "transfer" : c.icon)} ${typeLabel(t)} · ${esc(srcOf(t).full)}${pending ? ' · <span style="color:#b27b16;font-weight:700">待确认</span>' : ""}</div>
        </div>
        ${categoryHTML}
        <div class="detail-fields" style="margin-top:12px">
          <div class="detail-field"><span class="df-label">商户</span><input id="tx-merchant" value="${esc(t.merchant)}"></div>
          <div class="detail-field"><span class="df-label">时间</span><input id="tx-date" type="datetime-local" value="${localInputValue(d)}" style="font-size:11px"></div>
          <div class="detail-field"><span class="df-label">说明</span><input id="tx-note" value="${esc(t.note || t.description || "")}" placeholder="选填"></div>
          <div class="detail-field"><span class="df-label">分类</span><span class="df-val">${c.label}${t.confidence != null ? ` <span class="confidence">置信度 ${Math.round(t.confidence * 100)}%</span>` : ""}</span></div>
          ${t.type === "expense" ? `<div class="detail-field"><span class="df-label">场景</span><select id="tx-scene" style="text-align:right"><option value="">日常</option><option value="social" ${t.scene === "social" ? "selected" : ""}>聚餐 / 社交</option><option value="alone" ${t.scene === "alone" ? "selected" : ""}>独食</option><option value="study" ${t.scene === "study" ? "selected" : ""}>学习</option><option value="commute" ${t.scene === "commute" ? "selected" : ""}>通勤</option></select></div>` : ""}
          <div class="detail-field"><span class="df-label">来源</span><span class="df-val soft">${esc(srcOf(t).full)}${t.rawStatus ? " · " + esc(t.rawStatus) : ""}</span></div>
          ${t.type === "income" ? `<div class="detail-field"><span class="df-label">计入可用</span><button class="toggle ${t.includeInBudget ? "on" : ""}" data-action="toggle-income-count" data-id="${t.id}" style="margin-left:auto"></button></div>` : ""}
        </div>
        <div style="margin-top:12px">${imageHTML}</div>
        ${t.type === "debt" ? `<div class="import-notice" style="margin-top:10px">${icon("credit-card")}<span>这是还款记录：从本月可用中扣除，不计入餐饮/购物等消费统计。删除它会恢复欠款余额。</span></div>` : ""}
        ${t.type === "borrow" ? `<div class="import-notice" style="margin-top:10px">${icon("wallet")}<span>这是借款记录：只增加负债，不计入收入、不增加本月可用。删除它会同时删除对应欠款。</span></div>` : ""}
        ${t.type === "neutral" ? `<div class="import-notice" style="margin-top:10px">${icon("minus")}<span>这是不计收支的中性记录：仍保留在账目里，但不进入收入、支出、预算和消费统计。需要时可以在下面改成支出或收入。</span></div>` : ""}
        ${t.reviewReason && pending ? `<div class="import-notice" style="margin-top:10px">${icon("sparkles")}<span>${esc(t.reviewReason)}。确认后会计入统计。</span></div>` : ""}
        ${transferActions}
        <div class="detail-actions" style="margin-top:13px">
          ${pending ? `<button class="btn btn-primary" data-action="confirm-tx" data-id="${t.id}">${icon("check")} 确认无误</button>` : `<button class="btn btn-paper" data-action="pending-tx" data-id="${t.id}">标记待确认</button>`}
          <button class="btn btn-paper" data-action="save-tx-edit" data-id="${t.id}">保存修改</button>
        </div>
        <div style="text-align:center;margin-top:14px;display:flex;justify-content:center;gap:18px">
          <button class="tiny" style="color:var(--muted)" data-action="exclude-tx" data-id="${t.id}">不计入统计</button>
          <button class="tiny" style="color:var(--red)" data-action="delete-tx" data-id="${t.id}">删除这笔</button>
        </div>
        ${t.auto ? `<p class="detail-note">这是智能补记生成的草稿，不是真实消费记录。确认前请改成实际金额，或删除。</p>` : ""}`,
      foot: pending ? `<button class="btn btn-paper" data-action="close-sheet">稍后</button><button class="btn btn-primary" data-action="confirm-tx" data-id="${t.id}">确认并归类</button>` : `<button class="btn btn-paper" data-action="close-sheet">关闭</button><button class="btn btn-primary" data-action="save-tx-edit" data-id="${t.id}">保存修改</button>`,
      onMount: () => { QZ.media.hydrate($("#tx-image-strip")).catch(() => {}); }
    });
  }

  function saveTxEdit(id, keepOpen) {
    const t = txById(id); if (!t) return;
    const m = $("#tx-merchant"); if (m) t.merchant = m.value.trim() || t.merchant;
    const d = $("#tx-date"); if (d && d.value) t.date = d.value;
    const n = $("#tx-note"); if (n) { t.note = n.value.trim(); t.description = n.value.trim() || t.description; }
    const sc = $("#tx-scene"); if (sc) t.scene = sc.value;
    D.save(state);
    if (keepOpen) openTxSheet(id); else { closeSheet(); toast("已保存"); render(); }
  }

  /* ---------------- 待确认批处理 ---------------- */
  function openReviewSheet() {
    const list = pendingList();
    if (!list.length) {
      openSheet({ title: "待确认", body: `<div class="empty"><div class="empty-orb">${icon("check-circle")}</div><b>全部账目都已确认</b><p>导入的新账单或智能补记会出现在这里。</p></div>`, foot: `<button class="btn btn-primary" data-action="close-sheet">知道了</button>` });
      return;
    }
    openSheet({
      title: "待确认账目",
      sub: `${list.length} 笔 · 合计 ¥${D.fmtMoney(list.reduce((a, t) => a + t.amount, 0))}`,
      body: `<div class="import-notice" style="margin-top:0;margin-bottom:12px">${icon("sparkles")}<span>每一笔都给出了建议分类。拿不准的可以点「改」，不会自动替你做决定。</span></div>
        <div class="review-queue">
          ${list.map(t => {
            const c = catOf(t.category);
            return `<div class="review-q-item">
              <div class="review-q-top">
                ${catIcon(t.category)}
                <div class="review-q-main"><b>${esc(t.merchant)}</b><span>${D.dateLabel(D.parseDate(t.date))} · ${esc(srcOf(t).label)} · ${c.label}</span></div>
                <span class="review-q-amt">¥${D.fmtMoney(t.amount)}</span>
              </div>
              <div class="review-q-suggest">
                <span class="lbl">建议</span>
                <span class="suggest-pill">${icon(t.type === "transfer" ? "transfer" : c.icon)} ${t.type === "transfer" ? "转账 · 不计收支" : c.label}<span class="confidence">${Math.round((t.confidence || .6) * 100)}%</span></span>
                <div class="quick"><button class="edit" data-action="review-edit" data-id="${t.id}">改</button><button class="ok" data-action="review-confirm" data-id="${t.id}">确认</button><button class="more" data-action="review-more" data-id="${t.id}">更多</button></div>
              </div>
            </div>`;
          }).join("")}
        </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">稍后处理</button><button class="btn btn-primary" data-action="review-all">全部按建议确认</button>`
    });
  }

  function openPendingMore(id) {
    const t = txById(id);
    if (!t) return;
    const activeDebts = (state.debts || []).filter(d => Number(d.balance) > 0);
    const canNeutral = t.type !== "transfer" && t.type !== "neutral";
    openSheet({
      title: "更多处理",
      sub: `${t.merchant} · ¥${D.fmtMoney(t.amount)}`,
      body: `<div class="pending-more-list">
        ${canNeutral ? `<button class="pending-more-row" data-action="pending-convert-neutral" data-id="${t.id}">
          <span class="pending-more-ico">${icon("minus")}</span>
          <span class="pending-more-main"><b>不计收支</b><span>保留这笔账目，但不计入收入、支出和预算</span></span>
          <span class="chev">${icon("chevron-right")}</span>
        </button>` : ""}
        <button class="pending-more-row" data-action="pending-convert-repay" data-id="${t.id}" ${activeDebts.length ? "" : "disabled"}>
          <span class="pending-more-ico">${icon("credit-card")}</span>
          <span class="pending-more-main"><b>关联为一笔还款</b><span>${activeDebts.length ? "减少欠款余额；不新增第二条账目" : "还没有欠款，先记一笔借款"}</span></span>
          <span class="chev">${icon("chevron-right")}</span>
        </button>
        <button class="pending-more-row" data-action="pending-convert-borrow" data-id="${t.id}">
          <span class="pending-more-ico">${icon("wallet")}</span>
          <span class="pending-more-main"><b>记为借款</b><span>增加负债，不增加本月可用</span></span>
          <span class="chev">${icon("chevron-right")}</span>
        </button>
      </div>`,
      foot: `<button class="btn btn-paper btn-block" data-action="close-sheet">取消</button>`
    });
  }

  function reopenReviewOrClose() {
    if (pendingList().length) openReviewSheet();
    else { closeSheet(); render(); }
  }

  function convertPendingNeutral(id) {
    const t = txById(id); if (!t) return;
    t.type = "neutral"; t.category = "neutral";
    t.includeInBudget = false; t.status = "confirmed"; t.confidence = 1;
    t.needsReview = false; t.reviewReason = "";
    D.save(state);
    reopenReviewOrClose();
    toast("已设为不计收支，账目仍保留");
  }

  function openPendingRepaySheet(id) {
    const t = txById(id); if (!t) return;
    const list = (state.debts || []).filter(d => Number(d.balance) > 0);
    if (!list.length) { toast("还没有可关联的欠款", "error"); return; }
    openSheet({
      title: "关联为一笔还款",
      sub: "原地转换，不会新增第二条账目",
      body: `<div class="form">
        <div class="field"><label>还哪笔欠款</label><select class="select" id="pending-debt-id">${list.map(d => `<option value="${d.id}">${esc(d.creditor)} · 余额 ¥${D.fmtMoney(d.balance)}</option>`).join("")}</select></div>
        <div class="field"><label>还款金额</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="pending-repay-amount" inputmode="decimal" value="${Number(t.amount).toFixed(2)}"></div></div>
        <div class="import-notice">${icon("credit-card")}<span>保存后这笔账目会变成还款记录，减少欠款余额；不计入消费分类。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn debt-submit" data-action="pending-repay-confirm" data-id="${t.id}">确认关联</button>`
    });
  }

  function openPendingBorrowSheet(id) {
    const t = txById(id); if (!t) return;
    const dueDefault = D.dateKey(D.addDays(new Date(), 30));
    openSheet({
      title: "记为借款",
      sub: "原地转换，不增加本月可用",
      body: `<div class="form">
        <div class="field"><label>债权人</label><input class="input" id="pending-borrow-creditor" maxlength="30" value="${esc(t.merchant || "")}" placeholder="例如：朋友、平台借款"></div>
        <div class="field"><label>借款金额</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="pending-borrow-amount" inputmode="decimal" value="${Number(t.amount).toFixed(2)}"></div></div>
        <div class="input-row">
          <div class="field"><label>年利率 <span class="hint">可选</span></label><div class="input-affix"><input class="input has-suffix" id="pending-borrow-apr" inputmode="decimal" placeholder="0"><span class="suffix">%</span></div></div>
          <div class="field"><label>每月最低还款</label><div class="input-affix"><span class="prefix">¥</span><input class="input" id="pending-borrow-min" inputmode="decimal" placeholder="0"></div></div>
        </div>
        <div class="field"><label>还款日 <span class="hint">年 / 月 / 日</span></label><input class="input" id="pending-borrow-date" type="date" value="${dueDefault}"></div>
        <div class="import-notice debt-warn">${icon("alert")}<span>借款只增加负债，<b>不计收入，不增加本月可用</b>。</span></div>
      </div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn debt-submit" data-action="pending-borrow-confirm" data-id="${t.id}">确认转为借款</button>`
    });
  }

  /* ---------------- 智能补记 ---------------- */
  function openAutofillSheet() {
    const preview = D.autoPreview(state, { includeWeekend: state.profile.autoFillWeekend });
    if (!preview.length) {
      openSheet({ title: "智能补记", body: `<div class="empty"><div class="empty-orb">${icon("check-circle")}</div><b>没有空白天</b><p>本周期每天都已有支出记录。等出现空白天时，再来看看。</p></div>`, foot: `<button class="btn btn-primary" data-action="close-sheet">知道了</button>` });
      return;
    }
    const count = preview.reduce((a, d) => a + d.items.length, 0);
    const total = preview.reduce((a, d) => a + d.total, 0);
    openSheet({
      title: "智能补记",
      sub: "空白天草稿 · 生成后仍然需要确认",
      body: `<div class="autofill-hero">
          <div class="autofill-orb">${icon("wand")}</div>
          <h3>发现 ${preview.length} 个空白天</h3>
          <p>按你的餐标 ¥${D.fmtMoney(D.computeStats(state).mealDaily)} / 天生成合理范围，加入少量交通、水果和周末弹性消费。不是真实记录，请核对。</p>
        </div>
        <div class="autofill-days">
          ${preview.slice(-8).map(d => `<div class="autofill-day">
            <div class="ad-date"><b>${D.monthDay(d.date)}</b><span>${D.weekdayCN(d.date)}</span></div>
            <div class="ad-items">${d.items.slice(0, 3).map(i => `<span>${esc(catOf(i.category).label)} ¥${D.fmtSmart(i.amount)}</span>`).join("")}${d.items.length > 3 ? `<span>+${d.items.length - 3}</span>` : ""}</div>
            <span class="ad-total">¥${D.fmtMoney(d.total)}</span>
          </div>`).join("")}
          ${preview.length > 8 ? `<div class="import-more">还有 ${preview.length - 8} 天未展示</div>` : ""}
        </div>
        <div class="autofill-summary"><b>将生成 ${count} 笔草稿</b><span>¥${D.fmtMoney(total)}</span></div>
        <div class="switch-row" style="margin-top:10px">
          <button class="toggle ${state.profile.autoFillWeekend ? "on" : ""}" data-action="toggle-autofill-weekend"></button>
          <div class="grow"><b>包含周末弹性消费</b><span>周末可能产生聚餐、电影等 25–70 元支出</span></div>
        </div>
        <div class="import-notice">${icon("alert")}<span>草稿会进入「待确认」，不会直接计入本月支出。确认时不想要的可以删除。</span></div>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="autofill-generate">生成 ${count} 笔草稿</button>`
    });
  }

  function generateAutofill() {
    const generated = D.buildAutoTransactions(state, { includeWeekend: state.profile.autoFillWeekend });
    if (!generated.length) { toast("没有需要补记的日期"); closeSheet(); return; }
    state.transactions.push(...generated);
    D.save(state);
    closeSheet();
    ui.ledgerFilter = "pending";
    ui.ledgerMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    go("ledger");
    toast("已生成 " + generated.length + " 笔草稿，请逐笔核对");
  }

  /* ---------------- 导入流程 ---------------- */
  function bindDropzone() {
    const dz = $("#dropzone");
    if (!dz) return;
    ["dragenter", "dragover"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add("drag"); }));
    ["dragleave", "drop"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove("drag"); }));
    dz.addEventListener("drop", e => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
    });
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    openSheet({
      title: "正在解析账单",
      sub: "文件只在本地读取",
      body: `<div style="text-align:center;padding:30px 0"><div class="autofill-orb" style="animation:pulse 1.2s ease infinite">${icon("file-text")}</div><b style="font-size:13px">正在识别 ${files.length} 个文件…</b><p class="small muted" style="margin-top:5px">较大的 Excel 可能需要几秒钟</p></div>`
    });
    const results = [], errors = [];
    for (const file of files) {
      try {
        const res = await QZ.parser.parseFile(file);
        results.push(res);
      } catch (err) {
        errors.push({ filename: file.name, message: err.message || "无法解析" });
      }
    }
    if (!results.length) {
      openSheet({
        title: "没有读出来",
        sub: "别担心，换一种格式再试",
        body: `<div class="empty" style="padding:24px 18px"><div class="empty-orb" style="background:#fff0ec;color:var(--red)">${icon("alert")}</div><b>文件解析失败</b><p>${errors.map(e => esc(e.filename) + "：" + esc(e.message)).join("<br>")}</p></div>
          <div class="import-notice">${icon("info")}<span>微信 / 支付宝账单请先解压为 CSV；银行账单若为 .xls，请另存为 .xlsx 或 CSV 后重试。</span></div>`,
        foot: `<button class="btn btn-paper" data-action="open-import-help">看教程</button><button class="btn btn-primary" data-action="close-sheet">重新选择</button>`
      });
      return;
    }
    const importId = D.uid("imp");
    const existingKeys = new Set(state.transactions.map(D.makeDedupe));
    const seen = new Set();
    const txs = [];
    results.forEach(res => {
      res.transactions.forEach(raw => {
        const t = D.enrich(Object.assign({}, raw, { id: D.uid("imp"), importId, importedAt: new Date().toISOString() }), state.profile);
        const key = D.makeDedupe(t);
        t.dedupeKey = key;
        t.duplicate = existingKeys.has(key) || seen.has(key);
        if (!t.duplicate) seen.add(key);
        txs.push(t);
      });
    });
    ui.importDraft = { id: importId, results, errors, txs, createdAt: new Date().toISOString() };
    openImportPreview();
  }

  function openImportPreview() {
    const draft = ui.importDraft;
    if (!draft) return;
    const newTxs = draft.txs.filter(t => !t.duplicate);
    const dup = draft.txs.length - newTxs.length;
    const pending = newTxs.filter(t => t.status === "pending").length;
    const platforms = Array.from(new Set(draft.results.map(r => r.platform)));
    const platformLabels = platforms.map(p => (D.SOURCES[p] || { label: "账单" }).label).join(" + ");
    const dates = newTxs.map(t => t.date).sort();
    const warnings = draft.results.reduce((a, r) => a.concat(r.warnings || []), []);
    const preview = newTxs.slice(0, 8);
    openSheet({
      title: "确认导入",
      sub: `${platformLabels} · 解析完成`,
      body: `<div class="import-file-head">
          <span class="import-file-ico">${icon("file-text")}</span>
          <div class="grow"><b>${esc(draft.results.length === 1 ? draft.results[0].filename : draft.results.length + " 个账单文件")}</b><span>${dates.length ? D.dateLabel(D.parseDate(dates[0])) + " 至 " + D.dateLabel(D.parseDate(dates[dates.length - 1])) : "无有效日期"} · ${draft.results[0] && draft.results[0].encoding ? draft.results[0].encoding : ""}</span></div>
        </div>
        <div class="import-stats">
          <div class="import-stat good"><b>${newTxs.length}</b><span>将导入</span></div>
          <div class="import-stat warn"><b>${dup}</b><span>重复跳过</span></div>
          <div class="import-stat"><b>${pending}</b><span>待确认</span></div>
        </div>
        <div class="import-preview-list">
          ${preview.length ? preview.map(t => `<div class="import-preview-row">
            ${catIcon(t.category, true)}
            <div class="ip-main"><b>${esc(t.merchant)}</b><span>${D.monthDay(D.parseDate(t.date))} · ${catOf(t.category).label}${t.status === "pending" ? " · 待确认" : ""}</span></div>
            <span class="ip-amt" style="color:${t.type === "income" ? "var(--green)" : "var(--ink)"}">${t.type === "income" ? "+" : t.type === "transfer" ? "" : "-"}¥${D.fmtMoney(t.amount)}</span>
          </div>`).join("") : `<div class="empty" style="border:0;padding:22px"><b>没有新记录</b><p>这些账单之前都导入过了，已自动跳过。</p></div>`}
          ${newTxs.length > 8 ? `<div class="import-more">还有 ${newTxs.length - 8} 笔未展示</div>` : ""}
        </div>
        ${warnings.length ? `<div class="import-notice">${icon("info")}<span>${esc(warnings.slice(0, 3).join(" "))}</span></div>` : ""}
        ${dup ? `<div class="import-notice" style="background:#eef7d3;color:#52661a">${icon("check-circle")}<span>已自动识别并跳过 ${dup} 笔重复记录，不会重复计入预算。</span></div>` : ""}
        ${draft.errors.length ? `<div class="import-notice" style="background:#fff0ec;color:#b04a38">${icon("alert")}<span>${draft.errors.map(e => esc(e.filename) + " 解析失败").join("；")}</span></div>` : ""}
        <p class="tiny muted" style="text-align:center;margin-top:10px">导入后可逐笔确认；不会上传任何文件</p>`,
      foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="import-confirm" ${newTxs.length ? "" : "disabled"}>${newTxs.length ? "导入 " + newTxs.length + " 笔" : "没有新记录"}</button>`
    });
  }

  function confirmImport() {
    const draft = ui.importDraft;
    if (!draft) return;
    const newTxs = draft.txs.filter(t => !t.duplicate).map(t => {
      const x = Object.assign({}, t);
      // 原始行体积较大，导入后不再需要；保留 dedupeKey 供今后去重。
      delete x.duplicate;
      delete x.parserWarning;
      delete x.raw;
      delete x.categoryHint;
      delete x.needsReview;
      delete x.direction;
      x.imageIds = Array.isArray(x.imageIds) ? x.imageIds : [];
      x.importedAt = new Date().toISOString();
      return x;
    });
    if (!newTxs.length) { closeSheet(); return; }
    state.transactions.push(...newTxs);
    const latest = newTxs.map(t => D.parseDate(t.date)).sort((a, b) => b - a)[0] || new Date();
    state.imports.unshift({
      id: draft.id,
      filename: draft.results.length === 1 ? draft.results[0].filename : draft.results.length + " 个账单文件",
      platform: draft.results[0].platform,
      importedAt: new Date().toISOString(),
      count: newTxs.length,
      pending: newTxs.filter(t => t.status === "pending").length
    });
    D.save(state);
    const pending = newTxs.filter(t => t.status === "pending").length;
    ui.importDraft = null;
    closeSheet();
    ui.ledgerMonth = new Date(latest.getFullYear(), latest.getMonth(), 1);
    ui.ledgerFilter = pending ? "pending" : "all";
    go("ledger");
    toast(`已导入 ${newTxs.length} 笔${pending ? "，" + pending + " 笔待确认" : "，全部已归类"}`);
  }

  /* ---------------- 搜索 ---------------- */
  function openSearchSheet() {
    openSheet({
      title: "搜索账目",
      sub: "商户、备注或金额",
      body: `<div class="field"><input class="input" id="search-input" placeholder="试试「食堂」「地铁」或 15" autocomplete="off"></div><div id="search-results" style="margin-top:12px"><p class="small muted" style="text-align:center;padding:24px">输入关键词开始搜索</p></div>`,
      foot: `<button class="btn btn-paper btn-block" data-action="close-sheet">关闭</button>`,
      onMount: () => { const el = $("#search-input"); if (el) el.focus(); }
    });
  }
  function renderSearchResults(q) {
    const box = $("#search-results");
    if (!box) return;
    const query = String(q || "").trim().toLowerCase();
    if (!query) { box.innerHTML = `<p class="small muted" style="text-align:center;padding:24px">输入关键词开始搜索</p>`; return; }
    const list = state.transactions.filter(t => {
      if (t.status === "excluded") return false;
      const hay = [t.merchant, t.description, t.note, catOf(t.category).label, D.SOURCES[t.source] && D.SOURCES[t.source].label, String(t.amount)].join(" ").toLowerCase();
      return hay.indexOf(query) >= 0;
    }).sort((a, b) => D.parseDate(b.date) - D.parseDate(a.date)).slice(0, 30);
    box.innerHTML = list.length ? `<div class="tx-list">${list.map(txRowHTML).join("")}</div>` : `<div class="empty" style="padding:24px"><b>没有找到</b><p>换一个关键词，或去账目页按月查看。</p></div>`;
  }

  /* ---------------- 数据导出/备份 ---------------- */
  function download(filename, content, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime || "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }
  function exportCSV() {
    download("轻账-账目-" + D.dateKey(new Date()) + ".csv", D.exportCSV(state), "text/csv;charset=utf-8");
    toast("账目已导出为 CSV");
  }
  function backupJSON() {
    download("轻账-备份-" + D.dateKey(new Date()) + ".json", JSON.stringify(state, null, 2), "application/json");
    toast("备份已下载；图片不会包含在 JSON 里，请保留本机图片");
  }
  function restoreJSON() {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".json,application/json";
    input.onchange = () => {
      const f = input.files && input.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.transactions) || !parsed.profile) throw new Error("不是轻账的备份文件");
          ui.pendingRestore = D.migrate(parsed);
          openSheet({
            title: "恢复备份？",
            sub: "会覆盖当前所有数据",
            body: `<div class="empty" style="padding:22px"><div class="empty-orb">${icon("refresh")}</div><b>备份中有 ${ui.pendingRestore.transactions.length} 笔账目</b><p>恢复后，当前账本会被完全替换。建议先导出一份当前数据。</p></div>`,
            foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-primary" data-action="restore-confirm">确认恢复</button>`
          });
        } catch (e) { toast(e.message || "备份文件无法读取", "error"); }
      };
      reader.readAsText(f);
    };
    input.click();
  }
  function auditState() {
    const issues = [];
    const debts = state.debts || [];
    const byId = new Map();
    (state.transactions || []).forEach(t => {
      if (!t.id) issues.push("有一笔账目缺少 ID");
      if (byId.has(t.id)) issues.push(`账目 ID 重复：${t.id}`);
      byId.set(t.id, t);
      if (!isFinite(Number(t.amount)) || Number(t.amount) < 0) issues.push(`账目金额异常：${t.merchant || t.id}`);
      if (t.type === "debt" && t.debtId && !debts.some(d => d.id === t.debtId)) issues.push(`还款记录找不到欠款：${t.merchant || t.id}`);
      if (t.type === "borrow" && t.debtId && !debts.some(d => d.id === t.debtId)) issues.push(`借款记录找不到欠款：${t.merchant || t.id}`);
    });
    debts.forEach(d => {
      ["principal", "balance", "paid", "minPayment", "apr"].forEach(k => {
        if (!isFinite(Number(d[k])) || Number(d[k]) < 0) issues.push(`${d.creditor || d.id} 的 ${k} 不是有效非负数`);
      });
      if (!d.dueDate || isNaN(D.parseDate(d.dueDate).getTime())) issues.push(`${d.creditor || d.id} 的还款日无效`);
      const expected = Number(d.principal || 0) + Number(d.reconcileAdjustment || 0) - Number(d.paid || 0);
      if (Math.abs(expected - Number(d.balance || 0)) > 0.01) issues.push(`${d.creditor || d.id} 的本金 / 已还 / 余额对不上，差 ¥${D.fmtMoney(Math.abs(expected - Number(d.balance || 0)))}`);
    });
    return issues;
  }

  function openDataAudit() {
    const issues = auditState();
    openSheet({
      title: "数据体检",
      sub: `schema v${state.schemaVersion || 1} · 账目 ${state.transactions.length} 笔 · 欠款 ${(state.debts || []).length} 笔`,
      body: issues.length
        ? `<div class="audit-list">${issues.map(x => `<div class="audit-row"><span class="audit-dot"></span><span>${esc(x)}</span></div>`).join("")}</div>`
        : `<div class="empty" style="padding:24px"><div class="empty-orb" style="background:#eef7d3;color:#52661a">${icon("check-circle")}</div><b>没有发现明显的对账问题</b><p>欠款本金、已还、余额，以及借款 / 还款关联都正常。</p></div>`,
      foot: `<button class="btn btn-primary btn-block" data-action="close-sheet">知道了</button>`
    });
  }

  function openClearSheet() {
    openSheet({
      title: "清空全部数据？",
      sub: "这个操作不可撤销",
      body: `<div class="empty" style="padding:22px"><div class="empty-orb" style="background:#fff0ec;color:var(--red)">${icon("trash")}</div><b>${state.transactions.length} 笔账目将被删除</b><p>预算、导入记录和提醒设置也会一起清空。建议先导出 CSV 或备份 JSON。</p></div>
        <div class="detail-actions"><button class="btn btn-paper" data-action="backup-json">先备份</button><button class="btn btn-danger" data-action="clear-confirm">确认清空</button></div>`,
      foot: `<button class="btn btn-paper btn-block" data-action="close-sheet">取消</button>`
    });
  }

  /* ---------------- 通知与安装 ---------------- */
  async function enableNotifications(fromOnboarding) {
    if (!("Notification" in window)) { toast("当前浏览器不支持系统通知，可改用日历提醒", "error"); return; }
    if (!fromOnboarding) {
      const t = $("#reminder-time");
      if (t && t.value) state.profile.reminderTime = t.value;
    }
    try {
      const p = await Notification.requestPermission();
      state.profile.notifications = p === "granted";
      if (fromOnboarding && ui.ob) {
        collectOnboarding();
        ui.ob.draft.notifications = p === "granted";
      }
      D.save(state);
      if (p === "granted") {
        toast("通知已开启");
        try {
          if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg && reg.showNotification) {
              reg.showNotification("轻账 · 通知已开启", { body: "今晚 " + state.profile.reminderTime + " 会提醒你记账。", icon: "icons/icon-192.png", badge: "icons/icon-192.png" });
            }
          }
        } catch (e) {}
        if (fromOnboarding) renderOnboarding();
        else openReminderSheet();
      } else toast("未获得通知权限，仍会显示应用内提醒", "error");
    } catch (e) { toast("开启通知失败，请检查浏览器设置", "error"); }
  }

  async function checkReminder() {
    if (!state.hasOnboarded) return;
    if (!D.reminderDue(state)) return;
    state.lastNotified = D.dateKey(new Date());
    D.save(state);
    toast("到点啦，今天还没记账");
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.showNotification) {
          reg.showNotification("轻账 · 今天还没记账", { body: "花 1 分钟补上今天的支出，别让账本断档。", icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "qingzhang-daily" });
        } else new Notification("轻账 · 今天还没记账", { body: "花 1 分钟补上今天的支出。" });
      }
    } catch (e) {}
    if (ui.route === "home" && !ui.sheetOpen) render();
  }

  async function installApp() {
    if (ui.installPrompt) {
      ui.installPrompt.prompt();
      const choice = await ui.installPrompt.userChoice;
      if (choice && choice.outcome === "accepted") toast("正在安装到桌面");
      ui.installPrompt = null;
      return;
    }
    const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
    if (standalone) { toast("已经在独立窗口中运行啦"); return; }
    openSheet({
      title: "安装到手机桌面",
      sub: "像 App 一样全屏使用",
      body: `<div class="form">
        <div class="panel"><b style="font-size:12px">Android · Chrome / Edge</b><p class="small muted" style="margin-top:4px;line-height:1.7">打开右上角菜单，选择「添加到主屏幕」或「安装应用」。安装后可以离线打开，数据仍然只在本机。</p></div>
        <div class="panel"><b style="font-size:12px">iPhone · Safari</b><p class="small muted" style="margin-top:4px;line-height:1.7">点击底部分享按钮，选择「添加到主屏幕」。</p></div>
        <div class="import-notice">${icon("info")}<span>如果当前页面是通过局域网或文件打开的，可能看不到安装入口。部署到 HTTPS 后即可安装。</span></div>
      </div>`,
      foot: `<button class="btn btn-primary btn-block" data-action="close-sheet">知道了</button>`
    });
  }

  /* ---------------- 事件 ---------------- */
  function go(route, opts) {
    opts = opts || {};
    closeSheet();
    if (!["home", "ledger", "import", "calendar", "debt", "profile"].includes(route)) route = "home";
    if (!opts.fromBack && route !== ui.route) {
      if (route === "home") {
        ui.navStack = [];
      } else {
        ui.navStack.push(ui.route);
        if (ui.navStack.length > 30) ui.navStack.shift();
      }
    }
    ui.route = route;
    if (location.hash !== "#" + route) location.hash = route;
    // 不依赖 hashchange 一定触发：直接渲染一次，避免快速点击时偶发丢导航
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function handleNativeBack() {
    if (ui.sheetOpen) { closeSheet(); return; }
    if (ui.navStack.length) {
      const prev = ui.navStack.pop();
      go(prev, { fromBack: true });
      return;
    }
    if (ui.route !== "home") { go("home", { fromBack: true }); return; }
    try {
      const App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
      if (App && App.exitApp) App.exitApp();
    } catch (e) {}
  }

  let nativeBackReady = false;
  function initNativeBack() {
    if (nativeBackReady) return;
    const App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (!App || !App.addListener) return;
    nativeBackReady = true;
    App.addListener("backButton", () => { handleNativeBack(); });
  }
  document.addEventListener("deviceready", initNativeBack);
  window.addEventListener("load", initNativeBack);

  function onAction(action, el) {
    switch (action) {
      case "navigate": go(el.dataset.route || "home"); break;
      case "open-add": {
        const preset = {};
        if (el.dataset.preset) preset.category = el.dataset.preset;
        if (el.dataset.date) preset.date = el.dataset.date;
        openAddSheet(preset);
        break;
      }
      case "pick-add-image": { const input = $("#add-images"); if (input) input.click(); break; }
      case "pick-add-camera": { const input = $("#add-camera"); if (input) input.click(); break; }
      case "pick-tx-image": { ui.attachTxId = el.dataset.id; const input = $("#tx-images"); if (input) input.click(); break; }
      case "pick-tx-camera": { ui.attachTxId = el.dataset.id; const input = $("#tx-camera"); if (input) input.click(); break; }
      case "remove-add-image": {
        if (!ui.add) break;
        ui.add.imageIds = (ui.add.imageIds || []).filter(id => id !== el.dataset.id);
        const stillUsed = state.transactions.some(t => (t.imageIds || []).includes(el.dataset.id));
        if (!stillUsed) QZ.media.deleteAsset(el.dataset.id).catch(() => {});
        renderAddSheet(); break;
      }
      case "remove-tx-image": {
        const t = txById(el.dataset.tx);
        if (!t) break;
        t.imageIds = (t.imageIds || []).filter(id => id !== el.dataset.id);
        const stillUsed = state.transactions.some(x => (x.imageIds || []).includes(el.dataset.id));
        if (!stillUsed) QZ.media.deleteAsset(el.dataset.id).catch(() => {});
        D.save(state); openTxSheet(t.id); toast("已从这笔账目移除图片");
        break;
      }
      case "view-image": openImageViewer(el.dataset.id, el.dataset.tx); break;
      case "repay-anyway": {
        const fn = ui.repayProceed; ui.repayProceed = null; closeSheet(); if (fn) fn(); break;
      }
      case "repay-add-income": {
        ui.repayProceed = null; closeSheet(); openAddSheet({ type: "income" });
        toast("先补记真实收入，再回来记还款"); break;
      }
      case "close-sheet": ui.repayProceed = null; closeSheet(); break;
      case "open-budget": openBudgetSheet(); break;
      case "open-data-audit": openDataAudit(); break;
      case "open-meals": openMealsSheet(); break;
      case "open-fixed": openFixedSheet(); break;
      case "open-habit-budget": openHabitBudgetSheet(); break;
      case "open-reminder": openReminderSheet(); break;
      case "open-profile": openProfileSheet(); break;
      case "open-about": openAboutSheet(); break;
      case "open-import-help": openImportHelp(); break;
      case "open-review": openReviewSheet(); break;
      case "open-autofill": openAutofillSheet(); break;
      case "open-debt": openDebtSheet(); break;
      case "edit-debt": openDebtSheet(el.dataset.id); break;
      case "open-debt-payment": openDebtPaymentSheet(el.dataset.debtId); break;
      case "save-debt": {
        const creditor = $("#debt-creditor").value.trim();
        const principal = D.parseAmountInput($("#debt-principal").value);
        const balance = D.parseAmountInput($("#debt-balance").value);
        const apr = D.parseAmountInput($("#debt-apr").value);
        const minPayment = D.parseAmountInput($("#debt-min").value);
        const dueDate = $("#debt-date").value || D.dateKey(D.addDays(new Date(), 30));
        const dueDay = Math.max(1, Math.min(31, D.parseDate(dueDate).getDate() || 1));
        const paid = D.parseAmountInput($("#debt-paid").value);
        if (!creditor) { toast("填一下债权人", "error"); break; }
        if (!isFinite(balance) || balance < 0) { toast("当前余额不能小于 0", "error"); break; }
        const data = {
          creditor,
          principal: isFinite(principal) ? Math.max(0, principal) : balance,
          balance: D.roundMoney(Math.max(0, balance)),
          apr: isFinite(apr) ? Math.max(0, apr) : 0,
          minPayment: isFinite(minPayment) ? Math.max(0, minPayment) : 0,
          dueDay, dueDate,
          paid: isFinite(paid) ? Math.max(0, paid) : Math.max(0, (principal || balance) - balance),
          reconcileAdjustment: D.roundMoney(balance - ((isFinite(principal) ? principal : balance) - (isFinite(paid) ? paid : 0)))
        };
        const id = el.dataset.id;
        if (id) {
          const d = state.debts.find(x => x.id === id);
          if (d) Object.assign(d, data);
        } else {
          state.debts.push(Object.assign({ id: D.uid("debt"), createdAt: new Date().toISOString() }, data));
        }
        D.save(state); closeSheet(); render(); toast("欠款已保存");
        break;
      }
      case "delete-debt": {
        const id = el.dataset.id;
        const linked = state.transactions.some(t => t.type === "debt" && t.debtId === id);
        if (linked) { toast("先删除这笔欠款的还款记录，再删除欠款", "error"); break; }
        const linkedBorrow = state.transactions.some(t => t.type === "borrow" && t.debtId === id);
        openSheet({
          title: "删除这笔欠款？",
          body: `<div class="empty" style="padding:20px"><div class="empty-orb" style="background:#fff0ec;color:var(--red)">${icon("trash")}</div><b>欠款记录会被删除</b><p>${linkedBorrow ? "对应的借款记录也会一起删除。" : "已还记录和余额不会被自动修改。"}请先确认。</p></div>`,
          foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-danger" data-action="delete-debt-confirm" data-id="${id}">确认删除</button>`
        });
        break;
      }
      case "delete-debt-confirm": {
        const debtId = el.dataset.id;
        const linkedBorrows = state.transactions.filter(t => t.type === "borrow" && t.debtId === debtId);
        linkedBorrows.forEach(t => (t.imageIds || []).forEach(imgId => {
          const stillUsed = state.transactions.some(x => x.id !== t.id && (x.imageIds || []).includes(imgId));
          if (!stillUsed) QZ.media.deleteAsset(imgId).catch(() => {});
        }));
        state.transactions = state.transactions.filter(t => !(t.type === "borrow" && t.debtId === debtId));
        state.debts = (state.debts || []).filter(d => d.id !== debtId);
        D.save(state); closeSheet(); render(); toast("欠款已删除"); break;
      }
      case "debt-strategy": {
        state.profile.debtStrategy = el.dataset.strategy === "snowball" ? "snowball" : "avalanche";
        D.save(state); render(); toast(state.profile.debtStrategy === "snowball" ? "已切换为雪球法" : "已切换为雪崩法"); break;
      }
      case "pay-quick": {
        const input = $("#pay-amount"); if (input) { input.value = el.dataset.amount; input.focus(); }
        break;
      }
      case "save-debt-payment": {
        const debtId = $("#pay-debt").value;
        const debt = state.debts.find(d => d.id === debtId);
        const amount = D.parseAmountInput($("#pay-amount").value);
        if (!debt || !isFinite(amount) || amount <= 0) { toast("填一个大于 0 的还款金额", "error"); break; }
        const date = $("#pay-date").value ? new Date($("#pay-date").value) : new Date();
        if (isNaN(date.getTime())) { toast("日期格式不对", "error"); break; }
        const real = Math.min(amount, Number(debt.balance) || amount);
        const payNote = $("#pay-note").value.trim();
        const paySource = $("#pay-source").value || "manual";
        guardRepayment(real, () => {
          debt.balance = D.roundMoney(Math.max(0, Number(debt.balance || 0) - real));
          debt.paid = D.roundMoney((Number(debt.paid) || 0) + real);
          state.transactions.push({
            id: D.uid("tx"), type: "debt", amount: real, date: localInputValue(date),
            merchant: "还款 · " + debt.creditor, description: payNote || "还款",
            category: "debt", source: paySource, status: "confirmed",
            includeInBudget: false, debtId: debt.id, note: payNote,
            imageIds: [], createdAt: new Date().toISOString()
          });
          D.save(state); closeSheet(); render(); toast(`已记还款 ¥${D.fmtMoney(real)}`);
        });
        break;
      }
      case "open-search": openSearchSheet(); break;
      case "open-tx": openTxSheet(el.dataset.id); break;

      case "ledger-prev": ui.ledgerMonth = new Date(ui.ledgerMonth.getFullYear(), ui.ledgerMonth.getMonth() - 1, 1); render(); window.scrollTo({ top: 0 }); break;
      case "ledger-next": {
        const next = new Date(ui.ledgerMonth.getFullYear(), ui.ledgerMonth.getMonth() + 1, 1);
        const now = new Date();
        if (next <= new Date(now.getFullYear(), now.getMonth(), 1)) { ui.ledgerMonth = next; render(); window.scrollTo({ top: 0 }); }
        break;
      }
      case "ledger-filter": ui.ledgerFilter = el.dataset.filter; render(); break;
      case "ledger-source": ui.ledgerSource = el.dataset.source; render(); break;

      case "save-budget": {
        const rawBudget = D.parseAmountInput($("#set-budget").value);
        const b = isFinite(rawBudget) ? Math.max(0, rawBudget) : 0;
        state.profile.monthlyBudget = D.roundMoney(b);
        if (rawBudget < 0) toast("生活费最低为 ¥0.00，已按 0 保存");
        state.profile.monthStartDay = Number($("#set-start").value) || 1;
        const sv = D.parseAmountInput($("#set-save").value);
        state.profile.savingsGoal = isFinite(sv) ? Math.max(0, sv) : 0;
        D.save(state); closeSheet(); toast("预算已更新"); render(); break;
      }
      case "save-meals": {
        const b = D.parseAmountInput($("#meal-b").value), l = D.parseAmountInput($("#meal-l").value), d = D.parseAmountInput($("#meal-d").value);
        if (![b, l, d].every(x => isFinite(x) && x >= 0) || b + l + d <= 0) { toast("餐标填写不完整", "error"); break; }
        state.profile.meals = { breakfast: D.roundMoney(b), lunch: D.roundMoney(l), dinner: D.roundMoney(d) };
        D.save(state); closeSheet(); toast("餐标已更新"); render(); break;
      }
      case "add-fixed": {
        const list = collectFixedEditor();
        list.push({ id: D.uid("fx"), name: "新支出", amount: 30, day: 10, cat: "other" });
        state.profile.fixedExpenses = list;
        openFixedSheet();
        break;
      }
      case "remove-fixed": {
        const list = collectFixedEditor().filter(f => f.id !== el.dataset.id);
        state.profile.fixedExpenses = list;
        openFixedSheet();
        break;
      }
      case "save-fixed": state.profile.fixedExpenses = collectFixedEditor(); D.save(state); closeSheet(); toast("硬性支出已更新"); render(); break;

      case "save-reminder": {
        const time = $("#reminder-time"); if (time) state.profile.reminderTime = time.value || "21:30";
        D.save(state); closeSheet(); toast("提醒时间已保存"); render(); break;
      }
      case "toggle-reminder": {
        const t = $("#reminder-time");
        if (t && t.value) state.profile.reminderTime = t.value;
        state.profile.reminderEnabled = !state.profile.reminderEnabled;
        D.save(state);
        if (ui.sheetOpen) openReminderSheet(); else render();
        break;
      }
      case "toggle-auto-confirm": state.profile.autoConfirm = !state.profile.autoConfirm; D.save(state); render(); toast(state.profile.autoConfirm ? "已开启自动分类" : "已切换为手动确认"); break;
      case "toggle-autofill-weekend": state.profile.autoFillWeekend = !state.profile.autoFillWeekend; D.save(state); openAutofillSheet(); break;
      case "enable-notifications": enableNotifications(); break;
      case "download-ics": download("轻账-每日提醒.ics", D.buildICS(state.profile), "text/calendar;charset=utf-8"); toast("日历文件已生成，用日历打开导入"); break;

      case "save-profile": {
        const n = $("#pf-name").value.trim() || "同学";
        state.profile.name = n;
        D.save(state); closeSheet(); toast("资料已保存"); render(); break;
      }
      case "pf-city": {
        const n = $("#pf-name") ? $("#pf-name").value.trim() : state.profile.name;
        state.profile.name = n || "同学";
        state.profile.cityTier = el.dataset.city;
        D.save(state); openProfileSheet(); break;
      }

      case "add-type": {
        captureAdd(); ui.add.type = el.dataset.type;
        if (ui.add.type === "debt") {
          const active = (state.debts || []).filter(d => Number(d.balance) > 0);
          ui.add.category = "debt";
          ui.add.debtMode = active.length ? "repay" : "borrow";
          ui.add.debtId = active[0] ? active[0].id : "";
        } else {
          ui.add.category = ui.add.type === "income" ? "other_income" : ui.add.type === "transfer" ? "transfer" : "food";
        }
        renderAddSheet(); break;
      }
      case "add-debt-mode": {
        captureAdd();
        ui.add.debtMode = el.dataset.mode === "borrow" ? "borrow" : "repay";
        renderAddSheet(); break;
      }
      case "add-cat": captureAdd(); ui.add.category = el.dataset.cat; renderAddSheet(); break;
      case "add-quick": captureAdd(); ui.add.amount = String(el.dataset.amount); renderAddSheet(); break;
      case "save-add": saveAdd(); break;
      case "save-debt-add": saveDebtAdd(); break;

      case "set-tx-cat": {
        const t = txById(el.dataset.id); if (!t) break;
        saveTxEdit(el.dataset.id, false);
        const fresh = txById(el.dataset.id);
        fresh.category = el.dataset.cat; fresh.confidence = 1; fresh.status = "confirmed";
        D.save(state); openTxSheet(el.dataset.id); toast("已归入「" + catOf(el.dataset.cat).label + "」");
        break;
      }
      case "save-tx-edit": saveTxEdit(el.dataset.id, false); break;
      case "confirm-tx": {
        const t = txById(el.dataset.id); if (!t) break;
        t.status = "confirmed";
        if (t.type === "transfer") t.includeInBudget = false;
        D.save(state); closeSheet(); toast("已确认"); render(); break;
      }
      case "pending-tx": { const t = txById(el.dataset.id); if (t) { t.status = "pending"; D.save(state); } closeSheet(); render(); break; }
      case "toggle-income-count": {
        const t = txById(el.dataset.id); if (!t) break;
        t.includeInBudget = !t.includeInBudget; D.save(state); openTxSheet(t.id); break;
      }
      case "transfer-as": {
        const t = txById(el.dataset.id); if (!t) break;
        const as = el.dataset.as;
        if (as === "expense") { t.type = "expense"; t.category = "other"; t.includeInBudget = false; }
        else if (as === "income") { t.type = "income"; t.category = "other_income"; t.includeInBudget = true; }
        else { t.type = "transfer"; t.category = "transfer"; t.includeInBudget = false; }
        t.status = "confirmed"; D.save(state); closeSheet(); toast("已更新这笔转账"); render(); break;
      }
      case "exclude-tx": { const t = txById(el.dataset.id); if (t) { t.status = "excluded"; D.save(state); } closeSheet(); toast("已设为不计入统计"); render(); break; }
      case "delete-tx": {
        const t = txById(el.dataset.id); if (!t) break;
        if (t.type === "borrow" && t.debtId) {
          const hasPayments = state.transactions.some(x => x.type === "debt" && x.debtId === t.debtId);
          if (hasPayments) { toast("这笔借款已有还款记录，请先删除还款记录", "error"); break; }
        }
        const borrowWarn = t.type === "borrow" ? `<p>删除借款记录会同时删除对应欠款。</p>` : `<p>删除后不可恢复，也不会出现在统计里。</p>`;
        openSheet({
          title: "删除这笔账？",
          body: `<div class="empty" style="padding:22px"><div class="empty-orb" style="background:#fff0ec;color:var(--red)">${icon("trash")}</div><b>${esc(t.merchant)} · ¥${D.fmtMoney(t.amount)}</b>${borrowWarn}</div>`,
          foot: `<button class="btn btn-paper" data-action="close-sheet">取消</button><button class="btn btn-danger" data-action="delete-tx-confirm" data-id="${t.id}">确认删除</button>`
        });
        break;
      }
      case "delete-tx-confirm": {
        const id = el.dataset.id;
        const t = txById(id);
        if (t && t.type === "debt" && t.debtId) {
          const debt = (state.debts || []).find(d => d.id === t.debtId);
          if (debt) {
            debt.balance = D.roundMoney((Number(debt.balance) || 0) + t.amount);
            debt.paid = D.roundMoney(Math.max(0, (Number(debt.paid) || 0) - t.amount));
          }
        }
        if (t && t.type === "borrow" && t.debtId) {
          state.debts = (state.debts || []).filter(d => d.id !== t.debtId);
        }
        state.transactions = state.transactions.filter(x => x.id !== id);
        if (t && (t.imageIds || []).length) {
          (t.imageIds || []).forEach(imgId => {
            const stillUsed = state.transactions.some(x => (x.imageIds || []).includes(imgId));
            if (!stillUsed) QZ.media.deleteAsset(imgId).catch(() => {});
          });
        }
        D.save(state); closeSheet(); toast("已删除"); render(); break;
      }
      case "review-more": openPendingMore(el.dataset.id); break;
      case "pending-convert-neutral": convertPendingNeutral(el.dataset.id); break;
      case "pending-convert-repay": openPendingRepaySheet(el.dataset.id); break;
      case "pending-convert-borrow": openPendingBorrowSheet(el.dataset.id); break;
      case "pending-repay-confirm": {
        const t = txById(el.dataset.id); if (!t) break;
        const debt = (state.debts || []).find(d => d.id === $("#pending-debt-id").value);
        const amount = D.parseAmountInput($("#pending-repay-amount").value);
        if (!debt || !isFinite(amount) || amount <= 0) { toast("填一个有效的还款金额", "error"); break; }
        const real = Math.min(amount, Number(debt.balance) || amount);
        guardRepayment(real, () => {
          debt.balance = D.roundMoney(Math.max(0, Number(debt.balance || 0) - real));
          debt.paid = D.roundMoney((Number(debt.paid) || 0) + real);
          t.type = "debt"; t.category = "debt"; t.debtId = debt.id;
          t.amount = real; t.includeInBudget = false; t.status = "confirmed";
          t.confidence = 1; t.needsReview = false; t.reviewReason = "";
          D.save(state); closeSheet(); reopenReviewOrClose();
          toast("已关联为还款");
        });
        break;
      }
      case "pending-borrow-confirm": {
        const t = txById(el.dataset.id); if (!t) break;
        const creditor = $("#pending-borrow-creditor").value.trim();
        const amount = D.parseAmountInput($("#pending-borrow-amount").value);
        if (!creditor || !isFinite(amount) || amount <= 0) { toast("填一下债权人和有效金额", "error"); break; }
        const dueObj = D.parseDate($("#pending-borrow-date").value || "");
        const dueDate = isNaN(dueObj.getTime()) ? D.dateKey(D.addDays(new Date(), 30)) : D.dateKey(dueObj);
        const apr = D.parseAmountInput($("#pending-borrow-apr").value);
        const minPayment = D.parseAmountInput($("#pending-borrow-min").value);
        const debt = {
          id: D.uid("debt"), creditor, principal: D.roundMoney(amount), balance: D.roundMoney(amount),
          apr: isFinite(apr) ? Math.max(0, apr) : 0,
          minPayment: isFinite(minPayment) ? Math.max(0, minPayment) : 0,
          dueDay: D.parseDate(dueDate).getDate(), dueDate, paid: 0, reconcileAdjustment: 0,
          note: t.note || "", createdAt: new Date().toISOString()
        };
        state.debts.push(debt);
        t.type = "borrow"; t.category = "borrow"; t.debtId = debt.id;
        t.merchant = t.merchant || ("借款 · " + creditor);
        t.amount = D.roundMoney(amount); t.includeInBudget = false; t.status = "confirmed";
        t.confidence = 1; t.needsReview = false; t.reviewReason = "";
        D.save(state); closeSheet(); reopenReviewOrClose();
        toast("已转为借款");
        break;
      }
      case "review-neutral": convertPendingNeutral(el.dataset.id); break;
      case "review-confirm": {
        const t = txById(el.dataset.id); if (!t) break;
        t.status = "confirmed"; D.save(state);
        if (pendingList().length) openReviewSheet(); else { closeSheet(); toast("全部确认完成"); render(); }
        break;
      }
      case "review-edit": openTxSheet(el.dataset.id); break;
      case "review-all": {
        const list = pendingList();
        list.forEach(t => { t.status = "confirmed"; });
        D.save(state); closeSheet(); toast("已确认 " + list.length + " 笔"); render(); break;
      }
      case "autofill-generate": generateAutofill(); break;

      case "cal-prev": ui.calMonth = new Date(ui.calMonth.getFullYear(), ui.calMonth.getMonth() - 1, 1); render(); break;
      case "cal-next": ui.calMonth = new Date(ui.calMonth.getFullYear(), ui.calMonth.getMonth() + 1, 1); render(); break;
      case "calendar-day": ui.calSelected = el.dataset.date; openDaySheet(el.dataset.date); break;
      case "open-event": openEventSheet(el.dataset.date); break;
      case "event-type": {
        ui.eventType = el.dataset.type;
        $$("#event-types .choice").forEach(b => b.classList.toggle("active", b.dataset.type === ui.eventType));
        break;
      }
      case "save-event": {
        const title = $("#event-title").value.trim();
        const date = $("#event-date").value;
        const note = $("#event-note").value.trim();
        if (!title) { toast("给日程起个名字", "error"); break; }
        if (!date) { toast("选一个日期", "error"); break; }
        state.context.events.push({ id: D.uid("event"), date, type: ui.eventType || "other", title, note });
        D.save(state); closeSheet(); render(); toast("日程已加入日历");
        break;
      }
      case "delete-event": {
        const id = el.dataset.id;
        const ev = (state.context.events || []).find(e => e.id === id);
        state.context.events = (state.context.events || []).filter(e => e.id !== id);
        D.save(state); closeSheet(); render(); toast("日程已删除");
        break;
      }
      case "open-timetable": openTimetableSheet(); break;
      case "pick-timetable": {
        let input = $("#timetable-input");
        if (!input) {
          input = document.createElement("input");
          input.type = "file";
          input.id = "timetable-input";
          input.accept = ".ics,.csv,.txt,text/calendar,text/csv";
          input.hidden = true;
          document.body.appendChild(input);
        }
        input.click();
        break;
      }
      case "save-timetable": {
        state.context.semesterStart = $("#tt-start").value || state.context.semesterStart;
        state.context.totalWeeks = Number($("#tt-weeks").value) || 18;
        state.context.classLoadThreshold = Math.max(1, Number($("#tt-threshold").value) || 20);
        D.save(state); closeSheet(); render(); toast("课表设置已保存");
        break;
      }
      case "open-course": openCourseSheet(); break;
      case "save-course": {
        const name = $("#course-name").value.trim();
        if (!name) { toast("填一下课程名", "error"); break; }
        state.context.courses.push({
          id: D.uid("course"), name,
          day: Number($("#course-day").value) || 1,
          start: $("#course-start").value || "08:00",
          end: $("#course-end").value || "09:40",
          weeks: $("#course-weeks").value.trim() || "1-16",
          oddEven: $("#course-odd").value || "all",
          color: ["#ee8b5c", "#7aa2f7", "#a48af5", "#e4b34e", "#6fc3a2", "#69b8c9"][state.context.courses.length % 6]
        });
        D.save(state); openTimetableSheet(); toast("课程已添加");
        break;
      }
      case "delete-course": {
        state.context.courses = (state.context.courses || []).filter(c => c.id !== el.dataset.id);
        D.save(state); openTimetableSheet(); break;
      }
      case "save-habit-budget": {
        const social = D.parseAmountInput($("#set-social-budget").value);
        const fun = D.parseAmountInput($("#set-fun-budget").value);
        state.profile.socialBudget = isFinite(social) ? Math.max(0, social) : 200;
        state.profile.funBudget = isFinite(fun) ? Math.max(0, fun) : 300;
        D.save(state); closeSheet(); render(); toast("预算已更新");
        break;
      }

      case "toggle-privacy": {
        state.profile.privacy.hideAmounts = !state.profile.privacy.hideAmounts;
        D.save(state);
        applyPrivacyMode();
        if (ui.sheetOpen) openPrivacyCenter(); else render();
        toast(state.profile.privacy.hideAmounts ? "隐私模式已开启" : "隐私模式已关闭");
        break;
      }
      case "open-privacy": openPrivacyCenter(); break;
      case "open-lock-setup": openLockSetup(); break;
      case "save-lock": {
        const pin = $("#lock-new").value.trim();
        const confirm = $("#lock-confirm").value.trim();
        if (!/^\d{4,8}$/.test(pin)) { toast("请输入 4–8 位数字密码", "error"); break; }
        if (pin !== confirm) { toast("两次密码不一致", "error"); break; }
        const salt = randomSalt();
        hashPin(pin, salt).then(hash => {
          state.profile.privacy.salt = salt;
          state.profile.privacy.pinHash = hash;
          ui.unlocked = true;
          D.save(state); closeSheet(); render(); toast("应用锁已开启");
        });
        break;
      }
      case "open-remove-lock": openRemoveLock(); break;
      case "remove-lock": {
        const pin = $("#lock-current").value.trim();
        hashPin(pin, state.profile.privacy.salt).then(hash => {
          if (hash !== state.profile.privacy.pinHash) { toast("密码不对", "error"); return; }
          state.profile.privacy.pinHash = "";
          state.profile.privacy.salt = "";
          ui.unlocked = true;
          D.save(state); closeSheet(); render(); toast("应用锁已关闭");
        });
        break;
      }
      case "lock-now": ui.unlocked = false; renderLock(); break;
      case "unlock": tryUnlock(); break;

      case "pick-import": { const input = $("#import-input"); if (input) input.click(); break; }
      case "import-confirm": confirmImport(); break;
      case "download-sample": downloadSample(el.dataset.kind); break;

      case "export-csv": exportCSV(); break;
      case "backup-json": backupJSON(); break;
      case "restore-json": restoreJSON(); break;
      case "restore-confirm": {
        if (!ui.pendingRestore) break;
        state = ui.pendingRestore; ui.pendingRestore = null; D.save(state);
        ui.ledgerMonth = new Date(); ui.ledgerMonth.setDate(1);
        ui.unlocked = !(state.profile.privacy && state.profile.privacy.pinHash);
        closeSheet(); toast("备份已恢复"); render(); break;
      }
      case "clear-data": openClearSheet(); break;
      case "clear-confirm": {
        D.clearStorage(); state = D.defaultState(); ui.ob = { step: 0, draft: draftFromProfile(state.profile) }; ui.demo = false;
        QZ.media.clearAll().catch(() => {});
        ui.unlocked = true;
        closeSheet(); location.hash = "home"; render(); toast("已清空，从头开始"); break;
      }
      case "clear-demo": {
        openSheet({
          title: "清空示例，开始自己的账本？",
          body: `<div class="empty" style="padding:20px"><div class="empty-orb">${icon("sparkles")}</div><b>示例记录会被删除</b><p>你自己手动新增或导入的账目会保留。之后可以导入自己的账单。</p></div>`,
          foot: `<button class="btn btn-paper" data-action="close-sheet">再看看</button><button class="btn btn-primary" data-action="clear-demo-confirm">开始我的账本</button>`
        });
        break;
      }
      case "clear-demo-confirm": {
        // 只移除示例记录，保留用户自己新增/导入的真实账目
        state.transactions = state.transactions.filter(t => !t.demo);
        state.imports = state.imports.filter(r => !r.demo);
        if (state.calendarDemo) {
          state.context = D.defaultState().context;
          state.calendarDemo = false;
        }
        state.demo = false;
        D.save(state);
        ui.ledgerFilter = "all";
        closeSheet(); location.hash = "home"; render();
        toast("示例已移除" + (state.transactions.length ? "，你的记录都还在" : "，可以从零开始记账"));
        break;
      }
      case "install-app": installApp(); break;

      case "ob-next": onboardingNext(); break;
      case "ob-back": collectOnboarding(); ui.ob.step = Math.max(0, ui.ob.step - 1); renderOnboarding(); break;
      case "ob-city": collectOnboarding(); {
        const tier = D.CITY_TIERS[el.dataset.city];
        ui.ob.draft.cityTier = tier.key;
        ui.ob.draft.meals = Object.assign({}, tier.meals);
        ui.ob.draft.monthlyBudget = D.suggestedBudget({ cityTier: tier.key, meals: tier.meals, fixedExpenses: ui.ob.draft.fixedExpenses });
        renderOnboarding();
        break;
      }
      case "ob-use-ref": collectOnboarding(); ui.ob.draft.monthlyBudget = D.suggestedBudget(ui.ob.draft); renderOnboarding(); break;
      case "ob-add-fixed": {
        collectOnboarding();
        ui.ob.draft.fixedExpenses.push({ id: D.uid("fx"), name: "新支出", amount: 30, day: 10, cat: "other" });
        renderOnboarding(); break;
      }
      case "ob-remove-fixed": {
        collectOnboarding();
        ui.ob.draft.fixedExpenses = ui.ob.draft.fixedExpenses.filter(f => f.id !== el.dataset.id);
        renderOnboarding(); break;
      }
      case "ob-toggle-reminder": collectOnboarding(); ui.ob.draft.reminderEnabled = !ui.ob.draft.reminderEnabled; renderOnboarding(); break;
      case "ob-toggle-auto": collectOnboarding(); ui.ob.draft.autoConfirm = !ui.ob.draft.autoConfirm; renderOnboarding(); break;
      case "ob-notify": collectOnboarding(); enableNotifications(true); break;
      case "ob-demo": seedDemoAndGo(); break;

      case "load-demo": seedDemoAndGo(); break;
      default: console.warn("未处理的操作", action);
    }
  }

  function downloadSample(kind) {
    const samples = {
      wechat: `微信支付账单明细\n微信昵称：[小何]\n起始时间：[2026-11-01 00:00:00] 终止时间：[2026-11-30 23:59:59]\n导出类型：[全部]\n----------------------微信支付账单明细列表--------------------\n交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注\n2026-11-30 12:08:00,商户消费,二食堂,自选餐,支出,¥15.00,零钱,支付成功,WX001,SH001,\n2026-11-29 08:12:00,商户消费,地铁出行,地铁,支出,¥4.00,零钱,支付成功,WX002,SH002,\n2026-11-28 20:30:00,转账,陈同学,班费,支出,¥100.00,零钱,已转账,WX003,SH003,转账\n`,
      alipay: `支付宝交易记录明细查询\n账号:[138****0000]\n起始日期:[2026-11-01 00:00:00] 终止日期:[2026-11-30 23:59:59]\n----------------------交易记录明细列表--------------------\n交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注\n2026-11-30 11:52:00,其他,ONEBOX 盲盒,one***@example.com,线上支付,支出,26.00,余额宝,交易成功,AL001,M001,\n2026-11-29 19:10:00,餐饮美食,蜜雪冰城,mm***@example.com,柠檬水,支出,4.00,花呗,交易成功,AL002,M002,\n2026-11-27 09:00:00,转账,妈妈,ma***@example.com,生活费,收入,2000.00,余额,交易成功,AL003,M003,11月生活费\n`,
      bank: `交易日期,交易时间,交易对方,摘要,支出金额,收入金额,余额,交易流水号,交易状态\n2026-11-28,10:05:00,中国移动,手机套餐,39.00,,1261.00,BK001,交易成功\n2026-11-26,16:00:00,校园助管,兼职补贴,,300.00,1300.00,BK002,交易成功\n2026-11-24,18:35:00,大学城理发店,理发,42.00,,1000.00,BK003,交易成功\n`
    };
    const names = { wechat: "微信账单示例.csv", alipay: "支付宝账单示例.csv", bank: "银行卡账单示例.csv" };
    download(names[kind] || "账单示例.csv", "\uFEFF" + (samples[kind] || ""), "text/csv;charset=utf-8");
    toast("示例文件已下载，可直接拖回导入");
  }

  /* ---------------- 全局事件绑定 ---------------- */
  document.addEventListener("click", e => {
    const actionEl = e.target.closest("[data-action]");
    if (!actionEl) return;
    e.preventDefault();
    onAction(actionEl.dataset.action, actionEl);
  });

  document.addEventListener("change", e => {
    if (e.target && e.target.id === "import-input") {
      const files = Array.from(e.target.files || []);
      e.target.value = "";
      if (files.length) handleFiles(files);
    }
    if (e.target && e.target.id === "timetable-input") {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (file) handleTimetableFile(file);
    }
    if (e.target && (e.target.id === "add-images" || e.target.id === "add-camera")) {
      const files = Array.from(e.target.files || []);
      e.target.value = "";
      if (files.length) addImagesToDraft(files);
    }
    if (e.target && (e.target.id === "tx-images" || e.target.id === "tx-camera")) {
      const files = Array.from(e.target.files || []);
      const txId = ui.attachTxId;
      e.target.value = "";
      if (files.length && txId) addImagesToTx(txId, files);
    }
  });

  document.addEventListener("input", e => {
    if (e.target && e.target.id === "search-input") renderSearchResults(e.target.value);
  });

  document.addEventListener("submit", e => e.preventDefault());
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && ui.sheetOpen) closeSheet();
  });

  window.addEventListener("hashchange", () => {
    const route = (location.hash || "#home").replace("#", "");
    const next = ["home", "ledger", "import", "calendar", "debt", "profile"].includes(route) ? route : "home";
    if (next !== ui.route) {
      if (ui.navStack.length && ui.navStack[ui.navStack.length - 1] === next) ui.navStack.pop();
      else ui.navStack = [];
    }
    ui.route = next;
    render();
    window.scrollTo({ top: 0 });
  });

  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    ui.installPrompt = e;
  });

  window.addEventListener("appinstalled", () => { ui.installPrompt = null; toast("轻账已安装到桌面"); });

  window.addEventListener("qz-save-error", () => {
    state = D.load();
    closeSheet();
    render();
    toast("保存失败，已恢复到上次保存的版本；请先导出备份或清理空间", "error");
  });

  window.addEventListener("storage", e => {
    if (!e.key || e.key !== D.STORAGE_KEY || !e.newValue) return;
    try {
      state = D.migrate(JSON.parse(e.newValue));
      closeSheet();
      render();
      toast("另一个页面更新了账本，已同步最新数据");
    } catch (err) {}
  });

  window.addEventListener("error", e => {
    document.body.dataset.jsError = e.message || "unknown";
    console.error("轻账错误：", e.error || e.message);
  });
  window.addEventListener("unhandledrejection", e => {
    document.body.dataset.jsError = (e.reason && e.reason.message) || "promise rejection";
    console.error("轻账异步错误：", e.reason);
  });

  // 定时检查提醒
  setInterval(checkReminder, 30000);
  setTimeout(checkReminder, 2500);

  // PWA
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol) && !params.get("qa")) {
    navigator.serviceWorker.register("sw.js").catch(err => console.warn("Service worker 注册失败", err));
  }
  // 尽量让浏览器不要因为空间紧张自动清理账本
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }

  // 启动
  render();
  if (!state.hasOnboarded) renderOnboarding();
  const deepAction = params.get("action");
  if (deepAction === "add") setTimeout(() => openAddSheet(), 220);
  else if (deepAction === "review") setTimeout(() => openReviewSheet(), 220);
  else if (deepAction === "autofill") setTimeout(() => openAutofillSheet(), 220);
  else if (deepAction === "budget") setTimeout(() => openBudgetSheet(), 220);
  else if (deepAction === "meals") setTimeout(() => openMealsSheet(), 220);
  else if (deepAction === "reminder") setTimeout(() => openReminderSheet(), 220);
})();
