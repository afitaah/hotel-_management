-- Development bootstrap. Use separately provisioned least-privilege credentials in production.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
\if :{?app_schema}
-- The caller creates an empty schema and supplies its own restricted app role.
\else
\set app_schema public
\set app_role hms_app
\endif
SET search_path TO :"app_schema", public;
\if :{?production_bootstrap}
-- The production entry point supplies a distinct credential for each site.
\else
\getenv hms_app_password HMS_APP_PASSWORD
\endif
CREATE ROLE :"app_role" LOGIN PASSWORD :'hms_app_password';
CREATE TABLE tenants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL CHECK(code ~ '^[A-Z0-9_-]+$'), name text NOT NULL, active boolean NOT NULL DEFAULT true, smoke_test boolean NOT NULL DEFAULT false, country text NOT NULL CHECK (country ~ '^[A-Z]{2}$'), currency char(3) NOT NULL, timezone text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX tenants_country_idx ON tenants(country,created_at);
CREATE TABLE users(platform_country text CHECK (platform_country ~ '^[A-Z]{2}$'), id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL CHECK(email=lower(email)), name text NOT NULL, password_hash text NOT NULL, platform_admin boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true, mfa_enabled boolean NOT NULL DEFAULT false, mfa_pin_hash text NOT NULL DEFAULT '', mfa_secret text NOT NULL DEFAULT '', must_change_password boolean NOT NULL DEFAULT false);
CREATE TABLE sessions(token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL, last_seen_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE password_resets(token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL, used_at timestamptz);
CREATE TABLE mfa_challenges(token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX password_resets_pending_user ON password_resets(user_id) WHERE used_at IS NULL;
CREATE INDEX mfa_challenges_user ON mfa_challenges(user_id);
CREATE TABLE memberships(tenant_id uuid REFERENCES tenants(id), user_id uuid REFERENCES users(id), active boolean NOT NULL DEFAULT true, display_name text NOT NULL DEFAULT '', PRIMARY KEY(tenant_id,user_id));
CREATE TABLE hotels(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id), code text NOT NULL, name text NOT NULL, active boolean NOT NULL DEFAULT true, business_date date NOT NULL DEFAULT CURRENT_DATE, tax_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK(tax_rate>=0 AND tax_rate<=100), UNIQUE(tenant_id,id), UNIQUE(tenant_id,code));
ALTER TABLE hotels ADD COLUMN disabled_modules text[] NOT NULL DEFAULT '{}';
CREATE TABLE modules(code text PRIMARY KEY, title text NOT NULL, core boolean NOT NULL DEFAULT false, ready boolean NOT NULL DEFAULT true);
CREATE TABLE tenant_modules(tenant_id uuid REFERENCES tenants(id), module_code text REFERENCES modules(code), enabled boolean NOT NULL DEFAULT true, entitled boolean NOT NULL DEFAULT false, PRIMARY KEY(tenant_id,module_code));
CREATE TABLE module_dependencies(module_code text NOT NULL REFERENCES modules(code), depends_on text NOT NULL REFERENCES modules(code), PRIMARY KEY(module_code,depends_on), CHECK(module_code<>depends_on));
CREATE TABLE permissions(code text PRIMARY KEY, module_code text NOT NULL REFERENCES modules(code), title text NOT NULL);
CREATE TABLE menus(code text PRIMARY KEY, parent_code text REFERENCES menus(code), module_code text NOT NULL REFERENCES modules(code), permission_code text REFERENCES permissions(code), title text NOT NULL, route text UNIQUE, icon text NOT NULL, sort_order int NOT NULL DEFAULT 0);
CREATE TABLE tenant_menus(tenant_id uuid REFERENCES tenants(id), menu_code text REFERENCES menus(code), title text NOT NULL, sort_order int NOT NULL, visible boolean NOT NULL DEFAULT true, parent_code text REFERENCES menus(code), parent_overridden boolean NOT NULL DEFAULT false, icon text, translations jsonb NOT NULL DEFAULT '{}'::jsonb, PRIMARY KEY(tenant_id,menu_code));
CREATE TABLE roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id), title text NOT NULL, system_role boolean NOT NULL DEFAULT false, code text, template_code text, UNIQUE(tenant_id,id), UNIQUE(tenant_id,title));
CREATE UNIQUE INDEX roles_tenant_code_uq ON roles(tenant_id, code) WHERE code IS NOT NULL AND code <> '';
CREATE TABLE role_permissions(tenant_id uuid NOT NULL, role_id uuid NOT NULL, permission_code text REFERENCES permissions(code), FOREIGN KEY(tenant_id,role_id) REFERENCES roles(tenant_id,id) ON DELETE CASCADE, PRIMARY KEY(tenant_id,role_id,permission_code));
CREATE TABLE assignments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, user_id uuid NOT NULL, role_id uuid NOT NULL, hotel_id uuid, FOREIGN KEY(tenant_id,user_id) REFERENCES memberships(tenant_id,user_id), FOREIGN KEY(tenant_id,role_id) REFERENCES roles(tenant_id,id), FOREIGN KEY(tenant_id,hotel_id) REFERENCES hotels(tenant_id,id), UNIQUE NULLS NOT DISTINCT(tenant_id,user_id,role_id,hotel_id));
CREATE INDEX assignments_lookup ON assignments(tenant_id,user_id,hotel_id);
CREATE TABLE user_permission_grants(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  user_id uuid NOT NULL,
  permission_code text NOT NULL REFERENCES permissions(code),
  hotel_id uuid,
  granted_by uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL CHECK (length(trim(reason)) >= 3),
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES users(id),
  revoked_reason text,
  FOREIGN KEY (tenant_id, user_id) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id)
);
CREATE UNIQUE INDEX user_permission_grants_active_uq
  ON user_permission_grants (tenant_id, user_id, permission_code, hotel_id)
  NULLS NOT DISTINCT
  WHERE revoked_at IS NULL;
CREATE INDEX user_permission_grants_user ON user_permission_grants (tenant_id, user_id) WHERE revoked_at IS NULL;
CREATE TABLE user_delegations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  delegate_user_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL,
  permission_code text NOT NULL REFERENCES permissions(code),
  hotel_id uuid,
  action text NOT NULL CHECK (action IN ('grant', 'revoke')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (delegate_user_id <> recipient_user_id),
  UNIQUE NULLS NOT DISTINCT (tenant_id, delegate_user_id, recipient_user_id, permission_code, hotel_id, action),
  FOREIGN KEY (tenant_id, delegate_user_id) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id)
);
ALTER TABLE user_delegations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON user_delegations
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
CREATE TABLE room_types(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, name text NOT NULL, rate numeric(14,2) NOT NULL CHECK(rate>=0), capacity int NOT NULL CHECK(capacity>0), active boolean NOT NULL DEFAULT true, FOREIGN KEY(tenant_id,hotel_id) REFERENCES hotels(tenant_id,id), UNIQUE(tenant_id,hotel_id,id), UNIQUE(tenant_id,hotel_id,name),
  type_code text CHECK (type_code COLLATE "C" ~ '^[A-Z]{3}[0-9]{3}$'),
  CONSTRAINT room_types_code_unique UNIQUE (tenant_id,hotel_id,type_code));
CREATE TABLE rooms(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, type_id uuid NOT NULL, number text NOT NULL, floor text NOT NULL DEFAULT '', housekeeping text NOT NULL DEFAULT 'CLEAN' CHECK(housekeeping IN ('CLEAN','DIRTY','INSPECTING')), active boolean NOT NULL DEFAULT true, FOREIGN KEY(tenant_id,hotel_id,type_id) REFERENCES room_types(tenant_id,hotel_id,id), UNIQUE(tenant_id,hotel_id,id), UNIQUE(tenant_id,hotel_id,number));
CREATE TABLE guests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id), hotel_id uuid, name text NOT NULL, phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '', nationality text NOT NULL DEFAULT '', id_type text NOT NULL DEFAULT '', id_number text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,hotel_id) REFERENCES hotels(tenant_id,id));
CREATE UNIQUE INDEX guests_id_number_uq ON guests(tenant_id, lower(id_number)) WHERE id_number <> '';
CREATE TABLE reservations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, room_id uuid NOT NULL, guest_id uuid NOT NULL, reference text NOT NULL DEFAULT ('RES-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))), arrival date NOT NULL, departure date NOT NULL CHECK(departure>arrival), nightly_rate numeric(14,2) NOT NULL CHECK(nightly_rate>=0), status text NOT NULL DEFAULT 'CONFIRMED' CHECK(status IN ('CONFIRMED','CHECKED_IN','CHECKED_OUT','CANCELLED','NO_SHOW')), created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(tenant_id,hotel_id,room_id) REFERENCES rooms(tenant_id,hotel_id,id), FOREIGN KEY(tenant_id,guest_id) REFERENCES guests(tenant_id,id), UNIQUE(tenant_id,hotel_id,id), UNIQUE(tenant_id,reference), EXCLUDE USING gist (room_id WITH =, daterange(arrival,departure,'[)') WITH &&) WHERE (status IN ('CONFIRMED','CHECKED_IN')));
CREATE UNIQUE INDEX one_inhouse_per_room ON reservations(room_id) WHERE status='CHECKED_IN';
CREATE INDEX reservations_hotel_dates ON reservations(tenant_id,hotel_id,arrival,departure);
CREATE TABLE folios(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, reservation_id uuid NOT NULL, closed boolean NOT NULL DEFAULT false, FOREIGN KEY(tenant_id,hotel_id,reservation_id) REFERENCES reservations(tenant_id,hotel_id,id), UNIQUE(tenant_id,hotel_id,id), UNIQUE(reservation_id));
CREATE TABLE folio_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, folio_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('CHARGE','PAYMENT')), category text NOT NULL, description text NOT NULL, amount numeric(14,2) NOT NULL, reversal_of uuid, business_date date NOT NULL, reference text NOT NULL, created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(tenant_id,hotel_id,folio_id) REFERENCES folios(tenant_id,hotel_id,id), UNIQUE(tenant_id,hotel_id,reference), UNIQUE(tenant_id,hotel_id,folio_id,id), UNIQUE(reversal_of), FOREIGN KEY(tenant_id,hotel_id,folio_id,reversal_of) REFERENCES folio_entries(tenant_id,hotel_id,folio_id,id), CHECK((reversal_of IS NULL AND amount>0) OR (reversal_of IS NOT NULL AND amount<0)));
CREATE INDEX entries_folio ON folio_entries(tenant_id,hotel_id,folio_id);
CREATE TABLE housekeeping_tasks(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, room_id uuid NOT NULL, status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','IN_PROGRESS','DONE')), assignee text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(tenant_id,hotel_id,room_id) REFERENCES rooms(tenant_id,hotel_id,id));
CREATE UNIQUE INDEX one_open_cleaning ON housekeeping_tasks(room_id) WHERE status<>'DONE';
CREATE TABLE rate_calendar(
  tenant_id uuid NOT NULL,
  hotel_id uuid NOT NULL,
  type_id uuid NOT NULL,
  stay_date date NOT NULL,
  rate numeric(14,2) NOT NULL CHECK(rate>=0),
  version bigint NOT NULL DEFAULT 1,
  retired_at timestamptz,
  PRIMARY KEY(tenant_id,hotel_id,type_id,stay_date),
  FOREIGN KEY(tenant_id,hotel_id,type_id) REFERENCES room_types(tenant_id,hotel_id,id)
);
CREATE TABLE rate_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  hotel_id uuid NOT NULL,
  filename text NOT NULL DEFAULT '',
  content_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('preview', 'committed', 'cancelled')),
  reason text NOT NULL DEFAULT '',
  row_count int NOT NULL DEFAULT 0,
  create_count int NOT NULL DEFAULT 0,
  update_count int NOT NULL DEFAULT 0,
  unchanged_count int NOT NULL DEFAULT 0,
  error_count int NOT NULL DEFAULT 0,
  preview_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  actor_user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz,
  committed_by uuid REFERENCES users(id),
  FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id)
);
CREATE UNIQUE INDEX rate_import_batches_committed_hash_uq
  ON rate_import_batches (tenant_id, hotel_id, content_hash)
  WHERE status = 'committed';
CREATE INDEX rate_import_batches_hotel_created
  ON rate_import_batches (tenant_id, hotel_id, created_at DESC);
CREATE TABLE rate_price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  hotel_id uuid NOT NULL,
  type_id uuid NOT NULL,
  stay_date date NOT NULL,
  old_rate numeric(14,2),
  new_rate numeric(14,2) NOT NULL CHECK (new_rate >= 0),
  reason text NOT NULL DEFAULT '',
  source text NOT NULL CHECK (source IN ('manual', 'schedule', 'import', 'retire')),
  import_batch_id uuid REFERENCES rate_import_batches(id),
  actor_user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, hotel_id, type_id) REFERENCES room_types(tenant_id, hotel_id, id),
  FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id)
);
CREATE INDEX rate_price_history_hotel_created ON rate_price_history (tenant_id, hotel_id, created_at DESC);
CREATE INDEX rate_price_history_type_date ON rate_price_history (tenant_id, hotel_id, type_id, stay_date, created_at DESC);
CREATE TABLE reservation_night_rates(tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, reservation_id uuid NOT NULL, stay_date date NOT NULL, rate numeric(14,2) NOT NULL CHECK(rate>=0), PRIMARY KEY(tenant_id,hotel_id,reservation_id,stay_date), FOREIGN KEY(tenant_id,hotel_id,reservation_id) REFERENCES reservations(tenant_id,hotel_id,id) ON DELETE CASCADE);
CREATE TABLE night_audits(tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, business_date date NOT NULL, closed_by uuid NOT NULL REFERENCES users(id), closed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,hotel_id,business_date), FOREIGN KEY(tenant_id,hotel_id) REFERENCES hotels(tenant_id,id));
CREATE TABLE laundry_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  hotel_id uuid NOT NULL,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,23}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  unit text NOT NULL CHECK (unit IN ('ITEM','KG','LOAD')),
  price numeric(14,2) NOT NULL CHECK (price >= 0),
  active boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  FOREIGN KEY (tenant_id,hotel_id) REFERENCES hotels(tenant_id,id),
  UNIQUE (tenant_id,hotel_id,code)
);
CREATE TABLE audit_logs(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  user_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL,
  target text NOT NULL,
  hotel_id uuid,
  mode text NOT NULL DEFAULT '',
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text NOT NULL DEFAULT '',
  result text NOT NULL DEFAULT 'success',
  request_id text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_tenant_date ON audit_logs(tenant_id,created_at DESC);
CREATE TABLE account_security_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL CHECK (action IN (
    'password.reset', 'password.change', 'mfa.enrollment_started',
    'mfa.enrollment_cancelled', 'mfa.enabled', 'mfa.disabled'
  )),
  mode text NOT NULL CHECK (mode IN ('session', 'password_recovery')),
  result text NOT NULL DEFAULT 'success' CHECK (result = 'success'),
  request_id text NOT NULL,
  before_state jsonb NOT NULL,
  after_state jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_security_events_user_date ON account_security_events(user_id,created_at DESC);
CREATE TABLE mail_outbox(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, to_email text NOT NULL, subject text NOT NULL, body text NOT NULL, kind text NOT NULL DEFAULT 'password_reset', created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mail_outbox_reset_metadata_only CHECK (kind NOT IN ('password_reset', 'password_reset_delivered') OR body=''));
CREATE INDEX mail_outbox_email ON mail_outbox(to_email, created_at DESC);
CREATE TABLE management_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text UNIQUE NOT NULL, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, login_session_hash text NOT NULL, tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, hotel_id uuid NOT NULL, reason text NOT NULL CHECK (length(trim(reason)) >= 3), created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, revoked_at timestamptz, FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id));
CREATE INDEX management_sessions_user ON management_sessions(user_id, revoked_at, expires_at);
CREATE INDEX management_sessions_tenant ON management_sessions(tenant_id, hotel_id);
CREATE TABLE platform_capabilities (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capability text NOT NULL CHECK (capability IN (
    'tenants.manage',
    'hotel_sales.view',
    'tenant_workspace.enter',
    'tenant_config.manage',
    'tenant_operations.manage',
    'access.delegate',
    'audit.view'
  )),
  PRIMARY KEY (user_id, capability)
);
INSERT INTO modules(code,title,core,ready) VALUES ('ADMIN','Administration',true,true),('PMS','Rooms & Front Office',true,true),('BILLING','Billing',true,true),('HOUSEKEEPING','Housekeeping',false,true),('POS','Restaurant & POS',false,false),('INVENTORY','Inventory',false,false),('FINANCE','Accounting',false,false),('HR','Human Resources',false,false),('EVENTS','Events',false,false),('MAINTENANCE','Maintenance',false,false),('ONLINE','Online Booking',false,false);
INSERT INTO module_dependencies(module_code,depends_on) VALUES ('HOUSEKEEPING','PMS'),('POS','PMS'),('INVENTORY','PMS'),('EVENTS','PMS'),('MAINTENANCE','PMS'),('ONLINE','PMS'),('FINANCE','BILLING');
INSERT INTO modules(code,title,core,ready) VALUES ('LAUNDRY','Laundry',false,true);
INSERT INTO module_dependencies(module_code,depends_on) VALUES ('LAUNDRY','PMS');
INSERT INTO permissions VALUES
 ('dashboard.view','PMS','View dashboard'),
 ('rooms.view','PMS','View rooms'),
 ('rooms.manage','PMS','Manage rooms and types (legacy)'),
 ('rooms.create','PMS','Create rooms'),
 ('rooms.update','PMS','Update rooms'),
 ('rooms.deactivate','PMS','Deactivate rooms'),
 ('rooms.ready','PMS','Mark room ready'),
 ('room_types.view','PMS','View room types'),
 ('room_types.create','PMS','Create room types'),
 ('room_types.update','PMS','Update room types'),
 ('room_types.deactivate','PMS','Retire room types'),
 ('rates.view','PMS','View tariffs'),
 ('rates.create','PMS','Create tariffs'),
 ('rates.update','PMS','Update tariffs'),
 ('rates.import','PMS','Import tariffs'),
 ('guests.view','PMS','View guests'),
 ('guests.create','PMS','Create guests'),
 ('reservations.view','PMS','View reservations'),
 ('reservations.create','PMS','Create reservations'),
 ('reservations.rate_override','PMS','Override reservation nightly rates'),
 ('reservations.cancel','PMS','Cancel reservations'),
 ('stays.check_in','PMS','Check in'),
 ('stays.check_out','PMS','Check out'),
 ('folios.view','BILLING','View folios'),
 ('folios.charge','BILLING','Post charges'),
 ('payments.collect','BILLING','Record payments'),
 ('payments.refund','BILLING','Refund folio credit'),
 ('folios.reverse','BILLING','Reverse a folio entry'),
 ('audit.close','BILLING','Close business date (legacy)'),
 ('night_audit.view','BILLING','View night audit'),
 ('night_audit.close','BILLING','Close business date'),
 ('housekeeping.view','HOUSEKEEPING','View tasks'),
 ('housekeeping.manage','HOUSEKEEPING','Manage cleaning'),
 ('laundry.view','LAUNDRY','View laundry services'),
 ('laundry.create','LAUNDRY','Create laundry services'),
 ('laundry.update','LAUNDRY','Edit laundry services'),
 ('laundry.deactivate','LAUNDRY','Retire and restore laundry services'),
 ('admin.manage','ADMIN','Manage tenant configuration (legacy)'),
 ('hotels.view','ADMIN','View hotels'),
 ('hotels.update','ADMIN','Update hotels'),
 ('hotels.deactivate','ADMIN','Deactivate hotels'),
 ('members.view','ADMIN','View users'),
 ('members.create','ADMIN','Create users'),
 ('members.update','ADMIN','Update users'),
 ('members.deactivate','ADMIN','Deactivate users'),
 ('roles.view','ADMIN','View roles'),
 ('roles.create','ADMIN','Create roles'),
 ('roles.update','ADMIN','Update roles'),
 ('roles.assign','ADMIN','Assign roles'),
 ('roles.revoke','ADMIN','Revoke roles'),
 ('menus.view','ADMIN','View menus'),
 ('menus.manage','ADMIN','Manage menus'),
 ('modules.view','ADMIN','View modules'),
 ('modules.manage','ADMIN','Manage modules'),
 ('audit.view','ADMIN','View audit trail');
INSERT INTO menus VALUES ('DASHBOARD',NULL,'PMS','dashboard.view','Overview','/dashboard','dashboard',10),('FRONT',NULL,'PMS',NULL,'Front office',NULL,'front',20),('ROOMS','FRONT','PMS','rooms.view','Room board','/rooms','bed',10),('RATES','FRONT','PMS','rates.view','Tariffs','/rates','wallet',15),('RESERVATIONS','FRONT','PMS','reservations.view','Reservations','/reservations','calendar',20),('GUESTS','FRONT','PMS','guests.view','Guests','/guests','users',30),('BILLING',NULL,'BILLING','folios.view','Guest accounts','/folios','wallet',30),('HK',NULL,'HOUSEKEEPING','housekeeping.view','Housekeeping','/housekeeping','clean',40),('NIGHT',NULL,'BILLING','night_audit.view','Night audit','/night-audit','moon',50),('ADMIN',NULL,'ADMIN','hotels.view','Administration','/settings','settings',90),('AUDIT',NULL,'ADMIN','audit.view','Audit log','/audit','shield',100);
INSERT INTO menus(code,parent_code,module_code,permission_code,title,route,icon,sort_order)
VALUES ('LAUNDRY',NULL,'LAUNDRY','laundry.view','Laundry','/laundry','clean',45);
-- RLS applies to all tenant operational data; the application also checks hotel and permission scope.
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['hotels','tenant_modules','tenant_menus','roles','role_permissions','assignments','user_permission_grants','room_types','rooms','guests','reservations','folios','folio_entries','housekeeping_tasks','night_audits','audit_logs','rate_calendar','rate_import_batches','rate_price_history','reservation_night_rates','laundry_services'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',t);
 END LOOP; END $$;
GRANT USAGE ON SCHEMA :"app_schema" TO :"app_role";
GRANT SELECT ON ALL TABLES IN SCHEMA :"app_schema" TO :"app_role";
GRANT UPDATE (title) ON modules TO :"app_role";
GRANT INSERT, DELETE ON module_dependencies TO :"app_role";
GRANT INSERT, DELETE ON user_delegations TO :"app_role";
GRANT UPDATE (id) ON user_delegations TO :"app_role";
GRANT INSERT ON tenants,users,sessions,memberships,hotels,tenant_modules,tenant_menus,roles,role_permissions,assignments,user_permission_grants,room_types,rooms,guests,reservations,folios,folio_entries,housekeeping_tasks,night_audits,audit_logs,rate_calendar,rate_import_batches,rate_price_history,reservation_night_rates,password_resets,mfa_challenges,mail_outbox,management_sessions,platform_capabilities TO :"app_role";
GRANT UPDATE ON tenants,users,sessions,memberships,hotels,tenant_modules,tenant_menus,roles,room_types,rooms,guests,reservations,folios,housekeeping_tasks,rate_calendar,rate_import_batches,password_resets,management_sessions,user_permission_grants TO :"app_role";
GRANT INSERT ON laundry_services TO :"app_role";
GRANT UPDATE (name,unit,price,active,version) ON laundry_services TO :"app_role";
GRANT DELETE ON sessions,role_permissions,assignments,password_resets,mfa_challenges,platform_capabilities TO :"app_role";
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA :"app_schema" TO :"app_role";
REVOKE ALL ON account_security_events FROM PUBLIC, :"app_role";
GRANT INSERT ON account_security_events TO :"app_role";
REVOKE SELECT ON SEQUENCE account_security_events_id_seq FROM :"app_role";
-- No direct alteration of financial entries or audit records by the runtime role.


ALTER TABLE reservations ADD COLUMN IF NOT EXISTS occupants integer NOT NULL DEFAULT 1 CHECK (occupants > 0);
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS daily_review boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS stay_extensions (
  tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, reservation_id uuid NOT NULL,
  request_id uuid NOT NULL, actor uuid NOT NULL REFERENCES users(id),
  previous_departure date NOT NULL, departure date NOT NULL CHECK (departure > previous_departure),
  quote jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,hotel_id,request_id),
  FOREIGN KEY (tenant_id,hotel_id,reservation_id) REFERENCES reservations(tenant_id,hotel_id,id)
);
ALTER TABLE stay_extensions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON stay_extensions;
CREATE POLICY tenant_isolation ON stay_extensions
  USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT ON stay_extensions TO :"app_role";
INSERT INTO permissions(code,module_code,title) VALUES ('stays.extend','PMS','Extend checked-in stays') ON CONFLICT DO NOTHING;

ALTER TABLE reservations ADD COLUMN IF NOT EXISTS flexible boolean NOT NULL DEFAULT false;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS checkout_on date;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS checked_in_by uuid REFERENCES users(id);
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS checked_out_by uuid REFERENCES users(id);
ALTER TABLE stay_extensions ADD COLUMN IF NOT EXISTS automatic boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS stay_extensions_history ON stay_extensions(tenant_id,hotel_id,reservation_id,created_at);
\ir subscriptions.inc
\ir invoices.inc
\ir commission.inc
\ir reminders.inc
\ir billing-access.inc
