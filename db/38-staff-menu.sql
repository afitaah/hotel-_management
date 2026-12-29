-- Run once per hotel schema. Access is derived from branch assignments in navigation.MenuPermitted.
INSERT INTO menus(code,parent_code,module_code,permission_code,title,route,icon,sort_order)
VALUES ('STAFF_ROLES',NULL,'ADMIN',NULL,'Staff & roles','/staff','users',85)
ON CONFLICT (code) DO NOTHING;
