// PATCH: kpi-payroll.js — enforce getActiveSalesTx() (exclude is_deleted) and consistent org/branch scoping

function getScopedActiveSalesTx(state = window.state) {
  const activeOrgId =
    typeof getActiveOrgId === 'function'
      ? getActiveOrgId(state)
      : (window.currentBranchPinSession?.orgId || state?.session?.org_id || state?.org_id || null);

  const list =
    typeof getActiveSalesTx === 'function'
      ? getActiveSalesTx(state)
      : (Array.isArray(state?.salesTx) ? state.salesTx : []).filter((tx) => tx && !tx.is_deleted);

  if (!activeOrgId) return list;
  return list.filter((tx) => {
    const txOrg = tx.org_id || tx.orgId || null;
    return !txOrg || String(txOrg) === String(activeOrgId);
  });
}

function getBranchMultiplierSafe(branchName, state = window.state) {
  const txList = getScopedActiveSalesTx(state);
  const multipliers = state?.branchMultipliers || {};
  if (branchName && Object.prototype.hasOwnProperty.call(multipliers, branchName)) {
    return Number(multipliers[branchName]) || 1;
  }
  const matched = txList.find((t) => t.branch === branchName && t.branch_multiplier != null);
  return matched ? Number(matched.branch_multiplier) || 1 : 1;
}

function computeEmployeeBonusesSafe(employees = [], state = window.state) {
  const activeTx = getScopedActiveSalesTx(state);
  return (Array.isArray(employees) ? employees : []).map((emp) => {
    const empTx = activeTx.filter((t) => t.employee_id === emp.id || t.salesperson === emp.name);
    const totalSales = empTx.reduce((sum, t) => sum + (Number(t.total ?? t.amount) || 0), 0);
    const mult = getBranchMultiplierSafe(emp.branch, state);
    const rate = Number(emp.bonus_rate ?? emp.commission_rate) || 0;
    return {
      employee_id: emp.id,
      total_sales: totalSales,
      bonus_amount: totalSales * rate * mult,
    };
  });
}
