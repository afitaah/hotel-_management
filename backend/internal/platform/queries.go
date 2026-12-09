package platform

// SQL statements for this domain. Parameters are bound through pgx.
const sqlHandleSelect = `SELECT id,code,name,active,currency,created_at,smoke_test FROM tenants ORDER BY created_at DESC`

const sqlHandlePurgeSmoke = `UPDATE tenants SET active=false WHERE smoke_test AND active`

const sqlHandleInsert = `INSERT INTO tenants(code,name,smoke_test) VALUES($1,$2,$3) RETURNING id::text`

const sqlHandleInsert2 = `INSERT INTO users(email,name,password_hash) VALUES($1,$2,crypt($3,gen_salt('bf',12))) RETURNING id::text`

const sqlHandleInsert3 = `INSERT INTO memberships(tenant_id,user_id) VALUES($1,$2)`

const sqlHandleInsert4 = `INSERT INTO hotels(tenant_id,code,name,business_date) SELECT id,'MAIN',$2,(now() AT TIME ZONE timezone)::date FROM tenants WHERE id=$1`

const sqlHandleInsert5 = `INSERT INTO tenant_modules SELECT $1,code,core OR code='HOUSEKEEPING' FROM modules`

const sqlHandleInsert6 = `INSERT INTO roles(tenant_id,title,system_role) VALUES($1,'Owner',true) RETURNING id::text`

const sqlHandleInsert7 = `INSERT INTO role_permissions SELECT $1,$2,code FROM permissions`

const sqlHandleInsert8 = `INSERT INTO assignments(tenant_id,user_id,role_id) VALUES($1,$2,$3)`

const sqlHandleInsert9 = `INSERT INTO audit_logs(tenant_id,user_id,action,target) VALUES($1,$2,'tenant.create',$1::uuid::text)`

const sqlHandleUpdate = `UPDATE tenants SET active=$2 WHERE id=$1`

const sqlHandleInsert10 = `INSERT INTO audit_logs(tenant_id,user_id,action,target) VALUES($1,$2,'tenant.status',$1::uuid::text)`
