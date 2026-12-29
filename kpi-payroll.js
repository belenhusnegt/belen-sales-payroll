// 4. kpi-payroll.js — KPI Multipliers, Bonus Engine, Payroll Lock & Export
function getBranchMultiplier(branchName) {
      if (!state.kpiSettings.branchMultEnabled) {
        return { mult: 1, pct: 0, active: false };
      }
      const target = Number(state.branchTargets[branchName]) || 0;
      if (target <= 0) return { mult: 1, pct: 0, active: true };
      const actual = state.salesTx
        .filter(s => s.branch === branchName && (!state.kpiSettings.bonusOnlyReconciled || s.reconciled))
        .reduce((acc, s) => acc + getSaleCommissionBase(s), 0);
      const pct = (actual / target) * 100;
      let mult = Number(state.kpiSettings.multLow) || 0.8;
      if (pct >= 100) mult = Number(state.kpiSettings.multHigh) || 1.2;
      else if (pct >= 80) mult = Number(state.kpiSettings.multMid) || 1.0;
      return { mult, pct, active: true };
    }

    function calcMetricBonus(metric, actualVal, targetVal) {
      const pct = targetVal > 0 ? (actualVal / targetVal) * 100 : 0;
      const rules = state.tiers.filter(t => t.metric === metric && pct >= Number(t.minPct));
      if (rules.length === 0) return { bonus: 0, pct, ruleDesc: "Босго хүрээгүй" };
      rules.sort((a, b) => Number(b.minPct) - Number(a.minPct));
      const rule = rules[0];
      const val = Number(rule.value) || 0;

      let bonus = 0;
      let ruleDesc = "";
      if (rule.type === "percent") {
        bonus = actualVal * (val / 100);
        ruleDesc = `${rule.minPct}%+ босго → ${val}%`;
      } else if (rule.type === "fixed") {
        bonus = val;
        ruleDesc = `${rule.minPct}%+ босго → тогтмол ${fmtMoney(val)}`;
      } else if (rule.type === "per_unit") {
        bonus = actualVal * val;
        ruleDesc = `${actualVal} ш × ${fmtMoney(val)}`;
      } else if (rule.type === "excess_percent") {
        bonus = Math.max(0, actualVal - targetVal) * (val / 100);
        ruleDesc = `Давсан дүнгийн ${val}%`;
      }

      return { bonus: Math.round(bonus), pct, ruleDesc };
    }

    function getAllTrackedPeople() {
      const map = new Map();
      state.employees.forEach(e => {
        map.set(e.name.toLowerCase(), {
          id: e.id,
          name: e.name,
          branch: e.branch || "",
          baseSalary: Number(e.baseSalary) || 0,
          monthlyTarget: Number(e.monthlyTarget) || 0,
          custTarget: Number(e.custTarget) || 0
        });
      });
      getActiveSalesTx().forEach(s => {
        const nm = getEmployeeLabel(s.empId);
        if (!nm || nm === "-") return;
        const key = nm.toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            id: s.empId || ("dyn_" + key),
            name: nm,
            branch: s.branch || "",
            baseSalary: 0,
            monthlyTarget: 0,
            custTarget: 0
          });
        } else if (!map.get(key).branch && s.branch) {
          map.get(key).branch = s.branch;
        }
      });
      return [...map.values()];
    }

    function computeEmployeeBonuses() {
      const m = document.getElementById("fltMonth").value;
      const onlyRec = Boolean(state.kpiSettings.bonusOnlyReconciled);
      const people = getAllTrackedPeople();

      return people.map(emp => {
        const empSalesList = state.salesTx.filter(s => {
          if (getEmployeeLabel(s.empId) !== emp.name) return false;
          if (m && s.date && !s.date.startsWith(m)) return false;
          if (onlyRec && !s.reconciled) return false;
          return true;
        });
        const actualSales = empSalesList.reduce((acc, s) => acc + getSaleCommissionBase(s), 0);
        const actualCust = empSalesList.reduce((acc, s) => acc + (Number(s.newCust) || 0), 0);
        const salesPctRaw = (Number(emp.monthlyTarget) || 0) > 0 ? (actualSales / Number(emp.monthlyTarget)) * 100 : 0;

        const salesRes = calcMetricBonus("sales", actualSales, Number(emp.monthlyTarget) || 0);
        const custRes = calcMetricBonus("new_cust", actualCust, Number(emp.custTarget) || 0);

        const rawBonus = salesRes.bonus + custRes.bonus;
        const brInfo = getBranchMultiplier(emp.branch);
        const finalBonus = isBonusEnabled() ? Math.round(rawBonus * brInfo.mult) : 0;

        return {
          emp,
          actualSales,
          salesPctRaw,
          actualCust,
          salesPct: salesRes.pct,
          salesBonus: salesRes.bonus,
          custBonus: custRes.bonus,
          salesDesc: salesRes.ruleDesc,
          custDesc: custRes.ruleDesc,
          rawBonus,
          finalBonus,
          mult: brInfo.mult
        };
      });
    }

    function syncBonusToPayroll(empKey, amount) {
      const m = document.getElementById("fltMonth").value || "2026-12";
      if (state.payrollLockedMonths[m]) {
        showToast(`${m} сарын цалин түгжигдсэн байна.`);
        return;
      }
      state.bonusSyncedMap[`${m}_${empKey}`] = amount;
      saveState();
      renderAll();
      showToast("Урамшуулал цалингийн тооцоонд татагдлаа.");
    }

    function syncAllBonusesToPayroll() {
      const m = document.getElementById("fltMonth").value || "2026-12";
      if (state.payrollLockedMonths[m]) {
        showToast(`${m} сарын цалин түгжигдсэн тул өөрчлөх боломжгүй.`);
        return;
      }
      const stats = computeEmployeeBonuses();
    if (stats.length === 0) {
      showToast("Цалинд татах ажилтны мэдээлэл алга.");
      return;
    }
    const bonusActive = isBonusEnabled();
    stats.forEach(st => {
      const empKey = st.emp.name.toLowerCase();
      state.bonusSyncedMap[`${m}_${empKey}`] = bonusActive ? st.finalBonus : 0;
    });
    saveState();
    renderAll();
    showToast(
      bonusActive
        ? `Нийт ${stats.length} хүний урамшуулал цалингийн тооцоонд татагдлаа.`
        : `Урамшуулал хаалттай тул ${stats.length} хүний урамшуулал 0₮-өөр цалинд татагдлаа.`
    );
    }

    function getCurrentMonthPayrollRows() {
      const m = document.getElementById("fltMonth").value || "2026-12";
      const lockedObj = state.payrollLockedMonths[m];
      const isLocked = Boolean(lockedObj);
      const stats = computeEmployeeBonuses();

      return stats.map(st => {
        const key = st.emp.name.toLowerCase();
        const lockedRow = isLocked && lockedObj.rows && (lockedObj.rows[key] || lockedObj.rows[st.emp.id]);
        if (lockedRow) {
          return {
            ...lockedRow,
            targetSales: lockedRow.targetSales ?? (Number(st.emp.monthlyTarget) || 0),
            actualSales: lockedRow.actualSales ?? st.actualSales,
            salesPct: lockedRow.salesPct ?? st.salesPctRaw
          };
        }
        const base = Number(st.emp.baseSalary) || 0;
        const synced = state.bonusSyncedMap[`${m}_${key}`] ?? state.bonusSyncedMap[`${m}_${st.emp.id}`];
        const bonus = synced !== undefined ? synced : st.finalBonus;
        const gross = base + bonus;
        const ndsh = Math.round(gross * 0.115);
        const hhoat = Math.round((gross - ndsh) * 0.10);
        const net = gross - ndsh - hhoat;
        return {
          name: st.emp.name,
          branch: st.emp.branch || "—",
          targetSales: Number(st.emp.monthlyTarget) || 0,
          actualSales: st.actualSales,
          salesPct: st.salesPctRaw,
          base,
          bonus,
          gross,
          ndsh,
          hhoat,
          net
        };
      });
    }

    function recordLockedPayrollToCash() {
      const m = document.getElementById("fltMonth").value || "2026-12";
      if (!state.payrollLockedMonths[m]) {
        showToast("Эхлээд сарын цалинг баталж түгжинэ үү.");
        return;
      }
      if (state.payrollCashRecordedMonths[m]) {
        showToast(`${m} сарын цалин аль хэдийн зарлагад бүртгэгдсэн байна.`);
        return;
      }
      const rows = getCurrentMonthPayrollRows();
      const totalNet = rows.reduce((a, r) => a + (Number(r.net) || 0), 0);
      if (totalNet <= 0) {
        showToast("Бүртгэх цалингийн дүн 0 байна.");
        return;
      }
          }
  if (
    window.AccountingEngine?.assertPeriodOpen &&
    !AccountingEngine.assertPeriodOpen(m, "цалингийн зарлага бүртгэх")
  ) {
    return;
  }
  const cTx = {
      const cTx = {
        id: "c_pay_" + m + "_" + Date.now(),
        date: new Date().toISOString().slice(0, 10),
        type: "Зарлага",
        account: "Банк",
        amount: totalNet,
        desc: `${m} сарын цалингийн зарлага (гарт олгох дүн)`,
        linkedPayrollMonth: m,
        isDemo: false
      };
      state.cashTx.unshift(cTx);
      state.payrollCashRecordedMonths[m] = cTx.id;
      syncCashToDb(cTx);
      saveState();
      renderAll();
      showToast(`${m} сарын ${fmtMoney(totalNet)} цалин зарлагад бүртгэгдлээ.`);
    }
function runMonthEndIntegrityCheck(monthPrefix = "") {
  const sales = Array.isArray(state.salesTx) ? state.salesTx : [];
  const cash = Array.isArray(state.cashTx) ? state.cashTx : [];
  const moves = Array.isArray(state.inventoryMovements) ? state.inventoryMovements : [];

  const isDeleted = (tx) => typeof isSoftDeletedTx === "function" ? isSoftDeletedTx(tx) : Boolean(tx && tx.is_deleted);
  const inMonth = (d) => !monthPrefix || String(d || "").startsWith(monthPrefix);

  const deletedSaleIds = new Set(sales.filter(s => isDeleted(s)).map(s => s.id));

  const orphanActiveCash = cash.filter(c => {
    if (isDeleted(c)) return false;
    const dateVal = c.date || c.tx_date || "";
    if (!inMonth(dateVal)) return false;
    const linkedDeletedSale = Boolean(c.sourceSaleId && deletedSaleIds.has(c.sourceSaleId));
    const metaMismatch = Boolean(c.deleted_at) && !c.is_deleted;
    return linkedDeletedSale || metaMismatch;
  });

  const orphanActiveMoves = moves.filter(m => {
    if (isDeleted(m)) return false;
    if (!inMonth(m.date)) return false;
    return Boolean(m.refSaleId && deletedSaleIds.has(m.refSaleId));
  });

  const archivedSales = sales.filter(s => isDeleted(s) && inMonth(s.date));
  const archivedCash = cash.filter(c => isDeleted(c) && inMonth(c.date || c.tx_date || ""));

  return {
    monthPrefix: monthPrefix || "Бүгд",
    orphanActiveCashCount: orphanActiveCash.length,
    orphanActiveMovesCount: orphanActiveMoves.length,
    archivedSalesCount: archivedSales.length,
    archivedSalesAmount: archivedSales.reduce((a, s) => a + (Number(s.amount) || 0), 0),
    archivedCashCount: archivedCash.length,
    archivedCashAmount: archivedCash.reduce((a, c) => a + (Number(c.amount) || 0), 0)
  };
}

function renderPayrollCloseCheckBanner() {
  const banner = document.getElementById("payrollCloseCheckBanner");
  if (!banner) return;
  const m = document.getElementById("fltMonth")?.value || new Date().toISOString().slice(0, 7);
  const chk = runMonthEndIntegrityCheck(m);
  const issues = chk.orphanActiveCashCount + chk.orphanActiveMovesCount;

  banner.className = issues === 0 ? "health-banner ok no-print" : "health-banner no-print";
  banner.innerHTML = issues === 0
    ? `<b>${m} Хаалтын чек хэвийн:</b> Өнчин касс 0, өнчин бараа 0 • Архивлагдсан борлуулалт: ${chk.archivedSalesCount} (${fmtMoney(chk.archivedSalesAmount)}), касс: ${chk.archivedCashCount} (${fmtMoney(chk.archivedCashAmount)}).`
    : `<b>${m} Зөрүү илэрлээ:</b> Өнчин идэвхтэй касс ${chk.orphanActiveCashCount}, өнчин бараа ${chk.orphanActiveMovesCount} • Архивлагдсан борлуулалт: ${chk.archivedSalesCount} (${fmtMoney(chk.archivedSalesAmount)}), касс: ${chk.archivedCashCount} (${fmtMoney(chk.archivedCashAmount)}).`;
}

function runAndShowPayrollCloseCheck() {
  const m = document.getElementById("fltMonth")?.value || new Date().toISOString().slice(0, 7);
  const chk = runMonthEndIntegrityCheck(m);
  renderPayrollCloseCheckBanner();
  const issues = chk.orphanActiveCashCount + chk.orphanActiveMovesCount;
  showToast(
    issues === 0
      ? `${m} сарын хаалтын чек: зөрүүгүй (0).`
      : `${m} сарын чек: ${issues} өнчин идэвхтэй мөр олдлоо.`
  );
}
    function csvEscape(val) {
  let s = val === null || val === undefined ? "" : String(val);
  s = s.replace(/\r\n/g, " ").replace(/[\r\n]/g, " ");
  if (/^[=+\-@\t]/.test(s)) {
    s = "'" + s;
  }
  return `"${s.replace(/"/g, '""')}"`;
}
    function buildAuditCsvRow(label, colCount, monthPrefix = "") {
  const chk = typeof runMonthEndIntegrityCheck === "function"
    ? runMonthEndIntegrityCheck(monthPrefix)
    : {
        orphanActiveCashCount: 0,
        orphanActiveMovesCount: 0,
        archivedSalesCount: 0,
        archivedSalesAmount: 0,
        archivedCashCount: 0,
        archivedCashAmount: 0
      };

  const cells = [
    csvEscape(`${label} (Архивлагдсан ${monthPrefix || "Бүгд"})`),
    csvEscape(`Өнчин касс:${chk.orphanActiveCashCount} / Бараа:${chk.orphanActiveMovesCount}`),
    csvEscape(`Борлуулалт:${chk.archivedSalesCount} (${chk.archivedSalesAmount})`),
    csvEscape(`Касс:${chk.archivedCashCount} (${chk.archivedCashAmount})`)
  ];

  while (cells.length < colCount) {
    cells.push(csvEscape(""));
  }
  return cells.slice(0, colCount).join(",");
}
    function exportPayrollExcel() {
  const m = document.getElementById("fltMonth").value || "2026-12";
  const rows = getCurrentMonthPayrollRows();
  const chk = runMonthEndIntegrityCheck(m);
  const headers = [
    "Хариуцсан хүн / Ажилтан",
    "Салбар",
    "Төлөвлөгөө (₮)",
    "Бодит борлуулалт (₮)",
    "Биелэлт (%)",
    "Үндсэн цалин",
    "Урамшуулал",
    "Нийт олгох",
    "НДШ (11.5%)",
    "ХХОАТ (10%)",
    "Гарт олгох"
  ];
  const lines = [headers.join(",")];
  let totTarget = 0, totActual = 0, totBase = 0, totBonus = 0, totGross = 0, totNdsh = 0, totHhoat = 0, totNet = 0;

  rows.forEach(r => {
    const tVal = Number(r.targetSales) || 0;
    const aVal = Number(r.actualSales) || 0;
    const pctVal = tVal > 0 ? ((aVal / tVal) * 100).toFixed(1) : "0.0";
    totTarget += tVal;
    totActual += aVal;
    totBase += r.base;
    totBonus += r.bonus;
    totGross += r.gross;
    totNdsh += r.ndsh;
    totHhoat += r.hhoat;
    totNet += r.net;

    lines.push([
      `"${r.name}"`,
      `"${r.branch}"`,
      tVal,
      aVal,
      `"${pctVal}%"`,
      r.base,
      r.bonus,
      r.gross,
      r.ndsh,
      r.hhoat,
      r.net
    ].join(","));
  });

  const totPct = totTarget > 0 ? ((totActual / totTarget) * 100).toFixed(1) : "0.0";
  lines.push([
    '"НИЙТ"',
    '""',
    totTarget,
    totActual,
    `"${totPct}%"`,
    totBase,
    totBonus,
    totGross,
    totNdsh,
    totHhoat,
    totNet
  ].join(","));

  lines.push([
    `"ХЯНАЛТЫН МӨР (Архивлагдсан ${m})"`,
    `"Өнчин касс:${chk.orphanActiveCashCount} / Бараа:${chk.orphanActiveMovesCount}"`,
    chk.archivedSalesCount,
    chk.archivedSalesAmount,
    '""',
    chk.archivedCashCount,
    chk.archivedCashAmount,
    0,
    0,
    0,
    0
  ].join(","));

  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "application/vnd.ms-excel;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `tsalin_${m}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`${m} сарын цалин хяналтын мөртэй татагдлаа.`);
}

    function lockCurrentPayrollMonth() {
      const m = document.getElementById("fltMonth").value || "2026-12";
      const stats = computeEmployeeBonuses();
      const snapshot = {};
      stats.forEach(st => {
        const key = st.emp.name.toLowerCase();
        const base = Number(st.emp.baseSalary) || 0;
        const synced = state.bonusSyncedMap[`${m}_${key}`] ?? state.bonusSyncedMap[`${m}_${st.emp.id}`];
        const bonus = synced !== undefined ? synced : st.finalBonus;
       const empRec = (state.employees || state.payrollEmployees || []).find(e =>
        String(e.name || "").trim().toLowerCase() === key ||
        (st.emp.id && String(e.id || "") === String(st.emp.id))
      ) || {};
      const monthOtMap = (state.payrollOtHours && state.payrollOtHours[m]) || {};
      const rawOtHours = monthOtMap[key] ?? monthOtMap[st.emp.id] ?? empRec.otHours ?? 0;
      const otHours = Math.max(0, Number(rawOtHours) || 0);

      const rawRate = empRec.otRate;
      const defaultRate = 1.5;
      const parsedRate = rawRate === "" || rawRate === undefined || rawRate === null ? defaultRate : Number(rawRate);
      const otRate = Number.isFinite(parsedRate) && parsedRate > 0
        ? (parsedRate > 10 ? parsedRate / 100 : parsedRate)
        : defaultRate;

      const workDays = Math.max(1, Number(document.getElementById("payrollFixedDays")?.value || 22));
      const hourlyRate = base / (workDays * 8);
      const otPay = Math.round(otHours * hourlyRate * otRate);

      const gross = base + bonus + otPay;
      const ndsh = Math.round(gross * 0.115);
      const hhoat = Math.round((gross - ndsh) * 0.10);
      const net = gross - ndsh - hhoat;

      snapshot[key] = {
        name: st.emp.name,
        branch: st.emp.branch || "-",
        targetSales: Number(st.emp.monthlyTarget) || 0,
        actualSales: st.actualSales,
        salesPct: st.salesPctRaw,
        base,
        bonus,
        otHours,
        otRate,
        otPay,
        gross,
        grossWithOt: gross,
        ndsh,
        hhoat,
        net,
        netWithOt: net
      };
   });
      const lockPayload = {
        lockedAt: new Date().toISOString().slice(0, 10),
        rows: snapshot
      };
      state.payrollLockedMonths[m] = lockPayload;
      syncPayrollHistoryToDb(m, lockPayload);
      saveState();
      renderAll();
      showToast(`${m} сарын цалингийн багц батлагдаж түгжигдлээ.`);
    }

    function unlockCurrentPayrollMonth() {
      const m = document.getElementById("fltMonth").value || "2026-12";
      delete state.payrollLockedMonths[m];
      deletePayrollHistoryFromDb(m);
      saveState();
      renderAll();
      showToast(`${m} сарын цалингийн түгжээ тайлагдлаа.`);
    }

    function inspectLockedMonth(monthKey) {
      inspectedHistoryMonth = inspectedHistoryMonth === monthKey ? null : monthKey;
      renderPayroll();
    }

    function deleteLockedMonth(monthKey) {
      if (state.guardMode) {
        showToast("Хяналтын горим идэвхтэй үед түүх устгах боломжгүй.");
        return;
      }
      delete state.payrollLockedMonths[monthKey];
      delete state.payrollCashRecordedMonths[monthKey];
      deletePayrollHistoryFromDb(monthKey);
      if (inspectedHistoryMonth === monthKey) inspectedHistoryMonth = null;
      saveState();
      renderAll();
      showToast(`${monthKey} сарын түгжигдсэн цалингийн түүх устгагдлаа.`);
    }

    function saveKpiSettings() {
      state.kpiSettings.branchMultEnabled = document.getElementById("branchMultEnabled").checked;
      state.kpiSettings.bonusOnlyReconciled = document.getElementById("bonusOnlyReconciled").checked;
      state.kpiSettings.bonusExclVat = Boolean(document.getElementById("bonusExclVat")?.checked);
      state.kpiSettings.multHigh = Number(document.getElementById("multHigh").value) || 1.2;
      state.kpiSettings.multMid = Number(document.getElementById("multMid").value) || 1.0;
      state.kpiSettings.multLow = Number(document.getElementById("multLow").value) || 0.8;
      saveState();
      renderAll();
    }

    function toggleReportOnlyReconciled(checked) {
      state.reportOnlyReconciled = Boolean(checked);
      saveState();
      renderProductAndCustomerReports();
    }

    function updateHighRecThreshold(val) {
      state.highRecThreshold = Number(val) || 0;
      saveState();
      renderProductAndCustomerReports();
    }

    function updateBranchTarget(branch, val) {
      state.branchTargets[branch] = Number(val) || 0;
      saveState();
      renderAll();
    }

    function saveEmpTarget() {
      const rawScope = (document.getElementById("targetEmp").value || "").trim();
      const salesRaw = document.getElementById("targetSalesVal").value;
      const custRaw = document.getElementById("targetCustVal").value;
      const salesVal = salesRaw === "" ? null : Number(salesRaw);
      const custVal = custRaw === "" ? null : Number(custRaw);

      if ((salesVal !== null && (isNaN(salesVal) || salesVal < 0)) || (custVal !== null && (isNaN(custVal) || custVal < 0))) {
        showToast("Төлөвлөгөөний утгыг зөв оруулна уу.");
        return;
      }

      if (salesVal === null && custVal === null) {
        showToast("Борлуулалт эсвэл шинэ хэрэглэгчийн төлөвлөгөөг оруулна уу.");
        return;
      }

      const allPeople = getAllTrackedPeople();
      let targetsToUpdate = [];
      let scopeLabel = "";

      const normalizedScope = rawScope.toLowerCase();
      const isAllEmployees =
        !rawScope ||
        normalizedScope === "бүх ажилтан" ||
        normalizedScope === "бүгд" ||
        normalizedScope === "all";

      if (isAllEmployees) {
        targetsToUpdate = allPeople;
        scopeLabel = "Бүх ажилтан";
      } else if (normalizedScope.startsWith("салбар:") || normalizedScope.startsWith("салбар ")) {
        const branchName = rawScope.replace(/^салбар[:\s]*/i, "").trim();
        if (!branchName) {
          showToast("Салбарын нэрийг бичнэ үү.");
          return;
        }
        ensureBranchRecord(branchName);
        targetsToUpdate = allPeople.filter(p => (p.branch || "").trim().toLowerCase() === branchName.toLowerCase());
        scopeLabel = `Салбар: ${branchName}`;
      } else {
        const exactBranchMatch = getVisibleBranches().find(b => b.toLowerCase() === normalizedScope);
        if (exactBranchMatch && !allPeople.some(p => p.name.toLowerCase() === normalizedScope)) {
          targetsToUpdate = allPeople.filter(p => (p.branch || "").trim().toLowerCase() === normalizedScope);
          scopeLabel = `Салбар: ${exactBranchMatch}`;
        } else {
          const singleEmp = ensureEmployeeRecord(rawScope);
          targetsToUpdate = [singleEmp];
          scopeLabel = singleEmp.name;
        }
      }

      if (targetsToUpdate.length === 0) {
        showToast(`${scopeLabel} дээр харьяалагдах ажилтан олдсонгүй.`);
        return;
      }

      targetsToUpdate.forEach(p => {
        const empRec = ensureEmployeeRecord(p.name, p.branch);
        if (salesVal !== null) empRec.monthlyTarget = salesVal;
        if (custVal !== null) empRec.custTarget = custVal;
      });

      populateSelects();
      saveState();
      renderAll();
      showToast(`${scopeLabel} (${targetsToUpdate.length} хүн) төлөвлөгөө хадгалагдлаа.`);
    }

    function addTierRule() {
      const metric = document.getElementById("tierMetric").value;
      const minPct = Number(document.getElementById("tierMinPct").value) || 0;
      const type = document.getElementById("tierType").value;
      const value = Number(document.getElementById("tierVal").value) || 0;
      state.tiers.push({
        id: "t_" + Date.now(),
        metric,
        minPct,
        type,
        value
      });
      saveState();
      renderAll();
      showToast("Шинэ дүрэм нэмэгдлээ.");
    }

    function deleteTierRule(id) {
      if (state.guardMode) {
        showToast("Хяналтын горим идэвхтэй үед дүрэм устгах боломжгүй.");
        return;
      }
      state.tiers = state.tiers.filter(t => t.id !== id);
      saveState();
      renderAll();
    }
function updatePayrollEmployeeField(name, field, rawValue) {
  const emp = (state.employees || []).find(e => e.name === name);
  if (!emp) return;

  if (field === "otRate") {
    const trimmed = String(rawValue ?? "").trim();
    emp.otRate = trimmed === "" ? "" : Math.max(0, Number(trimmed) || 0);
  } else {
    emp[field] = Math.max(0, Number(rawValue || 0));
  }

  if (typeof saveState === "function") saveState();
  if (typeof renderAll === "function") renderAll();
}
window.updatePayrollEmployeeField = updatePayrollEmployeeField;
    function addEmployee() {
      const name = document.getElementById("newEmpName").value.trim();
      const branch = ensureBranchRecord(document.getElementById("newEmpBranch").value.trim());
      const baseSalary = Number(document.getElementById("newEmpBase").value) || 0;
      const monthlyTarget = Number(document.getElementById("newEmpTarget").value) || 0;
      const custTarget = Number(document.getElementById("newEmpCust").value) || 0;
      const regNo = (document.getElementById("newEmpRegNo")?.value || "").trim();
      const bankName = (document.getElementById("newEmpBankName")?.value || "").trim();
      const bankAccount = (document.getElementById("newEmpBankAccount")?.value || "").trim();
      if (!name) {
        showToast("Нэрийг оруулна уу.");
        return;
      }
      const emp = ensureEmployeeRecord(name, branch);
      emp.branch = branch;
      emp.baseSalary = baseSalary;
      emp.monthlyTarget = monthlyTarget;
      emp.custTarget = custTarget;
      emp.regNo = regNo || emp.regNo || "";
      emp.bankName = bankName || emp.bankName || "";
      emp.bankAccount = bankAccount || emp.bankAccount || "";
      emp.otHours = Number(emp.otHours ?? 0);
      emp.deduction = Number(emp.deduction ?? 0);

      document.getElementById("newEmpName").value = "";
      document.getElementById("newEmpBranch").value = "";
      populateSelects();
      saveState();
      renderAll();
      showToast(`${name} нэмэгдлээ.`);
    }

    function updateEmpBaseSalaryByName(empName, val) {
      const emp = ensureEmployeeRecord(empName);
      emp.baseSalary = Number(val) || 0;
      saveState();
      renderAll();
    }
function updateEmpBankFieldByName(name, field, value, branchHint = "") {
  // Нэр + салбарын мэдээллээр ажилчдыг олж/үүсгэнэ
  const emp = ensureEmployeeRecord(name, branchHint);
  if (!emp) return;

  // register_no, bank_name, bank_account г.м талбаруудыг state дээр хадгална
  emp[field] = String(value || "").trim();

  // State хадгалаад UI-г шинэчилнэ
  if (typeof saveState === "function") saveState();
  if (typeof renderAll === "function") renderAll();
}
window.updateEmpBankFieldByName = updateEmpBankFieldByName;

    function deleteEmployeeByName(empName) {
      if (state.guardMode) {
        showToast("Хяналтын горим идэвхтэй үед устгах боломжгүй.");
        return;
      }
      state.employees = state.employees.filter(e => e.name.toLowerCase() !== String(empName).toLowerCase());
      populateSelects();
      saveState();
      renderAll();
      showToast(`${empName} жагсаалтаас хасагдлаа.`);
    }

    function addCashTx() {
      const date = document.getElementById("cashDate").value || new Date().toISOString().slice(0, 10);
      const type = document.getElementById("cashType").value;
      const account = document.getElementById("cashAccount").value;
      const amount = Number(document.getElementById("cashAmount").value) || 0;
      const desc = document.getElementById("cashDesc").value.trim() || "Гүйлгээ";
      if (amount <= 0) {
        showToast("Дүнг зөв оруулна уу.");
        return;
      }
      const categoryEl = document.getElementById("cashCategory");
const category = type === "Зарлага" && categoryEl ? categoryEl.value : "income";
const cfg = typeof AccountingEngine?.getOrgAccountingSettings === "function"
  ? AccountingEngine.getOrgAccountingSettings()
  : null;
const map = cfg?.accountMap || {};
const mapByCat = {
        fuel: map.fuelExpense || "7201",
        rent: map.rentExpense || "7202",
        payroll: map.payrollExp || "7101",
        bankFee: map.bankFee || "7209",
        inventory: map.inventory || "1501",
        utility: map.utility || "7203",
        telecom: map.telecom || "7204",
        marketing: map.marketing || "7205",
        tax_fee: map.tax_fee || "7208",
        admin: map.adminExpense || "7209",
      };
  const debitAccount = type === "Зарлага" ? (mapByCat[category] || map.adminExpense || "7209") : "";
  const docNo = document.getElementById("cashDocNo")?.value.trim() || "";
  const vatIncluded = type === "Зарлага" && Boolean(document.getElementById("cashVatIncluded")?.checked);
  const vatAmount = vatIncluded ? Math.round(amount - amount / 1.1) : 0;
  const counterparty = String(document.getElementById("txCounterparty")?.value || "").trim();
  const basisDoc = String(document.getElementById("txBasisDoc")?.value || "").trim();
  const netAmount = Math.max(0, amount - vatAmount);
  const tx = {
    id: "c_" + Date.now(),
    date,
    type,
    account,
    amount,
    desc,
    category,
    debitAccount,
    docNo,
    vatIncluded,
    vatAmount,
    netAmount,
    counterparty,
    refDoc: basisDoc,
    ebarimt: basisDoc,
    isDemo: false
  };
      state.cashTx.unshift(tx);
      syncCashToDb(tx);
      document.getElementById("cashAmount").value = "";
      document.getElementById("cashDesc").value = "";
      const docEl = document.getElementById("cashDocNo");
      const vatEl = document.getElementById("cashVatIncluded");
      if (docEl) docEl.value = "";
      if (vatEl) vatEl.checked = false;
      const cpEl = document.getElementById("txCounterparty");
      const basisEl = document.getElementById("txBasisDoc");
      if (cpEl) cpEl.value = "";
      if (basisEl) basisEl.value = "";
      saveState();
      renderAll();
      showToast("Гүйлгээ бүртгэгдлээ.");
      if (typeof onCashCategoryChange === "function") onCashCategoryChange();
    }
function onCashCategoryChange() {
  const typeEl = document.getElementById("cashType");
  const catEl = document.getElementById("cashCategory");
  const wrap = document.getElementById("cashExpenseCategoryWrap");
  const cards = document.getElementById("cashCategoryCards");
  const isExpense = (typeEl?.value || "Зарлага") === "Зарлага";

  if (wrap) wrap.style.display = isExpense ? "" : "none";
  if (cards) cards.style.display = isExpense ? "grid" : "none";

  const cat = catEl?.value || "admin";
  const cfg = typeof AccountingEngine?.getOrgAccountingSettings === "function"
    ? AccountingEngine.getOrgAccountingSettings()
    : null;
  const map = cfg?.accountMap || {};
  const cashAcc = (document.getElementById("cashAccount")?.value === "Бэлэн")
    ? (map.cash || "1101")
    : (map.bank || "1202");

  const meta = {
        fuel: { acc: map.fuelExpense || "7201", note: "МХ-2 • Шатахуун/тээвэр" },
        rent: { acc: map.rentExpense || "7202", note: "МХ-2 • Түрээсийн зардал" },
        payroll: { acc: map.payrollExp || "7101", note: "МХ-2 • Цалин/НДШ" },
        bankFee: { acc: map.bankFee || "7209", note: "Банкны шимтгэл" },
        inventory: { acc: map.inventory || "1501", note: "Бараа/нөөц татан авалт" },
        utility: { acc: map.utility || "7203", note: "МХ-2 • Нийтийн аж ахуй" },
        telecom: { acc: map.telecom || "7204", note: "МХ-2 • Холбоо / Интернэт" },
        marketing: { acc: map.marketing || "7205", note: "МХ-2 • Маркетинг / Зар сурталчилгаа" },
        tax_fee: { acc: map.tax_fee || "7208", note: "МХ-2 • Татвар / Хураамж" },
        admin: { acc: map.adminExpense || "7209", note: "МХ-2 • Удирдлагын зардал" }
      };
  const cur = meta[cat] || meta.admin;

  const accEl = document.getElementById("cashCardAccounts");
  const noteEl = document.getElementById("cashCardNote");
  if (accEl) accEl.textContent = `${cur.acc} / ${cashAcc}`;
  if (noteEl) noteEl.textContent = cur.note;
      const monthEl = document.getElementById("cashCardMonthTotal");
  if (monthEl) {
    const dateVal = document.getElementById("cashDate")?.value || new Date().toISOString().slice(0, 10);
    const monthPrefix = String(dateVal).slice(0, 7);
    const txList = typeof getActiveCashTx === "function"
      ? getActiveCashTx()
      : (Array.isArray(state?.cashTx) ? state.cashTx.filter(x => !x?.is_deleted) : []);

    const sum = txList
      .filter(c => c && c.type === "Зарлага" && String(c.date || "").startsWith(monthPrefix))
      .filter(c => {
        if (c.category) return c.category === cat;
        const d = String(c.desc || "").toLowerCase();
        if (cat === "fuel") return /шатахуун|бензин|дизель|түлш|fuel/.test(d);
        if (cat === "rent") return /түрээс|rent/.test(d);
        if (cat === "payroll") return /цалин|ндш/.test(d);
        if (cat === "bankFee") return /шимтгэл|fee/.test(d);
        return cat === "admin";
      })
      .reduce((accSum, c) => accSum + (Number(c.amount) || 0), 0);

    monthEl.textContent = typeof fmtMoney === "function"
      ? fmtMoney(sum)
      : `${sum.toLocaleString("en-US")} ₮`;
  }
      const docEl = document.getElementById("cashDocNo");
  if (docEl && docEl.dataset.manual !== "1") {
    const dateVal = document.getElementById("cashDate")?.value || new Date().toISOString().slice(0, 10);
    const typeVal = typeEl?.value || "Зарлага";
    const activeList = typeof getActiveCashTx === "function"
      ? getActiveCashTx()
      : (Array.isArray(state?.cashTx) ? state.cashTx.filter(x => !x?.is_deleted) : []);
    const nextFn = typeof getNextCashDocNo === "function" ? getNextCashDocNo : window.getNextCashDocNo;
if (typeof nextFn === "function") {
  docEl.value = nextFn(typeVal, dateVal, activeList);
  docEl.dataset.auto = "1";
}
  }
}
window.onCashCategoryChange = onCashCategoryChange;
    function deleteCashTx(id) {
      const target = (state.cashTx || []).find(c => c.id === id);
      if (!target) return;
      openSoftDeleteModal(
        "Касс / Банкны гүйлгээ архивлах",
        `${target.account || ""} ${target.type || ""} • ${fmtMoney(target.amount || 0)} гүйлгээг архивт шилжүүлнэ.`,
        (reason) => softDeleteCashBatch(id, reason)
      );
    }

    function getAccountBalances() {
      let cashBal = 0;
      let bankBal = 0;
      getActiveCashTx().forEach(c => {
        const amt = Number(c.amount) || 0;
        const delta = c.type === "Орлого" ? amt : -amt;
        if (c.account === "Бэлэн") cashBal += delta;
        else bankBal += delta;
      });
      return { cashBal, bankBal, netBal: cashBal + bankBal };
    }

    function renderDailySummary(filteredSales) {
      const m = document.getElementById("fltMonth").value || new Date().toISOString().slice(0, 7);
      const dayMap = new Map();

      const ensureDay = (d) => {
        if (!dayMap.has(d)) dayMap.set(d, { date: d, sales: 0, cashIn: 0, cashOut: 0 });
        return dayMap.get(d);
      };

      filteredSales.forEach(s => {
        if (!s.date) return;
        const row = ensureDay(s.date);
        row.sales += Number(s.amount) || 0;
      });

      getActiveCashTx().forEach(c => {
        if (!c.date || (m && !c.date.startsWith(m))) return;
        const row = ensureDay(c.date);
        if (c.type === "Орлого") row.cashIn += Number(c.amount) || 0;
        else row.cashOut += Number(c.amount) || 0;
      });

      const days = [...dayMap.values()].sort((a, b) => b.date.localeCompare(a.date));
      const tbody = document.getElementById("dailySummaryBody");
      if (!tbody) return;

      if (days.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="muted">Сонгосон хугацаанд өдөр тутмын гүйлгээ алга.</td></tr>';
        return;
      }

      const totSales = days.reduce((a, x) => a + x.sales, 0);
      const totIn = days.reduce((a, x) => a + x.cashIn, 0);
      const totOut = days.reduce((a, x) => a + x.cashOut, 0);
      const totNet = totIn - totOut;

      tbody.innerHTML = days.map(d => {
        const net = d.cashIn - d.cashOut;
        return `
          <tr>
            <td><b>${d.date}</b></td>
            <td class="right">${fmtMoney(d.sales)}</td>
            <td class="right" style="color:var(--success);">${fmtMoney(d.cashIn)}</td>
            <td class="right" style="color:var(--danger);">${fmtMoney(d.cashOut)}</td>
            <td class="right"><b style="color:${net >= 0 ? "var(--success)" : "var(--danger)"};">${fmtMoney(net)}</b></td>
          </tr>
        `;
      }).join("") + `
        <tr class="total-row">
          <td>НИЙТ</td>
          <td class="right">${fmtMoney(totSales)}</td>
          <td class="right">${fmtMoney(totIn)}</td>
          <td class="right">${fmtMoney(totOut)}</td>
          <td class="right">${fmtMoney(totNet)}</td>
        </tr>
      `;
    }

    function renderDashboard() {
      renderDataHealthCheck();
      const filtered = getFilteredSales(false);
      const scopedFiltered = (!isOrgAdmin() && currentAssignedBranch)
        ? filtered.filter(s => (s.branch || "").trim() === currentAssignedBranch)
        : filtered;
      const totalSales = scopedFiltered.reduce((a, s) => a + (Number(s.amount) || 0), 0);
      const totalNewCust = scopedFiltered.reduce((a, s) => a + (Number(s.newCust) || 0), 0);

      const empStats = computeEmployeeBonuses();
      const totalBonus = empStats.reduce((a, e) => a + e.finalBonus, 0);

      const { cashBal, bankBal, netBal } = getAccountBalances();

      const activeSalesAll = getActiveSalesTx();
      const branchScopedSales = isBranchRestrictedUser()
        ? activeSalesAll.filter(s => (s.branch || "").trim() === currentAssignedBranch)
        : activeSalesAll;

      const totalReceivable = branchScopedSales.reduce((a, s) => {
        const rem = Math.max(0, (Number(s.amount) || 0) - (Number(s.paid) || 0));
        return a + rem;
      }, 0);

      const totalNetSales = filtered.reduce((a, s) => a + getSaleNetAmount(s), 0);
      const totalVatSales = filtered.reduce((a, s) => a + getSaleVatAmount(s), 0);
      document.getElementById("kpiSalesTotal").textContent = fmtMoney(totalSales);
      document.getElementById("kpiSalesCount").textContent = `${filtered.length} гүйлгээ`;
      const vatSubEl = document.getElementById("kpiSalesVatSub");
      if (vatSubEl) {
        vatSubEl.textContent = `Цэвэр: ${fmtMoney(totalNetSales)} • НӨАТ: ${fmtMoney(totalVatSales)}`;
      }
      document.getElementById("kpiBonusTotal").textContent = isBonusEnabled() ? fmtMoney(totalBonus) : "0₮";
const multTxt = !isBonusEnabled()
  ? "Урамшуулал: Идэвхгүй"
  : (state.kpiSettings.branchMultEnabled ? "Үржүүлэгч: Идэвхтэй" : "Үржүүлэгч: Идэвхгүй");
const recTxt = (isBonusEnabled() && state.kpiSettings.bonusOnlyReconciled) ? " • Тулгагдсан борлуулалт" : "";
document.getElementById("kpiMultInfo").textContent = multTxt + recTxt;
      document.getElementById("kpiCashBankTotal").textContent = fmtMoney(netBal);
      document.getElementById("kpiCashBankSplitSub").textContent = `Бэлэн: ${fmtMoney(cashBal)} • Банк: ${fmtMoney(bankBal)}`;
      document.getElementById("kpiNewCustTotal").textContent = String(totalNewCust);
      document.getElementById("kpiReceivableSub").textContent = `Үлдэгдэл авлага: ${fmtMoney(totalReceivable)}`;

      const recRows = branchScopedSales.filter(s => {
        const rem = Math.max(0, (Number(s.amount) || 0) - (Number(s.paid) || 0));
        return rem > 0 || s.payType === "Зээл";
      });

      document.getElementById("receivableBody").innerHTML = recRows.length === 0
        ? '<tr><td colspan="11" class="muted">Авлагын гүйлгээ алга.</td></tr>'
        : recRows.map(s => {
            const empName = getEmployeeLabel(s.empId);
            const paid = Number(s.paid) || 0;
            const rem = Math.max(0, (Number(s.amount) || 0) - paid);
            const inputId = "pay_inp_" + s.id;
            const accId = "pay_acc_" + s.id;
            const logs = Array.isArray(s.paymentLogs) ? s.paymentLogs : [];

            const logHtml = logs.length === 0
              ? '<span class="muted">Төлөлт ороогүй</span>'
              : logs.map((l, idx) => `
                  <div class="pay-log-line">
                    <span>${escapeHtmlAttr(l.date)} (${escapeHtmlAttr(l.account || "Банк")}): <b>${fmtMoney(l.amount)}</b></span>
                    ${(l.cashId || logs.length > 1)
                      ? `<button class="btn-light btn-sm no-print guard-lockable" style="padding:2px 6px; font-size:11px;" onclick="removePaymentLogItem('${escapeHtmlAttr(s.id)}', ${idx})">Буцаах</button>`
                      : ""}
                  </div>
                `).join("");

            return `
              <tr>
                <td>${escapeHtmlAttr(s.date)}</td>
                <td>${rem > 0 ? calcAgingBadge(s.date) : '<span class="badge b-ok">Төлөгдсөн</span>'}</td>
                <td><b>${escapeHtmlAttr(s.doc)}</b></td>
                <td>${escapeHtmlAttr(s.branch || "-")}</td>
                <td>${escapeHtmlAttr(s.customer)}</td>
                <td>${escapeHtmlAttr(empName)}</td>
                <td class="right">${fmtMoney(s.amount)}</td>
                <td class="right">${fmtMoney(paid)}</td>
                <td class="right"><b>${fmtMoney(rem)}</b></td>
                <td>${logHtml}</td>
                <td class="no-print">
                  ${rem > 0 ? `
                    <div class="row-actions">
                      <input type="number" id="${escapeHtmlAttr(inputId)}" value="${rem}" style="width:105px; padding:5px 7px;" />
                      <select id="${escapeHtmlAttr(accId)}" style="width:82px; padding:5px 6px; font-size:12px;">
                        <option value="Банк">Банк</option>
                        <option value="Бэлэн">Бэлэн</option>
                      </select>
                      <button class="btn-success btn-sm" onclick="payReceivable('${escapeHtmlAttr(s.id)}', '${escapeHtmlAttr(inputId)}', '${escapeHtmlAttr(accId)}')">Төлөх</button>
                    </div>
                  ` : '<span class="badge b-ok">Хаагдсан</span>'}
                </td>
              </tr>
            `;
          }).join("");
const displaySalesRows =
  typeof mergeQuickSalesIntoSalesList === "function"
    ? mergeQuickSalesIntoSalesList(filtered, window.__bhQuickSalesCache)
    : filtered;

document.getElementById("salesBody").innerHTML = displaySalesRows.length === 0
  ? '<tr><td colspan="12" class="muted">Шүүлтүүрт тохирох борлуулалт олдсонгүй.</td></tr>'
  : displaySalesRows.map(s => {
            const empName = getEmployeeLabel(s.empId);
            const netAmt = getSaleNetAmount(s);
            const vatAmt = getSaleVatAmount(s);
            return `
              <tr>
                <td>${escapeHtmlAttr(s.date)}</td>
                <td><b>${escapeHtmlAttr(s.doc)}</b></td>
                <td>${escapeHtmlAttr(s.branch || "-")}</td>
                <td>${escapeHtmlAttr(s.customer)}</td>
                <td>${escapeHtmlAttr(s.product || "-")}</td>
                <td>${escapeHtmlAttr(empName)}</td>
                <td>${escapeHtmlAttr(s.payType)}</td>
                <td class="right">${fmtMoney(netAmt)}</td>
                <td class="right">${s.hasVat ? fmtMoney(vatAmt) : '<span class="muted">0 ₮</span>'}</td>
                <td class="right"><b>${fmtMoney(s.amount)}</b></td>
                <td>${s.reconciled ? '<span class="badge b-ok">Тулгагдсан</span>' : '<span class="badge b-bad">Тулгаагүй</span>'}</td>
                <td class="no-print">
                  <div class="row-actions">
                    <button class="btn-light btn-sm" onclick="openEditSaleModal('${escapeHtmlAttr(s.id)}')">Засах</button>
                    <button class="btn-danger btn-sm guard-lockable" onclick="deleteSale('${escapeHtmlAttr(s.id)}')">Устгах</button>
                  </div>
                </td>
              </tr>
            `;
          }).join("");

      renderDailySummary(filtered);
      applyGuardModeUI();
    }
function mapQuickSalesForRecon(cacheList) {
      const rows = Array.isArray(cacheList) ? cacheList : [];
      return rows
        .filter(q => q && q.status !== "void" && q.status !== "cancelled" && !q.is_deleted)
        .map(q => {
          const payments = Array.isArray(q.payments) ? q.payments : [];
          const firstPay = payments[0] || {};
          const rawMethod = String(
            q.payType || firstPay.method || firstPay.type || firstPay.payType || q.payment_method || ""
          ).trim();

          let payType = "Карт";
          if (/бэлэн|cash/i.test(rawMethod)) payType = "Бэлэн";
          else if (/зээл|credit/i.test(rawMethod)) payType = "Зээл";
          else if (/данс|transfer|qpay|ibank/i.test(rawMethod)) payType = "Данс";
          else if (/банк|bank/i.test(rawMethod)) payType = "Банк";
          else if (/карт|card|pos/i.test(rawMethod)) payType = "Карт";

          const amt = payments.length > 0
            ? payments.reduce((sum, p) => sum + (Number(p?.amount) || 0), 0)
            : (Number(q.amount) || 0);

          const id = String(q.id || q.client_tx_id || "");
          return {
            id,
            doc: q.client_tx_id || id,
            date: q.day || String(q.created_at || "").slice(0, 10),
            customer: q.customer_name || "POS",
            branch: q.branch || "",
            amount: amt,
            paid: amt,
            payType,
            reconciled: Boolean(q.reconciled),
            matchedFee: Number(q.matchedFee) || 0,
            reconReason: q.reconReason || "Тулгаагүй",
            isQuickPos: true
          };
        });
    }

    function getReconcileFilteredSales() {
  const m = document.getElementById("recMonthFilter")?.value || "";
  const fromDate = document.getElementById("recFromDate")?.value || "";
  const toDate = document.getElementById("recToDate")?.value || "";
  const q = (document.getElementById("recSearch")?.value || "").trim().toLowerCase();
  const flt = document.getElementById("recFilter")?.value || "ALL";
  const payFilter = document.getElementById("recPayFilter")?.value || "BANK_CARD";

  const bankTypes = new Set(["Банк", "Данс"]);
  const cardTypes = new Set(["Карт"]);

  const baseSales = typeof getActiveSalesTx === "function" ? getActiveSalesTx() : (state.salesTx || []);
  const mappedQuick = typeof mapQuickSalesForRecon === "function"
    ? mapQuickSalesForRecon(window.__bhQuickSalesCache)
    : [];
  const existingKeys = new Set(
    baseSales.flatMap(s => [String(s.id || ""), String(s.doc || ""), String(s.client_tx_id || "")].filter(Boolean))
  );
  const activeSales = [
    ...baseSales,
    ...mappedQuick.filter(q => !existingKeys.has(String(q.id)) && !existingKeys.has(String(q.doc)))
  ];

  return activeSales.filter(s => {
    if (m && s.date && !s.date.startsWith(m)) return false;
    if (fromDate && s.date && s.date < fromDate) return false;
    if (toDate && s.date && s.date > toDate) return false;

    const payType = String(s.payType || "").trim();
    if (payFilter === "BANK" && !bankTypes.has(payType)) return false;
    if (payFilter === "CARD" && !cardTypes.has(payType)) return false;
    if (payFilter === "BANK_CARD" && !bankTypes.has(payType) && !cardTypes.has(payType)) return false;

    if (flt === "MATCHED" && !s.reconciled) return false;
    if (flt === "UNMATCHED" && s.reconciled) return false;
    if (q) {
      const hay = `${s.amount} ${s.paid} ${s.doc} ${s.customer} ${s.product || ""} ${s.reconReason || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
    function renderReconcile() {
      const m = document.getElementById("recMonthFilter").value;
      const fromDate = document.getElementById("recFromDate").value;
      const toDate = document.getElementById("recToDate").value;
      const payFilter = document.getElementById("recPayFilter")?.value || "BANK_CARD";
      const RECON_BANK_TYPES = new Set(["Банк", "Данс"]);
      const RECON_CARD_TYPES = new Set(["Карт"]);
      const isReconAllowedPayType = (tx) => {
        const t = String(tx?.payType || "").trim();
        if (payFilter === "BANK") return RECON_BANK_TYPES.has(t);
        if (payFilter === "CARD") return RECON_CARD_TYPES.has(t);
        return RECON_BANK_TYPES.has(t) || RECON_CARD_TYPES.has(t);
      };
          
      const visibleStmt = state.statementLines.filter(l => {
        if (m && l.date && !l.date.startsWith(m)) return false;
        if (fromDate && l.date && l.date < fromDate) return false;
        if (toDate && l.date && l.date > toDate) return false;
        return true;
      });

      const stmtTotal = visibleStmt.reduce((a, l) => a + (Number(l.amount) || 0), 0);
      const unimportedStmtTotal = visibleStmt.filter(l => !l.imported).reduce((a, l) => a + (Number(l.amount) || 0), 0);

      const branchQ = (document.getElementById("recBranchFilter")?.value || "").trim().toLowerCase();
      const minAmtRaw = document.getElementById("recMinAmount")?.value ?? "";
      const maxAmtRaw = document.getElementById("recMaxAmount")?.value ?? "";
      const minAmt = minAmtRaw !== "" ? Number(minAmtRaw) : null;
      const maxAmt = maxAmtRaw !== "" ? Number(maxAmtRaw) : null;

      const baseSales = typeof getActiveSalesTx === "function" ? getActiveSalesTx() : (state.salesTx || []);
      const mappedQuick = typeof mapQuickSalesForRecon === "function"
        ? mapQuickSalesForRecon(window.__bhQuickSalesCache)
        : [];
      const existingKeys = new Set(
        baseSales.flatMap(s => [String(s.id || ""), String(s.doc || ""), String(s.client_tx_id || "")].filter(Boolean))
      );
      const activeSales = [
        ...baseSales,
        ...mappedQuick.filter(q => !existingKeys.has(String(q.id)) && !existingKeys.has(String(q.doc)))
      ];
      const scopedSales = activeSales.filter(s => {
        if (m && s.date && !s.date.startsWith(m)) return false;
        if (fromDate && s.date && s.date < fromDate) return false;
        if (toDate && s.date && s.date > toDate) return false;
        if (branchQ && !(s.branch || "").toLowerCase().includes(branchQ)) return false;
        if (!isReconAllowedPayType(s)) return false;
        const amt = Number(s.amount) || 0;
        if (minAmt !== null && Number.isFinite(minAmt) && amt < minAmt) return false;
        if (maxAmt !== null && Number.isFinite(maxAmt) && amt > maxAmt) return false;
        return true;
      });

      const reconcilableRows = scopedSales.filter(s => isReconAllowedPayType(s) && getReconcilableExpectedAmount(s) > 0);

      const unmatchedSalesAmt = reconcilableRows
        .filter(s => !s.reconciled)
        .reduce((a, s) => a + getReconcilableExpectedAmount(s), 0);

      const matchedSalesAmt = reconcilableRows
        .filter(s => s.reconciled)
        .reduce((a, s) => a + getReconcilableExpectedAmount(s), 0);

      const feeDiffAmt = reconcilableRows
        .filter(s => s.reconciled)
        .reduce((a, s) => a + (Number(s.matchedFee) || 0), 0);

      const unmatchedStmtAmt = Math.max(0, stmtTotal - (matchedSalesAmt - feeDiffAmt));
      const totalDiff = unmatchedSalesAmt + unmatchedStmtAmt + feeDiffAmt;

      const matchedCount = reconcilableRows.filter(s => s.reconciled).length;
      const totalSalesCount = reconcilableRows.length;

      document.getElementById("recStmtTotal").textContent = fmtMoney(stmtTotal);
      document.getElementById("recUnimportedSub").textContent = `Шингээгүй хуулга: ${fmtMoney(unimportedStmtTotal)}`;
      document.getElementById("recDiffTotal").textContent = fmtMoney(totalDiff);
      document.getElementById("recDiffTotal").style.color = totalDiff === 0 ? "var(--success)" : "var(--danger)";
      document.getElementById("recMatchedSummary").textContent = `${matchedCount} гүйлгээ таарсан`;
      document.getElementById("recAutoCount").textContent = `${matchedCount} / ${totalSalesCount}`;

      document.getElementById("brUnmatchedSales").textContent = fmtMoney(unmatchedSalesAmt);
      document.getElementById("brUnmatchedStmt").textContent = fmtMoney(unmatchedStmtAmt);
      document.getElementById("brFeeDiff").textContent = fmtMoney(feeDiffAmt);

      const feeBtn = document.getElementById("btnRecordFeeExp");
      const recKey = `${m || "all"}_${feeDiffAmt}`;
      feeBtn.disabled = feeDiffAmt <= 0 || state.feeExpenseRecordedKey === recKey;

      const list = getReconcileFilteredSales();
      document.getElementById("recSalesBody").innerHTML = list.length === 0
        ? '<tr><td colspan="8" class="muted">Харагдах бичлэг алга.</td></tr>'
        : list.map(s => {
            const expAmt = getReconcilableExpectedAmount(s);
            return `
              <tr>
                <td>${escapeHtmlAttr(s.date)}</td>
                <td><b>${escapeHtmlAttr(s.doc)}</b></td>
                <td>${escapeHtmlAttr(s.customer)}</td>
                <td>${escapeHtmlAttr(s.payType)}${s.payType === "Зээл" ? ` <span class="muted">(Төлсөн: ${fmtMoney(s.paid)})</span>` : ""}</td>
                <td class="right"><b>${fmtMoney(expAmt)}</b></td>
                <td>${s.reconciled ? '<span class="badge b-ok">Тулгагдсан</span>' : '<span class="badge b-bad">Тулгаагүй</span>'}</td>
                <td>
                  <select onchange="changeReconReason('${s.id}', this.value)" style="min-width:190px;">
                    <option value="Зөрүүгүй / Тулгагдсан" ${s.reconReason === "Зөрүүгүй / Тулгагдсан" ? "selected" : ""}>Зөрүүгүй / Тулгагдсан</option>
                    <option value="Шилжүүлгийн шимтгэл" ${s.reconReason === "Шилжүүлгийн шимтгэл" ? "selected" : ""}>Шилжүүлгийн шимтгэл</option>
                    <option value="Хэсэгчилсэн төлөлт" ${s.reconReason === "Хэсэгчилсэн төлөлт" ? "selected" : ""}>Хэсэгчилсэн төлөлт</option>
                    <option value="Хэсэгчилсэн төлөлт тулгагдсан" ${s.reconReason === "Хэсэгчилсэн төлөлт тулгагдсан" ? "selected" : ""}>Хэсэгчилсэн төлөлт тулгагдсан</option>
                    <option value="Шинэ төлөлт орсон — дахин тулгах" ${s.reconReason === "Шинэ төлөлт орсон — дахин тулгах" ? "selected" : ""}>Шинэ төлөлт орсон — дахин тулгах</option>
                    <option value="Засварлагдсан — дахин тулгах" ${s.reconReason === "Засварлагдсан — дахин тулгах" ? "selected" : ""}>Засварлагдсан — дахин тулгах</option>
                    <option value="Зээлийн гүйлгээ" ${s.reconReason === "Зээлийн гүйлгээ" ? "selected" : ""}>Зээлийн гүйлгээ</option>
                    <option value="Тулгаагүй" ${!s.reconReason || s.reconReason === "Тулгаагүй" ? "selected" : ""}>Тулгаагүй</option>
                  </select>
                </td>
                <td class="no-print">
                  <button class="btn-light btn-sm" onclick="toggleReconcileSale('${s.id}')">
                    ${s.reconciled ? "Болих" : "Тулгах"}
                  </button>
                </td>
              </tr>
            `;
          }).join("");

      const saleOptionsHtml = activeSales
        .map(s => {
          const exp = getReconcilableExpectedAmount(s);
          return `<option value="${s.id}">${s.doc} • ${s.customer} (${fmtMoney(exp)})</option>`;
        })
        .join("");

      document.getElementById("recStmtBody").innerHTML = visibleStmt.length === 0
        ? '<tr><td colspan="7" class="muted">Хуулгын мөр оруулаагүй эсвэл шүүлтүүрт таарахгүй байна.</td></tr>'
        : visibleStmt.map(st => {
            const stBadge = st.status === "MATCHED"
              ? '<span class="badge b-ok">Таарсан</span>'
              : st.status === "FEE_MATCHED"
              ? '<span class="badge b-warn">Шимтгэлтэй таарсан</span>'
              : '<span class="badge b-bad">Таараагүй</span>';

            const displayFee = (Number(st.fee) || 0) > 0 ? Number(st.fee) : (Number(st.computedDiffFee) || 0);
            const feeBtnHtml = displayFee > 0
              ? (st.feeRecorded
                  ? '<span class="badge b-info">Шимтгэл бүртгэгдсэн</span>'
                  : `<button class="btn-warn btn-sm" onclick="recordSingleLineFee('${st.id}')">Шимтгэл зарлага</button>`)
              : "";

            const selId = "man_match_" + st.id;
            const optsWithSel = '<option value="">-- Баримт сонгох --</option>' + saleOptionsHtml.replace(
              `value="${st.matchedSaleId}"`,
              `value="${st.matchedSaleId}" selected`
            );

            return `
              <tr>
                <td>${escapeHtmlAttr(st.date)}</td>
                <td>${escapeHtmlAttr(st.desc)}</td>
                <td class="right"><b>${fmtMoney(st.amount)}</b></td>
                <td class="right">${fmtMoney(displayFee)}${(Number(st.fee) || 0) === 0 && displayFee > 0 ? '<br><span class="muted">(зөрүү)</span>' : ""}</td>
                <td>
                  <div class="row-actions no-print">
                    <select id="${selId}" style="min-width:190px; padding:5px 7px; font-size:12px;">
                      ${optsWithSel}
                    </select>
                    <button class="btn-light btn-sm" onclick="manualMatchStatementLine('${st.id}', '${selId}')">
                      ${st.matchedSaleId ? "Шинэчлэх/Салгах" : "Холбох"}
                    </button>
                  </div>
                  ${st.matchedDoc ? `<div class="muted" style="margin-top:3px;">Холбогдсон: <b>${st.matchedDoc}</b></div>` : ""}
                </td>
                <td>${stBadge}</td>
                <td class="no-print">
                  <div class="row-actions">
                    ${st.imported
                      ? '<span class="badge b-info">Бүртгэгдсэн</span>'
                      : `<button class="btn-primary btn-sm" onclick="importStmtToCash('${st.id}')">+ Орлого болгох</button>`}
                    ${feeBtnHtml}
                  </div>
                </td>
              </tr>
            `;
          }).join("");
    }

    function renderKpi() {
      document.getElementById("branchMultEnabled").checked = Boolean(state.kpiSettings.branchMultEnabled);
      document.getElementById("bonusOnlyReconciled").checked = Boolean(state.kpiSettings.bonusOnlyReconciled);
      const vatChk = document.getElementById("bonusExclVat");
      if (vatChk) vatChk.checked = Boolean(state.kpiSettings.bonusExclVat);
      document.getElementById("multHigh").value = state.kpiSettings.multHigh;
      document.getElementById("multMid").value = state.kpiSettings.multMid;
      document.getElementById("multLow").value = state.kpiSettings.multLow;

      const branches = getVisibleBranches();
      document.getElementById("branchPerfBody").innerHTML = branches.length === 0
        ? '<tr><td colspan="5" class="muted">Салбарын мэдээлэл хараахан бүртгэгдээгүй байна. Борлуулалт эсвэл баг дээр салбарын нэр бичнэ үү.</td></tr>'
        : branches.map(br => {
            const target = Number(state.branchTargets[br]) || 0;
            const actual = state.salesTx
              .filter(s => s.branch === br && (!state.kpiSettings.bonusOnlyReconciled || s.reconciled))
              .reduce((a, s) => a + getSaleCommissionBase(s), 0);
            const pct = target > 0 ? (actual / target) * 100 : 0;
            const info = getBranchMultiplier(br);
            const widthPct = Math.min(100, Math.max(0, pct));

            return `
              <tr>
                <td><b>${br}</b></td>
                <td class="right">
                  <input type="number" value="${target}" onchange="updateBranchTarget('${br.replace(/'/g, "\\'")}', this.value)" style="width:140px; text-align:right;" />
                </td>
                <td class="right"><b>${fmtMoney(actual)}</b></td>
                <td>
                  <div><b>${pct.toFixed(1)}%</b></div>
                  <div class="progress-wrap">
                    <div class="progress-fill ${pct >= 100 ? "over" : ""}" style="width:${widthPct}%"></div>
                  </div>
                </td>
                <td class="right"><b>×${info.mult.toFixed(2)}</b></td>
              </tr>
            `;
          }).join("");

      const m = document.getElementById("fltMonth").value || "2026-12";
      const stats = computeEmployeeBonuses();

      document.getElementById("empReportBody").innerHTML = stats.length === 0
        ? '<tr><td colspan="9" class="muted">Хариуцсан хүний мэдээлэл хараахан алга. Борлуулалт бүртгэхдээ нэр бичихэд энд автоматаар гарна.</td></tr>'
        : stats.map(st => {
            const empKey = st.emp.name.toLowerCase();
            const widthPct = Math.min(100, Math.max(0, st.salesPct));
            const syncedVal = state.bonusSyncedMap[`${m}_${empKey}`] ?? state.bonusSyncedMap[`${m}_${st.emp.id}`];
            let syncBadge = '<span class="badge b-warn">Татаагүй</span>';
            if (syncedVal !== undefined) {
              syncBadge = syncedVal === st.finalBonus
                ? '<span class="badge b-ok">✓ Татагдсан</span>'
                : '<span class="badge b-warn">↻ Шинэчлэх</span>';
            }

            return `
              <tr>
                <td><b>${st.emp.name}</b><br><span class="muted">${st.emp.branch || "—"}</span></td>
                <td class="right">${fmtMoney(st.actualSales)}<br><span class="muted">/ ${fmtMoney(st.emp.monthlyTarget)}</span></td>
                <td>
                  <div><b>${st.salesPct.toFixed(1)}%</b></div>
                  <div class="progress-wrap">
                    <div class="progress-fill ${st.salesPct >= 100 ? "over" : ""}" style="width:${widthPct}%"></div>
                  </div>
                </td>
                <td class="right">${fmtMoney(st.salesBonus)}</td>
                <td class="right">${fmtMoney(st.custBonus)}</td>
                <td>
                  <div class="muted">Борлуулалт: ${st.salesDesc}</div>
                  <div class="muted">Шинэ харилцагч: ${st.custDesc}</div>
                </td>
                <td class="right">
                  <b>${fmtMoney(st.finalBonus)}</b>
                  ${state.kpiSettings.branchMultEnabled ? `<br><span class="muted">Суурь: ${fmtMoney(st.rawBonus)} (×${st.mult})</span>` : ""}
                </td>
                <td>${syncBadge}</td>
                <td class="no-print">
                  <button class="btn-primary btn-sm" onclick="syncBonusToPayroll('${empKey.replace(/'/g, "\\'")}', ${st.finalBonus})">Цалинд татах</button>
                </td>
              </tr>
            `;
          }).join("");

      document.getElementById("tierRulesBody").innerHTML = state.tiers.length === 0
        ? '<tr><td colspan="5" class="muted">Дүрэм бүртгэгдээгүй байна.</td></tr>'
        : state.tiers.map(t => `
            <tr>
              <td>${t.metric === "sales" ? "Борлуулалт" : "Шинэ хэрэглэгч"}</td>
              <td class="right">${t.minPct}%</td>
              <td>${t.type}</td>
              <td class="right">${t.value}</td>
              <td><button class="btn-danger btn-sm guard-lockable" onclick="deleteTierRule('${t.id}')">Устгах</button></td>
            </tr>
          `).join("");
    }

    function getProductMatrixRows() {
      const list = getFilteredSales(Boolean(state.reportOnlyReconciled));
      const branches = getVisibleBranches();
      const totalAmt = list.reduce((a, s) => a + (Number(s.amount) || 0), 0);

      const pMap = new Map();
      list.forEach(s => {
        const name = (s.product || "Тодорхойгүй бүтээгдэхүүн").trim();
        if (!pMap.has(name)) {
          pMap.set(name, { name, amount: 0, count: 0, branches: {} });
        }
        const item = pMap.get(name);
        item.amount += Number(s.amount) || 0;
        item.count += 1;
        if (s.branch) {
          item.branches[s.branch] = (item.branches[s.branch] || 0) + (Number(s.amount) || 0);
        }
      });

      const rows = [...pMap.values()].sort((a, b) => b.amount - a.amount);
      return { branches, totalAmt, rows };
    }

    function exportProductMatrixCSV() {
  const { branches, totalAmt, rows } = getProductMatrixRows();
  const m = document.getElementById("fltMonth")?.value || "";
  const chk = typeof runMonthEndIntegrityCheck === "function"
    ? runMonthEndIntegrityCheck(m)
    : { orphanActiveCashCount: 0, orphanActiveMovesCount: 0, archivedSalesCount: 0, archivedSalesAmount: 0 };

  const headers = ["Бүтээгдэхүүн", ...branches, "Гүйлгээ", "Нийт дүн", "Эзлэх хувь"];
  const lines = [headers.join(",")];
  let totCnt = 0;

  rows.forEach(r => {
    const share = totalAmt > 0 ? ((r.amount / totalAmt) * 100).toFixed(1) : "0.0";
    totCnt += Number(r.count) || 0;
    lines.push([
      csvEscape(r.name),
      ...branches.map(b => r.branches[b] || 0),
      r.count,
      r.amount,
      csvEscape(`${share}%`),
    ].join(","));
  });

  lines.push([
    csvEscape("НИЙТ"),
    ...branches.map(b => rows.reduce((a, r) => a + (r.branches[b] || 0), 0)),
    totCnt,
    totalAmt,
    csvEscape("100.0%"),
  ].join(","));

  lines.push([
    `"ХЯНАЛТЫН МӨР (Архивлагдсан ${m || "Бүгд"})"`,
    ...branches.map((_, i) => i === 0 ? `"Өнчин касс:${chk.orphanActiveCashCount} / Бараа:${chk.orphanActiveMovesCount}"` : '""'),
    chk.archivedSalesCount,
    chk.archivedSalesAmount,
    '""'
  ].join(","));

  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `product_matrix_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

    function getCustomerReportRows() {
      const list = getFilteredSales(Boolean(state.reportOnlyReconciled));
      const cMap = new Map();
      list.forEach(s => {
        const cname = (s.customer || "Харилцагч").trim();
        if (!cMap.has(cname)) {
          cMap.set(cname, { name: cname, branches: new Set(), count: 0, amount: 0, paid: 0 });
        }
        const item = cMap.get(cname);
        if (s.branch) item.branches.add(s.branch);
        item.count += 1;
        item.amount += Number(s.amount) || 0;
        item.paid += Number(s.paid) || 0;
      });
      return [...cMap.values()]
        .map(c => ({ ...c, rem: Math.max(0, c.amount - c.paid) }))
        .sort((a, b) => b.rem - a.rem || b.amount - a.amount);
    }

    function exportCustomerReportCSV() {
  const cRows = getCustomerReportRows();
  const m = document.getElementById("fltMonth")?.value || "";
  const chk = typeof runMonthEndIntegrityCheck === "function"
    ? runMonthEndIntegrityCheck(m)
    : { orphanActiveCashCount: 0, orphanActiveMovesCount: 0, archivedSalesCount: 0, archivedSalesAmount: 0, archivedCashAmount: 0 };

  const totalSalesAmt = cRows.reduce((a, c) => a + (Number(c.amount) || 0), 0);
  const totalPaidAmt = cRows.reduce((a, c) => a + (Number(c.paid) || 0), 0);
  const totalRecAmt = cRows.reduce((a, c) => a + (Number(c.rem) || 0), 0);
  const totalCnt = cRows.reduce((a, c) => a + (Number(c.count) || 0), 0);

  const headers = ["Харилцагч", "Салбар", "Гүйлгээ", "Нийт борлуулалт", "Төлсөн дүн", "Үлдэгдэл авлага", "Авлагын хувь"];
  const lines = [headers.join(",")];

  cRows.forEach(c => {
    const share = totalRecAmt > 0 ? ((c.rem / totalRecAmt) * 100).toFixed(1) : "0.0";
    lines.push([
      csvEscape(c.name),
      csvEscape([...c.branches].join(", ")),
      c.count,
      c.amount,
      c.paid,
      c.rem,
      csvEscape(`${share}%`),
    ].join(","));
  });

  lines.push([
    csvEscape("НИЙТ"),
    csvEscape(""),
    totalCnt,
    totalSalesAmt,
    totalPaidAmt,
    totalRecAmt,
    csvEscape(`${totalRecAmt > 0 ? "100.0" : "0.0"}%`),
  ].join(","));

  lines.push([
    `"ХЯНАЛТЫН МӨР (Архивлагдсан ${m || "Бүгд"})"`,
    `"Өнчин касс:${chk.orphanActiveCashCount} / Бараа:${chk.orphanActiveMovesCount}"`,
    chk.archivedSalesCount,
    chk.archivedSalesAmount,
    chk.archivedCashAmount || 0,
    0,
    '""'
  ].join(","));

  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `customer_receivables_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

    function renderProductAndCustomerReports() {
      const repChk = document.getElementById("reportOnlyReconciled");
      if (repChk) repChk.checked = Boolean(state.reportOnlyReconciled);

      const { branches, totalAmt, rows: pRows } = getProductMatrixRows();

      document.getElementById("productMatrixHead").innerHTML = `
        <tr>
          <th>Бүтээгдэхүүн / Үйлчилгээ</th>
          ${branches.map(b => `<th class="right">${b}</th>`).join("")}
          <th class="right">Гүйлгээ</th>
          <th class="right">Нийт дүн (₮)</th>
          <th class="right">Эзлэх хувь</th>
        </tr>
      `;

      if (pRows.length === 0) {
        document.getElementById("productReportBody").innerHTML = `<tr><td colspan="${branches.length + 4}" class="muted">Бүтээгдэхүүний борлуулалтын өгөгдөл алга.</td></tr>`;
      } else {
        const totCnt = pRows.reduce((a, r) => a + r.count, 0);
        const bodyHtml = pRows.map(r => {
          const share = totalAmt > 0 ? (r.amount / totalAmt) * 100 : 0;
          return `
            <tr>
              <td><b>${r.name}</b></td>
              ${branches.map(b => `<td class="right">${fmtMoney(r.branches[b] || 0)}</td>`).join("")}
              <td class="right">${r.count}</td>
              <td class="right"><b>${fmtMoney(r.amount)}</b></td>
              <td class="right">${share.toFixed(1)}%</td>
            </tr>
          `;
        }).join("");

        const totalRowHtml = `
          <tr class="total-row">
            <td>НИЙТ</td>
            ${branches.map(b => {
              const bSum = pRows.reduce((a, r) => a + (r.branches[b] || 0), 0);
              return `<td class="right">${fmtMoney(bSum)}</td>`;
            }).join("")}
            <td class="right">${totCnt}</td>
            <td class="right">${fmtMoney(totalAmt)}</td>
            <td class="right">100.0%</td>
          </tr>
        `;
        document.getElementById("productReportBody").innerHTML = bodyHtml + totalRowHtml;
      }

      const threshold = Number(state.highRecThreshold) || 0;
      const thrInput = document.getElementById("highRecThresholdInput");
      if (thrInput && Number(thrInput.value) !== threshold) {
        thrInput.value = threshold;
      }

      const cRows = getCustomerReportRows();
      const totalRecAmt = cRows.reduce((a, c) => a + c.rem, 0);
      const highRecList = cRows.filter(c => threshold > 0 && c.rem >= threshold);
      const alertBox = document.getElementById("highReceivableAlert");

      if (highRecList.length > 0) {
        alertBox.style.display = "block";
        alertBox.innerHTML = `<b>Өндөр авлагын анхааруулга (${fmtMoney(threshold)}+):</b> ` +
          highRecList.map(c => `${c.name} (${fmtMoney(c.rem)})`).join(" • ");
      } else {
        alertBox.style.display = "none";
      }

      if (cRows.length === 0) {
        document.getElementById("customerReportBody").innerHTML = '<tr><td colspan="8" class="muted">Харилцагчийн гүйлгээ алга.</td></tr>';
      } else {
        const sumCnt = cRows.reduce((a, c) => a + c.count, 0);
        const sumSales = cRows.reduce((a, c) => a + c.amount, 0);
        const sumPaid = cRows.reduce((a, c) => a + c.paid, 0);

        const cHtml = cRows.map(c => {
          const recShare = totalRecAmt > 0 ? (c.rem / totalRecAmt) * 100 : 0;
          const isHigh = threshold > 0 && c.rem >= threshold;
          const statusBadge = c.rem === 0
            ? '<span class="badge b-ok">Тооцоо нийлсэн</span>'
            : isHigh
            ? '<span class="badge b-bad">Өндөр авлага</span>'
            : '<span class="badge b-warn">Авлагатай</span>';

          return `
            <tr>
              <td><b>${c.name}</b></td>
              <td>${[...c.branches].join(", ") || "—"}</td>
              <td class="right">${c.count}</td>
              <td class="right"><b>${fmtMoney(c.amount)}</b></td>
              <td class="right">${fmtMoney(c.paid)}</td>
              <td class="right"><b>${fmtMoney(c.rem)}</b></td>
              <td class="right">${recShare.toFixed(1)}%</td>
              <td>${statusBadge}</td>
            </tr>
          `;
        }).join("");

        const cTotalHtml = `
          <tr class="total-row">
            <td>НИЙТ</td>
            <td>—</td>
            <td class="right">${sumCnt}</td>
            <td class="right">${fmtMoney(sumSales)}</td>
            <td class="right">${fmtMoney(sumPaid)}</td>
            <td class="right">${fmtMoney(totalRecAmt)}</td>
            <td class="right">${totalRecAmt > 0 ? "100.0%" : "0.0%"}</td>
            <td>—</td>
          </tr>
        `;
        document.getElementById("customerReportBody").innerHTML = cHtml + cTotalHtml;
      }
    }

    function renderPayroll() {
      const m = document.getElementById("fltMonth").value || "2026-12";
      const lockedObj = state.payrollLockedMonths[m];
      const isLocked = Boolean(lockedObj);
      const isCashPaid = Boolean(state.payrollCashRecordedMonths && state.payrollCashRecordedMonths[m]);

      const lockBadge = document.getElementById("payrollLockBadge");
      const lockBtn = document.getElementById("btnLockPayroll");
      const payCashBtn = document.getElementById("btnPayPayrollCash");
      const unlockBtn = document.getElementById("btnUnlockPayroll");

      if (isLocked) {
        lockBadge.textContent = isCashPaid
          ? `${m} сар: Түгжигдсэн • Зарлагад бүртгэгдсэн`
          : `${m} сар: Баталгаажсан / Түгжигдсэн`;
        lockBadge.className = "badge b-ok";
        lockBtn.style.display = "none";
        payCashBtn.style.display = "inline-block";
        payCashBtn.disabled = isCashPaid;
        payCashBtn.textContent = isCashPaid ? "✓ Зарлагад бүртгэгдсэн" : "Цалинг зарлагад бүртгэх";
        unlockBtn.style.display = "inline-block";
      } else {
        lockBadge.textContent = `${m} сар: Ноорог төлөв`;
        lockBadge.className = "badge b-warn";
        lockBtn.style.display = "inline-block";
        payCashBtn.style.display = "none";
        unlockBtn.style.display = "none";
      }

      const rows = getCurrentMonthPayrollRows();
const mode = document.getElementById("payrollViewMode")?.value || "all";
const workMode = document.getElementById("payrollWorkDayMode")?.value || "fixed";
const fixedDays = Math.max(1, Number(document.getElementById("payrollFixedDays")?.value || 22));
const otMult = Math.max(1, Number(document.getElementById("payrollOtMult")?.value || 1.5));
const advRate = Math.min(100, Math.max(0, Number(document.getElementById("payrollAdvanceRate")?.value || 0))) / 100;

const monthVal = document.getElementById("fltMonth")?.value || "2026-12";
const [yStr, mStr] = monthVal.split("-");
const calDays = new Date(Number(yStr) || 2026, Number(mStr) || 12, 0).getDate();
const workDays = workMode === "calendar" ? calDays : fixedDays;

const enriched = rows.map(r => {
  const emp = (state.employees || []).find(e => e.name === r.name) || {};
  const otHours = Number(r.otHours ?? emp.otHours ?? 0);
const rawRate = emp.otRate ?? r.otRate;
const otMultEmp = rawRate !== undefined && rawRate !== "" && Number(rawRate) > 0
  ? (Number(rawRate) > 10 ? Number(rawRate) / 100 : Number(rawRate))
  : otMult;
const hourlyBase = Number(r.base || 0) / (workDays * 8);
const otPay = Math.round(otHours * hourlyBase * otMultEmp);
  const deduction = Number(r.deduction ?? emp.deduction ?? 0);
  const grossWithOt = Number(r.gross || 0) + otPay;
  const otTaxEst = Math.round(otPay * 0.215); // эсвэл доорх netWithOt-ийн яг татвартай уялдуулна
  const netWithOt = Math.max(0, Number(r.net || 0) + otPay - otTaxEst);
  const advancePay = Math.min(netWithOt, Math.round(Number(r.base || 0) * advRate));
  const finalPay = Math.max(0, netWithOt - advancePay - deduction);
  return {
    ...r,
    regNo: emp.regNo || r.regNo || "—",
    bankName: emp.bankName || r.bankName || "—",
    bankAccount: emp.bankAccount || r.bankAccount || "—",
    otHours,
    otRate: rawRate ?? "",
    otPay,
    deduction,
    grossWithOt,
    netWithOt,
    advancePay,
    finalPay
  };
});

document.getElementById("payrollBody").innerHTML = enriched.length === 0
  ? '<tr><td colspan="17" class="muted">Цалингийн бүртгэлд орсон хүн хараахан алга.</td></tr>'
  : enriched.map(r => `
      <tr class="${mode === "advance" ? "print-mode-advance" : mode === "final" ? "print-mode-final" : ""}">
        <td><b>${escapeHtmlAttr(r.name)}</b></td>
        <td>${escapeHtmlAttr(r.regNo)}</td>
        <td>${escapeHtmlAttr(r.bankName)}</td>
        <td>${escapeHtmlAttr(r.bankAccount)}</td>
        <td>${escapeHtmlAttr(r.branch)}</td>
        <td class="right">${fmtMoney(r.base)}</td>
        <td class="right">${fmtMoney(r.bonus)}</td>
        <td class="right"><input type="number" min="0" step="0.5" value="${escapeHtmlAttr(r.otHours)}" onchange="updatePayrollEmployeeField('${escapeHtmlAttr(r.name)}', 'otHours', this.value)" style="width:72px; text-align:right;" /></td>
        <td class="right"><input type="number" min="0" max="10" step="0.1" placeholder="${escapeHtmlAttr(otMult.toFixed(1))}" value="${escapeHtmlAttr(r.otRate ?? "")}" onchange="updatePayrollEmployeeField('${escapeHtmlAttr(r.name)}', 'otRate', this.value)" style="width:74px; text-align:right;" /></td>
        <td class="right">${fmtMoney(r.otPay)}</td>
        <td class="right"><b>${fmtMoney(r.grossWithOt)}</b></td>
        <td class="right">${fmtMoney(r.ndsh)}</td>
        <td class="right">${fmtMoney(r.hhoat)}</td>
        <td class="right"><input type="number" min="0" step="1000" value="${escapeHtmlAttr(r.deduction)}" onchange="updatePayrollEmployeeField('${escapeHtmlAttr(r.name)}', 'deduction', this.value)" style="width:96px; text-align:right;" /></td>
        <td class="right">${fmtMoney(r.advancePay)}</td>
        <td class="right"><b style="color:var(--success);">${fmtMoney(r.finalPay)}</b></td>
        <td class="right">${fmtMoney(r.net)}</td>
      </tr>
    `).join("");
          const payrollTable = document.getElementById("payrollBody")?.closest("table");
if (payrollTable) {
  payrollTable.classList.remove("payroll-mode-all", "payroll-mode-advance", "payroll-mode-final");
  payrollTable.classList.add(
    mode === "advance" ? "payroll-mode-advance" : mode === "final" ? "payroll-mode-final" : "payroll-mode-all"
  );

  const hideCols = (indices) => {
    payrollTable.querySelectorAll("tr").forEach(tr => {
      const cells = tr.children;
      for (let i = 0; i < cells.length; i++) {
        if (tr.parentElement?.tagName === "TBODY" && cells[i].hasAttribute("colspan")) continue;
        cells[i].style.display = indices.includes(i) ? "none" : "";
      }
    });
  };

  if (mode === "advance") {
    hideCols([11, 12, 13, 15, 16]);
  } else if (mode === "final") {
    hideCols([14, 16]);
  } else {
    hideCols([]);
  }
}

      const histEntries = Object.entries(state.payrollLockedMonths || {}).sort((a, b) => b[0].localeCompare(a[0]));
      document.getElementById("payrollHistoryBody").innerHTML = histEntries.length === 0
        ? '<tr><td colspan="7" class="muted">Түгжигдсэн сарын цалингийн түүх хараахан алга.</td></tr>'
        : histEntries.map(([monthKey, obj]) => {
            const mRows = Object.values(obj.rows || {});
            const sumGross = mRows.reduce((a, x) => a + (Number(x.gross) || 0), 0);
            const sumTax = mRows.reduce((a, x) => a + (Number(x.ndsh) || 0) + (Number(x.hhoat) || 0), 0);
            const sumNet = mRows.reduce((a, x) => a + (Number(x.net) || 0), 0);
            return `
              <tr>
                <td><b>${monthKey}</b></td>
                <td>${obj.lockedAt || "-"}</td>
                <td class="right">${mRows.length}</td>
                <td class="right">${fmtMoney(sumGross)}</td>
                <td class="right">${fmtMoney(sumTax)}</td>
                <td class="right"><b>${fmtMoney(sumNet)}</b></td>
                <td class="no-print">
                  <div class="row-actions">
                    <button class="btn-light btn-sm" onclick="inspectLockedMonth('${monthKey}')">Дэлгэрэнгүй</button>
                    <button class="btn-danger btn-sm guard-lockable" onclick="deleteLockedMonth('${monthKey}')">Устгах</button>
                  </div>
                </td>
              </tr>
            `;
          }).join("");

      const detailBox = document.getElementById("payrollHistoryDetail");
      if (inspectedHistoryMonth && state.payrollLockedMonths[inspectedHistoryMonth]) {
        const dObj = state.payrollLockedMonths[inspectedHistoryMonth];
        const dRows = Object.values(dObj.rows || {});
        detailBox.style.display = "block";
        detailBox.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <b>${inspectedHistoryMonth} сарын хадгалсан цалингийн дэлгэрэнгүй</b>
            <button class="btn-light btn-sm no-print" onclick="inspectLockedMonth('${inspectedHistoryMonth}')">Хаах</button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Хариуцсан хүн</th>
                <th>Салбар</th>
                <th class="right">Үндсэн</th>
                <th class="right">Урамшуулал</th>
                <th class="right">Нийт</th>
                <th class="right">НДШ + ХХОАТ</th>
                <th class="right">Гарт олгох</th>
              </tr>
            </thead>
            <tbody>
              ${dRows.map(x => `
                <tr>
                  <td><b>${x.name}</b></td>
                  <td>${x.branch}</td>
                  <td class="right">${fmtMoney(x.base)}</td>
                  <td class="right">${fmtMoney(x.bonus)}</td>
                  <td class="right">${fmtMoney(x.gross)}</td>
                  <td class="right">${fmtMoney((x.ndsh || 0) + (x.hhoat || 0))}</td>
                  <td class="right"><b>${fmtMoney(x.net)}</b></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        `;
      } else {
        detailBox.style.display = "none";
      }

      const people = getAllTrackedPeople();
      document.getElementById("empManageBody").innerHTML = people.length === 0
        ? '<tr><td colspan="5" class="muted">Хараахан хүн бүртгэгдээгүй байна. Дээрх талбарт нэр бичиж нэмнэ үү.</td></tr>'
        : people.map(emp => `
            <tr>
              <td><b>${escapeHtmlAttr(emp.name)}</b></td>
              <td>${escapeHtmlAttr(emp.branch || "—")}</td>
              <td class="right">
                <input type="number" value="${emp.baseSalary}" ${isLocked ? "disabled" : ""} onchange="updateEmpBaseSalaryByName('${emp.name.replace(/'/g, "\\'")}', this.value)" style="width:140px; text-align:right;" />
              </td>
              <td class="right">${fmtMoney(emp.monthlyTarget)}</td>
              <td><button class="btn-danger btn-sm guard-lockable" ${isLocked ? "disabled" : ""} onclick="deleteEmployeeByName('${emp.name.replace(/'/g, "\\'")}')">Устгах</button></td>
            </tr>
          `).join("");
      renderPayrollCloseCheckBanner();
    }

    function getFilteredCashTx() {
      const m = (document.getElementById("cashFltMonth") && document.getElementById("cashFltMonth").value) || "";
      const t = (document.getElementById("cashFltType") && document.getElementById("cashFltType").value) || "Бүгд";
      const acc = (document.getElementById("cashFltAccount") && document.getElementById("cashFltAccount").value) || "Бүгд";
      const q = ((document.getElementById("cashFltSearch") && document.getElementById("cashFltSearch").value) || "").trim().toLowerCase();

      return getActiveCashTx().filter(c => {
        if (m && c.date && !c.date.startsWith(m)) return false;
        if (t !== "Бүгд" && c.type !== t) return false;
        if (acc !== "Бүгд" && c.account !== acc) return false;
        if (q) {
          const hay = `${c.desc || ""} ${c.amount || ""} ${c.date || ""} ${c.account || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function exportCashCSV() {
      const rows = getFilteredCashTx();
      const headers = ["Огноо", "Төрөл", "Данс", "Тайлбар", "Дүн"];
      const lines = [headers.join(",")];
      rows.forEach(c => {
        lines.push([
          csvEscape(c.date),
    csvEscape(c.type),
    csvEscape(c.account),
    csvEscape(c.desc || ""),
    c.amount
        ].join(","));
      });
      const cashMonth = document.getElementById("cashFltMonth")?.value || document.getElementById("fltMonth")?.value || "";
const cashColCount = (lines[0] || "").split(",").length || 5;
lines.push(buildAuditCsvRow("ХЯНАЛТЫН МӨР", cashColCount, cashMonth));
      const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cash_bank_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }

    function renderCash() {
      const { cashBal, bankBal } = getAccountBalances();
      document.getElementById("cashOnlyBal").textContent = fmtMoney(cashBal);
      document.getElementById("bankOnlyBal").textContent = fmtMoney(bankBal);

      const selMonth = (document.getElementById("cashFltMonth") && document.getElementById("cashFltMonth").value)
        || document.getElementById("fltMonth").value
        || new Date().toISOString().slice(0, 7);

      const monthRows = getActiveCashTx().filter(c => c.date && c.date.startsWith(selMonth));
      const mInc = monthRows.filter(c => c.type === "Орлого").reduce((a, c) => a + (Number(c.amount) || 0), 0);
      const mExp = monthRows.filter(c => c.type === "Зарлага").reduce((a, c) => a + (Number(c.amount) || 0), 0);
      const mNet = mInc - mExp;

      document.getElementById("cashMonthIn").textContent = fmtMoney(mInc);
      document.getElementById("cashMonthOut").textContent = `${selMonth} зарлага: ${fmtMoney(mExp)}`;
      document.getElementById("cashMonthNet").textContent = fmtMoney(mNet);
      document.getElementById("cashMonthNet").style.color = mNet >= 0 ? "var(--success)" : "var(--danger)";

      const filteredCash = getFilteredCashTx();
      const fInc = filteredCash.filter(c => c.type === "Орлого").reduce((a, c) => a + (Number(c.amount) || 0), 0);
      const fExp = filteredCash.filter(c => c.type === "Зарлага").reduce((a, c) => a + (Number(c.amount) || 0), 0);
      document.getElementById("cashFilteredSummary").textContent =
        `Шүүсэн: ${fmtMoney(fInc - fExp)} (${filteredCash.length} гүйлгээ)`;

      document.getElementById("cashBody").innerHTML = filteredCash.length === 0
        ? '<tr><td colspan="6" class="muted">Шүүлтүүрт тохирох касс/банкны гүйлгээ алга.</td></tr>'
        : filteredCash.map(c => `
            <tr>
        <td>${escapeHtmlAttr(c.date)}</td>
        <td>${c.type === "Орлого" ? '<span class="badge b-ok">Орлого</span>' : '<span class="badge b-bad">Зарлага</span>'}</td>
        <td>${escapeHtmlAttr(c.account)}</td>
        <td>${escapeHtmlAttr(c.desc)}</td>
        <td class="right"><b>${fmtMoney(c.amount)}</b></td>
        <td class="no-print"><button class="btn-danger btn-sm guard-lockable" onclick="deleteCashTx('${escapeHtmlAttr(c.id)}')">Устгах</button></td>
            </tr>
          `).join("");
          updateSalesCashReconCards(mInc, selMonth);
       }

function updateSalesCashReconCards(cashIncOverride, monthOverride) {
  const monthEl = document.getElementById("cashFltMonth") || document.getElementById("fltMonth");
  const branchEl = document.getElementById("fltBranch");
  const targetMonth = monthOverride || (monthEl && monthEl.value ? monthEl.value : new Date().toISOString().slice(0, 7));
  const targetBranch = branchEl ? branchEl.value : "Бүх салбар";

  const salesList =
    (typeof getActiveSalesTx === "function" && getActiveSalesTx()) ||
    (typeof getActiveSales === "function" && getActiveSales()) ||
    (typeof state !== "undefined" && Array.isArray(state.salesTx) && state.salesTx) ||
    (typeof state !== "undefined" && Array.isArray(state.sales) && state.sales) ||
    window.salesTx ||
    window.sales ||
    [];

  const cashList =
    (typeof getActiveCashTx === "function" && getActiveCashTx()) ||
    (typeof state !== "undefined" && Array.isArray(state.cashTx) && state.cashTx) ||
    window.cashTx || [];

  let salesCashBank = 0;
  let salesCredit = 0;
  let creditPaidInMonth = 0;
  const linkedCashIds = new Set();

  cashList.forEach(c => {
    if (c.type !== "Орлого") return;
    if (targetMonth && !String(c.date || "").startsWith(targetMonth)) return;
    if (targetBranch && targetBranch !== "Бүх салбар" && c.branch && c.branch !== targetBranch) return;
    if (c.sourceSaleId) linkedCashIds.add(String(c.sourceSaleId));
  });

  salesList.forEach(s => {
    const amt = Number(s.amount ?? s.total ?? 0) || 0;
    const pay = String(s.payType || s.paymentType || "");
    const inScope =
      (!targetMonth || String(s.date || "").startsWith(targetMonth)) &&
      (!targetBranch || targetBranch === "Бүх салбар" || !s.branch || s.branch === targetBranch);

    if (inScope) {
      if (/зээл/i.test(pay)) {
        salesCredit += amt;
      } else {
        salesCashBank += amt;
      }
    }

    const logs = Array.isArray(s.paymentLogs) ? s.paymentLogs : [];
    logs.forEach(l => {
      const lDate = String(l?.date || s.date || "");
      if (targetMonth && !lDate.startsWith(targetMonth)) return;
      if (targetBranch && targetBranch !== "Бүх салбар" && s.branch && s.branch !== targetBranch) return;
      creditPaidInMonth += Number(l?.amount || 0) || 0;
    });
  });

  const otherCashIn = cashList.reduce((sum, c) => {
    if (c.type !== "Орлого") return sum;
    if (targetMonth && !String(c.date || "").startsWith(targetMonth)) return sum;
    if (targetBranch && targetBranch !== "Бүх салбар" && c.branch && c.branch !== targetBranch) return sum;
    const hasLinkedSale = c.sourceSaleId && salesList.some(s => String(s.id) === String(c.sourceSaleId));
    if (hasLinkedSale) return sum;
    return sum + (Number(c.amount || 0) || 0);
  }, 0);

  const cashIncome = (typeof cashIncOverride === "number")
    ? cashIncOverride
    : cashList.reduce((sum, c) => {
        if (c.type !== "Орлого") return sum;
        if (targetMonth && !String(c.date || "").startsWith(targetMonth)) return sum;
        if (targetBranch && targetBranch !== "Бүх салбар" && c.branch && c.branch !== targetBranch) return sum;
        return sum + (Number(c.amount || 0) || 0);
      }, 0);

  const diff = salesCashBank - cashIncome;
  const fmt = n => (typeof fmtMoney === "function" ? fmtMoney(n) : Math.round(n).toLocaleString("en-US") + " ₮");

  const salesEl = document.getElementById("reconSalesTotal");
  const creditEl = document.getElementById("reconSalesCreditNote");
  const incomeEl = document.getElementById("reconCashIncomeTotal");
  const diffEl = document.getElementById("reconDiffTotal");
  const statusEl = document.getElementById("reconDiffStatus");
  const hintBar = document.getElementById("reconAiHintBar");
  const hintText = document.getElementById("reconAiHintText");
  const copyBtn = document.getElementById("reconCopyHintBtn");

  if (salesEl) salesEl.textContent = fmt(salesCashBank);
  if (creditEl) creditEl.textContent = `Зээлийн борлуулалт (1201): ${fmt(salesCredit)}`;
  if (incomeEl) incomeEl.textContent = fmt(cashIncome);
  if (diffEl) {
    diffEl.textContent = fmt(diff);
    diffEl.style.color = diff === 0 ? "var(--success, #15803d)" : "var(--danger, #b91c1c)";
  }

  let hintMsg = "";
  if (diff === 0) {
    if (statusEl) {
      statusEl.textContent = "Тулсан ✓";
      statusEl.style.color = "var(--success, #15803d)";
    }
    hintMsg = `${targetMonth} сарын бэлэн/банкны борлуулалт ба касс/банкны орлого яг тулсан байна.`;
    if (hintBar) hintBar.style.background = "#f0fdf4";
    if (copyBtn) copyBtn.style.display = "none";
  } else {
    const absDiff = Math.abs(diff);
    const tips = [];
    if (salesCredit > 0 && Math.abs(absDiff - salesCredit) < 10) {
      tips.push("зөрүү нь зээлийн борлуулалттай (1201) тэнцэж байна");
    }
    if (salesCashBank > 0 && Math.abs(absDiff - (salesCashBank * 0.1)) < Math.max(100, salesCashBank * 0.005)) {
      tips.push("НӨАТ-ын 10%-ийн зөрүүтэй ойролцоо байна");
    }
    if (diff > 0) {
      if (statusEl) {
        statusEl.textContent = "Касс/банканд бүртгэгдээгүй орлого байна";
        statusEl.style.color = "var(--danger, #b91c1c)";
      }
      hintMsg = `Касс/банканд ${fmt(diff)} дутуу байна.` + (tips.length ? ` Магадлалтай шалтгаан: ${tips.join("; ")}.` : " Борлуулалтын төлбөр бүр орлогын гүйлгээнд орсон эсэх, эсвэл шимтгэл суутгасан эсэхийг шалгана уу.");
    } else {
      if (statusEl) {
        statusEl.textContent = "Касс/банканд илүү орлого бүртгэгдсэн";
        statusEl.style.color = "#b45309";
      }
      hintMsg = `Касс/банканд ${fmt(absDiff)} илүү байна.` + (tips.length ? ` Магадлалтай шалтгаан: ${tips.join("; ")}.` : " Өөр орлого (жишээ нь түрээс, авлагын эргэн төлөлт) эсвэл давхар гүйлгээ байгаа эсэхийг шалгана уу.");
    }
    if (hintBar) hintBar.style.background = "#fef2f2";
    if (copyBtn) copyBtn.style.display = "inline-flex";
  }

 const explainedInflow = creditPaidInMonth + otherCashIn;
  const residualDiff = diff + explainedInflow;
      if (diff !== 0 && residualDiff === 0) {
    hintMsg =
      `Тулгагдлаа ✓ ${fmt(Math.abs(diff))} зөрүү нь авлагын төлөлт ` +
      `(${fmt(creditPaidInMonth)}) ба бусад орлогоор (${fmt(otherCashIn)}) бүрэн таарч байна.`;
    if (hintBar) {
      hintBar.style.background = "#f0fdf4";
      hintBar.style.borderColor = "#bbf7d0";
    }
    if (copyBtn) copyBtn.style.display = "none";
  } else if (residualDiff !== 0) {
    hintMsg +=
      ` (Авлагын төлөлт: ${fmt(creditPaidInMonth)}, бусад орлого: ${fmt(otherCashIn)}, ` +
      `тайлбарлагдаагүй үлдэгдэл: ${fmt(residualDiff)})`;
    if (hintBar) {
      hintBar.style.background = "#fef2f2";
      hintBar.style.borderColor = "#fecaca";
    }
    if (copyBtn) copyBtn.style.display = "inline-flex";
  }
      if (hintText) hintText.textContent = `Ухаалаг тулгалт: ${hintMsg}`;

  const creditChip = document.getElementById("reconCreditPaidChip");
  const otherChip = document.getElementById("reconOtherIncomeChip");
  const resChip = document.getElementById("reconResidualChip");

  if (creditChip) creditChip.textContent = `Авлагын төлөлт: ${fmt(creditPaidInMonth)}`;
  if (otherChip) otherChip.textContent = `Бусад орлого: ${fmt(otherCashIn)}`;
  if (resChip) {
    resChip.textContent = residualDiff === 0
      ? "Үлдсэн зөрүү: 0 ₮ (Тайлбарлагдсан ✓)"
      : `Үлдсэн зөрүү: ${fmt(residualDiff)}`;
    resChip.style.background = residualDiff === 0 ? "#f0fdf4" : "#fef2f2";
    resChip.style.color = residualDiff === 0 ? "#15803d" : "#b91c1c";
    resChip.style.borderColor = residualDiff === 0 ? "#bbf7d0" : "#fecaca";
  }

  window.__lastReconBreakdown = {
    rawDiff: diff,
    creditPaidInMonth,
    otherCashIn,
    explainedInflow,
    residualDiff
  };

  window.__lastReconSummaryText =
    `[${targetMonth}] Тулгалтын хураангуй\n` +
    `- Борлуулалт (Бэлэн+Банк): ${fmt(salesCashBank)}\n` +
    `- Зээлийн борлуулалт (1201): ${fmt(salesCredit)}\n` +
    `- Касс/Банкны орлого: ${fmt(cashIncome)}\n` +
    `- Зөрүү: ${fmt(diff)}\n` +
    `- Авлагын төлөлт: ${fmt(creditPaidInMonth)}\n` +
    `- Бусад орлого: ${fmt(otherCashIn)}\n` +
    `- Үлдсэн зөрүү: ${fmt(residualDiff)}\n` +
    `- Дүгнэлт: ${hintMsg}`;
}

function copyReconHint() {
  if (!window.__lastReconSummaryText) return;
  navigator.clipboard?.writeText(window.__lastReconSummaryText).then(() => {
    const btn = document.getElementById("reconCopyHintBtn");
    if (!btn) return;
    const old = btn.textContent;
    btn.textContent = "Хуулсан ✓";
    setTimeout(() => { btn.textContent = old; }, 1500);
  });
}
    function ensureInventoryState() {
      if (!Array.isArray(state.inventoryProducts)) state.inventoryProducts = [];
      if (!Array.isArray(state.inventoryMovements)) state.inventoryMovements = [];
      if (!state.inventorySettings || typeof state.inventorySettings !== "object") {
        state.inventorySettings = { defaultMinStock: 5, showCostToBranch: false };
      }
    }

    function canViewInvCost() {
      ensureInventoryState();
      if (!isBranchRestrictedUser() && isAdminRoleUser()) return true;
      return Boolean(state.inventorySettings.showCostToBranch);
    }

    function getInvAllowedBranches() {
      if (isBranchRestrictedUser() && currentAssignedBranch) {
        return [currentAssignedBranch];
      }
      const list = getVisibleBranches();
      return list.length > 0 ? list : ["Үндсэн салбар"];
    }

    function recordSaleInventoryMovement(saleTx) {
      ensureInventoryState();
      const prodName = String(saleTx.product || "").trim();
      const qty = Math.abs(Number(saleTx.qty) || 1);
      if (!prodName || qty <= 0) return;

      let prod = (state.inventoryProducts || []).find(
      p =>
        p &&
        !p.deletedAt &&
        p.archived !== true &&
        (
          (saleTx.productId && String(p.id) === String(saleTx.productId)) ||
          String(p.name || "").trim().toLowerCase() === prodName.toLowerCase()
        )
    );
    if (!prod) {
      return;
    }

      state.inventoryMovements.unshift({
        id: "mov_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        date: saleTx.date || new Date().toISOString().slice(0, 10),
        branch: saleTx.branch || "Үндсэн салбар",
        productId: prod.id,
        type: "SALE",
        qty: -qty,
        unitPrice: Math.round((Number(saleTx.amount) || 0) / qty),
        refSaleId: saleTx.id,
        note: `${saleTx.doc || ""} • ${saleTx.customer || ""}`.trim()
      });
    }

    // Exactly one active inventory movement per sale; original movement ID is retained.
    function reconcileSaleInventoryMovement(sale) {
      ensureInventoryState();
      if (!sale || isSoftDeletedTx(sale)) return;
      const name = String(sale.product || "").trim();
      const quantity = Number(sale.qty);
      if (!name || !Number.isFinite(quantity) || quantity <= 0) return;
      const movements = state.inventoryMovements.filter(m => m.refSaleId === sale.id && !isSoftDeletedTx(m));
      let product = state.inventoryProducts.find(p => String(p.name || "").trim().toLowerCase() === name.toLowerCase());
      if (!product) {
        product = { id: "prod_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
          sku: "", name, unit: "ш", costPrice: 0,
          salePrice: Math.round((Number(sale.amount) || 0) / quantity),
          minStock: state.inventorySettings.defaultMinStock ?? 5 };
        state.inventoryProducts.push(product);
      }
      let movement = movements[0];
      if (!movement) {
        movement = { id: "mov_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
          refSaleId: sale.id, type: "SALE" };
        state.inventoryMovements.unshift(movement);
      }
      Object.assign(movement, {
        date: sale.date, branch: sale.branch || "Үндсэн салбар", productId: product.id,
        type: "SALE", qty: -quantity, unitPrice: Math.round((Number(sale.amount) || 0) / quantity),
        note: `${sale.doc || ""} • ${sale.customer || ""}`.trim()
      });
      // Legacy duplicate deductions for the same sale are inactive, but retained for audit.
      movements.slice(1).forEach(m => applySoftDeleteMeta(m, "Давхар борлуулалтын хөдөлгөөн", "dedup_" + sale.id,
        new Date().toISOString(), getCurrentActorLabel()));
    }

    // Disconnect a deleted or modified sale without removing the original bank statement.
    function detachSaleStatementMatches(saleId) {
      let changed = 0;
      (state.statementLines || []).forEach(st => {
        if (st.matchedSaleId !== saleId) return;
        st.previousSaleMatch = { saleId, status: st.status, matchedDoc: st.matchedDoc,
          computedDiffFee: st.computedDiffFee };
        st.matchedSaleId = "";
        st.matchedDoc = "";
        st.status = "UNMATCHED";
        st.computedDiffFee = 0;
        changed++;
      });
      const sale = (state.salesTx || []).find(x => x.id === saleId);
      if (sale) {
        sale.reconciled = false;
        sale.matchedFee = 0;
        sale.reconReason = "Дахин тулгах шаардлагатай";
      }
      return changed;
    }

    function setInvStatusFilter(val) {
      const el = document.getElementById("invStatusFilter");
      if (el) el.value = val;
      renderInventory();
    }

    function toggleInvShowCostToBranch(checked) {
      ensureInventoryState();
      state.inventorySettings.showCostToBranch = Boolean(checked);
      saveState();
      renderInventory();
    }

    function updateInvDefaultMinStock(val) {
      ensureInventoryState();
      state.inventorySettings.defaultMinStock = Math.max(0, Number(val) || 0);
      saveState();
      renderInventory();
    }

    function populateInvBranchFilter() {
      const sel = document.getElementById("invBranchFilter");
      if (!sel) return;
      const allowed = typeof getInvAllowedBranches === "function" ? getInvAllowedBranches() : [];
      const prev = sel.value;
      const isNotCenter = (b) => b && b.toLowerCase() !== "төв";
      const list = Array.from(new Set(
        [
          ...(Array.isArray(allowed) ? allowed : []),
          ...(Array.isArray(state.branches) ? state.branches : []),
          ...(Array.isArray(state.inventoryMovements) ? state.inventoryMovements.map(m => m.branch) : [])
        ]
          .map(b => (b && typeof b === "object" ? (b.name ?? b.branch ?? "") : b))
          .map(b => String(b ?? "").trim())
          .filter(isNotCenter)
      ));
      const opts = ['<option value="ALL">Бүх салбар</option>'];
      list.forEach(b => opts.push(`<option value="${escapeHtmlAttr(b)}">${escapeHtmlAttr(b)}</option>`));
      sel.innerHTML = opts.join("");
      if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
    }

function renderInvBranchChipsAndRows(defaults = {}) {
  const chipsEl = document.getElementById("invBranchChips");
  const rowsEl = document.getElementById("invBranchRows");
  if (!chipsEl || !rowsEl) return;

  const esc = (v) =>
    typeof escapeHtmlAttr === "function"
      ? escapeHtmlAttr(v)
      : String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

 chipsEl.innerHTML = "";

  rowsEl.innerHTML = invSelectedBranches.map((br, i) => {
    const prevStock = document.getElementById(`invBranchStock_${i}`)?.value ?? defaults[br]?.stock ?? "";
    const prevPrice = document.getElementById(`invBranchPrice_${i}`)?.value ?? defaults[br]?.price ?? "";
    return `
      <div style="display:grid; grid-template-columns:1.2fr 1fr 1fr auto; gap:6px; align-items:center; margin-bottom:6px;">
        <strong style="font-size:13px;">${esc(br)}</strong>
        <input type="number" id="invBranchStock_${i}" min="0" step="any" placeholder="Үлдэгдэл" value="${esc(prevStock)}" oninput="recalcInvModalTotalStock()" />
        <input type="number" id="invBranchPrice_${i}" min="0" step="any" placeholder="Зарах үнэ (₮)" value="${esc(prevPrice)}" />
        ${i === 0 && invSelectedBranches.length > 1
          ? '<button type="button" onclick="copyFirstInvBranchConfig()" style="font-size:12px; padding:4px 8px;">Бүгдэд хуулах</button>'
          : '<span></span>'}
      </div>
    `;
  }).join("");
}

function addInvBranchTag(rawName) {
  const name = String(rawName || "").trim();
  if (!name) return;
  if (typeof ensureBranchRecord === "function") ensureBranchRecord(name);
  const exists = invSelectedBranches.some(b => b.toLowerCase() === name.toLowerCase());
  if (!exists) {
    invSelectedBranches.push(name);
    renderInvBranchChipsAndRows();
  }
  const inp = document.getElementById("invBranchInput");
  if (inp) inp.value = "";
}

function removeInvBranch(idx) {
  invSelectedBranches.splice(idx, 1);
  renderInvBranchChipsAndRows();
}

function copyFirstInvBranchConfig() {
  const stock0 = document.getElementById("invBranchStock_0")?.value ?? "";
  const price0 = document.getElementById("invBranchPrice_0")?.value ?? "";
  invSelectedBranches.forEach((_, i) => {
    if (i === 0) return;
    const sEl = document.getElementById(`invBranchStock_${i}`);
    const pEl = document.getElementById(`invBranchPrice_${i}`);
    if (sEl && stock0 !== "") sEl.value = stock0;
    if (pEl && price0 !== "") pEl.value = price0;
  });
}

function bindInvBranchInput() {
  const inp = document.getElementById("invBranchInput");
  if (!inp || inp.dataset.tagBound === "1") return;
  inp.dataset.tagBound = "1";
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addInvBranchTag(inp.value);
    } else if (e.key === "Backspace" && !inp.value && invSelectedBranches.length > 0) {
      invSelectedBranches.pop();
      renderInvBranchChipsAndRows();
    }
  });
}
    function openInvProductModal(prodId = "") {
      ensureInventoryState();
      const p = prodId ? state.inventoryProducts.find(x => x.id === prodId) : null;
      document.getElementById("invProdModalTitle").textContent = p ? "Бараа засах" : "Шинэ бараа бүртгэх";
      document.getElementById("invProdId").value = p ? p.id : "";
      document.getElementById("invProdSku").value = p ? (p.sku || "") : "";
      document.getElementById("invProdName").value = p ? (p.name || "") : "";
      document.getElementById("invProdUnit").value = p ? (p.unit || "ш") : "ш";
     document.getElementById("invProdCost").value = p ? (Number(p.costPrice) || 0) : "";
      document.getElementById("invProdPrice").value = p ? (Number(p.salePrice) || 0) : "";
      document.getElementById("invProdMinStock").value = p && p.minStock !== undefined && p.minStock !== null ? p.minStock : "";
      const initQtyEl = document.getElementById("invProdInitQty");
      if (initQtyEl) initQtyEl.value = "";
      const totalEl = document.getElementById("invBranchTotalStock");
      if (totalEl) totalEl.textContent = "0";
      const existingBranches = Array.isArray(p?.branches) && p.branches.length
        ? [...p.branches]
        : Object.keys(p?.branchConfig || {});
      invSelectedBranches = existingBranches;
          const multiToggle = document.getElementById("invMultiBranchToggle");
      const hasMulti = existingBranches.length > 0;
      if (multiToggle) multiToggle.checked = hasMulti;
      toggleInvMultiBranchMode(hasMulti);
      renderInvBranchChipsAndRows(p?.branchConfig || {});
      bindInvBranchInput();
      ["invProdCost", "invProdPrice", "invProdMinStock", "invProdInitQty"].forEach((inpId) => {
        const el = document.getElementById(inpId);
        if (!el || el.dataset.zeroCleanBound === "1") return;
        el.dataset.zeroCleanBound = "1";
        el.addEventListener("focus", () => {
          if (el.value === "0") el.value = "";
        });
        el.addEventListener("input", () => {
          if (el.value.length > 1 && /^0\d/.test(el.value)) {
            el.value = el.value.replace(/^0+/, "");
          }
          if (inpId === "invProdInitQty" && totalEl && (!invSelectedBranches || invSelectedBranches.length === 0)) {
            totalEl.textContent = String(Math.max(0, Number(el.value) || 0));
          }
        });
      });
      document.getElementById("invProductModal").style.display = "flex";
      }

    function closeInvProductModal() {
      document.getElementById("invProductModal").style.display = "none";
    }
    function recalcInvModalTotalStock() {
      const totalEl = document.getElementById("invBranchTotalStock");
      if (!totalEl) return;
      const multiEnabled = Boolean(document.getElementById("invMultiBranchToggle")?.checked);
      if (multiEnabled && Array.isArray(invSelectedBranches) && invSelectedBranches.length > 0) {
        const sum = invSelectedBranches.reduce((acc, _br, idx) => {
          const val = Number(document.getElementById(`invBranchStock_${idx}`)?.value);
          return acc + (Number.isFinite(val) && val > 0 ? val : 0);
        }, 0);
        totalEl.textContent = String(sum);
      } else {
        const initVal = Number(document.getElementById("invProdInitQty")?.value);
        totalEl.textContent = String(Number.isFinite(initVal) && initVal > 0 ? initVal : 0);
      }
    }
    function toggleInvMultiBranchMode(checked) {
      const sec = document.getElementById("invMultiBranchSection");
      if (sec) sec.style.display = checked ? "block" : "none";
      if (checked) {
        bindInvBranchInput();
       renderInvBranchChipsAndRows();
      }
      recalcInvModalTotalStock();
    }
    function saveInvProduct() {
      ensureInventoryState();
      const id = document.getElementById("invProdId").value;
      const sku = document.getElementById("invProdSku").value.trim();
      const name = document.getElementById("invProdName").value.trim();
      const unit = document.getElementById("invProdUnit").value.trim() || "ш";
      const initQtyInput = Math.max(0, Number(document.getElementById("invProdInitQty")?.value) || 0);
      const costPrice = Math.max(0, Number(document.getElementById("invProdCost").value) || 0);
      const salePrice = Math.max(0, Number(document.getElementById("invProdPrice").value) || 0);
      const minRaw = document.getElementById("invProdMinStock").value;
      const minStock = minRaw === "" ? null : Math.max(0, Number(minRaw) || 0);

      if (!name) {
        showToast("Барааны нэрийг оруулна уу.");
        return;
      }
const pendingBranchInput = (document.getElementById("invBranchInput")?.value || "").trim();
      if (pendingBranchInput && typeof addInvBranchTag === "function") {
        addInvBranchTag(pendingBranchInput);
      }

      const fallbackBranch =
        (Array.isArray(state.branches) &&
          state.branches
            .map(b => (b && typeof b === "object" ? (b.name ?? b.branch ?? "") : b))
            .map(b => String(b ?? "").trim())
            .find(b => b && b.toLowerCase() !== "төв")) ||
        "Агуулах";

      const multiEnabled = Boolean(document.getElementById("invMultiBranchToggle")?.checked);
      const isSingleMode = !multiEnabled || !Array.isArray(invSelectedBranches) || invSelectedBranches.length === 0;
      const branches = isSingleMode ? [fallbackBranch] : [...invSelectedBranches];

      const branchConfig = {};
      branches.forEach((br, idx) => {
        const stockVal = isSingleMode
        ? initQtyInput
        : Number(document.getElementById(`invBranchStock_${idx}`)?.value);
        const priceVal = Number(document.getElementById(`invBranchPrice_${idx}`)?.value);
        branchConfig[br] = {
          stock: Number.isFinite(stockVal) && stockVal >= 0 ? stockVal : 0,
          price: Number.isFinite(priceVal) && priceVal > 0 ? priceVal : salePrice,
          active: true
        };
      });
      if (id) {
        const p = state.inventoryProducts.find(x => x.id === id);
        if (p) {
          p.sku = sku;
          p.name = name;
          p.unit = unit;
          if (canViewInvCost()) p.costPrice = costPrice;
          p.salePrice = salePrice;
          p.minStock = minStock;
          p.branches = branches;
          p.branchConfig = branchConfig;
        }
        showToast("Барааны мэдээлэл шинэчлэгдлээ.");
      } else {
            const newProdId = "prod_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      state.inventoryProducts.push({
        id: newProdId,
        sku,
        name,
        unit,
        costPrice,
        salePrice,
        minStock,
        branches,
        branchConfig
      });

      const todayStr = new Date().toISOString().slice(0, 10);
      branches.forEach((br) => {
        const initStock = Number(branchConfig[br]?.stock) || 0;
        const initPrice = Number(branchConfig[br]?.price) || salePrice;
        if (initStock > 0) {
          state.inventoryMovements.unshift({
            id: "mov_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
            date: todayStr,
            branch: br,
            productId: newProdId,
            type: "IN",
            qty: initStock,
            unitPrice: costPrice || initPrice,
            note: "Эхний үлдэгдэл (Бараа бүртгэл)"
          });
        }
      });

      }

      closeInvProductModal();
      populateSelects();
      saveState();
      renderInventory();
    }

    function openInvMovementModal(type = "IN", prodId = "") {
      ensureInventoryState();
      if (state.inventoryProducts.length === 0) {
        showToast("Эхлээд бараа бүртгэнэ үү.");
        openInvProductModal();
        return;
      }
      document.getElementById("invMovDate").value = new Date().toISOString().slice(0, 10);
      document.getElementById("invMovType").value = type;
     const brInp = document.getElementById("invMovBranch");
      const activeProdId = prodId || state.inventoryProducts[0]?.id || "";
      const selectedProd = state.inventoryProducts.find(p => p.id === activeProdId);
      const prodBranches = typeof getInventoryBranchOptions === "function"
        ? getInventoryBranchOptions(selectedProd?.name || "")
        : [];
      const fallbackBranches = typeof getInvAllowedBranches === "function"
        ? getInvAllowedBranches()
        : [];
      const branchList = [...new Set((prodBranches.length ? prodBranches : fallbackBranches).filter(Boolean))];

      if (brInp && brInp.tagName === "SELECT") {
        if (isBranchRestrictedUser()) {
          brInp.innerHTML = `<option value="${escapeHtmlAttr(currentAssignedBranch)}">${escapeHtmlAttr(currentAssignedBranch)}</option>`;
          brInp.value = currentAssignedBranch;
          brInp.disabled = true;
        } else {
          brInp.innerHTML = branchList
            .map(b => `<option value="${escapeHtmlAttr(b)}">${escapeHtmlAttr(b)}</option>`)
            .join("");
          brInp.value = branchList[0] || "";
          brInp.disabled = false;
        }
      } else if (brInp) {
        brInp.value = isBranchRestrictedUser() ? currentAssignedBranch : (branchList[0] || "Үндсэн салбар");
        brInp.readOnly = isBranchRestrictedUser();
      }

      const sel = document.getElementById("invMovProduct");
      sel.innerHTML = state.inventoryProducts.map(p =>
        `<option value="${escapeHtmlAttr(p.id)}" ${p.id === prodId ? "selected" : ""}>${escapeHtmlAttr(p.sku ? p.sku + " — " : "")}${escapeHtmlAttr(p.name)}</option>`
      ).join("");

      document.getElementById("invMovQty").value = "";
      document.getElementById("invMovUnitPrice").value = "0";
      document.getElementById("invMovNote").value = type === "IN" ? "Орлого / Эхний үлдэгдэл" : "";
      document.getElementById("invMovementModal").style.display = "flex";
    }

    function closeInvMovementModal() {
      document.getElementById("invMovementModal").style.display = "none";
    }

    function saveInvMovement() {
      ensureInventoryState();
      const date = document.getElementById("invMovDate").value || new Date().toISOString().slice(0, 10);
      const type = document.getElementById("invMovType").value;
      const branch = ensureBranchRecord(isBranchRestrictedUser() ? currentAssignedBranch : document.getElementById("invMovBranch").value.trim()) || "Үндсэн салбар";
      const productId = document.getElementById("invMovProduct").value;
      const rawQty = Number(document.getElementById("invMovQty").value);
      const unitPrice = Number(document.getElementById("invMovUnitPrice").value) || 0;
      const note = document.getElementById("invMovNote").value.trim();

      if (!productId || !rawQty || isNaN(rawQty)) {
        showToast("Бараа болон тоо хэмжээг зөв оруулна уу.");
        return;
      }

      if (!Number.isFinite(rawQty) || !Number.isFinite(unitPrice) || unitPrice < 0) {
        showToast("Тоо хэмжээ, нэгж үнийг зөв оруулна уу.");
        return;
      }
      let signedQty = rawQty;
      if (type === "IN" || type === "RETURN") signedQty = Math.abs(rawQty);
      else if (type === "OUT") signedQty = -Math.abs(rawQty);
      if (signedQty < 0 && currentInventoryBalance(productId, branch) + signedQty < 0) {
        showToast("Үлдэгдэл хүрэлцэхгүй байна. Хорогдлын тоо хэмжээг шалгана уу.");
        return;
      }

      state.inventoryMovements.unshift({
        id: "mov_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        date,
        branch,
        productId,
        type,
        qty: signedQty,
        unitPrice,
        note
      });

      closeInvMovementModal();
      populateSelects();
      saveState();
      renderInventory();
      showToast("Барааны хөдөлгөөн бүртгэгдлээ.");
    }

    function openInvTransferModal() {
      ensureInventoryState();
      if (state.inventoryProducts.length === 0) {
        showToast("Эхлээд бараа бүртгэнэ үү.");
        return;
      }
     const trProdEl = document.getElementById("invTrProduct");
      const activeProd = state.inventoryProducts[0];
      trProdEl.innerHTML = state.inventoryProducts.map(p =>
        `<option value="${escapeHtmlAttr(p.id)}">${escapeHtmlAttr(p.sku ? p.sku + " - " : "")}${escapeHtmlAttr(p.name)}</option>`
      ).join("");

      const prodBranches = typeof getInventoryBranchOptions === "function"
        ? getInventoryBranchOptions(activeProd?.name || "")
        : [];
      const fallbackBranches = typeof getInvAllowedBranches === "function"
        ? getInvAllowedBranches()
        : [];
      const branchList = [...new Set((prodBranches.length ? prodBranches : fallbackBranches).filter(Boolean))];

      const fromEl = document.getElementById("invTrFrom");
      const toEl = document.getElementById("invTrTo");
      const optsHtml = branchList
        .map(b => `<option value="${escapeHtmlAttr(b)}">${escapeHtmlAttr(b)}</option>`)
        .join("");

      if (fromEl && fromEl.tagName === "SELECT") {
        fromEl.innerHTML = optsHtml;
        fromEl.value = branchList[0] || "";
      } else if (fromEl) {
        fromEl.value = branchList[0] || "";
      }

      if (toEl && toEl.tagName === "SELECT") {
        toEl.innerHTML = optsHtml;
        toEl.value = branchList[1] || branchList[0] || "";
      } else if (toEl) {
        toEl.value = branchList[1] || branchList[0] || "";
      }

      document.getElementById("invTrQty").value = "";
      document.getElementById("invTrNote").value = "";
      document.getElementById("invTransferModal").style.display = "flex";
    }

    function closeInvTransferModal() {
      document.getElementById("invTransferModal").style.display = "none";
    }

    function currentInventoryBalance(productId, branch) {
      return getActiveInventoryMovements()
        .filter(m => m.productId === productId && m.branch === branch)
        .reduce((sum, m) => sum + (Number(m.qty) || 0), 0);
    }

    function saveInvTransfer() {
      ensureInventoryState();
      const productId = document.getElementById("invTrProduct").value;
      const fromBranch = ensureBranchRecord(document.getElementById("invTrFrom").value.trim());
      const toBranch = ensureBranchRecord(document.getElementById("invTrTo").value.trim());
      const qty = Math.abs(Number(document.getElementById("invTrQty").value) || 0);
      const note = document.getElementById("invTrNote").value.trim() || `Шилжүүлэг: ${fromBranch} → ${toBranch}`;
      const today = new Date().toLocaleDateString("en-CA");

      if (!fromBranch || !toBranch || fromBranch === toBranch) {
        showToast("Өөр хоёр салбар сонгоно уу.");
        return;
      }
      if (!productId || !Number.isFinite(qty) || qty <= 0) {
        showToast("Бараа болон шилжүүлэх тоо хэмжээг зөв сонгоно уу.");
        return;
      }
      if (currentInventoryBalance(productId, fromBranch) < qty) {
        showToast("Шилжүүлэх салбарын үлдэгдэл хүрэлцэхгүй байна.");
        return;
      }

      const trId = "tr_" + Date.now();
      state.inventoryMovements.unshift(
        { id: trId + "_in", date: today, branch: toBranch, productId, type: "TRANSFER_IN", qty: qty, unitPrice: 0, transferId: trId, note },
        { id: trId + "_out", date: today, branch: fromBranch, productId, type: "TRANSFER_OUT", qty: -qty, unitPrice: 0, transferId: trId, note }
      );

      closeInvTransferModal();
      populateSelects();
      saveState();
      renderInventory();
      showToast(`${fromBranch} → ${toBranch} руу ${qty} шилжүүлэгдлээ.`);
    }

    function quickEditInvMinStock(prodId, curVal) {
      ensureInventoryState();
      const next = prompt("Анхааруулах доод босго (тоо) оруулна уу:", curVal);
      if (next === null) return;
      const num = Number(next);
      if (isNaN(num) || num < 0) {
        showToast("Зөв тоо оруулна уу.");
        return;
      }
      const p = state.inventoryProducts.find(x => x.id === prodId);
      if (!p) return;
      p.minStock = num;
      saveState();
      renderInventory();
      showToast(`${p.name} босго ${num} боллоо.`);
    }

    function deleteInvMovement(movId) {
      ensureInventoryState();
      const target = (state.inventoryMovements || []).find(m => m.id === movId);
      if (!target) return;
      openSoftDeleteModal(
        "Барааны хөдөлгөөн архивлах",
        `${target.branch || ""} • ${target.type || ""} (${target.qty || 0}) хөдөлгөөнийг архивт шилжүүлнэ.`,
        (reason) => softDeleteInvMovementBatch(movId, reason)
      );
    }
function deleteInvProduct(productId) {
  ensureInventoryState();
  const idx = (state.inventoryProducts || []).findIndex(
    p => String(p.id) === String(productId)
  );
  if (idx === -1) return;
  const prod = state.inventoryProducts[idx];
  if (!confirm(`"${prod.name || "Бараа"}" барааг устгах уу?`)) return;

  state.inventoryProducts.splice(idx, 1);
  if (Array.isArray(state.inventoryMovements)) {
    state.inventoryMovements = state.inventoryMovements.filter(
      m => String(m.productId) !== String(productId)
    );
  }
  if (typeof saveState === "function") saveState();
  renderInventory();
  if (typeof showToast === "function") {
    showToast(`"${prod.name || "Бараа"}" бараа устгагдлаа.`);
  }
}
    function exportInventoryCSV() {
      ensureInventoryState();
      const branches = getInvAllowedBranches();
      const showCost = canViewInvCost();
      const balMap = new Map();
      getActiveInventoryMovements().forEach(m => {
        const k = `${m.productId}__${m.branch || ""}`;
        balMap.set(k, (balMap.get(k) || 0) + (Number(m.qty) || 0));
      });
      const headers = ["SKU", "Бараа", "Нэгж", ...branches, "Нийт үлдэгдэл", "Босго", ...(showCost ? ["Өртөг", "Нийт өртөг"] : []), "Зарах үнэ"];
      const lines = [headers.join(",")];
      state.inventoryProducts.forEach(p => {
        let total = 0;
        const brVals = branches.map(b => {
          const q = Number(balMap.get(`${p.id}__${b}`) || 0);
          total += q;
          return q;
        });
        const thr = p.minStock !== null && p.minStock !== undefined ? Number(p.minStock) : Number(state.inventorySettings.defaultMinStock || 5);
        lines.push([
          csvEscape(p.sku || ""),
    csvEscape(p.name || ""),
    csvEscape(p.unit || "ш"),
          ...brVals,
          total,
          thr,
          ...(showCost ? [Number(p.costPrice) || 0, total * (Number(p.costPrice) || 0)] : []),
          Number(p.salePrice) || 0
        ].join(","));
      });
      const invMonth = (document.getElementById("invFltMonth")?.value || document.getElementById("fltMonth")?.value || "");
const invColCount = (lines[0] || "").split(",").length || 5;
lines.push(buildAuditCsvRow("ХЯНАЛТЫН МӨР", invColCount, invMonth));
      const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `inventory_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }

    function renderInventory() {
      ensureInventoryState();
      populateInvBranchFilter();

      const showCost = canViewInvCost();
      document.querySelectorAll(".inv-cost-only").forEach(el => {
        el.style.display = showCost ? "" : "none";
      });

      const chkCost = document.getElementById("invShowCostToBranch");
      if (chkCost) chkCost.checked = Boolean(state.inventorySettings.showCostToBranch);
      const defMinEl = document.getElementById("invDefaultMinStock");
      if (defMinEl && document.activeElement !== defMinEl) {
        defMinEl.value = state.inventorySettings.defaultMinStock ?? 5;
      }

      const isNotCenter = (b) => b && b.toLowerCase() !== "төв";
      const allowedBranches = (getInvAllowedBranches() || [])
        .map(b => String(b ?? "").trim())
        .filter(isNotCenter);
      const rawBranches = [
        ...(Array.isArray(state.branches) ? state.branches : []),
        ...(Array.isArray(state.inventoryMovements) ? state.inventoryMovements.map(m => m.branch) : []),
        ...state.inventoryProducts.flatMap(p => [
          ...(Array.isArray(p.branches) ? p.branches : []),
          ...Object.keys(p.branchConfig || {})
        ])
      ];
      const allBranches = Array.from(
        new Set(
          rawBranches
            .map(b => (b && typeof b === "object" ? (b.name ?? b.branch ?? "") : b))
            .map(b => String(b ?? "").trim())
            .filter(isNotCenter)
        )
      );
      const selBranch = document.getElementById("invBranchFilter")?.value || "ALL";
      const visibleBranches = selBranch === "ALL"
        ? (allBranches.length > 0 ? allBranches : allowedBranches)
        : [selBranch];
      const query = (document.getElementById("invSearch")?.value || "").trim().toLowerCase();
      const statusFilter = document.getElementById("invStatusFilter")?.value || "ALL";

      const balMap = new Map();
      getActiveInventoryMovements().forEach(m => {
        const k = `${m.productId}__${m.branch || ""}`;
        balMap.set(k, (balMap.get(k) || 0) + (Number(m.qty) || 0));
      });

      const rows = state.inventoryProducts.map(p => {
        const perBranch = {};
        let totalQty = 0;
        let hasNegative = false;
        visibleBranches.forEach(b => {
          const q = Number(balMap.get(`${p.id}__${b}`) || 0);
          perBranch[b] = q;
          totalQty += q;
          if (q < 0) hasNegative = true;
        });
        const threshold = p.minStock !== null && p.minStock !== undefined && p.minStock !== ""
          ? Number(p.minStock)
          : Number(state.inventorySettings.defaultMinStock ?? 5);
        const isNegative = hasNegative || totalQty < 0;
        const isOutOfStock = totalQty === 0;
        const isLow = totalQty <= threshold;
        return {
          ...p,
          perBranch,
          totalQty,
          threshold,
          isNegative,
          isOutOfStock,
          isLow,
          costValue: totalQty * (Number(p.costPrice) || 0),
          saleValue: totalQty * (Number(p.salePrice) || 0)
        };
      });

      const negCount = rows.filter(r => r.isNegative).length;
      const lowCount = rows.filter(r => r.isLow).length;
      const banner = document.getElementById("invAlertBanner");
      if (banner) {
        if (negCount > 0 || lowCount > 0) {
          banner.style.display = "block";
          document.getElementById("invAlertSummary").innerHTML =
            `<b>Анхааруулга:</b> Хасах үлдэгдэлтэй <b>${negCount}</b> бараа • Босго хүрсэн/бага үлдэгдэлтэй <b>${lowCount}</b> бараа байна.`;
        } else {
          banner.style.display = "none";
        }
      }

      document.getElementById("invKpiSkuCount").textContent = String(rows.length);
      document.getElementById("invKpiTotalQty").textContent = rows.reduce((a, r) => a + r.totalQty, 0).toLocaleString("mn-MN");
      document.getElementById("invKpiCostTotal").textContent = fmtMoney(rows.reduce((a, r) => a + r.costValue, 0));
      document.getElementById("invKpiSaleTotal").textContent = fmtMoney(rows.reduce((a, r) => a + r.saleValue, 0));
      document.getElementById("invKpiAlertCount").textContent = String(lowCount);

      const filtered = rows.filter(r => {
        const matchText = !query ||
          String(r.name || "").toLowerCase().includes(query) ||
          String(r.sku || "").toLowerCase().includes(query);
        if (!matchText) return false;
        if (statusFilter === "NEGATIVE") return r.isNegative;
        if (statusFilter === "OUT_OF_STOCK") return r.isOutOfStock;
        if (statusFilter === "LOW") return r.isLow;
        return true;
      });

      document.getElementById("invMatrixHead").innerHTML = `
        <tr>
          <th>SKU</th>
          <th>Бараа</th>
          <th>Нэгж</th>
          ${visibleBranches.map(b => `<th class="right">${escapeHtmlAttr(b)}</th>`).join("")}
          <th class="right">Нийт</th>
          <th class="right">Босго</th>
          ${showCost ? '<th class="right">Өртөг</th><th class="right">Нийт өртөг</th>' : ''}
          <th class="right">Зарах үнэ</th>
          <th class="no-print">Үйлдэл</th>
        </tr>
      `;

      const tbody = document.getElementById("invMatrixBody");
      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${visibleBranches.length + (showCost ? 9 : 7)}" class="muted">Бараа бүртгэгдээгүй байна. "+ Шинэ бараа" эсвэл "+ Орлого / Эхний үлдэгдэл" товчоор эхлүүлнэ үү.</td></tr>`;
      } else {
        tbody.innerHTML = filtered.map(r => {
          const badge = r.isNegative
            ? ' <span class="badge b-bad">Хасах!</span>'
            : r.isOutOfStock
              ? ' <span class="badge b-warn">Дууссан</span>'
              : r.isLow
                ? ' <span class="badge b-warn">Бага</span>'
                : '';
          return `
            <tr>
              <td>${escapeHtmlAttr(r.sku || "-")}</td>
              <td><b>${escapeHtmlAttr(r.name)}</b>${badge}</td>
              <td>${escapeHtmlAttr(String(r.unit || "ш").replace(/\d+/g, "").trim() || "ш")}</td>
              ${visibleBranches.map(b => {
                const q = r.perBranch[b] ?? 0;
                const st = q < 0 ? 'style="color:var(--danger);font-weight:700;"' : '';
                return `<td class="right" ${st}>${q}</td>`;
              }).join("")}
              <td class="right"><b>${r.totalQty}</b></td>
              <td class="right">
                <button type="button" class="btn-light btn-sm" onclick="quickEditInvMinStock('${escapeHtmlAttr(r.id)}', ${r.threshold})">${r.threshold}</button>
              </td>
              ${showCost ? `<td class="right">${fmtMoney(r.costPrice || 0)}</td><td class="right">${fmtMoney(r.costValue || 0)}</td>` : ''}
              <td class="right">${fmtMoney(r.salePrice || 0)}</td>
              <td class="no-print">
                <div class="row-actions">
                 <button type="button" class="btn-light btn-sm" onclick="openInvProductModal('${escapeHtmlAttr(r.id)}')">Засах</button>
                 <button type="button" class="btn-success btn-sm" onclick="openInvMovementModal('IN', '${escapeHtmlAttr(r.id)}')">+ Орлого</button>
                 <button type="button" class="btn-danger btn-sm guard-lockable" onclick="deleteInvProduct('${escapeHtmlAttr(r.id)}')">Устгах</button>
                </div>
              </td>
            </tr>
          `;
        }).join("");
      }

      const prodMap = new Map(state.inventoryProducts.map(p => [p.id, p]));
      const typeLabels = {
        IN: '<span class="badge b-ok">Орлого</span>',
        RETURN: '<span class="badge b-info">Буцаалт</span>',
        SALE: '<span class="badge b-bad">Борлуулалт</span>',
        OUT: '<span class="badge b-bad">Зарлага</span>',
        TRANSFER_IN: '<span class="badge b-info">Шилжүүлэг (+)</span>',
        TRANSFER_OUT: '<span class="badge b-warn">Шилжүүлэг (-)</span>',
        ADJUST: '<span class="badge b-warn">Тохируулга</span>',
    };
    const visibleMovs = getActiveInventoryMovements()
      .filter(m => visibleBranches.includes(String(m.branch || "").trim()))
      .sort((a, b) => {
        const ta = Date.parse(a.createdAt || a.created_at || a.date || 0) || 0;
        const tb = Date.parse(b.createdAt || b.created_at || b.date || 0) || 0;
        return tb - ta;
      });
      const lBody = document.getElementById("invLedgerBody");
      if (visibleMovs.length === 0) {
        lBody.innerHTML = `<tr><td colspan="${showCost ? 8 : 7}" class="muted">Барааны гүйлгээний түүх алга.</td></tr>`;
      } else {
        lBody.innerHTML = visibleMovs.slice(0, 80).map(m => {
          const p = prodMap.get(m.productId);
          const q = Number(m.qty) || 0;
          return `
            <tr>
              <td>${escapeHtmlAttr(m.date || "-")}</td>
              <td>${escapeHtmlAttr(m.branch || "-")}</td>
              <td><b>${escapeHtmlAttr(p ? p.name : m.productId)}</b></td>
              <td>${typeLabels[m.type] || escapeHtmlAttr(m.type)}</td>
              <td class="right" style="color:${q < 0 ? 'var(--danger)' : 'var(--success)'}; font-weight:700;">${q > 0 ? '+' + q : q}</td>
              ${showCost ? `<td class="right">${fmtMoney(m.unitPrice || 0)}</td>` : ''}
              <td>${escapeHtmlAttr(m.note || m.refSaleId || "-")}</td>
              <td class="no-print">${m.source === "mobile_quick_pos"
              ? '<span class="muted">POS</span>'
              : `<button type="button" class="btn-danger btn-sm guard-lockable" onclick="deleteInvMovement('${escapeHtmlAttr(m.id)}')">Устгах</button>`}</td>
            </tr>
          `;
        }).join("");
      }
    }

    function getBonusOrgKey() {
      if (typeof STATE_ROW_ID === "string" && STATE_ROW_ID.trim()) return STATE_ROW_ID.trim();
      if (typeof currentOrgId !== "undefined" && currentOrgId) return String(currentOrgId).trim();
      return "default";
    }

    function isBonusEnabled() {
      try {
        if (typeof state !== "undefined" && state && state.org_settings && typeof state.org_settings.bonus_enabled === "boolean") {
          return state.org_settings.bonus_enabled;
        }
        const raw = localStorage.getItem("bh_bonus_enabled_" + getBonusOrgKey());
        if (raw === "0" || raw === "false") return false;
        return true;
      } catch (e) {
        return true;
      }
    }

    function toggleOrgBonusEnabled(enabled) {
      const val = !!enabled;
      try {
        if (typeof state !== "undefined" && state) {
          state.org_settings = { ...(state.org_settings || {}), bonus_enabled: val };
          if (typeof saveState === "function") saveState();
        }
        localStorage.setItem("bh_bonus_enabled_" + getBonusOrgKey(), val ? "1" : "0");
      } catch (e) {}
      applyOrgFeatureFlags();
      if (typeof renderAll === "function") {
        renderAll();
      }
    }

    function applyOrgFeatureFlags() {
  const bonusOn = isBonusEnabled();
  const chk = document.getElementById("orgBonusEnabledChk");
  if (chk) chk.checked = bonusOn;

  let kpiTabBtn = null;
  try {
    kpiTabBtn = document.querySelector(
      '.tab-btn[onclick*="kpi"], .tab-btn[onclick*="KPI"], .tab-btn[data-tab*="kpi"], .tab-btn[data-tab-label*="KPI"]'
    );
  } catch (err) {
    console.warn("applyOrgFeatureFlags kpiTabBtn:", err);
  }
  if (kpiTabBtn) {
    kpiTabBtn.style.display = bonusOn ? "" : "none";
  }
      const dashKpiGrid = document.querySelector("#tab-dashboard .grid-4");
  const bonusCard = document.getElementById("kpiBonusTotal")?.closest(".kpi") || null;
  const newCustCard = document.getElementById("kpiNewCustTotal")?.closest(".kpi") || null;

  [bonusCard, newCustCard].forEach((card) => {
    if (card) card.style.display = bonusOn ? "" : "none";
  });

  if (dashKpiGrid) {
    dashKpiGrid.style.gridTemplateColumns = bonusOn
      ? ""
      : "repeat(2, minmax(0, 1fr))";
  }

  const kpiPanel = document.getElementById("tab-kpi");
  if (kpiPanel && !bonusOn && kpiPanel.classList.contains("active")) {
    let dashBtn = null;
    try {
      dashBtn = document.querySelector(
        '.tab-btn[onclick*="dashboard"], .tab-btn[data-tab*="dashboard"]'
      );
    } catch (err) {
      console.warn("applyOrgFeatureFlags dashBtn:", err);
    }
    if (typeof switchTab === "function") {
      switchTab("dashboard", dashBtn || null);
    } else if (dashBtn && typeof dashBtn.click === "function") {
      dashBtn.click();
    }
  }
}

    function renderAll() {
      renderDashboard();
      renderReconcile();
      renderKpi();
      renderProductAndCustomerReports();
      renderPayroll();
      renderCash();
      renderInventory();
      renderAdminRoleManager();
      renderAdminArchive();
      applyOrgFeatureFlags();
      applyGuardModeUI();
}

    function exportSalesCSV() {
  const rows = getFilteredSales(false);
  const headers = [
    "Огноо",
    "Баримт",
    "Салбар",
    "Харилцагч",
    "Бүтээгдэхүүн",
    "Хариуцсан хүн",
    "Төлбөр",
    "Цэвэр дүн",
    "НӨАТ (10%)",
    "Дүн",
    "Төлсөн",
    "Тулгагдсан"
  ];
  const lines = [headers.join(",")];

  rows.forEach(s => {
    const amount = Number(s.amount || 0);
    const net = typeof getSaleNetAmount === "function"
      ? getSaleNetAmount(s)
      : (s.hasVat ? Math.round(amount / 1.1) : amount);
    const vat = typeof getSaleVatAmount === "function"
      ? getSaleVatAmount(s)
      : Math.max(0, amount - net);

    lines.push([
      csvEscape(s.date),
      csvEscape(s.doc),
      csvEscape(s.branch || ""),
      csvEscape(s.customer),
      csvEscape(s.product || ""),
      csvEscape(getEmployeeLabel(s.empId)),
      csvEscape(s.payType),
      net,
      vat,
      amount,
      s.paid || 0,
      csvEscape(s.reconciled ? "Тийм" : "Үгүй")
    ].join(","));
  });

  const salesMonth = document.getElementById("fltMonth")?.value || "";
  const salesColCount = headers.length;
  lines.push(buildAuditCsvRow("ХЯНАЛТЫН МӨР", salesColCount, salesMonth));

  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sales_report_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

    function exportAllJSON() {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `belen_husnegt_${STATE_ROW_ID}_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }

    function importAllJSON(ev) {
      const file = ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = e => {
        try {
          const parsed = JSON.parse(e.target.result);
          if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.salesTx)) {
            showToast("Буруу бүтэцтэй JSON файл байна.");
            return;
          }
          state = {
            ...createInitialState(),
            ...parsed,
            kpiSettings: { ...state.kpiSettings, ...(parsed.kpiSettings || {}) },
            branchTargets: { ...state.branchTargets, ...(parsed.branchTargets || {}) },
            bonusSyncedMap: { ...(parsed.bonusSyncedMap || {}) },
            payrollLockedMonths: { ...(parsed.payrollLockedMonths || {}) },
            payrollCashRecordedMonths: { ...(parsed.payrollCashRecordedMonths || {}) },
        org_settings: { ...createInitialState().org_settings, ...(state.org_settings || {}), ...(parsed.org_settings || {}) },
            updatedAt: Date.now()
          };
          localStorage.setItem(getStorageKey(), JSON.stringify(state));
          populateSelects();
          renderAll();
          scheduleCloudSave();
          showToast("JSON нөөц өгөгдөл амжилттай сэргээгдлээ.");
        } catch (err) {
          showToast("JSON файл уншихад алдаа гарлаа.");
        }
        ev.target.value = "";
      };
      reader.readAsText(file, "UTF-8");
    }

    
    // =========================================================================
    // UNIFIED SOFT-DELETE & AUDIT ARCHIVE (salesTx, cashTx, inventoryMovements)
    // =========================================================================
    let pendingSoftDeleteAction = null;

    function isSoftDeletedTx(tx) {
      return Boolean(tx && tx.is_deleted === true);
    }

    function getActiveSalesTx() {
      return (Array.isArray(state.salesTx) ? state.salesTx : []).filter(tx => !isSoftDeletedTx(tx));
    }

    function getActiveCashTx() {
      return (Array.isArray(state.cashTx) ? state.cashTx : []).filter(tx => !isSoftDeletedTx(tx));
    }
function mergeQuickSalesIntoInventoryMovements(baseMoves, quickSalesCache) {
  const moves = Array.isArray(baseMoves) ? baseMoves : [];
  const quick = Array.isArray(quickSalesCache) ? quickSalesCache : [];
  if (!quick.length) return moves;

  const existingKeys = new Set();
  for (const m of moves) {
    if (!m) continue;
    for (const k of [
      m.docNo, m.refNo, m.receiptNo,
      m.clientTxId, m.client_tx_id,
      m.quickSaleId, m.quick_sale_id
    ]) {
      if (k) existingKeys.add(String(k).trim());
    }
  }

  const products = (typeof state !== "undefined" && Array.isArray(state.inventoryProducts))
    ? state.inventoryProducts
    : [];

  const findProduct = (it) => {
    const rawId = String(it?.productId || it?.product_id || "").trim();
    const sku = String(it?.sku || "").trim().toLowerCase();
    const name = String(it?.name || it?.product_name || it?.productName || it?.product || "").trim().toLowerCase();

    return products.find(p => {
      const pid = String(p.id || "").trim();
      const psku = String(p.sku || "").trim().toLowerCase();
      const pname = String(p.name || "").trim().toLowerCase();
      return (
        (rawId && pid === rawId) ||
        (sku && (pid.toLowerCase() === sku || (psku && psku === sku))) ||
        (name && pname === name)
      );
    }) || null;
  };

  const extra = [];
  for (const s of quick) {
    if (!s || s.status === "voided" || s.voided === true) continue;

    const docNo = String(s.docNo || s.receipt_no || s.client_tx_id || s.id || "").trim();
    const keys = [s.quick_sale_id, s.client_tx_id, docNo]
      .filter(Boolean)
      .map(v => String(v).trim());
    if (keys.some(k => existingKeys.has(k))) continue;

    const items = Array.isArray(s.items)
      ? s.items
      : (Array.isArray(s.itemsArr) ? s.itemsArr : []);

    for (const it of items) {
      const qty = Math.abs(Number(it?.qty ?? it?.quantity ?? 0));
      if (!qty) continue;

      const prod = findProduct(it);
      const productId = prod ? String(prod.id) : String(it?.productId || it?.product_id || "").trim();
      if (!productId) continue;

      extra.push({
        id: `pos_${s.client_tx_id || s.id}_${productId}`,
        productId,
        productName: prod?.name || it?.name || it?.product_name || "",
        sku: prod?.sku || "",
        branch: String(s.branch || "").trim(),
        type: "sale",
        qty: -qty,
        unitPrice: Number(it?.unit_price ?? it?.price ?? 0),
        date: String(s.day || s.date || (s.created_at || "").slice(0, 10)),
        docNo,
        clientTxId: s.client_tx_id || "",
        note: `${docNo || "POS"} • Mobile POS`,
        source: "mobile_quick_pos",
        status: "active"
      });
    }
  }

  return extra.length ? [...moves, ...extra] : moves;
}
    function getActiveInventoryMovements() {
  const base = (Array.isArray(state.inventoryMovements) ? state.inventoryMovements : [])
    .filter(m => !isSoftDeletedTx(m));
  return typeof mergeQuickSalesIntoInventoryMovements === "function"
    ? mergeQuickSalesIntoInventoryMovements(base, window.__bhQuickSalesCache)
    : base;
}

    function getCurrentActorLabel() {
      if (currentSessionUser && currentSessionUser.email) {
        return `${currentSessionUser.email} (${currentUserRole || "admin"})`;
      }
      if (currentBranchPinSession && currentBranchPinSession.branchName) {
        return `PIN:${currentBranchPinSession.branchName}`;
      }
      return "system";
    }

    function openSoftDeleteModal(title, desc, onConfirm) {
      if (state.guardMode) {
        showToast("Хяналтын горим идэвхтэй үед устгах боломжгүй.");
        return;
      }
      const titleEl = document.getElementById("softDeleteTitle");
      const descEl = document.getElementById("softDeleteDesc");
      const inpEl = document.getElementById("softDeleteReasonInput");
      const okBtn = document.getElementById("softDeleteOkBtn");
      if (!titleEl || !descEl || !inpEl || !okBtn) {
        if (typeof onConfirm === "function") onConfirm("");
        return;
      }
      titleEl.textContent = title;
      descEl.textContent = desc;
      inpEl.value = "";
      pendingSoftDeleteAction = onConfirm;
      okBtn.onclick = () => {
        const reason = (inpEl.value || "").trim();
        const fn = pendingSoftDeleteAction;
        closeSoftDeleteModal();
        if (typeof fn === "function") fn(reason);
      };
      document.getElementById("softDeleteModal").style.display = "flex";
      setTimeout(() => inpEl.focus(), 40);
    }

    function closeSoftDeleteModal() {
      pendingSoftDeleteAction = null;
      const m = document.getElementById("softDeleteModal");
      if (m) m.style.display = "none";
    }

    function applySoftDeleteMeta(tx, reason, batchId, deletedAt, deletedBy) {
      tx.is_deleted = true;
      tx.deleted_at = deletedAt;
      tx.deleted_by = deletedBy;
      tx.delete_reason = reason || null;
      tx.deleted_batch_id = batchId;
    }

    function clearSoftDeleteMeta(tx) {
      tx.is_deleted = false;
      tx.deleted_at = null;
      tx.deleted_by = null;
      tx.delete_reason = null;
      tx.deleted_batch_id = null;
    }

    function softDeleteSaleBatch(saleId, reason = "") {
      if (state.guardMode) {
        showToast("Хяналтын горим идэвхтэй үед гүйлгээ устгах боломжгүй.");
        return;
      }
      const sale = state.salesTx.find(s => s.id === saleId);
      if (!sale) return;
      if (!isOrgAdmin() && currentAssignedBranch && (sale.branch || "").trim() !== currentAssignedBranch) {
        showToast("Зөвхөн өөрийн салбарын гүйлгээг устгана.");
        return;
      }

      const batchId = "del_batch_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      const deletedAt = new Date().toISOString();
      const deletedBy = getCurrentActorLabel();

      detachSaleStatementMatches(saleId);
      applySoftDeleteMeta(sale, reason, batchId, deletedAt, deletedBy);

      const linkedCashIds = new Set();
      (state.cashTx || []).forEach(c => {
        if (c.sourceSaleId === saleId && !isSoftDeletedTx(c)) {
          applySoftDeleteMeta(c, reason || `Холбоотой борлуулалт: ${sale.doc}`, batchId, deletedAt, deletedBy);
          linkedCashIds.add(c.id);
          if (c.dbId && typeof markCashDeletedInDb === "function") markCashDeletedInDb(c);
        }
      });

      if (Array.isArray(sale.paymentLogs)) {
        sale.paymentLogs.forEach(log => {
          if (log && log.cashId && !linkedCashIds.has(log.cashId)) {
            const c = (state.cashTx || []).find(x => x.id === log.cashId);
            if (c && !isSoftDeletedTx(c)) {
              applySoftDeleteMeta(c, reason || `Авлагын төлөлт: ${sale.doc}`, batchId, deletedAt, deletedBy);
              linkedCashIds.add(c.id);
              if (c.dbId && typeof markCashDeletedInDb === "function") markCashDeletedInDb(c);
            }
          }
        });
      }

      let linkedMovCount = 0;
      (state.inventoryMovements || []).forEach(m => {
        if (m.refSaleId === saleId && !isSoftDeletedTx(m)) {
          applySoftDeleteMeta(m, reason || `Холбоотой борлуулалт: ${sale.doc}`, batchId, deletedAt, deletedBy);
          linkedMovCount++;
        }
      });

      populateSelects();
      saveState();
      renderAll();
      showToast(
        `${sale.doc} архивлагдлаа (Касс: ${linkedCashIds.size}, Бараа: ${linkedMovCount}).`
      );
    }

    function softDeleteCashBatch(cashId, reason = "") {
      if (state.guardMode) {
        showToast("Хяналтын горим идэвхтэй үед гүйлгээ устгах боломжгүй.");
        return;
      }
      const target = (state.cashTx || []).find(c => c.id === cashId);
      if (!target || isSoftDeletedTx(target)) return;

      const batchId = "del_batch_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      const deletedAt = new Date().toISOString();
      const deletedBy = getCurrentActorLabel();

      applySoftDeleteMeta(target, reason, batchId, deletedAt, deletedBy);
      if (target.dbId && typeof markCashDeletedInDb === "function") {
    markCashDeletedInDb(target);
  }

      if (target.linkedStmtId) {
        const st = (state.statementLines || []).find(x => x.id === target.linkedStmtId);
        if (st) st.feeRecorded = false;
      }
      if (target.linkedImportStmtId) {
        const st = (state.statementLines || []).find(x => x.id === target.linkedImportStmtId);
        if (st) st.imported = false;
      }
      if (target.linkedBulkFeeKey && state.feeExpenseRecordedKey === target.linkedBulkFeeKey) {
        state.feeExpenseRecordedKey = "";
        (state.statementLines || []).forEach(x => { x.feeRecorded = false; });
      }
      if (target.linkedPayrollMonth && state.payrollCashRecordedMonths && state.payrollCashRecordedMonths[target.linkedPayrollMonth]) {
        delete state.payrollCashRecordedMonths[target.linkedPayrollMonth];
      }

      saveState();
      renderAll();
      showToast("Касс/банкны гүйлгээ архивлагдлаа.");
    }

    function softDeleteInvMovementBatch(movId, reason = "") {
      if (state.guardMode) {
        showToast("Хяналтын горим идэвхтэй үед устгах боломжгүй.");
        return;
      }
      const target = (state.inventoryMovements || []).find(m => m.id === movId);
      if (!target || isSoftDeletedTx(target)) return;

      const batchId = "del_batch_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      const deletedAt = new Date().toISOString();
      const deletedBy = getCurrentActorLabel();

      if (target.transferId) {
        (state.inventoryMovements || []).forEach(m => {
          if (m.transferId === target.transferId && !isSoftDeletedTx(m)) {
            applySoftDeleteMeta(m, reason || "Салбар шилжүүлэг устгагдсан", batchId, deletedAt, deletedBy);
          }
        });
      } else {
        applySoftDeleteMeta(target, reason, batchId, deletedAt, deletedBy);
      }

      saveState();
      renderInventory();
      renderAdminArchive();
      showToast("Барааны хөдөлгөөн архивлагдлаа.");
    }

    function restoreArchivedBatch(batchId, fallbackType = "", fallbackId = "") {
      if (!currentSessionUser || !isAdminRoleUser()) {
        showToast("Зөвхөн Админ эрхтэй хэрэглэгч сэргээх боломжтой.");
        return;
      }
      let restoredCount = 0;
      const restoredSalesIds = new Set();

      if (batchId) {
        (state.salesTx || []).forEach(s => {
          if (s.deleted_batch_id === batchId && isSoftDeletedTx(s)) {
            restoredSalesIds.add(s.id);
            clearSoftDeleteMeta(s);
            if (s.payType !== "Зээл") {
              const hasCash = (state.cashTx || []).some(
  c => c.sourceSaleId === s.id && (!isSoftDeletedTx(c) || c.deleted_batch_id === batchId)
);
              if (!hasCash) {
                const cTx = {
                  id: "c_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
                  date: s.date,
                  type: "Орлого",
                  account: s.payType === "Бэлэн" ? "Бэлэн" : "Банк",
                  amount: s.amount,
                  desc: `[${s.branch}] ${s.doc} • ${s.customer} (${s.product}) [Сэргээгдсэн]`,
                  sourceSaleId: s.id,
                  isDemo: Boolean(s.isDemo)
                };
                state.cashTx.unshift(cTx);
                syncCashToDb(cTx);
              }
            }
            restoredCount++;
          }
        });

        (state.cashTx || []).forEach(c => {
          if (c.deleted_batch_id === batchId && isSoftDeletedTx(c)) {
            clearSoftDeleteMeta(c);
            if (c.linkedStmtId) {
              const st = (state.statementLines || []).find(x => x.id === c.linkedStmtId);
              if (st) st.feeRecorded = true;
            }
            if (c.linkedImportStmtId) {
              const st = (state.statementLines || []).find(x => x.id === c.linkedImportStmtId);
              if (st) st.imported = true;
            }
            if (c.linkedPayrollMonth) {
              state.payrollCashRecordedMonths[c.linkedPayrollMonth] = c.id;
            }
            syncCashToDb(c);
            restoredCount++;
          }
        });

        (state.inventoryMovements || []).forEach(m => {
          if (m.deleted_batch_id === batchId && isSoftDeletedTx(m)) {
            clearSoftDeleteMeta(m);
            restoredCount++;
          }
        });
      } else if (fallbackType && fallbackId) {
        const arr = fallbackType === "sales" ? state.salesTx
          : fallbackType === "cash" ? state.cashTx
          : state.inventoryMovements;
        const item = (arr || []).find(x => x.id === fallbackId);
        if (item) {
          if (fallbackType === "sales" && isSoftDeletedTx(item)) restoredSalesIds.add(item.id);
          clearSoftDeleteMeta(item);
          restoredCount = 1;
        }
      }

      if (restoredCount > 0) {
        for (const saleId of restoredSalesIds) {
          const sale = (state.salesTx || []).find(s => s.id === saleId && !isSoftDeletedTx(s));
          if (sale) {
            reconcileSaleInventoryMovement(sale);
            detachSaleStatementMatches(sale.id); // Require a fresh bank reconciliation after restore.
          }
        }
      }
      if (restoredCount === 0) {
        showToast("Сэргээх бичлэг олдсонгүй.");
        return;
      }

      populateSelects();
      saveState();
      renderAll();
      showToast(`${restoredCount} бичлэг амжилттай сэргээгдлээ.`);
    }

    function renderAdminArchive() {
      const panel = document.getElementById("adminArchivePanel");
      const tbody = document.getElementById("archiveBody");
      const summaryEl = document.getElementById("archiveSummaryText");
      if (!panel || !tbody) return;

      const canManage = Boolean(currentSessionUser) && isAdminRoleUser();
      panel.style.display = canManage ? "block" : "none";
      if (!canManage) return;

      const typeFilter = document.getElementById("archiveTypeFilter")?.value || "ALL";
      const q = (document.getElementById("archiveSearch")?.value || "").trim().toLowerCase();

      const prodMap = new Map((state.inventoryProducts || []).map(p => [p.id, p]));
      const items = [];

      if (typeFilter === "ALL" || typeFilter === "sales") {
        (state.salesTx || []).filter(isSoftDeletedTx).forEach(s => {
          items.push({
            kind: "sales",
            kindLabel: '<span class="badge b-info">Борлуулалт</span>',
            id: s.id,
            date: s.date || "-",
            title: `${s.doc || ""} • ${s.customer || ""} (${s.product || ""})`,
            branch: s.branch || "-",
            valueText: fmtMoney(s.amount || 0),
            deletedAt: s.deleted_at || "-",
            deletedBy: s.deleted_by || "-",
            reason: s.delete_reason || "-",
            batchId: s.deleted_batch_id || ""
          });
        });
      }

      if (typeFilter === "ALL" || typeFilter === "cash") {
        (state.cashTx || []).filter(isSoftDeletedTx).forEach(c => {
          items.push({
            kind: "cash",
            kindLabel: '<span class="badge b-warn">Касс/Банк</span>',
            id: c.id,
            date: c.date || "-",
            title: `${c.type || ""} (${c.account || ""}) • ${c.desc || ""}`,
            branch: "-",
            valueText: fmtMoney(c.amount || 0),
            deletedAt: c.deleted_at || "-",
            deletedBy: c.deleted_by || "-",
            reason: c.delete_reason || "-",
            batchId: c.deleted_batch_id || ""
          });
        });
      }

      if (typeFilter === "ALL" || typeFilter === "inventory") {
        (state.inventoryMovements || []).filter(isSoftDeletedTx).forEach(m => {
          const p = prodMap.get(m.productId);
          const qVal = Number(m.qty) || 0;
          items.push({
            kind: "inventory",
            kindLabel: '<span class="badge b-bad">Бараа</span>',
            id: m.id,
            date: m.date || "-",
            title: `${p ? p.name : m.productId} (${m.type || ""}) • ${m.note || ""}`,
            branch: m.branch || "-",
            valueText: `${qVal > 0 ? "+" + qVal : qVal} ${p?.unit || "ш"}`,
            deletedAt: m.deleted_at || "-",
            deletedBy: m.deleted_by || "-",
            reason: m.delete_reason || "-",
            batchId: m.deleted_batch_id || ""
          });
        });
      }

      const filtered = items.filter(it => {
        if (!q) return true;
        const hay = `${it.date} ${it.title} ${it.branch} ${it.valueText} ${it.deletedBy} ${it.reason} ${it.batchId}`.toLowerCase();
        return hay.includes(q);
      }).sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));

      if (summaryEl) {
        summaryEl.textContent = `Архивт: ${filtered.length} бичлэг (Нийт устгагдсан: ${items.length})`;
      }

      if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="muted">Архивлагдсан гүйлгээ алга.</td></tr>';
        return;
      }

      tbody.innerHTML = filtered.slice(0, 200).map(it => {
        const delTime = it.deletedAt && it.deletedAt !== "-" ? it.deletedAt.replace("T", " ").slice(0, 16) : "-";
        const batchShort = it.batchId ? it.batchId.slice(-8) : "-";
        return `
          <tr>
            <td>${it.kindLabel}</td>
            <td>${escapeHtmlAttr(it.date)}</td>
            <td><b>${escapeHtmlAttr(it.title)}</b></td>
            <td>${escapeHtmlAttr(it.branch)}</td>
            <td class="right"><b>${escapeHtmlAttr(it.valueText)}</b></td>
            <td>
              <div>${escapeHtmlAttr(delTime)}</div>
              <div class="muted">${escapeHtmlAttr(it.deletedBy)}</div>
            </td>
            <td>
              <div>${escapeHtmlAttr(it.reason)}</div>
              <div class="muted" style="font-family:monospace;">${escapeHtmlAttr(batchShort)}</div>
            </td>
            <td class="no-print">
              <button type="button" class="btn-success btn-sm" onclick="restoreArchivedBatch('${escapeHtmlAttr(it.batchId)}', '${escapeHtmlAttr(it.kind)}', '${escapeHtmlAttr(it.id)}')">Сэргээх</button>
            </td>
          </tr>
        `;
      }).join("");
    }

    (async function boot() {
      document.getElementById("orgCodeInput").value = STATE_ROW_ID;
      loadLocal();
      const now = new Date();
      const curMonth = now.toISOString().slice(0, 7);
      document.getElementById("fltMonth").value = curMonth;
      document.getElementById("recMonthFilter").value = curMonth;
      document.getElementById("saleDate").value = now.toISOString().slice(0, 10);
      document.getElementById("cashDate").value = now.toISOString().slice(0, 10);
      document.getElementById("stmtFeeTol").value = state.stmtFeeTol || 5000;
      document.getElementById("highRecThresholdInput").value = state.highRecThreshold ?? 2000000;
      populateSelects();
      renderAll();
      await initSupabase();
    })();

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
      const defaults = createInitialState();
      state = {
        ...defaults, ...payload,
        kpiSettings: { ...defaults.kpiSettings, ...(payload.kpiSettings || {}) },
        branchTargets: { ...(payload.branchTargets || {}) },
        bonusSyncedMap: { ...(payload.bonusSyncedMap || {}) },
        payrollLockedMonths: { ...(payload.payrollLockedMonths || {}) },
        payrollCashRecordedMonths: { ...(payload.payrollCashRecordedMonths || {}) },
        org_settings: { ...defaults.org_settings, ...(payload.org_settings || {}) }
      };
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
})();
if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    if (typeof onCashCategoryChange === "function") onCashCategoryChange();
  });
}
