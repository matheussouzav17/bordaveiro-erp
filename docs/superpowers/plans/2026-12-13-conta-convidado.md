# Conta de convidado no portal: plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: usar superpowers:subagent-driven-development ou superpowers:executing-plans para implementar este plano tarefa a tarefa. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** Quem ainda não é cliente pode pedir um orçamento no portal sem conta. Ao enviar, fica com uma conta provisória que só serve para acompanhar esse pedido e que deixa de entrar quando o pedido é faturado ou cancelado.

**Arquitetura:** Uma rota pública `POST /portal/convidado` cria a ficha de cliente, a conta (`utilizadores.provisoria = true`) e o pedido, e devolve um token. As regras (validação, conta ativa, cancelar) ficam num módulo puro `regras-portal.js`, testado com `node --test`. O servidor aplica-as no login, na verificação periódica de contas e nas rotas do portal. O portal e o painel só mostram ou escondem elementos.

**Tecnologia:** Node.js, Express 5, Supabase, bcryptjs, express-rate-limit, multer. Frontend em JS sem framework.

**Spec:** `docs/superpowers/specs/2026-12-13-conta-convidado-design.md`

## Restrições globais

- O convidado nunca indica data: o servidor ignora `data_pretendida` na rota de convidado (grava `null`).
- Palavra-passe com no mínimo 8 caracteres.
- Email repetido (sem distinguir maiúsculas, usando `comEmail`): erro 400 `Já existe uma conta com este email. Inicie sessão.`
- Login de conta provisória terminada: erro 403 `Esta encomenda foi concluída. Para novos pedidos contacte a Bordaveiro.`
- Aviso no portal: `Conta provisória: termina quando a encomenda for faturada.`
- Etiqueta no painel: `Convidado`.
- Os preços continuam escondidos no portal. Não se envia email.
- Migração: `migracoes/05_conta_provisoria.sql` adiciona `utilizadores.provisoria boolean not null default false`.
- Textos em português de Portugal, no estilo dos já existentes.

## Pontos a rever

1. **Email repetido com outras maiúsculas** (`Ana@x.pt` quando existe `ana@x.pt`): é recusado. Teste na Tarefa 2, passo de verificação manual.
2. **Falha ao gravar o pedido depois de a conta estar criada:** não pode ficar uma conta sem pedido. Apaga-se o utilizador e a ficha de cliente. Coberto pela ordem e limpeza da Tarefa 2.
3. **Sessão aberta quando o pedido é faturado:** a conta é cortada no máximo um minuto depois (`contaAtiva`). Teste puro `contaProvisoriaAtiva` na Tarefa 1 e verificação manual na Tarefa 5.
4. **Pedido feito à mão com `data_pretendida`:** a data é ignorada. Teste `validarConvidado` na Tarefa 1 (não devolve data) e gravação `null` na Tarefa 2.
5. **Convidado a chamar `POST /portal/pedidos` diretamente:** erro 403. Verificação manual na Tarefa 5.

---

### Tarefa 1: Regras puras e migração

**Ficheiros:**
- Criar: `regras-portal.js`
- Criar: `testes/regras-portal.test.js`
- Criar: `migracoes/05_conta_provisoria.sql`
- Modificar: `index.js` (a função `podeCancelar` local passa a vir do módulo)

**Interfaces:**
- Produz (CommonJS, `module.exports`):
  - `validarConvidado(body) -> { erro: string } | { dados: { nome, email, telefone, senha } }`
  - `contaProvisoriaAtiva(pedidos: Array<{ status, faturado }>) -> boolean`
  - `podeCancelar(pedido: { status, data_pretendida, data_entrega }, provisoria: boolean) -> boolean`

- [ ] **Passo 1: Escrever os testes que falham** em `testes/regras-portal.test.js` (estilo de `testes/calculos.test.js`):
  - `validarConvidado` com nome, email `ana@exemplo.pt`, telefone e senha `12345678` devolve `{ dados: { nome, email: 'ana@exemplo.pt', telefone, senha: '12345678' } }`, com os espaços das pontas cortados.
  - Os erros devolvem a mensagem certa:
    - sem nome: `Indique o seu nome.`
    - email `ana@` ou vazio: `Indique um email válido.`
    - sem telefone: `Indique o seu telefone.`
    - senha com 7 caracteres: `A palavra-passe tem de ter pelo menos 8 caracteres.`
  - Um `body` com `data_pretendida: '2027-01-01'` devolve `dados` sem a chave `data_pretendida`.
  - `contaProvisoriaAtiva`:
    - `[{ status: 'Pedido Cliente', faturado: false }]` dá `true`
    - `[{ status: 'Pendente', faturado: true }]` dá `false`
    - `[{ status: 'Cancelado', faturado: false }]` dá `false`
    - `[]` dá `false`
    - `[{ status: 'Concluído', faturado: false }]` dá `true`
  - `podeCancelar`:
    - `Pedido Cliente` dá `true` com `provisoria` `false` e `true`
    - `Pendente` com a mesma data dá `false` se `provisoria = false` e `true` se `provisoria = true`
    - `Pendente` com `data_entrega` diferente de `data_pretendida` dá `true` (regra atual)
    - `Concluído` com `provisoria = true` dá `false`

- [ ] **Passo 2: Correr os testes e confirmar que falham**
  Correr: `npm test`. Esperado: FAIL com `Cannot find module '../regras-portal'`.

- [ ] **Passo 3: Implementar `regras-portal.js`**
  Email válido com `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`. Cortes: nome 200, email 200, telefone 50 caracteres. `podeCancelar` mantém a regra atual de `index.js` e acrescenta `provisoria && status === 'Pendente'`.

- [ ] **Passo 4: Em `index.js`, apagar a `podeCancelar` local e importar a do módulo.**
  Na rota `/portal/pedidos/:id/cancelar`, passar por agora `podeCancelar(pedido, false)`. A Tarefa 2 liga o valor real.

- [ ] **Passo 5: Criar a migração** com o comentário `-- Executar uma vez no SQL Editor do Supabase` e o `alter table utilizadores add column if not exists provisoria boolean not null default false;`

- [ ] **Passo 6: Correr os testes e confirmar que passam.** Correr: `npm test`. Esperado: todos PASS, incluindo os de `calculos`.

- [ ] **Passo 7: Commit**
  `git add regras-portal.js testes/regras-portal.test.js migracoes/05_conta_provisoria.sql index.js`
  `git commit -m "Regras da conta provisória do portal"`

### Tarefa 2: Servidor

**Ficheiros:**
- Modificar: `index.js`

**Interfaces:**
- Consome: `validarConvidado`, `contaProvisoriaAtiva` e `podeCancelar` da Tarefa 1.
- Produz:
  - `POST /portal/convidado` (multipart: `itens`, `subtitulo`, `ficheiro[]`, `nome`, `email`, `telefone`, `senha`) devolve `{ token, nome, id }`.
  - `GET /portal/conta` devolve `{ feedback_ativo, provisoria }`.
  - `GET /utilizadores` inclui `provisoria`.
  - `GET /pedidos` inclui `clientes.utilizadores[].provisoria`.

- [ ] **Passo 1: Extrair `criarPedidoPortal(clienteId, body, ficheiros, { comData }) -> Promise<number>` do corpo de `POST /portal/pedidos`.**
  Faz o upload e o insert e devolve o `id`. Com `comData: false`, grava `data_pretendida: null`. `POST /portal/pedidos` passa a chamá-la com `comData: true`.

- [ ] **Passo 2: Escrever `pedidosDoCliente(clienteId) -> Promise<{ data, error }>`.**
  Faz `select('status, faturado')` em `pedidos` com `cliente_id` igual e `status` diferente de `Orçamento`.

- [ ] **Passo 3: Adicionar `POST /portal/convidado`.**
  - Definir a rota antes de `app.use(autenticar, contaAtiva)`. Usa um novo `limiteConvidado` (rateLimit de 15 minutos com `limit: 5`, mensagem igual à de `limiteLogin`) e `uploadPortal`, com o mesmo tratamento de erros de upload.
  - Fluxo:
    1. Ler os `itens` com `itensDoCliente`. Se não houver: `Indique pelo menos um produto.`
    2. Validar com `validarConvidado`.
    3. Verificar o email com `comEmail` (mensagem da secção de restrições).
    4. Inserir em `clientes` (nome, email, telefone).
    5. Inserir em `utilizadores` com `perfil: 'cliente'`, `provisoria: true`, `feedback_ativo: false` e a senha com `bcrypt.hash(..., 10)`.
    6. Criar o pedido com `criarPedidoPortal(..., { comData: false })`.
    7. Devolver `{ token: criarToken(conta), nome, id }`.
  - Se o passo 5 ou o 6 falhar, apagar o utilizador e o cliente já criados e responder 500 `Não foi possível enviar o pedido. Tente novamente.`

- [ ] **Passo 4: Login.**
  Em `/auth/login`, depois de validar a senha: se `data.provisoria`, chamar `pedidosDoCliente`. Se `!contaProvisoriaAtiva(...)`, responder 403 com a mensagem da secção de restrições. Se a consulta falhar, responder 500 `Erro ao consultar a base de dados.`

- [ ] **Passo 5: `contaAtiva`.**
  Ler `id, provisoria, cliente_id`. Se a conta for provisória e `!contaProvisoriaAtiva(pedidos)`, responder 401 `Sessão terminada. Inicie sessão novamente.` Se a base de dados falhar, mantém-se o comportamento atual: não corta.

- [ ] **Passo 6: Rotas do portal.**
  - `contaCliente` passa a devolver também `provisoria: data?.provisoria === true`.
  - `POST /portal/pedidos` responde 403 `A sua conta provisória serve só para acompanhar o pedido já feito.` quando `provisoria`.
  - O cancelamento usa `podeCancelar(pedido, provisoria)`.
  - `GET /utilizadores` acrescenta `provisoria` ao `select`.
  - `GET /pedidos` usa `clientes(nome, telefone, nif, utilizadores(provisoria))`.

- [ ] **Passo 7: Verificar.**
  Correr `npm test` (PASS) e `node -e "require('./regras-portal')"`. O servidor arranca com `node index.js` sem erros.

- [ ] **Passo 8: Commit** `"Rota de convidado e bloqueio da conta provisória"`

### Tarefa 3: Portal do cliente

**Ficheiros:**
- Modificar: `portal.html`, `portal.js`, `style.css`

**Interfaces:**
- Consome: `POST /portal/convidado` e `GET /portal/conta` (`provisoria`) da Tarefa 2.

- [ ] **Passo 1: `portal.html`**
  - Por baixo de "Esqueci-me da palavra-passe", o link `Pedir orçamento sem conta` com `onclick="abrirModoConvidado()"`.
  - No cartão Novo Pedido: dar `id="card-novo-pedido"` ao cartão e `id="grupo-data"` ao grupo da data.
  - No topo do cartão, o bloco `#dados-convidado` (escondido) com os campos:
    - `conv-nome`
    - `conv-email`
    - `conv-telefone`
    - `conv-senha`
    - `conv-senha-2` (repetir)
    - o botão `Voltar ao início de sessão` (`onclick="location.reload()"`)
  - Por cima da grelha, o aviso `#aviso-provisoria` (escondido) com o texto da secção de restrições.

- [ ] **Passo 2: `style.css`**
  - `body.modo-convidado`: esconde `.menu-navegacao`, `#grupo-data` e a coluna "Os Meus Pedidos", e mostra `#dados-convidado`.
  - `body.conta-provisoria`: esconde `#card-novo-pedido` e mostra `#aviso-provisoria`.

- [ ] **Passo 3: `portal.js`**
  - `abrirModoConvidado()`: põe a classe `modo-convidado`, mostra o dashboard, esconde o login e chama `limparFormulario()`.
  - `enviarPedido()`: no modo convidado, verifica se as senhas coincidem (`As palavras-passe não coincidem.`). Envia com `fetch` (sem token) para `/portal/convidado`, juntando os campos `conv-*` e sem a data. Se correr bem, guarda o token e o nome em `CHAVE_TOKEN` e `CHAVE_NOME` e faz `location.reload()`.
  - `carregarConta()`: guarda `contaProvisoria = conta.provisoria === true` e alterna a classe `conta-provisoria` no `body`.
  - `podeCancelar(p)`: acrescentar `|| (contaProvisoria && p.status === 'Pendente')`.
  - `avisoCancelar`: para a conta provisória em `Pendente`, o texto é `A Bordaveiro confirmou a data de entrega. Se não lhe convier, pode cancelar o pedido.`
  - `linhaEntrega`: num `Pedido Cliente` sem data numa conta provisória, mostra `A Bordaveiro vai indicar a data de entrega.`

- [ ] **Passo 4: Commit** `"Portal: pedido de orçamento sem conta"`

### Tarefa 4: Painel da equipa e documentação

**Ficheiros:**
- Modificar: `script.js`, `README.md`

- [ ] **Passo 1: Etiqueta `Convidado` nos cartões de pedido.**
  Aparece quando `p.clientes?.utilizadores?.some(u => u.provisoria)`, ao lado do estado e com o estilo das etiquetas existentes.

- [ ] **Passo 2: Lista de utilizadores.**
  Ao lado do perfil, a etiqueta `PROVISÓRIA` quando `u.provisoria`. Nestas contas o botão de sugestões não aparece.

- [ ] **Passo 3: `README.md`.**
  - No Portal do Cliente, a linha "Pedido de orçamento sem conta (conta provisória até o pedido ser faturado)".
  - Na secção Supabase, referir as migrações `migracoes/`.

- [ ] **Passo 4: Commit** `"Painel: etiqueta de convidado e contas provisórias"`

### Tarefa 5: Verificação no browser

Antes de criar dados de teste, confirmar com o utilizador que o Supabase do `.env` pode recebê-los. Primeiro tem de correr a migração 05.

- [ ] Correr `node index.js` e abrir `http://localhost:3000/portal`. Em "Pedir orçamento sem conta", enviar um pedido. O portal entra sozinho, mostra o pedido, o aviso de conta provisória e não mostra Novo Pedido nem Sugestões.
- [ ] Repetir o envio com o mesmo email em maiúsculas: aparece o erro de email repetido.
- [ ] No painel, o pedido tem a etiqueta `Convidado`. Confirmar com valor e data: no portal aparece o botão de cancelar com o texto de confirmação.
- [ ] Marcar o pedido como faturado. Em até 1 minuto o portal termina a sessão, e um novo login mostra a mensagem de encomenda concluída.
- [ ] Com o token do convidado, um `POST /portal/pedidos` responde 403.
- [ ] Apagar os dados de teste (pedido, utilizador e cliente) se o utilizador o pedir.
