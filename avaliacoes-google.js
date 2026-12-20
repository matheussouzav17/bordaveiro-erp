// ============================================================================
// BORDAVEIRO - AVALIAÇÕES DO GOOGLE PARA O SITE
// Vai buscar a nota e as avaliações à Google Places API (New). Chave e Place ID no .env:
//   GOOGLE_PLACES_KEY=chave-da-google-cloud   GOOGLE_PLACE_ID=id-do-lugar-no-google
// A Google devolve no máximo 5 avaliações; guardamos a resposta 6 horas para poupar pedidos (e custos).
// ============================================================================

const VALIDADE_CACHE = 6 * 60 * 60 * 1000;
const CAMPOS = 'rating,userRatingCount,reviews,googleMapsUri';

// Converte a resposta da Google no formato que o site usa (testado com `npm test`)
function resumirAvaliacoes(g) {
  return {
    nota: typeof g.rating === 'number' ? g.rating : null,
    total: g.userRatingCount || 0,
    link: g.googleMapsUri || null,
    avaliacoes: (g.reviews || []).map(a => ({
      autor: (a.authorAttribution && a.authorAttribution.displayName) || 'Cliente Google',
      perfil: (a.authorAttribution && a.authorAttribution.uri) || null,
      foto: (a.authorAttribution && a.authorAttribution.photoUri) || null,
      nota: a.rating || 0,
      texto: (a.text && a.text.text) || (a.originalText && a.originalText.text) || '',
      quando: a.relativePublishTimeDescription || '',
      data: a.publishTime || null
    }))
  };
}

// Cria o handler da rota; `obter` é o fetch (trocável nos testes)
function rotaAvaliacoes({ chave, lugar, obter = fetch, agora = Date.now }) {
  let cache = { em: 0, dados: null };
  return async (req, res) => {
    if (!chave || !lugar) return res.status(503).json({ erro: 'As avaliações do Google ainda não estão configuradas.' });
    if (cache.dados && agora() - cache.em < VALIDADE_CACHE) return res.json(cache.dados);
    try {
      const r = await obter(`https://places.googleapis.com/v1/places/${encodeURIComponent(lugar)}?languageCode=pt`, {
        headers: { 'X-Goog-Api-Key': chave, 'X-Goog-FieldMask': CAMPOS }
      });
      if (!r.ok) throw new Error('a Google respondeu ' + r.status);
      cache = { em: agora(), dados: resumirAvaliacoes(await r.json()) };
      res.json(cache.dados);
    } catch (e) {
      console.error('Avaliações do Google:', e.message);
      // Se a Google falhar, mostra as últimas que tivemos em vez de nada
      if (cache.dados) return res.json(cache.dados);
      res.status(502).json({ erro: 'Não foi possível obter as avaliações do Google.' });
    }
  };
}

module.exports = { resumirAvaliacoes, rotaAvaliacoes, VALIDADE_CACHE };
