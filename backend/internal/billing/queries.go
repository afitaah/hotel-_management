package billing

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostNightInsert = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
SELECT b.tenant_id,b.hotel_id,f.id,'CHARGE','ROOM','Accommodation',coalesce(nr.rate,b.nightly_rate),
  d.stay_date,'NIGHT-'||b.id::text||'-'||d.stay_date::text,$3
FROM reservations b
JOIN folios f ON f.reservation_id=b.id AND NOT f.closed
JOIN hotels h ON h.id=b.hotel_id
CROSS JOIN LATERAL (SELECT coalesce($5::date,h.business_date) AS stay_date) d
LEFT JOIN reservation_night_rates nr ON nr.tenant_id=b.tenant_id AND nr.hotel_id=b.hotel_id
  AND nr.reservation_id=b.id AND nr.stay_date=d.stay_date
WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.status='CHECKED_IN'
  AND b.arrival<=d.stay_date AND b.departure>d.stay_date
  AND coalesce(nr.rate,b.nightly_rate)>0 AND ($4='' OR b.id::text=$4)
ON CONFLICT(tenant_id,hotel_id,reference) DO NOTHING`

// CheckoutTotalsSQL uses the same stay dates and recorded payments for guest
// accounts, refunds and checkout. Requires reservations b, folios f, hotels h and tenants t.
const CheckoutTotalsSQL = ` CROSS JOIN LATERAL (SELECT CASE WHEN b.arrival>h.business_date OR b.flexible
 OR EXISTS(SELECT FROM stay_extensions se WHERE se.reservation_id=b.id AND se.automatic) THEN
 (now() AT TIME ZONE t.timezone)::date ELSE h.business_date END AS checkout_day) d
 CROSS JOIN LATERAL (
 SELECT coalesce(sum(amount) FILTER (WHERE kind='CHARGE'),0) charges,
        coalesce(sum(amount) FILTER (WHERE kind='CHARGE' AND category='ROOM'),0) room_charges,
        coalesce(sum(amount) FILTER (WHERE kind='PAYMENT'),0) paid
 FROM folio_entries WHERE folio_id=f.id
 ) totals
 CROSS JOIN LATERAL (
 SELECT array_agg(n.stay_date::text ORDER BY n.stay_date) dates,
        coalesce(sum(n.rate),0) amount,coalesce(bool_or(n.stay_date<h.business_date),false) closed_day
 FROM reservation_night_rates n WHERE b.status='CHECKED_IN' AND NOT f.closed AND n.reservation_id=b.id AND n.rate>0
 AND n.stay_date>=b.arrival AND n.stay_date<least(d.checkout_day,b.departure)
 AND NOT EXISTS (SELECT FROM folio_entries e WHERE e.folio_id=f.id AND e.kind='CHARGE'
 AND e.reference='NIGHT-'||b.id::text||'-'||n.stay_date::text)
 ) pending`

const sqlGetFoliosSelect = `SELECT f.id,b.id reservation_id,b.arrival,b.departure,b.flexible,
 EXISTS(SELECT FROM stay_extensions se WHERE se.reservation_id=b.id AND se.automatic) renewed,
 b.reference,g.name guest,r.number room,b.status,f.closed,
 totals.charges,totals.paid,totals.charges-totals.paid balance,pending.amount pending,
 totals.charges+pending.amount-totals.paid checkout_balance
 FROM folios f JOIN reservations b ON b.id=f.reservation_id
 JOIN hotels h ON h.id=b.hotel_id JOIN tenants t ON t.id=b.tenant_id
 JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id
 ` + CheckoutTotalsSQL + `
 WHERE f.tenant_id=$1 AND f.hotel_id=$2 ORDER BY f.closed,b.reference,f.id LIMIT 500 OFFSET $3`

const sqlGetFolioEntriesSelect = `SELECT id,folio_id,kind,category,description,amount,business_date,reference,reversal_of,created_at,(SELECT name FROM users WHERE id=folio_entries.created_by) actor,EXISTS(SELECT 1 FROM folio_entries z WHERE z.reversal_of=folio_entries.id) reversed FROM folio_entries WHERE tenant_id=$1 AND hotel_id=$2 AND ($3::uuid IS NULL OR folio_id=$3)
ORDER BY created_at DESC,id DESC LIMIT CASE WHEN $3::uuid IS NULL THEN 2000 ELSE NULL END`

// A live arrival ahead of the open accounting day must never receive
// pre-arrival ledger entries. Historical stays retain their open audit date.
const postingDate = `CASE WHEN b.arrival>h.business_date THEN
 (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id=b.tenant_id)
 ELSE h.business_date END`

const sqlPostChargeInsert = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by) SELECT $1,$2,f.id,$4,$5,$6,$7::numeric,` + postingDate + `,$8,$9 FROM folios f JOIN hotels h ON h.id=f.hotel_id JOIN reservations b ON b.id=f.reservation_id WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3 AND NOT f.closed AND $7::numeric > 0 AND (b.status='CHECKED_IN' OR ($4='PAYMENT' AND b.status IN ('CONFIRMED','CHECKED_OUT'))) AND ($4<>'PAYMENT' OR $7::numeric <= coalesce((SELECT sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END) FROM folio_entries e WHERE e.folio_id=f.id),0))`

const sqlPostTaxInsert = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
SELECT f.tenant_id,f.hotel_id,f.id,'CHARGE','TAX','VAT / tax '||h.tax_rate::text||'%',
  round(($4::numeric * h.tax_rate / 100.0),2),` + postingDate + `,$5,$6
FROM folios f JOIN hotels h ON h.id=f.hotel_id JOIN reservations b ON b.id=f.reservation_id
WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3 AND h.tax_rate>0 AND round(($4::numeric * h.tax_rate / 100.0),2)>0`

// Serialize with charges and checkout under LockHotel. Record money received
// today only. Future room nights continue to post on their own business dates.
const sqlAdvancePayment = `INSERT INTO folio_entries
 (tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
 SELECT f.tenant_id,f.hotel_id,f.id,'PAYMENT',$4,'Payment including guest credit',$5::numeric,` + postingDate + `,$6,$7
 FROM folios f JOIN reservations b ON b.id=f.reservation_id JOIN hotels h ON h.id=f.hotel_id
 WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3 AND NOT f.closed AND b.status='CHECKED_IN'
 AND $5::numeric>0 AND $5::numeric>$8::numeric
 AND $8::numeric=(SELECT coalesce(sum(CASE WHEN kind='CHARGE' THEN amount ELSE -amount END),0)
 FROM folio_entries WHERE tenant_id=f.tenant_id AND hotel_id=f.hotel_id AND folio_id=f.id)`

const sqlPaymentWithinBalance = `SELECT $4::numeric > 0 AND $4::numeric <= coalesce((
  SELECT sum(CASE WHEN kind='CHARGE' THEN amount ELSE -amount END)
  FROM folio_entries WHERE tenant_id=$1 AND hotel_id=$2 AND folio_id=$3
),0)`

const sqlPostReverseInsert = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by,reversal_of) SELECT e.tenant_id,e.hotel_id,e.folio_id,e.kind,e.category,$4,-e.amount,` + postingDate + `,(CASE WHEN $6::boolean THEN 'REV-REFUND-' ELSE 'REV-' END)||e.id::text,$5,e.id FROM folio_entries e JOIN folios f ON f.id=e.folio_id JOIN hotels h ON h.id=e.hotel_id JOIN reservations b ON b.id=f.reservation_id WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.id=$3 AND e.reversal_of IS NULL AND NOT f.closed AND e.category<>'ROOM' AND (b.status<>'CHECKED_OUT' OR ($6::boolean AND e.kind='PAYMENT'))`

const sqlFolioOpenBalance = `SELECT NOT f.closed,
 (totals.charges+pending.amount-totals.paid)::text,pending.amount::text
 FROM folios f JOIN reservations b ON b.id=f.reservation_id
 JOIN hotels h ON h.id=b.hotel_id JOIN tenants t ON t.id=b.tenant_id
 ` + CheckoutTotalsSQL + `
 WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3`

const sqlUnreversedPayments = `SELECT e.id::text, e.category, e.amount::text
FROM folio_entries e
WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.folio_id=$3 AND e.kind='PAYMENT' AND e.reversal_of IS NULL
  AND NOT EXISTS(SELECT 1 FROM folio_entries z WHERE z.reversal_of=e.id)
ORDER BY e.created_at DESC, e.id DESC`

const sqlPostRefundRepost = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
SELECT $1,$2,f.id,'PAYMENT',$4,$5,$6::numeric,` + postingDate + `,$7,$8
FROM folios f JOIN hotels h ON h.id=f.hotel_id JOIN reservations b ON b.id=f.reservation_id
WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3 AND NOT f.closed
  AND b.status IN ('CHECKED_IN','CONFIRMED','CHECKED_OUT')
  AND $6::numeric > 0
  AND $6::numeric <= $9::numeric + coalesce((SELECT sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END) FROM folio_entries e WHERE e.folio_id=f.id),0)`

// Only the account remains open after a deferred checkout. The final receipt
// or refund closes it while the hotel lock is held.
const closeSettledAccount = `UPDATE folios f SET closed=true FROM reservations b
 WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3 AND b.id=f.reservation_id
 AND b.status='CHECKED_OUT' AND NOT f.closed AND
 (SELECT sum(CASE WHEN kind='CHARGE' THEN amount ELSE -amount END)
 FROM folio_entries WHERE folio_id=f.id)=0`

// Apply a signed adjustment against each charge, capped at the unpaid total.
// Preserve original room references for night audit and never create a receipt.
const waiveBalance = `WITH charges AS (
 SELECT e.*,coalesce(sum(e.amount) OVER (ORDER BY e.created_at DESC,e.id
 ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) prior
 FROM folio_entries e WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.folio_id=$3
 AND e.kind='CHARGE' AND e.reversal_of IS NULL
 AND NOT EXISTS(SELECT FROM folio_entries z WHERE z.reversal_of=e.id)
)
INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by,reversal_of)
 SELECT e.tenant_id,e.hotel_id,e.folio_id,'CHARGE','WAIVER',$4,-least(e.amount,$6::numeric-e.prior),
 ` + postingDate + `,'REV-WAIVER-'||e.id::text,$5,e.id
 FROM charges e JOIN folios f ON f.id=e.folio_id JOIN reservations b ON b.id=f.reservation_id
 JOIN hotels h ON h.id=b.hotel_id WHERE e.prior<$6::numeric AND NOT f.closed AND b.status='CHECKED_IN'`
