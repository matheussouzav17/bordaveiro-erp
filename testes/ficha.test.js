// Correr com: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lerFicha, linhaSemNome, caixaDaFicha, textoDaFicha, caixaComBorda } = require('../ficha');

const L = (texto, x0, y0) => ({ texto, x0, y0, y1: y0 + 20 });
// A ficha da foto real, com teclas do teclado à volta
const ficha = [
    L('Enter', 330, 320), L('Alt Gr', 20, 495),
    L('Mo Estética By', 312, 555), L('Patricia Alves', 308, 597),
    L('Local peito direito', 300, 680),
    L('Letra 5', 295, 750), L('Cor  dourado 1672', 293, 790)
];

test('lê a ficha da cliente', () => {
    assert.deepEqual(lerFicha(ficha), {
        subtitulo: 'Mo Estética By Patricia Alves', local: 'peito direito', letra: '5', codigos: 'dourado 1672'
    });
});

test('ignora texto desalinhado ou afastado acima de Local', () => {
    assert.doesNotMatch(lerFicha(ficha).subtitulo, /Enter|Alt Gr/);
    const comTecla = [L('Enter', 305, 400), ...ficha];
    assert.equal(lerFicha(comTecla).subtitulo, 'Mo Estética By Patricia Alves');
});

test('aceita dois pontos e maiúsculas', () => {
    assert.deepEqual(lerFicha([L('LOCAL: costas', 10, 100), L('Cor da linha: 1143', 10, 140)]), {
        subtitulo: '', local: 'costas', letra: '', codigos: '1143'
    });
});

test('não confunde palavras começadas pelo rótulo', () => {
    assert.equal(lerFicha([L('Localização Aveiro', 10, 100), L('Corte reto', 10, 140)]), null);
});

test('sem rótulos devolve null', () => {
    assert.equal(lerFicha([L('qualquer coisa', 0, 0)]), null);
    assert.equal(lerFicha([]), null);
});

test('sem Local não há subtítulo', () => {
    assert.deepEqual(lerFicha([L('Mo Estética', 10, 50), L('Letra 5', 10, 100)]), {
        subtitulo: '', local: '', letra: '5', codigos: ''
    });
});

test('ignora as barras das margens do papel lidas pelo OCR', () => {
    assert.deepEqual(lerFicha([L('| Local peito |', 10, 100), L('| | Cor dourado 1672 |', 12, 140)]), {
        subtitulo: '', local: 'peito', letra: '', codigos: 'dourado 1672'
    });
});

test('corta o que vem depois da margem do papel', () => {
    assert.deepEqual(lerFicha([L('Local peito direito | Né: o', 10, 100), L('Letra 5 | fã', 10, 140)]), {
        subtitulo: '', local: 'peito direito', letra: '5', codigos: ''
    });
});

test('ficha inclinada, fotografada com os óculos', () => {
    const P = (texto, x0, y0, y1) => ({ texto, x0, y0, y1 });
    const oculos = [
        P('| Mo Estética By', 1262, 1908, 1951), P('| Patricia Alves', 1270, 1980, 2032),
        P('À', 1281, 2089, 2105),                  // lixo de uma letra só
        P('Local peito direito', 1303, 2113, 2152),
        P('Letra 5', 1318, 2242, 2272), P('Cor dourado 1672', 1324, 2287, 2333)
    ];
    assert.equal(lerFicha(oculos).subtitulo, 'Mo Estética By Patricia Alves');
});

test('linha com dados do bordado mas sem nome nem preço é apontada antes de gravar', () => {
    const vazia = { nome: '', sem_iva: 0 };
    assert.equal(linhaSemNome([{ nome: 'Polo', sem_iva: 0, local: 'peito' }, { ...vazia, codigos: 'dourado 1672' }]), 1);
    assert.equal(linhaSemNome([{ ...vazia, letra: '5' }]), 0);
    assert.equal(linhaSemNome([{ ...vazia, local: 'costas' }]), 0);
});

test('linhas vazias, com nome ou com preço não bloqueiam a gravação', () => {
    assert.equal(linhaSemNome([{ nome: '', sem_iva: 0, letra: '', local: '', codigos: '' }]), -1);
    assert.equal(linhaSemNome([{ nome: 'Polo', sem_iva: 0, codigos: '1143' }]), -1);
    assert.equal(linhaSemNome([{ nome: '', sem_iva: 12.5, codigos: '1143' }]), -1);
    assert.equal(linhaSemNome([]), -1);
});

test('caixa da ficha: só as linhas usadas, com margem de uma altura e meia', () => {
    const C = (texto, x0, y0, x1) => ({ texto, x0, y0, y1: y0 + 20, x1 });
    const linhas = [
        C('Enter', 330, 320, 400), C('Alt Gr', 20, 495, 80),          // teclado: fica de fora
        C('Mo Estética By', 312, 555, 450), C('Patricia Alves', 308, 597, 440),
        C('Local peito direito', 300, 680, 470),
        C('Letra 5', 295, 750, 360), C('Cor dourado 1672', 293, 790, 430)
    ];
    // linhas usadas: x 293..470, y 555..810; margem 30 (1,5 × 20)
    assert.deepEqual(caixaDaFicha(linhas), { x0: 263, y0: 525, x1: 500, y1: 840 });
});

test('sem ficha não há caixa', () => {
    assert.equal(caixaDaFicha([{ texto: 'nada', x0: 0, y0: 0, y1: 20, x1: 50 }]), null);
});

// Imagem em tons de cinza (0 = preto, 255 = branco) com o texto entre x 60..140 e y 60..120
function imagem(largura, altura, desenhar) {
    const cinza = new Uint8Array(largura * altura).fill(255);
    desenhar((x, y) => { cinza[y * largura + x] = 0; });
    return cinza;
}
const TEXTO = { x0: 60, y0: 60, x1: 140, y1: 120, alturaLinha: 10 };

test('textoDaFicha: retângulo das linhas usadas e a altura média', () => {
    const C = (texto, x0, y0, x1) => ({ texto, x0, y0, y1: y0 + 20, x1 });
    assert.deepEqual(textoDaFicha([C('Enter', 330, 320, 400), C('Local peito', 300, 680, 470), C('Letra 5', 295, 750, 360)]),
        { x0: 295, y0: 680, x1: 470, y1: 770, alturaLinha: 20 });
    assert.equal(textoDaFicha([C('nada', 0, 0, 10)]), null);
});

test('inclui a borda impressa à volta do texto, com folga de 0,3 alturas', () => {
    const cinza = imagem(200, 200, ponto => {
        for (let i = 40; i <= 170; i++) { ponto(i, 45); ponto(i, 165); }   // linhas de cima e de baixo
        for (let i = 45; i <= 165; i++) { ponto(40, i); ponto(170, i); }   // linhas da esquerda e da direita
    });
    assert.deepEqual(caixaComBorda(cinza, 200, 200, TEXTO), { x0: 37, y0: 42, x1: 173, y1: 168 });
});

test('sem borda usa a margem de 1,5 alturas', () => {
    assert.deepEqual(caixaComBorda(imagem(200, 200, () => {}), 200, 200, TEXTO), { x0: 45, y0: 45, x1: 155, y1: 135 });
});

test('borda inclinada fica toda dentro', () => {
    // a borda da direita vai de x 160 (em cima) a x 165 (em baixo), ao longo do texto
    const cinza = imagem(200, 200, ponto => { for (let y = 50; y <= 130; y++) ponto(160 + Math.floor((y - 50) / 12), y); });
    assert.ok(caixaComBorda(cinza, 200, 200, TEXTO).x1 >= 168);   // 165 + folga de 3
});

test('borda mais longe do que 6 alturas não conta e a caixa não sai da imagem', () => {
    const longe = imagem(300, 300, ponto => { for (let y = 0; y < 300; y++) ponto(220, y); });   // 80 px > 60
    assert.equal(caixaComBorda(longe, 300, 300, TEXTO).x1, 155);
    const pequena = { x0: 5, y0: 5, x1: 40, y1: 30, alturaLinha: 10 };
    assert.deepEqual(caixaComBorda(imagem(50, 40, () => {}), 50, 40, pequena), { x0: 0, y0: 0, x1: 50, y1: 40 });
});

test('fundo escuro à volta do papel não é borda (é um degrau, não uma linha)', () => {
    const fundo = imagem(200, 200, ponto => { for (let x = 170; x < 200; x++) for (let y = 0; y < 200; y++) ponto(x, y); });
    assert.equal(caixaComBorda(fundo, 200, 200, TEXTO).x1, 155);
});

test('borda cinzenta-clara num papel branco também conta', () => {
    const cinza = new Uint8Array(200 * 200).fill(235);
    for (let y = 45; y <= 165; y++) cinza[y * 200 + 170] = 180;   // linha fina e clara à direita
    assert.equal(caixaComBorda(cinza, 200, 200, TEXTO).x1, 173);
});

test('riscas do fundo em algumas linhas não puxam o recorte para fora da borda', () => {
    const cinza = imagem(220, 200, ponto => {
        for (let y = 60; y <= 120; y++) {
            if (y <= 76) ponto(190, y);   // 17 linhas sem borda visível apanham uma risca do fundo mais longe
            else ponto(165, y);           // nas outras está a borda
        }
    });
    assert.equal(caixaComBorda(cinza, 220, 200, TEXTO).x1, 168);
});
