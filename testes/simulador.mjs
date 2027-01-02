// Roda app.js, carga.js e pasta.js de verdade, fora do navegador, com pastas, banco, arquivos e conexão de mentira, tudo na memória. Usado por fluxos.mjs.
import vm from 'node:vm'; import fs from 'node:fs'; import path from 'node:path'; import { webcrypto } from 'node:crypto';
const erro = (n, m) => Object.assign(new Error(m || n), { name: n });
const mexe = no => { while (no.pai) no = no.pai; if (no.falha && ++no.falha.n === no.falha.em) throw erro('NoModificationAllowedError', 'o disco falhou'); }; // pasta.falha = { n: 0, em: 3 }: a 3ª gravação ou remoção dá errado
export class No { constructor(nome, pai = null) { this.nome = nome; this.pai = pai; this.filhos = new Map(); } }
const acha = (no, n) => [...no.filhos.keys()].find(k => k.toLowerCase() === n.toLowerCase()); // Windows não diferencia maiúsculas
const TIPO = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', md: 'text/markdown', txt: 'text/plain' };
export class HArq {
  kind = 'file'; constructor(dir, nome) { this.dir = dir; this.name = nome; }
  async queryPermission() { return 'granted'; } async requestPermission() { return 'granted'; }
  async getFile() { const k = acha(this.dir, this.name), x = k && this.dir.filhos.get(k); if (!x) throw erro('NotFoundError'); return new File([x.bytes], this.name, { lastModified: x.mtime, type: TIPO[k.split('.').pop().toLowerCase()] || '' }); }
  async createWritable({ keepExistingData } = {}) { mexe(this.dir);
    const k = acha(this.dir, this.name), x = this.dir.filhos.get(k); let b = keepExistingData ? Buffer.from(x.bytes) : Buffer.alloc(0);
    return { write: async d => { const pos = d?.type === 'write' ? d.position : b.length, v = d?.type === 'write' ? d.data : d, n = typeof v === 'string' ? Buffer.from(v) : Buffer.from(await v.arrayBuffer()); b = Buffer.concat([b.subarray(0, pos), n, b.subarray(pos + n.length)]); }, close: async () => { mexe(this.dir); x.bytes = b; x.mtime = Date.now(); } };
  }
  async isSameEntry(o) { return o instanceof HArq && o.dir === this.dir && o.name.toLowerCase() === this.name.toLowerCase(); }
  async remove() { mexe(this.dir); const k = acha(this.dir, this.name); if (!k) throw erro('NotFoundError'); this.dir.filhos.delete(k); }
}
export class HDir {
  kind = 'directory'; constructor(no) { this.no = no; this.name = no.nome; }
  async queryPermission() { return 'granted'; } async requestPermission() { return 'granted'; }
  async getDirectoryHandle(n, { create } = {}) { if (!n) throw new TypeError('Name is not allowed.'); let k = acha(this.no, n); if (!k) { if (!create) throw erro('NotFoundError'); this.no.filhos.set(n, new No(n, this.no)); k = n; } const x = this.no.filhos.get(k); if (!(x instanceof No)) throw erro('TypeMismatchError'); return new HDir(x); }
  async getFileHandle(n, { create } = {}) { if (!n) throw new TypeError('Name is not allowed.'); let k = acha(this.no, n); if (!k) { if (!create) throw erro('NotFoundError'); this.no.filhos.set(n, { bytes: Buffer.alloc(0), mtime: Date.now() }); k = n; } if (this.no.filhos.get(k) instanceof No) throw erro('TypeMismatchError'); return new HArq(this.no, k); }
  async removeEntry(n) { mexe(this.no); const k = acha(this.no, n); if (!k) throw erro('NotFoundError'); this.no.filhos.delete(k); }
  async *keys() { yield* [...this.no.filhos.keys()]; }
  async *values() { for (const [k, x] of [...this.no.filhos]) yield x instanceof No ? new HDir(x) : new HArq(this.no, k); }
  async isSameEntry(o) { return o instanceof HDir && o.no === this.no; }
  async resolve(h) { const c = h instanceof HDir ? [] : [h.name]; let n = h instanceof HDir ? h.no : h.dir; while (n && n !== this.no) { c.unshift(n.nome); n = n.pai; } return n ? c : null; }
}
export function pastaDe(nome, conteudo, pai = null) { const no = new No(nome, pai); for (const [k, v] of Object.entries(conteudo)) no.filhos.set(k, typeof v === 'string' ? { bytes: Buffer.from(v), mtime: 1 } : pastaDe(k, v, no)); return no; }
export const arvore = (no, base = no.nome) => [...no.filhos].flatMap(([k, x]) => x instanceof No ? arvore(x, `${base}/${k}`) : [`${base}/${k}`]).sort();
export const noDe = (no, ...c) => c.reduce((n, k) => n.filhos.get(k), no);
export const conteudo = (no, c) => { const p = c.split('/').slice(1), n = noDe(no, ...p); return n && Buffer.from(n.bytes).toString(); };
// lista que o campo "Só para leitura" (webkitdirectory) entrega
export const comoCampo = (no, base = no.nome) => [...no.filhos].flatMap(([k, x]) => { if (x instanceof No) return comoCampo(x, `${base}/${k}`); const f = new File([x.bytes], k, { lastModified: x.mtime, type: TIPO[k.split('.').pop().toLowerCase()] || '' }); Object.defineProperty(f, 'webkitRelativePath', { value: `${base}/${k}` }); return [f]; });

export function abrirSite(raiz, { navegadorComPasta = true, guardado = new Map(), local = new Map(), banco, arquivos = new Map(), eu = 'EU', demora = 0, seq: seq0 = 500 } = {}) {
  const avisos = [], perguntas = [], ouvintes = {}, falhar = {}; let seq = seq0;
  const queda = { n: 0, em: 0, depois: false, volta: false, fora: false }, SEM_REDE = () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } }); // a conexão cai no pedido número `em`; depois: o servidor chegou a fazer, só a resposta se perdeu; volta: só esse pedido falha
  let passos = 0; const rede = async f => { passos++; queda.n++; if (queda.fora) return SEM_REDE(); if (queda.n !== queda.em) return f(); queda.fora = !queda.volta; if (queda.depois) await f(); return SEM_REDE(); };
  const el = nome => { const e = { dataset: {}, style: {}, classList: { toggle() { }, add() { }, remove() { }, contains: () => false }, addEventListener(t, f) { ((ouvintes[nome] ??= {})[t] ??= []).push(f); }, append() { }, remove() { }, click() { }, focus() { }, close() { }, showModal() { }, setAttribute() { }, querySelector: () => el('x'), querySelectorAll: () => [], replaceChildren() { }, closest: () => null, toggleAttribute() { }, hasAttribute: () => false }; return e; };
  const elems = new Map(), doc = { addEventListener(t, f) { ((ouvintes.document ??= {})[t] ??= []).push(f); }, querySelector: s => s === 'dialog[open]' ? null : elems.get(s) || (elems.set(s, el(s)), elems.get(s)), querySelectorAll: () => [], createElement: t => el(t), body: el('body'), hidden: false, activeElement: null };
  const visivel = r => r.dono === eu || r.visibilidade === 'casal', base = n => n.replace('_conferidas', '');
  const consulta = nome => { const t = base(nome); banco[t] ??= []; const q = { op: 'select', filtros: [], um: false };
    const b = { select() { q.volta = true; return b; }, order: () => b, gte: () => b, limit: () => b, range(a) { q.de = a; return b; }, eq(c, v) { q.filtros.push(r => r[c] === v); return b; }, in(c, v) { q.filtros.push(r => v.includes(r[c])); return b; }, single() { q.um = true; return b; }, maybeSingle() { q.talvez = true; return b; }, neq(c, v) { q.filtros.push(r => r[c] !== v); return b; }, is(c, v) { q.filtros.push(r => (r[c] ?? null) === v); return b; }, not(c, op, v) { q.filtros.push(r => (r[c] ?? null) !== v); return b; }, like(c, v) { q.filtros.push(r => String(r[c] ?? '').includes(v.replace(/%/g, ''))); return b; }, or(t) { const fs = t.split(',').map(x => x.split('.')); q.filtros.push(r => fs.some(([c, op, ...v]) => String(r[c] ?? '') === v.join('.'))); return b; },
      insert(o) { q.op = 'insert'; q.o = o; return b; }, update(o) { q.op = 'update'; q.o = o; return b; }, delete() { q.op = 'delete'; return b; },
      then(ok, nao) { return rede(async () => faz()).then(ok, nao); } };
    const faz = () => { const passa = r => q.filtros.every(f => f(r)); let data;
      if (q.op === 'select') data = banco[t].filter(r => visivel(r) && passa(r)).slice(q.de || 0).map(r => ({ ...r, ...(nome.endsWith('_conferidas') ? { pendencias: [], avisos: [], no_conjuge: null } : {}) }));
      if (q.op === 'insert') { data = [].concat(q.o).map(o => ({ id: ++seq, dono: eu, visibilidade: 'eu', situacao: 'A enviar', ...o })); banco[t].push(...data); }
      if (q.op === 'update') { data = banco[t].filter(r => r.dono === eu && passa(r)); data.forEach(r => Object.assign(r, q.o)); }
      if (q.op === 'delete') { data = banco[t].filter(r => r.dono === eu && passa(r)); banco[t] = banco[t].filter(r => !data.includes(r)); if (t === 'exames' && banco.exame_resultados) banco.exame_resultados = banco.exame_resultados.filter(r => !data.some(e => e.id === r.exame_id)); } // como no banco, os resultados vão junto com o exame
      if (falhar[`${q.op}:${t}`]) { const f = falhar[`${q.op}:${t}`]; delete falhar[`${q.op}:${t}`]; return { data: null, error: { message: f } }; } // gravou, mas a resposta se perdeu
      if (q.talvez) return data.length > 1 ? { data: null, error: { message: 'multiple rows' } } : { data: data[0] || null, error: null };
      if (q.um && data.length !== 1) return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } };
      return { data: q.um ? data[0] : data, error: null }; }; return b; };
  const st = { upload: async (p, f) => arquivos.has(p) ? { error: { message: 'The resource already exists' } } : (arquivos.set(p, Buffer.from(await f.arrayBuffer()).toString()), { data: {} }), remove: async l => { l.forEach(p => arquivos.delete(p)); return { data: [] }; }, createSignedUrl: async p => ({ data: { signedUrl: 'x:' + p } }),
    list: async (pasta, { limit = 100, offset = 0, search = '' } = {}) => ({ data: [...arquivos.keys()].filter(k => k.startsWith(pasta + '/') && !k.slice(pasta.length + 1).includes('/') && k.includes(search)).sort().slice(offset, offset + limit).map(k => ({ name: k.slice(pasta.length + 1), metadata: { size: Buffer.byteLength(arquivos.get(k)), mimetype: TIPO[k.split('.').pop()] } })) }), download: async p => arquivos.has(p) ? { data: new Blob([arquivos.get(p)], { type: TIPO[p.split('.').pop()] }) } : { error: { message: 'Object not found' } } };
  for (const k of Object.keys(st)) { const f = st[k]; st[k] = (...a) => rede(() => f(...a)); }
  const tx = () => { const t = {}, ordem = () => [...guardado.keys()].sort(), dentro = (k, r) => r === undefined || (typeof r === 'string' ? k === r : k >= r.a && k <= r.b);
    const loja = { get: k => ({ result: guardado.get(k) }), put: (v, k) => { guardado.set(k, v); return { result: k }; }, delete: r => { ordem().filter(k => dentro(k, r)).forEach(k => guardado.delete(k)); return {}; }, getAllKeys: r => ({ result: ordem().filter(k => dentro(k, r)) }), getAll: r => ({ result: ordem().filter(k => dentro(k, r)).map(k => guardado.get(k)) }) }; passos++; t.objectStore = () => loja; Promise.resolve(typeof demora === 'function' ? demora() : demora).then(ms => setTimeout(() => t.oncomplete?.(), ms)); return t; };
  const ctx = vm.createContext({ console: { log() { }, warn() { }, error() { }, info() { } }, File, Blob, TextDecoder, TextEncoder, URL, setTimeout, clearTimeout, crypto: webcrypto, document: doc, location: { hash: '', search: '', reload() { } }, navigator: { storage: {}, clipboard: { writeText: async t => { ctx.copiado = t; } } }, matchMedia: () => ({ matches: false, addEventListener() { } }), IDBKeyRange: { bound: (a, b) => ({ a, b }) }, indexedDB: { open: () => { const p = { result: { createObjectStore() { }, transaction: tx } }; setTimeout(() => p.onsuccess(), 0); return p; } }, localStorage: { getItem: k => local.get(k) ?? null, setItem: (k, v) => void local.set(k, String(v)), removeItem: k => void local.delete(k) },
    DataTransfer: class { }, Event: class { }, IntersectionObserver: class { observe() { } unobserve() { } }, supabase: { createClient: () => ({ from: consulta, rpc: async () => ({ data: 0 }), channel: () => { const c = { on: () => c, subscribe: () => c }; return c; }, storage: { from: () => st }, auth: { onAuthStateChange() { } } }) }, copiado: '' });
  ctx.window = ctx; ctx.globalThis = ctx; ctx.scrollTo = () => { }; ctx.scrollY = 0;
  if (navegadorComPasta) { ctx.proxima = null; ctx.showDirectoryPicker = async () => { const h = ctx.proxima; ctx.proxima = null; if (!h) throw erro('AbortError'); return h; }; }
  for (const a of ['app.js', 'carga.js', 'pasta.js']) vm.runInContext(fs.readFileSync(path.join(raiz, a), 'utf8'), ctx, { filename: a });
  const roda = c => vm.runInContext(c, ctx); Object.assign(ctx, { _avisos: avisos, _perguntas: perguntas, _resposta: () => true });
  roda(`eu = ${JSON.stringify(eu)}; toast = t => { _avisos.push(t); }; desenhar = () => {}; confirmar = async (t, x) => { _perguntas.push(t); return _resposta(t, x); };
    lerDocumento = async (f, onde) => { const x = JSON.parse(await f.text()); return { leu: '', img: false, v: LEITURA, sangue: false, cpfs: [], tipo: x.tipo, c: { ressarcir: pedeNota(x.tipo), ...x.c } }; };`); // a leitura do PDF é trocada por um texto pronto; o resto é o código do site
  const clicar = ds => Promise.all((ouvintes['#tela']?.click || []).map(f => f({ target: { closest: () => ({ dataset: ds, closest: () => null }) } })));
  const escolherSoLeitura = async (busca, no) => { await clicar({ buscarLer: String(busca) }); for (const f of ouvintes['#tela'].change) await f({ target: { id: 'pasta', files: comoCampo(no), dataset: {} } }); await pronto(); };
  const pronto = async () => { for (let calmo = 0, antes = -1; calmo < 8;) { await new Promise(r => setTimeout(r, 10)); calmo = roda('CG.andando') || passos !== antes ? 0 : calmo + 1; antes = passos; } }; // parado: nada andando na tela nem pedido novo há 80 ms
  return { ctx, roda, avisos, perguntas, banco, arquivos, guardado, local, falhar, queda, st, clicar, escolherSoLeitura, pronto,
    abrir: async padrao => { if (padrao) guardado.set(`dir|${eu}`, padrao); await roda('carregar()'); await roda('recuperarLista()'); },
    buscar: async (n, h) => { if (h) ctx.proxima = h; await roda(`buscarEm(${n})`); await pronto(); },
    lista: () => JSON.parse(roda('JSON.stringify(CG.docs.map(d => ({ onde: d.onde, tipo: d.tipo, outra: d.outra, antes: d.antes, copia: d.copia })))')), fora: () => JSON.parse(roda('JSON.stringify(CG.fora.map(x => [x[0], x[1]]))')) };
}
export const doc = (tipo, c, extra = '') => JSON.stringify({ tipo, c, extra });
export const diz = (t, v) => console.log(t + (v === undefined ? '' : ': ' + (typeof v === 'string' ? v : JSON.stringify(v, null, 1).replace(/\n\s*/g, ' '))));
