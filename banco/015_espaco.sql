-- Quanto os arquivos ocupam, somando todos os usuários, porque o limite do plano é um só. Devolve apenas o total.
create function public.espaco_usado() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint from storage.objects o
  where o.bucket_id = 'documentos' and (select privado.eh_autorizado())
  having (select privado.eh_autorizado()) $$;
revoke all on function public.espaco_usado() from public, anon;
grant execute on function public.espaco_usado() to authenticated;
