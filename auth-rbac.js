// 2. auth-rbac.js — Admin/PIN Auth, Role & Assigned Branch RBAC
function switchAuthMode(mode) {
      showAuthError("");
      const isBranch = mode === "branch";
      const adminForm = document.getElementById("adminLoginForm");
      const branchForm = document.getElementById("branchLoginForm");
      if (adminForm) adminForm.style.display = isBranch ? "none" : "block";
      if (branchForm) branchForm.style.display = isBranch ? "block" : "none";
      const btnAdmin = document.getElementById("btnModeAdmin");
      const btnBranch = document.getElementById("btnModeBranch");
      if (btnAdmin) btnAdmin.className = isBranch ? "btn-light btn-sm" : "btn-primary btn-sm";
      if (btnBranch) btnBranch.className = isBranch ? "btn-primary btn-sm" : "btn-light btn-sm";
    }

    function applyRoleUIRestrictions() {
      const restricted = isBranchRestrictedUser();
      const allowedTabs = ["dashboard", "reports", "inventory"];

      document.querySelectorAll(".tab-btn").forEach(btn => {
        const oc = btn.getAttribute("onclick") || "";
        const m = oc.match(/switchTab\('([^']+)'/);
        const tabKey = m ? m[1] : "";
        if (tabKey === "admin") {
          btn.style.display = (!restricted && isAdminRoleUser() && currentSessionUser) ? "inline-block" : "none";
        } else {
          btn.style.display = (!restricted || allowedTabs.includes(tabKey)) ? "inline-block" : "none";
        }
      });

      const activePanel = document.querySelector(".tab-panel.active");
      const activeKey = activePanel ? activePanel.id.replace("tab-", "") : "dashboard";
      if (restricted && !allowedTabs.includes(activeKey)) {
        const firstTab = document.querySelector(".tab-btn");
        if (firstTab) switchTab("dashboard", firstTab);
      }

      document.querySelectorAll(".top-actions button, .top-actions label").forEach(el => {
        const txt = el.textContent || "";
        if (txt.includes("Гарах")) return;
        el.style.display = restricted ? "none" : "";
      });

      const bonusKpiCard = document.getElementById("kpiBonusTotal")?.closest(".kpi");
      const cashKpiCard = document.getElementById("kpiCashBankTotal")?.closest(".kpi");
      if (bonusKpiCard) bonusKpiCard.style.display = restricted ? "none" : "";
      if (cashKpiCard) cashKpiCard.style.display = restricted ? "none" : "";
    }

    async function handleBranchPinLogin(event) {
      event.preventDefault();
      showAuthError("");
      if (!sbClient) {
        showAuthError("Supabase клиент эхлээгүй байна.");
        return;
      }
      const orgCode = (document.getElementById("branchOrgCodeInput").value || "").trim();
      const pinCode = (document.getElementById("branchPinInput").value || "").trim();
      const btn = document.getElementById("branchLoginSubmitBtn");
      btn.disabled = true;
      btn.textContent = "Шалгаж байна...";

      try {
        const { data, error } = await sbClient.rpc("branch_pin_login", {
          p_org_id: orgCode,
          p_pin: pinCode
        });

        if (error || !data || !data.ok) {
          showAuthError((data && data.error) || "Байгууллагын код эсвэл PIN буруу байна.");
          return;
        }

        currentSessionUser = null;
        currentBranchPinSession = {
          orgId: data.org_id,
          branchName: data.branch_name,
          pin: pinCode
        };
        sessionStorage.setItem("belen_branch_pin_session", JSON.stringify(currentBranchPinSession));
        saveRememberedOrgCode(data.org_id || orgCode);
        const pinInpEl = document.getElementById("branchPinInput");
        if (pinInpEl) pinInpEl.value = "";

        STATE_ROW_ID = data.org_id;
        currentUserRole = "branch_user";
        currentAssignedBranch = data.branch_name;
        const orgInp = document.getElementById("orgCodeInput");
        if (orgInp) orgInp.value = STATE_ROW_ID;

        const base = createInitialState();
        const remote = data.payload || {};
        state = {
          ...base,
          ...remote,
          kpiSettings: { ...base.kpiSettings, ...(remote.kpiSettings || {}) },
          branchTargets: { ...(remote.branchTargets || {}) },
          bonusSyncedMap: { ...(remote.bonusSyncedMap || {}) },
          payrollLockedMonths: { ...(remote.payrollLockedMonths || {}) },
          payrollCashRecordedMonths: { ...(remote.payrollCashRecordedMonths || {}) },
          org_settings: { ...(base.org_settings || { bonus_enabled: true }), ...(remote.org_settings || {}) }
        };
        localStorage.setItem(getStorageKey(), JSON.stringify(state));

        dbConnected = true;
        const badge = document.getElementById("dbStatus");
        badge.textContent = `Салбар: ${currentAssignedBranch}`;
        badge.className = "badge b-ok";

        updateUserChip();
        setAuthScreenVisible(false);
        applyRoleUIRestrictions();
        restoreRememberedOrgCode();
      populateSelects();
        renderAll();
        showToast(`"${currentAssignedBranch}" салбараар нэвтэрлээ.`);
      } catch (err) {
        showAuthError("Салбараар нэвтрэх үед алдаа гарлаа.");
      } finally {
        btn.disabled = false;
        btn.textContent = "Салбараар нэвтрэх";
      }
    }

    async function renderBranchPinManager() {
      const infoEl = document.getElementById("branchQuotaInfoText");
      const listEl = document.getElementById("branchPinsList");
      const addBtn = document.getElementById("btnAddBranchPin");
      if (!infoEl || !listEl || !sbClient) return;

      const { data: pins, error } = await sbClient
        .from("org_branch_pins")
        .select("id, branch_name, is_active")
        .eq("org_id", STATE_ROW_ID)
        .order("created_at", { ascending: true });

      if (error) {
        listEl.innerHTML = `<div class="alert-banner" style="margin:0;">PIN жагсаалт уншихад алдаа гарлаа: ${escapeHtmlAttr(error.message)}</div>`;
        return;
      }

      const rows = Array.isArray(pins) ? pins : [];
      const activeCount = rows.filter(r => r.is_active).length;
    const quota = Math.max(0, Number(currentMaxBranchLogins) || 0);
    const remaining = Math.max(0, quota - activeCount);

    infoEl.innerHTML = `Байгууллагын код: <code>${escapeHtmlAttr(STATE_ROW_ID)}</code> • Нээх боломжтой эрх: <b>${remaining}</b> / ${quota} (Ашигласан: ${activeCount})`;
    if (addBtn) {
      addBtn.disabled = remaining <= 0;
      addBtn.textContent = remaining <= 0
        ? (quota <= 0 ? "Квот идэвхгүй (Зөвхөн Админ эрх)" : "Нээх эрх дууссан (0 үлдсэн)")
        : `+ Салбарын PIN үүсгэх / Шинэчлэх (${remaining} үлдсэн)`;
    }
      if (rows.length === 0) {
        listEl.innerHTML = quota <= 0
          ? '<p class="muted">Одоогоор 1 Админ эрхтэй байна. Та дуртай салбараа нээж борлуулалтаа бүртгэх боломжтой.</p>'
          : '<p class="muted">Салбарын PIN хараахан үүсгээгүй байна.</p>';
        return;
      }

      listEl.innerHTML = rows.map(r => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:9px 12px; border:1px solid var(--border); border-radius:8px; background:#f8fafc; margin-bottom:8px; flex-wrap:wrap;">
          <div>
            <b>${escapeHtmlAttr(r.branch_name)}</b>
            <span class="badge b-info" style="margin-left:8px;">PIN: Нууцлагдсан</span>
          </div>
          <button type="button" class="btn-danger btn-sm" onclick="deleteBranchPin('${escapeHtmlAttr(r.id)}')">Устгах</button>
        </div>
      `).join("");
    }

    async function addOrUpdateBranchPin() {
      if (!currentSessionUser || !isAdminRoleUser()) return;
      const branchName = (document.getElementById("newPinBranchName")?.value || "").trim();
      const pinCode = (document.getElementById("newPinCodeVal")?.value || "").trim();
      const allowedQuota = Math.max(0, Number(currentMaxBranchLogins) || 0);

      if (!branchName || !pinCode) {
        showToast("Салбарын нэр болон PIN кодыг оруулна уу.");
        return;
      }

      const { data: existing, error: fetchError } = await sbClient
        .from("org_branch_pins")
        .select("id, branch_name, is_active")
        .eq("org_id", STATE_ROW_ID);

      if (fetchError) {
        showToast("PIN квот шалгахад алдаа гарлаа: " + fetchError.message);
        return;
      }

      const rows = Array.isArray(existing) ? existing : [];
      const normalizedName = branchName.toLowerCase();
      const matchedRow = rows.find(
        r => String(r.branch_name || "").trim().toLowerCase() === normalizedName
      );

      // Одоогийн идэвхтэй PIN-үүдийг тоолохдоо шинэчилж буй мөрийг (matchedRow) давхар тоолохгүй
      const activeOtherCount = rows.filter(
        r => r.is_active !== false && (!matchedRow || r.id !== matchedRow.id)
      ).length;

      if (!matchedRow && activeOtherCount >= allowedQuota) {
        showToast(`Таны нээх боломжтой эрхийн хязгаар (${allowedQuota}) дүүрсэн байна.`);
        return;
      }

      if (matchedRow && matchedRow.is_active === false && activeOtherCount >= allowedQuota) {
        showToast(`Идэвхжүүлэхэд эрхийн хязгаар (${allowedQuota}) хүрсэн байна.`);
        return;
      }

      ensureBranchRecord(branchName);
      saveState();

      const { error } = await sbClient
        .from("org_branch_pins")
        .upsert({
          org_id: STATE_ROW_ID,
          branch_name: branchName,
          pin_code: pinCode,
          is_active: true
        }, { onConflict: "org_id,branch_name" });

      if (error) {
        showToast("Хадгалахад алдаа гарлаа (PIN давхардсан байж болзошгүй): " + error.message);
        return;
      }

      document.getElementById("newPinBranchName").value = "";
      document.getElementById("newPinCodeVal").value = "";
      populateSelects();
      await renderBranchPinManager();
      showToast(`"${branchName}" салбарын PIN код хадгалагдлаа.`);
    }

    async function deleteBranchPin(pinId) {
      if (!currentSessionUser || !isAdminRoleUser()) return;
      const { error } = await sbClient
        .from("org_branch_pins")
        .delete()
        .eq("id", pinId)
        .eq("org_id", STATE_ROW_ID);

      if (error) {
        showToast("Устгахад алдаа гарлаа: " + error.message);
        return;
      }
      await renderBranchPinManager();
      showToast("Салбарын PIN устгагдлаа.");
    }

    function isBranchRestrictedUser() {
      return String(currentUserRole || "").trim().toLowerCase() === "branch_user" && Boolean(currentAssignedBranch);
    }

    function isAdminRoleUser() {
      const r = String(currentUserRole || "").trim().toLowerCase();
      return r === "admin" || r === "owner";
    }

    function escapeHtmlAttr(val) {
      return String(val ?? "")
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    }

    async function renderAdminRoleManager() {
      const tabBtn = document.getElementById("adminTabBtn");
      const adminTabPanel = document.getElementById("tab-admin");
      const container = document.getElementById("orgUsersList");
      if (!container) return;

      const canManage = Boolean(currentSessionUser) && isAdminRoleUser();
      if (canManage) await renderBranchPinManager();
      if (tabBtn) tabBtn.style.display = canManage ? "inline-block" : "none";
      if (!canManage) {
        container.innerHTML = "";
        if (adminTabPanel && adminTabPanel.classList.contains("active")) {
          const firstTab = document.querySelector(".tab-btn");
          if (firstTab) switchTab("dashboard", firstTab);
        }
        return;
      }

      if (!sbClient || !STATE_ROW_ID) {
        container.innerHTML = '<p class="muted">Supabase холболт идэвхгүй байна.</p>';
        return;
      }

      container.innerHTML = '<p class="muted">Байгууллагын хэрэглэгчдийн мэдээллийг уншиж байна...</p>';

      try {
        const { data: profiles, error } = await sbClient
          .from("user_profiles")
          .select("id, email, org_id, role, assigned_branch")
          .eq("org_id", STATE_ROW_ID);

        if (error) {
          container.innerHTML = `<div class="alert-banner" style="margin:0;">Профайл уншихад алдаа гарлаа: ${escapeHtmlAttr(error.message)}</div>`;
          return;
        }

        const list = Array.isArray(profiles) ? profiles : [];
        if (list.length === 0) {
          container.innerHTML = '<p class="muted">Энэ байгууллагад бүртгэлтэй профайл олдсонгүй.</p>';
          return;
        }

        const branchOptions = [...new Set([
          ...getAllBranches(),
          currentAssignedBranch
        ].map(b => String(b || "").trim()).filter(Boolean))];

        container.innerHTML = list.map((p) => {
          const safeId = String(p.id || "");
          const safeRole = String(p.role || "branch_user").trim().toLowerCase() === "admin" ? "admin" : "branch_user";
          const safeBranch = String(p.assigned_branch || "").trim();
          const dispEmail = String(p.email || "").trim();

          const optsHtml = [
            '<option value="">-- Салбар сонгох (admin бол хоосон) --</option>',
            ...branchOptions.map(b => {
              const sel = safeBranch === b ? "selected" : "";
              return `<option value="${escapeHtmlAttr(b)}" ${sel}>${escapeHtmlAttr(b)}</option>`;
            }),
            (safeBranch && !branchOptions.includes(safeBranch))
              ? `<option value="${escapeHtmlAttr(safeBranch)}" selected>${escapeHtmlAttr(safeBranch)}</option>`
              : ""
          ].join("");

          return `
            <div style="display:flex; gap:10px; align-items:center; margin-bottom:10px; padding:10px; border:1px solid var(--border); border-radius:8px; background:#f8fafc; flex-wrap:wrap;">
              <div style="min-width:240px; flex:1 1 240px;">
                <div style="font-weight:700; font-size:13px;">${escapeHtmlAttr(dispEmail || "Хэрэглэгчийн профайл")}</div>
                <div class="muted" style="font-family:monospace; font-size:11px;">ID: ${escapeHtmlAttr(safeId)}</div>
              </div>
              <div style="min-width:140px;">
                <label style="margin-bottom:2px;">Эрх (role)</label>
                <select id="role_${escapeHtmlAttr(safeId)}" onchange="onAdminRoleSelectChange('${escapeHtmlAttr(safeId)}')">
                  <option value="admin" ${safeRole === "admin" ? "selected" : ""}>admin</option>
                  <option value="branch_user" ${safeRole === "branch_user" ? "selected" : ""}>branch_user</option>
                </select>
              </div>
              <div style="min-width:220px; flex:1 1 220px;">
                <label style="margin-bottom:2px;">Харьяалах салбар (assigned_branch)</label>
                <select id="branch_${escapeHtmlAttr(safeId)}" ${safeRole === "admin" ? "disabled" : ""}>
                  ${optsHtml}
                </select>
              </div>
              <div style="display:flex; align-items:flex-end; padding-top:16px;">
                <button type="button" class="btn-primary btn-sm" onclick="saveUserRole('${escapeHtmlAttr(safeId)}')">Хадгалах</button>
              </div>
            </div>
          `;
        }).join("");
      } catch (err) {
        container.innerHTML = `<div class="alert-banner" style="margin:0;">Хэрэглэгчийн жагсаалт ачаалахад алдаа гарлаа.</div>`;
      }
    }

    function onAdminRoleSelectChange(userId) {
      const roleSel = document.getElementById(`role_${userId}`);
      const branchSel = document.getElementById(`branch_${userId}`);
      if (!roleSel || !branchSel) return;
      if (roleSel.value === "admin") {
        branchSel.value = "";
        branchSel.disabled = true;
      } else {
        branchSel.disabled = false;
      }
    }

    async function saveUserRole(userId) {
      if (!currentSessionUser || !isAdminRoleUser()) {
        showToast("Зөвхөн админ эрхтэй хэрэглэгч өөрчлөх боломжтой.");
        return;
      }
      if (!sbClient || !STATE_ROW_ID) {
        showToast("Supabase холболт идэвхгүй байна.");
        return;
      }

      const roleVal = document.getElementById(`role_${userId}`)?.value || "branch_user";
      const branchValRaw = (document.getElementById(`branch_${userId}`)?.value || "").trim();
      const assignedBranchVal = roleVal === "admin" ? null : (branchValRaw || null);

      if (roleVal === "branch_user" && !assignedBranchVal) {
        showToast("branch_user эрх дээр заавал салбар сонгоно уу.");
        return;
      }

      const { error } = await sbClient
        .from("user_profiles")
        .update({
          role: roleVal,
          assigned_branch: assignedBranchVal
        })
        .eq("id", userId)
        .eq("org_id", STATE_ROW_ID);

      if (error) {
        showToast("Хадгалахад алдаа гарлаа: " + error.message);
        return;
      }

      if (currentSessionUser.id === userId) {
        currentUserRole = roleVal;
        currentAssignedBranch = assignedBranchVal || "";
        populateSelects();
        renderAll();
      }

      showToast("Эрх болон салбарын тохиргоо амжилттай хадгалагдлаа.");
      await renderAdminRoleManager();
    }
    let dbConnected = false;
    let cloudSaveTimer = null;
    let inspectedHistoryMonth = null;
    let pendingConfirmAction = null;

    function getStorageKey() {
      return "belen_sales_payroll_v13_" + STATE_ROW_ID;
    }

    function createInitialState() {
      return {
        salesTx: [],
        statementLines: [],
        cashTx: [],
        employees: [],
        branchTargets: {},
        kpiSettings: {
          branchMultEnabled: false,
          bonusOnlyReconciled: false,
          bonusExclVat: true,
          multHigh: 1.2,
          multMid: 1.0,
          multLow: 0.8
        },
        reportOnlyReconciled: false,
        guardMode: false,
        org_settings: { bonus_enabled: true },
        tiers: [
          { id: "t1", metric: "sales", minPct: 100, type: "percent", value: 3 },
          { id: "t2", metric: "new_cust", minPct: 100, type: "per_unit", value: 50000 }
        ],
        bonusSyncedMap: {},
        payrollLockedMonths: {},
        payrollCashRecordedMonths: {},
        inventoryProducts: [],
        inventoryMovements: [],
        inventorySettings: {
          defaultMinStock: 5,
          showCostToBranch: false
        },
        highRecThreshold: 2000000,
        feeExpenseRecordedKey: "",
        stmtFeeTol: 5000,
        updatedAt: Date.now()
      };
    }
function mergeState(base, incoming) {
  const init = createInitialState();
  const cur = base && typeof base === "object" ? base : {};
  const src = incoming && typeof incoming === "object" ? incoming : {};

  return {
    // эхний default + одоогийн + шинэ payload
    ...init,
    ...cur,
    ...src,

    // KPI тохиргоо
    kpiSettings: {
      ...init.kpiSettings,
      ...(cur.kpiSettings || {}),
      ...(src.kpiSettings || {})
    },

    // Салбарын төлөвлөгөө
    branchTargets: {
      ...init.branchTargets,
      ...(cur.branchTargets || {}),
      ...(src.branchTargets || {})
    },

    // Урамшууллын sync map
    bonusSyncedMap: {
      ...(init.bonusSyncedMap || {}),
      ...(cur.bonusSyncedMap || {}),
      ...(src.bonusSyncedMap || {})
    },

    // Цалингийн түгжигдсэн сарууд
    payrollLockedMonths: {
      ...(init.payrollLockedMonths || {}),
      ...(cur.payrollLockedMonths || {}),
      ...(src.payrollLockedMonths || {})
    },

    // Цалинг касс/банкинд бичсэн сарууд
    payrollCashRecordedMonths: {
      ...(init.payrollCashRecordedMonths || {}),
      ...(cur.payrollCashRecordedMonths || {}),
      ...(src.payrollCashRecordedMonths || {})
    },

    // Байгууллагын тохиргоо (org_settings)
    org_settings: {
      ...(init.org_settings || {}),
      ...(cur.org_settings || {}),
      ...(src.org_settings || {})
    }
  };
}

    function calcVatBreakdown(grossAmount, hasVat) {
      const gross = Math.round(Number(grossAmount) || 0);
      if (!hasVat || gross <= 0) {
        return { gross, net: gross, vat: 0, hasVat: Boolean(hasVat) };
      }
      const net = Math.round(gross / 1.1);
      const vat = gross - net;
      return { gross, net, vat, hasVat: true };
    }

    function getSaleNetAmount(s) {
      if (typeof s.netAmount === "number" && !isNaN(s.netAmount)) return s.netAmount;
      const gross = Number(s.amount) || 0;
      return s.hasVat ? Math.round(gross / 1.1) : gross;
    }

    function getSaleVatAmount(s) {
      if (typeof s.vatAmount === "number" && !isNaN(s.vatAmount)) return s.vatAmount;
      return Math.max(0, (Number(s.amount) || 0) - getSaleNetAmount(s));
    }

    function getSaleCommissionBase(s) {
      return state.kpiSettings.bonusExclVat ? getSaleNetAmount(s) : (Number(s.amount) || 0);
    }

    function updateSaleVatPreview() {
      const amt = Number(document.getElementById("saleAmount")?.value) || 0;
      const hasVat = Boolean(document.getElementById("saleHasVat")?.checked);
      const { net, vat } = calcVatBreakdown(amt, hasVat);
      const el = document.getElementById("saleVatPreview");
      if (el) {
        el.textContent = hasVat
          ? `Цэвэр: ${fmtMoney(net)} • НӨАТ (10%): ${fmtMoney(vat)}`
          : `НӨАТ-гүй гүйлгээ • Цэвэр: ${fmtMoney(net)}`;
      }
    }

    function updateEditSaleVatPreview() {
      const amt = Number(document.getElementById("editSaleAmount")?.value) || 0;
      const hasVat = Boolean(document.getElementById("editSaleHasVat")?.checked);
      const { net, vat } = calcVatBreakdown(amt, hasVat);
      const el = document.getElementById("editSaleVatPreview");
      if (el) {
        el.textContent = hasVat
          ? `Цэвэр: ${fmtMoney(net)} • НӨАТ (10%): ${fmtMoney(vat)}`
          : `НӨАТ-гүй гүйлгээ • Цэвэр: ${fmtMoney(net)}`;
      }
    }

    let state = createInitialState();

    function showToast(msg) {
      const box = document.getElementById("toastBox");
      box.textContent = msg;
      box.style.display = "block";
      clearTimeout(window.__toastTimer);
      window.__toastTimer = setTimeout(() => {
        box.style.display = "none";
      }, 2800);
    }

    function showAuthError(msg) {
      const box = document.getElementById("authErrorBox");
      if (!box) return;
      if (!msg) {
        box.style.display = "none";
        box.textContent = "";
      } else {
        box.style.display = "block";
        box.textContent = msg;
      }
    }

    function setAuthScreenVisible(visible) {
      const screen = document.getElementById("authScreen");
      if (screen) screen.style.display = visible ? "flex" : "none";
    }

    function updateUserChip() {
      const chip = document.getElementById("currentUserChip");
      if (!chip) return;
      if (currentBranchPinSession) {
        chip.textContent = `Салбар: ${currentBranchPinSession.branchName}`;
      } else if (currentSessionUser) {
        chip.textContent = "Хэрэглэгч: " + (currentSessionUser.email || "Нэвтэрсэн");
      } else {
        chip.textContent = "Хэрэглэгч: —";
      }
    }

    async function resolveUserOrgId(user) {
  if (!user || !sbClient) return STATE_ROW_ID;
  const fallbackOrg = "org_" + String(user.id || "").replace(/-/g, "").slice(0, 10);
  try {
    const { data, error } = await sbClient
      .from("user_profiles")
      .select("org_id, role, assigned_branch, max_branch_logins")
      .eq("id", user.id)
      .maybeSingle();

    if (!error && data) {
      currentUserRole = (data.role || "admin").trim();
      currentAssignedBranch = (data.assigned_branch || "").trim();
      currentMaxBranchLogins = Number(data.max_branch_logins) || 0;

      const existingOrg = String(data.org_id || "").trim();
      if (existingOrg) {
        return existingOrg;
      }
    }

    const metaOrg = user.user_metadata && (user.user_metadata.org_id || user.user_metadata.orgCode);
    const assignedOrg = (metaOrg && String(metaOrg).trim() && String(metaOrg).trim() !== "org_default_v1")
      ? String(metaOrg).trim()
      : fallbackOrg;

    if (!data) {
      await sbClient.from("user_profiles").insert({
        id: user.id,
        email: user.email || "",
        org_id: assignedOrg,
        role: currentUserRole || "admin",
        assigned_branch: currentAssignedBranch || null
      });
    }

    return assignedOrg;
  } catch (_) {
    return fallbackOrg;
  }
}

    async function handleAuthLogin(event) {
      event.preventDefault();
      showAuthError("");
      if (!sbClient) {
        showAuthError("Supabase клиент эхлээгүй байна.");
        return;
      }
      const email = (document.getElementById("loginEmail").value || "").trim();
      const password = document.getElementById("loginPassword").value || "";
      const btn = document.getElementById("loginSubmitBtn");
      btn.disabled = true;
      btn.textContent = "Нэвтэрч байна...";

      try {
        const { data, error } = await sbClient.auth.signInWithPassword({ email, password });
        if (error) {
          showAuthError("Имэйл эсвэл нууц үг буруу байна.");
          return;
        }
        currentSessionUser = data.user || (data.session && data.session.user) || null;
        updateUserChip();
        setAuthScreenVisible(false);
        await activateAuthenticatedSession(currentSessionUser);
        showToast("Амжилттай нэвтэрлээ.");
      } catch (err) {
        showAuthError("Нэвтрэх үед алдаа гарлаа.");
      } finally {
        btn.disabled = false;
        btn.textContent = "Админаар нэвтрэх";
      }
    }

    async function handleAuthLogout() {
      if (sbClient) {
        try {
          await sbClient.auth.signOut();
        } catch (_) {}
      }
      currentSessionUser = null;
      currentUserRole = "admin";
      currentAssignedBranch = "";
      currentBranchPinSession = null;
      currentMaxBranchLogins = 0;
      sessionStorage.removeItem("belen_branch_pin_session");
      applyRoleUIRestrictions();
      const adminTabBtnEl = document.getElementById("adminTabBtn");
      if (adminTabBtnEl) adminTabBtnEl.style.display = "none";
      const adminListEl = document.getElementById("orgUsersList");
      if (adminListEl) adminListEl.innerHTML = "";
      const firstTabBtn = document.querySelector(".tab-btn");
      if (firstTabBtn) switchTab("dashboard", firstTabBtn);
      dbConnected = false;
      localStorage.removeItem(ORG_KEY_STORE);
      STATE_ROW_ID = "org_default_v1";
      state = createInitialState();
      const orgInp = document.getElementById("orgCodeInput");
      if (orgInp) orgInp.value = STATE_ROW_ID;
      populateSelects();
      renderAll();
      updateUserChip();
      setAuthScreenVisible(true);
      document.getElementById("loginPassword").value = "";
      restoreRememberedOrgCode();
      showToast("Системээс гарлаа.");
    }

   async function activateAuthenticatedSession(user) {
      const assignedOrg = await resolveUserOrgId(user);
      if (assignedOrg) {
        STATE_ROW_ID = assignedOrg;
        localStorage.setItem(ORG_KEY_STORE, STATE_ROW_ID);
        document.getElementById("orgCodeInput").value = STATE_ROW_ID;
      }

      if (!currentBranchPinSession) {
        currentUserRole = "admin";
        currentAssignedBranch = "";
      }

      state = createInitialState();
      loadLocal();
      populateSelects();
      renderAll();
      await connectAndSyncOrgData();

      if (!currentBranchPinSession) {
        currentUserRole = "admin";
        currentAssignedBranch = "";
      }

      applyRoleUIRestrictions();
      populateSelects();
      renderAll();
    }

    function fmtMoney(n) {
      const num = Number(n) || 0;
      return num.toLocaleString("mn-MN") + " ₮";
    }

    function getAllBranches() {
      const set = new Set([
        ...Object.keys(state.branchTargets || {}),
        ...getActiveSalesTx().map(s => (s.branch || "").trim()).filter(Boolean),
        ...state.employees.map(e => (e.branch || "").trim()).filter(Boolean)
      ]);
      return [...set];
    }
    function getOrgBranchLimit() {
  const quota = Number(currentMaxBranchLogins) || 0;
  return quota > 0 ? quota : null;
}

function getVisibleBranches() {
  const all = getAllBranches();
  if (typeof isBranchRestrictedUser === "function" && isBranchRestrictedUser() && currentAssignedBranch) {
    return [currentAssignedBranch];
  }
  const limit = getOrgBranchLimit();
  if (!limit) return all;
  return all.slice(0, limit);
}
    

    function getEmployeeLabel(empOrId) {
      if (!empOrId) return "-";
      const foundById = state.employees.find(e => e.id === empOrId);
      if (foundById) return foundById.name;
      const foundByName = state.employees.find(e => e.name.toLowerCase() === String(empOrId).trim().toLowerCase());
      if (foundByName) return foundByName.name;
      return String(empOrId);
    }
function ensureEmployeeRecord(rawName, branchHint = "") {
  const cleanName = String(rawName || "").trim();
  if (!cleanName) return { id: "", name: "" };

  const deletedIds = new Set(
    (Array.isArray(state.deletedEmpIds) ? state.deletedEmpIds : []).map((x) =>
      String(x || "").trim()
    )
  );

  if (!Array.isArray(state.employees)) {
    state.employees = [];
  }

  if (/^emp_/i.test(cleanName)) {
    const byId = state.employees.find(
      (e) => String(e?.id || "").trim() === cleanName
    );
    if (byId) return byId;
    if (deletedIds.has(cleanName)) return { id: "", name: "" };
  }

  const lower = cleanName.toLowerCase();
  let existing = state.employees.find(
    (e) =>
      String(e?.name || "").trim().toLowerCase() === lower ||
      String(e?.id || "").trim().toLowerCase() === lower
  );

  if (!existing) {
    if (deletedIds.has(cleanName)) return { id: "", name: "" };
    existing = {
      id: "emp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      name: cleanName,
      branch: String(branchHint || "").trim(),
      baseSalary: 0,
      monthlyTarget: 0,
      custTarget: 0,
    };
    state.employees.push(existing);
  } else if (branchHint && !existing.branch) {
    existing.branch = String(branchHint || "").trim();
  }

  return existing;
}
    function ensureBranchRecord(rawBranch) {
      const cleanBranch = (rawBranch || "").trim();
      if (!cleanBranch) return "";
      if (!state.branchTargets || typeof state.branchTargets !== "object") {
        state.branchTargets = {};
      }
      if (state.branchTargets[cleanBranch] === undefined) {
        state.branchTargets[cleanBranch] = 0;
      }
      return cleanBranch;
    }

    function computeNextInvoiceNumber() {
      let maxNum = 100;
      getActiveSalesTx().forEach(s => {
        const m = String(s.doc || "").match(/(\d+)$/);
        if (m) {
          const val = parseInt(m[1], 10);
          if (!isNaN(val) && val > maxNum) maxNum = val;
        }
      });
      return "INV-" + String(maxNum + 1).padStart(3, "0");
    }

    function refreshNextDocPlaceholder() {
      const inp = document.getElementById("saleDoc");
      if (inp) {
        const nextDoc = computeNextInvoiceNumber();
        inp.placeholder = nextDoc;
        if (!inp.value.trim()) inp.value = nextDoc;
      }
    }

    function toggleGuardMode() {
      state.guardMode = !state.guardMode;
      saveState();
      applyGuardModeUI();
      showToast(state.guardMode ? "Хяналтын горим идэвхжлээ (устгах/цэвэрлэх түгжигдсэн)." : "Хяналтын горим суллагдлаа.");
    }

    function applyGuardModeUI() {
      const locked = Boolean(state.guardMode);
      const btn = document.getElementById("btnGuardToggle");
      if (btn) {
        btn.textContent = locked ? "Хяналтын горим: Түгжигдсэн" : "Хяналтын горим: Нээлттэй";
        btn.className = locked ? "btn-warn btn-sm no-print" : "btn-light btn-sm no-print";
      }
      document.querySelectorAll(".guard-lockable").forEach(el => {
        el.disabled = locked;
      });
    }

    function calcAgingBadge(dateStr) {
      if (!dateStr) return '<span class="badge b-info">—</span>';
      const d = new Date(dateStr + "T00:00:00");
      if (isNaN(d.getTime())) return '<span class="badge b-info">—</span>';
      const now = new Date();
      const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const days = Math.max(0, Math.floor((todayMidnight - d) / 86400000));
      if (days > 30) return `<span class="badge b-bad">${days} хоног (30+)</span>`;
      if (days > 14) return `<span class="badge b-bad">${days} хоног (15-30)</span>`;
      if (days > 7) return `<span class="badge b-warn">${days} хоног (8-14)</span>`;
      return `<span class="badge b-ok">${days} хоног</span>`;
    }

    function renderDataHealthCheck() {
      const banner = document.getElementById("dataHealthBanner");
      if (!banner) return;
      if (!isOrgAdmin()) {
        banner.innerHTML = "";
        return;
      }
      const issues = [];

      getActiveSalesTx().forEach(s => {
        const amt = Number(s.amount) || 0;
        const paid = Number(s.paid) || 0;
        if (paid > amt) {
          issues.push(`${s.doc} баримтын төлсөн дүн (${fmtMoney(paid)}) борлуулалтын дүнгээс (${fmtMoney(amt)}) их байна.`);
        }
      });

      const { cashBal, bankBal } = getAccountBalances();
      if (cashBal < 0) issues.push(`Бэлэн кассын үлдэгдэл сөрөг байна (${fmtMoney(cashBal)}).`);
      if (bankBal < 0) issues.push(`Банкны дансны үлдэгдэл сөрөг байна (${fmtMoney(bankBal)}).`);

      const unrecNonCredit = getActiveSalesTx().filter(s => s.payType !== "Зээл" && !s.reconciled);
      if (unrecNonCredit.length > 0) {
        const sumUnrec = unrecNonCredit.reduce((a, x) => a + (Number(x.amount) || 0), 0);
        issues.push(`Тулгаагүй бэлэн/банк борлуулалт: ${unrecNonCredit.length} гүйлгээ (${fmtMoney(sumUnrec)}).`);
      }

      if (issues.length === 0) {
        banner.className = "health-banner ok";
        banner.innerHTML = "<b>Эрүүл мэндийн шалгуур хэвийн:</b> Авлагын зөрүү, сөрөг үлдэгдэл эсвэл тулгаагүй бэлэн/банк гүйлгээ илэрсэнгүй.";
      } else {
        banner.className = "health-banner";
        banner.innerHTML = `<b>Хяналтын сануулга (${issues.length}):</b> ${issues.join(" • ")}`;
      }
    }

    async function switchOrgWorkspace() {
      const rawCode = (document.getElementById("orgCodeInput").value || "").trim().replace(/[^a-zA-Z0-9_-]/g, "_");
      if (!rawCode) {
        showToast("Байгууллагын кодыг оруулна уу.");
        return;
      }
      STATE_ROW_ID = rawCode;
      localStorage.setItem(ORG_KEY_STORE, STATE_ROW_ID);
      state = createInitialState();
      localStorage.setItem(getStorageKey(), JSON.stringify(state));
      populateSelects();
      renderAll();
      await connectAndSyncOrgData();
      showToast(`Байгууллагын орчин "${STATE_ROW_ID}" болж солигдлоо.`);
    }

    function openConfirmModal(title, message, onOk, okLabel = "Баталгаажуулах", btnClass = "btn-danger") {
      document.getElementById("confirmTitle").textContent = title;
      document.getElementById("confirmMessage").textContent = message;
      const okBtn = document.getElementById("confirmOkBtn");
      okBtn.textContent = okLabel;
      okBtn.className = btnClass;
      pendingConfirmAction = onOk;
      okBtn.onclick = () => {
        const fn = pendingConfirmAction;
        closeConfirmModal();
        if (typeof fn === "function") fn();
      };
      document.getElementById("confirmModal").style.display = "flex";
    }

    function closeConfirmModal() {
      pendingConfirmAction = null;
      document.getElementById("confirmModal").style.display = "none";
    }

    function prepareAndPrint() {
      const activeBtn = document.querySelector(".tab-btn.active");
      const tabName = activeBtn ? (activeBtn.dataset.tabLabel || activeBtn.textContent.trim()) : "Тайлан";
      const m = document.getElementById("fltMonth").value || "Бүх сар";
      const br = document.getElementById("fltBranch").value || "Бүх салбар";
      const pt = document.getElementById("fltPayType").value || "Бүгд";
      const nowStr = new Date().toLocaleString("mn-MN");

      document.getElementById("printTitle").textContent = `Бэлэн Хүснэгт — ${tabName}`;
      document.getElementById("printMeta").textContent =
        `Байгууллага: ${STATE_ROW_ID} | Тайлант сар: ${m} | Салбар: ${br} | Төлбөр: ${pt} | Хэвлэсэн: ${nowStr}`;
      window.print();
    }

    function saveState() {
      state.updatedAt = Date.now();
      localStorage.setItem(getStorageKey(), JSON.stringify(state));
      scheduleCloudSave();
    }

    function loadLocal() {
  try {
    const raw = localStorage.getItem(getStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      state = mergeState(state, parsed);
    }
  } catch (e) {
    console.error(e);
  }
}

    // Serialize writes from this browser tab and keep the last snapshot if changes happen mid-save.
    let cloudSaveBusy = false;
    let cloudSavePending = false;
    async function flushCloudSave() {
      if (cloudSaveBusy || !dbConnected || !sbClient || (!currentSessionUser && !currentBranchPinSession)) return;
      cloudSaveBusy = true;
      try {
        do {
          cloudSavePending = false;
          const payload = JSON.parse(JSON.stringify(state));
          const orgId = STATE_ROW_ID;
          const branchSession = currentBranchPinSession ? { ...currentBranchPinSession } : null;
          let result;
          if (branchSession) {
            result = await sbClient.rpc("branch_pin_save_state", {
              p_org_id: branchSession.orgId,
              p_pin: branchSession.pin,
              p_payload: payload
            });
          } else {
            result = await sbClient.from("app_state").upsert({
              id: orgId,
              payload,
              updated_at: new Date().toISOString()
            });
          }
          if (result.error || (branchSession && result.data && result.data.ok === false)) {
            throw result.error || new Error(result.data.error || "Cloud save rejected");
          }
          if (orgId !== STATE_ROW_ID) break;
        } while (cloudSavePending);
      } catch (err) {
        console.warn("Cloud save error:", err);
        showToast("Үүлэнд хадгалахад алдаа гарлаа. Интернэт, эрхээ шалгаад дахин хадгална уу.");
      } finally {
        cloudSaveBusy = false;
        if (cloudSavePending) scheduleCloudSave();
      }
    }
    function scheduleCloudSave() {
      if (!dbConnected || !sbClient || (!currentSessionUser && !currentBranchPinSession)) return;
      cloudSavePending = true;
      clearTimeout(cloudSaveTimer);
      cloudSaveTimer = setTimeout(flushCloudSave, 450);
    }
    async function manualCloudPull() {
      if (!hasSyncAuth()) {
        setAuthScreenVisible(true);
        return;
      }
      if (!dbConnected || !sbClient) {
        await connectAndSyncOrgData();
        return;
      }
      try {
        const { data, error } = await sbClient
          .from("app_state")
          .select("payload")
          .eq("id", STATE_ROW_ID)
          .maybeSingle();

        if (error) throw error;
        if (data && data.payload) {
          state = {
            ...createInitialState(),
            ...data.payload,
            kpiSettings: { ...state.kpiSettings, ...(data.payload.kpiSettings || {}) },
            branchTargets: { ...state.branchTargets, ...(data.payload.branchTargets || {}) },
            bonusSyncedMap: { ...(data.payload.bonusSyncedMap || {}) },
            payrollLockedMonths: { ...(data.payload.payrollLockedMonths || {}) },
            payrollCashRecordedMonths: { ...(data.payload.payrollCashRecordedMonths || {}) },
        org_settings: { ...createInitialState().org_settings, ...(state.org_settings || {}), ...(data.payload.org_settings || {}) }
          };
          localStorage.setItem(getStorageKey(), JSON.stringify(state));
          populateSelects();
          renderAll();
          showToast("Үүлэн сангаас өгөгдөл сэргээгдлээ.");
        } else {
          state = createInitialState();
          localStorage.setItem(getStorageKey(), JSON.stringify(state));
          populateSelects();
          renderAll();
          showToast("Энэ байгууллага дээр үүлэн санд өгөгдөл байхгүй тул цэвэр эхэллээ.");
        }
      } catch (err) {
        showToast("Үүлэн сангаас татахад алдаа гарлаа.");
      }
    }

    async function connectAndSyncOrgData() {
      const badge = document.getElementById("dbStatus");
      if (!currentSessionUser || !sbClient) {
        dbConnected = false;
        badge.textContent = "Нэвтрэлт шаардлагатай";
        badge.className = "badge b-warn";
        return;
      }
      try {
        const { data, error } = await sbClient
          .from("app_state")
          .select("payload")
          .eq("id", STATE_ROW_ID)
          .maybeSingle();

        if (error) {
          const fallbackCheck = await sbClient.from("cash_transactions").select("id").limit(1);
          if (fallbackCheck.error) throw fallbackCheck.error;
        }

        dbConnected = true;
        badge.textContent = `Supabase холбогдсон (${STATE_ROW_ID})`;
        badge.className = "badge b-ok";

        if (data && data.payload) {
          const cloudUpdated = Number(data.payload.updatedAt) || 0;
          const localUpdated = Number(state.updatedAt) || 0;
          if (cloudUpdated >= localUpdated || (state.salesTx.length === 0 && (data.payload.salesTx || []).length > 0)) {
            state = {
              ...createInitialState(),
              ...data.payload,
              kpiSettings: { ...state.kpiSettings, ...(data.payload.kpiSettings || {}) },
              branchTargets: { ...state.branchTargets, ...(data.payload.branchTargets || {}) },
              bonusSyncedMap: { ...(data.payload.bonusSyncedMap || {}) },
              payrollLockedMonths: { ...(data.payload.payrollLockedMonths || {}) },
              payrollCashRecordedMonths: { ...(data.payload.payrollCashRecordedMonths || {}) },
        org_settings: { ...createInitialState().org_settings, ...(state.org_settings || {}), ...(data.payload.org_settings || {}) }
            };
            localStorage.setItem(getStorageKey(), JSON.stringify(state));
            populateSelects();
            renderAll();
          }
        } else {
          state = createInitialState();
          localStorage.setItem(getStorageKey(), JSON.stringify(state));
          populateSelects();
          renderAll();
          scheduleCloudSave();
        }
      } catch (err) {
        dbConnected = false;
        badge.textContent = "Local горим (SQL хүснэгт шалгана уу)";
        badge.className = "badge b-warn";
      }
    }

    async function initSupabase() {
      const badge = document.getElementById("dbStatus");
      if (!window.supabase || SUPABASE_URL.includes("YOUR_PROJECT")) {
        dbConnected = false;
        badge.textContent = "Local горим";
        badge.className = "badge b-warn";
        return;
      }
      sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: {
    headers: { apikey: SUPABASE_ANON_KEY },
  },
});

      sbClient.auth.onAuthStateChange(async (_event, session) => {
        currentSessionUser = session ? session.user : null;
        updateUserChip();
        if (!currentSessionUser) {
          dbConnected = false;
          setAuthScreenVisible(true);
        } else {
          setAuthScreenVisible(false);
        }
      });

      try {
        const { data: { session } } = await sbClient.auth.getSession();
        if (session && session.user) {
          currentSessionUser = session.user;
          updateUserChip();
          setAuthScreenVisible(false);
          await activateAuthenticatedSession(currentSessionUser);
        } else {
          currentSessionUser = null;
          updateUserChip();
          setAuthScreenVisible(true);
          badge.textContent = "Нэвтэрсний дараа холбогдоно";
          badge.className = "badge b-warn";
          const savedPinRaw = sessionStorage.getItem("belen_branch_pin_session");
            if (savedPinRaw) {
              try {
                const parsedPin = JSON.parse(savedPinRaw);
                if (parsedPin && parsedPin.orgId && parsedPin.pin && parsedPin.branchName) {
                  currentBranchPinSession = parsedPin;
                  STATE_ROW_ID = parsedPin.orgId;
                  localStorage.setItem(ORG_KEY_STORE, STATE_ROW_ID);
                  const orgInput = document.getElementById("orgCodeInput");
                  if (orgInput) orgInput.value = STATE_ROW_ID;
                  state = createInitialState();
                  loadLocal();
                  populateSelects();
                  renderAll();
                  updateUserChip();
                  setAuthScreenVisible(false);
                  applyRoleUIRestrictions();
                  await connectAndSyncOrgData();
                  return;
                }
              } catch (_) {}
            }
        }
      } catch (_) {
        setAuthScreenVisible(true);
      }
    }

    function normalizeAccountType(tx) {
  const raw = String(tx?.account_type || tx?.account || "").trim().toLowerCase();
  if (raw === "bank" || raw.includes("банк")) return "bank";
  return "cash";
}

function normalizeTxType(tx) {
  const raw = String(tx?.type || tx?.tx_type || "").trim().toLowerCase();
  if (
    raw === "expense" ||
    raw === "out" ||
    raw === "debit" ||
    raw.includes("зарлага") ||
    raw.includes("буцаалт") ||
    raw.includes("архив")
  ) {
    return "expense";
  }
  return "income";
}

async function syncCashToDb(tx) {
 const pinSess =
    (typeof currentBranchPinSession !== "undefined" && currentBranchPinSession) ||
    (typeof window !== "undefined" && window.currentBranchPinSession) ||
    (typeof branchPinSession !== "undefined" && branchPinSession) ||
    null;
  const noAuthUser =
    typeof currentSessionUser !== "undefined" && !currentSessionUser;
  const isPinSession =
    Boolean(pinSess) ||
    (typeof activePinBranch !== "undefined" && Boolean(activePinBranch)) ||
    (typeof currentUserRole !== "undefined" && currentUserRole === "branch_pin") ||
    noAuthUser;
if (!dbConnected || !sbClient || isPinSession || !hasSyncAuth() || !tx) return;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(STATE_ROW_ID || ""));
  if (!isUuid) return;
  try {
    const payload = {
      org_id: STATE_ROW_ID,
      tx_date: tx.date,
      account_type: normalizeAccountType(tx),
      tx_type: normalizeTxType(tx),
      amount: Math.abs(Number(tx.amount) || 0),
      description: tx.desc,
      source_ref: tx.sourceRef || tx.source_ref || null
    };

    const existingId = Number.isInteger(Number(tx.dbId)) ? Number(tx.dbId) : null;
    const { data, error } = existingId
      ? await sbClient.from("cash_transactions").update(payload).eq("id", existingId).select("id").single()
      : await sbClient.from("cash_transactions").insert(payload).select("id").single();

    if (error) {
      console.warn("Supabase cash sync error:", error.message, error.details, error.hint, error.code);
      return;
    }
    if (data?.id) tx.dbId = data.id;
  } catch (e) {
    console.warn("Supabase cash sync:", e);
  }
}
function hasSyncAuth() {
  return Boolean(currentSessionUser || currentBranchPinSession);
}

async function deleteCashFromDb(dbId) {
  const numId = Number(dbId);
  if (!dbConnected || !sbClient || !hasSyncAuth() || !Number.isInteger(numId) || numId <= 0) return;
  try {
    await sbClient
      .from("cash_transactions")
      .delete()
      .eq("id", numId)
      .eq("org_id", STATE_ROW_ID);
  } catch (e) {
    console.warn("Supabase cash delete:", e);
  }
}

async function markCashDeletedInDb(txOrId, reason = null) {
  const tx = (txOrId && typeof txOrId === "object")
    ? txOrId
    : (state?.cashTransactions || []).find(
        (item) => String(item?.id) === String(txOrId) || String(item?.dbId) === String(txOrId)
      );
  if (!tx) return;

  const numId = Number(tx?.dbId);
  if (!dbConnected || !sbClient || !hasSyncAuth() || !Number.isInteger(numId) || numId <= 0) return;
  try {
    const { error } = await sbClient
      .from("cash_transactions")
      .update({
        is_deleted: true,
        deleted_at: tx.deleted_at || new Date().toISOString(),
        deleted_by: tx.deleted_by || getCurrentActorLabel(),
        delete_reason: tx.delete_reason ?? reason ?? null
      })
      .eq("id", numId)
      .eq("org_id", STATE_ROW_ID);
    if (error) {
      console.warn("Supabase cash soft-delete sync:", error);
    }
  } catch (e) {
    console.warn("Supabase cash soft-delete:", e);
  }
}
  
    async function syncPayrollHistoryToDb(monthKey, payloadObj) {
      if (!dbConnected || !sbClient || !hasSyncAuth()) return;
      try {
        await sbClient.from("payroll_history").upsert({
          month_key: monthKey,
          org_id: STATE_ROW_ID,
          locked_at: payloadObj.lockedAt,
          rows_json: payloadObj.rows
        });
      } catch (e) {}
    }

    async function deletePayrollHistoryFromDb(monthKey) {
      if (!dbConnected || !sbClient || !hasSyncAuth()) return;
      try {
        await sbClient.from("payroll_history").delete().eq("month_key", monthKey).eq("org_id", STATE_ROW_ID);
      } catch (e) {}
    }
