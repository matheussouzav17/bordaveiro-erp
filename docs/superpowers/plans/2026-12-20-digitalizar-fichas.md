# Digitalizar fichas de encomenda Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Botão "Digitalizar fichas" no Novo Pedido e no Registo Rápido que lê fotos de fichas impressas e preenche subtítulo, local, letra e códigos das linhas.

**Architecture:** Uma função pura `lerFicha` (em `ficha.js`, global no browser e exportada no Node, como `regras-portal.js`) transforma as linhas lidas pelo Tesseract em campos. `digitalizar.js` trata do browser: Tesseract.js da CDN, preenchimento dos formulários, destaque a amarelo e anexo da foto em PNG.

**Tech Stack:** JavaScript sem framework, Tesseract.js 6 (CDN jsDelivr, idioma `por`), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-20-digitalizar-fichas-design.md`

## Global Constraints

- O texto do botão é exatamente `Digitalizar fichas`, sem emoji.
- Leitura só no navegador (Tesseract.js), sem serviços pagos nem chaves.
- Nada se grava sozinho: o pedido só é criado pelos botões Guardar que já existem.
- Imagens aceites: JPG e PNG. PDF e letra à mão ficam fora do âmbito.
- Foto anexada em PNG, com o lado maior até 1600 px, dentro do limite `MAX_FICHEIROS` (6) já existente.
- O subtítulo só é preenchido se estiver vazio e vem da primeira ficha lida.
- Textos visíveis em português de Portugal.
- **Commits:** é o utilizador que faz os commits. Os passos "Commit" deste plano só pedem para deixar as alterações prontas e indicar os ficheiros.

## Review Focus

- Texto à volta da ficha (teclas de teclado, outro papel) acima de "Local": não pode entrar no subtítulo. → teste em Task 1.
- O OCR lê o rótulo com dois pontos ou em maiúsculas ("LOCAL: peito", "Cor: dourado 1672"): deve funcionar igual. → teste em Task 1.
- Ficha sem nenhum rótulo (foto errada, desfocada): aviso com o nome do ficheiro e as outras fichas continuam. → `lerFicha` devolve `null`, testado em Task 1; aviso verificado em Task 3.
- Palavras começadas pelos rótulos ("Localização", "Corte"): não podem ser tomadas como rótulo. → teste em Task 1.
- Pedido que já tem 6 imagens: a ficha é lida na mesma, a foto não é anexada e aparece aviso. → verificação em Task 3.

---

### Task 1: `lerFicha` — separar os campos da ficha

**Files:**
- Create: `ficha.js`
- Test: `testes/ficha.test.js`

**Interfaces:**
- Produces: `lerFicha(linhas: Array<{ texto: string, x0: number, y0: number, y1: number }>) → { subtitulo: string, local: string, letra: string, codigos: string } | null`. Devolve `null` quando nenhum dos rótulos Local, Letra ou Cor aparece. Os campos em falta vêm como `''`. No browser fica global; no Node é exportada com `module.exports = { lerFicha }` dentro de `if (typeof module !== 'undefined')`.

Regras:
- Cada texto é limpo com trim e com os espaços seguidos reduzidos a um.
- Rótulo = palavra inteira no início da linha, sem distinguir maiúsculas, com `:` opcional: `/^local\b:?\s*/i`, `/^letra\b:?\s*/i`, `/^cor(\s+da\s+linha)?\b:?\s*/i`. O valor é o resto da linha. Se houver repetidos, conta a primeira ocorrência.
- Subtítulo: sem linha Local, fica `''`. Com Local, `altura = local.y1 - local.y0`. São candidatas as linhas com `y1 <= local.y0`, `|x0 - local.x0| <= altura` e que não sejam rótulo. A partir de Local e a subir, vão-se juntando candidatas enquanto a distância vertical à linha juntada antes (`anterior.y0 - candidata.y1`) for `<= 4 * altura`. Ficam por ordem de cima para baixo, unidas por um espaço.

- [ ] **Step 1: Write the failing tests** em `testes/ficha.test.js` (`node:test` + `assert/strict`, como `testes/regras-portal.test.js`). Usa a ficha da foto real como base:

```js
const L = (texto, x0, y0) => ({ texto, x0, y0, y1: y0 + 20 });
const ficha = [
  L('Enter', 330, 320), L('Alt Gr', 20, 495),           // teclas à volta
  L('Mo Estética By', 312, 555), L('Patricia Alves', 308, 597),
  L('Local peito direito', 300, 680),
  L('Letra 5', 295, 750), L('Cor  dourado 1672', 293, 790)
];
```

Testes e asserções:
- `'lê a ficha da cliente'`: `lerFicha(ficha)` deepEqual `{ subtitulo: 'Mo Estética By Patricia Alves', local: 'peito direito', letra: '5', codigos: 'dourado 1672' }`.
- `'ignora texto desalinhado acima de Local'`: o resultado acima não contém `Enter` nem `Alt Gr`. Com `L('Enter', 305, 400)` (alinhado, mas a mais de 4 alturas de "Mo Estética By") também fica de fora.
- `'aceita dois pontos e maiúsculas'`: `[L('LOCAL: costas', 10, 100), L('Cor da linha: 1143', 10, 140)]` dá `local: 'costas'`, `codigos: '1143'`, `letra: ''`, `subtitulo: ''`.
- `'não confunde palavras começadas pelo rótulo'`: `[L('Localização Aveiro', 10, 100), L('Corte reto', 10, 140)]` dá `null`.
- `'sem rótulos devolve null'`: `lerFicha([L('qualquer coisa', 0, 0)])` e `lerFicha([])` dão `null`.
- `'sem Local não há subtítulo'`: `[L('Mo Estética', 10, 50), L('Letra 5', 10, 100)]` dá `subtitulo: ''`, `letra: '5'`.

- [ ] **Step 2: Run tests to verify they fail**
Run: `npm test`
Expected: FAIL em `testes/ficha.test.js` com "Cannot find module '../ficha'".

- [ ] **Step 3: Implement `lerFicha` in `ficha.js`**, com o cabeçalho de comentário no estilo de `regras-portal.js`. Os nomes internos ficam dentro da função, para não chocarem com globais de `script.js`.

- [ ] **Step 4: Run tests to verify they pass**
Run: `npm test`
Expected: todos PASS, incluindo os testes já existentes.

- [ ] **Step 5: Commit** — deixar `ficha.js` e `testes/ficha.test.js` prontos para o utilizador.

---

### Task 2: Letra e Local nos produtos do Novo Pedido

Os produtos do Novo Pedido (`adicionarItemPedido` em `script.js:889`) não têm Letra nem Local, ao contrário do Registo Rápido. *Decisão do construtor:* mostrar a linha Letra/Local só quando o produto as traz, como já faz `adicionarItemEdicao` (`comLetraLocal`, `script.js:1905`). Os pedidos normais continuam iguais.

**Files:**
- Modify: `script.js` (`adicionarItemPedido`, `lerItensPedido`)

**Interfaces:**
- Produces: `adicionarItemPedido({ codigos, letra, local })` cria a linha com os inputs `.item-letra` e `.item-local` (o mesmo HTML de `adicionarItemDP`) quando `item.letra || item.local`. `lerItensPedido()` inclui `letra` e `local` só quando esses inputs existem (padrão `...(letra && {...})` de `script.js:1961`).

- [ ] **Step 1: Implementar** as duas alterações.
- [ ] **Step 2: Verificar** com `npm test` (PASS) e no preview: Novo Pedido com o "+ Adicionar produto" normal não mostra Letra/Local. Na consola, `adicionarItemPedido({ letra: '5', local: 'peito' })` mostra-as preenchidas e `lerItensPedido().at(-1)` traz `letra: '5', local: 'peito'`.
- [ ] **Step 3: Commit** — deixar `script.js` pronto para o utilizador.

---

### Task 3: Botão "Digitalizar fichas" e leitura no browser

**Files:**
- Create: `digitalizar.js`
- Modify: `index.html` (botões, input escondido, scripts), `style.css` (`.campo-lido`), `sw.js` (ASSETS + versão)

**Interfaces:**
- Consumes: `lerFicha` (Task 1); `adicionarItemPedido(item)` e os campos `.item-letra/.item-local` (Task 2); `adicionarItemDP()`, `atualizarTotaisIva()`, `atualizarTotalDP()`, `MAX_FICHEIROS` de `script.js`.
- Produces (globais em `digitalizar.js`):
  - `escolherFichas(destino: 'pedido' | 'dp')`: abre o input escondido `#input-fichas` (`accept="image/png,image/jpeg"`, `multiple`) e guarda o destino.
  - `digitalizarFichas(ficheiros: File[], destino)`: para cada ficheiro, por ordem, lê com OCR, chama `lerFicha`, preenche e anexa. No fim mostra o resumo na mensagem do formulário (`#msg-dp-pedido` ou a mensagem do Novo Pedido).
  - `linhasDoTesseract(data) → Array<{ texto, x0, y0, y1 }>`: percorre `data.blocks[].paragraphs[].lines[]` (`text`, `bbox.x0/y0/y1`).
  - `fotoParaPng(ficheiro: File, ladoMax = 1600) → Promise<File>`: canvas → `image/png`, com o nome `ficha-<n>.png`.

Pormenores:
- O Tesseract.js carrega de `https://cdn.jsdelivr.net/npm/tesseract.js@6/dist/tesseract.min.js` com `<script>` em `index.html`, antes de `digitalizar.js`. Há um só worker, `Tesseract.createWorker('por')`, criado na primeira utilização e reutilizado. A leitura é `worker.recognize(ficheiro, {}, { blocks: true })`. Se `window.Tesseract` não existir, aparece um `alert` a pedir ligação à internet, como em `etiqueta.js`.
- Enquanto lê, o botão fica desativado com o texto `A ler a ficha… (n/total)`. No fim volta a `Digitalizar fichas`, mesmo que haja erro (`finally`).
- Produto a preencher: se a última linha de produto do destino tiver vazios nome, descrição e códigos, é reutilizada. Caso contrário cria-se uma nova (`adicionarItemPedido({...})` / `adicionarItemDP()` + preencher). Cada campo preenchido recebe a classe `campo-lido`, que sai no primeiro `input` desse campo. Destaque: `background: #fff3b0`.
- Subtítulo (`#novo-subtitulo` / `#dp-subtitulo`): só se estiver vazio, com o da primeira ficha que tenha subtítulo.
- Anexo: junta o PNG aos ficheiros de `#nova-imagem` / `#dp-imagem` através de `DataTransfer`. Se o total passar `MAX_FICHEIROS`, a foto não é anexada e o resumo diz `Foto de <nome> não anexada: limite de 6 imagens.`
- Ficha com `lerFicha` a `null`: entra no resumo como `Não encontrei Local, Letra ou Cor em <nome>.` e as outras continuam. Erro do OCR numa ficha: o mesmo tratamento, com `Não consegui ler <nome>.`
- Botões (`class="btn-small"`, mesmo estilo dos vizinhos): no Novo Pedido, ao lado de "Pedido DP" no cabeçalho (`index.html:96`), `onclick="escolherFichas('pedido')"`. No Registo Rápido, por cima de `#lista-itens-dp`, `onclick="escolherFichas('dp')"`.
- `sw.js`: juntar `./ficha.js` e `./digitalizar.js` a ASSETS e passar a `bordaveiro-v10`. A CDN já não fica em cache, porque só se guarda a mesma origem.

- [ ] **Step 1: Implementar** `digitalizar.js`, as alterações em `index.html`, `style.css` e `sw.js`, e `<script src="ficha.js">` antes de `digitalizar.js` e depois de `script.js`.
- [ ] **Step 2: Verificar no preview** (`.claude/launch.json`), com a foto real da ficha (a imagem que o utilizador mandou, copiada para a pasta scratchpad da sessão, fora do projeto):
  - Novo Pedido → Digitalizar fichas → foto: subtítulo `Mo Estética By Patricia Alves`, Local `peito direito`, Letra `5`, Códigos `dourado 1672`, tudo a amarelo, e `#nova-imagem` com 1 PNG. Sem erros na consola.
  - Registo Rápido DP: o mesmo, nos campos do modal.
  - Duas fotos de uma vez: duas linhas de produto.
  - Uma imagem sem ficha (por exemplo `logo.png`): aviso com o nome e nada preenchido.
  - Com 6 PNG já escolhidos em `#dp-imagem`: a ficha é lida e aparece o aviso do limite.
  - Guardar continua a criar o pedido normalmente, com letra/local no produto.
- [ ] **Step 3: Run** `npm test` — todos PASS.
- [ ] **Step 4: Commit** — deixar prontos `digitalizar.js`, `index.html`, `style.css`, `sw.js` e atualizar o README (secção Painel da equipa, uma linha sobre "Digitalizar fichas").
