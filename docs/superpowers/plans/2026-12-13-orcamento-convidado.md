# Orçamento com preço para convidados: plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: usar superpowers:subagent-driven-development ou superpowers:executing-plans para implementar este plano tarefa a tarefa. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** O convidado pede, a Bordaveiro envia o orçamento com preços, prazo e PDF, e o convidado aprova ou recusa. O prazo conta a partir da aprovação. O formulário do portal fica mais completo para todos os clientes.

**Arquitetura:** As regras puras ficam em `regras-portal.js`: validação dos produtos, NIF, cancelar, data em Lisboa, prazo e preços. O ficheiro passa a ser servido ao browser, com a mesma exportação dupla de `calculos.js`, para o portal validar com as mesmas regras do servidor. O servidor ganha um estado novo, `Orçamento Enviado`, com três rotas novas (enviar o orçamento, aprovar pela equipa e aprovar pelo convidado) e bloqueia as rotas antigas nesse estado. O PDF continua a ser gerado no browser da equipa com o `gerarPDF` que já existe.

**Tecnologia:** Node.js, Express 5, Supabase, jsPDF (no browser), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-13-orcamento-convidado-design.md` (continua `2026-12-13-conta-convidado-design.md`)

## Restrições globais

- Estado novo: `Orçamento Enviado`. Etiqueta no painel: `A AGUARDAR APROVAÇÃO`. Texto no portal: `Orçamento pronto`.
- Prazos permitidos: `[7, 10, 15, 20, 30]` dias. `data_entrega` é o dia da aprovação mais `prazo_dias`, e o dia da aprovação é calculado em Europe/Lisbon.
- Mensagem de WhatsApp (exata): `Olá <nome>, o seu orçamento nº <id> da Bordaveiro está pronto: <valor> €. Veja o PDF e aprove em <endereço>/portal`. O `<valor>` tem 2 casas decimais com vírgula e o `<endereço>` é `location.origin`.
- Texto do PDF antes da aprovação: `Prazo de entrega: N dias após a aprovação do orçamento`.
- Os clientes normais nunca recebem `valor`, preços nem `arquivo_pdf` em `GET /portal/pedidos`. O convidado recebe `valor`, `prazo_dias` e `arquivo_pdf`, nunca os preços por item.
- As novas regras do formulário aplicam-se só ao **portal**. O "Novo pedido" do painel não muda.
- O tamanho do bordado (`tamanho_bordado`) tem no máximo 30 caracteres. O NIF tem 9 dígitos (os espaços são removidos).
- A opção de tamanho `Único` aparece como "Tamanho único" e é guardada como `"2 Único"`, no mesmo formato `"<qtd> <tamanho>"` dos outros tamanhos.
- Migração `migracoes/06_orcamento_convidado.sql`: `pedidos.prazo_dias integer` e `pedidos.data_aprovacao date`.

## Pontos a rever

1. **Aprovar duas vezes, ou depois de a equipa reenviar o orçamento:** o update tem a condição `status = 'Orçamento Enviado'`, e a segunda tentativa recebe 409. Teste manual na Tarefa 5.
2. **Aprovação perto da meia-noite:** o dia é o de Lisboa e não o UTC. Teste `hojeEmLisboa` na Tarefa 1.
3. **A equipa edita no painel um pedido do portal:** não pode perder `tamanho_bordado` nem o "Tamanho único". Teste manual na Tarefa 5.
4. **Cliente normal:** continua sem ver preços nem PDF. Teste manual na Tarefa 5.
5. **Pedido de convidado confirmado pelo "Confirmar pedido" antigo:** o servidor responde 409. Teste manual na Tarefa 5.

---

### Tarefa 1: Regras puras e migração 06

**Ficheiros:**
- Modificar: `regras-portal.js`, `testes/regras-portal.test.js`
- Criar: `migracoes/06_orcamento_convidado.sql`

**Interfaces:**
- Produz (`module.exports` e globais no browser, com o padrão `if (typeof module !== 'undefined')` de `calculos.js`):
  - `ESTADO_ORCAMENTO_ENVIADO = 'Orçamento Enviado'` e `PRAZOS_ORCAMENTO = [7, 10, 15, 20, 30]`
  - `validarPedidoPortal(subtitulo: string, itens: Array) -> string | null`: devolve a mensagem de erro, ou null se estiver tudo certo.
  - `validarConvidado(body)`: igual à de hoje, mas agora exige `nif`. Devolve `dados.nif` com 9 dígitos.
  - `podeCancelar(p, provisoria)`: para a conta provisória, `true` em `Pedido Cliente` e `Orçamento Enviado`, e `false` em `Pendente`. Para clientes normais não muda.
  - `hojeEmLisboa(agora: Date) -> 'YYYY-MM-DD'`
  - `dataEntregaAprovada(hoje: 'YYYY-MM-DD', prazoDias: number) -> 'YYYY-MM-DD'`
  - `aplicarPrecos(itens: Array, precos: Array<{ preco: number, modo_iva: 'acrescentar'|'incluido'|'sem' }>) -> { erro } | { itens, valor }`: usa `calcularItemIva` e `totaisItens` de `calculos.js`. `valor` é o total com IVA.
- O `require('./calculos')` dentro de `regras-portal.js` só corre no Node. No browser, `calculos.js` carrega primeiro e as funções são globais.

- [ ] **Passo 1: Testes que falham** (em `testes/regras-portal.test.js`)
  - **`validarPedidoPortal`**, com um item completo `{ nome:'Polo', cor:'Preto', tamanhos:'2 M', local:'Peito', tamanho_bordado:'8 × 5' }`:
    - com o título `'Fardas'` devolve `null`;
    - com o título `''` devolve `'Indique o título do pedido.'`;
    - com `[]` devolve `'Indique pelo menos um produto.'`;
    - se o 2.º item não tiver `cor`, devolve `'Produto 2: indique a cor do artigo.'`;
    - sem `tamanhos` devolve `'Produto 1: indique os tamanhos.'`;
    - sem `local` devolve `'Produto 1: indique o local do bordado.'`;
    - sem `tamanho_bordado` devolve `'Produto 1: indique o tamanho do bordado (cm).'`;
    - sem `nome` devolve `'Produto 1: indique o nome.'`;
    - com `tamanhos: '3 Único'` é válido.
  - **`validarConvidado`:**
    - `nif: '123 456 789'` dá `dados.nif === '123456789'`;
    - `nif: '12345'` e `nif` em falta dão `{ erro: 'Indique um NIF válido (9 dígitos).' }`;
    - acrescentar `nif: '123456789'` ao `base` dos testes que já existem.
  - **`podeCancelar` (substituir o caso antigo):**
    - provisória com `Orçamento Enviado` dá `true`;
    - provisória com `Pendente` (mesma data) dá `false`;
    - normal com `Orçamento Enviado` dá `false`;
    - os casos normais que já existem continuam iguais.
  - **`hojeEmLisboa`:**
    - `new Date('2026-07-01T23:30:00Z')` dá `'2026-07-02'` (verão, UTC+1);
    - `new Date('2026-12-13T23:30:00Z')` dá `'2026-12-13'` (inverno, UTC+0).
  - **`dataEntregaAprovada`:**
    - `('2026-12-13', 7)` dá `'2026-12-20'`;
    - `('2026-12-28', 10)` dá `'2027-01-07'`.
  - **`aplicarPrecos`:**
    - 2 itens com `quantidade` 2 e 1, e preços `[{ preco:10, modo_iva:'acrescentar' }, { preco:12.3, modo_iva:'incluido' }]`: `valor === 36.9` (24,60 + 12,30), e cada item fica com `preco`, `iva`, `com_iva` e `modo_iva`;
    - lista de preços de tamanho diferente dá `{ erro: 'Indique o preço de todos os produtos.' }`;
    - um `preco` igual a 0 dá o mesmo erro;
    - `modo_iva` inválido dá o mesmo erro.

- [ ] **Passo 2:** Correr `npm test`. Esperado: FAIL nos testes novos.

- [ ] **Passo 3: Implementar em `regras-portal.js`.**
  - `hojeEmLisboa` usa `new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(agora)`.
  - `dataEntregaAprovada` soma os dias em UTC a partir de `hoje + 'T00:00:00Z'`.

- [ ] **Passo 4:** Criar `06_orcamento_convidado.sql`, no mesmo estilo da 05.

- [ ] **Passo 5:** Correr `npm test`. Esperado: tudo PASS.

- [ ] **Passo 6: Commit** `"Regras do orçamento de convidado"`

### Tarefa 2: Servidor

**Ficheiros:**
- Modificar: `index.js`

**Interfaces:**
- Consome tudo o que a Tarefa 1 produz.
- Produz:
  - `PATCH /pedidos/:id/orcamento`, com o corpo `{ precos: [{ preco, modo_iva }], prazo_dias }`. Devolve `{ sucesso: true, valor }`.
  - `PATCH /pedidos/:id/aprovar-orcamento`. Devolve `{ sucesso: true, data_entrega }`.
  - `POST /portal/pedidos/:id/aprovar`. Devolve `{ sucesso: true, data_entrega }`.
  - `GET /portal/pedidos`, que para contas provisórias inclui `valor`, `prazo_dias`, `data_aprovacao` e `arquivo_pdf`.

- [ ] **Passo 1: Ficheiros públicos e importações.**
  - Juntar `/regras-portal.js` a `FICHEIROS_PUBLICOS`.
  - Importar `validarPedidoPortal`, `aplicarPrecos`, `hojeEmLisboa`, `dataEntregaAprovada`, `PRAZOS_ORCAMENTO` e `ESTADO_ORCAMENTO_ENVIADO`.

- [ ] **Passo 2: `itensDoCliente`.**
  - Guarda `tamanho_bordado: texto(i?.tamanho_bordado, 30)`.
  - `POST /portal/pedidos` e `POST /portal/convidado` chamam `validarPedidoPortal(req.body.subtitulo, itens)` e respondem 400 com a mensagem.
  - A rota de convidado grava `nif` em `clientes`.
  - O `map` de `GET /portal/pedidos` que remove os preços também mantém `tamanho_bordado`.

- [ ] **Passo 3: `GET /portal/pedidos`.**
  - Para contas provisórias (`contaCliente`), acrescentar ao `select` `valor, prazo_dias, data_aprovacao, arquivo_pdf`. O `assinarFicheiros` já assina o `arquivo_pdf`.
  - Sem a migração 06 (erro 42703), tenta sem `prazo_dias` e `data_aprovacao`.

- [ ] **Passo 4: Escrever `aprovarOrcamento(id, clienteId | null) -> Promise<{ estado: number, corpo: object }>`.**
  - Lê o pedido (`status`, `prazo_dias`, `cliente_id`). Com `clienteId`, só aceita o pedido desse cliente; se não for, devolve 404 `Pedido não encontrado.`
  - Calcula `hoje = hojeEmLisboa(new Date())`.
  - Faz o update `{ status: 'Pendente', data_aprovacao: hoje, data_entrega: dataEntregaAprovada(hoje, prazo_dias) }` com `.eq('status', ESTADO_ORCAMENTO_ENVIADO)`.
  - Se não alterou nenhuma linha, devolve 409 `Este orçamento já não está à espera de aprovação. Recarregue a página.`
  - Usada por `POST /portal/pedidos/:id/aprovar` (`apenasCliente`, com `req.utilizador.cliente_id`) e por `PATCH /pedidos/:id/aprovar-orcamento` (equipa, com `null`).

- [ ] **Passo 5: `PATCH /pedidos/:id/orcamento`.**
  - Só aceita pedidos em `Pedido Cliente` ou `Orçamento Enviado` cujo cliente tenha uma conta `provisoria`. O `select` usa `clientes(utilizadores(provisoria))`. Se não for o caso, responde 409 `Só os pedidos de convidados levam orçamento.`
  - Valida `PRAZOS_ORCAMENTO.includes(prazo_dias)`. Se falhar: 400 `Escolha o prazo de entrega.`
  - Aplica `aplicarPrecos(pedido.itens, precos)` e faz o update `{ itens, valor, prazo_dias, status: ESTADO_ORCAMENTO_ENVIADO }`, com a condição do estado lido.

- [ ] **Passo 6: Bloqueios.**
  - `PATCH /pedidos/:id/status` e `PUT /pedidos/:id` leem o estado atual. Se for `Orçamento Enviado`, respondem 409 `Este orçamento aguarda aprovação do cliente. Use "Enviar orçamento" para o alterar.`
  - `PATCH /pedidos/:id/confirmar` responde 409 `Pedido de convidado: use "Enviar orçamento".` quando o cliente tem uma conta provisória.

- [ ] **Passo 7: Verificar.**
  - `node --check index.js` e `npm test` passam.
  - O servidor arranca.
  - `curl` a `POST /portal/convidado` sem título responde 400 `Indique o título do pedido.`, sem escrever na base de dados.

- [ ] **Passo 8: Commit** `"Servidor: orçamento, aprovação e bloqueios"`

### Tarefa 3: Portal

**Ficheiros:**
- Modificar: `portal.html`, `portal.js`

**Interfaces:**
- Consome: `validarPedidoPortal` (global, de `regras-portal.js`), `POST /portal/pedidos/:id/aprovar` e os campos novos de `GET /portal/pedidos` (Tarefa 2).

- [ ] **Passo 1: `portal.html`.**
  - Carregar `calculos.js` e `regras-portal.js` antes de `portal.js`.
  - O label do título passa a "Título" com `*`.
  - No bloco `#dados-convidado`, juntar o campo `conv-nif` ("NIF") a seguir ao telefone.

- [ ] **Passo 2: `portal.js`, formulário de novo pedido.**
  - `TAMANHOS` ganha `'Único'`, que aparece como "Tamanho único".
  - `adicionarItem` ganha o campo `item-tamanho-bordado` ("Tamanho do bordado (cm)", `maxlength` 30, exemplo `"8 × 5"`). Os labels de nome, cor do artigo, tamanhos, local e tamanho do bordado levam `*`.
  - `lerItens` lê `tamanho_bordado` e deixa de filtrar os itens sem nome. Quem trata disso é a validação.
  - `enviarPedido` chama `validarPedidoPortal(titulo, itens)` antes de enviar e mostra o erro em `#msg-pedido`.
  - No modo convidado, envia também `nif`.

- [ ] **Passo 3: `portal.js`, pedido em `Orçamento Enviado`.**
  - `estadoCliente` mostra `Orçamento pronto`, com a cor `#2980b9`.
  - O cartão mostra:
    - `Total: € X (IVA incluído)`;
    - `Entrega em N dias após aprovar`;
    - o link `Descarregar PDF` (`arquivo_pdf`, num separador novo), se existir;
    - os botões `Aprovar orçamento` e `Recusar`.
  - "Aprovar orçamento" pede `confirm('Aprovar o orçamento nº X? O prazo de entrega começa a contar hoje.')` e chama a rota de aprovar.
  - "Recusar" usa o `cancelarPedido` que já existe.
  - `podeCancelar` local fica igual à regra nova (a provisória já não cancela em `Pendente`). `avisoCancelar` deixa de ter o texto de provisória em `Pendente`.
  - Os detalhes do pedido mostram `Bordado: <tamanho_bordado> cm`, com `letraLocal` alargada.

- [ ] **Passo 4: Commit** `"Portal: formulário completo e aprovação do orçamento"`

### Tarefa 4: Painel, PDF e documentação

**Ficheiros:**
- Modificar: `script.js`, `index.html` (se as constantes de estado o exigirem), `sw.js`, `README.md`

**Interfaces:**
- Consome: `PATCH /pedidos/:id/orcamento`, `PATCH /pedidos/:id/aprovar-orcamento` e `gerarPDF(id)` (já existe; gera o PDF e guarda-o com `guardarPDFNaNuvem`).

- [ ] **Passo 1: Itens.**
  - `TAMANHOS` ganha `'Único'` (aparece como "Tamanho único").
  - O editor de itens do painel (as funções que leem `.item-*` nas linhas ~900 e ~1660) ganha o campo opcional `item-tamanho-bordado` e guarda-o. Assim, editar um pedido do portal não o perde.
  - `letraLocal` mostra também `Bordado: X cm`, o que o faz aparecer nos detalhes, na confirmação e no PDF.

- [ ] **Passo 2: Estados.**
  - Criar `const ESTADO_ORCAMENTO_ENVIADO = 'Orçamento Enviado'`.
  - Em todas as listas onde `ESTADO_PORTAL` aparece (Aba Portal, total da Aba Portal, pedidos em produção, `pedidosDoPeriodo` e a exclusão por volta da linha 1843), tratar este estado como `ESTADO_PORTAL`.
  - No cartão aparece a etiqueta `A AGUARDAR APROVAÇÃO`.

- [ ] **Passo 3: Botões do cartão nos pedidos de convidado** (`deConvidado(p)`).
  - Em `Pedido Cliente`: `Enviar orçamento`, em vez de `Confirmar pedido`.
  - Em `Orçamento Enviado`:
    - `Enviar orçamento` (para alterar);
    - `Avisar por WhatsApp`, com a mensagem exata das restrições e `ligacaoWhatsApp(p.clientes.telefone, texto)`;
    - `Aprovar em nome do cliente`, com `confirm`, que chama `PATCH /pedidos/:id/aprovar-orcamento`.

- [ ] **Passo 4: `abrirEnviarOrcamento(id)`, modal semelhante a `abrirConfirmarPortal`.**
  - Para cada produto: o resumo, o "Preço unitário (€)" e o select de IVA (`acrescentar` por omissão, `incluido`, `sem`), preenchidos com os valores guardados se o orçamento for reenviado.
  - Totais em tempo real com `calcularItemIva` e `totaisItens`.
  - Select de prazo com `PRAZOS_ORCAMENTO`, com o valor guardado ou 15 por omissão.
  - O botão `Gravar e gerar PDF`:
    1. chama a rota;
    2. volta a carregar os pedidos;
    3. chama `gerarPDF(id)`;
    4. mostra no modal o botão `Avisar por WhatsApp`.

- [ ] **Passo 5: Aviso com som.**
  - Em `avisarPedidosPortal`, quando um pedido passa de `Orçamento Enviado` (em `estadosVistos`) para `Pendente`, mostrar `Orçamento nº X aprovado` / `<nome> aprovou o orçamento.` a verde (`#27ae60`).
  - Quando passa para `Cancelado`, já está coberto pelo aviso de cancelamento.

- [ ] **Passo 6: PDF (`gerarPDF`).**
  - Se o pedido tiver `prazo_dias` e não tiver `data_aprovacao`, no lugar da data de entrega aparece `Prazo de entrega: N dias após a aprovação do orçamento`.
  - Se tiver `data_aprovacao`, `diasPrazo` conta a partir de `data_aprovacao` e não de `data_pedido`.

- [ ] **Passo 7:**
  - `sw.js`: subir a cache para `bordaveiro-v8`.
  - `README.md`: na tabela de estados, juntar `Orçamento Enviado` (orçamento de convidado à espera de aprovação). Nas funcionalidades do portal e do painel, descrever o orçamento do convidado e o "Avisar por WhatsApp". Referir a migração 06.

- [ ] **Passo 8:** Correr `node --check script.js` e `npm test` (PASS). Commit `"Painel: enviar orçamento, aprovar e PDF com prazo"`.

### Tarefa 5: Verificação no browser

Antes de escrever no Supabase, confirmar com o utilizador. Primeiro têm de correr as migrações 05 e 06.

- [ ] **Sem escrever dados:**
  - o formulário do portal recusa um pedido sem título;
  - recusa um produto sem cor e mostra `Produto 1: indique a cor do artigo.`;
  - "Tamanho único" soma a quantidade;
  - o formulário de convidado tem o campo NIF.
- [ ] **Com autorização, o percurso completo:**
  1. O convidado pede.
  2. A equipa envia o orçamento com o prazo de 7 dias. É gerado um PDF e o botão de WhatsApp abre o `wa.me` com a mensagem certa.
  3. No portal aparece "Orçamento pronto", e o PDF descarrega.
  4. O convidado aprova: `data_entrega` é hoje mais 7 dias, e o painel avisa.
  5. Uma segunda aprovação responde 409.
- [ ] **Ainda com autorização:**
  - "Aprovar em nome do cliente" num segundo orçamento;
  - "Confirmar pedido" antigo num pedido de convidado responde 409;
  - um cliente normal não vê o valor;
  - editar no painel um pedido do portal mantém o tamanho do bordado e o "Tamanho único".
