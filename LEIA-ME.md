# Fluxo — extensões do Chrome

Duas extensões independentes, sem servidor, sem conta e sem assinatura. Tudo fica no seu navegador.

| Pasta | Onde roda | O que faz |
|---|---|---|
| `fluxo-papervines/` | Papervines | No topo: **Atender fila**, **Transferir fila**, **Encerrar inativos** e o botão **Fluxo**, que abre o andamento, o **Equilibrar fila** (passa novos, os direcionados e ainda não iniciados, inclusive de quem está offline, para os atendentes online com menos; resumo ajustável com + e − antes), o **Rompimento** (emergência) e os **Ajustes** |
| `fluxo-sgp/` | SGP Zenix e CKNet | **Atalhos de ocorrência**, **Contratos do cliente** (POP, endereço, Slot · PON · offline na PON), **Liberar** cliente devendo, **Offline na PON** (com **Copiar resumo**) e **Copiar link Pix / do boleto** |

## Instalar
1. Abra `chrome://extensions/` e ligue o **Modo do desenvolvedor** (canto superior direito).
2. Clique em **Carregar sem compactação** e escolha a pasta `fluxo-papervines`.
3. Repita com a pasta `fluxo-sgp`.
4. Recarregue as abas do Papervines e do SGP que já estavam abertas.

## Atualizar
Depois de mudar algum arquivo da pasta:
- **Papervines:** menu **Fluxo › Atualizar**. Recarrega a extensão e a aba do clique (outras abas do Papervines precisam de F5).
- **SGP:** clique no ícone da extensão e em **Atualizar**, no topo dos ajustes. Recarrega a extensão e as abas do SGP, menos as que têm algo digitado.

A versão aparece no próprio botão. O **Modo do desenvolvedor** precisa continuar ligado. Se o botão sumir, use o ↻ em `chrome://extensions/` e recarregue a aba.

## Como o Equilibrar fila transfere
Transferir direto para uma pessoa põe o cliente nos **Meus** dela. Para ele chegar nos **Novos**, a extensão usa a distribuição da própria equipe:
1. Deixa **indisponível** quem não deve receber (Ajustes › Usuários › Disponibilidade; vale para todas as equipes da pessoa).
2. Manda um cliente por vez para a **equipe de passagem** (Entrada Central) e de volta para a equipe, e confere com quem ele ficou.
3. Quem completa a parte dele fica indisponível também.
4. No fim, ou se parar ou der erro, deixa disponível de novo só quem ela desligou.

Se a aba fechar no meio, outra aba do Papervines (ou a próxima que abrir) desfaz. Depois de 30 minutos, pergunta antes. Só recebe quem está na **ordem de distribuição** da equipe.

## Onde cada coisa aparece no SGP
- **Atalhos de ocorrência:** na tela "Cadastrar Ocorrência".
- **Contratos do cliente:** nas abas Financeiro, Ocorrências, Contratos, Cadastro (edit), Extrato de Tráfego e Anotações do cliente e na página do serviço de internet. Uma linha por contrato com status, plano e valor, Slot, PON e quantos estão offline na PON (verde até 5, amarelo 6–7, vermelho 8+), e embaixo o POP e o endereço. Cancelados ficam em "+ N cancelados". Na página do serviço, o contrato dele vem primeiro, com ★.
- **Outra PON:** botão no topo do cartão de contratos. Escolha OLT, Slot e PON e clique em **Contar offline**.
- **Alerta de anotação:** a janela "Alerta Anotação" que escurecia a tela é fechada sozinha e o texto vai para um cartão amarelo no canto (arrastável, minimizável, não bloqueia a página).
- **Liberar:** ao lado dos dias de atraso da fatura vencida. Clique uma vez e depois em **Confirmar?** para mudar o contrato para Ativo.
- **Offline na PON:** na aba FTTx do serviço, no título "Detalhes".
- **Copiar link Pix / do boleto:** no popup "Compartilhar" da fatura.

## Configurar
- **Papervines:** **Ajustes** no menu do botão Fluxo: saudação, Transferir fila (pegar de Novos ou Outros; mandar para uma equipe ou um usuário), tempos e mensagens do Encerrar inativos, equipe e equipe de passagem do Equilibrar fila, mensagem de rompimento, quantos clientes por vez, pausa entre clientes; **Restaurar padrão** no rodapé.
- **SGP:** "Editar atalhos" no cartão de atalhos, ou clique no ícone da extensão: atalhos, texto dos links de pagamento e backup.

## Testes
```bash
node --test fluxo-papervines/tests/core.test.cjs fluxo-sgp/tests/core.test.cjs
```
