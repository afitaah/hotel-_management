package subscriptions

// One price per agreement group. Divide integer cents in stable hotel ID
// order, leaving the existing exclusion constraint to reject any overlap.
const scheduleSQL = `WITH branches AS (
 SELECT h.id,h.name,t.name payer,t.timezone,p.amount,p.commission_rate,
 row_number() OVER (ORDER BY h.id) AS ordinal,count(*) OVER () AS n
 FROM hotels h JOIN tenants t ON t.id=h.tenant_id
 JOIN subscription_plans p ON p.id=$3 AND p.country=t.country AND p.currency=t.currency
 WHERE t.id=$1 AND t.active AND h.active AND t.name=$8 AND h.id::text=ANY($12::text[])
 AND $4::date>date_trunc('month',now() AT TIME ZONE t.timezone)
 AND (p.commission_rate=0 OR $10::boolean)
 AND EXISTS(SELECT FROM billing_members m WHERE m.tenant_id=t.id AND m.hotel_id=h.id AND m.level='manager')
), batch AS (
 SELECT gen_random_uuid() AS gid FROM branches WHERE id=$2 AND name=$9
 AND n=cardinality($12::text[]) AND (amount=0 OR amount*100>=n)
 AND ($11::text<>'company' OR n=(SELECT count(*) FROM hotels WHERE tenant_id=$1 AND active))
), saved AS (
 INSERT INTO hotel_agreements(tenant_id,hotel_id,plan_id,payer,property_name,timezone,starts,ends,acceptance,created_by,coverage,group_id,fixed_share,grace_days)
 SELECT $1,id,$3,payer,name,timezone,$4,$5,$6,$7,$11,
 CASE WHEN $11<>'hotel' THEN gid END,
 CASE WHEN $11<>'hotel' THEN ((amount*100)::bigint/n + CASE WHEN ordinal<=(amount*100)::bigint%n THEN 1 ELSE 0 END)/100.0 END,$13
 FROM branches CROSS JOIN batch RETURNING hotel_id,id
) SELECT id::text FROM saved WHERE hotel_id=$2`
