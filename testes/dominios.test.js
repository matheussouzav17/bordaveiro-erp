// Correr com: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DOMINIOS_SITE_PADRAO, dominiosDoSite, ehDominioDoSite } = require('../dominios');

test('bordaveiro.pt e www.bordaveiro.pt abrem o site', () => {
  assert.equal(ehDominioDoSite('bordaveiro.pt'), true);
  assert.equal(ehDominioDoSite('www.bordaveiro.pt'), true);
  assert.equal(ehDominioDoSite('WWW.Bordaveiro.PT'), true);
  assert.equal(ehDominioDoSite('bordaveiro.pt:443'), true);
  assert.equal(ehDominioDoSite('www.bordaveiro.pt.'), true);
});

test('o endereço do Render e localhost continuam com o painel da equipa', () => {
  assert.equal(ehDominioDoSite('bordaveiro-erp.onrender.com'), false);
  assert.equal(ehDominioDoSite('localhost'), false);
  assert.equal(ehDominioDoSite('localhost:3000'), false);
  assert.equal(ehDominioDoSite(''), false);
  assert.equal(ehDominioDoSite(undefined), false);
});

test('um domínio parecido não é confundido com o do site', () => {
  assert.equal(ehDominioDoSite('bordaveiro.pt.exemplo.com'), false);
  assert.equal(ehDominioDoSite('falso-bordaveiro.pt'), false);
});

test('SITE_DOMINIOS no .env troca a lista; vazio usa a padrão', () => {
  assert.deepEqual(dominiosDoSite(''), DOMINIOS_SITE_PADRAO);
  assert.deepEqual(dominiosDoSite(undefined), DOMINIOS_SITE_PADRAO);
  const lista = dominiosDoSite(' Bordaveiro.com , www.bordaveiro.com ,');
  assert.deepEqual(lista, ['bordaveiro.com', 'www.bordaveiro.com']);
  assert.equal(ehDominioDoSite('www.bordaveiro.com', lista), true);
  assert.equal(ehDominioDoSite('bordaveiro.pt', lista), false);
});
