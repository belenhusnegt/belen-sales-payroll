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


