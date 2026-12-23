# C6 Bank no Money Log Plus

A integração pessoal usa o [Pluggy Passport](https://www.pluggy.ai/passport) para ler **uma conta corrente e um cartão C6 em reais, de um único titular**. Em `moneylog.vcldev.com.br`, a configuração padrão usa o Supabase Auth da própria VPS. Você entra com o e-mail e a senha do Money Log. O acesso é de leitura. A integração não inicia pagamentos nem envia Pix.

## Agendar a consulta na VPS

Com o [banco local e o build prontos](vps.md), autorize a conta e o cartão do C6 no [Pluggy Passport](https://meu.pluggy.ai/). Em **Acesso à API**, selecione a conexão e tenha em mãos o Client ID, Client Secret e `itemId`. No terminal da VPS, execute a ativação com a opção de agendamento.

```bash
sudo bash /home/deploy/apps/money-log-plus/vps/activate.sh --c6
```

O instalador reutiliza a configuração em `/etc/money-log-plus.env`. Se faltar o titular, informe o e-mail exato do login do Money Log. O instalador confere a conta ativa no banco e salva o UUID. Ele pede somente os campos ausentes da Pluggy, com digitação oculta. Pressione Enter em um campo vazio para adiar a configuração sem salvar dados parciais. A publicação do app pode prosseguir mesmo assim. Para corrigir dados já preenchidos ou escolher entre várias contas correntes, use `sudoedit /etc/money-log-plus.env` e repita o comando acima.

O instalador inicia uma consulta e programa as próximas a cada 15 minutos. A frequência de atualização do banco na Pluggy é independente. Ative os avisos de Pix e compras em **Contas** em cada aparelho. As chaves VAPID e inscrições ficam em /var/lib/money-log-push na VPS. O timer do systemd funciona com o app fechado e recupera uma execução perdida após reiniciar a VPS. **Contas → Sugestões** mostra vínculos possíveis para confirmação. O horário da última consulta bem-sucedida aparece ao lado do saldo. Se o extrato mudar durante a revisão, recarregue as sugestões e confira o lançamento novamente.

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
PLUGGY_CARD_SYNC=true
PLUGGY_CARD_ACCOUNT_ID=
PLUGGY_LOCAL_CARD_ID=
PLUGGY_AUTO_SYNC=false
```

5. Deixe `PLUGGY_ACCOUNT_ID` vazio se houver uma única conta corrente elegível. Se houver mais de uma, informe o campo `id` da [conta corrente](https://docs.pluggy.ai/en/docs/products/accounts) retornada por `GET /accounts?itemId=...` com a API do Passport. Este é um identificador da Pluggy, diferente do número da conta e do `itemId`.
6. Na VPS, execute `sudo systemctl restart money-log-plus`. Se estiver usando Docker, recrie o contêiner. Entre pelo login habitual e abra **Contas → Sincronizar**. No celular, acesse **Mais → Contas**. Compare saldo, data de atualização e um Pix de cada direção com o app do banco antes de importar.

## Consultar o cartão e evitar duplicatas

A ativação com `--c6` instala a [migração de cartões](../supabase/migrations/20261223000200_pluggy_cards.sql), configura `PLUGGY_CARD_SYNC=true` no arquivo de agendamento e mantém o intervalo de 15 minutos. Em outro ambiente aplique essa migração após o esquema base e ative a variável no servidor. Para desativar apenas o cartão na VPS, use `PLUGGY_CARD_SYNC=false` em `/etc/money-log-plus/pluggy-schedule.env` e reinicie o serviço `money-log-plus`. Uma nova ativação com `--c6` volta a habilitar o cartão.

1. Em **Cartões**, mantenha um único cartão chamado C6 Bank ou C6, com fechamento e vencimento corretos. Com mais de um cartão no Passport, defina `PLUGGY_CARD_ACCOUNT_ID` com o identificador da conta de crédito na Pluggy. Para um nome diferente ou vários cartões C6 no app, defina `PLUGGY_LOCAL_CARD_ID` com o UUID do cartão local. A seleção sempre exige o mesmo titular.
2. Em **Contas → Crédito**, confira o horário da consulta. O app consulta os últimos 30 dias, com compras confirmadas e pendentes. Na primeira consulta as compras de hoje podem entrar automaticamente. As anteriores ficam em **Histórico**. Nas consultas seguintes, o app também aceita novidades atrasadas até três dias antes da última consulta bem-sucedida. Verifique o histórico se um atraso for maior.
3. Uma compra gera um registro em `card_purchases`. A fatura usa fechamento, vencimento, assinaturas e antecipações do cartão. A compra não gera uma segunda despesa avulsa na conta corrente. A quitação, os estornos, o cashback e as tarifas ficam fora da importação de compras. Uma alteração no valor informado pelo banco é sinalizada para conferência sem sobrescrever o valor local.
4. O app trata cada plano de parcelas como uma compra. A primeira parcela com dados suficientes cria o plano. Quando a [Pluggy não informa o total no Open Finance](https://docs.pluggy.ai/en/docs/products/transactions), o app identifica o total estimado pelo valor da parcela multiplicado pela quantidade. Confira diferenças de centavos em **Cartões**. As parcelas posteriores podem ser vinculadas, sem gerar outro plano.
5. Pagamentos de valor compatível com compra manual, parcela ou assinatura, dados incompletos e outras possíveis duplicatas ficam em **A revisar**. Use **Confirmar vínculo** para manter a compra existente ou **Ignorar** para uma assinatura já prevista. Para duas compras de mesmo valor, escolha **É uma nova compra** somente após conferir as sugestões. **Sem categoria** permite ensinar a categoria pelo estabelecimento. Descrições genéricas ficam fora do aprendizado.
6. A ausência do cartão ou uma falha na consulta de crédito preserva a atualização da conta corrente. No agendador, HTTP 207 indica uma consulta parcial. Confira o aviso em **Contas → Crédito** e as permissões do Passport. As compras permanecem no app mesmo após saírem da janela de consulta.

## Consultar e revisar a conta corrente

A consulta lê o que a Pluggy já recebeu do banco. **Dados de** mostra a atualização informada pela Pluggy quando disponível. **Consulta em** mostra quando o Money Log buscou os dados. Os horários e a janela de 30 dias seguem Brasília. Sem o timer, `PLUGGY_AUTO_SYNC=true` consulta ao abrir Contas se ainda não houve sucesso naquele dia. Com o agendamento configurado, abrir Contas lê apenas a cópia local. Depois de uma consulta bem-sucedida, aguarde um minuto para repetir.

O extrato mostra os últimos 30 dias da consulta, apenas movimentos [efetivados](https://docs.pluggy.ai/en/docs/products/transactions) com valor diferente de zero. A identificação de Pix prioriza os campos da instituição e pode usar o texto da descrição quando o tipo não é específico. O primeiro extrato de uma conta serve de referência. Depois, cada ID novo de saída vira gasto diário concluído e cada Pix recebido vira receita concluída. Movimentos já vistos continuam com a decisão anterior, inclusive os ainda sem decisão.

Em **Contas → Sem categoria**, toque em **Categorizar** para editar o lançamento. As próximas movimentações do mesmo titular com a mesma direção e descrição bancária usam a categoria do lançamento mais recente já classificado. A comparação ignora maiúsculas e diferenças de espaços. Descrições genéricas como Pix não ensinam uma categoria.

Uma transação manual ainda sem vínculo do mesmo valor e direção dentro de 31 dias deixa o movimento para revisão. Pagamentos de fatura, estornos, investimentos e transferências próprias reconhecidos pelo texto também ficam para revisão. Descrições ambíguas podem exigir correção.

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

## Avisos de Pix e compras no crédito

No iPhone, instale o Money Log Plus na Tela de Início e abra pelo ícone. Abra o app após a atualização para carregar o novo service worker. Em **Contas**, toque em **Ativar avisos** em cada dispositivo pessoal. Quem já ativou os avisos de Pix usa a mesma inscrição. O app evita enviar o histórico ao ativar os avisos. Novas compras e Pix geram avisos genéricos, sem valores ou estabelecimentos. Toque no aviso para abrir a compra ou o Pix, inclusive após fazer login. Desative antes de compartilhar o aparelho. A entrega depende da conexão, das permissões e da atualização do banco na Pluggy.

Se a aplicação estiver disponível no Dashboard da Pluggy, gere o segredo de assinatura em Webhooks, coloque-o em `PLUGGY_WEBHOOK_SECRET` com `sudoedit /etc/money-log-plus.env` e reinicie `money-log-plus`. Cadastre `https://moneylog.vcldev.com.br/api/open-finance/webhook` para `transactions/created`, `transactions/updated` e `item/updated`. Sem segredo, a rota fica desativada e a consulta periódica continua. Consulte [a documentação](https://docs.pluggy.ai/en/docs/developer-tools/webhooks-ref). O diagnóstico `sudo node vps/pluggy/check.mjs` verifica leitura pela API e disponibilidade de cartão. A permissão para gerenciar pelo Dashboard é separada.
