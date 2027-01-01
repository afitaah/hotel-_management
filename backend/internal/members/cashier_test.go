package members

import (
	"slices"
	"testing"
)

func TestCustomizedCashierCannotSpawnStaffCopy(t *testing.T) {
	for _, role := range standard {
		if role.Code != "CASHIER" {
			continue
		}
		factory := append(slices.Clone(role.Permissions), "folios.reverse")
		if !factoryCashier(role, factory) || factoryCashier(role, append(factory, "expenses.void")) ||
			factoryCashier(role, []string{"folios.view"}) {
			t.Fatal("only the legacy factory cashier may use the template fallback")
		}
		return
	}
	t.Fatal("missing cashier template")
}
