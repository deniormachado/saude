-- CPF de cada ficha, para conferir as notas. Fica fora de "pessoas" porque a ficha pode ser compartilhada e o CPF não: só o dono vê.
create table public.cpfs (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pessoa_id bigint not null unique,
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  foreign key (pessoa_id, dono) references public.pessoas (id, dono) on delete cascade
);
create index cpfs_dono on public.cpfs (dono);
create index cpfs_pessoa on public.cpfs (pessoa_id, dono);
alter table public.cpfs enable row level security;
revoke all on public.cpfs from anon, authenticated;
grant select, insert, update, delete on public.cpfs to authenticated;
create policy ver on public.cpfs for select to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid()));
create policy incluir on public.cpfs for insert to authenticated with check ((select privado.eh_autorizado()) and dono = (select auth.uid()));
create policy alterar on public.cpfs for update to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid())) with check (dono = (select auth.uid()));
create policy excluir on public.cpfs for delete to authenticated using ((select privado.eh_autorizado()) and dono = (select auth.uid()));
