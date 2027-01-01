package access

import "testing"

func TestFinancialPolicy(t *testing.T) {
	codes := []string{"dashboard.view", "folios.view", "expenses.view", "expenses.create", "expenses.void", "expenses.edit", "expenses.rename", "reports.financial.view", "reports.financial.export"}
	for mask := 0; mask < 1<<len(codes); mask++ {
		p := map[string]bool{}
		for i, c := range codes {
			p[c] = mask&(1<<i) != 0
		}
		old := FinancialPolicy(p, false)
		edit := p["expenses.view"] && p["expenses.create"] && p["expenses.void"]
		reports := p["dashboard.view"] && p["folios.view"]
		expenses := p["dashboard.view"] && p["expenses.view"]
		if old.Edit != edit || old.Rename != edit || old.Reports != reports || old.Export != reports || old.ExpenseReports != expenses || old.ExportExpenses != expenses {
			t.Fatalf("legacy mismatch %v", p)
		}
		next := FinancialPolicy(p, true)
		reports = p["dashboard.view"] && p["reports.financial.view"]
		expenses = reports && p["expenses.view"]
		if next.Edit != (p["expenses.edit"] && p["expenses.view"]) || next.Rename != (p["expenses.rename"] && p["expenses.view"]) ||
			next.Reports != reports || next.Export != (reports && p["reports.financial.export"]) ||
			next.ExpenseReports != expenses || next.ExportExpenses != (expenses && p["reports.financial.export"]) {
			t.Fatalf("split mismatch %v", p)
		}
	}
}

func TestFinanceOptIn(t *testing.T) {
	const id = "ab000000-0000-4000-8000-000000000001"
	t.Setenv("HMS_SPLIT_FINANCE_TENANTS", "")
	if SplitFinance(id) {
		t.Fatal("default must preserve existing access")
	}
	t.Setenv("HMS_SPLIT_FINANCE_TENANTS", " , "+id)
	if !SplitFinance("AB000000000040008000000000000001") || SplitFinance("") || SplitFinance("ab000000-0000-4000-8000-000000000002") {
		t.Fatal("tenant selection mismatch")
	}
}
