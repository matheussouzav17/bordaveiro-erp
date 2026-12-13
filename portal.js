// ============================================================================
// BORDAVEIRO - PORTAL DO CLIENTE
// ============================================================================

const ehLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname) || window.location.protocol === 'file:';
const URL_API = ehLocal && window.location.port !== '3000' ? 'http://localhost:3000' : '';
const MAX_FICHEIROS = 6;
const MAX_TAMANHO = 15 * 1024 * 1024;
const EXTENSOES_PORTAL = /\.(png|jpe?g|pdf|dst|emb|pes|jef|xxx)$/i;

// Sessão própria do portal, separada da app da equipa
const CHAVE_TOKEN = 'token_portal';
const CHAVE_NOME = 'nome_portal';

window.onload = () => {
    if (localStorage.getItem(CHAVE_TOKEN)) mostrarPortal();
};

function escapar(texto) {
    return String(texto ?? '').replace(/[&<>"']/g, c => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
}

function formatarData(iso) {
    if (!iso) return '';
    const d = iso.slice(0, 10).split('-');
    return `${d[2]}/${d[1]}/${d[0]}`;
}

async function api(url, opcoes = {}) {
    const resposta = await fetch(url, {
        ...opcoes,
        headers: { ...(opcoes.headers || {}), Authorization: `Bearer ${localStorage.getItem(CHAVE_TOKEN)}` }
    });
    if (resposta.status === 401) {
        if (!api.sessaoTerminada) {
            api.sessaoTerminada = true;
            sairPortal('A sua sessão expirou. Inicie sessão novamente.');
        }
        throw new Error('Sessão expirada');
    }
    return resposta;
}

// --- Sessão ---
async function entrarPortal() {
    const email = document.getElementById('email').value;
    const senha = document.getElementById('password').value;
    const msgErro = document.getElementById('msg-erro');
    msgErro.style.display = 'none';

    const erro = texto => { msgErro.style.color = 'red'; msgErro.innerText = texto; msgErro.style.display = 'block'; };
    if (!email || !senha) return erro('Introduza o email e a palavra-passe.');

    try {
        const resposta = await fetch(`${URL_API}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, senha })
        });
        const dados = await resposta.json();
        if (!resposta.ok) return erro(dados.erro || 'Não foi possível iniciar sessão.');
        if (dados.perfil !== 'cliente') return erro('Esta conta é da equipa Bordaveiro. Utilize a aplicação principal.');

        localStorage.setItem(CHAVE_TOKEN, dados.token);
        localStorage.setItem(CHAVE_NOME, dados.nome || '');
        mostrarPortal();
    } catch (e) {
        erro('Não foi possível contactar o servidor. Tente novamente mais tarde.');
    }
}

// --- Recuperação da palavra-passe (com autorização do admin) ---
// O código fica guardado neste browser para o cliente voltar mais tarde sem o perder
const CHAVE_RECUPERACAO = 'recuperacao_portal';
let recuperacaoAtual = null; // { email, codigo }

function lerRecuperacaoGuardada() {
    try { return JSON.parse(localStorage.getItem(CHAVE_RECUPERACAO)); } catch (e) { return null; }
}

function msgRecuperacao(texto, cor = 'red') {
    const msg = document.getElementById('rec-msg');
    msg.style.color = cor;
    msg.innerText = texto;
}

function abrirRecuperacao() {
    document.getElementById('caixa-login').style.display = 'none';
    document.getElementById('caixa-recuperar').style.display = 'block';
    msgRecuperacao('');
    recuperacaoAtual = lerRecuperacaoGuardada();
    if (recuperacaoAtual) {
        mostrarPassoRecuperacao('codigo');
        verificarRecuperacao();
    } else {
        document.getElementById('rec-email').value = document.getElementById('email').value;
        mostrarPassoRecuperacao('pedir');
    }
}

function fecharRecuperacao() {
    document.getElementById('caixa-recuperar').style.display = 'none';
    document.getElementById('caixa-login').style.display = 'block';
}

function mostrarPassoRecuperacao(passo) {
    ['pedir', 'codigo', 'nova'].forEach(p =>
        document.getElementById(`rec-${p}`).style.display = p === passo ? 'block' : 'none');
    document.getElementById('rec-estado').innerText = '';
    if (passo !== 'codigo') return;

    // Com um pedido feito neste browser mostra o código; senão pede email e código
    const temGuardado = !!recuperacaoAtual;
    document.getElementById('rec-codigo-mostrar').innerText = temGuardado ? recuperacaoAtual.codigo : '';
    document.getElementById('rec-codigo-campos').style.display = temGuardado ? 'none' : 'block';
    document.getElementById('rec-codigo-texto').innerText = temGuardado
        ? `Pedido enviado para ${recuperacaoAtual.email}. Guarde este código: vai precisar dele se continuar noutro computador. Depois de a Bordaveiro autorizar, volte aqui e clique em "Verificar autorização".`
        : 'Introduza o email e o código que recebeu quando fez o pedido.';
}

async function pedirRecuperacao() {
    const email = document.getElementById('rec-email').value.trim();
    if (!email) return msgRecuperacao('Indique o seu email.');
    try {
        const res = await fetch(`${URL_API}/portal/recuperar`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email })
        });
        const dados = await res.json();
        if (!res.ok) throw new Error(dados.erro);

        recuperacaoAtual = { email, codigo: dados.codigo };
        localStorage.setItem(CHAVE_RECUPERACAO, JSON.stringify(recuperacaoAtual));
        mostrarPassoRecuperacao('codigo');
        msgRecuperacao('Pedido enviado à Bordaveiro.', 'green');
    } catch (e) {
        msgRecuperacao(e.message || 'Não foi possível enviar o pedido.');
    }
}

async function verificarRecuperacao() {
    if (!recuperacaoAtual) {
        const email = document.getElementById('rec-email-2').value.trim();
        const codigo = document.getElementById('rec-codigo-input').value.trim().toUpperCase();
        if (!email || !codigo) return msgRecuperacao('Indique o email e o código.');
        recuperacaoAtual = { email, codigo };
    }
    msgRecuperacao('');
    const estado = document.getElementById('rec-estado');

    try {
        const res = await fetch(`${URL_API}/portal/recuperar/estado`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(recuperacaoAtual)
        });
        const dados = await res.json();
        if (!res.ok) throw new Error(dados.erro);

        if (dados.estado === 'Autorizado') {
            localStorage.setItem(CHAVE_RECUPERACAO, JSON.stringify(recuperacaoAtual));
            return mostrarPassoRecuperacao('nova');
        }
        if (dados.estado === 'Pendente') {
            estado.style.color = '#E5A83B';
            estado.innerText = 'A aguardar autorização da Bordaveiro.';
            localStorage.setItem(CHAVE_RECUPERACAO, JSON.stringify(recuperacaoAtual));
            return;
        }

        const mensagens = {
            Recusado: 'A Bordaveiro recusou este pedido. Contacte-a para mais informações.',
            Expirado: 'Este pedido expirou. Faça um novo pedido.',
            Substituído: 'Este código foi substituído por um pedido mais recente.',
            Usado: 'Este código já foi usado. Se precisar, faça um novo pedido.',
            'Inválido': 'Email ou código incorretos.'
        };
        estado.style.color = 'red';
        estado.innerText = mensagens[dados.estado] || 'Este pedido já não é válido.';
        // Um código sem utilidade deixa de ficar guardado; permite fazer um pedido novo
        localStorage.removeItem(CHAVE_RECUPERACAO);
        recuperacaoAtual = null;
        document.getElementById('rec-codigo-mostrar').innerText = '';
        document.getElementById('rec-codigo-campos').style.display = 'block';
        document.getElementById('rec-pedir').style.display = 'block';
    } catch (e) {
        if (!lerRecuperacaoGuardada()) recuperacaoAtual = null;
        msgRecuperacao(e.message || 'Não foi possível verificar o pedido.');
    }
}

async function concluirRecuperacao() {
    const nova = document.getElementById('rec-senha').value;
    if (nova.length < 8) return msgRecuperacao('A nova palavra-passe deve ter pelo menos 8 caracteres.');
    if (nova !== document.getElementById('rec-senha-2').value) return msgRecuperacao('As duas palavras-passe não são iguais.');

    try {
        const res = await fetch(`${URL_API}/portal/recuperar/concluir`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...recuperacaoAtual, nova })
        });
        const dados = await res.json();
        if (!res.ok) throw new Error(dados.erro);

        localStorage.removeItem(CHAVE_RECUPERACAO);
        document.getElementById('email').value = recuperacaoAtual.email;
        recuperacaoAtual = null;
        ['rec-senha', 'rec-senha-2'].forEach(id => document.getElementById(id).value = '');
        fecharRecuperacao();
        const msgErro = document.getElementById('msg-erro');
        msgErro.style.color = 'green';
        msgErro.innerText = 'Palavra-passe alterada. Já pode entrar com a nova palavra-passe.';
        msgErro.style.display = 'block';
    } catch (e) {
        msgRecuperacao(e.message || 'Não foi possível alterar a palavra-passe.');
    }
}

function sairPortal(aviso) {
    localStorage.removeItem(CHAVE_TOKEN);
    localStorage.removeItem(CHAVE_NOME);
    if (aviso) alert(aviso);
    location.reload();
}

function mostrarPortal() {
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('dashboard-screen').style.display = 'block';
    document.getElementById('nome-cliente').innerText = localStorage.getItem(CHAVE_NOME) || '';
    limparFormulario();
    carregarPedidos();
    carregarConta();
    // O estado e as datas mudam quando a Bordaveiro atualiza o pedido: volta a carregar
    // a cada minuto (mesmo noutro separador, para o sinal tocar) e ao regressar a este separador
    setInterval(carregarPedidos, 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) carregarPedidos(); });
    // O browser só deixa tocar som depois de o cliente interagir com a página
    ['pointerdown', 'keydown'].forEach(evento => document.addEventListener(evento, prepararSom));
}

function mudarPagina(pagina) {
    document.getElementById('pagina-pedidos').style.display = pagina === 'pedidos' ? 'grid' : 'none';
    ['senha', 'sugestoes'].forEach(p =>
        document.getElementById(`pagina-${p}`).style.display = pagina === p ? 'block' : 'none');
    ['pedidos', 'sugestoes', 'senha'].forEach(p =>
        document.getElementById(`nav-${p}`).className = `btn-nav ${p === pagina ? 'btn-nav-active' : 'btn-nav-inactive'}`);
    if (pagina === 'sugestoes' && !document.getElementById('chat-mensagens').children.length) iniciarChat();
}

// --- Reclamações e sugestões sobre o portal (o chat está em chat.js) ---
configurarChat({
    assuntos: ['Erro no portal', 'Fazer ou acompanhar pedidos', 'Palavra-passe / acesso', 'Outro (sobre o portal)'],
    saudacao: () => {
        const nome = (localStorage.getItem(CHAVE_NOME) || '').split(' ')[0];
        return `Olá${nome ? ', ' + nome : ''}! Sou o assistente da Bordaveiro.\n` +
            'Aqui pode reportar erros ou deixar sugestões sobre o portal. ' +
            'Para assuntos sobre os seus pedidos ou trabalhos, contacte a Bordaveiro diretamente.\n\nO que gostaria de nos enviar?';
    },
    enviar: async conversa => {
        const res = await api(`${URL_API}/portal/feedback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(conversa)
        });
        const dados = await res.json();
        if (!res.ok) {
            if (res.status === 403) carregarConta();
            throw new Error(dados.erro);
        }
        return dados;
    }
});

// Conta provisória (pedido de orçamento sem conta): não faz novos pedidos e a data é sempre da Bordaveiro
let contaProvisoria = false;

// O admin pode desligar as sugestões para esta conta: nesse caso a aba não aparece
async function carregarConta() {
    try {
        const res = await api(`${URL_API}/portal/conta`);
        const conta = await res.json();
        const ativo = res.ok && conta.feedback_ativo;
        if (res.ok) {
            const mudou = contaProvisoria !== (conta.provisoria === true);
            contaProvisoria = conta.provisoria === true;
            document.body.classList.toggle('conta-provisoria', contaProvisoria);
            if (mudou) renderizarPedidos();
        }
        document.getElementById('nav-sugestoes').style.display = ativo ? '' : 'none';
        if (!ativo && document.getElementById('pagina-sugestoes').style.display === 'block') mudarPagina('pedidos');
    } catch (e) { /* sem ligação: mantém como está */ }
}

// --- Alterar palavra-passe ---
async function alterarSenha() {
    const msg = document.getElementById('msg-senha');
    const campos = ['senha-atual', 'senha-nova', 'senha-repetir'].map(id => document.getElementById(id));
    const [atual, nova, repetir] = campos.map(c => c.value);
    const erro = texto => { msg.style.color = 'red'; msg.innerText = texto; };

    if (!atual || !nova || !repetir) return erro('Preencha os três campos.');
    if (nova.length < 8) return erro('A nova palavra-passe deve ter pelo menos 8 caracteres.');
    if (nova !== repetir) return erro('As duas novas palavras-passe não são iguais.');

    const botao = document.getElementById('btn-alterar-senha');
    try {
        botao.disabled = true;
        msg.style.color = '#8C5E3C'; msg.innerText = 'A alterar...';
        const res = await api(`${URL_API}/portal/senha`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ atual, nova })
        });
        const dados = await res.json();
        if (!res.ok) throw new Error(dados.erro);

        campos.forEach(c => c.value = '');
        msg.style.color = 'green'; msg.innerText = 'Palavra-passe alterada. Use a nova no próximo início de sessão.';
    } catch (e) {
        if (e.message !== 'Sessão expirada') erro(e.message || 'Não foi possível alterar a palavra-passe.');
    } finally {
        botao.disabled = false;
    }
}

// --- Novo pedido ---
// "Letra: X · Local: Y" de um produto (vazio se não tiver nenhum dos dois)
const letraLocal = i => [i.letra && `Letra: ${i.letra}`, i.local && `Local: ${i.local}`, i.tamanho_bordado && `Bordado: ${i.tamanho_bordado} cm`].filter(Boolean).join(' · ');
// "Cor: X · Masculino · Tamanhos: Y" de um produto (vazio se não tiver nenhum)
const corTamanhos = i => [i.cor && `Cor: ${i.cor}`, i.genero, i.tamanhos && `Tamanhos: ${i.tamanhos}`].filter(Boolean).join(' · ');

// --- Tamanhos do produto: uma quantidade por tamanho, guardadas como "3 S, 3 M, 1 XL" ---
const TAMANHOS = ['Infantil', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL', 'Único'];
// Bonés, sacos e outros artigos sem tamanho usam "Tamanho único" (guardado como "2 Único")
const nomeTamanho = t => (t === 'Único' ? 'Tamanho único' : t);

const camposTamanhos = () => `
      <small>Tamanhos (quantidade de cada) *</small>
      <div class="item-tamanhos">${TAMANHOS.map(t => `
        <label><span>${nomeTamanho(t)}</span><input type="number" min="0" step="1" placeholder="0" data-tamanho="${t}" oninput="somarTamanhos(this)"></label>`).join('')}
      </div>`;

const lerTamanhos = div => [...div.querySelectorAll('[data-tamanho]')]
    .filter(input => parseInt(input.value) > 0)
    .map(input => `${parseInt(input.value)} ${input.dataset.tamanho}`)
    .join(', ');

function preencherTamanhos(div, texto) {
    (texto || '').split(', ').forEach(parte => {
        const [quantidade, tamanho] = parte.split(' ');
        const input = div.querySelector(`[data-tamanho="${tamanho}"]`);
        if (input) input.value = quantidade;
    });
}

// A quantidade do produto passa a ser a soma dos tamanhos
function somarTamanhos(input) {
    const div = input.closest('.item-pedido');
    const total = [...div.querySelectorAll('[data-tamanho]')].reduce((s, i) => s + Math.max(parseInt(i.value) || 0, 0), 0);
    if (!total) return;
    const qtd = div.querySelector('.item-qtd');
    qtd.value = total;
    qtd.dispatchEvent(new Event('input'));
}

function adicionarItem() {
    const div = document.createElement('div');
    div.className = 'item-pedido';
    div.innerHTML = `
      <div class="item-linha">
        <div><small>Nome do produto *</small><input type="text" class="item-nome" maxlength="150" placeholder="Ex: Polo com logótipo"></div>
        <button type="button" class="btn-small item-remover" title="Remover" onclick="this.closest('.item-pedido').remove()">✕</button>
      </div>
      <small>Descrição</small><input type="text" class="item-descricao" maxlength="500" placeholder="Ex: Tamanhos 2 M e 3 L, logótipo no peito">
      <small>Cor / código da linha</small><input type="text" class="item-codigos" maxlength="300" placeholder="Ex: Dourado, 1143">
      <div class="item-linha">
        <div><small>Cor do artigo *</small><input type="text" class="item-cor" maxlength="100" placeholder="Ex: Preto"></div>
        <div><small>Género</small><select class="item-genero"><option value="">—</option><option>Masculino</option><option>Feminino</option></select></div>
      </div>
      ${camposTamanhos()}
      <div class="item-linha">
        <div><small>Letra</small><input type="text" class="item-letra" maxlength="100" placeholder="Ex: Cursiva, Arial"></div>
        <div><small>Local do bordado *</small><input type="text" class="item-local" maxlength="150" placeholder="Ex: Peito esquerdo, costas"></div>
      </div>
      <small>Tamanho do bordado (cm) *</small><input type="text" class="item-tamanho-bordado" maxlength="30" placeholder="Ex: 8 × 5">
      <small>Observação</small><input type="text" class="item-observacao" maxlength="500" placeholder="Ex: Bordado do lado esquerdo, em cima">
      <div class="item-linha">
        <div style="max-width: 140px;"><small>Quantidade</small><input type="number" class="item-qtd" min="1" step="1" value="1"></div>
      </div>`;
    document.getElementById('lista-itens-pedido').appendChild(div);
}

function lerItens() {
    return [...document.querySelectorAll('#lista-itens-pedido .item-pedido')]
        .map(div => ({
            nome: div.querySelector('.item-nome').value.trim(),
            descricao: div.querySelector('.item-descricao').value.trim(),
            codigos: div.querySelector('.item-codigos').value.trim(),
            cor: div.querySelector('.item-cor').value.trim(),
            genero: div.querySelector('.item-genero').value,
            tamanhos: lerTamanhos(div),
            letra: div.querySelector('.item-letra').value.trim(),
            local: div.querySelector('.item-local').value.trim(),
            tamanho_bordado: div.querySelector('.item-tamanho-bordado').value.trim(),
            observacao: div.querySelector('.item-observacao').value.trim(),
            quantidade: parseInt(div.querySelector('.item-qtd').value) || 1
        }));
}

function validarFicheiros(input) {
    const ficheiros = [...input.files];
    let erro = '';
    if (ficheiros.length > MAX_FICHEIROS) erro = `Pode enviar no máximo ${MAX_FICHEIROS} ficheiros por pedido.`;
    else if (ficheiros.some(f => !EXTENSOES_PORTAL.test(f.name))) erro = 'Só são aceites ficheiros PNG, JPEG, PDF, EMB, PES, DST, JEF e XXX.';
    else if (ficheiros.some(f => f.size > MAX_TAMANHO)) erro = 'Cada ficheiro pode ter no máximo 15 MB.';
    if (!erro) return true;
    alert(erro);
    input.value = '';
    return false;
}

function limparFormulario() {
    document.getElementById('lista-itens-pedido').innerHTML = '';
    ['titulo-pedido', 'data-pretendida', 'ficheiros'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('data-pretendida').min = new Date().toISOString().slice(0, 10);
    adicionarItem();
}

// --- Pedido de orçamento sem conta (convidado) ---
// Usa o formulário de novo pedido, sem data (é a Bordaveiro que a indica) e com os dados da pessoa.
// Ao enviar fica com uma conta provisória e entra logo no portal
const ehModoConvidado = () => document.body.classList.contains('modo-convidado');

function abrirModoConvidado() {
    document.body.classList.add('modo-convidado');
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('dashboard-screen').style.display = 'block';
    document.getElementById('nome-cliente').innerText = 'Pedido de orçamento';
    limparFormulario();
}

const respostaQuadro = () => document.querySelector('input[name="tem-quadro"]:checked')?.value || '';

function mostrarAvisoQuadro() {
    document.getElementById('aviso-quadro').style.display = respostaQuadro() === 'nao' ? 'block' : 'none';
}

async function enviarPedidoConvidado(formData, msg) {
    const valor = id => document.getElementById(id).value;
    if (valor('conv-senha') !== valor('conv-senha-2')) throw new Error('As palavras-passe não coincidem.');
    if (!respostaQuadro()) throw new Error('Indique se já tem o quadro do bordado.');
    formData.append('tem_quadro', respostaQuadro());
    ['nome', 'email', 'telefone', 'nif', 'senha'].forEach(campo => formData.append(campo, valor(`conv-${campo}`)));

    const res = await fetch(`${URL_API}/portal/convidado`, { method: 'POST', body: formData });
    const dados = await res.json();
    if (!res.ok) throw new Error(dados.erro);

    localStorage.setItem(CHAVE_TOKEN, dados.token);
    localStorage.setItem(CHAVE_NOME, dados.nome || '');
    msg.style.color = 'green';
    msg.innerText = `Pedido nº ${dados.id} enviado. A Bordaveiro vai indicar a data de entrega.`;
    setTimeout(() => location.reload(), 1500);
}

async function enviarPedido() {
    const msg = document.getElementById('msg-pedido');
    const botao = document.getElementById('btn-enviar');
    const itens = lerItens();
    const ficheiros = document.getElementById('ficheiros');

    const erroPedido = validarPedidoPortal(document.getElementById('titulo-pedido').value, itens);
    if (erroPedido) { msg.style.color = 'red'; msg.innerText = erroPedido; return; }
    if (!validarFicheiros(ficheiros)) return;

    const formData = new FormData();
    formData.append('itens', JSON.stringify(itens));
    formData.append('subtitulo', document.getElementById('titulo-pedido').value.trim());
    if (!ehModoConvidado()) formData.append('data_pretendida', document.getElementById('data-pretendida').value);
    [...ficheiros.files].forEach(f => formData.append('ficheiro', f));

    if (ehModoConvidado()) {
        try {
            botao.disabled = true;
            msg.style.color = '#8C5E3C'; msg.innerText = 'A enviar pedido...';
            await enviarPedidoConvidado(formData, msg);
        } catch (e) {
            msg.style.color = 'red';
            msg.innerText = e instanceof TypeError ? 'Não foi possível contactar o servidor. Tente novamente mais tarde.' : (e.message || 'Não foi possível enviar o pedido. Tente novamente.');
            botao.disabled = false;
        }
        return;
    }

    try {
        botao.disabled = true;
        msg.style.color = '#8C5E3C'; msg.innerText = 'A enviar pedido...';
        const res = await api(`${URL_API}/portal/pedidos`, { method: 'POST', body: formData });
        const dados = await res.json();
        if (!res.ok) throw new Error(dados.erro);

        limparFormulario();
        await carregarPedidos();
        msg.style.color = 'green';
        msg.innerText = `Pedido nº ${dados.id} enviado. A Bordaveiro vai confirmar a data em breve.`;
        setTimeout(() => msg.innerText = '', 8000);
    } catch (e) {
        msg.style.color = 'red';
        msg.innerText = e.message && e.message !== 'Sessão expirada' ? e.message : 'Não foi possível enviar o pedido. Tente novamente.';
    } finally {
        botao.disabled = false;
    }
}

// --- Os meus pedidos ---
const lerUrls = valor => {
    if (!valor) return [];
    try { return valor.startsWith('[') ? JSON.parse(valor) : [valor]; } catch (e) { return []; }
};

// Nome do ficheiro guardado (sem o prefixo de upload "fich_<data>_<n>_") e o seu tipo
function nomeFicheiro(url) {
    return decodeURIComponent(url.split('?')[0].split('/').pop()).replace(/^[a-z]+_\d+_\d+_/, '');
}
const tipoFicheiro = url => (nomeFicheiro(url).split('.').pop() || '').toUpperCase();

// Estado mostrado ao cliente e a respetiva cor
function estadoCliente(p) {
    if (p.status === 'Pedido Cliente') return { texto: contaProvisoria ? 'A aguardar orçamento' : 'A aguardar confirmação', cor: '#E5A83B' };
    if (p.status === ESTADO_ORCAMENTO_ENVIADO) return { texto: 'Orçamento pronto', cor: '#2980b9' };
    if (p.status === ESTADO_AGUARDA_PAGAMENTO) return { texto: 'A aguardar pagamento', cor: '#C98A1B' };
    if (p.status === 'Cancelado') return { texto: 'Cancelado', cor: '#95a5a6' };
    if (p.status === 'Concluído') return { texto: 'Pronto', cor: '#27ae60' };
    // Confirmado: fica em espera até a Bordaveiro marcar que entrou em produção
    return p.em_producao
        ? { texto: 'Em produção', cor: '#8C5E3C' }
        : { texto: 'Confirmado · em espera', cor: '#C98A1B' };
}

// A Bordaveiro indicou uma data diferente da pedida
const temNovaData = p => p.status === 'Pendente' && p.data_pretendida && p.data_entrega && p.data_entrega !== p.data_pretendida;
// podeCancelar(p, provisoria) vem de regras-portal.js: a mesma regra que o servidor aplica

const euro = n => `€ ${(parseFloat(n) || 0).toFixed(2).replace('.', ',')}`;

// Orçamento enviado ao convidado: valor, prazo, PDF e os botões para aprovar ou recusar
function caixaOrcamento(p) {
    return `
      <div class="portal-aviso" style="display: block;">
        <div><strong>Total: ${euro(p.valor)}</strong> (IVA incluído)</div>
        ${linhaPagamento(p)}
        ${p.prazo_dias ? `<div>Entrega em ${p.prazo_dias} dias após a Bordaveiro receber o pagamento.</div>` : ''}
        <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px;">
          ${botaoOrcamento(p)}
          <button class="btn-small" style="background: #27ae60;" onclick="aprovarOrcamento(${p.id})">Aprovar orçamento</button>
          <button class="btn-small" style="background: #c0392b;" onclick="cancelarPedido(${p.id})">Recusar</button>
        </div>
      </div>`;
}

// Abre o PDF do orçamento (via cliente) que a Bordaveiro gerou ao enviar o orçamento
function botaoOrcamento(p) {
    const [pdf] = lerUrls(p.arquivo_pdf);
    return pdf
        ? `<a class="btn-small" style="background: #A67B5B; text-decoration: none;" href="${escapar(pdf)}" target="_blank" onclick="event.stopPropagation()">Orçamento</a>`
        : '';
}

// Depois de aprovado e oficializado, o convidado continua a poder abrir o orçamento
function orcamentoDepoisDeAprovado(p) {
    if (!contaProvisoria || [ESTADO_ORCAMENTO_ENVIADO, ESTADO_AGUARDA_PAGAMENTO].includes(p.status)) return '';
    const botao = botaoOrcamento(p);
    return botao ? botao.replace('class="btn-small" style="', 'class="btn-small" style="margin-top: 6px; ') : '';
}

// Condição de pagamento e, se não for tudo no ato, o valor a pagar no ato
function linhaPagamento(p) {
    if (!p.condicao_pagamento) return '';
    const noAto = p.condicao_pagamento !== 'total' ? ` · No ato: ${euro(valorNoAto(p.valor, p.condicao_pagamento))}` : '';
    return `<div>Pagamento: ${escapar(textoCondicao(p.condicao_pagamento))}${noAto}</div>`;
}

// Orçamento aprovado: só passa a pedido quando a Bordaveiro receber o pagamento
function caixaAguardaPagamento(p) {
    return `
      <div class="portal-aviso" style="display: block;">
        <div><strong>Total: ${euro(p.valor)}</strong> (IVA incluído)</div>
        ${linhaPagamento(p)}
        <div style="margin-top: 6px;"><strong>O pedido é oficializado quando a Bordaveiro receber o pagamento</strong></div>
        ${botaoOrcamento(p) ? `<div style="margin-top: 8px;">${botaoOrcamento(p)}</div>` : ''}
      </div>`;
}

async function aprovarOrcamento(id) {
    if (!confirm(`Aprovar o orçamento nº ${id}?`)) return;
    try {
        // Envia o valor e o prazo que estão no ecrã: se a Bordaveiro os mudou entretanto, o servidor não aprova
        const p = pedidosPortal.find(item => item.id === id) || {};
        const res = await api(`${URL_API}/portal/pedidos/${id}/aprovar`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ valor: p.valor, prazo_dias: p.prazo_dias, condicao_pagamento: p.condicao_pagamento || null })
        });
        const dados = await res.json();
        if (!res.ok) throw new Error(dados.erro);
        // Foi o próprio cliente que mudou o estado: não há nada a avisar
        estadosVistos[id] = estadoCliente({ status: ESTADO_AGUARDA_PAGAMENTO }).texto;
        alert('Orçamento aprovado. O pedido é oficializado quando a Bordaveiro receber o pagamento.');
    } catch (e) {
        if (e.message !== 'Sessão expirada') alert(e.message || 'Não foi possível aprovar o orçamento.');
    }
    carregarPedidos();
}

function avisoCancelar(p) {
    if (p.status === ESTADO_ORCAMENTO_ENVIADO && contaProvisoria) return caixaOrcamento(p);
    if (p.status === ESTADO_AGUARDA_PAGAMENTO && contaProvisoria) return caixaAguardaPagamento(p);
    if (!podeCancelar(p, contaProvisoria)) return '';
    const texto = temNovaData(p)
        ? 'A Bordaveiro indicou uma nova data de entrega. Se não lhe convier, pode cancelar o pedido.'
        : 'Pode cancelar o pedido enquanto aguarda confirmação.';
    return `
      <div class="portal-aviso">
        <span>${texto}</span>
        <button class="btn-small" style="background: #c0392b;" onclick="cancelarPedido(${p.id})">Cancelar pedido</button>
      </div>`;
}

async function cancelarPedido(id) {
    if (!confirm(`Confirma o cancelamento do pedido nº ${id}? Esta ação não pode ser desfeita.`)) return;
    try {
        const res = await api(`${URL_API}/portal/pedidos/${id}/cancelar`, { method: 'POST' });
        const dados = await res.json();
        if (!res.ok) throw new Error(dados.erro);
        // Foi o próprio cliente que mudou o estado: não há nada a avisar
        estadosVistos[id] = estadoCliente({ status: 'Cancelado' }).texto;
    } catch (e) {
        if (e.message !== 'Sessão expirada') alert(e.message || 'Não foi possível cancelar o pedido.');
    }
    carregarPedidos();
}

function linhaEntrega(p) {
    if (p.status === 'Cancelado') return '';
    if (p.status === 'Pedido Cliente') {
        if (p.data_pretendida) return `Data pretendida: ${formatarData(p.data_pretendida)}`;
        return contaProvisoria ? 'A Bordaveiro vai indicar a data de entrega.' : 'Sem data pretendida';
    }
    if (!p.data_entrega) return '';
    if (p.data_pretendida && p.data_entrega !== p.data_pretendida) {
        return `<strong>Previsão de entrega: ${formatarData(p.data_entrega)}</strong> (pedido para ${formatarData(p.data_pretendida)})`;
    }
    return `<strong>Entrega confirmada: ${formatarData(p.data_entrega)}</strong>`;
}

// --- Aviso de mudança de estado ---
// O último estado visto de cada pedido fica guardado, para avisar também
// do que mudou enquanto o portal esteve fechado
// (v2: os nomes dos estados mudaram; a chave nova evita avisos falsos de mudança)
const CHAVE_ESTADOS = 'estados_portal_v2';
const DURACAO_AVISO = 15 * 1000;
const estadosVistos = lerEstadosVistos();
let contextoAudio = null;
let somPendente = false;

function lerEstadosVistos() {
    try { return JSON.parse(localStorage.getItem(CHAVE_ESTADOS)) || {}; } catch (e) { return {}; }
}

function avisarMudancasEstado(pedidos) {
    const mudados = pedidos.filter(p => estadosVistos[p.id] && estadosVistos[p.id] !== estadoCliente(p).texto);
    pedidos.forEach(p => estadosVistos[p.id] = estadoCliente(p).texto);
    try { localStorage.setItem(CHAVE_ESTADOS, JSON.stringify(estadosVistos)); } catch (e) { /* só perde o aviso de mudanças com o portal fechado */ }

    if (!mudados.length) return;
    mudados.forEach(mostrarAvisoEstado);
    tocarSinal();
}

function mostrarAvisoEstado(p) {
    const estado = estadoCliente(p);
    const aviso = document.createElement('div');
    aviso.className = 'portal-toast';
    aviso.style.borderLeftColor = estado.cor;
    aviso.innerHTML = `
      <div><strong>Pedido nº ${p.id}</strong><br>O estado mudou para: ${escapar(estado.texto)}</div>
      <button type="button" title="Fechar" onclick="this.parentElement.remove()">✕</button>`;
    document.getElementById('avisos-estado').appendChild(aviso);
    setTimeout(() => aviso.remove(), DURACAO_AVISO);
}

async function prepararSom() {
    try {
        contextoAudio ??= new AudioContext();
        await contextoAudio.resume();
        if (somPendente) tocarSinal();
    } catch (e) { /* sem som, o aviso no ecrã continua visível */ }
}

// Duas notas curtas; se o browser ainda não permitir som, toca na próxima interação
function tocarSinal() {
    if (contextoAudio?.state !== 'running') { somPendente = true; return; }
    somPendente = false;
    [[880, 0], [1175, 0.18]].forEach(([frequencia, atraso]) => {
        const inicio = contextoAudio.currentTime + atraso;
        const nota = contextoAudio.createOscillator();
        const volume = contextoAudio.createGain();
        nota.frequency.value = frequencia;
        volume.gain.setValueAtTime(0.25, inicio);
        volume.gain.exponentialRampToValueAtTime(0.001, inicio + 0.3);
        nota.connect(volume).connect(contextoAudio.destination);
        nota.start(inicio);
        nota.stop(inicio + 0.3);
    });
}

let pedidosPortal = [];

async function carregarPedidos() {
    try {
        const res = await api(`${URL_API}/portal/pedidos`);
        const pedidos = await res.json();
        if (!res.ok) throw new Error(pedidos.erro);
        pedidosPortal = pedidos;
        avisarMudancasEstado(pedidos);
        document.getElementById('ultima-atualizacao').innerText =
            `Atualizado às ${new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}`;
        renderizarPedidos();
    } catch (e) {
        if (e.message !== 'Sessão expirada') {
            document.getElementById('lista-pedidos').innerHTML = '<p style="text-align: center; color: red;">Não foi possível carregar os pedidos.</p>';
        }
    }
}

// Filtro De/Até pela data de entrada do pedido (data_pedido)
function pedidosDoPeriodo() {
    const de = document.getElementById('filtro-de').value;
    const ate = document.getElementById('filtro-ate').value;
    const fat = document.getElementById('filtro-faturacao').value;
    return pedidosPortal.filter(p => {
        const entrada = (p.data_pedido || '').slice(0, 10);
        if (fat === 'faturado' && !p.faturado) return false;
        if (fat === 'a-faturar' && (p.faturado || p.status === 'Cancelado')) return false;
        return (!de || entrada >= de) && (!ate || entrada <= ate);
    });
}

function limparFiltroDatas() {
    document.getElementById('filtro-de').value = '';
    document.getElementById('filtro-ate').value = '';
    document.getElementById('filtro-faturacao').value = 'a-faturar'; // valor por omissão
    filtroEstado = '';
    renderizarPedidos();
}

// Botões Pronto / Produção / Em espera no topo da lista: clicar filtra, clicar outra vez volta a mostrar todos
let filtroEstado = '';
const ABAS_ESTADO = {
    pronto: { nome: 'prontos', eh: p => p.status === 'Concluído' },
    producao: { nome: 'em produção', eh: p => p.status === 'Pendente' && !!p.em_producao },
    // Em espera: ainda por confirmar, ou confirmado mas ainda não entrou em produção
    espera: { nome: 'em espera', eh: p => p.status === 'Pedido Cliente' || p.status === ESTADO_ORCAMENTO_ENVIADO || p.status === ESTADO_AGUARDA_PAGAMENTO || (p.status === 'Pendente' && !p.em_producao) }
};

function alternarFiltroEstado(estado) {
    filtroEstado = filtroEstado === estado ? '' : estado;
    renderizarPedidos();
}

// Pedidos aprovados: confirmados pela Bordaveiro (em produção) ou prontos
const ehAprovado = p => p.status === 'Pendente' || p.status === 'Concluído';

// Pedidos com os detalhes abertos (mantêm-se abertos quando a lista é redesenhada)
const pedidosAbertos = new Set();

function alternarDetalhesPedido(evento, id) {
    // Botões e links mantêm a sua função; selecionar texto também não abre nem fecha
    if (evento.target.closest('button, a') || String(window.getSelection())) return;
    if (pedidosAbertos.has(id)) pedidosAbertos.delete(id); else pedidosAbertos.add(id);
    evento.currentTarget.classList.toggle('aberto');
}

function detalhesPedido(p) {
    const itens = Array.isArray(p.itens) ? p.itens : [];
    const imagens = lerUrls(p.arquivo_imagem);
    const outros = lerUrls(p.arquivo_dst);
    return `
      <div class="pedido-detalhes">
        <p><strong>Descrição:</strong> ${escapar(p.descricao)}</p>
        ${itens.map(i => `
          <div class="detalhe-produto">
            <div class="detalhe-produto-linha"><strong>${escapar(i.quantidade)} × ${escapar(i.nome)}</strong></div>
            ${i.descricao ? `<small>${escapar(i.descricao)}</small>` : ''}
            ${i.codigos ? `<small>Cor / código da linha: ${escapar(i.codigos)}</small>` : ''}
            ${corTamanhos(i) ? `<small>${escapar(corTamanhos(i))}</small>` : ''}
            ${letraLocal(i) ? `<small>${escapar(letraLocal(i))}</small>` : ''}
            ${i.observacao ? `<small>Observação: ${escapar(i.observacao)}</small>` : ''}
          </div>`).join('')}
        ${p.cor_linha ? `<p><strong>Cor da linha:</strong> ${escapar(p.cor_linha)}</p>` : ''}
        ${p.data_pretendida ? `<p><strong>Data pretendida:</strong> ${formatarData(p.data_pretendida)}</p>` : ''}
        ${imagens.length ? `<div class="thumbs-pedido" style="margin-top: 8px;">${imagens.map(url =>
            `<a href="${escapar(url)}" target="_blank"><img class="thumb-pedido" style="width: 56px; height: 56px;" src="${escapar(url)}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}
        ${outros.length ? `<div class="portal-ficheiros">${outros.map(url =>
            `<a href="${escapar(url)}" target="_blank" title="${escapar(nomeFicheiro(url))}">${escapar(tipoFicheiro(url))} · ${escapar(nomeFicheiro(url))}</a>`).join('')}</div>` : ''}
      </div>`;
}

function renderizarPedidos() {
    const div = document.getElementById('lista-pedidos');
    const filtrado = !!(document.getElementById('filtro-de').value || document.getElementById('filtro-ate').value || document.getElementById('filtro-faturacao').value);
    const doPeriodo = pedidosDoPeriodo();
    document.getElementById('resumo-filtro').innerText = filtrado
        ? `${doPeriodo.length} pedido(s) no período, ${doPeriodo.filter(ehAprovado).length} aprovado(s).`
        : '';

    // Os contadores seguem os filtros de datas e de faturação
    Object.entries(ABAS_ESTADO).forEach(([aba, { eh }]) => {
        document.getElementById(`conta-${aba}`).innerText = doPeriodo.filter(eh).length;
        document.getElementById(`aba-${aba}`).classList.toggle('ativa', filtroEstado === aba);
    });
    const pedidos = filtroEstado ? doPeriodo.filter(ABAS_ESTADO[filtroEstado].eh) : doPeriodo;

    if (!pedidos.length) {
        const vazio = filtroEstado ? `Não há pedidos ${ABAS_ESTADO[filtroEstado].nome}${filtrado ? ' neste período' : ''}.`
            : filtrado ? 'Não há pedidos neste período.' : 'Ainda não fez nenhum pedido.';
        div.innerHTML = `<p style="text-align: center; color: #888;">${vazio}</p>`;
        return;
    }

    div.innerHTML = pedidos.map(p => {
            const estado = estadoCliente(p);
            const itens = Array.isArray(p.itens) && p.itens.length
                ? `<ul class="portal-itens">${p.itens.map(i =>
                    `<li>${escapar(i.quantidade)} × <strong>${escapar(i.nome)}</strong></li>`).join('')}</ul>`
                : `<p style="margin: 6px 0;">${escapar(p.descricao)}</p>`;
            return `
          <div class="portal-pedido cartao-pedido${pedidosAbertos.has(p.id) ? ' aberto' : ''}" onclick="alternarDetalhesPedido(event, ${p.id})" style="border-left-color: ${estado.cor};">
            <div style="display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; align-items: center;">
              <strong style="color: #4A2511;">Pedido nº ${p.id}${p.subtitulo ? ` · ${escapar(p.subtitulo.toUpperCase())}` : ''}</strong>
              <span>
                ${ehAprovado(p) ? `<span class="portal-estado" style="background: ${p.faturado ? '#2980b9' : '#95a5a6'};">${p.faturado ? 'Faturado' + (p.data_faturado ? ' · ' + formatarData(p.data_faturado) : '') : 'A faturar'}</span>` : ''}
                <span class="portal-estado" style="background: ${estado.cor};">${estado.texto}</span>
              </span>
            </div>
            ${itens}
            <div style="margin-top: 4px;">${linhaEntrega(p)}</div>
            ${avisoCancelar(p)}
            ${orcamentoDepoisDeAprovado(p)}
            ${p.status !== 'Cancelado' ? `<button class="btn-small" style="background: #4A2511; margin-top: 6px;" onclick="imprimirEtiquetaPortal(${p.id})" title="Papel com local, letra e cor da linha, um por produto">Etiqueta</button>` : ''}
            <div class="pedido-ver-detalhes"></div>
            ${detalhesPedido(p)}
            <small style="color: #999;">Data de entrada: ${formatarData(p.data_pedido)}</small>
          </div>`;
        }).join('');
}

function imprimirEtiquetaPortal(id) {
    const p = pedidosPortal.find(item => item.id === id);
    if (p) imprimirEtiqueta(p);
}

// Relatório em Excel dos pedidos aprovados do período (sem valores)
async function exportarRelatorio() {
    if (typeof ExcelJS === 'undefined') {
        alert('Não foi possível carregar a biblioteca de Excel. Verifique a ligação à internet.');
        return;
    }
    const aprovados = pedidosDoPeriodo().filter(ehAprovado);
    if (!aprovados.length) {
        alert('Não há pedidos aprovados no período selecionado.');
        return;
    }

    const de = document.getElementById('filtro-de').value;
    const ate = document.getElementById('filtro-ate').value;
    const periodo = (de || ate)
        ? `Período (data de entrada): ${de ? formatarData(de) : 'início'} a ${ate ? formatarData(ate) : 'hoje'}`
        : 'Período: todos os pedidos';
    // Só a quantidade e o nome de cada produto, um por linha
    const produtos = p => Array.isArray(p.itens) && p.itens.length
        ? p.itens.map(i => `${i.quantidade} × ${i.nome}`).join('\n')
        : p.descricao || '';

    // Os pedidos antigos têm uma só cor; os novos têm-na em cada produto
    const corLinha = p => p.cor_linha || (Array.isArray(p.itens) ? p.itens : []).map(i => i.codigos).filter(Boolean).join('; ');

    const cabecalho = ['Pedido nº', 'Subtítulo', 'Produtos', 'Cor / código da linha', 'Data de entrada', 'Data pretendida', 'Data de entrega', 'Estado', 'Faturação'];
    const larguras = [11, 26, 45, 22, 16, 16, 16, 26, 14];
    const linhas = aprovados.map(p => [
        p.id,
        (p.subtitulo || '').toUpperCase(),
        produtos(p),
        corLinha(p),
        formatarData(p.data_pedido),
        formatarData(p.data_pretendida),
        formatarData(p.data_entrega),
        estadoCliente(p).texto,
        p.faturado ? 'Faturado' + (p.data_faturado ? ' · ' + formatarData(p.data_faturado) : '') : 'A faturar'
    ]);

    const sufixo = de || ate ? `_${de || "inicio"}_a_${ate || "hoje"}` : "";
    await gerarExcelBordaveiro({
        titulo: `Pedidos aprovados - ${localStorage.getItem(CHAVE_NOME) || ""}`,
        periodo, cabecalho, linhas, larguras,
        colunasEsquerda: [1, 2],
        rodape: `Total: ${linhas.length} pedido(s)`,
        ficheiro: `Bordaveiro_Pedidos_Aprovados${sufixo}.xlsx`
    });
}
