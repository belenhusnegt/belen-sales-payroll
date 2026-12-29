// 3. ops-modules.js — Sales, Receivables, Reconciliation, Cash/Bank & Inventory
function switchTab(tabId, btn) {
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));

  const panel = document.getElementById("tab-" + tabId);
  if (!panel) {
    if (typeof showToast === "function") showToast("Энэ табын хэсэг олдсонгүй.");
    return;
  }
  panel.classList.add("active");
  if (btn) btn.classList.add("active");
  if (typeof renderAll === "function") renderAll();
}

    function resetDashboardFilters() {
      const curMonth = new Date().toISOString().slice(0, 7);
      document.getElementById("fltMonth").value = curMonth;
      document.getElementById("fltBranch").value = isBranchRestrictedUser() ? currentAssignedBranch : "Бүх салбар";
      document.getElementById("fltEmp").value = "Бүх ажилтан";
      document.getElementById("fltPayType").value = "Бүгд";
      document.getElementById("fltSaleSearch").value = "";
      populateSelects();
      renderAll();
      showToast("Хяналтын самбарын шүүлтүүр цэвэрлэгдлээ.");
    }

    function resetReconcileFilters() {
      const curMonth = new Date().toISOString().slice(0, 7);
      document.getElementById("recMonthFilter").value = curMonth;
      document.getElementById("recFromDate").value = "";
      document.getElementById("recToDate").value = "";
      document.getElementById("recSearch").value = "";
      document.getElementById("recFilter").value = "ALL";
      if (document.getElementById("recBranchFilter")) document.getElementById("recBranchFilter").value = "";
      if (document.getElementById("recMinAmount")) document.getElementById("recMinAmount").value = "";
      if (document.getElementById("recMaxAmount")) document.getElementById("recMaxAmount").value = "";
      renderReconcile();
      showToast("Тулгалтын шүүлтүүр цэвэрлэгдлээ.");
    }

    function resetCashFilters() {
      if (document.getElementById("cashFltMonth")) document.getElementById("cashFltMonth").value = "";
      if (document.getElementById("cashFltType")) document.getElementById("cashFltType").value = "Бүгд";
      if (document.getElementById("cashFltAccount")) document.getElementById("cashFltAccount").value = "Бүгд";
      if (document.getElementById("cashFltSearch")) document.getElementById("cashFltSearch").value = "";
      renderCash();
      showToast("Касс/Банкны шүүлтүүр цэвэрлэгдлээ.");
    }

    function getNextMonthStr(ym) {
      const parts = (ym || new Date().toISOString().slice(0, 7)).split("-");
      let y = Number(parts[0]) || new Date().getFullYear();
      let m = Number(parts[1]) || (new Date().getMonth() + 1);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      return `${y}-${String(m).padStart(2, "0")}`;
    }

    function startNextMonthCycle() {
      const curM = document.getElementById("fltMonth").value || new Date().toISOString().slice(0, 7);
      const nextM = getNextMonthStr(curM);
      openConfirmModal(
        "Шинэ сар эхлүүлэх",
        `${curM} сарын цалинг автоматаар түгжиж, тайлант сарыг ${nextM} болгон шилжүүлэх үү?`,
        () => {
          if (!state.payrollLockedMonths[curM]) {
            lockCurrentPayrollMonth();
          }
          document.getElementById("fltMonth").value = nextM;
          document.getElementById("recMonthFilter").value = nextM;
          renderAll();
          showToast(`${nextM} сарын шинэ цикл эхэллээ.`);
        },
        "Шинэ сар эхлүүлэх",
        "btn-success"
      );
    }

    function populateMergeOptions() {
      const typeSel = document.getElementById("mergeEntityType");
      const oldSel = document.getElementById("mergeOldName");
      if (!typeSel || !oldSel) return;
      const mode = typeSel.value;
      let list = [];
      if (mode === "customer") {
        list = [...new Set(state.salesTx.map(s => (s.customer || "").trim()).filter(Boolean))];
      } else if (mode === "product") {
        list = [...new Set(state.salesTx.map(s => (s.product || "").trim()).filter(Boolean))];
      } else if (mode === "branch") {
        list = getVisibleBranches();
      } else if (mode === "employee") {
        const namesFromSales = state.salesTx.map(s => getEmployeeLabel(s.empId)).filter(n => n && n !== "-");
        const namesFromEmp = state.employees.map(e => e.name).filter(Boolean);
        list = [...new Set([...namesFromSales, ...namesFromEmp])];
      }
      list.sort();
      oldSel.innerHTML = list.length === 0
        ? '<option value="">Өгөгдөл алга</option>'
        : list.map(n => `<option value="${n.replace(/"/g, "&quot;")}">${n}</option>`).join("");
    }

    function getInventoryBranchOptions(selectedProductName = "") {
      const products = Array.isArray(state?.inventoryProducts) ? state.inventoryProducts : [];
      const map = new Map();
      const addBranch = (raw) => {
        const clean = String(raw || "").trim();
        if (!clean) return;
        const key = clean.toLowerCase();
        if (!map.has(key)) map.set(key, clean);
      };

      const targetProd = selectedProductName
        ? products.find(p => String(p?.name || "").trim().toLowerCase() === String(selectedProductName).trim().toLowerCase())
        : null;

      const collectFromProd = (p) => {
    if (!p || p.deletedAt) return;
    if (Array.isArray(p.branches)) p.branches.forEach(addBranch);
    [p.branchConfig, p.branchStock, p.branchQty, p.branchPrices, p.branchThresholds].forEach((obj) => {
      if (obj && typeof obj === "object") {
        Object.keys(obj).forEach(addBranch);
      }
    });
  };

  if (targetProd) {
    collectFromProd(targetProd);
    const list = Array.from(map.values());
    if (!targetProd.multiBranch) {
      return list.length === 1 ? list : ["Агуулах"];
    }
    return list.length ? list : ["Агуулах"];
  }

 products.forEach(collectFromProd);
      if (map.size === 0 && typeof getInvAllowedBranches === "function") {
        (getInvAllowedBranches() || []).forEach(addBranch);
      }

      const result = Array.from(map.values());
      return result.length ? result : ["Агуулах"];
    }
    function populateSelects() {
     const saleProductInput = document.getElementById("saleProduct");
      const saleProductSelect = document.getElementById("saleProductSelect");
      const fltSaleSearchEl = document.getElementById("fltSaleSearch");
      const activeProdName = (
        (saleProductSelect && saleProductSelect.style.display !== "none" ? saleProductSelect.value : "") ||
        saleProductInput?.value ||
        fltSaleSearchEl?.value ||
        ""
      ).trim();

      const productBranches = typeof getInventoryBranchOptions === "function"
        ? getInventoryBranchOptions(activeProdName)
        : ["Агуулах"];
      const branches = Array.isArray(productBranches) && productBranches.length
        ? productBranches
        : ["Агуулах"];

      const fltBranch = document.getElementById("fltBranch");
      const prevFltBranch = fltBranch.value;

      fltBranch.innerHTML = '<option value="Бүх салбар">Бүх салбар</option>' +
        branches.map(b => `<option value="${escapeHtmlAttr(b)}">${escapeHtmlAttr(b)}</option>`).join("");
      if (prevFltBranch && [...fltBranch.options].some(o => o.value === prevFltBranch)) {
        fltBranch.value = prevFltBranch;
      } else {
        fltBranch.value = branches.length === 1 ? branches[0] : "Бүх салбар";
      }

      const saleBranchInp = document.getElementById("saleBranch");
      const branchOptions = getInventoryBranchOptions();
      if (isBranchRestrictedUser()) {
        fltBranch.innerHTML = `<option value="${escapeHtmlAttr(currentAssignedBranch)}">${escapeHtmlAttr(currentAssignedBranch)}</option>`;
        fltBranch.value = currentAssignedBranch;
        fltBranch.disabled = true;
        if (saleBranchInp) {
          const allowed = branchOptions.includes(currentAssignedBranch)
            ? branchOptions
            : [currentAssignedBranch, ...branchOptions].filter(Boolean);
          saleBranchInp.innerHTML = allowed
            .map(b => `<option value="${escapeHtmlAttr(b)}">${escapeHtmlAttr(b)}</option>`)
            .join("");
          saleBranchInp.value = currentAssignedBranch;
          saleBranchInp.disabled = true;
        }
      } else {
        fltBranch.disabled = false;
        if (saleBranchInp) {
          const prevVal = saleBranchInp.value;
          saleBranchInp.innerHTML =
            `<option value="">Салбар сонгох...</option>` +
            branchOptions.map(b => `<option value="${escapeHtmlAttr(b)}">${escapeHtmlAttr(b)}</option>`).join("");
          if (prevVal && branchOptions.includes(prevVal)) {
            saleBranchInp.value = prevVal;
          }
          saleBranchInp.disabled = false;
        }
      }

      const branchSuggestEl = document.getElementById("branchSuggest");
      if (branchSuggestEl) {
        branchSuggestEl.innerHTML = branches
          .map(b => `<option value="${escapeHtmlAttr(b)}"></option>`)
          .join("");
      }

      const empNames = [...new Set([
        ...state.employees.map(e => e.name).filter(Boolean),
        ...getActiveSalesTx().map(s => getEmployeeLabel(s.empId)).filter(n => n && n !== "-")
      ])];

      const fltEmp = document.getElementById("fltEmp");
      const prevFltEmp = fltEmp.value;
      fltEmp.innerHTML = '<option value="Бүх ажилтан">Бүх ажилтан</option>' +
        empNames.map(name => `<option value="${escapeHtmlAttr(name)}">${escapeHtmlAttr(name)}</option>`).join("");
      if (prevFltEmp && [...fltEmp.options].some(o => o.value === prevFltEmp)) {
        fltEmp.value = prevFltEmp;
      } else {
        fltEmp.value = "Бүх ажилтан";
      }

      const empSuggestEl = document.getElementById("empSuggest");
      if (empSuggestEl) {
        empSuggestEl.innerHTML = empNames
          .map(n => `<option value="${escapeHtmlAttr(n)}"></option>`)
          .join("");
      }

      const scopeList = [
        "Бүх ажилтан",
        ...branches.map(b => `Салбар: ${b}`),
        ...empNames
      ];
      const scopeDl = document.getElementById("targetScopeSuggest");
      if (scopeDl) {
        scopeDl.innerHTML = scopeList.map(x => `<option value="${escapeHtmlAttr(x)}"></option>`).join("");
      }

      const activeSalesForSuggest = getActiveSalesTx();
      const custs = [...new Set(activeSalesForSuggest.map(s => s.customer).filter(Boolean))];
      const visibleInventoryProducts = (state.inventoryProducts || []).filter(
        (p) => p && !p.deletedAt && p.archived !== true
      );
      const prods = [...new Set(visibleInventoryProducts.map((p) => p.name))].filter(Boolean);
      const setSuggestOptions = (id, items) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.innerHTML = items.map(x => `<option value="${escapeHtmlAttr(x)}"></option>`).join("");
      };

      setSuggestOptions("customerSuggest", custs);
      setSuggestOptions("productSuggest", prods);

      if (saleProductSelect && saleProductInput) {
        const prevProdVal = (saleProductSelect.value || saleProductInput.value || "").trim();
        if (prods.length <= 10) {
          saleProductSelect.innerHTML =
            '<option value="">Бараа сонгох...</option>' +
            prods.map(p => `<option value="${escapeHtmlAttr(p)}">${escapeHtmlAttr(p)}</option>`).join("");
          saleProductSelect.value = prods.includes(prevProdVal) ? prevProdVal : "";
          saleProductSelect.style.display = "";
          saleProductInput.style.display = "none";
          saleProductInput.value = saleProductSelect.value;
        } else {
          saleProductSelect.style.display = "none";
          saleProductInput.style.display = "";
          saleProductInput.value = prevProdVal;
        }
      }
      bindSaleAutoAmountListeners();
      refreshNextDocPlaceholder();
      populateMergeOptions();
    }
          
function getInventoryUnitPrice(prod) {
      if (!prod) return 0;
      const raw = prod.price ?? prod.unitPrice ?? prod.sellPrice ?? prod.salePrice ?? 0;
      const num = Number(raw);
      return Number.isFinite(num) && num > 0 ? num : 0;
    }

    function syncSaleAmountFromInventory(forceRecalc = false) {
      const qtyEl = document.getElementById("saleQty");
      const amtEl = document.getElementById("saleAmount");
      if (!qtyEl || !amtEl) return;

      const isAuto = forceRecalc || amtEl.dataset.autoAmount !== "0";
      if (!isAuto) return;

      const useSelect = Boolean(
        document.getElementById("saleProductSelect") &&
        document.getElementById("saleProductSelect").style.display !== "none"
      );
      const prodName = (
        useSelect
          ? document.getElementById("saleProductSelect")?.value
          : document.getElementById("saleProduct")?.value || ""
      ).trim().toLowerCase();

      if (!prodName) return;

      const activeProducts = (state.inventoryProducts || []).filter(
        p => p && !p.deletedAt && p.archived !== true
      );
      const matchedProd = activeProducts.find(
        p => String(p.name || "").trim().toLowerCase() === prodName
      );
      const unitPrice = getInventoryUnitPrice(matchedProd);
      if (unitPrice <= 0) return;

      const qty = Math.max(0, Number(qtyEl.value) || 0);
      amtEl.value = String(Math.round(qty * unitPrice));
      amtEl.dataset.autoAmount = "1";

      if (typeof updateSaleVatPreview === "function") {
        updateSaleVatPreview();
      }
    }

    function bindSaleAutoAmountListeners() {
      const qtyEl = document.getElementById("saleQty");
      const amtEl = document.getElementById("saleAmount");
      const selEl = document.getElementById("saleProductSelect");
      const inpEl = document.getElementById("saleProduct");

      if (qtyEl && qtyEl.dataset.autoBound !== "1") {
        qtyEl.dataset.autoBound = "1";
        qtyEl.addEventListener("input", () => syncSaleAmountFromInventory(false));
        qtyEl.addEventListener("change", () => syncSaleAmountFromInventory(false));
      }
      if (selEl && selEl.dataset.autoBound !== "1") {
        selEl.dataset.autoBound = "1";
        selEl.addEventListener("change", () => syncSaleAmountFromInventory(true));
      }
      if (inpEl && inpEl.dataset.autoBound !== "1") {
        inpEl.dataset.autoBound = "1";
        inpEl.addEventListener("input", () => syncSaleAmountFromInventory(true));
        inpEl.addEventListener("change", () => syncSaleAmountFromInventory(true));
      }
      if (amtEl && amtEl.dataset.autoBound !== "1") {
        amtEl.dataset.autoBound = "1";
        amtEl.addEventListener("input", () => {
          amtEl.dataset.autoAmount = amtEl.value.trim() === "" ? "1" : "0";
        });
      }
    }
    function getFilteredSales(forceOnlyReconciled = false) {
      const m = document.getElementById("fltMonth").value;
      const br = document.getElementById("fltBranch").value;
      const emp = document.getElementById("fltEmp").value;
      const pt = document.getElementById("fltPayType").value;
      const q = ((document.getElementById("fltSaleSearch") && document.getElementById("fltSaleSearch").value) || "").trim().toLowerCase();

      return getActiveSalesTx().filter(tx => {
        if (m && tx.date && !tx.date.startsWith(m)) return false;
        if (isBranchRestrictedUser()) {
          if ((tx.branch || "").trim() !== currentAssignedBranch) return false;
        } else if (br && br !== "Бүх салбар" && tx.branch !== br) {
          return false;
        }
        const txEmpName = getEmployeeLabel(tx.empId);
        if (emp && emp !== "Бүх ажилтан" && txEmpName !== emp) return false;
        if (pt && pt !== "Бүгд" && tx.payType !== pt) return false;
        if (forceOnlyReconciled && !tx.reconciled) return false;
        if (q) {
          const hay = `${tx.doc || ""} ${tx.customer || ""} ${tx.product || ""} ${tx.branch || ""} ${txEmpName} ${tx.amount || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function addSale() {
      const date = document.getElementById("saleDate").value || new Date().toISOString().slice(0, 10);
      const rawBranch = isBranchRestrictedUser()
        ? currentAssignedBranch
        : document.getElementById("saleBranch").value.trim();
      const branch = ensureBranchRecord(rawBranch) || "Үндсэн салбар";
      if (!rawBranch) ensureBranchRecord(branch);
      const ym = String(date || "").slice(0, 7);
  if (
    window.AccountingEngine?.assertPeriodOpen &&
    !AccountingEngine.assertPeriodOpen(ym, "борлуулалт бүртгэх")
  ) {
    return;
  }

      const doc = document.getElementById("saleDoc").value.trim() || computeNextInvoiceNumber();
      const customer = document.getElementById("saleCustomer").value.trim() || "Харилцагч";
      const saleProductInput = document.getElementById("saleProduct");
      const saleProductSelect = document.getElementById("saleProductSelect");
      const useSelect = Boolean(
        saleProductSelect &&
        saleProductSelect.style.display !== "none" &&
        saleProductSelect.value
      );
      const rawProduct = (
        useSelect
          ? saleProductSelect.value
          : (saleProductInput?.value || saleProductSelect?.value || "")
      ).trim();

      const allProducts = Array.isArray(state?.inventoryProducts) ? state.inventoryProducts : [];
      const activeProducts = allProducts.filter(
        p => p && !p.deletedAt && p.archived !== true
      );
      const rawNorm = String(rawProduct || "").trim().toLowerCase();
      const matchedProd =
        activeProducts.find(p => String(p.name || "").trim().toLowerCase() === rawNorm) ||
        activeProducts.find(p => String(p.sku || "").trim().toLowerCase() === rawNorm) ||
        activeProducts.find(p => String(p.id || "") === String(rawProduct || "").trim()) ||
        (activeProducts.length === 1 && !rawNorm ? activeProducts[0] : null);
      if (!matchedProd) {
        showToast("Бараа материал дээр бүртгэлтэй идэвхтэй бараанаас сонгоно уу.");
        return;
      }
      const product = matchedProd.name;

      const rawEmp = document.getElementById("saleEmp").value.trim();
      const empRec = rawEmp ? ensureEmployeeRecord(rawEmp, branch) : null;
      const empId = empRec ? empRec.id : "";

      const saleQty = Math.max(0, Number(document.getElementById("saleQty")?.value) || 1);
      const amount = Number(document.getElementById("saleAmount").value) || 0;
      const hasVat = Boolean(document.getElementById("saleHasVat")?.checked);
      const vatInfo = calcVatBreakdown(amount, hasVat);
      const payType = document.getElementById("salePayType").value;
      const newCust = Number(document.getElementById("saleNewCust").value) || 0;
      const autoCash = document.getElementById("saleAutoCash").checked;

      if (amount <= 0) {
        showToast("Борлуулалтын дүнг зөв оруулна уу.");
        return;
      }

      const paid = payType === "Зээл" ? 0 : amount;
      const paymentLogs = [];

      const tx = {
        id: "s_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        date,
        branch,
        doc,
        customer,
        product,
        productId: matchedProd.id,
        empId,
        empName: empRec ? empRec.name : "",
        amount,
        hasVat: vatInfo.hasVat,
        netAmount: vatInfo.net,
        vatAmount: vatInfo.vat,
        paid,
        paymentLogs,
        payType,
        newCust,
        reconciled: false,
        reconReason: payType === "Зээл" ? "Зээлийн гүйлгээ" : "Тулгаагүй",
        matchedFee: 0,
        isDemo: false
      };

      tx.qty = saleQty;
      state.salesTx.unshift(tx);
      recordSaleInventoryMovement(tx);

      if (autoCash && payType !== "Зээл") {
        const cTx = {
          id: "c_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          date,
          type: "Орлого",
          account: payType === "Бэлэн" ? "Бэлэн" : "Банк",
          amount,
          desc: `[${branch}] ${doc} • ${customer} (${product})`,
          sourceSaleId: tx.id,
          isDemo: false
        };
        state.cashTx.unshift(cTx);
        syncCashToDb(cTx);
      }

      document.getElementById("saleDoc").value = "";
      document.getElementById("saleCustomer").value = "";
      document.getElementById("saleProduct").value = "";
      document.getElementById("saleAmount").value = "";
      document.getElementById("saleNewCust").value = "0";
      updateSaleVatPreview();

      populateSelects();
      saveState();
      renderAll();
      showToast(`${doc} борлуулалт бүртгэгдлээ.`);
    }

    function openEditSaleModal(saleId) {
      const s = state.salesTx.find(x => x.id === saleId);
      if (!s) return;
      if (!isOrgAdmin() && currentAssignedBranch && (s.branch || "").trim() !== currentAssignedBranch) {
        showToast("Зөвхөн өөрийн салбарын гүйлгээг засна.");
        return;
      }
      populateSelects();
      document.getElementById("editSaleId").value = s.id;
      document.getElementById("editSaleDate").value = s.date;
      document.getElementById("editSaleBranch").value = s.branch || "";
      document.getElementById("editSaleDoc").value = s.doc;
      document.getElementById("editSaleCustomer").value = s.customer;
      document.getElementById("editSaleProduct").value = s.product || "";
      document.getElementById("editSaleEmp").value = getEmployeeLabel(s.empId) === "-" ? "" : getEmployeeLabel(s.empId);
      document.getElementById("editSaleAmount").value = s.amount;
      document.getElementById("editSaleQty").value = Number(s.qty) > 0 ? s.qty : 1;
      document.getElementById("editSalePayType").value = s.payType;
      document.getElementById("editSaleNewCust").value = s.newCust || 0;
      const editVatChk = document.getElementById("editSaleHasVat");
      if (editVatChk) editVatChk.checked = Boolean(s.hasVat);
      updateEditSaleVatPreview();
      const matchedCount = (state.statementLines || []).filter(st => st.matchedSaleId === s.id).length;
      window.__editSaleOriginalSnapshot = {
        date: s.date || "",
        branch: s.branch || "",
        doc: s.doc || "",
        customer: s.customer || "",
        product: s.product || "",
        emp: getEmployeeLabel(s.empId) === "-" ? "" : getEmployeeLabel(s.empId),
        amount: Number(s.amount) || 0,
        qty: Number(s.qty) > 0 ? Number(s.qty) : 1,
        payType: s.payType || "Банк",
        newCust: Number(s.newCust) || 0,
        hasVat: Boolean(s.hasVat),
        reconciled: Boolean(s.reconciled),
        matchedCount
      };
      bindEditSaleDiffListeners();
      updateEditSaleDiffPreview();
      document.getElementById("editSaleModal").style.display = "flex";
    }

    function bindEditSaleDiffListeners() {
      const ids = [
        "editSaleDate", "editSaleBranch", "editSaleDoc", "editSaleCustomer",
        "editSaleProduct", "editSaleEmp", "editSaleQty", "editSaleAmount",
        "editSalePayType", "editSaleNewCust", "editSaleHasVat"
      ];
      ids.forEach(id => {
        const el = document.getElementById(id);
        if (!el || el.dataset.diffBound === "1") return;
        el.dataset.diffBound = "1";
        el.addEventListener("input", updateEditSaleDiffPreview);
        el.addEventListener("change", updateEditSaleDiffPreview);
      });
    }

    function updateEditSaleDiffPreview() {
      const snap = window.__editSaleOriginalSnapshot;
      const box = document.getElementById("editSaleDiffPreview");
      if (!box) return;
      const fieldMeta = [
        { id: "editSaleDate", key: "date", label: "Огноо", type: "str" },
        { id: "editSaleBranch", key: "branch", label: "Салбар", type: "str" },
        { id: "editSaleDoc", key: "doc", label: "Баримт №", type: "str" },
        { id: "editSaleCustomer", key: "customer", label: "Харилцагч", type: "str" },
        { id: "editSaleProduct", key: "product", label: "Бүтээгдэхүүн", type: "str" },
        { id: "editSaleEmp", key: "emp", label: "Ажилтан", type: "str" },
        { id: "editSaleQty", key: "qty", label: "Тоо хэмжээ", type: "num" },
        { id: "editSaleAmount", key: "amount", label: "Дүн (₮)", type: "money" },
        { id: "editSalePayType", key: "payType", label: "Төлбөр", type: "str" },
        { id: "editSaleNewCust", key: "newCust", label: "Шинэ хэрэглэгч", type: "num" },
        { id: "editSaleHasVat", key: "hasVat", label: "НӨАТ", type: "bool" }
      ];
      if (!snap) {
        fieldMeta.forEach(f => {
          const el = document.getElementById(f.id);
          if (el) el.classList.remove("edit-diff-changed");
        });
        box.style.display = "none";
        box.innerHTML = "";
        return;
      }
      const esc = (v) => String(v ?? "").replace(/[&<>"']/g, ch => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
      }[ch]));
      const fmtVal = (val, type) => {
        if (type === "bool") return val ? "НӨАТ-тэй" : "НӨАТ-гүй";
        if (type === "money") return (Number(val) || 0).toLocaleString("en-US") + " ₮";
        if (type === "num") return String(Number(val) || 0);
        return String(val || "—");
      };
      const changes = [];
      const changedKeys = new Set();
      fieldMeta.forEach(f => {
        const el = document.getElementById(f.id);
        if (!el) return;
        const cur = f.type === "bool"
          ? Boolean(el.checked)
          : (f.type === "num" || f.type === "money" ? (Number(el.value) || 0) : el.value.trim());
        const old = snap[f.key];
        const isDiff = f.type === "str"
          ? String(cur).trim() !== String(old || "").trim()
          : cur !== old;
        el.classList.toggle("edit-diff-changed", isDiff);
        if (isDiff) {
          changedKeys.add(f.key);
          changes.push(`<b>${esc(f.label)}:</b> ${esc(fmtVal(old, f.type))} → ${esc(fmtVal(cur, f.type))}`);
        }
      });
      if (changes.length === 0) {
        box.style.display = "none";
        box.innerHTML = "";
        return;
      }
      const warnings = [];
      if (changedKeys.has("qty") || changedKeys.has("product") || changedKeys.has("branch")) {
        warnings.push("Агуулахын хөдөлгөөн шинэчлэгдэнэ");
      }
      if ((snap.reconciled || snap.matchedCount > 0) &&
          (changedKeys.has("amount") || changedKeys.has("payType") || changedKeys.has("date"))) {
        warnings.push("Холбогдсон дансны хуулгын тулгалт сална");
      }
      const warnHtml = warnings.length
        ? `<div style="margin-top:4px; color:#b45309;"><b>Анхааруулга:</b> ${warnings.map(esc).join(" • ")}</div>`
        : "";
      box.innerHTML = `<div><b>Өөрчлөлт (${changes.length}):</b> ${changes.join(" • ")}</div>${warnHtml}`;
      box.style.display = "block";
    }

    function closeEditSaleModal() {
      document.getElementById("editSaleModal").style.display = "none";
      window.__editSaleOriginalSnapshot = null;
      updateEditSaleDiffPreview();
    }

    function saveEditedSale() {
      const id = document.getElementById("editSaleId").value;
      const s = state.salesTx.find(x => x.id === id);
      if (!s) return;
      if (!isOrgAdmin() && currentAssignedBranch && (s.branch || "").trim() !== currentAssignedBranch) {
        showToast("Зөвхөн өөрийн салбарын гүйлгээг хадгална.");
        return;
      }

      const newDate = document.getElementById("editSaleDate").value || s.date;
      const rawBranch = document.getElementById("editSaleBranch").value.trim();
      const newBranch = ensureBranchRecord(rawBranch) || s.branch || "Үндсэн салбар";
      const newDoc = document.getElementById("editSaleDoc").value.trim() || s.doc;
      const newCustomer = document.getElementById("editSaleCustomer").value.trim() || s.customer;
      const newProduct = document.getElementById("editSaleProduct").value.trim() || "Үндсэн бүтээгдэхүүн";

      const rawEmp = document.getElementById("editSaleEmp").value.trim();
      const empRec = rawEmp ? ensureEmployeeRecord(rawEmp, newBranch) : null;
      const newEmpId = empRec ? empRec.id : "";

      const newAmount = Number(document.getElementById("editSaleAmount").value) || 0;
      const newQty = Number(document.getElementById("editSaleQty").value);
      const newHasVat = Boolean(document.getElementById("editSaleHasVat")?.checked);
      const newVatInfo = calcVatBreakdown(newAmount, newHasVat);
      const newPayType = document.getElementById("editSalePayType").value;
      const newCust = Number(document.getElementById("editSaleNewCust").value) || 0;

      if (!Number.isFinite(newQty) || newQty <= 0) {
        showToast("Борлуулсан тоо хэмжээ 0-ээс их байх ёстой.");
        return;
      }
      if (newAmount <= 0) {
        showToast("Борлуулалтын дүнг зөв оруулна уу.");
        return;
      }

      const prevPayType = s.payType;
      s.date = newDate;
      s.branch = newBranch;
      s.doc = newDoc;
      s.customer = newCustomer;
      s.product = newProduct;
      s.empId = newEmpId;
      s.empName = empRec ? empRec.name : "";
      s.amount = newAmount;
      s.qty = newQty;
      // Update the linked stock movement in place, not by appending another sale deduction.
      reconcileSaleInventoryMovement(s);
      s.hasVat = newVatInfo.hasVat;
      s.netAmount = newVatInfo.net;
      s.vatAmount = newVatInfo.vat;
      s.payType = newPayType;
      s.newCust = newCust;

      if (prevPayType !== "Зээл" && newPayType === "Зээл") {
        s.paid = 0;
        s.paymentLogs = [];
        const linkedCash = state.cashTx.filter(c => c.sourceSaleId === s.id);
linkedCash.forEach(c => {
  if (c.dbId) deleteCashFromDb(c.dbId);
});
state.cashTx = state.cashTx.filter(c => c.sourceSaleId !== s.id);
      } else if (prevPayType === "Зээл" && newPayType !== "Зээл") {
        s.paid = newAmount;
        s.paymentLogs = [];
        const cTx = {
          id: "c_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          date: newDate,
          type: "Орлого",
          account: newPayType === "Бэлэн" ? "Бэлэн" : "Банк",
          amount: newAmount,
          desc: `[${newBranch}] ${newDoc} • ${newCustomer} (${newProduct})`,
          sourceSaleId: s.id,
          isDemo: Boolean(s.isDemo)
        };
        state.cashTx.unshift(cTx);
        syncCashToDb(cTx);
      } else if (newPayType !== "Зээл") {
        s.paid = newAmount;
        const initCash = state.cashTx.find(c => c.sourceSaleId === s.id && !c.desc.includes("Авлагын төлөлт"));
        if (initCash) {
          initCash.date = newDate;
          initCash.amount = newAmount;
          initCash.account = newPayType === "Бэлэн" ? "Бэлэн" : "Банк";
          initCash.desc = `[${newBranch}] ${newDoc} • ${newCustomer} (${newProduct})`;
          syncCashToDb(initCash);
        }
      } else {
        s.paid = Math.min(Number(s.paid) || 0, newAmount);
      }

      // Bank totals may change when the amount/payment method is edited.
      detachSaleStatementMatches(s.id);

      closeEditSaleModal();
      populateSelects();
      saveState();
      renderAll();
      showToast("Борлуулалтын гүйлгээ шинэчлэгдлээ.");
    }

    function payReceivable(saleId, inputId, accSelectId) {
      const tx = state.salesTx.find(s => s.id === saleId);
      if (!tx) return;
      const rem = Math.max(0, (tx.amount || 0) - (tx.paid || 0));
      const val = Number(document.getElementById(inputId).value) || rem;
      const account = (document.getElementById(accSelectId) && document.getElementById(accSelectId).value) || "Банк";
      if (val <= 0) return;

      const payAmt = Math.min(rem, val);
      const today = new Date().toISOString().slice(0, 10);
      const logId = "pl_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5);
      const cashId = "c_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);

      tx.paid = (tx.paid || 0) + payAmt;
      tx.paymentLogs = Array.isArray(tx.paymentLogs) ? tx.paymentLogs : [];
      tx.paymentLogs.push({ id: logId, cashId, date: today, amount: payAmt, account, note: "Хэсэгчилсэн төлөлт" });

      if (tx.reconciled) {
        tx.reconciled = false;
        tx.reconReason = "Шинэ төлөлт орсон — дахин тулгах";
      }

      const cTx = {
        id: cashId,
        date: today,
        type: "Орлого",
        account,
        amount: payAmt,
        desc: `[${tx.branch}] Авлагын төлөлт (${account}) • ${tx.doc} (${tx.customer})`,
        sourceSaleId: tx.id,
        isDemo: Boolean(tx.isDemo)
      };
      state.cashTx.unshift(cTx);
      syncCashToDb(cTx);

      saveState();
      renderAll();
      showToast(`${fmtMoney(payAmt)} (${account}) төлөлт бүртгэгдлээ.`);
    }

    function removePaymentLogItem(saleId, logIdx) {
      if (state.guardMode) {
        showToast("Хяналтын горим идэвхтэй үед төлөлт буцаах боломжгүй.");
        return;
      }
      const tx = state.salesTx.find(s => s.id === saleId);
      if (!tx || !Array.isArray(tx.paymentLogs)) return;
      const targetLog = tx.paymentLogs[logIdx];
      if (!targetLog) return;

      tx.paymentLogs.splice(logIdx, 1);
      const revAmt = Number(targetLog.amount) || 0;
      tx.paid = Math.max(0, (Number(tx.paid) || 0) - revAmt);

      if (targetLog.cashId) {
    const actor =
      (typeof currentSessionUser !== "undefined" && currentSessionUser?.email) ||
      (typeof currentBranchPinSession !== "undefined" && currentBranchPinSession?.branchName) ||
      state.currentUserEmail ||
      "system";
    const nowIso = new Date().toISOString();
    const reason = `Төлбөр буцаасан (${tx.doc || saleId})`;
    state.cashTx = (state.cashTx || []).map(c =>
      c.id === targetLog.cashId
        ? {
            ...c,
            is_deleted: true,
            deleted_at: nowIso,
            deleted_by: actor,
            delete_reason: reason
          }
        : c
    );
    const updatedCash = state.cashTx.find(c => c.id === targetLog.cashId);
    if (updatedCash) {
      if (updatedCash.dbId && typeof markCashDeletedInDb === "function") {
        markCashDeletedInDb(updatedCash);
      } else if (typeof syncCashToDb === "function") {
        syncCashToDb(updatedCash);
      }
    }
  }

      if (tx.reconciled) {
        tx.reconciled = false;
        tx.reconReason = "Төлөлт буцаагдсан — дахин тулгах";
      }

      saveState();
      renderAll();
      showToast(`${fmtMoney(revAmt)} төлөлт буцаагдлаа.`);
    }

    function deleteSale(id) {
      const sale = (state.salesTx || []).find(s => s.id === id);
      if (!sale) return;
      openSoftDeleteModal(
        `Борлуулалт архивлах (${sale.doc || ""})`,
        `${sale.doc || ""} баримт болон холбогдох касс/банк, барааны хөдөлгөөнийг soft-delete (архив) болгоно.`,
        (reason) => softDeleteSaleBatch(id, reason)
      );
    }

    function parseStatementText(raw) {
      const lines = (raw || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const parsed = [];
      lines.forEach((line, idx) => {
        const parts = line.split(/[|,;]/).map(p => p.trim());
        const date = /^\d{4}-\d{2}-\d{2}$/.test(parts[0]) ? parts[0] : new Date().toISOString().slice(0, 10);
        const amount = Number((parts[1] || "0").replace(/[^\d.-]/g, "")) || 0;
        const fee = Number((parts[2] || "0").replace(/[^\d.-]/g, "")) || 0;
        const desc = parts.slice(3).join(" ") || parts[2] || `Хуулгын мөр #${idx + 1}`;
        if (amount > 0) {
          parsed.push({
            id: "st_" + idx + "_" + amount + "_" + date,
            date,
            amount,
            fee,
            desc,
            status: "UNMATCHED",
            matchedDoc: "",
            matchedSaleId: "",
            computedDiffFee: 0,
            imported: false,
            feeRecorded: false,
            isDemo: false
          });
        }
      });
      return parsed;
    }

    function handleStmtFile(ev) {
      const file = ev.target.files[0];
      if (!file) return;

      const applyLines = (text) => {
        const area = document.getElementById("stmtBulkInput");
        if (area) area.value = text;
        if (typeof runAutoMatchStatement === "function") runAutoMatchStatement();
      };

      if (/\.xlsx?$/i.test(file.name) && typeof XLSX !== "undefined") {
        const reader = new FileReader();
        reader.onload = (e) => {
          const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
          const lines = [];
          let feeTotal = 0;
          let feeCount = 0;
          const feeItems = [];
          let qpayFeeTotal = 0;
          const qpayFeeItems = [];

          for (const row of rows) {
            const dateMatch = String(row[0] || "").trim().match(/^(\d{4}-\d{2}-\d{2})/);
            if (!dateMatch) continue;
            const date = dateMatch[1];
            const credit = Number(String(row[3] || "0").replace(/[^\d.-]/g, "")) || 0;
            const debit = Number(String(row[4] || "0").replace(/[^\d.-]/g, "")) || 0;
            const desc = String(row[6] || "").trim();

            const isFee = /хураамж|fee/i.test(desc);
            if (isFee) {
              const feeAmt = Math.abs(debit || credit || 0);
              feeTotal += feeAmt;
              feeCount += 1;
              feeItems.push({ date, amount: feeAmt, desc });
              continue;
            }

            const isQpayFee = /qpay.*\btrx\b|\btrx\s*:/i.test(desc);
            if (isQpayFee) {
              const qpayAmt = Math.abs(debit || credit || 0);
              qpayFeeTotal += qpayAmt;
              qpayFeeItems.push({ date, amount: qpayAmt, desc });
              continue;
            }

            const amount = credit > 0 ? credit : Math.abs(debit);
            if (!amount) continue;
            lines.push(`${date} | ${amount} | 0 | ${desc}`);
          }

          window.__lastStmtFeeSummary = {
            fileName: file.name,
            feeTotal,
            feeCount,
            smallFeeTotal: feeItems.filter(x => x.amount <= 500).reduce((s, x) => s + x.amount, 0),
            largeFeeItems: feeItems.filter(x => x.amount > 500),
            feeItems,
            qpayFeeTotal,
            qpayFeeItems
          };
          applyLines(lines.join("\n"));
        };
        reader.readAsArrayBuffer(file);
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => applyLines(String(e.target.result || ""));
      reader.readAsText(file);
    }

    function clearStatementLines() {
      if (state.guardMode) {
        showToast("Хяналтын горим идэвхтэй үед хуулга цэвэрлэх боломжгүй.");
        return;
      }
      state.statementLines = [];
      document.getElementById("stmtBulkInput").value = "";
      getActiveSalesTx().forEach(s => {
        s.reconciled = false;
        s.matchedFee = 0;
        s.reconReason = s.payType === "Зээл" ? "Зээлийн гүйлгээ" : "Тулгаагүй";
      });
          const fileInput = document.getElementById("stmtFileInput")
    || document.querySelector('input[type="file"][onchange*="handleStmtFile"]');
  if (fileInput) fileInput.value = "";
  window.lastBankPreview = null;
  window.__lastStmtFeeSummary = null;
  window.__bhQuickSalesCache = null;
  const bankNoteEl = document.getElementById("aiBankReconNote");
  if (bankNoteEl) bankNoteEl.value = "Хуулга оруулаагүй байна.";
  const mirror = document.getElementById("aiCloseNotePreviewMirror");
  if (mirror) mirror.remove();
          const closeDraftEl = document.getElementById("aiCloseNoteDraft");
  if (closeDraftEl) {
    closeDraftEl.value = "";
    delete closeDraftEl.dataset.autoNoteDraft;
  }
      saveState();
      renderAll();
      showToast("Хуулгын мөрүүд цэвэрлэгдлээ.");
    }

    function getReconcilableExpectedAmount(s) {
      if (s.payType === "Зээл") return Number(s.paid) || 0;
      return Number(s.amount) || 0;
    }

    function runAutoMatchStatement() {
      const raw = document.getElementById("stmtBulkInput").value;
      const tol = Number(document.getElementById("stmtFeeTol").value) || 0;
      state.stmtFeeTol = tol;

      const parsed = parseStatementText(raw);
      if (parsed.length === 0) {
        state.statementLines = [];
        saveState();
        renderAll();
        showToast("0 хуулгын мөр шалгаж, 0 гүйлгээг автоматаар таарууллаа.");
        return;
      }

      const prevImportedMap = new Map(
        state.statementLines.filter(x => x.imported).map(x => [x.id, true])
      );
      const prevFeeRecMap = new Map(
        state.statementLines.filter(x => x.feeRecorded).map(x => [x.id, true])
      );

      state.statementLines = parsed.map(p => ({
        ...p,
        status: "UNMATCHED",
        matchedDoc: "",
        matchedSaleId: "",
        computedDiffFee: 0,
        imported: prevImportedMap.has(p.id) || false,
        feeRecorded: prevFeeRecMap.has(p.id) || false
      }));

      getActiveSalesTx().forEach(s => {
        s.reconciled = false;
        s.matchedFee = 0;
        if (s.payType !== "Зээл") s.reconReason = "Тулгаагүй";
        else s.reconReason = (Number(s.paid) || 0) > 0 ? "Хэсэгчилсэн төлөлт" : "Зээлийн гүйлгээ";
      });

      let matchedCount = 0;

      state.statementLines.forEach(st => {
        if (st.status !== "UNMATCHED") return;
        const candidate = getActiveSalesTx().find(s => {
          if (s.reconciled) return false;
          const targetAmt = getReconcilableExpectedAmount(s);
          if (targetAmt <= 0) return false;
          const diff = Math.abs(targetAmt - st.amount);
          return diff === 0 || diff <= tol;
        });

        if (candidate) {
          const targetAmt = getReconcilableExpectedAmount(candidate);
          const diff = Math.abs(targetAmt - st.amount);
          const effFee = st.fee > 0 ? st.fee : diff;
          candidate.reconciled = true;
          candidate.matchedFee = effFee;
          candidate.reconReason = diff === 0
            ? (candidate.payType === "Зээл" ? "Хэсэгчилсэн төлөлт тулгагдсан" : "Зөрүүгүй / Тулгагдсан")
            : "Шилжүүлгийн шимтгэл";
          st.status = diff === 0 ? "MATCHED" : "FEE_MATCHED";
          st.matchedDoc = `${candidate.doc} (${candidate.customer})`;
          st.matchedSaleId = candidate.id;
          st.computedDiffFee = effFee;
          matchedCount++;
        }
      });

      saveState();
      renderAll();
      showToast(`${state.statementLines.length} хуулгын мөр шалгаж, ${matchedCount} гүйлгээг автоматаар таарууллаа.`);
    }

    function manualMatchStatementLine(stId, selectId) {
      const sel = document.getElementById(selectId);
      const saleId = sel ? sel.value : "";
      const st = state.statementLines.find(x => x.id === stId);
      if (!st) return;

      if (!saleId) {
        if (st.matchedSaleId) {
          const prevSale = state.salesTx.find(s => s.id === st.matchedSaleId);
          if (prevSale) {
            prevSale.reconciled = false;
            prevSale.matchedFee = 0;
            prevSale.reconReason = "Тулгаагүй";
          }
        }
        st.status = "UNMATCHED";
        st.matchedDoc = "";
        st.matchedSaleId = "";
        st.computedDiffFee = 0;
        saveState();
        renderAll();
        showToast("Холболт салгагдлаа.");
        return;
      }

      const sale = getActiveSalesTx().find(s => s.id === saleId);
      if (!sale) return;

      if (st.matchedSaleId && st.matchedSaleId !== sale.id) {
        const prevSale = getActiveSalesTx().find(s => s.id === st.matchedSaleId);
        if (prevSale) {
          prevSale.reconciled = false;
          prevSale.matchedFee = 0;
          prevSale.reconReason = "Тулгаагүй";
        }
      }

      const expAmt = getReconcilableExpectedAmount(sale);
      const feeDiff = Math.max(0, expAmt - (Number(st.amount) || 0));
      const effFee = (Number(st.fee) || 0) > 0 ? Number(st.fee) : feeDiff;
      sale.reconciled = true;
      sale.matchedFee = effFee;
      sale.reconReason = effFee > 0 ? "Шилжүүлгийн шимтгэл" : "Гараар тулгагдсан";

      st.status = effFee > 0 ? "FEE_MATCHED" : "MATCHED";
      st.matchedSaleId = sale.id;
      st.matchedDoc = `${sale.doc} (${sale.customer})`;
      st.computedDiffFee = effFee;

      saveState();
      renderAll();
      showToast(`${sale.doc} баримттай гараар холбогдлоо.`);
    }

    function recordSingleLineFee(stId) {
      const st = state.statementLines.find(x => x.id === stId);
      const feeAmt = (Number(st.fee) || 0) > 0 ? Number(st.fee) : (Number(st.computedDiffFee) || 0);
      if (!st || feeAmt <= 0) return;
      if (st.feeRecorded) {
        showToast("Энэ мөрийн шимтгэл аль хэдийн зарлагад бүртгэгдсэн байна.");
        return;
      }
      const cTx = {
        id: "c_fee_line_" + st.id + "_" + Date.now(),
        date: st.date,
        type: "Зарлага",
        account: "Банк",
        amount: feeAmt,
        desc: `Шимтгэлийн зарлага • ${st.desc}`,
        linkedStmtId: st.id,
        isDemo: Boolean(st.isDemo)
      };
      state.cashTx.unshift(cTx);
      st.feeRecorded = true;
      syncCashToDb(cTx);
      saveState();
      renderAll();
      showToast(`${fmtMoney(feeAmt)} шимтгэл зарлагад бүртгэгдлээ.`);
    }

    function recordFeeVarianceAsExpense() {
      const feeTotal = state.salesTx
        .filter(s => s.reconciled)
        .reduce((a, s) => a + (Number(s.matchedFee) || 0), 0);

      if (feeTotal <= 0) {
        showToast("Бүртгэх шимтгэлийн зөрүү алга.");
        return;
      }

      const key = `${document.getElementById("recMonthFilter").value || "all"}_${feeTotal}`;
      if (state.feeExpenseRecordedKey === key) {
        showToast("Энэ шимтгэлийн зөрүү өмнө нь зарлагад бүртгэгдсэн байна.");
        return;
      }

      const cTx = {
        id: "c_fee_" + Date.now(),
        date: new Date().toISOString().slice(0, 10),
        type: "Зарлага",
        account: "Банк",
        amount: feeTotal,
        desc: "Банкны шилжүүлгийн шимтгэлийн зөрүү",
        linkedBulkFeeKey: key,
        isDemo: false
      };
      state.cashTx.unshift(cTx);
      state.feeExpenseRecordedKey = key;
      state.statementLines.forEach(l => {
        if (((Number(l.fee) || 0) > 0) || ((Number(l.computedDiffFee) || 0) > 0)) l.feeRecorded = true;
      });
      syncCashToDb(cTx);
      saveState();
      renderAll();
      showToast(`${fmtMoney(feeTotal)} шимтгэлийн зөрүү зарлагад бүртгэгдлээ.`);
    }

    function findOrPromoteReconSale(saleId) {
  const sales = Array.isArray(state.salesTx) ? state.salesTx : (state.salesTx = []);
  let s = sales.find(x => String(x?.id) === String(saleId) || String(x?.doc) === String(saleId));
  if (s) return s;

  if (typeof mapQuickSalesForRecon === "function") {
    const mappedQuick = mapQuickSalesForRecon(window.__bhQuickSalesCache) || [];
    const foundQuick = mappedQuick.find(q => String(q?.id) === String(saleId) || String(q?.doc) === String(saleId));
    if (foundQuick) {
      const reconMeta = state.reconciledDocs?.[String(foundQuick.doc || foundQuick.id)] || null;
      s = {
        ...foundQuick,
        reconciled: Boolean(reconMeta?.reconciled),
        reconReason: reconMeta?.reconReason || "Тулгаагүй",
        matchedFee: Number(reconMeta?.matchedFee || 0),
        isQuickPos: true
      };
      sales.push(s);
      return s;
    }
  }
  return null;
}

function toggleReconcileSale(saleId) {
  const s = findOrPromoteReconSale(saleId);
  if (!s) return;
  s.reconciled = !s.reconciled;
  s.reconReason = s.reconciled ? "Гараар тулгагдсан" : "Тулгаагүй";
  if (!s.reconciled) s.matchedFee = 0;

  state.reconciledDocs = state.reconciledDocs || {};
  const docKey = String(s.doc || s.client_tx_id || s.id || "");
  if (docKey) {
    if (s.reconciled) {
      state.reconciledDocs[docKey] = {
        id: s.id,
        doc: s.doc,
        reconciled: true,
        reconReason: s.reconReason,
        matchedFee: s.matchedFee || 0
      };
    } else {
      delete state.reconciledDocs[docKey];
    }
  }

  saveState();
  renderReconcile();
  renderDashboard();
}

function changeReconReason(saleId, reason) {
  const s = findOrPromoteReconSale(saleId);
  if (!s) return;
  s.reconReason = reason;
  if (s.reconciled) {
    state.reconciledDocs = state.reconciledDocs || {};
    const docKey = String(s.doc || s.client_tx_id || s.id || "");
    if (docKey) {
      state.reconciledDocs[docKey] = {
        ...(state.reconciledDocs[docKey] || {}),
        id: s.id,
        doc: s.doc,
        reconciled: true,
        reconReason: reason,
        matchedFee: s.matchedFee || 0
      };
    }
  }
  saveState();
  renderReconcile();
  renderDashboard();
}

    function importStmtToCash(stId) {
      const st = state.statementLines.find(x => x.id === stId);
      if (!st) return;
      if (st.imported) {
        showToast("Энэ хуулгын мөр өмнө нь бүртгэгдсэн байна (давхардал сэргийлэгдсэн).");
        return;
      }

      const cTx = {
        id: "c_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        date: st.date,
        type: "Орлого",
        account: "Банк",
        amount: st.amount,
        desc: `Хуулгын орлого: ${st.desc}`,
        linkedImportStmtId: st.id,
        isDemo: Boolean(st.isDemo)
      };
      state.cashTx.unshift(cTx);
      st.imported = true;
      syncCashToDb(cTx);

      saveState();
      renderAll();
      showToast("Хуулгын орлого Касс/Банкинд бүртгэгдлээ.");
    }
(function attachMatrixInventoryImport() {
  const MATRIX_FIXED_COLS = ["sku", "name", "unit", "reorder_level", "cost_price", "sell_price"];

  function getActiveOrgBranchesForTemplate() {
    const base = ["Агуулах"];
    const fromState = Array.isArray(window.state?.branches) ? window.state.branches : [];
    const fromInv = Array.isArray(window.state?.inventoryProducts)
      ? window.state.inventoryProducts.flatMap(p => Object.keys(p?.branches || p?.branchQty || {}))
      : [];
    const merged = [...base, ...fromState, ...fromInv]
      .map(b => String(b || "").trim())
      .filter(Boolean);
    return Array.from(new Set(merged));
  }

  function escapeCsvCell(val) {
    const str = String(val ?? "");
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function parseCsvText(text) {
    const clean = String(text || "").replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(cell);
          cell = "";
        } else if (ch === "\r" && next === "\n") {
          row.push(cell);
          rows.push(row);
          row = [];
          cell = "";
          i++;
        } else if (ch === "\n" || ch === "\r") {
          row.push(cell);
          rows.push(row);
          row = [];
          cell = "";
        } else {
          cell += ch;
        }
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }
    return rows.filter(r => r.some(c => String(c || "").trim() !== ""));
  }

  function parseMatrixInventoryCsv(csvText) {
    const rows = parseCsvText(csvText);
    if (rows.length < 2) {
      return { ok: false, error: "CSV файлд толгой болон дор хаяж 1 барааны мөр байх ёстой.", items: [], errors: [] };
    }

    const headers = rows[0].map(h => String(h || "").trim());
    const lowerHeaders = headers.map(h => h.toLowerCase());
    const nameIdx = lowerHeaders.indexOf("name");
    if (nameIdx === -1) {
      return { ok: false, error: "Толгой мөрөнд 'name' багана заавал байна.", items: [], errors: [] };
    }

    const idxOf = (key) => lowerHeaders.indexOf(key);
    const skuIdx = idxOf("sku");
    const unitIdx = idxOf("unit");
    const reorderIdx = idxOf("reorder_level");
    const costIdx = idxOf("cost_price");
    const sellIdx = idxOf("sell_price");

    const branchCols = headers
      .map((header, index) => ({ header, index }))
      .filter(({ index }) => !MATRIX_FIXED_COLS.includes(lowerHeaders[index]));

    const existingProds = Array.isArray(window.state?.inventoryProducts) ? window.state.inventoryProducts : [];
    const errors = [];
    const items = [];
    const seenSkus = new Set();

    for (let r = 1; r < rows.length; r++) {
      const cells = rows[r];
      const rowNum = r + 1;
      const name = String(cells[nameIdx] ?? "").trim();
      const sku = skuIdx >= 0 ? String(cells[skuIdx] ?? "").trim() : "";
      const unit = unitIdx >= 0 ? (String(cells[unitIdx] ?? "").trim() || "ш") : "ш";

      if (!name) {
        errors.push(`${rowNum}-р мөр: Барааны нэр (name) хоосон байна.`);
        continue;
      }

      if (sku) {
        const skuKey = sku.toLowerCase();
        if (seenSkus.has(skuKey)) {
          errors.push(`${rowNum}-р мөр: Файл дотор '${sku}' SKU давхардсан байна.`);
          continue;
        }
        seenSkus.add(skuKey);
      }

      const parseNum = (idx, fallback, label, allowZero = true) => {
        if (idx < 0) return fallback;
        const raw = String(cells[idx] ?? "").trim().replace(/\s+/g, "").replace(/,/g, "");
        if (raw === "") return fallback;
        const num = Number(raw);
        if (!Number.isFinite(num) || num < 0 || (!allowZero && num === 0)) {
          errors.push(`${rowNum}-р мөр: '${label}' буруу тоон утгатай байна (${cells[idx]}).`);
          return null;
        }
        return num;
      };

      const reorderLevel = parseNum(reorderIdx, 5, "reorder_level");
      const costPrice = parseNum(costIdx, 0, "cost_price");
      const sellPrice = parseNum(sellIdx, 0, "sell_price");
      if (reorderLevel === null || costPrice === null || sellPrice === null) continue;

      const branchQty = {};
      let rowHasBranchError = false;
      for (const col of branchCols) {
        const raw = String(cells[col.index] ?? "").trim().replace(/\s+/g, "").replace(/,/g, "");
        if (raw === "") continue;
        const qty = Number(raw);
        if (!Number.isFinite(qty) || qty < 0) {
          errors.push(`${rowNum}-р мөр: '${col.header}' салбарын үлдэгдэл сөрөг эсвэл буруу байна (${cells[col.index]}).`);
          rowHasBranchError = true;
          break;
        }
        branchQty[col.header] = qty;
      }
      if (rowHasBranchError) continue;

      if (Object.keys(branchQty).length === 0) {
        branchQty["Агуулах"] = 0;
      }

      const matchedExisting = existingProds.find(p =>
        (sku && String(p.sku || "").trim().toLowerCase() === sku.toLowerCase()) ||
        String(p.name || "").trim().toLowerCase() === name.toLowerCase()
      );

      items.push({
        rowNum,
        sku,
        name,
        unit,
        reorderLevel,
        costPrice,
        sellPrice,
        branchQty,
        matchedExistingId: matchedExisting?.id || null
      });
    }

    return { ok: errors.length === 0, items, errors, branchColumns: branchCols.map(b => b.header) };
  }

  window.downloadInventoryMatrixTemplate = function downloadInventoryMatrixTemplate() {
    const branches = getActiveOrgBranchesForTemplate();
    const header = [...MATRIX_FIXED_COLS, ...branches];
    const sampleRow = [
      "SKU-001",
      "Жишээ бараа",
      "ш",
      "5",
      "10000",
      "15000",
      ...branches.map((b, i) => (i === 0 ? "10" : "0"))
    ];
    const csv = "\uFEFF" + [header, sampleRow].map(r => r.map(escapeCsvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "inventory-matrix-template.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  window.previewInventoryMatrixCsv = function previewInventoryMatrixCsv(csvText) {
    const parsed = parseMatrixInventoryCsv(csvText);
    window.__pendingMatrixImport = parsed;
    return parsed;
  };

  window.commitInventoryMatrixImport = async function commitInventoryMatrixImport(mode = "merge") {
    const parsed = window.__pendingMatrixImport;
    if (!parsed || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      return { ok: false, error: "Импортлох хүчинтэй мөр олдсонгүй." };
    }
    if (parsed.errors.length > 0) {
      return { ok: false, error: "Алдаатай мөрүүд байгаа тул импортыг зогсоолоо.", errors: parsed.errors };
    }

    const orgId = window.state?.orgId || window.currentOrgId || null;
    if (!Array.isArray(window.state.inventoryProducts)) {
      window.state.inventoryProducts = [];
    }
    if (!Array.isArray(window.state.inventoryMovements)) {
      window.state.inventoryMovements = [];
    }

    const nowIso = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;

    for (const item of parsed.items) {
      let target = item.matchedExistingId
        ? window.state.inventoryProducts.find(p => p.id === item.matchedExistingId)
        : null;

      if (!target) {
        target = {
          id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          org_id: orgId,
          sku: item.sku,
          name: item.name,
          unit: item.unit,
          reorderLevel: item.reorderLevel,
          costPrice: item.costPrice,
          sellPrice: item.sellPrice,
          branches: { ...item.branchQty }
        };
        window.state.inventoryProducts.push(target);
        createdCount++;
      } else {
        target.sku = item.sku || target.sku;
        target.unit = item.unit || target.unit;
        target.reorderLevel = item.reorderLevel;
        target.costPrice = item.costPrice;
        target.sellPrice = item.sellPrice;
        target.branches = target.branches && typeof target.branches === "object" ? target.branches : {};
        for (const [branch, qty] of Object.entries(item.branchQty)) {
          target.branches[branch] = mode === "overwrite"
            ? qty
            : (Number(target.branches[branch] || 0) + qty);
        }
        updatedCount++;
      }

      for (const [branch, qty] of Object.entries(item.branchQty)) {
        if (qty <= 0) continue;
        window.state.inventoryMovements.push({
          id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          org_id: orgId,
          type: "initial_import",
          productId: target.id,
          productName: target.name,
          branch,
          qty,
          unitCost: item.costPrice,
          note: "Матриц CSV импорт",
          createdAt: nowIso
        });
      }
    }

    if (typeof window.populateSelects === "function") window.populateSelects();
    if (typeof window.renderInventoryMatrix === "function") window.renderInventoryMatrix();
    if (typeof window.saveState === "function") {
      await window.saveState();
    } else if (typeof window.persistState === "function") {
      await window.persistState();
    }

    window.__pendingMatrixImport = null;
    return { ok: true, createdCount, updatedCount, orgId };
  };
})();

window.handleMatrixCsvFile = async function handleMatrixCsvFile(input) {
  const file = input?.files?.[0];
  if (!file) return;
  const text = await file.text();
  const preview = window.previewInventoryMatrixCsv(text);
  if (!preview.ok) {
    alert("Импортын алдаа:\n" + preview.errors.join("\n"));
    input.value = "";
    return;
  }
  const msg = `Шинэ/давхцах мөр: ${preview.items.length}. Үргэлжлүүлж оруулах уу? (OK = Нэмэх, Cancel = Цуцлах)`;
  if (confirm(msg)) {
    const res = await window.commitInventoryMatrixImport("merge");
    alert(res.ok
      ? `Амжилттай: шинэ ${res.createdCount}, шинэчилсэн ${res.updatedCount}.`
      : (res.error || "Алдаа гарлаа."));
  }
  input.value = "";
};
window.getStatementFeeBreakdown = function getStatementFeeBreakdown() {
  const s = window.__lastStmtFeeSummary || {};
  const bankFeeTotal = Number(s.smallFeeTotal ?? s.feeTotal ?? 0) || 0;
  const qpayFeeTotal = Number(s.qpayFeeTotal ?? 0) || 0;
  return {
    fileName: s.fileName || "",
    bankFeeTotal,
    qpayFeeTotal,
    totalStmtFees: Number((bankFeeTotal + qpayFeeTotal).toFixed(2)),
    feeCount: Number(s.feeCount || 0),
    qpayCount: Array.isArray(s.qpayFeeItems) ? s.qpayFeeItems.length : 0
  };
};
window.buildStockAndCloseAssistant = function buildStockAndCloseAssistant({ branch = "Төв аймаг", closeDiff = 0 } = {}) {
  const st = window.state || {};
  const products = Array.isArray(st.inventoryProducts) ? st.inventoryProducts : [];
  const movements = Array.isArray(st.inventoryMovements) ? st.inventoryMovements : [];
  const orgId = st.orgId || window.currentOrgId || null;
      const stmtFees = typeof window.getStatementFeeBreakdown === "function"
    ? window.getStatementFeeBreakdown()
    : { bankFeeTotal: 0, qpayFeeTotal: 0, totalStmtFees: 0 };

  const stockByKey = new Map();
  const voidReturnByTx = new Map();
  const issues = [];
  const proposedAdjustments = [];

  for (const m of movements) {
    if (branch && branch !== "Бүх салбар" && (m.branch || "").trim() !== branch) continue;
    const pid = m.productId || m.productName || "unknown";
    const mBranch = (m.branch || "Тодорхойгүй").trim();
    const key = `${mBranch}::${pid}`;
    const qty = Number(m.qty) || 0;
    const type = String(m.type || "");

    const prev = stockByKey.get(key) || {
      branch: mBranch,
      productId: m.productId || null,
      productName: m.productName || pid,
      qty: 0
    };
    if (type === "VOID_RETURN") {
      const txKey = m.client_tx_id || m.refTxId || m.id;
      voidReturnByTx.set(txKey, (voidReturnByTx.get(txKey) || 0) + 1);
    }
    prev.qty += qty;
    stockByKey.set(key, prev);
  }

  for (const [txKey, cnt] of voidReturnByTx.entries()) {
    if (cnt > 1) {
      issues.push({ type: "DUP_VOID_RETURN", branch, txKey, count: cnt });
    }
  }

  for (const item of stockByKey.values()) {
    if (item.qty < 0) {
      const delta = Math.abs(item.qty);
      const prod = products.find(p => p.id === item.productId || p.name === item.productName);
      issues.push({ type: "NEGATIVE_STOCK", branch: item.branch, productName: item.productName, qty: item.qty });
      proposedAdjustments.push({
        id: `adj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        org_id: orgId,
        type: "AI_ADJUSTMENT",
        productId: item.productId || prod?.id || null,
        productName: item.productName,
        branch: item.branch,
        qty: delta,
        unitCost: Number(prod?.costPrice) || 0,
        reason: `AI_FIX_NEGATIVE_STOCK (${item.branch})`,
      });
    }
  }

  const diff = Number(closeDiff) || 0;
  const noteDraft =
    issues.length === 0 && diff === 0
      ? `${branch}: Үлдэгдэл болон хаалтын зөрүү 0, хуулгын шимтгэл ${stmtFees.totalStmtFees} ₮ (банк ${stmtFees.bankFeeTotal}, QPay ${stmtFees.qpayFeeTotal}).`
      : `${branch}: ${issues.length} гажиг, хаалтын зөрүү ${diff} ₮; санал болгосон ADJUSTMENT ${proposedAdjustments.length} мөр шалгаж баталгаажуулна. Хуулгын шимтгэл ${stmtFees.totalStmtFees} ₮ (банк ${stmtFees.bankFeeTotal}, QPay ${stmtFees.qpayFeeTotal}).`;

  return { branch, issues, proposedAdjustments, statementFees: stmtFees, noteDraft };
};

window.applyProposedAdjustments = function applyProposedAdjustments(adjustments, confirmNote = "") {
  if (!Array.isArray(adjustments) || adjustments.length === 0) {
    return { applied: 0, batchId: null };
  }
  const st = window.state || {};
  if (!Array.isArray(st.inventoryMovements)) st.inventoryMovements = [];

  const batchId = `adj_batch_${Date.now()}`;
  const nowIso = new Date().toISOString();
  const orgId = st.orgId || window.currentOrgId || null;

  for (const adj of adjustments) {
    st.inventoryMovements.push({
      id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      org_id: adj.org_id || orgId,
      type: "AI_ADJUSTMENT",
      batchId,
      productId: adj.productId,
      productName: adj.productName,
      branch: adj.branch,
      qty: Number(adj.qty) || 0,
      unitCost: Number(adj.unitCost) || 0,
      note: confirmNote || adj.reason || "AI баталгаажуулсан тохируулга",
      createdAt: nowIso,
    });
  }

  if (typeof saveState === "function") saveState();
  if (typeof renderAll === "function") renderAll();
  if (typeof showToast === "function") {
    showToast(`${adjustments.length} тохируулгын мөр нэмэгдлээ (${batchId}).`);
  }
  return { applied: adjustments.length, batchId };
};
window.buildBankReconAssistant = function buildBankReconAssistant({
  branch = "Бүх салбар",
  feeTolerance = 5000,
  dateWindowDays = 2
} = {}) {
  const st = (typeof state !== "undefined") ? state : (window.state || {});
  const lines = Array.isArray(st.statementLines) ? st.statementLines : [];
  const sales = Array.isArray(st.salesTx) ? st.salesTx : [];
  const cash = Array.isArray(st.cashTx) ? st.cashTx : [];

  const msPerDay = 86400000;
  const seenSig = new Map();
  const anomalies = [];
  const autoMatches = [];
  const ambiguous = [];

  const candidates = [
    ...sales.map(s => ({
      source: "salesTx",
      id: s.id || s.doc,
      ref: s.doc || s.id || "",
      branch: (s.branch || "").trim(),
      amount: Number(s.total ?? s.amount ?? 0) || 0,
      date: Date.parse(s.date || s.createdAt || "") || 0,
      used: Boolean(s.reconciled || s.matchedStatementId)
    })),
    ...cash.map(c => ({
      source: "cashTx",
      id: c.id,
      ref: c.ref || c.note || c.id || "",
      branch: (c.branch || "").trim(),
      amount: Number(c.amount ?? 0) || 0,
      date: Date.parse(c.date || c.createdAt || "") || 0,
      used: Boolean(c.reconciled || c.matchedStatementId)
    }))
  ];

  for (const line of lines) {
    if (line.reconciled || line.matchedTxId) continue;
    const lBranch = (line.branch || "").trim();
    if (branch && branch !== "Бүх салбар" && lBranch && lBranch !== branch) continue;

    const amt = Number(line.amount ?? line.credit ?? line.debit ?? 0) || 0;
    const lDate = Date.parse(line.date || line.postedAt || "") || 0;
    const sig = `${lDate || "nodate"}::${amt}::${String(line.desc || line.text || "").trim().slice(0, 32)}`;
    const prevCount = seenSig.get(sig) || 0;
    seenSig.set(sig, prevCount + 1);
    if (prevCount >= 1) {
      anomalies.push({
        type: "DUP_STATEMENT_LINE",
        lineId: line.id,
        amount: amt,
        desc: line.desc || line.text || ""
      });
    }

    let best = null;
    for (const cand of candidates) {
      if (cand.used) continue;
      if (branch && branch !== "Бүх салбар" && cand.branch && cand.branch !== branch) continue;
      const diffAmt = Math.abs(amt - cand.amount);
      const diffDays = (lDate && cand.date) ? Math.abs(lDate - cand.date) / msPerDay : 0;
      if (diffDays > dateWindowDays) continue;

      if (diffAmt === 0 && diffDays <= 1) {
        best = { cand, confidence: 98, mode: "EXACT", feeDiff: 0 };
        break;
      }
      if (diffAmt > 0 && diffAmt <= feeTolerance && diffDays <= dateWindowDays) {
        const score = Math.max(70, 92 - Math.round(diffDays * 5));
        if (!best || score > best.confidence) {
          best = { cand, confidence: score, mode: "FEE_MATCHED", feeDiff: amt - cand.amount };
        }
      }
    }

    const item = {
      lineId: line.id,
      amount: amt,
      desc: line.desc || line.text || "",
      match: best ? {
        source: best.cand.source,
        txId: best.cand.id,
        ref: best.cand.ref,
        confidence: best.confidence,
        mode: best.mode,
        feeDiff: best.feeDiff
      } : null
    };

    if (best && best.confidence >= 95) autoMatches.push(item);
    else ambiguous.push(item);
  }

  const feeTotal = [...autoMatches, ...ambiguous]
    .filter(x => x.match?.mode === "FEE_MATCHED")
    .reduce((sum, x) => sum + Number(x.match.feeDiff || 0), 0);

  const noteDraft =
    `Банк тулгалт (${branch}): 95%+ таарсан ${autoMatches.length}, нягтлах ${ambiguous.length}, гажиг ${anomalies.length}, шимтгэлийн зөрүү ${feeTotal} ₮.`;

  return {
    branch,
    autoMatches,
    ambiguous,
    anomalies,
    feeSummary: { count: [...autoMatches, ...ambiguous].filter(x => x.match?.mode === "FEE_MATCHED").length, totalDiff: feeTotal },
    noteDraft
  };
};

window.applyBankReconMatches = function applyBankReconMatches(matches, { recordFee = false } = {}) {
  const st = (typeof state !== "undefined") ? state : (window.state || {});
  const lines = Array.isArray(st.statementLines) ? st.statementLines : [];
  const sales = Array.isArray(st.salesTx) ? st.salesTx : [];
  const cash = Array.isArray(st.cashTx) ? st.cashTx : [];

  const batchId = `bank_batch_${Date.now()}`;
  let applied = 0;

  for (const item of (Array.isArray(matches) ? matches : [])) {
    if (!item?.match) continue;
    const line = lines.find(l => l.id === item.lineId);
    if (!line || line.reconciled) continue;

    line.reconciled = true;
    line.matchedTxId = item.match.txId;
    line.reconBatchId = batchId;

    const pool = item.match.source === "salesTx" ? sales : cash;
    const tx = pool.find(t => (t.id || t.doc) === item.match.txId);
    if (tx) {
      tx.reconciled = true;
      tx.matchedStatementId = line.id;
    }

    if (recordFee && item.match.mode === "FEE_MATCHED" && !line.feeRecorded && typeof window.recordFeeVarianceAsExpense === "function") {
      window.recordFeeVarianceAsExpense(line, item.match.feeDiff, batchId);
      line.feeRecorded = true;
    }
    applied++;
  }

  if (typeof saveState === "function") saveState();
  if (typeof renderAll === "function") renderAll();
  return { applied, batchId };
};

async function copyAiCloseNoteDraft() {
  const draftEl =
    document.getElementById("aiCloseNoteDraft") ||
    document.getElementById("aiBankReconNote") ||
    document.getElementById("closeSummaryNoteMirror");

  const mirrorText = (document.getElementById("closeSummaryNoteMirror")?.value || "").trim();
  const text = ((draftEl?.value ?? draftEl?.textContent) || "").trim() || mirrorText;

  if (!text) {
    if (typeof showToast === "function") showToast("Хуулах тайлбар хоосон байна.");
    return false;
  }

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    if (typeof showToast === "function") showToast("Хаалтын тайлбар хуулагдлаа.");
    return true;
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (ok) {
      if (typeof showToast === "function") showToast("Хаалтын тайлбар хуулагдлаа.");
      return true;
    }
    if (typeof showToast === "function") showToast("Хуулахад алдаа гарлаа, Ctrl+C дарна уу.");
    return false;
  }
}
window.copyAiCloseNoteDraft = copyAiCloseNoteDraft;

function getUnifiedCloseSnapshot() {
  const fee = window.__lastStmtFeeSummary || {};
  const bankFee = Number(fee.bankFee ?? fee.feeTotal ?? 0);
  const qpayFee = Number(fee.qpayFee ?? fee.qpayFeeTotal ?? 0);
  const totalFee = Number.isFinite(Number(fee.totalFee)) ? Number(fee.totalFee) : (bankFee + qpayFee);

  const branch = document.getElementById("fltBranch")?.value || "дорнод";
  const month = document.getElementById("fltMonth")?.value || new Date().toISOString().slice(0, 7);

  const summaryText = document.getElementById("aiBankReconSummary")?.textContent || "";
  const parsedUnmatched = Number((summaryText.match(/Тулгаагүй гүйлгээ:\s*(\d+)/) || [])[1] ?? NaN);
  const draftText = document.getElementById("aiBankReconNote")?.value || "";
  const parsedDiff = Number((draftText.match(/зөрүү\s*(-?\d[\d,\s]*)/) || [])[1]?.replace(/[\s,]/g, "") ?? NaN);

  const diff = Number.isFinite(Number(window.__lastCloseDiff))
    ? Number(window.__lastCloseDiff)
    : (Number.isFinite(parsedDiff) ? parsedDiff : 0);

  const unmatchedCount = Number.isFinite(Number(window.__lastUnmatchedCount))
    ? Number(window.__lastUnmatchedCount)
    : (Number.isFinite(parsedUnmatched) ? parsedUnmatched : 0);

  const note = `${branch}: Үлдэгдэл болон хаалтын зөрүү ${diff.toLocaleString("mn-MN")}, хуулгын шимтгэл ${totalFee.toLocaleString("mn-MN")} ₮ (банк ${bankFee.toLocaleString("mn-MN")}, QPay ${qpayFee.toLocaleString("mn-MN")}).`;

  return { branch, month, diff, bankFee, qpayFee, totalFee, unmatchedCount, note };
}

function refreshUnifiedCloseSummary() {
  const s = getUnifiedCloseSnapshot();
  const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };

  setText("closeSummaryMeta", `Салбар: ${s.branch} • Сар: ${s.month} • Төлөв: ${s.unmatchedCount === 0 && s.diff === 0 ? "Тулгагдсан" : "Хянагдаж буй"}`);
  setText("closeKpiDiff", `${s.diff.toLocaleString("mn-MN")} ₮`);
  setText("closeKpiDiffSub", s.diff === 0 ? "Үлдэгдэл ба хаалт зөрүүгүй" : (s.diff > 0 ? "Хаалтаас илүү зөрүү" : "Зөрүү илэрлээ"));
  setText("closeKpiFeeTotal", `${s.totalFee.toLocaleString("mn-MN")} ₮`);
  setText("closeKpiFeeBreakdown", `Банк ${s.bankFee.toLocaleString("mn-MN")} • QPay ${s.qpayFee.toLocaleString("mn-MN")}`);
  setText("closeKpiUnmatched", String(s.unmatchedCount));

  const mirror = document.getElementById("closeSummaryNoteMirror");
  if (mirror) mirror.value = s.note;
  if (typeof showToast === "function") showToast("Хаалтын дүгнэлт шинэчлэгдлээ.");
}

window.getUnifiedCloseSnapshot = getUnifiedCloseSnapshot;
window.refreshUnifiedCloseSummary = refreshUnifiedCloseSummary;
function calcUnitCostPreview() {
  const prevQty = Number(document.getElementById('ucPrevQty')?.value || 0);
  const prevAmt = Number(document.getElementById('ucPrevAmt')?.value || 0);
  const addQty  = Number(document.getElementById('ucAddQty')?.value || 0);
  const addAmt  = Number(document.getElementById('ucAddAmt')?.value || 0);
  const hasVat  = Boolean(document.getElementById('ucHasVat')?.checked);

  const totalQty = prevQty + addQty;
  let totalAmt   = prevAmt + addAmt;
  if (hasVat) totalAmt = Math.round(totalAmt / 1.1);

  const unitCost = totalQty > 0 ? Math.round(totalAmt / totalQty) : 0;
  const price30  = Math.round(unitCost * 1.3);
  const fmt = (n) => Number(n || 0).toLocaleString('en-US') + ' ₮';

  const el = document.getElementById('ucResultText');
  if (el) {
    el.textContent = `Нэгж өртөг: ${fmt(unitCost)} • Нийт: ${fmt(totalAmt)} • +30% үнэ: ${fmt(price30)}`;
  }
}
function bindUiEvents() {
  // Борлуулалт нэмэх товч
  const addSaleBtn = document.getElementById("btnAddSale");
  if (addSaleBtn && !addSaleBtn.dataset.bhBound) {
    addSaleBtn.dataset.bhBound = "1";
    addSaleBtn.addEventListener("click", addSale);
  }

  // Касс/банк гүйлгээ нэмэх товч
  const addCashBtn = document.getElementById("btnAddCash");
  if (addCashBtn && !addCashBtn.dataset.bhBound) {
    addCashBtn.dataset.bhBound = "1";
    addCashBtn.addEventListener("click", addCashTx);
  }
}

// DOM ачаалахад binding хийх
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bindUiEvents);
} else {
  bindUiEvents();
}
