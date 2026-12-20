// Correr com: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ESTADO_RASCUNHO, ESTADOS_INTERNOS, filtroEstadosInternos } = require('../regras-portal');
const { itemComDados, erroConfirmarRascunho } = require('../ficha');

test('o rascunho é um estado interno, como o orçamento', () => {
    assert.equal(ESTADO_RASCUNHO, 'Rascunho');
    assert.deepEqual(ESTADOS_INTERNOS, ['Orçamento', 'Rascunho']);
});

test('filtro do Supabase para esconder os estados internos do portal', () => {
    assert.equal(filtroEstadosInternos(), '("Orçamento","Rascunho")');
});

test('uma linha tem dados com nome, preço, local, letra ou cor da linha', () => {
    assert.equal(itemComDados({ nome: 'Polo' }), true);
    assert.equal(itemComDados({ sem_iva: 5 }), true);
    assert.equal(itemComDados({ local: 'peito' }), true);
    assert.equal(itemComDados({ letra: '5' }), true);
    assert.equal(itemComDados({ codigos: '1672' }), true);
    assert.equal(itemComDados({ nome: '', sem_iva: 0, local: '', letra: '', codigos: '' }), false);
});

test('confirmar rascunho: todas as linhas com dados precisam de nome', () => {
    assert.equal(erroConfirmarRascunho([{ nome: 'Polo', local: 'peito' }, { nome: '', local: '', codigos: '' }]), '');
    assert.equal(erroConfirmarRascunho([{ nome: 'Polo' }, { nome: '', codigos: 'dourado 1672' }]),
        'O produto 2 ainda não tem nome. Abra "Editar" e preencha o nome do produto antes de confirmar.');
    assert.equal(erroConfirmarRascunho([{ nome: '', sem_iva: 10 }]),
        'O produto 1 ainda não tem nome. Abra "Editar" e preencha o nome do produto antes de confirmar.');
    assert.equal(erroConfirmarRascunho([]), 'O rascunho não tem produtos. Abra "Editar" e acrescente pelo menos um.');
    assert.equal(erroConfirmarRascunho(null), 'O rascunho não tem produtos. Abra "Editar" e acrescente pelo menos um.');
});
