-- Executar uma vez no SQL Editor do Supabase
-- Orçamento de convidado: se o cliente já tem o quadro (programação do bordado), a condição de pagamento
-- (total, 50-50 ou 70-30) e o dia em que a Bordaveiro oficializou o pedido depois de receber o pagamento
alter table pedidos add column if not exists tem_quadro boolean;
alter table pedidos add column if not exists condicao_pagamento text;
alter table pedidos add column if not exists data_oficializacao date;
