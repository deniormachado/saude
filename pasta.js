'use strict';
// Pasta padrão direto pelo navegador (Chrome e Edge no computador), só nas pastas que a pessoa autoriza. Nos outros navegadores fica o comando do PowerShell (carga.js).
// Ordem fixa ao mover: gravar a cópia, ler de volta e comparar, anotar de onde veio e só então tirar o original.
const podeMover = typeof showDirectoryPicker === 'function' && !matchMedia('(pointer: coarse)').matches;
let dirPadrao = null; const origens = new Map(), dentroDe = new Map(); // pastas autorizadas, pelo nome; e onde fica a padrão dentro de cada uma
const chaveDir = () => 'dir|' + eu, minusc = s => s.normalize('NFC').toLowerCase(), extDe = n => /\.[a-z0-9]{1,5}$/i.exec(n)?.[0] || '', lugarPadrao = () => pastaPadrao() || dirPadrao?.name || ''; // a padrão fica ao sair do site; as outras saem com a lista
const codigoArq = async f => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);

async function carregarPastas() {
  if (!podeMover) return; try { dirPadrao = await local('readonly', s => s.get(chaveDir())) || null; const faixa = IDBKeyRange.bound(chave('raiz|'), chave('raiz|\uffff')), [ks, hs] = await Promise.all([local('readonly', s => s.getAllKeys(faixa)), local('readonly', s => s.getAll(faixa))]); ks.forEach((k, i) => origens.set(k.slice(chave('raiz|').length), hs[i])); await verDentro(); } catch (e) { console.warn(e); }
}
async function verDentro() { // '' = a pasta inteira já está na padrão; 'pasta/SALUS/' = a padrão fica dentro dela; null = estão separadas
  dentroDe.clear(); if (dirPadrao) for (const [n, h] of origens) try { const b = await dirPadrao.resolve(h) ? null : await h.resolve(dirPadrao); dentroDe.set(n, await dirPadrao.resolve(h) ? '' : b ? [n, ...b].join('/') + '/' : null); } catch (e) { console.warn(e); dentroDe.set(n, null); }
}
function dentroPadrao(o) { // arquivo da lista que já está na pasta padrão
  const n = pastaDe(o); if (dentroDe.has(n)) { const p = dentroDe.get(n); return p !== null && minusc(o).startsWith(minusc(p)); }
  const p = pastaPadrao(), e = baseDe(n); if (e && p) return minusc(enderecoDe(o, e)).startsWith(minusc(p + (p.startsWith('/') ? '/' : '\\'))); return !!dirPadrao && mesmo(n, dirPadrao.name);
}
const rotuloDe = async h => { for (const [k, o] of origens) if (await o.isSameEntry(h)) return k; return ''; }; // como uma pasta já autorizada se chama na lista
async function novaOrigem(h, nome) { // devolve o nome da pasta na lista: outra pasta de mesmo nome vira "Saúde (2)", para os arquivos de uma não se misturarem com os da outra. O nome sem número fica para a padrão
  let n = await rotuloDe(h), i = 1; const nova = !n; if (nova) { const pad = dirPadrao && !await dirPadrao.isSameEntry(h) ? dirPadrao.name : ''; n = nome || h.name; while (!nome && (origens.has(n) || pad && mesmo(n, pad))) n = `${h.name} (${++i})`; }
  if (nova) { conferidos.delete(n); const { [n]: velho, ...resto } = enderecos(); if (velho) localStorage.setItem('saude-pastas', JSON.stringify(resto)); } // o endereço guardado podia ser de outra pasta com este nome
  origens.set(n, h); await verDentro(); try { await local('readwrite', s => s.put(h, chave('raiz|' + n))); } catch (e) { console.warn(e); } return n;
}
async function mesmoLugar(a, b) { // o mesmo arquivo do computador visto por duas pastas da lista, uma dentro da outra: não é repetido
  const x = origens.get(pastaDe(a)), y = origens.get(pastaDe(b)); if (!x || !y) return false; const fim = o => o.split('/').slice(1), p = await x.resolve(y), q = p ? null : await y.resolve(x);
  return p ? mesmo(fim(a).join('/'), [...p, ...fim(b)].join('/')) : !!q && mesmo([...q, ...fim(a)].join('/'), fim(b).join('/'));
}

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
  if (Object.values(SUBPASTAS).some(s => mesmo(s, h.name)) && !await confirmar(`Usar “${h.name}” como pasta padrão?`, `O site cria dentro da pasta padrão as subpastas ${Object.values(SUBPASTAS).join(', ')}. Se “${h.name}” já é uma delas, cancele e escolha a pasta de cima.`, 'Usar assim mesmo')) return false;
  try { const n = 'teste do site ' + crypto.randomUUID() + '.txt', b = new Blob(['teste']); if (!await escrever(h, n, b)) throw new Error('teste'); await h.removeEntry(n); } catch (e) { console.warn(e); toast('Não consegui gravar nessa pasta. Escolha outra.'); return false; }
  const p = pastaPadrao(); if (p && !mesmo(p.split(/[\\/]/).at(-1), h.name)) { const x = padroes(); delete x[eu]; localStorage.setItem('saude-padrao', JSON.stringify(x)); }
  dirPadrao = h; await verDentro(); try { await local('readwrite', s => s.put(h, chaveDir())); toast(`Pasta padrão: ${h.name}. Testei a gravação e deu certo.`); } catch (e) { console.warn(e); toast('A pasta vale até fechar a página: este navegador não a guardou.'); } return true;
}
async function buscarEm(n) { // 1: na pasta padrão, sem perguntar qual; 2: em outra, já com licença para mover. Quem decide o que entra é a pasta, e não o botão (dentroPadrao)
  if (CG.andando) return; const h = n === 1 ? dirPadrao : await abrirSeletor('saude-outra'); if (!h) return; if (n === 1 && !await autorizar(h, `O navegador vai pedir autorização para o site abrir “${h.name}”.`)) return toast('Sem a autorização da pasta, não dá para buscar.');
  if (n === 2 && await dirPadrao.resolve(h)) toast('Esta é a sua pasta padrão: entra tudo o que é de saúde.');
  const nome = await novaOrigem(h), l = []; andar('Abrindo a pasta'); try { await percorrer(h, nome, (a, f) => l.push(f)); } catch (e) { console.warn(e); CG.andando = ''; desenhar(); return toast(`Não consegui abrir “${h.name}”. Veja se o disco ou o Google Drive está ligado.`); } CG.andando = ''; if (!l.length) { desenhar(); return toast('A pasta está vazia.'); } await lerPasta(l, dentroPadrao);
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
async function gravarLivre(dir, nome, f, reusa) { // devolve o nome usado, sem extensão; nome ocupado ganha " (2)". reusa: se já houver lá um igual, com o mesmo nome, fica esse
  const ext = extDe(f.name), nomes = new Set(); for await (const k of dir.keys()) nomes.add(minusc(k));
  for (let i = 1; ; i++) { const t = i > 1 ? `${nome} (${i})` : nome, igual = reusa && nomes.has(minusc(t + ext)); if (!igual && [...nomes].some(k => semExt(k) === minusc(t))) continue; if (await escrever(dir, t + ext, f)) return t; }
}
async function gravarNaPadrao(sub, nome, f) { const dir = await dirPadrao.getDirectoryHandle(sub, { create: true }); return [dir, await gravarLivre(dir, nome, f, true)]; }
async function acrescentar(dir, arq, linha) {
  const h = await dir.getFileHandle(arq, { create: true }), n = (await h.getFile()).size, w = await h.createWritable({ keepExistingData: true }); await w.write({ type: 'write', position: n, data: linha + '\r\n' }); await w.close();
}
const anotarMovido = (de, para) => acrescentar(dirPadrao, 'arquivos movidos.txt', `${de} | ${para}`);
async function acharArq(o) { // [pasta, arquivo] a partir das pastas autorizadas
  const p = o.split('/'); let d = origens.get(p[0]); for (const x of p.slice(1, -1)) d = await d.getDirectoryHandle(x); return [d, await d.getFileHandle(p.at(-1))];
}
async function mdDoPar(d, nome) { // o .md de mesmo nome, quando só há um documento com esse nome
  const base = minusc(semExt(nome)), l = []; for await (const k of d.keys()) if (minusc(semExt(k)) === base && k !== nome) l.push(k); return l.length === 1 && /\.md$/i.test(l[0]) ? l[0] : '';
}
async function levarMd(d, md, dir, t) { if (!md || !await escrever(dir, t + '.md', await (await d.getFileHandle(md)).getFile())) return false; await d.removeEntry(md); return true; }
function registroDe(h) { // o registro que guarda este arquivo, pelo código do conteúdo ou pelo endereço no site
  if (h) for (const [ent, c] of [['despesas', 'comprovante_arquivo'], ['despesas', 'pagamento_arquivo'], ['exames', 'arquivo'], ['receitas', 'arquivo']]) { const r = D[ent].find(x => meu(x) && x[c]?.includes(h)); if (r) return [ent, r, c]; } return null;
}
const codFim = (ent, r) => codigoDe(ent, r).split(' ').at(-1);
function nomeParaGuardar(h, original) { // o nome padrão ou, se falta tipo, data ou pessoa, o código e o nome que o arquivo tinha
  const x = registroDe(h); if (!x) return semExt(original); const [ent, r, c] = x, orig = limpaNome(semExt(original)), cod = codFim(ent, r); return (nomeDoReg(ent, r) || (norm(orig).startsWith(norm(cod) + ' ') ? orig : `${cod} - ${orig}`)) + (c === 'pagamento_arquivo' ? ' (pagamento)' : '');
}
async function moverUm(o, sub, r, h = r) { // r: como achar o registro (registroDe); h: o código do conteúdo
  const [d, a] = await acharArq(o), f = await a.getFile(); if (await dirPadrao.resolve(a)) return; if (await codigoArq(f) !== h) throw new Error('o arquivo mudou depois de lançado'); await levarPara(d, a, f, o, sub, r);
}
async function levarPara(d, a, f, o, sub, r) { // da pasta d para a subpasta da padrão, com o nome do registro; devolve se algo mudou
  const md = await mdDoPar(d, a.name), [dir, t] = await gravarNaPadrao(sub, nomeParaGuardar(r, a.name), f), lugar = `${dirPadrao.name}/${sub}/${t}`; if (mesmo(o, lugar + extDe(f.name))) return false; await anotarMovido(o, lugar + extDe(f.name)); await d.removeEntry(a.name);
  if (await levarMd(d, md, dir, t)) await anotarMovido([...o.split('/').slice(0, -1), md].join('/'), lugar + '.md'); return true;
}
async function liberarPastas(nomes) { // devolve as que ficaram sem autorização
  if (dirPadrao) await novaOrigem(dirPadrao); const pula = new Set(); for (const n of new Set(nomes)) {
    if (!n) { pula.add(n); continue; } if (origens.has(n)) { if (!await autorizar(origens.get(n))) pula.add(n); continue; }
    const real = nomeReal(n), outra = real !== n; let aviso = '', h = null;
    while (!h) { // pasta errada: diz por quê e pergunta de novo
      if (!await confirmar(`Onde está a ${outra ? 'outra ' : ''}pasta “${real}”?`, `${aviso}Escolha ${outra ? 'a que na lista é ' : ''}“${n}” na janela que vai abrir, para o site poder mexer nos arquivos dela.`, 'Escolher') || !(h = await abrirSeletor('saude-origem'))) break;
      const ja = await rotuloDe(h); if (![n, semNumero(n)].some(x => mesmo(h.name, x))) aviso = `A que você escolheu se chama “${h.name}”. `; else if (ja && !mesmo(ja, n)) aviso = `A que você escolheu já está na lista, como “${ja}”. `; else break; h = null;
    }
    if (!h) pula.add(n); else if (await novaOrigem(h, n) !== n) origens.set(n, h);
  } return pula;
}
async function umPorUm(l, rotulo, faz, ficou) { // cada item começa pelo arquivo; o que falha fica como estava e aparece no fim
  const falhas = []; let feitos = 0; CG.parar = false; for (const x of l) { if (CG.parar) break; andar(`${rotulo} ${feitos + falhas.length + 1} de ${l.length}`); try { await faz(x); feitos++; } catch (e) { console.warn(e); falhas.push(`${x[0]}: ${e.name === 'NotFoundError' ? 'não está mais nessa pasta' : e.message}`); } }
  CG.andando = ''; await gravarLista(); await limparArquivos(); desenhar(); return () => { if (falhas.length) janela(ficou, `<ul>${falhas.map(x => `<li style="overflow-wrap:anywhere">${esc(x)}</li>`).join('')}</ul><p class="dica">Continuam como estavam.</p>`); return feitos; };
}
async function semAcesso(comando) { if (await confirmar('O site ficou sem acesso à pasta', 'Nada mudou. Se o navegador não libera essa pasta, dá para usar um comando do PowerShell no lugar.', 'Copiar comando')) await comando(); }
async function moverParaPadrao(so) { // so: apenas os que acabaram de ser lançados
  if (CG.andando) return; if (!await autorizar(dirPadrao)) return toast('Sem a autorização da pasta padrão, nada foi movido.');
  const lista = () => paraPadrao().filter(([o]) => !so || so.has(o)), pula = await liberarPastas(lista().map(([o]) => pastaDe(o))), l = lista().filter(([o]) => !pula.has(pastaDe(o))); if (!l.length) { desenhar(); return toast(pula.size ? 'Nada foi movido.' : 'Os arquivos já estão na pasta padrão.'); }
  const fim = await umPorUm(l, 'Movendo', async ([o, sub]) => { const x = CG.fora.find(x => x[0] === o && x[1] === 'já lançado'); await moverUm(o, sub, x[3], x[4]); CG.fora = CG.fora.filter(x => x[0] !== o); }, 'Não foram movidos'); toast(`${plural(fim(), 'arquivo movido', 'arquivos movidos')} para a pasta padrão.`);
}

// ---------- Lixeira e nomes: na própria pasta do arquivo ----------
const saiuDe = o => { CG.docs = CG.docs.filter(x => x.onde !== o); CG.fora = CG.fora.filter(x => x[0] !== o); };
async function porNaLixeira(d, a, f, o) {
  const md = await mdDoPar(d, a.name), lx = await d.getDirectoryHandle(LIXEIRA, { create: true }), t = await gravarLivre(lx, semExt(a.name), f); await d.removeEntry(a.name); saiuDe(o); await levarMd(d, md, lx, t);
}
async function moverParaLixeira() {
  const l0 = paraLixeira(); if (CG.andando || !await confirmar(`Mover ${plural(l0.length, 'arquivo', 'arquivos')} para a ${LIXEIRA}?`, `Cada um vai para a subpasta "${LIXEIRA}" da pasta onde está. Nada é apagado de vez: para voltar atrás, tire o arquivo de lá.`, 'Mover')) return;
  const pula = await liberarPastas(l0.flat().filter(Boolean).map(pastaDe)), l = l0.filter(x => !x.some(o => o && pula.has(pastaDe(o)))); if (!l.length) return semAcesso(copiarComando);
  const fim = await umPorUm(l, 'Movendo', async ([o, orig]) => {
    const [d, a] = await acharArq(o), f = await a.getFile(), doc = CG.docs.find(x => x.onde === o); if (doc && await codigoArq(f) !== doc.h) throw new Error('o arquivo mudou depois de lido');
    if (orig) { if (await mesmoLugar(o, orig)) throw new Error('ficou no lugar, porque é o próprio original, visto por outra pasta'); let g; try { g = await (await acharArq(orig))[1].getFile(); } catch { throw new Error('ficou no lugar, porque não achei o original'); } if (!doc && await codigoArq(g) !== await codigoArq(f)) throw new Error('ficou no lugar, porque não é mais igual ao original'); }
    await porNaLixeira(d, a, f, o);
  }, 'Não foram para a ' + LIXEIRA); toast(`${plural(fim(), 'arquivo movido', 'arquivos movidos')} para a ${LIXEIRA}.`);
}
function mudouNome(de, para, f) { // a lista acompanha o nome, sem precisar adicionar a pasta de novo
  const d = CG.docs.find(x => x.onde === de); trocouNome(d?.h, de, para, d && new File([f], f.name, { type: d.f.type })); CG.nomes = CG.nomes.filter(x => x[0] !== de);
  CG.fora = CG.fora.map(x => { const y = [...x]; if (y[0] === de) y[0] = para; if (y[2] === de) { y[2] = para; y[1] = 'repetido: igual a ' + para; } return y; });
}
async function renomearJa(v) { // [{ onde, novo }]
  const pula = await liberarPastas(v.map(x => pastaDe(x.onde))), l = v.filter(x => !pula.has(pastaDe(x.onde))).map(x => [x.onde, x.novo, x.h]); if (!l.length) return semAcesso(() => copiarNomes(v)); await usarGuardados(l.map(x => x[0]));
  const fim = await umPorUm(l, 'Renomeando', async ([o, novo, h]) => {
    const [d, a] = await acharArq(o), f = await a.getFile(); if (h && await codigoArq(f) !== h) throw new Error('o arquivo mudou depois de lido');
    const md = await mdDoPar(d, a.name), t = await gravarLivre(d, novo, f), nome = t + extDe(a.name); try { await acrescentar(await d.getDirectoryHandle(LIXEIRA, { create: true }), ANOTACAO, `${nome}  <-  ${a.name}`); } catch (e) { await d.removeEntry(nome); throw e; } await d.removeEntry(a.name);
    const para = [...o.split('/').slice(0, -1), nome].join('/'); mudouNome(o, para, await (await d.getFileHandle(nome)).getFile()); CG.nomes.push([para, a.name]); await levarMd(d, md, d, t);
  }, 'Não foram renomeados'); toast(`${plural(fim(), 'arquivo renomeado', 'arquivos renomeados')}.`);
}
async function desfazerJa(v) { // [[endereço atual, nome antigo com extensão]]
  const pula = await liberarPastas(v.map(x => pastaDe(x[0]))), l = v.filter(x => !pula.has(pastaDe(x[0]))); if (!l.length) return semAcesso(() => copiarDesfazer(v)); await usarGuardados(l.map(x => x[0]));
  const fim = await umPorUm(l, 'Voltando', async ([o, antigo]) => {
    const [d, a] = await acharArq(o), f = await a.getFile(); if (await existe(d, antigo)) throw new Error('já existe outro arquivo com o nome antigo'); const md = await mdDoPar(d, a.name);
    if (!await escrever(d, antigo, f)) throw new Error('já existe outro arquivo com o nome antigo'); await d.removeEntry(a.name); mudouNome(o, [...o.split('/').slice(0, -1), antigo].join('/'), await (await d.getFileHandle(antigo)).getFile()); await levarMd(d, md, d, semExt(antigo));
    try { const lx = await d.getDirectoryHandle(LIXEIRA), h = await lx.getFileHandle(ANOTACAO), r = (await (await h.getFile()).text()).split(/\r?\n/).filter(Boolean), i = r.map(x => x.replace(/^\ufeff/, '')).lastIndexOf(`${a.name}  <-  ${antigo}`); if (i >= 0) { r.splice(i, 1); if (r.length) { const w = await h.createWritable(); await w.write(r.join('\r\n') + '\r\n'); await w.close(); } else await lx.removeEntry(ANOTACAO); } } catch (e) { console.warn(e); } // só a anotação ficou para trás
  }, 'Ficaram com o nome novo'); toast(`${plural(fim(), 'nome desfeito', 'nomes desfeitos')}.`);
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
    const dentro = h && await dirPadrao.resolve(h), sub = subpastaDe(p); if (!sub) continue;
    if (dentro) { if (!porCodigo().has(codigoNoNome(f.name))) { f.caminho = [dirPadrao.name, ...dentro].join('/'); await acertarNome(f, p); diz.push('O arquivo ganhou o nome padrão.'); } continue; } // já estava na pasta padrão: sem o código no nome, voltaria como novo
    const [, t] = await gravarNaPadrao(sub, nomeParaGuardar(p, f.name), f); await anotarMovido(f.name, `${dirPadrao.name}/${sub}/${t}${extDe(f.name).toLowerCase()}`);
    const tira = h?.remove && await temLicenca(h) && await codigoArq(await h.getFile()) === await codigoArq(f); if (tira) await h.remove(); diz.push(`Arquivo ${tira ? 'movido' : 'copiado'} para ${dirPadrao.name}, ${sub}.`);
  } catch (e) { console.warn(e); diz.push('Não consegui pôr o arquivo na pasta padrão.'); } return [...new Set(diz)].join(' ');
}

// ---------- o que está no site e não está na pasta padrão (lançado pelo celular, por exemplo) ----------
const comArquivo = () => [['despesas', 'comprovante_arquivo'], ['despesas', 'pagamento_arquivo'], ['exames', 'arquivo'], ['receitas', 'arquivo']].flatMap(([ent, c]) => D[ent].filter(r => meu(r) && r[c]).map(r => ({ ent, r, c, p: r[c] })));
const PAGTO = ' (pagamento)', umCodigo = c => c.replace(/^A(?=\d)/, 'R'); // receita e anexo são o mesmo cadastro: quando um vira o outro, o número continua
const codigoDoArq = ({ ent, r, c }) => umCodigo(codFim(ent, r)) + (c === 'pagamento_arquivo' ? PAGTO : ''), porCodigo = () => new Map(comArquivo().map(x => [codigoDoArq(x), x]));
function codigoNoNome(n) { // o último código do começo do nome é o do próprio arquivo: em "R05 N12", a nota
  const t = semExt(n), [a, ...resto] = t.split(' - '); return resto.length ? umCodigo(a.split(' ').at(-1)) + (/ \(pagamento\)( \(\d+\))?$/.test(t) ? PAGTO : '') : '';
}
const temPeloNome = (x, nomes) => nomes.some(n => codigoNoNome(n) === codigoDoArq(x));
const ehDoc = f => !naLixeira(f.caminho) && !!TIPOS_ARQ[extDe(f.name).slice(1).toLowerCase()], ehPdf = n => /\.pdf$/i.test(n);
const daCarga = p => /\/[0-9a-f]{40}\./.test(p); // a Carga inicial põe no endereço o código do conteúdo; o formulário, não
function podeSer(f, p, tams, h) { // f pode ser o que está no site em p? h: o código do conteúdo de f, se já se sabe
  const pdf = ehPdf(p), t = tams.get(p), igual = !t || t === f.size; if (ehPdf(f.name) !== pdf) return false;
  return h && daCarga(p) ? p.includes(h) || !pdf && igual : !pdf || igual; // o PDF vai inteiro para o site; a foto é reduzida, e a que veio do formulário não dá para comparar
}
async function tamanhosNoSite() { // endereço → tamanho do que o usuário guardou no site; sem resposta, só não faz esta conferência
  const m = new Map(); try { for (let de = 0, l = []; !de || l.length === 100; de += 100) { l = await ok(sb.storage.from('documentos').list(eu, { limit: 100, offset: de })); l.forEach(x => { if (x.metadata?.size) m.set(`${eu}/${x.name}`, +x.metadata.size); }); } } catch (e) { console.warn(e); } return m;
}
async function noSite(f, h, tams) { // como achar (registroDe) o registro que já guarda este documento, tenha o arquivo o nome que tiver. O da Carga inicial leva no nome o código do conteúdo; o do formulário, não: se o tamanho for igual, baixa e compara
  if (registroDe(h)) return h; for (const [p, t] of tams) if (t === f.size && !daCarga(p) && registroDe(p)) try { if (await codigoArq(await ok(sb.storage.from('documentos').download(p))) === h) return p; } catch (e) { console.warn(e); } return '';
}

// ---------- o documento foi trocado: na pasta padrão, o arquivo antigo não pode ficar com o código do novo ----------
const codigoDono = r => { const x = registroDe(r); return x ? codigoDoArq({ ent: x[0], r: x[1], c: x[2] }) : ''; };
async function acertarNome(f, r) { // r: como achar o registro que guarda o arquivo agora; sem ele, o documento saiu do site, e o arquivo vai para a Lixeira
  let d = dirPadrao; for (const x of f.caminho.split('/').slice(1, -1)) d = await d.getDirectoryHandle(x); const a = await d.getFileHandle(f.name);
  const foi = !r || await levarPara(d, a, f, f.caminho, subpastaDe(r), r); if (!r) await porNaLixeira(d, a, f, f.caminho); else if (foi) saiuDe(f.caminho); guardarLista(); return foi;
}
async function acertarCodigos(l) { // ao trocar neste computador: [código, de quem é o antigo quando o conteúdo não diz (foto), arquivo novo, renomeia mesmo sem mudar o código]; devolve o que dizer
  let foram = 0, nomes = 0; if (l.length) try {
    const arqs = []; await percorrer(dirPadrao, dirPadrao.name, (h, f) => { if (ehDoc(f) && l.some(([c]) => c === codigoNoNome(f.name))) arqs.push(f); }); const tams = arqs.length ? await tamanhosNoSite() : null;
    for (const [c, reserva, novo, renomeia] of l) for (const f of arqs.filter(f => codigoNoNome(f.name) === c)) { const h = await codigoArq(f); if (novo && await codigoArq(novo) === h) continue;
      const r = await noSite(f, h, tams) || reserva, dono = r && codigoDono(r); if (dono !== c || renomeia) { const foi = await acertarNome(f, dono ? r : ''); if (!dono) foram++; else if (renomeia && foi) nomes++; } }
  } catch (e) { console.warn(e); } return (foram ? ` O arquivo anterior foi para a ${LIXEIRA} da pasta.` : '') + (nomes ? ' O arquivo na pasta padrão acompanhou.' : '');
}
async function trocado(f, h, tams, donos) { // a troca foi feita em outro aparelho: devolve como achar o registro certo, '' se o documento saiu do site, ou null se o nome está certo ou não há como saber
  const c = codigoNoNome(f.name), x = donos.get(c); if (!/^[RNE]\d+( \(pagamento\))?$/.test(c) || x && (x.p.includes(h) || tams.get(x.p) === f.size)) return null;
  const r = await noSite(f, h, tams), dono = r && codigoDono(r); return dono ? dono === c ? null : r : x && !podeSer(f, x.p, tams, h) ? '' : null;
}
async function baixarFaltam() {
  if (CG.andando || !await autorizar(dirPadrao)) return; const arqs = []; andar('Olhando a pasta padrão'); try { await percorrer(dirPadrao, dirPadrao.name, (h, f) => { if (ehDoc(f)) arqs.push(f); }); } catch (e) { console.warn(e); CG.andando = ''; desenhar(); return toast('Não consegui ler a pasta padrão.'); }
  const cods = new Set(), falta = [], erros = [], tams = await tamanhosNoSite(), donos = porCodigo(), certos = new Map(); let parou = 0; // certos: arquivo que está com o código de outro documento → o registro dele (trocado)
  const semNome = fora => { const nomes = arqs.filter(f => !fora(f)).map(f => f.name); return comArquivo().filter(x => !temPeloNome(x, nomes)); };
  if (semNome(f => { const x = donos.get(codigoNoNome(f.name)); return x && !podeSer(f, x.p, tams); }).length) parou = await emFila(arqs, 'Conferindo', async f => { try { const h = await codigoArq(f); cods.add(h); const r = await trocado(f, h, tams, donos); if (r !== null) certos.set(f, r); } catch (e) { console.warn(e); erros.push(f.name); } });
  for (const [f, r] of [...certos]) if (r && !donos.has(codigoNoNome(f.name)) && arqs.some(g => !certos.has(g) && codigoNoNome(g.name) === codigoDono(r))) certos.delete(f); // o código não é de nenhum registro meu, e o documento já está aqui com o nome certo: pode ser do cônjuge, e fica como está
  const l = semNome(f => certos.has(f)).filter(x => ![...cods].some(c => x.p.includes(c))); if (!parou) parou = await emFila(l, 'Comparando', async x => { try { const b = await ok(sb.storage.from('documentos').download(x.p)); if (!cods.has(await codigoArq(b))) falta.push({ ...x, b }); } catch (e) { console.warn(e); erros.push(codigoDe(x.ent, x.r)); } });
  CG.andando = ''; desenhar(); if (parou) return toast('Parei. Nada foi gravado.'); const aviso = erros.length ? `<p class="dica">Não consegui conferir: ${esc(erros.slice(0, 5).join(', '))}${erros.length > 5 ? ` e mais ${erros.length - 5}` : ''}.</p>` : '';
  const acertos = [...certos].sort(([a], [b]) => donos.has(codigoNoNome(b.name)) - donos.has(codigoNoNome(a.name))); // primeiro o que está ocupando o código de outro
  if (!falta.length && !acertos.length) return erros.length ? void janela('Pasta padrão', '<p style="margin-top:0">O que consegui conferir já está na pasta padrão.</p>' + aviso) : toast('Tudo o que está no site já está na pasta padrão.');
  const nome = x => nomeParaGuardar(x.p, (limpaNome(String(x.r[TIT[x.ent]] || '').split('\n')[0]).slice(0, 60).trim() || 'sem descrição') + extDe(x.p));
  janela(falta.length ? `${plural(falta.length, 'arquivo do site não está', 'arquivos do site não estão')} na pasta padrão` : `${plural(acertos.length, 'arquivo', 'arquivos')} da pasta padrão para acertar`, `${falta.length ? `<p style="margin-top:0">Os marcados são gravados em ${esc(dirPadrao.name)}. Foto reduzida ao enviar pode aparecer aqui mesmo que a original já esteja na pasta: nesse caso, desmarque.</p>` : ''}${aviso}${falta.map((x, i) => `<div class="item"><input type="checkbox" data-f="${i}" checked aria-label="Gravar ${esc(nome(x))}"><div class="c"><span style="overflow-wrap:anywhere">${esc(nome(x) + extDe(x.p))}</span><small>${subpastaDe(x.p)}</small></div></div>`).join('')}${acertos.length ? `<p>Na pasta, com o código de outro documento, porque a troca foi feita em outro aparelho ou o arquivo foi mudado à mão. Os marcados são acertados:</p>${acertos.map(([f, r], i) => `<div class="item"><input type="checkbox" data-a="${i}" checked aria-label="Acertar ${esc(f.name)}"><div class="c"><span style="overflow-wrap:anywhere">${esc(f.name)}</span><small style="overflow-wrap:anywhere">${r ? `Passa a se chamar ${esc(nomeParaGuardar(r, f.name) + extDe(f.name))}` : `É diferente do que está no site: vai para a ${LIXEIRA} da pasta`}</small></div></div>`).join('')}` : ''}<div class="linha"><span class="sp"></span><button class="btn primary" type="button" data-gravar>${falta.length ? 'Gravar na pasta padrão' : 'Acertar'}</button></div>`, async (b, d, fim) => {
    if (!('gravar' in b.dataset)) return; b.disabled = true; let n = 0, m = 0, ruim = 0; for (const c of $$('[data-a]:checked', d)) try { await acertarNome(...acertos[c.dataset.a]); m++; } catch (e) { console.warn(e); ruim++; }
    for (const c of $$('[data-f]:checked', d)) { const x = falta[c.dataset.f]; try { await gravarNaPadrao(subpastaDe(x.p), nome(x), new File([x.b], 'x' + extDe(x.p), { type: x.b.type })); n++; } catch (e) { console.warn(e); ruim++; } }
    fim(); toast([(n || !m) && `${plural(n, 'arquivo gravado', 'arquivos gravados')} na pasta padrão.`, m && `${plural(m, 'arquivo acertado', 'arquivos acertados')}.`, ruim && `${plural(ruim, 'falhou', 'falharam')}.`].filter(Boolean).join(' ')); });
}
function painelMover() { // a escolha da pasta e o “Baixar o que falta” ficam no painel das buscas
  const n = dirPadrao ? paraPadrao().length : 0; if (!n) return '';
  return `<div class="painel" style="border-color:var(--accent)"><div class="linha" style="margin:0"><div style="flex:1 1 260px"><b>${plural(n, 'arquivo lançado está fora da pasta padrão', 'arquivos lançados estão fora da pasta padrão')}</b><p class="dica" style="margin:4px 0 0;overflow-wrap:anywhere">${esc(lugarPadrao())}. O site confere a cópia antes de tirar o original.</p></div><button class="btn primary" data-mover-padrao>Mover agora</button></div></div>`;
}
