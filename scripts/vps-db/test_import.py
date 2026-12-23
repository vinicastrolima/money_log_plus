"""Teste com dados fictícios. Requer PostgreSQL local com pgcrypto e usuário comum."""
import copy
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
IMPORT = Path(__file__).with_name("import.py")
USER = "00000000-0000-0000-0000-000000000001"
WHEN = "2026-01-01T00:00:00+00:00"


def test_cluster(tmp):
    env = {
        "PATH": os.environ["PATH"], "HOME": tmp, "LC_ALL": "C",
        "PGHOST": tmp, "PGUSER": "postgres", "PGDATA": tmp + "/db",
    }

    def run(*args, stdin="", error=None):
        result = subprocess.run(
            args, cwd=ROOT, env=env, input=stdin, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        if error is None:
            if result.returncode:
                raise RuntimeError(result.stderr)
        elif result.returncode == 0 or error not in result.stderr:
            raise RuntimeError(f"Falha esperada: {error}. Obtido: {result.stderr}")
        return result.stdout.strip()

    def sql(statement, error=None):
        return run("psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-d", "money_log_plus",
                   stdin=statement, error=error)

    def payload(doc, error=None):
        return run(sys.executable, IMPORT, stdin=json.dumps(doc, indent=2), error=error)

    run("initdb", "-U", "postgres", "-E", "UTF8", "--auth-local=trust", "--auth-host=reject")
    run("pg_ctl", "-w", "-o", f"-k {tmp} -h ''", "-l", tmp + "/log", "start")
    try:
        run("createdb", "money_log_plus")
        columns = json.loads(sql(r"""
          set client_min_messages = warning;
          create role anon;
          create role authenticated;
          create role supabase_auth_admin;
          create schema auth;
          create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
          create table auth.users (
            id uuid primary key, email text, encrypted_password text,
            email_confirmed_at timestamptz, phone_confirmed_at timestamptz, updated_at timestamptz,
            confirmed_at timestamptz generated always as (least(email_confirmed_at, phone_confirmed_at)) stored
          );
          create table auth.identities (
            id uuid primary key, user_id uuid references auth.users, provider text,
            identity_data jsonb, email text generated always as (lower(identity_data->>'email')) stored
          );
          \i supabase/schema.sql
          select json_agg(c) from (
            select table_schema, table_name, column_name from information_schema.columns
            where table_schema in ('public','auth') and table_name not like 'pluggy_%'
          ) c;
          alter table auth.users add column newer_field text not null default 'novo';
        """))
        data = {c["table_schema"] + "." + c["table_name"]: [] for c in columns}
        data["auth.users"] = [dict(id=USER, email="teste@example.invalid",
                                   encrypted_password="ficticio", email_confirmed_at=WHEN,
                                   phone_confirmed_at=None, confirmed_at=WHEN, updated_at=WHEN)]
        data["auth.identities"] = [dict(id=USER, user_id=USER, provider="email",
                                        identity_data={"email": "Teste@example.invalid",
                                                       "name": "Água\n\\.\n\\q"},
                                        email="teste@example.invalid")]
        data["public.financial_assistant_requests"] = [dict(id=20, user_id=USER, created_at=WHEN)]
        doc = dict(data=data, columns=columns, sequences=[dict(
            schemaname="public", sequencename="financial_assistant_requests_id_seq",
            increment_by=1, last_value=32
        )])
        broken = copy.deepcopy(doc)
        del broken["data"]["auth.users"][0]["encrypted_password"]
        if payload(broken, error="Backup inválido"):
            raise RuntimeError("SQL emitido antes da validação")

        broken = copy.deepcopy(doc)
        broken["data"]["auth.identities"][0]["email"] = "diferente@example.invalid"
        sql(payload(broken), error="Divergência em auth.identities")
        empty = sql("""
          select not exists (select from auth.users) and tgenabled='O'
          from pg_trigger where tgname='on_auth_user_created';
        """)
        if empty != "t":
            raise RuntimeError("Falha no rollback dos usuários e do gatilho")

        script = payload(doc)
        sql(script)
        sql(script, error="Destino não está vazio")
        result = sql("""
          select not exists(select from public.settings)
            and (select newer_field='novo' from auth.users)
            and nextval('public.financial_assistant_requests_id_seq')=33;
          insert into auth.users(id) values(gen_random_uuid());
          select count(*)=1 from public.settings;
        """)
        if result != "t\nt":
            raise RuntimeError("Falha em defaults, sequência ou gatilho")
    finally:
        run("pg_ctl", "-w", "-m", "fast", "stop")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="ml-import.", dir="/tmp") as path:
        test_cluster(path)
    print("Importação, rollback, destino ocupado, colunas geradas, sequência e gatilho OK.")
