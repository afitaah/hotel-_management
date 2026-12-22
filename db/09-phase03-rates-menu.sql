-- Phase 03 follow-up: tariffs navigation for rates.view without rooms.view.
INSERT INTO menus(code,parent_code,module_code,permission_code,title,route,icon,sort_order)
VALUES ('RATES','FRONT','PMS','rates.view','Tariffs','/rates','wallet',15)
ON CONFLICT (code) DO UPDATE
SET parent_code=EXCLUDED.parent_code,
    module_code=EXCLUDED.module_code,
    permission_code=EXCLUDED.permission_code,
    title=EXCLUDED.title,
    route=EXCLUDED.route,
    icon=EXCLUDED.icon,
    sort_order=EXCLUDED.sort_order;
