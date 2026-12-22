package billing

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostNightInsert = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
SELECT b.tenant_id,b.hotel_id,f.id,'CHARGE','ROOM','Accommodation',
  coalesce(
    (SELECT nr.rate FROM reservation_night_rates nr
      WHERE nr.tenant_id=b.tenant_id AND nr.hotel_id=b.hotel_id AND nr.reservation_id=b.id AND nr.stay_date=h.business_date),
    b.nightly_rate
  ),
  h.business_date,'NIGHT-'||b.id::text||'-'||h.business_date::text,$3
FROM reservations b
JOIN folios f ON f.reservation_id=b.id
JOIN hotels h ON h.id=b.hotel_id
WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.status='CHECKED_IN'
  AND b.arrival<=h.business_date AND b.departure>h.business_date
  AND coalesce(
    (SELECT nr.rate FROM reservation_night_rates nr
      WHERE nr.tenant_id=b.tenant_id AND nr.hotel_id=b.hotel_id AND nr.reservation_id=b.id AND nr.stay_date=h.business_date),
    b.nightly_rate
  )>0
  AND ($4='' OR b.id::text=$4)
ON CONFLICT(tenant_id,hotel_id,reference) DO NOTHING`

const sqlGetFoliosSelect = `SELECT f.id,b.reference,g.name guest,r.number room,b.status,f.closed,coalesce(sum(e.amount) FILTER(WHERE e.kind='CHARGE'),0) charges,coalesce(sum(e.amount) FILTER(WHERE e.kind='PAYMENT'),0) paid,coalesce(sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END),0) balance FROM folios f JOIN reservations b ON b.id=f.reservation_id JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id LEFT JOIN folio_entries e ON e.folio_id=f.id WHERE f.tenant_id=$1 AND f.hotel_id=$2 GROUP BY f.id,b.reference,g.name,r.number,b.status ORDER BY f.closed,b.reference LIMIT 500`

const sqlGetFolioEntriesSelect = `SELECT id,folio_id,kind,category,description,amount,business_date,reference,reversal_of,EXISTS(SELECT 1 FROM folio_entries z WHERE z.reversal_of=folio_entries.id) reversed FROM folio_entries WHERE tenant_id=$1 AND hotel_id=$2 ORDER BY created_at DESC LIMIT 2000`

const sqlPostChargeInsert = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by) SELECT $1,$2,f.id,$4,$5,$6,$7::numeric,h.business_date,$8,$9 FROM folios f JOIN hotels h ON h.id=f.hotel_id JOIN reservations b ON b.id=f.reservation_id WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3 AND NOT f.closed AND $7::numeric > 0 AND (b.status='CHECKED_IN' OR ($4='PAYMENT' AND b.status='CONFIRMED')) AND ($4<>'PAYMENT' OR $7::numeric <= coalesce((SELECT sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END) FROM folio_entries e WHERE e.folio_id=f.id),0))`

const sqlPostTaxInsert = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
SELECT f.tenant_id,f.hotel_id,f.id,'CHARGE','TAX','VAT / tax '||h.tax_rate::text||'%',
  round(($4::numeric * h.tax_rate / 100.0),2),h.business_date,$5,$6
FROM folios f JOIN hotels h ON h.id=f.hotel_id
WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3 AND h.tax_rate>0 AND round(($4::numeric * h.tax_rate / 100.0),2)>0
ON CONFLICT(tenant_id,hotel_id,reference) DO NOTHING`

const sqlPaymentWithinBalance = `SELECT $4::numeric > 0 AND $4::numeric <= coalesce((
  SELECT sum(CASE WHEN kind='CHARGE' THEN amount ELSE -amount END)
  FROM folio_entries WHERE tenant_id=$1 AND hotel_id=$2 AND folio_id=$3
),0)`

const sqlPostReverseInsert = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by,reversal_of) SELECT e.tenant_id,e.hotel_id,e.folio_id,e.kind,e.category,$4,-e.amount,h.business_date,'REV-'||e.id::text,$5,e.id FROM folio_entries e JOIN folios f ON f.id=e.folio_id JOIN hotels h ON h.id=e.hotel_id WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.id=$3 AND e.reversal_of IS NULL AND NOT f.closed AND e.category<>'ROOM'`

const sqlFolioOpenBalance = `SELECT NOT f.closed, coalesce(sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END),0)
FROM folios f LEFT JOIN folio_entries e ON e.folio_id=f.id
WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3
GROUP BY f.id, f.closed`

const sqlUnreversedPayments = `SELECT e.id::text, e.category, e.amount::text
FROM folio_entries e
WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.folio_id=$3 AND e.kind='PAYMENT' AND e.reversal_of IS NULL
  AND NOT EXISTS(SELECT 1 FROM folio_entries z WHERE z.reversal_of=e.id)
ORDER BY e.created_at DESC, e.id DESC`

const sqlPostRefundRepost = `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by)
SELECT $1,$2,f.id,'PAYMENT',$4,$5,$6::numeric,h.business_date,$7,$8
FROM folios f JOIN hotels h ON h.id=f.hotel_id JOIN reservations b ON b.id=f.reservation_id
WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3 AND NOT f.closed
  AND (b.status='CHECKED_IN' OR b.status='CONFIRMED')
  AND $6::numeric > 0
  AND $6::numeric <= coalesce((SELECT sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END) FROM folio_entries e WHERE e.folio_id=f.id),0)`
