-- Atalhos da tela inicial, na ordem escolhida por cada usuário. Nulo = conjunto padrão do site.
alter table public.perfis add column atalhos text[] check (cardinality(atalhos) <= 20);
