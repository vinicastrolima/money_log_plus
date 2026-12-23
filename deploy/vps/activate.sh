#!/usr/bin/env bash
# Para a VPS com Nginx, Node e uma conta Certbot já configurada.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
[[ $EUID == 0 ]] || { echo 'Execute com sudo.' >&2; exit 1; }
[[ $# == 0 || ( $# == 1 && $1 == --c6 ) ]] || { echo 'Uso: activate.sh [--c6]' >&2; exit 1; }
base=/home/deploy/apps/money-log-plus
host=moneylog.vcldev.com.br
app=/opt/money-log-plus
unit=money-log-plus.service
site=/etc/nginx/sites-available/$host
enabled=/etc/nginx/sites-enabled/$host
webroot=/var/www/money-log-plus-acme
cd "$base"
exec 9>>/run/lock/money-log-plus-deploy.lock
if ! flock -n 9; then
  echo 'Outra ativação do Money Log Plus está em andamento. Confira o terminal anterior.' >&2
  echo 'Se a conexão caiu durante o preenchimento do C6, aguarde até 10 minutos antes de tentar novamente.' >&2
  exit 1
fi
test -s release-local/.next/BUILD_ID
test -s release-local/node_modules/next/dist/bin/next
env_file=/etc/money-log-plus.env
if [[ -e "$env_file" ]]; then
  grep -Fxq "NEXT_PUBLIC_SUPABASE_URL=https://$host" "$env_file" || { echo 'Confira a configuração de produção antes de mudar de banco.' >&2; exit 1; }
else
  grep -Fxq "NEXT_PUBLIC_SUPABASE_URL=https://$host" local/app.env
fi
grep -Frlq "https://$host" release-local/.next/static/chunks
test -s vps/http.conf && test -s vps/https.conf
test -s vps/$unit
if [[ -L "$enabled" && "$(readlink "$enabled")" != "$site" ]]; then exit 1; fi
if [[ -e "$site" ]] && ! grep -q '^# Money Log Plus$' "$site"; then exit 1; fi
if [[ -e /etc/systemd/system/$unit ]] && ! grep -q '^Description=Money Log Plus (Next.js)$' /etc/systemd/system/$unit; then exit 1; fi
nginx -t
bash "$base/vps/db/install.sh"
version=$(cat release-local/.next/BUILD_ID)
[[ "$version" =~ ^[A-Za-z0-9_-]+$ ]]
dest="$app/releases/$version"
install -d -m 755 "$app" "$app/releases" "$webroot" "$webroot/.well-known" "$webroot/.well-known/acme-challenge"
if [[ ! -e "$dest" ]]; then
  stage=$(mktemp -d "$app/releases/.install.XXXXXXXX")
  rsync -rltp --safe-links --exclude='/.next/cache/' --exclude='.env*' \
    --chmod=D755,F644 release-local/{.next,node_modules,public,package.json,next.config.ts} "$stage/"
  chmod 755 "$stage"
  ln -s /var/cache/money-log-plus "$stage/.next/cache"
  mv -T "$stage" "$dest"
fi
if [[ ! -e /etc/money-log-plus.env ]]; then
  install -m 600 -o root -g root local/app.env "$env_file"
fi
schedule=false
if [[ ${1:-} == --c6 ]]; then
  # A base em uso permanece no mesmo cluster. Backup privado antes da primeira migração.
  sql=release-local/supabase/migrations/20261223000200_pluggy_cards.sql
  test -s "$sql" || { echo 'Falta a migração do cartão no build.' >&2; exit 1; }
  postgres=(runuser -u money-log-db -- /usr/lib/postgresql/16/bin/psql -Xqw -v ON_ERROR_STOP=1
    -h /run/money-log-db -p 5487 -U postgres -d money_log_plus)
  installed=$("${postgres[@]}" -Atc "select to_regclass('public.pluggy_card_entries') is not null")
  if [[ $installed != t ]]; then
    install -d -m 700 /var/backups/money-log-plus
    backup=$(mktemp /var/backups/money-log-plus/pre-card-XXXXXXXX.dump)
    runuser -u money-log-db -- /usr/lib/postgresql/16/bin/pg_dump -w -Fc \
      -h /run/money-log-db -p 5487 -U postgres -d money_log_plus > "$backup"
    /usr/lib/postgresql/16/bin/pg_restore --list "$backup" > /dev/null
    echo "Backup anterior à migração salvo em $backup"
  fi
  cat vps/pluggy/auto.sql "$sql" | "${postgres[@]}" --single-transaction -f -
  if /usr/bin/python3 -I vps/pluggy/configure.py; then
    schedule=true
    install -m 644 vps/pluggy/sync_pluggy.py "$app/backend/"
    install -m 644 vps/pluggy/money-log-pluggy.{service,timer,path} /etc/systemd/system/
  elif [[ $? == 2 ]]; then
    echo 'Configuração do C6 adiada. Execute novamente com --c6 quando tiver os dados.'
  else
    exit 1
  fi
fi
install -m 644 vps/$unit /etc/systemd/system/$unit
old=$(readlink "$app/current" || true)
ln -sfn "$dest" "$app/current.next"
mv -Tf "$app/current.next" "$app/current"
systemctl daemon-reload
systemctl enable "$unit"
check_login() {
  # O Next e os novos workers do Nginx podem levar alguns segundos para atender.
  # Mantenha a validação TLS e exiba o erro da última tentativa se não ficar pronto.
  local url=$1 result attempt
  shift
  for attempt in {1..12}; do
    if result=$(curl --noproxy '*' -fsS --max-time 5 -o /dev/null -w '%{http_code}' "$@" "$url" 2>&1) && [[ $result == 200 ]]; then
      return 0
    fi
    if (( attempt < 12 )); then sleep 1; fi
  done
  printf 'Falha ao verificar %s após %s tentativas. %s\n' "$url" "$attempt" "$result" >&2
  return 1
}
systemctl restart "$unit"
if ! check_login http://127.0.0.1:3217/login; then
  if [[ -n "$old" ]]; then ln -sfn "$old" "$app/current"; systemctl restart "$unit"; fi
  exit 1
fi
apply_site() {
  local conf
  conf=$(mktemp /etc/nginx/sites-available/.money-log-plus.XXXXXXXX)
  { echo '# Money Log Plus'; cat vps/http.conf; if [[ "$1" == tls ]]; then cat vps/https.conf; fi; } >"$conf"
  chmod 644 "$conf"
  if [[ -f "$site" ]]; then cp "$site" "$site.previous"; fi
  mv -T "$conf" "$site"
  if [[ ! -L "$enabled" ]]; then ln -s "$site" "$enabled"; fi
  if ! nginx -t; then
    if [[ -f "$site.previous" ]]; then mv "$site.previous" "$site"; else unlink "$enabled"; fi
    return 1
  fi
  systemctl reload nginx
}
if [[ ! -f /etc/letsencrypt/live/$host/fullchain.pem ]]; then
  apply_site http
  certbot certonly --non-interactive --webroot -w "$webroot" --cert-name "$host" \
    -d "$host" --keep-until-expiring --deploy-hook "/usr/sbin/nginx -t -q && /usr/bin/systemctl reload nginx"
fi
apply_site tls
check_login "https://$host/login" --resolve "$host:443:127.0.0.1"
for endpoint in auth/v1/user rest/v1/transactions api/open-finance/accounts; do
  code=$(curl --resolve "$host:443:127.0.0.1" -sS --max-time 10 -o /dev/null -w '%{http_code}' "https://$host/$endpoint")
  [[ $code == 401 ]] || { echo "Falha na verificação de $endpoint (HTTP $code)" >&2; exit 1; }
done
printf 'Money Log Plus publicado em https://%s\n' "$host"
if [[ $schedule == true ]]; then
  systemctl enable --now money-log-pluggy.path money-log-pluggy.timer
  systemctl restart money-log-pluggy.timer
  systemctl is-active --quiet money-log-pluggy.timer
  systemctl list-timers --no-pager money-log-pluggy.timer
  started=$(date +%s)
  if systemctl start money-log-pluggy.service; then
    echo 'Serviço do C6 executado. Confira a última consulta em Contas → Crédito.'
  else
    journalctl -u money-log-pluggy.service --since="@$started" --no-pager -o cat |
      grep -E '^Consulta do C6 não confirmada \(HTTP [0-9]{3}\)|^Não foi possível confirmar a consulta pelo HTTPS local\.|^Conta atualizada, cartão C6 não confirmado\.' |
      tail -n 1 >&2 || true
    echo 'Agendamento ativo, mas a consulta falhou. Confira Contas → Sincronizar e a autorização no Passport.' >&2
    exit 1
  fi
fi
