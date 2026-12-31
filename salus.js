'use strict';
// Conferência com o Salus: cruza a lista de solicitações (colada, PDF ou CSV) com as despesas do site.
// O Salus não tem exportação documentada; por isso a leitura procura valor, data e situação, sem depender da ordem das colunas.
const SL = { texto: '', res: null };
const situacaoSalus = t => /nao enviad|rascunho|em preenchimento/.test(t) ? 'A enviar' : /cancelad/.test(t) ? 'Cancelada' : /indeferid|reprovad|negad|recusad/.test(t) ? 'Indeferida' : /devolvid|correcao|corrigir/.test(t) ? 'Devolvida' : /\bpag[oa]s?\b|creditad|reembolsad/.test(t) ? 'Paga' : /aprovad|deferid/.test(t) ? 'Aprovada' : /enviad|analise|recebid/.test(t) ? 'Enviada' : '';
const VALOR_BR = /(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})(?!\d)/g;
function lerListaSalus(texto) {
  const linhas = texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean), val = l => [...l.matchAll(VALOR_BR)].map(m => lerNum(m[0])), sit = l => situacaoSalus(norm(l));
  let blocos = linhas; const inicios = linhas.flatMap((l, i) => /^\d{4,}(\s|$)/.test(l) ? [i] : []), porId = inicios.map((a, k) => linhas.slice(a, inicios[k + 1]).join('\t'));
  if (porId.length && !linhas.some(l => val(l).length && sit(l)) && porId.every(b => val(b).length && sit(b))) blocos = porId; // lista do Salus: cada pedido começa no Id e termina na data da última situação
  else if (!linhas.some(l => val(l).length && sit(l))) { // cada coluna veio em uma linha: junta de situação em situação
    const iS = linhas.findIndex(sit), iV = linhas.findIndex(l => val(l).length); blocos = []; let b = [];
    if (iS >= 0 && iV >= 0) { const fimNaSituacao = iV < iS; linhas.forEach(l => { if (!fimNaSituacao && sit(l) && b.length) { blocos.push(b.join('\t')); b = []; } b.push(l); if (fimNaSituacao && sit(l)) { blocos.push(b.join('\t')); b = []; } }); if (b.length) blocos.push(b.join('\t')); }
  }
  const pedidos = [], duvidas = [];
  blocos.forEach(l => { const v = val(l), s = sit(l); if (v.length && s) { const n = norm(l);
    pedidos.push({ linha: l.replace(/\s*\t\s*/g, ' · '), valores: v, situacao: s, datas: [...n.matchAll(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/g)].map(m => `${m[3]}-${m[2]}-${m[1]}`), meses: [...n.matchAll(/(?<![\d\/])(\d{2})\/(20\d{2})\b/g)].map(m => `${m[2]}-${m[1]}`).concat([...n.matchAll(/\b([a-z]+)(?: de |\/| )(20\d{2})\b/g)].map(m => [MESES.indexOf(m[1]) + 1, m[2]]).filter(m => m[0]).map(m => `${m[1]}-${String(m[0]).padStart(2, '0')}`)), n }); }
    else if (v.length || s) duvidas.push(l); });
  return { pedidos, duvidas };
}
function cruzarSalus(texto) {
  const { pedidos, duvidas } = lerListaSalus(texto), minhas = D.despesas.filter(d => meu(d) && d.situacao !== 'Não pedir' && !jaFoi(d)), usadas = new Set(), pares = [];
  pedidos.forEach((p, i) => minhas.forEach(d => { // o valor precisa bater; número, data, mês e pessoa desempatam
    if (d.valor == null || !p.valores.some(v => Math.abs(v - d.valor) < .005)) return; const mes = d.data_despesa?.slice(0, 7), nome = norm(pessoa(d.pessoa_id)?.nome);
    const num = norm(d.comprovante_numero), pts = (num.length > 2 && new RegExp(`(?<!\\d)${num.replace(/[^a-z0-9]/g, '\\$&')}(?!\\d)`).test(p.n) ? 4 : 0) + (p.datas.includes(d.data_despesa) ? 3 : 0) + (mes && (p.meses.length ? p.meses.includes(mes) : p.datas.some(x => x.startsWith(mes))) ? 2 : 0) + (d.data_envio && p.datas.includes(d.data_envio) ? 1 : 0) + (nome && p.n.includes(nome) ? 1 : 0);
    pares.push({ i, d, pts });
  }));
  const R = { mudar: [], iguais: [], soSalus: [], soSite: [], duvidas, total: pedidos.length }, feito = new Set();
  pares.sort((a, b) => b.pts - a.pts).forEach(x => { if (feito.has(x.i) || usadas.has(x.d.id)) return; feito.add(x.i); usadas.add(x.d.id);
    const p = pedidos[x.i], empate = pares.some(y => y !== x && y.pts === x.pts && (y.i === x.i || y.d.id === x.d.id)), certo = x.pts >= 2 && !empate;
    const pago = p.situacao === 'Paga' ? p.valores.filter(v => v < x.d.valor + .005).at(-1) ?? null : null, novo = {}; // valor maior que o da despesa é outra coluna (limite, total)
    if (p.situacao !== 'Cancelada' && p.situacao !== x.d.situacao && !(x.d.situacao === 'Paga' && p.situacao === 'Aprovada')) novo.situacao = p.situacao; if (pago != null && Number(x.d.valor_pago) !== pago) novo.valor_pago = pago;
    if (p.situacao === 'Cancelada') R.iguais.push({ ...x, p, nota: 'cancelada no Salus: veja se há outro pedido' }); else if (Object.keys(novo).length) { const volta = novo.situacao && (['Paga', 'Indeferida'].includes(x.d.situacao) || (x.d.situacao === 'Aprovada' && ['A enviar', 'Enviada'].includes(p.situacao))); R.mudar.push({ ...x, p, novo, certo, volta, usar: certo && !volta }); } else R.iguais.push({ ...x, p, nota: certo ? '' : 'só o valor bate: confira' });
  });
  R.soSalus = pedidos.filter((p, i) => !feito.has(i) && p.situacao !== 'Cancelada');
  R.soSite = minhas.filter(d => !usadas.has(d.id) && ['Enviada', 'Devolvida', 'Aprovada', 'Paga'].includes(d.situacao)); return R;
}
function despesaDoSalus(p) { // a data da lista é a da última situação, não a da nota: vale o mês da despesa
  const mes = p.meses[0], categoria = ENT.despesas.campos.find(k => k.c === 'categoria').op.find(c => p.n.includes(norm(c)));
  return { ...(categoria && { categoria }), valor: p.valores[0], situacao: p.situacao, data_despesa: mes ? mes + '-01' : p.datas[0] || '', valor_pago: p.situacao === 'Paga' ? p.valores.filter(v => v <= p.valores[0]).at(-1) : null,
    observacoes: 'No Salus: ' + p.linha + (mes ? '\nO Salus só informa o mês: conferir o dia na nota.' : '') };
}
function telaSalus() {
  const R = SL.res, it = (t, s, a = '') => `<div class="item"><div class="c">${t}<small>${s}</small></div>${a ? `<div class="a">${a}</div>` : ''}</div>`, nome = d => `<button class="abre" data-abrir="despesas:${d.id}">${esc(d.descricao)}</button> ${fmtR$(d.valor)}`;
  const entrada = `<div class="painel"><h3>Trazer a lista do Salus</h3><ol class="dica" style="padding-left:20px"><li>Entre em <a href="https://apps.tjrs.jus.br/salus" target="_blank" rel="noopener">apps.tjrs.jus.br/salus</a>, Solicitações, Despesas extraordinárias.</li><li>Selecione a lista com as situações, copie (Ctrl+C) e cole aqui (Ctrl+V). Se preferir, salve a página como PDF (Ctrl+P) e escolha o arquivo.</li></ol>
    <div class="f"><label for="slTexto">Lista copiada</label><textarea id="slTexto" style="min-height:120px">${esc(SL.texto)}</textarea></div><div class="linha" style="margin:10px 0 0"><input type="file" id="slArq" class="hidden" accept=".pdf,.csv,.txt"><button class="btn" data-sl-arq>Escolher PDF ou CSV</button><span class="sp"></span><button class="btn primary" data-sl-ler>Conferir</button></div><p class="dica">Nada muda antes de você confirmar.</p></div>`;
  if (!R) return entrada;
  if (!R.total) return entrada + '<div class="aviso">Não reconheci pedidos: cada um precisa ter pelo menos o valor (com centavos) e a situação. Copie a lista inteira, com essas colunas à vista.</div>';
  const n = R.mudar.filter(x => x.usar).length, bloco = (t, d, l) => l.length ? `<div class="painel"><h3>${t} (${l.length})</h3>${d ? `<p class="dica">${d}</p>` : ''}${l.join('')}</div>` : '';
  return entrada + `<div class="painel"><b>${plural(R.total, 'pedido lido', 'pedidos lidos')}</b> · ${R.mudar.length} com mudança · ${R.soSalus.length} só no Salus · ${R.soSite.length} só no site</div>`
    + (R.mudar.length ? `<div class="painel"><div class="linha" style="margin:0"><h3 style="margin:0">Atualizar no site (${R.mudar.length})</h3><span class="sp"></span><button class="btn primary" data-sl-gravar${n ? '' : ' disabled'}>Atualizar ${n}</button></div>${R.mudar.map((x, i) => `<div class="item"><input type="checkbox" data-sl-usar="${i}" aria-label="Atualizar ${esc(x.d.descricao)}"${x.usar ? ' checked' : ''} style="margin-top:4px"><div class="c">${nome(x.d)} <span class="tag">${x.d.situacao}</span> → <span class="tag info">${x.novo.situacao || x.d.situacao}</span>${x.novo.valor_pago != null ? ` recebido ${fmtR$(x.novo.valor_pago)}` : ''}${x.certo ? '' : ' <span class="tag warn">Só o valor bate: confira</span>'}${x.volta ? ' <span class="tag warn">Aqui já estava mais adiante: confira</span>' : ''}<small>No Salus: ${esc(x.p.linha)}</small></div></div>`).join('')}</div>` : '')
    + bloco('Só no Salus', 'Pedidos sem despesa correspondente aqui.', R.soSalus.map((p, i) => it(`<b>${fmtR$(p.valores[0])}</b> <span class="tag">${p.situacao}</span>`, esc(p.linha), `<button class="btn small" data-sl-lancar="${i}">Lançar despesa</button>`)))
    + bloco('Só no site', 'Aqui constam como pedidas, mas não achei na lista. Veja se a lista está completa ou se o pedido não foi enviado.', R.soSite.map(d => it(`${nome(d)} <span class="tag">${d.situacao}</span>`, fmtData(d.data_despesa))))
    + bloco('Iguais nos dois', '', R.iguais.map(x => it(`${nome(x.d)} <span class="tag ok">${x.d.situacao}</span>`, esc(x.nota || x.p.linha))))
    + (R.duvidas.length ? `<details class="painel"><summary>Linhas que não entendi (${R.duvidas.length})</summary>${R.duvidas.slice(0, 50).map(l => `<p class="dica">${esc(l)}</p>`).join('')}</details>` : '');
}
$('#tela').addEventListener('input', e => { if (e.target.id === 'slTexto') SL.texto = e.target.value; });
$('#tela').addEventListener('change', async e => {
  const x = e.target; if ('slUsar' in x.dataset) { SL.res.mudar[x.dataset.slUsar].usar = x.checked; const n = SL.res.mudar.filter(m => m.usar).length, b = $('[data-sl-gravar]'); b.textContent = `Atualizar ${n}`; b.disabled = !n; }
  if (x.id === 'slArq' && x.files[0]) await tentar(async () => { const f = x.files[0]; let t;
    if (/\.pdf$/i.test(f.name)) t = await textoPdf(f); else { const b = await f.arrayBuffer(); try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1252').decode(b); } t = t.replace(/;/g, '\t').replace(/"/g, ''); } // planilhas brasileiras costumam vir em windows-1252
    if (!t.trim()) throw new Error('Este PDF não tem texto para ler. Copie a lista e cole aqui.'); SL.texto = t; SL.res = cruzarSalus(t); desenhar(); });
});
$('#tela').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const s = b.dataset;
  if ('slArq' in s) $('#slArq').click(); if ('slLer' in s) { SL.res = cruzarSalus(SL.texto); desenhar(); }
  if ('slLancar' in s) { abrirForm('despesas', null, despesaDoSalus(SL.res.soSalus[s.slLancar]), () => { SL.res = cruzarSalus(SL.texto); desenhar(); }); }
  if ('slGravar' in s) { b.disabled = true; await tentar(async () => { const l = SL.res.mudar.filter(x => x.usar); for (const x of l) await ok(sb.from('despesas').update(x.novo).eq('id', x.d.id).select().single()); await carregar(); SL.res = cruzarSalus(SL.texto); desenhar(); toast(`${plural(l.length, 'despesa atualizada', 'despesas atualizadas')}.`); }); b.disabled = false; }
});
