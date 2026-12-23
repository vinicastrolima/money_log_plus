# Backup antes da mudança de domínio

Se a VPS hospedar o Next.js e o projeto Supabase continuar o mesmo, a mudança preserva os usuários, as senhas, os IDs e os dados do Money Log. O novo domínio precisará de um novo login com o e-mail e a senha habituais. Não copie cookies entre domínios.

## 1. Fazer a cópia antes de aplicar migrações

No computador que vai guardar a cópia, confira `pg_dump --version` e `pg_restore --version`. Use clientes da mesma versão principal entre si e pelo menos tão recentes quanto o servidor. No macOS com `libpq@17` instalado pelo Homebrew, por exemplo, você pode usar `export PATH="$(brew --prefix libpq@17)/bin:$PATH"` no terminal atual.

1. Abra o **mesmo projeto** de `NEXT_PUBLIC_SUPABASE_URL`. Em [Database Settings](https://supabase.com/dashboard/project/_/database/settings), baixe o certificado raiz do Supabase.
2. Em [Connect](https://supabase.com/dashboard/project/_?showConnect=true), copie o host e o usuário de **Direct connection**. Se sua rede não tiver IPv6, use os dois campos de **Session pooler** na porta 5432. Nesse caso o usuário costuma ser `postgres.REFERENCIA`. Veja o [guia de conexão com certificado](https://supabase.com/docs/guides/database/psql).
3. Na raiz do repositório, ajuste os valores abaixo. Informe o caminho absoluto do certificado. Digite a **senha do banco** somente quando o PostgreSQL solicitar no terminal. A chave pública do Supabase e a senha de login do Money Log não dão acesso ao backup.

```bash
PGHOST="db.REFERENCIA.supabase.co" \
PGUSER="postgres" PGPORT=5432 PGDATABASE=postgres \
PGSSLROOTCERT="$HOME/Downloads/prod-supabase.cer" \
bash scripts/backup-supabase.sh
```

O script usa [`verify-full` do PostgreSQL](https://www.postgresql.org/docs/current/libpq-ssl.html) para validar a cadeia de certificados e o nome do servidor. Se houver erro de certificado, confira o host exato no painel e baixe a CA atual do próprio Supabase. Não use o IP do servidor no lugar do nome nem desative a verificação.

O [script](../scripts/backup-supabase.sh) usa uma única leitura consistente com [pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html), verifica as entradas de usuários, identidades, transações e configurações e lê o arquivo inteiro com [pg_restore](https://www.postgresql.org/docs/current/app-pgrestore.html). Uma falha interrompe a execução. O caminho da cópia aparece no final, em `~/.money-log-backups/`.

**O arquivo contém dados financeiros, hashes de senha e possivelmente tokens de sessão.** Ele tem acesso restrito ao usuário local e não é criptografado pelo script. Use um volume criptografado e guarde uma segunda cópia criptografada fora da VPS. Não publique, envie ao Git ou coloque no diretório do site.

A cópia lógica cobre estrutura e dados de `public` e `auth`, além de `private` e `supabase_migrations` quando presentes. Não inclui outras áreas do projeto, como arquivos do Storage, chaves, papéis globais, definições externas de extensões e configurações do painel. Mantenha também os [backups da plataforma](https://supabase.com/docs/guides/platform/backups) quando disponíveis.

## 2. Conferir e ensaiar uma restauração

No diretório da cópia, rode `shasum -a 256 -c SHA256SUMS` ou `sha256sum -c SHA256SUMS`. O resultado esperado é `money-log.dump: OK`. Essa conferência detecta alterações do arquivo. Apenas o ensaio de restauração comprova que o ambiente de destino tem as dependências necessárias.

Para ensaiar, use **um PostgreSQL isolado e descartável**, com a versão do cliente de exportação ou superior, as extensões e os papéis referenciados pela origem. Confira se o host é o do ambiente de teste. Use o diretório da cópia e um banco novo. O filtro abaixo preserva o esquema `public` que o PostgreSQL já cria.

```bash
umask 077
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres
createdb money_log_ensaio &&
  grep -v ' SCHEMA - public ' contents.txt > restore.list &&
  pg_restore --single-transaction --exit-on-error --use-list=restore.list \
    --dbname=money_log_ensaio money-log.dump
```

Compare as contagens de usuários, identidades, transações, cartões e configurações com as da origem na data da cópia. Se a integração já estava ativa, valide também `pluggy_accounts`, `pluggy_entries` e os vínculos dos Pix importados. Verifique as políticas RLS e o gatilho `on_auth_user_created`. Remova o ambiente de ensaio após a validação.

Um projeto Supabase já traz o esquema `auth` gerenciado. Não execute a restauração integral acima sobre ele. Se também for trocar de projeto, siga o [procedimento oficial de migração entre projetos](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore), incluindo a exportação própria da CLI e a recriação das configurações de Auth. Não execute `schema.sql` para recuperar usuários ou lançamentos antigos.

## 3. Validar o login na VPS

- Antes do build, configure os mesmos `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`. A senha do banco usada no backup não é necessária para executar a aplicação.
- Com HTTPS funcionando no novo domínio, ajuste **Site URL** e as URLs de redirecionamento em [Authentication → URL Configuration](https://supabase.com/dashboard/project/_/auth/url-configuration). Use URLs específicas e preserve o domínio anterior durante os testes. Confira o [guia de redirecionamentos](https://supabase.com/docs/guides/auth/redirect-urls).
- Em janela privada, valide login com conta existente, dados do painel, recarga de uma página privada e saída. Verifique se o proxy não armazena respostas autenticadas em cache.
- Se houver falha na hospedagem, volte o tráfego e as URLs de autenticação para o domínio anterior. Com o mesmo Supabase ativo, restaurar um backup antigo poderia apagar os lançamentos feitos após a cópia.
