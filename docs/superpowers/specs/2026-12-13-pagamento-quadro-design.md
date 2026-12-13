# Orçamento de convidado: pagamento antes de oficializar e abertura do quadro

Continua `2026-12-13-orcamento-convidado-design.md`, já no main. Aprovado pela Bordaveiro em 13/12/2026.

## Porquê

A Bordaveiro só começa um trabalho depois de receber o pagamento, ou a parte dele que se paga no ato. A
condição de pagamento varia de orçamento para orçamento e é a Bordaveiro que a escolhe. Os clientes que ainda
não têm o quadro (a programação do bordado a partir da imagem) têm de pagar a abertura do quadro. O valor muda
de imagem para imagem.

## O que muda

1. **Pergunta "Já tem o quadro deste bordado?"**
   - Fica no fim do formulário do convidado, com Sim e Não, e é obrigatória.
   - Com "Não", aparece o aviso: "A abertura do quadro é obrigatória e será orçamentada pela Bordaveiro".
   - A resposta fica no pedido (`tem_quadro`).
2. **Explicação no topo do portal do convidado.** Aparece no modo convidado e na conta provisória. Diz o que é
   a abertura do quadro: a imagem do cliente é programada para bordado, com a densidade, a direção dos pontos
   e as cores. O texto inspira-se no material da Bordaveiro.
3. **Enviar orçamento.**
   - O PDF deixa de ser gerado sozinho. A equipa pode gerá-lo à mão com o botão que já existe.
   - A janela ganha a linha **"Abertura do quadro"**, com valor e IVA. É obrigatória quando `tem_quadro` é "Não"
     e não aparece quando é "Sim". Entra no total como mais um produto.
   - A janela ganha a **condição de pagamento**, numa lista com 3 opções:
     - pagamento total no ato;
     - 50% no ato e 50% na entrega;
     - 70% no ato e 30% na entrega.
4. **O convidado aprova.**
   - O pedido passa ao estado novo **`A aguardar pagamento`**.
   - O portal mostra a condição e o valor a pagar no ato, e a mensagem "O pedido é oficializado quando a
     Bordaveiro receber o pagamento".
   - Enquanto espera a aprovação, o portal mostra também a condição e o valor no ato.
5. **A Bordaveiro oficializa.**
   - O botão "Registar pagamento e oficializar" pede o método (numerário, MBWay, Multibanco ou transferência) e
     o valor recebido. O valor vem preenchido com a percentagem da condição sobre o total.
   - Ao confirmar, o pedido passa a `Pendente`, com estes dados:
     - `tipo_pagamento` "Completo", se o valor recebido for igual ou maior que o total, ou "Parcial";
     - `valor_pago` e `metodo_pagamento`;
     - `data_oficializacao` = hoje (em Portugal);
     - `data_entrega` = hoje mais `prazo_dias`.
   - **O prazo conta a partir da oficialização**, e não da aprovação.

## Regras

- **Aprovar em nome do cliente** continua a existir e leva o pedido a `A aguardar pagamento`.
- **Avisar por WhatsApp:** a mensagem passa a indicar também a condição de pagamento.
- **Cancelar:** o convidado cancela em `Pedido Cliente` e recusa em `Orçamento Enviado`. Em `A aguardar
  pagamento` já não pode.
- **Bloqueios:** `A aguardar pagamento` tem os mesmos bloqueios e exclusões que `Orçamento Enviado`:
  - não se edita nem muda de estado à mão;
  - fica fora das estatísticas e da lista de produção;
  - aparece na Aba Portal.
- **Aprovar:** continua a só aprovar o valor e o prazo que estavam no ecrã, e agora também a condição.
- **Clientes normais:** nada muda para eles.

## Decisões de quem implementa

- Migração `07_pagamento_quadro.sql`: `pedidos.tem_quadro boolean`, `pedidos.condicao_pagamento text` e
  `pedidos.data_oficializacao date`.
- A condição guarda-se como `total`, `50-50` ou `70-30`.
- A abertura do quadro é guardada como um item com `tipo: 'abertura_quadro'`, `nome: 'Abertura do quadro'` e
  `quantidade: 1`. Ao reenviar, é substituída e não duplicada.
- Quem responde "Sim" não é obrigado a enviar o ficheiro do quadro.
- A pergunta do quadro é só para convidados.
