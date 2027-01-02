package dashboard

import (
	"context"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

type report struct {
	permission, query string
}

// Dates are inclusive. Keep all reporting queries scoped to the selected property.
// Reversal amounts are already signed in the ledger.
var reports = map[string]report{
	"expenses": {"expenses.view", `SELECT ` + expenseDate + ` AS day,paid_date,category,reason,payee,paid_by,method,receipt_no,recorder,amount
 FROM hotel_expenses e WHERE tenant_id=$1 AND hotel_id=$2 AND void_at IS NULL
 AND ` + expenseDate + ` BETWEEN $3::date AND $4::date ORDER BY day DESC,created_at DESC`},
	"finance": {"folios.view", `SELECT ` + entryDate + ` AS day,
 sum(CASE WHEN kind='CHARGE' AND category<>'TAX' THEN amount ELSE 0 END) revenue,
 sum(CASE WHEN kind='CHARGE' AND category='TAX' THEN amount ELSE 0 END) tax,
 sum(CASE WHEN kind='CHARGE' THEN amount ELSE 0 END) charges,
 sum(CASE WHEN kind='PAYMENT' THEN amount ELSE 0 END) collected
 FROM folio_entries e WHERE tenant_id=$1 AND hotel_id=$2 AND ` + entryDate + ` BETWEEN $3::date AND $4::date
 GROUP BY 1 ORDER BY day DESC`},
	"payments": {"folios.view", `SELECT ` + entryDate + ` AS day,
 sum(CASE WHEN category='CASH' THEN amount ELSE 0 END) cash,
 sum(CASE WHEN category='BANK' THEN amount ELSE 0 END) bank,
 sum(CASE WHEN category='MOBILE_MANUAL' THEN amount ELSE 0 END) mobile,
 sum(CASE WHEN category NOT IN ('CASH','BANK','MOBILE_MANUAL') THEN amount ELSE 0 END) other,
 sum(amount) collected FROM folio_entries e WHERE tenant_id=$1 AND hotel_id=$2 AND kind='PAYMENT'
 AND ` + entryDate + ` BETWEEN $3::date AND $4::date GROUP BY 1 ORDER BY day DESC`},
	"adjustments": {"folios.view", `SELECT ` + entryDate + ` AS day,b.reference,g.name guest,r.number room,
 CASE WHEN e.kind='PAYMENT' THEN 'Refund' ELSE 'Waiver' END adjustment,
 e.description reason,u.name staff,-e.amount-coalesce(a.amount,0) amount
 FROM folio_entries e JOIN folios f ON f.id=e.folio_id JOIN reservations b ON b.id=f.reservation_id
 JOIN rooms r ON r.id=b.room_id JOIN guests g ON g.id=b.guest_id JOIN users u ON u.id=e.created_by
 LEFT JOIN folio_entries a ON a.folio_id=f.id AND e.kind='PAYMENT' AND a.kind='PAYMENT'
 AND a.reference=left('REFUND-ADJ-'||replace(e.reversal_of::text,'-',''),28)
 WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND ` + entryDate + ` BETWEEN $3::date AND $4::date
 AND e.reversal_of IS NOT NULL AND (e.reference LIKE 'REV-REFUND-%' OR e.reference LIKE 'REV-WAIVER-%')
 ORDER BY day DESC,e.created_at DESC,e.id`},
	"balances": {"folios.view", `SELECT b.reference,r.number room,g.name guest,
 sum(CASE WHEN e.business_date<$3::date THEN e.delta ELSE 0 END) opening,
 sum(CASE WHEN e.business_date>=$3::date THEN e.delta ELSE 0 END) movement,
 sum(e.delta) balance FROM (
 SELECT folio_id,` + entryDate + ` AS business_date,CASE WHEN kind='CHARGE' THEN amount ELSE -amount END delta
 FROM folio_entries e WHERE tenant_id=$1 AND hotel_id=$2 AND ` + entryDate + `<=$4::date
 ) e JOIN folios f ON f.id=e.folio_id JOIN reservations b ON b.id=f.reservation_id
 JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id
 WHERE f.tenant_id=$1 AND f.hotel_id=$2 GROUP BY b.reference,r.number,g.name
 HAVING sum(e.delta)>0 ORDER BY balance DESC,b.reference`},
	"occupancy": {"rooms.view", `WITH days AS (
 SELECT $3::date+n AS day FROM generate_series(0, $4::date-$3::date) n
 ), inventory AS (SELECT count(*) capacity FROM rooms WHERE tenant_id=$1 AND hotel_id=$2 AND active)
 SELECT d.day,count(DISTINCT b.room_id) occupied,i.capacity,
 round(100.0*count(DISTINCT b.room_id)/nullif(i.capacity,0),1) occupancy
 FROM days d CROSS JOIN inventory i JOIN tenants t ON t.id=$1
 LEFT JOIN reservations b ON b.tenant_id=$1 AND b.hotel_id=$2 AND b.arrival<=d.day
 AND (b.status='CHECKED_IN' OR (b.status='CHECKED_OUT' AND b.checkout_on>d.day))
 WHERE d.day<=(now() AT TIME ZONE t.timezone)::date
 GROUP BY d.day,i.capacity ORDER BY d.day DESC`},
	"stays": {"reservations.view", `SELECT r.number room,g.name guest,b.reference,b.arrival,b.departure planned,
 b.checkout_on checkout,b.status,CASE WHEN b.status='CHECKED_IN' THEN
 greatest(0,(now() AT TIME ZONE t.timezone)::date-b.arrival) ELSE b.checkout_on-b.arrival END nights
 FROM reservations b JOIN rooms r ON r.id=b.room_id JOIN guests g ON g.id=b.guest_id JOIN tenants t ON t.id=b.tenant_id
 WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.status IN ('CHECKED_IN','CHECKED_OUT')
 AND b.arrival<=$4::date AND coalesce(b.checkout_on,CASE WHEN b.status='CHECKED_IN'
 THEN (now() AT TIME ZONE t.timezone)::date ELSE b.arrival END)>=$3::date ORDER BY b.arrival DESC,b.reference`},
	"housekeeping": {"housekeeping.view", `SELECT coalesce(nullif(hm.display_name,''),hu.name,nullif(k.assignee,''),'Unassigned') staff,
 count(*) tasks,count(*) FILTER(WHERE status='PENDING') pending,
 count(*) FILTER(WHERE status='IN_PROGRESS') in_progress,count(*) FILTER(WHERE status='DONE') done
 FROM housekeeping_tasks k JOIN tenants t ON t.id=k.tenant_id
 LEFT JOIN memberships hm ON hm.tenant_id=k.tenant_id AND k.assignee='staff:'||hm.user_id::text
 LEFT JOIN users hu ON hu.id=hm.user_id
 WHERE k.tenant_id=$1 AND k.hotel_id=$2 AND (k.created_at AT TIME ZONE t.timezone)::date BETWEEN $3::date AND $4::date
 GROUP BY 1 ORDER BY tasks DESC,staff`},
	"staff": {"audit.view", `SELECT (a.created_at AT TIME ZONE t.timezone)::date AS day,u.name staff,a.action,count(*) actions
 FROM audit_logs a JOIN tenants t ON t.id=a.tenant_id JOIN users u ON u.id=a.user_id
 WHERE a.tenant_id=$1 AND a.hotel_id=$2 AND a.result='success'
 AND ` + access.HotelStaffAuditSQL + `
 AND (a.created_at AT TIME ZONE t.timezone)::date BETWEEN $3::date AND $4::date
 GROUP BY 1,u.id,u.name,a.action ORDER BY day DESC,staff,a.action`},
}

func GetReport(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if b.S("type") == "housekeeping" && access.Has(s, "housekeeping.assigned") {
		return nil, httpx.Denied()
	}
	spec, ok := reports[b.S("type")]
	if !ok {
		return nil, httpx.Bad("Choose a report.")
	}
	f := access.Finance(s)
	exporting := b.S("export") != ""
	switch spec.permission {
	case "folios.view":
		if !f.Reports || (exporting && !f.Export) {
			return nil, httpx.Denied()
		}
	case "expenses.view":
		if !f.ExpenseReports || (exporting && !f.ExportExpenses) {
			return nil, httpx.Denied()
		}
	default:
		if err := access.Require(s, spec.permission); err != nil {
			return nil, err
		}
	}
	if !validRange(b) {
		return nil, httpx.Bad("Choose a valid period of up to 366 days.")
	}
	args := []any{s.Tenant, s.Hotel, b.S("from"), b.S("to")}
	if spec.permission == "folios.view" || spec.permission == "expenses.view" {
		activity, err := activityDates(b)
		if err != nil {
			return nil, err
		}
		args = append(args, activity)
	}
	return database.List(ctx, tx, spec.query, args...)
}
