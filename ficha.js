// ============================================================================
// BORDAVEIRO - LEITURA DAS FICHAS DE ENCOMENDA (sem acesso ao ecrã)
// Recebe as linhas lidas pelo Tesseract (texto e posição) e separa o nome da encomenda, o local, a letra e a cor
// da linha. Usada pelo painel (digitalizar.js) e testada com `npm test`.
// ============================================================================

// linhas: [{ texto, x0, y0, y1, x1 }]. Devolve { campos, usadas } (as linhas da ficha) ou null sem nenhum rótulo.
// Nome interno com prefixo para não chocar com os globais do painel
function fichaAnalisar(linhas) {
    const ROTULOS = {
        local: /^local\b:?\s*/i,
        letra: /^letra\b:?\s*/i,
        codigos: /^cor(\s+da\s+linha)?\b:?\s*/i
    };
    const limpas = (linhas || [])
        // O OCR lê as margens do papel como barras "|": tira as do início e ignora o que vem depois de outra
        .map(l => ({ ...l, texto: String(l.texto || '').replace(/^[\s|]+/, '').split('|')[0].trim().replace(/\s+/g, ' ') }))
        .filter(l => l.texto);
    const ehRotulo = l => Object.values(ROTULOS).some(r => r.test(l.texto));

    const campos = { subtitulo: '', local: '', letra: '', codigos: '' };
    const linhaDe = {};
    const usadas = [];
    let encontrou = false;
    for (const [campo, regra] of Object.entries(ROTULOS)) {
        const linha = limpas.find(l => regra.test(l.texto));
        if (!linha) continue;
        encontrou = true;
        linhaDe[campo] = linha;
        usadas.push(linha);
        campos[campo] = linha.texto.replace(regra, '').trim();
    }
    if (!encontrou) return null;

    // Nome da encomenda: linhas alinhadas com "Local", logo acima dele e sem grandes espaços entre elas.
    // A margem de alinhamento (2 alturas de linha) aceita fichas um pouco inclinadas; linhas com menos de
    // duas letras são lixo do OCR
    const local = linhaDe.local;
    if (local) {
        const altura = local.y1 - local.y0;
        const candidatas = limpas
            .filter(l => l.y1 <= local.y0 && Math.abs(l.x0 - local.x0) <= 2 * altura && !ehRotulo(l))
            .filter(l => (l.texto.match(/\p{L}/gu) || []).length >= 2)
            .sort((a, b) => b.y0 - a.y0);
        const titulo = [];
        let anterior = local;
        for (const l of candidatas) {
            if (anterior.y0 - l.y1 > 4 * altura) break;
            titulo.unshift(l.texto);
            usadas.push(l);
            anterior = l;
        }
        campos.subtitulo = titulo.join(' ');
    }
    return { campos, usadas };
}

// Devolve { subtitulo, local, letra, codigos } ou null sem nenhum rótulo
function lerFicha(linhas) {
    const ficha = fichaAnalisar(linhas);
    return ficha ? ficha.campos : null;
}

// Retângulo do texto da ficha (as linhas usadas) e a altura média das linhas. null sem ficha
function textoDaFicha(linhas) {
    const ficha = fichaAnalisar(linhas);
    if (!ficha) return null;
    const u = ficha.usadas;
    return {
        x0: Math.min(...u.map(l => l.x0)),
        y0: Math.min(...u.map(l => l.y0)),
        x1: Math.max(...u.map(l => l.x1)),
        y1: Math.max(...u.map(l => l.y1)),
        alturaLinha: Math.round(u.reduce((s, l) => s + (l.y1 - l.y0), 0) / u.length)
    };
}

// Retângulo da ficha na foto: o texto com uma margem de 1,5 alturas de linha. null sem ficha
function caixaDaFicha(linhas) {
    const t = textoDaFicha(linhas);
    if (!t) return null;
    const margem = Math.round(1.5 * t.alturaLinha);
    return { x0: t.x0 - margem, y0: t.y0 - margem, x1: t.x1 + margem, y1: t.y1 + margem };
}

// Alarga o recorte até à borda impressa da ficha, para não a cortar.
// cinza: tons de cinza (0 preto, 255 branco), linha a linha, com largura × altura; texto: de textoDaFicha.
// Para cada lado anda, a partir do texto e até 6 alturas de linha para fora, à procura de uma linha fina: um ponto
// pelo menos 35 tons mais escuro do que os pontos a 1/4 de altura de linha para dentro e para fora. Sombras
// (graduais) e o fundo à volta do papel (um degrau) não são linhas. Se pelo menos metade das linhas (ou colunas)
// a encontrar, a borda é o mais afastado desses pontos (percentil 90, para aguentar fichas inclinadas), sem
// contar os que estão a mais de uma altura da mediana, mais uma folga de 0,3 alturas. Sem borda fica a margem de 1,5 alturas. O resultado
// nunca sai da imagem
function caixaComBorda(cinza, largura, altura, texto) {
    const CONTRASTE = 35;
    const h = texto.alturaLinha;
    const alcance = 6 * h, folga = Math.round(0.3 * h), margem = Math.round(1.5 * h);
    const vizinho = Math.max(4, Math.round(h / 4));
    const percentil = (valores, p) => [...valores].sort((a, b) => a - b)[Math.floor(p * (valores.length - 1))];
    // Só contam os pontos a menos de uma altura de linha da mediana: riscas do fundo apanhadas em algumas linhas
    // ficam de fora
    const borda = (achados, p) => {
        const mediana = percentil(achados, 0.5);
        return percentil(achados.filter(v => Math.abs(v - mediana) <= h), p);
    };

    // valor(i, pos): o tom na linha (ou coluna) i, na posição pos; procura a primeira linha fina de cada uma
    function procurar(aoLongo, inicio, passo, limite, valor) {
        const achados = [];
        for (let i = aoLongo[0]; i <= aoLongo[1]; i++) {
            for (let d = 1; d <= alcance; d++) {
                const pos = inicio + passo * d;
                const dentro = pos - passo * vizinho, fora = pos + passo * vizinho;
                if (fora < 0 || fora >= limite) break;
                if (dentro < 0 || dentro >= limite) continue;
                const v = valor(i, pos);
                if (v + CONTRASTE <= valor(i, dentro) && v + CONTRASTE <= valor(i, fora)) { achados.push(pos); break; }
            }
        }
        return achados.length >= (aoLongo[1] - aoLongo[0] + 1) / 2 ? achados : null;
    }
    const naLinha = (y, x) => cinza[y * largura + x];
    const naColuna = (x, y) => cinza[y * largura + x];
    const linhas = [Math.max(0, texto.y0), Math.min(altura - 1, texto.y1)];
    const colunas = [Math.max(0, texto.x0), Math.min(largura - 1, texto.x1)];
    const esquerda = procurar(linhas, texto.x0, -1, largura, naLinha);
    const direita = procurar(linhas, texto.x1, 1, largura, naLinha);
    const cima = procurar(colunas, texto.y0, -1, altura, naColuna);
    const baixo = procurar(colunas, texto.y1, 1, altura, naColuna);

    return {
        x0: Math.max(0, esquerda ? borda(esquerda, 0.1) - folga : texto.x0 - margem),
        y0: Math.max(0, cima ? borda(cima, 0.1) - folga : texto.y0 - margem),
        x1: Math.min(largura, direita ? borda(direita, 0.9) + folga : texto.x1 + margem),
        y1: Math.min(altura, baixo ? borda(baixo, 0.9) + folga : texto.y1 + margem)
    };
}

// Ao gravar, as linhas sem nome e sem preço são descartadas. Devolve a posição da primeira que, mesmo assim,
// tem dados do bordado (local, letra ou cor da linha, por exemplo de uma ficha digitalizada), ou -1
function linhaSemNome(itens) {
    return itens.findIndex(i => !i.nome && !(i.sem_iva > 0) && Boolean(i.letra || i.local || i.codigos));
}

// Uma linha de produto com alguma coisa escrita (as vazias não se guardam)
function itemComDados(i) {
    return Boolean(i.nome || i.sem_iva > 0 || i.local || i.letra || i.codigos);
}

// Um rascunho só passa a pedido quando todas as linhas com dados têm nome. Devolve a mensagem de erro, ou ''
function erroConfirmarRascunho(itens) {
    const comDados = (itens || []).filter(itemComDados);
    if (!comDados.length) return 'O rascunho não tem produtos. Abra "Editar" e acrescente pelo menos um.';
    const n = (itens || []).findIndex(i => itemComDados(i) && !i.nome);
    return n < 0 ? '' : `O produto ${n + 1} ainda não tem nome. Abra "Editar" e preencha o nome do produto antes de confirmar.`;
}

// No browser as funções ficam globais; no Node (testes) são exportadas
if (typeof module !== 'undefined') module.exports = { lerFicha, caixaDaFicha, textoDaFicha, caixaComBorda, linhaSemNome, itemComDados, erroConfirmarRascunho };
