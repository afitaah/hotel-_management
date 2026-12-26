-- Use psql -1 -v ON_ERROR_STOP=1 as the database owner after both local sites exist.
\getenv control_key HMS_CONTROL_KEY
\getenv initial_secret HMS_CONTROL_INITIAL
\if :{?production_bootstrap}
\getenv operator_email HMS_CONTROL_EMAIL
\set et_schema site_et
\set so_schema site_so
\else
\set operator_email super@local.test
\set et_schema public
\set so_schema somalia
\endif
CREATE ROLE hms_control LOGIN PASSWORD :'control_key';
CREATE SCHEMA control;
REVOKE ALL ON SCHEMA control FROM PUBLIC;
GRANT USAGE ON SCHEMA control TO hms_control;

CREATE TABLE control.operators (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL,
 password_hash text NOT NULL, active boolean NOT NULL DEFAULT true
);
INSERT INTO control.operators(email,password_hash)
VALUES (lower(:'operator_email'),public.crypt(:'initial_secret',public.gen_salt('bf',12)));
CREATE TABLE control.sessions (
 token_hash text PRIMARY KEY, operator_id uuid NOT NULL REFERENCES control.operators(id),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes'
);
CREATE TABLE control.platforms (
 country text PRIMARY KEY CHECK (country ~ '^[A-Z]{2}$'),
 currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'), timezone text NOT NULL,
 db_schema name UNIQUE, web_port integer UNIQUE, api_port integer UNIQUE,
 revision integer NOT NULL DEFAULT 1
);
INSERT INTO control.platforms VALUES ('ET','ETB','Africa/Addis_Ababa',:'et_schema',5173,8080,1),
 ('SO','USD','Africa/Mogadishu',:'so_schema',5174,8081,1);
CREATE TABLE control.events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, recorded_at timestamptz NOT NULL DEFAULT now(),
 operator_id uuid NOT NULL REFERENCES control.operators(id), action text NOT NULL, country text, detail text NOT NULL
);
GRANT SELECT ON control.operators,control.platforms,control.events TO hms_control;
GRANT SELECT,INSERT,DELETE ON control.sessions TO hms_control;
GRANT INSERT(country,currency,timezone), UPDATE(currency,revision) ON control.platforms TO hms_control;
GRANT INSERT(operator_id,action,country,detail) ON control.events TO hms_control;

-- Only the database owner can bind a platform to a schema. Local APIs read one row.
CREATE FUNCTION control.bind_site(code text, site name, app name, web integer, api integer)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 UPDATE control.platforms SET db_schema=site,web_port=web,api_port=api
 WHERE country=code AND (db_schema IS NULL OR db_schema=site);
 IF NOT FOUND THEN RAISE EXCEPTION 'Platform unavailable'; END IF;
 EXECUTE format('CREATE VIEW %I.installation_defaults AS SELECT country,currency,timezone,revision FROM control.platforms WHERE country=%L',site,code);
 EXECUTE format('GRANT SELECT ON %I.installation_defaults TO %I',site,app);
END $$;
REVOKE ALL ON FUNCTION control.bind_site FROM PUBLIC;
SELECT control.bind_site('ET',:'et_schema','hms_app',5173,8080);
SELECT control.bind_site('SO',:'so_schema','hms_so',5174,8081);

CREATE FUNCTION control.admins(code text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE site name; result jsonb;
BEGIN
 SELECT db_schema INTO site FROM control.platforms WHERE country=code;
 IF site IS NULL THEN RETURN '[]'::jsonb; END IF;
 EXECUTE format('SELECT coalesce(jsonb_agg(jsonb_build_object(''id'',id,''name'',name,''email'',email,''active'',active) ORDER BY name),''[]'') FROM %I.users WHERE platform_admin',site) INTO result;
 RETURN result;
END $$;

CREATE FUNCTION control.add_admin(code text, fullname text, mail text, hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE site name; uid uuid;
BEGIN
 SELECT db_schema INTO STRICT site FROM control.platforms WHERE country=code AND db_schema IS NOT NULL;
 EXECUTE format('INSERT INTO %I.users(name,email,password_hash,platform_admin,must_change_password) VALUES ($1,$2,$3,true,true) RETURNING id',site)
 INTO uid USING fullname,mail,hash;
 EXECUTE format('INSERT INTO %I.platform_capabilities(user_id,capability) SELECT $1,unnest($2)',site)
 USING uid,ARRAY['tenants.manage','tenant_workspace.enter','tenant_config.manage','tenant_operations.manage','access.delegate','audit.view'];
END $$;

CREATE FUNCTION control.admin_status(code text,uid uuid,enabled boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE site name; mail text; remaining int;
BEGIN
 SELECT db_schema INTO STRICT site FROM control.platforms WHERE country=code AND db_schema IS NOT NULL FOR UPDATE;
 EXECUTE format('UPDATE %I.users SET active=$2 WHERE id=$1 AND platform_admin AND active<>$2 RETURNING email',site)
 INTO STRICT mail USING uid,enabled;
 IF NOT enabled THEN
   EXECUTE format('SELECT count(*) FROM %I.users WHERE active AND platform_admin',site) INTO remaining;
   IF remaining=0 THEN RAISE EXCEPTION 'Last active administrator' USING ERRCODE='P0002'; END IF;
   EXECUTE format('DELETE FROM %I.sessions WHERE user_id=$1',site) USING uid;
   EXECUTE format('DELETE FROM %I.mfa_challenges WHERE user_id=$1',site) USING uid;
   EXECUTE format('UPDATE %I.management_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',site) USING uid;
 END IF;
 RETURN mail;
END $$;
REVOKE ALL ON FUNCTION control.admins,control.add_admin,control.admin_status FROM PUBLIC;
GRANT EXECUTE ON FUNCTION control.admins,control.add_admin,control.admin_status TO hms_control;
\ir 33-login-emails.sql
