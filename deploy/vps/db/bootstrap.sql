-- PostgreSQL 16, cluster dedicado novo. Executar uma vez como postgres com
-- psql -X -v ON_ERROR_STOP=1 -d BANCO -f deploy/vps/db/bootstrap.sql
-- Os logins nascem sem senha. Use peer no socket privado ou configure SCRAM
-- fora deste arquivo. Não reutilize o login postgres nos serviços.
begin;
create role supabase_auth_admin login noinherit;
create role authenticator login noinherit;
create role anon nologin;
create role authenticated nologin;
create role money_log_internal nologin;
grant anon, authenticated to authenticator with inherit false;

do $$
begin
  execute format('revoke all on database %I from public', current_database());
  execute format('grant connect on database %I to authenticator', current_database());
  execute format('grant connect, temporary on database %I to supabase_auth_admin', current_database());
end;
$$;

revoke all on schema public from public;
grant usage on schema public to authenticator, anon, authenticated,
  supabase_auth_admin, money_log_internal;
create schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema extensions to supabase_auth_admin;
create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth, extensions;
alter role authenticator set search_path = public;
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role supabase_auth_admin revoke execute on functions from public;
commit;

-- 1. Iniciar o GoTrue como supabase_auth_admin com namespace auth e aguardar
--    as migrações. Elas criam auth.users, auth.identities e auth.uid().
-- 2. Executar supabase/schema.sql como postgres no mesmo banco.
-- 3. Executar deploy/vps/db/permissions.sql antes de liberar o tráfego.
