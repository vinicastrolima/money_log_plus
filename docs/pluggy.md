# C6 Bank no Money Log Plus

A integração pessoal usa o [Pluggy Passport](https://www.pluggy.ai/passport) para ler **uma conta corrente C6 em reais, de um único titular**. Em `moneylog.vcldev.com.br`, a configuração padrão usa o Supabase Auth da própria VPS. Você entra com o e-mail e a senha do Money Log. Não há iniciação de pagamentos, envio de Pix ou importação das compras individuais de cartão.

## Agendar a consulta na VPS

Com o [banco local e o build prontos](vps.md), autorize a conta do C6 no [Pluggy Passport](https://meu.pluggy.ai/). Em **Acesso à API**, selecione a conexão e tenha em mãos o Client ID, Client Secret e `itemId`. No terminal da VPS, execute a ativação com a opção de agendamento.

```bash
sudo bash /home/deploy/apps/money-log-plus/vps/activate.sh --c6
```

O instalador reutiliza a configuração em `/etc/money-log-plus.env`. Se faltar o titular, informe o e-mail exato do login do Money Log. O instalador confere a conta ativa no banco e salva o UUID. Ele pede somente os campos ausentes da Pluggy, com digitação oculta. Pressione Enter em um campo vazio para adiar a configuração sem salvar dados parciais. A publicação do app pode prosseguir mesmo assim. Para corrigir dados já preenchidos ou escolher entre várias contas correntes, use `sudoedit /etc/money-log-plus.env` e repita o comando acima.

O instalador inicia uma consulta e programa as próximas a cada 15 minutos. A frequência de atualização do banco na Pluggy é independente. Ative os avisos de Pix em Contas em cada aparelho. As chaves VAPID e inscrições ficam em /var/lib/money-log-push na VPS. O timer do systemd funciona com o app fechado e recupera uma execução perdida após reiniciar a VPS. **Contas → Sugestões** mostra vínculos possíveis para confirmação. O horário da última consulta bem-sucedida aparece ao lado do saldo. Se o extrato mudar durante a revisão, recarregue as sugestões e confira o lançamento novamente.

O serviço isolado recebe `rest.env` como credencial do systemd e emite um token de 60 segundos para o titular com o papel `authenticated`. O Next.js não recebe a chave de assinatura. A consulta passa por HTTPS local, na mesma rota autenticada do botão Sincronizar. O serviço solicita uma resposta sem extrato e não chama a rota de revisão. O arquivo privado `/etc/money-log-plus/pluggy-schedule.env` identifica o titular do agendamento para o serviço e o app.

Para conferir o agendamento e o resultado da última execução, rode na VPS

```bash
systemctl list-timers --all money-log-pluggy.timer
sudo journalctl -u money-log-pluggy.service -n 12 --no-pager
```

Para suspender as consultas agendadas, execute os comandos abaixo e mantenha `PLUGGY_AUTO_SYNC=false` para consultar apenas pelo botão. Isso preserva o histórico.

```bash
sudo systemctl disable --now money-log-pluggy.timer
sudo rm -f /etc/money-log-plus/pluggy-schedule.env
sudo systemctl restart money-log-plus
```

## Configuração manual e outros ambientes

1. Confira onde está o banco. A [instalação integral na VPS](vps.md) já inclui a Pluggy em [schema.sql](../supabase/schema.sql). Para uma instalação anterior sem essas tabelas, faça o backup e aplique apenas a [migração da Pluggy](../supabase/migrations/20261223000100_pluggy.sql) no banco ativo. Na VPS, reaplique as [permissões locais](../deploy/vps/db/permissions.sql) após a migração. Na alternativa com Supabase Cloud, siga o [guia de backup da nuvem](backup-supabase.md) e use o SQL Editor do projeto.
2. No [Passport](https://passport.pluggy.ai/), conecte o C6 pelo Open Finance e confirme a autorização no banco. Em **Acesso via API**, crie o acesso pessoal e selecione apenas a conexão necessária. Guarde o Client ID e o Client Secret. Em **Conexões na API**, aguarde a disponibilização e copie o `itemId` do C6. Veja o [guia de uso pessoal](https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use).
3. Entre no Money Log como titular do C6. Na mesma janela, abra [`/api/v1/me`](https://moneylog.vcldev.com.br/api/v1/me), confirme o e-mail e copie o campo `id` para `PLUGGY_OWNER_USER_ID`. É o UUID de `auth.users.id` preservado na migração. Se usar outra instalação, consulte essa rota no domínio correspondente. No Supabase Cloud também é possível consultar **Authentication → Users**. **Quem controlar esse login poderá ler o extrato.** Não use e-mail, CPF ou identificadores da Pluggy nesse campo.
4. Na [VPS com systemd](vps.md), edite as variáveis abaixo com `sudoedit /etc/money-log-plus.env` após a primeira ativação. Em desenvolvimento use `.env.local`. Com Docker Compose use o `.env` privado e na Vercel use as variáveis do ambiente de produção. Nunca use o prefixo `NEXT_PUBLIC_` para a Pluggy, envie a senha do banco ao app ou salve segredos no Git.

```dotenv
PLUGGY_OWNER_USER_ID=
PLUGGY_CLIENT_ID=
PLUGGY_CLIENT_SECRET=
PLUGGY_ITEM_ID=
PLUGGY_ACCOUNT_ID=
PLUGGY_AUTO_SYNC=false
```

5. Deixe `PLUGGY_ACCOUNT_ID` vazio se houver uma única conta corrente elegível. Se houver mais de uma, informe o campo `id` da [conta corrente](https://docs.pluggy.ai/en/docs/products/accounts) retornada por `GET /accounts?itemId=...` com a API do Passport. Este é um identificador da Pluggy, diferente do número da conta e do `itemId`.
6. Na VPS, execute `sudo systemctl restart money-log-plus`. Se estiver usando Docker, recrie o contêiner. Entre pelo login habitual e abra **Contas → Sincronizar**. No celular, acesse **Mais → Contas**. Compare saldo, data de atualização e um Pix de cada direção com o app do banco antes de importar.

## Consultar e revisar

A consulta lê o que a Pluggy já recebeu do banco. **Dados de** mostra a atualização informada pela Pluggy quando disponível. **Consulta em** mostra quando o Money Log buscou os dados. Os horários e a janela de 30 dias seguem Brasília. Sem o timer, `PLUGGY_AUTO_SYNC=true` consulta ao abrir Contas se ainda não houve sucesso naquele dia. Com o agendamento configurado, abrir Contas lê apenas a cópia local. Depois de uma consulta bem-sucedida, aguarde um minuto para repetir.

O extrato mostra os últimos 30 dias da consulta, apenas movimentos [efetivados](https://docs.pluggy.ai/en/docs/products/transactions) com valor diferente de zero. A identificação de Pix prioriza os campos da instituição e pode usar o texto da descrição quando o tipo não é específico. O primeiro extrato de uma conta serve de referência. Depois, cada ID novo de saída vira gasto diário concluído e cada Pix recebido vira receita concluída. Movimentos já vistos continuam com a decisão anterior, inclusive os ainda sem decisão.

Em **Contas → Sem categoria**, toque em **Categorizar** para editar o lançamento. As próximas movimentações do mesmo titular com a mesma direção e descrição bancária usam a categoria do lançamento mais recente já classificado. A comparação ignora maiúsculas e diferenças de espaços. Descrições genéricas como Pix não ensinam uma categoria.

Uma transação manual ainda sem vínculo do mesmo valor e direção dentro de 31 dias deixa o movimento para revisão. Pagamentos de fatura, estornos, investimentos e transferências próprias reconhecidos pelo texto também ficam para revisão. Descrições ambíguas podem exigir correção. Compras individuais no cartão de crédito ainda não são consultadas.

Na VPS, a ativação com `--c6` atualiza a função do banco com [auto.sql](../deploy/vps/pluggy/auto.sql). Em bancos antigos com o esquema Pluggy já instalado, aplique esse arquivo depois da migração inicial.

- **Importar** cria uma transação concluída com a categoria escolhida. Para saídas, escolha se conta no gasto diário.
- **Vincular** marca um lançamento existente como concluído sem alterar sua data, categoria ou descrição. As sugestões têm valor e direção iguais em até 31 dias de diferença. Confirme a descrição e a data, pois pode haver compras de mesmo valor. Para uma fatura que já entrou no orçamento, vincule o pagamento correspondente ou ignore a movimentação.
- **Ignorar** deixa o movimento fora dos totais. Toque nele para devolvê-lo à revisão enquanto estiver no extrato.

O painel mostra o último saldo bancário separadamente do resultado do mês, que também inclui pendências. A consulta e a revisão são protegidas por sessão e restritas ao UUID configurado. As tabelas usam [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security). A aplicação não precisa de chave de serviço.

## Dados e manutenção

O banco armazena os IDs da conexão e da conta, saldo e horários em `pluggy_accounts`. Em `pluggy_entries` ficam ID externo, data, descrição, valor, direção, marca de Pix e revisão. Descrições podem conter dados pessoais. O histórico de revisões permanece no PostgreSQL da instalação mesmo após sair da janela visível. Use a mesma proteção dos dados financeiros para os backups.

A combinação de usuário, conta e ID do movimento evita reimportação. Alterações em lançamentos já revisados não sobrescrevem o orçamento. Excluir uma transação ou recriar uma fatura pode remover o vínculo, mas mantém a decisão para evitar uma segunda importação. Se uma reconexão mudar os IDs fornecidos, confira duplicatas antes de confirmar. Consulte regularmente para não perder movimentos que saem da janela.

Para suspender a integração, revogue o acesso no Passport e retire as credenciais do servidor. Isso interrompe novas consultas e preserva registros existentes. Para reautorizar, verifique a conexão e atualize as variáveis se os identificadores mudarem. Se uma consulta falhar, a última leitura completa continua disponível com a data original.

## Validar sem dados reais

- `npm test` testa a API pessoal com respostas simuladas, a paginação [por cursor](https://docs.pluggy.ai/en/reference/transaction/transactions-list-by-cursor), o controle de acesso, o período e a revisão.
- `bash scripts/test-pluggy-db.sh` cria um PostgreSQL local temporário com Auth simulado. Exige ferramentas do servidor PostgreSQL com pgcrypto, executadas por usuário comum. Verifica RLS entre usuários, repetição de consultas, revisão e rollback sem acessar o Supabase remoto.

## Avisos de Pix

No iPhone, instale o Money Log Plus na Tela de Início e abra pelo ícone. Em **Contas → Avisos de Pix**, ative em cada dispositivo pessoal. Ao ativar, o extrato atual vira referência. Os próximos Pix efetivados e ainda sem decisão geram avisos genéricos. Desative antes de compartilhar o aparelho. A entrega depende da conexão, das permissões e da atualização do banco na Pluggy.

Se a aplicação estiver disponível no Dashboard da Pluggy, gere o segredo de assinatura em Webhooks, coloque-o em `PLUGGY_WEBHOOK_SECRET` com `sudoedit /etc/money-log-plus.env` e reinicie `money-log-plus`. Cadastre `https://moneylog.vcldev.com.br/api/open-finance/webhook` para `transactions/created` e `item/updated`. Sem segredo, a rota fica desativada e a consulta periódica continua. Consulte [a documentação](https://docs.pluggy.ai/en/docs/developer-tools/webhooks-ref). O diagnóstico `sudo node vps/pluggy/check.mjs` verifica leitura pela API e disponibilidade de cartão. A permissão para gerenciar pelo Dashboard é separada.
