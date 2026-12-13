# Conta de convidado no Portal do Cliente

Pedido do cliente: sugestão #15 (Pedidos), 13/12/2026.

## Porquê

Clientes externos, sem conta no portal, querem pedir orçamentos. Hoje só o administrador cria contas,
por isso cada novo cliente obriga a equipa a criar a conta antes do primeiro pedido. A ideia é o
convidado fazer o pedido sozinho e ficar com uma conta provisória, só para acompanhar essa encomenda.

## Objetivos

- Botão **"Pedir orçamento sem conta"** no ecrã de login do portal.
- O formulário é o mesmo de novo pedido, **sem o campo de data**, mais nome, email, telefone e palavra-passe.
- Ao enviar, cria-se a ficha de cliente, a conta **provisória** e o pedido (`Pedido Cliente`, sem `data_pretendida`).
- A Bordaveiro faz as alterações e confirma na Aba Portal com o valor e a data, como já faz hoje.
- O convidado aceita ou cancela, com o mesmo mecanismo do portal padrão (escolhido: opção A). O pedido
  passa a `Pendente` ao ser confirmado, e o convidado pode cancelar enquanto estiver `Pendente`, porque a
  data da Bordaveiro conta sempre como nova para ele.
- Quando o pedido é marcado como **faturado** ou é **cancelado**, a conta provisória deixa de entrar.

## Fora do âmbito

- O convidado não indica data em lado nenhum. A data é sempre da Bordaveiro.
- Os preços continuam escondidos no portal, como para os outros clientes.
- Não se enviam emails, porque o projeto não tem envio de email.
- A conta provisória não passa automaticamente a definitiva. Se for preciso, o administrador cria uma conta normal.

## Anti-objetivos

- Contas provisórias não podem fazer novos pedidos nem ver pedidos de outros clientes.
- O formulário público não pode servir para criar contas em massa nem para descobrir que emails já existem.

## Regras

- **Email repetido:** se já existir uma conta com esse email (sem distinguir maiúsculas), o pedido é recusado
  com "Já existe uma conta com este email. Inicie sessão." Cria-se uma conta por email.
- **Limite de envios:** a rota pública usa um limitador próprio, como o do login.
- **Validação:** o servidor ignora qualquer `data_pretendida` que chegue nesta rota. A palavra-passe tem no
  mínimo 8 caracteres, como na recuperação.
- **Novos pedidos:** `POST /portal/pedidos` recusa contas provisórias.
- **Cancelar:** para uma conta provisória, `podeCancelar` aceita `Pedido Cliente` e `Pendente`. Nos clientes
  normais a regra não muda.
- **Bloqueio:** uma conta provisória está ativa enquanto o seu pedido não estiver faturado nem `Cancelado`.
  Isto é verificado no login (mensagem: "Esta encomenda foi concluída. Para novos pedidos contacte a
  Bordaveiro.") e na verificação periódica de contas que já existe, para cortar uma sessão aberta.
- **Painel:** na Aba Portal, os pedidos de convidados aparecem com a etiqueta "Convidado". Na lista de
  utilizadores, as contas provisórias aparecem marcadas.
- **Portal do convidado:** o portal é o normal, sem o botão de novo pedido e sem sugestões. Mostra o aviso
  "Conta provisória: termina quando a encomenda for faturada."

## Abordagens consideradas

- **A) Reaproveitar a confirmação atual (escolhida).** A Bordaveiro confirma, o pedido passa a `Pendente` e o
  convidado pode cancelar. É pouco trabalho e funciona igual ao portal padrão. O senão é que, se o
  convidado não fizer nada, o pedido avança na mesma.
- **B) Botão "Aceitar" explícito.** Haveria um estado novo, "A aguardar aceitação", entre a confirmação e
  `Pendente`. Dá mais segurança, mas obriga a um estado novo no painel e no portal. Foi rejeitada.
- **Conta criada só na confirmação** (ideia inicial). Foi rejeitada porque o convidado precisa de entrar
  para aceitar ou cancelar antes de o pedido avançar.

## Decisões de quem implementa

- Migração `05_conta_provisoria.sql`: `utilizadores.provisoria boolean not null default false`.
- A etiqueta "Convidado" vem da conta ligada ao `cliente_id` do pedido. Não é preciso uma coluna nova em `pedidos`.
- Se a ficha de cliente for criada mas o pedido falhar, apaga-se o que foi criado, para não ficarem contas sem pedido.
