// 1. core.js — Config, State, LocalStorage, Supabase Sync, Soft-Delete & Boot
const SUPABASE_URL = "https://nuqpdgcjxufwvajqfdsm.supabase.co";
    const SUPABASE_ANON_KEY = "sb_publishable_z9DtPYTz4SaNVT_oUa1ZvA_8XMTeErd";
    const ORG_KEY_STORE = "belen_active_org_code_v1";

    let STATE_ROW_ID = localStorage.getItem(ORG_KEY_STORE) || "org_default_v1";
    let sbClient = null;
    let currentSessionUser = null;
    let currentUserRole = "admin";
    let currentAssignedBranch = "";
    let currentBranchPinSession = null;
    let currentMaxBranchLogins = 0;
    const SAVED_BRANCH_ORG_KEY = "belen_saved_branch_org_code_v1";

    function saveRememberedOrgCode(orgCode) {
      const clean = String(orgCode || "").trim();
      if (!clean) return;
      try {
        localStorage.setItem(SAVED_BRANCH_ORG_KEY, clean);
      } catch (_) {}
      const inp = document.getElementById("branchOrgCodeInput");
      if (inp) inp.value = clean;
    }

    function restoreRememberedOrgCode() {
      try {
        const saved = (localStorage.getItem(SAVED_BRANCH_ORG_KEY) || "").trim();
        const inp = document.getElementById("branchOrgCodeInput");
        if (saved && inp) {
          inp.value = saved;
        }
        return saved;
      } catch (_) {
        return "";
      }
    }

    function sanitizeNumericAmountValue(raw) {
      return String(raw || "").replace(/[^\d]/g, "");
    }

    function enforceNumericOnlyInput(amountInput) {
      if (!amountInput || amountInput.dataset.bhNumericOnlyBound) return;
      amountInput.dataset.bhNumericOnlyBound = "1";
      amountInput.setAttribute("inputmode", "numeric");
      amountInput.setAttribute("pattern", "[0-9]*");

      amountInput.addEventListener("keydown", (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const allowedKeys = [
          "Backspace", "Delete", "Tab", "Escape", "Enter",
          "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"
        ];
        if (allowedKeys.includes(e.key)) return;
        if (!/^[0-9]$/.test(e.key)) {
          e.preventDefault();
        }
      });

      amountInput.addEventListener("input", () => {
        const cleaned = sanitizeNumericAmountValue(amountInput.value);
        if (amountInput.value !== cleaned) {
          amountInput.value = cleaned;
        }
      });

      amountInput.addEventListener("paste", (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData || window.clipboardData)?.getData("text") || "";
        const cleaned = sanitizeNumericAmountValue(pasted);
        const start = amountInput.selectionStart ?? amountInput.value.length;
        const end = amountInput.selectionEnd ?? start;
        amountInput.value = sanitizeNumericAmountValue(amountInput.value.slice(0, start) + cleaned + amountInput.value.slice(end));
        amountInput.dispatchEvent(new Event("input", { bubbles: true }));
        amountInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }

    function isOrgAdmin() {
      return !currentBranchPinSession;
    }
window.__bhQuickSalesCache = window.__bhQuickSalesCache || [];

async function pullMobileQuickSalesForOrg(orgId) {
  const cleanOrgId = String(orgId || "").trim();
  if (!cleanOrgId) return [];

  const baseUrl = (typeof SUPABASE_URL !== "undefined" && SUPABASE_URL) || "https://nuqpdgcjxufwvajqfdsm.supabase.co";
  const anonKey = (typeof SUPABASE_ANON_KEY !== "undefined" && SUPABASE_ANON_KEY) || "";
  if (!anonKey) return [];

  const url =
    `${baseUrl}/rest/v1/mobile_quick_sales` +
    `?org_id=eq.${encodeURIComponent(cleanOrgId)}` +
    `&status=eq.active&order=created_at.desc&limit=500`;

  try {
    const res = await fetch(url, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
    });
    if (!res.ok) return [];
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    console.warn("[quick_sales pull]", err);
    return [];
  }
}

function mergeQuickSalesIntoSalesList(salesList, quickRows) {
  const list = Array.isArray(salesList) ? salesList : [];
  const rows = Array.isArray(quickRows) ? quickRows : [];
  if (!rows.length) return list;

  const activeOrgId = String(
    (typeof state !== "undefined" && (state?.session?.org_id || state?.org_id)) ||
    window.CURRENT_ORG_ID ||
    ""
  ).trim();

  if (!activeOrgId) return list;

  const existingKeys = new Set();
  for (const s of list) {
    if (!s) continue;
    if (s.client_tx_id) existingKeys.add(String(s.client_tx_id));
    if (s.quick_sale_id) existingKeys.add(String(s.quick_sale_id));
    if (s.id) existingKeys.add(String(s.id));
  }

  const mapped = [];
  for (const r of rows) {
    if (!r || r.status === "void" || r.status === "voided" || r.status === "cancelled") continue;

    const rowOrg = String(r.org_id ?? r.orgId ?? "").trim();
    if (!rowOrg || rowOrg !== activeOrgId) continue;

    const txKey = String(r.client_tx_id || r.id || "");
    if (txKey && existingKeys.has(txKey)) continue;
    if (txKey) existingKeys.add(txKey);

    const itemsArr = Array.isArray(r.items) ? r.items : [];
    const firstItem = itemsArr[0] || {};
    const productSummary =
      itemsArr.length > 1
        ? `${firstItem.name || firstItem.product_name || "Түргэн POS"} (+${itemsArr.length - 1})`
        : (firstItem.name || firstItem.product_name || "Түргэн POS");
    const payList = Array.isArray(r.payments) ? r.payments : [];
    const firstMethod = String(r.payment_method || payList[0]?.method || "").toLowerCase();
    const payTypeLabel =
      payList.length > 1 ? "Холимог" :
      firstMethod === "bank" ? "Данс" :
      firstMethod === "card" ? "Карт" :
      firstMethod === "credit" ? "Зээл" :
      firstMethod === "cash" ? "Бэлэн" :
      (r.payment_method || "Бэлэн");

    mapped.push({
      id: r.client_tx_id || r.id,
      quick_sale_id: r.id,
      client_tx_id: r.client_tx_id || "",
      org_id: rowOrg,
      source: "mobile_quick_pos",
      is_quick_pos: true,
      date: r.day || String(r.created_at || "").slice(0, 10),
      time: r.time_str || "",
      docNo: `POS-${String(r.client_tx_id || r.id || "").slice(-6)}`,
      doc: `POS-${String(r.client_tx_id || r.id || "").slice(-6)}`,
      branch: r.branch || "",
      customer: r.customer_name || "Бэлэн / POS",
      product: productSummary,
      qty: itemsArr.reduce((acc, it) => acc + (Number(it.qty) || 0), 0) || 1,
      amount: Number(r.amount) || 0,
      payType: payTypeLabel,
      status: "active",
      created_at: r.created_at,
    });
  }

  return mapped.length ? [...mapped, ...list] : list;
}
window.__bhRefreshQuickSalesCache = async function (orgId) {
  const cleanOrgId = String(
    orgId ||
    (typeof currentBranchPinSession !== "undefined" && currentBranchPinSession?.orgId) ||
    (typeof state !== "undefined" && (state?.session?.org_id || state?.org_id)) ||
    ""
  ).trim();

  if (!cleanOrgId) {
    window.__bhQuickSalesCache = [];
    if (typeof renderAll === "function") renderAll();
    return [];
  }

  const rows = await pullMobileQuickSalesForOrg(cleanOrgId);
  const safeRows = (Array.isArray(rows) ? rows : []).filter(
    r => String(r?.org_id ?? r?.orgId ?? "").trim() === cleanOrgId
  );

  window.__bhQuickSalesCache = safeRows;
  if (typeof renderAll === "function") renderAll();
  return safeRows;
};
window.__bhScheduleQuickSalesRefresh = function (orgId, delayMs = 250) {
  clearTimeout(window.__bhQuickSalesTimer);
  window.__bhQuickSalesTimer = setTimeout(() => {
    if (typeof window.__bhRefreshQuickSalesCache === "function") {
      window.__bhRefreshQuickSalesCache(orgId);
    }
  }, delayMs);
};
(function attachQuickSalesAutoSync() {
  if (window.__bhQuickSalesAutoSyncBound) return;
  window.__bhQuickSalesAutoSyncBound = true;

  const getActiveOrgId = () =>
    String(
      (typeof currentBranchPinSession !== "undefined" && currentBranchPinSession?.orgId) ||
      (typeof state !== "undefined" && (state?.org_id || state?.orgId)) ||
      localStorage.getItem(ORG_KEY_STORE) ||
      "aa3e159f-ae26-40f3-a535-22ccfe50250e"
    ).trim();

  const triggerRefresh = (delayMs = 150) => {
    const orgId = getActiveOrgId();
    if (typeof window.__bhScheduleQuickSalesRefresh === "function") {
      window.__bhScheduleQuickSalesRefresh(orgId, delayMs);
    } else if (typeof window.__bhRefreshQuickSalesCache === "function") {
      window.__bhRefreshQuickSalesCache(orgId);
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => triggerRefresh(400), { once: true });
  } else {
    triggerRefresh(400);
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) triggerRefresh(200);
  });
  window.addEventListener("focus", () => triggerRefresh(250));

  document.addEventListener("click", (e) => {
    const btn = e.target?.closest?.("button");
    if (btn && /үүлнээс татах/i.test(btn.textContent || "")) {
      triggerRefresh(600);
    }
  });

  if (typeof window.applyPulledCloudState === "function") {
    const origApply = window.applyPulledCloudState;
    window.applyPulledCloudState = function (...args) {
      const res = origApply.apply(this, args);
      const payload = args[0] || {};
      const orgId =
        (typeof currentBranchPinSession !== "undefined" && currentBranchPinSession?.orgId) ||
        payload?.org_id ||
        payload?.orgId ||
        payload?.state?.org_id ||
        getActiveOrgId();
      if (typeof window.__bhScheduleQuickSalesRefresh === "function") {
        window.__bhScheduleQuickSalesRefresh(orgId, 200);
      }
      return res;
    };
  }
})();
