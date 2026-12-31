'use strict';
// Pasta padrão direto pelo navegador (Chrome e Edge no computador), só nas pastas que a pessoa autoriza. Nos outros navegadores fica o comando do PowerShell (carga.js).
// Ordem fixa ao mover: gravar a cópia, ler de volta e comparar, anotar de onde veio e só então tirar o original.
const podeMover = typeof showDirectoryPicker === 'function' && !matchMedia('(pointer: coarse)').matches;
let dirPadrao = null; const origens = new Map(), dentroDe = new Map(); // pastas autorizadas, pelo nome; e onde fica a padrão dentro de cada uma
const chaveDir = () => 'dir|' + eu, minusc = s => s.normalize('NFC').toLowerCase(), extDe = n => /\.[a-z0-9]{1,5}$/i.exec(n)?.[0] || '', lugarPadrao = () => pastaPadrao() || dirPadrao?.name || ''; // a padrão fica ao sair do site; as outras saem com a lista
const codigoArq = async f => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);

async function carregarPastas() {
  if (!podeMover) return; try { dirPadrao = await local('readonly', s => s.get(chaveDir())) || null; for (const h of await local('readonly', s => s.getAll(IDBKeyRange.bound(chave('raiz|'), chave('raiz|\uffff'))))) origens.set(h.name, h); await verDentro(); } catch (e) { console.warn(e); }
}
async function verDentro() { // '' = a pasta inteira já está na padrão; 'pasta/SALUS/' = a padrão fica dentro dela; null = estão separadas
  dentroDe.clear(); if (dirPadrao) for (const [n, h] of origens) try { const b = await dirPadrao.resolve(h) ? null : await h.resolve(dirPadrao); dentroDe.set(n, await dirPadrao.resolve(h) ? '' : b ? [n, ...b].join('/') + '/' : null); } catch (e) { console.warn(e); dentroDe.set(n, null); }
}
function dentroPadrao(o) { // arquivo da lista que já está na pasta padrão
  const n = pastaDe(o); if (dentroDe.has(n)) { const p = dentroDe.get(n); return p !== null && minusc(o).startsWith(minusc(p)); }
  const p = pastaPadrao(), e = baseDe(n); if (e && p) return minusc(enderecoDe(o, e)).startsWith(minusc(p + (p.startsWith('/') ? '/' : '\\'))); return !!dirPadrao && mesmo(n, dirPadrao.name);
}
async function novaOrigem(h) { origens.set(h.name, h); await verDentro(); try { await local('readwrite', s => s.put(h, chave('raiz|' + h.name))); } catch (e) { console.warn(e); } }

// ---------- autorização ----------
const temLicenca = async h => !h.queryPermission || await h.queryPermission({ mode: 'readwrite' }) === 'granted';
async function autorizar(h, texto) { // o navegador só pergunta logo depois de um clique
  if (!h) return false; if (await temLicenca(h)) return true;
  if (navigator.userActivation && !navigator.userActivation.isActive && !await confirmar('Autorizar a pasta?', texto || `O navegador vai pedir autorização para o site mexer em “${h.name}”.`, 'Continuar')) return false;
  try { return await h.requestPermission({ mode: 'readwrite' }) === 'granted'; } catch (e) { console.warn(e); return false; }
}
async function abrirSeletor(id) { try { return await showDirectoryPicker({ id, mode: 'readwrite' }); } catch (e) { if (e.name !== 'AbortError') { console.warn(e); toast('O navegador não liberou essa pasta.'); } return null; } }
async function escolherPadrao() {
  const h = await abrirSeletor('saude-padrao'); if (!h) return false;
  try { const n = 'teste do site ' + crypto.randomUUID() + '.txt', b = new Blob(['teste']); if (!await escrever(h, n, b)) throw new Error('teste'); await h.removeEntry(n); } catch (e) { console.warn(e); toast('Não consegui gravar nessa pasta. Escolha outra.'); return false; }
  const p = pastaPadrao(); if (p && !mesmo(p.split(/[\\/]/).at(-1), h.name)) { const x = padroes(); delete x[eu]; localStorage.setItem('saude-padrao', JSON.stringify(x)); }
  dirPadrao = h; await verDentro(); try { await local('readwrite', s => s.put(h, chaveDir())); toast(`Pasta padrão: ${h.name}. Testei a gravação e deu certo.`); } catch (e) { console.warn(e); toast('A pasta vale até fechar a página: este navegador não a guardou.'); } return true;
}
async function escolherOrigem() { // pasta para a carga, já com licença para mover
  const h = await abrirSeletor('saude-origem'); if (!h) return; await novaOrigem(h); andar('Abrindo a pasta'); const l = []; try { await percorrer(h, h.name, (a, f) => l.push(f)); } finally { CG.andando = ''; } await lerPasta(l);
}
async function percorrer(dir, base, faz) {
  for await (const h of dir.values()) { if (h.name.startsWith('.')) continue; const onde = base + '/' + h.name; if (h.kind === 'directory') { await percorrer(h, onde, faz); continue; } try { const f = await h.getFile(); f.caminho = onde; faz(h, f); } catch (e) { console.warn(e); CG.fora.push([onde, 'não consegui abrir']); } }
}

// ---------- gravar e mover ----------
const existe = async (dir, nome) => { try { return await (await dir.getFileHandle(nome)).getFile(); } catch (e) { if (e.name === 'NotFoundError') return null; throw e; } };
async function escrever(dir, nome, f) { // só grava onde não há nada com o nome; verdadeiro quando o arquivo está lá, igual ao original
  const cod = await codigoArq(f), ja = await existe(dir, nome); if (ja) return await codigoArq(ja) === cod;
  const h = await dir.getFileHandle(nome, { create: true }); try { const w = await h.createWritable(); await w.write(f); await w.close(); if (await codigoArq(await h.getFile()) !== cod) throw new Error('a cópia não ficou igual ao original'); return true; } catch (e) { await dir.removeEntry(nome).catch(() => {}); throw e; }
}
async function gravarNaPadrao(sub, nome, f) { // devolve [pasta, nome sem extensão]; nome ocupado por outro arquivo ganha " (2)"
  const dir = await dirPadrao.getDirectoryHandle(sub, { create: true }), ext = extDe(f.name).toLowerCase(), nomes = new Set(); for await (const k of dir.keys()) nomes.add(minusc(k));
  for (let i = 1; ; i++) { const t = i > 1 ? `${nome} (${i})` : nome, igual = nomes.has(minusc(t + ext)); if (!igual && [...nomes].some(k => semExt(k) === minusc(t))) continue; if (await escrever(dir, t + ext, f)) return [dir, t]; }
}
async function anotarMovido(de, para) {
  const h = await dirPadrao.getFileHandle('arquivos movidos.txt', { create: true }), n = (await h.getFile()).size, w = await h.createWritable({ keepExistingData: true }); await w.write({ type: 'write', position: n, data: `${de} | ${para}\r\n` }); await w.close();
}
function registroDe(h) { // o registro que guarda este arquivo, pelo código do conteúdo ou pelo endereço no site
  if (h) for (const [ent, c] of [['despesas', 'comprovante_arquivo'], ['despesas', 'pagamento_arquivo'], ['exames', 'arquivo'], ['receitas', 'arquivo']]) { const r = D[ent].find(x => meu(x) && x[c]?.includes(h)); if (r) return [ent, r, c]; } return null;
}
const codFim = (ent, r) => codigoDe(ent, r).split(' ').at(-1);
function nomeParaGuardar(h, original) { // o nome padrão ou, se falta tipo, data ou pessoa, o código e o nome que o arquivo tinha
  const x = registroDe(h); if (!x) return semExt(original); const [ent, r, c] = x, orig = limpaNome(semExt(original)), cod = codFim(ent, r); return (nomeDoReg(ent, r) || (norm(orig).startsWith(norm(cod) + ' ') ? orig : `${cod} - ${orig}`)) + (c === 'pagamento_arquivo' ? ' (pagamento)' : '');
}
async function moverUm(o, sub, h) {
  const p = o.split('/'); let d = origens.get(p[0]); for (const x of p.slice(1, -1)) d = await d.getDirectoryHandle(x); const a = await d.getFileHandle(p.at(-1)), f = await a.getFile();
  if (await dirPadrao.resolve(a)) return; if (await codigoArq(f) !== h) throw new Error('o arquivo mudou depois de lançado');
  const base = minusc(semExt(a.name)), irmaos = []; for await (const k of d.keys()) if (minusc(semExt(k)) === base && k !== a.name) irmaos.push(k); const md = irmaos.length === 1 && /\.md$/i.test(irmaos[0]) ? irmaos[0] : '';
  const [dir, t] = await gravarNaPadrao(sub, nomeParaGuardar(h, a.name), f), lugar = `${dirPadrao.name}/${sub}/${t}`; await anotarMovido(o, lugar + extDe(f.name).toLowerCase()); await d.removeEntry(a.name);
  if (md && await escrever(dir, t + '.md', await (await d.getFileHandle(md)).getFile())) { await anotarMovido([...p.slice(0, -1), md].join('/'), lugar + '.md'); await d.removeEntry(md); }
}
async function moverParaPadrao(so) { // so: apenas os que acabaram de ser lançados
  if (CG.andando) return; if (!await autorizar(dirPadrao)) return toast('Sem a autorização da pasta padrão, nada foi movido.');
  const lista = () => paraPadrao().filter(([o]) => !so || so.has(o)), pula = new Set();
  for (const n of new Set(lista().map(([o]) => pastaDe(o)))) {
    if (!origens.has(n)) { if (!await confirmar(`Onde está a pasta “${n}”?`, 'Escolha essa pasta na janela que vai abrir, para o site poder mover os arquivos dela.', 'Escolher')) { pula.add(n); continue; } const h = await abrirSeletor('saude-origem'); if (!h || !mesmo(h.name, n)) { if (h) toast(`Você escolheu “${h.name}”. A pasta é “${n}”.`); pula.add(n); continue; } if (h.name !== n) origens.set(n, h); await novaOrigem(h); }
    else if (!await autorizar(origens.get(n))) pula.add(n);
  }
  const l = lista().filter(([o]) => !pula.has(pastaDe(o))), falhas = []; let feitos = 0; if (!l.length) { desenhar(); return toast(pula.size ? 'Nada foi movido.' : 'Os arquivos já estão na pasta padrão.'); }
  CG.parar = false; for (const [o, sub] of l) { if (CG.parar) break; andar(`Movendo ${feitos + falhas.length + 1} de ${l.length}`); try { await moverUm(o, sub, CG.fora.find(x => x[0] === o && x[1] === 'já lançado')[3]); feitos++; CG.fora = CG.fora.filter(x => x[0] !== o); } catch (e) { console.warn(e); falhas.push(`${o}: ${e.name === 'NotFoundError' ? 'não está mais nessa pasta' : e.message}`); } }
  CG.andando = ''; await gravarLista(); desenhar(); toast(`${plural(feitos, 'arquivo movido', 'arquivos movidos')} para a pasta padrão.`);
  if (falhas.length) janela('Não foram movidos', `<ul>${falhas.map(x => `<li style="overflow-wrap:anywhere">${esc(x)}</li>`).join('')}</ul><p class="dica">Continuam onde estavam.</p>`);
}

// ---------- formulário: o arquivo escolhido vai para a pasta padrão ao salvar ----------
function pegarComOrigem(inp) { // no lugar da janela comum, a que permite tirar o original de onde está
  inp.addEventListener('click', async e => {
    if (!dirPadrao || typeof showOpenFilePicker !== 'function' || inp.hasAttribute('capture')) return; e.preventDefault();
    try { const [h] = await showOpenFilePicker({ id: 'saude-origem', types: [{ description: 'Foto ou PDF', accept: { 'application/pdf': ['.pdf'], 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.heic'] } }] }), f = await h.getFile(), dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.origem = { h, f }; ['input', 'change'].forEach(t => inp.dispatchEvent(new Event(t, { bubbles: true }))); }
    catch (x) { if (x.name !== 'AbortError') { console.warn(x); toast('Não consegui abrir o arquivo.'); } } });
}
const origemDe = (inp, e) => !e.isTrusted && inp.origem || { f: inp.files[0] }; // sem a janela própria (câmera, arrastado), só dá para copiar
async function liberarOrigens(l) { // antes de enviar, enquanto o clique ainda vale
  if (!dirPadrao || !l.length || !await autorizar(dirPadrao)) return false; for (const { h } of l) if (h?.remove && !await dirPadrao.resolve(h)) await autorizar(h, `Para tirar “${h.name}” de onde está, depois de copiado para a pasta padrão, o navegador pede autorização.`); return true;
}
async function guardarNovos(l) { // [endereço no site, origem]; devolve o que dizer
  const diz = []; for (const [p, { h, f }] of l) try {
    if (h && await dirPadrao.resolve(h)) continue; const sub = subpastaDe(p); if (!sub) continue; const [, t] = await gravarNaPadrao(sub, nomeParaGuardar(p, f.name), f); await anotarMovido(f.name, `${dirPadrao.name}/${sub}/${t}${extDe(f.name).toLowerCase()}`);
    const tira = h?.remove && await temLicenca(h) && await codigoArq(await h.getFile()) === await codigoArq(f); if (tira) await h.remove(); diz.push(`Arquivo ${tira ? 'movido' : 'copiado'} para ${dirPadrao.name}, ${sub}.`);
  } catch (e) { console.warn(e); diz.push('Não consegui pôr o arquivo na pasta padrão.'); } return [...new Set(diz)].join(' ');
}

// ---------- o que está no site e não está na pasta padrão (lançado pelo celular, por exemplo) ----------
const comArquivo = () => [['despesas', 'comprovante_arquivo'], ['despesas', 'pagamento_arquivo'], ['exames', 'arquivo'], ['receitas', 'arquivo']].flatMap(([ent, c]) => D[ent].filter(r => meu(r) && r[c]).map(r => ({ ent, r, c, p: r[c] })));
function temPeloNome(x, nomes) { // o último código do começo do nome é o do próprio arquivo: em "R05 N12", a nota
  return nomes.some(n => { const [a, ...resto] = semExt(n).split(' - '); return resto.length && a.split(' ').at(-1) === codFim(x.ent, x.r) && / \(pagamento\)( \(\d+\))?$/.test(semExt(n)) === (x.c === 'pagamento_arquivo'); });
}
async function baixarFaltam() {
  if (CG.andando || !await autorizar(dirPadrao)) return; const arqs = []; andar('Olhando a pasta padrão'); try { await percorrer(dirPadrao, dirPadrao.name, (h, f) => { if (TIPOS_ARQ[extDe(f.name).slice(1).toLowerCase()] && !naLixeira(f.caminho)) arqs.push(f); }); } catch (e) { console.warn(e); CG.andando = ''; desenhar(); return toast('Não consegui ler a pasta padrão.'); }
  const nomes = arqs.map(f => f.name), cods = new Set(), falta = [], erros = []; let l = comArquivo().filter(x => !temPeloNome(x, nomes)), parou = 0;
  if (l.length) parou = await emFila(arqs, 'Conferindo', async f => { try { cods.add(await codigoArq(f)); } catch (e) { console.warn(e); erros.push(f.name); } });
  l = l.filter(x => ![...cods].some(c => x.p.includes(c))); if (!parou) parou = await emFila(l, 'Comparando', async x => { try { const b = await ok(sb.storage.from('documentos').download(x.p)); if (!cods.has(await codigoArq(b))) falta.push({ ...x, b }); } catch (e) { console.warn(e); erros.push(codigoDe(x.ent, x.r)); } });
  CG.andando = ''; desenhar(); if (parou) return toast('Parei. Nada foi gravado.'); const aviso = erros.length ? `<p class="dica">Não consegui conferir: ${esc(erros.slice(0, 5).join(', '))}${erros.length > 5 ? ` e mais ${erros.length - 5}` : ''}.</p>` : '';
  if (!falta.length) return erros.length ? void janela('Pasta padrão', '<p style="margin-top:0">O que consegui conferir já está na pasta padrão.</p>' + aviso) : toast('Tudo o que está no site já está na pasta padrão.');
  const nome = x => nomeParaGuardar(x.p, (limpaNome(String(x.r[TIT[x.ent]] || '').split('\n')[0]).slice(0, 60).trim() || 'sem descrição') + extDe(x.p));
  janela(`${plural(falta.length, 'arquivo do site não está', 'arquivos do site não estão')} na pasta padrão`, `<p style="margin-top:0">Os marcados são gravados em ${esc(dirPadrao.name)}. Foto reduzida ao enviar pode aparecer aqui mesmo que a original já esteja na pasta: nesse caso, desmarque.</p>${aviso}${falta.map((x, i) => `<div class="item"><input type="checkbox" data-f="${i}" checked aria-label="Gravar ${esc(nome(x))}"><div class="c"><span style="overflow-wrap:anywhere">${esc(nome(x) + extDe(x.p))}</span><small>${subpastaDe(x.p)}</small></div></div>`).join('')}<div class="linha"><span class="sp"></span><button class="btn primary" type="button" data-gravar>Gravar na pasta padrão</button></div>`, async (b, d, fim) => {
    if (!('gravar' in b.dataset)) return; b.disabled = true; let n = 0, ruim = 0; for (const c of $$('[data-f]:checked', d)) { const x = falta[c.dataset.f]; try { await gravarNaPadrao(subpastaDe(x.p), nome(x), new File([x.b], 'x' + extDe(x.p), { type: x.b.type })); n++; } catch (e) { console.warn(e); ruim++; } }
    fim(); toast(`${plural(n, 'arquivo gravado', 'arquivos gravados')} na pasta padrão.${ruim ? ` ${plural(ruim, 'falhou', 'falharam')}.` : ''}`); });
}
function painelMover() {
  const n = dirPadrao ? paraPadrao().length : 0;
  return `<div class="painel"${n || !dirPadrao ? ' style="border-color:var(--accent)"' : ''}><div class="linha" style="margin:0"><div style="flex:1 1 260px"><b>${!dirPadrao ? 'Escolha a sua pasta padrão' : n ? plural(n, 'arquivo lançado está fora da pasta padrão', 'arquivos lançados estão fora da pasta padrão') : 'Pasta padrão'}</b><p class="dica" style="margin:4px 0 0;overflow-wrap:anywhere">${!dirPadrao ? 'O que você lançar passa a ser movido para ela pelo próprio site, já com o nome padrão.' : esc(lugarPadrao()) + (n ? '. O site confere a cópia antes de tirar o original.' : '')}</p></div>${dirPadrao ? '<button class="btn small" data-baixar-faltam>Baixar o que falta</button>' : ''}<button class="btn${dirPadrao ? ' small' : ' primary'}" data-padrao>${dirPadrao ? 'Trocar' : 'Escolher'}</button>${n ? '<button class="btn primary" data-mover-padrao>Mover agora</button>' : ''}</div></div>`;
}
