-- Executar uma vez no SQL Editor do Supabase
-- Orçamento de convidado: prazo de entrega em dias (7, 10, 15, 20 ou 30) e o dia em que foi aprovado
-- (a data de entrega conta a partir da aprovação)
alter table pedidos add column if not exists prazo_dias integer;
alter table pedidos add column if not exists data_aprovacao date;
