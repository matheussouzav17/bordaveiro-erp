-- Executar uma vez no SQL Editor do Supabase
-- Contas criadas por quem pede um orçamento sem conta no portal: só entram enquanto o pedido
-- não estiver faturado nem cancelado
alter table utilizadores add column if not exists provisoria boolean not null default false;
