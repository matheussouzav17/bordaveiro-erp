# Digitalizar fichas de encomenda

Aprovado pela Bordaveiro em 20/12/2026.

## Porquê

Uma cliente manda as encomendas em fichas de papel impressas, sempre com o mesmo formato. A equipa passa-as à
mão para o ERP. Um botão que lê a foto da ficha e preenche o pedido torna isto mais rápido.

## A ficha

Papel impresso (não é escrito à mão), um produto por ficha, rótulos sem dois pontos:

```
Mo Estética By        ← nome da encomenda (uma ou mais linhas)
Patricia Alves

Local peito direito
Letra 5
Cor dourado 1672      ← cor da linha com o código
```

## O que muda

1. **Botão "Digitalizar fichas"** (só texto, sem emoji) no **Novo Pedido** e no **Registo Rápido** (DP e
   WORKSHOP).
   - Abre a escolha de imagens (qualquer imagem, para o Android oferecer a câmara). Aceita várias de uma vez. No
     telemóvel permite tirar a foto. Uma imagem que o navegador não consiga abrir dá o aviso "Não consegui ler…".
2. **Leitura no navegador com Tesseract.js** (português), gratuita e sem conta. A foto não sai do aparelho para
   ser lida. Durante a leitura aparece "A ler a ficha…".
3. **Separação dos campos**, por ficha:
   - linha que começa por `Local` → **Local do bordado**;
   - `Letra` → **Letra**;
   - `Cor` → **Códigos das linhas**;
   - linhas logo acima de `Local` e alinhadas com ele → **Subtítulo** (nome da encomenda), juntas por espaço.
     Assim fica de fora o texto à volta da ficha (por exemplo, as teclas de um teclado).
4. **Preenchimento.**
   - Cada ficha vira uma linha de produto. Se a primeira linha de produto estiver vazia, é aproveitada.
   - O subtítulo vem da primeira ficha lida e só é preenchido se estiver vazio.
   - Os campos preenchidos ficam destacados a amarelo até serem editados.
   - Nome do produto, quantidade, tamanhos e preço ficam por preencher à mão.
   - Nada se grava sozinho: o pedido só é criado com o botão Guardar, como hoje.
5. **Só o recorte da ficha fica anexado** às imagens do pedido, em PNG (o formato aceite nesse campo), em tons de
   cinza e com o lado maior até 1000 px. Assim fica leve (cerca de 100–250 KB) e o que está à volta da ficha
   (pessoas, a sala) não vai parar ao PDF do pedido. O recorte procura a borda impressa da ficha (uma linha fina à
   volta do texto) e inclui-a inteira; sem borda, fica uma margem à volta do texto. Respeita o limite atual de 6 imagens. *Alterado em 20/12/2026,
   a pedido da Bordaveiro, porque a foto inteira ficava pesada.*
6. **Erros.** Se uma ficha não tiver nenhum dos rótulos, aparece um aviso a dizer qual foi. As outras fichas
   continuam a ser preenchidas.

## Abordagens consideradas

- **Tesseract.js no navegador (escolhida):** gratuito para sempre e sem conta. Lê bem texto impresso.
- **IA com visão (Claude):** lê também letra à mão, mas cada leitura custa dinheiro. Ficou de fora porque tem de
  ser gratuito.
- **Google Cloud Vision / Gemini:** gratuitos até certo ponto, mas precisam de cartão (Vision) ou cedem os dados
  ao Google (Gemini). Não compensa para texto impresso.

## Fora do âmbito

- Fichas em PDF e fichas escritas à mão.
- Portal do cliente (o botão é só no ERP).
- Gravar sem confirmação.

## Para quem constrói

- A separação dos campos fica numa função pura (texto/linhas do Tesseract → campos), testada com `npm test`
  como `calculos.js`.
- O Tesseract.js carrega de uma CDN, como o jsPDF. O dicionário de português descarrega-se na primeira
  utilização.
- O `sw.js` não deve guardar em cache os ficheiros da CDN do Tesseract, se isso interferir.
