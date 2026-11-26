-- From Supabase's self-hosting setup (docker/volumes/db/roles.sql): the services' logins take
-- the stack's database password. Edge Functions' login isn't made here (no webhooks.sql).
\set pgpass `echo "$POSTGRES_PASSWORD"`

ALTER USER authenticator WITH PASSWORD :'pgpass';
ALTER USER pgbouncer WITH PASSWORD :'pgpass';
ALTER USER supabase_auth_admin WITH PASSWORD :'pgpass';
ALTER USER supabase_storage_admin WITH PASSWORD :'pgpass';
