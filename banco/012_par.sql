-- Receita e nota fiscal formam um conjunto. A nota já cobra a receita; agora a receita marcada "para ressarcimento" cobra a nota.
alter table public.receitas add column ressarcir boolean not null default false;

create or replace view public.receitas_conferidas with (security_invoker = true) as
select r.id, r.dono, r.visibilidade, r.pessoa_id, r.tipo, r.data_emissao, r.profissional, r.registro, r.itens, r.uso_continuo, r.em_nome_ok, r.legivel_ok, r.arquivo, r.observacoes, r.criado_em, r.atualizado_em,
  case when r.tipo <> 'Anexo' then privado.pendencias_receita(r)
         -- só para o dono: quem vê a receita compartilhada pode não ver a nota
         || case when r.ressarcir and r.dono = (select auth.uid()) and not exists (select 1 from public.despesas d where d.receita_id = r.id)
              then array['Falta a nota fiscal'] else '{}'::text[] end
       when r.arquivo is null then array['Anexo: falta o arquivo ou a foto'] else '{}'::text[] end as pendencias,
  case when r.tipo = 'Anexo' then null
       when r.uso_continuo and r.data_emissao is not null then (r.data_emissao + interval '12 months')::date
       when r.data_emissao is not null then r.data_emissao + 30 end as valida_ate,
  r.grupo, r.ressarcir
from public.receitas r;
