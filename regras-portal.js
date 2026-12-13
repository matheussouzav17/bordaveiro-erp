// ============================================================================
// BORDAVEIRO - REGRAS DO PORTAL (sem acesso à base de dados nem ao ecrã)
// Usadas pelo servidor (index.js), pelo portal e pelo painel, e testadas com `npm test`.
// ============================================================================
// No browser tudo o que está no topo fica global: os nomes internos começam por REGRA_ ou regra para não
// chocarem com script.js e portal.js

const REGRA_PEDIDO_PORTAL = 'Pedido Cliente';
const REGRA_CANCELADO = 'Cancelado';
// Orçamento de convidado com preços e prazo, à espera de aprovação
const ESTADO_ORCAMENTO_ENVIADO = 'Orçamento Enviado';
// Prazos de entrega (dias) que a Bordaveiro pode dar; contam a partir da aprovação do orçamento
const PRAZOS_ORCAMENTO = [7, 10, 15, 20, 30];
const REGRA_MIN_SENHA = 8;

const regraLimpo = (valor, max) => String(valor ?? '').trim().slice(0, max);

// Dados de quem pede um orçamento sem conta. A data nunca é aceite: é sempre a Bordaveiro que a indica
function validarConvidado(body = {}) {
  const nome = regraLimpo(body.nome, 200);
  const email = regraLimpo(body.email, 200);
  const telefone = regraLimpo(body.telefone, 50);
  const senha = String(body.senha ?? '');
  const nif = String(body.nif ?? '').replace(/\s/g, '');

  if (!nome) return { erro: 'Indique o seu nome.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { erro: 'Indique um email válido.' };
  if (!telefone) return { erro: 'Indique o seu telefone.' };
  if (!/^\d{9}$/.test(nif)) return { erro: 'Indique um NIF válido (9 dígitos).' };
  if (senha.length < REGRA_MIN_SENHA) return { erro: `A palavra-passe tem de ter pelo menos ${REGRA_MIN_SENHA} caracteres.` };
  return { dados: { nome, email, telefone, senha, nif } };
}

// Campos obrigatórios de um pedido feito no portal (o painel da equipa não usa estas regras)
const REGRA_CAMPOS_PRODUTO = [
  ['nome', 'o nome'],
  ['cor', 'a cor do artigo'],
  ['tamanhos', 'os tamanhos'],
  ['local', 'o local do bordado'],
  ['tamanho_bordado', 'o tamanho do bordado (cm)']
];

function validarPedidoPortal(subtitulo, itens) {
  if (!String(subtitulo ?? '').trim()) return 'Indique o título do pedido.';
  if (!Array.isArray(itens) || !itens.length) return 'Indique pelo menos um produto.';
  for (let n = 0; n < itens.length; n++) {
    const falta = REGRA_CAMPOS_PRODUTO.find(([campo]) => !String(itens[n]?.[campo] ?? '').trim());
    if (falta) return `Produto ${n + 1}: indique ${falta[1]}.`;
  }
  return null;
}

// Uma conta provisória só serve enquanto o seu pedido não estiver faturado nem cancelado
function contaProvisoriaAtiva(pedidos) {
  return (pedidos || []).some(p => p.status !== REGRA_CANCELADO && !p.faturado);
}

// Cliente normal: cancela enquanto o pedido aguarda confirmação, ou quando a Bordaveiro indicou uma data
// diferente da que pediu. Convidado: cancela enquanto aguarda o orçamento ou recusa o orçamento enviado;
// depois de o aprovar já não cancela
function podeCancelar(p, provisoria) {
  if (p.status === REGRA_PEDIDO_PORTAL) return true;
  if (provisoria) return p.status === ESTADO_ORCAMENTO_ENVIADO;
  return p.status === 'Pendente' && !!p.data_pretendida && !!p.data_entrega && p.data_entrega !== p.data_pretendida;
}

// Dia de hoje em Portugal (AAAA-MM-DD), qualquer que seja o fuso do servidor
function hojeEmLisboa(agora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(agora);
}

function dataEntregaAprovada(hoje, prazoDias) {
  const data = new Date(`${hoje}T00:00:00Z`);
  data.setUTCDate(data.getUTCDate() + Number(prazoDias));
  return data.toISOString().slice(0, 10);
}

// Preços do orçamento de um convidado: um preço e um modo de IVA por produto, pela mesma ordem dos itens
const REGRA_MODOS_IVA = ['acrescentar', 'incluido', 'sem'];

function aplicarPrecos(itens, precos) {
  const calculos = typeof require === 'function' ? require('./calculos') : globalThis;
  const lista = Array.isArray(itens) ? itens : [];
  const validos = Array.isArray(precos) && precos.length === lista.length && lista.length > 0 &&
    precos.every(p => Number(p?.preco) > 0 && REGRA_MODOS_IVA.includes(p?.modo_iva));
  if (!validos) return { erro: 'Indique o preço de todos os produtos.' };

  // Sem preco_com_iva antigo: só o modo 'incluido' o volta a pôr, senão um reenvio noutro modo mostrava o preço errado
  const comPrecos = lista.map(({ preco_com_iva, ...item }, n) => ({
    ...item,
    ...calculos.calcularItemIva(parseInt(item.quantidade) || 1, Number(precos[n].preco), precos[n].modo_iva)
  }));
  return { itens: comPrecos, valor: calculos.totaisItens(comPrecos).comIva };
}

// No browser as funções ficam globais; no Node (servidor e testes) são exportadas
if (typeof module !== 'undefined') {
  module.exports = {
    ESTADO_ORCAMENTO_ENVIADO, PRAZOS_ORCAMENTO, validarConvidado, validarPedidoPortal, contaProvisoriaAtiva,
    podeCancelar, hojeEmLisboa, dataEntregaAprovada, aplicarPrecos
  };
}
