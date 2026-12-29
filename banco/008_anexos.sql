-- Anexos vários: documento guardado só para consulta (tipo "Anexo" em receitas).
-- Não cobra dados de receita, mas também não vale como receita de uma despesa.
alter table public.receitas drop constraint receitas_tipo_check;
alter table public.receitas add constraint receitas_tipo_check check (tipo in ('Receita','Laudo','Requisição','Anexo'));

create or replace function privado.pendencias_receita(r public.receitas) returns text[] language plpgsql stable set search_path = '' as $$
declare f text[] := '{}';
begin
  if r.tipo = 'Anexo' then return array['Receita: o documento ligado é um anexo, não uma receita']; end if;
  if r.pessoa_id is null then f := f || 'Receita: informar para quem é'::text; end if;
  if r.data_emissao is null then f := f || 'Receita: falta a data de emissão'::text;
  elsif r.data_emissao > privado.hoje() then f := f || 'Receita: data de emissão no futuro'::text; end if;
  if coalesce(btrim(r.profissional),'') = '' then f := f || 'Receita: falta o nome do profissional'::text; end if;
  if coalesce(btrim(r.registro),'') = '' then f := f || 'Receita: falta o CRM ou CRO'::text; end if;
  if coalesce(btrim(r.itens),'') = '' then f := f || 'Receita: falta o que foi prescrito'::text; end if;
  if not r.em_nome_ok then f := f || 'Receita: conferir se está em nome do paciente'::text; end if;
  if not r.legivel_ok then f := f || 'Receita: conferir se está legível'::text; end if;
  if r.arquivo is null then f := f || 'Receita: anexar o arquivo ou a foto'::text; end if;
  return f;
end $$;

create or replace view public.receitas_conferidas with (security_invoker = true) as
select r.*,
  case when r.tipo <> 'Anexo' then privado.pendencias_receita(r)
       when r.arquivo is null then array['Anexo: falta o arquivo ou a foto'] else '{}'::text[] end as pendencias,
  case when r.tipo = 'Anexo' then null
       when r.uso_continuo and r.data_emissao is not null then (r.data_emissao + interval '12 months')::date
       when r.data_emissao is not null then r.data_emissao + 30 end as valida_ate
from public.receitas r;
