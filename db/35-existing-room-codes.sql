-- Run after 34 with psql -X -1 -v ON_ERROR_STOP=1 -v site=...
SET LOCAL lock_timeout='3s';
SELECT :'site' AS code_schema WHERE :'site' IN ('public','somalia') OR :'site' ~ '^site_[a-z]{2}$'
\gset
SET LOCAL search_path TO :"code_schema",pg_catalog;
LOCK TABLE room_types IN SHARE ROW EXCLUSIVE MODE;
DO $$
DECLARE r record; prefix text; suffix integer;
BEGIN
 FOR r IN SELECT id,tenant_id,hotel_id,trim(name) AS name FROM room_types WHERE type_code IS NULL ORDER BY hotel_id,name,id LOOP
  prefix := CASE regexp_replace(upper(r.name),' ROOM$','')
    WHEN 'SINGLE' THEN 'SGL' WHEN 'DOUBLE' THEN 'DBL' WHEN 'DELUXE' THEN 'DLX'
    WHEN 'SUITE' THEN 'STE' WHEN 'FAMILY' THEN 'FAM' WHEN 'STANDARD' THEN 'STD' WHEN 'TWIN' THEN 'TWN'
    ELSE rpad(coalesce(nullif(regexp_replace(upper(r.name) COLLATE "C",'[^A-Z]','','g'),''),'RMT'),3,'X') END;
  SELECT coalesce(max(right(type_code,3)::integer),0)+1 INTO suffix FROM room_types
    WHERE tenant_id=r.tenant_id AND hotel_id=r.hotel_id;
  IF suffix>999 THEN
    SELECT n INTO suffix FROM generate_series(1,999) n WHERE NOT EXISTS (
      SELECT FROM room_types WHERE tenant_id=r.tenant_id AND hotel_id=r.hotel_id AND type_code=prefix||lpad(n::text,3,'0')
    ) ORDER BY n LIMIT 1;
    IF suffix IS NULL THEN RAISE EXCEPTION 'No free code for %',prefix; END IF;
  END IF;
  UPDATE room_types SET type_code=prefix||lpad(suffix::text,3,'0') WHERE id=r.id;
 END LOOP;
END $$;
