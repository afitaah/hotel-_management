package dashboard

// $5 selects the activity view. Keep the original business dates intact for accounting.
// Use the hotel's timezone for entry timestamps and the actual paid date for expenses.
const entryDate = `(CASE WHEN $5::boolean THEN
 (e.created_at AT TIME ZONE (SELECT timezone FROM tenants WHERE id=$1))::date ELSE e.business_date END)`
const expenseDate = `(CASE WHEN $5::boolean THEN e.paid_date ELSE e.business_date END)`

// Occupancy is live. Only financial movements use the selected range.

const sqlGetDashboardSelect = `WITH dates AS (
 SELECT coalesce($6::date,h.business_date) first_day, coalesce($7::date,h.business_date) last_day, h.business_date,(now() AT TIME ZONE t.timezone)::date today
 FROM hotels h JOIN tenants t ON t.id=h.tenant_id WHERE h.tenant_id=$1 AND h.id=$2
), inventory AS (
 SELECT CASE
 WHEN EXISTS (SELECT FROM reservations b WHERE b.room_id=r.id AND b.status='CHECKED_IN') THEN 'occupied'
 WHEN EXISTS (SELECT FROM reservations b WHERE b.room_id=r.id AND b.status='CONFIRMED'
              AND b.arrival<=d.today AND b.departure>d.today) THEN 'reserved'
 WHEN r.housekeeping='CLEAN' AND rt.active THEN 'ready' ELSE 'blocked' END state
 FROM rooms r JOIN room_types rt ON rt.id=r.type_id CROSS JOIN dates d
 WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.active
), balances AS (
 SELECT e.folio_id,sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END) amount
 FROM folio_entries e JOIN folios f ON f.id=e.folio_id
 WHERE $3::boolean AND e.tenant_id=$1 AND e.hotel_id=$2 AND NOT f.closed GROUP BY e.folio_id
)
SELECT d.business_date,d.today,inventory.*,desk.*,
 CASE WHEN $4::boolean THEN spending.total END expenses,
 CASE WHEN $4 AND $3 THEN ledger.paid-spending.total END net_movement,
 CASE WHEN $4 THEN (SELECT jsonb_agg(recent) FROM (
   SELECT ` + expenseDate + ` AS day,e.category,e.amount,e.reason,e.paid_by,e.payee,e.method
   FROM hotel_expenses e WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND ` + expenseDate + ` BETWEEN d.first_day AND d.last_day AND e.void_at IS NULL
   ORDER BY day DESC,e.created_at DESC LIMIT 5) recent) END recent_expenses,
 CASE WHEN $3 THEN ledger.charges END revenue,
 CASE WHEN $3 THEN ledger.paid END collections,
 CASE WHEN $3 THEN (SELECT coalesce(sum(greatest(amount,0)),0) FROM balances) END outstanding
FROM dates d CROSS JOIN (
 SELECT count(*) rooms,count(*) FILTER(WHERE state='occupied') occupied,
 count(*) FILTER(WHERE state='reserved') reserved,count(*) FILTER(WHERE state='ready') clean,
 count(*) FILTER(WHERE state='blocked') blocked FROM inventory
) inventory CROSS JOIN LATERAL (
 SELECT count(*) FILTER(WHERE status='CONFIRMED' AND arrival=d.today) arrivals,
 count(*) FILTER(WHERE status='CONFIRMED' AND arrival<d.today) late_arrivals,
 count(*) FILTER(WHERE status='CHECKED_IN' AND departure=d.today) departures,
 count(*) FILTER(WHERE status='CHECKED_IN' AND departure<d.today) overdue
 FROM reservations WHERE tenant_id=$1 AND hotel_id=$2
) desk CROSS JOIN LATERAL (
 SELECT coalesce(sum(amount) FILTER(WHERE kind='CHARGE'),0) charges,
 coalesce(sum(amount) FILTER(WHERE kind='PAYMENT'),0) paid
 FROM folio_entries e WHERE $3 AND tenant_id=$1 AND hotel_id=$2 AND ` + entryDate + ` BETWEEN d.first_day AND d.last_day
) ledger CROSS JOIN LATERAL (
 SELECT coalesce(sum(amount),0) total FROM hotel_expenses e
 WHERE $4 AND tenant_id=$1 AND hotel_id=$2 AND ` + expenseDate + ` BETWEEN d.first_day AND d.last_day AND void_at IS NULL
) spending`
