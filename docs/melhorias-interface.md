# Interface e usabilidade do Money Log Plus

| Prioridade | Situação observada | Melhoria e critério de verificação | Entrega |
| --- | --- | --- | --- |
| Alta | O cálculo mensal considera pendências. | Separar resultado mensal de saldo bancário. Mudar o mês mantém o saldo do C6 com a data da consulta. | Implementada |
| Alta | Um Pix pode pagar uma conta prevista ou uma fatura já lançada. | Mostrar possíveis duplicatas e deixar escolher entre vincular, importar e ignorar. Vincular mantém um único lançamento no orçamento. | Implementada |
| Alta | A Lista mostrava valores mesmo quando ocultos no Painel. | Compartilhar o controle de privacidade entre Painel, Lista, extrato e revisão do banco. | Implementada |
| Média | Painel e Lista iniciam o seletor no mês atual. | Preservar mês e ano na navegação e criar “Ver todas” no Painel. Abrir a Lista a partir de novembro deve mostrar novembro. | Implementada |
| Média | No celular há cinco filtros antes dos resultados da Lista. | Manter busca visível, agrupar filtros com contador e incluir “Limpar filtros”. A lista deve voltar ao período selecionado em um toque. | Implementada |
| Média | A tela de acesso oferece cadastro e login. | A senha pode ser exibida ou ocultada. A recuperação por e-mail ainda depende de um serviço SMTP e de uma tela de redefinição. | Parcial |
| Média | A configuração anterior bloqueava o zoom. | O navegador pode ampliar o conteúdo. | Implementada |

O domínio novo tem armazenamento próprio no navegador. Ao entrar nele pela primeira vez, confira a preferência de ocultar valores e os atalhos do PWA.


## Navegação e notificações

- O painel separa o resultado do mês das metas de gastos. Os dois minigráficos mostram os totais diários de entradas e saídas.
- No celular, o assistente fica ao lado do sino. O calendário mostra todos os dias sem depender de rolagem lateral.
- Os lembretes agrupam atrasos, vencimentos de hoje e dos próximos três dias. A edição abre o lançamento correspondente. A marcação de leitura fica neste navegador e é separada por usuário.
- Avisos no dispositivo são opcionais. O navegador precisa ser compatível e ter a aplicação aberta. Nenhuma informação financeira aparece no texto do sistema.
- A opção de ocultar valores também oculta os gráficos do painel e substitui as descrições das notificações pelo tipo do lançamento.
