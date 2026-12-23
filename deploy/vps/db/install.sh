#!/usr/bin/env bash
# Ativa somente o cluster dedicado e suas duas APIs locais, sem alterar o PostgreSQL da distribuição.
set -euo pipefail
umask 077
export PATH=/usr/lib/postgresql/16/bin:/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
[[ $EUID == 0 ]] || { echo 'Execute como root.' >&2; exit 1; }
base=/home/deploy/apps/money-log-plus
src=$base/local
units=$base/vps/db
state=/var/lib/money-log-plus
backend=/opt/money-log-plus/backend
config=/etc/money-log-plus
services=(money-log-db.service money-log-auth.service money-log-rest.service)
cd /
exec 8>/run/lock/money-log-db-install.lock
flock -n 8
fail() { echo "$1" >&2; exit 1; }
check_bins() {
  (cd "$1" && sha256sum --check --status <<'SUMS'
5317f16fa66a5625a0ee13969ada6a358d30f354898d7967ec6d5d99eecf4276  auth
e62299f98f67938f754291340b2fc07b69685546e6017b455ef3e776daef45ee  postgrest
SUMS
  ) || fail 'Binários da API não conferem.'
}

for svc in "${services[@]}"; do
  target=/etc/systemd/system/$svc
  [[ -s $units/$svc ]] || fail "Unit ausente: $svc"
  if [[ -e $target || -L $target ]]; then
    cmp -s "$units/$svc" "$target" || fail "Unit preexistente diferente: $svc"
  fi
done
if [[ ! -e $state/data && ! -L $state/data ]]; then
  if systemctl is-active --quiet "${services[@]}"; then
    fail 'Há serviços ativos sem o diretório de dados esperado.'
  fi
  [[ -f $src/import.ready && -f $src/data/PG_VERSION && ! -e $src/data/postmaster.pid ]] ||
    fail 'Importação não concluída ou origem em execução.'
  [[ $(cat "$src/data/PG_VERSION") == 16 && -s $src/auth.env && -s $src/rest.env ]]
  [[ -z $(find "$src/data" -type l -print -quit) ]] || fail 'Cluster de origem contém links.'
  check_bins "$src/bin"
  (cd "$src/bin" && echo '99584134a45538a950f880ed53edc2a08164e08b1d5fd8c61afde968c856bb3f  auth.tar.xz' | sha256sum --check --status -)
  if ! id money-log-db >/dev/null 2>&1; then
    useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin money-log-db
  fi
  [[ $(id -u money-log-db) != 0 && $(id -gn money-log-db) == money-log-db ]]
  install -d -m 0750 -o root -g money-log-db "$state"
  install -d -m 0755 /opt/money-log-plus "$backend"
  install -d -m 0700 "$config"
  install -m 0755 "$src/bin/auth" "$src/bin/postgrest" "$backend/"
  check_bins "$backend"
  tar -xJf "$src/bin/auth.tar.xz" -C "$backend" --no-same-owner --no-same-permissions migrations
  chmod -R a+rX "$backend/migrations"
  install -m 0600 -o root -g root "$src/auth.env" "$src/rest.env" "$config/"

  # Copiar apenas o cluster parado. A promoção ocorre após verificar o estado e os checksums.
  stage=$(mktemp -d "$state/.install.XXXXXXXX")
  trap 'if [[ -d $stage ]]; then find "$stage" -depth -delete; fi' EXIT
  rsync -rt --chmod=D700,F600 "$src/data/" "$stage/"
  echo 'mladmin money-log-db postgres' > "$stage/pg_ident.conf"
  touch "$stage/.money-log-imported"
  chown -R money-log-db:money-log-db "$stage"
  runuser -u money-log-db -- /usr/lib/postgresql/16/bin/pg_controldata "$stage" |
    grep -E '^Database cluster state: +shut down$' >/dev/null || fail 'Cluster sem desligamento limpo.'
  runuser -u money-log-db -- /usr/lib/postgresql/16/bin/pg_checksums --check -D "$stage"
  mv -T "$stage" "$state/data"
  trap - EXIT
fi

[[ ! -L $state/data && -f $state/data/.money-log-imported && $(cat "$state/data/PG_VERSION") == 16 ]] ||
  fail 'Diretório de dados preexistente sem identificação. Nenhum dado foi substituído.'
check_bins "$backend"
[[ -d $backend/migrations && -s $config/auth.env && -s $config/rest.env ]]
install -m 0644 "$units"/money-log-{db,auth,rest}.service /etc/systemd/system/
systemctl daemon-reload

# Se a verificação falhar, desligar somente os serviços iniciados por esta execução.
started=()
rollback() {
  if (( ${#started[@]} )); then systemctl stop "${started[@]}" || true; fi
  echo 'Falha na ativação do banco ou das APIs. Dados preservados.' >&2
}
trap rollback EXIT
for svc in "${services[@]}"; do
  if ! systemctl is-active --quiet "$svc"; then
    started+=("$svc")
    systemctl start "$svc"
  fi
done
probe() {
  local url=$1 expected=$2 status
  for _ in {1..30}; do
    status=$(curl -s --noproxy '*' --max-time 3 -o /dev/null -w '%{http_code}' "$url") || status=000
    if [[ $status == "$expected" ]]; then return 0; fi
    sleep 1
  done
  fail "Resposta inesperada em $url (HTTP $status)."
}
probe http://127.0.0.1:9956/health 200
probe http://127.0.0.1:3247/transactions 401
for svc in "${services[@]}"; do systemctl is-active --quiet "$svc"; done
systemctl enable "${services[@]}"
trap - EXIT
echo 'Banco, Auth e PostgREST ativos. Acesso anônimo às transações bloqueado.'
