-- Criança: usa o login de quem a cadastrou, sem e-mail próprio. Os registros dela são sempre desse login.
-- Com a ficha compartilhada, os dois pais veem agenda, remédios, medições e exames, e os dois lançam agenda, remédios, doses e medições.
alter table public.pessoas add column crianca boolean not null default false;

-- a pessoa é uma criança do par, compartilhada comigo?
create function privado.cuido(p bigint) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.pessoas x where x.id = p and x.crianca and x.visibilidade = 'casal' and x.dono = privado.parceiro()) $$;
revoke all on function privado.cuido(bigint) from public, anon;
grant execute on function privado.cuido(bigint) to authenticated;

-- o que é da criança compartilhada nasce compartilhado e no login em que ela está
create function privado.seguir_crianca() returns trigger language plpgsql set search_path = '' as $$
declare d uuid;
begin
  select x.dono into d from public.pessoas x where x.id = new.pessoa_id and x.crianca and x.visibilidade = 'casal';
  if found then
    new.visibilidade := 'casal';
    if tg_op = 'INSERT' then new.dono := d; end if;
  end if;
  return new;
end $$;

-- compartilhar a ficha compartilha o que já existe; deixar de compartilhar (ou de ser criança) volta tudo para "só eu"
create function privado.crianca_mudou() returns trigger language plpgsql set search_path = '' as $$
declare t text; agora boolean := new.crianca and new.visibilidade = 'casal';
begin
  if agora is distinct from (old.crianca and old.visibilidade = 'casal') then
    foreach t in array array['agenda','medicamentos','medicoes','exames'] loop
      execute format('update public.%I set visibilidade = $1 where pessoa_id = $2 and visibilidade <> $1', t)
        using case when agora then 'casal' else 'eu' end, new.id;
    end loop;
  end if;
  return null;
end $$;
create trigger crianca_mudou after update on public.pessoas for each row execute function privado.crianca_mudou();

-- a dose fica no mesmo login do remédio
create function privado.dose_do_remedio() returns trigger language plpgsql set search_path = '' as $$
begin
  new.dono := coalesce((select m.dono from public.medicamentos m where m.id = new.medicamento_id), new.dono);
  return new;
end $$;
create trigger doses_dono before insert on public.doses for each row execute function privado.dose_do_remedio();
revoke all on function privado.seguir_crianca(), privado.crianca_mudou(), privado.dose_do_remedio() from public, anon;

do $$ declare t text; regra text := $r$(select privado.eh_autorizado()) and (dono = (select auth.uid()) or (dono = (select privado.parceiro()) and privado.cuido(pessoa_id)))$r$; begin
  foreach t in array array['agenda','medicamentos','medicoes','exames'] loop
    execute format('create trigger crianca before insert or update on public.%I for each row execute function privado.seguir_crianca()', t);
  end loop;
  foreach t in array array['agenda','medicamentos','medicoes'] loop
    execute format('drop policy incluir on public.%I', t); execute format('create policy incluir on public.%I for insert to authenticated with check (%s)', t, regra);
    execute format('drop policy excluir on public.%I', t); execute format('create policy excluir on public.%I for delete to authenticated using (%s)', t, regra);
  end loop;
  foreach t in array array['medicamentos','medicoes'] loop
    execute format('drop policy alterar on public.%I', t); execute format('create policy alterar on public.%I for update to authenticated using (%s) with check (%s)', t, regra, regra);
  end loop;
  regra := $r$(select privado.eh_autorizado()) and (dono = (select auth.uid()) or (dono = (select privado.parceiro())
    and exists (select 1 from public.medicamentos m where m.id = medicamento_id and privado.cuido(m.pessoa_id))))$r$;
  drop policy incluir on public.doses; drop policy alterar on public.doses; drop policy excluir on public.doses;
  execute format('create policy incluir on public.doses for insert to authenticated with check (%s)', regra);
  execute format('create policy alterar on public.doses for update to authenticated using (%s) with check (%s)', regra, regra);
  execute format('create policy excluir on public.doses for delete to authenticated using (%s)', regra);
end $$;

-- a dose dada por um aparece na hora para o outro
alter publication supabase_realtime add table public.medicamentos, public.doses;
