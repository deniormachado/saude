-- Exames: cada laudo guarda seus resultados, que se acumulam por pessoa para acompanhar a evolução.
alter table public.pessoas add column sexo text check (sexo in ('Feminino','Masculino'));

create table public.exames (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibilidade text not null default 'eu' check (visibilidade in ('eu','casal')),
  pessoa_id bigint not null,
  tipo text not null default 'Laboratorial' check (tipo in ('Laboratorial','Imagem','Outro')),
  titulo text not null check (btrim(titulo) <> ''),
  data date not null,
  laboratorio text, profissional text, laudo text, arquivo text, observacoes text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  unique (id, dono),
  foreign key (pessoa_id, dono) references public.pessoas (id, dono)
);
create index exames_dono on public.exames (dono, data);
create index exames_pessoa on public.exames (pessoa_id, dono);

create table public.exame_resultados (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exame_id bigint not null,
  nome text not null check (btrim(nome) <> ''),
  valor numeric,
  valor_texto text,
  unidade text,
  ref_min numeric, ref_max numeric,
  constraint exame_resultados_tem_valor check (valor is not null or coalesce(btrim(valor_texto), '') <> ''),
  check (ref_min is null or ref_max is null or ref_max >= ref_min),
  foreign key (exame_id, dono) references public.exames (id, dono) on delete cascade
);
create index exame_resultados_exame on public.exame_resultados (exame_id, dono);
create index exame_resultados_dono on public.exame_resultados (dono);

create trigger carimbo before update on public.exames for each row execute function privado.carimbar();

do $$ declare t text; begin
  foreach t in array array['exames','exame_resultados'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy incluir on public.%I for insert to authenticated with check ((select privado.eh_autorizado()) and dono = (select auth.uid()))$p$, t);
    execute format($p$create policy alterar on public.%I for update to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid())) with check (dono = (select auth.uid()))$p$, t);
    execute format($p$create policy excluir on public.%I for delete to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid()))$p$, t);
  end loop;
end $$;
create policy ver on public.exames for select to authenticated using ((select privado.eh_autorizado())
  and (dono = (select auth.uid()) or (visibilidade = 'casal' and dono = (select privado.parceiro()))));
create policy ver on public.exame_resultados for select to authenticated using ((select privado.eh_autorizado())
  and exists (select 1 from public.exames e where e.id = exame_id));
