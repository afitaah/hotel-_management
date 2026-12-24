REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER ROLE hms_app IN DATABASE :"DBNAME" SET search_path TO site_et, public;
ALTER ROLE hms_so IN DATABASE :"DBNAME" SET search_path TO site_so, public;
ALTER ROLE hms_control IN DATABASE :"DBNAME" SET search_path TO control, public;
