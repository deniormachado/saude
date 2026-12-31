// Postgres local (PGlite) com o mínimo do Supabase, para testar as regras sem tocar no banco real.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const req = createRequire(process.env.PGLITE_DIR ? process.env.PGLITE_DIR + '/x.js' : import.meta.url);
const { PGlite } = await import(pathToFileURL(req.resolve('@electric-sql/pglite')).href);
export const ANA = '00000000-0000-0000-0000-00000000000a', BETO = '00000000-0000-0000-0000-00000000000b', CAIO = '00000000-0000-0000-0000-00000000000c', INTRUSO = '00000000-0000-0000-0000-00000000000d';
export const EMAIL = { [ANA]: 'ana@teste.com', [BETO]: 'beto@teste.com', [CAIO]: 'caio@teste.com', [INTRUSO]: 'intruso@teste.com' };
export async function criar(dataFixa) {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text);
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth, public, storage to anon, authenticated;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id serial, bucket_id text, name text, metadata jsonb); alter table storage.objects enable row level security;
    grant all on storage.objects to authenticated; grant usage on all sequences in schema storage to authenticated;
    create function storage.foldername(n text) returns text[] language sql immutable as $$ select (string_to_array(n,'/'))[1:array_length(string_to_array(n,'/'),1)-1] $$;
    create publication supabase_realtime;`);
  for (const f of ['001_base.sql', '002_ressarcimento.sql', '003_exames.sql', '004_atalhos.sql', '005_auditoria.sql', '006_copia.sql', '007_crianca.sql', '008_anexos.sql', '009_tipo_anexo.sql', '010_aviso_titular.sql', '011_cpf.sql', '012_par.sql', '013_receita_opcional.sql', '014_mesma_nota.sql', '015_espaco.sql']) await db.exec(readFileSync(new URL('../banco/' + f, import.meta.url), 'utf8'));
  // data fixa, para o resultado dos testes não mudar com o calendário
  if (dataFixa) await db.exec(`create or replace function privado.hoje() returns date language sql stable set search_path = '' as $$ select date '${dataFixa}' $$`);
  for (const [id, e] of Object.entries(EMAIL)) await db.query('insert into auth.users values ($1,$2)', [id, e]);
  await db.exec(`insert into public.usuarios_autorizados(email,nome,admin) values ('ana@teste.com','Ana',true),('beto@teste.com','Beto',false),('caio@teste.com','Caio',false)`);
  return db;
}
// executa como um usuário logado, com as mesmas regras do site
export const como = (db, uid, sql, args = []) => db.transaction(async tx => {
  await tx.query(`select set_config('request.jwt.claims',$1,true)`, [uid ? JSON.stringify({ sub: uid, email: EMAIL[uid] }) : '']);
  await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
  return (await tx.query(sql, args)).rows;
});
