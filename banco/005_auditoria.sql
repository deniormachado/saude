-- Correções da auditoria de dezembro/2026.

-- 1. Horário de remédio só no formato 00:00 (o par vê esse texto na tela dele).
alter table public.medicamentos add constraint medicamentos_horarios_formato check (
  horarios = '{}' or (array_position(horarios, null) is null
    and array_to_string(horarios, ',') ~ '^([01][0-9]|2[0-3]):[0-5][0-9](,([01][0-9]|2[0-3]):[0-5][0-9])*$'));

-- 2. Desfeito o vínculo, tudo o que estava compartilhado volta a ser só de quem criou.
--    Sem isto, um novo par veria o que foi compartilhado com o anterior.
create or replace function privado.carimbar() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.dono is distinct from old.dono then raise exception 'O dono do registro não pode mudar.'; end if;
  if pg_trigger_depth() = 1 and auth.uid() is distinct from old.dono and
     (new.visibilidade is distinct from old.visibilidade or new.pessoa_id is distinct from old.pessoa_id) then
    raise exception 'Só quem criou pode mudar a pessoa ou quem vê o registro.';
  end if;
  new.atualizado_em := now();
  return new;
end $$;

create function privado.casal_mudou() returns trigger language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if old.status = 'ativo' and new.status = 'encerrado' then
    foreach t in array array['pessoas','agenda','medicamentos','medicoes','receitas','despesas','exames'] loop
      execute format('update public.%I set visibilidade = ''eu'' where visibilidade = ''casal'' and dono in ($1, $2)', t)
        using new.convidante, new.convidado;
    end loop;
  elsif old.status = 'pendente' and new.status = 'ativo' then
    -- convites antigos dos dois perdem o efeito: não podem ser aceitos meses depois
    update public.casais set status = 'encerrado' where status = 'pendente' and convidante in (new.convidante, new.convidado);
  end if;
  return null;
end $$;
revoke all on function privado.casal_mudou() from public, anon;
create trigger casais_mudou after update on public.casais for each row execute function privado.casal_mudou();

create or replace function privado.validar_casal() returns trigger language plpgsql security definer set search_path = '' as $$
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
  elsif old.status = 'pendente' and novo = 'encerrado' and (eu = old.convidante or pg_trigger_depth() > 1) then null;
  elsif old.status = 'ativo' and novo = 'encerrado' and eu in (old.convidante, old.convidado) then null;
  else raise exception 'Mudança de convite não permitida.';
  end if;
  new.status := novo; new.respondido_em := now();
  return new;
end $$;

-- 3. O administrador não altera o próprio acesso: evita deixar o site sem administrador.
drop policy alterar on public.usuarios_autorizados;
create policy alterar on public.usuarios_autorizados for update to authenticated
  using ((select privado.eh_admin()) and email <> (select privado.meu_email()))
  with check ((select privado.eh_admin()) and email <> (select privado.meu_email()));
