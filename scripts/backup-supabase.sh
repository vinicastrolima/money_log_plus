#!/usr/bin/env bash
# Exportação lógica do Money Log e do Supabase Auth. Veja docs/backup-supabase.md.
set -euo pipefail
umask 077
export LC_ALL=C

: "${PGHOST:?Informe PGHOST conforme a opção Connect do Supabase.}"
: "${PGUSER:?Informe PGUSER conforme a opção Connect do Supabase.}"
export PGSSLMODE=verify-full PGCONNECT_TIMEOUT=15
export PGPORT="${PGPORT:-5432}" PGDATABASE="${PGDATABASE:-postgres}"
export PGSSLROOTCERT="${PGSSLROOTCERT:-$HOME/.postgresql/root.crt}"
if [[ "$PGHOST" != /* && ( "$PGSSLROOTCERT" != /* || ! -f "$PGSSLROOTCERT" || ! -r "$PGSSLROOTCERT" ) ]]; then
  echo 'Defina PGSSLROOTCERT com o caminho absoluto do certificado raiz do Supabase.' >&2
  exit 1
fi

repo=$(cd "$(dirname "$0")/.." && pwd -P)
root="$HOME/.money-log-backups"
mkdir -p "$root"
root=$(cd "$root" && pwd -P)
if [[ "$root/" == "$repo/"* ]]; then
  echo 'Escolha um diretório pessoal fora do repositório.' >&2
  exit 1
fi
destination=$(mktemp -d "$root/$(date -u +%Y%m%dT%H%M%SZ).XXXXXXXX")
cd "$destination"
cleanup() {
  for file in money-log.dump contents.txt SHA256SUMS; do
    if [[ -f "$file" ]]; then unlink "$file"; fi
  done
  rmdir "$destination"
}
trap cleanup EXIT

# Uma única fotografia consistente. O próprio pg_dump solicita a senha, se preciso.
pg_dump --format=custom --file=money-log.dump --lock-wait-timeout=15s \
  --schema=public --schema=auth --schema=private --schema=supabase_migrations

pg_restore --list money-log.dump > contents.txt
for table in 'auth users' 'auth identities' 'public transactions' 'public settings'; do
  if ! grep -Fq " TABLE DATA $table " contents.txt; then
    echo "A cópia não contém os dados de $table. Confira o projeto e as permissões." >&2
    exit 1
  fi
done
# Ler todos os blocos comprimidos sem imprimir o SQL nem abrir outra conexão.
pg_restore --exit-on-error --file=/dev/null money-log.dump
if command -v sha256sum >/dev/null; then
  sha256sum money-log.dump > SHA256SUMS
else
  shasum -a 256 money-log.dump > SHA256SUMS
fi
trap - EXIT
printf 'Cópia verificada em %s\n' "$destination"
