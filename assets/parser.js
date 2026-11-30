/* 轻账 · 账单解析器
   支持：微信支付 CSV、支付宝 CSV（UTF-8/GBK）、银行卡 CSV、Excel .xlsx
   全部在浏览器本地完成，不上传任何文件。
*/
(function () {
  const QZ = (window.QZ = window.QZ || {});

  const ALIAS = {
    date: ["交易时间", "交易日期", "日期", "记账日期", "入账日期", "交易发生时间", "发生时间", "交易日", "账务日期", "记账日"],
    time: ["交易时刻", "交易时分", "时间"],
    amount: ["金额", "交易金额", "金额元", "发生额", "人民币金额", "交易金额元", "收支金额", "交易额"],
    expenseAmount: ["支出金额", "支出", "借方金额", "付款金额", "转出金额", "消费金额", "借方发生额"],
    incomeAmount: ["收入金额", "收入", "贷方金额", "收款金额", "转入金额", "贷方发生额"],
    direction: ["收支", "收/支", "收支类型", "交易方向", "借贷标志", "借贷", "资金方向", "收入支出", "收支标志"],
    merchant: ["交易对方", "对方户名", "商户名称", "收款方", "付款方", "对方名称", "商户", "对方", "交易对象", "对方账户名称"],
    description: ["商品", "商品说明", "商品名称", "摘要", "交易摘要", "用途", "备注", "交易备注", "说明", "附言", "交易内容", "消费场所"],
    type: ["交易类型", "类型", "业务类型", "交易类别", "业务种类"],
    category: ["交易分类", "分类", "消费分类", "交易分类名称"],
    status: ["当前状态", "交易状态", "状态", "交易结果", "处理状态"],
    reference: ["交易单号", "交易订单号", "流水号", "交易流水号", "银行流水号", "订单号", "交易编号", "凭证号", "交易序号"],
    payment: ["支付方式", "收/付款方式", "付款方式", "交易渠道", "卡号", "银行卡号", "交易卡号"],
    balance: ["余额", "账户余额", "交易后余额", "可用余额"],
    note: ["备注"]
  };

  const TRANSFER_WORDS = [
    "转账", "转帐", "红包", "提现", "零钱通", "余额宝", "还款", "信用卡还款", "花呗还款",
    "亲属卡", "资金转入", "资金转出", "转入零钱", "转出零钱", "银行卡转入", "提现到银行卡",
    "余额充值", "零钱充值", "内部转账", "自动转存", "定活互转", "理财赎回", "理财购买", "群收款"
  ];
  const INCOME_WORDS = ["退款", "退货", "工资", "兼职", "奖学金", "助学金", "补贴", "利息", "收益", "红包", "收款", "入账", "转入", "退回"];
  const EXPENSE_WORDS = ["消费", "支付", "付款", "扣款", "转出", "取现", "缴费", "还款", "购买"];
  const FAIL_WORDS = ["交易关闭", "已关闭", "失败", "已撤销", "撤销", "未支付", "等待付款", "已取消", "取消", "已退款", "全额退款", "退回", "过期", "已失效"];
  const SUCCESS_WORDS = ["成功", "已完成", "完成", "已收款", "已存入", "对方已收钱", "已转账", "已到账", "入账"];

  /* ---------- 文本与数字 ---------- */
  function norm(s) {
    return String(s == null ? "" : s)
      .replace(/^\uFEFF/, "")
      .replace(/[\s\u3000]/g, "")
      .replace(/[：:（）()【】\[\]]/g, "")
      .toLowerCase();
  }
  function cleanText(s) {
    return String(s == null ? "" : s).replace(/\uFEFF/g, "").replace(/\r/g, "").trim();
  }
  function isBlank(v) {
    const s = cleanText(v);
    return !s || s === "/" || s === "-" || s === "—" || s === "无";
  }
  function parseAmount(v) {
    if (v == null) return NaN;
    if (typeof v === "number") return v;
    let s = cleanText(v).replace(/[¥￥,，\s]/g, "").replace(/元$/, "");
    if (!s) return NaN;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/^-/.test(s)) { neg = true; s = s.replace(/^-+/, ""); }
    if (/^\+/.test(s)) s = s.replace(/^\+/, "");
    s = s.replace(/[^\d.]/g, "");
    if (!s || s === ".") return NaN;
    const n = Number(s);
    if (!isFinite(n)) return NaN;
    return neg ? -n : n;
  }
  function pad2(n) { return String(n).padStart(2, "0"); }
  function dateKey(d) {
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function localISO(d) {
    return dateKey(d) + "T" + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
  }
  function parseDateValue(v, timeValue) {
    if (v == null || v === "") return null;
    let s = cleanText(v);
    if (timeValue && !/[:：]\d/.test(s)) {
      const t = cleanText(timeValue);
      if (t) s += " " + t;
    }
    // Excel 序列日期（含小数时间）
    if (/^\d{4,5}(\.\d+)?$/.test(s)) {
      const serial = Number(s);
      if (serial > 20000 && serial < 80000) {
        const ms = Math.round(serial * 86400000);
        const d = new Date(Date.UTC(1899, 11, 30) + ms);
        return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
      }
    }
    // 20261130 / 202611301230
    if (/^\d{8}$/.test(s)) {
      const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8);
      const dt = new Date(y, m - 1, d);
      if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) return dt;
    }
    s = s.replace(/[年月]/g, "-").replace(/日/g, " ").replace(/\//g, "-").replace(/\./g, "-").replace(/T/g, " ");
    s = s.replace(/\s+/g, " ").trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (!m) {
      // 银行偶见 30/11/2026
      m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
      if (m) {
        const dt = new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
        return isNaN(dt.getTime()) ? null : dt;
      }
      return null;
    }
    const dt = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    if (dt.getFullYear() !== +m[1] || dt.getMonth() !== +m[2] - 1 || dt.getDate() !== +m[3]) return null;
    return dt;
  }

  /* ---------- 编码与 CSV ---------- */
  function decodeBuffer(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "UTF-8" };
    }
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), encoding: "UTF-16LE" };
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return { text: new TextDecoder("utf-16be").decode(bytes.subarray(2)), encoding: "UTF-16BE" };
    }
    try {
      return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" };
    } catch (e) {
      try {
        return { text: new TextDecoder("gbk").decode(bytes), encoding: "GBK" };
      } catch (e2) {
        return { text: new TextDecoder("utf-8").decode(bytes), encoding: "UTF-8" };
      }
    }
  }

  function detectDelimiter(text) {
    const sample = text.split(/\r?\n/).slice(0, 45);
    let best = ",", bestScore = -1;
    for (const d of [",", "\t", ";"]) {
      let score = 0;
      for (const line of sample) {
        if (!line || /^\s*$/.test(line)) continue;
        const count = (line.match(new RegExp("\\" + d, "g")) || []).length;
        if (count > 0) score += count;
      }
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  }

  function parseCSV(text, delimiter) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    const d = delimiter || ",";
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; }
          else inQuotes = false;
        } else cell += ch;
      } else {
        if (ch === '"' && cell === "") inQuotes = true;
        else if (ch === d) { row.push(cell); cell = ""; }
        else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
        else if (ch === "\r") {
          if (text[i + 1] === "\n") i++;
          row.push(cell); rows.push(row); row = []; cell = "";
        } else cell += ch;
      }
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => cleanText(c) !== ""));
  }

  /* ---------- 表头识别 ---------- */
  function buildHeaderMap(headerRow) {
    const normed = headerRow.map(norm);
    const map = {};
    for (const field of Object.keys(ALIAS)) {
      const aliases = ALIAS[field].map(norm);
      for (let i = 0; i < normed.length; i++) {
        if (!normed[i]) continue;
        if (aliases.includes(normed[i])) { map[field] = i; break; }
      }
    }
    return map;
  }
  function headerScore(row) {
    const map = buildHeaderMap(row);
    let score = 0;
    if ("date" in map) score += 3;
    if ("amount" in map) score += 2;
    if ("expenseAmount" in map || "incomeAmount" in map) score += 2;
    if ("direction" in map) score += 2;
    if ("merchant" in map) score += 1;
    if ("description" in map) score += 1;
    if ("status" in map) score += 1;
    if ("reference" in map) score += 1;
    return score;
  }
  function findHeader(rows) {
    let best = -1, bestScore = 0, bestMap = null;
    const limit = Math.min(rows.length, 60);
    for (let i = 0; i < limit; i++) {
      const row = rows[i];
      if (!row || row.length < 2) continue;
      const s = headerScore(row);
      if (s > bestScore) { best = i; bestScore = s; bestMap = buildHeaderMap(row); }
    }
    if (best < 0 || bestScore < 5 || !("date" in bestMap) || (!("amount" in bestMap) && !("expenseAmount" in bestMap) && !("incomeAmount" in bestMap))) {
      return null;
    }
    return { index: best, map: bestMap, headers: rows[best] };
  }

  function detectPlatform(filename, text, headers) {
    const f = (filename || "").toLowerCase();
    const t = (text || "").slice(0, 5000);
    const hn = (headers || []).map(norm);
    if (/微信|wechat|weixin/.test(f) || /微信支付账单|微信昵称|微信支付/.test(t) || (hn.includes("商户单号") && hn.includes("交易单号"))) return "wechat";
    if (/支付宝|alipay/.test(f) || /支付宝|alipay/i.test(t) || (hn.includes("交易订单号") && hn.includes("商家订单号"))) return "alipay";
    return "bank";
  }

  /* ---------- 记录标准化 ---------- */
  function getCell(row, map, field) {
    const i = map[field];
    return i == null ? "" : cleanText(row[i]);
  }
  function isTransferText(text) {
    const t = String(text || "");
    if (/话费|流量|手机充值|油卡|公交卡|校园卡充值|饭卡充值/.test(t)) return false;
    if (/收益|利息|退款|退货/.test(t)) return false;
    return TRANSFER_WORDS.some(w => t.indexOf(w) >= 0);
  }
  function inferDirection(row, map, amount) {
    const raw = getCell(row, map, "direction");
    const r = norm(raw);
    if (r) {
      if (/支出|付款|转出|借|debit|付/.test(r) && !/收入|收款|转入|贷|credit/.test(r)) return { dir: "expense", raw };
      if (/收入|收款|转入|贷|credit|收/.test(r) && !/支出|付款|转出|借|debit/.test(r)) return { dir: "income", raw };
      if (/不计|中性|其他|\//.test(r)) return { dir: "neutral", raw };
    }
    const exp = parseAmount(getCell(row, map, "expenseAmount"));
    const inc = parseAmount(getCell(row, map, "incomeAmount"));
    if (isFinite(exp) && Math.abs(exp) > 0) return { dir: "expense", raw: exp > 0 ? "支出" : "收入" };
    if (isFinite(inc) && Math.abs(inc) > 0) return { dir: inc < 0 ? "expense" : "income", raw: inc > 0 ? "收入" : "支出" };
    if (isFinite(amount) && amount < 0) return { dir: "expense", raw: "负数金额" };
    const typeText = getCell(row, map, "type") + " " + getCell(row, map, "merchant") + " " + getCell(row, map, "description");
    if (INCOME_WORDS.some(w => typeText.indexOf(w) >= 0)) return { dir: "income", raw: "关键词" };
    if (EXPENSE_WORDS.some(w => typeText.indexOf(w) >= 0)) return { dir: "expense", raw: "关键词" };
    return { dir: "unknown", raw: "" };
  }
  function amountFromRow(row, map) {
    const direct = parseAmount(getCell(row, map, "amount"));
    if (isFinite(direct)) return direct;
    const exp = parseAmount(getCell(row, map, "expenseAmount"));
    if (isFinite(exp)) return Math.abs(exp);
    const inc = parseAmount(getCell(row, map, "incomeAmount"));
    if (isFinite(inc)) return Math.abs(inc);
    return NaN;
  }
  function statusInfo(rawStatus, direction) {
    const s = cleanText(rawStatus);
    if (!s) return { exclude: false, reason: "", pending: false };
    if (/退款|退货/.test(s) && direction === "income") return { exclude: false, reason: "", pending: false };
    if (FAIL_WORDS.some(w => s.indexOf(w) >= 0)) return { exclude: true, reason: s, pending: false };
    if (SUCCESS_WORDS.some(w => s.indexOf(w) >= 0)) return { exclude: false, reason: "", pending: false };
    return { exclude: false, reason: "", pending: true };
  }
  function cleanMerchant(v) {
    let s = cleanText(v).replace(/\s+/g, " ");
    if (/^(商户消费|扫码付款|付款|消费|其他)$/.test(s)) return "";
    return s;
  }

  function parseRows(rows, meta) {
    const found = findHeader(rows);
    if (!found) {
      throw new Error("没有找到可识别的账单表头。请确认文件包含“交易时间 / 金额”等列，或先导出为 CSV。");
    }
    const map = found.map;
    const platform = meta.platform || "bank";
    const warnings = [];
    const txs = [];
    let skipped = 0, excluded = 0, unknownDirection = 0;
    const seenRows = new Set();

    for (let i = found.index + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length < 2) continue;
      const joined = row.join("");
      if (!joined.trim()) continue;
      if (/^(合计|小计|总计|共\s*\d+\s*笔|说明|备注[:：])/.test(cleanText(row[0]))) continue;
      const dateRaw = getCell(row, map, "date");
      if (!dateRaw) { skipped++; continue; }
      const dt = parseDateValue(dateRaw, getCell(row, map, "time"));
      if (!dt) { skipped++; continue; }
      let amount = amountFromRow(row, map);
      if (!isFinite(amount) || amount === 0) { skipped++; continue; }
      amount = Math.abs(Math.round(amount * 100) / 100);
      if (amount > 10000000) { skipped++; continue; }

      const direction = inferDirection(row, map, parseAmount(getCell(row, map, "amount")));
      let dir = direction.dir;
      if (dir === "unknown") { dir = "expense"; unknownDirection++; }
      const typeRaw = getCell(row, map, "type");
      const merchantRaw = getCell(row, map, "merchant");
      const descRaw = getCell(row, map, "description");
      const noteRaw = getCell(row, map, "note");
      const paymentRaw = getCell(row, map, "payment");
      const categoryRaw = getCell(row, map, "category");
      const statusRaw = getCell(row, map, "status");
      const refRaw = getCell(row, map, "reference");

      let merchant = cleanMerchant(merchantRaw);
      if (!merchant) {
        const d = cleanMerchant(descRaw);
        merchant = d ? d.split(/[，,；;|]/)[0].slice(0, 36) : (typeRaw || "未知商户");
      }
      let description = cleanText(descRaw);
      if (cleanText(noteRaw) && cleanText(noteRaw) !== description) {
        description = description ? description + " · " + cleanText(noteRaw) : cleanText(noteRaw);
      }
      if (description === merchant) description = "";

      const combined = [typeRaw, merchantRaw, descRaw, noteRaw, paymentRaw, categoryRaw].join(" ");
      let type = dir === "income" ? "income" : "expense";
      if (isTransferText(combined) || dir === "neutral") type = "transfer";
      // “退款”等收入优先于转账判断
      if (dir === "income" && /退款|退货|收益|利息/.test(combined)) type = "income";

      const st = statusInfo(statusRaw, dir);
      if (st.exclude) { excluded++; continue; }

      const iso = localISO(dt);
      const reference = refRaw && refRaw !== "/" ? refRaw : "";
      const dedupeKey = reference
        ? platform + "|" + reference
        : platform + "|" + iso.slice(0, 16) + "|" + amount.toFixed(2) + "|" + norm(merchant) + "|" + type;
      if (seenRows.has(dedupeKey)) { skipped++; continue; }
      seenRows.add(dedupeKey);

      const raw = {};
      found.headers.forEach((h, idx) => {
        const key = cleanText(h);
        const val = cleanText(row[idx]);
        if (key && val) raw[key] = val.length > 160 ? val.slice(0, 160) : val;
      });

      txs.push({
        date: iso,
        amount,
        direction: dir,
        type,
        merchant: merchant.slice(0, 48),
        description: description.slice(0, 180),
        categoryHint: categoryRaw,
        status: "pending",
        exclude: false,
        needsReview: st.pending || dir === "unknown" || type === "transfer",
        rawStatus: statusRaw,
        paymentMethod: paymentRaw,
        reference,
        dedupeKey,
        raw,
        source: platform,
        parserWarning: dir === "unknown" ? "收支方向未识别，按支出导入" : ""
      });
    }

    if (!txs.length) {
      throw new Error("表头识别成功，但没有读到有效记录。可能是文件被加密、为空，或金额列格式不受支持。");
    }
    if (unknownDirection) warnings.push(unknownDirection + " 笔记录的收支方向无法确定，暂按支出处理，请核对。");
    if (skipped) warnings.push("跳过了 " + skipped + " 行无效/重复数据。");
    if (excluded) warnings.push("过滤了 " + excluded + " 笔失败、关闭或已退款的交易。");

    const dates = txs.map(t => t.date).sort();
    return {
      platform,
      filename: meta.filename || "",
      encoding: meta.encoding || "",
      headers: found.headers.map(cleanText).filter(Boolean),
      transactions: txs,
      warnings,
      meta: {
        title: meta.title || "",
        period: meta.period || "",
        dateFrom: dates[0] || "",
        dateTo: dates[dates.length - 1] || "",
        totalRows: rows.length
      }
    };
  }

  function extractMeta(rows, headerIndex) {
    let title = "", period = "";
    const pre = rows.slice(0, Math.max(0, headerIndex)).map(r => r.join(" ").trim()).filter(Boolean);
    if (pre.length) title = pre[0].slice(0, 80);
    const all = pre.join(" ");
    const m = all.match(/(?:起始|开始)?(?:时间|日期)[:：]?\s*\[?([0-9年月日\-/.]+\s*[0-9:]*)\]?\s*(?:至|到|-|~)\s*\[?([0-9年月日\-/.]+\s*[0-9:]*)\]?/);
    if (m) period = m[1] + " 至 " + m[2];
    return { title, period };
  }

  /* ---------- XLSX ---------- */
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("当前浏览器不支持 Excel 解析，请将文件另存为 CSV 后导入。");
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzip(buffer) {
    const buf = new Uint8Array(buffer);
    const dv = new DataView(buffer);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Excel 文件结构异常，无法读取。");
    const count = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true);
      const compSize = dv.getUint32(off + 20, true);
      const nameLen = dv.getUint16(off + 28, true);
      const extraLen = dv.getUint16(off + 30, true);
      const commentLen = dv.getUint16(off + 32, true);
      const localOff = dv.getUint32(off + 42, true);
      const name = new TextDecoder("utf-8").decode(buf.subarray(off + 46, off + 46 + nameLen));
      if (dv.getUint32(localOff, true) === 0x04034b50) {
        const lNameLen = dv.getUint16(localOff + 26, true);
        const lExtraLen = dv.getUint16(localOff + 28, true);
        const dataOff = localOff + 30 + lNameLen + lExtraLen;
        const comp = buf.subarray(dataOff, dataOff + compSize);
        if (method === 0) files[name] = comp;
        else if (method === 8) files[name] = await inflateRaw(comp);
      }
      off += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  function xmlText(xml) {
    return new TextDecoder("utf-8").decode(xml);
  }
  function colIndex(ref) {
    const m = String(ref || "").match(/^([A-Z]+)/i);
    if (!m) return 0;
    let n = 0;
    for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }
  function textOf(el) {
    if (!el) return "";
    const ts = el.getElementsByTagName("t");
    if (ts.length) {
      let s = "";
      for (const t of ts) s += t.textContent || "";
      return s;
    }
    return el.textContent || "";
  }

  async function parseXlsx(buffer) {
    const files = await unzip(buffer);
    const parser = new DOMParser();
    let shared = [];
    if (files["xl/sharedStrings.xml"]) {
      const doc = parser.parseFromString(xmlText(files["xl/sharedStrings.xml"]), "application/xml");
      shared = Array.from(doc.getElementsByTagName("si")).map(textOf);
    }
    let sheetPath = "xl/worksheets/sheet1.xml";
    try {
      if (files["xl/workbook.xml"] && files["xl/_rels/workbook.xml.rels"]) {
        const wb = parser.parseFromString(xmlText(files["xl/workbook.xml"]), "application/xml");
        const sheet = wb.getElementsByTagName("sheet")[0];
        const rid = sheet && (sheet.getAttribute("r:id") || sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id"));
        if (rid) {
          const rels = parser.parseFromString(xmlText(files["xl/_rels/workbook.xml.rels"]), "application/xml");
          for (const rel of rels.getElementsByTagName("Relationship")) {
            if (rel.getAttribute("Id") === rid) {
              let target = rel.getAttribute("Target") || "";
              if (target.charAt(0) === "/") sheetPath = target.slice(1);
              else sheetPath = "xl/" + target.replace(/^\.\//, "");
              break;
            }
          }
        }
      }
    } catch (e) { /* 回退到 sheet1 */ }
    if (!files[sheetPath]) {
      sheetPath = Object.keys(files).find(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)) || "";
    }
    if (!sheetPath || !files[sheetPath]) throw new Error("Excel 中没有找到工作表。");
    const doc = parser.parseFromString(xmlText(files[sheetPath]), "application/xml");
    const rows = [];
    for (const r of Array.from(doc.getElementsByTagName("row"))) {
      const row = [];
      for (const c of Array.from(r.getElementsByTagName("c"))) {
        const idx = colIndex(c.getAttribute("r"));
        const t = c.getAttribute("t");
        let val = "";
        if (t === "inlineStr") val = textOf(c.getElementsByTagName("is")[0]);
        else {
          const v = c.getElementsByTagName("v")[0];
          val = v ? (v.textContent || "") : "";
          if (t === "s") val = shared[Number(val)] != null ? shared[Number(val)] : "";
          else if (t === "b") val = val === "1" ? "是" : "否";
        }
        while (row.length < idx) row.push("");
        row[idx] = val;
      }
      rows.push(row);
    }
    return rows.filter(r => r.some(c => cleanText(c) !== ""));
  }

  /* ---------- 对外接口 ---------- */
  async function parseFile(file) {
    if (!file) throw new Error("没有选择文件。");
    if (file.size > 30 * 1024 * 1024) throw new Error("文件超过 30MB，请先拆分后再导入。");
    const name = file.name || "账单";
    const ext = (name.split(".").pop() || "").toLowerCase();
    let rows, encoding, textForPlatform = "";
    if (ext === "xlsx" || ext === "xlsm") {
      rows = await parseXlsx(await file.arrayBuffer());
      encoding = "XLSX";
    } else if (ext === "xls") {
      throw new Error("暂不支持旧版 .xls，请在 Excel/WPS 中另存为 .xlsx 或 CSV。");
    } else {
      const decoded = decodeBuffer(await file.arrayBuffer());
      encoding = decoded.encoding;
      textForPlatform = decoded.text;
      const delimiter = detectDelimiter(decoded.text);
      rows = parseCSV(decoded.text, delimiter);
    }
    const found = findHeader(rows);
    const headers = found ? found.headers : (rows[0] || []);
    const platform = detectPlatform(name, textForPlatform, headers);
    const meta = found ? extractMeta(rows, found.index) : { title: "", period: "" };
    return parseRows(rows, {
      filename: name,
      encoding,
      platform,
      title: meta.title,
      period: meta.period
    });
  }

  QZ.parser = {
    parseFile,
    parseCSV,
    parseXlsx,
    parseDateValue,
    parseAmount,
    decodeBuffer,
    detectDelimiter,
    findHeader,
    detectPlatform,
    parseRows,
    isTransferText,
    norm
  };
})();
