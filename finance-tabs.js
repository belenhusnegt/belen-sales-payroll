// 5. finance-tabs.js — Finance Extension Tabs & Shared Financial Bridges
(function () {
  window.BelenFinanceBridge = {
    getOrgId: function () {
      return typeof STATE_ROW_ID === "string" ? STATE_ROW_ID : "org_default_v1";
    },
    getAccountBalances: function () {
      return typeof getAccountBalances === "function"
        ? getAccountBalances()
        : { cashBal: 0, bankBal: 0, netBal: 0 };
    },
    getActiveSales: function () {
      return typeof getActiveSalesTx === "function" ? getActiveSalesTx() : [];
    },
    getActiveCash: function () {
      return typeof getActiveCashTx === "function" ? getActiveCashTx() : [];
    },
    getPayrollRows: function () {
      return typeof getCurrentMonthPayrollRows === "function" ? getCurrentMonthPayrollRows() : [];
    }
  };

  // Зөвхөн тестлэх байгууллагын org_id (бусад байгууллагад шинэ таб харагдахгүй, орохгүй)
  const FINANCE_BETA_ORGS = new Set([
    "aa3e159f-ae26-40f3-a535-22ccfe50250e"
  ]);

  let activeGroup = "sales";
  let activeTabId = "dashboard";

  function resolveSession(session) {
    if (session && session.org_id) return session;
    const orgId = window.BelenFinanceBridge.getOrgId();
    const role =
      window.currentRole ||
      window.currentUserRole ||
      (window.currentSession && window.currentSession.role) ||
      "admin";
    return { org_id: orgId, role: role };
  }

  function canAccessFinanceClosing(session) {
    const s = resolveSession(session);
    if (!s || !s.org_id) return false;
    const role = String(s.role || "").toLowerCase();
    const roleOk = ["admin", "accountant", "finance"].includes(role);
    return roleOk && FINANCE_BETA_ORGS.has(s.org_id);
  }

  function getTabCatalog(session) {
    const tabs = [
      { id: "dashboard", group: "sales", label: "1. Хяналтын самбар & Борлуулалт" },
      { id: "kpi",       group: "sales", label: "3. KPI & Урамшуулал" },
      { id: "reports",   group: "sales", label: "4. Бүтээгдэхүүн & Харилцагч" },
      { id: "inventory", group: "sales", label: "7. Бараа материал & Үлдэгдэл" },

      { id: "reconcile", group: "finance", label: "2. Дансны хуулга тулгалт" },
      { id: "payroll",   group: "finance", label: "5. Цалин & Баг" },
      { id: "cash",      group: "finance", label: "6. Касс & Банк" },
      { id: "admin",     group: "finance", label: "8. Эрх & Салбар (Админ)" }
    ];

    if (canAccessFinanceClosing(session)) {
      tabs.push({
        id: "finance-closing",
        group: "finance",
        label: "9. Хаалт & Тайлан (Beta)"
      });
    }

    return tabs;
  }

  function syncGroupButtons() {
    document.querySelectorAll(".group-tab[data-group]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.group === activeGroup);
    });
  }

  function renderNav(session) {
    const bar = document.getElementById("subTabsBar");
    if (!bar) return;

    const catalog = getTabCatalog(session);
    const items = catalog.filter(t => t.group === activeGroup);

    bar.innerHTML = items
      .map(tab => {
        const isActive = tab.id === activeTabId ? " active" : "";
        return `<button type="button" class="tab-btn${isActive}" data-tab="${tab.id}" onclick="switchTabSafe('${tab.id}')">${tab.label}</button>`;
      })
      .join("");

    syncGroupButtons();
  }

  function applyGroupChrome(group) {
    const isAccounting = group === "accounting";
    const filterCard = document.getElementById("sharedFilterCard");
    if (filterCard) filterCard.style.display = isAccounting ? "none" : "";

    const accPanel = document.getElementById("tab-accounting");
    if (accPanel) {
      accPanel.style.display = isAccounting ? "block" : "none";
      accPanel.classList.toggle("active", isAccounting);
    }

    if (isAccounting) {
      document.querySelectorAll(".tab-panel").forEach(panel => {
        if (panel.id !== "tab-accounting") {
          panel.classList.remove("active");
          panel.style.display = "none";
        }
      });
    } else {
      document.querySelectorAll(".tab-panel").forEach(panel => {
        if (panel.id !== "tab-accounting") {
          panel.style.display = "";
        }
      });
    }

    document.querySelectorAll(".group-tab").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.group === group);
    });
  }

  window.switchGroupTab = function (group, session) {
  if (group === "accounting") {
    activeGroup = "accounting";
    window.__activeAcctSubTab = window.__activeAcctSubTab || "settings";
    if (typeof applyGroupChrome === "function") applyGroupChrome("accounting");
    if (typeof syncGroupButtons === "function") syncGroupButtons();

    const sub = document.getElementById("subTabsBar");
    if (sub) {
      const curSub = window.__activeAcctSubTab || "settings";
      const tabs = [
        ["settings", "1. Тохиргоо & Хаалт"],
        ["journal", "2. Журнал & Баланс"],
        ["aging", "3. Авлага (AR Aging)"],
        ["tax", "4. Татвар, НДШ & Ордер"]
      ];
      sub.innerHTML = tabs.map(([key, label]) =>
        `<button type="button" class="${curSub === key ? "btn-primary" : "btn-light"} btn-sm" data-acct-subtab="${key}">${label}</button>`
      ).join("");

      sub.querySelectorAll("[data-acct-subtab]").forEach(btn => {
        btn.onclick = () => {
          const key = btn.getAttribute("data-acct-subtab");
          window.__activeAcctSubTab = key;
          sub.querySelectorAll("[data-acct-subtab]").forEach(b => {
            const active = b.getAttribute("data-acct-subtab") === key;
            b.classList.toggle("btn-primary", active);
            b.classList.toggle("btn-light", !active);
          });
          if (window.AccountingEngine && typeof window.AccountingEngine.setSubTab === "function") {
            window.AccountingEngine.setSubTab(key);
          }
          if (window.AccountingEngine && typeof window.AccountingEngine.renderAccountingTab === "function") {
            window.AccountingEngine.renderAccountingTab();
            setTimeout(syncAcctOverviewVisibility, 60);
          setTimeout(syncAcctOverviewVisibility, 220);
          }
        };
      });
    }

    if (window.AccountingEngine && typeof window.AccountingEngine.renderAccountingTab === "function") {
      window.AccountingEngine.renderAccountingTab();
    }
    if (typeof window.autoRenderFinancialStatementsPack === "function") {
      setTimeout(window.autoRenderFinancialStatementsPack, 40);
    }
    if (typeof injectExtraExpenseCategories === "function") {
      setTimeout(injectExtraExpenseCategories, 80);
    }
    setTimeout(syncAcctOverviewVisibility, 60);
    setTimeout(syncAcctOverviewVisibility, 220);
    return;
  }

    const catalog = getTabCatalog(session);
    const items = catalog.filter(t => t.group === group);
    if (!items.length) return;

    applyGroupChrome(group);

    activeGroup = group;
    const keepCurrent = items.some(t => t.id === activeTabId);
    const nextTabId = keepCurrent ? activeTabId : items[0].id;
    window.switchTabSafe(nextTabId, session);
  };

  window.switchTabSafe = function (tabId, session) {
    const catalog = getTabCatalog(session);
    const target = catalog.find(t => t.id === tabId);

    if (!target) {
      activeGroup = "sales";
      activeTabId = "dashboard";
      renderNav(session);
      if (typeof window.switchTab === "function") {
        const btn = document.querySelector('#subTabsBar [data-tab="dashboard"]');
        window.switchTab("dashboard", btn || null);
      }
      return;
    }

    activeGroup = target.group;
    activeTabId = target.id;
    renderNav(session);

    if (typeof window.switchTab === "function") {
      const btn = document.querySelector(`#subTabsBar [data-tab="${target.id}"]`);
      window.switchTab(target.id, btn || null);
    }
    setTimeout(injectExtraExpenseCategories, 80);
  };

  window.BelenFinanceTabs = {
    canAccessFinanceClosing,
    getTabCatalog,
    renderNav
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      renderNav();
      injectExtraExpenseCategories();
    });
  } else {
    renderNav();
    injectExtraExpenseCategories();
  }
})();

// --- Зарлагын нэмэлт 7 ангилал & OPEX шүүлтүүр ---
const EXPENSE_CATEGORIES_EXTRA = [
  { value: "fixed_asset",     label: "Үндсэн хөрөнгө худалдан авалт (1601)", nonOpex: true },
  { value: "loan_principal",  label: "Зээлийн төлбөр / Үндсэн өр (2101)",     nonOpex: true },
  { value: "loan_interest",   label: "Зээлийн хүү / Санхүүгийн зардал (7301)", nonOpex: false },
  { value: "tax_settlement",  label: "Татвар, НДШ-ийн тооцоо (2401)",         nonOpex: true },
  { value: "deposit_advance", label: "Урьдчилгаа төлбөр / Барьцаа (1401)",   nonOpex: true },
  { value: "dividend_draw",   label: "Ногдол ашиг / Эзний татан авалт (3301)", nonOpex: true },
  { value: "staff_advance",   label: "Ажилчдын урьдчилгаа (1405)",           nonOpex: true }
];

const NON_OPEX_EXPENSE_CATEGORIES = new Set(
  EXPENSE_CATEGORIES_EXTRA.filter(c => c.nonOpex).map(c => c.value)
);

function injectExtraExpenseCategories() {
  const selects = Array.from(document.querySelectorAll("select")).filter(sel => {
    const txt = sel.textContent || "";
    return /7209|1501|Ерөнхий \/ Бусад зардал/.test(txt);
  });

  selects.forEach(sel => {
    const existingValues = new Set(Array.from(sel.options).map(o => o.value));
    const existingLabels = new Set(Array.from(sel.options).map(o => (o.textContent || "").trim()));

    EXPENSE_CATEGORIES_EXTRA.forEach(cat => {
      if (existingValues.has(cat.value) || existingLabels.has(cat.label)) return;
      const opt = document.createElement("option");
      opt.value = cat.value;
      opt.textContent = cat.label;
      sel.appendChild(opt);
    });
  });
}

function isOpexCashExpense(c) {
  if (!c || c.type !== "Зарлага") return false;
  if (c.category === "inventory" || c.linkedPayrollMonth) return false;
  if (NON_OPEX_EXPENSE_CATEGORIES.has(String(c.category || ""))) return false;

  const text = String(c.note || c.description || c.desc || c.categoryLabel || "");
  if (/үндсэн\s*хөрөнгө|fixed.?asset|1601|2101|3301|1401|1405/i.test(text)) {
    return false;
  }
  return true;
}

// --- Үндсэн хөрөнгийн ангилал (СТОУС/НББОУС жишиг) ---
const FIXED_ASSET_CATEGORIES = {
  it:        { label: "Компьютер / IT", defaultLifeMonths: 36 },
  vehicle:   { label: "Тээврийн хэрэгсэл", defaultLifeMonths: 60 },
  equipment: { label: "Тоног төхөөрөмж", defaultLifeMonths: 60 },
  furniture: { label: "Тавилга / Оффис", defaultLifeMonths: 84 },
  building:  { label: "Барилга / Байгууламж", defaultLifeMonths: 240 }
};

let editingFixedAssetId = null;

function persistFinanceState() {
  if (typeof saveState === "function") saveState();
  else if (typeof persistState === "function") persistState();
}

function isPeriodLocked(monthYm) {
  const m = String(monthYm || "");
  if (!m) return false;
  if (state.fixedAssetLocks && state.fixedAssetLocks[m]) return true;
  if (state.lockedMonths && state.lockedMonths[m]) return true;
  if (state.closedMonths && state.closedMonths[m]) return true;
  if (Array.isArray(state.periodLocks) && state.periodLocks.includes(m)) return true;
  return false;
}

// --- Үндсэн хөрөнгө & Элэгдлийн тооцоо ---
function computeFixedAssetsSummary(monthYm) {
  const m = String(monthYm || "2026-12");
  const lockedSnapshot = state.fixedAssetLocks?.[m];
  if (lockedSnapshot && Array.isArray(lockedSnapshot.rows)) {
    return {
      isLocked: true,
      rows: lockedSnapshot.rows,
      totalCost: Number(lockedSnapshot.totalCost) || 0,
      totalAccumDep: Number(lockedSnapshot.totalAccumDep) || 0,
      totalMonthlyDep: Number(lockedSnapshot.totalMonthlyDep) || 0,
      totalPriorAccumDep: Number(lockedSnapshot.totalPriorAccumDep) || 0,
      totalOpeningAccumDiff: Number(lockedSnapshot.totalOpeningAccumDiff) || 0,
      totalDisposalGainLoss: Number(lockedSnapshot.totalDisposalGainLoss) || 0,
      totalNbv: Number(lockedSnapshot.totalNbv) || 0
    };
  }

  const list = Array.isArray(state.fixedAssets) ? state.fixedAssets : [];
  const [targetY, targetM] = m.split("-").map(Number);

  let totalCost = 0;
  let totalAccumDep = 0;
  let totalMonthlyDep = 0;
  let totalPriorAccumDep = 0;
  let totalOpeningAccumDiff = 0;
  let totalDisposalGainLoss = 0;
  const rows = [];

  list.forEach((asset, idx) => {
    const status = asset.status || "active";
    const cost = Math.max(0, Number(asset.cost) || 0);
    const salvage = Math.max(0, Number(asset.salvage) || 0);
    const lifeMonths = Math.max(1, Number(asset.usefulLifeMonths) || 60);
    const depBase = Math.max(0, cost - salvage);
    const monthlyDep = depBase / lifeMonths;

    const acqParts = String(asset.acquiredDate || m).split("-").map(Number);
    const acqY = acqParts[0] || targetY;
    const acqM = acqParts[1] || targetM;

    const elapsedMonthsRaw = (targetY - acqY) * 12 + (targetM - acqM) + 1;
    const elapsedMonths = Math.max(0, Math.min(lifeMonths, elapsedMonthsRaw));
    const straightAccumDep = Math.min(depBase, elapsedMonths * monthlyDep);

    const hasOpeningAccum = asset.openingAccumDep !== undefined && asset.openingAccumDep !== null && asset.openingAccumDep !== "";
    const openingAccumDep = hasOpeningAccum ? Math.max(0, Number(asset.openingAccumDep) || 0) : null;
    const accumDep = hasOpeningAccum ? Math.min(depBase, openingAccumDep) : straightAccumDep;

    const isDisposedInOrBeforeMonth = status === "disposed" && asset.disposedMonth && String(asset.disposedMonth) <= m;
    const isDisposedThisMonth = status === "disposed" && String(asset.disposedMonth) === m;

    const currentMonthDep = (!isDisposedInOrBeforeMonth && elapsedMonthsRaw >= 1 && elapsedMonthsRaw <= lifeMonths) ? monthlyDep : 0;
    const priorAccumDep = Math.max(0, accumDep - currentMonthDep);
    const openingAccumDiff = hasOpeningAccum ? (accumDep - straightAccumDep) : 0;

    const nbvAtDisposal = Math.max(salvage, cost - accumDep);
    const disposalProceeds = Math.max(0, Number(asset.disposalProceeds) || 0);
    const disposalGainLoss = isDisposedThisMonth ? (disposalProceeds - nbvAtDisposal) : 0;

    const nbv = isDisposedInOrBeforeMonth ? 0 : Math.max(salvage, cost - accumDep);

    const catKey = asset.category || "equipment";
    const catLabel = FIXED_ASSET_CATEGORIES[catKey]?.label || "Тоног төхөөрөмж";

    if (!isDisposedInOrBeforeMonth) {
      totalCost += cost;
      totalAccumDep += accumDep;
      totalPriorAccumDep += priorAccumDep;
      totalOpeningAccumDiff += openingAccumDiff;
    }
    totalMonthlyDep += currentMonthDep;
    totalDisposalGainLoss += disposalGainLoss;

    rows.push({
      id: asset.id || `fa_${idx}`,
      name: asset.name || "Үндсэн хөрөнгө",
      category: catKey,
      categoryLabel: catLabel,
      acquiredDate: asset.acquiredDate || m,
      cost,
      salvage,
      usefulLifeMonths: lifeMonths,
      monthlyDep: currentMonthDep,
      priorAccumDep,
      accumDep,
      openingAccumDep,
      openingAccumDiff,
      status,
      disposedMonth: asset.disposedMonth || "",
      disposalProceeds,
      disposalGainLoss,
      isDisposedThisMonth,
      nbv
    });
  });

  return {
    isLocked: false,
    rows,
    totalCost,
    totalAccumDep,
    totalMonthlyDep,
    totalPriorAccumDep,
    totalOpeningAccumDiff,
    totalDisposalGainLoss,
    totalNbv: Math.max(0, totalCost - totalAccumDep)
  };
}

function buildAssetAuditChecks(fixedAssetsSummary, balance, monthYm) {
  const checks = [];
  const fmt = (n) =>
    typeof fmtMoney === "function"
      ? fmtMoney(n)
      : `${Math.round(Number(n) || 0).toLocaleString()} ₮`;

  (fixedAssetsSummary.rows || []).forEach(r => {
    if (r.accumDep > r.cost + 1) {
      checks.push({
        level: "error",
        text: `${r.name}: Хуримтлагдсан элэгдэл (${fmt(r.accumDep)}) анхны өртгөөс (${fmt(r.cost)}) хэтэрсэн байна.`
      });
    }
    const catCfg = FIXED_ASSET_CATEGORIES[r.category];
    if (catCfg && Math.abs(r.usefulLifeMonths - catCfg.defaultLifeMonths) >= 24) {
      checks.push({
        level: "warn",
        text: `${r.name}: Хугацаа (${r.usefulLifeMonths} сар) нь ${catCfg.label}-ийн жишиг (${catCfg.defaultLifeMonths} сар)-ээс хол зөрүүтэй байна.`
      });
    }
    if (r.openingAccumDiff && Math.abs(r.openingAccumDiff) >= 1) {
      checks.push({
        level: "warn",
        text: `${r.name}: Эхний хур. элэгдлийн зөрүү ${r.openingAccumDiff > 0 ? "+" : ""}${fmt(r.openingAccumDiff)} байна.`
      });
    }
  });

  if (Math.abs(fixedAssetsSummary.totalDisposalGainLoss) >= 1) {
    checks.push({
      level: "info",
      text: `${monthYm} сард данснаас хассан хөрөнгийн ашиг/алдагдал: ${fixedAssetsSummary.totalDisposalGainLoss > 0 ? "+" : ""}${fmt(fixedAssetsSummary.totalDisposalGainLoss)}.`
    });
  }

  if (balance && !balance.isBalanced) {
    checks.push({
      level: "error",
      text: `Баланс тэнцээгүй байна (Зөрүү: ${fmt(balance.balanceDiff)}). Эхний үлдэгдэл эсвэл сарын гүйлгээг шалгана уу.`
    });
  }

  return checks;
}

function buildFinancialStatementsPack(monthYm = "") {
  const m = monthYm || document.getElementById("fltMonth")?.value || new Date().toISOString().slice(0, 7);
  const activeSales = typeof getActiveSalesTx === "function" ? getActiveSalesTx() : (state.salesTx || []);
  const activeCash = typeof getActiveCashTx === "function" ? getActiveCashTx() : (state.cashTx || []);
  const activeMoves = typeof getActiveInventoryMovements === "function" ? getActiveInventoryMovements() : (state.inventoryMovements || []);

  const monthSales = activeSales.filter(s => !m || String(s.date || "").startsWith(m));
  const monthCash = activeCash.filter(c => !m || String(c.date || "").startsWith(m));

  const salesGross = monthSales.reduce((a, s) => a + (Number(s.amount) || 0), 0);
  const salesNet = monthSales.reduce((a, s) => a + (typeof getSaleNetAmount === "function" ? getSaleNetAmount(s) : (Number(s.amount) || 0)), 0);
  const salesVat = monthSales.reduce((a, s) => a + (typeof getSaleVatAmount === "function" ? getSaleVatAmount(s) : 0), 0);

  const prodMap = new Map((state.inventoryProducts || []).map(p => [p.id, p]));
  const cogs = activeMoves
    .filter(mv => (!m || String(mv.date || "").startsWith(m)) && mv.type === "SALE")
    .reduce((a, mv) => {
      const p = prodMap.get(mv.productId);
      const unitCost = Number(p?.costPrice ?? mv.unitCost ?? 0) || 0;
      return a + Math.abs(Number(mv.qty) || 0) * unitCost;
    }, 0);

  const grossProfit = salesNet - cogs;

  const cashIn = monthCash.filter(c => c.type === "Орлого").reduce((a, c) => a + (Number(c.amount) || 0), 0);
  const cashOut = monthCash.filter(c => c.type === "Зарлага").reduce((a, c) => a + (Number(c.amount) || 0), 0);
  const opex = monthCash.filter(isOpexCashExpense).reduce((a, c) => a + (Number(c.amount) || 0), 0);

  const lockedPayroll = state.payrollLockedMonths?.[m];
  const payrollRows = lockedPayroll ? Object.values(lockedPayroll.rows || {}) : [];
  const payrollExpense = payrollRows.reduce((a, r) => a + (Number(r.grossWithOt ?? r.gross) || 0), 0);

  const fixedAssetsSummary = computeFixedAssetsSummary(m);
  const depreciationExpense = fixedAssetsSummary.totalMonthlyDep;
  const priorAssetDep = fixedAssetsSummary.totalPriorAccumDep;
  const disposalGainLoss = fixedAssetsSummary.totalDisposalGainLoss || 0;

  const netIncome = grossProfit - opex - payrollExpense - depreciationExpense + disposalGainLoss;

  const { cashBal, bankBal, netBal } = typeof getAccountBalances === "function"
    ? getAccountBalances()
    : { cashBal: 0, bankBal: 0, netBal: 0 };

  const receivables = activeSales.reduce(
    (a, s) => a + Math.max(0, (Number(s.amount) || 0) - (Number(s.paid) || 0)),
    0
  );

  const invBalMap = new Map();
  activeMoves.forEach(mv => {
    const k = `${mv.productId}__${mv.branch || ""}`;
    invBalMap.set(k, (invBalMap.get(k) || 0) + (Number(mv.qty) || 0));
  });
  const inventoryAsset = (state.inventoryProducts || []).reduce((sum, p) => {
    const qty = [...invBalMap.entries()]
      .filter(([k]) => k.startsWith(`${p.id}__`))
      .reduce((s, [, q]) => s + q, 0);
    return sum + qty * (Number(p.costPrice) || 0);
  }, 0);

  const taxPaidThisMonth = monthCash
    .filter(c => c && c.type === "Зарлага" && c.category === "tax_settlement")
    .reduce((a, c) => a + (Number(c.amount) || 0), 0);

  const openingVatReceivable = Number(state.openingBalances?.vatReceivable ?? 0);
  const openingTaxPayable = Number(state.openingBalances?.taxPayable ?? 0);
  const remainingTaxPayable = Math.max(0, openingTaxPayable - taxPaidThisMonth);
  const unbackedTaxPayment = Math.max(0, taxPaidThisMonth - openingTaxPayable);
  const outputVatPayable = Math.max(0, salesVat);

  const fixedAssetNbv = fixedAssetsSummary.totalNbv;
  const totalAssets = netBal + receivables + inventoryAsset + fixedAssetNbv + openingVatReceivable;

  const unpaidPayrollLiability = (lockedPayroll && !state.payrollCashRecordedMonths?.[m])
    ? payrollRows.reduce((a, r) => a + (Number(r.net) || 0), 0)
    : 0;

  const openingEquity = Number(state.openingBalances?.equity ?? state.org_settings?.opening_equity ?? 0);
  const openingRetained = Number(state.openingBalances?.retainedEarnings ?? 0);
  const openingDebt = Number(state.openingBalances?.debt ?? 0);
  const retainedEarnings = openingRetained - priorAssetDep + netIncome;
  const totalLiabilitiesAndEquity =
    unpaidPayrollLiability + openingDebt + remainingTaxPayable + outputVatPayable + openingEquity + retainedEarnings;
  const balanceDiff = totalAssets - totalLiabilitiesAndEquity;

  const balanceObj = {
    cashBal,
    bankBal,
    receivables,
    inventoryAsset,
    fixedAssetCost: fixedAssetsSummary.totalCost,
    fixedAssetAccumDep: fixedAssetsSummary.totalAccumDep,
    fixedAssetNbv,
    openingVatReceivable,
    openingTaxPayable,
    taxPaidThisMonth,
    remainingTaxPayable,
    unbackedTaxPayment,
    outputVatPayable,
    priorAssetDep,
    disposalGainLoss,
    totalAssets,
    unpaidPayrollLiability,
    openingDebt,
    openingEquity,
    openingRetained,
    retainedEarnings,
    totalLiabilitiesAndEquity,
    balanceDiff,
    isBalanced: Math.abs(balanceDiff) < 1
  };
  return {
    month: m,
    isPeriodLocked: isPeriodLocked(m),
    fixedAssets: fixedAssetsSummary,
    auditChecks: buildAssetAuditChecks(fixedAssetsSummary, balanceObj, m),
    pnl: {
      salesGross,
      salesNet,
      salesVat,
      cogs,
      grossProfit,
      opex,
      payrollExpense,
      depreciationExpense,
      disposalGainLoss,
      netIncome
    },
    cashFlow: { cashIn, cashOut, netCashFlow: cashIn - cashOut, cashBal, bankBal, endingCashBank: netBal },
    balance: balanceObj
  };
}
window.buildFinancialStatementsPack = buildFinancialStatementsPack;

function findFinancialStatementsHostTarget() {
  const mount = document.getElementById("financialStatementsPackMount");
  if (mount) return mount;

  const accPanel = document.getElementById("tab-accounting");
  if (accPanel && accPanel.offsetParent !== null) return accPanel;

  const policyAnchor = Array.from(document.querySelectorAll("section, div, form, main"))
    .find(n =>
      /Нягтлангийн бодлогын тохиргоо/i.test(n.textContent || "") &&
      n.offsetParent !== null &&
      n.getBoundingClientRect().width > 500
    );
  if (policyAnchor) return policyAnchor;

  return null;
}

function renderOpeningBalancesCard(pack, target) {
  if (!target || !pack) return;
  const fmt = (n) =>
    typeof fmtMoney === "function"
      ? fmtMoney(n)
      : `${Math.round(Number(n) || 0).toLocaleString()} ₮`;

  let obCard = document.getElementById("belenOpeningBalancesCard");
  if (!obCard) {
    obCard = document.createElement("section");
    obCard.id = "belenOpeningBalancesCard";
  }

  obCard.style.position = "relative";
  obCard.style.marginTop = "12px";
  obCard.style.marginBottom = "12px";
  obCard.style.width = "100%";
  obCard.style.boxSizing = "border-box";
  obCard.style.background = "#f8fafc";
  obCard.style.border = "1px solid #cbd5e1";
  obCard.style.borderRadius = "12px";
  obCard.style.padding = "14px";

  const statementsCard = document.getElementById("belenFinancialStatementsCard");
  if (statementsCard && statementsCard.parentElement === target) {
    statementsCard.after(obCard);
  } else if (obCard.parentElement !== target) {
    target.prepend(obCard);
  }

  const { balance, month } = pack;
  const badgeColor = balance.isBalanced ? "#16a34a" : "#dc2626";
  const badgeText = balance.isBalanced
    ? "ТЭНЦСЭН"
    : `ЗӨРҮҮ: ${fmt(balance.balanceDiff)}`;

  obCard.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <div>
        <strong style="font-size:15px;">Эхний үлдэгдэл &amp; Эзний өмч (Opening Balances)</strong>
        <div style="font-size:12px;color:#64748b;">Өмнөх үеийн элэгдлийн тохируулга: <b>-${fmt(balance.priorAssetDep)}</b></div>
      </div>
      <span id="obBalanceStatusBadge" style="padding:4px 10px;border-radius:999px;font-weight:600;font-size:12px;color:#fff;background:${badgeColor};">${badgeText}</span>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;align-items:end;">
      <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">
        <span style="white-space:nowrap;">Эхний капитал (₮)</span>
        <input id="obEquityInput" type="number" step="1" value="${Math.round(balance.openingEquity || 0)}"
          style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">
        <span style="white-space:nowrap;">Өмнөх оны ашиг/алдагдал (₮)</span>
        <input id="obRetainedInput" type="number" step="1" value="${Math.round(balance.openingRetained || 0)}"
          style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">
        <span style="white-space:nowrap;">Эхний өр төлбөр / Зээл (₮)</span>
        <input id="obDebtInput" type="number" step="1" value="${Math.round(balance.openingDebt || 0)}"
          style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;" />
          <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">
        <span style="white-space:nowrap;">Эхний НӨАТ-ын авлага (₮)</span>
        <input id="obVatRecInput" type="number" step="1" value="${Math.round(balance.openingVatReceivable || 0)}"
          style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">
        <span style="white-space:nowrap;">Эхний татвар/НДШ-ийн өглөг (₮)</span>
        <input id="obTaxPayInput" type="number" step="1" value="${Math.round(balance.openingTaxPayable || 0)}"
          style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;" />
      </label>
      </label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" onclick="saveOpeningBalancesFromForm('${month}')"
          style="padding:8px 14px;border:none;border-radius:8px;background:#2563eb;color:#fff;font-weight:600;cursor:pointer;">
          Хадгалах
        </button>
        <button type="button" onclick="autoFillOpeningEquityGap('${month}')"
          style="padding:8px 12px;border:1px solid #94a3b8;border-radius:8px;background:#fff;color:#0f172a;font-weight:500;cursor:pointer;">
          Зөрүүгээр тэнцүүлэх
        </button>
      </div>
      ${balance.unbackedTaxPayment > 0 ? `
      <div style="margin-top:10px;padding:8px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;font-size:12px;color:#92400e;">
        Татвар/НДШ-ийн төлөлт (tax_settlement) нь эхний өглөгөөс <b>${fmt(balance.unbackedTaxPayment)}</b> их байна — нээлтийн өглөг эсвэл гүйлгээгээ шалгана уу.
      </div>
    ` : ""}
    </div>
  `;
}

function renderFixedAssetsCard(pack, target) {
  if (!target || !pack) return;
  const fmt = (n) =>
    typeof fmtMoney === "function"
      ? fmtMoney(n)
      : `${Math.round(Number(n) || 0).toLocaleString()} ₮`;

  let faCard = document.getElementById("belenFixedAssetsCard");
  if (!faCard) {
    faCard = document.createElement("section");
    faCard.id = "belenFixedAssetsCard";
  }

  faCard.style.position = "relative";
  faCard.style.marginTop = "12px";
  faCard.style.marginBottom = "16px";
  faCard.style.width = "100%";
  faCard.style.boxSizing = "border-box";
  faCard.style.background = "#ffffff";
  faCard.style.border = "1px solid #cbd5e1";
  faCard.style.borderRadius = "12px";
  faCard.style.padding = "14px";

  const obCard = document.getElementById("belenOpeningBalancesCard");
  const stCard = document.getElementById("belenFinancialStatementsCard");
  if (obCard && obCard.parentElement === target) {
    obCard.after(faCard);
  } else if (stCard && stCard.parentElement === target) {
    stCard.after(faCard);
  } else if (faCard.parentElement !== target) {
    target.prepend(faCard);
  }

  const { fixedAssets, month, isPeriodLocked: periodLocked, auditChecks } = pack;
  const editingAsset = editingFixedAssetId
    ? (state.fixedAssets || []).find(a => a.id === editingFixedAssetId)
    : null;

  const catOptions = Object.entries(FIXED_ASSET_CATEGORIES)
    .map(([k, cfg]) => `<option value="${k}" ${(editingAsset?.category || "it") === k ? "selected" : ""}>${cfg.label}</option>`)
    .join("");

  const rowsHtml = fixedAssets.rows.length
    ? fixedAssets.rows.map(r => {
        const isDisposed = r.status === "disposed" && r.disposedMonth && String(r.disposedMonth) <= month;
        const statusBadge = isDisposed
          ? `<span style="padding:2px 6px;border-radius:6px;background:#fee2e2;color:#991b1b;font-size:11px;">Хассан (${r.disposedMonth})</span>`
          : `<span style="padding:2px 6px;border-radius:6px;background:#dcfce7;color:#166534;font-size:11px;">Идэвхтэй</span>`;
        const diffNote = r.openingAccumDiff
          ? `<div style="font-size:11px;color:#b45309;">Зөрүү: ${r.openingAccumDiff > 0 ? "+" : ""}${fmt(r.openingAccumDiff)}</div>`
          : "";
        const gainLossNote = r.isDisposedThisMonth
          ? `<div style="font-size:11px;color:${r.disposalGainLoss >= 0 ? "#15803d" : "#b91c1c"};">Ашиг/алдагдал: ${r.disposalGainLoss >= 0 ? "+" : ""}${fmt(r.disposalGainLoss)}</div>`
          : "";

        return `
          <tr style="${isDisposed ? "opacity:0.7;" : ""}">
            <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">
              <div><b>${r.name}</b></div>
              <div style="font-size:11px;color:#64748b;">${r.categoryLabel} • ${statusBadge}</div>
              ${gainLossNote}
            </td>
            <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${r.acquiredDate}</td>
            <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;">${fmt(r.cost)}</td>
            <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;">${r.usefulLifeMonths} сар</td>
            <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;">${fmt(r.monthlyDep)}</td>
            <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;">${fmt(r.accumDep)}${diffNote}</td>
            <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;"><b>${fmt(r.nbv)}</b></td>
            <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:center;white-space:nowrap;">
              <button type="button" onclick="startEditFixedAsset('${r.id}','${month}')"
                style="padding:3px 7px;border:1px solid #93c5fd;border-radius:6px;background:#eff6ff;color:#1d4ed8;cursor:pointer;font-size:11px;margin-right:4px;">
                Засах
              </button>
              ${!isDisposed ? `<button type="button" onclick="disposeFixedAsset('${r.id}','${month}')"
                style="padding:3px 7px;border:1px solid #fcd34d;border-radius:6px;background:#fffbeb;color:#b45309;cursor:pointer;font-size:11px;margin-right:4px;">
                Хасах
              </button>` : ""}
              <button type="button" onclick="deleteFixedAsset('${r.id}','${month}')"
                style="padding:3px 7px;border:1px solid #fca5a5;border-radius:6px;background:#fef2f2;color:#b91c1c;cursor:pointer;font-size:11px;">
                Устгах
              </button>
            </td>
          </tr>
        `;
      }).join("")
    : `<tr><td colspan="8" style="padding:10px;text-align:center;color:#64748b;">Одоогоор үндсэн хөрөнгө бүртгээгүй байна.</td></tr>`;

  const lockLabel = fixedAssets.isLocked ? "Түгжээ тайлах" : "Сарын элэгдэл түгжих";
  const lockBadge = (fixedAssets.isLocked || periodLocked)
    ? `<span style="padding:3px 8px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:600;">Түгжигдсэн (${month})</span>`
    : "";

  const auditHtml = (auditChecks && auditChecks.length)
    ? `<div style="margin-bottom:12px;padding:8px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;font-size:12px;color:#78350f;">
        <b>Хяналтын шалгуур (Rule Check):</b>
        <ul style="margin:4px 0 0 18px;padding:0;">
          ${auditChecks.map(c => `<li>${c.text}</li>`).join("")}
        </ul>
      </div>`
    : "";

  faCard.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
        <strong style="font-size:15px;">Үндсэн хөрөнгө &amp; Хуримтлагдсан элэгдэл (Fixed Assets)</strong>
        ${lockBadge}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <span style="font-size:12px;color:#0f172a;background:#f1f5f9;padding:4px 10px;border-radius:8px;">
          Анхны өртөг: <b>${fmt(fixedAssets.totalCost)}</b> • Хур. элэгдэл: <b>${fmt(fixedAssets.totalAccumDep)}</b> • Үлдэгдэл: <b>${fmt(fixedAssets.totalNbv)}</b>
        </span>
        <button type="button" onclick="toggleLockFixedAssetsMonth('${month}')"
          style="padding:5px 10px;border:1px solid #cbd5e1;border-radius:7px;background:#fff;color:#0f172a;cursor:pointer;font-size:12px;font-weight:600;">
          ${lockLabel}
        </button>
        <button type="button" onclick="exportFixedAssetsCsv('${month}')"
          style="padding:5px 10px;border:1px solid #cbd5e1;border-radius:7px;background:#fff;color:#0f172a;cursor:pointer;font-size:12px;">
          CSV татах
        </button>
      </div>
    </div>

    ${auditHtml}

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;align-items:end;margin-bottom:12px;background:#f8fafc;padding:10px;border-radius:8px;border:1px solid #e2e8f0;">
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span>Ангилал</span>
        <select id="faCategoryInput" onchange="onFixedAssetCategoryChange()"
          style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;">
          ${catOptions}
        </select>
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span>Хөрөнгийн нэр</span>
        <input id="faNameInput" type="text" placeholder="Компьютер, Машин" value="${editingAsset ? editingAsset.name : ""}"
          style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span>Авсан сар</span>
        <input id="faDateInput" type="month" value="${editingAsset ? editingAsset.acquiredDate : month}"
          style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span>Анхны өртөг (₮)</span>
        <input id="faCostInput" type="number" step="1" placeholder="5000000" value="${editingAsset ? editingAsset.cost : ""}"
          style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span>Хугацаа (сар)</span>
        <input id="faLifeInput" type="number" step="1" value="${editingAsset ? editingAsset.usefulLifeMonths : (FIXED_ASSET_CATEGORIES[editingAsset?.category || "it"]?.defaultLifeMonths || 36)}"
          style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span>Эхний хур. элэгдэл (заавал биш)</span>
        <input id="faOpeningAccumInput" type="number" step="1" placeholder="Автомат" value="${editingAsset && editingAsset.openingAccumDep !== undefined ? editingAsset.openingAccumDep : ""}"
          style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span>Үлдэх өртөг (₮)</span>
        <input id="faSalvageInput" type="number" step="1" value="${editingAsset ? (editingAsset.salvage || 0) : 0}"
          style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;" />
      </label>
      <div style="display:flex;gap:6px;">
        <button type="button" onclick="saveFixedAssetFromForm('${month}')"
          style="flex:1;padding:7px 10px;border:none;border-radius:6px;background:#0f766e;color:#fff;font-weight:600;cursor:pointer;">
          ${editingAsset ? "Хадгалах" : "+ Нэмэх"}
        </button>
        ${editingAsset ? `<button type="button" onclick="cancelEditFixedAsset('${month}')"
          style="padding:7px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;color:#0f172a;cursor:pointer;font-size:12px;">
          Болих
        </button>` : ""}
      </div>
    </div>

    <div style="overflow-x:auto;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#f1f5f9;text-align:left;">
            <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;">Хөрөнгө</th>
            <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;">Авсан сар</th>
            <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;text-align:right;">Анхны өртөг</th>
            <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;text-align:right;">Хугацаа</th>
            <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;text-align:right;">Сарын элэгдэл</th>
            <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;text-align:right;">Хур. элэгдэл</th>
            <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;text-align:right;">Үлдэгдэл</th>
            <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;text-align:center;">Үйлдэл</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;
}

function onFixedAssetCategoryChange() {
  const cat = document.getElementById("faCategoryInput")?.value || "it";
  const lifeEl = document.getElementById("faLifeInput");
  if (lifeEl && !editingFixedAssetId && FIXED_ASSET_CATEGORIES[cat]) {
    lifeEl.value = FIXED_ASSET_CATEGORIES[cat].defaultLifeMonths;
  }
}

function startEditFixedAsset(id, monthYm = "") {
  editingFixedAssetId = id;
  renderFinancialStatementsPack(monthYm);
}

function cancelEditFixedAsset(monthYm = "") {
  editingFixedAssetId = null;
  renderFinancialStatementsPack(monthYm);
}

function saveFixedAssetFromForm(monthYm = "") {
  const month = monthYm || document.querySelector('input[type="month"]')?.value || "2026-12";
  if (isPeriodLocked(month)) {
    alert(`${month} сар түгжигдсэн байна. Эхлээд түгжээг тайлна уу.`);
    return;
  }

  const category = String(document.getElementById("faCategoryInput")?.value || "it");
  const name = String(document.getElementById("faNameInput")?.value || "").trim();
  const acquiredDate = String(document.getElementById("faDateInput")?.value || month).trim();
  const cost = Number(document.getElementById("faCostInput")?.value || 0) || 0;
  const usefulLifeMonths = Math.max(1, Number(document.getElementById("faLifeInput")?.value || 36) || 36);
  const rawOpeningAccum = String(document.getElementById("faOpeningAccumInput")?.value ?? "").trim();
  const salvage = Math.max(0, Number(document.getElementById("faSalvageInput")?.value || 0) || 0);

  if (!name || cost <= 0) {
    alert("Хөрөнгийн нэр болон анхны өртгөө зөв оруулна уу.");
    return;
  }

  if (typeof state === "object" && state) {
    if (!Array.isArray(state.fixedAssets)) state.fixedAssets = [];
    const payload = {
      category,
      name,
      acquiredDate,
      cost,
      usefulLifeMonths,
      salvage
    };
    if (rawOpeningAccum !== "") {
      payload.openingAccumDep = Math.max(0, Number(rawOpeningAccum) || 0);
    }

    if (editingFixedAssetId) {
      state.fixedAssets = state.fixedAssets.map(a =>
        a.id === editingFixedAssetId ? { ...a, ...payload, openingAccumDep: rawOpeningAccum === "" ? undefined : payload.openingAccumDep } : a
      );
      editingFixedAssetId = null;
    } else {
      state.fixedAssets.push({
        id: `fa_${Date.now()}`,
        status: "active",
        ...payload
      });
    }
  }

  persistFinanceState();
  renderFinancialStatementsPack(month);
}

function disposeFixedAsset(id, monthYm = "") {
  const month = monthYm || document.querySelector('input[type="month"]')?.value || "2026-12";
  if (isPeriodLocked(month)) {
    alert(`${month} сар түгжигдсэн байна.`);
    return;
  }
  const proceedsRaw = prompt("Данснаас хассан / борлуулсан үнэ (₮) оруулна уу (хоосон бол 0):", "0");
  if (proceedsRaw === null) return;
  const proceeds = Math.max(0, Number(proceedsRaw) || 0);

  if (typeof state === "object" && state && Array.isArray(state.fixedAssets)) {
    state.fixedAssets = state.fixedAssets.map(a =>
      a.id === id ? { ...a, status: "disposed", disposedMonth: month, disposalProceeds: proceeds } : a
    );
  }
  persistFinanceState();
  renderFinancialStatementsPack(month);
}

function deleteFixedAsset(id, monthYm = "") {
  const month = monthYm || document.querySelector('input[type="month"]')?.value || "2026-12";
  if (isPeriodLocked(month)) {
    alert(`${month} сар түгжигдсэн байна.`);
    return;
  }
  if (typeof state === "object" && state && Array.isArray(state.fixedAssets)) {
    state.fixedAssets = state.fixedAssets.filter(a => a.id !== id);
  }
  if (editingFixedAssetId === id) editingFixedAssetId = null;
  persistFinanceState();
  renderFinancialStatementsPack(month);
}

function toggleLockFixedAssetsMonth(monthYm = "") {
  const month = monthYm || document.querySelector('input[type="month"]')?.value || "2026-12";
  if (!state.fixedAssetLocks) state.fixedAssetLocks = {};
  if (state.fixedAssetLocks[month]) {
    delete state.fixedAssetLocks[month];
  } else {
    const prev = state.fixedAssetLocks;
    state.fixedAssetLocks = {};
    const summary = computeFixedAssetsSummary(month);
    state.fixedAssetLocks = { ...prev, [month]: { ...summary, lockedAt: new Date().toISOString() } };
  }
  persistFinanceState();
  renderFinancialStatementsPack(month);
}

function exportFixedAssetsCsv(monthYm = "") {
  const month = monthYm || document.querySelector('input[type="month"]')?.value || "2026-12";
  const summary = computeFixedAssetsSummary(month);
  const header = ["Нэр", "Ангилал", "Авсан сар", "Төлөв", "Анхны өртөг", "Хугацаа (сар)", "Сарын элэгдэл", "Хур. элэгдэл", "Үлдэгдэл өртөг", "Хассаны ашиг/алдагдал"];
  const lines = [header.join(",")].concat(
    summary.rows.map(r => [
      `"${String(r.name).replace(/"/g, '""')}"`,
      `"${r.categoryLabel}"`,
      r.acquiredDate,
      r.status,
      Math.round(r.cost),
      r.usefulLifeMonths,
      Math.round(r.monthlyDep),
      Math.round(r.accumDep),
      Math.round(r.nbv),
      Math.round(r.disposalGainLoss || 0)
    ].join(","))
  );
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `fixed-assets-${month}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function saveOpeningBalancesFromForm(monthYm = "") {
  const eq = Number(document.getElementById("obEquityInput")?.value || 0) || 0;
  const ret = Number(document.getElementById("obRetainedInput")?.value || 0) || 0;
  const debt = Number(document.getElementById("obDebtInput")?.value || 0) || 0;
  const vatRec = Number(document.getElementById("obVatRecInput")?.value || 0) || 0;
  const taxPay = Number(document.getElementById("obTaxPayInput")?.value || 0) || 0;

  if (typeof state === "object" && state) {
    state.openingBalances = {
      ...(state.openingBalances || {}),
      equity: eq,
      retainedEarnings: ret,
      debt: debt,
      vatReceivable: vatRec,
      taxPayable: taxPay,
      updatedAt: new Date().toISOString()
    };
  }

  persistFinanceState();
  const month = monthYm || document.querySelector('input[type="month"]')?.value || "2026-12";
  renderFinancialStatementsPack(month);
}

function autoFillOpeningEquityGap(monthYm = "") {
  const month = monthYm || document.querySelector('input[type="month"]')?.value || "2026-12";
  const pack = buildFinancialStatementsPack(month);
  const currentEq = Number(document.getElementById("obEquityInput")?.value || 0) || 0;
  const suggestedEq = Math.round(currentEq + pack.balance.balanceDiff);
  const eqInput = document.getElementById("obEquityInput");
  if (eqInput) {
    eqInput.value = suggestedEq;
  }
  saveOpeningBalancesFromForm(month);
}

window.saveOpeningBalancesFromForm = saveOpeningBalancesFromForm;
window.autoFillOpeningEquityGap = autoFillOpeningEquityGap;
window.onFixedAssetCategoryChange = onFixedAssetCategoryChange;
window.startEditFixedAsset = startEditFixedAsset;
window.cancelEditFixedAsset = cancelEditFixedAsset;
window.saveFixedAssetFromForm = saveFixedAssetFromForm;
window.disposeFixedAsset = disposeFixedAsset;
window.deleteFixedAsset = deleteFixedAsset;
window.toggleLockFixedAssetsMonth = toggleLockFixedAssetsMonth;
window.exportFixedAssetsCsv = exportFixedAssetsCsv;

function renderFinancialStatementsPack(monthYm = "") {
  if (typeof buildFinancialStatementsPack !== "function") return null;
  const target = findFinancialStatementsHostTarget();
  if (!target) return null;

  const pack = buildFinancialStatementsPack(monthYm);
  const fmt = (n) =>
    typeof fmtMoney === "function"
      ? fmtMoney(n)
      : `${Math.round(Number(n) || 0).toLocaleString()} ₮`;

  let host = document.getElementById("belenFinancialStatementsCard");
  if (!host) {
    host = document.createElement("section");
    host.id = "belenFinancialStatementsCard";
  }

  host.style.position = "relative";
  host.style.top = "0";
  host.style.marginTop = "16px";
  host.style.marginBottom = "12px";
  host.style.scrollMarginTop = "180px";
  host.style.width = "100%";
  host.style.maxWidth = "100%";
  host.style.boxSizing = "border-box";
  host.style.background = "#ffffff";
  host.style.border = "1px solid #e2e8f0";
  host.style.borderRadius = "12px";
  host.style.padding = "14px";

  if (host.parentElement !== target) {
    target.prepend(host);
  }

  const { pnl, cashFlow, balance, month } = pack;
  const checkColor = balance.isBalanced ? "#16a34a" : "#dc2626";
  const checkText = balance.isBalanced
    ? "ТЭНЦСЭН"
    : `ЗӨРҮҮТЭЙ (${fmt(balance.balanceDiff)})`;

  host.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">
      <div>
        <h3 style="margin:0;">Санхүүгийн нэгдсэн тайлан (${month})</h3>
        <small style="color:#64748b;">P&amp;L • Мөнгөн гүйлгээ • Балансын уялдаа</small>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <span style="padding:4px 10px;border-radius:999px;font-weight:600;color:#fff;background:${checkColor};">${checkText}</span>
        <button type="button" onclick="exportFinancialStatementsPrint('${month}')">Хэвлэх / PDF</button>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;">
      <div style="border:1px solid #e2e8f0;border-radius:10px;padding:12px;">
        <strong>Орлого-зарлага (P&amp;L)</strong>
        <div>Нийт борлуулалт: ${fmt(pnl.salesGross)}</div>
        <div>Цэвэр борлуулалт: ${fmt(pnl.salesNet)}</div>
        <div>НӨАТ (10%): ${fmt(pnl.salesVat)}</div>
        <div>Борлуулсан барааны өртөг (COGS): ${fmt(pnl.cogs)}</div>
        <div>Нийт ашиг: <b>${fmt(pnl.grossProfit)}</b></div>
        <div>Үйл ажиллагааны зардал: ${fmt(pnl.opex)}</div>
        <div>Цалингийн зардал: ${fmt(pnl.payrollExpense)}</div>
        <div>Элэгдлийн зардал: ${fmt(pnl.depreciationExpense)}</div>
        <div>Хөрөнгө хассаны ашиг/алдагдал: ${pnl.disposalGainLoss >= 0 ? "+" : ""}${fmt(pnl.disposalGainLoss)}</div>
        <div>Цэвэр ашиг: <b>${fmt(pnl.netIncome)}</b></div>
      </div>
      <div style="border:1px solid #e2e8f0;border-radius:10px;padding:12px;">
        <strong>Мөнгөн гүйлгээ (Cash Flow)</strong>
        <div>Орлого: ${fmt(cashFlow.cashIn)}</div>
        <div>Зарлага: ${fmt(cashFlow.cashOut)}</div>
        <div>Цэвэр мөнгөн урсгал: <b>${fmt(cashFlow.netCashFlow)}</b></div>
        <div>Бэлэн мөнгө: ${fmt(cashFlow.cashBal)}</div>
        <div>Банк: ${fmt(cashFlow.bankBal)}</div>
        <div>Эцсийн үлдэгдэл: <b>${fmt(cashFlow.endingCashBank)}</b></div>
      </div>
      <div style="border:1px solid #e2e8f0;border-radius:10px;padding:12px;">
        <strong>Балансын товч (Balance Sheet)</strong>
        <div>Эргэлтийн хөрөнгө (Касс+Банк+Авлага+Бараа): ${fmt(balance.cashBal + balance.bankBal + balance.receivables + balance.inventoryAsset)}</div>
        <div>Үндсэн хөрөнгө (Анхны өртөг): ${fmt(balance.fixedAssetCost)}</div>
        <div>Хуримтлагдсан элэгдэл: -${fmt(balance.fixedAssetAccumDep)}</div>
        <div>Үндсэн хөрөнгө (Үлдэгдэл/NBV): ${fmt(balance.fixedAssetNbv)}</div>
        <div>Нийт хөрөнгө: <b>${fmt(balance.totalAssets)}</b></div>
        <div>Цалингийн өглөг: ${fmt(balance.unpaidPayrollLiability)}</div>
        <div>Эхний өр төлбөр / Зээл: ${fmt(balance.openingDebt)}</div>
        <div>Эхний капитал: ${fmt(balance.openingEquity)}</div>
        <div>Өмнөх үеийн элэгдлийн тохируулга: -${fmt(balance.priorAssetDep)}</div>
        <div>Хуримтлагдсан ашиг: ${fmt(balance.retainedEarnings)}</div>
        ${(balance.openingVatReceivable || 0) > 0 ? `<div>Эхний НӨАТ-ын авлага: ${fmt(balance.openingVatReceivable)}</div>` : ""}
        ${(balance.remainingTaxPayable || 0) > 0 ? `<div>Татвар/НДШ-ийн үлдэгдэл өглөг: ${fmt(balance.remainingTaxPayable)}</div>` : ""}
        <div>НӨАТ-ын өглөг (энэ сар): ${fmt(balance.outputVatPayable || 0)}</div>
        <div>Өр төлбөр + Өмч: <b>${fmt(balance.totalLiabilitiesAndEquity)}</b></div>
      </div>
    </div>
  `;

  renderOpeningBalancesCard(pack, target);
  renderFixedAssetsCard(pack, target);
  return pack;
}

function exportFinancialStatementsPrint(monthYm = "") {
  renderFinancialStatementsPack(monthYm);
  const el = document.getElementById("belenFinancialStatementsCard");
  if (!el) return;
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) {
    window.print();
    return;
  }
  win.document.write(`
    <html><head><title>Санхүүгийн тайлан</title>
    <style>body{font-family:Arial,sans-serif;padding:24px;} table{width:100%;border-collapse:collapse;}</style>
    </head><body>${el.outerHTML}</body></html>
  `);
  win.document.close();
  win.focus();
  win.print();
}

function autoRenderFinancialStatementsPack() {
  const target = findFinancialStatementsHostTarget();
  if (!target) return;
  const monthInput = document.querySelector('input[type="month"]');
  const month = (monthInput && monthInput.value) || "2026-12";
  renderFinancialStatementsPack(month);
}

window.renderFinancialStatementsPack = renderFinancialStatementsPack;
window.exportFinancialStatementsPrint = exportFinancialStatementsPrint;
window.autoRenderFinancialStatementsPack = autoRenderFinancialStatementsPack;

document.addEventListener("click", (e) => {
  if (e.target.closest("button, [role='tab']")) {
    setTimeout(autoRenderFinancialStatementsPack, 60);
    setTimeout(injectExtraExpenseCategories, 90);
  }
});
window.addEventListener("load", () => {
  setTimeout(autoRenderFinancialStatementsPack, 150);
  setTimeout(injectExtraExpenseCategories, 200);
});
function syncAcctOverviewVisibility() {
  const acctPanel = document.getElementById("tab-accounting");
  const isAcct =
    (typeof activeGroup !== "undefined" && activeGroup === "accounting") ||
    Boolean(acctPanel && acctPanel.classList.contains("active"));

  if (!window.__activeAcctSubTab) {
    window.__activeAcctSubTab = "settings";
  }

  const curSub = window.__activeAcctSubTab;
  const showPack = isAcct && curSub === "settings";

  const healthBanner = document.getElementById("dataHealthBanner");
  if (healthBanner) healthBanner.style.display = showPack ? "" : "none";

  const pack =
    document.getElementById("belenFinancialStatementsCard") ||
    document.getElementById("financialStatementsPack") ||
    document.querySelector("[data-financial-statements-pack]");
  if (pack) pack.style.display = showPack ? "" : "none";

  if (acctPanel && isAcct) acctPanel.style.display = "";
}
