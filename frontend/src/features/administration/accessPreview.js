// Describe the saved workspace, never a role draft. Record conditions are
// illustrative and do not require loading any guest data.
export function previewSections(detail) {
  const f = detail.finance;
  const edit = f.split ? ["expenses.edit"] : ["expenses.create", "expenses.void"];
  const rename = f.split ? ["expenses.rename"] : edit;
  const report = ["dashboard.view", f.split ? "reports.financial.view" : "folios.view"];
  const expenseReport = [
    "dashboard.view",
    "expenses.view",
    ...(f.split ? ["reports.financial.view"] : []),
  ];
  const download = f.split ? ["reports.financial.export"] : [];
  return {
    "Guest accounts": [
      ["View guest accounts", ["folios.view"]],
      [
        "Receive payments",
        ["folios.view", "payments.collect"],
        "Open accounts accept payments toward a balance. Checked-in guests can also pay in advance.",
      ],
      [
        "Add charges",
        ["folios.view", "folios.charge"],
        "The guest must be checked in and the account open.",
      ],
      [
        "Refund guest credit",
        ["folios.view", "payments.refund"],
        "An open account must have credit to refund.",
      ],
      [
        "Reverse a charge or payment",
        ["folios.view", "folios.reverse"],
        "Only eligible entries on open accounts can be reversed.",
      ],
    ],
    Expenses: [
      ["View expenses", ["expenses.view"]],
      ["Record expenses and add categories", ["expenses.view", "expenses.create"]],
      ["Edit expenses", ["expenses.view", ...edit], "Voided expenses cannot be edited.", f.edit],
      [
        "Rename expense categories",
        ["expenses.view", ...rename],
        "Changes apply to existing expenses in this branch.",
        f.rename,
      ],
      ["Void expenses", ["expenses.view", "expenses.void"], "A reason is required."],
    ],
    Reports: [
      [
        "View financial reports",
        report,
        "Includes revenue, payments and outstanding balances.",
        f.reports,
      ],
      ["Export financial reports", [...report, ...download], "Excel and PDF downloads.", f.export],
      ["View expense reports", expenseReport, "", f.expense_reports],
      [
        "Export expense reports",
        [...expenseReport, ...download],
        "Excel and PDF downloads.",
        f.export_expenses,
      ],
    ],
  };
}

export function previewResult(detail, [, required, condition, decision], labels) {
  const missing = required.filter((code) => !detail.effective_codes.includes(code));
  if (detail.workspace_block)
    return {
      allowed: false,
      reason: detail.member.active
        ? "No workspace access at this branch."
        : "This staff account is inactive.",
    };
  const blocked = missing.find((code) => detail.blocked[code]);
  if (blocked)
    return {
      allowed: false,
      reason: (labels[blocked] || blocked) + " · " + detail.blocked[blocked],
    };
  if (missing.length)
    return {
      allowed: false,
      reason:
        "Ask an administrator for " +
        missing.map((code) => "“" + (labels[code] || code) + "”").join(" and ") +
        " at this branch.",
    };
  if (decision === false)
    return { allowed: false, reason: "This action is unavailable at this branch." };
  return {
    allowed: true,
    reason: condition || "The required permissions are active at this branch.",
  };
}
