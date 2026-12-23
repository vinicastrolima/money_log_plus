#!/usr/bin/env bash
# Entrada pelo SSH com scripts/vps-db/import.py no computador do operador.
set -euo pipefail
umask 077
cd /home/deploy/apps/money-log-plus/local
export PATH=/usr/lib/postgresql/16/bin:/usr/bin:/bin
export PGDATA="$PWD/data" PGHOST="$PWD/socket" PGPORT=5487 PGUSER=postgres PGDATABASE=money_log_plus
[[ $(id -un) == deploy && -f schema.ready && ! -f import.ready && ! -e trial/postmaster.pid ]]
[[ ! -e "$PGDATA/postmaster.pid" && ! -e /var/lib/money-log-plus ]]
pg_ctl -o "-k $PGHOST" -w -l "$PWD/db.log" start
stop() { pg_ctl -w -m fast stop; }
trap stop EXIT
psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=terse
test "$(psql -XAtq -c "select exists(select from auth.users) and exists(select from auth.identities) and not exists(select from auth.sessions)")" = t
stop
trap - EXIT
pg_checksums -D "$PGDATA" --check
date -u +%FT%TZ >import.ready
echo 'Carga concluída, sem sessões migradas.'
