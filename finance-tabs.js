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
      if (typeof window.autoRenderFinancialStatementsPack === "function") {
        setTimeout(window.autoRenderFinancialStatementsPack, 40);
      }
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
      const unitCost = Number(p?.costPrice ?? mv.unitCost ?? 0) || 0;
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
  const openingRetained = Number(state.openingBalances?.retainedEarnings ?? 0);
  const openingDebt = Number(state.openingBalances?.debt ?? 0);
  const retainedEarnings = openingRetained + netIncome;
  const totalLiabilitiesAndEquity = unpaidPayrollLiability + openingDebt + openingEquity + retainedEarnings;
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
      openingDebt,
      openingEquity,
      openingRetained,
      retainedEarnings,
      totalLiabilitiesAndEquity,
      balanceDiff,
      isBalanced: Math.abs(balanceDiff) < 1
    }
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
  obCard.style.marginBottom = "16px";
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
        <div style="font-size:12px;color:#64748b;">Баланс тэнцүүлэх суурь тохиргоо • Хадгалмагц тайлан шууд шинэчлэгдэнэ</div>
      </div>
      <span id="obBalanceStatusBadge" style="padding:4px 10px;border-radius:999px;font-weight:600;font-size:12px;color:#fff;background:${badgeColor};">${badgeText}</span>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;align-items:end;">
      <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">
        <span>Эхний капитал (₮)</span>
        <input id="obEquityInput" type="number" step="1" value="${Math.round(balance.openingEquity || 0)}"
          style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">
        <span>Өмнөх оны хуримтлагдсан ашиг/алдагдал (₮)</span>
        <input id="obRetainedInput" type="number" step="1" value="${Math.round(balance.openingRetained || 0)}"
          style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;">
        <span>Эхний өр төлбөр / Зээл (₮)</span>
        <input id="obDebtInput" type="number" step="1" value="${Math.round(balance.openingDebt || 0)}"
          style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;" />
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
    </div>
  `;
}

function saveOpeningBalancesFromForm(monthYm = "") {
  const eq = Number(document.getElementById("obEquityInput")?.value || 0) || 0;
  const ret = Number(document.getElementById("obRetainedInput")?.value || 0) || 0;
  const debt = Number(document.getElementById("obDebtInput")?.value || 0) || 0;

  if (typeof state === "object" && state) {
    state.openingBalances = {
      ...(state.openingBalances || {}),
      equity: eq,
      retainedEarnings: ret,
      debt: debt,
      updatedAt: new Date().toISOString()
    };
  }

  if (typeof saveState === "function") saveState();
  else if (typeof persistState === "function") persistState();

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
        <div>Хөрөнгө (Касс+Банк+Авлага+Бараа): <b>${fmt(balance.totalAssets)}</b></div>
        <div>Цалингийн өглөг: ${fmt(balance.unpaidPayrollLiability)}</div>
        <div>Эхний өр төлбөр / Зээл: ${fmt(balance.openingDebt)}</div>
        <div>Эхний капитал: ${fmt(balance.openingEquity)}</div>
        <div>Хуримтлагдсан ашиг: ${fmt(balance.retainedEarnings)}</div>
        <div>Өр төлбөр + Өмч: <b>${fmt(balance.totalLiabilitiesAndEquity)}</b></div>
      </div>
    </div>
  `;

  renderOpeningBalancesCard(pack, target);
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
  }
});
window.addEventListener("load", () => setTimeout(autoRenderFinancialStatementsPack, 150));
