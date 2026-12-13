// Correr com: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validarConvidado, contaProvisoriaAtiva, podeCancelar } = require('../regras-portal');

const base = { nome: ' Ana Silva ', email: ' ana@exemplo.pt ', telefone: ' 912345678 ', senha: '12345678' };

test('convidado válido devolve os dados sem espaços nas pontas', () => {
    assert.deepEqual(validarConvidado(base), {
        dados: { nome: 'Ana Silva', email: 'ana@exemplo.pt', telefone: '912345678', senha: '12345678' }
    });
});

test('convidado sem nome, email, telefone ou com senha curta dá erro', () => {
    assert.deepEqual(validarConvidado({ ...base, nome: '  ' }), { erro: 'Indique o seu nome.' });
    assert.deepEqual(validarConvidado({ ...base, email: 'ana@' }), { erro: 'Indique um email válido.' });
    assert.deepEqual(validarConvidado({ ...base, email: '' }), { erro: 'Indique um email válido.' });
    assert.deepEqual(validarConvidado({ ...base, telefone: '' }), { erro: 'Indique o seu telefone.' });
    assert.deepEqual(validarConvidado({ ...base, senha: '1234567' }), { erro: 'A palavra-passe tem de ter pelo menos 8 caracteres.' });
});

test('o convidado não consegue indicar data', () => {
    const { dados } = validarConvidado({ ...base, data_pretendida: '2027-01-01' });
    assert.equal('data_pretendida' in dados, false);
});

test('conta provisória ativa enquanto o pedido não estiver faturado nem cancelado', () => {
    assert.equal(contaProvisoriaAtiva([{ status: 'Pedido Cliente', faturado: false }]), true);
    assert.equal(contaProvisoriaAtiva([{ status: 'Concluído', faturado: false }]), true);
    assert.equal(contaProvisoriaAtiva([{ status: 'Pendente', faturado: true }]), false);
    assert.equal(contaProvisoriaAtiva([{ status: 'Cancelado', faturado: false }]), false);
    assert.equal(contaProvisoriaAtiva([]), false);
});

test('cancelar: regra normal e conta provisória', () => {
    const mesmaData = { status: 'Pendente', data_pretendida: '2027-01-10', data_entrega: '2027-01-10' };
    const novaData = { status: 'Pendente', data_pretendida: '2027-01-10', data_entrega: '2027-01-20' };
    assert.equal(podeCancelar({ status: 'Pedido Cliente' }, false), true);
    assert.equal(podeCancelar({ status: 'Pedido Cliente' }, true), true);
    assert.equal(podeCancelar(mesmaData, false), false);
    assert.equal(podeCancelar(mesmaData, true), true);
    assert.equal(podeCancelar(novaData, false), true);
    assert.equal(podeCancelar({ status: 'Concluído', data_entrega: '2027-01-10' }, true), false);
});
