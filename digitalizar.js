// ============================================================================
// BORDAVEIRO - DIGITALIZAR FICHAS DE ENCOMENDA
// Lê fotos de fichas impressas no próprio navegador (Tesseract.js, gratuito) e preenche o Novo Pedido ou o
// Registo Rápido: nome da encomenda, local, letra e códigos das linhas. Nada é gravado sem carregar em Guardar.
// Precisa de ficha.js (lerFicha) e de script.js.
// ============================================================================

const DIGITALIZAR = {
    pedido: {
        botao: 'btn-digitalizar-pedido', lista: 'lista-itens-pedido', subtitulo: 'novo-subtitulo',
        imagens: 'nova-imagem', mensagem: 'msg-novo-pedido'
    },
    dp: {
        botao: 'btn-digitalizar-dp', lista: 'lista-itens-dp', subtitulo: 'dp-subtitulo',
        imagens: 'dp-imagem', mensagem: 'msg-dp-pedido'
    }
};
let destinoDigitalizar = 'pedido';
let workerFichas = null;

// camara: abre logo a câmara do telemóvel (uma ficha); sem ela abre a galeria (várias fichas)
function escolherFichas(destino, camara = false) {
    destinoDigitalizar = destino;
    const input = document.getElementById(camara ? 'input-fichas-camara' : 'input-fichas');
    input.value = '';
    input.click();
}

// O Tesseract.js só é descarregado quando alguém digitaliza, para não atrasar a abertura do painel
// Versão fixa e verificada: o navegador recusa o ficheiro se a CDN servir outro conteúdo.
// Ao mudar de versão, recalcular: openssl dgst -sha384 -binary tesseract.min.js | openssl base64 -A
const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';
const TESSERACT_SRI = 'sha384-r1ru3tcf6FhnCFR4B7pIFG+BhFF9LlFtz/P1y4pblWn3AGs9y3lBx5SKLNf4+rED';
function carregarTesseract() {
    if (window.Tesseract) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = TESSERACT_URL;
        script.integrity = TESSERACT_SRI;
        script.crossOrigin = 'anonymous';
        script.onload = resolve;
        script.onerror = () => { script.remove(); reject(new Error('Tesseract não carregou')); };
        document.head.appendChild(script);
    });
}

// Um só leitor em português, criado na primeira utilização (descarrega o dicionário uma vez)
async function leitorFichas() {
    // Modo 3 (página com vários blocos): o modo por omissão junta o texto à volta da ficha às linhas
    if (!workerFichas) workerFichas = Tesseract.createWorker('por')
        .then(async w => { await w.setParameters({ tessedit_pageseg_mode: '3' }); return w; });
    try {
        return await workerFichas;
    } catch (erro) {
        workerFichas = null;
        throw erro;
    }
}

// Linhas do Tesseract com o texto e a posição, no formato de lerFicha
function linhasDoTesseract(data) {
    const linhas = [];
    (data.blocks || []).forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => {
        linhas.push({ texto: l.text, x0: l.bbox.x0, y0: l.bbox.y0, y1: l.bbox.y1, x1: l.bbox.x1 });
    })));
    return linhas;
}

// Prepara a foto para o OCR: lado maior com cerca de 3000 px (amplia fotos pequenas, reduz as grandes),
// em tons de cinza e com mais contraste. Com uma foto de 1024 px o Tesseract só lia a ficha assim
async function fotoParaLer(ficheiro) {
    const imagem = await createImageBitmap(ficheiro);
    const escala = 3000 / Math.max(imagem.width, imagem.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(imagem.width * escala);
    canvas.height = Math.round(imagem.height * escala);
    const ctx = canvas.getContext('2d');
    ctx.filter = 'grayscale(1) contrast(1.6)';
    ctx.drawImage(imagem, 0, 0, canvas.width, canvas.height);
    imagem.close();
    return canvas;
}

// Recorte da ficha com a borda impressa incluída (caixaComBorda, em ficha.js). Só lê os pixeis à volta do texto
// (até 6 alturas de linha), porque a imagem inteira é grande
function caixaAteBorda(canvasLeitura, texto) {
    const alcance = 6 * texto.alturaLinha;
    const rx = Math.max(0, texto.x0 - alcance), ry = Math.max(0, texto.y0 - alcance);
    const rl = Math.min(canvasLeitura.width, texto.x1 + alcance + 1) - rx;
    const ra = Math.min(canvasLeitura.height, texto.y1 + alcance + 1) - ry;
    const rgba = canvasLeitura.getContext('2d').getImageData(rx, ry, rl, ra).data;
    const cinza = new Uint8Array(rl * ra);
    for (let i = 0; i < cinza.length; i++) cinza[i] = rgba[i * 4];   // já está em tons de cinza
    const local = { ...texto, x0: texto.x0 - rx, x1: texto.x1 - rx, y0: texto.y0 - ry, y1: texto.y1 - ry };
    const c = caixaComBorda(cinza, rl, ra, local);
    return { x0: c.x0 + rx, y0: c.y0 + ry, x1: c.x1 + rx, y1: c.y1 + ry };
}

// Anexa só a ficha, em PNG (o formato aceite nas imagens do pedido): recorta a caixa (caixaAteBorda) da imagem
// já preparada para o OCR (tons de cinza) e reduz o lado maior até ladoMax. Fica leve e não leva o que está à
// volta (pessoas, a sala), que iria parar ao PDF
async function recortarFicha(canvasLeitura, caixa, ladoMax = 1000, nome = 'ficha.png') {
    const x0 = Math.max(0, caixa.x0), y0 = Math.max(0, caixa.y0);
    const largura = Math.min(canvasLeitura.width, caixa.x1) - x0;
    const altura = Math.min(canvasLeitura.height, caixa.y1) - y0;
    const escala = Math.min(1, ladoMax / Math.max(largura, altura));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(largura * escala);
    canvas.height = Math.round(altura * escala);
    canvas.getContext('2d').drawImage(canvasLeitura, x0, y0, largura, altura, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    return new File([blob], nome, { type: 'image/png' });
}

// Preenche o campo e destaca-o a amarelo até ser editado
function preencherLido(campo, valor) {
    if (!campo || !valor) return;
    campo.value = valor;
    campo.classList.add('campo-lido');
    campo.addEventListener('input', () => campo.classList.remove('campo-lido'), { once: true });
}

// Usa uma linha de produto vazia se houver; senão cria uma nova
function linhaParaFicha(destino) {
    const lista = document.getElementById(DIGITALIZAR[destino].lista);
    const vazias = [...lista.querySelectorAll('.item-pedido')].filter(div =>
        ['.item-nome', '.item-descricao', '.item-codigos', '.item-letra', '.item-local']
            .every(sel => !div.querySelector(sel)?.value.trim()));
    if (vazias.length) {
        const div = vazias[0];
        // No Novo Pedido a linha pode ainda não ter Letra/Local: juntam-se a seguir aos tamanhos,
        // sem perder o que já foi escrito (preço, cor, tamanhos)
        if (!div.querySelector('.item-letra')) div.querySelector('.item-tamanhos').insertAdjacentHTML('afterend', camposLetraLocal());
        return div;
    }
    if (destino === 'pedido') {
        adicionarItemPedido({ letra: '', local: '' });
        return lista.querySelector('.item-pedido:last-child');
    }
    adicionarItemDP();
    return lista.querySelector('.item-pedido:last-child');
}

function anexarFoto(destino, png) {
    const input = document.getElementById(DIGITALIZAR[destino].imagens);
    if (input.files.length >= MAX_FICHEIROS) return false;
    const dt = new DataTransfer();
    [...input.files].forEach(f => dt.items.add(f));
    dt.items.add(png);
    input.files = dt.files;
    return true;
}

async function digitalizarFichas(ficheiros, destino) {
    const cfg = DIGITALIZAR[destino];
    const botao = document.getElementById(cfg.botao);
    const msg = document.getElementById(cfg.mensagem);
    const avisos = [];
    let lidas = 0;
    // No Registo Rápido, se a equipa trocar de cliente (DP ↔ WORKSHOP) durante a leitura, o rascunho é limpo
    // e o resto das fichas não pode ir parar ao outro cliente
    const cliente = clienteRapido;
    const mudouCliente = () => {
        if (destino !== 'dp' || clienteRapido === cliente) return false;
        alert(`Leitura interrompida: o Registo Rápido passou de ${cliente} para ${clienteRapido}. Digitalize as fichas outra vez.`);
        return true;
    };
    botao.disabled = true;
    botao.innerText = 'A preparar o leitor…';
    try {
        try {
            await carregarTesseract();
        } catch {
            alert('Não foi possível carregar o leitor de fichas. Verifique a ligação à internet.');
            return;
        }
        for (const [n, ficheiro] of ficheiros.entries()) {
            botao.innerText = `A ler a ficha… (${n + 1}/${ficheiros.length})`;
            let campos, caixa, canvasLeitura;
            try {
                const leitor = await leitorFichas();
                canvasLeitura = await fotoParaLer(ficheiro);
                const { data } = await leitor.recognize(canvasLeitura, {}, { blocks: true });
                const linhas = linhasDoTesseract(data);
                campos = lerFicha(linhas);
                const texto = textoDaFicha(linhas);
                caixa = texto && caixaAteBorda(canvasLeitura, texto);
            } catch (erro) {
                console.error(erro);
                avisos.push(`Não consegui ler ${ficheiro.name}.`);
                continue;
            }
            if (!campos) {
                avisos.push(`Não encontrei Local, Letra ou Cor em ${ficheiro.name}.`);
                continue;
            }
            if (mudouCliente()) return;
            lidas++;
            const subtitulo = document.getElementById(cfg.subtitulo);
            if (!subtitulo.value.trim()) preencherLido(subtitulo, campos.subtitulo);
            const div = linhaParaFicha(destino);
            preencherLido(div.querySelector('.item-local'), campos.local);
            preencherLido(div.querySelector('.item-letra'), campos.letra);
            preencherLido(div.querySelector('.item-codigos'), campos.codigos);

            const png = await recortarFicha(canvasLeitura, caixa, 1000, `ficha-${n + 1}.png`);
            if (mudouCliente()) return;
            if (!anexarFoto(destino, png)) avisos.push(`Foto de ${ficheiro.name} não anexada: limite de ${MAX_FICHEIROS} imagens.`);
        }
    } finally {
        botao.disabled = false;
        botao.innerText = 'Digitalizar fichas';
    }
    if (destino === 'pedido') atualizarTotaisIva(); else atualizarTotalDP();
    const resumo = lidas ? `${lidas} ficha${lidas > 1 ? 's' : ''} lida${lidas > 1 ? 's' : ''}. Confira os campos a amarelo e preencha o produto.` : '';
    msg.style.color = avisos.length ? '#c0392b' : 'green';
    msg.innerText = [resumo, ...avisos].filter(Boolean).join('\n');
}
