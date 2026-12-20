// 5. finance-tabs.js — Finance Extension Tabs & Shared Financial Bridges
(function () {
  window.BelenFinanceBridge = {
    getOrgId: function () {
      return typeof STATE_ROW_ID === "string" ? STATE_ROW_ID : "org_default_v1";
    },
    getAccountBalances: function () {
      return typeof getAccountBalances === "function"
        ? getAccountBalances()
        : { cashBal: 0, bankBal: 0, netBal: 0 };
    },
    getActiveSales: function () {
      return typeof getActiveSalesTx === "function" ? getActiveSalesTx() : [];
    },
    getActiveCash: function () {
      return typeof getActiveCashTx === "function" ? getActiveCashTx() : [];
    },
    getPayrollRows: function () {
      return typeof getCurrentMonthPayrollRows === "function" ? getCurrentMonthPayrollRows() : [];
    }
  };
})();
