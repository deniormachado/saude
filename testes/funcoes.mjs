// Testa as funções de leitura e cálculo do site fora do navegador.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const nada = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : nada, set: () => true, apply: () => nada, construct: () => nada });
const g = { console, Blob, TextEncoder, supabase: { createClient: () => ({ auth: { onAuthStateChange() {} } }) }, document: { querySelector: () => nada, querySelectorAll: () => [], addEventListener() {} }, location: { hash: '', search: '' }, setTimeout, matchMedia: () => ({ matches: false }) };
vm.createContext(g);
const F = vm.runInContext(['app.js', 'carga.js', 'salus.js', 'copia.js'].map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace("'use strict';", '')).join('\n')
  + '\n;eu = "a"; ({ D, V, CG, lerNum, fmtN, linhaRes, refTexto, lerResultados, acharResultados, acharPessoa, acharValor, acharData, acharDataDe, dataDoNome, ehSangue, tituloSangue, acharCopias, lerColado, usarColado, arrumarEndereco, enderecoDe, promptArquivo, promptVarios, paraTranscrever, temPrefixo, semPrefixo, comandoRenomear, desprezar, anexosDe, limparLab, semNumeros, identificar, extrair, montarPrompt, cruzarSalus, explicar, idade, meusAtalhos, itemDose, isoLocal, conferir, csv, crc32, montarZip, nomesDocs, planilhas, avisoCopia })', g);
let ok = 0, ruim = 0;
const t = (n, a, b) => { const x = JSON.stringify(a), y = JSON.stringify(b); x === y ? ok++ : (ruim++, console.log('FALHOU:', n, '\n  veio    ', x, '\n  esperado', y)); };
const falha = (n, f, re) => { try { f(); t(n, 'não deu erro', ''); } catch (e) { t(n, re.test(e.message), true); } };

// --- números
for (const [s, v] of [['1.234,56', 1234.56], ['1234,5', 1234.5], ['1234.56', 1234.56], ['1.234', 1234], ['0.123', .123], ['R$ 10,00', 10], ['-0,5', -.5], ['', null]]) t('lerNum ' + s, F.lerNum(s), v);
for (const s of ['1,234.56', 'abc', '1,2,3', '12a']) t('lerNum recusa ' + s, Number.isNaN(F.lerNum(s)), true);
t('número muito pequeno não vira zero', F.fmtN(.00012), '0,00012');

// --- resultados de exame
const volta = l => F.lerResultados(l).map(F.linhaRes).join('\n');
for (const l of ['X; 0,00012; g; 0,0005-1,23456', 'Glicose; 92; mg/dL; 70-99', 'Leucócitos; 6500; /mm³; 4000-10000', 'BE; -1; mmol/L; -2 a 2', 'BE; -3; mmol/L; -5 a -1', 'Anti-HBs; Reagente', 'TSH; < 0,01; µUI/mL; 0,4-4', 'HDL; 45; mg/dL; acima de 40']) t('reabrir e salvar não muda: ' + l, volta(l), l);
t('≥ e ≤', F.lerResultados('A; 1; u; ≥ 40\nB; 1; u; ≤ 5').map(r => [r.ref_min, r.ref_max]), [[40, null], [null, 5]]);
falha('referência trocada', () => F.lerResultados('A; 1; u; 9-2'), /maior que a máxima/);
const le = l => F.acharResultados(l);
for (const [l, r] of [['TSH < 0,01 µUI/mL 0,4 a 4,0', 'TSH; < 0,01; µUI/mL; 0,4-4'], ['TSH 2,35 µUI/mL 0,4 a 4,0', 'TSH; 2,35; µUI/mL; 0,4-4'], ['VITAMINA B12 350 pg/mL 200 a 900', 'VITAMINA B12; 350; pg/mL; 200-900'],
  ['T4 LIVRE 1,2 ng/dL 0,7 a 1,8', 'T4 LIVRE; 1,2; ng/dL; 0,7-1,8'], ['CA 125 12,5 U/mL até 35', 'CA 125; 12,5; U/mL; até 35'], ['CA 19-9 8,0 U/mL até 37', 'CA 19-9; 8; U/mL; até 37'], ['25-HIDROXIVITAMINA D 32 ng/mL', '25-HIDROXIVITAMINA D; 32; ng/mL'],
  ['HEMOGLOBINA GLICADA 5,6 %', 'HEMOGLOBINA GLICADA; 5,6; %'], ['Hemoglobina: 14,2 g/dL 13,0 a 17,0', 'Hemoglobina; 14,2; g/dL; 13-17'], ['Leucócitos 6.500 /mm³ 4.000 a 10.000', 'Leucócitos; 6500; /mm³; 4000-10000'], ['Glicose; jejum 92 mg/dL', 'Glicose, jejum; 92; mg/dL'],
  ['LDL Colesterol..... 128 mg/dL', 'LDL Colesterol; 128; mg/dL'], ['Ferritina 80 μg/L 30 a 400', 'Ferritina; 80; μg/L; 30-400'],
  ['Homens: 13,0 a 17,0 g/dL', ''], ['Homens 17,0 g/dL', ''], ['Mulheres 15,0 g/dL', ''], ['Adultos 99 mg/dL', ''], ['Crianças: 100 mg/dL', ''], ['Diabetes: 126 mg/dL', ''], ['Valor de referência: 70 a 99 mg/dL', ''], ['Resultado anterior: 95 mg/dL', ''], ['Hemoglobina 14,2 13,0 a 17,0 g/dL', ''], ['Neutrófilos 60 3.900 /mm³', '']]) t('ler: ' + l, le(l), r);

// --- pessoas, datas e valores nos documentos
F.D.pessoas = [{ id: 1, dono: 'a', nome: 'Ana (mãe' }, { id: 2, dono: 'a', nome: 'Rosa dos Santos', nascimento: '1980-12-28' }, { id: 3, dono: 'b', nome: 'Beto' }];
t('nome com parêntese não quebra', F.acharPessoa('paciente ana mae'), 1); t('apelido entre parênteses não é exigido', F.acharPessoa('paciente: ana'), 1); t('nome completo', F.acharPessoa('paciente: rosa maria dos santos'), 2); t('pessoa do par não entra', F.acharPessoa('beto'), '');
t('valor total, não o imposto', F.acharValor('valor aproximado dos tributos 12,00 valor total r$ 1.050,40'), '1.050,40');
t('ignora nascimento', F.acharData('nascimento: 01/02/2001 emissao: 05/11/2026', /emiss/), '2026-11-05'); for (const [n, x, r] of [['coleta antes de emissão', 'emissao: 12/01/2024 coleta: 10/01/2024', '2024-01-10,rotulo'], ['nascimento em tabela', 'paciente nascimento data coleta fulano 01/02/1970 10/01/2024', '2024-01-10,texto'], ['ano curto com rótulo', 'coletado em 05/03/19', '2019-03-05,rotulo'], ['ano curto sem rótulo', 'fone 05/03/19', ','], ['ano antigo com rótulo', 'data da coleta: 07/08/1998', '1998-08-07,rotulo'], ['resultado anterior', 'anterior: 02/02/2020 emissao 03/03/2021', '2021-03-03,rotulo']]) t('data: ' + n, F.acharDataDe(x, [/colet/, /emiss/]).join(), r);
t('data do nome', [F.dataDoNome('exame 2019-05-12'), F.dataDoNome('Scan_12052019'), F.dataDoNome('laudo 99999999'), F.dataDoNome('123456789012')].join(), '2019-05-12,2019-05-12,,');
for (const [x, r] of [['material: soro tsh', true], ['hemograma completo', true], ['material: urina leucocitos hemacias glicose', false], ['pesquisa de sangue oculto material: fezes', false], ['creatinina 0,9 mg/dl', true], ['ultrassom do abdome', false]]) t('sangue: ' + x, F.ehSangue(x), r);
{ const e = F.extrair('Laboratório X\nData da coleta: 04/02/2022\nGlicose 90 mg/dL 70 a 99\nColesterol total 180 mg/dL', 'SCAN01.pdf'); t('exame de sangue lido', [e.tipo, e.sangue, e.c.data, e.dataDe, e.c.titulo].join('|'), 'Exame|true|2022-02-04|rotulo|Exame de sangue (SCAN01)'); }
for (const [n, x, r] of [['densitometria', 'Densitometria óssea\n13/03/2024\nVértebra T4 vitamina D 12 %', 'Exame|false'], ['dieta', 'Plano alimentar\nreduz colesterol e glicemia\nvalor de referência 90 mg/dL', '|false'], ['análise por IA', 'Com base nos exames laboratoriais: glicemia 90 mg/dL\ncolesterol 180 mg/dL\nvalor de referência', '|false'], ['hormônios', 'LH 5,0 UI/L\nMétodo: x\nValores de referência\nTestosterona', 'Exame|true'], ['norma', 'Ato 046/2021-P nota fiscal de exames', '|false'], ['creatinina com menção a urina', 'Creatinina 1,5 mg/dL\nUreia 40 mg/dL\nvalores de referência\nobs.: urina', 'Exame|true']]) { const e = F.extrair(x, 'a.pdf'); t('lido: ' + n, e.tipo + '|' + e.sangue, r); }
{ const f = (onde, data, marca) => ({ onde, tipo: 'Exame', marca, c: { data } }), l = [f('a', '2024-01-01', '1,0 2,0'), f('a (1)', '2024-01-01', '1,0 2,0'), f('b', '2024-02-01', '1,0 2,0'), f('c', '2024-01-01', '')]; t('cópias achadas', [F.acharCopias(l), l.map(d => d.tipo).join()], [1, 'Exame,Não lançar,Exame,Exame']); }
{ const x = F.lerColado('# Laudo\n**Tipo do documento:** Exame de sangue\nPaciente: Fulana\nData da coleta: 2022-02-04\nLaboratório: Alfa\n\nGlicose; 92; mg/dL; 70-99\n- TSH; < 0,01; µUI/mL; 0,4 a 4,0\nUreia; [ilegível]; mg/dL; 10-50\nHDL; 45 mg/dL; ; ver laudo\nGlicose; 93; mg/dL', 'a.pdf', 'a.pdf');
  t('colado: linhas', [x.tipo, x.sangue, x.c.data, x.semRef, x.pulados, x.c._res], ['Exame', true, '2022-02-04', 1, 2, 'Glicose; 92; mg/dL; 70-99\nTSH; < 0,01; µUI/mL; 0,4 a 4,0\nHDL; 45; mg/dL']); t('colado: valores aceitos', F.lerResultados(x.c._res).length, 3); }
{ const x = F.lerColado('Tipo: Exame laboratorial\nData da coleta: 04/02/2022\n| Exame | Resultado | Unidade | Referência |\n|---|:---:|---|---|\n| Creatinina | 1,10 | mg/dL | até 1,3 |\n| Cor | Amarela | - | - |', 'a.pdf', 'a.pdf'); t('colado: tabela', x.c._res, 'Creatinina; 1,10; mg/dL; até 1,3\nCor; Amarela'); }
{ const x = F.lerColado('Tipo do documento: Receita\nData de emissão: 05/11/2026\nDra. Ana Souza CRM-RS 12345\nLosartana 50 mg; 1 comprimido; manhã', 'a.jpg', 'a.jpg'); t('colado: receita', [x.tipo, x.c.data, x.c._res, x.c.registro], ['Receita', '2026-11-05', '', 'CRM-RS 12345']); }
{ const d = { f: { name: 'a.jpg' }, onde: 'a.jpg', tipo: '', c: { pessoa_id: 7, titulo: 'a' } }; F.usarColado(d, 'Tipo: exame de sangue\nColeta: 04/02/2022\nGlicose; 92; mg/dL; 70-99'); t('colado: mantém a pessoa', [d.tipo, d.sangue, d.c.pessoa_id, d.c.titulo, d.c._res], ['Exame', true, 7, 'Exame de sangue (a)', 'Glicose; 92; mg/dL; 70-99']); }
{ const a = F.arrumarEndereco, B = '\\'; t('endereço', [a('"G:/Meu Drive/saúde/"', 'saúde'), a('G:' + B + 'Meu Drive', 'saúde'), a('g:' + B, 'saúde'), a('saúde', 'saúde'), a('/home/x', 'saúde')], ['G:/Meu Drive/saúde'.replaceAll('/', B), 'G:/Meu Drive/saúde'.replaceAll('/', B), 'g:' + B + 'saúde', '', '/home/x/saúde']);
  const c = F.enderecoDe('saúde/Sub 1/ex.v2.pdf', 'G:' + B + 'saúde'); t('prompt com endereço', [c, F.promptArquivo(c).includes(B + 'Sub 1' + B + 'ex.v2.md')], ['G:/saúde/Sub 1/ex.v2.pdf'.replaceAll('/', B), true]); }
{ const guarda = F.CG.docs, d = (onde, m = {}) => ({ onde, tipo: 'Exame', c: {}, ...m }); F.CG.docs = [d('s/a.pdf'), d('s/a.jpg'), d('s/b.pdf', { md: '1' }), d('s/c.pdf', { copia: 's/a.pdf', tipo: 'Não lançar' }), d('s/x/a.pdf'), d('s/n.pdf', { tipo: '' })]; const r = F.paraTranscrever(); t('prompt único: escolha', [r.l.map(x => x.onde), r.nomes], [['s/a.pdf', 's/x/a.pdf', 's/n.pdf'], 1]); F.CG.docs = guarda;
  const p = F.promptVarios(['G:/s/a.pdf', 'G:/s/x.v1.pdf']); t('prompt único: texto', [p.includes('G:/s/a.pdf vira G:/s/a.md'), p.endsWith('1. G:/s/a.pdf\n2. G:/s/x.v1.pdf')], [true, true]); }
t('prefixo', [F.temPrefixo('DESPREZADO - a.pdf'), F.temPrefixo('desprezados do ano.pdf'), F.semPrefixo('s/x/DESPREZADO - a.pdf'), F.semPrefixo('s/a.pdf')], [true, false, 's/x/a.pdf', 's/a.pdf']); { const d = { tipo: 'Exame' }; F.desprezar(d, true); const x = d.tipo; F.desprezar(d, false); t('desprezar e voltar', [x, d], ['Não lançar', { tipo: 'Exame' }]); } t('comando com aspas', F.comandoRenomear(["G:/a'b\u2019c.pdf"], []).includes("'G:/a''b\u2019\u2019c.pdf'"), true);
{ const d = { pessoa_id: 1, visibilidade: 'eu', data_despesa: '2026-01-02', descricao: 'Manual', comprovante_arquivo: 'a', observacoes: 'x', fornecedor: 'F', comprovante_numero: '7' }, a = F.anexosDe(d); t('despesa vira anexo', [a.length, a[0].tipo, a[0].itens, a[0].arquivo, a[0].observacoes], [1, 'Anexo', 'Manual', 'a', 'x\nEstava em Despesas: F · nº 7']); t('os dois arquivos são mantidos', [F.anexosDe({ ...d, pagamento_arquivo: 'b' }).map(x => x.arquivo), F.anexosDe({ ...d, comprovante_arquivo: null, pagamento_arquivo: 'b' }).map(x => x.arquivo)], [['a', 'b'], ['b']]); }
t('laboratório sem dado', ['Laboratório: não consta na imagem', 'Laboratório (ou quem emitiu): [ilegível]', 'Laboratório: Alfa', 'Clínica São José', ''].map(F.limparLab), ['', '', 'Alfa', 'Clínica São José', '']);
{ const x = F.lerColado('Tipo do documento: Tomografia do cotovelo\nPaciente: não consta\nData da coleta: 04/02/2022\n**Laboratório:** não consta na imagem\nIndicação clínica: dor', 'Cotovelo.jpg', 'Cotovelo.jpg'), d = c => ({ tipo: 'Exame', c: { titulo: 'Cotovelo', data: '2022-02-04', pessoa_id: 1, tipo_exame: 'Imagem', ...c } }); t('md de imagem', [x.tipo, x.c.tipo_exame, x.c.laboratorio, x.c.data], ['Exame', 'Imagem', '', '2022-02-04']); t('imagem não cobra resultados', [F.conferir(d({}))[1].length, F.conferir(d({ tipo_exame: 'Laboratorial' }))[1].length, F.semNumeros(d({ _res: 'A; 1' }))], [0, 1, false]); }
t('anexo: só exige descrição', [F.conferir({ tipo: 'Anexo', c: { descricao: 'Contrato', pessoa_id: 1 } }), F.conferir({ tipo: 'Anexo', c: { pessoa_id: 1 } })[0].length], [[[], []], 1]);
t('pedido não é exame de sangue', F.extrair('Solicito hemograma e colesterol\n04/02/2022', 'a.pdf').sangue, false); t('nota de laboratório não é exame de sangue', F.extrair('Nota fiscal eletrônica\nHemograma 50,00', 'a.pdf').sangue, false);
t('data impossível', F.acharData('emissao 31/02/2026', /emiss/), '');
for (const [x, r] of [['receituario uso oral', 'Receita'], ['danfe nota fiscal de consumidor', 'Despesa'], ['resultado glicose valor de referencia', 'Exame'], ['solicito hemograma', 'Requisição'], ['bom dia', undefined]]) t('identificar ' + x, F.identificar(x)?.[0], r);

// --- prompt sem identificação
const h = new Date(), aniv = new Date(h.getFullYear() - 40, h.getMonth(), h.getDate()), amanha = new Date(h.getFullYear() - 40, h.getMonth(), h.getDate() + 1);
t('idade no dia do aniversário', F.idade(F.isoLocal(aniv)), 40); t('idade na véspera', F.idade(F.isoLocal(amanha)), 39);
F.D.pessoas[1].nascimento = F.isoLocal(aniv); F.V.pessoaEx = 2; F.D.exames = [{ id: 9, pessoa_id: 2, dono: 'a', data: '2026-01-02', titulo: 'Laudo dos rins', laudo: 'Rosa: aumento dos rins. CPF 123.456.789-09, rosa@x.com, (51) 99999-8888.' }];
const pr = F.montarPrompt({ meses: 0, ficha: true, medidas: true, pergunta: '' });
t('tira nome, CPF, e-mail e telefone', /rosa|santos|123\.456|@|99999/i.test(pr), false); t('não estraga o texto', pr.includes('Laudo dos rins: paciente: aumento dos rins.'), true); t('idade certa no prompt', pr.includes('40 anos'), true);

// --- conferência com o Salus
const d = o => [{ id: 1, dono: 'a', descricao: 'Remédio', valor: 100, data_despesa: '2026-11-05', situacao: 'Enviada', comprovante_numero: '123', pessoa_id: 2, ...o }], cruza = (o, l) => { F.D.despesas = d(o); return F.cruzarSalus(l); };
t('pago com valor menor', cruza({}, '123 05/11/2026 R$ 100,00 Pago R$ 80,00').mudar.map(x => [x.novo, x.usar]), [[{ situacao: 'Paga', valor_pago: 80 }, true]]);
t('não confunde limite com valor pago', cruza({}, '123 05/11/2026 R$ 100,00 Pago R$ 1.372,74').mudar.map(x => x.novo), [{ situacao: 'Paga', valor_pago: 100 }]);
t('não volta de paga para enviada sem conferir', cruza({ situacao: 'Paga', valor_pago: 100 }, '123 05/11/2026 R$ 100,00 Enviado').mudar.map(x => [x.novo.situacao, x.usar]), [['Enviada', false]]);
t('devolvida depois de enviada vem marcada', cruza({}, '123 05/11/2026 R$ 100,00 Em Correção').mudar.map(x => [x.novo.situacao, x.usar]), [['Devolvida', true]]);

// --- telas e mensagens
t('horário do par não vira código', /<img/.test(F.itemDose({ m: { id: 1, dono: 'b', nome: 'x' }, h: '<img src=x>' })), false);
F.D.perfis = [{ id: 'a', nome: 'Ana', atalhos: ['agenda', 'constructor', 'toString', 'naoexiste'] }]; t('atalho desconhecido é ignorado', F.meusAtalhos(), ['agenda']);
for (const m of ['new row for relation "x" violates check constraint "y"', 'invalid input syntax for type date: "x"', 'JSON object requested, multiple (or no) rows returned', 'JWT expired', 'email rate limit exceeded', 'For security purposes, you can only request this after 45 seconds.', 'TypeError: Failed to fetch', 'Load failed', 'update or delete on table "x" violates foreign key constraint "y"', 'insert or update on table "x" violates foreign key constraint "y"', 'mime type text/html is not supported', 'Email address "x" is invalid'])
  t('mensagem em português: ' + m, F.explicar(new Error(m)) !== m, true);
t('mensagem do banco em português passa', F.explicar(new Error('Informe o e-mail da outra pessoa.')), 'Informe o e-mail da outra pessoa.');

// --- cópia de segurança
for (const k in F.D) F.D[k] = [];
t('conferência do zip', F.crc32(new TextEncoder().encode('123456789')).toString(16), 'cbf43926');
{ const b = new Blob(['olá']), z = Buffer.from(await F.montarZip([{ nome: 'Remédio.txt', corpo: b, crc: 7 }, { nome: 'b', corpo: b, crc: 8 }], new Date(2026, 11, 28, 10, 20, 30)).arrayBuffer()), f = z.subarray(-22);
  t('zip: fim aponta para o índice', [f.readUInt32LE(0), f.readUInt16LE(10), z.readUInt32LE(f.readUInt32LE(16)), f.readUInt32LE(12) + f.readUInt32LE(16) + 22], [0x06054b50, 2, 0x02014b50, z.length]);
  t('zip: começo e data', [z.readUInt32LE(0), z.readUInt16LE(6), z.readUInt16LE(12) >> 9, z.readUInt16LE(12) >> 5 & 15, z.readUInt16LE(12) & 31, z.readUInt16LE(10) >> 11], [0x04034b50, 0x800, 46, 12, 28, 10]); }
t('planilha: texto não vira fórmula e número negativo fica', F.csv([['=1+1', '-3,5', '-x', 'a"b', null]]), '\ufeff"\'=1+1";"-3,5";"\'-x";"a""b";""');
const dia = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString(); }, aviso = (criado, copia, meus = true) => { F.D.perfis = [{ id: 'a', nome: 'Ana', criado_em: dia(criado), copia_em: copia == null ? null : dia(copia) }, { id: 'b', nome: 'Beto', criado_em: dia(99), copia_em: dia(99) }]; F.D.agenda = [{ dono: meus ? 'a' : 'b' }]; return F.avisoCopia().replace(/<[^>]+>/g, '').replace(' Baixar cópia', ''); };
t('sem aviso antes de 7 dias', [aviso(6), aviso(90, 6), aviso(90, 0)], ['', '', '']);
t('aviso no sétimo dia', [aviso(7), aviso(90, 7), aviso(90, 30)], ['Você ainda não baixou uma cópia de segurança dos seus dados.', 'Sua última cópia de segurança foi há 7 dias.', 'Sua última cópia de segurança foi há 30 dias.']);
t('sem dados próprios, sem aviso', aviso(90, null, false), '');
F.D.agenda = []; F.D.pessoas = [{ id: 1, dono: 'a', nome: 'Ana', visibilidade: 'casal', salus: 'titular' }, { id: 2, dono: 'b', nome: 'Beto' }]; F.D.exames = [1, 2].map(id => ({ id, dono: 'a', pessoa_id: 1, titulo: 'Raio X: "tórax"/perfil', data: '2026-02-01', arquivo: `a/${id}.pdf` }));
F.D.despesas = [{ id: 1, dono: 'a', pessoa_id: 1, categoria: 'Coparticipação', descricao: 'Plano', valor: 1234.5, comprovante_arquivo: 'a/n.jpg', pagamento_arquivo: 'a/p.pdf', cpf_ok: true, pendencias: ['x', 'y'] }, { id: 2, dono: 'b', descricao: 'do par', comprovante_arquivo: 'b/n.jpg', pendencias: [] }]; F.D.receitas = []; F.D.medicamentos = [{ id: 1, dono: 'a', nome: 'R', horarios: ['08:00', '20:00'], dias_semana: [1, 3], qtd_por_dose: 1 }]; F.D.medicoes = []; F.D.limites = [{ id: 1, dono: 'a', desde: '2026-10-01', limite_mensal: 1372.74 }];
F.D.resultados = [{ id: 1, dono: 'a', exame_id: 1, nome: 'BE', valor: -3.12345, unidade: 'mmol/L', ref_min: -2, ref_max: 2 }];
t('nomes dos documentos', [...F.nomesDocs()], [['a/n.jpg', 'documentos/sem data - Despesa - Ana - Plano.jpg'], ['a/p.pdf', 'documentos/sem data - Pagamento - Ana - Plano.pdf'], ['a/1.pdf', 'documentos/2026-02-01 - Exame - Ana - Raio X tórax perfil.pdf'], ['a/2.pdf', 'documentos/2026-02-01 - Exame - Ana - Raio X tórax perfil (2).pdf']]);
{ const p = Object.fromEntries(F.planilhas(F.nomesDocs(), [{ data: '2026-12-01', horario: '08:00', medicamento_id: 1, situacao: 'Tomei', quantidade: 1 }]).map(([n, [c, ...l]]) => [n, l.map(r => Object.fromEntries(r.map((v, i) => [c[i], v])))]));
  t('planilhas com dados', Object.keys(p), ['Fichas', 'Remédios', 'Despesas', 'Exames', 'Limites do Salus', 'Resultados de exames', 'Doses']);
  t('só o que é meu', [p.Fichas.length, p.Despesas.length], [1, 1]);
  t('ficha', [p.Fichas[0]['No Salus, esta pessoa é'], p.Fichas[0]['Quem pode ver']], ['Titular', 'Casal']);
  t('despesa', ['Valor pago (R$)', 'Tem o CPF do beneficiário', 'Foto ou PDF do documento', 'Pendências'].map(k => p.Despesas[0][k]), ['1234,5', 'Sim', 'documentos/sem data - Despesa - Ana - Plano.jpg', 'x | y']);
  t('remédio, limite, resultado e dose', [p['Remédios'][0]['Horários'], p['Remédios'][0]['Dias (nenhum marcado = todos)'], p['Limites do Salus'][0]['Vale a partir do mês'], p['Resultados de exames'][0].Valor, p.Doses[0]['Remédio']], ['08:00, 20:00', 'Seg, Qua', '10/2026', '-3,12345', 'R']); }
console.log(`${ok} passaram, ${ruim} falharam`); process.exit(ruim ? 1 : 0);
