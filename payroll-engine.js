// payroll-engine.js — Payroll Calculation, Overtime Basis (168 vs Workdays), Advance & Print Modes
(function () {
  const STORAGE_OPT_KEY = (orgId) => `bh_payroll_opts_${orgId || "default"}`;

  function getOrgKey() {
    if (typeof STATE_ROW_ID === "string" && STATE_ROW_ID.trim()) return STATE_ROW_ID.trim();
    if (typeof currentOrgId !== "undefined" && currentOrgId) return String(currentOrgId).trim();
    return "default";
  }

  function getMonthWorkdays(yearMonth, holidaySet = new Set()) {
    const [y, m] = String(yearMonth || "").split("-").map(Number);
    if (!y || !m) return 21;

    const daysInMonth = new Date(y, m, 0).getDate();
    let workdays = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(y, m - 1, d);
      const dow = dt.getDay();
      if (dow === 0 || dow === 6) continue;

      const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      if (holidaySet.has(iso)) continue;
      workdays++;
    }
    return workdays;
  }

  function getOvertimeNormHours(basis, yearMonth, holidaySet) {
    if (basis === "calendar_workdays") {
      return getMonthWorkdays(yearMonth, holidaySet) * 8;
    }
    return 168;
  }

  function calcOvertimePay({ baseSalary, hours, coeff = 1.5, basis = "fixed_168", yearMonth, holidaySet }) {
    const normHours = getOvertimeNormHours(basis, yearMonth, holidaySet);
    const safeHours = Math.max(0, Number(hours) || 0);
    const safeCoeff = Math.max(1, Number(coeff) || 1);
    const safeBase = Math.max(0, Number(baseSalary) || 0);

    const hourlyRate = normHours > 0 ? safeBase / normHours : 0;
    const amount = Math.round(hourlyRate * safeHours * safeCoeff);
    return { basis, normHours, hourlyRate, amount };
  }

  function ensurePayrollMeta(monthKey) {
    if (typeof state === "undefined" || !state) return { basis: "fixed_168", printMode: "FULL", holidays: [] };
    if (!state.payrollMetaByMonth || typeof state.payrollMetaByMonth !== "object") {
      state.payrollMetaByMonth = {};
    }
    if (!state.payrollAdvances || typeof state.payrollAdvances !== "object") {
      state.payrollAdvances = {};
    }
    if (!state.payrollOvertimeInputs || typeof state.payrollOvertimeInputs !== "object") {
      state.payrollOvertimeInputs = {};
    }

    let savedLocal = null;
    try {
      savedLocal = JSON.parse(localStorage.getItem(STORAGE_OPT_KEY(getOrgKey())) || "null");
    } catch (_) {}

    const existing = state.payrollMetaByMonth[monthKey] || {};
    const meta = {
      basis: existing.basis || savedLocal?.basis || "fixed_168",
      printMode: existing.printMode || savedLocal?.printMode || "FULL",
      holidays: Array.isArray(existing.holidays) ? existing.holidays : (Array.isArray(savedLocal?.holidays) ? savedLocal.holidays : [])
    };
    state.payrollMetaByMonth[monthKey] = meta;
    return meta;
  }

  function savePayrollOptsLocal(meta) {
    try {
      localStorage.setItem(STORAGE_OPT_KEY(getOrgKey()), JSON.stringify(meta));
    } catch (_) {}
  }

  function getRowKey(emp) {
    return String(emp.name || "").trim().toLowerCase();
  }

  function buildMonthRows(monthKey) {
    const m = monthKey || document.getElementById("fltMonth")?.value || "2026-12";
    const meta = ensurePayrollMeta(m);
    const holidaySet = new Set(meta.holidays || []);
    const normHours = getOvertimeNormHours(meta.basis, m, holidaySet);

    const lockedObj = state.payrollLockedMonths?.[m];
    const isLocked = Boolean(lockedObj);
    const stats = typeof computeEmployeeBonuses === "function" ? computeEmployeeBonuses() : [];

    return stats.map((st, idx) => {
      const key = getRowKey(st.emp);
      const lockedRow = isLocked && lockedObj.rows && (lockedObj.rows[key] || lockedObj.rows[st.emp.id]);

      if (lockedRow) {
        const base = Number(lockedRow.base) || 0;
        const bonus = Number(lockedRow.bonus) || 0;
        const otHours = Number(lockedRow.overtime_hours) || 0;
        const otCoeff = Number(lockedRow.overtime_coeff) || 1.5;
        const otAmount = Number(lockedRow.overtime_amount) || 0;
        const gross = Number(lockedRow.gross) || (base + bonus + otAmount);
        const ndsh = Number(lockedRow.ndsh) || 0;
        const hhoat = Number(lockedRow.hhoat) || 0;
        const otherDed = Number(lockedRow.other_deduction) || 0;
        const net = Number(lockedRow.net) || (gross - ndsh - hhoat - otherDed);
        const advance = Number(lockedRow.advance_amount) || 0;
        const balance = net - advance;

        return {
          ...lockedRow,
          code: lockedRow.code || `EMP-${String(idx + 1).padStart(3, "0")}`,
          key,
          targetSales: lockedRow.targetSales ?? (Number(st.emp.monthlyTarget) || 0),
          actualSales: lockedRow.actualSales ?? st.actualSales,
          salesPct: lockedRow.salesPct ?? st.salesPctRaw,
          base,
          bonus,
          overtime_basis: lockedRow.overtime_basis || meta.basis,
          overtime_norm_hours: lockedRow.overtime_norm_hours || normHours,
          overtime_hours: otHours,
          overtime_coeff: otCoeff,
          overtime_amount: otAmount,
          gross,
          ndsh,
          hhoat,
          other_deduction: otherDed,
          net,
          advance_amount: advance,
          balance_salary: balance
        };
      }

      const base = Number(st.emp.baseSalary) || 0;
      const synced = state.bonusSyncedMap?.[`${m}_${key}`] ?? state.bonusSyncedMap?.[`${m}_${st.emp.id}`];
      const bonus = synced !== undefined ? Number(synced) || 0 : Number(st.finalBonus) || 0;

      const otInput = state.payrollOvertimeInputs?.[`${m}_${key}`] || {};
      const otHours = Number(otInput.hours) || 0;
      const otCoeff = Number(otInput.coeff) || 1.5;
      const otCalc = calcOvertimePay({
        baseSalary: base,
        hours: otHours,
        coeff: otCoeff,
        basis: meta.basis,
        yearMonth: m,
        holidaySet
      });

      const gross = base + bonus + otCalc.amount;
      const ndsh = Math.round(gross * 0.115);
      const hhoat = Math.round((gross - ndsh) * 0.10);
      const otherDed = Number(otInput.otherDed) || 0;
      const net = gross - ndsh - hhoat - otherDed;

      const rawAdv = state.payrollAdvances?.[`${m}_${key}`];
      const advance = rawAdv !== undefined ? Math.max(0, Number(rawAdv) || 0) : 0;
      const balance = net - advance;

      return {
        code: `EMP-${String(idx + 1).padStart(3, "0")}`,
        key,
        name: st.emp.name,
        branch: st.emp.branch || "—",
        targetSales: Number(st.emp.monthlyTarget) || 0,
        actualSales: st.actualSales,
        salesPct: st.salesPctRaw,
        base,
        bonus,
        overtime_basis: meta.basis,
        overtime_norm_hours: otCalc.normHours,
        overtime_hours: otHours,
        overtime_coeff: otCoeff,
        overtime_amount: otCalc.amount,
        gross,
        ndsh,
        hhoat,
        other_deduction: otherDed,
        net,
        advance_amount: advance,
        balance_salary: balance
      };
    });
  }

  function setBasis(basis) {
    const m = document.getElementById("fltMonth")?.value || "2026-12";
    if (state.payrollLockedMonths?.[m]) {
      showToast(`${m} сарын цалин түгжигдсэн байна.`);
      return;
    }
    const meta = ensurePayrollMeta(m);
    meta.basis = basis === "calendar_workdays" ? "calendar_workdays" : "fixed_168";
    savePayrollOptsLocal(meta);
    if (typeof saveState === "function") saveState();
    renderPayrollTab();
  }

  function setPrintMode(mode) {
    const m = document.getElementById("fltMonth")?.value || "2026-12";
    const meta = ensurePayrollMeta(m);
    meta.printMode = ["FULL", "ADVANCE", "BALANCE"].includes(mode) ? mode : "FULL";
    savePayrollOptsLocal(meta);
    if (typeof saveState === "function") saveState();
    renderPayrollTab();
  }

  function updateOvertime(rowKey, field, val) {
    const m = document.getElementById("fltMonth")?.value || "2026-12";
    if (state.payrollLockedMonths?.[m]) return;
    ensurePayrollMeta(m);
    const k = `${m}_${rowKey}`;
    const cur = state.payrollOvertimeInputs[k] || { hours: 0, coeff: 1.5, otherDed: 0 };
    if (field === "hours") cur.hours = Math.max(0, Number(val) || 0);
    if (field === "coeff") cur.coeff = Math.max(1, Number(val) || 1.5);
    if (field === "otherDed") cur.otherDed = Math.max(0, Number(val) || 0);
    state.payrollOvertimeInputs[k] = cur;
    if (typeof saveState === "function") saveState();
    renderPayrollTab();
  }

  function updateAdvance(rowKey, val) {
    const m = document.getElementById("fltMonth")?.value || "2026-12";
    if (state.payrollLockedMonths?.[m]) return;
    ensurePayrollMeta(m);
    state.payrollAdvances[`${m}_${rowKey}`] = Math.max(0, Number(val) || 0);
    if (typeof saveState === "function") saveState();
    renderPayrollTab();
  }

  function applyAdvancePreset(pctOrZero) {
    const m = document.getElementById("fltMonth")?.value || "2026-12";
    if (state.payrollLockedMonths?.[m]) {
      showToast(`${m} сарын цалин түгжигдсэн байна.`);
      return;
    }
    ensurePayrollMeta(m);
    const rows = buildMonthRows(m);
    rows.forEach(r => {
      const val = pctOrZero <= 0 ? 0 : Math.round((r.base || 0) * pctOrZero);
      state.payrollAdvances[`${m}_${r.key}`] = val;
    });
    if (typeof saveState === "function") saveState();
    renderPayrollTab();
    showToast(pctOrZero <= 0 ? "Аванс цэвэрлэгдлээ." : `Аванс үндсэн цалингийн ${Math.round(pctOrZero * 100)}%-иар бөглөгдлээ.`);
  }

  function lockMonth(monthKey) {
    const m = monthKey || document.getElementById("fltMonth")?.value || "2026-12";
    const rows = buildMonthRows(m);
    const snapshot = {};
    rows.forEach(r => {
      snapshot[r.key] = { ...r };
    });
    const lockPayload = {
      lockedAt: new Date().toISOString().slice(0, 10),
      meta: ensurePayrollMeta(m),
      rows: snapshot
    };
    state.payrollLockedMonths[m] = lockPayload;
    if (typeof syncPayrollHistoryToDb === "function") syncPayrollHistoryToDb(m, lockPayload);
    if (typeof saveState === "function") saveState();
    if (typeof renderAll === "function") renderAll();
    showToast(`${m} сарын цалингийн багц батлагдаж түгжигдлээ.`);
  }

  function exportExcel(monthKey) {
    const m = monthKey || document.getElementById("fltMonth")?.value || "2026-12";
    const rows = buildMonthRows(m);
    const chk = typeof runMonthEndIntegrityCheck === "function" ? runMonthEndIntegrityCheck(m) : {
      orphanActiveCashCount: 0, orphanActiveMovesCount: 0, archivedSalesCount: 0, archivedSalesAmount: 0, archivedCashCount: 0, archivedCashAmount: 0
    };
    const esc = typeof csvEscape === "function" ? csvEscape : (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

    const headers = [
  "Код", "Овог, нэр", "Салбар", "Регистр", "Банк", "Дансны дугаар",
  "Үндсэн цалин", "KPI Урамшуулал", "Илүү цаг (ц)", "Коэф", "Илүү цаг ₮",
  "Нийт олгох", "НДШ (11.5%)", "ХХОАТ (10%)", "Бусад суутгал",
  "Гарт олгох", "Аванс", "Үлдэгдэл цалин"
];
    const lines = [headers.map(esc).join(",")];

    let totBase = 0, totBonus = 0, totOt = 0, totGross = 0, totNdsh = 0, totHhoat = 0, totDed = 0, totNet = 0, totAdv = 0, totBal = 0;
    rows.forEach(r => {
      totBase += r.base; totBonus += r.bonus; totOt += r.overtime_amount; totGross += r.gross;
      totNdsh += r.ndsh; totHhoat += r.hhoat; totDed += r.other_deduction; totNet += r.net;
      totAdv += r.advance_amount; totBal += r.balance_salary;
      const regNo = esc(r.register_no || "");
      const bankName = esc(r.bank_name || "");
      const rawAcct = String(r.bank_account || "").replace(/\s+/g, "");
      const bankAcct = rawAcct ? esc(`="${rawAcct}"`) : esc("");

      lines.push([
       esc(r.code), esc(r.name), esc(r.branch), regNo, bankName, bankAcct,
       r.base, r.bonus, r.overtime_hours, r.overtime_coeff, r.overtime_amount,
       r.gross, r.ndsh, r.hhoat, r.other_deduction, r.net, r.advance_amount,
       r.balance_salary
     ].join(","));
    });

    lines.push([
      esc("НИЙТ"), esc(""), esc(""), esc(""), esc(""), esc(""),
      totBase, totBonus, "", "", totOt, totGross, totNdsh, totHhoat, totDed,
      totNet, totAdv, totBal
    ].join(","));

    lines.push([
      esc(`ХЯНАЛТЫН МӨР (${m})`),
      esc(`Өнчин касс:${chk.orphanActiveCashCount} / Бараа:${chk.orphanActiveMovesCount}`),
      esc(`Архив борлуулалт:${chk.archivedSalesCount}`),
      chk.archivedSalesAmount, chk.archivedCashCount, chk.archivedCashAmount,
      0, 0, 0, 0, 0, 0, 0, 0, 0
    ].join(","));

    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tsalin_${m}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${m} сарын цалин (аванс, илүү цагтай) татагдлаа.`);
  }

  function renderPayrollTab() {
    const m = document.getElementById("fltMonth")?.value || "2026-12";
    const meta = ensurePayrollMeta(m);
    const holidaySet = new Set(meta.holidays || []);
    const workdays = getMonthWorkdays(m, holidaySet);
    const normHours = getOvertimeNormHours(meta.basis, m, holidaySet);

    const basisSel = document.getElementById("payrollOvertimeBasis");
    if (basisSel && basisSel.value !== meta.basis) basisSel.value = meta.basis;

    const modeSel = document.getElementById("payrollPrintMode");
    if (modeSel && modeSel.value !== meta.printMode) modeSel.value = meta.printMode;

    const infoEl = document.getElementById("payrollNormInfo");
    if (infoEl) {
      infoEl.textContent = meta.basis === "calendar_workdays"
        ? `Норм: ${normHours} цаг (${workdays} ажлын өдөр × 8)`
        : "Норм: 168 цаг (Тогтмол)";
    }

    const lockedObj = state.payrollLockedMonths?.[m];
    const isLocked = Boolean(lockedObj);
    const isCashPaid = Boolean(state.payrollCashRecordedMonths && state.payrollCashRecordedMonths[m]);

    const lockBadge = document.getElementById("payrollLockBadge");
    const lockBtn = document.getElementById("btnLockPayroll");
    const payCashBtn = document.getElementById("btnPayPayrollCash");
    const unlockBtn = document.getElementById("btnUnlockPayroll");

    if (lockBadge && lockBtn && payCashBtn && unlockBtn) {
      if (isLocked) {
        lockBadge.textContent = isCashPaid ? `${m} сар: Түгжигдсэн • Зарлагад бүртгэгдсэн` : `${m} сар: Баталгаажсан / Түгжигдсэн`;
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
    }

    const rows = buildMonthRows(m);
    const headEl = document.getElementById("payrollHead");
    const bodyEl = document.getElementById("payrollBody");
    if (!bodyEl) return;

    const printMode = meta.printMode;
    if (headEl) {
      if (printMode === "ADVANCE") {
        headEl.innerHTML = `<tr><th>Код</th><th>Овог, нэр</th><th>Салбар</th><th class="right">Үндсэн</th><th class="right">Аванс (Эхний цалин)</th><th>Гарын үсэг</th></tr>`;
      } else if (printMode === "BALANCE") {
        headEl.innerHTML = `<tr><th>Код</th><th>Овог, нэр</th><th>Салбар</th><th class="right">Нийт олгох</th><th class="right">НДШ+ХХОАТ</th><th class="right">Аванс</th><th class="right">Үлдэгдэл цалин</th><th>Гарын үсэг</th></tr>`;
      } else {
        headEl.innerHTML = `<tr>
          <th>Код</th><th>Овог, нэр</th><th>Салбар</th>
          <th class="right">Үндсэн</th><th class="right">KPI</th>
          <th class="right">Илүү цаг (ц)</th><th class="right">Коэф</th><th class="right">Илүү цаг ₮</th>
          <th class="right">Нийт</th><th class="right">НДШ</th><th class="right">ХХОАТ</th><th class="right">Суутгал</th>
          <th class="right">Гарт олгох</th><th class="right">Аванс</th><th class="right">Үлдэгдэл</th>
        </tr>`;
      }
    }

    if (rows.length === 0) {
      bodyEl.innerHTML = '<tr><td colspan="15" class="muted">Цалингийн бүртгэлд орсон хүн хараахан алга.</td></tr>';
    } else {
      bodyEl.innerHTML = rows.map(r => {
        const keyEsc = escapeHtmlAttr(r.key).replace(/'/g, "\\'");
        const overAdv = r.advance_amount > r.net;

        if (printMode === "ADVANCE") {
          return `<tr>
            <td>${escapeHtmlAttr(r.code)}</td>
            <td><b>${escapeHtmlAttr(r.name)}</b></td>
            <td>${escapeHtmlAttr(r.branch)}</td>
            <td class="right">${fmtMoney(r.base)}</td>
            <td class="right"><b>${fmtMoney(r.advance_amount)}</b></td>
            <td>__________________</td>
          </tr>`;
        }
        if (printMode === "BALANCE") {
          return `<tr>
            <td>${escapeHtmlAttr(r.code)}</td>
            <td><b>${escapeHtmlAttr(r.name)}</b></td>
            <td>${escapeHtmlAttr(r.branch)}</td>
            <td class="right">${fmtMoney(r.gross)}</td>
            <td class="right">${fmtMoney(r.ndsh + r.hhoat)}</td>
            <td class="right">${fmtMoney(r.advance_amount)}</td>
            <td class="right"><b style="color:${r.balance_salary < 0 ? "var(--danger)" : "var(--success)"};">${fmtMoney(r.balance_salary)}</b></td>
            <td>__________________</td>
          </tr>`;
        }
        return `<tr>
          <td>${escapeHtmlAttr(r.code)}</td>
          <td><b>${escapeHtmlAttr(r.name)}</b></td>
          <td>${escapeHtmlAttr(r.branch)}</td>
          <td class="right">${fmtMoney(r.base)}</td>
          <td class="right">${fmtMoney(r.bonus)}</td>
          <td class="right"><input type="number" min="0" step="0.5" value="${r.overtime_hours}" ${isLocked ? "disabled" : ""} onchange="window.PayrollEngine.updateOvertime('${keyEsc}','hours',this.value)" style="width:66px;text-align:right;" /></td>
          <td class="right"><input type="number" min="1" step="0.1" value="${r.overtime_coeff}" ${isLocked ? "disabled" : ""} onchange="window.PayrollEngine.updateOvertime('${keyEsc}','coeff',this.value)" style="width:62px;text-align:right;" /></td>
          <td class="right">${fmtMoney(r.overtime_amount)}</td>
          <td class="right"><b>${fmtMoney(r.gross)}</b></td>
          <td class="right">${fmtMoney(r.ndsh)}</td>
          <td class="right">${fmtMoney(r.hhoat)}</td>
          <td class="right"><input type="number" min="0" value="${r.other_deduction}" ${isLocked ? "disabled" : ""} onchange="window.PayrollEngine.updateOvertime('${keyEsc}','otherDed',this.value)" style="width:82px;text-align:right;" /></td>
          <td class="right">${fmtMoney(r.net)}</td>
          <td class="right"><input type="number" min="0" value="${r.advance_amount}" ${isLocked ? "disabled" : ""} onchange="window.PayrollEngine.updateAdvance('${keyEsc}',this.value)" style="width:94px;text-align:right;${overAdv ? "border-color:var(--danger);color:var(--danger);" : ""}" /></td>
          <td class="right"><b style="color:${r.balance_salary < 0 ? "var(--danger)" : "var(--success)"};">${fmtMoney(r.balance_salary)}</b></td>
        </tr>`;
      }).join("");
    }

    const histEntries = Object.entries(state.payrollLockedMonths || {}).sort((a, b) => b[0].localeCompare(a[0]));
    const histBody = document.getElementById("payrollHistoryBody");
    if (histBody) {
      histBody.innerHTML = histEntries.length === 0
        ? '<tr><td colspan="7" class="muted">Түгжигдсэн сарын цалингийн түүх хараахан алга.</td></tr>'
        : histEntries.map(([monthKey, obj]) => {
            const mRows = Object.values(obj.rows || {});
            const sumGross = mRows.reduce((a, x) => a + (Number(x.gross) || 0), 0);
            const sumTax = mRows.reduce((a, x) => a + (Number(x.ndsh) || 0) + (Number(x.hhoat) || 0), 0);
            const sumNet = mRows.reduce((a, x) => a + (Number(x.net) || 0), 0);
            return `<tr>
              <td><b>${monthKey}</b></td><td>${obj.lockedAt || "-"}</td>
              <td class="right">${mRows.length}</td><td class="right">${fmtMoney(sumGross)}</td>
              <td class="right">${fmtMoney(sumTax)}</td><td class="right"><b>${fmtMoney(sumNet)}</b></td>
              <td class="no-print"><div class="row-actions">
                <button class="btn-light btn-sm" onclick="inspectLockedMonth('${monthKey}')">Дэлгэрэнгүй</button>
                <button class="btn-danger btn-sm guard-lockable" onclick="deleteLockedMonth('${monthKey}')">Устгах</button>
              </div></td>
            </tr>`;
          }).join("");
    }

    const detailBox = document.getElementById("payrollHistoryDetail");
    if (detailBox) {
      if (typeof inspectedHistoryMonth !== "undefined" && inspectedHistoryMonth && state.payrollLockedMonths[inspectedHistoryMonth]) {
        const dRows = Object.values(state.payrollLockedMonths[inspectedHistoryMonth].rows || {});
        detailBox.style.display = "block";
        detailBox.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <b>${inspectedHistoryMonth} сарын хадгалсан цалингийн дэлгэрэнгүй</b>
          <button class="btn-light btn-sm no-print" onclick="inspectLockedMonth('${inspectedHistoryMonth}')">Хаах</button>
        </div><table><thead><tr><th>Нэр</th><th>Салбар</th><th class="right">Нийт</th><th class="right">Аванс</th><th class="right">Үлдэгдэл</th></tr></thead><tbody>
          ${dRows.map(x => `<tr><td><b>${x.name}</b></td><td>${x.branch}</td><td class="right">${fmtMoney(x.gross)}</td><td class="right">${fmtMoney(x.advance_amount || 0)}</td><td class="right"><b>${fmtMoney(x.balance_salary ?? x.net)}</b></td></tr>`).join("")}
        </tbody></table>`;
      } else {
        detailBox.style.display = "none";
      }
    }

    const empBody = document.getElementById("empManageBody");
if (empBody) {
  const people = typeof getAllTrackedPeople === "function" ? getAllTrackedPeople() : [];
  empBody.innerHTML = people.length === 0
    ? '<tr><td colspan="8" class="muted">Хараахан хүн бүртгэгдээгүй байна.</td></tr>'
    : people.map(emp => `
      <tr>
        <td><b>${escapeHtmlAttr(emp.name)}</b></td>
        <td>${escapeHtmlAttr(emp.branch || "-")}</td>
        <td>
          <input type="text" value="${escapeHtmlAttr(emp.register_no || "")}" placeholder="УБ99112233" ${isLocked ? "disabled" : ""}
            onchange="updateEmpBankFieldByName('${escapeHtmlAttr(emp.name)}', 'register_no', this.value, '${escapeHtmlAttr(emp.branch || "")}')">
        </td>
        <td>
          <input type="text" value="${escapeHtmlAttr(emp.bank_name || "")}" placeholder="Хаан банк" ${isLocked ? "disabled" : ""}
            onchange="updateEmpBankFieldByName('${escapeHtmlAttr(emp.name)}', 'bank_name', this.value, '${escapeHtmlAttr(emp.branch || "")}')">
        </td>
        <td>
          <input type="text" value="${escapeHtmlAttr(emp.bank_account || "")}" placeholder="5000123456" ${isLocked ? "disabled" : ""}
            onchange="updateEmpBankFieldByName('${escapeHtmlAttr(emp.name)}', 'bank_account', this.value, '${escapeHtmlAttr(emp.branch || "")}')">
        </td>
        <td class="right">
          <input type="number" value="${emp.baseSalary}" ${isLocked ? "disabled" : ""}
            onchange="updateEmpBaseSalaryByName('${escapeHtmlAttr(emp.name)}', this.value, '${escapeHtmlAttr(emp.branch || "")}')">
        </td>
        <td class="right">${fmtMoney(emp.monthlyTarget)}</td>
        <td><button class="btn-danger btn-sm guard-lockable" ${isLocked ? "disabled" : ""} onclick="deleteEmployeeByName('${escapeHtmlAttr(emp.name)}')">Устгах</button></td>
      </tr>
    `).join("");
}

    if (typeof renderPayrollCloseCheckBanner === "function") renderPayrollCloseCheckBanner();
  }

  window.PayrollEngine = {
    getMonthWorkdays,
    getOvertimeNormHours,
    calcOvertimePay,
    buildMonthRows,
    setBasis,
    setPrintMode,
    updateOvertime,
    updateAdvance,
    applyAdvancePreset,
    lockMonth,
    exportExcel,
    renderPayrollTab
  };
})();
