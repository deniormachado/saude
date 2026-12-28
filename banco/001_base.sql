-- Controle de Saúde — base: acesso, perfis, casal, fichas, agenda, remédios e medições.
-- Regra geral: cada registro é do dono; o par só vê o que estiver marcado como 'casal'.

create schema if not exists privado;
revoke all on schema privado from public, anon;
grant usage on schema privado to authenticated;

-- ---------- tabelas ----------
create table public.usuarios_autorizados (
  email text primary key check (email = lower(btrim(email)) and email like '%_@_%'),
  nome text,
  admin boolean not null default false,
  criado_em timestamptz not null default now()
);

create table public.perfis (
  id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (btrim(nome) <> ''),
  criado_em timestamptz not null default now()
);

create table public.casais (
  id bigint generated always as identity primary key,
  convidante uuid not null default auth.uid() references auth.users(id) on delete cascade,
  convidante_nome text,
  convidado_email text not null,
  convidado uuid references auth.users(id) on delete cascade,
  status text not null default 'pendente' check (status in ('pendente','ativo','recusado','encerrado')),
  criado_em timestamptz not null default now(),
  respondido_em timestamptz,
  check (convidante is distinct from convidado),
  check (status <> 'ativo' or convidado is not null)
);
create unique index casais_um_convite on public.casais (convidante) where status = 'pendente';
create unique index casais_um_ativo_a on public.casais (convidante) where status = 'ativo';
create unique index casais_um_ativo_b on public.casais (convidado) where status = 'ativo';

create table public.pessoas (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibilidade text not null default 'eu' check (visibilidade in ('eu','casal')),
  nome text not null check (btrim(nome) <> ''),
  parentesco text not null default 'Eu',
  salus text not null default 'nao' check (salus in ('titular','dependente','nao')),
  nascimento date,
  tipo_sanguineo text check (tipo_sanguineo in ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  alergias text, condicoes text, cirurgias text,
  convenio text, carteirinha text, medicos text, contato_emergencia text, observacoes text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  unique (id, dono)
);
create index pessoas_dono on public.pessoas (dono);

create table public.agenda (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibilidade text not null default 'eu' check (visibilidade in ('eu','casal')),
  pessoa_id bigint,
  tipo text not null default 'Consulta' check (tipo in ('Consulta','Psicoterapia','Exame','Retorno','Vacina','Procedimento','Outro')),
  titulo text not null check (btrim(titulo) <> ''),
  inicio timestamptz not null,
  fim timestamptz,
  local text, profissional text, observacoes text,
  situacao text not null default 'Agendado' check (situacao in ('Agendado','Realizado','Cancelado')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  check (fim is null or fim >= inicio),
  unique (id, dono),
  foreign key (pessoa_id, dono) references public.pessoas (id, dono)
);
create index agenda_dono on public.agenda (dono, inicio);
create index agenda_pessoa on public.agenda (pessoa_id, dono);

create table public.medicamentos (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibilidade text not null default 'eu' check (visibilidade in ('eu','casal')),
  pessoa_id bigint,
  nome text not null check (btrim(nome) <> ''),
  dose text,
  horarios text[] not null default '{}',
  dias_semana smallint[] not null default '{}' check (dias_semana <@ array[0,1,2,3,4,5,6]::smallint[]),
  qtd_por_dose numeric not null default 1 check (qtd_por_dose > 0),
  uso_continuo boolean not null default false,
  inicio date, fim date,
  estoque numeric,
  alerta_dias int not null default 7 check (alerta_dias >= 0),
  ativo boolean not null default true,
  observacoes text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  check (fim is null or inicio is null or fim >= inicio),
  unique (id, dono),
  foreign key (pessoa_id, dono) references public.pessoas (id, dono)
);
create index medicamentos_dono on public.medicamentos (dono);
create index medicamentos_pessoa on public.medicamentos (pessoa_id, dono);

create table public.doses (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  medicamento_id bigint not null,
  data date not null,
  horario text,                       -- nulo = dose avulsa
  situacao text not null check (situacao in ('Tomei','Pulei')),
  quantidade numeric not null default 1 check (quantidade > 0),
  registrado_em timestamptz not null default now(),
  unique (medicamento_id, data, horario),
  foreign key (medicamento_id, dono) references public.medicamentos (id, dono) on delete cascade
);
create index doses_dono on public.doses (dono, data);
create index doses_medicamento on public.doses (medicamento_id, dono);

create table public.medicoes (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  visibilidade text not null default 'eu' check (visibilidade in ('eu','casal')),
  pessoa_id bigint,
  tipo text not null check (tipo in ('Pressão','Glicose','Peso','Temperatura','Batimentos','Saturação')),
  valor numeric not null check (valor > 0),
  valor2 numeric check (valor2 > 0),
  medido_em timestamptz not null default now(),
  observacoes text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  check (tipo <> 'Pressão' or valor2 is not null),
  foreign key (pessoa_id, dono) references public.pessoas (id, dono)
);
create index medicoes_dono on public.medicoes (dono, medido_em);
create index medicoes_pessoa on public.medicoes (pessoa_id, dono);
create index casais_convidado_email on public.casais (convidado_email);

-- ---------- funções de acesso (fora da API) ----------
create function privado.meu_email() returns text language sql stable set search_path = '' as
$$ select lower(auth.jwt() ->> 'email') $$;

create function privado.eh_autorizado() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.usuarios_autorizados u where u.email = lower(auth.jwt() ->> 'email')) $$;

create function privado.eh_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.usuarios_autorizados u where u.email = lower(auth.jwt() ->> 'email') and u.admin) $$;

create function privado.parceiro() returns uuid language sql stable security definer set search_path = '' as
$$ select case when c.convidante = auth.uid() then c.convidado else c.convidante end
   from public.casais c where c.status = 'ativo' and auth.uid() in (c.convidante, c.convidado) limit 1 $$;

-- ---------- triggers ----------
create function privado.carimbar() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.dono is distinct from old.dono then raise exception 'O dono do registro não pode mudar.'; end if;
  if auth.uid() is distinct from old.dono and
     (new.visibilidade is distinct from old.visibilidade or new.pessoa_id is distinct from old.pessoa_id) then
    raise exception 'Só quem criou pode mudar a pessoa ou quem vê o registro.';
  end if;
  new.atualizado_em := now();
  return new;
end $$;

create function privado.carimbar_pessoa() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.dono is distinct from old.dono then raise exception 'O dono do registro não pode mudar.'; end if;
  new.atualizado_em := now();
  return new;
end $$;

create trigger carimbo before update on public.pessoas for each row execute function privado.carimbar_pessoa();
create trigger carimbo before update on public.agenda for each row execute function privado.carimbar();
create trigger carimbo before update on public.medicamentos for each row execute function privado.carimbar();
create trigger carimbo before update on public.medicoes for each row execute function privado.carimbar();

-- estoque acompanha as doses tomadas (desfazer devolve)
create function privado.ajustar_estoque() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op in ('UPDATE','DELETE') and old.situacao = 'Tomei' then
    update public.medicamentos set estoque = estoque + old.quantidade where id = old.medicamento_id and estoque is not null;
  end if;
  if tg_op in ('INSERT','UPDATE') and new.situacao = 'Tomei' then
    update public.medicamentos set estoque = estoque - new.quantidade where id = new.medicamento_id and estoque is not null;
  end if;
  return null;
end $$;
create trigger doses_estoque after insert or update or delete on public.doses for each row execute function privado.ajustar_estoque();

-- convite de casal: só o convidado aceita; cada pessoa tem um vínculo ativo por vez
create function privado.validar_casal() returns trigger language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); meu text := lower(auth.jwt() ->> 'email'); novo text;
begin
  perform pg_advisory_xact_lock(727101);
  if tg_op = 'INSERT' then
    new.convidado_email := lower(btrim(new.convidado_email));
    new.convidante := eu; new.convidado := null; new.status := 'pendente'; new.respondido_em := null;
    select p.nome into new.convidante_nome from public.perfis p where p.id = eu;
    new.convidante_nome := coalesce(new.convidante_nome, meu);
    if new.convidado_email = meu then raise exception 'Informe o e-mail da outra pessoa.'; end if;
    if exists (select 1 from public.casais c where c.status = 'ativo' and eu in (c.convidante, c.convidado)) then
      raise exception 'Você já tem um vínculo ativo. Desfaça-o antes de convidar outra pessoa.'; end if;
    return new;
  end if;
  novo := new.status; new := old;
  if novo = old.status then return new; end if;
  if old.status = 'pendente' and novo in ('ativo','recusado') and meu = old.convidado_email and eu <> old.convidante then
    if novo = 'ativo' then
      if exists (select 1 from public.casais c where c.status = 'ativo'
                 and (c.convidante in (eu, old.convidante) or c.convidado in (eu, old.convidante))) then
        raise exception 'Uma das pessoas já tem um vínculo ativo.'; end if;
      new.convidado := eu;
    end if;
  elsif old.status = 'pendente' and novo = 'encerrado' and eu = old.convidante then null;
  elsif old.status = 'ativo' and novo = 'encerrado' and eu in (old.convidante, old.convidado) then null;
  else raise exception 'Mudança de convite não permitida.';
  end if;
  new.status := novo; new.respondido_em := now();
  return new;
end $$;
create trigger casais_validar before insert or update on public.casais for each row execute function privado.validar_casal();

-- ---------- segurança (RLS) ----------
revoke all on all functions in schema privado from public, anon;
grant execute on function privado.meu_email(), privado.eh_autorizado(), privado.eh_admin(), privado.parceiro() to authenticated;

do $$ declare t text; begin
  foreach t in array array['usuarios_autorizados','perfis','casais','pessoas','agenda','medicamentos','doses','medicoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  foreach t in array array['pessoas','agenda','medicamentos','medicoes'] loop
    execute format($p$create policy ver on public.%I for select to authenticated using (
      (select privado.eh_autorizado()) and (dono = (select auth.uid())
        or (visibilidade = 'casal' and dono = (select privado.parceiro()))))$p$, t);
    execute format($p$create policy incluir on public.%I for insert to authenticated with check (
      (select privado.eh_autorizado()) and dono = (select auth.uid()))$p$, t);
    execute format($p$create policy excluir on public.%I for delete to authenticated using (
      (select privado.eh_autorizado()) and dono = (select auth.uid()))$p$, t);
  end loop;
  foreach t in array array['pessoas','medicamentos','medicoes'] loop
    execute format($p$create policy alterar on public.%I for update to authenticated using (
      (select privado.eh_autorizado()) and dono = (select auth.uid())) with check (dono = (select auth.uid()))$p$, t);
  end loop;
end $$;

-- na agenda conjunta, os dois podem remarcar
create policy alterar on public.agenda for update to authenticated
  using ((select privado.eh_autorizado()) and (dono = (select auth.uid()) or (visibilidade = 'casal' and dono = (select privado.parceiro()))))
  with check (dono = (select auth.uid()) or (visibilidade = 'casal' and dono = (select privado.parceiro())));

create policy ver on public.doses for select to authenticated using (
  (select privado.eh_autorizado()) and exists (select 1 from public.medicamentos m where m.id = medicamento_id));
create policy incluir on public.doses for insert to authenticated with check ((select privado.eh_autorizado()) and dono = (select auth.uid()));
create policy alterar on public.doses for update to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid())) with check (dono = (select auth.uid()));
create policy excluir on public.doses for delete to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid()));

create policy ver on public.perfis for select to authenticated using ((select privado.eh_autorizado()) and id in ((select auth.uid()), (select privado.parceiro())));
create policy incluir on public.perfis for insert to authenticated with check ((select privado.eh_autorizado()) and id = (select auth.uid()));
create policy alterar on public.perfis for update to authenticated using ((select privado.eh_autorizado()) and id = (select auth.uid())) with check (id = (select auth.uid()));

create policy ver on public.casais for select to authenticated using ((select privado.eh_autorizado())
  and ((select auth.uid()) in (convidante, convidado) or convidado_email = (select privado.meu_email())));
create policy incluir on public.casais for insert to authenticated with check ((select privado.eh_autorizado()) and convidante = (select auth.uid()));
create policy alterar on public.casais for update to authenticated using ((select privado.eh_autorizado())
  and ((select auth.uid()) in (convidante, convidado) or convidado_email = (select privado.meu_email())));

create policy ver on public.usuarios_autorizados for select to authenticated using (email = (select privado.meu_email()) or (select privado.eh_admin()));
create policy incluir on public.usuarios_autorizados for insert to authenticated with check ((select privado.eh_admin()));
create policy alterar on public.usuarios_autorizados for update to authenticated using ((select privado.eh_admin())) with check ((select privado.eh_admin()));
create policy excluir on public.usuarios_autorizados for delete to authenticated using ((select privado.eh_admin()) and email <> (select privado.meu_email()));

-- agenda do casal atualiza na hora
alter publication supabase_realtime add table public.agenda, public.casais;
