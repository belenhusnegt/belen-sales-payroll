// 6. ui-guards.js — PWA Service Worker, Async/Sync Guards & PIN RPC Wrappers
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js')
        .then(() => console.log('PWA Service Worker амжилттай бүртгэгдлээ'))
        .catch((err) => console.log('Service Worker алдаа:', err));
    });
  }

(function () {
    const activeLocks = new Set();

    function formatTimeHM(d = new Date()) {
      const h = String(d.getHours()).padStart(2, "0");
      const m = String(d.getMinutes()).padStart(2, "0");
      return `${h}:${m}`;
    }

    function setSyncStatus(mode, text) {
      const statusEl = document.getElementById("dbStatus");
      const timeStr = formatTimeHM();
      const baseOrg =
        typeof STATE_ROW_ID === "string" && STATE_ROW_ID.trim()
          ? STATE_ROW_ID.trim()
          : "org_default_v1";

      let label = text;
      if (!label) {
        if (mode === "saving") label = `Хадгалж байна... (${baseOrg})`;
        else if (mode === "saved") label = `Хадгалагдсан ${timeStr} (${baseOrg})`;
        else if (mode === "error") label = `Хадгалахад алдаа ${timeStr} (${baseOrg})`;
        else label = `Supabase холбогдсон (${baseOrg})`;
      }

      if (statusEl) {
        statusEl.textContent = label;
        statusEl.dataset.syncMode = mode || "idle";
        if (mode === "error") {
          statusEl.style.borderColor = "#ef4444";
          statusEl.style.color = "#fecaca";
        } else if (mode === "saving") {
          statusEl.style.borderColor = "#f59e0b";
          statusEl.style.color = "#fde68a";
        } else {
          statusEl.style.borderColor = "";
          statusEl.style.color = "";
        }
      }

      window.__bhLastSyncState = { mode, label, at: new Date().toISOString() };
    }

    function setSubmitButtonsDisabled(disabled) {
      const candidates = [
        document.getElementById("btnAddSale"),
        document.getElementById("btnAddCash"),
        document.getElementById("saleSubmitBtn"),
        document.getElementById("cashSubmitBtn"),
        ...Array.from(document.querySelectorAll("button")).filter(btn => {
          const t = (btn.textContent || "").trim();
          return /бүртгэх|нэмэх|хадгалах/i.test(t) && btn.closest("#tab-dashboard");
        })
      ].filter(Boolean);

      new Set(candidates).forEach(btn => {
        if (disabled) {
          if (!btn.dataset.bhPrevDisabled) {
            btn.dataset.bhPrevDisabled = btn.disabled ? "1" : "0";
          }
          btn.disabled = true;
          btn.style.opacity = "0.65";
          btn.style.pointerEvents = "none";
        } else if (btn.dataset.bhPrevDisabled !== undefined) {
          btn.disabled = btn.dataset.bhPrevDisabled === "1";
          btn.style.opacity = "";
          btn.style.pointerEvents = "";
          delete btn.dataset.bhPrevDisabled;
        }
      });
    }

    function wrapAsyncGuarded(fnName, { lockKey, notifyError = true } = {}) {
      const orig = window[fnName];
      if (typeof orig !== "function" || orig.__bhGuarded) return;

      const wrapped = async function (...args) {
        const key = lockKey || fnName;
        if (activeLocks.has(key)) return;
        activeLocks.add(key);
        setSubmitButtonsDisabled(true);
        if (lockKey === "tx_submit") setSyncStatus("saving");

        try {
          const result = await orig.apply(this, args);
          if (lockKey === "tx_submit") setSyncStatus("saved");
          return result;
        } catch (err) {
          console.warn(`[${fnName}] error:`, err);
          if (notifyError) setSyncStatus("error", `Хадгалахад алдаа (${fnName})`);
          throw err;
        } finally {
          activeLocks.delete(key);
          setSubmitButtonsDisabled(false);
        }
      };

      wrapped.__bhGuarded = true;
      window[fnName] = wrapped;
    }

    function wrapSyncNotify(fnName, label) {
      const orig = window[fnName];
      if (typeof orig !== "function" || orig.__bhSyncNotified) return;

      const wrapped = function (...args) {
        setSyncStatus("saving");
        try {
          const res = orig.apply(this, args);
          if (res && typeof res.then === "function") {
            return res
              .then(val => {
                setSyncStatus("saved");
                return val;
              })
              .catch(err => {
                console.warn(`[${fnName}] async error:`, err);
                setSyncStatus("error", `${label} алдаа`);
                throw err;
              });
          }
          setTimeout(() => {
            if (window.__bhLastSyncState?.mode === "saving") setSyncStatus("saved");
          }, 600);
          return res;
        } catch (err) {
          console.warn(`[${fnName}] error:`, err);
          setSyncStatus("error", `${label} алдаа`);
          throw err;
        }
      };

      wrapped.__bhSyncNotified = true;
      window[fnName] = wrapped;
    }

    function initSubmitAndSyncGuards() {
      wrapAsyncGuarded("addSale", { lockKey: "tx_submit" });
      wrapAsyncGuarded("addCashTx", { lockKey: "tx_submit" });
      wrapSyncNotify("scheduleCloudSave", "Үүлэн хадгалалт");
      wrapSyncNotify("syncPayrollHistoryToDb", "Цалингийн түүх");
    }

    window.__bhSetSyncStatus = setSyncStatus;

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initSubmitAndSyncGuards);
    } else {
      initSubmitAndSyncGuards();
    }
  })();

(function () {
    function isUuid(val) {
      return typeof val === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val.trim());
    }

    function getActiveOrgId() {
      if (typeof STATE_ROW_ID === "string" && STATE_ROW_ID.trim()) {
        return STATE_ROW_ID.trim();
      }
      return "org_default_v1";
    }

    async function unifiedRemoveCashTx(txId, { mode = "soft", reason = "" } = {}) {
      if (!txId) return false;
      const orgId = getActiveOrgId();
      const canDbSync =
        typeof dbConnected !== "undefined" &&
        dbConnected &&
        typeof sbClient !== "undefined" &&
        sbClient &&
        typeof hasSyncAuth === "function" &&
        hasSyncAuth() &&
        isUuid(orgId);

      if (mode === "soft" && typeof window.markCashDeletedInDb === "function") {
        await window.markCashDeletedInDb(txId, reason);
      } else if (canDbSync && typeof window.deleteCashFromDb === "function") {
        await window.deleteCashFromDb(txId);
      } else if (typeof state !== "undefined" && state && Array.isArray(state.cashTx)) {
        if (mode === "hard") {
          state.cashTx = state.cashTx.filter(item => item && item.id !== txId);
        } else {
          state.cashTx = state.cashTx.map(item =>
            item && item.id === txId
              ? { ...item, deleted: true, deletedAt: new Date().toISOString(), deleteReason: reason || "reversed" }
              : item
          );
        }
      }

      if (typeof window.scheduleCloudSave === "function") {
        window.scheduleCloudSave();
      }
      if (typeof window.renderAll === "function") {
        window.renderAll();
      }
      if (typeof window.__bhSetSyncStatus === "function") {
        window.__bhSetSyncStatus("saved");
      }
      return true;
    }

    function applyPulledCloudState(result) {
  const payload = result && (result.payload || result.state || result.data || result);
  if (!payload || !Array.isArray(payload.salesTx) || !Array.isArray(payload.inventoryMovements)) {
    throw new Error("Үүлнээс ирсэн төлөвийн бүтэц буруу байна.");
  }

  state = mergeState(state, payload);
  localStorage.setItem(getStorageKey(), JSON.stringify(state));
  populateSelects();
  renderAll();
  applyRoleUIRestrictions();
  showToast("Салбарын үүлэн өгөгдөл шинэчлэгдлээ.");
  return true;
}
window.applyPulledCloudState = applyPulledCloudState;


    function wrapManualCloudPullForPinRpc() {
      const orig = window.manualCloudPull;
      if (typeof orig !== "function" || orig.__bhPinRpcAligned) return;
      const wrapped = async function (...args) {
        if (!currentBranchPinSession) return orig.apply(this, args);
        if (!sbClient || !sbClient.rpc) {
          showToast("Үүлний холболт алга.");
          return false;
        }
        try {
          const { data, error } = await sbClient.rpc("branch_pin_pull_state", {
            p_org_id: currentBranchPinSession.orgId,
            p_branch: currentBranchPinSession.branchName
          });
          if (error) throw error;
          if (!data || data.ok === false) throw new Error(data?.error || "Хоосон хариу");
          applyPulledCloudState(data);
          if (typeof window.__bhSetSyncStatus === "function") window.__bhSetSyncStatus("saved");
          return true;
        } catch (err) {
          console.warn("[PIN cloud pull]", err);
          showToast("PIN үүлэн мэдээлэл татагдсангүй. Серверийн RPC/эрхийг шалгана уу.");
          return false; // Never fall back to unauthenticated app_state reads.
        }
      };
      wrapped.__bhPinRpcAligned = true;
      window.manualCloudPull = wrapped;
    }

    window.__bhRemoveCashTx = unifiedRemoveCashTx;

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", wrapManualCloudPullForPinRpc);
    } else {
      wrapManualCloudPullForPinRpc();
    }
    function bindEmptyProductSelectGuards() {
    const selects = document.querySelectorAll("select");
    selects.forEach((selectEl) => {
      const firstText = selectEl.options?.[0]?.textContent || "";
      const isProductSelect =
        /product|item|goods|бараа/i.test(selectEl.id || selectEl.name || "") ||
        /бараа сонгох/i.test(firstText);

      if (!isProductSelect || selectEl.dataset.aiGuardBound === "1") return;
      selectEl.dataset.aiGuardBound = "1";

      selectEl.addEventListener("mousedown", (e) => {
        const hasRealProduct = Array.from(selectEl.options).some(
          (opt) => opt.value && opt.value.trim() !== ""
        );
        if (selectEl.disabled || !hasRealProduct) {
          e.preventDefault();
          selectEl.blur();
          if (typeof window.openMardoAssistantWithPrompt === "function") {
            window.openMardoAssistantWithPrompt(
                "Эхлээд бараа материалаа бүртгэнэ үү. **Борлуулалт → 4. Бараа материал & Үлдэгдэл** таб руу орж бараагаа нэмнэ үү."
             );
          }
        }
      });
    });
  }
function markNewSaleCard() {
    document.querySelectorAll(".card").forEach((card) => {
      const text = (card.textContent || "").trim();
      if (/Шинэ борлуулалт бүртгэх/.test(text.slice(0, 160))) {
        card.classList.add("new-sale-card");
      }
    });
  }

  function runUiGuards() {
    markNewSaleCard();
    bindEmptyProductSelectGuards();
  }

  if (document.body) {
    new MutationObserver(runUiGuards).observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", runUiGuards);
  } else {
    runUiGuards();
  }
})();
