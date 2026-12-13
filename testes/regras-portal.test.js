// Correr com: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
    validarConvidado, contaProvisoriaAtiva, podeCancelar, validarPedidoPortal, hojeEmLisboa,
    dataEntregaAprovada, aplicarPrecos, PRAZOS_ORCAMENTO, ESTADO_ORCAMENTO_ENVIADO,
    ESTADO_AGUARDA_PAGAMENTO, CONDICOES_PAGAMENTO, textoCondicao, valorNoAto, montarOrcamento, pagamentoOficializacao
} = require('../regras-portal');

const base = { nome: ' Ana Silva ', email: ' ana@exemplo.pt ', telefone: ' 912345678 ', senha: '12345678', nif: '123456789' };

test('convidado válido devolve os dados sem espaços nas pontas', () => {
    assert.deepEqual(validarConvidado(base), {
        dados: { nome: 'Ana Silva', email: 'ana@exemplo.pt', telefone: '912345678', senha: '12345678', nif: '123456789' }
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
    assert.equal(podeCancelar(novaData, false), true);
    assert.equal(podeCancelar({ status: ESTADO_ORCAMENTO_ENVIADO }, true), true);
    assert.equal(podeCancelar({ status: ESTADO_ORCAMENTO_ENVIADO }, false), false);
    assert.equal(podeCancelar(mesmaData, true), false);
    assert.equal(podeCancelar({ status: 'Concluído', data_entrega: '2027-01-10' }, true), false);
});

test('NIF do convidado: 9 dígitos, espaços ignorados', () => {
    assert.equal(validarConvidado({ ...base, nif: '123 456 789' }).dados.nif, '123456789');
    assert.deepEqual(validarConvidado({ ...base, nif: '12345' }), { erro: 'Indique um NIF válido (9 dígitos).' });
    const { nif, ...semNif } = base;
    assert.deepEqual(validarConvidado(semNif), { erro: 'Indique um NIF válido (9 dígitos).' });
});

const item = { nome: 'Polo', cor: 'Preto', tamanhos: '2 M', local: 'Peito', tamanho_bordado: '8 × 5' };

test('pedido do portal: título e campos obrigatórios de cada produto', () => {
    assert.equal(validarPedidoPortal('Fardas', [item]), null);
    assert.equal(validarPedidoPortal('Fardas', [{ ...item, tamanhos: '3 Único' }]), null);
    assert.equal(validarPedidoPortal('', [item]), 'Indique o título do pedido.');
    assert.equal(validarPedidoPortal('Fardas', []), 'Indique pelo menos um produto.');
    assert.equal(validarPedidoPortal('Fardas', [item, { ...item, cor: '' }]), 'Produto 2: indique a cor do artigo.');
    assert.equal(validarPedidoPortal('Fardas', [{ ...item, tamanhos: '' }]), 'Produto 1: indique os tamanhos.');
    assert.equal(validarPedidoPortal('Fardas', [{ ...item, local: '' }]), 'Produto 1: indique o local do bordado.');
    assert.equal(validarPedidoPortal('Fardas', [{ ...item, tamanho_bordado: '' }]), 'Produto 1: indique o tamanho do bordado (cm).');
    assert.equal(validarPedidoPortal('Fardas', [{ ...item, nome: '' }]), 'Produto 1: indique o nome.');
});

test('hoje em Lisboa: verão UTC+1, inverno UTC+0', () => {
    assert.equal(hojeEmLisboa(new Date('2026-07-01T23:30:00Z')), '2026-07-02');
    assert.equal(hojeEmLisboa(new Date('2026-12-13T23:30:00Z')), '2026-12-13');
});

test('data de entrega: dia da aprovação mais o prazo', () => {
    assert.deepEqual(PRAZOS_ORCAMENTO, [7, 10, 15, 20, 30]);
    assert.equal(dataEntregaAprovada('2026-12-13', 7), '2026-12-20');
    assert.equal(dataEntregaAprovada('2026-12-28', 10), '2027-01-07');
});

test('preços do orçamento: total com IVA e erros', () => {
    const itens = [{ nome: 'Polo', quantidade: 2 }, { nome: 'Boné', quantidade: 1 }];
    const r = aplicarPrecos(itens, [{ preco: 10, modo_iva: 'acrescentar' }, { preco: 12.3, modo_iva: 'incluido' }]);
    assert.equal(r.valor, 36.9);
    assert.equal(r.itens[0].com_iva, 24.6);
    assert.equal(r.itens[1].modo_iva, 'incluido');
    assert.equal(r.itens[0].nome, 'Polo');
    const erro = { erro: 'Indique o preço de todos os produtos.' };
    assert.deepEqual(aplicarPrecos(itens, [{ preco: 10, modo_iva: 'acrescentar' }]), erro);
    assert.deepEqual(aplicarPrecos(itens, [{ preco: 10, modo_iva: 'acrescentar' }, { preco: 0, modo_iva: 'sem' }]), erro);
    assert.deepEqual(aplicarPrecos(itens, [{ preco: 10, modo_iva: 'acrescentar' }, { preco: 5, modo_iva: 'outro' }]), erro);
});

test('reenviar orçamento: o preço com IVA antigo não fica no produto quando o modo muda', () => {
    const enviado = aplicarPrecos([{ nome: 'Boné', quantidade: 1 }], [{ preco: 12.3, modo_iva: 'incluido' }]).itens;
    const reenviado = aplicarPrecos(enviado, [{ preco: 10, modo_iva: 'acrescentar' }]).itens[0];
    assert.equal('preco_com_iva' in reenviado, false);
    assert.equal(reenviado.preco, 10);
    assert.equal(reenviado.com_iva, 12.3);
});

test('condição de pagamento: texto e valor no ato', () => {
    assert.deepEqual(CONDICOES_PAGAMENTO.map(c => c[0]), ['total', '50-50', '70-30']);
    assert.equal(valorNoAto(149, '50-50'), 74.5);
    assert.equal(valorNoAto(100, '70-30'), 70);
    assert.equal(valorNoAto(99.99, 'total'), 99.99);
    assert.equal(textoCondicao('70-30'), '70% no ato e 30% na entrega');
    assert.equal(textoCondicao('x'), '');
});

test('orçamento com abertura do quadro: obrigatória sem quadro, sem duplicar ao reenviar', () => {
    const itens = [{ nome: 'Polo', quantidade: 2 }];
    const precos = [{ preco: 10, modo_iva: 'acrescentar' }];
    const abertura = { preco: 50, modo_iva: 'acrescentar' };
    const r = montarOrcamento(itens, precos, abertura, false);
    assert.equal(r.itens.length, 2);
    assert.equal(r.itens[1].tipo, 'abertura_quadro');
    assert.equal(r.itens[1].nome, 'Abertura do quadro');
    assert.equal(r.valor, 86.1);
    assert.equal(montarOrcamento(r.itens, precos, abertura, false).itens.length, 2);
    assert.deepEqual(montarOrcamento(itens, precos, null, false), { erro: 'Indique o valor da abertura do quadro.' });
    assert.equal(montarOrcamento(itens, precos, abertura, true).itens.length, 1);
    assert.equal(montarOrcamento(itens, precos, null, null).itens.length, 1);
});

test('oficializar: pagamento completo ou parcial, nunca acima do total', () => {
    assert.deepEqual(pagamentoOficializacao(100, 100), { tipo_pagamento: 'Completo', valor_pago: 100 });
    assert.deepEqual(pagamentoOficializacao(100, 50), { tipo_pagamento: 'Parcial', valor_pago: 50 });
    const erro = { erro: 'Indique o valor recebido (até ao total do orçamento).' };
    assert.deepEqual(pagamentoOficializacao(100, 0), erro);
    assert.deepEqual(pagamentoOficializacao(100, 120), erro);
});

test('convidado não cancela depois de aprovar (a aguardar pagamento)', () => {
    assert.equal(ESTADO_AGUARDA_PAGAMENTO, 'A aguardar pagamento');
    assert.equal(podeCancelar({ status: ESTADO_AGUARDA_PAGAMENTO }, true), false);
});

test('valores separados num produto (ex.: peito + costas): o preço é a soma e cada valor fica guardado', () => {
    const itens = [{ nome: 'Polo', quantidade: 2 }];
    const r = aplicarPrecos(itens, [{ modo_iva: 'acrescentar', parcelas: [{ nome: ' Bordado peito ', preco: 5 }, { nome: '', preco: 8 }] }]);
    assert.equal(r.itens[0].preco, 13);
    assert.equal(r.itens[0].sem_iva, 26);
    assert.equal(r.valor, 31.98);
    assert.deepEqual(r.itens[0].parcelas, [{ nome: 'Bordado peito', preco: 5 }, { nome: '', preco: 8 }]);
    // reenviar com um só preço tira os valores separados antigos
    assert.equal('parcelas' in aplicarPrecos(r.itens, [{ preco: 10, modo_iva: 'acrescentar' }]).itens[0], false);
    const erro = { erro: 'Indique o preço de todos os produtos.' };
    assert.deepEqual(aplicarPrecos(itens, [{ modo_iva: 'acrescentar', parcelas: [{ nome: 'Peito', preco: 5 }, { nome: 'Costas', preco: 0 }] }]), erro);
    assert.deepEqual(aplicarPrecos(itens, [{ modo_iva: 'acrescentar', parcelas: [] }]), erro);
});

test('mais de um quadro: a abertura do quadro soma os quadros', () => {
    const r = montarOrcamento([{ nome: 'Polo', quantidade: 1 }], [{ preco: 10, modo_iva: 'sem' }],
        { modo_iva: 'sem', parcelas: [{ nome: 'Quadro peito', preco: 20 }, { nome: 'Quadro costas', preco: 25 }] }, false);
    assert.equal(r.itens[1].tipo, 'abertura_quadro');
    assert.equal(r.itens[1].preco, 45);
    assert.equal(r.itens[1].parcelas.length, 2);
    assert.equal(r.valor, 55);
});
