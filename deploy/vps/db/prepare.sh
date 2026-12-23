#!/usr/bin/env bash
# Executar como deploy, na VPS. O banco atual do servidor continua independente.
set -euo pipefail
umask 077
cd /home/deploy/apps/money-log-plus/local
export PATH=/usr/lib/postgresql/16/bin:/usr/bin:/bin
export PGDATA="$PWD/data" PGHOST="$PWD/socket" PGPORT=5487 PGUSER=postgres PGDATABASE=money_log_plus
[[ $(id -un) == deploy && ! -e "$PGDATA" && ! -e /var/lib/money-log-plus/data ]]
[[ -f ../vps/db/bootstrap.sql && -f ../vps/db/permissions.sql && -f schema.sql ]]
echo "99584134a45538a950f880ed53edc2a08164e08b1d5fd8c61afde968c856bb3f  bin/auth.tar.xz
98de1c0be7787aea5f5e11a25f303ea0077634d6fc1000b687bfa825fd27d299  bin/rest.tar.xz" | sha256sum -c -
tar -xJf bin/auth.tar.xz -C bin auth migrations
tar -xJf bin/rest.tar.xz -C bin postgrest
if [[ ! -f auth.env ]]; then python3 ../vps/db/env.py; fi
mkdir -p "$PGHOST"
initdb --locale=C.UTF-8 -E UTF8 -U postgres --auth-local=peer --auth-host=scram-sha-256 --data-checksums >init.log
cat >> "$PGDATA/postgresql.conf" <<'CONF'
listen_addresses = '127.0.0.1'
port = 5487
max_connections = 40
password_encryption = 'scram-sha-256'
log_min_error_statement = panic
log_error_verbosity = terse
log_parameter_max_length_on_error = 0
CONF
echo 'mladmin deploy postgres' > "$PGDATA/pg_ident.conf"
cat > "$PGDATA/pg_hba.conf" <<'CONF'
local all postgres peer map=mladmin
host money_log_plus supabase_auth_admin,authenticator 127.0.0.1/32 scram-sha-256
CONF
pg_ctl -o "-k $PGHOST" -w -l "$PWD/db.log" start
trap 'pg_ctl -w -m fast stop' EXIT
createdb "$PGDATABASE"
sql() { psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=terse "$@"; }
sql -f ../vps/db/bootstrap.sql
python3 - <<'PY' | sql
from urllib.parse import urlparse
for name, key in (("auth","GOTRUE_DB_DATABASE_URL"), ("rest","PGRST_DB_URI")):
    parsed = urlparse(next(s for s in open(name+".env") if s.startswith(key+"=")).split("=",1)[1])
    assert parsed.username in ("supabase_auth_admin","authenticator")
    assert len(bytes.fromhex(parsed.password)) == 32
    print(f"alter role {parsed.username} password '{parsed.password}';")
PY
( set -a; . ./auth.env; GOTRUE_DB_MIGRATIONS_PATH="$PWD/bin/migrations"; ./bin/auth migrate ) >migration.log 2>&1
sql -f schema.sql >schema.log 2>&1
sql -f ../vps/db/permissions.sql >>schema.log 2>&1
sql -Atc "select 'RLS ativo em ' || count(*) || ' tabelas públicas' from pg_tables where schemaname='public' and rowsecurity"
touch schema.ready
