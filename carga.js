'use strict';
// Carga inicial: lê os documentos de uma pasta do computador, identifica cada um, mostra o que falta e lança só o que o usuário mandar.
// A leitura é feita no próprio aparelho. Nada é enviado antes de "Lançar".
const LEITOR = { base: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/', arquivos: [['pdf.min.mjs', 'sha384-+0ti2moQlmLN7WZHE2RHIf5lV8hHxhxEalN0il3YZceG26fUPyOkR0hp9daxk1i7'], ['pdf.worker.min.mjs', 'sha384-ToeVvShCxKc6CEvhHeMt0Q8A06pSPDbAlngO9nokrDmh914gk/pYd0N7D0a4Lz2o']] };
const CG = { docs: [], fora: [], andando: '', pessoa: '' };
let leitor = null;
const abrirLeitor = () => leitor ??= (async () => { // confere a assinatura dos arquivos antes de usar
  const [lib, trab] = await Promise.all(LEITOR.arquivos.map(async ([f, integrity]) => URL.createObjectURL(new Blob([await (await fetch(LEITOR.base + f, { integrity })).arrayBuffer()], { type: 'text/javascript' }))));
  const m = await import(lib); m.GlobalWorkerOptions.workerSrc = trab; return m;
})().catch(e => { leitor = null; throw e; });
async function textoPdf(f) { // remonta as linhas pela posição, para o nome do exame ficar junto do valor
  const lib = await abrirLeitor(), tarefa = lib.getDocument({ data: await f.arrayBuffer(), isEvalSupported: false });
  try {
    const pdf = await tarefa.promise, L = [];
    for (let n = 1; n <= Math.min(pdf.numPages, 10); n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent(); let y = null, l = [];
      const fecha = () => { if (l.length) L.push(l.sort((a, b) => a.x - b.x).map(i => i.s).join(' ').replace(/\s+/g, ' ').trim()); l = []; };
      items.filter(i => i.str?.trim()).map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5] })).sort((a, b) => b.y - a.y || a.x - b.x).forEach(i => { if (y === null || Math.abs(i.y - y) > 3) { fecha(); y = i.y; } l.push(i); });
      fecha();
    }
    return L.join('\n');
  } finally { tarefa.destroy(); }
}

// ---------- identificar e extrair ----------
const IMAGEM = /ultrass|tomografia|ressonancia|radiografia|raio-?x|ecografia|mamografia|ecocardio|densitometria/;
function identificar(t) { // t já sem acentos e em minúsculas
  if (/recibo eletronico de servicos? de saude|receita saude/.test(t)) return ['Despesa', 'Receita Saúde'];
  if (/coparticipacao/.test(t)) return ['Despesa', /nota fiscal|nfs-?e/.test(t) ? 'Nota fiscal' : 'Boleto ou extrato', 'Coparticipação'];
  if (/danfe|nota fiscal|\bnf[sc]?-?e\b|cupom fiscal|chave de acesso/.test(t)) return ['Despesa', 'Nota fiscal'];
  if (/(valor|intervalo)(es)? de referencia|data da coleta|coletado em|material:? (sangue|soro|urina|plasma)/.test(t)) return ['Exame'];
  if (/solicito|requisicao|solicitacao de exame|pedido de exame/.test(t)) return ['Requisição'];
  if (/receituario|receita medica|prescricao|uso (oral|interno|topico|continuo)/.test(t)) return ['Receita'];
  if (IMAGEM.test(t)) return ['Exame'];
  if (/\blaudo\b|relatorio medico/.test(t)) return ['Laudo'];
  return null;
}
function identificarNome(t) { return identificar(t) || (/\b(nf|nota|cupom)\b/.test(t) ? ['Despesa', 'Nota fiscal'] : /\brecibo\b/.test(t) ? ['Despesa'] : /\breceita\b/.test(t) ? ['Receita'] : /\bexames?\b|hemograma|laboratorio/.test(t) ? ['Exame'] : null); }
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function acharData(t, rotulo) {
  const l = [...t.matchAll(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](20\d{2})\b|\b(\d{1,2})º? de ([a-z]+) de (20\d{2})\b/g)].map(m => {
    const d = +(m[1] || m[4]), me = m[2] ? +m[2] : MESES.indexOf(m[5]) + 1, a = +(m[3] || m[6]), x = new Date(a, me - 1, d);
    return { iso: x.getMonth() === me - 1 && x.getDate() === d ? isoLocal(x) : '', antes: t.slice(Math.max(0, m.index - 40), m.index) };
  }).filter(x => x.iso && x.iso <= hoje() && !/(nasc|valid|venc|impress)\S*[^\d]{0,15}$/.test(x.antes));
  return (l.find(x => rotulo.test(x.antes)) || l[0])?.iso || '';
}
function acharValor(t) {
  for (const r of ['valor total', 'total a pagar', 'valor a pagar', 'valor liquido', 'valor pago', 'valor recebido', 'valor dos? servicos?', 'total', 'valor']) {
    const m = [...t.matchAll(new RegExp(`\\b${r}\\b([^\\d]{0,30})(\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d+,\\d{2})(?!\\d)`, 'g'))].filter(x => !/tribut|impost|desconto|aprox|deduc|iss|base/.test(x[1])); if (m.length) return m.at(-1)[2];
  }
  return '';
}
const UNID = '(?:(?:m|n|p|mc|[µμu])?g\\/(?:dL|mL|L)|[µμum]?UI\\/m?L|k?U\\/m?L|(?:m|n|p|[µμu])?mol\\/L|mEq\\/L|mg\\/24\\s?h|(?:milh[õo]es|mil)?\\/(?:mm[³3]|[µμu]L)|mm\\/h|mL\\/min(?:\\/1,73\\s?m[²2])?|segundos|fL|pg|%)';
// palavras de tabela de referência, que não são nome de exame
const NAO_EXAME = /refer|desej|otimo|inferior|superior|maior|menor|risco|limitrofe|anterior|acima|abaixo|\b(norma(l|is)|ate|anos?|meses|dias|semanas|trimestre|alto|baixo|meta|homem|homens|mulher|mulheres|masculino|feminino|adultos?|criancas?|gestantes?|idosos?|recem|meninos?|meninas?|diabetes|pre-?diabetes|deficiencia|insuficiencia|suficiencia|toxicidade)\b/;
function acharResultados(texto) { // só linhas com nome, número e unidade conhecida; o resto fica para o usuário
  const N = '\\d+(?:[.,]\\d+)*', re = new RegExp(`^(\\S.{1,60}?)[\\s.:]*\\s([<>]=?)?\\s*(${N})\\s*(${UNID})(?![\\w\\/])(.*)$`, 'i'), vistos = new Set(), n = s => lerNum(s);
  return texto.split('\n').map(l => {
    const m = re.exec(l.trim()); if (!m) return null; const nome = m[1].replace(/resultado/i, '').replace(/[\s.:;\-<>=]+$/, '').replace(/\s*;\s*/g, ', ').trim(), nn = norm(nome);
    if (!/\p{L}{2}/u.test(nome) || NAO_EXAME.test(nn) || vistos.has(nn)) return null;
    if (/\d[.,\/]\d|\d\s*(a|e|-|–)$|[a-z]{4,}\s+\d+$/.test(nn)) return null; // sobrou número no nome: é faixa de referência, data ou outra coluna
    const valor = n(m[3]); if (valor == null || Number.isNaN(valor)) return null; vistos.add(nn);
    const o = { nome, valor: m[2] ? null : valor, valor_texto: `${m[2]} ${m[3]}`, unidade: m[4], ref_min: null, ref_max: null }, r = m[5]; let x; // "< 0,01" fica como texto
    if ((x = new RegExp(`(${N})\\s*(?:a|-|–|até)\\s*(${N})`, 'i').exec(r))) { o.ref_min = n(x[1]); o.ref_max = n(x[2]); if (!(o.ref_min <= o.ref_max)) o.ref_min = o.ref_max = null; }
    else if ((x = new RegExp(`(?:até|inferior a|menor que|<=?|≤)\\s*(${N})`, 'i').exec(r))) o.ref_max = n(x[1]); else if ((x = new RegExp(`(?:acima de|superior a|maior que|>=?|≥)\\s*(${N})`, 'i').exec(r))) o.ref_min = n(x[1]);
    return linhaRes(o);
  }).filter(Boolean).join('\n');
}
function acharPessoa(t) { // só quando o documento cita uma única pessoa cadastrada
  const l = D.pessoas.filter(meu).filter(p => { const n = norm(p.nome).replace(/\(.*?(\)|$)|[^a-z ]/g, ' ').trim().split(/ +/); return n[0] && new RegExp(n.length > 1 ? `\\b${n[0]}\\b[a-z ]{0,40}\\b${n.at(-1)}\\b` : `\\b${n[0]}\\b`).test(t); });
  return l.length === 1 ? l[0].id : '';
}
function extrair(texto, nome) {
  const t = norm(texto), linhas = texto.split('\n'), titulo = nome.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(), id = (t && identificar(t)) || identificarNome(norm(titulo)) || [];
  const reg = /\b(CRM|CRO|CRP|CREFITO|CRN)\b[\s\-\/:]*([A-Z]{2}\b)?[\s\-\/:nNº°.]*(\d[\d.]{2,8})(?:[\s\-\/]*([A-Z]{2})\b)?/.exec(texto);
  const prof = /\bDr(?:a|\(a\))?\.?\s+(\p{Lu}[\p{L}'.]+(?: +(?:d[aeo]s?|(?!CR[MOPN]\b|CREFITO|CPF)\p{Lu}[\p{L}'.]+)){1,5})/u.exec(texto);
  const firma = /raz[aã]o social[: ]+([^\n]{3,80})/i.exec(texto)?.[1] || linhas.find(l => /\b(LTDA|EIRELI|EPP|S\.?\/?A\.?)(?=[\s.,\-]|$)/.test(l)) || '';
  const num = /(?:nota fiscal|\bnf[sc]?-?e\b|danfe|recibo|n[uú]mero da nota)[^\d\n]{0,45}?(\d[\d.]*)(?![\d\/.,\-])/i.exec(texto)?.[1] || (id[1] === 'Receita Saúde' && /n[uú]mero[^\d\n]{0,20}(\d[\d.]*)(?![\d\/.,\-])/i.exec(texto)?.[1]) || '';
  const cat = id[2] || (/vacina|imuniza/.test(t) ? 'Vacina' : /psicoterap|psicolog/.test(t) ? 'Psicoterapia' : /farmacia|drogaria|medicamento/.test(t) ? 'Medicamento' : /laboratorio|analises clinicas|exames? laborator/.test(t) ? 'Exame laboratorial' : /consulta/.test(t) ? 'Consulta médica' : /hospital/.test(t) ? 'Serviço hospitalar' : '');
  const pedido = linhas.findIndex(l => /solicito|requisi|solicita[cç][aã]o|pedido de exame/i.test(l));
  const itens = id[0] === 'Requisição' ? linhas.slice(pedido + 1, pedido + 9).filter(l => l && !/\bCR[MO]\b|\bDra?\b/.test(l)) : linhas.filter(l => /\b\d+([.,]\d+)?\s?(mg|mcg|g|ml|ui)\b|comprimido|c[aá]psula|gotas/i.test(l));
  return { tipo: id[0] || '', c: {
    pessoa_id: acharPessoa(t), data: acharData(t, id[0] === 'Exame' ? /colet|realiza|atendimento|data do exame/ : /emiss|emitid|data/), descricao: titulo, titulo,
    comprovante_tipo: id[1] || '', categoria: cat, comprovante_numero: num.replace(/\.$/, ''), fornecedor: (firma.replace(/CNPJ.*$/i, '') || (id[1] === 'Receita Saúde' && prof?.[1]) || '').trim().slice(0, 80), valor: acharValor(t),
    profissional: prof ? prof[1].trim() : '', registro: reg ? `${reg[1]}${reg[2] || reg[4] ? '-' + (reg[2] || reg[4]) : ''} ${reg[3]}` : '', itens: itens.join('\n').slice(0, 600), uso_continuo: /uso continuo|tempo indeterminado/.test(t),
    tipo_exame: IMAGEM.test(t || norm(titulo)) ? 'Imagem' : 'Laboratorial', laboratorio: (linhas.find(l => /laborat[oó]rio|cl[ií]nica|diagn[oó]stic/i.test(l) && l.length < 80) || '').trim(), _res: id[0] === 'Exame' ? acharResultados(texto) : '' },
    cpf: /\b\d{3}\.?\d{3}\.?\d{3}-\d{2}\b/.test(texto) };
}

// ---------- lista guardada neste navegador, para continuar depois de fechar ----------
// por usuário: "lista" (o que foi lido e preenchido) e "arq|código" (o arquivo); some ao lançar, limpar ou sair
let bancoLocal = null, listaPronta = false, esperaLista = 0;
const local = async (modo, f) => {
  bancoLocal ??= new Promise((r, x) => { const p = indexedDB.open('saude-carga', 1); p.onupgradeneeded = () => p.result.createObjectStore('carga'); p.onsuccess = () => r(p.result); p.onerror = () => x(p.error); });
  const t = (await bancoLocal).transaction('carga', modo), q = f(t.objectStore('carga')); return new Promise((r, x) => { t.oncomplete = () => r(q?.result); t.onerror = t.onabort = () => x(t.error); });
};
const chave = c => `${eu}|${c}`, meusLocais = () => IDBKeyRange.bound(chave(''), chave('\uffff'));
const avisaLocal = e => { console.warn(e); toast('Não consegui guardar a lista neste navegador. Lance antes de fechar a página.'); };
async function gravarLista() {
  clearTimeout(esperaLista); esperaLista = 0; if (!listaPronta) return;
  try { await local('readwrite', s => s.put({ docs: CG.docs.map(({ f, ...d }) => d), fora: CG.fora }, chave('lista'))); } catch (e) { avisaLocal(e); }
}
const guardarLista = () => { if (!esperaLista) esperaLista = setTimeout(gravarLista, 250); };
const guardarArquivo = d => listaPronta && local('readwrite', s => s.put(d.f, chave('arq|' + d.h)));
async function limparArquivos() { // tira os arquivos que já saíram da lista
  if (!listaPronta) return; const usados = new Set(CG.docs.map(d => chave('arq|' + d.h)));
  try { const ks = await local('readonly', s => s.getAllKeys(meusLocais())); await local('readwrite', s => { ks.forEach(k => { if (k.startsWith(chave('arq|')) && !usados.has(k)) s.delete(k); }); }); } catch (e) { console.warn(e); }
}
async function recuperarLista() {
  try {
    const g = await local('readonly', s => s.get(chave('lista'))), docs = [];
    for (const d of g?.docs || []) { const f = jaNoSite(d.h) ? null : await local('readonly', s => s.get(chave('arq|' + d.h))); if (f) docs.push({ ...d, f }); }
    CG.docs = docs; CG.fora = g?.fora || []; listaPronta = true; await limparArquivos();
  } catch (e) { console.warn(e); } // navegador sem armazenamento: a carga funciona, só não fica guardada
}
const esquecerLista = () => local('readwrite', s => s.delete(meusLocais())).catch(e => console.warn(e));
const faltaLancar = () => CG.docs.filter(d => d.tipo !== 'Não lançar').length;
document.addEventListener('visibilitychange', () => { if (document.hidden && esperaLista) gravarLista(); });

// ---------- ler a pasta ----------
const TIPOS_ARQ = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic' };
const jaNoSite = h => [...D.receitas, ...D.despesas, ...D.exames].some(r => [r.arquivo, r.comprovante_arquivo].some(a => a?.includes(h)));
const andar = t => { CG.andando = t; const s = $('#cargaAnda'); if (t && s) s.textContent = t; else if (aba === 'carga') desenhar(); }; // enquanto anda, a tela mostra só o progresso
const caminho = f => f.caminho || f.webkitRelativePath || f.name;
async function lerPasta(lista) { // soma ao que já está na lista: dá para escolher várias pastas, uma depois da outra
  if (CG.andando) return; navigator.storage?.persist?.().catch(() => {}); let cheio = false; const antes = CG.docs.length, vistos = new Set(CG.docs.map(d => d.h)), l = [...lista].sort((a, b) => caminho(a).localeCompare(caminho(b))); let i = 0;
  for (const f of l) {
    andar(`Lendo ${++i} de ${l.length}`);
    const mime = TIPOS_ARQ[f.name.split('.').pop().toLowerCase()], onde = caminho(f);
    if (/^(\.|~\$|desktop\.ini|thumbs\.db)/i.test(f.name)) continue;
    if (!mime || !f.size) { CG.fora.push([onde, 'tipo de arquivo não aceito']); continue; } if (f.size > 26214400) { CG.fora.push([onde, 'arquivo grande demais']); continue; }
    try {
      const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
      if (vistos.has(h)) { CG.fora.push([onde, 'repetido: já está na lista']); continue; } vistos.add(h); if (jaNoSite(h)) { CG.fora.push([onde, 'já lançado']); continue; }
      let texto = '', leu = ''; if (mime === 'application/pdf') try { texto = await textoPdf(f); if (texto.length < 30) leu = 'PDF digitalizado, sem texto para ler: preencha olhando o documento'; } catch (e) { console.warn(e); leu = e?.name === 'PasswordException' ? 'PDF com senha: não consegui ler' : 'Não consegui ler este PDF'; } else leu = 'Foto: preencha olhando o documento';
      CG.docs.push({ f: new File([f], f.name, { type: mime }), onde, h, leu, ...extrair(texto, f.name) }); guardarLista();
      if (!cheio) try { await guardarArquivo(CG.docs.at(-1)); } catch (e) { cheio = true; avisaLocal(e); }
    } catch (e) { console.warn(e); CG.fora.push([onde, 'não consegui abrir']); }
  }
  CG.fora = [...new Map(CG.fora.map(x => [x.join('|'), x])).values()]; await gravarLista();
  const n = CG.docs.length - antes; andar(''); toast(antes ? `${plural(n, 'documento novo', 'documentos novos')} na lista. Total: ${CG.docs.length}.` : `${plural(n, 'documento para conferir', 'documentos para conferir')}.`); if (cheio) avisaLocal('sem espaço');
}
async function abrirPastas(entradas) { // pastas arrastadas, com todas as subpastas
  const l = [], abre = async e => {
    if (e.name.startsWith('.')) return;
    try {
      if (e.isFile) { const f = await new Promise((r, x) => e.file(r, x)); f.caminho = e.fullPath.replace(/^\//, ''); l.push(f); return; }
      const leitor = e.createReader(); for (;;) { const g = await new Promise((r, x) => leitor.readEntries(r, x)); if (!g.length) break; for (const x of g) await abre(x); } // o navegador entrega em partes
    } catch (x) { console.warn(x); CG.fora.push([e.fullPath.replace(/^\//, ''), 'não consegui abrir']); }
  };
  for (const e of entradas) await abre(e); return l;
}

// ---------- conferir ----------
const CAMPOS_CARGA = {
  Despesa: [['categoria', 'Tipo de despesa', ENT.despesas.campos[0].op], ['comprovante_tipo', 'Documento', ['Nota fiscal', 'Receita Saúde', 'Boleto ou extrato']], ['data', 'Data do documento', 'date'], ['valor', 'Valor (R$)'], ['fornecedor', 'Quem emitiu'], ['comprovante_numero', 'Número'], ['descricao', 'Descrição']],
  Receita: [['data', 'Data de emissão', 'date'], ['profissional', 'Profissional'], ['registro', 'CRM ou CRO'], ['itens', 'O que foi prescrito', 'area'], ['uso_continuo', 'Indica uso contínuo', 'check']],
  Exame: [['titulo', 'Nome'], ['tipo_exame', 'Tipo', ['Laboratorial', 'Imagem', 'Outro']], ['data', 'Data da coleta ou do exame', 'date'], ['laboratorio', 'Laboratório ou clínica'], ['_res', 'Resultados: nome; valor; unidade; referência', 'area']],
};
CAMPOS_CARGA.Laudo = CAMPOS_CARGA['Requisição'] = CAMPOS_CARGA.Receita;
function conferir(d) { // [impede lançar, só avisa]
  const c = d.c, T = [], A = [], s = (v, m, l = A) => { if (!String(v ?? '').trim()) l.push(m); }; if (!d.tipo) return [['Diga o que é este documento'], A]; if (d.tipo === 'Não lançar') return [T, A];
  s(c.pessoa_id, 'Falta para quem é', d.tipo === 'Exame' ? T : A);
  if (d.tipo === 'Despesa') { s(c.categoria, 'Escolha o tipo de despesa', T); s(c.descricao, 'Falta a descrição', T); const v = lerNum(c.valor); if (Number.isNaN(v) || v <= 0 && v !== null) T.push('Valor inválido'); s(c.comprovante_tipo, 'Falta dizer qual é o documento'); s(c.data, 'Falta a data'); s(c.valor, 'Falta o valor'); s(c.fornecedor, 'Falta quem emitiu'); if (c.comprovante_tipo !== 'Boleto ou extrato') { s(c.comprovante_numero, 'Falta o número'); if (!d.leu && !d.cpf) A.push('Não achei CPF no documento: o Salus exige'); }
    if (c.data && hoje() > `${+c.data.slice(0, 4) + 1}-01-31`) A.push('Prazo do Salus já encerrado para esta data'); if (c.comprovante_numero && D.despesas.some(x => meu(x) && x.comprovante_numero === c.comprovante_numero && Number(x.valor) === v)) A.push('Parece já lançada: há despesa com o mesmo número e valor'); }
  else if (d.tipo === 'Exame') { s(c.titulo, 'Falta o nome', T); s(c.data, 'Falta a data', T); try { if (!lerResultados(c._res).length) A.push('Sem resultados: não entra no histórico'); } catch (e) { T.push(e.message); } }
  else { s(c.data, 'Falta a data de emissão'); s(c.profissional, 'Falta o profissional'); s(c.registro, 'Falta o CRM ou CRO'); s(c.itens, 'Falta o que foi prescrito'); }
  return [T, A];
}
const prontos = () => CG.docs.filter(d => d.tipo && d.tipo !== 'Não lançar' && !conferir(d)[0].length);
const faltasHtml = d => { const [t, a] = conferir(d); return (t.length ? `<ul class="pend">${t.map(x => `<li><b>${esc(x)}</b> (obrigatório para lançar)</li>`).join('')}</ul>` : '') + (a.length ? `<ul class="pend">${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '') + (!t.length && !a.length && d.tipo !== 'Não lançar' ? '<span class="tag ok">Dados completos</span>' : ''); };
const resumoCarga = () => { const n = prontos().length, f = CG.docs.filter(d => d.tipo !== 'Não lançar' && conferir(d).flat().length).length; return `<b>${plural(CG.docs.length, 'documento', 'documentos')}</b> · ${n} ${n === 1 ? 'pode' : 'podem'} ser ${n === 1 ? 'lançado' : 'lançados'} · ${f} com algo faltando`; };
function cartao(d, i) {
  const campo = ([k, r, t]) => { const id = `cg${i}_${k}`, a = `id="${id}" data-i="${i}" data-k="${k}"`, v = d.c[k];
    if (t === 'check') return `<div class="f check full"><input type="checkbox" ${a}${v ? ' checked' : ''}><label for="${id}">${r}</label></div>`;
    return `<div class="f${t === 'area' ? ' full' : ''}"><label for="${id}">${r}</label>${Array.isArray(t) ? `<select ${a}>${optar([['', '— escolha —'], ...t], v)}</select>` : t === 'area' ? `<textarea ${a}>${esc(v)}</textarea>` : `<input ${a} ${t === 'date' ? 'type="date"' : k === 'valor' ? 'inputmode="decimal"' : ''} value="${esc(v)}">`}</div>`; };
  return `<div class="painel"><div class="linha"><b style="overflow-wrap:anywhere;flex:1 1 200px">${esc(d.onde)}</b><button class="btn small" data-olhar="${i}">Ver documento</button><select data-i="${i}" data-tipo aria-label="O que é este documento">${optar([['', 'O que é?'], ['Despesa', 'Nota ou recibo'], 'Receita', 'Requisição', 'Laudo', ['Exame', 'Resultado de exame'], 'Não lançar'], d.tipo)}</select></div>
    ${d.leu ? `<p class="dica">${esc(d.leu)}.</p>` : ''}${CAMPOS_CARGA[d.tipo] ? `<div class="grid"><div class="f"><label for="cg${i}_p">Para quem</label><select id="cg${i}_p" data-i="${i}" data-k="pessoa_id">${optar([['', '— escolha —'], ...D.pessoas.filter(meu).map(p => [p.id, p.nome])], d.c.pessoa_id)}</select></div>${CAMPOS_CARGA[d.tipo].map(campo).join('')}</div>` : ''}<div data-faltas="${i}" style="margin-top:8px">${faltasHtml(d)}</div></div>`;
}
TELAS.carga = () => {
  const toque = matchMedia('(pointer:coarse)').matches, topo = `<div class="linha"><h2>Carga inicial</h2></div>`;
  if (CG.andando) return topo + `<div class="painel">${vazio(`<span id="cargaAnda" role="status">${CG.andando}</span>`)}</div>`;
  const fora = CG.fora.length ? `<details class="painel"><summary>Ficaram de fora (${CG.fora.length})</summary>${CG.fora.map(([o, m]) => `<div class="item"><div class="c">${esc(o)}<small>${esc(m)}</small></div></div>`).join('')}</details>` : '';
  const campo = `<input type="file" id="pasta" class="hidden" multiple ${toque ? 'accept="application/pdf,image/*"' : 'webkitdirectory'}>`;
  const escolha = `<div class="painel"><p style="margin-top:0">Escolha ${toque ? 'os arquivos' : 'uma pasta do computador'} com receitas, notas e exames (PDF ou foto).${toque ? '' : ' As subpastas entram junto. Para várias pastas, arraste todas para cá de uma vez ou adicione uma depois da outra.'} O site identifica cada documento, preenche o que conseguir ler e mostra o que falta.</p><p class="dica">A leitura é feita no seu aparelho. Nada é enviado até você clicar em Lançar.${toque ? '' : ' O navegador pode falar em "fazer upload" da pasta: é só a permissão para ler.'}</p>
    ${campo}<button class="btn primary" data-pasta>${toque ? 'Escolher arquivos' : 'Escolher pasta'}</button></div>`;
  if (!CG.docs.length) return topo + escolha + fora;
  const vagos = CG.docs.some(d => CAMPOS_CARGA[d.tipo] && !d.c.pessoa_id);
  return topo + `<div class="painel"><div class="linha" style="margin:0"><span id="cargaResumo">${resumoCarga()}</span><span class="sp"></span>${campo}<button class="btn" data-pasta-nova>Limpar lista</button><button class="btn" data-pasta>${toque ? 'Adicionar arquivos' : 'Adicionar pasta'}</button><button class="btn primary" data-lancar${prontos().length ? '' : ' disabled'}>Lançar ${prontos().length}</button></div>
    <p class="dica">Confira cada um com o documento aberto: a leitura automática pode errar. O que ainda faltar vira pendência no site.</p><p class="dica">${listaPronta ? 'Pode fechar e continuar depois: a lista fica guardada neste navegador, neste aparelho, até você lançar, limpar ou sair.' : 'Este navegador não permite guardar a lista: lance antes de fechar a página.'}${toque ? '' : ' Também dá para arrastar mais pastas para cá.'}</p>${vagos ? `<div class="linha" style="margin:0"><label for="cgTodos">Sem pessoa identificada são de</label><select id="cgTodos">${optar([['', '— escolha —'], ...D.pessoas.filter(meu).map(p => [p.id, p.nome])], '')}</select></div>` : ''}</div>` + CG.docs.map(cartao).join('') + fora;
};

// ---------- lançar ----------
async function lancarDoc(d) {
  const c = d.c, n = v => String(v ?? '').trim() || null, pessoa_id = c.pessoa_id ? +c.pessoa_id : null, arq = await reduzirFoto(d.f); if (arq.size > 10485760) throw new Error('o arquivo passa de 10 MB');
  const p = `${eu}/${d.h}.${arq.type === 'image/jpeg' ? 'jpg' : arq.type.split('/')[1]}`, st = sb.storage.from('documentos'); // o nome vem do conteúdo: assim o site reconhece o que já foi lançado
  await st.remove([p]); await ok(st.upload(p, arq, { contentType: arq.type }));
  try {
    if (d.tipo === 'Despesa') await ok(sb.from('despesas').insert({ pessoa_id, categoria: c.categoria, descricao: n(c.descricao), fornecedor: n(c.fornecedor), data_despesa: n(c.data), valor: lerNum(c.valor), comprovante_tipo: n(c.comprovante_tipo), comprovante_numero: n(c.comprovante_numero), comprovante_arquivo: p }).select().single());
    else if (d.tipo === 'Exame') { const rs = lerResultados(c._res), e = await ok(sb.from('exames').insert({ pessoa_id, titulo: n(c.titulo), tipo: c.tipo_exame || 'Outro', data: c.data, laboratorio: n(c.laboratorio), arquivo: p }).select().single());
      if (rs.length) try { await ok(sb.from('exame_resultados').insert(rs.map(r => ({ ...r, exame_id: e.id })))); } catch (x) { await sb.from('exames').delete().eq('id', e.id); throw x; } }
    else await ok(sb.from('receitas').insert({ pessoa_id, tipo: d.tipo, data_emissao: n(c.data), profissional: n(c.profissional), registro: n(c.registro), itens: n(c.itens), uso_continuo: !!c.uso_continuo, arquivo: p }).select().single());
  } catch (e) { await st.remove([p]); throw e; }
}
async function lancarTudo() {
  const l = prontos(); if (CG.andando || !await confirmar(`Lançar ${plural(l.length, 'documento', 'documentos')}?`, 'Os arquivos serão guardados no site, visíveis só para você. O que faltar aparece como pendência.', 'Lançar')) return;
  let feitos = 0; const falhas = [], prontas = new Set();
  for (const d of l) { andar(`Lançando ${feitos + falhas.length + 1} de ${l.length}`); try { if (!jaNoSite(d.h)) await lancarDoc(d); feitos++; prontas.add(d); } catch (e) { console.error(e); falhas.push(`${d.onde}: ${explicar(e)}`); } }
  CG.docs = CG.docs.filter(d => !prontas.has(d)); CG.andando = ''; await gravarLista(); await limparArquivos(); await tentar(carregar); desenhar(); toast(`${plural(feitos, 'lançado', 'lançados')}.${falhas.length ? ` ${plural(falhas.length, 'falhou', 'falharam')}.` : ''}`);
  if (falhas.length) janela('Não foram lançados', `<ul>${falhas.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p class="dica">Continuam na lista, para tentar de novo.</p>`);
}
$('#tela').addEventListener('input', e => { // guarda o que foi digitado e atualiza só o aviso, sem redesenhar a tela
  const i = e.target.dataset.i; if (aba !== 'carga' || i === undefined || 'tipo' in e.target.dataset) return; const d = CG.docs[i]; d.c[e.target.dataset.k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; guardarLista();
  $(`[data-faltas="${i}"]`).innerHTML = faltasHtml(d); $('#cargaResumo').innerHTML = resumoCarga(); const b = $('[data-lancar]'); b.textContent = `Lançar ${prontos().length}`; b.disabled = !prontos().length;
});
$('#tela').addEventListener('change', e => {
  const x = e.target; if (x.id === 'pasta' && x.files.length) return void lerPasta(x.files);
  if (x.id === 'cgTodos' && x.value) { CG.docs.forEach(d => { if (!d.c.pessoa_id) d.c.pessoa_id = +x.value; }); guardarLista(); return desenhar(); }
  if ('tipo' in x.dataset && aba === 'carga') { CG.docs[x.dataset.i].tipo = x.value; guardarLista(); const y = scrollY; desenhar(); scrollTo(0, y); }
});
$('#tela').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if ('pasta' in b.dataset) $('#pasta').click();
  if ('pastaNova' in b.dataset && await confirmar('Limpar a lista?', 'O que ainda não foi lançado sai da lista. Os arquivos do computador não mudam.', 'Limpar')) { CG.docs = []; CG.fora = []; desenhar(); await gravarLista(); await limparArquivos(); }
  if ('olhar' in b.dataset) { const u = URL.createObjectURL(CG.docs[b.dataset.olhar].f); window.open(u, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(u), 60000); }
  if ('lancar' in b.dataset) lancarTudo();
});

['dragover', 'drop'].forEach(t => document.addEventListener(t, async e => { // arrastar pastas ou arquivos para a tela da carga
  if (aba !== 'carga' || !e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); if (t !== 'drop' || CG.andando || $('dialog[open]')) return;
  const itens = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean); if (!itens.length) return; // precisa ser lido já, antes de qualquer espera
  andar('Abrindo as pastas'); const l = await abrirPastas(itens); CG.andando = ''; await lerPasta(l);
}));
