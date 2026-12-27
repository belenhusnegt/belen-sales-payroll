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
