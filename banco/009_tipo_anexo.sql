-- Tipo do anexo escolhido à mão. Nulo = o site separa pela descrição (GRUPOS_ANEXO em app.js).
alter table public.receitas add column grupo text
  constraint receitas_grupo_check check (grupo in ('normas','imposto','carteiras','plano','clinicos','alimentacao','pessoais','outros'));

-- a mesma visão de 008, com o campo novo no fim
create or replace view public.receitas_conferidas with (security_invoker = true) as
select r.id, r.dono, r.visibilidade, r.pessoa_id, r.tipo, r.data_emissao, r.profissional, r.registro, r.itens, r.uso_continuo, r.em_nome_ok, r.legivel_ok, r.arquivo, r.observacoes, r.criado_em, r.atualizado_em,
  case when r.tipo <> 'Anexo' then privado.pendencias_receita(r)
       when r.arquivo is null then array['Anexo: falta o arquivo ou a foto'] else '{}'::text[] end as pendencias,
  case when r.tipo = 'Anexo' then null
       when r.uso_continuo and r.data_emissao is not null then (r.data_emissao + interval '12 months')::date
       when r.data_emissao is not null then r.data_emissao + 30 end as valida_ate,
  r.grupo
from public.receitas r;
