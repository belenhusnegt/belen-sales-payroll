// PATCH: auth-rbac.js — remove duplicate guard in syncCashToDb
// Replace the duplicate early-return line in syncCashToDb with a single guard.

async function syncCashToDbGuardCheck(tx) {
  if (
    !dbConnected ||
    !sbClient ||
    isPinSession ||
    (typeof hasSyncAuth === 'function' && !hasSyncAuth()) ||
    !tx
  ) {
    return false;
  }
  return true;
}
