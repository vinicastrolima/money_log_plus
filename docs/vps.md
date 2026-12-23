# Money Log Plus em moneylog.vcldev.com.br

A configuração padrão leva o Next.js, o PostgreSQL 16, o Supabase Auth (GoTrue) e o PostgREST para a VPS. O login continua por **e-mail e senha**. O importador preserva os UUIDs, os hashes de senha e os vínculos financeiros. Quem já utilizava a aplicação precisa entrar novamente no novo domínio. Cookies, preferências locais e atalhos do PWA ficam vinculados à origem anterior.

Este guia descreve a implantação e as verificações de aceite. A [alternativa com Docker e Supabase Cloud](#alternativa-com-docker-compose-e-supabase-cloud) mantém banco e autenticação na nuvem.

## Como o tráfego chega à aplicação

O registro A de `moneylog.vcldev.com.br` deve apontar para a VPS. Configure AAAA apenas se o servidor responder no IPv6 correspondente. O Nginx recebe HTTPS e encaminha as requisições pela interface local. As portas dos serviços ficam fora da rede pública.

| Caminho público | Destino interno | Serviço systemd |
| --- | --- | --- |
| `/` e `/api/` | Next.js em `127.0.0.1:3217` | `money-log-plus` |
| `/auth/v1/` | Supabase Auth em `127.0.0.1:9956` | `money-log-auth` |
| `/rest/v1/` | PostgREST em `127.0.0.1:3247` | `money-log-rest` |
| Sem rota HTTP | PostgreSQL em `127.0.0.1:5487`, banco `money_log_plus` | `money-log-db` |

No [ambiente local da VPS](../deploy/vps/db/env.py), `NEXT_PUBLIC_SUPABASE_URL` é `https://moneylog.vcldev.com.br`, sem sufixos. A chave pública é emitida para a instalação local. O [Next.js incorpora essas variáveis no build](https://nextjs.org/docs/app/guides/self-hosting). Use o mesmo par no build e em execução. Guarde as configurações privadas de Auth e PostgREST separadas do Next.js.

## 1. Preparar o corte

1. Reserve uma janela sem gravações no sistema antigo. Registre a versão, a configuração anterior de DNS e os endereços em uso. Se a cópia já existir, compare sua data com as últimas alterações e refaça a exportação se houver novos dados. Evite usar as duas instalações ao mesmo tempo.
2. Confira a integridade da cópia criptografada de migração `money-log.json.gpg` com o manifesto SHA-256 e execute o ensaio `verificar.sh` que acompanha a cópia. Guarde a chave privada fora da VPS. O [importador](../scripts/vps-db/import.py) aceita o JSON específico das 14 tabelas anteriores à Pluggy. O [backup em formato pg_dump](backup-supabase.md) é uma proteção adicional e usa outro procedimento de restauração.
3. A exportação de Auth inclui `auth.users` e `auth.identities`. Sessões, tokens de renovação, fatores MFA, configurações de e-mail e arquivos do Storage ficam fora desse JSON. Se a origem usa MFA ou outros provedores, revise a [migração do Auth](https://supabase.com/docs/guides/self-hosting/restore-from-platform) antes de liberar o serviço. O ambiente deste projeto usa login por senha e confirmação automática no cadastro.
4. Na VPS, use Ubuntu 24.04, PostgreSQL 16 com pgcrypto, Node.js 22, npm, systemd, rsync, Nginx, Certbot com conta configurada, Python 3 e PyJWT. Os scripts usam o diretório `/home/deploy/apps/money-log-plus`. Configure o registro DNS e libere HTTP e HTTPS preservando o acesso administrativo.

Prepare a estrutura abaixo como usuário `deploy`, com `umask 077`. Envie apenas os arquivos necessários e evite copiar dados pessoais ou o repositório inteiro.

| Caminho relativo | Conteúdo |
| --- | --- |
| `vps/` | Arquivos revisados de [deploy/vps](../deploy/vps), incluindo `db/` |
| `release-local/` | Código do app, public, manifestos de dependências, lockfile, configurações de build e `supabase/migrations/20261223000200_pluggy_cards.sql` |
| `runtime.env` | Configurações privadas de OpenAI, Pluggy e fuso horário, com permissão 600 |
| `local/schema.sql` | [Esquema atual da aplicação](../supabase/schema.sql) |
| `local/bin/auth.tar.xz` | [Supabase Auth 2.200.0 para Linux amd64](https://github.com/supabase/auth/releases/download/v2.200.0/auth-v2.200.0-amd64.tar.xz) |
| `local/bin/rest.tar.xz` | [PostgREST 14.18 para Linux x86-64](https://github.com/PostgREST/postgrest/releases/download/v14.18/postgrest-v14.18-linux-static-x86-64.tar.xz) |

## 2. Criar o banco e importar uma única vez

Na VPS, execute como `deploy` em um destino novo.

```bash
cd /home/deploy/apps/money-log-plus
bash vps/db/prepare.sh
```

O [preparo](../deploy/vps/db/prepare.sh) verifica os hashes dos dois pacotes, gera as credenciais e a chave pública com PyJWT, cria um cluster dedicado em `local/data`, roda as migrações do GoTrue e aplica o esquema e as [permissões](../deploy/vps/db/permissions.sql). O marcador `local/schema.ready` indica que o banco foi preparado. Não use esse comando para atualizar uma instalação ativa.

Na máquina com a cópia e o repositório, defina `BACKUP` como o diretório da cópia, `CHAVES` como o diretório GPG privado e `DESTINO_SSH` como o destino autenticado do usuário `deploy`. Confira a identidade do servidor. O fluxo usa a entrada padrão e dispensa gravar o JSON descriptografado em disco. Não use `tee`, redirecionamento para arquivo ou logs do conteúdo.

```bash
set -euo pipefail
(cd "$BACKUP" && shasum -a 256 -c SHA256SUMS)
gpg --batch --quiet --homedir "$CHAVES" --decrypt "$BACKUP/money-log.json.gpg" |
  python3 scripts/vps-db/import.py |
  ssh -T "$DESTINO_SSH" 'cd /home/deploy/apps/money-log-plus && bash vps/db/import.sh'
```

A [transação de importação](../scripts/vps-db/import.sql) recusa tabelas de destino já preenchidas, suspende o gatilho de cadastro durante a cópia e confere contagens e conteúdo das 14 tabelas, inclusive os campos gerados pelo Auth. Ela reativa o gatilho e ajusta a sequência de solicitações do assistente. Uma divergência desfaz a transação. O [script de importação](../deploy/vps/db/import.sh) recebe SQL somente do conversor confiável. Antes da ativação, confira `local/import.ready` e o desligamento limpo do cluster. Para ensaiar o conversor com dados fictícios em PostgreSQL 16 local, rode `python3 scripts/vps-db/test_import.py` como usuário comum.

## 3. Compilar e ativar

Como `deploy` na VPS, compile em uma pasta limpa. O arquivo `local/build.env` contém apenas as duas variáveis públicas que o próprio preparo gerou.

```bash
cd /home/deploy/apps/money-log-plus
(
  set -e
  cd release-local
  npm ci
  set -a
  . ../local/build.env
  set +a
  npm run build
  npm prune --omit=dev
) && sudo bash vps/activate.sh
```

A [ativação](../deploy/vps/activate.sh) chama o [instalador dos serviços de dados](../deploy/vps/db/install.sh). Na primeira execução, o instalador confere o cluster desligado e seus checksums, copia o banco para `/var/lib/money-log-plus/data` e testa as APIs locais. O usuário do sistema `money-log-db` tem acesso administrativo pelo socket privado `/run/money-log-db`. A instalação preserva o diretório de dados ativo em novas execuções.

- Os executáveis do GoTrue e do PostgREST ficam em `/opt/money-log-plus/backend`. As configurações ficam em `/etc/money-log-plus/auth.env` e `/etc/money-log-plus/rest.env`, com permissão 600.
- O Next.js usa `/opt/money-log-plus/current`, que aponta para uma versão em `/opt/money-log-plus/releases`. A primeira ativação copia `local/app.env` para `/etc/money-log-plus.env`. Por padrão, o arquivo de produção existente é preservado. Confira o par de variáveis públicas e `MONEY_LOG_ORIGIN=https://moneylog.vcldev.com.br`.
- Para [agendar as consultas do C6](pluggy.md#agendar-a-consulta-na-vps), use `sudo bash vps/activate.sh --c6`. Na primeira migração do cartão o instalador cria uma cópia privada com `pg_dump` em `/var/backups/money-log-plus`, confere o índice e aplica as funções em uma transação. Proteja e copie o backup para fora do servidor. A opção completa os campos ausentes da Pluggy, habilita o cartão e instala o timer. A ativação comum mantém o agendamento que já existir.
- Para uma atualização de interface, repita apenas o build e a ativação. Não gere chaves novas nem repita a importação. Aplique futuras migrações SQL no banco ativo com backup recente e confira as permissões locais.

## 4. Validar antes de encerrar o uso da nuvem

```bash
systemctl is-active money-log-db money-log-auth money-log-rest money-log-plus
systemctl is-enabled money-log-db money-log-auth money-log-rest money-log-plus
curl -sSI https://moneylog.vcldev.com.br/
for route in login auth/v1/user api/v1/me api/open-finance/accounts rest/v1/transactions; do
  curl -sS -o /dev/null -w '%{http_code}\n' "https://moneylog.vcldev.com.br/$route"
done
```

1. Confira os quatro serviços, o certificado HTTPS e o redirecionamento de `/` para `/login`. Sem sessão, espere 200 no login e 401 nas consultas privadas. A API REST não deve entregar transações de terceiros.
2. Em janela privada, entre com uma conta existente. Compare o UUID em `/api/v1/me`, lançamentos, cartões e categorias de um período conhecido. Recarregue a página, confira a renovação da sessão e teste a saída. Verifique que uma segunda conta não enxerga os dados da primeira.
3. Confira que as chamadas de Auth e PostgREST usam o novo domínio. Revise o titular e o saldo do C6 antes de importar movimentações. Reinstale o PWA e atualize atalhos.
4. Somente após validar login, dados, isolamento e restauração, retire a aplicação antiga de circulação e interrompa o uso do Supabase Cloud. Preserve o projeto anterior e a cópia criptografada durante o período de reversão. Não apague o banco antigo. As instalações não sincronizam mudanças entre si.

## 5. Backup, restauração e reversão

Após o corte, faça backups recorrentes do **banco ativo da VPS** e guarde cópias criptografadas fora do servidor. A cópia original de migração não cobre novos lançamentos, vínculos da Pluggy ou alterações de senha. Preserve separadamente os arquivos de ambiente, versões dos binários e configurações de implantação.

Para uma cópia lógica do banco inteiro, use o [pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html) do PostgreSQL 16 pelo socket privado. No exemplo, a máquina de backup tem GPG, a chave pública verificada em `DESTINATARIO_GPG` e acesso administrativo previamente autorizado ao comando remoto. Use um diretório privado e verifique o retorno do pipeline antes de arquivar o resultado.

```bash
set -euo pipefail
umask 077
out=$(mktemp -d ./backup-money-log.XXXXXXXX)
ssh -T "$DESTINO_SSH" 'sudo -n -u money-log-db /usr/lib/postgresql/16/bin/pg_dump -h /run/money-log-db -p 5487 -U postgres -d money_log_plus -Fc' |
  gpg --batch --encrypt --recipient "$DESTINATARIO_GPG" --output "$out/money-log.dump.gpg"
(cd "$out" && shasum -a 256 money-log.dump.gpg > SHA256SUMS)
```

Para ensaiar a recuperação desse arquivo, use um cluster isolado sem tráfego. Recrie os papéis e extensões compatíveis conforme [bootstrap.sql](../deploy/vps/db/bootstrap.sql), confira o checksum e examine o índice com `gpg --decrypt money-log.dump.gpg | pg_restore --list`. Evite recriar esquemas já presentes no destino. Use [pg_restore](https://www.postgresql.org/docs/16/app-pgrestore.html) com `--single-transaction --exit-on-error` e uma lista revisada de objetos. Restaure as credenciais de login dos serviços pela configuração privada. Teste as políticas RLS, a autenticação e a integridade dos registros antes de trocar o tráfego. Nunca restaure um dump integral em cima do banco ativo.

**Para reverter só o frontend**, aponte `/opt/money-log-plus/current` para a versão anterior compatível com o banco local e reinicie `money-log-plus`. **Para reverter a migração completa**, suspenda gravações na VPS, faça uma nova cópia e reconcilie qualquer alteração posterior à exportação original. Só então retome a versão anterior com o DNS e as configurações da nuvem correspondentes. Preserve a VPS para investigação.

## Alternativa com Docker Compose e Supabase Cloud

Nesta alternativa, apenas o Next.js roda na VPS. O Supabase Cloud mantém o banco e o Auth. Escolha outra origem ou mantenha os serviços descritos acima desligados para o mesmo domínio.


### 1. Preparar a troca

- Faça e confira o [backup do Supabase](backup-supabase.md) antes de aplicar migrações. Para mudar apenas a hospedagem do Next.js, conserve o banco em uso. Não restaure o backup sobre a produção.
- Anote o endereço anterior, a configuração de URL do Supabase, os registros DNS e a versão em uso. Mantenha a hospedagem anterior disponível durante a transição.
- Use uma VPS com Docker Engine atualizado (28 ou superior para o [isolamento de portas locais](https://docs.docker.com/engine/network/port-publishing/)), Compose v2 com `--wait` e um proxy HTTPS no host. Restrinja a publicação da aplicação às portas 80 e 443. Preserve seu acesso administrativo.
- Transfira a versão revisada do projeto. Confira se incluiu também as novas rotas, bibliotecas e migrações. O build usa o lockfile e baixa as fontes do Google, portanto precisa de acesso à internet. Não envie arquivos financeiros, dumps nem o `.env.local` de desenvolvimento junto com o código.

### 2. Configurar e subir a aplicação

Na raiz do projeto na VPS, crie uma configuração privada na primeira instalação. O comando abaixo preserva qualquer arquivo já existente.

```sh
umask 077
test -e .env || cp .env.local.example .env
chmod 600 .env
```

Edite `.env` com um editor local na VPS. Remova valores de exemplo de integrações que não for usar.

- Preencha `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` com os mesmos valores públicos da instalação atual. Use a URL do projeto Supabase nesse campo. Nunca coloque uma chave administrativa ou a senha do banco em uma variável pública.
- Configure a [Pluggy](pluggy.md) e a OpenAI conforme o uso. O Compose só entrega as chaves privadas ao contêiner em execução. Restrinja o acesso ao Docker e evite imprimir `docker compose config` sem `--quiet`, pois a saída pode revelar segredos. [Variáveis definidas no shell têm precedência sobre o arquivo](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/).
- Defina `MONEY_LOG_RELEASE` com uma etiqueta diferente por versão, como o hash curto do commit implantado. Guarde a etiqueta anterior para reversão. Se omitida, o Compose reutiliza `local`.

```sh
docker compose config --quiet
docker compose build --pull app
docker compose up --no-build --pull never --wait app
docker compose ps
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/login
```

Espere status saudável e HTTP 200. O [Next.js incorpora as variáveis públicas na compilação](https://nextjs.org/docs/app/guides/self-hosting). Se mudar uma delas, reconstrua a imagem. Para trocar só uma variável privada, repita o comando `up` para recriar o contêiner com a configuração nova.

### 3. Configurar HTTPS e Supabase Auth

1. Aponte o registro A do novo domínio para o IPv4 da VPS. Configure AAAA somente se o serviço também responder no IPv6 informado. Preserve o endereço antigo até validar a troca.
2. Configure o proxy do host para encaminhar ao Next.js em `127.0.0.1:3000`. Com [Caddy](https://caddyserver.com/docs/automatic-https), acrescente o bloco abaixo ao Caddyfile, substituindo `SEU_DOMINIO` pelo domínio completo, sem protocolo. Valide o arquivo e recarregue o serviço. O [proxy do Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) envia o host e o protocolo de origem ao Next.js. Evite cache compartilhado de páginas autenticadas, APIs e respostas com cookies.

   ```caddyfile
   SEU_DOMINIO {
       reverse_proxy 127.0.0.1:3000
   }
   ```

   Na instalação do Caddy com systemd, valide e recarregue o arquivo.

   ```sh
   sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
   ```

3. No projeto Supabase, abra **Authentication → URL Configuration**. Adicione a URL exata `https://SEU_DOMINIO/` em **Redirect URLs** e mantenha temporariamente a anterior. Após confirmar o HTTPS, atualize **Site URL** para a nova origem. Revise links fixos nos modelos de e-mail. Essas [URLs de redirecionamento](https://supabase.com/docs/guides/auth/redirect-urls) são usadas, por exemplo, na confirmação de cadastro.

### 4. Conferir antes de desativar o endereço antigo

- Abra o domínio novo em uma janela privada. A raiz deve levar a `/login` no mesmo domínio, sem mostrar porta interna. Confira que `/api/v1/me` sem sessão responde 401.
- Entre com uma conta existente e compare o histórico de um mês conhecido e os cartões com a instalação anterior. Recarregue, confira a sessão e teste sair. Se usar confirmação de cadastro, confira o destino do e-mail com uma conta de teste autorizada.
- Confira o saldo e a revisão de movimentações com o titular configurado. Com outra conta, verifique que os dados do C6 ficam inacessíveis. Comece com `PLUGGY_AUTO_SYNC=false` para controlar o momento da primeira consulta.
- Atualize atalhos e reinstale o PWA no domínio novo. Ao concluir, remova da lista de redirecionamentos as origens antigas que deixar de controlar.

### 5. Reverter no Docker Compose

Se a migração falhar, volte a usar o endereço anterior, recupere a configuração anterior de **Site URL** e DNS se alterados e suspenda a instância nova com `docker compose stop app`. O projeto Supabase continua com os registros mais recentes. Para reverter só uma atualização da VPS, recupere a configuração compatível, ajuste `MONEY_LOG_RELEASE` para a etiqueta anterior ainda presente na máquina e execute `docker compose up --no-build --pull never --wait app`. Uma restauração do banco é uma operação separada e pode descartar dados posteriores ao backup.
