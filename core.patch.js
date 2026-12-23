// PATCH: core.js — getActiveOrgId() & org-scoped POS merge helper
// Apply inside core.js where active org resolution and quick-POS merging are defined.

function getActiveOrgId(state = window.state) {
  const sessionOrg =
    window.currentBranchPinSession?.orgId ||
    state?.session?.org_id ||
    state?.org_id ||
    window.CURRENT_ORG_ID ||
    null;
  return sessionOrg || (typeof STATE_ROW_ID !== 'undefined' ? STATE_ROW_ID : null);
}

function normalizePayType(payType) {
  const raw = String(payType || '').trim().toLowerCase();
  if (raw === 'card' || raw === 'карт') return 'Карт';
  if (raw === 'bank' || raw === 'bank_qr' || raw === 'qr' || raw === 'банк') return 'Банк';
  if (raw === 'cash' || raw === 'бэлэн') return 'Бэлэн';
  if (raw === 'credit' || raw === 'loan' || raw === 'зээл') return 'Зээл';
  return payType || 'Бэлэн';
}

function mergeQuickSalesIntoSalesList(salesList = [], quickSales = [], state = window.state) {
  const activeOrgId = getActiveOrgId(state);
  const base = Array.isArray(salesList) ? salesList : [];
  const quick = (Array.isArray(quickSales) ? quickSales : []).filter((item) => {
    if (!item || item.is_deleted) return false;
    if (!activeOrgId) return true;
    const itemOrg = item.org_id || item.orgId || null;
    return !itemOrg || String(itemOrg) === String(activeOrgId);
  });

  const seenIds = new Set(base.map((row) => String(row?.id ?? '')));
  const mappedQuick = quick
    .filter((item) => !seenIds.has(String(item?.id ?? '')))
    .map((item) => ({
      ...item,
      is_quick_pos: true,
      pay_type: normalizePayType(item.pay_type || item.payment_type),
      reconciled: Boolean(item.reconciled),
    }));

  return [...base, ...mappedQuick];
}
