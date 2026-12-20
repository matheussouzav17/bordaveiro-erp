// Correr com: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resumirAvaliacoes, rotaAvaliacoes, VALIDADE_CACHE } = require('../avaliacoes-google');

const respostaGoogle = {
  rating: 4.8, userRatingCount: 37, googleMapsUri: 'https://maps.google.com/?cid=1',
  reviews: [{
    rating: 5, relativePublishTimeDescription: 'há 2 semanas', publishTime: '2026-12-01T10:00:00Z',
    text: { text: 'Bordado impecável.' },
    authorAttribution: { displayName: 'Ana', uri: 'https://www.google.com/maps/contrib/1', photoUri: 'https://lh3.googleusercontent.com/a' }
  }, { rating: 4, originalText: { text: 'Good work' } }]
};

// Resposta falsa do Express: guarda o estado e o JSON enviados
const resposta = () => {
  const r = { codigo: 200, corpo: null };
  r.status = c => { r.codigo = c; return r; };
  r.json = j => { r.corpo = j; return r; };
  return r;
};

test('resumirAvaliacoes converte a resposta da Google', () => {
  const d = resumirAvaliacoes(respostaGoogle);
  assert.equal(d.nota, 4.8);
  assert.equal(d.total, 37);
  assert.equal(d.avaliacoes.length, 2);
  assert.deepEqual(d.avaliacoes[0], {
    autor: 'Ana', perfil: 'https://www.google.com/maps/contrib/1', foto: 'https://lh3.googleusercontent.com/a',
    nota: 5, texto: 'Bordado impecável.', quando: 'há 2 semanas', data: '2026-12-01T10:00:00Z'
  });
  assert.equal(d.avaliacoes[1].autor, 'Cliente Google');
  assert.equal(d.avaliacoes[1].texto, 'Good work');
});

test('resumirAvaliacoes aceita um lugar sem avaliações', () => {
  assert.deepEqual(resumirAvaliacoes({}), { nota: null, total: 0, link: null, avaliacoes: [] });
});

test('sem chave ou Place ID responde 503 sem chamar a Google', async () => {
  let chamadas = 0;
  const r = resposta();
  await rotaAvaliacoes({ chave: '', lugar: 'x', obter: async () => { chamadas++; } })({}, r);
  assert.equal(r.codigo, 503);
  assert.equal(chamadas, 0);
});

test('guarda a resposta em cache e volta a pedir depois de 6 horas', async () => {
  let chamadas = 0, t = 1000;
  const obter = async () => { chamadas++; return { ok: true, json: async () => respostaGoogle }; };
  const rota = rotaAvaliacoes({ chave: 'k', lugar: 'p', obter, agora: () => t });
  await rota({}, resposta());
  await rota({}, resposta());
  assert.equal(chamadas, 1);
  t += VALIDADE_CACHE + 1;
  const r = resposta();
  await rota({}, r);
  assert.equal(chamadas, 2);
  assert.equal(r.corpo.nota, 4.8);
});

test('se a Google falhar devolve a última resposta guardada, ou 502 se não houver', async () => {
  let falhar = false, t = 0;
  const obter = async () => falhar ? { ok: false, status: 500 } : { ok: true, json: async () => respostaGoogle };
  const rota = rotaAvaliacoes({ chave: 'k', lugar: 'p', obter, agora: () => t });
  await rota({}, resposta());
  falhar = true; t += VALIDADE_CACHE + 1;
  const r = resposta();
  await rota({}, r);
  assert.equal(r.codigo, 200);
  assert.equal(r.corpo.total, 37);

  const r2 = resposta();
  await rotaAvaliacoes({ chave: 'k', lugar: 'p', obter: async () => ({ ok: false, status: 403 }) })({}, r2);
  assert.equal(r2.codigo, 502);
});
