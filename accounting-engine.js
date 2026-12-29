// accounting-engine.js — Бэлэн Хүснэгт: Нягтлан Бодох Бүртгэл, Татвар, НДШ, Тулгалт ба Баримт Хэвлэх Модуль
(function (global) {
  "use strict";

  const DEFAULT_ACCOUNT_MAP = {
    cash: "1101",
    bank: "1201",
    receivable: "1401",
    inventory: "1501",
    vatPayable: "2101",
    vatReceivable: "1405",
    payrollPayable: "2105",
    pitPayable: "2102",
    ndshPayable: "2103",
    customerAdvance: "2201",
    salesRevenue: "4401",
    cogs: "5001",
    bankFee: "6001",
    payrollExp: "6002",
    ndshExp: "6003",
    fxDiff: "6009"
  };

  let activeSubTab = "settings";

  function getStateRef() {
    return global.state && typeof global.state === "object" ? global.state : {};
  }

  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getCurrentMonthKey() {
    return document.getElementById("fltMonth")?.value || new Date().toISOString().slice(0, 7);
  }

  function getActorName() {
    return typeof global.getCurrentActorLabel === "function" ? global.getCurrentActorLabel() : "admin";
  }

  function readLocalOrgSettings(st) {
    try {
      const key =
        typeof global.getStorageKey === "function"
          ? global.getStorageKey()
          : `belen_sales_payroll_v13_${(st && st.currentOrgId) || "org_default_v1"}`;
      const raw = localStorage.getItem(key);
      if (!raw || !raw.trim().startsWith("{")) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.org_settings === "object" ? parsed.org_settings : {};
    } catch (_) {
      return {};
    }
  }

  function getOrgAccountingSettings() {
    const st = getStateRef();
    const localOrg = readLocalOrgSettings(st);
    const rawOrg = st.org_settings && typeof st.org_settings === "object" ? st.org_settings : {};
    const org = { ...localOrg, ...rawOrg };
    const costMethod = org.cost_method === "FIFO" ? "FIFO" : "WEIGHTED_AVG";
    const vatRate = Number.isFinite(Number(org.default_vat_rate)) ? Number(org.default_vat_rate) : 10;
    const empNdshRate = Number.isFinite(Number(org.employee_ndsh_rate)) ? Number(org.employee_ndsh_rate) : 11.5;
    const orgNdshRate = Number.isFinite(Number(org.employer_ndsh_rate)) ? Number(org.employer_ndsh_rate) : 12.5;
    const closedMonths = Array.isArray(org.closed_months)
      ? org.closed_months.slice()
      : st.closedMonths && typeof st.closedMonths === "object"
        ? Object.keys(st.closedMonths).filter((k) => Boolean(st.closedMonths[k]))
        : [];
    const closeLogs = Array.isArray(org.close_logs) ? org.close_logs.slice() : [];
    return {
      vat_registered: org.vat_registered !== false,
      default_vat_rate: vatRate,
      cost_method: costMethod,
      employee_ndsh_rate: empNdshRate,
      employer_ndsh_rate: orgNdshRate,
      org_name: org.org_name || org.companyName || "Бэлэн Хүснэгт ХХК",
      org_reg: org.org_reg || "",
      closed_months: Array.from(new Set(closedMonths)).sort(),
      close_logs: closeLogs,
      include_inventory_journal: Boolean(org.include_inventory_journal),
      include_opening_inventory: Boolean(org.include_opening_inventory),
      accountMap: { ...DEFAULT_ACCOUNT_MAP, ...(st.accountMap || {}), ...(org.accountMap || {}) }
    };
  }

  function setOrgAccountingSettings(patch = {}) {
    const st = getStateRef();
    const nextSettings = {
      ...(st.org_settings && typeof st.org_settings === "object" ? st.org_settings : {}),
      ...(patch && typeof patch === "object" ? patch : {})
    };
    if ("include_inventory_journal" in patch) nextSettings.include_inventory_journal = Boolean(patch.include_inventory_journal);
    if ("include_opening_inventory" in patch) nextSettings.include_opening_inventory = Boolean(patch.include_opening_inventory);

    st.org_settings = nextSettings;
    if (global.state && typeof global.state === "object") global.state.org_settings = nextSettings;
    if (st.org && typeof st.org === "object") Object.assign(st.org, nextSettings);
    if (patch && patch.accountMap) {
      st.accountMap = { ...(st.accountMap || {}), ...patch.accountMap };
      if (st.org && typeof st.org === "object") st.org.accountMap = { ...(st.org.accountMap || {}), ...patch.accountMap };
    }

    const storageKey =
      typeof global.getStorageKey === "function"
        ? global.getStorageKey()
        : `belen_sales_payroll_v13_${(st && st.currentOrgId) || "org_default_v1"}`;

    if (typeof global.saveState === "function") global.saveState();
    if (typeof global.scheduleCloudSave === "function") global.scheduleCloudSave();
    if (typeof global.renderAll === "function") global.renderAll();
    else renderAccountingTab();

    try {
      const raw = localStorage.getItem(storageKey);
      if (raw && raw.trim().startsWith("{")) {
        const parsed = JSON.parse(raw);
        parsed.org_settings = { ...(parsed.org_settings || {}), ...nextSettings };
        parsed.updatedAt = Date.now();
        localStorage.setItem(storageKey, JSON.stringify(parsed));
      }
    } catch (_) {}
    return global.AccountingEngine.getOrgAccountingSettings();
  }

  function updateAccountCode(key, val) {
    const cfg = getOrgAccountingSettings();
    setOrgAccountingSettings({ accountMap: { ...cfg.accountMap, [key]: String(val || "").trim() || DEFAULT_ACCOUNT_MAP[key] } });
  }

  function isPeriodClosed(monthOrDate) {
    const m = String(monthOrDate || "").slice(0, 7);
    return m ? getOrgAccountingSettings().closed_months.includes(m) : false;
  }

  function toggleClosePeriod(monthKey, forceClose = null) {
    const m = String(monthKey || "").slice(0, 7);
    if (!m) return;
    const st = getStateRef();
    const cfg = getOrgAccountingSettings();
    const exists = cfg.closed_months.includes(m);
    const nextClose = forceClose === null ? !exists : Boolean(forceClose);
    const nextList = nextClose ? Array.from(new Set([...cfg.closed_months, m])).sort() : cfg.closed_months.filter((x) => x !== m);
    const tb = buildTrialBalance(m);
    const logEntry = {
      month: m,
      action: nextClose ? "CLOSED" : "OPENED",
      at: new Date().toISOString().replace("T", " ").slice(0, 16),
      by: getActorName(),
      trialBalanced: tb.balanced,
      diff: tb.diff
    };
    st.org_settings = { ...(st.org_settings || {}), closed_months: nextList, close_logs: [logEntry, ...cfg.close_logs].slice(0, 100) };
    if (typeof global.saveState === "function") global.saveState();
    if (typeof global.scheduleCloudSave === "function") global.scheduleCloudSave();
    if (typeof global.renderAll === "function") global.renderAll();
    else renderAccountingTab();
    if (typeof global.showToast === "function") {
      global.showToast(nextClose ? `${m} сар нягтлангийн хувьд түгжигдлээ.` : `${m} сарын түгжээ нээгдлээ.`);
    }
  }

  function computeProductValuation(productId, branchFilter = "", method = null) {
    const st = getStateRef();
    const cfg = getOrgAccountingSettings();
    const mode = method || cfg.cost_method;
    const allMoves = typeof global.getActiveInventoryMovements === "function" ? global.getActiveInventoryMovements() : st.inventoryMovements || [];
    const moves = allMoves
      .filter((m) => m && m.productId === productId && (!branchFilter || m.branch === branchFilter))
      .slice()
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));

    let qty = 0, avgCost = 0, cogs = 0;
    const fifoLayers = [];
    for (const m of moves) {
      const q = Number(m.qty) || 0;
      const uPrice = Math.max(0, Number(m.unitPrice) || 0);
      if (q > 0) {
        qty += q;
        fifoLayers.push({ qty: q, unitCost: uPrice });
        const sumQty = fifoLayers.reduce((s, l) => s + l.qty, 0);
        const sumVal = fifoLayers.reduce((s, l) => s + l.qty * l.unitCost, 0);
        avgCost = sumQty > 0 ? sumVal / sumQty : uPrice;
      } else if (q < 0) {
        let need = Math.abs(q);
        if (mode === "FIFO") {
          while (need > 0 && fifoLayers.length > 0) {
            const head = fifoLayers[0];
            const take = Math.min(head.qty, need);
            cogs += take * head.unitCost;
            head.qty -= take;
            need -= take;
            if (head.qty <= 0) fifoLayers.shift();
          }
          if (need > 0) cogs += need * avgCost;
        } else {
          cogs += need * avgCost;
          while (need > 0 && fifoLayers.length > 0) {
            const head = fifoLayers[0];
            const take = Math.min(head.qty, need);
            head.qty -= take;
            need -= take;
            if (head.qty <= 0) fifoLayers.shift();
          }
        }
        qty += q;
      }
    }
    const fifoVal = fifoLayers.reduce((s, l) => s + l.qty * l.unitCost, 0);
    return { qty, avgCost: Math.round(avgCost), cogs: Math.round(cogs), invValue: mode === "FIFO" ? Math.round(fifoVal) : Math.round(Math.max(0, qty) * avgCost), method: mode };
  }

  function getActiveSales() {
    const st = getStateRef();
    return typeof global.getActiveSalesTx === "function" ? global.getActiveSalesTx() : (st.salesTx || []).filter((x) => !x?.is_deleted);
  }

  function getActiveCash() {
    const st = getStateRef();
    return typeof global.getActiveCashTx === "function" ? global.getActiveCashTx() : (st.cashTx || []).filter((x) => !x?.is_deleted);
  }

  function buildJournalEntries(monthPrefix = "") {
    const cfg = getOrgAccountingSettings();
    const acc = cfg.accountMap;
    const inMonth = (d) => !monthPrefix || String(d || "").startsWith(monthPrefix);
    const sales = getActiveSales().filter((s) => inMonth(s.date));
    const cash = getActiveCash().filter((c) => inMonth(c.date));
    const entries = [];

    const pushLine = (date, doc, desc, debitAcc, creditAcc, amount) => {
      const amt = Math.round(Number(amount) || 0);
      if (amt > 0) entries.push({ date: date || "", doc: doc || "", desc: desc || "", debitAcc, creditAcc, amount: amt });
    };

    for (const s of sales) {
      const total = Number(s.amount) || 0;
      const vatRate = cfg.vat_registered && s.hasVat !== false ? cfg.default_vat_rate / 100 : 0;
      const net = vatRate > 0 ? Math.round(total / (1 + vatRate)) : total;
      const vat = Math.max(0, total - net);
      const debitAcc = s.payType === "Зээл" ? acc.receivable : s.payType === "Бэлэн" ? acc.cash : acc.bank;
      pushLine(s.date, s.doc || s.id, `Борлуулалт: ${s.customer || ""}`, debitAcc, acc.salesRevenue, net);
      if (vat > 0) pushLine(s.date, s.doc || s.id, `НӨАТ (${cfg.default_vat_rate}%): ${s.doc || s.id}`, debitAcc, acc.vatPayable, vat);
    }

    for (const c of cash) {
      if (c.sourceSaleId) continue;
      if (c.type === "Орлого") {
        const dr = c.account === "Бэлэн" ? acc.cash : acc.bank;
        const cr = /урьдчилгаа|аванз|advance/i.test(String(c.desc || "")) ? acc.customerAdvance : acc.receivable;
        pushLine(c.date, c.id, c.desc || "Касс/Банк орлого", dr, cr, c.amount);
      } else {
        const cr = c.account === "Бэлэн" ? acc.cash : acc.bank;
        const dr = c.debitAccount || acc.bankFee || "6001";
        pushLine(c.date, c.id, c.desc || "Зарлага", dr, cr, c.amount);
      }
    }

    return entries.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  function buildTrialBalance(monthPrefix = "") {
    const entries = buildJournalEntries(monthPrefix);
    const map = new Map();
    const ensure = (code) => {
      if (!map.has(code)) map.set(code, { account: code, debit: 0, credit: 0 });
      return map.get(code);
    };
    for (const e of entries) {
      ensure(e.debitAcc).debit += e.amount;
      ensure(e.creditAcc).credit += e.amount;
    }
    const rows = [...map.values()].sort((a, b) => a.account.localeCompare(b.account));
    const debitTotal = rows.reduce((s, r) => s + r.debit, 0);
    const creditTotal = rows.reduce((s, r) => s + r.credit, 0);
    return { rows, debitTotal, creditTotal, diff: debitTotal - creditTotal, balanced: debitTotal === creditTotal };
  }

  function buildLedgerForAccount(accountCode, monthPrefix = "") {
    const acc = String(accountCode || "").trim();
    if (!acc) return [];
    return buildJournalEntries(monthPrefix).filter((e) => e.debitAcc === acc || e.creditAcc === acc);
  }

  function detectDuplicates(monthPrefix = "") {
    const inMonth = (d) => !monthPrefix || String(d || "").startsWith(monthPrefix);
    const seen = new Map();
    const dups = [];
    for (const s of getActiveSales().filter((x) => inMonth(x.date))) {
      const key = `${s.date}|${Math.round(Number(s.amount) || 0)}|${String(s.customer || "").trim().toLowerCase()}`;
      if (seen.has(key)) dups.push({ firstDoc: seen.get(key), dupDoc: s.doc || s.id, date: s.date, amount: s.amount, customer: s.customer });
      else seen.set(key, s.doc || s.id);
    }
    return dups;
  }

  function runPreCloseChecklist(monthPrefix = "") {
    const st = getStateRef();
    const inMonth = (d) => !monthPrefix || String(d || "").startsWith(monthPrefix);
    const sales = getActiveSales().filter((s) => inMonth(s.date));
    const dupSales = detectDuplicates(monthPrefix);
    const integrity = typeof global.runMonthEndIntegrityCheck === "function" ? global.runMonthEndIntegrityCheck(monthPrefix) : { orphanActiveCashCount: 0, orphanActiveMovesCount: 0 };
    const moves = typeof global.getActiveInventoryMovements === "function" ? global.getActiveInventoryMovements() : st.inventoryMovements || [];
    const tb = buildTrialBalance(monthPrefix);
    return {
      unrecSales: sales.filter((s) => !s.reconciled && s.payType !== "Зээл").length,
      missingDoc: sales.filter((s) => !String(s.doc || "").trim()).length,
      duplicateCount: dupSales.length,
      zeroCostIn: moves.filter((m) => inMonth(m.date) && Number(m.qty) > 0 && !(Number(m.unitPrice) > 0)).length,
      orphanCash: integrity.orphanActiveCashCount || 0,
      orphanMoves: integrity.orphanActiveMovesCount || 0,
      trialBalanced: tb.balanced,
      trialDiff: tb.diff
    };
  }

  function buildArAging() {
    const today = new Date();
    const todayMs = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const buckets = { d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0, total: 0 };
    const rows = [];
    for (const s of getActiveSales()) {
      const rem = Math.max(0, (Number(s.amount) || 0) - (Number(s.paid) || 0));
      if (rem <= 0) continue;
      const d = new Date(s.date || today.toISOString().slice(0, 10));
      const days = Math.max(0, Math.floor((todayMs - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000));
      let bucket = "0–30 хоног";
      if (days <= 30) buckets.d0_30 += rem;
      else if (days <= 60) { buckets.d31_60 += rem; bucket = "31–60 хоног"; }
      else if (days <= 90) { buckets.d61_90 += rem; bucket = "61–90 хоног"; }
      else { buckets.d90_plus += rem; bucket = "90+ хоног"; }
      buckets.total += rem;
      rows.push({ id: s.id, date: s.date, doc: s.doc || s.id, customer: s.customer || "—", rem, days, bucket });
    }
    return { buckets, rows };
  }

  function buildVatReport(monthPrefix = "") {
    const cfg = getOrgAccountingSettings();
    const inMonth = (d) => !monthPrefix || String(d || "").startsWith(monthPrefix);
    const vatRate = cfg.default_vat_rate / 100;
    let grossSales = 0, netSales = 0, salesVat = 0;
    for (const s of getActiveSales().filter((x) => inMonth(x.date))) {
      const total = Number(s.amount) || 0;
      const isVat = cfg.vat_registered && s.hasVat !== false;
      const net = isVat ? Math.round(total / (1 + vatRate)) : total;
      grossSales += total;
      netSales += net;
      salesVat += isVat ? Math.max(0, total - net) : 0;
    }
    return { grossSales, netSales, salesVat, purchaseTotal: 0, purchaseVat: 0, netPayableVat: salesVat };
  }

  function buildPayrollTaxReports(monthPrefix = "") {
    const cfg = getOrgAccountingSettings();
    const st = getStateRef();
    const rows = typeof global.getCurrentMonthPayrollRows === "function" ? global.getCurrentMonthPayrollRows() || [] : [];
    const totals = rows.reduce((a, r) => {
      const gross = Number(r.grossWithOt ?? r.gross) || 0;
      const empNdsh = Number(r.ndsh) || Math.round(gross * (cfg.employee_ndsh_rate / 100));
      const orgNdsh = Math.round(gross * (cfg.employer_ndsh_rate / 100));
      const pit = Number(r.hhoat) || Math.round(Math.max(0, gross - empNdsh) * 0.1);
      a.gross += gross; a.empNdsh += empNdsh; a.orgNdsh += orgNdsh; a.pit += pit;
      return a;
    }, { gross: 0, empNdsh: 0, orgNdsh: 0, pit: 0 });
    return { empRatePct: cfg.employee_ndsh_rate, orgRatePct: cfg.employer_ndsh_rate, totals, st };
  }

  function downloadCsv(filename, lines) {
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
  }

  function exportJournalCSV(m = getCurrentMonthKey()) {
    const lines = ["Огноо,Баримт,Утга,Дт,Кт,Дүн"];
    buildJournalEntries(m).forEach((e) => lines.push([e.date, e.doc, e.desc, e.debitAcc, e.creditAcc, e.amount].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")));
    downloadCsv(`journal_${m}.csv`, lines);
  }

  function exportTrialBalanceCSV(m = getCurrentMonthKey()) {
    const tb = buildTrialBalance(m);
    const lines = ["Данс,Дебет,Кредит", ...tb.rows.map((r) => `${r.account},${r.debit},${r.credit}`), `НИЙТ,${tb.debitTotal},${tb.creditTotal}`];
    downloadCsv(`trial_balance_${m}.csv`, lines);
  }

  function setSubTab(tab) {
    activeSubTab = tab;
    renderAccountingTab();
  }

  function showAccountLedgerModal(accountCode) {
    const host = document.getElementById("accountingLedgerModal");
    if (!host) return;
    const rows = buildLedgerForAccount(accountCode, getCurrentMonthKey());
    host.innerHTML = `<div class="modal-card"><h3>Данс ${esc(accountCode)}</h3><pre>${esc(JSON.stringify(rows, null, 2))}</pre><button type="button" class="btn-light btn-sm" onclick="AccountingEngine.hideLedgerModal()">Хаах</button></div>`;
    if (host.parentElement) host.parentElement.style.display = "flex";
  }

  function hideAccountLedgerModal() {
    const wrap = document.getElementById("accountingLedgerModalWrap");
    if (wrap) wrap.style.display = "none";
  }

  function renderAccountingTab() {
    const host = document.getElementById("accountingEngineMount");
    if (!host) return;
    const m = getCurrentMonthKey();
    const tb = buildTrialBalance(m);
    const navHtml = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
        <button type="button" class="${activeSubTab === "settings" ? "btn-primary" : "btn-light"} btn-sm" onclick="AccountingEngine.setSubTab('settings')">1. Тохиргоо & Хаалт</button>
        <button type="button" class="${activeSubTab === "journal" ? "btn-primary" : "btn-light"} btn-sm" onclick="AccountingEngine.setSubTab('journal')">2. Журнал & Баланс</button>
        <button type="button" class="${activeSubTab === "aging" ? "btn-primary" : "btn-light"} btn-sm" onclick="AccountingEngine.setSubTab('aging')">3. Авлага (AR Aging)</button>
        <button type="button" class="${activeSubTab === "tax" ? "btn-primary" : "btn-light"} btn-sm" onclick="AccountingEngine.setSubTab('tax')">4. Татвар, НДШ & Ордер</button>
      </div>`;
    host.innerHTML = navHtml + `<div class="card"><b>Баланс (${esc(m)}):</b> ${tb.balanced ? "ТЭНЦСЭН" : "ЗӨРҮҮТЭЙ"}</div>`;
  }

  global.AccountingEngine = {
    DEFAULT_ACCOUNT_MAP, getOrgAccountingSettings, setOrgAccountingSettings, updateAccountCode,
    isPeriodClosed, toggleClosePeriod, computeProductValuation, buildJournalEntries, buildTrialBalance,
    buildLedgerForAccount, detectDuplicates, runPreCloseChecklist, buildArAging, buildVatReport,
    buildPayrollTaxReports, exportJournalCSV, exportTrialBalanceCSV, setSubTab, renderAccountingTab,
    showLedgerModal: showAccountLedgerModal, hideLedgerModal: hideAccountLedgerModal
  };
  global.renderAccountingTab = renderAccountingTab;
})(window);

const AP_STORAGE_KEY = "belen_ap_items_v1";
let __belenApMemory = [];
let apFilterMode = "all";

function loadApItems() {
  try {
    const raw = window.localStorage.getItem(AP_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : null;
    if (Array.isArray(arr)) {
      __belenApMemory = arr;
      return arr;
    }
  } catch (_) {}
  return Array.isArray(__belenApMemory) ? __belenApMemory : [];
}

function saveApItems(items) {
  __belenApMemory = Array.isArray(items) ? items : [];
  try {
    window.localStorage.setItem(AP_STORAGE_KEY, JSON.stringify(__belenApMemory));
  } catch (_) {}
}

function ensureApAgingCard() {
  const mount = document.getElementById("accountingEngineMount");
  if (!mount || document.getElementById("apAgingCard")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="card" id="apAgingCard" style="margin-top:14px;">
      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px;">
        <h2 style="margin:0;">Өглөгийн насжилтын хураангуй (AP Aging)</h2>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <button type="button" id="apFilter_all" class="btn-light btn-sm" onclick="window.setApFilter('all')">Бүгд</button>
          <button type="button" id="apFilter_overdue" class="btn-light btn-sm" onclick="window.setApFilter('overdue')">Хугацаа хэтэрсэн</button>
          <button type="button" id="apFilter_7d" class="btn-light btn-sm" onclick="window.setApFilter('7d')">7 хоногт төлөх</button>
          <button type="button" class="btn-light btn-sm" onclick="window.exportApCsv()">CSV татах</button>
        </div>
      </div>
      <div class="grid-4 sales-kpi-4" style="margin-bottom:12px;">
        <div class="kpi"><div class="title">0–30 хоног</div><div class="val" id="apAge0_30">0 ₮</div></div>
        <div class="kpi"><div class="title">31–60 хоног</div><div class="val" id="apAge31_60">0 ₮</div></div>
        <div class="kpi"><div class="title">61–90+ хоног</div><div class="val" id="apAge61Plus">0 ₮</div></div>
        <div class="kpi"><div class="title">Нийт өглөг</div><div class="val" id="apAgeTotal">0 ₮</div></div>
      </div>
      <div id="apNetSummaryBar" style="padding:8px 12px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;margin-bottom:12px;font-weight:600;">
        Цэвэр тооцоо (Авлага − Өглөг): <span id="arApNetVal">0 ₮</span>
      </div>
      <details class="card no-print" id="apEntryCard" style="padding:12px 16px;margin-bottom:12px;">
        <summary style="cursor:pointer;font-weight:700;font-size:14px;list-style:none;">+ Өглөг бүртгэх</summary>
        <div style="margin-top:12px;">
          <div class="grid-4" style="gap:10px;margin-bottom:10px;">
            <div><label>Нийлүүлэгч</label><input type="text" id="apVendor" placeholder="Нийлүүлэгчийн нэр..." /></div>
            <div><label>Баримт №</label><input type="text" id="apDoc" placeholder="AP-101" /></div>
            <div><label>Үлдэгдэл дүн (₮)</label><input type="number" id="apAmount" min="0" step="any" placeholder="0" /></div>
            <div><label>Төлөх огноо</label><input type="date" id="apDueDate" /></div>
          </div>
          <button type="button" class="btn-primary btn-sm" onclick="window.addApItem()">+ Өглөг нэмэх</button>
        </div>
      </details>
      <div style="overflow-x:auto;">
        <table class="sales-table-clean" id="apAgingTable">
          <thead>
            <tr>
              <th>Төлөх огноо</th><th>Баримт</th><th>Нийлүүлэгч</th>
              <th class="num">Хоног</th><th>Бүлэг</th><th class="num">Үлдэгдэл</th><th>Үйлдэл</th>
            </tr>
          </thead>
          <tbody id="apAgingTbody"></tbody>
        </table>
      </div>
    </div>`;
  mount.appendChild(wrap.firstElementChild);
}

window.addApItem = function addApItem() {
  const vendor = (document.getElementById("apVendor")?.value || "").trim();
  const doc = (document.getElementById("apDoc")?.value || "").trim() || "AP-NEW";
  const amount = Number(document.getElementById("apAmount")?.value || 0);
  const dueDate = document.getElementById("apDueDate")?.value || new Date().toISOString().slice(0, 10);
  if (!vendor || amount <= 0) return;
  const items = loadApItems();
  items.push({ id: "ap_" + Date.now(), vendor, doc, amount, dueDate, paid: false });
  saveApItems(items);
  document.getElementById("apVendor").value = "";
  document.getElementById("apDoc").value = "";
  document.getElementById("apAmount").value = "";
  window.renderApAging();
};

window.payApItem = function payApItem(id) {
  saveApItems(loadApItems().map((x) => (x.id === id ? { ...x, paid: true, amount: 0 } : x)));
  window.renderApAging();
};

window.deleteApItem = function deleteApItem(id) {
  saveApItems(loadApItems().filter((x) => x.id !== id));
  window.renderApAging();
};

window.setApFilter = function setApFilter(mode) {
  apFilterMode = mode;
  window.renderApAging();
};

window.exportApCsv = function exportApCsv() {
  const rows = [["DueDate", "Doc", "Vendor", "Amount", "Status"]];
  loadApItems().forEach((x) => rows.push([x.dueDate, x.doc, x.vendor, x.amount, x.paid ? "Paid" : "Open"]));
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "ap_aging.csv";
  a.click();
};

window.renderApAging = function renderApAging() {
  ensureApAgingCard();
  ["all", "overdue", "7d"].forEach((m) => {
    const btn = document.getElementById("apFilter_" + m);
    if (btn) btn.className = apFilterMode === m ? "btn-primary btn-sm" : "btn-light btn-sm";
  });
  const apGrid = document.querySelector("#apAgingCard .sales-kpi-4");
  if (apGrid) {
    apGrid.style.display = "grid";
    apGrid.style.gridTemplateColumns = "repeat(4, minmax(0, 1fr))";
    apGrid.style.gap = "12px";
  }
  const tbody = document.getElementById("apAgingTbody");
  if (!tbody) return;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const items = loadApItems().filter((x) => !x.paid && Number(x.amount || 0) > 0);
  let b0_30 = 0, b31_60 = 0, b61Plus = 0, total = 0;
  const enriched = items.map((x) => {
    const diffDays = Math.round((today - new Date(x.dueDate + "T00:00:00")) / 86400000);
    const amt = Number(x.amount || 0);
    total += amt;
    let bucket = "0–30 хоног";
    if (diffDays > 60) { b61Plus += amt; bucket = "61–90+ хоног"; }
    else if (diffDays > 30) { b31_60 += amt; bucket = "31–60 хоног"; }
    else b0_30 += amt;
    return { ...x, diffDays, bucket, amt };
  });
  const filtered = enriched.filter((x) => (apFilterMode === "overdue" ? x.diffDays > 0 : apFilterMode === "7d" ? x.diffDays >= -7 && x.diffDays <= 0 : true));
  const fmt = (n) => Number(n || 0).toLocaleString("en-US") + " ₮";
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt("apAge0_30", fmt(b0_30));
  setTxt("apAge31_60", fmt(b31_60));
  setTxt("apAge61Plus", fmt(b61Plus));
  setTxt("apAgeTotal", fmt(total));

  const mount = document.getElementById("accountingEngineMount") || document;
  const arSummaryCard = Array.from(mount.querySelectorAll(".card")).find((c) => /Авлагын насжилтын хураангуй/i.test(c.textContent || ""));
  const arKpi = Array.from(arSummaryCard?.querySelectorAll(".kpi, [class*=\"kpi\"]") || []).find((k) => /Нийт авлага/i.test(k.textContent || ""));
  const arNum = Number(String(arKpi?.querySelector(".val, .value, b, strong")?.textContent || "").replace(/[^\d.-]/g, "")) || 0;
  const net = arNum - total;
  setTxt("arApNetVal", fmt(net));
  const netEl = document.getElementById("arApNetVal");
  if (netEl) netEl.style.color = net < 0 ? "#dc2626" : "#15803d";

  tbody.innerHTML = filtered.length
    ? filtered.map((x) => `
        <tr>
          <td class="nowrap">${x.dueDate}</td>
          <td><b>${x.doc}</b></td>
          <td>${x.vendor}</td>
          <td class="num">${x.diffDays > 0 ? `+${x.diffDays} хоног` : `${Math.abs(x.diffDays)} хоног үлдсэн`}</td>
          <td>${x.bucket}</td>
          <td class="num"><b>${fmt(x.amt)}</b></td>
          <td class="nowrap" style="display:flex;gap:6px;">
            <button type="button" class="btn-light btn-sm" onclick="window.payApItem('${x.id}')">Төлөгдсөн</button>
            <button type="button" class="btn-light btn-sm" onclick="window.deleteApItem('${x.id}')">Устгах</button>
          </td>
        </tr>`).join("")
    : `<tr><td colspan="7" style="text-align:center;color:#64748b;">Бүртгэлтэй нээлттэй өглөг алга.</td></tr>`;
};

const mountEl = document.getElementById("accountingEngineMount");
if (mountEl && typeof MutationObserver !== "undefined") {
  let timer = null;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => window.renderApAging && window.renderApAging(), 60);
  }).observe(mountEl, { childList: true, subtree: true });
}
setTimeout(() => window.renderApAging && window.renderApAging(), 300);
