-- The app's own database login, granted service_role, the role the migrations grant to. Its
-- password comes from psql's `app_password` variable each run, so the secrets file stays its
-- one source: `psql -v app_password=… -f app-login.sql`, by stack.mts and selfhost.yml alike.
\set ON_ERROR_STOP on
select 'create role app login in role service_role'
where not exists (select from pg_roles where rolname = 'app') \gexec
select format('alter role app password %L', :'app_password') \gexec
