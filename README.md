# Bordaveiro ERP

Sistema de gestão de pedidos, stock e clientes da **Bordaveiro**, empresa de bordados.
Tem duas partes:

- **Painel da equipa** (`/`): pedidos, orçamentos, stock, estatísticas e gestão de utilizadores.
- **Portal do Cliente** (`/portal`): os clientes fazem pedidos, acompanham o estado e enviam sugestões.

Funciona no browser e pode ser instalado no telemóvel como app (PWA).

## Funcionalidades

### Painel da equipa
- **Pedidos** com vários produtos por pedido (cor, género, tamanhos, quantidade e preço).
- **IVA por produto**: acrescentar 23%, preço já com IVA (o sistema retira o IVA) ou sem IVA.
- **Orçamentos** que passam a pedido com um clique.
- **PDF do orçamento/pedido** com logótipo, imagens do bordado, totais, dados de pagamento e prazo de entrega em dias.
- **Ficheiros** de cada pedido: imagens PNG e matrizes de bordado DST.
- **Registo rápido DP** para pedidos de parceiros (sem IVA).
- **Digitalizar fichas** (Novo Pedido e Registo Rápido): lê fotos de fichas impressas no próprio navegador (Tesseract.js, gratuito) e preenche o nome da encomenda, o local, a letra e os códigos das linhas, a amarelo para conferir. Só o recorte da ficha (em tons de cinza) fica anexado ao pedido.
- **Rascunhos**: o que se digitalizou no telemóvel pode ser guardado como rascunho (sem nome do produto nem preço) e acabado no computador, no separador "Rascunhos". "Confirmar pedido" passa-o a Pendente com a data desse dia. Os rascunhos não aparecem no portal do cliente nem nas estatísticas.
- **Aba Portal** com os pedidos feitos pelos clientes, para confirmar a data de entrega e o valor.
- **Orçamento de convidado**: preço por produto, abertura do quadro (quando o cliente ainda não tem o quadro), condição de pagamento (total no ato, 50/50 ou 70/30), prazo (7, 10, 15, 20 ou 30 dias a contar do pagamento), "Avisar por WhatsApp", "Aprovar em nome do cliente" e "Registar pagamento e oficializar".
- **Avisos com som** quando um cliente faz ou cancela um pedido no portal.
- **Stock**: fardas, linhas de bordar e roupa de bebé.
- **Estatísticas** e exportação de relatórios para Excel.
- **Sugestões e reclamações** da equipa e dos clientes, com chat interno.
- **Utilizadores** com três perfis: administrador, funcionário e cliente.
- Envio de mensagens aos clientes por **WhatsApp**.

### Portal do Cliente
- Novo pedido com produtos, imagens, PDF e matrizes de bordado (PNG, JPG, PDF, DST, EMB).
- **Pedido de orçamento sem conta**: quem ainda não é cliente faz o pedido (com NIF e sem data, que é sempre indicada pela Bordaveiro) e fica com uma conta provisória para o acompanhar, até o pedido ser faturado ou cancelado. Indica se já tem o quadro do bordado (a explicação da abertura do quadro aparece no topo do portal). Recebe o orçamento com o valor e a condição de pagamento, e aprova ou recusa no portal; o pedido só é oficializado quando a Bordaveiro recebe o pagamento, e o prazo conta a partir daí.
- Novo pedido com título, nome, cor do artigo, tamanhos (ou "Tamanho único"), local e tamanho do bordado (cm) obrigatórios.
- Acompanhamento do estado de cada pedido, com aviso e som quando o estado muda.
- Cancelamento enquanto o pedido aguarda confirmação ou quando a Bordaveiro propõe outra data.
- Recuperação da palavra-passe, autorizada pelo administrador.
- Sugestões e reclamações (o administrador pode desativar por cliente).

## Tecnologias

| Parte | Tecnologia |
|---|---|
| Servidor | Node.js, Express 5 |
| Base de dados e ficheiros | Supabase (PostgreSQL + Storage) |
| Autenticação | JWT (sessão de 12 h) e bcrypt |
| Segurança | limite de tentativas de login (express-rate-limit) |
| Uploads | Multer (até 15 MB por ficheiro) |
| Frontend | HTML, CSS e JavaScript sem framework |
| PDF e Excel | jsPDF, jsPDF-AutoTable, SheetJS |

## Estrutura

```
├── index.js       # servidor Express e API
├── auth.js        # tokens JWT e permissões por perfil
├── index.html     # painel da equipa
├── script.js      # lógica do painel
├── calculos.js    # cálculos de IVA, descontos e valores (testados com `npm test`)
├── ficha.js       # separa os campos das fichas digitalizadas (testado com `npm test`)
├── digitalizar.js # botão "Digitalizar fichas": leitura (Tesseract.js) e preenchimento do pedido
├── testes/        # testes automáticos
├── portal.html    # portal do cliente
├── portal.js      # lógica do portal
├── chat.js        # chat de sugestões (painel e portal)
├── style.css      # estilos partilhados
├── sw.js          # service worker (PWA)
├── manifest.json  # dados da app instalável
├── migracoes/     # SQL a correr uma vez no Supabase, pela ordem dos números
└── video-portal/  # vídeo tutorial do portal (Remotion)
```

## Como correr localmente

1. Instale o [Node.js](https://nodejs.org/) 18 ou superior.
2. Instale as dependências:

   ```bash
   npm install
   ```

3. Crie um ficheiro `.env` na raiz:

   ```env
   SUPABASE_URL=https://o-seu-projeto.supabase.co
   SUPABASE_KEY=chave-do-supabase
   JWT_SECRET=um-segredo-longo-e-aleatorio
   PORT=3000
   # Opcional: avaliações do Google no site (rota /api/avaliacoes-google)
   GOOGLE_PLACES_KEY=chave-da-google-cloud
   GOOGLE_PLACE_ID=id-do-lugar-no-google
   ```

   Para as avaliações do Google: na Google Cloud, ative a **Places API (New)**, crie uma chave e restrinja-a
   a essa API. O Place ID da Bordaveiro encontra-se no
   [Place ID Finder](https://developers.google.com/maps/documentation/places/web-service/place-id).
   A Google devolve no máximo 5 avaliações e o servidor guarda-as 6 horas.

4. Inicie o servidor:

   ```bash
   node index.js
   ```

5. Abra `http://localhost:3000` (painel) ou `http://localhost:3000/portal` (portal do cliente).

### Supabase

O projeto precisa de:

- **Tabelas:** `pedidos`, `clientes`, `estoque`, `utilizadores`, `feedback`, `recuperacoes_senha`.
- **Buckets de Storage:** `imagens` (PNG/JPG) e `matrizes` (DST, EMB e PDF).
- **Migrações:** os ficheiros de `migracoes/` (por ordem dos números) no SQL Editor do Supabase. A `05_conta_provisoria.sql`, a `06_orcamento_convidado.sql` e a `07_pagamento_quadro.sql` são precisas para os pedidos de orçamento sem conta.

## Estados de um pedido

| Estado | Significado |
|---|---|
| `Orçamento` | Orçamento ainda não aceite (não aparece no portal) |
| `Pedido Cliente` | Feito no portal, aguarda confirmação da Bordaveiro |
| `Pendente` | Confirmado, em produção |
| `Concluído` | Pronto para entrega |
| `Orçamento Enviado` | Orçamento de convidado com preço e prazo, à espera de aprovação no portal |
| `A aguardar pagamento` | Orçamento de convidado aprovado; passa a `Pendente` quando a Bordaveiro regista o pagamento |
| `Cancelado` | Cancelado pelo cliente no portal |

## Segurança

- O ficheiro `.env` não vai para o GitHub (está no `.gitignore`).
- O servidor só serve os ficheiros do site. O código do servidor, `package.json` e `node_modules` não ficam acessíveis.
- As rotas da API verificam o perfil de quem as chama (administrador, equipa ou cliente).
- Cada cliente só vê os seus próprios pedidos.

## Vídeo tutorial

A pasta [`video-portal`](video-portal) tem um vídeo em Remotion que ensina a usar o portal. As instruções estão no README dessa pasta.
