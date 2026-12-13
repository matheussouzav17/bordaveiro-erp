# Pagamento antes de oficializar e abertura do quadro: plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: usar superpowers:subagent-driven-development ou superpowers:executing-plans para implementar este plano tarefa a tarefa. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** No orçamento do convidado entram a condição de pagamento e a abertura do quadro. A aprovação leva o pedido a "A aguardar pagamento", e só a Bordaveiro o oficializa, ao registar o pagamento. O prazo conta a partir desse momento.

**Arquitetura:** As regras puras vão para `regras-portal.js` (condições, valor no ato, montagem do orçamento com a abertura do quadro, cancelar) e são testadas. O servidor ganha o estado `A aguardar pagamento` e a rota de oficializar, e muda a aprovação e o envio do orçamento. O portal e o painel mostram os campos novos. O PDF deixa de ser gerado automaticamente.

**Tecnologia:** Node.js, Express 5, Supabase, JS sem framework, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-13-pagamento-quadro-design.md`

## Restrições globais

- Estado novo: `A aguardar pagamento`. Mostra-se como `A aguardar pagamento` no portal e como etiqueta `A AGUARDAR PAGAMENTO` no painel.
- Condições guardadas como `total`, `50-50` e `70-30`. Textos:
  - `Pagamento total no ato`
  - `50% no ato e 50% na entrega`
  - `70% no ato e 30% na entrega`
- Percentagem paga no ato: 100, 50 ou 70.
- Item da abertura do quadro: `{ tipo: 'abertura_quadro', nome: 'Abertura do quadro', quantidade: 1, ...preços }`.
- Textos fixos:
  - aviso no formulário: `A abertura do quadro é obrigatória e será orçamentada pela Bordaveiro`;
  - mensagem depois de aprovar: `O pedido é oficializado quando a Bordaveiro receber o pagamento`;
  - pergunta: `Já tem o quadro deste bordado?`
- O prazo conta a partir de `data_oficializacao`, que é o dia de hoje em Lisboa.
- Migração `migracoes/07_pagamento_quadro.sql`: `tem_quadro boolean`, `condicao_pagamento text` e `data_oficializacao date`, todas em `pedidos`.
- Clientes normais: nada muda.

## Pontos a rever

1. **Reenviar o orçamento:** a abertura do quadro não pode ficar duplicada. Teste puro na Tarefa 1.
2. **Valor recebido maior que o total:** dá erro 400. Valor igual ao total fica `Completo`. Teste puro na Tarefa 1.
3. **`tem_quadro` nulo** (pedidos de convidado anteriores a esta versão): a abertura do quadro é opcional. Teste puro na Tarefa 1.
4. **Oficializar duas vezes:** a segunda tentativa recebe 409 (update com a condição do estado). Teste manual na Tarefa 5.
5. **Convidado com o pedido em `A aguardar pagamento`:** não pode cancelar. Teste puro na Tarefa 1.

---

### Tarefa 1: Regras puras e migração 07

**Ficheiros:**
- Modificar: `regras-portal.js`, `testes/regras-portal.test.js`
- Criar: `migracoes/07_pagamento_quadro.sql`

**Interfaces:**
- Produz (globais no browser e `module.exports`):
  - `ESTADO_AGUARDA_PAGAMENTO = 'A aguardar pagamento'`
  - `CONDICOES_PAGAMENTO = [['total', 'Pagamento total no ato', 100], ['50-50', '50% no ato e 50% na entrega', 50], ['70-30', '70% no ato e 30% na entrega', 70]]`
  - `textoCondicao(chave) -> string`: devolve `''` se a chave for desconhecida.
  - `valorNoAto(valor: number, chave) -> number`: arredondado a 2 casas.
  - `montarOrcamento(itens, precos, abertura: {preco, modo_iva} | null, temQuadro: boolean | null) -> { erro } | { itens, valor }`: tira a abertura antiga, aplica `aplicarPrecos` aos produtos e junta a abertura no fim.
  - `pagamentoOficializacao(valor: number, valorPago: number) -> { erro } | { tipo_pagamento, valor_pago }`
  - `podeCancelar`: sem alteração de código. O estado novo dá `false` porque não está na lista.

- [ ] **Passo 1: Testes que falham**
  - **`valorNoAto`:**
    - `(149, '50-50')` dá `74.5`
    - `(100, '70-30')` dá `70`
    - `(99.99, 'total')` dá `99.99`
  - **`textoCondicao`:**
    - `'70-30'` dá `'70% no ato e 30% na entrega'`
    - `'x'` dá `''`
  - **`montarOrcamento`**, com um produto de `quantidade` 2:
    - `temQuadro=false` e abertura `{preco:50, modo_iva:'acrescentar'}`: 2 itens, o último com `tipo === 'abertura_quadro'`, e `valor === 24.6 + 61.5`;
    - reenviar sobre esses itens (que já incluem a abertura) dá outra vez 2 itens;
    - `temQuadro=false` sem abertura dá `{ erro: 'Indique o valor da abertura do quadro.' }`;
    - `temQuadro=true` com abertura: a abertura é ignorada e fica 1 item;
    - `temQuadro=null` sem abertura é válido, com 1 item.
  - **`pagamentoOficializacao`:**
    - `(100, 100)` dá `{ tipo_pagamento:'Completo', valor_pago:100 }`
    - `(100, 50)` dá `{ tipo_pagamento:'Parcial', valor_pago:50 }`
    - `(100, 0)` e `(100, 120)` dão `{ erro: 'Indique o valor recebido (até ao total do orçamento).' }`
  - **`podeCancelar`:** `{ status: 'A aguardar pagamento' }` com provisória dá `false`.

- [ ] **Passo 2:** Correr `npm test`. Esperado: FAIL nos testes novos.

- [ ] **Passo 3: Implementar em `regras-portal.js`.**
  - Os nomes internos usam o prefixo `REGRA_` ou `regra`, para não chocarem com os scripts do browser.
  - Verificar com `grep -nw` que `CONDICOES_PAGAMENTO`, `textoCondicao`, `valorNoAto`, `montarOrcamento`, `pagamentoOficializacao` e `ESTADO_AGUARDA_PAGAMENTO` não existem em `script.js`, `portal.js`, `chat.js`, `excel.js` nem `etiqueta.js`.

- [ ] **Passo 4:** Criar a migração 07, no mesmo estilo das anteriores.

- [ ] **Passo 5:** Correr `npm test`. Esperado: PASS. Commit `"Regras do pagamento e da abertura do quadro"`.

### Tarefa 2: Servidor

**Ficheiros:**
- Modificar: `index.js`

**Interfaces:**
- Consome tudo o que a Tarefa 1 produz.
- Produz:
  - `PATCH /pedidos/:id/orcamento`, com o corpo `{ precos, prazo_dias, condicao_pagamento, abertura }`;
  - `PATCH /pedidos/:id/oficializar`, com o corpo `{ metodo_pagamento, valor_pago }`, que devolve `{ sucesso, data_entrega }`;
  - as rotas de aprovar passam a devolver `{ sucesso: true }`.
  - `GET /portal/pedidos` passa a incluir `condicao_pagamento` e `tem_quadro` para as contas provisórias.

- [ ] **Passo 1: `POST /portal/convidado`.**
  - Exige `tem_quadro` igual a `'sim'` ou `'nao'`. Se faltar: 400 `Indique se já tem o quadro do bordado.`
  - Passa `temQuadro` a `criarPedidoPortal`, que ganha o parâmetro opcional `{ comData, temQuadro }` e grava `tem_quadro` só quando é booleano.

- [ ] **Passo 2: `pedidoComConvidado`.**
  - Passa a ler também `tem_quadro` e `condicao_pagamento`.
  - Cadeia de recurso em caso de erro 42703: primeiro sem as colunas da migração 07 (`semMigracao07 = true`), depois sem as da 06, e por fim sem o join. Hoje faz isto só para a 06; estender.
  - `/orcamento`, as aprovações e `/oficializar` respondem 503 `Falta executar a migração 07_pagamento_quadro.sql no Supabase.` quando `semMigracao07`.

- [ ] **Passo 3: `/orcamento`.**
  - Valida a condição com `CONDICOES_PAGAMENTO`. Se for inválida: 400 `Escolha a condição de pagamento.`
  - Usa `montarOrcamento(pedido.itens, precos, abertura, pedido.tem_quadro)`.
  - O update grava também `condicao_pagamento`.

- [ ] **Passo 4: `aprovarOrcamento`.**
  - `visto` passa a incluir `condicao_pagamento`, que também entra no `.eq` do update.
  - O update fica `{ status: ESTADO_AGUARDA_PAGAMENTO, data_aprovacao: hoje }`, sem `data_entrega`.

- [ ] **Passo 5: `/oficializar`.**
  - O método tem de ser um de `['Numerário', 'MBWay', 'Multibanco', 'Transferência']`. Se não for: 400 `Escolha o método de pagamento.`
  - Aplica `pagamentoOficializacao(pedido.valor, Number(valor_pago))`.
  - Faz o update `{ status: 'Pendente', tipo_pagamento, valor_pago, metodo_pagamento, data_oficializacao: hoje, data_entrega: dataEntregaAprovada(hoje, prazo_dias) }` com `.eq('status', ESTADO_AGUARDA_PAGAMENTO)`.
  - Se não alterou nenhuma linha: 409 `Este pedido já não está à espera de pagamento. Recarregue a página.`

- [ ] **Passo 6: Bloqueios.** `aguardaAprovacao` (usado no PUT e no PATCH status) também bloqueia `ESTADO_AGUARDA_PAGAMENTO`, com a mensagem `Este pedido está à espera de aprovação ou pagamento.`

- [ ] **Passo 7: `GET /portal/pedidos`.**
  - Para contas provisórias, junta `condicao_pagamento` e `tem_quadro` à lista de colunas da migração 06/07.
  - O recurso de erro 42703 continua a funcionar.

- [ ] **Passo 8: Verificar.**
  - `node --check index.js` e `npm test` passam, e o servidor arranca.
  - A rota de convidado valida por esta ordem: o pedido, depois os dados do convidado, depois o quadro. Testar com `curl` a `POST /portal/convidado` e um pedido válido:
    - com um NIF inválido e sem `tem_quadro`, responde `Indique um NIF válido (9 dígitos).`;
    - com o NIF válido e sem `tem_quadro`, responde `Indique se já tem o quadro do bordado.`, sem escrever na base de dados.

- [ ] **Passo 9: Commit** `"Servidor: condição de pagamento, abertura do quadro e oficializar"`

### Tarefa 3: Portal

**Ficheiros:**
- Modificar: `portal.html`, `portal.js`, `style.css`

- [ ] **Passo 1: Caixa de explicação.**
  - Em `portal.html`, a caixa `#explicacao-quadro` vai por cima de `#pagina-pedidos`. Tem o título "Abertura do quadro" e 2 ou 3 frases: cada projeto começa pela programação da imagem para bordado (densidade, direção dos pontos, harmonização de cores e simplificação dos elementos); quem ainda não tem o quadro deste bordado paga a abertura, orçamentada pela Bordaveiro conforme a imagem.
  - Estilo: fundo escuro `#2b2118`, texto creme e destaques dourados (`#c9a45c`), a lembrar a imagem da Bordaveiro.
  - Em `style.css`, a caixa só aparece com `body.modo-convidado` ou `body.conta-provisoria`.

- [ ] **Passo 2: Pergunta do quadro.**
  - No fim do cartão Novo Pedido, antes do botão de enviar, o bloco `#pergunta-quadro`, visível só no modo convidado: a pergunta `Já tem o quadro deste bordado? *` com os radios `name="tem-quadro"` de valores `sim` e `nao`.
  - Com "nao" aparece o aviso fixo.
  - `enviarPedido` no modo convidado exige a escolha (`Indique se já tem o quadro do bordado.`) e envia `tem_quadro`.

- [ ] **Passo 3: `caixaOrcamento`.**
  - Por baixo do total, `Pagamento: <textoCondicao>`. Quando a condição não é `total`, junta `· No ato: € X`.
  - Para `A aguardar pagamento`, a nova função `caixaAguardaPagamento(p)` mostra o total, a condição, o valor no ato e a mensagem fixa.
  - `avisoCancelar` usa-a para esse estado.
  - `estadoCliente` mostra `A aguardar pagamento`, com a cor `#C98A1B`.
  - A aba "em espera" inclui o estado novo.
  - `aprovarOrcamento` envia também `condicao_pagamento`, e o alerta passa a ser `Orçamento aprovado. O pedido é oficializado quando a Bordaveiro receber o pagamento.`

- [ ] **Passo 4:** Correr `node --check portal.js`. No browser, sem gravar dados, verificar:
  - a caixa de explicação aparece no modo convidado;
  - sem escolher Sim ou Não, aparece o erro do quadro;
  - com "Não", aparece o aviso;
  - um cartão falso em `A aguardar pagamento` mostra o valor no ato.

- [ ] **Passo 5: Commit** `"Portal: abertura do quadro e aguardar pagamento"`

### Tarefa 4: Painel

**Ficheiros:**
- Modificar: `script.js`, `sw.js`, `README.md`

- [ ] **Passo 1: Estado.**
  - Em todas as listas onde está `ESTADO_ORCAMENTO_ENVIADO` (aba, total, exclusões, `pedidosDoPeriodo`), juntar `ESTADO_AGUARDA_PAGAMENTO`.
  - `aguardaAprovacao(p)` cobre os dois estados, para esconder Editar e Faturado.
  - Etiqueta `A AGUARDAR PAGAMENTO`.
  - Os botões do cartão no estado novo: `Registar pagamento e oficializar`, que abre `abrirOficializar(id)`, e `Avisar por WhatsApp`.

- [ ] **Passo 2: Janela "Enviar orçamento".**
  - Quando `p.tem_quadro === false`, aparece a linha "Abertura do quadro *" (preço e IVA). O valor vem do item `abertura_quadro` que já exista. Entra nos totais.
  - O select `#orc-condicao` tem as opções de `CONDICOES_PAGAMENTO`, com o valor guardado ou `total`.
  - `gravarOrcamento` envia `abertura` e `condicao_pagamento` e **deixa de chamar `gerarPDF`**. A mensagem passa a ser `Orçamento gravado. Avise o cliente:`.
  - A lista de produtos da janela não mostra o item `abertura_quadro` como produto. O `montarOrcamento` do servidor tira-o.

- [ ] **Passo 3: `abrirOficializar(id)`.**
  - Janela com o total, a condição, o select do método (as 4 opções do painel) e o "Valor recebido (€)", preenchido com `valorNoAto(p.valor, p.condicao_pagamento || 'total')`.
  - O botão `Oficializar pedido` chama `PATCH /pedidos/:id/oficializar` e mostra `Pedido oficializado. Entrega prevista para DD/MM/AAAA.`

- [ ] **Passo 4: Avisos e WhatsApp.**
  - `avisarPedidosPortal`: quando um pedido passa de `Orçamento Enviado` para `A aguardar pagamento`, mostra `Orçamento nº X aprovado` / `<nome> aprovou o orçamento. Aguarda pagamento.`, e substitui o aviso de passagem a `Pendente`.
  - `aprovarOrcamentoConvidado` envia `condicao_pagamento` e mostra `Orçamento aprovado. Aguarda pagamento.`
  - A mensagem de WhatsApp acrescenta ` Pagamento: <textoCondicao>.` antes de " Veja".

- [ ] **Passo 5: PDF.** Em `gerarPDF`, `prazoPorAprovar` passa a ser `p.prazo_dias && !p.data_oficializacao`, e `inicioPrazo` passa a `p.data_oficializacao || p.data_aprovacao || p.data_pedido`.

- [ ] **Passo 6:**
  - `sw.js`: subir a cache para `bordaveiro-v9`.
  - `README.md`: juntar o estado `A aguardar pagamento` à tabela, a condição de pagamento e a abertura do quadro às funcionalidades, e a migração 07.

- [ ] **Passo 7:**
  - Correr `node --check script.js` e `npm test`.
  - No browser, com `pedidosGlobais` falso, verificar que a janela do orçamento com `tem_quadro:false` mostra a abertura e soma o total, e que a janela de oficializar vem preenchida com 50% para `50-50`.
  - Commit `"Painel: condição de pagamento, abertura do quadro e oficializar"`.

### Tarefa 5: Verificação com dados (só com autorização do utilizador)

Antes, correr as migrações 05, 06 e 07 no Supabase.

- [ ] Percurso completo:
  1. Um convidado com "Não" ao quadro faz um pedido.
  2. A equipa envia o orçamento com a abertura e a condição 50%. O PDF não é gerado.
  3. O convidado vê a condição e o valor no ato, e aprova: o pedido fica "A aguardar pagamento".
  4. A equipa oficializa com 50%: o pedido fica "Pendente", "Pago parcialmente", e a data de entrega é hoje mais o prazo.
  5. Uma segunda tentativa de oficializar responde 409.
