package access

import (
	"os"
	"strings"
)

// Enable only after the tenant's effective access comparison is approved.
// An empty list (including on rollback) keeps all legacy rules.
func SplitFinance(tenant string) bool {
	tenant = financeID(tenant)
	if tenant == "" {
		return false
	}
	for _, id := range strings.Split(os.Getenv("HMS_SPLIT_FINANCE_TENANTS"), ",") {
		if financeID(id) == tenant {
			return true
		}
	}
	return false
}

func financeID(id string) string {
	return strings.ReplaceAll(strings.Trim(strings.ToLower(strings.TrimSpace(id)), "{}"), "-", "")
}

type FinancialAccess struct {
	Split          bool `json:"split"`
	Edit           bool `json:"edit"`
	Rename         bool `json:"rename"`
	Reports        bool `json:"reports"`
	ExpenseReports bool `json:"expense_reports"`
	Export         bool `json:"export"`
	ExportExpenses bool `json:"export_expenses"`
}

func Finance(s Scope) FinancialAccess {
	return FinancialPolicy(s.Perm, SplitFinance(s.Tenant))
}

// Evaluate the combined, module-filtered branch scope. Never copy permissions
// from a role into another role or persist derived rights as direct grants.
func FinancialPolicy(p map[string]bool, split bool) FinancialAccess {
	edit := p["expenses.create"] && p["expenses.void"]
	rename, summary, expenseReports, export := edit, p["folios.view"], p["expenses.view"], true
	if split {
		edit, rename = p["expenses.edit"], p["expenses.rename"]
		summary = p["reports.financial.view"]
		expenseReports = expenseReports && summary
		export = p["reports.financial.export"]
	}
	reports := p["dashboard.view"] && summary
	expenseReports = p["dashboard.view"] && expenseReports
	return FinancialAccess{
		Split: split, Edit: p["expenses.view"] && edit, Rename: p["expenses.view"] && rename,
		Reports: reports, ExpenseReports: expenseReports,
		Export: reports && export, ExportExpenses: expenseReports && export,
	}
}
