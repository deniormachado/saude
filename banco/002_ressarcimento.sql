-- Módulo financeiro: receitas, despesas e ressarcimento pelo Salus (auxílio-saúde do TJRS).
-- Fonte das regras: Ato 046/2021-P com as alterações dos Atos 068/2024-P, 042/2025-P e 126/2026-P.
-- As pendências são calculadas aqui (e não no site), para a regra ficar num lugar só.

create table public.receitas (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibilidade text not null default 'eu' check (visibilidade in ('eu','casal')),
  pessoa_id bigint,
  tipo text not null default 'Receita' check (tipo in ('Receita','Laudo','Requisição')),
  data_emissao date,
  profissional text,
  registro text,                               -- CRM / CRO
  itens text,                                  -- remédios, vacina, exame ou procedimento indicado
  uso_continuo boolean not null default false, -- indica expressamente tratamento por tempo indeterminado
  em_nome_ok boolean not null default false,
  legivel_ok boolean not null default false,
  arquivo text,
  observacoes text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  unique (id, dono),
  foreign key (pessoa_id, dono) references public.pessoas (id, dono)
);
create index receitas_dono on public.receitas (dono);
create index receitas_pessoa on public.receitas (pessoa_id, dono);

create table public.despesas (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibilidade text not null default 'eu' check (visibilidade in ('eu','casal')),
  pessoa_id bigint,
  categoria text not null check (categoria in ('Medicamento','Vacina','Consulta médica','Psicoterapia',
    'Exame laboratorial','Procedimento ambulatorial','Serviço hospitalar','Coparticipação')),
  descricao text not null check (btrim(descricao) <> ''),
  fornecedor text,
  data_despesa date,                           -- data da nota, recibo ou boleto
  valor numeric(12,2) check (valor > 0),
  comprovante_tipo text check (comprovante_tipo in ('Nota fiscal','Receita Saúde','Boleto ou extrato')),
  comprovante_numero text,
  comprovante_arquivo text,
  pagamento_arquivo text,                      -- comprovante de pagamento (coparticipação)
  cpf_ok boolean not null default false,       -- documento com o CPF do titular ou dependente
  exclusiva_ok boolean not null default false, -- nota só com os medicamentos prescritos
  servico_ok boolean not null default false,   -- documento especifica o serviço prestado
  requisitos_ok boolean not null default false,-- no Brasil, sem fim estético, não pago pelo plano, com Anvisa
  receita_id bigint,
  agenda_id bigint,
  situacao text not null default 'A enviar' check (situacao in ('A enviar','Enviada','Devolvida','Aprovada','Paga','Indeferida','Não pedir')),
  data_envio date,
  valor_pago numeric(12,2) check (valor_pago >= 0),
  data_pagamento date,
  observacoes text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  foreign key (pessoa_id, dono) references public.pessoas (id, dono),
  foreign key (receita_id, dono) references public.receitas (id, dono),
  foreign key (agenda_id, dono) references public.agenda (id, dono) on delete set null (agenda_id)
);
create index despesas_dono on public.despesas (dono, data_despesa);
create index despesas_pessoa on public.despesas (pessoa_id, dono);
create index despesas_receita on public.despesas (receita_id, dono);
create index despesas_agenda on public.despesas (agenda_id, dono);

-- limite mensal informado pelo Salus ("Total mensal autorizado") e o que já vai para o plano de saúde
create table public.limites_salus (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  desde date not null check (extract(day from desde) = 1),
  limite_mensal numeric(12,2) not null check (limite_mensal >= 0),
  mensalidades numeric(12,2) not null default 0 check (mensalidades >= 0),
  unique (dono, desde)
);

create trigger carimbo before update on public.receitas for each row execute function privado.carimbar();
create trigger carimbo before update on public.despesas for each row execute function privado.carimbar();

-- ---------- conferência ----------
create function privado.hoje() returns date language sql stable set search_path = '' as
$$ select (now() at time zone 'America/Sao_Paulo')::date $$;

create function privado.prazo_salus(d date) returns date language sql immutable set search_path = '' as
$$ select make_date(extract(year from d)::int + 1, 1, 31) $$;

-- o que falta para a receita (ou laudo/requisição) estar completa
create function privado.pendencias_receita(r public.receitas) returns text[] language plpgsql stable set search_path = '' as $$
declare f text[] := '{}';
begin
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

create function privado.pendencias_despesa(d public.despesas, r public.receitas, p public.pessoas) returns text[]
language plpgsql stable set search_path = '' as $$
declare
  f text[] := '{}';
  direta boolean := d.categoria in ('Consulta médica','Psicoterapia');
  copart boolean := d.categoria = 'Coparticipação';
  dif int;
begin
  if d.situacao = 'Não pedir' then return f; end if;

  if d.pessoa_id is null then f := f || 'Informar o beneficiário'::text;
  elsif p.id is not null and p.salus = 'nao' then
    f := f || (p.nome || ' não está como titular nem dependente no Salus'); end if;
  if d.valor is null then f := f || 'Falta o valor pago'::text; end if;
  if coalesce(btrim(d.fornecedor),'') = '' then f := f || 'Falta quem emitiu o documento'::text; end if;

  if d.data_despesa is null then f := f || 'Falta a data do documento fiscal'::text;
  else
    if d.data_despesa > privado.hoje() then f := f || 'Data do documento fiscal no futuro'::text; end if;
    if direta and d.data_despesa < date '2026-10-01' then
      f := f || 'Consulta e psicoterapia só são reembolsadas a partir de outubro/2026'::text; end if;
    if d.categoria = 'Medicamento' and d.data_despesa < date '2025-05-01' then
      f := f || 'Medicamento só é reembolsado a partir de maio/2025'::text; end if;
    if d.situacao = 'A enviar' and privado.hoje() > privado.prazo_salus(d.data_despesa) then
      f := f || ('Prazo encerrado em ' || to_char(privado.prazo_salus(d.data_despesa),'DD/MM/YYYY')); end if;
  end if;

  -- documento fiscal
  if copart then
    if d.comprovante_arquivo is null then f := f || 'Anexar o boleto ou extrato com o valor discriminado'::text; end if;
    if d.pagamento_arquivo is null and d.comprovante_tipo is distinct from 'Nota fiscal' then
      f := f || 'Anexar o comprovante de pagamento'::text; end if;
  else
    if d.comprovante_tipo is null then
      f := f || (case when direta then 'Informar o documento: nota fiscal ou Receita Saúde' else 'Falta a nota fiscal' end);
    elsif direta and d.comprovante_tipo = 'Boleto ou extrato' then
      f := f || 'Só vale nota fiscal ou Receita Saúde'::text;
    elsif not direta and d.comprovante_tipo <> 'Nota fiscal' then
      f := f || 'Só vale nota fiscal'::text; end if;
    if coalesce(btrim(d.comprovante_numero),'') = '' then f := f || 'Falta o número do documento fiscal'::text; end if;
    if d.comprovante_arquivo is null then f := f || 'Anexar o documento fiscal'::text; end if;
    if not d.cpf_ok then f := f || 'Conferir o CPF do beneficiário no documento fiscal'::text; end if;
    if direta and not d.servico_ok then f := f || 'Conferir se o documento especifica o serviço prestado'::text; end if;
  end if;
  if not d.requisitos_ok then
    f := f || (case when d.categoria = 'Medicamento'
      then 'Confirmar: registro na Anvisa, comprado no Brasil, sem fim estético e não pago pelo plano'
      when copart then 'Confirmar: plano incluído no auxílio-saúde e sem fim estético'
      else 'Confirmar: feito no Brasil, sem fim estético e não pago pelo plano' end); end if;

  -- receita ou requisição (consulta, psicoterapia e coparticipação não exigem)
  if not direta and not copart then
    if d.receita_id is null then f := f || 'Falta a receita ou requisição'::text;
    elsif r.id is not null then
      f := f || privado.pendencias_receita(r);
      if r.pessoa_id is distinct from d.pessoa_id then f := f || 'Receita e nota são de pessoas diferentes'::text; end if;
      if r.data_emissao is not null and d.data_despesa is not null then
        dif := d.data_despesa - r.data_emissao;
        if dif < 0 then f := f || 'Nota fiscal anterior à receita'::text;
        elsif d.categoria = 'Medicamento' and dif > 30 then
          if not r.uso_continuo then f := f || ('Nota emitida ' || dif || ' dias após a receita (máximo 30)');
          elsif r.data_emissao < (d.data_despesa - interval '12 months')::date then
            f := f || 'Receita de uso contínuo com mais de 12 meses na data da nota'::text; end if;
        end if;
      end if;
    end if;
    if d.categoria = 'Medicamento' and not d.exclusiva_ok then
      f := f || 'Conferir se a nota tem só os medicamentos da receita'::text; end if;
  end if;
  return f;
end $$;

create function privado.avisos_despesa(d public.despesas, r public.receitas) returns text[] language plpgsql stable set search_path = '' as $$
declare a text[] := '{}';
begin
  if d.situacao = 'Não pedir' then return a; end if;
  if d.categoria = 'Vacina' then a := a || 'As normas do TJRS não citam vacinas: confirme com o SASS, (51) 3210-6900, em que tipo de despesa lançar'::text; end if;
  if d.categoria = 'Procedimento ambulatorial' then a := a || 'As normas falam em "serviços hospitalares": confirme o enquadramento com o SASS, (51) 3210-6900'::text; end if;
  if d.receita_id is not null and r.id is null then a := a || 'A receita não foi compartilhada com você'::text; end if;
  if d.categoria = 'Vacina' and r.data_emissao is not null and d.data_despesa - r.data_emissao > 30 then
    a := a || 'Nota mais de 30 dias depois da receita'::text; end if;
  return a;
end $$;

create view public.receitas_conferidas with (security_invoker = true) as
select r.*, privado.pendencias_receita(r) as pendencias,
  case when r.uso_continuo and r.data_emissao is not null then (r.data_emissao + interval '12 months')::date
       when r.data_emissao is not null then r.data_emissao + 30 end as valida_ate
from public.receitas r;

create view public.despesas_conferidas with (security_invoker = true) as
select d.*, privado.pendencias_despesa(d, r, p) as pendencias, privado.avisos_despesa(d, r) as avisos,
  privado.prazo_salus(d.data_despesa) as prazo
from public.despesas d
left join public.receitas r on r.id = d.receita_id
left join public.pessoas p on p.id = d.pessoa_id;

-- ---------- segurança ----------
revoke all on all functions in schema privado from public, anon;
grant execute on function privado.hoje(), privado.prazo_salus(date), privado.pendencias_receita(public.receitas),
  privado.pendencias_despesa(public.despesas, public.receitas, public.pessoas),
  privado.avisos_despesa(public.despesas, public.receitas) to authenticated;

do $$ declare t text; begin
  foreach t in array array['receitas','despesas','limites_salus'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy incluir on public.%I for insert to authenticated with check ((select privado.eh_autorizado()) and dono = (select auth.uid()))$p$, t);
    execute format($p$create policy alterar on public.%I for update to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid())) with check (dono = (select auth.uid()))$p$, t);
    execute format($p$create policy excluir on public.%I for delete to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid()))$p$, t);
  end loop;
  foreach t in array array['receitas','despesas'] loop
    execute format($p$create policy ver on public.%I for select to authenticated using ((select privado.eh_autorizado())
      and (dono = (select auth.uid()) or (visibilidade = 'casal' and dono = (select privado.parceiro()))))$p$, t);
  end loop;
end $$;
create policy ver on public.limites_salus for select to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid()));
revoke all on public.receitas_conferidas, public.despesas_conferidas from anon, authenticated;
grant select on public.receitas_conferidas, public.despesas_conferidas to authenticated;

-- arquivos: cada pessoa só acessa a própria pasta
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos', 'documentos', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp','image/heic']);
create policy "documentos ver" on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = (select auth.uid())::text and (select privado.eh_autorizado()));
create policy "documentos incluir" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and (storage.foldername(name))[1] = (select auth.uid())::text and (select privado.eh_autorizado()));
create policy "documentos excluir" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = (select auth.uid())::text and (select privado.eh_autorizado()));
