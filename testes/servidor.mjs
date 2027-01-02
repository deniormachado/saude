// Abre o site com banco de mentira: http://localhost:8123/?u=ana e ?u=beto. Nada vai para o Supabase (só com ?real).
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { criar, como, ANA, BETO, CAIO, INTRUSO, EMAIL } from './base.mjs';
const db = await criar(), U = { ana: ANA, beto: BETO, caio: CAIO, intruso: INTRUSO }, arquivos = new Map();
const nome = s => { if (!/^[a-z_0-9]+$/.test(s)) throw new Error('nome inválido'); return s; };
async function api(u, o) { // imita o que o PostgREST faz, inclusive a conversão por JSON
  const T = 'public.' + nome(o.t), a = [], p = v => `$${a.push(v)}`;
  const onde = () => (o.f || []).map(([op, c, v]) => op === 'in' ? `t.${nome(c)}::text = any(${p(v.map(String))}::text[])` : `t.${nome(c)} ${op === 'gte' ? '>=' : '='} ${p(String(v))}`).join(' and ') || 'true';
  let sql; const ret = o.ret ? ' returning t.*' : '';
  if (o.op === 'select') sql = `select t.* from ${T} t where ${onde()} ${o.o ? 'order by ' + o.o.map(([c, asc]) => `t.${nome(c)} ${asc ? 'asc nulls last' : 'desc nulls first'}`).join(',') : ''} limit ${Math.min(+o.l || 1000, 1000)} offset ${+o.p || 0}`;
  if (o.op === 'insert') { const l = [].concat(o.v), c = Object.keys(l[0]).map(nome).join(','); sql = `insert into ${T} as t (${c}) select ${c} from json_populate_recordset(null::${T}, ${p(JSON.stringify(l))}::json)${ret}`; }
  if (o.op === 'update') { const c = Object.keys(o.v).map(nome); sql = `update ${T} t set ${c.map(x => `${x} = j.${x}`).join(',')} from json_populate_record(null::${T}, ${p(JSON.stringify(o.v))}::json) j where ${onde()}${ret}`; }
  if (o.op === 'delete') sql = `delete from ${T} t where ${onde()}${ret}`;
  if (o.op !== 'select' && !o.ret) { await como(db, u, sql, a); return null; }
  const r = (await como(db, u, `with x as (${sql}) select coalesce(json_agg(x),'[]') j from x`, a))[0].j;
  if (o.um) { if (r.length !== 1) throw new Error('Cannot coerce the result to a single JSON object'); return r[0]; } return r;
}
const falso = `if(new URLSearchParams(location.search).has('pasta')){window.fila=[];window.showDirectoryPicker=async()=>fila.shift();window.showOpenFilePicker=async()=>[fila.shift()]} // com &pasta: janelas de escolha de mentira, que entregam o que o teste puser na fila (pastas do disco à parte do navegador)
window.supabase={createClient(){const u=new URLSearchParams(location.search).get('u');
const chama=async(c,b)=>{try{const r=await fetch(c+'?u='+u,{method:'POST',body:b});return await r.json()}catch(e){return{data:null,error:{message:String(e)}}}};
const q=o=>({select(){o.op?o.ret=1:o.op='select';return this},insert(v){o.op='insert';o.v=v;return this},update(v){o.op='update';o.v=v;return this},delete(){o.op='delete';return this},
eq(c,v){(o.f??=[]).push(['eq',c,v]);return this},gte(c,v){(o.f??=[]).push(['gte',c,v]);return this},in(c,v){(o.f??=[]).push(['in',c,v]);return this},order(c,x){(o.o??=[]).push([c,x?.ascending!==false]);return this},limit(n){o.l=n;return this},range(a,b){o.p=a;o.l=b-a+1;return this},single(){o.um=1;return this},
then(a,b){return chama('/api',JSON.stringify(o)).then(a,b)}});
const canal={on(){return this},subscribe(){return this}};
return{from:t=>q({t}),channel:()=>canal,auth:{onAuthStateChange(f){f('X',u?{user:{id:${JSON.stringify(U)}[u],email:u+'@teste.com'}}:null)},signInWithOtp:async()=>({error:null}),signOut:async()=>{history.replaceState(0,'','/')}},
rpc:n=>({then:(a,b)=>chama('/rpc/'+n).then(a,b)}),storage:{from:()=>({upload:(p,f)=>chama('/sobe/'+p,f),remove:l=>chama('/tira',JSON.stringify(l)),download:async p=>{const r=await fetch('/arq/'+p);return r.ok?{data:await r.blob(),error:null}:{data:null,error:{message:'Object not found'}}},createSignedUrl:async p=>({data:{signedUrl:'/arq/'+p}}),list:(p,o)=>chama('/lista',JSON.stringify({p,...o}))})}}}};`;
http.createServer(async (rq, rs) => {
  const url = new URL(rq.url, 'http://x'), u = U[url.searchParams.get('u')], b = []; for await (const c of rq) b.push(c); const corpo = Buffer.concat(b);
  const json = o => { rs.setHeader('content-type', 'application/json'); rs.end(JSON.stringify(o)); };
  try {
    if (rq.method === 'POST') {
      if (url.pathname === '/api') return json({ data: await api(u, JSON.parse(corpo)), error: null });
      if (url.pathname.startsWith('/rpc/')) return json({ data: (await como(db, u, `select public.${nome(url.pathname.slice(5))}() v`))[0].v, error: null });
      if (url.pathname.startsWith('/sobe/')) { const p = url.pathname.slice(6); await como(db, u, `insert into storage.objects(bucket_id,name,metadata) values('documentos',$1,json_build_object('size',$2::int))`, [p, corpo.length]); arquivos.set(p, [rq.headers['content-type'], corpo]); return json({ data: {}, error: null }); }
      if (url.pathname === '/lista') { const { p, limit = 100, offset = 0 } = JSON.parse(corpo); return json({ data: await como(db, u, `select substr(name, $1) as name, metadata from storage.objects where bucket_id = 'documentos' and starts_with(name, $2) and position('/' in substr(name, $1)) = 0 order by name limit $3 offset $4`, [p.length + 2, p + '/', limit, offset]), error: null }); }
      for (const p of JSON.parse(corpo)) { await como(db, u, 'delete from storage.objects where name=$1', [p]); arquivos.delete(p); } return json({ data: [], error: null });
    }
    if (url.pathname.startsWith('/arq/')) { const a = arquivos.get(url.pathname.slice(5)); rs.writeHead(a ? 200 : 404, { 'content-type': a?.[0] || 'text/plain' }); return rs.end(a?.[1] || 'não achei'); }
    if (url.pathname === '/falso.js') { rs.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }); return rs.end(falso); }
    const f = { '/': 'index.html', '/app.js': 'app.js', '/carga.js': 'carga.js', '/pasta.js': 'pasta.js', '/salus.js': 'salus.js', '/copia.js': 'copia.js' }[url.pathname]; if (!f) { rs.writeHead(404); return rs.end(); }
    let t = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); if (f === 'index.html' && !url.searchParams.has('real')) t = t.replace(/<script src="https:\/\/cdn[^>]*><\/script>/, () => '<script src="falso.js"></script>').replace(/<body[^>]*>/, m => m + '<div style="background:#a11;color:#fff;text-align:center;padding:8px;font-weight:700">SITE DE TESTE: nada do que for lançado aqui fica guardado</div>');
    rs.writeHead(200, { 'content-type': f.endsWith('js') ? 'text/javascript' : 'text/html; charset=utf-8', 'cache-control': 'no-store' }); rs.end(t);
  } catch (e) { json({ data: null, error: { message: e.message } }); }
}).listen(8123, '127.0.0.1', () => console.log('http://localhost:8123/?u=ana'));
