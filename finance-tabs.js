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
      // Борлуулалт бүлэг (одоогийн 4 таб хэвээр)
      { id: "dashboard", group: "sales", label: "1. Хяналтын самбар & Борлуулалт" },
      { id: "kpi",       group: "sales", label: "3. KPI & Урамшуулал" },
      { id: "reports",   group: "sales", label: "4. Бүтээгдэхүүн & Харилцагч" },
      { id: "inventory", group: "sales", label: "7. Бараа материал & Үлдэгдэл" },

      // Санхүү & Хаалт бүлэг (одоогийн табууд хэвээр)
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
      applyGroupChrome("accounting");
      if (typeof syncGroupButtons === "function") syncGroupButtons();
      const sub = document.getElementById("subTabsBar");
      if (sub) sub.innerHTML = "";
      if (typeof window.renderAccountingTab === "function") window.renderAccountingTab();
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

    // Зөвшөөрөлгүй эсвэл beta-д ороогүй таб руу хандвал блоклоод үндсэн таб руу буцаана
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
  };

  window.BelenFinanceTabs = {
    canAccessFinanceClosing,
    getTabCatalog,
    renderNav
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => renderNav());
  } else {
    renderNav();
  }
})();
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
      const unitCost = Number(mv.unitPrice) || Number(p?.costPrice) || 0;
      return a + Math.abs(Number(mv.qty) || 0) * unitCost;
    }, 0);

  const grossProfit = salesNet - cogs;

  const cashIn = monthCash.filter(c => c.type === "Орлого").reduce((a, c) => a + (Number(c.amount) || 0), 0);
  const cashOut = monthCash.filter(c => c.type === "Зарлага").reduce((a, c) => a + (Number(c.amount) || 0), 0);
  const opex = monthCash
    .filter(c => c.type === "Зарлага" && c.category !== "inventory" && !c.linkedPayrollMonth)
    .reduce((a, c) => a + (Number(c.amount) || 0), 0);

  const lockedPayroll = state.payrollLockedMonths?.[m];
  const payrollRows = lockedPayroll ? Object.values(lockedPayroll.rows || {}) : [];
  const payrollExpense = payrollRows.reduce((a, r) => a + (Number(r.grossWithOt ?? r.gross) || 0), 0);

  const netIncome = grossProfit - opex - payrollExpense;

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

  const totalAssets = netBal + receivables + inventoryAsset;

  const unpaidPayrollLiability = (lockedPayroll && !state.payrollCashRecordedMonths?.[m])
    ? payrollRows.reduce((a, r) => a + (Number(r.net) || 0), 0)
    : 0;

  const openingEquity = Number(state.openingBalances?.equity ?? state.org_settings?.opening_equity ?? 0);
  const retainedEarnings = Number(state.openingBalances?.retainedEarnings ?? 0) + netIncome;
  const totalLiabilitiesAndEquity = unpaidPayrollLiability + openingEquity + retainedEarnings;
  const balanceDiff = totalAssets - totalLiabilitiesAndEquity;

  return {
    month: m,
    pnl: { salesGross, salesNet, salesVat, cogs, grossProfit, opex, payrollExpense, netIncome },
    cashFlow: { cashIn, cashOut, netCashFlow: cashIn - cashOut, cashBal, bankBal, endingCashBank: netBal },
    balance: {
      cashBal,
      bankBal,
      receivables,
      inventoryAsset,
      totalAssets,
      unpaidPayrollLiability,
      openingEquity,
      retainedEarnings,
      totalLiabilitiesAndEquity,
      balanceDiff,
      isBalanced: Math.abs(balanceDiff) < 1
    }
  };
}
window.buildFinancialStatementsPack = buildFinancialStatementsPack;
