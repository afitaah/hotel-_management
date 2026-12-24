DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM control.operators WHERE active)
 OR NOT EXISTS (SELECT FROM site_et.installation_defaults WHERE country='ET')
 OR NOT EXISTS (SELECT FROM site_so.installation_defaults WHERE country='SO')
 OR EXISTS (SELECT FROM site_et.users WHERE email LIKE '%@demo.local')
 OR EXISTS (SELECT FROM site_so.users WHERE email LIKE '%@demo.local')
 OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('hms_app','hms_so','hms_control')
    AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
 OR has_schema_privilege('hms_app','site_so','USAGE')
 OR has_schema_privilege('hms_so','site_et','USAGE')
 OR has_schema_privilege('hms_control','site_et','USAGE')
 OR has_schema_privilege('hms_control','site_so','USAGE')
 OR has_schema_privilege('hms_app','control','USAGE')
 OR has_schema_privilege('hms_so','control','USAGE')
 OR NOT has_table_privilege('hms_app','site_et.reservations','SELECT')
 OR NOT has_table_privilege('hms_so','site_so.reservations','SELECT')
 OR EXISTS (SELECT FROM pg_class WHERE oid IN ('site_et.folio_entries'::regclass,
    'site_so.folio_entries'::regclass,'site_et.reservations'::regclass,
    'site_so.reservations'::regclass) AND NOT relrowsecurity)
 THEN RAISE EXCEPTION 'HotelHub production data or role checks failed'; END IF;
END $$;
