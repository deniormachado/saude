'use strict';
// Carga inicial: lê os documentos de uma pasta do computador, identifica cada um, mostra o que falta e lança só o que o usuário mandar.
// A leitura é feita no próprio aparelho. Nada é enviado antes de "Lançar".
const LEITOR = { base: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/', arquivos: [['pdf.min.mjs', 'sha384-+0ti2moQlmLN7WZHE2RHIf5lV8hHxhxEalN0il3YZceG26fUPyOkR0hp9daxk1i7'], ['pdf.worker.min.mjs', 'sha384-ToeVvShCxKc6CEvhHeMt0Q8A06pSPDbAlngO9nokrDmh914gk/pYd0N7D0a4Lz2o']] };
const CG = { docs: [], fora: [], nomes: [], andando: '', parar: false, filtro: 'todos', grupo: '', de: '', ate: '', pag: 0, abertos: new Set() };
let leitor = null;
const abrirLeitor = () => leitor ??= (async () => { // confere a assinatura dos arquivos antes de usar
  const [lib, trab] = await Promise.all(LEITOR.arquivos.map(async ([f, integrity]) => URL.createObjectURL(new Blob([await (await fetch(LEITOR.base + f, { integrity })).arrayBuffer()], { type: 'text/javascript' }))));
  const m = await import(lib); m.GlobalWorkerOptions.workerSrc = trab; return m;
})().catch(e => { leitor = null; throw e; });
async function textoPdf(f, semTexto) { // remonta as linhas pela posição, para o nome do exame ficar junto do valor
  const lib = await abrirLeitor(), tarefa = lib.getDocument({ data: await f.arrayBuffer(), isEvalSupported: false });
  try {
    const pdf = await tarefa.promise, L = [];
    for (let n = 1; n <= Math.min(pdf.numPages, 20); n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent(); let y = null, l = [];
      const fecha = () => { if (l.length) L.push(l.sort((a, b) => a.x - b.x).map(i => i.s).join(' ').replace(/\s+/g, ' ').trim()); l = []; };
      items.filter(i => i.str?.trim()).map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5] })).sort((a, b) => b.y - a.y || a.x - b.x).forEach(i => { if (y === null || Math.abs(i.y - y) > 3) { fecha(); y = i.y; } l.push(i); });
      fecha();
    }
    const t = L.join('\n'); return semTexto && t.length < 30 ? await semTexto(pdf) : t;
  } finally { tarefa.destroy(); }
}

// ---------- ler imagem: PDF digitalizado e foto (tesseract.js, também no próprio aparelho) ----------
const OCR = { base: 'https://cdn.jsdelivr.net/npm/', arquivos: [['tesseract.js@5.1.1/dist/tesseract.min.js', 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F'], ['tesseract.js@5.1.1/dist/worker.min.js', 'sha384-zxn+VqofFzXpH99dUb3fa4ywoSBQJPy6/6oEaJHPlblZXr53a0g1Jl6720vgSzB7'],
  ['tesseract.js-core@5.1.1/tesseract-core-simd-lstm.wasm.js', 'sha384-YM1G+zaWYy9VSRP2C101LCgzh7n3Hqb6OEm9qDoZYgCADsni3nnECskC3WialQB7'], ['@tesseract.js-data/por@1.0.0/4.0.0_best_int/por.traineddata.gz', 'sha384-fDtjXOEob1dnHcW3hSxsDN2+czn9VHAxEfcnrS40nbiC/TTRxQtjQaQWCD2Uq/oG']] };
let ocr = null;
const prazo = (p, s, m) => { let t; return Promise.race([p, new Promise((r, x) => { t = setTimeout(() => x(new Error(m)), s * 1000); })]).finally(() => clearTimeout(t)); }; // nenhum documento pode travar a fila
const abrirOcr = () => ocr ??= prazo((async () => {
  const [lib, trab, nucleo, por] = await Promise.all(OCR.arquivos.map(async ([f, integrity]) => { const r = await fetch(OCR.base + f, { integrity }); if (!r.ok) throw new Error('leitura de imagem indisponível'); return r.arrayBuffer(); }));
  const js = b => URL.createObjectURL(new Blob([b], { type: 'text/javascript' }));
  if (!window.Tesseract) await new Promise((r, x) => { const s = document.createElement('script'); s.src = js(lib); s.onload = r; s.onerror = x; document.head.append(s); });
  const fila = Tesseract.createScheduler(), n = navigator.hardwareConcurrency >= 4 ? 2 : 1, w = js(trab), c = js(nucleo) + '#.js', idioma = URL.createObjectURL(new Blob([por])) + '#'; // poucos por vez, para não pesar no computador
  await Promise.all(Array.from({ length: n }, async () => fila.addWorker(await Tesseract.createWorker('por', 1, { workerPath: w, corePath: c, langPath: idioma, cacheMethod: 'none' })))); return fila;
})(), 90, 'a leitura de imagem não abriu'); // se falhar, vale para esta leitura toda; fecharOcr() libera para tentar de novo
const fecharOcr = async () => { const o = ocr; ocr = null; try { await (await o)?.terminate(); } catch (e) { console.warn(e); } };
const lerImagem = async tela => (await prazo((await abrirOcr()).addJob('recognize', tela), 120, 'demorou demais')).data.text;
const PAGINAS_OCR = 3; // para na primeira página que já diz o que é e a data
async function lerDigitalizado(pdf) {
  let t = '';
  for (let n = 1; n <= Math.min(pdf.numPages, PAGINAS_OCR); n++) {
    const pg = await pdf.getPage(n), v = pg.getViewport({ scale: Math.min(1700 / pg.getViewport({ scale: 1 }).width, 4) }), tela = document.createElement('canvas'); tela.width = v.width; tela.height = v.height;
    await pg.render({ canvasContext: tela.getContext('2d'), viewport: v, intent: 'print' }).promise; // "print" não para quando a aba fica escondida
    t += await lerImagem(tela) + '\n'; tela.width = 0; const x = extrair(t, ''); if (x.tipo && x.dataDe === 'rotulo') break;
  }
  return t;
}
async function lerFoto(f) {
  const b = await createImageBitmap(f), e = Math.min(1, 2400 / Math.max(b.width, b.height)), tela = document.createElement('canvas'); tela.width = b.width * e; tela.height = b.height * e;
  tela.getContext('2d').drawImage(b, 0, 0, tela.width, tela.height); b.close(); const t = await lerImagem(tela); tela.width = 0; return t;
}
const LEITURA = 12; // muda quando a leitura melhora: o que foi lido antes pode ser relido
async function lerDocumento(f, onde) {
  let texto = '', leu = '', img = false;
  try {
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) texto = await prazo(textoPdf(f, pdf => { img = true; return lerDigitalizado(pdf); }), 300, 'demorou demais'); else { img = true; texto = await lerFoto(f); }
    if (texto.trim().length < 30) { texto = ''; leu = 'Não achei texto neste documento: preencha olhando o documento'; } else if (img) leu = 'Lido pela imagem, que pode ter erro: confira';
  } catch (e) { console.warn(e); texto = ''; leu = e?.name === 'PasswordException' ? 'PDF com senha: não consegui ler' : 'Não consegui ler este documento: preencha olhando o documento'; }
  const x = extrair(texto, f.name, onde); if (img) x.c._res = ''; // número de exame lido de imagem pode perder a vírgula: não entra sozinho no histórico
  return { leu, img: img && !!texto, v: LEITURA, ...x };
}

// ---------- identificar e extrair ----------
const IMAGEM = /ultrass|tomografia|ressonancia|radiografia|raio-?x|ecografia|mamografia|ecocardio|densitometria/;
const NAO_LAUDO = /plano alimentar|cardapio|notebooklm|\bgemini\b|chatgpt|analise (detalhada|interpretativa)|com base nos (exames|resultados)/, NORMA = /\bcartilha\b|\bmanual (de|do|da|salus)\b|\bato n?[º°o.]{0,2} ?\d{2,3}\/20\d{2}-p|\bresolucao n/; // dieta e comentário sobre exames; manual e norma
function identificar(t) { // t já sem acentos e em minúsculas
  if (NAO_LAUDO.test(t) || NORMA.test(t)) return null;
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
const ROT_EXAME = [/colet/, /realiza|atendimento|data do exame|entrada|cadastr|recep|requisi|pedido/, /emiss|emitid|liberad|data/];
function acharDataDe(t, rotulos) { // [data, de onde veio]: "rotulo" quando está ao lado de "coleta", "emissão" etc.; "texto" quando é só a primeira data
  let fim = 0; const nasc = new Set(D.pessoas.map(p => p.nascimento).filter(Boolean));
  const l = [...t.matchAll(/\b(\d{1,2}) ?([\/.-]) ?(\d{1,2}) ?[\/.-] ?((?:19|20)\d{2}|\d{2})\b|\b(\d{1,2})º? de ([a-z]+) de ((?:19|20)\d{2})\b/g)].map(m => {
    const d = +(m[1] || m[5]), me = m[3] ? +m[3] : MESES.indexOf(m[6]) + 1, aa = m[4] || m[7], curto = aa.length === 2, a = curto ? 2000 + +aa : +aa, x = new Date(a, me - 1, d), antes = t.slice(Math.max(fim, m.index - 40), m.index); fim = m.index + m[0].length;
    return { iso: x.getMonth() === me - 1 && x.getDate() === d ? isoLocal(x) : '', antes, so: curto || a < 2000, ruim: curto && m[2] !== '/' };
  }).filter(x => x.iso && !x.ruim && x.iso <= hoje() && !nasc.has(x.iso) && !/nasc/.test(x.antes) && !/(valid|venc|impress|anterior)\S*[^\d]{0,15}$/.test(x.antes));
  for (const r of rotulos) { const x = l.find(x => r.test(x.antes)); if (x) return [x.iso, 'rotulo']; }
  const x = l.find(x => !x.so); return x ? [x.iso, 'texto'] : ['', '']; // ano com dois números ou antigo só vale com o rótulo ao lado
}
const acharData = (t, rotulo) => acharDataDe(t, [rotulo])[0];
function dataDoNome(s) {
  const m = /(?<!\d)((?:19|20)\d{2})[-_. ]?(\d{2})[-_. ]?(\d{2})(?!\d)/.exec(s), n = /(?<!\d)(\d{2})[-_. ]?(\d{2})[-_. ]?((?:19|20)\d{2})(?!\d)/.exec(s);
  for (const [a, me, d] of [m && [m[1], m[2], m[3]], n && [n[3], n[2], n[1]]].filter(Boolean)) { const x = new Date(+a, me - 1, +d); if (x.getMonth() === me - 1 && x.getDate() === +d && isoLocal(x) <= hoje()) return isoLocal(x); }
  return '';
}
const SO_SANGUE = /hemograma|leucograma|eritrograma|hematocrito|coagulograma|colesterol|triglicer|\btsh\b|\bt4\b|ferritina|hemoglobina glicada|glicohemoglobina|\btg[op]\b|transaminase|gama[- ]?g|\bpsa\b|vitamina (d|b)|insulina|glicemia|hemossedimentacao|tipagem sanguinea|beta ?-?hcg|proteina c reativa|testosterona|estradiol|prolactina|cortisol|\bshbg\b|\b(fsh|lh)\b/, TALVEZ_SANGUE = /glicose|creatinina|ureia|acido urico|\b(sodio|potassio|calcio|magnesio|ferro)\b|bilirrubina|albumina|sorologia|\banti-?\w+|plaquetas|hemacias/;
const ehSangue = t => /(material|amostra)[^\n]{0,20}\b(sangue(?! oculto)|soro|plasma)\b/.test(t) || SO_SANGUE.test(t) || TALVEZ_SANGUE.test(t) && !/(material|exame|amostra|tipo|qualitativo|rotina)[^\n]{0,12}urina|urina (de )?24|\beas\b|fezes|escarro|sangue oculto/.test(t);
const deLaboratorio = t => (t.match(/valor(es)? de referencia|\bmetodo\b|material:|liberad|\bcrbm\b|\bcrf\b/g) || []).length > 2; // jeito de laudo de laboratório
function acharValor(t) {
  const nfse = /(?:^|\n)valor total da nfs-?e\b[^\n\d]*\n[^\n\d]*(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})(?!\d)/.exec(t); if (nfse) return nfse[1]; // nota nacional de serviço: o valor fica na linha de baixo do título, e antes dele vêm os totais do IBS e da CBS
  for (const r of ['valor total', 'total a pagar', 'valor a pagar', 'valor liquido', 'valor pago', 'valor recebido', 'valor dos? servicos?', 'total', 'valor']) {
    const m = [...t.matchAll(new RegExp(`\\b${r}\\b([^\\d]{0,30})(\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d+,\\d{2})(?!\\d)`, 'g'))].filter(x => !/tribut|impost|desconto|aprox|deduc|iss|base|apurad|\b[ic]bs\b/.test(x[1])); if (m.length) return m.at(-1)[2];
  }
  return '';
}
const UNID = '(?:(?:m|n|p|mc|[µμu])?g\\/(?:dL|mL|L)|[µμum]?UI\\/m?L|k?U\\/m?L|(?:m|n|p|[µμu])?mol\\/L|mEq\\/L|mg\\/24\\s?h|(?:milh[õo]es|mil)?\\/(?:mm[³3]|[µμu]L)|mm\\/h|mL\\/min(?:\\/1,73\\s?m[²2])?|segundos|fL|pg|%)';
// palavras de tabela de referência, que não são nome de exame
const NAO_EXAME = /refer|desej|otimo|inferior|superior|maior|menor|risco|limitrofe|anterior|acima|abaixo|\b(norma(l|is)|ate|anos?|meses|dias|semanas|trimestre|alto|baixo|meta|homem|homens|mulher|mulheres|masculino|feminino|adultos?|criancas?|gestantes?|idosos?|recem|meninos?|meninas?|diabetes|pre-?diabetes|deficiencia|insuficiencia|suficiencia|toxicidade)\b/;
// pedaço de frase, de nota ou de tabela, que não é nome de exame ("que 5,7 %", "de 126 mg/dL", "NOTA(2): ...")
const nomeRuim = s => /^[^\p{L}\d]|(^|\s)[cs]\/\s*jejum|-{3,}|:\s*de\b/iu.test(s.trim()) || /^(de|do|da|que|em|ou|e|a|o|os|as|com|para|entre|nota|valor|valores|coluna|metodo|especificidade|sensibilidade|puberdade|diabeticos?|aumentad[oa]|(muito )?elevad[oa]|desejavel)\b|limite de deteccao|\bvalores de\b/.test(norm(s).trim());
// a glicada e a glicemia estimada vêm em frase no laudo: viram linha de resultado
const arrumarGlicada = t => t.replace(/(^|\n)[ \t]*(\d{1,2},\d)[ \t]*%\s*\n\s*(?=Esse valor de hemoglobina glicada)/gi, '$1Hemoglobina glicada $2 %\n').replace(/glicemia m[ée]dia estimada\s+de\s+(?=\d)/gi, '\nGlicemia média estimada ');
// nomes longos do Weinmann: o curto junta o histórico com os outros laboratórios
const CURTOS = { 'transaminase oxalacetica (tgo)': 'TGO', 'transaminase piruvica (tgp)': 'TGP', 'tiroxina livre - t4 livre': 'T4 Livre', 'vitamina d - 25 hidroxi': 'Vitamina D', 'glicose jejum': 'Glicose', 'hemoglobina corpuscular media': 'HCM', 'volume corpuscular medio': 'VCM', 'volume eritrocitario (rdw)': 'RDW', 'total de plaquetas': 'Plaquetas', 'corpuscular media': 'CHCM', 'concentracao de hemoglobina corpuscular media': 'CHCM' }, nomeCurto = s => CURTOS[norm(s)] || s;
// Laboratório Iberleo: o nome só aparece no desenho do topo, e o rodapé cita o laboratório de apoio; reconhece pelo CNES
const ehIberleo = t => /\bCNES(?: Matriz)?: (?:2224577|2224488)\b/.test(t);
const NOMES_IBERLEO = { hemacias: 'Eritrócitos', 'v.c.m': 'VCM', 'h.c.m': 'HCM', 'c.h.c.m': 'CHCM', 'r.d.w': 'RDW', 'psa - antigeno prostatico especifico': 'PSA Total', 'psa - antigeno prostatico especifico livre': 'PSA Livre', 'hemoglobina glicosilada': 'Hemoglobina glicada', 'glicose em jejum': 'Glicose', 'vitamina d - 25 hidroxivitamina': 'Vitamina D', 'paratormonio - pth intacto': 'PTH', 'creatinina urinaria': 'Creatinina urinária', 'albumina urinaria': 'Albumina urinária', relacao: 'Relação albumina/creatinina' };
// cada exame começa em "Nome Data Coleta:"; a referência é a do adulto e do sexo da ficha, e fica vazia quando não dá para saber qual vale
function lerIberleo(texto, sexo) {
  const N = '\\d+(?:[.,]\\d+)*', idade = +(/Idade: (\d+) Anos/i.exec(texto)?.[1] || 0), adulto = idade >= 20, res = [], vistos = new Set();
  const FAIXA = '(?:(?:entre |de )?(' + N + ') ?(?:a|-) ?(' + N + ')|(?:at[ée]|inferior a|menor ou igual a|<) ?(' + N + ')|(?:superior a|>) ?(' + N + '))(?![\\d.,]| ?(?:anos|dias|meses))';
  const refDe = (bloco, rotulo) => { const re = new RegExp(rotulo + FAIXA, 'i'); for (const l of bloco) { const m = re.exec(l); if (m) return { ref_min: m[1] ?? m[4], ref_max: m[2] ?? m[3] }; } return null; };
  const referencia = (nome, bloco) => {
    if (/^glicemia media/.test(norm(nome))) return null;
    if (/^bilirrubina/.test(norm(nome))) return refDe(bloco, nome + ': ');
    const colunas = bloco.map(l => /^Adultos ((?:Menor|\d).*?U\/L) (.*U\/L)$/i.exec(l)).find(Boolean);
    if (colunas) return adulto && sexo ? refDe([colunas[sexo === 'Feminino' ? 2 : 1]], '^') : null;
    const porSexo = sexo && refDe(bloco, '\\b' + (sexo === 'Feminino' ? '(?:Mulheres|Feminino)' : '(?:Homens|Masculino)') + '(?: \\(adulto\\))?: '), porIdade = bloco.map(l => /\bAcima de (\d+) anos: /i.exec(l)).find(m => m && idade > +m[1]);
    return adulto && (porSexo || porIdade && refDe(bloco, 'Acima de ' + porIdade[1] + ' anos: ') || refDe(bloco, '\\bAdultos(?: (?:acima|maiores) de 20 anos)?[.: ]+(?:Com jejum: )?'))
      || refDe(bloco, '(?:\\bNormal|normal em jejum|popula[çc][ãa]o geral|aumentada \\(A1\\)): ') || refDe(bloco, '^(?:Resultado ?: ' + N + ' \\S+|Material: Soro) ');
  };
  const por = (nome, valor, unidade, ref) => {
    nome = NOMES_IBERLEO[norm(nome)] || nome.replace(/^(TSH|TG[OP]) - .*$/, '$1'); if (vistos.has(norm(nome))) return; vistos.add(norm(nome));
    res.push(linhaRes({ nome, valor: lerNum(valor), unidade, ref_min: ref?.ref_min ? lerNum(ref.ref_min) : null, ref_max: ref?.ref_max ? lerNum(ref.ref_max) : null }));
  };
  const linhas = texto.replace(/mm ?3\b/g, 'mm³').replace(/\bmg\/dlL/g, 'mg/dL').replace(/\buIU\/mL/gi, 'µUI/mL').split('\n').map(l => l.trim()), U = '(%|[^\\s\\d%]*\\/[^\\s]+|fL|pg)';
  linhas.forEach((l, i) => {
    const titulo = /^(.+?) Data Coleta: \d/.exec(l)?.[1]; if (!titulo || /urina \(EQU\)/i.test(titulo)) return;
    let fim = linhas.findIndex((x, j) => j > i && /^(nota\b|fonte:|liberado por|assinado por)/i.test(x)); const bloco = linhas.slice(i + 1, fim < 0 ? undefined : fim); let m;
    for (const x of bloco) {
      if (/^hemograma/i.test(titulo)) {
        if (!(m = new RegExp('^(\\S+) (' + N + ') ' + U + ' (?:(' + N + ') \\/mm³ )?(' + N + ') a (' + N + ')').exec(x))) continue;
        const ref = { ref_min: m[5], ref_max: m[6] }; por(m[1], m[2], m[3], m[4] ? null : ref); if (m[4]) por(m[1] + ' (contagem)', m[4], '/mm³', ref); // a referência é da contagem, e não da porcentagem
      } else if ((m = new RegExp('^(Resultado|Bilirrubina \\p{L}+|Glicemia m[ée]dia estimada|(?:Creatinina|Albumina) urin[áa]ria|Rela[çc][ãa]o) ?:? (' + N + ') ' + U + '(?= |$)', 'iu').exec(x))) {
        const nome = /^resultado/i.test(m[1]) ? titulo : m[1]; por(nome, m[2], m[3], /urin[áa]ria$/i.test(nome) ? null : referencia(nome, bloco));
      }
    }
  });
  return res.join('\n');
}
function acharResultados(texto, sexo) { // só linhas com nome, número e unidade conhecida; o resto fica para o usuário
  if (ehIberleo(texto) && / Data Coleta: \d/.test(texto)) return lerIberleo(texto, sexo);
  if (ehIberleo(texto)) texto = texto.replace(/mm ?[3³]/g, 'mm³').replace(/(\d) m g\//g, '$1 mg/').replace(/\buIU\/mL/gi, 'µUI/mL').split('\n').filter(l => /^[^:]*\.{2,}[. ]*: [<>]? ?\d/.test(l)).join('\n').replace(/^Hemácias/gm, 'Eritrócitos'); // modelo antigo: só "NOME .....: valor"; o resto vem com as letras separadas
  const N = '\\d+(?:[.,]\\d+)*', re = new RegExp(`^(\\S.{1,60}?)[\\s.:]*\\s([<>]=?)?\\s*(${N})\\s*(${UNID})(?![\\w\\/])(.*)$`, 'i'), vistos = new Set(), n = s => lerNum(s);
  return arrumarGlicada(texto).split('\n').map((l, i, todas) => {
    const m = re.exec(l.trim()); if (!m) return null; let nome = m[1].replace(/resultado/i, '').replace(/[\s.:;\-<>=]+$/, '').replace(/\s*;\s*/g, ', ').trim(), nn = norm(nome);
    nn = norm(nome = nomeCurto(nome));
    if (/^(total|direta|indireta)$/.test(nn)) { if (!todas.slice(Math.max(0, i - 8), i).some(x => /bilirrubina/i.test(x))) return null; nn = norm(nome = 'Bilirrubina ' + nome.toLowerCase()); }
    if (!/\p{L}{2}/u.test(nome) || nomeRuim(m[1]) || NAO_EXAME.test(nn) || vistos.has(nn)) return null;
    if (/\d[.,\/]\d|\d\s*(a|e|-|–)$|[a-z]{4,}\s+\d+$/.test(nn)) return null; // sobrou número no nome: é faixa de referência, data ou outra coluna
    const valor = n(m[3]); if (valor == null || Number.isNaN(valor)) return null; vistos.add(nn);
    const o = { nome, valor: m[2] ? null : valor, valor_texto: `${m[2]} ${m[3]}`, unidade: m[4], ref_min: null, ref_max: null }, r = m[4] === '%' && new RegExp(`^\\s*${N}\\s*\\/\\s*(?:mm|[µμu]L)`, 'i').test(m[5]) ? '' : m[5]; let x; // depois da porcentagem vem a contagem: a referência é dela // "< 0,01" fica como texto
    if ((x = new RegExp(`(${N})\\s*(?:a|-|–|até)\\s*(${N})`, 'i').exec(r))) { o.ref_min = n(x[1]); o.ref_max = n(x[2]); if (!(o.ref_min <= o.ref_max)) o.ref_min = o.ref_max = null; }
    else if ((x = new RegExp(`(?:até|inferior a|menor que|<=?|≤)\\s*(${N})`, 'i').exec(r))) o.ref_max = n(x[1]); else if ((x = new RegExp(`(?:acima de|superior a|maior que|>=?|≥)\\s*(${N})`, 'i').exec(r))) o.ref_min = n(x[1]);
    return linhaRes(o);
  }).filter(Boolean).join('\n');
}
const pessoaDosCpfs = l => { const p = D.pessoas.filter(x => meu(x) && l.includes(cpfDe(x.id))); return p.length === 1 ? p[0].id : ''; };
function acharPessoa(t) { // só quando o documento cita uma única pessoa cadastrada
  const l = D.pessoas.filter(meu).filter(p => { const n = norm(p.nome).replace(/\(.*?(\)|$)|[^a-z ]/g, ' ').trim().split(/ +/); return n[0] && new RegExp(n.length > 1 ? `\\b${n[0]}\\b[a-z ]{0,40}\\b${n.at(-1)}\\b` : `\\b${n[0]}\\b`).test(t); });
  return l.length === 1 ? l[0].id : '';
}
// o mesmo laudo baixado de novo muda por dentro (hora da impressão), mas tem os mesmos números com vírgula; vazio quando há poucos para comparar
const marcaDe = t => { const n = [...new Set(t.match(/\d+,\d+/g) || [])].sort(); return n.length > 5 ? n.join(' ') : ''; };
function acharCopias(l) { // só marca quem tem o mesmo tipo, a mesma data e os mesmos números; a pessoa pode voltar atrás trocando o tipo
  const v = new Map(); let n = 0; for (const d of l) { if (d.tipo !== 'Exame' || !d.marca || d.img) continue; const k = `${d.c.data}|${d.marca}`, p = v.get(k); if (!p) v.set(k, d); else if (!d.copia) { d.copia = p.onde; d.tipo = 'Não lançar'; n++; } }
  for (const d of l) { const e = d.tipo === 'Exame' && !d.copia && !d.img && !d.visto && laudoNoSite(d); if (e) { d.copia = e.titulo; d.copiaSite = true; d.tipo = 'Não lançar'; n++; } } return n;
}
function laudoNoSite(d) { // mesma data e, nos resultados, pelo menos 8 de cada 10 números iguais
  let a; try { a = lerResultados(d.c._res || '').map(r => r.valor).filter(v => v != null).map(Number); } catch { return; } if (a.length < 2) return;
  return D.exames.filter(e => meu(e) && e.data === d.c.data).find(e => { const b = D.resultados.filter(r => r.exame_id === e.id && r.valor != null).map(r => Number(r.valor)), t = Math.max(a.length, b.length); let iguais = 0; for (const v of a) { const i = b.indexOf(v); if (i >= 0) { iguais++; b.splice(i, 1); } } return iguais / t >= .8; });
}
const tituloSangue = (s, sim) => { const x = s.replace(/^Exame de sangue \((.*)\)$/, '$1'); return sim && !/sangue|hemograma/i.test(x) ? `Exame de sangue (${x})` : x; };
// número da nota dentro da chave de acesso: 50 números na nota de serviço nacional, 44 na de produto; vazio se não for chave
const numDaChave = n => (n.length === 50 ? n.slice(23, 36) : n.length === 44 && /^(55|65)$/.test(n.slice(20, 22)) ? n.slice(25, 34) : '').replace(/^0+/, '');
function acharNumNota(texto, recibo) {
  const servico = /\bnfs-?e\b/i.test(texto), chave = () => (texto.match(/(?<!\d)\d(?:[ .]?\d){43,49}(?!\d)/g) || []).map(x => numDaChave(x.replace(/\D/g, ''))).find(Boolean) || '';
  if (servico) { // o título "NÚMERO DA NFS-e" divide a linha com outros, e o número vem no começo da linha de baixo
    const n = /n[uú]mero da nfs-?e[ \t]*:?[ \t]*(\d{1,15})(?![\d\/.,\-])/i.exec(texto)?.[1] || /n[uú]mero da nfs-?e[^\d\n]*\n[ \t]*(\d{1,15})(?![\d\/.,\-])/i.exec(texto)?.[1] || chave(); if (n) return n.replace(/^0+(?=\d)/, '');
  }
  for (const m of texto.matchAll(/(?:nota fiscal|\bnf[sc]?-?e\b|danfe|recibo|n[uú]mero da nota)([^\d\n]{0,45}?)(\d[\d.]*)(?![\d\/.,\-])/gi)) if (!/ambiente|chave|s[eé]rie/i.test(m[1]) && m[2].replace(/\D/g, '').length <= 15) return m[2];
  return (recibo && /n[uú]mero[^\d\n]{0,20}(\d[\d.]*)(?![\d\/.,\-])/i.exec(texto)?.[1]) || chave();
}
function extrair(texto, nome, onde = nome) {
  const t = norm(texto), linhas = texto.split('\n'), titulo = nome.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(), limpo = s => norm(s).replace(/[\/\\_.-]+/g, ' ').replace(/\bsem receita\b/g, ' '), res = acharResultados(texto, D.pessoas.find(p => p.id === (acharPessoa(t) || pessoaDosCpfs(acharCpfs(texto))))?.sexo), nExames = res ? res.split('\n').length : 0;
  const outro = NAO_LAUDO.test(t) || NORMA.test(t), id = outro ? [] : nExames && ehIberleo(texto) ? ['Exame'] : (t && identificar(t)) || (nExames > 1 && ehSangue(t) ? ['Exame'] : null) || identificarNome(limpo(titulo)) || identificarNome(limpo(onde)) || [], sangue = id[0] === 'Exame' && (t ? ehSangue(t) && (deLaboratorio(t) || !IMAGEM.test(t)) : /sangue|hemograma/.test(limpo(onde)));
  let [data, dataDe] = acharDataDe(t, id[0] === 'Exame' ? ROT_EXAME : [/emiss|emitid|data/]); if (!data && (data = dataDoNome(titulo))) dataDe = 'nome';
  const reg = /\b(CRM|CRO|CRP|CREFITO|CRN)\b[\s\-\/:]*([A-Z]{2}\b)?[\s\-\/:nNº°.]*(\d[\d.]{2,8})(?:[\s\-\/]*([A-Z]{2})\b)?/.exec(texto);
  const prof = /\bDr(?:a|\(a\))?\.?\s+(\p{Lu}[\p{L}'.]+(?: +(?:d[aeo]s?|(?!CR[MOPN]\b|CREFITO|CPF)\p{Lu}[\p{L}'.]+)){1,5})/u.exec(texto);
  const semDr = !prof && /(?:^|\n)[ \t]*(\p{Lu}[\p{L}'.]+(?: +(?:d[aeo]s?|(?!CR[MO]\b)\p{Lu}[\p{L}'.]+)){1,6})[ \t]*[-–,]?[ \t]*\n?[ \t]*\bCR[MO]\b/u.exec(texto)?.[1] || ''; // receita digital: só o nome, seguido do CRM
  const firma = /raz[aã]o social[: ]+([^\n]{3,80})/i.exec(texto)?.[1] || linhas.find(l => /\b(LTDA|EIRELI|EPP|S\.?\/?A\.?)(?=[\s.,\-]|$)/.test(l)) || '';
  const num = acharNumNota(texto, id[1] === 'Receita Saúde');
  const cat = id[2] || (/vacina|imuniza/.test(t) ? 'Vacina' : /psicoterap|psicolog/.test(t) ? 'Psicoterapia' : /farmacia|drogaria|medicamento/.test(t) ? 'Medicamento' : /laboratorio|analises clinicas|exames? laborator/.test(t) ? 'Exame laboratorial' : /consulta/.test(t) ? 'Consulta médica' : /hospital/.test(t) ? 'Serviço hospitalar' : '');
  const cpfs = acharCpfs(texto), pedido = linhas.findIndex(l => /solicito|requisi|solicita[cç][aã]o|pedido de exame/i.test(l));
  const so = linhas.findIndex(l => /\bsolicito\b.{10,}[^:\s]\s*$/i.test(l)), fimSo = l => /^\s*\[|\bCR[MO]\b|\bDra?\b|\bRQE\b|carimbo|assinatura/i.test(l), depoisSo = so < 0 ? [] : linhas.slice(so, so + 9), parou = depoisSo.findIndex(fimSo); // "Solicito vacinação contra...": o pedido está na própria linha, e não depois do título
  const itens = id[0] === 'Requisição' && so >= 0 ? depoisSo.slice(0, parou < 0 ? 9 : parou || 1).filter(l => l.trim()) : id[0] === 'Requisição' ? linhas.slice(pedido + 1, pedido + 9).filter(l => l && !/\bCR[MO]\b|\bDra?\b/.test(l)) : linhas.filter(l => /\b\d+([.,]\d+)?\s?(mg|mcg|g|ml|ui)\b|comprimido|c[aá]psula|gotas/i.test(l));
  return { tipo: id[0] || '', sangue, dataDe, marca: marcaDe(texto), c: {
    pessoa_id: acharPessoa(t) || pessoaDosCpfs(cpfs), data, descricao: titulo, titulo: tituloSangue(titulo, sangue),
    comprovante_tipo: id[1] || '', categoria: cat, comprovante_numero: num.replace(/\.$/, ''), fornecedor: (firma.replace(/CNPJ.*$/i, '') || (id[1] === 'Receita Saúde' && prof?.[1]) || '').trim().slice(0, 80), valor: acharValor(t),
    profissional: (prof ? prof[1] : semDr).trim(), registro: reg ? `${reg[1]}${reg[2] || reg[4] ? '-' + (reg[2] || reg[4]) : ''} ${reg[3]}` : '', itens: itens.join('\n').slice(0, 600), uso_continuo: /uso continuo|tempo indeterminado/.test(t), ressarcir: pedeNota(id[0]),
    tipo_exame: !sangue && IMAGEM.test(t || norm(titulo)) ? 'Imagem' : 'Laboratorial', laboratorio: ehIberleo(texto) ? 'Laboratório Iberleo' : acharLab(linhas), _res: id[0] === 'Exame' ? res : '' },
    cpf: cpfs.length > 0, cpfs };
}

// ---------- texto colado: transcrição feita por fora (por exemplo, por uma IA) ----------
const PEDIDO_IA = `Transcreva este documento fielmente, sem resumir, interpretar ou corrigir.
Comece com uma linha para cada item: Tipo do documento, Paciente, Data da coleta (ou de emissão), Laboratório (ou quem emitiu).
Se for exame, escreva depois um resultado por linha: nome; valor; unidade; referência
Se for outro documento, transcreva o texto completo.
Mantenha as vírgulas e os sinais < e > como no original. Datas em dia/mês/ano.
Se algo não estiver legível, escreva [ilegível]. Nunca complete por dedução.`;
// a IA escreve "Laboratório: não consta na imagem": isso não é nome de laboratório
const SEM_DADO = /^[[("' ]*(nao (consta|informad|identificad|legivel|disponivel|encontrad|especificad|mencionad|ha )|sem (informacao|identificacao)|ausente|ilegivel)/, ROT_LAB = /^\s*(?:laborat[oó]rio|cl[ií]nica)[^:;\n]{0,40}:[ \t]*/i;
const limparLab = s => { const x = (s || '').replace(ROT_LAB, '').trim(); return SEM_DADO.test(norm(x)) ? '' : x; };
// nome de laboratório, e não uma frase do laudo com "clínica" ou "diagnóstico" no meio; na dúvida, fica vazio
const LAB = /\b(laborat[oó]rio|cl[ií]nica|instituto|centro (?=de |cl[ií]nico|m[eé]dico|diagn|radiol)|servi[cç]o de (?=radiol|diagn|imagem|patol|medicina))/i;
const ehFrase = s => /^[^\p{L}\d]|^\p{Ll}|[.,:;]$/u.test(s) || (s.match(/(?<!\p{L})\p{Ll}{4,}/gu) || []).length > 1;
function acharLab(linhas) {
  for (const l of linhas) {
    let s = l.trim(); if (s.length >= 80) continue;
    if (ROT_LAB.test(s)) { s = limparLab(s); if (s && !ehFrase(s)) return s; continue; }
    const m = LAB.exec(s); if (!m || m.index && !/realizado|^CR[MF]\b/i.test(s.slice(0, m.index))) continue;
    s = s.slice(m.index).replace(/^(laborat[oó]rio) de apoio /i, '$1 ').replace(/[\s\-–\/(]*\b(CNES|CNPJ|CR[MF]|CRBM|RQE|NTA|MATRIZ|FILIAL|TEL|FONE)\b.*$/i, '').trim();
    const resto = s.split(/\s+/).slice(1).filter(p => !/^(d[aeo]s?|e|por|-|–)$/i.test(p));
    if (resto.length && resto.every(p => /^[\p{Lu}\d&]/u.test(p)) && !/[.,:;]$/.test(s) && !/^cl[ií]nica (m[eé]dica|geral|cir[uú]rgica)$|respons[aá]vel|assinatura/i.test(s)) return s;
  }
  return '';
}
const labGuardado = s => { const x = limparLab(s); return /realizado/i.test(x) || ehFrase(x) ? acharLab([x]) : x; }; // listas lidas antes desta correção
const limparRes = s => (s || '').split('\n').filter(l => !l.trim() || !nomeRuim(l.split(';')[0])).map(l => l.replace(/^[^;]+/, n => nomeCurto(n))).join('\n');
const semNumeros = d => d.tipo === 'Exame' && !d.sangue && d.c.tipo_exame === 'Imagem' && !String(d.c._res || '').trim(); // exame de imagem: não se cobram resultados
function lerColado(texto, nome, onde) { // aceita texto simples, "nome; valor; unidade; referência" e tabela em markdown
  const tudo = texto.replace(/\r/g, '').replace(/\*\*|`+/g, '').replace(/^[ \t]*(#+|>|[-*•])[ \t]+/gm, '').replace(/\b((?:19|20)\d{2})-(\d{2})-(\d{2})\b/g, '$3/$2/$1'), linhaLab = tudo.split('\n').find(l => ROT_LAB.test(l)),
    limpo = tudo.split('\n').filter(l => !SEM_DADO.test(norm(/^[^:;|]{1,60}:(.*)$/.exec(l)?.[1] || '').trim())).join('\n'), res = [], resto = [], vistos = new Set(); let semRef = 0, pulados = 0;
  for (const l of limpo.split('\n').map(l => l.trim()).filter(Boolean)) {
    const tab = l.startsWith('|'), p = (tab ? l.replace(/^\||\|$/g, '').split('|') : l.split(';')).map(x => x.trim().replace(/;/g, ','));
    if (tab && p.every(x => /^:?-*:?$/.test(x))) continue;
    if (p.length < 2 || !p[0] || !p[1] || !tab && p[0].includes(':') || /^(resultado|valor)/i.test(p[1])) { resto.push(p.join(' ')); continue; }
    if (/ileg[ií]vel/i.test(p[1])) { pulados++; continue; } if (/^(-|–|—)$/.test(p[2] || '')) p[2] = ''; if (/^(-|–|—)$/.test(p[3] || '')) p[3] = '';
    const m = !p[2] && /^(-?\d[\d.,]*)\s+(\D\S*)$/.exec(p[1]); if (m) [p[1], p[2]] = [m[1], m[2]];
    p[0] = nomeCurto(p[0]); const k = norm(p[0]); if (vistos.has(k)) { pulados++; continue; } vistos.add(k); // o mesmo nome duas vezes: fica o primeiro e avisa
    const linha = n => p.slice(0, n).join('; ').replace(/(; ?)+$/, ''); try { lerResultados(linha(4)); res.push(linha(4)); } catch { semRef++; res.push(linha(3)); }
  }
  const diz = norm(/^tipo[^:\n]*:(.*)$/im.exec(limpo)?.[1]), outro = diz && !/exame|sangue|laudo|resultado|laborat/.test(diz), x = extrair(outro ? limpo.replace(/^data da coleta[^:\n]*:/gim, 'Data de emissão:').replace(/^laborat[oó]rio \(ou quem emitiu\)[^:\n]*:/gim, 'Emitido por:') : limpo, nome, onde); // esses títulos são os que o próprio site pede: só provam exame quando o tipo declarado é exame
  if (diz && /sangue/.test(diz)) { x.tipo = 'Exame'; x.sangue = true; } else if (diz) { const t = identificarNome(diz); if (t) { x.tipo = t[0]; if (t[1]) x.c.comprovante_tipo = t[1]; if (t[0] !== 'Exame') x.sangue = false; } }
  x.c.laboratorio = limparLab(linhaLab ?? x.c.laboratorio); if (res.length && !x.tipo) x.tipo = 'Exame'; x.c._res = x.tipo !== 'Exame' ? '' : res.length ? res.join('\n') : acharResultados(resto.join('\n')); x.c.ressarcir = pedeNota(x.tipo); return { ...x, semRef, pulados };
}
function usarColado(d, texto) { // o que veio no texto vale mais que a leitura automática; pessoa e nome que já estavam ficam
  const x = lerColado(texto, d.f.name, d.onde), avisos = []; if (x.semRef) avisos.push(`${plural(x.semRef, 'referência não entendida', 'referências não entendidas')}`); if (x.pulados) avisos.push(`${plural(x.pulados, 'resultado ilegível ou repetido ficou de fora', 'resultados ilegíveis ou repetidos ficaram de fora')}`);
  if (x.tipo) { if (d.tipo !== x.tipo) d.c.ressarcir = false; d.tipo = x.tipo; d.sangue = x.sangue; delete d.copia; } if (x.c.data) d.dataDe = x.dataDe; if (x.cpfs.length) { d.cpfs = x.cpfs; d.cpf = true; }
  for (const k in x.c) if (x.c[k] && !(d.c[k] && ['pessoa_id', 'descricao', 'titulo'].includes(k))) d.c[k] = x.c[k]; d.c.titulo = tituloSangue(d.c.titulo || '', d.tipo === 'Exame' && d.sangue);
  d.leu = 'Preenchido com o texto colado: confira cada valor com o documento' + (avisos.length ? ' (' + avisos.join('; ') + ')' : ''); d.img = false; d.v = LEITURA; if (d.outra) separar(d); return x;
}
function abrirColar(d) {
  const j = janela('Colar texto do documento', `<p style="margin-top:0;overflow-wrap:anywhere"><b>${esc(d.onde)}</b></p><p class="dica">Cole aqui a transcrição (texto ou .md). O site preenche tipo, data e resultados para você conferir.</p>
    <div class="f"><label for="colado">Texto</label><textarea id="colado" rows="10"></textarea></div><p class="dica">Vai usar uma IA? Copie a instrução e envie junto com o documento. Uma IA na internet recebe o laudo inteiro, com nome e dados de saúde.</p>
    <div class="linha" style="margin:0"><button class="btn" type="button" data-pedido>Copiar instrução</button><span class="sp"></span><button class="btn primary" type="button" data-usar>Usar texto</button></div>`, async (b, dl, fim) => {
    if ('pedido' in b.dataset) { try { await navigator.clipboard.writeText(PEDIDO_IA); b.textContent = 'Copiada'; } catch { const t = $('#colado', dl); if (!t.value) { t.value = PEDIDO_IA; t.select(); } toast('Não consegui copiar sozinho: copie o texto do quadro.'); } return; }
    if (!('usar' in b.dataset)) return; const texto = $('#colado', dl).value.trim(); if (!texto) return toast('Cole o texto primeiro.'); if (texto === PEDIDO_IA) return toast('Esta é a instrução. Cole a resposta da IA.');
    const x = usarColado(d, texto); fim(); depoisDoTexto(d, x);
  }); $('#colado', j).focus();
}

// ---------- prompt com o endereço do arquivo, para uma IA que abre e salva arquivos no computador ----------
// o navegador só conta o caminho a partir da pasta escolhida; o começo o usuário informa uma vez por pasta
const semExt = s => s.replace(/\.[^.\/\\]+$/, ''), pastaDe = onde => onde.includes('/') ? onde.split('/')[0] : '', mesmo = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();
const enderecos = () => { try { return JSON.parse(localStorage.getItem('saude-pastas')) || {}; } catch { return {}; } };
function arrumarEndereco(s, pasta, rotulo = pasta) { // aceita o endereço da própria pasta ou da pasta de cima; vazio se não parece um endereço. rotulo: como a pasta se chama na lista
  s = s.trim().replace(/^["']|["']$/g, '').trim(); if (!/^([a-z]:[\\/]?|\\\\[^\\]|\/)/i.test(s)) return ''; const b = s.startsWith('/') ? '/' : '\\'; if (b === '\\') s = s.replace(/\//g, b);
  s = s.replace(/[\\/]+$/, ''); return !pasta || [pasta, rotulo].some(x => mesmo(s.split(b).at(-1), x)) ? s : s + b + pasta;
}
const enderecoDe = (onde, base) => { const b = base.startsWith('/') ? '/' : '\\'; return [base, ...onde.split('/').slice(onde.includes('/') ? 1 : 0)].join(b); };
const promptArquivo = c => `Abra este arquivo do meu computador:
${c}

${PEDIDO_IA}

Salve só a transcrição, em texto UTF-8, neste arquivo, na mesma pasta:
${semExt(c)}.md
Não altere, não mova e não apague o arquivo original.`;
const nomePadrao = () => dirPadrao?.name || pastaPadrao().split(/[\\/]/).at(-1), semNumero = n => n.replace(/ \(\d+\)$/, '');
const conferidos = new Set(), nomeReal = pasta => origens.get(pasta)?.name || (mesmo(semNumero(pasta), nomePadrao()) ? semNumero(pasta) : pasta); // conferidos: endereços confirmados desde que a página abriu
async function enderecosDe(l) { // o endereço é guardado pelo nome da pasta, e duas pastas podem ter o mesmo nome: a pessoa confirma antes de usar; null se desistir
  for (const p of new Set(l.map(pastaDe))) if (!(conferidos.has(p) && enderecos()[p]) && !await pedirEndereco(p)) return null; return enderecos();
}
function pedirEndereco(pasta) {
  const ja = baseDe(pasta), real = nomeReal(pasta); return new Promise(res => { const j = janela(ja ? 'O endereço da pasta é este?' : 'Onde fica a pasta?', `<p style="margin-top:0">O navegador não conta ao site o endereço completo. ${ja ? 'Confira' : 'Informe'} o endereço ${pasta ? `da pasta <b style="display:inline">${esc(real)}</b>${real === pasta ? '' : `, que na lista é <b style="display:inline">${esc(pasta)}</b>`}` : 'da pasta onde estão os arquivos'}${ja ? ': se você abriu outra pasta com o mesmo nome, troque' : ''}.</p>
    <div class="f"><label for="endPasta">Endereço da pasta</label><input id="endPasta" placeholder="Ex.: G:\\Meu Drive\\${esc(real || 'saúde')}" value="${esc(ja)}"></div><p class="dica">No Windows, abra a pasta, clique na barra de endereço e copie. Fica guardado só neste navegador.</p>
    <div class="linha" style="margin:0"><span class="sp"></span><button class="btn primary" type="button" data-guardar>${ja ? 'É este' : 'Guardar'}</button></div>`, (b, d, fim) => {
      if (!('guardar' in b.dataset)) return; const e = arrumarEndereco($('#endPasta', d).value, real, pasta); if (!e) return toast('Use o endereço completo, como G:\\Meu Drive\\saúde.');
      try { localStorage.setItem('saude-pastas', JSON.stringify({ ...enderecos(), [pasta]: e })); conferidos.add(pasta); } catch (x) { console.warn(x); } fim(); res(e); });
    j.addEventListener('close', () => res('')); $('#endPasta', j).addEventListener('keydown', e => { if (e.key === 'Enter') $('[data-guardar]', j).click(); }); $('#endPasta', j).focus(); });
}
const promptVarios = l => `Transcreva ${l.length} documentos do meu computador, um de cada vez, na ordem da lista. A lista está no fim.

Para cada documento:
1. Se já existir na mesma pasta um arquivo com o mesmo nome e extensão .md, pule para o próximo.
2. Abra o documento e faça a transcrição seguindo as regras abaixo.
3. Salve só a transcrição, em texto UTF-8, na mesma pasta, com o mesmo nome e extensão .md. Exemplo: ${l[0]} vira ${semExt(l[0])}.md
4. Nunca misture dados de documentos diferentes.
Não altere, não mova e não apague os arquivos originais. No fim, liste quais foram salvos, quais foram pulados e quais não conseguiu ler.

Regras da transcrição:
${PEDIDO_IA}

Documentos:
${l.map((c, i) => `${i + 1}. ${c}`).join('\n')}`;
const faltaLer = d => !d.tipo || d.img || d.outra === 'sem' || conferir(d).flat().some(m => /^(Falta |Escolha |Sem resultados|Data achada)/.test(m));
function paraTranscrever() { // do filtro atual, o que o site não leu por completo: sem os que já têm .md, as cópias, os "Não lançar" e os que disputariam o mesmo .md
  const l = [], vistos = new Set(); let nomes = 0; for (const d of filtrados()) { if (d.md || d.copia || d.tipo === 'Não lançar' && d.outra !== 'sem' || !faltaLer(d)) continue; const k = semExt(d.onde).normalize('NFC').toLowerCase(); if (vistos.has(k)) { nomes++; continue; } vistos.add(k); l.push(d); } return { l, nomes };
}
async function copiarVarios() {
  const { l, nomes } = paraTranscrever(); if (!l.length) return toast('Nada para transcrever neste filtro.');
  const e = await enderecosDe(l.map(d => d.onde)); if (!e) return;
  await levar(promptVarios(l.map(d => enderecoDe(d.onde, e[pastaDe(d.onde)]))), `Prompt copiado com ${plural(l.length, 'documento', 'documentos')}.${nomes ? ` ${plural(nomes, 'ficou', 'ficaram')} de fora por ter o mesmo nome de outro na pasta.` : ''} Quando a IA terminar, faça a mesma busca de novo.`); desenhar();
}
async function copiarPrompt(d) {
  const e = await enderecosDe([d.onde]); if (e) await levar(promptArquivo(enderecoDe(d.onde, e[pastaDe(d.onde)])), 'Prompt copiado. Cole na IA e, quando ela salvar, use Carregar .md.');
}
async function levar(t, aviso) {
  try { await navigator.clipboard.writeText(t); toast(aviso); }
  catch { const j = janela('Copie o prompt', '<div class="f"><textarea rows="14" readonly></textarea></div>'); $('textarea', j).value = t; $('textarea', j).select(); }
}
async function usarMd(d, f) {
  if (f.size > 2097152) throw new Error('arquivo de texto grande demais'); const b = await f.arrayBuffer(); let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1252').decode(b); }
  t = t.trim(); if (!t) throw new Error('arquivo de texto vazio'); const x = usarColado(d, t); d.leu = d.leu.replace('o texto colado', 'o arquivo ' + f.name); d.md = `${f.lastModified}-${f.size}`; return x;
}
async function lerPeloMd(f, onde, md) { // null quando o .md não serve: aí o documento é lido normalmente
  const d = { f, onde, ...extrair('', f.name, onde) };
  try { const x = await usarMd(d, md); if (!x.tipo || md.size < 30) return null; d.marca = x.marca; delete d.f; delete d.onde; return d; } catch (e) { console.warn(e); return null; }
}
function carregarMd(d) {
  const c = document.createElement('input'); c.type = 'file'; c.accept = '.md,.txt,text/markdown,text/plain';
  c.onchange = async () => { const f = c.files[0]; if (!f) return; const certo = semExt(d.f.name) + '.md';
    if (!mesmo(semExt(f.name), semExt(d.f.name)) && !await confirmar('Este é o arquivo certo?', `Você escolheu "${f.name}", mas o documento pede "${certo}".`, 'Usar assim mesmo')) return;
    try { depoisDoTexto(d, await usarMd(d, f)); } catch (e) { toast(`Não consegui usar: ${e.message}.`); } }; c.click();
}
function depoisDoTexto(d, x) {
  CG.abertos.add(d.h); guardarLista(); const y = scrollY; desenhar(); scrollTo(0, y); const n = x.c._res ? x.c._res.split('\n').length : 0;
  toast(n ? `${plural(n, 'resultado preenchido', 'resultados preenchidos')}. Confira com o documento.` : x.tipo ? 'Dados preenchidos. Confira com o documento.' : 'Não identifiquei o documento: escolha o tipo.');
}

// ---------- desprezar: a subpasta Lixeira, junto do arquivo, fica fora das próximas leituras ----------
const LIXEIRA = 'Lixeira', naLixeira = o => /\/lixeira\//i.test(o);
const temPrefixo = n => /^desprezado\b/i.test(n), semPrefixo = o => o.replace(/(^|\/)desprezado\s*-?\s*(?=[^\/]*$)/i, '$1'); // jeito antigo, com o prefixo no nome: continua sendo pulado
function desprezar(d, sim) { if (sim === !!d.desp) return; if (sim) { d.antes = d.tipo; d.tipo = 'Não lançar'; d.desp = true; } else { d.tipo = d.antes || ''; delete d.desp; delete d.antes; } }
function paraLixeira() { // [arquivo, original que precisa continuar no lugar]; desprezado vai sem condição
  const m = new Map(); CG.docs.forEach(d => { if (d.desp) m.set(d.onde, ''); else if (d.copia && d.tipo === 'Não lançar') m.set(d.onde, d.copiaSite ? '' : d.copia); });
  CG.fora.forEach(([o, , orig]) => { if (orig && !m.has(o) && !CG.docs.some(d => d.onde === o)) m.set(o, orig); });
  return [...m].map(([o, orig]) => { const v = new Set([o]); while (m.has(orig) && !v.has(orig)) { v.add(orig); orig = m.get(orig); } return v.has(orig) ? null : [o, orig]; }).filter(Boolean);
}
function comandoMover(l) { // PowerShell; aspas retas e curvas são dobradas, para o nome do arquivo nunca virar comando; "|" não existe em nome de arquivo
  const q = c => `'${c.replace(/['\u2018-\u201b]/g, '$&$&')}'`;
  return `$n=0; foreach($p in @(${l.map(x => q(x.join('|'))).join(',')})){ $c,$o=$p.Split('|'); if(-not [IO.File]::Exists($c)){ "Nao achei: $c"; continue }; if($o -and -not [IO.File]::Exists($o)){ "Ficou no lugar, porque nao achei o original: $c"; continue }; try{ $d=[IO.Path]::GetDirectoryName($c); $b=[IO.Path]::GetFileNameWithoutExtension($c); $l=[IO.Path]::Combine($d,'${LIXEIRA}'); [void][IO.Directory]::CreateDirectory($l); $a=@($c); if(@(Get-ChildItem -LiteralPath $d -File | Where-Object { $_.BaseName -eq $b -and $_.Extension -ne '.md' }).Count -eq 1 -and [IO.File]::Exists("$d\\$b.md")){ $a+="$d\\$b.md" }; foreach($f in $a){ $x=[IO.Path]::GetExtension($f); $t="$l\\$b$x"; $i=2; while([IO.File]::Exists($t)){ $t="$l\\$b ($i)$x"; $i++ }; [IO.File]::Move($f,$t) }; $n++ }catch{ "Erro: $c" } }; "Movidos para a ${LIXEIRA}: $n"`;
}
async function copiarComando() {
  const l = paraLixeira(), e = await enderecosDe(l.flat().filter(Boolean)); if (!e) return;
  const fim = o => o && enderecoDe(o, e[pastaDe(o)]), v = l.map(x => x.map(fim)).filter(([o, orig]) => !orig || !mesmo(o, orig)); // visto por duas pastas, uma dentro da outra, o repetido pode ser o próprio original
  if (!v.length) return toast('Nada a mover: são os próprios originais, vistos por outra pasta.'); if (v.some(([o]) => o.startsWith('/'))) return toast('O comando é só para Windows. Mova os arquivos à mão.');
  await levar(comandoMover(v), 'Comando copiado. Abra o PowerShell, cole e tecle Enter.'); desenhar();
}

// ---------- pasta padrão de cada usuário: recebe o arquivo do que foi lançado, e dela saem os envios ao Salus ----------
const padroes = () => { try { return JSON.parse(localStorage.getItem('saude-padrao')) || {}; } catch { return {}; } }, pastaPadrao = () => padroes()[eu] || ''; // por usuário, neste navegador; não sai ao sair do site
const SUBPASTAS = { nota: 'Ressarcimento', exame: 'Exames', receita: 'Receitas e laudos', anexo: 'Anexos' };
function baseDe(pasta) { // o endereço informado ou, quando a pasta faz parte do caminho da padrão, o começo dele
  const e = enderecos()[pasta], p = pastaPadrao(); if (e || !p || !pasta) return e || ''; const b = p.startsWith('/') ? '/' : '\\', l = p.split(b), i = l.findLastIndex(x => mesmo(x, pasta)); return i < 0 ? '' : l.slice(0, i + 1).join(b);
}
function subpastaDe(h) { // a receita que tem nota, ou que espera uma, fica junto das notas
  const [ent, r] = registroDe(h) || []; return !r ? '' : ent === 'despesas' ? SUBPASTAS.nota : ent === 'exames' ? SUBPASTAS.exame : r.tipo === 'Anexo' ? SUBPASTAS.anexo : r.ressarcir || notasDe(r).length ? SUBPASTAS.nota : SUBPASTAS.receita;
}
function paraPadrao() { // [arquivo, subpasta] do que já foi lançado e está fora da pasta padrão
  const m = new Map(); if (!lugarPadrao()) return [];
  for (const [o, motivo, , h] of CG.fora) { if (motivo !== 'já lançado' || naLixeira('/' + o)) continue; const s = subpastaDe(h); if (s && !dentroPadrao(o)) m.set(o, s); }
  return [...m];
}
function comandoPadrao(l, raiz) { // [endereço, subpasta]; não passa por cima de outro arquivo, leva o .md e anota de onde veio
  const q = c => `'${c.replace(/['\u2018-\u201b]/g, '$&$&')}'`;
  return `$r=${q(raiz)}; if(-not [IO.Directory]::Exists($r)){ "Nao achei a pasta padrao: $r" } else { $n=0; foreach($p in @(${l.map(x => q(x.join('|'))).join(',')})){ $c,$s=$p.Split('|'); if(-not [IO.File]::Exists($c)){ "Nao achei: $c"; continue }; try{ $d=[IO.Path]::GetDirectoryName($c); $b=[IO.Path]::GetFileNameWithoutExtension($c); $l=[IO.Path]::Combine($r,$s); [void][IO.Directory]::CreateDirectory($l); $a=@($c); if(@(Get-ChildItem -LiteralPath $d -File | Where-Object { $_.BaseName -eq $b -and $_.Extension -ne '.md' }).Count -eq 1 -and [IO.File]::Exists("$d\\$b.md")){ $a+="$d\\$b.md" }; $t=$b; $i=2; while(@(Get-ChildItem -LiteralPath $l -File | Where-Object { $_.BaseName -eq $t }).Count){ $t="$b ($i)"; $i++ }; foreach($f in $a){ $g="$l\\$t"+[IO.Path]::GetExtension($f); [IO.File]::Move($f,$g); [IO.File]::AppendAllText("$r\\arquivos movidos.txt","$f | $g"+[Environment]::NewLine,[Text.Encoding]::UTF8) }; $n++ }catch{ "Erro: $c" } }; "Movidos para a pasta padrao: $n" }`;
}
function pedirPadrao() {
  return new Promise(res => { const j = janela('Pasta padrão', `<p style="margin-top:0">Informe a pasta do computador onde ficam os <b>seus</b> documentos. O que você lançar de outra pasta é movido para ela, e dela saem os envios ao Salus.</p>
    <div class="f"><label for="endPadrao">Endereço da pasta</label><input id="endPadrao" placeholder="Ex.: G:\\Meu Drive\\saúde\\SALUS" value="${esc(pastaPadrao())}"></div><p class="dica">No Windows, abra a pasta, clique na barra de endereço e copie. Cada usuário tem a sua, guardada só neste navegador.</p>
    <div class="linha" style="margin:0"><span class="sp"></span><button class="btn primary" type="button" data-guardar>Guardar</button></div>`, (b, d, fim) => {
      if (!('guardar' in b.dataset)) return; const e = arrumarEndereco($('#endPadrao', d).value, ''); if (!e) return toast('Use o endereço completo, como G:\\Meu Drive\\saúde\\SALUS.');
      try { localStorage.setItem('saude-padrao', JSON.stringify({ ...padroes(), [eu]: e })); } catch (x) { console.warn(x); return toast('Este navegador não permite guardar a pasta.'); } fim(); res(e); });
    j.addEventListener('close', () => res('')); $('#endPadrao', j).addEventListener('keydown', e => { if (e.key === 'Enter') $('[data-guardar]', j).click(); }); $('#endPadrao', j).focus(); });
}
async function copiarPadrao() {
  if (!await enderecosDe(paraPadrao().map(([o]) => o))) return;
  const l = paraPadrao().slice(0, POR_VEZ), r = pastaPadrao(); if (!l.length) { toast('Os arquivos já estão na pasta padrão.'); return desenhar(); } if (r.startsWith('/')) return toast('O comando é só para Windows. Mova os arquivos à mão.');
  await levar(comandoPadrao(l.map(([o, s]) => [enderecoDe(o, baseDe(pastaDe(o))), s]), r), 'Comando copiado. Abra o PowerShell, cole e tecle Enter.'); desenhar();
}
function painelPadrao() { // a escolha da pasta fica no painel das buscas
  if (podeMover) return painelMover(); const n = paraPadrao().length; if (!n) return '';
  return `<div class="painel" style="border-color:var(--accent)"><div class="linha" style="margin:0"><div style="flex:1 1 260px"><b>${plural(n, 'arquivo lançado está fora da pasta padrão', 'arquivos lançados estão fora da pasta padrão')}</b><p class="dica" style="margin:4px 0 0;overflow-wrap:anywhere">${esc(pastaPadrao())}. O comando move cada um para a subpasta do assunto e anota de onde veio.</p></div><button class="btn primary" data-mover-padrao>Copiar comando para mover</button></div></div>`;
}

// ---------- nome padrão: "código - data - tipo - pessoa - descrição" (sem código enquanto não for lançado), com o que foi conferido na lista ou, se já lançado, com o que está no site ----------
const POR_VEZ = 200, ANOTACAO = 'nomes anteriores.txt', limpaNome = s => String(s ?? '').normalize('NFC').replace(/[<>:"\/\\|?*\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
const SEM_PAR = 'SEM RECEITA', SOBRA = /^([rnea]\d{2,}|nota\d+|resultado\d+|screenshot|img|image|wa\d+|whatsapp|scan|impressao|nfc|nfce|nf|e|\d{8,})$/; // começo de nome dado pelo celular, pelo scanner ou pela impressão da nota
function nomeNovo({ tipo, data, pessoa_id, detalhe, reserva, par = '' }) { // vazio quando falta tipo, data ou pessoa; o código vem na frente, com o da receita antes do da nota, para o conjunto ficar junto na pasta
  const p = pessoa(+pessoa_id)?.nome, iso = String(data ?? '').slice(0, 10); if (!tipo || !p || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const partes = s => norm(s).split(/[^a-z0-9]+/).filter(Boolean), fora = new Set([...partes(par), ...partes(SEM_PAR), ...(par && !/^A\d/.test(par) ? ['nota', 'fiscal', 'nf', 'recibo'] : []), ...partes(tipo), ...partes(p), ...iso.split('-'), iso.replaceAll('-', '')]);
  const resto = s => { const l = limpaNome(s).split(' ').filter(Boolean); while (l.length && partes(l[0]).every(x => fora.has(x) || SOBRA.test(x))) l.shift(); const t = l.join(' '); return t.length > 60 ? limpaNome(t.slice(0, 61).replace(/\s+\S*$/, '')) : t; }; // a descrição costuma vir do próprio nome do arquivo: não repete data, tipo e pessoa
  let n = limpaNome([par, iso, tipo, p, resto(detalhe) || resto(reserva)].filter(Boolean).join(' - ')); if (n.length > 120) n = limpaNome(n.slice(0, 121).replace(/\s+\S*$/, '')); return n;
}
function limpaDesc(s, pessoa_id, nota) { // tira do começo o que veio do nome do arquivo e não descreve nada; do fim, a data solta
  const p = x => norm(x).split(/[^a-z0-9]+/).filter(Boolean), fora = new Set([...p(pessoa(+pessoa_id)?.nome), ...(nota ? ['nota', 'fiscal'] : [])]);
  const l = String(s ?? '').replace(/^[0-9a-f]{8}([ -][0-9a-f]{4}){3}[ -][0-9a-f]{12}/i, '').split(/\s+/).filter(Boolean); while (l.length && p(l[0]).every(x => fora.has(x) || SOBRA.test(x))) l.shift();
  const t = l.join(' ').replace(/(^|\s)\d{1,2} \d{1,2} (19|20)?\d{2}$/, ''); return t.charAt(0).toUpperCase() + t.slice(1);
}
const ROT_LAUDO = /^laudo:\s*/i;
function linhaDoc(r) { // a linha que diz o que o documento é: o primeiro item prescrito. No laudo, o que a leitura põe ali não serve: só vale a linha "Laudo: ...", escrita em "Tipo e nome"
  const ls = (r.itens || '').split('\n').map(x => x.trim()); return (r.tipo === 'Laudo' ? ls.find(x => ROT_LAUDO.test(x))?.replace(ROT_LAUDO, '') : ls.find(x => x && !/^(paciente|data d|nome|dra?\b|cr[mo]|cpf|\[)/i.test(x))) || '';
}
function tituloRec(r) { const l = linhaDoc(r), t = l.length > 60 ? l.slice(0, 61).replace(/\s+\S*$/, '') : l; return t || r.profissional || ''; } // na tela e no nome do arquivo; o texto inteiro fica na ficha
function descPadrao(ent, r) { // descrição curta, sem repetir data, tipo nem pessoa, que o site e o nome do arquivo já mostram
  if (ent === 'despesas') { const x = D.receitas.find(y => y.id === r.receita_id); return limpaDesc(r.descricao, r.pessoa_id, true) || (x && tituloRec(x)) || r.categoria || r.descricao; }
  if (ent === 'exames') { const x = semSangue(r.titulo), t = limpaDesc(x, r.pessoa_id) || r.laboratorio; return t ? tituloSangue(t, x !== r.titulo) : r.titulo; }
  return limpaDesc(r.itens, r.pessoa_id) || r.itens;
}
const semSangue = s => String(s ?? '').replace(/^Exame de sangue \((.*)\)$/, '$1'), tipoExame = (sg, t) => sg || /^exame de sangue/i.test(t || '') ? 'Exame de sangue' : 'Exame', nomeGrupo = k => k === 'outros' ? 'Anexo' : GRUPOS_ANEXO.find(g => g[0] === k)[1];
const nomeDoDoc = ({ tipo, sangue, c }) => tipo === 'Despesa' ? nomeNovo({ ...c, par: recNoSite(c.receita) ? codRec(recNoSite(c.receita)) : '', tipo: c.comprovante_tipo || 'Despesa', detalhe: c.descricao || c.fornecedor }) : tipo === 'Exame' ? nomeNovo({ ...c, tipo: tipoExame(sangue, c.titulo), detalhe: semSangue(c.titulo) })
  : tipo === 'Anexo' ? nomeNovo({ ...c, tipo: nomeGrupo(grupoCarga({ c })), detalhe: c.descricao }) : CAMPOS_CARGA[tipo] ? nomeNovo({ ...c, tipo, detalhe: tituloRec({ ...c, tipo }) || c.itens }) : '';
function nomeDoReg(ent, r) { // nome padrão do arquivo de um registro já lançado
  if (ent === 'despesas') { const x = D.receitas.find(y => y.id === r.receita_id); return nomeNovo({ par: [x ? codRec(x) : semRec().includes(r) ? SEM_PAR : '', codNota(r)].filter(Boolean).join(' '), reserva: (x && tituloRec(x)) || r.categoria, tipo: r.comprovante_tipo || 'Despesa', data: r.data_despesa, pessoa_id: r.pessoa_id, detalhe: r.descricao || r.fornecedor }); }
  if (ent === 'exames') return nomeNovo({ par: codExame(r), reserva: r.laboratorio, tipo: tipoExame(false, r.titulo), data: r.data, pessoa_id: r.pessoa_id, detalhe: semSangue(r.titulo) });
  return nomeNovo({ par: codRec(r), reserva: notasDe(r)[0]?.descricao || (r.itens || '').split('\n')[0], tipo: r.tipo === 'Anexo' ? nomeGrupo(grupoAnexo(r)) : r.tipo, data: r.data_emissao, pessoa_id: r.pessoa_id, detalhe: r.tipo === 'Anexo' ? r.itens : tituloRec(r) });
}
function nomeDoSite(h) {
  if (h) for (const [ent, c] of [['despesas', 'comprovante_arquivo'], ['exames', 'arquivo'], ['receitas', 'arquivo']]) { const r = D[ent].find(x => meu(x) && x[c]?.includes(h)); if (r) return nomeDoReg(ent, r); }
  return '';
}
// linha de baixo nas listas: o nome do arquivo (que já diz data, tipo e pessoa) e, depois, só o que ele não diz; sem arquivo ou sem nome, a legenda completa
function legenda(ent, r, completa, resto) {
  const a = meu(r) && r[ent === 'despesas' ? 'comprovante_arquivo' : 'arquivo'], n = a && nomeDoReg(ent, r); if (n) return `<small class="arq">${esc(n + (/\.[a-z0-9]{2,5}$/i.exec(a)?.[0] || ''))}</small>${resto ? `<small>${resto}</small>` : ''}`;
  return `<small>${completa}</small>${meu(r) ? `<small>${a ? 'Nome do arquivo: falta a data ou a pessoa' : 'Sem arquivo'}</small>` : ''}`;
}
const nomeAtual = onde => semExt(onde.split('/').at(-1)), jaTemNome = (onde, novo) => mesmo(nomeAtual(onde), novo) || mesmo(nomeAtual(onde).replace(/ \(\d+\)$/, ''), novo);
function paraRenomear() { // do filtro atual, mais os já lançados quando a lista está inteira à vista
  const l = [], vai = (onde, novo, m) => { if (novo && !jaTemNome(onde, novo)) l.push({ onde, novo, ...m }); };
  for (const d of filtrados()) if (!d.desp && !d.copia) vai(d.onde, nomeDoDoc(d), { h: d.h, duvida: ['texto', 'nome'].includes(d.dataDe) });
  if (CG.filtro === 'todos' && !CG.de && !CG.ate) for (const [o, m, , h] of CG.fora) if (m === 'já lançado') vai(o, nomeDoSite(h), { site: true });
  return l;
}
function comandoRenomear(l) { // [endereço, nome novo sem extensão]; nunca passa por cima de outro arquivo e leva junto o .md
  const q = c => `'${c.replace(/['\u2018-\u201b]/g, '$&$&')}'`;
  return `$n=0; foreach($p in @(${l.map(x => q(x.join('|'))).join(',')})){ $c,$v=$p.Split('|'); if(-not [IO.File]::Exists($c)){ "Nao achei: $c"; continue }; try{ $d=[IO.Path]::GetDirectoryName($c); $b=[IO.Path]::GetFileNameWithoutExtension($c); $x=[IO.Path]::GetExtension($c); $a=@(Get-ChildItem -LiteralPath $d -File); $t=$v; $i=2; while(@($a | Where-Object { $_.BaseName -eq $t }).Count){ $t="$v ($i)"; $i++ }; $m=@($a | Where-Object { $_.BaseName -eq $b -and $_.Extension -ne '.md' }).Count -eq 1 -and [IO.File]::Exists("$d\\$b.md"); [IO.File]::Move($c,"$d\\$t$x"); if($m){ [IO.File]::Move("$d\\$b.md","$d\\$t.md") }; $n++; $l=[IO.Path]::Combine($d,'${LIXEIRA}'); [void][IO.Directory]::CreateDirectory($l); [IO.File]::AppendAllText("$l\\${ANOTACAO}","$t$x  <-  $b$x"+[Environment]::NewLine) }catch{ "Erro: $c" } }; "Renomeados: $n"`;
}
async function usarGuardados(ondes) { // passa a usar a cópia guardada no navegador: o arquivo original vai mudar de nome
  if (listaPronta) for (const d of CG.docs) if (ondes.includes(d.onde)) try { d.f = await local('readonly', s => s.get(chave('arq|' + d.h))) || d.f; } catch (e) { console.warn(e); }
}
function abrirRenomear(l) {
  const total = l.length; l = l.slice(0, POR_VEZ);
  janela(l.length === 1 ? 'Padronizar nome do arquivo' : 'Padronizar nomes dos arquivos', `<p style="margin-top:0">Exemplo: <b style="display:inline">R05 N12 - 2026-05-19 - Nota fiscal - Ana - Vacina</b></p><p class="dica"><b style="display:inline">R</b> receita, requisição ou laudo · <b style="display:inline">N</b> nota ou recibo · <b style="display:inline">E</b> exame · <b style="display:inline">A</b> anexo. A nota leva antes o código da receita dela, para as duas ficarem juntas na pasta. Para achar o registro, digite o código na pesquisa do site.</p>
    <p>Confira os nomes novos. Dá para corrigir o texto ou desmarcar.${total > l.length ? ` Estes são os primeiros ${l.length} de ${total}; os outros ficam para a próxima vez.` : ''}</p>
    ${l.map((x, i) => `<div class="item"><input type="checkbox" data-r="${i}" aria-label="Renomear ${esc(x.onde)}"${x.duvida && l.length > 1 ? '' : ' checked'}><div class="c f"><small>${esc(x.onde)}${x.site ? ' · já lançado' : ''}</small><input data-novo="${i}" aria-label="Nome novo" maxlength="150" value="${esc(x.novo)}">${x.duvida ? '<small>Data a confirmar: confira antes de renomear.</small>' : ''}</div></div>`).join('')}
    <p class="dica">${podeMover ? '' : 'Neste navegador, o site não consegue mudar arquivos do computador: ele copia um comando para o PowerShell. '}Nenhum arquivo é apagado, a extensão continua a mesma e os nomes antigos ficam anotados em "${LIXEIRA}\\${ANOTACAO}", para poder desfazer.${podeMover ? '' : ' Depois, busque de novo na mesma pasta, para a lista mostrar os nomes novos.'}</p>
    <div class="linha" style="margin:0"><span class="sp"></span><button class="btn primary" type="button" data-copiar-nomes>${podeMover ? 'Renomear agora' : 'Copiar comando para renomear'}</button></div>`, async (b, d, fim) => {
      if (!('copiarNomes' in b.dataset)) return; const v = l.map((x, i) => ({ ...x, novo: limpaNome($(`[data-novo="${i}"]`, d).value), sim: $(`[data-r="${i}"]`, d).checked })).filter(x => x.sim);
      if (!v.length) return toast('Marque pelo menos um arquivo.'); if (v.some(x => !x.novo)) return toast('Há um nome em branco.'); if (podeMover) { fim(); return renomearJa(v); } if (await copiarNomes(v)) fim(); });
}
async function copiarNomes(v) {
  const e = await enderecosDe(v.map(x => x.onde)); if (!e) return;
  const pares = v.map(x => [enderecoDe(x.onde, e[pastaDe(x.onde)]), x.novo]); if (pares[0][0].startsWith('/')) return toast('O comando é só para Windows. Renomeie os arquivos à mão.');
  await usarGuardados(v.map(x => x.onde));
  await levar(comandoRenomear(pares), 'Comando copiado. Abra o PowerShell, cole e tecle Enter. Depois, busque de novo na mesma pasta.'); return true;
}
function nomesAnteriores(texto, pasta, vivos) { // linhas "novo  <-  antigo"; vale a mais recente de cada arquivo que ainda está na pasta com o nome novo
  const l = [], vistos = new Set(), ok = n => n && !/[<>:"\/\\|?*\u0000-\u001f]/.test(n), ext = n => n.split('.').pop().toLowerCase();
  for (const x of texto.replace(/^\ufeff/, '').split(/\r?\n/).reverse()) { const [novo, antigo, mais] = x.split('  <-  '), k = `${pasta}/${novo}`.normalize('NFC').toLowerCase(), onde = vivos.get(k);
    if (mais !== undefined || !ok(novo) || !ok(antigo) || ext(novo) !== ext(antigo) || !onde || vistos.has(k)) continue; vistos.add(k); l.push([onde, antigo]); }
  return l;
}
function comandoDesfazer(l) { // [endereço atual, nome antigo com extensão]; não passa por cima de outro arquivo, leva o .md e risca a linha da anotação
  const q = c => `'${c.replace(/['\u2018-\u201b]/g, '$&$&')}'`;
  return `$n=0; foreach($p in @(${l.map(x => q(x.join('|'))).join(',')})){ $c,$v=$p.Split('|'); if(-not [IO.File]::Exists($c)){ "Nao achei: $c"; continue }; try{ $d=[IO.Path]::GetDirectoryName($c); $k=[IO.Path]::GetFileName($c); $b=[IO.Path]::GetFileNameWithoutExtension($c); $t=[IO.Path]::GetFileNameWithoutExtension($v); if([IO.File]::Exists("$d\\$v")){ "Ficou com o nome novo, porque ja existe outro arquivo com o antigo: $c"; continue }; $m=@(Get-ChildItem -LiteralPath $d -File | Where-Object { $_.BaseName -eq $b -and $_.Extension -ne '.md' }).Count -eq 1 -and [IO.File]::Exists("$d\\$b.md") -and -not [IO.File]::Exists("$d\\$t.md"); [IO.File]::Move($c,"$d\\$v"); if($m){ [IO.File]::Move("$d\\$b.md","$d\\$t.md") }; $n++; $f="$d\\${LIXEIRA}\\${ANOTACAO}"; if([IO.File]::Exists($f)){ $r=@([IO.File]::ReadAllLines($f)); $i=[Array]::LastIndexOf($r,"$k  <-  $v"); if($i -ge 0){ $r=@(for($j=0;$j -lt $r.Count;$j++){ if($j -ne $i){ $r[$j] } }); if($r.Count){ [IO.File]::WriteAllLines($f,[string[]]$r) }else{ [IO.File]::Delete($f) } } } }catch{ "Erro: $c" } }; "Nomes desfeitos: $n"`;
}
function abrirDesfazer() {
  const total = CG.nomes.length, l = CG.nomes.slice(0, POR_VEZ), um = l.length === 1;
  const j = janela('Desfazer nomes', `<p style="margin-top:0">Marque os arquivos que devem voltar ao nome anterior.${total > l.length ? ` Estes são ${l.length} de ${total}; os outros ficam para a próxima vez.` : ''}</p>
    ${um ? '' : '<div class="f check"><input type="checkbox" id="desfTodos"><label for="desfTodos">Marcar todos</label></div>'}
    ${l.map(([o, a], i) => `<div class="item"><input type="checkbox" id="desf${i}" data-r="${i}"${um ? ' checked' : ''}><label class="c" for="desf${i}"><small>${esc(o)}</small>volta a ser <b style="display:inline">${esc(a)}</b></label></div>`).join('')}
    <p class="dica">Só o nome muda: o conteúdo do arquivo e o que já está no site continuam iguais.${podeMover ? '' : ' Depois, busque de novo na mesma pasta, para atualizar a lista.'}</p>
    <div class="linha" style="margin:0"><span class="sp"></span><button class="btn primary" type="button" data-copiar-desfazer>${podeMover ? 'Desfazer agora' : 'Copiar comando para desfazer'}</button></div>`, async (b, d, fim) => {
      if (!('copiarDesfazer' in b.dataset)) return; const v = l.filter((x, i) => $(`[data-r="${i}"]`, d).checked); if (!v.length) return toast('Marque pelo menos um arquivo.');
      if (podeMover) { fim(); return desfazerJa(v); } if (await copiarDesfazer(v)) fim(); });
  $('#desfTodos', j)?.addEventListener('change', e => j.querySelectorAll('[data-r]').forEach(x => x.checked = e.target.checked));
}
async function copiarDesfazer(v) {
  const e = await enderecosDe(v.map(x => x[0])); if (!e) return;
  const pares = v.map(([o, a]) => [enderecoDe(o, e[pastaDe(o)]), a]); if (pares[0][0].startsWith('/')) return toast('O comando é só para Windows. Renomeie os arquivos à mão.');
  await usarGuardados(v.map(x => x[0])); await levar(comandoDesfazer(pares), 'Comando copiado. Abra o PowerShell, cole e tecle Enter. Depois, busque de novo na mesma pasta.'); return true;
}
function trocouNome(h, de, para, f) { // o mesmo conteúdo apareceu com outro nome, e o antigo sumiu da pasta
  for (const d of CG.docs) { if (d.h === h) { d.onde = para; d.f = f; } if (d.copia === de && !d.copiaSite) d.copia = para; }
}

// ---------- duas buscas: na pasta padrão interessa tudo o que é de saúde; fora dela, só o ressarcimento do cônjuge ----------
const conjuges = () => D.pessoas.filter(p => meu(p) && p.parentesco === 'Cônjuge'), nomeConjuge = () => conjuges().map(p => p.nome).join(' e ');
const motivoFora = (tipo, p) => !tipo ? 'sem' : tipo !== 'Despesa' && !pedeNota(tipo) ? 'tipo' : p && !conjuges().some(x => x.id === +p) ? 'pessoa' : ''; // sem saber de quem é, fica na lista para a pessoa dizer
function separar(d) { // documento de fora da pasta padrão: o que não interessa fica de lado (d.outra, com o motivo), e dá para trazer de volta
  if (d.outra) { if (d.tipo === 'Não lançar') d.tipo = d.antes || ''; delete d.outra; delete d.antes; } else if (d.tipo === 'Não lançar') return;
  const m = motivoFora(d.tipo, d.c.pessoa_id); if (m) { d.antes = d.tipo; d.tipo = 'Não lançar'; d.outra = m; }
}
function trazer(d) { d.tipo = d.antes || ''; d.visto = true; delete d.antes; delete d.outra; }
const porQueFora = d => d.outra === 'sem' ? 'Não consegui identificar o que é' : d.outra === 'pessoa' ? `É de ${pessoa(+d.c.pessoa_id)?.nome || 'outra pessoa'}, e não de ${nomeConjuge()}` : `Não é de ressarcimento (${d.antes === 'Anexo' ? 'anexo' : d.antes.toLowerCase()})`;
const buscas = () => { try { return JSON.parse(localStorage.getItem('saude-buscas'))?.[eu] || {}; } catch { return {}; } }; // quando cada uma foi feita, por usuário, neste navegador
function anotarBusca(n, pastas) {
  let t = {}; try { t = JSON.parse(localStorage.getItem('saude-buscas')) || {}; } catch { } try { localStorage.setItem('saude-buscas', JSON.stringify({ ...t, [eu]: { ...t[eu], [n]: { em: Date.now(), pasta: pastas.join(', ') } } })); } catch (e) { console.warn(e); }
}
function perguntarDono(porque = '') { // quando o navegador não diz se a pasta é a padrão
  return new Promise(res => { const j = janela('É a sua pasta padrão?', `<p style="margin-top:0">${esc(porque)}Da sua pasta entra tudo o que é de saúde. De outra pasta entra só o ressarcimento de ${esc(nomeConjuge() || 'quem está na ficha como cônjuge')}.</p><div class="linha" style="margin:0"><button class="btn" type="button" data-r="fora">É outra pasta</button><button class="btn primary" type="button" data-r="minha">É a minha</button></div>`, (b, d, fim) => { res(b.dataset.r); fim(); }); j.addEventListener('close', () => res('')); });
}
async function rotular(raiz, minha) { // nome, na lista, da pasta que o navegador não identifica: a de fora nunca fica com o da padrão
  const pad = nomePadrao(), meu = dirPadrao ? await novaOrigem(dirPadrao) : pad; let n = raiz, i = 1; if (minha) n = mesmo(raiz, pad) ? meu : raiz; else while (mesmo(n, pad) || mesmo(n, meu)) n = `${raiz} (${++i})`;
  conferidos.delete(n); return n; // pode ser outra pasta com este nome: o endereço é confirmado de novo
}
async function lerEscolhidos(l, n) { // "Só para leitura" e navegadores sem autorização de pasta: só se sabe o nome dela. n: qual das buscas
  const raiz = pastaDe(caminho(l[0])), pad = nomePadrao(), igual = mesmo(raiz, pad); if (!raiz) return lerPasta(l); let dono = n === 2 ? 'fora' : 'minha';
  if (n !== 2 && pad && !igual) return toast(`Você escolheu “${raiz}”, e a sua pasta padrão é “${pad}”. Para outra pasta, use a 2ª busca.`);
  if (n === 2 && igual && !(dono = await perguntarDono(`A pasta que você escolheu também se chama “${raiz}”. `))) return;
  const nome = await rotular(raiz, dono === 'minha'); for (const f of l) f.caminho = nome + caminho(f).slice(raiz.length); await lerPasta(l, () => dono === 'minha');
}

// ---------- lista guardada neste navegador, para continuar depois de fechar ----------
// por usuário: "lista" (o que foi lido e preenchido) e "arq|código" (o arquivo); some ao lançar, limpar ou sair
let bancoLocal = null, listaPronta = false, esperaLista = 0, listaLida = Promise.resolve();
const local = async (modo, f) => {
  bancoLocal ??= new Promise((r, x) => { const p = indexedDB.open('saude-carga', 1); p.onupgradeneeded = () => p.result.createObjectStore('carga'); p.onsuccess = () => r(p.result); p.onerror = () => x(p.error); });
  const t = (await bancoLocal).transaction('carga', modo), q = f(t.objectStore('carga')); return new Promise((r, x) => { t.oncomplete = () => r(q?.result); t.onerror = t.onabort = () => x(t.error); });
};
const chave = c => `${eu}|${c}`, meusLocais = () => IDBKeyRange.bound(chave(''), chave('\uffff'));
const avisaLocal = e => { console.warn(e); toast('Não consegui guardar a lista neste navegador. Lance antes de fechar a página.'); };
async function gravarLista() {
  clearTimeout(esperaLista); esperaLista = 0; if (!listaPronta) return;
  try { await local('readwrite', s => s.put({ docs: CG.docs.map(({ f, ...d }) => d), fora: CG.fora, nomes: CG.nomes }, chave('lista'))); } catch (e) { avisaLocal(e); }
}
const guardarLista = () => { if (!esperaLista) esperaLista = setTimeout(gravarLista, CG.andando ? 3000 : 250); };
const guardarArquivo = d => listaPronta && local('readwrite', s => s.put(d.f, chave('arq|' + d.h)));
async function limparArquivos() { // tira os arquivos que já saíram da lista
  if (!listaPronta) return; const usados = new Set(CG.docs.map(d => chave('arq|' + d.h)));
  try { const ks = await local('readonly', s => s.getAllKeys(meusLocais())); await local('readwrite', s => { ks.forEach(k => { if (k.startsWith(chave('arq|')) && !usados.has(k)) s.delete(k); }); }); } catch (e) { console.warn(e); }
}
async function recuperarLista() {
  await carregarPastas();
  try {
    const faixa = IDBKeyRange.bound(chave('arq|'), chave('arq|\uffff')), [g, ks, fs] = await Promise.all([local('readonly', s => s.get(chave('lista'))), local('readonly', s => s.getAllKeys(faixa)), local('readonly', s => s.getAll(faixa))]), arq = new Map(ks.map((k, i) => [k, fs[i]])), docs = [];
    for (const d of g?.docs || []) { const f = jaNoSite(d.h) ? null : arq.get(chave('arq|' + d.h)); if (f) docs.push({ ...d, c: { ...d.c, laboratorio: labGuardado(d.c?.laboratorio), _res: limparRes(d.c?._res) }, f }); }
    if (!listaLida) return; CG.docs = docs; CG.fora = g?.fora || []; CG.nomes = g?.nomes || []; listaPronta = true; await limparArquivos();
  } catch (e) { console.warn(e); } // navegador sem armazenamento: a carga funciona, só não fica guardada
}
const esquecerLista = () => localStorage.removeItem('saude-pastas') ?? local('readwrite', s => s.delete(meusLocais())).catch(e => console.warn(e));
const faltaLancar = () => CG.docs.filter(d => d.tipo !== 'Não lançar').length;
document.addEventListener('visibilitychange', () => { if (document.hidden && esperaLista) gravarLista(); });

// ---------- ler a pasta ----------
const TIPOS_ARQ = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic' };
const jaNoSite = h => [...D.receitas, ...D.despesas, ...D.exames].some(r => meu(r) && [r.arquivo, r.comprovante_arquivo].some(a => a?.includes(h))); // só o meu: no casal, cada um é dono da sua cópia
const andar = t => { CG.andando = t; const s = $('#cargaAnda'); if (t && s) s.textContent = t; else if (aba === 'carga') desenhar(); }; // enquanto anda, a tela mostra só o progresso
const caminho = f => f.caminho || f.webkitRelativePath || f.name;
const VARIOS = 3;
async function emFila(l, rotulo, faz) { // alguns por vez, com o tempo que falta; "Parar" termina os que já começaram
  let i = 0, feitos = 0; const ini = Date.now(); CG.parar = false; let luz; try { luz = await navigator.wakeLock?.request('screen'); } catch { }
  const diz = () => { const s = (Date.now() - ini) / 1000, r = feitos > 9 ? s / feitos * (l.length - feitos) : 0, n = CG.docs.filter(d => d.sangue).length; andar(`${rotulo} ${feitos} de ${l.length}${n ? ` · ${plural(n, 'exame de sangue', 'exames de sangue')}` : ''}${r > 90 ? ` · faltam cerca de ${Math.round(r / 60)} min` : r ? ' · falta pouco' : ''}`); };
  diz(); await Promise.all(Array.from({ length: VARIOS }, async () => { while (i < l.length && !CG.parar) { await faz(l[i++]); feitos++; diz(); } })); luz?.release().catch(() => {}); return l.length - feitos;
}
async function lerPasta(lista, minha = () => true) { // soma ao que já está na lista: dá para escolher várias pastas, uma depois da outra. minha: diz se o arquivo é da pasta padrão; arquivo solto, escolhido um a um, entra sempre
  if (CG.andando) return; if (!listaPronta && listaLida) { andar('Abrindo a lista guardada neste navegador'); const abriu = await Promise.race([listaLida.then(() => true), new Promise(r => setTimeout(r, 30000))]); CG.andando = ''; if (!listaPronta) listaLida = null; if (!abriu) avisaLocal('a lista guardada não abriu'); } // sem ela, o que já está na lista entraria de novo; se não abrir, segue sem ela até recarregar a página
  const deFora = o => !!pastaDe(o) && !minha(o); if (!conjuges().length && [...lista].some(f => deFora(caminho(f)))) { desenhar(); return toast('Fora da sua pasta padrão, o site busca o ressarcimento do cônjuge. Antes, cadastre a ficha com o parentesco Cônjuge.'); }
  if ([...lista].some(f => !pastaDe(caminho(f)))) conferidos.delete(''); // arquivos soltos podem ter vindo de outro lugar
  andar('Abrindo a pasta'); navigator.storage?.persist?.().catch(() => {}); let cheio = false; const naLista = () => CG.docs.filter(d => !d.outra).length; let antes = naLista(); const tudo = [...lista].sort((a, b) => caminho(a).localeCompare(caminho(b))), l = tudo.filter(f => !naLixeira(caminho(f)));
  const lixo = tudo.filter(f => naLixeira(caminho(f))), raizes = new Set(l.map(f => pastaDe(caminho(f)))), min = o => o.normalize('NFC').toLowerCase(), vivos = new Set(l.map(f => min(caminho(f)))); CG.fora = CG.fora.filter(x => !pastaDe(x[0]) || !raizes.has(pastaDe(x[0]))); // esta pasta é conferida de novo
  CG.nomes = CG.nomes.filter(x => !raizes.has(pastaDe(x[0]))); const porNome = new Map(l.map(f => [min(caminho(f)), caminho(f)]));
  for (const f of lixo) if (f.name.toLowerCase() === ANOTACAO && f.size < 5e6) try { CG.nomes.push(...nomesAnteriores(await f.text(), caminho(f).split('/').slice(0, -2).join('/'), porNome)); } catch (e) { console.warn(e); }
  const chaveMd = o => semExt(o).normalize('NFC').toLowerCase(), donos = new Map(), mdDe = new Map(); let comMd = 0; // .md de mesmo nome vale no lugar da leitura do documento
  for (const o of new Set([...CG.docs.map(d => d.onde), ...l.filter(f => TIPOS_ARQ[f.name.split('.').pop().toLowerCase()]).map(caminho)])) donos.set(chaveMd(o), (donos.get(chaveMd(o)) || 0) + 1);
  for (const f of l) if (/\.md$/i.test(f.name) && donos.get(chaveMd(caminho(f))) === 1) mdDe.set(chaveMd(caminho(f)), f);
  const soltos = new Set(l.filter(f => temPrefixo(f.name)).map(f => min(semPrefixo(caminho(f))))), lidas = new Set(tudo.map(f => pastaDe(caminho(f)))), foram = new Set(); // foram: os que estão na Lixeira. Vale o conteúdo, e não o nome, porque pode haver lá um arquivo antigo com o mesmo nome
  for (const d of CG.docs) if (lidas.has(pastaDe(d.onde)) && !vivos.has(min(d.onde))) for (const f of lixo) try { if (f.size === d.f.size && await codigoArq(f) === d.h) { foram.add(d); break; } } catch (e) { console.warn(e); }
  CG.docs = CG.docs.filter(d => !foram.has(d) && !soltos.has(min(d.onde))); const vistos = new Map(CG.docs.map(d => [d.h, d.onde])); let pulou = lixo.filter(f => TIPOS_ARQ[f.name.split('.').pop().toLowerCase()]).length;
  for (const d of CG.docs) if (raizes.has(pastaDe(d.onde))) { if (!deFora(d.onde)) { if (d.outra) { trazer(d); delete d.visto; } } else if (!d.visto && !d.desp) separar(d); } antes = naLista(); // o que já estava na lista segue a mesma regra
  const tams = await tamanhosNoSite(), codigos = porCodigo(), peloNome = f => { const o = caminho(f), x = f.size && pastaDe(o) && !deFora(o) && TIPOS_ARQ[f.name.split('.').pop().toLowerCase()] && codigos.get(codigoNoNome(f.name)); return x && podeSer(f, x.p, tams) ? x.p : ''; }; // na pasta padrão, o código no começo do nome diz qual registro já guarda o arquivo
  const mds = [], nossos = new Set(l.filter(peloNome)), achados = new Map(); let faltam = nossos.size && await emFila([...nossos], 'Conferindo', async f => {
    const onde = caminho(f); try { const h = await codigoArq(f), p = peloNome(f), k = h + codigoNoNome(f.name), velho = achados.get(k); if (!registroDe(h) && !podeSer(f, p, tams, h)) return void nossos.delete(f); CG.docs = CG.docs.filter(d => d.h !== h && d.onde !== onde); if (velho) return void CG.fora.push([onde, 'repetido: igual a ' + velho, velho]); achados.set(k, onde); vistos.set(h, onde); CG.fora.push([onde, 'já lançado', undefined, registroDe(h) ? h : p, h]); } catch (e) { console.warn(e); CG.fora.push([onde, 'não consegui abrir']); }
  }); const resto = l.filter(f => !nossos.has(f));
  if (faltam) faltam += resto.length; else faltam = await emFila(resto, 'Lendo', async f => {
    const mime = TIPOS_ARQ[f.name.split('.').pop().toLowerCase()], onde = caminho(f);
    if (/^(\.|~\$|desktop\.ini|thumbs\.db|arquivos movidos\.txt$)/i.test(f.name)) return;
    if (temPrefixo(f.name)) { if (!/\.md$/i.test(f.name)) pulou++; return; }
    if (/\.md$/i.test(f.name)) return void mds.push([onde, f]);
    if (!mime || !f.size) return void CG.fora.push([onde, 'tipo de arquivo não aceito']); if (f.size > 26214400) return void CG.fora.push([onde, 'arquivo grande demais']);
    try {
      const h = await codigoArq(f), dir = pastaDe(onde), velho = vistos.get(h), outro = velho && velho !== onde, lado = outro && !deFora(onde) && CG.docs.find(d => d.h === h && d.outra); // lado: tinha ficado de lado ao vir de fora, e agora está na pasta padrão ou foi escolhido um a um
      if (lado) { trazer(lado); guardarLista(); if (!dir) return; delete lado.visto; }
      if (outro && dir && (lado || pastaDe(velho) === dir && !vivos.has(min(velho)))) { trocouNome(h, velho, onde, new File([f], f.name, { type: mime })); vistos.set(h, onde); guardarLista(); return; }
      if (velho) { if (outro && !await mesmoLugar(onde, velho)) CG.fora.push([onde, 'repetido: igual a ' + velho, velho]); return; } vistos.set(h, onde); const ja = await noSite(f, h, tams); if (ja) return void CG.fora.push([onde, 'já lançado', undefined, ja, h]); // a mesma pasta de novo continua de onde parou
      const arq = new File([f], f.name, { type: mime }), md = mdDe.get(chaveMd(onde)), pelo = md && await lerPeloMd(arq, onde, md), d = { f: arq, onde, h, ...pelo || await lerDocumento(arq, onde) }; if (pelo) comMd++; if (deFora(onde)) separar(d); CG.docs.push(d); guardarLista();
      if (!cheio) try { await guardarArquivo(d); } catch (e) { cheio = true; avisaLocal(e); }
    } catch (e) { console.warn(e); CG.fora.push([onde, 'não consegui abrir']); }
  });
  for (const [onde, f] of mds) { // o mesmo .md não é aplicado duas vezes, para não apagar correções
    const a = CG.docs.filter(d => mesmo(semExt(d.onde), semExt(onde))), d = a[0]; if (a.length !== 1) { CG.fora.push([onde, a.length ? 'há mais de um documento com este nome: use Carregar .md' : 'texto sem documento de mesmo nome na lista']); continue; }
    if (d.md !== `${f.lastModified}-${f.size}`) try { await usarMd(d, f); comMd++; if (deFora(onde) && !d.visto && !d.desp) separar(d); } catch (e) { CG.fora.push([onde, e.message]); } }
  if (!faltam) for (const [q, da] of [[1, o => !deFora(o)], [2, deFora]]) { const ps = new Set(l.map(caminho).filter(o => pastaDe(o) && da(o)).map(o => nomeReal(pastaDe(o)))); if (ps.size) anotarBusca(q, [...ps]); }
  await terminarLeitura(); const n = naLista() - antes, lado = CG.docs.filter(d => d.outra && raizes.has(pastaDe(d.onde))).length;
  const aLado = lado ? ` ${plural(lado, 'documento de fora da sua pasta ficou', 'documentos de fora da sua pasta ficaram')} de lado, por não ser ressarcimento de ${nomeConjuge()}.` : '';
  toast(faltam ? `Parei com ${faltam} por ler. Para continuar, faça a mesma busca: o que já foi lido não é lido de novo.` : antes ? `${plural(n, 'documento novo', 'documentos novos')} na lista. Total: ${naLista()}.${aLado}` : `${plural(n, 'documento para conferir', 'documentos para conferir')}.${aLado}`); if (comMd) toast(`${plural(comMd, 'documento preenchido', 'documentos preenchidos')} com o .md da pasta.${pulou ? ` ${plural(pulou, 'arquivo da Lixeira pulado', 'arquivos da Lixeira pulados')}.` : ''}${aLado}`); else if (pulou && !faltam) toast(`${plural(Math.max(0, n), 'documento novo', 'documentos novos')} na lista. ${plural(pulou, 'arquivo da Lixeira pulado', 'arquivos da Lixeira pulados')}.${aLado}`); await limparArquivos(); if (cheio) avisaLocal('sem espaço');
}
async function terminarLeitura() {
  CG.fora = [...new Map(CG.fora.map(x => [x.join('|'), x])).values()]; CG.docs.sort((a, b) => a.onde.localeCompare(b.onde)); acharCopias([...CG.docs].sort((a, b) => a.onde.length - b.onde.length)); CG.pag = 0; await fecharOcr(); await gravarLista(); andar('');
}
const antigos = () => CG.docs.filter(d => d.v !== LEITURA);
async function reler() { // lista feita antes da leitura de imagens: completa o que falta, sem mudar o que já está preenchido
  if (CG.andando) return; const faltam = await emFila(antigos(), 'Lendo de novo', async d => {
    const lado = d.outra; if (lado) d.tipo = d.antes || ''; const x = await lerDocumento(d.f, d.onde), igual = !d.tipo || d.tipo === x.tipo; d.leu = x.leu; d.img = x.img; d.v = x.v; if (!igual) { if (lado) separar(d); return guardarLista(); } d.tipo = x.tipo; d.sangue = x.sangue; d.marca = x.marca; d.cpf = x.cpf; d.cpfs = x.cpfs; if (!d.c.data) d.dataDe = x.dataDe;
    for (const k in x.c) if (!d.c[k] || k === 'titulo' && x.sangue) d.c[k] = k === 'titulo' ? tituloSangue(d.c.titulo || x.c.titulo, x.sangue) : x.c[k]; if (lado) separar(d); guardarLista();
  }); await terminarLeitura(); toast(faltam ? `Parei com ${faltam} por ler.` : 'Lista lida de novo.');
}
async function abrirPastas(entradas, nomes = new Map()) { // pastas arrastadas, com todas as subpastas; nomes: como cada uma se chama na lista
  const l = [], onde = e => { const [a, ...r] = e.fullPath.replace(/^\//, '').split('/'); return [nomes.get(raiz) || a, ...r].join('/'); }; let raiz; const abre = async e => {
    if (e.name.startsWith('.')) return;
    try {
      if (e.isFile) { const f = await new Promise((r, x) => e.file(r, x)); f.caminho = onde(e); l.push(f); return; }
      const leitor = e.createReader(); for (;;) { const g = await new Promise((r, x) => leitor.readEntries(r, x)); if (!g.length) break; for (const x of g) await abre(x); } // o navegador entrega em partes
    } catch (x) { console.warn(x); CG.fora.push([onde(e), 'não consegui abrir']); }
  };
  for (const e of entradas) { raiz = e; await abre(e); } return l;
}

// ---------- conferir ----------
const CAMPOS_CARGA = {
  Despesa: [['categoria', 'Tipo de despesa', ENT.despesas.campos[0].op], ['comprovante_tipo', 'Documento', ['Nota fiscal', 'Receita Saúde', 'Boleto ou extrato']], ['data', 'Data do documento', 'date'], ['valor', 'Valor (R$)'], ['fornecedor', 'Quem emitiu'], ['comprovante_numero', 'Número'], ['descricao', 'Descrição'], ['receita', 'Receita desta nota', 'par']],
  Receita: [['data', 'Data de emissão', 'date'], ['profissional', 'Profissional'], ['registro', 'CRM ou CRO'], ['itens', 'O que foi prescrito', 'area'], ['uso_continuo', 'Indica uso contínuo', 'check'], ['ressarcir', 'Para ressarcimento: avisar enquanto faltar a nota fiscal', 'check']],
  Exame: [['titulo', 'Nome'], ['tipo_exame', 'Tipo', ['Laboratorial', 'Imagem', 'Outro']], ['data', 'Data da coleta ou do exame', 'date'], ['laboratorio', 'Laboratório ou clínica'], ['_res', 'Resultados: nome; valor; unidade; referência', 'area']],
};
CAMPOS_CARGA.Anexo = [['grupo', 'Tipo do anexo', OPC_GRUPO], ['data', 'Data', 'date'], ['descricao', 'Descrição']];
CAMPOS_CARGA.Laudo = CAMPOS_CARGA['Requisição'] = CAMPOS_CARGA.Receita;
// a receita da nota pode estar no site ("site:id") ou ainda nesta lista ("lista:código do arquivo")
const recNoSite = v => { const [o, k] = String(v || '').split(':'), p = o === 'lista' && CG.fora.find(x => x[4] === k)?.[3] || k; return !k ? null : D.receitas.find(r => meu(r) && naoAnexo(r) && (o === 'site' ? r.id === +k : r.arquivo?.includes(p))) || null; };
function paresDaCarga(d) { // [opções, sugestão]
  const l = [...CG.docs.filter(x => ['Receita', 'Requisição', 'Laudo'].includes(x.tipo) && !x.desp).map(x => ({ k: 'lista:' + x.h, nome: 'Nesta lista: ' + x.onde.split('/').at(-1), ...x.c, data_emissao: x.c.data })), ...minhasRec().map(r => ({ ...r, k: 'site:' + r.id, nome: rotReceita(r) }))];
  const s = sugerirRec(d.c, l); return [l.sort((a, b) => (b === s?.r) - (a === s?.r)).map(x => [x.k, (x === s?.r ? 'Sugerida: ' : '') + x.nome]), s];
}
function avisoCpf(d) {
  const { r, p } = conferirCpf(d.cpfs || [], d.c.pessoa_id); if (r === 'ok') return ''; if (r === 'outra') return `O documento traz o CPF de ${p.map(x => x.nome).join(' e ')}: confira para quem é`;
  return r === 'nao' && d.cpfs ? `Não achei o CPF de ${pessoa(+d.c.pessoa_id).nome} no documento: o Salus exige` : !d.leu && !d.cpf ? 'Não achei CPF no documento: o Salus exige' : '';
}
// a mesma nota em outro arquivo (foto, captura de tela, PDF): mesmo número e mesma data; o valor não conta, porque a leitura pega ora o total, ora o pago
const numNota = s => { const n = String(s ?? '').replace(/\D/g, ''); return numDaChave(n) || n.replace(/^0+/, ''); };
function notaRepetida(numero, data, menos) {
  const n = numNota(numero), l = n.length > 2 && data ? D.despesas.filter(x => meu(x) && x.id !== menos && x.data_despesa === data && numNota(x.comprovante_numero) === n) : []; return l.find(x => x.situacao !== 'Não pedir') || l[0];
}
function repetidaNaCarga(d) { // já lançada no site ou antes dela na própria lista
  const c = d.c; if (d.tipo !== 'Despesa' || c.outraNota) return ''; const r = notaRepetida(c.comprovante_numero, c.data); if (r) return `Já lançada: mesmo número e data da ${codNota(r)} (${r.descricao})`;
  const n = numNota(c.comprovante_numero), x = n.length > 2 && c.data && CG.docs.slice(0, Math.max(0, CG.docs.indexOf(d))).find(o => o.tipo === 'Despesa' && !o.desp && !o.c.outraNota && o.c.data === c.data && numNota(o.c.comprovante_numero) === n); return x ? `Mesma nota de "${x.onde}", nesta lista` : '';
}
function conferir(d) { // [impede lançar, só avisa]
  const c = d.c, T = [], A = [], s = (v, m, l = A) => { if (!String(v ?? '').trim()) l.push(m); }; if (!d.tipo) return [['Diga o que é este documento'], A]; if (d.tipo === 'Não lançar') return [T, A];
  s(c.pessoa_id, 'Falta para quem é', d.tipo === 'Exame' ? T : A);
  if (c.data && (d.dataDe === 'texto' || d.dataDe === 'nome')) A.push(d.dataDe === 'nome' ? 'Data tirada do nome do arquivo: confira' : 'Data achada sem dizer do que é: confira'); if (d.img && c.valor && d.tipo === 'Despesa') A.push('Valor lido da imagem: confira');
  if (d.tipo === 'Anexo') { s(c.descricao, 'Falta a descrição', T); return [T, A]; }
  const rep = repetidaNaCarga(d); if (rep) T.push(rep);
  if (d.tipo === 'Despesa') { s(c.categoria, 'Escolha o tipo de despesa', T); s(c.descricao, 'Falta a descrição', T); const v = lerNum(c.valor); if (Number.isNaN(v) || v <= 0 && v !== null) T.push('Valor inválido'); s(c.comprovante_tipo, 'Falta dizer qual é o documento'); s(c.data, 'Falta a data'); s(c.valor, 'Falta o valor'); s(c.fornecedor, 'Falta quem emitiu'); if (c.comprovante_tipo !== 'Boleto ou extrato') { s(c.comprovante_numero, 'Falta o número'); const f = avisoCpf(d); if (f) A.push(f); }
    if (c.data && hoje() > `${+c.data.slice(0, 4) + 1}-01-31`) A.push('Prazo do Salus já encerrado para esta data'); if (!rep && !c.outraNota && c.comprovante_numero && D.despesas.some(x => meu(x) && x.comprovante_numero === c.comprovante_numero && Number(x.valor) === v)) A.push('Parece já lançada: há despesa com o mesmo número e valor'); }
  else if (d.tipo === 'Exame') { s(c.titulo, 'Falta o nome', T); s(c.data, 'Falta a data', T); try { if (!lerResultados(c._res).length && !semNumeros(d)) A.push('Sem resultados: não entra no histórico'); } catch (e) { T.push(e.message); } }
  else { s(c.data, 'Falta a data de emissão'); s(c.profissional, 'Falta o profissional'); s(c.registro, 'Falta o CRM ou CRO'); s(c.itens, 'Falta o que foi prescrito'); }
  return [T, A];
}
const FILTROS = [['todos', 'Todos', () => true], ['sangue', 'Exames de sangue', d => d.tipo === 'Exame' && d.sangue], ['exames', 'Outros exames', d => d.tipo === 'Exame' && !d.sangue], ['receitas', 'Receitas e laudos', d => ['Receita', 'Requisição', 'Laudo'].includes(d.tipo)], ['notas', 'Notas e recibos', d => d.tipo === 'Despesa'], ['anexos', 'Anexos vários', d => d.tipo === 'Anexo'],
  ['semdata', 'Sem data', d => !!CAMPOS_CARGA[d.tipo] && !d.c.data], ['datadup', 'Data a confirmar', d => !!CAMPOS_CARGA[d.tipo] && !!d.c.data && ['texto', 'nome'].includes(d.dataDe)], ['nao', 'Não identificados', d => !d.tipo], ['copias', 'Cópias', d => !!d.copia], ['desp', 'Desprezados', d => !!d.desp],
  ['foraSem', 'De lado: não identificados', d => d.outra === 'sem'], ['fora', 'De lado: não são ressarcimento do cônjuge', d => !!d.outra && d.outra !== 'sem']];
const naFaixa = d => !CG.de && !CG.ate || !!d.c.data && (!CG.de || d.c.data >= CG.de) && (!CG.ate || d.c.data <= CG.ate); // com faixa escolhida, documento sem data fica de fora
const deLado = k => k.startsWith('fora'), noFiltro = (k, f) => d => f(d) && (k === 'desp' || !d.desp) && (deLado(k) || !d.outra) && naFaixa(d); // desprezado e deixado de lado só aparecem no filtro deles
const grupoCarga = d => grupoAnexo({ itens: d.c.descricao, grupo: d.c.grupo });
const filtrados = (g = CG.grupo) => { const f = FILTROS.find(x => x[0] === CG.filtro) || FILTROS[0]; return CG.docs.filter(noFiltro(f[0], f[2])).filter(d => f[0] !== 'anexos' || !g || grupoCarga(d) === g); };
const nomeFiltro = () => FILTROS.find(x => x[0] === CG.filtro)[1] + (CG.filtro === 'anexos' && CG.grupo ? ': ' + GRUPOS_ANEXO.find(g => g[0] === CG.grupo)[1] : '');
function chipsGrupo() { // dentro de Anexos vários, um botão para cada tipo que existe na lista
  if (CG.filtro !== 'anexos') return ''; const l = filtrados(''), gs = GRUPOS_ANEXO.map(([k, n]) => [k, n, l.filter(d => grupoCarga(d) === k).length]).filter(([k, , q]) => q || k === CG.grupo);
  return gs.length > 1 || CG.grupo ? chips([['', `Todos os tipos (${l.length})`], ...gs.map(([k, n, q]) => [k, `${n} (${q})`])], CG.grupo, 'grupocg') : '';
}
const tamanho = l => { const m = l.reduce((s, d) => s + d.f.size, 0) / 1048576; return m < 1000 ? `${Math.max(1, Math.round(m))} MB` : `${fmtN(Math.round(m / 102.4) / 10)} GB`; };
const prontos = () => filtrados().filter(d => d.tipo && d.tipo !== 'Não lançar' && !conferir(d)[0].length);
const faltasHtml = d => { const [t, a] = conferir(d); return (t.length ? `<ul class="pend">${t.map(x => `<li><b>${esc(x)}</b> ${x === repetidaNaCarga(d) ? '(não será lançada)' : '(obrigatório para lançar)'}</li>`).join('')}</ul>${repetidaNaCarga(d) ? `<div class="linha"><button class="btn small" data-outranota="${CG.docs.indexOf(d)}">É outra nota</button></div>` : ''}` : '') + (a.length ? `<ul class="pend">${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '') + (!t.length && !a.length && d.tipo !== 'Não lançar' ? '<span class="tag ok">Dados completos</span>' : ''); };
const resumoCarga = () => { const l = filtrados(), n = prontos(), f = l.filter(d => d.tipo !== 'Não lançar' && conferir(d).flat().length).length; return `<b>${plural(l.length, 'documento', 'documentos')}</b>${CG.filtro === 'todos' || deLado(CG.filtro) ? '' : ` de ${CG.docs.filter(d => !d.outra && (CG.filtro === 'desp' || !d.desp)).length}`} · ${n.length} ${n.length === 1 ? 'pode ser lançado' : 'podem ser lançados'}${n.length ? ` (${tamanho(n)})` : ''} · ${f} com algo a completar ou conferir`; };
const POR_PAG = 25, OPC_TIPO = [['', 'O que é?'], ['Sangue', 'Exame de sangue'], ['Exame', 'Outro exame'], ['Despesa', 'Nota ou recibo'], 'Receita', 'Requisição', 'Laudo', ['Anexo', 'Anexos vários'], 'Não lançar'];
function cartao(d, i) {
  const campo = ([k, r, t]) => { const id = `cg${i}_${k}`, a = `id="${id}" data-i="${i}" data-k="${k}"`, v = d.c[k];
    if (t === 'par') { if (!podeRec(d.c)) return ''; const [ops, s] = paresDaCarga(d), no = recNoSite(v); return `<div class="f full"><label for="${id}">${r}</label><select ${a}>${optar([['', ops.length ? '— escolha, ou deixe para depois —' : '— nenhuma receita ainda —'], ...ops], no ? 'site:' + no.id : v)}</select>${s ? `<small class="dica">A primeira da lista é a sugerida: ${comoSugere(s)}.</small>` : ''}</div>`; }
    if (t === 'check') return `<div class="f check full"><input type="checkbox" ${a}${v ? ' checked' : ''}><label for="${id}">${r}</label></div>`;
    return `<div class="f${t === 'area' ? ' full' : ''}"><label for="${id}">${r}</label>${Array.isArray(t) ? `<select ${a}>${optar(k === 'grupo' ? t : [['', '— escolha —'], ...t], v)}</select>` : t === 'area' ? `<textarea ${a}>${esc(v)}</textarea>` : `<input ${a} ${t === 'date' ? 'type="date"' : k === 'valor' ? 'inputmode="decimal"' : ''} value="${esc(v)}">`}</div>`; };
  const curto = CG.docs.length > POR_PAG && !CG.abertos.has(d.h); // lista grande: uma linha com tipo e data, e o resto em "Detalhes"
  return `<div class="painel doc">${mini('carga:' + d.h, d.onde, `data-olhar="${i}"`, /\.pdf$/i.test(d.f.name))}<div class="c"><div class="linha"><b style="overflow-wrap:anywhere;flex:1 1 200px">${esc(d.onde)}</b><button class="btn small" data-olhar="${i}">Ver documento</button>${matchMedia('(pointer:coarse)').matches ? '' : `<button class="btn small" data-prompt="${i}">Copiar prompt</button>`}<button class="btn small" data-md="${i}">Carregar .md</button><button class="btn small" data-colar="${i}">Colar texto</button>${matchMedia('(pointer:coarse)').matches ? '' : `<button class="btn small" data-renomear="${i}">Padronizar nome</button>`}${d.outra ? `<button class="btn small primary" data-trazer="${i}">Trazer para a lista</button>` : `<button class="btn small" data-desp="${i}">${d.desp ? 'Voltar para a lista' : 'Desprezar'}</button>`}<select data-i="${i}" data-tipo aria-label="O que é este documento">${optar(OPC_TIPO, d.tipo === 'Exame' && d.sangue ? 'Sangue' : d.tipo)}</select>${curto && d.tipo === 'Anexo' ? `<select data-i="${i}" data-k="grupo" aria-label="Tipo do anexo">${optar(OPC_GRUPO, d.c.grupo)}</select>` : ''}${curto && CAMPOS_CARGA[d.tipo] ? `<input type="date" data-i="${i}" data-k="data" aria-label="Data" style="width:auto" value="${esc(d.c.data)}">` : ''}${curto ? `<button class="btn small" data-detalhes="${esc(d.h)}">Detalhes</button>` : ''}</div>
    ${d.outra ? `<p class="dica"><b>${esc(porQueFora(d))}</b>: está fora da sua pasta padrão e ficou de lado.</p>` : ''}${d.copia ? `<p class="dica">Parece cópia de <b>${esc(d.copia)}</b>${d.copiaSite ? ', já lançado no site' : ''}: não será lançado. Se não for, escolha o tipo.</p>` : ''}${d.leu ? `<p class="dica">${esc(d.leu)}.</p>` : ''}${!curto && CAMPOS_CARGA[d.tipo] ? `<div class="grid"><div class="f"><label for="cg${i}_p">Para quem</label><select id="cg${i}_p" data-i="${i}" data-k="pessoa_id">${optar([['', '— escolha —'], ...D.pessoas.filter(meu).map(p => [p.id, p.nome])], d.c.pessoa_id)}</select></div>${CAMPOS_CARGA[d.tipo].filter(k => k[0] !== '_res' || !semNumeros(d)).map(campo).join('')}</div>` : ''}<div data-faltas="${i}" style="margin-top:8px">${faltasHtml(d)}</div></div></div>`;
}
const quando = t => { const d = new Date(t); return `${isoLocal(d) === hoje() ? 'hoje' : 'em ' + fmtData(isoLocal(d))}, às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`; };
function painelBusca(campo) { // as duas buscas, com a pasta padrão à vista
  const nome = lugarPadrao(), b = buscas(), c = nomeConjuge(), ficha = D.pessoas.find(p => meu(p) && p.parentesco === 'Eu'), sub = Object.values(SUBPASTAS).find(s => mesmo(s, nome.split(/[\\/]/).at(-1))), dep = ficha?.salus === 'dependente', vez = !dep && c && b[1] && !(b[2]?.em > b[1].em) ? 2 : 1;
  const feita = x => x ? `<p class="dica" style="overflow-wrap:anywhere">Última: ${quando(x.em)} (${esc(x.pasta)}).</p>` : '<p class="dica">Ainda não foi feita neste navegador.</p>', fichas = '<button class="btn small" data-abrir-fichas>Abrir Fichas</button>';
  const botao = (n, r, off) => `<button class="btn${vez === n ? ' primary' : ''}" data-buscar="${n}"${off ? ' disabled' : ''}>${r}</button>${podeMover ? ` <button class="btn small" data-buscar-ler="${n}"${nome ? '' : ' disabled'}>Só para leitura</button>` : ''}`, fechada = podeMover && !dirPadrao; // fechada: o navegador ainda não tem acesso à pasta padrão
  return `<div class="painel" id="buscas">${campo}<div class="linha"><div style="flex:1 1 220px;overflow-wrap:anywhere"><small class="dica">Sua pasta padrão</small><br><b>${nome ? esc(nome) : 'Ainda não escolhida'}</b></div>${podeMover && dirPadrao ? '<button class="btn small" data-baixar-faltam>Baixar o que falta</button>' : ''}<button class="btn${nome && !fechada ? ' small' : ' primary'}" data-padrao>${nome && !fechada ? 'Trocar' : 'Escolher'}</button></div>
    ${nome && fechada ? '<div class="aviso">O navegador ainda não tem acesso a essa pasta: clique em Escolher e aponte para ela.</div>' : ''}${sub ? `<div class="aviso">“${esc(sub)}” é o nome de uma das subpastas que o site cria. A pasta padrão costuma ser a de cima: se for o caso, clique em Trocar.</div>` : ''}${nome ? '' : '<p class="dica">É a pasta do computador onde ficam os seus documentos de saúde. O que você lançar é guardado nela, já com o nome padrão.</p>'}
    <div class="duas"><div class="painel" style="margin:0"><h3>1ª busca: na sua pasta padrão</h3><p style="margin:0 0 8px">Entra <b>tudo o que é de saúde</b>: notas, receitas, exames e anexos.</p>${feita(b[1])}${botao(1, 'Buscar na minha pasta', fechada)}</div>
    <div class="painel" style="margin:0"><h3>2ª busca: fora da pasta padrão</h3>${dep ? '<p style="margin:0">Na sua ficha, você é dependente no Salus. Quem faz esta busca é o titular, no login dele.</p>' : !c ? `<p style="margin:0 0 8px">Serve para buscar o ressarcimento do cônjuge na pasta dele. Antes, cadastre a ficha com o parentesco Cônjuge.</p>${fichas}` : `<p style="margin:0 0 8px">Escolha a pasta de ${esc(c)}. Entra <b>só o ressarcimento de ${esc(c)}</b>: notas, recibos, receitas e pedidos de exame ou vacina. O resto fica de lado.</p>${feita(b[2])}${botao(2, 'Escolher outra pasta', fechada || !nome)}${ficha?.salus !== 'titular' || conjuges().some(p => p.salus !== 'dependente') ? `<p class="dica">Para o pedido valer, confira nas fichas: você como titular no Salus e ${esc(c)} como dependente. ${fichas}</p>` : ''}`}</div></div>
    <p class="dica" style="margin-bottom:0">Faça uma busca de cada vez. As duas somam na mesma lista: confira e clique em Lançar. A leitura é feita no seu aparelho, e nada é enviado antes disso.${podeMover ? ' Se o navegador recusar uma pasta (acontece com Downloads, Documentos e Área de trabalho), arraste-a para cá ou use “Só para leitura”.' : ''}</p></div>`;
}
TELAS.carga = () => {
  const toque = matchMedia('(pointer:coarse)').matches, topo = `<div class="linha"><h2>Carga inicial</h2></div>`;
  if (CG.andando) return topo + `<div class="painel">${vazio(`<span id="cargaAnda">${CG.andando}</span>`)}<p class="dica">Pode usar outras abas e programas, mas deixe esta página aberta. Documento digitalizado demora alguns segundos cada.</p><div class="linha" style="margin:0;justify-content:center"><button class="btn" data-parar>Parar</button></div></div>`;
  const fora = CG.fora.length ? `<details class="painel"><summary>Ficaram de fora (${CG.fora.length})</summary>${CG.fora.slice(0, 300).map(([o, m]) => `<div class="item"><div class="c">${esc(o)}<small>${esc(m)}</small></div></div>`).join('')}</details>` : '';
  const campo = `<input type="file" id="pasta" class="hidden" multiple ${toque ? 'accept="application/pdf,image/*"' : 'webkitdirectory'}>`;
  const escolha = !toque ? painelBusca(campo) : `<div class="painel"><p style="margin-top:0">Escolha os arquivos com receitas, notas e exames (PDF ou foto). O site identifica cada documento, preenche o que conseguir ler e mostra o que falta.</p><p class="dica">A leitura é feita no seu aparelho. Nada é enviado até você clicar em Lançar.</p>
    ${campo}<button class="btn primary" data-pasta>Escolher arquivos</button></div>`;
  const lx = paraLixeira().length, nDesp = CG.docs.filter(d => d.desp).length, desps = lx ? `<div class="painel"><div class="linha" style="margin:0"><div style="flex:1 1 260px"><b>${plural(lx, 'arquivo para a Lixeira', 'arquivos para a Lixeira')}</b> (${[nDesp && plural(nDesp, 'desprezado', 'desprezados'), lx > nDesp && plural(lx - nDesp, 'repetido', 'repetidos')].filter(Boolean).join(' e ')})<p class="dica" style="margin:4px 0 0">${matchMedia('(pointer:coarse)').matches ? 'No computador, mova' : podeMover ? 'O site move' : 'O comando move'} cada arquivo para uma subpasta "${LIXEIRA}", dentro da pasta onde ele está. Nada é apagado, e as próximas leituras pulam essa subpasta. Para voltar atrás, tire o arquivo de lá.</p></div>${matchMedia('(pointer:coarse)').matches ? '' : `<button class="btn" data-comando>${podeMover ? 'Mover agora' : 'Copiar comando para mover'}</button>`}</div></div>` : '';
  const nRen = toque ? 0 : paraRenomear().length, ren = nRen ? `<div class="painel"><div class="linha" style="margin:0"><div style="flex:1 1 260px"><b>${plural(nRen, 'arquivo fora do nome padrão', 'arquivos fora do nome padrão')}</b><p class="dica" style="margin:4px 0 0">Padrão: código, data, tipo, pessoa e descrição. O código é o mesmo do site e entra depois de lançar. Só aparecem os que têm tipo, data e pessoa. Você confere antes.</p></div><button class="btn" data-renomear-todos>Padronizar nomes</button></div></div>` : '', desf = !toque && CG.nomes.length ? `<div class="painel"><div class="linha" style="margin:0"><div style="flex:1 1 260px"><b>${plural(CG.nomes.length, 'arquivo renomeado', 'arquivos renomeados')}</b><p class="dica" style="margin:4px 0 0">Dá para voltar ao nome anterior. Você escolhe quais.</p></div><button class="btn" data-desfazer-nomes>Desfazer nomes</button></div></div>` : '';
  const padrao = toque ? '' : painelPadrao();
  if (!CG.docs.length) return topo + escolha + padrao + ren + desf + desps + fora;
  const todos = filtrados(), pags = Math.max(1, Math.ceil(todos.length / POR_PAG)); CG.pag = Math.min(CG.pag, pags - 1); const velhos = antigos().length, indice = new Map(CG.docs.map((d, i) => [d, i]));
  const paginas = pags > 1 ? `<div class="linha"><button class="btn small" data-pag="-1"${CG.pag ? '' : ' disabled'}>Anteriores</button><span>Página ${CG.pag + 1} de ${pags}</span><button class="btn small" data-pag="1"${CG.pag < pags - 1 ? '' : ' disabled'}>Próximos</button></div>` : '';
  const nLote = toque ? 0 : paraTranscrever().l.length, lote = nLote ? `<div class="painel" style="border-color:var(--accent)"><div class="linha" style="margin:0"><div style="flex:1 1 260px"><b>Transcrever em lote com IA</b><p class="dica" style="margin:4px 0 0">Um só prompt com os documentos que o site não leu por completo, no filtro e na faixa de datas escolhidos, sem cópias e sem os que já têm .md. Antes de copiar, o site confirma o endereço da pasta. Quando a IA terminar, faça a mesma busca de novo.</p></div><button class="btn primary" data-prompt-varios>Copiar prompt ${nLote === 1 ? 'de 1 documento' : `dos ${nLote} documentos`}</button></div>${[...new Set(CG.docs.map(d => pastaDe(d.onde)))].filter(p => conferidos.has(p) && enderecos()[p]).map(p => `<p class="dica" style="overflow-wrap:anywhere">Endereço usado no prompt: ${esc(enderecos()[p])} <button class="btn small" data-endereco="${esc(p)}">Trocar</button></p>`).join('')}</div>` : '';
  const todosBt = deLado(CG.filtro) ? todos.length ? `<div class="linha"><button class="btn small" data-trazer-todos>Trazer todos deste filtro para a lista (${todos.length})</button></div>` : '' : CG.filtro !== 'todos' && CG.filtro !== 'desp' && todos.length ? `<div class="linha"><button class="btn small" data-desp-todos>Desprezar todos deste filtro (${todos.length})</button></div>` : '';
  const semId = CG.docs.filter(d => d.outra === 'sem').length, lado = semId && CG.filtro !== 'foraSem' ? `<div class="aviso">${plural(semId, 'documento de fora da sua pasta não foi identificado', 'documentos de fora da sua pasta não foram identificados')}. Veja se há algum de ressarcimento. <button class="btn small" data-filtrar="foraSem">Ver</button></div>` : '';
  const vagos = todos.some(d => CAMPOS_CARGA[d.tipo] && !d.c.pessoa_id);
  return topo + (toque ? '' : escolha) + (velhos ? `<div class="aviso">${plural(velhos, 'documento foi lido', 'documentos foram lidos')} por uma versão anterior do site. Ler de novo completa o que falta, sem mudar o que já está preenchido. <button class="btn small" data-reler>Ler de novo</button></div>` : '') + chips(FILTROS.map(([k, r, f]) => [k, `${r} (${CG.docs.filter(noFiltro(k, f)).length})`]).filter(([k, r]) => k === 'todos' || k === CG.filtro || !r.endsWith(' (0)')), CG.filtro, 'filtrar') + chipsGrupo() + `<div class="linha"><label for="cgDe">De</label><input type="date" id="cgDe" data-faixa="de" style="width:auto" value="${esc(CG.de)}"><label for="cgAte">até</label><input type="date" id="cgAte" data-faixa="ate" style="width:auto" value="${esc(CG.ate)}">${CG.de || CG.ate ? '<button class="btn small" data-sem-faixa>Todas as datas</button>' : ''}</div>` + (CG.de && CG.ate && CG.de > CG.ate ? '<div class="aviso">A data inicial é depois da final.</div>' : '') + `<div class="painel"><div class="linha" style="margin:0"><span id="cargaResumo">${resumoCarga()}</span><span class="sp"></span>${toque ? campo : ''}<button class="btn" data-pasta-nova>Limpar lista</button>${toque ? '<button class="btn" data-pasta>Adicionar arquivos</button>' : ''}<button class="btn primary" data-lancar${prontos().length ? '' : ' disabled'}>Lançar ${prontos().length}</button></div>
    ${prontos().reduce((s, d) => s + d.f.size, 0) > 838860800 ? '<p class="dica"><b>Atenção:</b> o plano gratuito do Supabase guarda 1 GB de arquivos. Lance por partes, usando os filtros.</p>' : ''}
    <p class="dica">Confira cada um com o documento aberto: a leitura automática pode errar. O que ainda faltar vira pendência no site.</p><p class="dica">${listaPronta ? 'Pode fechar e continuar depois: a lista fica guardada neste navegador, neste aparelho, até você lançar, limpar ou sair.' : 'Este navegador não permite guardar a lista: lance antes de fechar a página.'}${toque ? '' : ' Também dá para arrastar mais pastas para cá.'}</p>${vagos ? `<div class="linha" style="margin:0"><label for="cgTodos">Sem pessoa identificada são de</label><select id="cgTodos">${optar([['', '— escolha —'], ...D.pessoas.filter(meu).map(p => [p.id, p.nome])], '')}</select></div>` : ''}</div>` + lado + padrao + lote + ren + desf + desps + todosBt + paginas + (todos.slice(CG.pag * POR_PAG, (CG.pag + 1) * POR_PAG).map(d => cartao(d, indice.get(d))).join('') || vazio('Nenhum documento neste filtro.')) + paginas + fora;
};

// ---------- ler de novo o documento de uma receita ou nota já guardada ----------
async function lerGuardado(p) {
  try { const b = await ok(sb.storage.from('documentos').download(p)), fim = p.split('.').pop(), x = await lerDocumento(new File([b], 'documento.' + fim, { type: b.type || TIPOS_ARQ[fim] }), 'documento'); if (/^(Não consegui|PDF com senha)/.test(x.leu)) throw new Error(x.leu); return x; } finally { await fecharOcr(); }
}
function doDocumento(ent, x, v) { // v: o que está na tela. Só completa o vazio; na receita, a pessoa segue o nome ou o CPF do documento
  const c = x.c, rec = ent === 'receitas', l = rec ? [['data_emissao', c.data], ['profissional', c.profissional], ['registro', c.registro], ['itens', c.itens]] : [['data_despesa', c.data], ['valor', c.valor], ['comprovante_numero', c.comprovante_numero], ['fornecedor', c.fornecedor]], poe = {}, dif = [];
  const nu = s => norm(s).replace(/[^a-z0-9]/g, ''), igual = (k, a, b) => k === 'valor' ? lerNum(String(a)) === lerNum(String(b)) : k === 'comprovante_numero' ? +nu(a) === +nu(b) || nu(a) === nu(b) : nu(a) === nu(b);
  for (const [k, novo] of l) { if (!novo) continue; const tem = String(v[k] ?? '').trim(); if (!tem) poe[k] = novo; else if (['data_emissao', 'data_despesa', 'valor', 'comprovante_numero'].includes(k) && !igual(k, tem, novo)) dif.push(({ data_emissao: 'data ', data_despesa: 'data ', valor: 'valor ', comprovante_numero: 'número ' })[k] + (k.startsWith('data') ? fmtData(novo) : novo)); }
  const p = c.pessoa_id; if (p && String(v.pessoa_id || '') !== String(p)) { if (rec || !v.pessoa_id) poe.pessoa_id = p; else dif.push('pessoa ' + pessoa(p)?.nome); }
  if (rec && p && !v.em_nome_ok) poe.em_nome_ok = true; if (rec && c.uso_continuo && !v.uso_continuo) poe.uso_continuo = true; return { poe, dif };
}

// ---------- conferir o CPF nas despesas já lançadas ----------
// abre cada documento guardado e lê no aparelho; só marca quando acha o CPF da própria pessoa
// começa sozinha ao abrir o Ressarcimento, ao salvar um CPF ou uma despesa; cada nota é tentada uma vez por aparelho, até um CPF mudar
let conferindoCpf = false; const lidasCpf = () => { try { return JSON.parse(localStorage.getItem('saude-cpf-lidas')) || []; } catch { return []; } }, chaveCpf = d => `${d.id}|${d.pessoa_id}|${d.comprovante_arquivo}`;
const marcarLidas = l => localStorage.setItem('saude-cpf-lidas', JSON.stringify([...new Set([...lidasCpf(), ...l.map(chaveCpf)])].slice(-500)));
function conferirSozinho() {
  if (conferindoCpf || CG.andando || !D.cpfs.length || document.querySelector('dialog')) return;
  const f = lidasCpf(), l = faltaCpf().filter(d => !f.includes(chaveCpf(d))); if (l.length) conferirCpfs(l);
}
async function conferirCpfs(l = faltaCpf()) {
  if (conferindoCpf) return;
  if (!D.cpfs.length) { ir('fichas'); return toast('Primeiro, preencha o CPF em cada ficha.'); } if (CG.andando) return toast('Espere a leitura da carga inicial terminar.');
  const saida = []; if (!l.length) return; conferindoCpf = true; const j = janela('Conferir CPF', '<div data-cpf></div>', async (b, d, fim) => {
    if (b.dataset.ver) return abrirArquivo(b.dataset.ver);
    if (b.dataset.trocar) { const [id, p] = b.dataset.trocar.split('|'); b.disabled = true; await tentar(async () => { await ok(sb.from('despesas').update({ pessoa_id: +p, cpf_ok: true }).eq('id', +id).select().single()); await atualizar(); b.closest('.item').querySelector('small').textContent = `Agora é de ${pessoa(+p).nome}, com o CPF conferido.`; b.remove(); }); if (b.isConnected) b.disabled = false; }
  });
  try {
    for (const [i, d] of l.entries()) {
      if (!j.isConnected) break; $('[data-cpf]', j).innerHTML = vazio(`Lendo ${i + 1} de ${l.length}: ${esc(d.descricao)}`) + '<p class="dica">A leitura é feita no seu aparelho. Foto e documento digitalizado demoram mais.</p>';
      try {
        const b = await ok(sb.storage.from('documentos').download(d.comprovante_arquivo)), nome = d.comprovante_arquivo.split('/').at(-1), x = await lerDocumento(new File([b], nome, { type: b.type || TIPOS_ARQ[nome.split('.').pop()] }), nome), c = conferirCpf(x.cpfs, d.pessoa_id);
        if (c.r === 'ok') await ok(sb.from('despesas').update({ cpf_ok: true }).eq('id', d.id).select().single()); saida.push([d, c]);
      } catch (e) { console.warn(e); saida.push([d, { r: 'erro' }]); }
    }
  } finally { marcarLidas(l); await fecharOcr(); await tentar(atualizar); conferindoCpf = false; }
  if (!j.isConnected) return; const n = saida.filter(x => x[1].r === 'ok').length, diz = (d, c) => { const nome = esc(pessoa(d.pessoa_id)?.nome || '');
    return c.r === 'ok' ? `CPF de ${nome} conferido.` : c.r === 'outra' ? `O documento traz o CPF de ${esc(c.p.map(p => p.nome).join(' e '))}${nome ? `, e a despesa está para ${nome}` : ''}.` : c.r === 'erro' ? 'Não consegui abrir o documento.' : !nome ? 'Falta informar para quem é.' : c.r === 'sem' ? `A ficha ${nome} está sem CPF.` : `Não achei o CPF de ${nome}. Se ele estiver no documento, marque em Completar.`; };
  $('[data-cpf]', j).innerHTML = `<p style="margin-top:0"><b>${n} de ${saida.length} com o CPF conferido.</b></p>` + saida.map(([d, c]) => `<div class="item"><div class="c"><b>${esc(d.descricao)}</b><small>${diz(d, c)}</small></div><div class="a">${c.r === 'ok' ? '' : ver(d.comprovante_arquivo, rotNota(d))}${c.r === 'outra' && c.p.length === 1 ? `<button class="btn small primary" data-trocar="${d.id}|${c.p[0].id}">Passar para ${esc(c.p[0].nome)}</button>` : ''}</div></div>`).join('');
}

// ---------- lançar ----------
const novasRec = new Map(); // receitas lançadas agora, para ligar às notas da mesma vez
const cruDoc = d => norm(semExt(d.onde.split('/').at(-1)).replace(/[_-]+/g, ' ').trim());
async function lancarDoc(d) {
  const desc = (ent, k, r) => { const v = String(d.c[k === 'itens' ? 'descricao' : k] ?? '').trim(); return norm(semSangue(v)) === cruDoc(d) ? descPadrao(ent, { ...r, [k]: v }) : v || null; };
  const c = d.c, n = v => String(v ?? '').trim() || null, receita_id = d.tipo === 'Despesa' && podeRec(c) ? recNoSite(c.receita)?.id ?? novasRec.get(String(c.receita || '').replace('lista:', '')) ?? null : null, pessoa_id = c.pessoa_id ? +c.pessoa_id : null, arq = await reduzirFoto(d.f); if (arq.size > 10485760) throw new Error('o arquivo passa de 10 MB');
  const espera = d.tipo === 'Despesa' && podeRec(c) && !receita_id && CG.docs.find(x => 'lista:' + x.h === c.receita && ['Receita', 'Requisição', 'Laudo'].includes(x.tipo) && !x.desp); if (espera) throw new Error(`a receita escolhida para esta nota ainda não foi lançada (${espera.onde}). Lance as duas juntas`);
  const p = `${eu}/${d.h}.${arq.type === 'image/jpeg' ? 'jpg' : arq.type.split('/')[1]}`, st = sb.storage.from('documentos'); // o nome vem do conteúdo: assim o site reconhece o que já foi lançado
  await st.remove([p]); await ok(st.upload(p, arq, { contentType: arq.type }));
  try {
    if (d.tipo === 'Despesa') await gravou(sb.from('despesas').insert({ pessoa_id, categoria: c.categoria, descricao: desc('despesas', 'descricao', { pessoa_id, receita_id, categoria: c.categoria }), fornecedor: n(c.fornecedor), data_despesa: n(c.data), valor: lerNum(c.valor), comprovante_tipo: n(c.comprovante_tipo), comprovante_numero: n(c.comprovante_numero), comprovante_arquivo: p, receita_id, cpf_ok: conferirCpf(d.cpfs || [], pessoa_id).r === 'ok' }).select().single(), 'despesas', 'comprovante_arquivo', p);
    else if (d.tipo === 'Exame') { const rs = lerResultados(c._res), e = await gravou(sb.from('exames').insert({ pessoa_id, titulo: desc('exames', 'titulo', { pessoa_id, laboratorio: n(c.laboratorio) }), tipo: c.tipo_exame || 'Outro', data: c.data, laboratorio: n(c.laboratorio), arquivo: p }).select().single(), 'exames', 'arquivo', p);
      if (rs.length) try { await ok(sb.from('exame_resultados').insert(rs.map(r => ({ ...r, exame_id: e.id })))); } catch (x) { x.incerto = !!(await sb.from('exames').delete().eq('id', e.id)).error; throw x; } }
    else if (d.tipo === 'Anexo') await gravou(sb.from('receitas').insert({ pessoa_id, tipo: 'Anexo', grupo: n(c.grupo), data_emissao: n(c.data), itens: desc('receitas', 'itens', { pessoa_id }), arquivo: p }).select().single(), 'receitas', 'arquivo', p);
    else { const r = await gravou(sb.from('receitas').insert({ pessoa_id, tipo: d.tipo, data_emissao: n(c.data), profissional: n(c.profissional), registro: n(c.registro), itens: n(c.itens), uso_continuo: !!c.uso_continuo, ressarcir: !!c.ressarcir, arquivo: p }).select().single(), 'receitas', 'arquivo', p); novasRec.set(d.h, r.id); }
  } catch (e) { if (!e.incerto) await st.remove([p]); throw e; }
}
async function completar(d, ja) { // já estava no site: a receita ainda serve para ligar as notas desta vez, e o exame que ficou sem os resultados, porque a conexão caiu no meio, os recebe
  const [ent, r] = registroDe(ja), rs = ent === 'exames' && d.tipo === 'Exame' && !D.resultados.some(x => x.exame_id === r.id) ? lerResultados(d.c._res) : [];
  if (ent === 'receitas') novasRec.set(d.h, r.id); if (rs.length) await ok(sb.from('exame_resultados').insert(rs.map(x => ({ ...x, exame_id: r.id }))));
}
async function lancarTudo() {
  const l = [...prontos()].sort((a, b) => (a.tipo === 'Despesa') - (b.tipo === 'Despesa')); if (CG.andando || !await confirmar(`Lançar ${plural(l.length, 'documento', 'documentos')}?`, `${CG.filtro === 'todos' ? '' : `Só o filtro "${nomeFiltro()}". `}${CG.de || CG.ate ? `Datas${CG.de ? ' de ' + fmtData(CG.de) : ''}${CG.ate ? ' até ' + fmtData(CG.ate) : ''}. ` : ''}${tamanho(l)} no total. ` + 'Os arquivos serão guardados no site, visíveis só para você. O que faltar aparece como pendência.', 'Lançar')) return;
  const mover = dirPadrao && await autorizar(dirPadrao); andar('Conferindo com o site'); try { await carregar(); } catch (e) { andar(''); return toast(explicar(e)); } // depois de entrar na lista, pode ter sido lançado em outro aparelho ou pelo formulário
  const tams = await tamanhosNoSite(), falhas = [], prontas = new Map(); let feitos = 0, tinha = 0; CG.parar = false; // prontas: documento → como achar o registro dele (registroDe)
  for (const d of l) { if (CG.parar) break; andar(`Lançando ${prontas.size + falhas.length + 1} de ${l.length}`); try { const ja = await noSite(d.f, d.h, tams), impede = !ja && conferir(d)[0][0]; if (impede) throw new Error(impede); if (ja) { await completar(d, ja); tinha++; } else { await lancarDoc(d); feitos++; } prontas.set(d, ja || d.h); } catch (e) { console.error(e); falhas.push(`${d.onde}: ${explicar(e)}`); } }
  prontas.forEach((r, d) => { if (pastaDe(d.onde)) CG.fora.push([d.onde, 'já lançado', undefined, r, d.h]); }); CG.docs = CG.docs.filter(d => !prontas.has(d)); CG.andando = ''; await gravarLista(); await limparArquivos(); await tentar(carregar); desenhar(); toast(`${plural(feitos, 'lançado', 'lançados')}.${tinha ? ` ${plural(tinha, 'já estava', 'já estavam')} no site.` : ''}${falhas.length ? ` ${plural(falhas.length, 'falhou', 'falharam')}.` : ''}`);
  if (mover && prontas.size) { const so = new Set([...prontas.keys()].map(d => d.onde)), soltos = [...prontas.keys()].filter(d => !pastaDe(d.onde)); if (paraPadrao().some(([o]) => so.has(o))) await moverParaPadrao(so); if (soltos.length) toast(await guardarNovos(soltos.map(d => [prontas.get(d), { f: d.f }]))); }
  if (falhas.length) janela('Não foram lançados', `<ul>${falhas.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p class="dica">Continuam na lista, para tentar de novo.</p>`);
}
$('#tela').addEventListener('input', e => { // guarda o que foi digitado e atualiza só o aviso, sem redesenhar a tela
  const i = e.target.dataset.i; if (aba !== 'carga' || i === undefined || 'tipo' in e.target.dataset) return; const d = CG.docs[i]; d.c[e.target.dataset.k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; if (e.target.dataset.k === 'data') d.dataDe = 'usuario'; guardarLista();
  $(`[data-faltas="${i}"]`).innerHTML = faltasHtml(d); $('#cargaResumo').innerHTML = resumoCarga(); const b = $('[data-lancar]'); b.textContent = `Lançar ${prontos().length}`; b.disabled = !prontos().length;
});
$('#tela').addEventListener('change', e => {
  const x = e.target; if (x.id === 'pasta' && x.files.length) { const l = [...x.files]; x.value = ''; return void lerEscolhidos(l, CG.busca); } // sem o valor, dá para escolher a mesma pasta de novo
  if (x.dataset.faixa) { CG[x.dataset.faixa] = x.value; CG.pag = 0; return desenhar(); }
  if (x.id === 'cgTodos' && x.value) { filtrados().forEach(d => { if (!d.c.pessoa_id) d.c.pessoa_id = +x.value; }); guardarLista(); return desenhar(); }
  if (x.dataset.k === 'grupo' && aba === 'carga' && CG.filtro === 'anexos') { const y = scrollY, id = x.id; desenhar(); scrollTo(0, y); if (id) $('#' + id)?.focus(); return; } // refaz as contas de cada tipo
  if (x.dataset.k === 'tipo_exame' && aba === 'carga') { const y = scrollY, id = x.id; desenhar(); scrollTo(0, y); $('#' + id)?.focus(); return; } // mostra ou esconde os resultados
  if ('tipo' in x.dataset && aba === 'carga') { const d = CG.docs[x.dataset.i], sg = x.value === 'Sangue'; if (d.outra) trazer(d); d.tipo = sg ? 'Exame' : x.value; d.c.ressarcir = pedeNota(d.tipo); if (d.tipo !== 'Não lançar') { d.visto = true; delete d.copiaSite; if (d.copia) delete d.copia; } d.sangue = sg; d.c.titulo = tituloSangue(d.c.titulo || '', sg); if (sg) d.c.tipo_exame = 'Laboratorial'; guardarLista(); const y = scrollY; desenhar(); scrollTo(0, y); }
});
$('#tela').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if ('pasta' in b.dataset) { CG.busca = 1; $('#pasta').click(); }
  if ('buscar' in b.dataset && podeMover) buscarEm(+b.dataset.buscar); else if ('buscar' in b.dataset || 'buscarLer' in b.dataset) { CG.busca = +(b.dataset.buscar || b.dataset.buscarLer); $('#pasta').click(); }
  if ('trazer' in b.dataset) { trazer(CG.docs[b.dataset.trazer]); guardarLista(); const y = scrollY; desenhar(); scrollTo(0, y); toast('Está na lista.'); }
  if ('trazerTodos' in b.dataset) { const l = filtrados(); l.forEach(trazer); CG.filtro = 'todos'; CG.pag = 0; guardarLista(); desenhar(); toast(`${plural(l.length, 'documento trazido', 'documentos trazidos')} para a lista.`); }
  if ('baixarFaltam' in b.dataset) baixarFaltam();
  if ('abrirFichas' in b.dataset) ir('fichas');
  if (b.dataset.outranota) { CG.docs[b.dataset.outranota].c.outraNota = true; guardarLista(); const y = scrollY; desenhar(); scrollTo(0, y); return; }
  if ('pastaNova' in b.dataset && await confirmar('Limpar a lista?', 'O que ainda não foi lançado sai da lista. Os arquivos do computador não mudam.', 'Limpar')) { CG.docs = []; CG.fora = []; CG.nomes = []; CG.filtro = 'todos'; CG.grupo = CG.de = CG.ate = ''; CG.abertos.clear(); desenhar(); await gravarLista(); await limparArquivos(); }
  if ('parar' in b.dataset) { CG.parar = true; b.disabled = true; b.textContent = 'Parando…'; }
  if ('reler' in b.dataset) reler();
  if ('detalhes' in b.dataset) { CG.abertos.add(b.dataset.detalhes); const y = scrollY; desenhar(); scrollTo(0, y); }
  if ('semFaixa' in b.dataset) { CG.de = CG.ate = ''; CG.pag = 0; desenhar(); }
  if ('filtrar' in b.dataset) { CG.filtro = b.dataset.filtrar; CG.grupo = ''; CG.pag = 0; desenhar(); }
  if ('grupocg' in b.dataset) { CG.grupo = b.dataset.grupocg; CG.pag = 0; desenhar(); }
  if ('pag' in b.dataset) { CG.pag += +b.dataset.pag; desenhar(); scrollTo(0, 0); }
  if ('prompt' in b.dataset) copiarPrompt(CG.docs[b.dataset.prompt]);
  if ('promptVarios' in b.dataset) copiarVarios();
  if ('desp' in b.dataset) { const d = CG.docs[b.dataset.desp], sim = !d.desp, y = scrollY; desprezar(d, sim); guardarLista(); desenhar(); scrollTo(0, y); toast(sim ? 'Desprezado. Está no filtro Desprezados.' : 'De volta à lista.'); }
  if ('despTodos' in b.dataset) { const l = filtrados(); if (await confirmar(`Desprezar ${plural(l.length, 'documento', 'documentos')}?`, `Todos os do filtro "${nomeFiltro()}"${CG.de || CG.ate ? ' na faixa de datas escolhida' : ''}, em todas as páginas. Os arquivos não são apagados, e dá para voltar atrás no filtro Desprezados.`, 'Desprezar')) { l.forEach(d => desprezar(d, true)); CG.filtro = 'todos'; CG.pag = 0; guardarLista(); desenhar(); } }
  if ('comando' in b.dataset) podeMover ? moverParaLixeira() : copiarComando();
  if ('moverPadrao' in b.dataset) podeMover ? moverParaPadrao() : copiarPadrao();
  if ('padrao' in b.dataset && await (podeMover ? escolherPadrao() : pedirPadrao())) desenhar();
  if ('renomear' in b.dataset) { const d = CG.docs[b.dataset.renomear], novo = nomeDoDoc(d); if (!novo) toast('Para padronizar o nome, preencha o tipo, a data e para quem é.'); else if (jaTemNome(d.onde, novo)) toast('O arquivo já está com esse nome.'); else abrirRenomear([{ onde: d.onde, novo, h: d.h, duvida: ['texto', 'nome'].includes(d.dataDe) }]); }
  if ('desfazerNomes' in b.dataset) abrirDesfazer();
  if ('renomearTodos' in b.dataset) abrirRenomear(paraRenomear());
  if ('md' in b.dataset) carregarMd(CG.docs[b.dataset.md]);
  if ('endereco' in b.dataset && await pedirEndereco(b.dataset.endereco)) desenhar();
  if ('colar' in b.dataset) abrirColar(CG.docs[b.dataset.colar]);
  if ('achar' in b.dataset) { // vem da pesquisa: abre a lista já no documento
    const d = CG.docs[b.dataset.achar]; CG.filtro = d.desp ? 'desp' : d.outra === 'sem' ? 'foraSem' : d.outra ? 'fora' : 'todos'; CG.grupo = CG.de = CG.ate = ''; CG.abertos.add(d.h); CG.pag = Math.max(0, Math.floor(filtrados().indexOf(d) / POR_PAG)); ir('carga');
    $(`[data-faltas="${CG.docs.indexOf(d)}"]`)?.closest('.painel').scrollIntoView({ block: 'center' }); }
  if ('olhar' in b.dataset) { const u = URL.createObjectURL(CG.docs[b.dataset.olhar].f); window.open(u, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(u), 60000); }
  if ('lancar' in b.dataset) lancarTudo();
});

['dragover', 'drop'].forEach(t => document.addEventListener(t, async e => { // arrastar pastas ou arquivos para a tela da carga
  if (aba !== 'carga' || !e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); if (t !== 'drop' || CG.andando || $('dialog[open]')) return;
  const itens = [...e.dataTransfer.items].map(i => [i.webkitGetAsEntry?.(), podeMover ? i.getAsFileSystemHandle?.() : null]).filter(x => x[0]); if (!itens.length) return; const nomes = new Map(); let sei = !!dirPadrao; // precisa ser lido já, antes de qualquer espera
  for (const [x, p] of itens) { if (!x.isDirectory) continue; let h; try { h = await p; if (h?.kind === 'directory') nomes.set(x, await novaOrigem(h)); } catch (z) { console.warn(z); } if (!nomes.has(x)) sei = false; }
  let dono = ''; if (!sei && itens.some(x => x[0].isDirectory) && !(dono = await perguntarDono())) return; for (const [x] of itens) if (x.isDirectory && !nomes.has(x)) nomes.set(x, await rotular(x.name, dono === 'minha'));
  andar('Abrindo as pastas'); const l = await abrirPastas(itens.map(x => x[0]), nomes); CG.andando = ''; await lerPasta(l, sei ? dentroPadrao : () => dono !== 'fora');
}));
