'use strict';
// Cópia de segurança: um arquivo .zip com planilhas, os dados completos (dados.json) e as fotos e PDFs. Só o que é da própria pessoa.
const COPIA_DIAS = 7;
const ultimaCopia = () => D.perfis.find(p => p.id === eu)?.copia_em || null;
function avisoCopia() { // conta da última cópia ou, se nunca houve, do dia em que a conta foi criada
  const base = ultimaCopia() || D.perfis.find(p => p.id === eu)?.criado_em; if (!base || !['agenda', 'medicamentos', 'medicoes', 'receitas', 'despesas', 'exames'].some(k => D[k].some(meu))) return '';
  const n = -diasAte(isoLocal(new Date(base))); if (n < COPIA_DIAS) return '';
  return `<div class="aviso info">${ultimaCopia() ? `Sua última cópia de segurança foi há ${n} dias.` : 'Você ainda não baixou uma cópia de segurança dos seus dados.'} <button class="btn small" data-copia>Baixar cópia</button></div>`;
}

// ---------- arquivo .zip (sem compactar: fotos e PDFs já vêm compactados) ----------
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = u => { let c = -1; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const campos = (...l) => { const u = new Uint8Array(l.reduce((s, [t]) => s + t, 0)), v = new DataView(u.buffer); let p = 0; for (const [t, x] of l) { t === 2 ? v.setUint16(p, x, true) : v.setUint32(p, x, true); p += t; } return u; };
function montarZip(arqs, h = new Date()) { // arqs: { nome, corpo (Blob), crc }
  const hora = h.getHours() << 11 | h.getMinutes() << 5 | h.getSeconds() >> 1, dia = h.getFullYear() - 1980 << 9 | h.getMonth() + 1 << 5 | h.getDate(), partes = [], indice = []; let pos = 0, tam = 0;
  for (const a of arqs) {
    const nome = new TextEncoder().encode(a.nome), comum = [[2, 20], [2, 0x800], [2, 0], [2, hora], [2, dia], [4, a.crc], [4, a.corpo.size], [4, a.corpo.size], [2, nome.length], [2, 0]]; // 0x800: nome com acento
    const cab = campos([4, 0x04034b50], ...comum), ind = campos([4, 0x02014b50], [2, 20], ...comum, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]);
    partes.push(cab, nome, a.corpo); indice.push(ind, nome); pos += cab.length + nome.length + a.corpo.size; tam += ind.length + nome.length;
  }
  return new Blob([...partes, ...indice, campos([4, 0x06054b50], [2, 0], [2, 0], [2, arqs.length], [2, arqs.length], [4, tam], [4, pos], [2, 0])], { type: 'application/zip' });
}

// ---------- o que vai dentro ----------
const PLANILHAS = [['pessoas', 'Fichas'], ['agenda', 'Agenda'], ['medicamentos', 'Remédios'], ['medicoes', 'Medições'], ['receitas', 'Receitas'], ['despesas', 'Despesas'], ['exames', 'Exames'], ['limites_salus', 'Limites do Salus']];
const linhasDe = ent => D[TAB[ent] || ent].filter(meu);
function nomesDocs() { // documento guardado → nome legível dentro da cópia
  const m = new Map(), usados = new Set();
  for (const [ent] of PLANILHAS) for (const k of ENT[ent].campos.filter(k => k.t === 'file')) for (const r of linhasDe(ent)) {
    const p = r[k.c]; if (!p || m.has(p)) continue;
    const tipo = ent === 'exames' ? 'Exame' : ent === 'receitas' ? r.tipo : k.c === 'pagamento_arquivo' ? 'Pagamento' : 'Despesa', ext = /\.\w{1,5}$/.exec(p)?.[0] || '';
    const base = [r.data || r.data_despesa || r.data_emissao || 'sem data', tipo, quem(r), r.titulo || r.descricao || r.itens].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').slice(0, 90).replace(/[. ]+$/, '');
    let nome = base + ext; for (let i = 2; usados.has(nome.toLowerCase()); i++) nome = `${base} (${i})${ext}`; usados.add(nome.toLowerCase()); m.set(p, 'documentos/' + nome);
  }
  return m;
}
function celula(k, r, docs) {
  const v = r[k.c]; if (v == null || v === '') return ''; const op = k.op?.find(o => Array.isArray(o) && o[0] === v); if (op) return op[1];
  switch (k.t) {
    case 'date': return fmtData(v); case 'dh': return `${fmtData(isoLocal(new Date(v)))} ${fmtHora(v)}`; case 'mes': return `${v.slice(5, 7)}/${v.slice(0, 4)}`; case 'num': return exato(v); case 'check': return v ? 'Sim' : 'Não';
    case 'pessoa': return pessoa(v)?.nome || ''; case 'receita': { const x = D.receitas.find(x => x.id === v); return x ? rotReceita(x) : ''; } case 'file': return docs.get(v) || ''; case 'vis': return v === 'casal' ? 'Casal' : 'Só eu';
    case 'horas': return v.join(', '); case 'dias': return v.map(i => ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][i]).join(', '); default: return v;
  }
}
function planilhas(docs, doses) {
  const l = PLANILHAS.map(([ent, nome]) => { const ks = ENT[ent].campos.filter(k => k.c && k.c[0] !== '_'), rs = linhasDe(ent), pend = rs[0]?.pendencias;
    return [nome, [[...ks.map(k => k.r), ...(pend ? ['Pendências'] : [])], ...rs.map(r => [...ks.map(k => celula(k, r, docs)), ...(pend ? [r.pendencias.join(' | ')] : [])])]]; });
  l.push(['Resultados de exames', [['Exame', 'Data', 'Pessoa', 'Resultado', 'Valor', 'Unidade', 'Referência'], ...D.resultados.filter(meu).map(r => { const e = D.exames.find(x => x.id === r.exame_id) || {}; return [e.titulo, fmtData(e.data), quem(e), r.nome, r.valor != null ? exato(r.valor) : r.valor_texto, r.unidade, refTexto(r)]; })]],
    ['Doses', [['Data', 'Horário', 'Remédio', 'Situação', 'Unidades'], ...doses.map(x => [fmtData(x.data), x.horario, D.medicamentos.find(m => m.id === x.medicamento_id)?.nome, x.situacao, exato(x.quantidade)])]]);
  return l.filter(([, t]) => t.length > 1);
}

// ---------- preparar e baixar ----------
async function prepararCopia(anda, segue) {
  await carregar(); const doses = (await todas('doses', 'id', true)).filter(meu), docs = nomesDocs(), fila = [...docs], faltou = [], arqs = []; let feitos = 0;
  const por = async (nome, corpo) => { corpo = new Blob([corpo]); arqs.push({ nome, corpo, crc: crc32(new Uint8Array(await corpo.arrayBuffer())) }); };
  anda(0, docs.size);
  await Promise.all([1, 2, 3, 4].map(async () => { for (let x; segue() && (x = fila.shift());) { // quatro de cada vez
    try { await por(x[1], await ok(sb.storage.from('documentos').download(x[0]))); } catch (e) { console.error(e); faltou.push(x[1].slice(11)); } anda(++feitos, docs.size); } }));
  if (!segue()) return null;
  for (const [nome, t] of planilhas(docs, doses)) await por(`planilhas/${nome}.csv`, csv(t));
  const dados = Object.fromEntries(Object.entries({ ...D, doses }).filter(([k]) => k !== 'casais' && k !== 'perfis').map(([k, l]) => [k, l.filter(meu)]));
  await por('dados.json', JSON.stringify({ feita_em: new Date().toISOString(), documentos: Object.fromEntries(docs), ...dados }, null, 1));
  await por('LEIA-ME.txt', '\ufeff' + [`Cópia de segurança do Controle de Saúde, feita em ${fmtDH(new Date())}.`, '', 'planilhas: seus registros, para abrir no Excel.', 'documentos: suas fotos e PDFs.', 'dados.json: todos os dados completos, para uma eventual restauração.', '', 'Contém dados de saúde e não tem senha: guarde em lugar seguro.', ...(faltou.length ? ['', 'Não foi possível baixar:', ...faltou] : [])].join('\r\n'));
  return { zip: montarZip(arqs), docs: docs.size - faltou.length, registros: Object.values(dados).reduce((s, l) => s + l.length, 0), faltou };
}
function abrirCopia() {
  let c = null; const u = ultimaCopia();
  const d = janela('Cópia de segurança', `<div id="cpCorpo" role="status"></div><p class="dica">Vão todos os registros do seu login, inclusive os das crianças cadastradas nele, em planilhas, e as fotos e PDFs. O que é do cônjuge não vai: cada um baixa a sua cópia.</p><p class="dica">O arquivo tem dados de saúde e não tem senha: guarde em lugar seguro.${u ? ` Última cópia: ${fmtData(isoLocal(new Date(u)))}.` : ''}</p>${espaco == null ? '' : `<p class="dica">Espaço dos arquivos no site: ${usoEspaco()}.</p>`}`, async (b, _, fim) => {
    if ('denovo' in b.dataset) return preparar();
    if (!('guardar' in b.dataset)) return; baixar(`saude-${hoje()}.zip`, c.zip, 'application/zip'); b.disabled = true;
    await tentar(async () => { await ok(sb.from('perfis').update({ copia_em: 'now' }).eq('id', eu).select().single()); fim(); await atualizar(); toast('Cópia enviada para a pasta de downloads.'); }); b.disabled = false; // 'now': vale a hora do banco, não a do aparelho
  }), corpo = $('#cpCorpo', d), segue = () => d.isConnected, deNovo = '<button class="btn" data-denovo>Tentar de novo</button>';
  async function preparar() {
    corpo.innerHTML = '<p>Preparando…</p>';
    try { c = await prepararCopia((n, t) => { if (t) $('p', corpo).textContent = `Reunindo documentos: ${n} de ${t}`; }, segue); if (!c) return; } catch (e) { console.error(e); corpo.innerHTML = `<div class="aviso">${esc(explicar(e))}</div><div class="linha">${deNovo}</div>`; return; }
    const mb = c.zip.size / 1048576;
    corpo.innerHTML = `<p><b>Pronta para baixar.</b> ${plural(c.registros, 'registro', 'registros')} e ${plural(c.docs, 'documento', 'documentos')} (${mb < .1 ? 'menos de 0,1' : mb.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB).</p>${c.faltou.length ? `<div class="aviso">Não foi possível reunir ${plural(c.faltou.length, 'documento', 'documentos')}: ${esc(c.faltou.slice(0, 5).join('; '))}${c.faltou.length > 5 ? '…' : ''}</div>` : ''}<div class="linha">${c.faltou.length ? deNovo : ''}<button class="btn primary" data-guardar>${c.faltou.length ? 'Baixar assim mesmo' : 'Baixar cópia'}</button></div>`;
    $('[data-guardar]', corpo).focus();
  }
  preparar();
}
