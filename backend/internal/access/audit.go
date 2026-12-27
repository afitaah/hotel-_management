package access

// HotelStaffAuditSQL applies before aggregation or pagination. Queries must
// join audit_logs a to its actor users u. Unclassified events stay private.
const HotelStaffAuditSQL = `(a.mode='member' AND NOT u.platform_admin
 AND a.action NOT LIKE 'mgmt:%' AND a.action NOT LIKE 'management.%'
 AND a.action NOT LIKE 'tenant.%')`
