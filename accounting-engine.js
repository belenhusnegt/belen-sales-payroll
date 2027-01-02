// accounting-engine.js — Бэлэн Хүснэгт: Нягтлан Бодох Бүртгэл, Татвар, НДШ, Тулгалт ба Баримт Хэвлэх Модуль
// Агуулга:
//  1. Тохиргоо (НӨАТ-тэй/гүй, Өртгийн арга: Дундаж өртөг / FIFO, Байгууллагын НДШ хувь, Дансны төлөвлөгөө)
//  2. Сар хаалтын түгжээ (Period Lock) ба Хаалтын түүх (Close Logs)
//  3. Өртөг болон ББӨ (COGS) тооцоолол (WEIGHTED_AVG / FIFO)
//  4. Автомат журнал бичилт (Дт/Кт) ба Гүйлгээ баланс (Trial Balance) + Үлдэгдэл дансны горим
//  5. Хаалтын өмнөх чек (Pre-close checklist) + Давхардсан гүйлгээ илрүүлэгч (Duplicate Guard)
//  6. Авлага насжилт (AR Aging: 0-30, 31-60, 61-90, 90+)
//  7. Татварын ба НДШ-ийн тайлангийн бэлтгэл + CSV экспорт (НӨАТ TT-03a, ХХОАТ TT-11, НДШ НД-8)
//  8. Кассын орлого/зарлагын ордер (НХ-1 / НХ-2) ба Зарлагын падаан шууд хэвлэх
//  9. 1 үндсэн таб доторх 4 дэд-табтай UI (accountingEngineMount)

(function (global) {
  "use strict";

 const DEFAULT_ACCOUNT_MAP = {
    cash: "1101",              // Бэлэн мөнгө
    bank: "1201",              // Харилцах данс
    receivable: "1401",        // Дансны авлага
    inventory: "1501",         // Бараа материал
    accountsPayable: "2101",   // Дансны / худалдааны өглөг (бараа, үйлчилгээ, ap_pay_)
    ap: "2101",                // Өглөгийн товч нэршил (нийцтэй байдал)
    vatPayable: "2104",        // НӨАТ-ын өглөг (2101-ээс тусад нь)
    vatReceivable: "1405",     // НӨАТ-ын авлага (худалдан авалтын)
    payrollPayable: "2105",    // Цалингийн өглөг
    pitPayable: "2102",        // ХХОАТ-ын өглөг
    ndshPayable: "2103",       // НДШ-ийн өглөг
    customerAdvance: "2201",   // Урьдчилж орсон орлого / Аванц
    salesRevenue: "4401",      // Борлуулалтын орлого
    cogs: "5001",              // Борлуулсан бүтээгдэхүүний өртөг
    bankFee: "6001",           // Банкны шимтгэл / зардал
    payrollExp: "6002",        // Цалингийн зардал
    ndshExp: "6003",           // Ажил олгогчийн НДШ-ийн зардал
    fixedAsset: "1601",        // Үндсэн хөрөнгө
    loanPrincipal: "2106",     // Зээлийн үндсэн өр
    loanInterest: "7301",      // Зээлийн хүү / Санхүүгийн зардал
    taxSettlement: "2401",     // Татвар, НДШ-ийн тооцоо
    depositAdvance: "1409",    // Урьдчилгаа төлбөр / Барьцаа (1401-ээс тусад нь)
    dividendDraw: "3301",      // Ногдол ашиг / Эзний татан авалт
    staffAdvance: "1406",      // Ажилчдын урьдчилгаа (1405-аас тусад нь)
    fxDiff: "6009",             // Валютын ханшийн зөрүү
   incomeSummary: "3401",     // Орлого, зарлагын нэгдсэн данс
    retainedEarnings: "3402"   // Хуримтлагдсан ашиг / алдагдал
  };

  let activeSubTab = "settings"; // settings | journal | aging | tax
  let showClosingEntries = false; // Журнал & Баланс дээр 3401 хаалтыг харуулах эсэх
  let trialBalanceMode = "gross"; // gross | closing | balances
  let showZeroBalances = false; // Үлдэгдэл дансны горимд 0 үлдэгдэлтэй данс харуулах эсэх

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
    return (
      document.getElementById("fltMonth")?.value ||
      new Date().toISOString().slice(0, 7)
    );
  }

  function getActorName() {
    if (typeof global.getCurrentActorLabel === "function") {
      return global.getCurrentActorLabel();
    }
    return "admin";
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
      : (st.closedMonths && typeof st.closedMonths === "object"
          ? Object.keys(st.closedMonths).filter(k => Boolean(st.closedMonths[k]))
          : []);
    const closeLogs = Array.isArray(org.close_logs) ? org.close_logs.slice() : [];
    const orgSettings = org;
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
      include_inventory_journal: Boolean(org.include_inventory_journal ?? orgSettings.include_inventory_journal),
      include_opening_inventory: Boolean(org.include_opening_inventory ?? orgSettings.include_opening_inventory),
      accountMap: { ...DEFAULT_ACCOUNT_MAP, ...(st.accountMap || {}), ...(org.accountMap || {}) }
    };
  }

  function setOrgAccountingSettings(patch = {}) {
  const st = getStateRef();
  const nextSettings = {
    ...(st.org_settings && typeof st.org_settings === "object" ? st.org_settings : {}),
    ...(patch && typeof patch === "object" ? patch : {})
  };

  if ("include_inventory_journal" in patch) {
    nextSettings.include_inventory_journal = Boolean(patch.include_inventory_journal);
  }
  if ("include_opening_inventory" in patch) {
    nextSettings.include_opening_inventory = Boolean(patch.include_opening_inventory);
  }

  st.org_settings = nextSettings;
  if (typeof global.state === "object" && global.state) {
    global.state.org_settings = nextSettings;
  }

  const orgRef = st && typeof st.org === "object" && st.org ? st.org : null;
  if (orgRef) {
    Object.assign(orgRef, nextSettings);
  }

  if (patch && patch.accountMap) {
    st.accountMap = { ...(st.accountMap || {}), ...patch.accountMap };
    if (orgRef) orgRef.accountMap = { ...(orgRef.accountMap || {}), ...patch.accountMap };
  }
const storageKey =
    typeof global.getStorageKey === "function"
      ? global.getStorageKey()
      : `belen_sales_payroll_v13_${(st && st.currentOrgId) || "org_default_v1"}`;

  if (typeof global.saveState === "function") global.saveState();
  if (typeof global.scheduleCloudSave === "function") global.scheduleCloudSave();
  if (typeof global.renderAll === "function") global.renderAll();
  else if (typeof renderAccountingTab === "function") renderAccountingTab();
try {
    const raw = localStorage.getItem(storageKey);
    if (raw && raw.trim().startsWith("{")) {
      const parsed = JSON.parse(raw);
      parsed.org_settings = {
        ...(parsed.org_settings && typeof parsed.org_settings === "object" ? parsed.org_settings : {}),
        ...nextSettings
      };
      parsed.updatedAt = Date.now();
      localStorage.setItem(storageKey, JSON.stringify(parsed));
    }
  } catch (_) {}
  return AccountingEngine.getOrgAccountingSettings();
}

  function updateAccountCode(key, val) {
    const cfg = getOrgAccountingSettings();
    const nextMap = { ...cfg.accountMap, [key]: String(val || "").trim() || DEFAULT_ACCOUNT_MAP[key] };
    setOrgAccountingSettings({ accountMap: nextMap });
  }

  function isPeriodClosed(monthOrDate) {
    const m = String(monthOrDate || "").slice(0, 7);
    if (!m) return false;
    return getOrgAccountingSettings().closed_months.includes(m);
  }
function assertPeriodOpen(dateOrMonth, actionLabel = "бичилт хийх") {
  const ym = String(dateOrMonth || "").slice(0, 7) || getCurrentMonthKey();
  if (typeof isPeriodClosed === "function" && isPeriodClosed(ym)) {
    const msg = `${ym} сар хаалттай тул ${actionLabel} боломжгүй.`;
    if (typeof global.showToast === "function") global.showToast(msg, "error");
    else alert(msg);
    return false;
  }
  return true;
}
  function toggleClosePeriod(monthKey, forceClose = null) {
    const m = String(monthKey || "").slice(0, 7);
    if (!m) return;
    const st = getStateRef();
    const cfg = getOrgAccountingSettings();
    const exists = cfg.closed_months.includes(m);
    const nextClose = forceClose === null ? !exists : Boolean(forceClose);
    const nextList = nextClose
      ? Array.from(new Set([...cfg.closed_months, m])).sort()
      : cfg.closed_months.filter(x => x !== m);

    const tb = buildTrialBalance(m);
    const logEntry = {
      month: m,
      action: nextClose ? "CLOSED" : "OPENED",
      at: new Date().toISOString().replace("T", " ").slice(0, 16),
      by: getActorName(),
      trialBalanced: tb.balanced,
      diff: tb.diff
    };

    const nextLogs = [logEntry, ...cfg.close_logs].slice(0, 100);
    st.org_settings = {
      ...(st.org_settings || {}),
      closed_months: nextList,
      close_logs: nextLogs
    };

    if (typeof global.saveState === "function") global.saveState();
    if (typeof global.scheduleCloudSave === "function") global.scheduleCloudSave();
    if (typeof global.renderAll === "function") global.renderAll();
    else renderAccountingTab();

    if (typeof global.showToast === "function") {
      global.showToast(
        nextClose
          ? `${m} сар нягтлангийн хувьд түгжигдлээ.`
          : `${m} сарын түгжээ нээгдлээ.`
      );
    }
  }
  function getClosingStorageKey() {
    const st = getStateRef();
    const orgId =
      st.currentOrgId ||
      (typeof global.getStorageKey === "function"
        ? String(global.getStorageKey()).replace(/^belen_sales_payroll_v13_/, "")
        : "") ||
      localStorage.getItem("belen_active_org_code_v1") ||
      "org_default_v1";
    return `belen_closing_entries_${orgId}`;
  }

  function saveClosingEntriesMap(mapObj) {
    const st = getStateRef();
    st.closingEntries = mapObj;
    try {
      localStorage.setItem(getClosingStorageKey(), JSON.stringify(mapObj));
    } catch (_) {}
  }
function getClosingEntries(monthKey) {
    const m = String(monthKey || "").slice(0, 7);
    if (!m) return [];
    const st = getStateRef();
    if (st.closingEntries && Array.isArray(st.closingEntries[m])) {
      return st.closingEntries[m];
    }
    try {
      const raw = localStorage.getItem(getClosingStorageKey());
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.[m]) ? parsed[m] : [];
    } catch (_) {
      return [];
    }
  }

  function generateClosingEntries(monthKey) {
    const m = String(monthKey || getCurrentMonthKey()).slice(0, 7);
    if (!m) return;
    const st = getStateRef();
    const cfg = getOrgAccountingSettings();
    const acc = cfg.accountMap;
    const sumAcc = acc.incomeSummary || "3401";
    const reAcc = acc.retainedEarnings || "3402";

    // Хаалтын бичилтгүйгээр тухайн сарын цэвэр гүйлгээг бодно
    const prevShow = showClosingEntries;
    const prevMode = trialBalanceMode;
    showClosingEntries = false;
    trialBalanceMode = "gross";
    const tb = buildTrialBalance(m);
    showClosingEntries = prevShow;
    trialBalanceMode = prevMode;

    const closeDate = `${m}-28`;
    const lines = [];
    let totalRev = 0;
    let totalExp = 0;

    for (const r of tb.rows) {
      const code = String(r.account || "");
      const netCr = r.credit - r.debit;
      const netDr = r.debit - r.credit;

      // Орлогын данс (4xxx): Дт 4xxx / Кт 3401
      if (code.startsWith("4") && netCr > 0) {
        lines.push({
          date: closeDate,
          doc: `CLOSE-${m}`,
          desc: `Орлого хаах (${code} → ${sumAcc})`,
          debitAcc: code,
          creditAcc: sumAcc,
          amount: netCr,
          isClosing: true
        });
        totalRev += netCr;
      }

      // Зардлын данс (5xxx, 6xxx, 7xxx): Дт 3401 / Кт 5/6/7xxx
      if (/^[567]/.test(code) && netDr > 0) {
        lines.push({
          date: closeDate,
          doc: `CLOSE-${m}`,
          desc: `Зардал хаах (${code} → ${sumAcc})`,
          debitAcc: sumAcc,
          creditAcc: code,
          amount: netDr,
          isClosing: true
        });
        totalExp += netDr;
      }
    }

    const netProfit = totalRev - totalExp;
    if (netProfit > 0) {
      lines.push({
        date: closeDate,
        doc: `CLOSE-${m}`,
        desc: `Цэвэр ашиг хаах (${sumAcc} → ${reAcc})`,
        debitAcc: sumAcc,
        creditAcc: reAcc,
        amount: netProfit,
        isClosing: true
      });
    } else if (netProfit < 0) {
      lines.push({
        date: closeDate,
        doc: `CLOSE-${m}`,
        desc: `Цэвэр алдагдал хаах (${reAcc} → ${sumAcc})`,
        debitAcc: reAcc,
        creditAcc: sumAcc,
        amount: Math.abs(netProfit),
        isClosing: true
      });
    }

   let mapObj = {};
    try {
      const raw = localStorage.getItem(getClosingStorageKey());
      if (raw) mapObj = JSON.parse(raw) || {};
    } catch (_) {}
    if (st.closingEntries && typeof st.closingEntries === "object") {
      mapObj = { ...mapObj, ...st.closingEntries };
    }
    mapObj[m] = lines;
    saveClosingEntriesMap(mapObj);

    if (typeof global.saveState === "function") global.saveState();
    if (typeof global.scheduleCloudSave === "function") global.scheduleCloudSave();
    showClosingEntries = true;
    trialBalanceMode = "closing";
    renderAccountingTab();

    if (typeof global.showToast === "function") {
      global.showToast(`${m} сарын хаалтын бичилт (${sumAcc}→${reAcc}) үүслээ. (${lines.length} мөр)`);
    }
  }

  function clearClosingEntries(monthKey) {
    const m = String(monthKey || getCurrentMonthKey()).slice(0, 7);
    const st = getStateRef();
    let mapObj = {};
    try {
      const raw = localStorage.getItem(getClosingStorageKey());
      if (raw) mapObj = JSON.parse(raw) || {};
    } catch (_) {}
    if (st.closingEntries && typeof st.closingEntries === "object") {
      mapObj = { ...mapObj, ...st.closingEntries };
    }
    delete mapObj[m];
    saveClosingEntriesMap(mapObj);
    if (typeof global.saveState === "function") global.saveState();
    if (typeof global.scheduleCloudSave === "function") global.scheduleCloudSave();
    showClosingEntries = false;
    trialBalanceMode = "gross";
    renderAccountingTab();
  }

  function toggleShowClosingEntries(val) {
    showClosingEntries = Boolean(val);
    trialBalanceMode = showClosingEntries ? "closing" : "gross";
    renderAccountingTab();
  }

  function setTrialBalanceMode(mode) {
    const allowed = ["gross", "closing", "balances"];
    trialBalanceMode = allowed.includes(mode) ? mode : "gross";
    showClosingEntries = trialBalanceMode !== "gross";
    renderAccountingTab();
  }

  function toggleShowZeroBalances(val) {
    showZeroBalances = Boolean(val);
    renderAccountingTab();
  }
  // Өртөг ба ББӨ (COGS) тооцоолол: Дундаж өртөг / FIFO
  function computeProductValuation(productId, branchFilter = "", method = null) {
    const st = getStateRef();
    const cfg = getOrgAccountingSettings();
    const mode = method || cfg.cost_method;
    const allMoves = typeof global.getActiveInventoryMovements === "function"
      ? global.getActiveInventoryMovements()
      : (st.inventoryMovements || []);

    const moves = allMoves
      .filter(m => m && m.productId === productId && (!branchFilter || m.branch === branchFilter))
      .slice()
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));

    let qty = 0;
    let avgCost = 0;
    let cogs = 0;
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
    const invValue = mode === "FIFO"
      ? Math.round(fifoVal)
      : Math.round(Math.max(0, qty) * avgCost);

    return { qty, avgCost: Math.round(avgCost), cogs: Math.round(cogs), invValue, method: mode };
  }

  function getActiveSales() {
    const st = getStateRef();
    return typeof global.getActiveSalesTx === "function"
      ? global.getActiveSalesTx()
      : (Array.isArray(st.salesTx) ? st.salesTx.filter(x => !x?.is_deleted) : []);
  }

  function getActiveCash() {
    const st = getStateRef();
    return typeof global.getActiveCashTx === "function"
      ? global.getActiveCashTx()
      : (Array.isArray(st.cashTx) ? st.cashTx.filter(x => !x?.is_deleted) : []);
  }

  // Автомат журнал бичилт (Дт / Кт)
  function buildJournalEntries(monthPrefix = "") {
    const cfg = getOrgAccountingSettings();
    const acc = cfg.accountMap;
    const inMonth = (d) => !monthPrefix || String(d || "").startsWith(monthPrefix);

    const sales = getActiveSales().filter(s => inMonth(s.date));
    const cash = getActiveCash().filter(c => inMonth(c.date));
    const entries = [];

    const pushLine = (date, doc, desc, debitAcc, creditAcc, amount) => {
      const amt = Math.round(Number(amount) || 0);
      if (amt <= 0) return;
      entries.push({ date: date || "", doc: doc || "", desc: desc || "", debitAcc, creditAcc, amount: amt });
    };

    for (const s of sales) {
      const total = Number(s.amount) || 0;
      const vatRate = cfg.vat_registered && s.hasVat !== false ? cfg.default_vat_rate / 100 : 0;
      const net = vatRate > 0 ? Math.round(total / (1 + vatRate)) : total;
      const vat = Math.max(0, total - net);
      const isCredit = s.payType === "Зээл";
      const debitAcc = isCredit ? acc.receivable : (s.payType === "Бэлэн" ? acc.cash : acc.bank);

      pushLine(s.date, s.doc || s.id, `Борлуулалт: ${s.customer || ""}`, debitAcc, acc.salesRevenue, net);
      if (vat > 0) {
        pushLine(s.date, s.doc || s.id, `НӨАТ (${cfg.default_vat_rate}%): ${s.doc || s.id}`, debitAcc, acc.vatPayable, vat);
      }
    }

    for (const c of cash) {
      if (c.sourceSaleId) continue; // Борлуулалтаас автоматаар үүссэн орлогыг давхарлахгүй
     const descStr = String(c.desc || "");
const isFee = /шимтгэл|fee/i.test(descStr);
const isPayroll = Boolean(c.linkedPayrollMonth) || /цалин/i.test(descStr);
const isAdvance = /урьдчилгаа|аванз|advance/i.test(descStr);
const isFx = /ханш|fx/i.test(descStr);
const isFuel = /шатахуун|бензин|дизель|түлш|fuel/i.test(descStr);
const isRent = /түрээс|rent/i.test(descStr);

if (c.type === "Орлого") {
  const dr = c.account === "Бэлэн" ? acc.cash : acc.bank;
  const cr = isAdvance ? acc.customerAdvance : acc.receivable;
  pushLine(c.date, c.id, c.desc || "Касс/Банк орлого", dr, cr, c.amount);
} else {
    const cr = c.account === "Бэлэн" ? acc.cash : acc.bank;
    const catToAcc = {
      fuel: acc.fuelExpense || "7201",
      rent: acc.rentExpense || "7202",
      payroll: acc.payrollExp || "7101",
      bankFee: acc.bankFee || "7209",
      inventory: acc.inventory || "1501",
      admin: acc.adminExpense || "7209",
      fixed_asset: acc.fixedAsset || "1601",
      loan_principal: acc.loanPrincipal || "2106",
      loan_interest: acc.loanInterest || "7301",
      tax_settlement: acc.taxSettlement || "2401",
      deposit_advance: acc.depositAdvance || "1401",
      dividend_draw: acc.dividendDraw || "3301",
      staff_advance: acc.staffAdvance || "1405"
    };
    const labelText = String(c.desc || c.note || c.categoryLabel || "");
    const dr = (c.category && catToAcc[c.category])
      ? catToAcc[c.category]
      : (/үндсэн\s*хөрөнгө|1601/i.test(labelText)
        ? (acc.fixedAsset || "1601")
        : (c.debitAccount
          ? c.debitAccount
          : (isFee
            ? acc.bankFee
            : isPayroll
              ? acc.payrollExp
              : isFx
                ? acc.fxDiff
                : isFuel
                  ? (acc.fuelExpense || acc.adminExpense || "7209")
                  : isRent
                    ? (acc.rentExpense || acc.adminExpense || "7209")
                    : (acc.adminExpense || acc.expense || "7209"))));
 const isApPayment =
        c && (c.kind === "ap_payment" || String(c.id || "").startsWith("ap_pay_"));
      const finalDr = isApPayment
        ? (c.accountDr || (acc && (acc.ap || acc.accountsPayable)) || "2101")
        : dr;
      const finalCr = isApPayment
        ? (c.accountCr || (acc && (acc.cash || acc.bank)) || "1001")
        : cr;
      pushLine(c.date, c.id, c.desc || c.note || "Зарлага", finalDr, finalCr, c.amount);
  }
    }
if (cfg.include_inventory_journal && typeof global.getActiveInventoryMovements === "function") {
      const invMoves = global.getActiveInventoryMovements().filter(m => m && inMonth(m.date));
      const invAcc = acc.inventory || "1501";
      const apAcc = acc.accountsPayable || "2101";
      const vatRecAcc = acc.vatReceivable || "1405";
      const cogsAcc = acc.cogs || "5001";
      const vatRate = cfg.vat_registered ? (Number(cfg.default_vat_rate) || 10) / 100 : 0;

      for (const m of invMoves) {
        const qty = Math.abs(Number(m.qty) || 0);
        if (!qty) continue;
        const type = String(m.type || "").toUpperCase();
        const noteText = String(m.note || "");
        const isOpening =
          type === "OPENING" ||
          type === "INIT" ||
          Boolean(m.isOpening) ||
          /эхний\s*үлдэгдэл|opening/i.test(noteText);
        if (isOpening && !cfg.include_opening_inventory) continue;
        const val = m.productId && typeof computeProductValuation === "function"
          ? computeProductValuation(m.productId, m.branch || "")
          : null;
        const unitCost = Number(
      (isOpening || type === "IN")
        ? (m.unitCost ?? m.cost ?? m.purchasePrice ?? m.unitPrice ?? (val && val.avgCost) ?? 0)
        : (m.unitCost ?? m.cost ?? m.purchasePrice ?? (val && val.avgCost) ?? m.unitPrice ?? 0)
    ) || 0;
    const amt = Number(
      (isOpening || type === "IN")
        ? (m.totalCost ?? m.total ?? (qty * unitCost))
        : (m.totalCost ?? (qty * unitCost))
    ) || 0;
        if (amt <= 0) continue;

        const label = m.note || m.doc || m.sku || m.name || m.productId || "";

        if (isOpening) {
          pushLine(m.date, m.doc || m.id || "INV-OPEN", `Эхний үлдэгдэл: ${label}`, invAcc, apAcc, amt);
        } else if (type === "IN") {
          const hasVat = vatRate > 0 && (m.hasVat === true || m.vatIncluded === true || Number(m.vatAmount) > 0);
          const vat = hasVat
            ? (Number(m.vatAmount) > 0 ? Number(m.vatAmount) : Math.round(amt - amt / (1 + vatRate)))
            : 0;
          const net = Math.max(0, amt - vat);
          if (net > 0) pushLine(m.date, m.doc || m.id || "INV-IN", `Барааны орлого: ${label}`, invAcc, apAcc, net);
          if (vat > 0) pushLine(m.date, m.doc || m.id || "INV-IN", `Авах НӨАТ: ${label}`, vatRecAcc, apAcc, vat);
        } else if (type === "OUT" || type === "SALE") {
          pushLine(m.date, m.doc || m.id || "INV-OUT", `ББӨ: ${label}`, cogsAcc, invAcc, amt);
        }
      }
      }
    const fallbackExpAcc = acc.adminExpense || acc.expense || "7209";
  const stateAp = (typeof state === "object" && state && Array.isArray(state.apBills))
    ? state.apBills
    : [];
  const localAp = (typeof loadApItems === "function") ? loadApItems() : [];
  const apMap = new Map();
  for (const item of [...localAp, ...stateAp]) {
    if (!item) continue;
    const key = item.id || `${item.doc || ""}_${item.dueDate || item.date || ""}_${item.amount || ""}`;
    apMap.set(key, { ...(apMap.get(key) || {}), ...item });
  }
  const cashList = (typeof state === "object" && state && Array.isArray(state.cashTx))
    ? state.cashTx
    : [];
  for (const tx of cashList) {
    const txId = String(tx?.id || "");
    if (!txId.startsWith("ap_pay_")) continue;
    const baseId = txId.slice("ap_pay_".length);
    const hasMatch = Array.from(apMap.values()).some(
      b => b && (b.id === baseId || (tx.docNo && b.doc === tx.docNo && Number(b.amount) === Number(tx.amount)))
    );
    if (!hasMatch && Number(tx.amount) > 0) {
      apMap.set(baseId || txId, {
        id: baseId || txId,
        vendor: (tx.desc || "").match(/^\[([^\]]+)\]/)?.[1] || "",
        doc: tx.docNo || baseId,
        amount: Number(tx.amount) || 0,
        date: tx.date || "",
        dueDate: tx.date || "",
        paid: true,
        expenseAcc: fallbackExpAcc
      });
    }
  }
  const apSource = Array.from(apMap.values());
  const apBills = apSource.filter(b => b && inMonth(b.date || b.dueDate || b.paidDate || ""));
  const apAcc = acc.accountsPayable || acc.ap || "2101";
  const vatRecAcc = acc.vatReceivable || "1405";
  const defaultExpAcc = acc.adminExpense || acc.expense || "7209";
  const apVatRate = cfg.vat_registered ? (Number(cfg.default_vat_rate) || 10) / 100 : 0;

  for (const b of apBills) {
    const total = Number(b.amount || b.originalAmount || b.paidAmount || 0);
    if (total <= 0) continue;
    const date = b.date || b.dueDate || "";
    const doc = b.doc || b.id || "AP";
    const desc = `Өглөг: ${b.vendor || ""} ${doc}`.trim();
    const expAcc = b.expenseAcc || defaultExpAcc;
    const hasVat = apVatRate > 0 && b.hasVat === true;

    if (hasVat) {
      const net = Math.round(total / (1 + apVatRate));
      const vat = Math.max(0, total - net);
      if (net > 0) pushLine(date, doc, `${desc} (цэвэр)`, expAcc, apAcc, net);
      if (vat > 0) pushLine(date, doc, `${desc} (НӨАТ)`, vatRecAcc, apAcc, vat);
    } else {
      pushLine(date, doc, desc, expAcc, apAcc, total);
    }
  }
    if (showClosingEntries && monthPrefix) {
      const closing = getClosingEntries(monthPrefix);
      for (const cl of closing) {
        entries.push({ ...cl });
      }
    }
    return entries.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  // Гүйлгээ баланс (Trial Balance)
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
    return {
      rows,
      debitTotal,
      creditTotal,
      diff: debitTotal - creditTotal,
      balanced: debitTotal === creditTotal
    };
  }

  // Үлдэгдэл дансны баланс (Ending Balance Accounts: 1xxx, 2xxx, 3xxx + цэвэр үлдэгдэл)
  function buildEndingBalanceReport(monthPrefix = "", includeZero = false) {
    const m = String(monthPrefix || getCurrentMonthKey()).slice(0, 7);
    const closingLines = getClosingEntries(m);
    const hasClosing = closingLines.length > 0;

    // Хаалтын бичилтийг оролцуулан тухайн сарын нийт эргэлтээс данс бүрийн цэвэр үлдэгдлийг авна
    const prevShow = showClosingEntries;
    showClosingEntries = true;
    const tb = buildTrialBalance(m);
    showClosingEntries = prevShow;

    let assetTotal = 0;
    let liabilityEquityTotal = 0;
    const rawRows = [];

    for (const r of tb.rows) {
      const code = String(r.account || "");
      const net = r.debit - r.credit; // (+) Дебет үлдэгдэл, (-) Кредит үлдэгдэл
      const drBal = net > 0 ? net : 0;
      const crBal = net < 0 ? Math.abs(net) : 0;
      const isBalanceAccount = /^[123]/.test(code);

      if (code.startsWith("1")) assetTotal += drBal - crBal;
      if (/^[23]/.test(code)) liabilityEquityTotal += crBal - drBal;

      if (!isBalanceAccount && !includeZero) continue;
      if (net === 0 && !includeZero) continue;

      rawRows.push({
        account: code,
        debit: r.debit,
        credit: r.credit,
        net,
        debitBalance: drBal,
        creditBalance: crBal,
        isBalanceAccount
      });
    }

    const rows = rawRows.sort((a, b) => a.account.localeCompare(b.account));
    const debitTotal = rows.reduce((s, r) => s + r.debitBalance, 0);
    const creditTotal = rows.reduce((s, r) => s + r.creditBalance, 0);

    return {
      month: m,
      hasClosing,
      rows,
      debitTotal,
      creditTotal,
      assetTotal,
      liabilityEquityTotal,
      diff: debitTotal - creditTotal,
      balanced: debitTotal === creditTotal
    };
  }

  // Давхардсан гүйлгээ / баримт илрүүлэгч (Duplicate Guard)
  function detectDuplicates(monthPrefix = "") {
    const inMonth = (d) => !monthPrefix || String(d || "").startsWith(monthPrefix);
    const sales = getActiveSales().filter(s => inMonth(s.date));
    const seen = new Map();
    const dups = [];

    for (const s of sales) {
      const key = `${s.date}|${Math.round(Number(s.amount) || 0)}|${String(s.customer || "").trim().toLowerCase()}`;
      if (seen.has(key)) {
        dups.push({ firstDoc: seen.get(key), dupDoc: s.doc || s.id, date: s.date, amount: s.amount, customer: s.customer });
      } else {
        seen.set(key, s.doc || s.id);
      }
    }
    return dups;
  }

  // Хаалтын өмнөх чек (Pre-close Checklist)
  function runPreCloseChecklist(monthPrefix = "") {
    const st = getStateRef();
    const inMonth = (d) => !monthPrefix || String(d || "").startsWith(monthPrefix);
    const sales = getActiveSales().filter(s => inMonth(s.date));
    const unrecSales = sales.filter(s => !s.reconciled && s.payType !== "Зээл").length;
    const missingDoc = sales.filter(s => !String(s.doc || "").trim()).length;
    const dupSales = detectDuplicates(monthPrefix);

    const integrity = typeof global.runMonthEndIntegrityCheck === "function"
      ? global.runMonthEndIntegrityCheck(monthPrefix)
      : { orphanActiveCashCount: 0, orphanActiveMovesCount: 0 };

    const moves = typeof global.getActiveInventoryMovements === "function"
      ? global.getActiveInventoryMovements()
      : (st.inventoryMovements || []);
    const zeroCostIn = moves.filter(m => inMonth(m.date) && Number(m.qty) > 0 && !(Number(m.unitPrice) > 0)).length;
    const tb = buildTrialBalance(monthPrefix);

    return {
      unrecSales,
      missingDoc,
      duplicateCount: dupSales.length,
      dupSales,
      zeroCostIn,
      orphanCash: integrity.orphanActiveCashCount || 0,
      orphanMoves: integrity.orphanActiveMovesCount || 0,
      trialBalanced: tb.balanced,
      trialDiff: tb.diff
    };
  }

  // Авлагын насжилт (AR Aging: 0-30, 31-60, 61-90, 90+)
  function buildArAging() {
    const today = new Date();
    const todayMs = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const sales = getActiveSales();

    const buckets = { d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0, total: 0 };
    const rows = [];

    for (const s of sales) {
      const rem = Math.max(0, (Number(s.amount) || 0) - (Number(s.paid) || 0));
      if (rem <= 0) continue;
      const d = new Date(s.date || today.toISOString().slice(0, 10));
      const dMs = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
      const days = Math.max(0, Math.floor((todayMs - dMs) / 86400000));

      let bucket = "0–30 хоног";
      if (days <= 30) buckets.d0_30 += rem;
      else if (days <= 60) { buckets.d31_60 += rem; bucket = "31–60 хоног"; }
      else if (days <= 90) { buckets.d61_90 += rem; bucket = "61–90 хоног"; }
      else { buckets.d90_plus += rem; bucket = "90+ хоног"; }
      buckets.total += rem;

      rows.push({
        id: s.id,
        date: s.date,
        doc: s.doc || s.id,
        customer: s.customer || "—",
        branch: s.branch || "—",
        amount: Number(s.amount) || 0,
        paid: Number(s.paid) || 0,
        rem,
        days,
        bucket
      });
    }

    rows.sort((a, b) => b.days - a.days || b.rem - a.rem);
    return { buckets, rows };
  }

  // 1. НӨАТ-ын тайлан (TT-03a)
  function buildVatReport(monthPrefix = "") {
    const st = getStateRef();
    const cfg = getOrgAccountingSettings();
    const inMonth = (d) => !monthPrefix || String(d || "").startsWith(monthPrefix);
    const sales = getActiveSales().filter(s => inMonth(s.date));
    const vatRate = cfg.default_vat_rate / 100;

    let grossSales = 0, netSales = 0, salesVat = 0, exemptSales = 0;
    const rows = sales.map(s => {
      const total = Number(s.amount) || 0;
      const isVat = cfg.vat_registered && s.hasVat !== false;
      const net = isVat ? Math.round(total / (1 + vatRate)) : total;
      const vat = isVat ? Math.max(0, total - net) : 0;
      grossSales += total;
      netSales += net;
      salesVat += vat;
      if (!isVat) exemptSales += total;
      return { date: s.date, doc: s.doc || "", customer: s.customer || "", payType: s.payType || "", total, net, vat, hasVat: isVat, reconciled: Boolean(s.reconciled) };
    });

    const rawMoves = typeof global.getActiveInventoryMovements === "function"
      ? global.getActiveInventoryMovements()
      : (st.inventoryMovements || []);

    const moves = rawMoves.filter(m =>
      m &&
      inMonth(m.date) &&
      Number(m.qty) > 0 &&
      String(m.type || "").toUpperCase() === "IN"
    );

    const purchaseTotal = moves.reduce((s, m) => {
      const qty = Math.abs(Number(m.qty) || 0);
      const unitCost = Number(m.unitCost ?? m.cost ?? m.purchasePrice ?? 0) || 0;
      const lineTotal = Number(m.totalCost ?? m.total ?? (qty * unitCost)) || 0;
      return s + (unitCost > 0 ? qty * unitCost : lineTotal);
    }, 0);

    const vatMoves = moves.filter(m =>
      m.hasVat === true || m.vatIncluded === true || Number(m.vatAmount) > 0
    );
    const vatBase = vatMoves.reduce((s, m) => {
      if (Number(m.vatAmount) > 0) return s + Number(m.vatAmount);
      const qty = Math.abs(Number(m.qty) || 0);
      const unitCost = Number(m.unitCost ?? m.cost ?? m.purchasePrice ?? 0) || 0;
      const amt = Number(m.totalCost ?? m.total ?? (qty * unitCost)) || 0;
      return s + (cfg.vat_registered ? amt - amt / (1 + vatRate) : 0);
    }, 0);

    const cashTxList = Array.isArray(state?.cashTx) ? state.cashTx : [];
  const cashVatTx = cashTxList.filter(c =>
    c &&
    c.type === "Зарлага" &&
    c.vatIncluded === true &&
    String(c.date || "").startsWith(monthPrefix)
  );
  const cashPurchaseTotal = cashVatTx.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const cashPurchaseVatBase = cashVatTx.reduce((s, c) => {
    const amt = Number(c.amount) || 0;
    const v = Number(c.vatAmount);
    if (Number.isFinite(v) && v > 0) return s + v;
    return s + (cfg.vat_registered ? amt - amt / (1 + vatRate) : 0);
  }, 0);
   const fallbackState = (typeof state !== "undefined" && state)
  ? state
  : ((typeof globalThis !== "undefined" && globalThis.state) || {});
const apBillsList = Array.isArray(st?.apBills) && st.apBills.length
  ? st.apBills
  : (Array.isArray(fallbackState?.apBills) ? fallbackState.apBills : []);

const apPurchaseVat = apBillsList
  .filter(b => {
    if (!b || b.deletedAt || b.is_deleted) return false;
    const d = String(b.dueDate || b.date || b.paidAt || "");
    return !monthPrefix || d.startsWith(monthPrefix);
  })
  .reduce((sum, b) => {
    const directVat = Number(b.vatAmount ?? b.vat ?? b.taxAmount);
    if (Number.isFinite(directVat) && directVat > 0) return sum + directVat;
    if (b.hasVat === true || b.vatIncluded === true) {
      const total = Number(b.amount ?? b.originalAmount ?? b.total ?? 0) || 0;
      const net = Number(b.netAmount ?? b.net ?? 0);
      if (net > 0 && total > net) return sum + (total - net);
      return sum + (cfg.vat_registered ? total - total / (1 + vatRate) : 0);
    }
    return sum;
  }, 0);

const purchaseVat = cfg.vat_registered
  ? Math.round(vatBase + cashPurchaseVatBase + apPurchaseVat)
  : 0;

    return {
      month: monthPrefix,
      grossSales,
      netSales,
      salesVat,
      exemptSales,
      purchaseTotal: (typeof purchaseTotal === "number" ? purchaseTotal : 0) + cashPurchaseTotal,
      purchaseVat,
      netPayableVat: salesVat - purchaseVat,
      rows
    };
  }

  // 2. ХХОАТ (TT-11) & 3. НДШ (НД-8) тайлан
  function buildPayrollTaxReports(monthPrefix = "") {
    const st = getStateRef();
    const cfg = getOrgAccountingSettings();
    const empRate = cfg.employee_ndsh_rate / 100;
    const orgRate = cfg.employer_ndsh_rate / 100;

    let payrollRows = [];
    if (typeof global.getCurrentMonthPayrollRows === "function") {
      payrollRows = global.getCurrentMonthPayrollRows() || [];
    } else if (st.payrollLockedMonths && st.payrollLockedMonths[monthPrefix]?.rows) {
      payrollRows = Object.values(st.payrollLockedMonths[monthPrefix].rows);
    }

    const employees = Array.isArray(st.employees) ? st.employees : [];
    const rows = payrollRows.map(r => {
      const emp = employees.find(e => String(e.name || "").trim().toLowerCase() === String(r.name || "").trim().toLowerCase()) || {};
      const gross = Number(r.grossWithOt ?? r.gross) || 0;
      const empNdsh = Number(r.ndsh) || Math.round(gross * empRate);
      const orgNdsh = Math.round(gross * orgRate);
      const taxable = Math.max(0, gross - empNdsh);
      const pit = Number(r.hhoat) || Math.round(taxable * 0.10);
      return {
        name: r.name || "",
        regNo: r.regNo || emp.regNo || "—",
        branch: r.branch || emp.branch || "—",
        gross,
        empNdsh,
        orgNdsh,
        totalNdsh: empNdsh + orgNdsh,
        taxable,
        pit,
        net: Math.max(0, gross - empNdsh - pit)
      };
    });

    const totals = rows.reduce((acc, r) => {
      acc.gross += r.gross;
      acc.empNdsh += r.empNdsh;
      acc.orgNdsh += r.orgNdsh;
      acc.totalNdsh += r.totalNdsh;
      acc.taxable += r.taxable;
      acc.pit += r.pit;
      acc.net += r.net;
      return acc;
    }, { gross: 0, empNdsh: 0, orgNdsh: 0, totalNdsh: 0, taxable: 0, pit: 0, net: 0 });

    return { month: monthPrefix, empRatePct: cfg.employee_ndsh_rate, orgRatePct: cfg.employer_ndsh_rate, rows, totals };
  }

  // CSV туслах функц
  function csvCell(v) {
    const s = String(v ?? "").replace(/\r?\n/g, " ");
    return `"${s.replace(/"/g, '""')}"`;
  }

  function downloadCsv(filename, lines) {
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportJournalCSV(monthPrefix) {
    const m = monthPrefix || getCurrentMonthKey();
    const list = buildJournalEntries(m);
    const lines = ["Огноо,Баримт,Гүйлгээний утга,Дебет данс,Кредит данс,Дүн"];
    list.forEach(e => lines.push([e.date, e.doc, e.desc, e.debitAcc, e.creditAcc, e.amount].map(csvCell).join(",")));
    downloadCsv(`journal_${m}.csv`, lines);
  }

  function exportTrialBalanceCSV(monthPrefix) {
    const m = monthPrefix || getCurrentMonthKey();
    if (trialBalanceMode === "balances") {
      const rep = buildEndingBalanceReport(m, showZeroBalances);
      const lines = ["Данс,Дебет үлдэгдэл,Кредит үлдэгдэл,Цэвэр зөрүү"];
      rep.rows.forEach(r => lines.push([r.account, r.debitBalance, r.creditBalance, r.net].join(",")));
      lines.push(`НИЙТ,${rep.debitTotal},${rep.creditTotal},${rep.diff}`);
      downloadCsv(`ending_balances_${m}.csv`, lines);
      return;
    }
    const tb = buildTrialBalance(m);
    const lines = ["Данс,Дебет,Кредит"];
    tb.rows.forEach(r => lines.push([r.account, r.debit, r.credit].join(",")));
    lines.push(`НИЙТ,${tb.debitTotal},${tb.creditTotal}`);
    downloadCsv(`trial_balance_${m}.csv`, lines);
  }

  function exportVatReportCSV(monthPrefix) {
    const m = monthPrefix || getCurrentMonthKey();
    const rep = buildVatReport(m);
    const lines = [
      "Огноо,Баримт,Харилцагч,Төлбөр,Нийт дүн,Цэвэр дүн,НӨАТ,НӨАТ-тэй эсэх,Тулгагдсан"
    ];
    rep.rows.forEach(r => {
      lines.push([
        r.date, r.doc, r.customer, r.payType, r.total, r.net, r.vat, r.hasVat ? "Тийм" : "Үгүй", r.reconciled ? "Тийм" : "Үгүй"
      ].map(csvCell).join(","));
    });
    lines.push(["ХУРААНГУЙ TT-03a", "", "Борлуулалтын НӨАТ", "", rep.grossSales, rep.netSales, rep.salesVat, "", ""].map(csvCell).join(","));
    lines.push(["", "", "Худалдан авалтын НӨАТ", "", rep.purchaseTotal, "", rep.purchaseVat, "", ""].map(csvCell).join(","));
    lines.push(["", "", "Төлөх НӨАТ", "", "", "", rep.netPayableVat, "", ""].map(csvCell).join(","));
    downloadCsv(`TT03a_VAT_${m}.csv`, lines);
  }

  function exportPitReportCSV(monthPrefix) {
    const m = monthPrefix || getCurrentMonthKey();
    const rep = buildPayrollTaxReports(m);
    const lines = ["Овог нэр,Регистр,Салбар,Нийт олгох,Ажилтны НДШ,Татвар ногдох орлого,ХХОАТ (10%),Гарт олгох"];
    rep.rows.forEach(r => lines.push([r.name, r.regNo, r.branch, r.gross, r.empNdsh, r.taxable, r.pit, r.net].map(csvCell).join(",")));
    lines.push(["НИЙТ (TT-11)", "", "", rep.totals.gross, rep.totals.empNdsh, rep.totals.taxable, rep.totals.pit, rep.totals.net].map(csvCell).join(","));
    downloadCsv(`TT11_HHOAT_${m}.csv`, lines);
  }

  function exportNdshReportCSV(monthPrefix) {
    const m = monthPrefix || getCurrentMonthKey();
    const rep = buildPayrollTaxReports(m);
    const lines = [`Овог нэр,Регистр,Салбар,Нийт цалин,Ажилтны НДШ (${rep.empRatePct}%),Байгууллагын НДШ (${rep.orgRatePct}%),Нийт төлөх НДШ`];
    rep.rows.forEach(r => lines.push([r.name, r.regNo, r.branch, r.gross, r.empNdsh, r.orgNdsh, r.totalNdsh].map(csvCell).join(",")));
    lines.push(["НИЙТ (НД-8)", "", "", rep.totals.gross, rep.totals.empNdsh, rep.totals.orgNdsh, rep.totals.totalNdsh].map(csvCell).join(","));
    downloadCsv(`ND8_NDSH_${m}.csv`, lines);
  }
function amountInWordsMn(num) {
  const n = Math.round(Number(num) || 0);
  if (n === 0) return "Тэг төгрөг";
  const ones = ["", "нэг", "хоёр", "гурав", "дөрөв", "тав", "зургаа", "долоо", "найм", "ес"];
  const tens = ["", "арван", "хорин", "гучин", "дөчин", "тавин", "жаран", "далан", "наян", "ерэн"];
  const scales = ["", "мянган", "сая", "тэрбум", "их наяд"];

  function chunkToWords(x) {
    const h = Math.floor(x / 100);
    const t = Math.floor((x % 100) / 10);
    const o = x % 10;
    const parts = [];
    if (h > 0) parts.push(h === 1 ? "нэг зуун" : `${ones[h]} зуун`);
    if (t > 0) parts.push(tens[t]);
    if (o > 0) parts.push(ones[o]);
    return parts.join(" ");
  }

  const sign = n < 0 ? "хасах " : "";
  let v = Math.abs(n);
  let idx = 0;
  const out = [];
  while (v > 0 && idx < scales.length) {
    const chunk = v % 1000;
    if (chunk > 0) {
      const w = chunkToWords(chunk);
      out.unshift(scales[idx] ? `${w} ${scales[idx]}` : w);
    }
    v = Math.floor(v / 1000);
    idx++;
  }
  return `${sign}${out.join(" ")} төгрөг`.replace(/\s+/g, " ").trim();
}
  function getNextCashDocNo(type, dateStr, cashList = []) {
  const prefix = type === "Орлого" ? "NH1" : "NH2";
  const ym = String(dateStr || new Date().toISOString().slice(0, 10))
    .slice(0, 7)
    .replace("-", "");
  const fullPrefix = `${prefix}-${ym}-`;

  let maxSeq = 0;
  for (const c of cashList) {
    if (!c || c.type !== type) continue;
    const doc = String(c.docNo || "").trim();
    if (!doc.startsWith(fullPrefix)) continue;
    const tail = doc.slice(fullPrefix.length);
    const num = parseInt(tail, 10);
    if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
  }

  return `${fullPrefix}${String(maxSeq + 1).padStart(3, "0")}`;
}
  if (typeof window !== "undefined") window.getNextCashDocNo = getNextCashDocNo;
  // Кассын орлого/зарлагын ордер (НХ-1 / НХ-2) шууд хэвлэх
  function printCashVoucher(txId) {
    const cashList = getActiveCash();
    const tx = cashList.find(c => String(c.id) === String(txId));
    if (!tx) {
      if (typeof global.showToast === "function") global.showToast("Кассын гүйлгээ олдсонгүй.");
      return;
    }
    const cfg = getOrgAccountingSettings();
    const isIncome = tx.type === "Орлого";
    const title = isIncome ? "КАССЫН ОРЛОГЫН ОРДЕР (Маягт НХ-1)" : "КАССЫН ЗАРЛАГЫН ОРДЕР (Маягт НХ-2)";
    const expenseDr =
  tx.debitAccount ||
  tx.accountCode ||
  cfg.accountMap.expense ||
  cfg.accountMap.adminExpense ||
  "7209";
const drAcc = isIncome ? cfg.accountMap.cash : expenseDr;
const crAcc = isIncome ? (cfg.accountMap.receivable || cfg.accountMap.ar || "1201") : cfg.accountMap.cash;
const docDisplay = tx.docNo || tx.id;
  const txAmount = Number(tx.amount) || 0;
  const apId = String(tx.id || "").startsWith("ap_pay_")
  ? String(tx.id).replace(/^ap_pay_/, "")
  : (tx.apId || "");
const stRef = (typeof getStateRef === "function") ? getStateRef() : null;
const apList = Array.isArray(stRef?.apBills) && stRef.apBills.length
  ? stRef.apBills
  : ((typeof state !== "undefined" && Array.isArray(state?.apBills)) ? state.apBills : []);
const linkedBill = apList.find(b => b && String(b.id) === String(apId));

const vatRate = Number(cfg.vat_rate) || ((Number(cfg.default_vat_rate) || 10) / 100);
const rawVat = Number(tx.vatAmount ?? tx.vat_amount ?? tx.vat ?? 0) || 0;
const hasVatFlag = Boolean(
  tx.vatIncluded ||
  tx.vat_included ||
  tx.hasVat ||
  rawVat > 0 ||
  (cfg.vat_registered && linkedBill && (linkedBill.hasVat === true || linkedBill.vatIncluded === true))
);
const txVat = hasVatFlag
  ? (Number.isFinite(rawVat) && rawVat > 0
      ? Math.round(rawVat)
      : Math.round(txAmount - txAmount / (1 + vatRate)))
  : 0;
const txNet = hasVatFlag
  ? (Number.isFinite(Number(tx.netAmount ?? tx.net_amount)) && Number(tx.netAmount ?? tx.net_amount) > 0
      ? Number(tx.netAmount ?? tx.net_amount)
      : Math.max(0, txAmount - txVat))
  : txAmount;

    const isBank = /банк|bank/i.test(String(tx.account || tx.method || ""));
const voucherTitle = isIncome
  ? (isBank ? "БАНКНЫ ОРЛОГЫН БАРИМТ" : "КАССЫН ОРЛОГЫН ОРДЕР (Маягт НХ-1)")
  : (isBank ? "БАНКНЫ ТӨЛБӨРИЙН БАРИМТ" : "КАССЫН ЗАРЛАГЫН ОРДЕР (Маягт НХ-2)");
const counterparty = String(tx.counterparty || tx.partner || tx.customer || tx.payee || tx.payer || "").trim() || "-";
const basisDoc = String(tx.refDoc || tx.ebarimt || tx.ddtd || tx.basis || tx.invoiceNo || "").trim() || "-";
const orgMeta = Object.assign(
  {},
  (typeof window !== "undefined" && typeof window.orgRequisites === "object" && window.orgRequisites) || {},
  (typeof cfg === "object" && cfg) || {}
);
const orgName = String(orgMeta.org_name || "").trim();
const orgReg = String(orgMeta.org_reg || orgMeta.regNo || "").trim();
const orgAddr = String(orgMeta.org_address || orgMeta.address || "").trim();
const directorName = String(orgMeta.director || "").trim() || "______________________";
const accountantName = String(orgMeta.chiefAccountant || "").trim() || "______________________";
const cashierName = String(orgMeta.cashier || "").trim() || "______________________";
const cleanDesc = String(tx.desc || "Гүйлгээ").replace(/\s*\(№[^)]*\)\s*$/u, "").trim() || "Гүйлгээ";
    const w = window.open("", "_blank", "width=760,height=620");
    if (!w) return;
   w.document.write(`<!DOCTYPE html><html lang="mn"><head><meta charset="utf-8"><title>${esc(title)}</title>
      <style>
        body{font-family:Arial,sans-serif;padding:24px;color:#111}
        .box{border:1px solid #222;padding:18px;max-width:680px;margin:0 auto}
        .meta{padding-bottom:10px;border-bottom:1px solid #444;margin-bottom:10px}
        h2{text-align:center;margin:8px 0 10px;font-size:18px}
        table{width:100%;border-collapse:collapse;margin:12px 0}
        th,td{border:1px solid #444;padding:8px;font-size:13px;vertical-align:top}
        th:last-child,td:last-child{white-space:nowrap}
        .sub-amt{font-size:11px;color:#444;line-height:1.35;margin-top:3px;font-weight:normal}
        .words-row td{background:#fafafa;font-size:12.5px}
        .row{display:flex;justify-content:space-between;margin:8px 0;font-size:13px}
        .sign{margin-top:28px;display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:13px}
        @media print{.no-print{display:none}}
      </style></head><body>
      <div class="box">
        <div class="meta">
          <div class="row">
            <div><b>Байгууллага:</b> ${esc(orgName || cfg.org_name || "")}${orgReg ? " (РД: " + esc(orgReg) + ")" : ""}</div>
            <div><b>Огноо:</b> ${esc(tx.date || "")}</div>
          </div>
          <div class="row">
            <div><b>Баримт №:</b> ${esc(docDisplay)}</div>
            <div><b>Данс/Төрөл:</b> ${esc(tx.account || (isBank ? "Банк" : "Касс"))}</div>
          </div>
          ${orgAddr
            ? `<div class="row"><div><b>Хаяг:</b> ${esc(orgAddr)}</div><div><b>Үндэслэл/eBarimt:</b> ${esc(basisDoc)}</div></div>`
            : `<div class="row"><div><b>Үндэслэл/eBarimt:</b> ${esc(basisDoc)}</div><div></div></div>`}
        </div>

        <h2>${esc(voucherTitle)}</h2>
        <div class="row">
          <div><b>${isIncome ? "Тушаагч / Харилцагч:" : "Хүлээн авагч / Харилцагч:"}</b> ${esc(counterparty)}</div>
          <div></div>
        </div>

        <table>
          <thead>
            <tr><th>Дебет данс</th><th>Кредит данс</th><th>Гүйлгээний утга</th><th>Дүн (₮)</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>${esc(drAcc)}</td>
              <td>${esc(crAcc)}</td>
              <td>${esc(cleanDesc)}</td>
              <td style="text-align:right">
                <b>${esc(typeof fmtMoney === "function" ? fmtMoney(txAmount) : txAmount.toLocaleString("en-US") + " ₮")}</b>
                ${txVat > 0 ? `<div class="sub-amt">НӨАТ-гүй: ${esc(typeof fmtMoney === "function" ? fmtMoney(txNet) : txNet.toLocaleString("en-US") + " ₮")}<br>НӨАТ (${Math.round(vatRate * 100)}%): ${esc(typeof fmtMoney === "function" ? fmtMoney(txVat) : txVat.toLocaleString("en-US") + " ₮")}</div>` : ""}
              </td>
            </tr>
            <tr class="words-row">
              <td colspan="4"><b>Дүн үсгээр:</b> ${esc(amountInWordsMn(txAmount))}</td>
            </tr>
          </tbody>
        </table>

        <div class="sign">
          <div>Захирал: ${esc(directorName)}${directorName.includes("___") ? "" : " _______________"}</div>
          <div>Ерөнхий нягтлан: ${esc(accountantName)}${accountantName.includes("___") ? "" : " _______________"}</div>
          <div>Нярав / Кассач: ${esc(cashierName)}${cashierName.includes("___") ? "" : " _______________"}</div>
          <div>${isIncome ? "Мөнгө тушаасан" : "Мөнгө хүлээн авсан"}: ${esc(counterparty === "-" ? "" : counterparty)} _______________</div>
        </div>
        <div style="text-align:center;margin-top:20px" class="no-print"><button onclick="window.print()">Хэвлэх</button></div>
      </div></body></html>`);
      w.document.close();
    }

  // Борлуулалтын зарлагын падаан хэвлэх
  function printSaleReceipt(saleId) {
    const s = getActiveSales().find(x => String(x.id) === String(saleId));
    if (!s) {
      if (typeof global.showToast === "function") global.showToast("Борлуулалтын баримт олдсонгүй.");
      return;
    }
    const cfg = getOrgAccountingSettings();
    const total = Number(s.amount) || 0;
    const vatRate = cfg.vat_registered && s.hasVat !== false ? cfg.default_vat_rate / 100 : 0;
    const net = vatRate > 0 ? Math.round(total / (1 + vatRate)) : total;
    const vat = Math.max(0, total - net);

    const w = window.open("", "_blank", "width=760,height=620");
    if (!w) return;
    w.document.write(`<!DOCTYPE html><html lang="mn"><head><meta charset="utf-8"><title>Зарлагын баримт</title>
      <style>
        body{font-family:Arial,sans-serif;padding:24px;color:#111}
        .box{border:1px solid #222;padding:18px;max-width:680px;margin:0 auto}
        h2{text-align:center;margin:8px 0 14px;font-size:18px}
        table{width:100%;border-collapse:collapse;margin:12px 0}
        th,td{border:1px solid #444;padding:8px;font-size:13px}
        .sign{margin-top:28px;display:flex;justify-content:space-between;font-size:13px}
        @media print{.no-print{display:none}}
      </style></head><body>
      <div class="box">
        <div><b>${esc(cfg.org_name)}</b> • Баримт: <b>${esc(s.doc || s.id)}</b> • Огноо: <b>${esc(s.date)}</b></div>
        <div>Харилцагч: <b>${esc(s.customer || "—")}</b> • Салбар: ${esc(s.branch || "—")} • Төлбөр: ${esc(s.payType || "—")}</div>
        <h2>БОРЛУУЛАЛТЫН ЗАРЛАГЫН БАРИМТ</h2>
        <table>
          <thead><tr><th>Бараа / Үйлчилгээ</th><th>Тоо</th><th>Цэвэр дүн</th><th>НӨАТ</th><th>Нийт дүн</th></tr></thead>
          <tbody><tr><td>${esc(s.product || "Бараа")}</td><td>${esc(s.qty || 1)}</td><td style="text-align:right">${esc(fmtMoney(net))}</td><td style="text-align:right">${esc(fmtMoney(vat))}</td><td style="text-align:right"><b>${esc(fmtMoney(total))}</b></td></tr></tbody>
        </table>
        <div class="sign">
          <div>Олгосон: ______________________</div>
          <div>Хүлээн авсан: ______________________</div>
        </div>
        <div style="text-align:center;margin-top:20px" class="no-print"><button onclick="window.print()">Хэвлэх</button></div>
      </div></body></html>`);
    w.document.close();
  }

  function setSubTab(tab) {
    activeSubTab = tab;
    renderAccountingTab();
  }

  function renderAccountingTab() {
    const host = document.getElementById("accountingEngineMount");
    if (!host) return;

    const m = getCurrentMonthKey();
    const cfg = getOrgAccountingSettings();
    const closed = isPeriodClosed(m);
    const chk = runPreCloseChecklist(m);
    const tb = buildTrialBalance(m);

   const hasExternalAcctSubTabs = !!document.querySelector('#subTabsBar [data-acct-subtab]');
const navHTML = hasExternalAcctSubTabs ? "" : `
  <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
    <button type="button" class="${activeSubTab === "settings" ? "btn-primary" : "btn-light"} btn-sm" onclick="AccountingEngine.setSubTab('settings')">1. Тохиргоо & Хаалт</button>
    <button type="button" class="${activeSubTab === "journal" ? "btn-primary" : "btn-light"} btn-sm" onclick="AccountingEngine.setSubTab('journal')">2. Журнал & Баланс</button>
    <button type="button" class="${activeSubTab === "aging" ? "btn-primary" : "btn-light"} btn-sm" onclick="AccountingEngine.setSubTab('aging')">3. Авлага (AR Aging)</button>
    <button type="button" class="${activeSubTab === "tax" ? "btn-primary" : "btn-light"} btn-sm" onclick="AccountingEngine.setSubTab('tax')">4. Татвар, НДШ & Ордер</button>
  </div>
`;

    let bodyHtml = "";

    if (activeSubTab === "settings") {
      bodyHtml = `
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <b>Нягтлангийн бодлогын тохиргоо & Сар хаалт (${esc(m)})</b>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn-light btn-sm" onclick="AccountingEngine.generateClosingEntries('${esc(m)}')">🧾 Хаалтын бичилт (3401)</button>
              <button type="button" class="btn-light btn-sm" onclick="AccountingEngine.clearClosingEntries('${esc(m)}')">↩ Хаалт буцаах</button>
              <button type="button" class="${closed ? "btn-warn" : "btn-primary"} btn-sm" onclick="AccountingEngine.toggleClosePeriod('${esc(m)}')">
                ${closed ? "🔓 Сар нээх" : "🔒 Сар түгжих"}
              </button>
            </div>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:10px; margin-top:12px;">
            <label>Байгууллагын нэр<br><input type="text" value="${esc(cfg.org_name)}" onchange="AccountingEngine.setOrgAccountingSettings({ org_name: this.value })" style="width:100%;" /></label>
            <label>Регистр (РД)<br><input type="text" value="${esc(cfg.org_reg)}" onchange="AccountingEngine.setOrgAccountingSettings({ org_reg: this.value })" style="width:100%;" /></label>
            <label>Өртөг бодох арга<br>
              <select onchange="AccountingEngine.setOrgAccountingSettings({ cost_method: this.value })" style="width:100%;">
                <option value="WEIGHTED_AVG" ${cfg.cost_method === "WEIGHTED_AVG" ? "selected" : ""}>Дундаж өртөг (Weighted Avg)</option>
                <option value="FIFO" ${cfg.cost_method === "FIFO" ? "selected" : ""}>FIFO (Эхэлж орсон нь эхэлж гарах)</option>
              </select>
            </label>
            <label>НӨАТ-ын хувь (%)<br><input type="number" min="0" max="30" step="0.5" value="${esc(cfg.default_vat_rate)}" onchange="AccountingEngine.setOrgAccountingSettings({ default_vat_rate: Number(this.value) || 0 })" style="width:100%;" /></label>
            <label>Ажил олгогчийн НДШ (%)<br><input type="number" min="0" max="30" step="0.1" value="${esc(cfg.employer_ndsh_rate)}" onchange="AccountingEngine.setOrgAccountingSettings({ employer_ndsh_rate: Number(this.value) || 0 })" style="width:100%;" /></label>
            <label style="display:flex; align-items:center; gap:6px; margin-top:18px;">
              <input type="checkbox" ${cfg.vat_registered ? "checked" : ""} onchange="AccountingEngine.setOrgAccountingSettings({ vat_registered: this.checked })" /> НӨАТ суутган төлөгч
            </label>
            <label style="display:flex;align-items:center;gap:6px;margin-top:18px;">
                <input type="checkbox" ${cfg.include_inventory_journal ? "checked" : ""} onchange="AccountingEngine.setOrgAccountingSettings({ include_inventory_journal: this.checked })" /> Барааны журнал (1501/5001)
              </label>
              <label style="display:flex;align-items:center;gap:6px;margin-top:18px;">
                <input type="checkbox" ${cfg.include_opening_inventory ? "checked" : ""} onchange="AccountingEngine.setOrgAccountingSettings({ include_opening_inventory: this.checked })" /> Эхний үлдэгдлийн бараа
              </label>
          </div>
          <div class="muted" style="margin-top:10px;">
            <b>Хаалтын чек:</b> Тулгаагүй борлуулалт: <b>${chk.unrecSales}</b> • Баримтгүй: <b>${chk.missingDoc}</b> •
            Давхардсан сэжигтэй: <b>${chk.duplicateCount}</b> • Өртөггүй орлого: <b>${chk.zeroCostIn}</b> •
            Өнчин касс/бараа: <b>${chk.orphanCash}/${chk.orphanMoves}</b> •
            Баланс: <b style="color:${tb.balanced ? "var(--success)" : "var(--danger)"};">${tb.balanced ? "ТЭНЦСЭН" : "ЗӨРҮҮТЭЙ (" + fmtMoney(chk.trialDiff) + ")"}</b>
          </div>
        </div>
        <div class="card">
          <b>Дансны төлөвлөгөө (Монгол стандарт код)</b>
          <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:8px; margin-top:10px;">
            ${Object.entries(cfg.accountMap).map(([k, v]) => `
              <label style="font-size:12px;">${esc(k)}<br><input type="text" value="${esc(v)}" onchange="AccountingEngine.updateAccountCode('${esc(k)}', this.value)" style="width:100%;" /></label>
            `).join("")}
          </div>
        </div>
        <div class="card">
          <b>Сарын хаалтын түүх (Close Logs)</b>
          <table>
            <thead><tr><th>Сар</th><th>Үйлдэл</th><th>Огноо</th><th>Хэрэглэгч</th><th>Баланс</th></tr></thead>
            <tbody>
              ${cfg.close_logs.length === 0
                ? '<tr><td colspan="5" class="muted">Хаалтын түүх хараахан алга.</td></tr>'
                : cfg.close_logs.slice(0, 20).map(l => `
                  <tr>
                    <td><b>${esc(l.month)}</b></td>
                    <td>${l.action === "CLOSED" ? '<span class="badge b-ok">Түгжсэн</span>' : '<span class="badge b-warn">Нээсэн</span>'}</td>
                    <td>${esc(l.at)}</td>
                    <td>${esc(l.by)}</td>
                    <td>${l.trialBalanced ? "ТЭНЦСЭН" : "ЗӨРҮҮТЭЙ (" + fmtMoney(l.diff) + ")"}</td>
                  </tr>`).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else if (activeSubTab === "journal") {
      const entries = buildJournalEntries(m);
      const isBalancesMode = trialBalanceMode === "balances";
      const balRep = isBalancesMode ? buildEndingBalanceReport(m, showZeroBalances) : null;
      const modeTitle = isBalancesMode
        ? `Үлдэгдэл дансны баланс (${esc(m)})`
        : (trialBalanceMode === "closing"
          ? `Хаалтын дараах гүйлгээ баланс (${esc(m)})`
          : `Гүйлгээ баланс (${esc(m)})`);
      const activeBalanced = isBalancesMode ? balRep.balanced : tb.balanced;

      bodyHtml = `
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <b>${modeTitle} — <span style="color:${activeBalanced ? "var(--success)" : "var(--danger)"};">${activeBalanced ? "ТЭНЦСЭН" : "ЗӨРҮҮТЭЙ"}</span></b>
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
              <div style="display:inline-flex; border:1px solid var(--border, #cbd5e1); border-radius:6px; overflow:hidden;">
                <button type="button" class="${trialBalanceMode === "gross" ? "btn-primary" : "btn-light"} btn-sm" style="border-radius:0;border:0;" onclick="AccountingEngine.setTrialBalanceMode('gross')">Эргэлт</button>
                <button type="button" class="${trialBalanceMode === "closing" ? "btn-primary" : "btn-light"} btn-sm" style="border-radius:0;border:0;" onclick="AccountingEngine.setTrialBalanceMode('closing')">Хаалттай (3401)</button>
                <button type="button" class="${trialBalanceMode === "balances" ? "btn-primary" : "btn-light"} btn-sm" style="border-radius:0;border:0;" onclick="AccountingEngine.setTrialBalanceMode('balances')">Үлдэгдэл данс</button>
              </div>
              ${isBalancesMode ? `
                <label style="display:flex; align-items:center; gap:4px; font-size:12px; cursor:pointer; white-space:nowrap;">
                  <input type="checkbox" ${showZeroBalances ? "checked" : ""} onchange="AccountingEngine.toggleShowZeroBalances(this.checked)" /> 0 үлдэгдэлтэйг харуулах
                </label>
              ` : `
                <label style="display:flex; align-items:center; gap:5px; font-size:12px; cursor:pointer; white-space:nowrap;">
                  <input type="checkbox" ${showClosingEntries ? "checked" : ""} onchange="AccountingEngine.toggleShowClosingEntries(this.checked)" /> Хаалтын дараах (3401)
                </label>
              `}
              <button type="button" class="btn-light btn-sm" onclick="AccountingEngine.exportTrialBalanceCSV('${esc(m)}')">Баланс CSV</button>
              <button type="button" class="btn-light btn-sm" onclick="AccountingEngine.exportJournalCSV('${esc(m)}')">Журнал CSV</button>
            </div>
          </div>
          ${isBalancesMode ? `
            ${!balRep.hasClosing ? `
              <div style="margin-top:10px;padding:8px 12px;border-radius:8px;background:#fffbeb;border:1px solid #f59e0b;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:12.5px;">
                <span><b>Анхаар:</b> ${esc(m)} сарын хаалтын бичилт (3401) үүсээгүй тул зөвхөн 1xxx–3xxx дансуудыг үлдэгдлээр харуулж байна.</span>
                <button type="button" class="btn-primary btn-sm" onclick="AccountingEngine.generateClosingEntries('${esc(m)}')">🧾 Хаалтын бичилт (3401)</button>
              </div>
            ` : ""}
            <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:10px; margin-top:10px;">
              <div class="kpi"><div class="muted">Нийт Актив (1xxx)</div><b>${fmtMoney(balRep.assetTotal)}</b></div>
              <div class="kpi"><div class="muted">Пассив + Өмч (2xxx–3xxx)</div><b>${fmtMoney(balRep.liabilityEquityTotal)}</b></div>
              <div class="kpi"><div class="muted">Тэнцлийн зөрүү</div><b style="color:${balRep.diff === 0 ? "var(--success)" : "var(--danger)"};">${fmtMoney(balRep.diff)}</b></div>
            </div>
            <table>
              <thead><tr><th>Данс</th><th class="right">Дебет үлдэгдэл</th><th class="right">Кредит үлдэгдэл</th><th class="right">Цэвэр зөрүү</th></tr></thead>
              <tbody>
                ${balRep.rows.length === 0
                  ? '<tr><td colspan="4" class="muted">Үлдэгдэлтэй данс алга.</td></tr>'
                  : balRep.rows.map(r => `
                    <tr>
                      <td><button type="button" class="btn-light btn-sm" onclick="AccountingEngine.showLedgerModal('${esc(r.account)}')">${esc(r.account)}</button></td>
                      <td class="right">${r.debitBalance ? fmtMoney(r.debitBalance) : "—"}</td>
                      <td class="right">${r.creditBalance ? fmtMoney(r.creditBalance) : "—"}</td>
                      <td class="right">${r.net >= 0 ? fmtMoney(r.net) : "-" + fmtMoney(Math.abs(r.net))}</td>
                    </tr>`).join("") +
                    `<tr class="total-row"><td>НИЙТ</td><td class="right">${fmtMoney(balRep.debitTotal)}</td><td class="right">${fmtMoney(balRep.creditTotal)}</td><td class="right">${fmtMoney(balRep.diff)}</td></tr>`}
              </tbody>
            </table>
          ` : `
            <table>
              <thead><tr><th>Данс</th><th class="right">Дебет</th><th class="right">Кредит</th></tr></thead>
              <tbody>
                ${tb.rows.length === 0
                  ? '<tr><td colspan="3" class="muted">Сонгосон сард гүйлгээ алга.</td></tr>'
                  : tb.rows.map(r => `<tr><td><button type="button" class="btn-light btn-sm" onclick="AccountingEngine.showLedgerModal('${esc(r.account)}')">${esc(r.account)}</button></td><td class="right">${fmtMoney(r.debit)}</td><td class="right">${fmtMoney(r.credit)}</td></tr>`).join("") +
                    `<tr class="total-row"><td>НИЙТ</td><td class="right">${fmtMoney(tb.debitTotal)}</td><td class="right">${fmtMoney(tb.creditTotal)}</td></tr>`}
              </tbody>
            </table>
          `}
        </div>
        <div class="card">
          <b>Автомат журнал бичилт (${entries.length} мөр)</b>
          <table>
            <thead><tr><th>Огноо</th><th>Баримт</th><th>Утга</th><th>Дт</th><th>Кт</th><th class="right">Дүн</th></tr></thead>
            <tbody>
              ${entries.slice(0, 120).map(e => `
                <tr><td>${esc(e.date)}</td><td>${esc(e.doc)}</td><td>${esc(e.desc)}</td><td><b>${esc(e.debitAcc)}</b></td><td><b>${esc(e.creditAcc)}</b></td><td class="right">${fmtMoney(e.amount)}</td></tr>
              `).join("") || '<tr><td colspan="6" class="muted">Журналын бичилт алга.</td></tr>'}
            </tbody>
          </table>
        </div>
      `;
    } else if (activeSubTab === "aging") {
      const ar = buildArAging();
      bodyHtml = `
        <div class="card">
          <b>Авлагын насжилтын хураангуй (AR Aging)</b>
          <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px; margin-top:10px;">
            <div class="kpi"><div class="muted">0–30 хоног</div><b>${fmtMoney(ar.buckets.d0_30)}</b></div>
            <div class="kpi"><div class="muted">31–60 хоног</div><b>${fmtMoney(ar.buckets.d31_60)}</b></div>
            <div class="kpi"><div class="muted">61–90 хоног</div><b>${fmtMoney(ar.buckets.d61_90)}</b></div>
            <div class="kpi"><div class="muted">90+ хоног</div><b style="color:var(--danger);">${fmtMoney(ar.buckets.d90_plus)}</b></div>
            <div class="kpi"><div class="muted">Нийт авлага</div><b>${fmtMoney(ar.buckets.total)}</b></div>
          </div>
        </div>
        <div class="card">
          <b>Авлагын дэлгэрэнгүй (${ar.rows.length})</b>
          <table>
            <thead><tr><th>Огноо</th><th>Баримт</th><th>Харилцагч</th><th>Хоног</th><th>Бүлэг</th><th class="right">Үлдэгдэл</th><th class="no-print">Баримт</th></tr></thead>
            <tbody>
              ${ar.rows.length === 0
                ? '<tr><td colspan="7" class="muted">Хугацаа хэтэрсэн авлага алга.</td></tr>'
                : ar.rows.map(r => `
                  <tr>
                    <td>${esc(r.date)}</td><td><b>${esc(r.doc)}</b></td><td>${esc(r.customer)}</td>
                    <td class="right">${r.days}</td><td>${esc(r.bucket)}</td>
                    <td class="right"><b>${fmtMoney(r.rem)}</b></td>
                    <td class="no-print"><button type="button" class="btn-light btn-sm" onclick="AccountingEngine.printSaleReceipt('${esc(r.id)}')">Хэвлэх</button></td>
                  </tr>`).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else if (activeSubTab === "tax") {
      const vat = buildVatReport(m);
      const pTax = buildPayrollTaxReports(m);
      const cashList = getActiveCash().filter(c => !m || String(c.date || "").startsWith(m)).slice(0, 30);
      bodyHtml = `
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <b>Татвар & НДШ тайлангийн багц (${esc(m)})</b>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn-primary btn-sm" onclick="AccountingEngine.exportVatReportCSV('${esc(m)}')">НӨАТ (TT-03a) CSV</button>
              <button type="button" class="btn-primary btn-sm" onclick="AccountingEngine.exportPitReportCSV('${esc(m)}')">ХХОАТ (TT-11) CSV</button>
              <button type="button" class="btn-primary btn-sm" onclick="AccountingEngine.exportNdshReportCSV('${esc(m)}')">НДШ (НД-8) CSV</button>
            </div>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:10px; margin-top:10px;">
            <div class="kpi"><div class="muted">Борлуулалтын НӨАТ</div><b>${fmtMoney(vat.salesVat)}</b></div>
            <div class="kpi"><div class="muted">Худалдан авалтын НӨАТ</div><b>${fmtMoney(vat.purchaseVat)}</b></div>
            <div class="kpi"><div class="muted">Төлөх НӨАТ</div><b>${fmtMoney(vat.netPayableVat)}</b></div>
            <div class="kpi"><div class="muted">ХХОАТ (TT-11)</div><b>${fmtMoney(pTax.totals.pit)}</b></div>
            <div class="kpi"><div class="muted">НДШ (Ажилтан ${pTax.empRatePct}%)</div><b>${fmtMoney(pTax.totals.empNdsh)}</b></div>
            <div class="kpi"><div class="muted">НДШ (Байгууллага ${pTax.orgRatePct}%)</div><b>${fmtMoney(pTax.totals.orgNdsh)}</b></div>
          </div>
        </div>
        <div class="card">
          <b>Кассын орлого/зарлагын ордер (НХ-1 / НХ-2) шууд хэвлэх</b>
          <table>
            <thead><tr><th>Огноо</th><th>Төрөл</th><th>Данс</th><th>Тайлбар</th><th class="right">Дүн</th><th class="no-print">Хэвлэх</th></tr></thead>
            <tbody>
              ${cashList.length === 0
                ? '<tr><td colspan="6" class="muted">Сонгосон сард кассын гүйлгээ алга.</td></tr>'
                : cashList.map(c => `
                  <tr>
                    <td>${esc(c.date)}</td>
                    <td>${c.type === "Орлого" ? '<span class="badge b-ok">Орлого</span>' : '<span class="badge b-bad">Зарлага</span>'}</td>
                    <td>${esc(c.account)}</td>
                    <td>${esc(c.desc)}${c.docNo ? ` <span class="muted">(№ ${esc(c.docNo)})</span>` : ""}</td>
                    <td class="right"><b>${fmtMoney(c.amount)}</b>${c.vatIncluded ? `<div class="muted" style="font-size:11px;">НӨАТ: ${fmtMoney(c.vatAmount || Math.round((Number(c.amount) || 0) - (Number(c.amount) || 0) / 1.1))}</div>` : ""}</td>
                    <td class="no-print"><button type="button" class="btn-light btn-sm" onclick="AccountingEngine.printCashVoucher('${esc(c.id)}')">Ордер хэвлэх</button></td>
                  </tr>`).join("")}
            </tbody>
          </table>
        </div>
      `;
    }

    host.innerHTML = (typeof navHTML === "string" ? navHTML : "") + bodyHtml;
  }
function fmtAmt(n) {
    if (typeof global.fmtMoney === "function") return global.fmtMoney(n);
    return Number(n || 0).toLocaleString("en-US") + " ₮";
  }

  function showAccountLedgerModal(accountCode, monthOverride = null) {
    const host = document.getElementById("accountingLedgerModal");
    const wrap = document.getElementById("accountingLedgerModalWrap") || host?.parentElement;
    if (!host || !wrap) return;

    const code = String(accountCode || "").trim();
    const monthVal = monthOverride === null ? getCurrentMonthKey() : String(monthOverride || "");
    const allRows = buildJournalEntries("").filter((e) => e.debitAcc === code || e.creditAcc === code);

    const opening = monthVal
      ? allRows
          .filter((e) => String(e.date || "").slice(0, 7) < monthVal)
          .reduce((bal, e) => bal + (e.debitAcc === code ? e.amount : 0) - (e.creditAcc === code ? e.amount : 0), 0)
      : 0;

    const rows = allRows
      .filter((e) => !monthVal || String(e.date || "").startsWith(monthVal))
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));

    let running = opening;
    const bodyHtml = rows.length
      ? rows.map((r) => {
          const dr = r.debitAcc === code ? r.amount : 0;
          const cr = r.creditAcc === code ? r.amount : 0;
          running += dr - cr;
          return `
            <tr>
              <td>${esc(r.date)}</td>
              <td>${esc(r.doc)}</td>
              <td>${esc(r.desc)}</td>
              <td class="right">${dr ? fmtAmt(dr) : "—"}</td>
              <td class="right">${cr ? fmtAmt(cr) : "—"}</td>
              <td class="right"><b>${fmtAmt(running)}</b></td>
              <td>${esc(r.debitAcc)} / ${esc(r.creditAcc)}</td>
            </tr>`;
        }).join("")
      : `<tr><td colspan="7" class="muted">Сонгосон хугацаанд энэ дансанд гүйлгээ алга.</td></tr>`;

    host.innerHTML = `
      <div class="modal-card" style="max-width:940px;background:#fff;padding:16px;border-radius:10px;max-height:85vh;overflow:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
          <h2 style="margin:0;">Ерөнхий дэвтэр — Данс ${esc(code)}</h2>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input type="month" value="${esc(monthVal)}" onchange="AccountingEngine.showLedgerModal('${esc(code)}', this.value)" />
            <button type="button" class="btn-light btn-sm" onclick="AccountingEngine.showLedgerModal('${esc(code)}', '')">Бүх хугацаа</button>
            <button type="button" class="btn-light btn-sm" onclick="AccountingEngine.hideLedgerModal()">Хаах</button>
          </div>
        </div>
        <div class="muted" style="margin-bottom:8px;">
          Эхний үлдэгдэл: <b>${fmtAmt(opening)}</b> • Эцсийн үлдэгдэл: <b>${fmtAmt(running)}</b> • Мөр: <b>${rows.length}</b>
        </div>
        <table>
          <thead>
            <tr>
              <th>Огноо</th><th>Баримт</th><th>Утга</th>
              <th class="right">Дт (${esc(code)})</th><th class="right">Кт (${esc(code)})</th>
              <th class="right">Үлдэгдэл</th><th>Дт/Кт</th>
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>`;
    wrap.style.display = "flex";
  }

  function hideAccountLedgerModal() {
    const wrap = document.getElementById("accountingLedgerModalWrap");
    if (wrap) wrap.style.display = "none";
  }
  global.AccountingEngine = {
    DEFAULT_ACCOUNT_MAP,
    getOrgAccountingSettings,
    setOrgAccountingSettings,
    updateAccountCode,
    isPeriodClosed,
    toggleClosePeriod,
    computeProductValuation,
    buildJournalEntries,
    buildTrialBalance,
    buildEndingBalanceReport,
    detectDuplicates,
    runPreCloseChecklist,
    buildArAging,
    buildVatReport,
    buildPayrollTaxReports,
    exportJournalCSV,
    exportTrialBalanceCSV,
    exportVatReportCSV,
    exportPitReportCSV,
    exportNdshReportCSV,
    printCashVoucher,
    printSaleReceipt,
    setSubTab,
    renderAccountingTab,
    showLedgerModal: showAccountLedgerModal,
    hideLedgerModal: hideAccountLedgerModal,
    assertPeriodOpen,
    generateClosingEntries,
    clearClosingEntries,
    toggleShowClosingEntries,
    setTrialBalanceMode,
    toggleShowZeroBalances
    };
  global.renderAccountingTab = renderAccountingTab;
})(window);
const AP_STORAGE_KEY = 'belen_ap_items_v1';
let apFilterMode = 'all';

function getApStateKey() {
  try {
    const orgCode = localStorage.getItem('belen_active_org_code_v1') || 'org_default_v1';
    return `belen_sales_payroll_v13_${orgCode}`;
  } catch (_) {
    return 'belen_sales_payroll_v13_org_default_v1';
  }
}

function loadApItems() {
  try {
    if (typeof state === 'object' && state && Array.isArray(state.apBills)) {
      return state.apBills;
    }
    const rawState = localStorage.getItem(getApStateKey());
    if (rawState) {
      const parsed = JSON.parse(rawState);
      if (Array.isArray(parsed.apBills)) return parsed.apBills;
    }
  } catch (_) {}
  return [];
}

function saveApItems(items) {
  const arr = Array.isArray(items) ? items : [];
  try {
    if (typeof state === 'object' && state) {
      state.apBills = arr;
    }
    const key = getApStateKey();
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      parsed.apBills = arr;
      localStorage.setItem(key, JSON.stringify(parsed));
    }
  } catch (_) {}
}
window.getApJournalEntries = function getApJournalEntries() {
  const bills = loadApItems();
  const entries = [];
  for (const b of bills) {
    const amount = Number(
      b.amount || b.originalAmount || b.total || b.balance || 0
    );
    if (!amount) continue;
    const hasVat = Boolean(b.hasVat);
    const expenseAcc = String(b.expenseAcc || '7209');
    const vatAmt = hasVat ? Math.round(amount - amount / 1.1) : 0;
    const netAmt = amount - vatAmt;
    const base = {
      id: b.id,
      date: b.dueDate || '',
      doc: b.doc || '',
      vendor: b.vendor || '',
      paid: Boolean(b.paid)
    };
    if (vatAmt > 0) {
      entries.push({ ...base, account: '1405', debit: vatAmt, credit: 0 });
    }
    entries.push({ ...base, account: expenseAcc, debit: netAmt, credit: 0 });
    entries.push({ ...base, account: '2101', debit: 0, credit: amount });
  }
  return entries;
};
function ensureApAgingCard() {
  if (document.getElementById('apAgingCard')) return;
  const arHeading = Array.from(document.querySelectorAll('h2, h3, div'))
    .find((el) => /Авлагын дэлгэрэнгүй/i.test(el.textContent || ''));
  const anchorCard = arHeading ? (arHeading.closest('.card') || arHeading.parentElement) : null;
  const targetParent = anchorCard ? anchorCard.parentElement : document.querySelector('#tab-ar, .tab-panel.active');
  if (!targetParent) return;

  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="card" id="apAgingCard" style="margin-top:14px;">
      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px;">
        <h2 style="margin:0;">Өглөгийн насжилтын хураангуй (AP Aging)</h2>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <button type="button" class="btn-light btn-sm" onclick="window.setApFilter('all')">Бүгд</button>
          <button type="button" class="btn-light btn-sm" onclick="window.setApFilter('overdue')">Хугацаа хэтэрсэн</button>
          <button type="button" class="btn-light btn-sm" onclick="window.setApFilter('7d')">7 хоногт төлөх</button>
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
        <summary style="cursor:pointer;font-weight:700;font-size:14px;list-style:none;display:flex;align-items:center;justify-content:space-between;">
          <span>+ Өглөг бүртгэх</span>
          <span style="font-size:12px;font-weight:500;color:#64748b;">Нээх / Хураах</span>
        </summary>
        <div style="margin-top:12px;">
          <div class="grid-4" style="gap:10px;margin-bottom:10px;">
            <div><label>Нийлүүлэгч</label><input type="text" id="apVendor" placeholder="Нийлүүлэгчийн нэр..." /></div>
            <div><label>Баримт №</label><input type="text" id="apDoc" placeholder="AP-101" /></div>
            <div><label>Үлдэгдэл дүн (₮)</label><input type="number" id="apAmount" min="0" step="any" placeholder="0" /></div>
            <div><label>Төлөх огноо</label><input type="date" id="apDueDate" /></div>
          </div>
          <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">
            <label style="display:flex;gap:6px;align-items:center;margin:0;">
              <span>Зардлын данс</span>
              <select id="apExpenseAcc">
                <option value="7209">7209 — Бусад зардал</option>
                <option value="7201">7201 — Шатахуун / Тээвэр</option>
                <option value="7205">7205 — Оффис / Ашиглалт</option>
              </select>
            </label>
            <label style="display:flex;gap:6px;align-items:center;margin:0;">
              <input type="checkbox" id="apHasVat" />
              <span>НӨАТ-тай (1405)</span>
            </label>
            <button type="button" class="btn-primary btn-sm" onclick="window.addApItem()">+ Өглөг нэмэх</button>
          </div>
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
    </div>
  `;

  if (anchorCard && anchorCard.nextSibling) {
    targetParent.insertBefore(wrap.firstElementChild, anchorCard.nextSibling);
  } else {
    targetParent.appendChild(wrap.firstElementChild);
  }
}

window.addApItem = function addApItem() {
  const vendor = (document.getElementById('apVendor')?.value || '').trim();
  const doc = (document.getElementById('apDoc')?.value || '').trim() || 'AP-NEW';
  const amount = Number(document.getElementById('apAmount')?.value || 0);
 const dueDate = document.getElementById('apDueDate')?.value || new Date().toISOString().slice(0, 10);
  const hasVat = Boolean(document.getElementById('apHasVat')?.checked);
  const expenseAcc = (document.getElementById('apExpenseAcc')?.value || '').trim() || '7209';
  if (!vendor || amount <= 0) return;

  const items = loadApItems();
  items.push({
    id: 'ap_' + Date.now(),
    vendor,
    doc,
    amount,
    dueDate,
    hasVat,
    expenseAcc,
    paid: false
  });
  if (typeof state === "object" && state) {
    state.apBills = items;
  }
  if (typeof saveState === "function") {
    saveState();
  }
  if (typeof syncStateToCloud === "function") {
    syncStateToCloud();
  } else if (typeof pushCloudState === "function") {
    pushCloudState();
  }

  document.getElementById('apVendor').value = '';
  document.getElementById('apDoc').value = '';
  document.getElementById('apAmount').value = '';
  window.renderApAging();
};

window.payApItem = function payApItem(id) {
  const current = loadApItems();
  const target = current.find((x) => x.id === id);
  const payAmount = target ? Number(target.paidAmount || target.amount) || 0 : 0;

  const items = current.map((x) =>
      x.id === id
        ? {
            ...x,
            paid: true,
            originalAmount: Number(x.originalAmount || x.amount || x.paidAmount) || 0,
            paidAmount: Number(x.paidAmount || x.amount) || 0,
            paidAt: new Date().toISOString().slice(0, 10)
          }
        : x
    );
  saveApItems(items);

  if (typeof state === "object" && state) {
    state.apBills = items;
    if (target && payAmount > 0) {
      if (!Array.isArray(state.cashTx)) state.cashTx = [];
      const txId = "ap_pay_" + id;
      if (!state.cashTx.some((tx) => tx && tx.id === txId)) {
        state.cashTx.push({
          id: txId,
          date: new Date().toISOString().slice(0, 10),
          desc: `[${target.vendor || ""}] ${target.doc || id} • Өглөг төлөлт`,
          type: "Зарлага",
          docNo: target.doc || "",
          amount: payAmount
        });
      }
    }
  }

  if (typeof saveState === "function") {
    saveState();
  }
  if (typeof syncStateToCloud === "function") {
    syncStateToCloud();
  } else if (typeof pushCloudState === "function") {
    pushCloudState();
  }

  if (typeof window.renderApAging === "function") {
    window.renderApAging();
  }
};

window.setApFilter = function setApFilter(mode) {
  apFilterMode = mode;
  window.renderApAging();
};

window.exportApCsv = function exportApCsv() {
  const items = loadApItems();
  const rows = [['DueDate', 'Doc', 'Vendor', 'Amount', 'Status']];
  items.forEach((x) => rows.push([x.dueDate, x.doc, x.vendor, x.amount, x.paid ? 'Paid' : 'Open']));
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'ap_aging.csv';
  a.click();
};

window.renderApAging = function renderApAging() {
  ensureApAgingCard();
  const apGrid = document.querySelector('#apAgingCard .sales-kpi-4');
  if (apGrid) {
    apGrid.style.display = 'grid';
    apGrid.style.gridTemplateColumns = 'repeat(4, minmax(0, 1fr))';
    apGrid.style.gap = '12px';
    apGrid.querySelectorAll('.kpi').forEach((k) => { k.style.minWidth = '0'; });
  }
  const tbody = document.getElementById('apAgingTbody');
  if (!tbody) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const items = loadApItems().filter((x) => !x.paid && Number(x.amount || 0) > 0);

  let b0_30 = 0, b31_60 = 0, b61Plus = 0, total = 0;
  const enriched = items.map((x) => {
    const due = new Date(x.dueDate + 'T00:00:00');
    const diffDays = Math.round((today - due) / 86400000);
    const amt = Number(x.amount || 0);
    total += amt;

    let bucket = '0–30 хоног';
    if (diffDays > 60) { b61Plus += amt; bucket = '61–90+ хоног'; }
    else if (diffDays > 30) { b31_60 += amt; bucket = '31–60 хоног'; }
    else { b0_30 += amt; }

    return { ...x, diffDays, bucket, amt };
  });

  const filtered = enriched.filter((x) => {
    if (apFilterMode === 'overdue') return x.diffDays > 0;
    if (apFilterMode === '7d') return x.diffDays >= -7 && x.diffDays <= 0;
    return true;
  });

  const fmt = (n) => Number(n || 0).toLocaleString('en-US') + ' ₮';
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };

  setTxt('apAge0_30', fmt(b0_30));
  setTxt('apAge31_60', fmt(b31_60));
  setTxt('apAge61Plus', fmt(b61Plus));
  setTxt('apAgeTotal', fmt(total));

  const mount = document.getElementById('accountingEngineMount') || document;
  const arCards = Array.from(mount.querySelectorAll('.card'));
  const arSummaryCard = arCards.find((c) => /Авлагын насжилтын хураангуй/i.test(c.textContent || ''));
  const arKpi = Array.from(arSummaryCard?.querySelectorAll('.kpi, [class*="kpi"]') || [])
    .find((k) => /Нийт авлага/i.test(k.textContent || ''));

  let arNum = Number(String(arKpi?.querySelector('.val, .value, b, strong')?.textContent || '').replace(/[^\d.-]/g, '')) || 0;

  if (!arNum) {
    const arTable = Array.from(mount.querySelectorAll('table')).find((t) =>
      /INV-|Авлагын дэлгэрэнгүй/i.test((t.closest('.card')?.textContent || '') + t.textContent)
    );
    if (arTable) {
      arNum = Array.from(arTable.querySelectorAll('tbody tr')).reduce((sum, tr) => {
        const cells = Array.from(tr.querySelectorAll('td'));
        const amtCell = cells.find((td) => /₮/.test(td.textContent || '')) || cells[cells.length - 2];
        const v = Number(String(amtCell?.textContent || '').replace(/[^\d.-]/g, '')) || 0;
        return sum + v;
      }, 0);
    }
  }

  const net = arNum - total;
  setTxt('arApNetVal', fmt(net));
  const netEl = document.getElementById('arApNetVal');
  if (netEl) netEl.style.color = net < 0 ? '#dc2626' : '#15803d';
  tbody.innerHTML = filtered.length
    ? filtered.map((x) => `
        <tr>
          <td class="nowrap">${x.dueDate}</td>
          <td><b>${x.doc}</b></td>
          <td>${x.vendor}</td>
          <td class="num">${x.diffDays > 0 ? `+${x.diffDays} хоног` : `${Math.abs(x.diffDays)} хоног үлдсэн`}</td>
          <td>${x.bucket}</td>
          <td class="num"><b>${fmt(x.amt)}</b></td>
          <td class="nowrap"><button type="button" class="btn-light btn-sm" onclick="window.payApItem('${x.id}')">Төлөгдсөн</button></td>
        </tr>
      `).join('')
    : `<tr><td colspan="7" style="text-align:center;color:#64748b;">Бүртгэлтэй нээлттэй өглөг алга.</td></tr>`;
};

document.addEventListener('click', (e) => {
  if (e.target && /Авлага/i.test(e.target.textContent || '')) {
    setTimeout(() => window.renderApAging && window.renderApAging(), 180);
  }
});
setTimeout(() => window.renderApAging && window.renderApAging(), 400);
function ensureApAgingCard() {
  const mount = document.getElementById('accountingEngineMount');
  if (!mount) return;
  if (document.getElementById('apAgingCard')) return;

  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="card" id="apAgingCard" style="margin-top:14px;">
      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px;">
        <h2 style="margin:0;">Өглөгийн насжилтын хураангуй (AP Aging)</h2>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <button type="button" class="btn-light btn-sm" onclick="window.setApFilter('all')">Бүгд</button>
          <button type="button" class="btn-light btn-sm" onclick="window.setApFilter('overdue')">Хугацаа хэтэрсэн</button>
          <button type="button" class="btn-light btn-sm" onclick="window.setApFilter('7d')">7 хоногт төлөх</button>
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
        <summary style="cursor:pointer;font-weight:700;font-size:14px;list-style:none;display:flex;align-items:center;justify-content:space-between;">
          <span>+ Өглөг бүртгэх</span>
          <span style="font-size:12px;font-weight:500;color:#64748b;">Нээх / Хураах</span>
        </summary>
        <div style="margin-top:12px;">
          <div class="grid-3" style="gap:10px;margin-bottom:10px;">
        <div><label>Нийлүүлэгч</label><input type="text" id="apVendor" placeholder="Нийлүүлэгчийн нэр..."></div>
        <div><label>Баримт №</label><input type="text" id="apDoc" placeholder="AP-101"></div>
        <div><label>Үлдэгдэл дүн (₮)</label><input type="number" id="apAmount" min="0" step="any" placeholder="0"></div>
      </div>
      <div class="grid-3" style="gap:10px;margin-bottom:10px;align-items:end;">
        <div><label>Төлөх огноо</label><input type="date" id="apDueDate"></div>
        <div>
          <label>Зардлын данс</label>
          <select id="apExpenseAcc">
            <option value="7209" selected>7209 — Бусад зардал</option>
            <option value="7201">7201 — Цалингийн зардал</option>
            <option value="7205">7205 — Түрээс / Ашиглалт</option>
          </select>
        </div>
        <div style="padding-bottom:6px;">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;margin:0;">
            <input type="checkbox" id="apHasVat">
            <span>НӨАТ-тай (1405)</span>
          </label>
        </div>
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
    </div>
  `;
  mount.appendChild(wrap.firstElementChild);
}
