// ============================================================================
// BORDAVEIRO - QUE PÁGINA ABRE NA RAIZ (/) DE CADA DOMÍNIO
// Nos domínios do site (bordaveiro.pt) a raiz abre o site institucional; nos outros
// (ex.: bordaveiro-erp.onrender.com, localhost) continua a abrir o painel da equipa.
// A lista pode ser trocada no .env: SITE_DOMINIOS=bordaveiro.pt,www.bordaveiro.pt
// ============================================================================

const DOMINIOS_SITE_PADRAO = ['bordaveiro.pt', 'www.bordaveiro.pt'];

// Lê a lista do .env (separada por vírgulas); sem valor usa a lista padrão
function dominiosDoSite(valor) {
  const lista = String(valor || '').split(',').map(d => d.trim().toLowerCase()).filter(Boolean);
  return lista.length ? lista : DOMINIOS_SITE_PADRAO;
}

// true se o host do pedido é um domínio do site (ignora maiúsculas, a porta e o ponto final)
function ehDominioDoSite(host, dominios = DOMINIOS_SITE_PADRAO) {
  if (!host) return false;
  const nome = String(host).toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  return dominios.includes(nome);
}

module.exports = { DOMINIOS_SITE_PADRAO, dominiosDoSite, ehDominioDoSite };
