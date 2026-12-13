// Regras do portal sem acesso à base de dados (testadas com `npm test`)

const ESTADO_PEDIDO_PORTAL = 'Pedido Cliente';
const ESTADO_CANCELADO = 'Cancelado';
const MIN_SENHA = 8;

const limpo = (valor, max) => String(valor ?? '').trim().slice(0, max);

// Dados de quem pede um orçamento sem conta. A data nunca é aceite: é sempre a Bordaveiro que a indica
function validarConvidado(body = {}) {
  const nome = limpo(body.nome, 200);
  const email = limpo(body.email, 200);
  const telefone = limpo(body.telefone, 50);
  const senha = String(body.senha ?? '');

  if (!nome) return { erro: 'Indique o seu nome.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { erro: 'Indique um email válido.' };
  if (!telefone) return { erro: 'Indique o seu telefone.' };
  if (senha.length < MIN_SENHA) return { erro: `A palavra-passe tem de ter pelo menos ${MIN_SENHA} caracteres.` };
  return { dados: { nome, email, telefone, senha } };
}

// Uma conta provisória só serve enquanto o seu pedido não estiver faturado nem cancelado
function contaProvisoriaAtiva(pedidos) {
  return (pedidos || []).some(p => p.status !== ESTADO_CANCELADO && !p.faturado);
}

// O cliente pode cancelar enquanto o pedido aguarda confirmação, ou quando a Bordaveiro
// indicou uma data de entrega diferente da que ele pediu e a nova data não lhe convém.
// Numa conta provisória o convidado não pediu data, por isso a data da Bordaveiro conta sempre como nova
function podeCancelar(p, provisoria) {
  if (p.status === ESTADO_PEDIDO_PORTAL) return true;
  if (p.status !== 'Pendente') return false;
  if (provisoria) return true;
  return !!p.data_pretendida && !!p.data_entrega && p.data_entrega !== p.data_pretendida;
}

module.exports = { validarConvidado, contaProvisoriaAtiva, podeCancelar };
