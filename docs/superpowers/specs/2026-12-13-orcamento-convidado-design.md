# Orçamento com preço para convidados e formulário de pedido mais completo

Continua `2026-12-13-conta-convidado-design.md` (ramo `conta-convidado`, ainda não juntado ao main).
Substitui a forma de aceitar desse desenho: o convidado deixa de "aceitar cancelando ou não" e passa a
**aprovar explicitamente** um orçamento com preço.

## Porquê

Um convidado pede um orçamento, e um orçamento sem preço não lhe serve. A Bordaveiro quer que o convidado:
- veja o valor;
- descarregue o PDF do orçamento;
- aprove o orçamento.

O prazo de entrega só começa a contar a partir do dia em que o convidado aprova. A equipa também quer pedidos
mais completos: hoje chegam pedidos sem cor, sem tamanhos ou sem o local do bordado.

## Decisões do cliente (Bordaveiro)

- O fluxo com preço, PDF e aprovação é **só para convidados** (contas provisórias). Os clientes normais do portal
  continuam como hoje: não veem preços, e a Bordaveiro confirma o pedido com a data.
- As novas regras do formulário de novo pedido valem para **todos os clientes**. O **NIF** é pedido só aos
  convidados, porque os clientes normais já o têm na ficha.
- O aviso ao convidado é feito com um **botão "Avisar por WhatsApp"** no painel (link `wa.me` com a mensagem
  já escrita), como o "Notificar cliente" que já existe. Não há envio automático.
- O prazo escolhe-se entre **7, 10, 15, 20 ou 30 dias** e conta a partir do dia em que o convidado aprova.

## As 3 etapas (só convidados)

1. **O convidado pede.** Usa o formulário de convidado que já existe, com as novas regras e o NIF. O pedido
   fica `Pedido Cliente`, sem data.
2. **A Bordaveiro envia o orçamento.** Na Aba Portal, num pedido de convidado, o botão "Confirmar pedido" passa a
   **"Enviar orçamento"**. Abre uma janela onde a equipa:
   - põe o preço de cada produto, com a mesma escolha de IVA dos pedidos (acrescentar, incluído ou sem) e os
     cálculos de `calculos.js`;
   - vê o total;
   - escolhe o prazo (7, 10, 15, 20 ou 30 dias).

   Ao gravar:
   - o pedido passa ao estado novo **`Orçamento Enviado`**, com `valor`, os preços nos itens e `prazo_dias`;
   - gera-se o PDF do orçamento com o gerador que já existe, e guarda-se em `arquivo_pdf`. Onde o PDF mostra a
     data de entrega, passa a dizer "Prazo de entrega: N dias após a aprovação do orçamento".

   No cartão do pedido aparece então o botão **"Avisar por WhatsApp"**. A mensagem é: "Olá <nome>, o seu
   orçamento nº <id> da Bordaveiro está pronto: <valor> €. Veja o PDF e aprove em <endereço>/portal".
3. **O convidado aprova.** No portal, o pedido aparece como **"Orçamento pronto"**, com:
   - o valor total com IVA;
   - o botão "Descarregar PDF";
   - os botões **"Aprovar orçamento"** e **"Recusar"**.

   Ao aprovar, o pedido passa a `Pendente`, com `data_entrega` igual ao dia da aprovação mais `prazo_dias`.
   O painel dá o aviso com som, como para os pedidos novos do portal. Ao recusar, o pedido passa a `Cancelado`
   e a conta provisória termina (regra que já existe).

## Regras

- **Convidado e cancelamento:** pode cancelar em `Pedido Cliente` e recusar em `Orçamento Enviado`. Depois
  de aprovar (`Pendente`) já não pode cancelar, como um cliente normal com o pedido confirmado. Isto substitui a
  regra "provisória pode cancelar em Pendente" do desenho anterior.
- **Aprovar:** só é aceite se o pedido for do convidado e estiver em `Orçamento Enviado`. A alteração é feita com
  a condição do estado, para evitar aprovar duas vezes ou depois de a equipa mudar o pedido.
- **Reenviar o orçamento:** enquanto estiver em `Orçamento Enviado`, a equipa pode voltar a abrir "Enviar
  orçamento" e mudar os preços e o prazo. O PDF é gerado de novo.
- **Valores no portal:** `GET /portal/pedidos` continua a esconder preços aos clientes normais. Às contas
  provisórias devolve `valor`, `prazo_dias` e `arquivo_pdf` (link assinado), mas nunca os preços por item.
- **Clientes normais:** a confirmação na Aba Portal não muda.
- **Conta provisória:** continua ativa enquanto o pedido não estiver faturado nem cancelado. Um pedido em
  `Orçamento Enviado` conta como ativo.
- **Aprovar em nome do cliente (decisão da Bordaveiro):** nos pedidos em `Orçamento Enviado`, o painel tem o botão
  "Aprovar em nome do cliente" (por exemplo, quando o convidado responde "sim" pelo WhatsApp). Faz exatamente o
  mesmo que a aprovação do convidado: `Pendente`, `data_aprovacao` igual a hoje e `data_entrega` igual a hoje mais
  `prazo_dias`.
- **Bloqueios em `Orçamento Enviado`:** neste estado, o servidor recusa mudar o estado à mão
  (`PATCH /pedidos/:id/status`) e editar o pedido (`PUT /pedidos/:id`). Os preços e o prazo só mudam com "Enviar
  orçamento", e a aprovação só se faz pelo convidado ou pelo botão acima.
- **Painel:**
  - `Orçamento Enviado` aparece na Aba Portal, com a etiqueta "A AGUARDAR APROVAÇÃO".
  - Não entra nas estatísticas nem nos pedidos em produção.
  - Nas mesmas listas onde hoje se exclui `Pedido Cliente`, exclui-se também este estado.

## Novo pedido: regras para todos os clientes

- **Título:** obrigatório. Deixa de ser "(opcional)".
- **Por produto:** são obrigatórios o **nome**, a **cor do artigo**, os **tamanhos** (pelo menos um maior que 0)
  e o **local do bordado**.
- **Tamanho único (decisão da Bordaveiro):** a grelha de tamanhos ganha a opção "Tamanho único", para bonés,
  sacos, toalhas e outros artigos sem tamanho. Conta como tamanho preenchido e entra na soma da quantidade.
- **Tamanho do bordado (cm):** campo novo por produto (`tamanho_bordado`, texto curto, por exemplo "8 × 5"),
  também obrigatório.
- **NIF:** obrigatório só no formulário de convidado. Grava-se em `clientes.nif`.
- **Validação:** feita no browser, com uma mensagem que diz qual produto e qual campo falta, e repetida no
  servidor (`itensDoCliente` e a rota de convidado), com erro 400.
- **Painel:** o tamanho do bordado aparece nos detalhes do pedido, na confirmação e no PDF, e fica guardado
  quando a equipa edita o pedido.

## Fora do âmbito

- Email ou WhatsApp automáticos (o email pode ser uma segunda fase).
- Preços para os clientes normais.
- Validar o formato do NIF além de "não vazio" (fica para quem implementa: ver abaixo).

## Anti-objetivos

- Um cliente normal nunca vê preços.
- O prazo nunca conta a partir do pedido nem do envio do orçamento, só da aprovação.
- Um convidado não pode aprovar um orçamento que não esteja em `Orçamento Enviado`.

## Abordagens consideradas para o aviso

- **A) Botão "Avisar por WhatsApp" (escolhida):** sem custo e no mesmo padrão do painel, mas manual.
- **B) Email automático:** exige um serviço de envio (por exemplo Resend) e configurar o domínio. Fica para depois.
- **C) API do WhatsApp Business:** é paga e precisa de aprovação da Meta. Não compensa no volume atual.

## Decisões de quem implementa

- Migração `06_orcamento_convidado.sql`: `pedidos.prazo_dias integer` e `pedidos.data_aprovacao date`. O estado
  novo é só texto no `status`.
- **Âmbito das novas regras (decidido por quem implementa):** só o formulário do **portal**. O formulário "Novo
  pedido" do painel (balcão, DP, WORKSHOP) não muda.
- **PDF (decidido por quem implementa):** é o mesmo PDF "via cliente" que já existe, com termos e dados de
  pagamento. Não é gerado de novo na aprovação, porque o PDF é gerado no browser da equipa. O gerador passa a
  contar os dias a partir de `data_aprovacao` quando ela existe, e mostra "N dias após a aprovação" enquanto
  ela não existe, para que um PDF gerado mais tarde mostre o prazo certo.
- O NIF aceita 9 dígitos, com ou sem espaços.
- O tamanho do bordado é um campo de texto livre, com no máximo 30 caracteres.
- A data de aprovação calcula-se no servidor, com o dia de hoje em Portugal (Europe/Lisbon).
