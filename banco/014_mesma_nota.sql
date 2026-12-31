-- A mesma nota nos dois usuários do casal: cada um continua dono da sua cópia, e a lista diz se o cônjuge já a pediu no Salus.
-- Só responde sobre um documento que a pessoa também tem: o mesmo arquivo (o código do conteúdo vai no nome) ou o mesmo número na mesma data.
create function privado.nota_no_conjuge(d public.despesas) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'situacao', x.situacao, 'data_envio', x.data_envio, 'valor', x.valor, 'descricao', x.descricao)
  from public.despesas x
  where d.dono = (select auth.uid()) and x.dono = (select privado.parceiro()) and x.situacao <> 'Não pedir'
    and (substring(x.comprovante_arquivo from '/([0-9a-f]{40})\.') = substring(d.comprovante_arquivo from '/([0-9a-f]{40})\.')
      or (x.data_despesa = d.data_despesa
        and length(ltrim(regexp_replace(d.comprovante_numero, '\D', '', 'g'), '0')) > 2
        and ltrim(regexp_replace(x.comprovante_numero, '\D', '', 'g'), '0') = ltrim(regexp_replace(d.comprovante_numero, '\D', '', 'g'), '0')))
  order by x.situacao = 'A enviar', x.id limit 1 $$;
revoke all on function privado.nota_no_conjuge(public.despesas) from public, anon;
grant execute on function privado.nota_no_conjuge(public.despesas) to authenticated;

create or replace view public.despesas_conferidas with (security_invoker = true) as
select d.*, privado.pendencias_despesa(d, r, p) as pendencias, privado.avisos_despesa(d, r) as avisos,
  privado.prazo_salus(d.data_despesa) as prazo, privado.nota_no_conjuge(d) as no_conjuge
from public.despesas d
left join public.receitas r on r.id = d.receita_id
left join public.pessoas p on p.id = d.pessoa_id;
