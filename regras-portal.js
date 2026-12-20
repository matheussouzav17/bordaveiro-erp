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
// Orçamento aprovado pelo convidado: só passa a pedido quando a Bordaveiro receber o pagamento
const ESTADO_AGUARDA_PAGAMENTO = 'A aguardar pagamento';
// Ficha digitalizada no telemóvel, guardada para a equipa acabar de preencher no computador
const ESTADO_RASCUNHO = 'Rascunho';
// Estados só da equipa: o cliente nunca os vê no portal e não contam como pedidos
const ESTADOS_INTERNOS = ['Orçamento', ESTADO_RASCUNHO];
// Para o Supabase: .not('status', 'in', filtroEstadosInternos())
const filtroEstadosInternos = () => `(${ESTADOS_INTERNOS.map(e => `"${e}"`).join(',')})`;
// Condições de pagamento do orçamento: [chave guardada, texto, percentagem paga no ato]
const CONDICOES_PAGAMENTO = [
  ['total', 'Pagamento total no ato', 100],
  ['50-50', '50% no ato e 50% na entrega', 50],
  ['70-30', '70% no ato e 30% na entrega', 70]
];
// Prazos de entrega (dias) que a Bordaveiro pode dar; contam a partir da oficialização (pagamento recebido)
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

// Um preço pode vir em valores separados (ex.: bordado no peito + bordado nas costas, ou vários quadros):
// o preço unitário é a soma e cada valor fica guardado em parcelas, para o PDF os mostrar.
// Devolve { preco, parcelas } ou null se algum valor faltar
function regraPrecoDe(p) {
  if (!Array.isArray(p?.parcelas)) return Number(p?.preco) > 0 ? { preco: Number(p.preco), parcelas: null } : null;
  const parcelas = p.parcelas.slice(0, 20).map(pc => ({ nome: String(pc?.nome ?? '').trim().slice(0, 40), preco: Number(pc?.preco) }));
  if (!parcelas.length || parcelas.some(pc => !(pc.preco > 0))) return null;
  return { preco: Math.round(parcelas.reduce((s, pc) => s + pc.preco, 0) * 100) / 100, parcelas };
}

function aplicarPrecos(itens, precos) {
  const calculos = typeof require === 'function' ? require('./calculos') : globalThis;
  const lista = Array.isArray(itens) ? itens : [];
  const lidos = Array.isArray(precos) ? precos.map(regraPrecoDe) : [];
  const validos = lidos.length === lista.length && lista.length > 0 &&
    lidos.every(Boolean) && precos.every(p => REGRA_MODOS_IVA.includes(p?.modo_iva));
  if (!validos) return { erro: 'Indique o preço de todos os produtos.' };

  // Sem preco_com_iva nem parcelas antigos: um reenvio noutro modo ou com um só preço mostrava valores errados
  const comPrecos = lista.map(({ preco_com_iva, parcelas, ...item }, n) => ({
    ...item,
    ...(lidos[n].parcelas && { parcelas: lidos[n].parcelas }),
    ...calculos.calcularItemIva(parseInt(item.quantidade) || 1, lidos[n].preco, precos[n].modo_iva)
  }));
  return { itens: comPrecos, valor: calculos.totaisItens(comPrecos).comIva };
}

const regraCondicao = chave => CONDICOES_PAGAMENTO.find(c => c[0] === chave);

function textoCondicao(chave) {
  return regraCondicao(chave)?.[1] || '';
}

function valorNoAto(valor, chave) {
  const percentagem = regraCondicao(chave)?.[2] ?? 100;
  return Math.round((Number(valor) || 0) * percentagem) / 100;
}

// Orçamento do convidado: preços dos produtos e, se ele não tem o quadro, a abertura do quadro como último item.
// temQuadro null (pedidos anteriores à pergunta) torna a abertura opcional. A abertura antiga é sempre
// substituída, para não ficar duplicada quando o orçamento é reenviado
const REGRA_ABERTURA = 'abertura_quadro';

function montarOrcamento(itens, precos, abertura, temQuadro) {
  const produtos = (Array.isArray(itens) ? itens : []).filter(i => i?.tipo !== REGRA_ABERTURA);
  const comAbertura = temQuadro !== true && !!abertura && !!regraPrecoDe(abertura);
  if (temQuadro === false && !comAbertura) return { erro: 'Indique o valor da abertura do quadro.' };

  return aplicarPrecos(
    comAbertura ? [...produtos, { tipo: REGRA_ABERTURA, nome: 'Abertura do quadro', quantidade: 1 }] : produtos,
    comAbertura ? [...(precos || []), abertura] : precos
  );
}

// Pagamento registado ao oficializar o pedido: o valor recebido não pode passar do total
function pagamentoOficializacao(valor, valorPago) {
  const pago = Number(valorPago);
  if (!(pago > 0) || pago > Number(valor)) return { erro: 'Indique o valor recebido (até ao total do orçamento).' };
  return { tipo_pagamento: pago >= Number(valor) ? 'Completo' : 'Parcial', valor_pago: pago };
}

// No browser as funções ficam globais; no Node (servidor e testes) são exportadas
if (typeof module !== 'undefined') {
  module.exports = {
    ESTADO_ORCAMENTO_ENVIADO, ESTADO_AGUARDA_PAGAMENTO, ESTADO_RASCUNHO, ESTADOS_INTERNOS, filtroEstadosInternos, CONDICOES_PAGAMENTO, PRAZOS_ORCAMENTO, textoCondicao,
    valorNoAto, montarOrcamento, pagamentoOficializacao, validarConvidado, validarPedidoPortal, contaProvisoriaAtiva,
    podeCancelar, hojeEmLisboa, dataEntregaAprovada, aplicarPrecos
  };
}
