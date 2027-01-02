'use strict';
// A chave publicável pode ficar aqui: quem protege os dados são as regras do banco (RLS).
const erroLink = /error_code=/.test(location.hash + location.search); // link de entrada vencido ou já usado (lido antes de a biblioteca limpar o endereço)
const sb = supabase.createClient('https://tebbbndncskkgufuktfi.supabase.co', 'sb_publishable_-Gi4PzoEC2USKmdYsYuD9w_NfncCIZo');

// ---------- utilidades ----------
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hoje = () => isoLocal(new Date());
const fmtData = d => d ? d.slice(0, 10).split('-').reverse().join('/') : '';
const fmtHora = t => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fmtDH = t => `${fmtData(isoLocal(new Date(t)))} às ${fmtHora(t)}`;
const fmtR$ = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtN = v => Number(v).toLocaleString('pt-BR', v && Math.abs(v) < .01 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 3 });
const exato = v => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 10, useGrouping: false }); // para reeditar sem arredondar
const idade = d => { const [y, m, x] = d.split('-').map(Number), h = new Date(); return h.getFullYear() - y - (h.getMonth() + 1 < m || (h.getMonth() + 1 === m && h.getDate() < x) ? 1 : 0); };
const lerNum = s => { // aceita 1.234,56 · 1234,56 · 1234.56
  s = String(s ?? '').replace(/R\$|\s/g, ''); if (!s) return null; if (/,.*[.,]/.test(s)) return NaN; // 1,234.56 é formato estrangeiro: melhor recusar que errar
  if (s.includes(',') || /^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // 1.234 é mil duzentos e trinta e quatro
  return /^-?\d*\.?\d+$/.test(s) ? Number(s) : NaN;
};
const diasAte = d => Math.round((new Date(d + 'T12:00') - new Date(hoje() + 'T12:00')) / 864e5);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
function toast(t) { $$('.toast').forEach(x => x.remove()); const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = t; ($$('dialog[open]').at(-1) || document.body).append(d); // dentro da janela aberta, senão ela cobre o aviso
  setTimeout(() => d.remove(), 4500); }
const ERROS = [
  [/update or delete on table/, 'Não dá para excluir: há outros registros ligados a este.'], [/foreign key/, 'O registro ligado a este não existe mais. Atualize a página.'],
  [/row-level security|permission denied/, 'Você não tem permissão para fazer isso.'], [/doses_medicamento_id_data_horario_key/, 'Essa dose já foi registrada.'], [/casais_um_convite/, 'Você já tem um convite aguardando resposta.'], [/duplicate key/, 'Esse registro já existe.'],
  [/check constraint|invalid input syntax|out of range|overflow/, 'Há um dado fora do formato aceito. Confira datas, horários e números.'], [/single JSON object|multiple \(or no\) rows/, 'Esse registro não existe mais. Atualize a página.'],
  [/failed to fetch|networkerror|load failed/i, 'Sem conexão. Tente de novo.'], [/\bJWT\b|refresh token/i, 'Sua entrada venceu. Saia e entre de novo.'], [/rate limit|only request this/i, 'Muitos pedidos seguidos. Espere alguns minutos e tente de novo.'],
  [/not authorized/i, 'O envio de e-mail do site ainda não está liberado para esse endereço.'], [/error sending/i, 'O e-mail não pôde ser enviado. Tente mais tarde.'], [/email address/i, 'E-mail inválido.'],
  [/mime type|maximum allowed size/i, 'Use uma foto ou um PDF de até 10 MB.'], [/object not found/i, 'Arquivo não encontrado.'],
];
function explicar(e) { const m = e?.message || String(e); return ERROS.find(([r]) => r.test(m))?.[1] || m; }
async function ok(p) { const { data, error } = await p; if (error) throw error; return data; }
async function tentar(f) { try { return await f(); } catch (e) { console.error(e); toast(explicar(e)); } }

// ---------- estado ----------
const D = { pessoas: [], agenda: [], medicamentos: [], doses: [], medicoes: [], receitas: [], despesas: [], limites: [], exames: [], resultados: [], perfis: [], casais: [], cpfs: [] };
let eu = null, email = '', admin = false, aba = 'inicio';
const V = { mes: hoje().slice(0, 7), dia: hoje(), quem: '', tipoMed: 'Pressão', pessoaMed: '', sub: 'despesas', filtro: 'todas', ano: hoje().slice(0, 4), subEx: 'evolucao', pessoaEx: '', exame: '', busca: '', buscaTudo: '' };
const meu = r => r.dono === eu;
const casal = () => D.casais.find(c => c.status === 'ativo');
const nomePar = () => D.perfis.find(p => p.id !== eu)?.nome || 'Cônjuge';
const pessoa = id => D.pessoas.find(p => p.id === id);
// ---------- CPF: fica em tabela própria, que só o dono lê ----------
const soNum = s => String(s ?? '').replace(/\D/g, ''), fmtCpf = c => c ? c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : '';
const cpfValido = c => /^\d{11}$/.test(c) && !/^(\d)\1+$/.test(c) && [9, 10].every(n => { let s = 0; for (let i = 0; i < n; i++) s += c[i] * (n + 1 - i); return s * 10 % 11 % 10 === +c[n]; });
const cpfDe = id => D.cpfs.find(c => c.pessoa_id === +id)?.cpf || '';
const acharCpfs = t => [...new Set([...String(t).matchAll(/(?<![\d.\/-])\d{3}[ .,]{0,2}\d{3}[ .,]{0,2}\d{3}[ .\/–-]{0,3}\d{2}(?![\d\/]|[.-]\d)/g)].map(m => soNum(m[0])).filter(cpfValido))];
function conferirCpf(cpfs, pessoa_id) { // ok: tem o da pessoa; outra: só o de outra ficha; nao: a ficha tem CPF e o documento não; sem: a ficha está sem CPF
  const alvo = cpfDe(pessoa_id); if (alvo && cpfs.includes(alvo)) return { r: 'ok' };
  const p = D.pessoas.filter(x => meu(x) && x.id !== +pessoa_id && cpfDe(x.id) && cpfs.includes(cpfDe(x.id))); return p.length ? { r: 'outra', p } : { r: alvo ? 'nao' : 'sem' };
}
// notas, receitas, anexos e exames da ficha do cônjuge que ainda estão "Só eu"
const soEuDe = p => !casal() || !meu(p) || p.parentesco !== 'Cônjuge' ? [] : [['despesas', 'descricao'], ['receitas', 'itens'], ['exames', 'titulo']].flatMap(([t, c]) => D[t].filter(r => meu(r) && r.pessoa_id === p.id && r.visibilidade === 'eu').map(r => ({ t, id: r.id, nome: r[c] || 'Sem descrição' })));
const faltaCpf = () => pedidas().filter(d => !d.cpf_ok && d.comprovante_arquivo && !copart(d));
const quem = r => pessoa(r.pessoa_id)?.nome || (meu(r) ? '' : nomePar());
// criança: usa o login de quem a cadastrou; com a ficha compartilhada, os dois pais cuidam (o banco garante a mesma regra)
const SEGUE = ['agenda', 'medicamentos', 'medicoes', 'exames'], CUIDA = ['agenda', 'medicamentos', 'medicoes']; // o que o cônjuge vê e o que também lança
const criancas = () => D.pessoas.filter(p => p.crianca), crianca = r => !!pessoa(r.pessoa_id)?.crianca, junta = p => !!p?.crianca && p.visibilidade === 'casal';
const cuido = r => meu(r) || junta(pessoa(r.pessoa_id));
const tagVis = r => crianca(r) && r.visibilidade === 'casal' ? '<span class="tag par">Casal</span>' : !meu(r) ? `<span class="tag par">${esc(nomePar())}</span>` : r.visibilidade === 'casal' ? '<span class="tag par">Casal</span>' : '';

async function todas(t, c, asc = false) { // o banco entrega no máximo 1000 linhas por vez: busca até acabar
  const l = []; for (;;) { const r = await ok(sb.from(t).select('*').order(c, { ascending: asc }).order('id', { ascending: asc }).range(l.length, l.length + 999)); l.push(...r); if (r.length < 1000) return l; }
}
const ESPACO = 1073741824; let espaco = null; // plano gratuito do Supabase: 1 GB para os arquivos de todos os usuários
const mbytes = n => `${Math.round(n / 1048576).toLocaleString('pt-BR')} MB`, usoEspaco = () => `${mbytes(espaco)} de 1 GB (${Math.floor(espaco / ESPACO * 100)}%), somando todos os usuários`;
const avisoEspaco = () => espaco == null || espaco < ESPACO * .7 ? '' : `<div class="aviso${espaco < ESPACO * .9 ? ' info' : ''}">${espaco < ESPACO * .9 ? 'O espaço dos arquivos está acabando' : '<b>O espaço dos arquivos está quase cheio</b>'}: ${usoEspaco()}. Exclua do site o que não precisa consultar no celular, ou veja um plano maior.</div>`;
async function carregar() {
  const esp = Promise.resolve(sb.rpc('espaco_usado')).catch(() => null), q = todas, corte = new Date(); corte.setDate(corte.getDate() - 2); // só as doses de hoje aparecem na tela
  const r = await Promise.all([q('pessoas', 'id', true), q('agenda', 'inicio'), q('medicamentos', 'nome', true),
    ok(sb.from('doses').select('*').gte('data', isoLocal(corte)).order('id', { ascending: false }).limit(1000)),
    q('medicoes', 'medido_em'), q('receitas_conferidas', 'id'), q('despesas_conferidas', 'id'), q('limites_salus', 'desde'),
    q('exames', 'data'), q('exame_resultados', 'id'), q('perfis', 'nome', true), q('casais', 'id'), q('cpfs', 'id')]); espaco = (await esp)?.data ?? null; // sem a resposta, só não mostra o aviso
  Object.keys(D).forEach((k, i) => D[k] = r[i]);
  D.pessoas.sort((a, b) => meu(b) - meu(a)); D.agenda.reverse(); D.despesas.sort((a, b) => (b.data_despesa || '9').localeCompare(a.data_despesa || '9'));
}
const atualizar = async () => { await carregar(); desenhar(); };

// ---------- formulários ----------
const VIS = { c: 'visibilidade', r: 'Quem pode ver', t: 'vis' }, PES = { c: 'pessoa_id', r: 'Para quem', t: 'pessoa' }, OBS = { c: 'observacoes', r: 'Observações', t: 'area' };
const pedeNota = tipo => ['Receita', 'Requisição'].includes(tipo); // receita de remédio ou vacina e pedido de exame entram para ressarcimento já marcados; quem lança pode desmarcar
const naoAnexo = v => v.tipo !== 'Anexo'; // anexo: só guardar, sem dados de receita
// tipo do anexo: o escolhido à mão ou, sem escolha, o primeiro que combinar com a descrição
const GRUPOS_ANEXO = [['normas', 'Normas e manuais', /\bato \d|resolucao|portaria|instrucao normativa|\bmanual|cartilha/], ['imposto', 'Imposto e renda', /\birpf\b|imposto|contra ?cheque|\bccheque|informe de rendimento|despesas medicas/],
  ['carteiras', 'Carteiras e vacinas', /carteira|vacina|tipo sanguineo|cartao/], ['plano', 'Plano e reembolso', /contrato|\bplano|\bpas\b|\bguia\b|autorizacao|reembolso|ipergs|unimed/],
  ['clinicos', 'Laudos, atestados e exames', /atestado|laudo|exame|ecografia|ultrassom|tomografia|ressonancia|raio ?x|\b3d\b|weinmann|laborat/], ['alimentacao', 'Alimentação', /dieta|nutri|alime|cardapio|receitas funcionais/],
  ['pessoais', 'Documentos pessoais', /certidao|identidade|\brg\b|\bcpf\b|\bcnh\b|passaporte|procuracao/], ['outros', 'Outros', /^/]];
const OPC_GRUPO = [['', 'Pela descrição'], ...GRUPOS_ANEXO.map(g => [g[0], g[1]])];
const grupoAnexo = r => { if (r.grupo) return r.grupo; const t = norm(r.itens).replace(/[^a-z0-9]+/g, ' '); return GRUPOS_ANEXO.find(g => g[2].test(t))[0]; };
const direta = v => ['Consulta médica', 'Psicoterapia'].includes(v.categoria), copart = v => v.categoria === 'Coparticipação';
const ENT = {
  pessoas: { nome: 'ficha', campos: [
    { c: 'nome', r: 'Nome', req: 1 }, { c: 'parentesco', r: 'Parentesco', t: 'sel', op: ['Eu', 'Cônjuge', 'Filho(a)', 'Pai/Mãe', 'Outro'] },
    { c: 'crianca', r: 'É criança: usa este login, sem e-mail próprio. Com a ficha compartilhada, os dois pais veem e lançam a agenda, os remédios e as medições dela, e os dois veem os exames.', t: 'check', se: v => !['Eu', 'Cônjuge'].includes(v.parentesco) },
    { c: 'nascimento', r: 'Nascimento', t: 'date' }, { c: 'sexo', r: 'Sexo', t: 'sel', op: ['', 'Feminino', 'Masculino'], d: 'Usado nas referências dos exames.' },
    { c: 'salus', r: 'No Salus, esta pessoa é', t: 'sel', op: [['nao', 'Não está no meu auxílio-saúde'], ['titular', 'Titular'], ['dependente', 'Dependente']], d: 'Cônjuge que também recebe o auxílio-saúde não pode ser seu dependente.' },
    { c: '_cpf', r: 'CPF', ph: '000.000.000-00', d: 'Só você vê, mesmo com a ficha compartilhada. O site usa para conferir as notas.' },
    { c: 'tipo_sanguineo', r: 'Tipo sanguíneo', t: 'sel', op: ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
    { c: 'alergias', r: 'Alergias', t: 'area' }, { c: 'condicoes', r: 'Doenças e condições', t: 'area' }, { c: 'cirurgias', r: 'Cirurgias e internações', t: 'area' },
    { c: 'medicos', r: 'Médicos e telefones', t: 'area' }, { c: 'convenio', r: 'Convênio' }, { c: 'carteirinha', r: 'Número da carteirinha' },
    { c: 'contato_emergencia', r: 'Contato de emergência', cheio: 1 }, OBS, VIS] },
  agenda: { nome: 'compromisso', fem: 0, vis: 'casal', campos: [
    { c: 'tipo', r: 'Tipo', t: 'sel', op: ['Consulta', 'Retorno', 'Psicoterapia', 'Exame', 'Vacina', 'Procedimento', 'Outro'] }, { c: 'titulo', r: 'Título', req: 1, ph: 'Ex.: Cardiologista' },
    { c: 'inicio', r: 'Dia e hora', t: 'dh', req: 1 }, { c: 'situacao', r: 'Situação', t: 'sel', op: ['Agendado', 'Realizado', 'Cancelado'] }, PES,
    { c: 'profissional', r: 'Profissional' }, { c: 'local', r: 'Local', cheio: 1 }, OBS, VIS] },
  medicamentos: { nome: 'remédio', fem: 0, campos: [
    { c: 'nome', r: 'Nome', req: 1 }, { c: 'dose', r: 'Dose', ph: 'Ex.: 50 mg, 1 comprimido' }, PES,
    { c: 'horarios', r: 'Horários', t: 'horas', ph: '08:00, 20:00', d: 'Deixe vazio se for só quando precisar.' }, { c: 'dias_semana', r: 'Dias (nenhum marcado = todos)', t: 'dias' },
    { c: 'qtd_por_dose', r: 'Unidades por dose', t: 'num', pad: 1, req: 1 }, { c: 'estoque', r: 'Unidades em casa', t: 'num' }, { c: 'alerta_dias', r: 'Avisar quando faltarem (dias)', t: 'num', pad: 7, req: 1 },
    { c: 'inicio', r: 'Começo', t: 'date' }, { c: 'fim', r: 'Término', t: 'date' }, { c: 'uso_continuo', r: 'Uso contínuo', t: 'check' }, { c: 'ativo', r: 'Em uso', t: 'check', pad: true }, OBS, VIS] },
  medicoes: { nome: 'medição', campos: [
    { c: 'tipo', r: 'O que foi medido', t: 'sel', op: ['Pressão', 'Glicose', 'Peso', 'Temperatura', 'Batimentos', 'Saturação'] }, PES,
    { c: 'valor', r: 'Valor (na pressão, a máxima)', t: 'num', req: 1 }, { c: 'valor2', r: 'Mínima', t: 'num', req: 1, se: v => v.tipo === 'Pressão' }, { c: 'medido_em', r: 'Quando', t: 'dh', req: 1 }, OBS, VIS] },
  receitas: { nome: 'receita', view: 'receitas_conferidas', campos: [
    { c: 'tipo', r: 'Documento', t: 'sel', op: ['Receita', 'Laudo', 'Requisição', ['Anexo', 'Anexo (qualquer documento)']] }, { c: 'grupo', r: 'Tipo do anexo', t: 'sel', op: OPC_GRUPO, se: v => !naoAnexo(v) }, PES, { c: 'data_emissao', r: 'Data de emissão', t: 'date' }, { c: 'profissional', r: 'Profissional', se: naoAnexo },
    { c: 'registro', r: 'CRM ou CRO', se: naoAnexo }, { c: 'itens', r: 'O que foi prescrito, ou descrição do anexo', t: 'area', ph: 'Remédios, vacina, exame ou procedimento' }, { c: 'arquivo', r: 'Foto ou PDF', t: 'file' },
    { s: 'Conferir no documento', sc: '_conferir', se: naoAnexo }, { c: 'em_nome_ok', r: 'Está em nome do paciente', t: 'check', se: naoAnexo }, { c: 'legivel_ok', r: 'Data e nomes estão legíveis', t: 'check', se: naoAnexo },
    { c: 'uso_continuo', r: 'Indica expressamente uso contínuo ou por tempo indeterminado (vale 12 meses)', t: 'check', se: naoAnexo }, { c: 'ressarcir', r: 'Para ressarcimento: avisar enquanto faltar a nota fiscal', t: 'check', se: naoAnexo }, OBS, VIS] },
  despesas: { nome: 'despesa', view: 'despesas_conferidas', campos: [
    { c: 'categoria', r: 'Tipo de despesa', t: 'sel', op: ['Medicamento', 'Vacina', 'Consulta médica', 'Psicoterapia', 'Exame laboratorial', 'Procedimento ambulatorial', 'Serviço hospitalar', 'Coparticipação'] }, PES,
    { c: 'descricao', r: 'Descrição', req: 1, cheio: 1 }, { c: 'receita_id', r: 'Receita ou requisição', t: 'receita', cheio: 1, se: v => !direta(v) && !copart(v) },
    { s: 'Documento fiscal' }, { c: 'comprovante_tipo', r: 'Documento', t: 'sel', op: ['', 'Nota fiscal', 'Receita Saúde', 'Boleto ou extrato'] }, { c: 'comprovante_numero', r: 'Número', se: v => !copart(v) },
    { c: 'fornecedor', r: 'Quem emitiu', ph: 'Farmácia, clínica, profissional' }, { c: 'data_despesa', r: 'Data do documento', t: 'date' }, { c: 'valor', r: 'Valor pago (R$)', t: 'num' },
    { c: 'comprovante_arquivo', r: 'Foto ou PDF do documento', t: 'file' }, { c: 'pagamento_arquivo', r: 'Comprovante de pagamento', t: 'file', se: copart },
    { s: 'Conferir no documento' }, { c: 'cpf_ok', r: 'Tem o CPF do beneficiário', t: 'check', se: v => !copart(v) }, { c: 'exclusiva_ok', r: 'Tem só os medicamentos da receita, sem outros itens', t: 'check', se: v => v.categoria === 'Medicamento' },
    { c: 'servico_ok', r: 'Especifica o serviço prestado', t: 'check', se: direta }, { c: 'requisitos_ok', r: 'Feito ou comprado no Brasil, sem fim estético e não pago pelo plano (remédio: com registro na Anvisa)', t: 'check' },
    { s: 'Ressarcimento no Salus' }, { c: 'situacao', r: 'Situação', t: 'sel', op: ['A enviar', 'Enviada', 'Devolvida', 'Aprovada', 'Paga', 'Indeferida', 'Não pedir'] }, { c: 'data_envio', r: 'Enviada em', t: 'date' },
    { c: 'valor_pago', r: 'Valor recebido (R$)', t: 'num' }, { c: 'data_pagamento', r: 'Recebido em', t: 'date' }, OBS, VIS] },
  limites_salus: { nome: 'limite mensal', fem: 0, campos: [
    { c: 'desde', r: 'Vale a partir do mês', t: 'mes', req: 1 }, { c: 'limite_mensal', r: 'Total mensal autorizado (R$)', t: 'num', req: 1, d: 'No Salus: Solicitações, Mensalidade, Nova Solicitação, Descritivo Cálculo.' },
    { c: 'mensalidades', r: 'Já usado com plano de saúde (R$)', t: 'num', pad: 0, req: 1 }] },
  exames: { nome: 'exame', fem: 0, campos: [
    { c: 'titulo', r: 'Nome', req: 1, ph: 'Ex.: Hemograma e glicose' }, { c: 'tipo', r: 'Tipo', t: 'sel', op: ['Laboratorial', 'Imagem', 'Outro'] }, { ...PES, req: 1 }, { c: 'data', r: 'Data da coleta ou do exame', t: 'date', req: 1 },
    { c: 'laboratorio', r: 'Laboratório ou clínica' }, { c: 'profissional', r: 'Quem pediu' }, { c: 'arquivo', r: 'Foto ou PDF', t: 'file' },
    { c: '_res', r: 'Resultados, um por linha: nome; valor; unidade; referência', t: 'area', ph: 'Glicose; 92; mg/dL; 70-99\nLDL; 128; mg/dL; até 130\nHDL; 45; mg/dL; acima de 40\nAnti-HBs; Reagente', d: 'Use sempre o mesmo nome para o histórico se juntar.' },
    { c: 'laudo', r: 'Conclusão do laudo', t: 'area' }, OBS, VIS] },
};
const optar = (op, v) => op.map(o => { const [k, r] = Array.isArray(o) ? o : [o, o || '—']; return `<option value="${esc(k)}"${String(v ?? '') === String(k) ? ' selected' : ''}>${esc(r)}</option>`; }).join('');
const rotReceita = r => `${codRec(r)} · ${r.tipo} de ${fmtData(r.data_emissao) || 'sem data'} · ${quem(r) || 'sem pessoa'} · ${(r.itens || r.profissional || '').slice(0, 50)}`;
const opReceitas = v => optar([['', '— escolha —'], ...D.receitas.filter(r => meu(r) && (naoAnexo(r) || r.id === Number(v))).map(r => [r.id, rotReceita(r)])], v);

function abrirForm(ent, reg = null, preset = {}, aoSalvar, lerJa) { // lerJa: lê o documento guardado assim que abre
  const E = ENT[ent], dono = !reg || meu(reg), cuida = dono || (CUIDA.includes(ent) && cuido(reg)), pode = cuida || ent === 'agenda';
  const minhas = D.pessoas.filter(p => meu(p) || (!reg && p.crianca && CUIDA.includes(ent))), v0 = reg ? { ...reg } : { pessoa_id: minhas[0]?.id, visibilidade: E.vis && casal() ? E.vis : 'eu', ...(ent === 'receitas' ? { ressarcir: pedeNota(preset.tipo || 'Receita') } : {}), ...preset };
  if (ent === 'exames' && reg) v0._res = D.resultados.filter(r => r.exame_id === reg.id).sort((a, b) => a.id - b.id).map(linhaRes).join('\n');
  if (ent === 'pessoas' && reg && dono) v0._cpf = fmtCpf(cpfDe(reg.id));
  const dlg = document.createElement('dialog'), id = 'f' + Math.random().toString(36).slice(2, 7);
  const campo = k => {
    if (k.s) return `<div class="sec"${k.sc ? ` data-c="${k.sc}"` : ''}>${k.s}</div>`;
    if (!dono && ['pessoa_id', 'visibilidade', '_cpf'].includes(k.c)) return '';
    if (k.t === 'vis' && !casal() && v0.visibilidade !== 'casal') return '';
    const i = `${id}_${k.c}`, a = `id="${i}" name="${k.c}"${k.ph ? ` placeholder="${esc(k.ph)}"` : ''}`, v = v0[k.c] ?? (reg ? '' : k.pad ?? '');
    let h, cls = k.t === 'area' || k.cheio ? 'f full' : 'f';
    if (!dono && k.t === 'file') h = `<div>${v ? 'Guardado. Só quem enviou pode abrir.' : 'Sem arquivo'}</div>`;
    else if (!dono && k.t === 'receita') { const r = D.receitas.find(x => x.id === v); h = `<div>${r ? esc(rotReceita(r)) : v ? 'Não foi compartilhada com você' : 'Nenhuma'}</div>`; }
    else switch (k.t) {
      case 'area': h = `<textarea ${a}>${esc(v)}</textarea>`; break;
      case 'sel': h = `<select ${a}>${optar(k.op, v)}</select>`; break;
      case 'pessoa': h = `<select ${a}>${optar([['', '— escolha —'], ...minhas.map(p => [p.id, p.nome])], v)}</select>`; break;
      case 'receita': h = `<select ${a}>${opReceitas(v)}</select><div><button type="button" class="btn small" data-novarec>+ Cadastrar receita</button></div>`; break;
      case 'vis': h = `<select ${a}>${optar([['eu', 'Só eu'], ['casal', `Eu e ${nomePar()}`]], v)}</select>`; break;
      case 'date': h = `<input type="date" ${a} value="${esc(v)}">`; break;
      case 'mes': h = `<input type="month" ${a} value="${esc(String(v || hoje()).slice(0, 7))}">`; break;
      case 'dh': { const d = v ? new Date(v) : new Date(); h = `<input type="datetime-local" ${a} value="${isoLocal(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}">`; break; }
      case 'num': h = `<input inputmode="decimal" ${a} value="${v === '' ? '' : esc(String(v).replace('.', ','))}">`; break;
      case 'horas': h = `<input ${a} value="${esc((v || []).join?.(', ') ?? '')}">`; break;
      case 'dias': return `<fieldset class="f full"><legend>${k.r}</legend><div class="dias">${['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((n, x) => `<label><input type="checkbox" name="${k.c}" value="${x}"${(v || []).includes?.(x) ? ' checked' : ''}> ${n}</label>`).join('')}</div></fieldset>`;
      case 'check': return `<div class="f check full" data-c="${k.c}"><input type="checkbox" ${a}${v ? ' checked' : ''}><label for="${i}">${k.r}</label></div>`;
      case 'file': h = `<div class="anexo"><button type="button" class="btn foto" data-foto="${k.c}">Tirar foto</button><input type="file" ${a} accept="application/pdf,image/*"><input type="file" class="hidden" data-camera="${k.c}" accept="image/*" capture="environment" tabindex="-1" aria-hidden="true"></div>${v && dono ? `<div class="linha" style="margin:0"><button type="button" class="btn small" data-ver="${esc(v)}">Abrir arquivo</button><label class="dica"><input type="checkbox" name="${k.c}_tirar"> remover</label></div>` : ''}`; break;
      default: h = `<input ${a} value="${esc(v)}">`;
    }
    return `<div class="${cls}" data-c="${k.c}"><label for="${i}">${k.r}${k.req ? ' *' : ''}</label>${h}${k.d ? `<div class="dica">${k.d}</div>` : ''}</div>`;
  };
  const docGuardado = dono && reg && (ent === 'despesas' ? reg.comprovante_arquivo : ent === 'receitas' && naoAnexo(reg) && reg.arquivo);
  const rotulo = ent === 'receitas' && v0.tipo === 'Anexo' ? 'anexo' : E.nome, novo = E.fem === 0 || rotulo === 'anexo' ? 'Novo' : 'Nova';
  dlg.innerHTML = `<div class="dhead"><h2>${reg ? rotulo[0].toUpperCase() + rotulo.slice(1) : novo + ' ' + rotulo}</h2><button class="x" type="button" data-x aria-label="Fechar">×</button></div>
    <div class="dbody">${docGuardado ? '<div class="linha"><button class="btn small" type="button" data-lerdoc>Ler dados do documento</button><small data-lido role="status" style="flex:1 1 200px"></small></div>' : ''}${reg ? listaPend(reg) + (ent === 'despesas' && dono ? acertaPessoa(reg) : '') : ''}<form class="grid" id="${id}" autocomplete="off" novalidate>${E.campos.map(campo).join('')}</form></div>
    <div class="dfoot">${reg && cuida ? '<button class="btn danger" type="button" data-del>Excluir</button>' : ''}
      ${reg && ent === 'agenda' ? '<button class="btn" type="button" data-ics>Pôr no celular</button>' : ''}<div class="sp"></div>
      <button class="btn" type="button" data-x>Fechar</button>${pode ? '<button class="btn primary" type="button" data-ok>Salvar</button>' : ''}</div>`;
  document.body.append(dlg); const form = $('form', dlg);
  if (!pode) $$('input,select,textarea', form).forEach(x => x.disabled = true);
  const ler = () => Object.fromEntries(new FormData(form));
  const segue = v => SEGUE.includes(ent) && junta(pessoa(+v.pessoa_id)); // da criança compartilhada não se escolhe quem vê: é sempre dos dois
  const visiveis = () => { const v = ler(); E.campos.forEach(k => k.se && $(`[data-c="${k.c || k.sc}"]`, form)?.classList.toggle('hidden', !k.se(v))); $('[data-c="visibilidade"]', form)?.classList.toggle('hidden', segue(v)); };
  visiveis(); form.addEventListener('change', visiveis);
  if (ent === 'receitas' && !reg) form.addEventListener('change', e => { if (e.target.name === 'tipo') $('[name=ressarcir]', form).checked = pedeNota(e.target.value); });
  let sujo = false; form.addEventListener('input', () => sujo = true);
  $$('input[type=file]', form).forEach(inp => { pegarComOrigem(inp); inp.onchange = async e => { // a foto da câmera vai para o campo do arquivo, já reduzida
    const f = inp.files[0], alvo = $(`[name="${inp.dataset.camera || inp.name}"]`, form), caixa = alvo.closest('.anexo'), b = $('[data-ok]', dlg); if (!f) return; alvo.origem = origemDe(inp, e);
    b.disabled = true; const leve = await reduzirFoto(f); b.disabled = false;
    const dt = new DataTransfer(); dt.items.add(leve); alvo.files = dt.files; if (inp !== alvo) inp.value = '';
    let im = $('.previa', caixa.parentElement); if (!im) { im = document.createElement('img'); im.className = 'previa'; im.alt = 'Foto escolhida: confira se está legível'; caixa.after(im); }
    const foto = leve.type.startsWith('image/'); im.classList.toggle('hidden', !foto); if (foto) { im.src = URL.createObjectURL(leve); im.onerror = () => im.classList.add('hidden'); }
  }; });
  const lerDoc = async () => { // preenche só o que está vazio; o que está diferente é avisado
    const b = $('[data-lerdoc]', dlg), s = $('[data-lido]', dlg); if (b.disabled) return; if (CG.andando || conferindoCpf) return s.textContent = 'Há outra leitura em andamento. Tente de novo daqui a pouco.';
    b.disabled = true; s.textContent = 'Lendo o documento no seu aparelho. Foto pode levar um minuto…';
    try { const x = await lerGuardado(docGuardado); if (!dlg.isConnected) return; const v = ler(), { poe, dif } = doDocumento(ent, x, v);
      for (const [c, val] of Object.entries(poe)) { const e = $(`[name="${c}"]`, form); if (!e) continue; if (e.type === 'checkbox') e.checked = val; else e.value = val; sujo = true; }
      visiveis(); const n = Object.keys(poe).filter(c => $(`[name="${c}"]`, form)).map(c => E.campos.find(k => k.c === c).r.replace(/ \(.*|,.*/, ''));
      s.textContent = [n.length ? `Preenchido: ${n.join(', ')}. Confira com o documento e clique em Salvar.` : 'Não achei nada novo para preencher: complete olhando o documento.', dif.length && 'Diferente do que está aqui: ' + dif.join('; ') + '.'].filter(Boolean).join(' ');
    } catch (e) { console.warn(e); s.textContent = 'Não consegui ler o documento: preencha olhando para ele.'; } finally { b.disabled = false; } };
  const fechar = async f => { if (!f && sujo && !await confirmar('Fechar sem salvar?', 'O que você digitou será perdido.', 'Fechar')) return; dlg.close(); dlg.remove(); };
  dlg.addEventListener('cancel', e => { e.preventDefault(); fechar(); }); dlg.addEventListener('close', () => dlg.remove());
  dlg.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('x' in b.dataset) return fechar();
    if ('ver' in b.dataset) return abrirArquivo(b.dataset.ver);
    if ('foto' in b.dataset) return $(`[data-camera="${b.dataset.foto}"]`, form).click();
    if ('ics' in b.dataset) return baixarIcs(reg); if ('lerdoc' in b.dataset) return lerDoc();
    if (b.dataset.passa) { const cx = b.closest('[data-dif]'), sel = $('[name=pessoa_id]', form), r = difPessoa(reg); if (!r) return cx.remove(); // na nota aberta, muda o campo e quem salva é a pessoa; a receita é outro registro e muda na hora
      if (b.dataset.passa.startsWith('nota')) { sel.value = r.pessoa_id; sujo = true; cx.innerHTML = '<small>Agora clique em Salvar.</small>'; return; }
      b.disabled = true; await tentar(async () => { await passarPessoa('rec', reg); const s = $('[name=receita_id]', form); s.innerHTML = opReceitas(s.value); cx.remove(); $$('.pend li', dlg).find(l => /pessoas diferentes/.test(l.textContent))?.remove(); }); b.disabled = false; return; }
    if ('novarec' in b.dataset) return abrirForm('receitas', null, { pessoa_id: Number(ler().pessoa_id) || minhas[0]?.id, itens: ler().descricao }, r => { $('[name=receita_id]', form).innerHTML = opReceitas(r.id); sujo = true; });
    if ('del' in b.dataset) return excluir(ent, reg, () => fechar(true));
    if ('ok' in b.dataset) { b.disabled = true; await tentar(salvar); b.disabled = false; }
  };
  form.onsubmit = e => { e.preventDefault(); $('[data-ok]', dlg)?.click(); };
  async function salvar() {
    const v = ler(), o = {}, novos = [], velhos = []; let res = null, cpf = null;
    const falha = (k, m) => { $(`[name="${k.c}"]`, form)?.focus(); throw new Error(m); };
    for (const k of E.campos) {
      if (k.s || !$(`[name="${k.c}"]`, form) || (k.t === 'vis' && segue(v))) continue;
      if (k.se && !k.se(v)) { if (k.t !== 'file') o[k.c] = k.t === 'check' ? false : null; continue; }
      let x = typeof v[k.c] === 'string' ? v[k.c].trim() : v[k.c]; const nome = k.r.replace(/ \(.*/, '');
      if (['date', 'dh', 'mes'].includes(k.t) && ($(`[name="${k.c}"]`, form).validity.badInput || (x && k.t !== 'mes' && !/^(19|20)\d\d-\d\d-\d\d(T|$)/.test(x)))) falha(k, `Data incompleta ou inválida em: ${nome}.`);
      if (k.req && !x) falha(k, `Preencha: ${nome}.`);
      if (k.c === '_res') { res = lerResultados(x); continue; }
      if (k.c === '_cpf') { cpf = soNum(x); if (x && !cpfValido(cpf)) falha(k, 'CPF inválido: confira os números.'); const o = cpf && D.cpfs.find(c => c.cpf === cpf && c.pessoa_id !== reg?.id); if (o) falha(k, `Este CPF já está na ficha ${pessoa(o.pessoa_id)?.nome}.`); continue; }
      if (k.t === 'num') { x = lerNum(x); if (Number.isNaN(x)) falha(k, `Número inválido em: ${nome}.`); }
      else if (k.t === 'check') x = !!v[k.c];
      else if (k.t === 'dias') x = $$(`[name="${k.c}"]:checked`, form).map(c => Number(c.value));
      else if (k.t === 'horas') { x = [...new Set((x || '').split(/[,;\s]+/).filter(Boolean).map(h => { const m = /^(\d{1,2})(?:[:h](\d{2})?)?$/.exec(h); if (!m || m[1] > 23 || (m[2] || 0) > 59) falha(k, `Horário inválido: ${h}. Use 08:00, 20:00.`); return m[1].padStart(2, '0') + ':' + (m[2] || '00'); }))].sort(); }
      else if (k.t === 'dh') x = new Date(x).toISOString();
      else if (k.t === 'mes') { x = x.replace(/^(\d{1,2})\/(\d{4})$/, (_, m, a) => `${a}-${m.padStart(2, '0')}`) + '-01'; if (!/^20\d\d-(0[1-9]|1[0-2])-01$/.test(x)) falha(k, `Use mês e ano, como 01/2026, em: ${nome}.`); }
      else if (k.t === 'pessoa' || k.t === 'receita') x = x ? Number(x) : null;
      else if (k.t === 'file') {
        const f = v[k.c]; if (f?.size) { if (f.size > 10485760) falha(k, 'O arquivo passa de 10 MB.'); if (!/^(application\/pdf|image\/(jpeg|png|webp|heic))$/.test(f.type)) falha(k, 'Use uma foto ou um PDF.'); novos.push([k.c, f]); if (reg?.[k.c]) velhos.push(reg[k.c]); }
        else if (v[k.c + '_tirar'] && reg?.[k.c]) { o[k.c] = null; velhos.push(reg[k.c]); } continue; }
      else x = x || null;
      o[k.c] = x;
    }
    if (ent === 'despesas' && preset.agenda_id && !reg) o.agenda_id = preset.agenda_id;
    if (ent === 'despesas' && reg?.cpf_ok && o.cpf_ok && (o.pessoa_id !== reg.pessoa_id || novos.some(([c]) => c === 'comprovante_arquivo'))) o.cpf_ok = false; // mudou a pessoa ou o documento: conferir de novo
    if (ent === 'despesas' && o.comprovante_numero && (!reg || o.comprovante_numero !== reg.comprovante_numero || o.data_despesa !== reg.data_despesa)) { const r = notaRepetida(o.comprovante_numero, o.data_despesa, reg?.id); if (r && !await confirmar('Nota já lançada?', `A ${codNota(r)} (${r.descricao}) tem o mesmo número e a mesma data. Situação: ${r.situacao}.`, 'Salvar assim mesmo')) return; }
    const vindos = novos.map(([c]) => [c, $(`[name="${c}"]`, form).origem]).filter(x => x[1]), guardar = await liberarOrigens(vindos.map(x => x[1])), enviados = [];
    let salvo;
    try {
      for (const [c, f] of novos) { const p = `${eu}/${crypto.randomUUID()}.${(f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)}`;
        await ok(sb.storage.from('documentos').upload(p, f, { contentType: f.type })); enviados.push(p); o[c] = p; }
      const c = novos[0]?.[0]; salvo = await gravou(reg ? sb.from(ent).update(o).eq('id', reg.id).select().single() : sb.from(ent).insert(o).select().single(), ent, c, o[c], reg?.id);
    } catch (e) { if (enviados.length && !e.incerto) await sb.storage.from('documentos').remove(enviados); throw e; }
    if (velhos.length) try { await carregar(); await tirarArquivos(velhos.filter(p => soDele(ent, reg).includes(p))); } catch (e) { console.warn(e); } // outro aparelho pode ter passado o arquivo antigo para outro registro: sem essa certeza, ele fica
    if (cpf !== null && cpf !== (reg ? cpfDe(reg.id) : '')) { const tem = D.cpfs.find(c => c.pessoa_id === salvo.id), t = sb.from('cpfs'); await ok(!cpf ? t.delete().eq('id', tem.id) : tem ? t.update({ cpf }).eq('id', tem.id) : t.insert({ pessoa_id: salvo.id, cpf })); localStorage.removeItem('saude-cpf-lidas'); }
    if (res) { // grava os novos antes de tirar os antigos, para não perder nada se a conexão cair
      const antigos = reg ? D.resultados.filter(r => r.exame_id === reg.id).map(r => r.id) : [];
      if (res.length) await ok(sb.from('exame_resultados').insert(res.map(r => ({ ...r, exame_id: salvo.id }))));
      if (antigos.length) await ok(sb.from('exame_resultados').delete().in('id', antigos)); }
    await fechar(true); await atualizar(); const saiu = guardar ? await acertarCodigos(vindos.filter(([c]) => reg?.[c]).map(([c, x]) => [codigoDoArq({ ent, r: reg, c }), '', x.f])) : '', onde = guardar ? ' ' + await guardarNovos(vindos.map(([c, x]) => [o[c], x])) + saiu : '';
    const n = E.view ? (D[ent].find(r => r.id === salvo.id)?.pendencias || []).length : 0;
    toast((n ? `Salvo com ${plural(n, 'pendência', 'pendências')}.` : 'Salvo.') + onde); aoSalvar?.(salvo); if (cpf || ent === 'despesas') conferirSozinho();
  }
  dlg.showModal(); if (lerJa && docGuardado) lerDoc();
}
// Despesa lançada por engano vira anexo, com o mesmo arquivo; o que estava preenchido vai para as observações
function anexosDe(d) {
  const era = [d.fornecedor, d.valor && fmtR$(d.valor), d.comprovante_tipo, d.comprovante_numero && 'nº ' + d.comprovante_numero].filter(Boolean).join(' · ');
  const a = { tipo: 'Anexo', pessoa_id: d.pessoa_id, visibilidade: d.visibilidade, data_emissao: d.data_despesa, itens: d.descricao, arquivo: d.comprovante_arquivo, observacoes: [d.observacoes, era && 'Estava em Despesas: ' + era].filter(Boolean).join('\n') || null };
  return !d.pagamento_arquivo ? [a] : !d.comprovante_arquivo ? [{ ...a, arquivo: d.pagamento_arquivo }] : [a, { ...a, itens: d.descricao + ' (pagamento)', arquivo: d.pagamento_arquivo }];
}
async function naoEhDespesa(d) {
  if (!await confirmar('Não é despesa?', `"${d.descricao}" sai de Despesas e vai para Anexos, com o mesmo arquivo.`, 'Passar para Anexos')) return;
  await tentar(async () => {
    const guardar = dirPadrao && await autorizar(dirPadrao), novos = []; await carregar(); d = agora('despesas', d); if (!d) throw mudou();
    try { for (const a of anexosDe(d)) novos.push(await gravou(sb.from('receitas').insert(a).select().single(), 'receitas', 'arquivo', a.arquivo)); await apagou('despesas', d.id); }
    catch (e) { if (!e.incerto && novos.length) await sb.from('receitas').delete().in('id', novos.map(r => r.id)); throw e; } // não deixa o item nos dois lugares; na dúvida, deixa
    await atualizar(); if (guardar) await acertarCodigos(['comprovante_arquivo', 'pagamento_arquivo'].filter(c => d[c]).map(c => [codigoDoArq({ ent: 'despesas', r: d, c }), d[c]])); toast('Passou para Anexos.'); });
}
// a resposta pode se perder depois de o banco gravar (troca de rede): antes de dar como perdido, procura o registro pelo arquivo. e.incerto: nem isso deu para saber, e o que depende dele não pode ser apagado
async function gravou(pedido, ent, c, p, id) { // id: o registro que muda; sem ele, é um registro novo
  const { data, error } = await pedido; if (!error) return data; if (!p) throw error;
  const { data: l, error: x } = await sb.from(ent).select('*').eq(c, p), r = l?.find(r => id ? r.id === id : !D[ent].some(y => y.id === r.id)); if (r) return r; error.incerto = !!x; throw error;
}
async function apagou(ent, id) { // o mesmo cuidado ao apagar um registro
  const { error } = await sb.from(ent).delete().eq('id', id); if (!error) return;
  const { data: l, error: x } = await sb.from(ent).select('id').eq('id', id); if (!x && !l.length) return; error.incerto = !!x; throw error;
}
const agora = (ent, r) => D[ent].find(x => x.id === r.id), mudou = () => new Error('Mudou em outro aparelho. Feche esta janela e abra de novo.'); // agora: como o registro está depois de carregar() outra vez

// ---------- excluir: na lista ou no formulário ----------
const arquivosDe = (ent, r) => ENT[ent].campos.filter(k => k.t === 'file' && r[k.c]).map(k => r[k.c]);
const soDele = (ent, r) => { const usados = new Set(['despesas', 'receitas', 'exames'].flatMap(e => D[e].filter(x => e !== ent || x.id !== r.id).flatMap(x => arquivosDe(e, x)))); return arquivosDe(ent, r).filter(p => !usados.has(p)); }; // o mesmo arquivo pode estar em outro registro: esse fica
const tirarArquivos = async l => { if (l.length) await sb.storage.from('documentos').remove([...l, ...l.map(miniDe)]); }; // a miniatura vai junto
function textoExcluir(ent, r) { // diz o que vai embora antes de perguntar
  const l = [], ns = ent === 'receitas' ? notasDe(r) : [], rs = ent === 'exames' ? D.resultados.filter(x => x.exame_id === r.id).length : 0;
  if (ent === 'despesas') l.push(`${codNota(r)}, ${r.descricao}${r.data_despesa ? ', de ' + fmtData(r.data_despesa) : ''}${r.valor ? ', ' + fmtR$(r.valor) : ''}.`);
  if (ent === 'receitas') l.push(`${codRec(r)}, ${(naoAnexo(r) ? tituloRec(r) : r.itens) || r.tipo}${r.data_emissao ? ', de ' + fmtData(r.data_emissao) : ''}.`);
  if (ent === 'exames') l.push(`${codExame(r)}, ${r.titulo}${r.data ? ', de ' + fmtData(r.data) : ''}.`);
  if (ent === 'despesas' && !['A enviar', 'Não pedir'].includes(r.situacao)) l.push(`Atenção: está como "${r.situacao}" no Salus. O pedido continua lá, mas some do site.`);
  if (ns.length) l.push(`${ns.map(codNota).join(', ')} ${ns.length > 1 ? 'ficam' : 'fica'} sem esta receita.`); if (rs) l.push(`${plural(rs, 'resultado vai', 'resultados vão')} junto.`);
  if (soDele(ent, r).length) l.push('O documento guardado no site também é apagado; o arquivo do seu computador não muda.');
  return [...l, 'Não dá para desfazer.'].join(' ');
}
async function excluir(ent, r, antes) {
  const nome = ent === 'receitas' && !naoAnexo(r) ? 'anexo' : ENT[ent].nome; if (!await confirmar(`Excluir ${nome}?`, textoExcluir(ent, r))) return;
  await tentar(async () => { await carregar(); r = agora(ent, r); if (!r) { await antes?.(); desenhar(); return toast('Não está mais aqui: mudou em outro aparelho.'); } // com a tela atrasada, sairia o arquivo que já é de outro registro
    const ns = ent === 'receitas' ? notasDe(r).map(d => d.id) : [], arqs = soDele(ent, r), liga = v => ok(sb.from('despesas').update({ receita_id: v }).in('id', ns));
    if (ns.length) await liga(null); try { await apagou(ent, r.id); } catch (e) { if (ns.length) await liga(r.id); throw e; }
    await tirarArquivos(arqs); await antes?.(); await atualizar(); toast('Excluído.'); });
}
const btExcluir = (ent, r) => `<button class="btn small danger" data-excluir="${ent}:${r.id}">Excluir</button>`;
function confirmar(titulo, texto, rotulo = 'Excluir') {
  return new Promise(res => { const d = document.createElement('dialog'); d.style.width = 'min(420px,calc(100vw - 24px))';
    d.innerHTML = `<div class="dhead"><h2>${esc(titulo)}</h2></div><div class="dbody">${esc(texto)}</div><div class="dfoot"><div class="sp"></div><button class="btn" value="0">Cancelar</button><button class="btn primary" value="1">${esc(rotulo)}</button></div>`;
    d.onclick = e => { const b = e.target.closest('button'); if (b) { d.remove(); res(b.value === '1'); } }; d.addEventListener('cancel', () => { d.remove(); res(false); }); document.body.append(d); d.showModal(); });
}
function janela(titulo, html, aoClicar) {
  const d = document.createElement('dialog'); d.innerHTML = `<div class="dhead"><h2>${esc(titulo)}</h2><button class="x" type="button" data-x aria-label="Fechar">×</button></div><div class="dbody">${html}</div>`;
  const fim = () => { d.close(); d.remove(); }; d.addEventListener('cancel', fim); d.onclick = e => { const b = e.target.closest('button'); if (b) 'x' in b.dataset ? fim() : aoClicar?.(b, d, fim); };
  document.body.append(d); d.showModal(); return d;
}
async function reduzirFoto(f) { // até 2400 px no maior lado: segue legível, sobe rápido e perde a localização gravada pelo celular
  if (!f.type.startsWith('image/')) return f;
  try {
    const im = await createImageBitmap(f, { imageOrientation: 'from-image' }), e = Math.min(1, 2400 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * e); c.height = Math.round(im.height * e); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .85)); return b ? new File([b], 'foto.jpg', { type: 'image/jpeg' }) : f;
  } catch { return f; }
}
async function abrirArquivo(p) {
  const w = window.open('', '_blank'); // aberto já no clique, senão o navegador bloqueia
  await tentar(async () => { const { signedUrl } = await ok(sb.storage.from('documentos').createSignedUrl(p, 120)); if (w) { w.opener = null; w.location = signedUrl; } else location.href = signedUrl; }) ?? 0;
}
const listaPend = r => (r.pendencias?.length ? `<ul class="pend">${r.pendencias.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : '') + (r.avisos?.length ? `<ul class="pend info">${r.avisos.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : '');

// ---------- telas ----------
const ABAS = [['inicio', 'Início'], ['agenda', 'Agenda'], ['remedios', 'Remédios'], ['medicoes', 'Medições'], ['exames', 'Exames'], ['anexos', 'Anexos'], ['ressarcimento', 'Ressarcimento'], ['fichas', 'Fichas']];
// a mesma nota nos dois usuários (o banco compara o arquivo, ou o número e a data): vale a que já foi ao Salus, e a cópia não é cobrada nem somada
const jaFoi = d => meu(d) && ['A enviar', 'Não pedir'].includes(d.situacao) && !!d.no_conjuge && d.no_conjuge.situacao !== 'A enviar';
const semCopias = () => { const c = new Set(D.despesas.filter(meu).map(d => d.no_conjuge?.id)); return D.despesas.filter(d => meu(d) || !c.has(d.id)); }; // a compartilhada que também é minha aparece uma vez só
const avisoMesma = d => { const x = d.no_conjuge; if (!meu(d) || !x) return ''; return jaFoi(d) ? `<ul class="pend info"><li>É a ${codNota(x)} de ${esc(nomePar())}${x.data_envio ? ', enviada em ' + fmtData(x.data_envio) : ', já pedida'}. Não envie de novo.</li></ul>` : `<small>Mesmo documento da ${codNota(x)} de ${esc(nomePar())}</small>`; };
const pedidas = () => D.despesas.filter(d => meu(d) && !['Não pedir', 'Indeferida', 'Paga', 'Aprovada'].includes(d.situacao) && !jaFoi(d));
// ---------- receita e nota: um conjunto. O código é o da receita, porque a de uso contínuo serve para várias notas ----------
const cod = (l, r) => l + String(r.id).padStart(2, '0'), codRec = r => cod(naoAnexo(r) ? 'R' : 'A', r), codNota = d => cod('N', d), codExame = e => cod('E', e), // o mesmo código vai no nome do arquivo
  codigoDe = (ent, r) => ent === 'receitas' ? codRec(r) : ent === 'exames' ? codExame(r) : ent === 'despesas' ? [D.receitas.find(x => x.id === r.receita_id)].filter(Boolean).map(codRec).concat(codNota(r)).join(' ') : '', podeRec = d => !direta(d) && !copart(d), notasDe = r => D.despesas.filter(d => meu(d) && d.receita_id === r.id);
const precisaRec = d => podeRec(d) && !['Serviço hospitalar', 'Exame laboratorial'].includes(d.categoria); // nestes dois a norma pede só a nota; a guia é opcional
const semRec = () => pedidas().filter(d => precisaRec(d) && !d.receita_id), esperaNota = r => meu(r) && naoAnexo(r) && r.ressarcir && !notasDe(r).length, semNota = () => D.receitas.filter(esperaNota);
const TERMOS_FORA = new Set('receita receituario requisicao encaminhamento nota fiscal cupom recibo laudo medicamento remedio paciente consulta exame exames tomar dias comprimido comprimidos capsula capsulas caixa caixas oral continuo noite manha antes depois horas para com dose aplicar semana vezes ltda hospital clinica farmacia doutor doutora discriminado'.split(' '));
const termos = (...l) => { const nomes = new Set(D.pessoas.flatMap(p => norm(p.nome).split(/[^a-z]+/))); return new Set(norm(l.filter(Boolean).join(' ')).split(/[^a-z0-9]+/).filter(p => p.length > 3 && !/^\d+$/.test(p) && !TERMOS_FORA.has(p) && !nomes.has(p))); };
function sugerirRec(n, recs) { // a receita mais provável: mesma pessoa, dentro do prazo e com o mesmo remédio ou serviço; sem o que foi prescrito, vale só a data
  if (!n.pessoa_id || !n.data || !podeRec(n)) return null; const meus = termos(n.descricao, n.fornecedor), l = [];
  for (const r of recs) { if (+r.pessoa_id !== +n.pessoa_id || !r.data_emissao) continue; const dias = Math.round((Date.parse(n.data) - Date.parse(r.data_emissao)) / 864e5); if (!(dias >= 0) || dias > (r.uso_continuo ? 365 : n.categoria === 'Medicamento' ? 30 : 180)) continue;
    const iguais = [...termos(r.itens, r.profissional)].filter(x => meus.has(x)).length; if (iguais || !String(r.itens || '').trim()) l.push({ r, iguais, dias }); }
  return l.sort((a, b) => b.iguais - a.iguais || a.dias - b.dias)[0] || null;
}
const minhasRec = () => D.receitas.filter(r => meu(r) && naoAnexo(r)), sugestaoDe = d => meu(d) && !d.receita_id ? sugerirRec({ ...d, data: d.data_despesa }, minhasRec()) : null;
const comoSugere = s => s.iguais ? 'mesmo nome e dentro do prazo' : 'só a data e a pessoa combinam: confira';
// ---------- escolher a receita na mão: serve para a foto que ficou sem pessoa, data ou descrição ----------
function pesoPar(d, r) { // primeiro as que combinam, depois as que estão sem dados; as de outra pessoa ou fora do prazo ficam no fim
  const dias = r.data_emissao && d.data_despesa ? Math.round((Date.parse(d.data_despesa) - Date.parse(r.data_emissao)) / 864e5) : null, prazo = r.uso_continuo ? 365 : d.categoria === 'Medicamento' ? 30 : 180;
  return [(!r.pessoa_id || !d.pessoa_id ? 1 : r.pessoa_id === d.pessoa_id ? 0 : 3) + (dias === null ? 1 : dias >= 0 && dias <= prazo ? 0 : 2), dias === null ? 0 : Math.abs(dias)];
}
const porPeso = l => l.sort(([a], [b]) => a[0] - b[0] || a[1] - b[1]).map(x => x[1]), ordemRec = (d, recs) => porPeso(recs.map(r => [pesoPar(d, r), r]));
const ordemNota = r => porPeso(D.despesas.filter(d => meu(d) && podeRec(d) && d.receita_id !== r.id).map(d => { const [p, dias] = pesoPar(d, r); return [[p + (d.receita_id ? 10 : 0) - (sugerirRec({ ...d, data: d.data_despesa }, [r])?.iguais ? 5 : 0), dias], d]; })); // a com o mesmo nome vem antes; a que já tem receita, no fim. Vale até a já paga: a receita deixa de esperar a nota
const mudaRec = (d, r) => ({ ...(naoAnexo(r) ? {} : { tipo: 'Receita', grupo: null }), ...(!r.pessoa_id && d.pessoa_id ? { pessoa_id: d.pessoa_id } : {}) }); // o anexo escolhido vira receita; a que estava sem pessoa fica com a da nota
async function ligarRec(d, r) {
  const m = mudaRec(d, r); if (Object.keys(m).length) await ok(sb.from('receitas').update(m).eq('id', r.id).select().single());
  await ok(sb.from('despesas').update({ receita_id: r.id }).eq('id', d.id).select().single()); await atualizar();
}
const achaDoc = (l, ex = 'vacina, médico, R101…') => l.length > 3 ? `<div class="linha"><input type="search" data-acha placeholder="Procurar: ${ex}" aria-label="Procurar na lista" style="flex:1;min-width:0"></div>` : '';
const textoDoc = r => norm([codRec(r), r.tipo, fmtData(r.data_emissao), quem(r), r.itens, r.profissional, r.registro, r.observacoes].filter(Boolean).join(' '));
const itemDoc = (r, d) => `<div class="item" data-texto="${esc(textoDoc(r))}">${mini(r.arquivo, codRec(r))}<div class="c"><b>${codRec(r)} · ${esc(r.tipo)}</b> ${r.pessoa_id && d.pessoa_id && r.pessoa_id !== d.pessoa_id ? '<span class="tag warn">Outra pessoa</span>' : ''}<small>${r.data_emissao ? fmtData(r.data_emissao) : 'sem data'} · ${esc(quem(r) || 'sem pessoa')}</small><small>${esc((r.itens || r.profissional || 'sem descrição').slice(0, 90))}</small></div><div class="a"><button class="btn small primary" data-usa="${r.id}">É esta</button></div></div>`;
// ---------- miniaturas: só baixa o que apareceu na tela, dois por vez, e guarda na memória até fechar a página ----------
const MINI = new Map(), filaMini = []; let olhoMini = null, fazendoMini = 0;
const mini = (p, codigo, abre = `data-ver="${esc(p)}"`, pdf = /\.pdf$/i.test(p)) => !p ? '<span class="mini">Sem arquivo</span>' : `<button class="mini" ${abre} ${MINI.has(p) ? '' : `data-mini="${esc(p)}" `}aria-label="Abrir o documento ${esc(codigo)}">${MINI.has(p) ? `<img src="${MINI.get(p)}" alt="">` : pdf ? 'PDF' : '…'}</button>`;
const miniDe = p => p.replace(/([^/]+)\.\w+$/, 'mini/$1.jpg'); // a miniatura pronta fica na subpasta "mini" de cada usuário
async function pegarMini(p) { // a pronta ou, na primeira vez, uma nova, que fica guardada para as próximas
  const st = sb.storage.from('documentos'), guarda = !p.startsWith('carga:'); if (guarda) { const { data } = await st.download(miniDe(p)); if (data) return URL.createObjectURL(data); }
  const f = await fazerMini(p); if (guarda) st.upload(miniDe(p), f, { contentType: 'image/jpeg' }).catch(e => console.warn(e)); return URL.createObjectURL(f);
}
async function fazerMini(p) { // foto reduzida ou primeira página do PDF
  const local = p.startsWith('carga:') && CG.docs.find(d => 'carga:' + d.h === p), b = local ? local.f : await ok(sb.storage.from('documentos').download(p)), tela = document.createElement('canvas'), L = 240; let tarefa; // na carga, o arquivo é o do próprio aparelho
  try {
    if (/\.pdf$/i.test(local ? b.name : p)) { const lib = await abrirLeitor(); tarefa = lib.getDocument({ data: await b.arrayBuffer(), isEvalSupported: false }); const pg = await (await tarefa.promise).getPage(1), v = pg.getViewport({ scale: L / pg.getViewport({ scale: 1 }).width }); tela.width = L; tela.height = Math.min(v.height, L * 2); await pg.render({ canvasContext: tela.getContext('2d'), viewport: v, intent: 'print' }).promise; }
    else { const im = await createImageBitmap(b); tela.width = L; tela.height = Math.max(1, Math.round(im.height * L / im.width)); tela.getContext('2d').drawImage(im, 0, 0, tela.width, tela.height); im.close(); }
    return await new Promise((r, x) => tela.toBlob(f => f ? r(f) : x(new Error('sem imagem')), 'image/jpeg', .75));
  } finally { tela.width = 0; tarefa?.destroy(); }
}
async function andarMinis() {
  if (fazendoMini >= 2) return; fazendoMini++;
  try { for (let b; b = filaMini.shift();) { if (!b.isConnected) continue; const p = b.dataset.mini;
    try { if (!MINI.has(p)) MINI.set(p, await prazo(pegarMini(p), 60, 'demorou demais')); const im = new Image(); im.alt = ''; im.src = MINI.get(p); b.replaceChildren(im); } catch (e) { console.warn(e); b.textContent = 'Abrir'; } } } finally { fazendoMini--; }
}
function porMinis(raiz) {
  olhoMini ??= new IntersectionObserver(l => { l.forEach(x => { if (!x.target.isConnected) return olhoMini.unobserve(x.target); if (x.isIntersecting) { olhoMini.unobserve(x.target); filaMini.push(x.target); } }); andarMinis(); andarMinis(); }, { rootMargin: '150px' });
  $$('[data-mini]', raiz).forEach(b => olhoMini.observe(b));
}
function verMiniaturas(dlg) { // devolve a função que procura as imagens de novo quando a lista muda
  dlg.addEventListener('input', e => { if (!e.target.matches('[data-acha]')) return; const ps = palavras(e.target.value); $$('[data-texto]', dlg).forEach(x => x.classList.toggle('hidden', !ps.every(p => x.dataset.texto.includes(p)))); });
  const miniaturas = () => porMinis(dlg); miniaturas(); return miniaturas;
}
const cabDoc = d => `<p style="margin:0 0 8px"><b>${esc(d.descricao)}</b><small style="display:block;color:var(--muted)">${esc(d.categoria)} · ${fmtData(d.data_despesa) || 'sem data'}${quem(d) ? ' · ' + esc(quem(d)) : ''}</small></p>`;
function escolherRec(d) {
  const html = anexos => { const l = ordemRec(d, D.receitas.filter(r => meu(r) && r.id !== d.receita_id && naoAnexo(r) === !anexos && (!anexos || r.arquivo)));
    return achaDoc(l) + l.map(r => itemDoc(r, d)).join('') || vazio(anexos ? 'Nenhum anexo com arquivo.' : 'Nenhuma receita guardada.'); };
  const dlg = janela(d.receita_id ? 'Trocar a receita desta nota' : 'Qual é a receita desta nota?', `${cabDoc(d)}
    <div class="linha">${ver(d.comprovante_arquivo, 'Ver a nota')}<button class="btn small" data-anx>Procurar nos Anexos</button><button class="btn small" data-nova>+ Foto ou PDF novo</button></div><p class="dica">Clique na imagem para ampliar.</p><div id="listaRec">${html(false)}</div>`,
    async (b, _, fim) => { const s = b.dataset;
      if (s.ver) return abrirArquivo(s.ver);
      if ('anx' in s) { const a = s.anx !== '1'; s.anx = a ? '1' : ''; b.textContent = a ? 'Voltar às receitas' : 'Procurar nos Anexos'; $('#listaRec', dlg).innerHTML = (a ? '<p class="dica">O anexo escolhido passa a ser uma receita e sai da aba Anexos.</p>' : '') + html(a); return miniaturas(); }
      if ('nova' in s) { fim(); return abrirForm('receitas', null, { ...(d.pessoa_id ? { pessoa_id: d.pessoa_id } : {}), visibilidade: d.visibilidade }, r => tentar(async () => { await ligarRec(d, r); toast('Receita guardada e ligada à nota.'); })); }
      if (s.usa) { b.disabled = true; await tentar(async () => { await ligarRec(d, D.receitas.find(r => r.id === +s.usa)); fim(); const r = D.receitas.find(x => x.id === +s.usa);
        if (r.pendencias.length || r.pessoa_id !== d.pessoa_id) abrirForm('receitas', r, {}, null, true); toast(r.pendencias.length ? 'Ligada. Agora confira os dados da receita.' : 'Receita e nota ligadas.'); }); b.disabled = false; } });
  const miniaturas = verMiniaturas(dlg);
}
// ---------- o caminho inverso: da receita para a nota ----------
const notaDe = r => ({ receita_id: r.id, pessoa_id: r.pessoa_id, categoria: r.tipo === 'Requisição' ? 'Exame laboratorial' : 'Medicamento', descricao: (r.itens || '').split('\n')[0].slice(0, 80) });
const rotDaNota = d => [codNota(d), d.descricao.slice(0, 50), fmtData(d.data_despesa) || 'sem data', quem(d) || 'sem pessoa', d.valor && fmtR$(d.valor)].filter(Boolean).join(' · ');
const textoNota = d => norm([rotDaNota(d), d.descricao, d.categoria, d.fornecedor, d.comprovante_numero, String(d.valor ?? '').replace('.', ','), d.situacao, d.observacoes].filter(Boolean).join(' '));
function itemNota(d, r) {
  const esta = d.receita_id === r.id, x = !esta && D.receitas.find(y => y.id === d.receita_id);
  return `<div class="item" data-texto="${esc(textoNota(d))}">${mini(d.comprovante_arquivo, codNota(d))}<div class="c"><b>${codNota(d)} · ${esc(d.descricao)}</b> ${x ? `<span class="tag">Já com a ${codRec(x)}</span> ` : ''}${d.situacao === 'A enviar' ? '' : `<span class="tag">${esc(d.situacao)}</span> `}${r.pessoa_id && d.pessoa_id && r.pessoa_id !== d.pessoa_id ? '<span class="tag warn">Outra pessoa</span>' : ''}<small>${fmtData(d.data_despesa) || 'sem data'} · ${esc(quem(d) || 'sem pessoa')}${d.valor ? ' · ' + fmtR$(d.valor) : ''}</small><small>${esc([d.categoria, d.fornecedor, d.comprovante_numero && 'nº ' + d.comprovante_numero].filter(Boolean).join(' · '))}</small></div><div class="a">${esta ? `<button class="btn small" data-solta="${d.id}">Soltar</button>` : `<button class="btn small primary" data-nota="${d.id}">É esta</button>`}</div></div>`;
}
const anexosPara = r => porPeso(D.receitas.filter(a => meu(a) && !naoAnexo(a) && a.arquivo && !notasDe(a).length).map(a => { const [p, dias] = pesoPar({ ...notaDe(r), pessoa_id: a.pessoa_id, data_despesa: a.data_emissao }, r); return [[p + (pareceNota(a) ? 0 : 10), dias], a]; }));
async function sairDeReceitas(r, ent, c, novo) { // o mesmo documento passa para Despesas ou Exames: entra lá primeiro e só então sai daqui
  const x = await gravou(sb.from(ent).insert({ ...novo, [c]: r.arquivo, visibilidade: r.visibilidade }).select().single(), ent, c, r.arquivo);
  try { await apagou('receitas', r.id); } catch (e) { if (!e.incerto) await sb.from(ent).delete().eq('id', x.id); throw e; } return x; // não deixa o documento nos dois lugares; na dúvida, deixa
}
async function anexoViraNota(a, r) {
  await carregar(); if (agora('receitas', a)?.arquivo !== a.arquivo || !agora('receitas', r)) throw mudou(); const n = notaDe(r);
  return sairDeReceitas(a, 'despesas', 'comprovante_arquivo', { ...n, ...notaNova(n, a.arquivo, a), descricao: n.descricao.trim() || a.itens || 'Nota fiscal' });
}
function escolherNotaDe(r) {
  const ja = notasDe(r), html = anexos => { const l = anexos ? anexosPara(r) : ordemNota(r); return achaDoc(l, anexos ? undefined : 'remédio, farmácia, valor, N12…') + l.map(x => anexos ? itemDoc(x, r) : itemNota(x, r)).join('') || vazio(anexos ? 'Nenhum anexo com arquivo.' : 'Nenhuma nota lançada sem receita. Use “+ Foto ou PDF novo”.'); };
  const dlg = janela(ja.length ? 'Notas desta receita' : 'Qual é a nota desta receita?', `<p style="margin:0 0 8px"><b>${esc(tituloRec(r) || r.tipo)}</b><small style="display:block;color:var(--muted)">${codRec(r)} · ${esc(r.tipo)} · ${fmtData(r.data_emissao) || 'sem data'}${quem(r) ? ' · ' + esc(quem(r)) : ''}</small></p>
    ${ja.map(d => itemNota(d, r)).join('')}<div class="linha"${ja.length ? ' style="margin-top:12px"' : ''}>${ver(r.arquivo, rotRec(r))}<button class="btn small" data-anx>Procurar nos Anexos</button><button class="btn small" data-nova>+ Foto ou PDF novo</button></div><p class="dica">${ja.length ? 'Para somar ou trocar, escolha outra abaixo. ' : ''}Clique na imagem para ampliar.</p><div id="listaNota">${html(false)}</div>`,
    async (b, _, fim) => { const s = b.dataset;
      if (s.ver) return abrirArquivo(s.ver); if ('nova' in s) { fim(); return abrirForm('despesas', null, notaDe(r)); }
      if ('anx' in s) { const a = s.anx !== '1'; s.anx = a ? '1' : ''; b.textContent = a ? 'Voltar às notas' : 'Procurar nos Anexos'; $('#listaNota', dlg).innerHTML = (a ? '<p class="dica">O anexo escolhido passa a ser a nota e sai da aba Anexos.</p>' : '') + html(a); return miniaturas(); }
      const d = D.despesas.find(x => x.id === +(s.nota || s.solta)), outra = s.nota && D.receitas.find(x => x.id === d?.receita_id), a = s.usa && D.receitas.find(x => x.id === +s.usa); if (!d && !a) return;
      if (outra && !await confirmar('Passar a nota para esta receita?', `A ${codNota(d)} está com a ${codRec(outra)}${notasDe(outra).length === 1 && outra.ressarcir ? ', que volta a esperar a nota' : ''}. Ela passa para a ${codRec(r)}.`, 'Passar')) return;
      b.disabled = true; await tentar(async () => {
        if (s.solta) { await ok(sb.from('despesas').update({ receita_id: null }).eq('id', d.id).select().single()); await atualizar(); fim(); toast(`${codNota(d)} ficou sem receita.`); const x = agora('receitas', r); if (x) escolherNotaDe(x); return; }
        const guardar = a && dirPadrao && await autorizar(dirPadrao), n = a ? await anexoViraNota(a, r) : d; if (a) await atualizar(); else await ligarRec(d, r); fim();
        const saiu = guardar ? await acertarCodigos([[codigoDoArq({ ent: 'receitas', r: a, c: 'arquivo' }), a.arquivo]]) : '', x = agora('despesas', n); if (x && (a || difPessoa(x))) abrirForm('despesas', x, {}, null, !!a); // pessoas diferentes: a ficha da nota mostra como acertar
        toast((a ? 'Guardada e ligada. Confira o número, a data e o valor.' : 'Receita e nota ligadas.') + saiu); }); b.disabled = false; });
  const miniaturas = verMiniaturas(dlg);
}
function sugestoesNota() { // receita → a nota lançada que mais combina; cada nota só é sugerida para a receita mais provável dela
  const m = new Map(); for (const d of D.despesas) { const s = sugestaoDe(d), a = s && m.get(s.r.id); if (s && (!a || s.iguais > a.iguais || s.iguais === a.iguais && s.dias < a.dias)) m.set(s.r.id, { ...s, d }); } return m;
}
function parDaReceita(r, s) { // as notas desta receita, na linha dela
  if (!meu(r) || !naoAnexo(r)) return ''; const ns = notasDe(r), falta = esperaNota(r); if (!ns.length && !falta && !r.uso_continuo && !pedeNota(r.tipo)) return '';
  return `<div class="linha" style="margin:6px 0">${ns.length ? `<span class="tag ok">${ns.length > 4 ? plural(ns.length, 'nota', 'notas') : (ns.length > 1 ? 'Notas ' : 'Nota ') + ns.map(codNota).join(', ')} ✓</span>` : falta ? '<span class="tag warn">Falta a nota</span>' : ''}<button class="btn small${falta ? ' primary' : ''}" data-notasde="${r.id}">${ns.length ? 'Outra nota' : 'Informar nota'}</button></div>`
    + (falta && s ? `<div class="linha" style="margin:6px 0"><small>Pode ser a ${esc(rotDaNota(s.d))} (${comoSugere(s)}).</small>${ver(s.d.comprovante_arquivo, rotNota(s.d))}<button class="btn small" data-ligar="${s.d.id}|${r.id}">Ligar</button></div>` : '');
}
// ---------- informar ou trocar o arquivo da nota ----------
const nomeNota = d => rotNota(d) === 'Ver nota' ? 'nota' : 'documento';
const PARECE_NOTA = /\bnotas?\b|\bnfs?e?\b|\bnfc\b|danfe|cupom|fiscal|recibo/;
const pareceNota = a => PARECE_NOTA.test(norm(a.itens).replace(/[^a-z0-9]+/g, ' ')), anexosNota = d => { const l = ordemRec(d, D.receitas.filter(r => meu(r) && !naoAnexo(r) && r.arquivo && !notasDe(r).length)); return [...l.filter(pareceNota), ...l.filter(r => !pareceNota(r))]; };
const notaNova = (d, arquivo, anexo) => ({ comprovante_arquivo: arquivo, comprovante_tipo: d.comprovante_tipo || (copart(d) ? null : 'Nota fiscal'), cpf_ok: false, exclusiva_ok: false, servico_ok: false, // documento novo: conferir de novo
  ...(anexo ? { data_despesa: d.data_despesa || anexo.data_emissao || null, pessoa_id: d.pessoa_id || anexo.pessoa_id || null, observacoes: [d.observacoes, 'Documento veio de Anexos: ' + [anexo.itens, anexo.observacoes].filter(Boolean).join(' · ')].filter(Boolean).join('\n') } : {}) });
async function porNota(d, arquivo, anexo) { // nada se perde: a nota anterior vai para Anexos antes de a nova entrar, para continuar achável se a conexão cair no meio. Devolve esse anexo
  await carregar(); d = agora('despesas', d); if (!d || anexo && agora('receitas', anexo)?.arquivo !== arquivo) throw mudou();
  const n = notaNova(d, arquivo, anexo), antes = Object.fromEntries(Object.keys(n).map(k => [k, d[k] ?? null])), de = d.comprovante_arquivo;
  const velha = de ? await gravou(sb.from('receitas').insert({ tipo: 'Anexo', pessoa_id: d.pessoa_id, visibilidade: d.visibilidade, data_emissao: d.data_despesa, itens: d.descricao + ', nota anterior', arquivo: de }).select().single(), 'receitas', 'arquivo', de) : null;
  try {
    await gravou(sb.from('despesas').update(n).eq('id', d.id).select().single(), 'despesas', 'comprovante_arquivo', arquivo, d.id);
    if (anexo) await apagou('receitas', anexo.id);
  } catch (e) { if (!e.incerto && !(await sb.from('despesas').update(antes).eq('id', d.id)).error && velha) await sb.from('receitas').delete().eq('id', velha.id); throw e; } // a anterior só sai de Anexos depois de voltar para a despesa
  return velha;
}
function escolherNota(d) {
  const n = nomeNota(d), l = anexosNota(d), troca = !!d.comprovante_arquivo, art = n === 'nota' ? 'a' : 'o';
  const dlg = janela(troca ? `Trocar ${art} ${n}` : n === 'nota' ? 'Qual é a nota desta despesa?' : 'Qual é o documento desta despesa?', `${cabDoc(d)}${['Enviada', 'Aprovada'].includes(d.situacao) ? '<div class="aviso">Este pedido já foi enviado ao Salus. Trocar aqui não muda o que está lá.</div>' : ''}
    <div class="linha">${troca ? ver(d.comprovante_arquivo, `Ver ${art} atual`) : ''}<button class="btn small foto" data-pega="1">Tirar foto</button><button class="btn small" data-pega>+ Foto ou PDF novo</button><input type="file" class="hidden" accept="application/pdf,image/*" tabindex="-1" aria-hidden="true"></div>
    <p class="dica">${troca ? `${art.toUpperCase()} ${n} atual vai para Anexos; nada é apagado. ` : ''}Ou escolha entre os Anexos abaixo: o escolhido sai de lá e fica nesta despesa.</p><div>${achaDoc(l) + l.map(r => itemDoc(r, d)).join('') || vazio('Nenhum anexo com arquivo.')}</div>`,
    async (b, _, fim) => { const s = b.dataset; if (s.ver) return abrirArquivo(s.ver);
      if ('pega' in s) { inp.toggleAttribute('capture', false); if (s.pega) inp.setAttribute('capture', 'environment'); return inp.click(); }
      if (s.usa) { const a = l.find(r => r.id === +s.usa); b.disabled = true; await tentar(async () => { const guardar = dirPadrao && await autorizar(dirPadrao), velha = await porNota(d, a.arquivo, a); await pronto(fim, null, guardar ? [velha && [codNota(d), velha.arquivo], [codigoDoArq({ ent: 'receitas', r: a, c: 'arquivo' }), a.arquivo]].filter(Boolean) : []); }); b.disabled = false; } });
  const inp = $('input[type=file]', dlg), pronto = async (fim, novo, nomes) => { fim(); await atualizar(); const saiu = await acertarCodigos(nomes), onde = (novo ? ' ' + await guardarNovos([novo]) : '') + saiu, x = D.despesas.find(y => y.id === d.id); if (x) abrirForm('despesas', x, {}, null, true); toast('Guardado. Confira o número, a data e o valor.' + onde); };
  let indo = false; pegarComOrigem(inp); inp.onchange = e => { const org = origemDe(inp, e); const f0 = inp.files[0]; if (!f0 || indo) return; indo = true; tentar(async () => { try {
    const f = await reduzirFoto(f0); if (f.size > 10485760) throw new Error('O arquivo passa de 10 MB.'); if (!/^(application\/pdf|image\/(jpeg|png|webp|heic))$/.test(f.type)) throw new Error('Use uma foto ou um PDF.');
    const guardar = await liberarOrigens([org]), p = `${eu}/${crypto.randomUUID()}.${(f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)}`; await ok(sb.storage.from('documentos').upload(p, f, { contentType: f.type }));
    let velha; try { velha = await porNota(d, p); } catch (e) { if (!e.incerto) await sb.storage.from('documentos').remove([p]); throw e; }
    await pronto(() => { dlg.close(); dlg.remove(); }, guardar && [p, org], guardar && velha ? [[codNota(d), velha.arquivo, org.f]] : []); } finally { indo = false; inp.value = ''; } }); };
  verMiniaturas(dlg);
}
// receita e nota de pessoas diferentes: um clique acerta a que está errada
const difPessoa = d => { const r = D.receitas.find(x => x.id === d.receita_id); return r && meu(d) && meu(r) && pessoa(r.pessoa_id) && pessoa(d.pessoa_id) && r.pessoa_id !== d.pessoa_id ? r : null; };
const acertaPessoa = d => { const r = difPessoa(d); if (!r) return ''; const a = esc(pessoa(r.pessoa_id).nome), b = esc(pessoa(d.pessoa_id).nome);
  return `<div class="linha" data-dif style="margin:6px 0"><small>A receita está para ${a} e a nota, para ${b}.</small><button type="button" class="btn small" data-passa="rec|${d.id}">Passar a receita para ${b}</button><button type="button" class="btn small" data-passa="nota|${d.id}">Passar a nota para ${a}</button></div>`; };
async function passarPessoa(qual, d) {
  const r = difPessoa(d); if (!r) return; const p = qual === 'rec' ? d.pessoa_id : r.pessoa_id;
  await ok((qual === 'rec' ? sb.from('receitas').update({ pessoa_id: p }).eq('id', r.id) : sb.from('despesas').update({ pessoa_id: p, cpf_ok: false }).eq('id', d.id)).select().single()); // na nota, o CPF é conferido de novo
  await atualizar(); toast(`${qual === 'rec' ? 'Receita' : 'Nota'} passada para ${pessoa(p).nome}.`);
}
function parDaNota(d) { // as duas metades do conjunto no cartão da despesa
  if (!meu(d) || d.situacao === 'Não pedir' || jaFoi(d)) return ''; const r = D.receitas.find(x => x.id === d.receita_id), cobra = pedidas().includes(d), s = cobra && sugestaoDe(d), falta = t => cobra ? `<span class="tag warn">${t}</span>` : ''; // aprovada ou paga: o que faltou não é mais cobrado
  return `<div class="linha" style="margin:6px 0 0">${d.receita_id ? `<span class="tag ok">Receita ${r ? codRec(r) : ''} ✓</span>` : precisaRec(d) ? falta('Falta a receita') : ''}${d.comprovante_arquivo ? '<span class="tag ok">Nota ✓</span>' : falta('Falta a nota')}${cobra && podeRec(d) ? `<button class="btn small${precisaRec(d) && !d.receita_id ? ' primary' : ''}" data-escrec="${d.id}">${d.receita_id ? 'Trocar receita' : precisaRec(d) ? 'Informar receita' : 'Informar guia'}</button>` : ''}${cobra && r && meu(r) && r.pendencias.length ? `<button class="btn small primary" data-abrir="receitas:${r.id}">Completar receita</button>` : ''}${cobra ? `<button class="btn small${d.comprovante_arquivo ? '' : ' primary'}" data-escnota="${d.id}">${d.comprovante_arquivo ? 'Trocar' : 'Informar'} ${nomeNota(d)}</button>` : ''}</div>`
    + (s ? `<div class="linha" style="margin:6px 0 0"><small>Pode ser a ${esc(rotReceita(s.r))} (${comoSugere(s)}).</small>${ver(s.r.arquivo, 'Ver receita')}<button class="btn small" data-ligar="${d.id}|${s.r.id}">Ligar</button></div>` : '') + (cobra ? acertaPessoa(d) : '');
}
const comPend = () => pedidas().filter(d => d.pendencias.length), totalPend = () => comPend().length + semNota().length; // um número só na aba, no Início e em Ressarcimento: a receita sem nota também é pendência; a pendência da receita que já tem nota aparece na nota
const semDespesa = () => D.agenda.filter(a => meu(a) && a.situacao !== 'Cancelado' && a.tipo !== 'Outro' && new Date(a.inicio) < new Date() && isoLocal(new Date(a.inicio)) >= '2026-10-01' && !D.despesas.some(d => d.agenda_id === a.id));
const CATEG = { Consulta: 'Consulta médica', Retorno: 'Consulta médica', Psicoterapia: 'Psicoterapia', Exame: 'Exame laboratorial', Vacina: 'Vacina', Procedimento: 'Procedimento ambulatorial' };
// ---------- atalhos da tela inicial ----------
// cada um: nome, desenho, o que faz e, se tiver, o número que aparece em cima do ícone
const ATALHOS = {
  tomar: ['Tomar remédio', '<path d="m10.5 20.5 10-10a5 5 0 0 0-7-7l-10 10a5 5 0 0 0 7 7z"/><path d="m8.5 8.5 7 7"/>', () => ir('remedios'), () => dosesHoje().filter(x => !x.d && cuido(x.m)).length],
  compromisso: ['Marcar consulta', '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M12 12v6M9 15h6"/>', () => novo('agenda')],
  despesa: ['Lançar despesa', '<path d="M5 3v18l2.5-1.5L10 21l2-1.5L14 21l2.5-1.5L19 21V3l-2.5 1.5L14 3l-2 1.5L10 3 7.5 4.5z"/><path d="M9 9h6M9 13h6"/>', () => novo('despesas')],
  pendencias: ['Ver pendências', '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.01"/>', () => ir('ressarcimento', { sub: 'despesas', filtro: 'pend' }), () => totalPend()],
  medicao: ['Anotar medição', '<path d="M3 12h4l3-7 4 14 3-7h4"/>', () => novo('medicoes')],
  exame: ['Guardar exame', '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 15h9"/>', () => novo('exames')],
  receita: ['Guardar receita', '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 2h6v4H9zM9 11h6M9 15h4"/>', () => novo('receitas')],
  agenda: ['Ver agenda', '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M8 13h2M14 13h2M8 17h2"/>', () => ir('agenda')],
  evolucao: ['Evolução dos exames', '<path d="M4 4v16h16"/><path d="m7 15 4-5 3 3 5-7"/>', () => ir('exames', { subEx: 'evolucao' })],
  vera: ['Prompt Vera Health', '<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/><path d="M13 9v6M10 12h6"/>', () => abrirVera()],
  comprar: ['Remédios acabando', '<path d="M3 4h2l2.5 11h10L20 7H6"/><circle cx="9" cy="19" r="1.5"/><circle cx="16" cy="19" r="1.5"/>', () => ir('remedios'), () => acabando().length],
  remedio: ['Cadastrar remédio', '<rect x="6" y="8" width="12" height="13" rx="2"/><path d="M8 3h8v5H8zM12 12v5M9.5 14.5h5"/>', () => novo('medicamentos')],
  prontas: ['Prontas para o Salus', '<path d="m21 3-9 18-3-8-7-4z"/><path d="m9 13 5-5"/>', () => ir('ressarcimento', { sub: 'despesas', filtro: 'prontas' }), () => pedidas().filter(d => d.situacao === 'A enviar' && !d.pendencias.length).length],
  salus: ['Conferir com o Salus', '<path d="M4 7h13l-3-3M20 17H7l3 3"/>', () => ir('ressarcimento', { sub: 'salus' })],
  resumo: ['Resumo do ano', '<path d="M4 21V10M10 21V4M16 21v-8M21 21H3"/>', () => ir('ressarcimento', { sub: 'resumo' })],
  carga: ['Conferir pasta', '<path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="m9 13.5 2 2 4-4"/>', () => ir('carga')],
  copia: ['Baixar cópia', '<path d="M12 3v11M7.5 10l4.5 4.5 4.5-4.5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>', () => abrirCopia()],
  anexos: ['Ver anexos', '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4L14.5 7"/>', () => ir('anexos')],
  ficha: ['Ver fichas', '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', () => ir('fichas')],
};
const PADRAO = ['tomar', 'compromisso', 'medicao', 'despesa', 'pendencias', 'exame'];
const icone = k => `<span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24">${ATALHOS[k][1]}</svg></span>`;
const meusAtalhos = () => (D.perfis.find(p => p.id === eu)?.atalhos ?? PADRAO).filter(k => Object.hasOwn(ATALHOS, k));
const listaQuem = () => [['', 'Todos'], ...(casal() || criancas().length ? [['eu', 'Meus']] : []), ...(casal() ? [['par', `De ${nomePar()}`]] : []), ...criancas().map(p => [String(p.id), p.nome])];
const chipsQuem = () => { const l = listaQuem(); return l.length > 1 ? chips(l, V.quem, 'quem') : ''; };
const doQuem = r => !V.quem || (V.quem === 'eu' ? meu(r) && !crianca(r) : V.quem === 'par' ? !meu(r) && !crianca(r) : r.pessoa_id === +V.quem);
function ir(a, v = {}) { aba = a; V.busca = V.buscaTudo = ''; $('#busca').value = ''; Object.assign(V, v); desenhar(); scrollTo(0, 0); }
function novo(ent) {
  if (ent === 'anexo') return abrirForm('receitas', null, { tipo: 'Anexo', pessoa_id: D.pessoas.find(meu)?.id });
  if (ent === 'crianca') return abrirForm('pessoas', null, { parentesco: 'Filho(a)', crianca: true, visibilidade: casal() ? 'casal' : 'eu' });
  const p = {}; let dela = null; const da = id => { const x = pessoa(+id); if (!x) return; if (meu(x) || (x.crianca && CUIDA.includes(ent))) { p.pessoa_id = +id; dela = null; } else { p.pessoa_id = null; dela = x.crianca ? x : null; } }; // em branco: melhor escolher que gravar na pessoa errada
  if (ent !== 'pessoas' && aba !== 'ressarcimento') da(V.quem);
  if (ent === 'agenda' && aba === 'agenda') p.inicio = V.dia + 'T09:00';
  if (ent === 'medicoes') { p.tipo = V.tipoMed; da(V.pessoaMed); } if (ent === 'exames') da(V.pessoaEx);
  abrirForm(ent, null, p); if (dela) toast(`Exames, receitas e despesas de ${dela.nome} são lançados no login de ${nomePar()}.`);
}
const gradeAtalhos = () => `<div class="atalhos">${meusAtalhos().map(k => { const n = ATALHOS[k][3]?.(); return `<button class="atalho" data-atalho="${k}">${icone(k)}${n ? `<span class="conta">${n}</span>` : ''}<span>${ATALHOS[k][0]}</span></button>`; }).join('')}</div>
  <div class="linha"><span class="sp"></span><button class="btn small" data-copia>Baixar cópia</button><button class="btn small" data-personalizar>Personalizar atalhos</button></div>`;
function abrirAtalhos() {
  let l = meusAtalhos();
  const corpo = () => `<p class="dica">Escolha o que aparece na tela inicial e em que ordem. Vale só para você.</p>${l.map((k, i) => `<div class="item" style="align-items:center">${icone(k)}<div class="c"><b>${ATALHOS[k][0]}</b></div><div class="a" style="width:auto;flex-wrap:nowrap"><button class="btn small" data-sobe="${k}" aria-label="Subir ${ATALHOS[k][0]}"${i ? '' : ' disabled'}>↑</button><button class="btn small" data-desce="${k}" aria-label="Descer ${ATALHOS[k][0]}"${i < l.length - 1 ? '' : ' disabled'}>↓</button><button class="btn small" data-tira="${k}">Tirar</button></div></div>`).join('') || vazio('Nenhum atalho escolhido.')}
    <h3 style="margin:18px 0 4px;font-size:15px">Disponíveis</h3>${Object.keys(ATALHOS).filter(k => !l.includes(k)).map(k => `<div class="item" style="align-items:center">${icone(k)}<div class="c">${ATALHOS[k][0]}</div><div class="a" style="width:auto"><button class="btn small" data-poe="${k}">Incluir</button></div></div>`).join('') || vazio('Todos já estão na tela inicial.')}`;
  const d = janela('Personalizar atalhos', corpo(), async (b, _, fim) => {
    const s = b.dataset, k = s.sobe || s.desce || s.tira || s.poe, i = l.indexOf(k);
    if ('salvar' in s) { b.disabled = true; await tentar(async () => { await ok(sb.from('perfis').update({ atalhos: l }).eq('id', eu).select().single()); fim(); await atualizar(); toast('Atalhos salvos.'); }); b.disabled = false; return; }
    if ('padrao' in s) l = [...PADRAO]; else if (s.poe) l.push(k); else if (s.tira) l.splice(i, 1); else { const j = i + (s.sobe ? -1 : 1); [l[i], l[j]] = [l[j], l[i]]; }
    const c = $('.dbody', d), y = c.scrollTop; c.innerHTML = corpo(); c.scrollTop = y;
    const bs = k ? $$('button', c).filter(x => [x.dataset.sobe, x.dataset.desce, x.dataset.tira, x.dataset.poe].includes(k) && !x.disabled) : []; // mantém o foco no mesmo atalho
    (bs.find(x => (s.sobe && x.dataset.sobe) || (s.desce && x.dataset.desce)) || bs[0])?.focus();
  });
  d.insertAdjacentHTML('beforeend', '<div class="dfoot"><button class="btn" data-padrao>Voltar ao padrão</button><div class="sp"></div><button class="btn primary" data-salvar>Salvar</button></div>');
}
function desenhar() {
  if (!listaQuem().some(([k]) => k === V.quem)) V.quem = '';
  const n = totalPend(), conv = convites().length;
  $('#abas').innerHTML = ABAS.map(([k, r]) => `<button data-aba="${k}" class="${k === aba && !V.busca ? 'on' : ''}"${k === aba && !V.busca ? ' aria-current="page"' : ''}>${r}${k === 'ressarcimento' && n ? `<span class="selo" title="Com pendência">${n}</span>` : ''}</button>`).join('');
  $('#btnCasal').textContent = casal() ? `Casal: ${nomePar()}` : conv ? 'Casal (convite)' : 'Casal';
  if (V.busca) { $('#tela').innerHTML = telaBusca(); return porMinis($('#tela')); }
  $('#tela').innerHTML = TELAS[aba](); depois[aba]?.(); porMinis($('#tela'));
}
const itemAgenda = a => `<div class="item"><div class="c"><button class="abre" data-abrir="agenda:${a.id}">${esc(a.titulo)}</button> ${tagVis(a)} ${a.situacao === 'Cancelado' ? '<span class="tag">Cancelado</span>' : a.situacao === 'Realizado' ? '<span class="tag ok">Realizado</span>' : ''}
  <small>${esc(a.tipo)} · ${fmtDH(a.inicio)}${quem(a) ? ' · ' + esc(quem(a)) : ''}${a.local ? ' · ' + esc(a.local) : ''}</small></div></div>`;
const vale = (m, d) => m.ativo && (!m.inicio || m.inicio <= d) && (!m.fim || m.fim >= d) && (!m.dias_semana.length || m.dias_semana.includes(new Date(d + 'T12:00').getDay()));
const dosesHoje = () => D.medicamentos.filter(m => vale(m, hoje())).flatMap(m => m.horarios.map(h => ({ m, h, d: D.doses.find(x => x.medicamento_id === m.id && x.data === hoje() && x.horario === h) }))).sort((a, b) => a.h.localeCompare(b.h));
const itemDose = ({ m, h, d }) => `<div class="item"><div class="c"><b>${esc(h)}</b> · ${esc(m.nome)} ${m.dose ? `<span class="dica">${esc(m.dose)}</span>` : ''} ${tagVis(m)}<small>${esc(quem(m))}</small></div><div class="a">${d ? `<span class="tag ${d.situacao === 'Tomei' ? 'ok' : ''}">${d.situacao === 'Tomei' ? 'Tomado' : 'Pulado'}</span>${cuido(m) ? `<button class="btn small" data-desfaz="${d.id}">Desfazer</button>` : ''}`
  : cuido(m) ? `<button class="btn small primary" data-dose="${m.id}|${esc(h)}|Tomei">${crianca(m) ? 'Tomou' : 'Tomei'}</button><button class="btn small" data-dose="${m.id}|${esc(h)}|Pulei">${crianca(m) ? 'Pulou' : 'Pulei'}</button>` : '<span class="tag">Pendente</span>'}</div></div>`;
const restam = m => { if (m.estoque == null || !m.horarios.length) return null; const dia = m.qtd_por_dose * m.horarios.length * (m.dias_semana.length ? m.dias_semana.length / 7 : 1); return Math.max(0, Math.floor(m.estoque / dia)); };
const acabando = () => D.medicamentos.filter(m => cuido(m) && m.ativo && restam(m) != null && restam(m) <= m.alerta_dias);
const vazio = t => `<div class="vazio">${t}</div>`;
const chips = (lista, atual, attr) => `<div class="chips">${lista.map(([k, r]) => `<button class="chip${k === atual ? ' on' : ''}" aria-pressed="${k === atual}" data-${attr}="${esc(k)}">${esc(r)}</button>`).join('')}</div>`;
const selPessoa = (idc, v) => { const ps = D.pessoas; return ps.length > 1 ? `<select id="${idc}" aria-label="Pessoa">${optar(ps.map(p => [p.id, p.nome]), v)}</select>` : ''; };

function avisoPrazo() {
  const l = pedidas().filter(d => ['A enviar', 'Devolvida'].includes(d.situacao) && d.prazo && diasAte(d.prazo) >= 0).sort((a, b) => a.prazo.localeCompare(b.prazo));
  if (!l.length) return ''; const n = diasAte(l[0].prazo), q = l.filter(d => d.prazo === l[0].prazo);
  return `<div class="aviso${n > 60 ? ' info' : ''}"><b>${plural(q.length, 'despesa', 'despesas')} de ${Number(l[0].prazo.slice(0, 4)) - 1} a enviar ao Salus até ${fmtData(l[0].prazo)}</b> (${n === 0 ? 'é hoje' : 'faltam ' + plural(n, 'dia', 'dias')}). Total: ${fmtR$(q.reduce((s, d) => s + Number(d.valor || 0), 0))}.</div>`;
}
// linhas usadas em Receitas, Anexos e Despesas
const pd = r => r.pendencias.length || r.avisos?.length ? `<details class="pd"><summary>${r.pendencias.length ? plural(r.pendencias.length, 'pendência', 'pendências') : 'Aviso'}</summary>${listaPend(r)}</details>` : '';
const ver = (p, r) => p ? `<button class="btn small" data-ver="${esc(p)}">${r}</button>` : '', editar = (ent, r) => `<button class="btn small${r.pendencias.length ? ' primary' : ''}" data-abrir="${ent}:${r.id}">${r.pendencias.length ? 'Completar' : 'Alterar'}</button>`; // só para o dono: o arquivo não abre para mais ninguém
// o botão diz o que vai abrir; despesa e receita ligadas mostram as duas metades
const rotNota = d => copart(d) || ['Receita Saúde', 'Boleto ou extrato'].includes(d.comprovante_tipo) ? 'Ver documento' : 'Ver nota', rotRec = r => ({ Receita: 'Ver receita', Requisição: 'Ver requisição', Laudo: 'Ver laudo' })[r.tipo] || 'Ver documento';
const verDesp = d => { const r = D.receitas.find(x => x.id === d.receita_id); return ver(d.comprovante_arquivo, rotNota(d)) + (r && meu(r) ? ver(r.arquivo, rotRec(r)) : '') + ver(d.pagamento_arquivo, 'Ver pagamento'); };
const verRec = r => { const l = notasDe(r); return ver(r.arquivo, rotRec(r)) + l.map(d => ver(d.comprovante_arquivo, rotNota(d) + (l.length > 1 && d.data_despesa ? ' de ' + fmtData(d.data_despesa) : ''))).join(''); };
const TIT = { despesas: 'descricao', exames: 'titulo', receitas: 'itens' }; // na receita, "itens" é o que foi prescrito: só o anexo entra aqui
const foraDoPadrao = () => Object.keys(TIT).flatMap(ent => D[ent].filter(r => meu(r) && (ent !== 'receitas' || !naoAnexo(r)) && r[TIT[ent]]).map(r => ({ ent, r, novo: descPadrao(ent, r) })).filter(x => x.novo !== x.r[TIT[x.ent]]));
const btDesc = () => { const n = foraDoPadrao().length; return n ? `<div class="linha"><button class="btn small" data-descricoes>Padronizar descrições (${n})</button></div>` : ''; };
function padronizarDescricoes() {
  const l = foraDoPadrao().slice(0, 100); if (!l.length) return toast('As descrições já estão no padrão.');
  janela('Padronizar descrições', `<p style="margin-top:0">Confira as sugestões. Dá para corrigir o texto ou desmarcar.</p><p class="dica">A descrição diz só o que é, como "Vacina da gripe". Data, tipo e pessoa já aparecem na linha de baixo e entram sozinhos no nome do arquivo.</p>
    ${l.map((x, i) => `<div class="item"><input type="checkbox" data-d="${i}" checked aria-label="Trocar ${esc(x.r[TIT[x.ent]])}"><div class="c f"><small style="overflow-wrap:anywhere">${codigoDe(x.ent, x.r)} · ${esc(x.r[TIT[x.ent]])}</small><input data-nova="${i}" aria-label="Descrição nova" maxlength="150" value="${esc(x.novo)}"></div></div>`).join('')}
    <div class="linha" style="margin:0"><span class="sp"></span><button class="btn primary" type="button" data-salvar-desc>Salvar</button></div>`, async (b, d, fim) => {
      if (!('salvarDesc' in b.dataset)) return; const v = l.map((x, i) => ({ ...x, novo: $(`[data-nova="${i}"]`, d).value.trim(), sim: $(`[data-d="${i}"]`, d).checked })).filter(x => x.sim);
      if (!v.length) return toast('Marque pelo menos uma.'); if (v.some(x => !x.novo)) return toast('Há uma descrição em branco.');
      b.disabled = true; await tentar(async () => { try { for (const x of v) await ok(sb.from(x.ent).update({ [TIT[x.ent]]: x.novo }).eq('id', x.r.id).select().single()); fim(); toast(`${plural(v.length, 'descrição trocada', 'descrições trocadas')}.`); } finally { await atualizar(); } }); b.disabled = false; });
}
// ---------- tipo e nome: acerta, na própria lista, o que a leitura errou, com o mesmo arquivo ----------
const TIPOS_DOC = ['Receita', 'Requisição', 'Laudo', ['exames', 'Exame (resultado)'], ['despesas', 'Nota ou recibo'], ['Anexo', 'Anexo (qualquer outro documento)']], descDoc = r => naoAnexo(r) ? linhaDoc(r) : (r.itens || '').trim().replace(/\s*[\r\n]+\s*/g, ' ');
function textosDoc(r, tipo, desc) { // a descrição nova sem perder o que foi lido no documento: na receita e no pedido, entra antes do que foi prescrito (ou completa a linha); no laudo, é a linha "Laudo: ..."; nos outros, é o texto todo, e o resto vai para as observações
  const t = desc.trim(), { itens, observacoes } = r; if (tipo === r.tipo && t === descDoc(r)) return { itens, observacoes };
  const ls = (itens || '').split('\n').map(x => x.trim()).filter(x => x && !(r.tipo === 'Laudo' && ROT_LAUDO.test(x))), une = (...l) => l.filter(Boolean).join('\n') || null, lido = r.tipo === 'Laudo' ? une(...ls) : itens, falta = d => ls.filter(x => !d.includes(x));
  if (tipo === 'Laudo') return { itens: t ? une('Laudo: ' + t, ...falta(t)) : lido, observacoes };
  if (pedeNota(tipo)) return { itens: !t || t === linhaDoc({ tipo, itens: lido }) ? lido : une(t, ...falta(t)), observacoes };
  const d = t || tituloRec(r), resto = r.tipo === tipo ? [] : falta(d); return { itens: d || null, observacoes: une(observacoes, resto.length && 'Estava escrito: ' + resto.join(' · ')) };
}
async function mudarDoc(r, v) { // v: { tipo, pessoa_id, data, desc }. Devolve [registro, tabela para onde foi, o que dizer da pasta]
  const ent = ['exames', 'despesas'].includes(v.tipo) && v.tipo, guardar = r.arquivo && dirPadrao && await autorizar(dirPadrao), cod = codigoDoArq({ ent: 'receitas', r, c: 'arquivo' });
  await carregar(); const x = agora('receitas', r); if (!x || x.arquivo !== r.arquivo || x.atualizado_em !== r.atualizado_em) throw mudou(); const ns = notasDe(x);
  if (ns.length && (ent || v.tipo === 'Anexo')) throw new Error(`${ns.map(codNota).join(', ')} ${ns.length > 1 ? 'usam' : 'usa'} este documento como receita. Solte antes, em “Outra nota”.`);
  const { itens, observacoes } = textosDoc(x, v.tipo, v.desc), pessoa_id = +v.pessoa_id || null, data = v.data || null, quemFez = [x.profissional, x.registro].filter(Boolean).join(' · ');
  const y = ent === 'exames' ? await sairDeReceitas(x, ent, 'arquivo', { titulo: itens, tipo: IMAGEM.test(norm(itens)) ? 'Imagem' : 'Laboratorial', data, pessoa_id, profissional: x.profissional, observacoes })
    : ent ? await sairDeReceitas(x, ent, 'comprovante_arquivo', { categoria: 'Medicamento', descricao: itens || 'Nota fiscal', data_despesa: data, pessoa_id, comprovante_tipo: 'Nota fiscal', observacoes: [observacoes, quemFez && 'Profissional: ' + quemFez].filter(Boolean).join('\n') || null })
    : await ok(sb.from('receitas').update({ tipo: v.tipo, pessoa_id, data_emissao: data, itens, observacoes, ...(v.tipo === x.tipo ? {} : { grupo: null, ressarcir: pedeNota(v.tipo) }) }).eq('id', x.id).select().single());
  await atualizar(); return [y, ent, guardar ? await acertarCodigos([[cod, x.arquivo, null, true]]) : ''];
}
function tipoENome(r) {
  const campo = (n, rot, h, cls = 'f') => `<div class="${cls}"><label for="tn_${n}">${rot}</label>${h}</div>`, ext = /\.[a-z0-9]{2,5}$/i.exec(r.arquivo || '')?.[0] || '';
  const d = janela('Tipo e nome', `<div class="linha">${mini(r.arquivo, codRec(r))}${ver(r.arquivo, 'Ver documento')}</div><form class="grid" autocomplete="off" novalidate>${campo('tipo', 'O que é', `<select id="tn_tipo" name="tipo">${optar(TIPOS_DOC, r.tipo)}</select>`)}
    ${campo('pessoa_id', 'Para quem é', `<select id="tn_pessoa_id" name="pessoa_id">${optar([['', '— escolha —'], ...D.pessoas.filter(meu).map(p => [p.id, p.nome])], r.pessoa_id)}</select>`)}${campo('data', 'Data do documento', `<input id="tn_data" name="data" type="date" value="${esc(r.data_emissao || '')}">`)}
    ${campo('desc', 'Descrição', `<input id="tn_desc" name="desc" maxlength="150" placeholder="Diga só o que é. Ex.: Ecografia do ombro" value="${esc(descDoc(r))}">`, 'f full')}</form><p class="dica" data-nome role="status"></p><div class="linha" style="margin:0"><span class="sp"></span><button class="btn primary" type="button" data-muda>Salvar</button></div>`, async (b, _, fim) => {
      if (b.dataset.ver) return abrirArquivo(b.dataset.ver); if (!('muda' in b.dataset)) return; const v = ler();
      if ($('[name=data]', f).validity.badInput || v.data && !/^(19|20)\d\d-/.test(v.data)) return toast('Data incompleta ou inválida.'); if (v.tipo === 'exames' && !(v.data && v.pessoa_id && v.desc.trim())) return toast('Para virar exame, informe a pessoa, a data e a descrição.');
      b.disabled = true; await tentar(async () => { const [y, ent, saiu] = await mudarDoc(r, v), x = ent && agora(ent, y); fim(); if (x) abrirForm(ent, x, {}, null, true); toast((ent === 'exames' ? 'Passou para Exames. Confira a ficha.' : ent ? 'Passou para Despesas. Confira o número, a data e o valor.' : 'Salvo.') + saiu); }); b.disabled = false; });
  const f = $('form', d), ler = () => Object.fromEntries(new FormData(f)), mostra = () => { const v = ler(), muda = v.tipo !== r.tipo, n = ['exames', 'despesas'].includes(v.tipo) ? '' : nomeDoReg('receitas', { ...r, tipo: v.tipo, grupo: muda ? null : r.grupo, pessoa_id: +v.pessoa_id || null, data_emissao: v.data, ...textosDoc(r, v.tipo, v.desc) });
    $('[data-nome]', d).textContent = v.tipo === 'exames' ? 'Vai para a aba Exames, com o mesmo arquivo e um código novo (E).' : v.tipo === 'despesas' ? 'Vai para Despesas, com o mesmo arquivo e um código novo (N).'
      : [muda && (v.tipo === 'Anexo' ? 'Vai para a aba Anexos.' : !naoAnexo(r) && 'Vai para Ressarcimento, em Receitas.'), muda && pedeNota(v.tipo) && !pedeNota(r.tipo) && 'Fica esperando a nota.', n ? `Nome do arquivo: ${n}${ext}` : 'Para formar o nome do arquivo, informe a data e a pessoa.'].filter(Boolean).join(' '); };
  f.addEventListener('input', mostra); f.onsubmit = e => e.preventDefault(); mostra(); porMinis(d);
}
function listaReceitas(l, nada) {
  const sug = l.some(esperaNota) ? sugestoesNota() : new Map(); return `<div class="painel">${l.map(r => `<div class="item">${meu(r) ? mini(r.arquivo, codRec(r)) : ''}<div class="c"><button class="abre" data-abrir="receitas:${r.id}">${esc((naoAnexo(r) ? tituloRec(r) : r.itens) || r.tipo)}</button> ${tagVis(r)} ${r.pendencias.length || !naoAnexo(r) ? '' : '<span class="tag ok">Completa</span>'}${meu(r) ? ` <span class="tag">${codRec(r)}</span>` : ''}${legenda('receitas', r, `${esc(r.tipo)} de ${fmtData(r.data_emissao) || 'data não informada'}${r.profissional ? ' · ' + esc(r.profissional) : ''}${quem(r) ? ' · ' + esc(quem(r)) : ''}`, esc(r.profissional || ''))}${parDaReceita(r, sug.get(r.id))}
      ${r.valida_ate ? `<span class="tag ${r.valida_ate < hoje() ? '' : r.uso_continuo && diasAte(r.valida_ate) <= 30 ? 'warn' : 'info'}">${r.valida_ate < hoje() ? 'Não serve mais para novas compras' : 'Compre remédios até ' + fmtData(r.valida_ate)}</span>` : ''}${pd(r)}</div>${meu(r) ? `<div class="a">${verRec(r)}${editar('receitas', r)}<button class="btn small" data-tipo="${r.id}">Tipo e nome</button>${btExcluir('receitas', r)}</div>` : ''}</div>`).join('') || vazio(nada)}</div>`;
}
// ---------- pesquisa ----------
// procura em todos os campos de texto, sem diferenciar maiúscula nem acento; precisa ter todas as palavras
const BUSCA = [['pessoas', 'Fichas', 'nome'], ['exames', 'Exames', 'titulo', 'data'], ['receitas', 'Receitas e laudos', 'itens', 'data_emissao', naoAnexo], ['receitas', 'Anexos', 'itens', 'data_emissao', r => !naoAnexo(r)], ['despesas', 'Despesas', 'descricao', 'data_despesa'],
  ['agenda', 'Agenda', 'titulo', 'inicio'], ['medicamentos', 'Remédios', 'nome'], ['medicoes', 'Medições', 'tipo', 'medido_em']];
const palavras = q => norm(String(q).replace(/^\s*(?:sem receita )?(?:r\d{2,} )?([rnea]\d{2,}) - .*$/i, '$1')).split(' ').filter(Boolean), // nome de arquivo colado: vale o código
   combina = (grupo, campos, ps) => { const t = norm(grupo + ' | ' + campos.map(c => `${c[1]} ${c[2] || ''}`).join(' | ')); return ps.every(p => t.includes(p)); };
function camposBusca(ent, r) { // [nome do campo, texto mostrado, outra forma de escrever]
  const l = ENT[ent].campos.filter(k => k.c && !['file', 'vis', 'check'].includes(k.t) && k.c !== '_res' && k.c !== 'grupo').map(k => /R\$/.test(k.r) && r[k.c] != null ? [k.r, fmtR$(r[k.c]), exato(r[k.c])] : [k.r, celula(k, r, new Map())]);
  l.push(['Código', codigoDe(ent, r)]);
  if (ent === 'receitas' && !naoAnexo(r)) l.push(['Tipo do anexo', GRUPOS_ANEXO.find(g => g[0] === grupoAnexo(r))[1]]);
  if (ent === 'exames') D.resultados.forEach(x => { if (x.exame_id === r.id) l.push(['Resultado', linhaRes(x)]); });
  return l.filter(c => String(c[1] ?? '').trim());
}
function buscar(q) {
  const ps = palavras(q); if (!ps.length) return [];
  const gs = BUSCA.map(([ent, nome, tit, data, so]) => ({ ent, nome, itens: D[ent].filter(r => !so || so(r)).map(r => ({ r, campos: camposBusca(ent, r), titulo: r[tit] || r.tipo || 'Sem descrição', data: r[data] })).filter(x => combina(nome, x.campos, ps)) }));
  gs.push({ ent: 'carga', nome: 'Carga inicial, ainda não lançados', itens: CG.docs.map((r, i) => ({ r, i, titulo: r.onde, data: r.c.data, campos: [['Arquivo', r.onde], ['Tipo', r.tipo], ['Para quem', pessoa(+r.c.pessoa_id)?.nome], ...Object.entries(r.c).filter(([k, v]) => typeof v === 'string' && !['pessoa_id', 'grupo', 'data'].includes(k)).map(([k, v]) => [(CAMPOS_CARGA[r.tipo] || []).find(c => c[0] === k)?.[1].split(':')[0] || 'Texto lido', v]), ['Data', fmtData(r.c.data)]].filter(c => c[1]) })).filter(x => combina('', x.campos, ps)) });
  return gs.filter(g => g.itens.length);
}
function realce(texto, ps, largura = 140) { // trecho em volta do que foi achado, com o achado marcado
  const cs = [...String(texto).replace(/\s+/g, ' ').trim()], pos = [], m = new Set(); let n = '', pri = Infinity;
  cs.forEach((c, i) => { const x = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); for (let j = 0; j < x.length; j++) pos.push(i); n += x; });
  ps.forEach(p => { for (let i = n.indexOf(p); i >= 0; i = n.indexOf(p, i + p.length)) { pri = Math.min(pri, pos[i]); for (let j = i; j < i + p.length; j++) m.add(pos[j]); } });
  const de = cs.length > largura && pri < Infinity ? Math.max(0, pri - 40) : 0, ate = Math.min(cs.length, de + largura); let h = de ? '…' : '';
  for (let i = de; i < ate;) { const on = m.has(i); let j = i; while (j < ate && m.has(j) === on) j++; const t = esc(cs.slice(i, j).join('')); h += on ? `<mark>${t}</mark>` : t; i = j; }
  return h + (ate < cs.length ? '…' : '');
}
function telaBusca() {
  const ps = palavras(V.busca), tudo = buscar(V.busca), soMeu = g => g.itens.filter(x => g.ent === 'carga' || meu(x.r)), conta = f => tudo.reduce((s, g) => s + f(g).length, 0), nMeu = conta(soMeu), nTudo = conta(g => g.itens), MAX = 50;
  const gs = tudo.map(g => ({ ...g, itens: V.buscaTudo ? g.itens : soMeu(g) })).filter(g => g.itens.length);
  const item = (g, x) => { const { r } = x, dona = quem(r), carga = g.ent === 'carga';
    const onde = x.campos.filter(c => c[1] !== x.titulo && c[0] !== 'Para quem' && ps.some(p => norm(`${c[1]} ${c[2] || ''}`).includes(p)));
    const nome = realce(x.titulo, ps), sub = [carga && (r.desp ? 'Desprezado' : r.tipo || 'Não identificado'), x.data && fmtData(String(x.data).length > 10 ? isoLocal(new Date(x.data)) : x.data), realce(carga ? pessoa(+r.c.pessoa_id)?.nome || '' : g.ent === 'pessoas' ? '' : dona, ps)].filter(Boolean).join(' · ');
    const foto = carga ? mini('carga:' + r.h, r.onde, `data-olhar="${x.i}"`, /\.pdf$/i.test(r.f.name)) : meu(r) && ['despesas', 'receitas', 'exames'].includes(g.ent) ? mini(g.ent === 'despesas' ? r.comprovante_arquivo : r.arquivo, codigoDe(g.ent, r)) : ''; // agenda, remédio, medição e ficha não têm documento
    return `<div class="item">${foto}<div class="c">${carga ? `<b style="overflow-wrap:anywhere">${nome}</b>` : `<button class="abre" data-abrir="${g.ent}:${r.id}">${nome}</button> ${tagVis(r)}`}<small>${sub}</small>${onde.slice(0, 3).map(c => `<small>${esc(c[0].replace(/[,(].*/, '').trim())}: ${realce(c[1], ps)}</small>`).join('')}${onde.length > 3 ? `<small>e mais ${plural(onde.length - 3, 'campo', 'campos')}</small>` : ''}</div>
      <div class="a">${carga ? `<button class="btn small" data-olhar="${x.i}">Ver documento</button><button class="btn small" data-achar="${x.i}">Abrir na carga</button>` : `${!meu(r) ? '' : g.ent === 'despesas' ? verDesp(r) : g.ent === 'receitas' ? verRec(r) : ver(r.arquivo, 'Ver documento')}<button class="btn small" data-abrir="${g.ent}:${r.id}">Abrir</button>`}</div></div>`; };
  return `<div class="linha"><h2>${plural(V.buscaTudo ? nTudo : nMeu, 'resultado', 'resultados')}</h2><span class="sp"></span><button class="btn small" data-limpa-busca>Limpar pesquisa</button></div>`
    + (nTudo > nMeu ? chips([['', `Do meu usuário (${nMeu})`], ['1', `Com os do cônjuge (${nTudo})`]], V.buscaTudo, 'buscatudo') : '')
    + (gs.map(g => `<div class="painel"><h3>${g.nome} (${g.itens.length})</h3>${g.itens.slice(0, MAX).map(x => item(g, x)).join('')}${g.itens.length > MAX ? `<p class="dica">Mostrando ${MAX} de ${g.itens.length}. Acrescente uma palavra para reduzir.</p>` : ''}</div>`).join('') || vazio('Nada encontrado. Tente só uma parte da palavra.'));
}
const TELAS = {
  inicio() {
    const prox = D.agenda.filter(a => a.situacao === 'Agendado' && new Date(a.inicio) >= new Date(hoje() + 'T00:00') && doQuem(a)), dh = dosesHoje().filter(x => doQuem(x.m)), sd = semDespesa().filter(doQuem), ac = acabando().filter(doQuem), m = hoje().slice(5, 7);
    return gradeAtalhos() + (faltaLancar() ? `<div class="aviso">A carga inicial tem ${plural(faltaLancar(), 'documento', 'documentos')} para terminar. <button class="btn small" data-carga>Continuar</button></div>` : D.despesas.some(meu) || D.receitas.some(meu) || D.exames.some(meu) ? '' : '<div class="aviso info">Já tem receitas, notas e exames guardados no computador? <button class="btn small" data-carga>Fazer a carga inicial</button></div>') + convites().map(c => `<div class="aviso info">${esc(c.convidante_nome)} convidou você para vincular as contas. <button class="btn small" data-casal>Ver convite</button></div>`).join('') + avisoPrazo() + avisoCopia() + avisoEspaco()
      + (m === '03' || m === '04' ? '<div class="aviso info">A prestação de contas anual do auxílio-saúde vai de 1º de março a 30 de abril, no Salus.</div>' : '')
      + (criancas().length ? chipsQuem() : '') + `<div class="duas"><div class="painel"><h3>Próximos compromissos</h3>${prox.slice(0, 4).map(itemAgenda).join('') || vazio('Nada marcado.')}<button class="btn small" data-novo="agenda">+ Compromisso</button></div>
      <div class="painel"><h3>Remédios de hoje</h3>${dh.map(itemDose).join('') || vazio('Nenhuma dose para hoje.')}</div></div>`
      + (sd.length ? `<div class="painel"><h3>Falta lançar a despesa</h3><p class="dica">Já aconteceram e ainda não têm nota no ressarcimento.</p>${sd.slice(-8).reverse().map(a => `<div class="item"><div class="c"><b>${esc(a.titulo)}</b><small>${esc(a.tipo)} · ${fmtDH(a.inicio)}</small></div><div class="a"><button class="btn small primary" data-despesa="${a.id}">Lançar despesa</button><button class="btn small" data-semcusto="${a.id}">Sem custo</button></div></div>`).join('')}</div>` : '')
      + (ac.length ? `<div class="painel"><h3>Comprar em breve</h3>${ac.map(x => `<div class="item"><div class="c"><button class="abre" data-abrir="medicamentos:${x.id}">${esc(x.nome)}</button><small>Dá para ${plural(restam(x), 'dia', 'dias')}</small></div></div>`).join('')}</div>` : '');
  },
  agenda() {
    const [y, m] = V.mes.split('-').map(Number), ini = new Date(y, m - 1, 1); ini.setDate(1 - ini.getDay());
    const lista = D.agenda.filter(doQuem), por = {}; lista.forEach(a => (por[isoLocal(new Date(a.inicio))] ??= []).push(a));
    let cel = ''; for (let i = 0; i < 42; i++) { const d = new Date(ini); d.setDate(ini.getDate() + i); if (i === 35 && d.getMonth() !== m - 1) break; const k = isoLocal(d), ev = por[k] || [];
      cel += `<button class="dia${d.getMonth() !== m - 1 ? ' f' : ''}${k === hoje() ? ' h' : ''}${k === V.dia ? ' s' : ''}" data-dia="${k}" aria-label="${fmtData(k)}, ${plural(ev.length, 'compromisso', 'compromissos')}"><span class="n">${d.getDate()}</span>${ev.slice(0, 3).map(a => `<span class="ev${crianca(a) ? ' cri' : meu(a) ? '' : ' par'}${a.situacao === 'Cancelado' ? ' x' : ''}">${fmtHora(a.inicio)} ${crianca(a) ? esc(quem(a)) + ': ' : ''}${esc(a.titulo)}</span>`).join('')}</button>`; }
    const nomeMes = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return `<div class="linha"><button class="btn small" data-mes="-1" aria-label="Mês anterior">‹</button><h2>${nomeMes}</h2><button class="btn small" data-mes="1" aria-label="Próximo mês">›</button><button class="btn small" data-mes="0">Hoje</button><span class="sp"></span><button class="btn primary" data-novo="agenda">+ Compromisso</button></div>
      ${chipsQuem()}<div class="cal">${['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(x => `<div class="ds">${x}</div>`).join('')}${cel}</div>
      <div class="painel" style="margin-top:14px"><h3>${fmtData(V.dia)}</h3>${(por[V.dia] || []).map(itemAgenda).join('') || vazio('Nada neste dia.')}</div>`;
  },
  remedios() {
    const dh = dosesHoje().filter(x => doQuem(x.m)), card = m => { const r = restam(m); return `<div class="item"><div class="c"><button class="abre" data-abrir="medicamentos:${m.id}">${esc(m.nome)}</button> ${esc(m.dose || '')} ${tagVis(m)} ${m.uso_continuo ? '<span class="tag">Uso contínuo</span>' : ''}
      <small>${m.horarios.length ? esc(m.horarios.join(' · ')) : 'Quando precisar'}${quem(m) ? ' · ' + esc(quem(m)) : ''}</small>${m.estoque != null ? `<span class="tag ${r != null && r <= m.alerta_dias ? 'warn' : ''}">${fmtN(Math.max(0, m.estoque))} em casa${r != null ? ` · ${plural(r, 'dia', 'dias')}` : ''}</span>` : ''}</div>
      <div class="a">${cuido(m) && m.ativo ? `${!m.horarios.length ? `<button class="btn small primary" data-dose="${m.id}||Tomei">${crianca(m) ? 'Tomou' : 'Tomei'} agora</button>` : ''}<button class="btn small" data-comprei="${m.id}">Comprei</button>` : ''}</div></div>`; };
    const at = D.medicamentos.filter(m => m.ativo && doQuem(m)), in_ = D.medicamentos.filter(m => !m.ativo && doQuem(m));
    return `<div class="linha"><h2>Remédios</h2><span class="sp"></span><button class="btn primary" data-novo="medicamentos">+ Remédio</button></div>${criancas().length ? chipsQuem() : ''}<div class="painel"><h3>Hoje</h3>${dh.map(itemDose).join('') || vazio('Nenhuma dose para hoje.')}</div>
      <div class="painel"><h3>Em uso</h3>${at.map(card).join('') || vazio('Cadastre o primeiro remédio.')}</div>${in_.length ? `<details class="painel"><summary>Fora de uso (${in_.length})</summary>${in_.map(card).join('')}</details>` : ''}`;
  },
  medicoes() {
    const l = medFiltradas(), un = { Pressão: 'mmHg', Glicose: 'mg/dL', Peso: 'kg', Temperatura: '°C', Batimentos: 'bpm', Saturação: '%' }[V.tipoMed];
    return `<div class="linha"><h2>Medições</h2><span class="sp"></span>${selPessoa('pessoaMed', V.pessoaMed)}<button class="btn primary" data-novo="medicoes">+ Medição</button></div>${chips(['Pressão', 'Glicose', 'Peso', 'Temperatura', 'Batimentos', 'Saturação'].map(x => [x, x]), V.tipoMed, 'tipomed')}
      ${l.length > 1 ? `<div class="painel"><h3>${V.tipoMed} (${un})</h3><div id="graf"></div></div>` : ''}<div class="painel"><h3>Registros</h3>${l.slice(0, 60).map(x => `<div class="item"><div class="c"><button class="abre" data-abrir="medicoes:${x.id}">${fmtN(x.valor)}${x.valor2 ? '/' + fmtN(x.valor2) : ''} ${un}</button> ${tagVis(x)}<small>${fmtDH(x.medido_em)}${x.observacoes ? ' · ' + esc(x.observacoes) : ''}</small></div></div>`).join('') || vazio('Nenhum registro.')}</div>`;
  },
  exames() {
    const exs = examesDe(), h = historico(), nomes = [...h.keys()].sort((a, b) => h.get(a).nome.localeCompare(h.get(b).nome)); if (!h.has(V.exame)) V.exame = nomes.find(n => h.get(n).pontos.length > 1) || nomes[0] || '';
    const s = h.get(V.exame), topo = `<div class="linha"><h2>Exames</h2><span class="sp"></span>${selPessoa('pessoaEx', V.pessoaEx)}<button class="btn" data-vera>Prompt Vera Health</button><button class="btn primary" data-novo="exames">+ Exame</button></div>${chips([['evolucao', 'Evolução'], ['lista', `Exames (${exs.length})`]], V.subEx, 'subex')}`;
    if (V.subEx === 'lista') return topo + btDesc() + `<div class="painel">${exs.map(e => { const rs = D.resultados.filter(r => r.exame_id === e.id), f = rs.filter(foraRef).length, falta = [!rs.length && !e.laudo && e.tipo !== 'Imagem' && 'sem resultados', meu(e) && !e.arquivo && 'sem arquivo'].filter(Boolean);
      const nRes = `${plural(rs.length, 'resultado', 'resultados')}${f ? ` · <span class="fora">${f} fora da referência</span>` : ''}`; return `<div class="item">${meu(e) ? mini(e.arquivo, codExame(e)) : ''}<div class="c"><button class="abre" data-abrir="exames:${e.id}">${esc(e.titulo)}</button> ${tagVis(e)}${meu(e) ? ` <span class="tag">${codExame(e)}</span>` : ''} ${falta.map(x => `<span class="tag warn">${x}</span>`).join(' ')}${legenda('exames', e, `${fmtData(e.data)}${e.laboratorio ? ' · ' + esc(e.laboratorio) : ''} · ${nRes}`, `${e.laboratorio ? esc(e.laboratorio) + ' · ' : ''}${nRes}`)}</div>${meu(e) ? `<div class="a">${ver(e.arquivo, 'Abrir arquivo')}${btExcluir('exames', e)}</div>` : ''}</div>`; }).join('') || vazio('Nenhum exame cadastrado.')}</div>`;
    if (!s) return topo + `<div class="painel">${vazio('Os resultados que você cadastrar se acumulam aqui, com a evolução de cada um.')}</div>`;
    const num = s.pontos.filter(p => p.valor != null);
    return topo + `<div class="painel"><div class="linha"><h3 style="margin:0">${esc(s.nome)}${s.unidade ? ` (${esc(s.unidade)})` : ''}</h3><span class="sp"></span><select id="selExame" aria-label="Resultado">${optar(nomes.map(n => [n, h.get(n).nome]), V.exame)}</select></div>
      ${s.mistura ? '<div class="aviso">Há unidades diferentes neste histórico. O gráfico mostra só a mais recente.</div>' : ''}<div id="graf"></div>${num.length < 2 ? '<p class="dica">O gráfico aparece a partir de dois resultados.</p>' : ''}
      <div class="rolagem"><table><thead><tr><th>Data</th><th class="n">Resultado</th><th class="n">Mudança</th><th>Referência</th></tr></thead><tbody>${s.pontos.slice().reverse().map((p, i, a) => { const ant = a[i + 1], dif = ant && p.valor != null && ant.valor != null && unid(p.unidade) === unid(ant.unidade) ? p.valor - ant.valor : null;
        return `<tr><td>${fmtData(p.data)}</td><td class="n${foraRef(p) ? ' fora' : ''}">${esc(mostraValor(p))} ${seta(p)}</td><td class="n">${dif == null ? '' : (dif > 0 ? '+' : '') + fmtN(dif)}</td><td>${esc(refTexto(p))}</td></tr>`; }).join('')}</tbody></table></div></div>
      <div class="painel"><h3>Último valor de cada resultado</h3><div class="rolagem"><table><thead><tr><th>Resultado</th><th class="n">Último</th><th>Data</th><th>Referência</th></tr></thead><tbody>${nomes.map(n => { const x = h.get(n), p = x.pontos.at(-1); return `<tr><td><button class="abre" data-exame="${esc(n)}">${esc(x.nome)}</button></td><td class="n${foraRef(p) ? ' fora' : ''}">${esc(mostraValor(p))} ${esc(p.unidade || '')} ${seta(p)}</td><td>${fmtData(p.data)}</td><td>${esc(refTexto(p))}</td></tr>`; }).join('')}</tbody></table></div></div>`;
  },
  anexos() { // documentos só para consulta, de qualquer assunto
    const l = D.receitas.filter(r => !naoAnexo(r) && doQuem(r)), gs = GRUPOS_ANEXO.map(g => [...g, l.filter(r => grupoAnexo(r) === g[0])]).filter(g => g[3].length);
    if (!gs.some(g => g[0] === V.grupo)) V.grupo = '';
    return `<div class="linha"><h2>Anexos</h2><span class="sp"></span><button class="btn primary" data-novo="anexo">+ Anexo</button></div><p class="dica">Documentos de qualquer assunto, guardados só para consulta.</p>${btDesc()}${chipsQuem()}${gs.length > 1 ? chips([['', `Todos (${l.length})`], ...gs.map(([k, n, , x]) => [k, `${n} (${x.length})`])], V.grupo, 'grupo') : ''}${gs.filter(g => !V.grupo || g[0] === V.grupo).map(([, n, , x]) => `<h3 style="margin:18px 0 8px">${n}</h3>${listaReceitas(x, '')}`).join('') || listaReceitas([], 'Nenhum anexo guardado.')}`;
  },
  ressarcimento() {
    const topo = `<div class="linha"><h2>Ressarcimento Salus</h2><span class="sp"></span><button class="btn" data-carga>Conferir pasta</button>${V.sub === 'receitas' ? '<button class="btn primary" data-novo="receitas">+ Receita</button>' : V.sub === 'resumo' ? '<button class="btn primary" data-novo="limites_salus">+ Limite mensal</button>' : '<button class="btn primary" data-novo="despesas">+ Despesa</button>'}</div>${chips([['despesas', 'Despesas'], ['receitas', 'Receitas'], ['resumo', 'Resumo do ano'], ['salus', 'Conferir com o Salus']], V.sub, 'sub')}`;
    if (V.sub === 'salus') return topo + telaSalus();
    if (V.sub === 'receitas') return topo + listaReceitas(D.receitas.filter(naoAnexo), 'Nenhuma receita cadastrada.');
    if (V.sub === 'resumo') return topo + resumoAno();
    const ped = new Set(pedidas()), pend = d => ped.has(d) && d.pendencias.length, semArq = d => !d.comprovante_arquivo, semR = d => precisaRec(d) && !d.receita_id, nr = semNota(), todas = semCopias(); // a receita que espera a nota entra junto com as despesas
    const F = { todas: () => 1, pend, semnota: d => pend(d) && semArq(d), semrec: d => pend(d) && !semArq(d) && semR(d), outras: d => pend(d) && !semArq(d) && !semR(d), prontas: d => ped.has(d) && d.situacao === 'A enviar' && !d.pendencias.length, andam: d => ['Enviada', 'Devolvida', 'Aprovada'].includes((jaFoi(d) ? d.no_conjuge : d).situacao), pagas: d => (jaFoi(d) ? d.no_conjuge : d).situacao === 'Paga' }; // falta nota + falta receita + outras = com pendência
    const comRec = k => ['todas', 'pend', 'semnota'].includes(k) ? nr : [], q = k => todas.filter(F[k]).length + comRec(k).length, rs = comRec(V.filtro), ds = todas.filter(F[V.filtro]), cor = { 'A enviar': '', Enviada: 'info', Devolvida: 'warn', Aprovada: 'ok', Paga: 'ok', Indeferida: 'warn', 'Não pedir': '' };
    return topo + avisoPrazo() + chips([['todas', 'Todas'], ['pend', 'Com pendência'], ['semnota', 'Falta nota'], ['semrec', 'Falta receita'], ['outras', 'Outras pendências'], ['prontas', 'Prontas para enviar'], ['andam', 'No Salus'], ['pagas', 'Pagas']].filter(([k]) => !['semnota', 'semrec', 'outras'].includes(k) || q(k) || V.filtro === k).map(([k, r]) => [k, `${r} (${q(k)})`]), V.filtro, 'filtro')
      + btDesc() + (faltaCpf().length ? `<div class="linha"><button class="btn small" data-confcpf>Conferir CPF nos documentos (${faltaCpf().length})</button></div>` : '')
      + (rs.length && ds.length ? `<h3 style="margin:0 0 8px">Despesas (${ds.length})</h3>` : '') + (rs.length && !ds.length ? '' : `<div class="painel">${ds.map(d => { const foi = jaFoi(d), x = foi ? d.no_conjuge : d; return `<div class="item">${meu(d) ? mini(d.comprovante_arquivo, codNota(d)) : ''}<div class="c"><button class="abre" data-abrir="despesas:${d.id}">${esc(x.descricao)}</button> ${tagVis(d)}${meu(d) ? ` <span class="tag">${codNota(d)}</span>` : ''} ${foi ? '<span class="tag ok">Enviado ao Salus</span> ' : ''}${foi && x.situacao === 'Enviada' ? '' : `<span class="tag ${cor[x.situacao]}">${x.situacao}</span>`} ${!foi && d.situacao === 'A enviar' && !d.pendencias.length ? '<span class="tag ok">Completa</span>' : ''}
        ${legenda('despesas', d, `${esc(d.categoria)} · ${fmtData(d.data_despesa) || 'sem data'}${quem(d) ? ' · ' + esc(quem(d)) : ''}${d.fornecedor ? ' · ' + esc(d.fornecedor) : ''}`, esc([d.categoria, d.fornecedor].filter(Boolean).join(' · ')))}${parDaNota(d)}${avisoMesma(d)}${foi ? '' : pd(d)}</div><div class="a"><b>${x.valor ? fmtR$(x.valor) : ''}</b>${meu(d) ? verDesp(d) + editar('despesas', foi ? { ...d, pendencias: [] } : d) + (!foi && d.situacao === 'A enviar' && d.pendencias.length ? `<button class="btn small" data-naodesp="${d.id}">Não é despesa</button>` : '') : ''}${meu(d) && !foi && ['A enviar', 'Devolvida'].includes(d.situacao) ? `<button class="btn small${d.pendencias.length ? '' : ' primary'}" data-enviada="${d.id}">Marcar como enviada</button>` : ''}${meu(d) ? btExcluir('despesas', d) : ''}</div></div>`; }).join('') || vazio('Nada por aqui.')}</div>`) + (rs.length ? `<h3 style="margin:18px 0 8px">Receitas esperando a nota (${rs.length})</h3>${listaReceitas(rs, '')}` : '') + `
      ${V.filtro === 'prontas' ? '<p class="dica"><b>Ao pedir:</b> um pedido para cada nota, junto com a receita dela, mesmo que a receita já tenha ido em outro pedido. O mês da despesa é o mês da nota.</p>' : ''}<p class="dica">O pedido é feito por você em <a href="https://apps.tjrs.jus.br/salus" target="_blank" rel="noopener">apps.tjrs.jus.br/salus</a>, menu Solicitações, Despesas extraordinárias. Este site só confere e organiza os documentos.${lugarPadrao() ? ` Anexe a nota e a receita a partir da sua pasta padrão: <b style="overflow-wrap:anywhere">${esc(lugarPadrao())}</b>, subpasta ${SUBPASTAS.nota}.` : ''}</p>`;
  },
  fichas() {
    const linha = (r, v) => v ? `<div><span class="lbl">${r}</span><div style="white-space:pre-wrap">${esc(v)}</div></div>` : '';
    return `<div class="linha"><h2>Fichas</h2><span class="sp"></span><button class="btn" data-novo="crianca">+ Criança</button><button class="btn primary" data-novo="pessoas">+ Ficha</button></div>${D.pessoas.map(p => `<div class="painel"><div class="linha"><h3 style="margin:0">${esc(p.nome)}</h3>${p.crianca ? '<span class="tag">Criança</span>' : ''}${tagVis(p)}<span class="tag">${{ titular: 'Titular no Salus', dependente: 'Dependente no Salus', nao: 'Fora do Salus' }[p.salus]}</span><span class="sp"></span><button class="btn small" data-abrir="pessoas:${p.id}">${meu(p) ? 'Alterar' : 'Ver'}</button></div>${meu(p) && p.crianca && !junta(p) && casal() ? `<div class="aviso info">Só você acompanha esta criança. <button class="btn small" data-juntar="${p.id}">Compartilhar com ${esc(nomePar())}</button></div>` : ''}${soEuDe(p).length ? `<div class="aviso info">${plural(soEuDe(p).length, 'documento desta ficha só você vê', 'documentos desta ficha só você vê')}. <button class="btn small" data-compdocs="${p.id}">Compartilhar com ${esc(nomePar())}</button></div>` : ''}
      <div class="grid">${linha('Nascimento', p.nascimento && `${fmtData(p.nascimento)} (${idade(p.nascimento)} anos)`)}${meu(p) ? linha('CPF', fmtCpf(cpfDe(p.id))) : ''}${linha('Tipo sanguíneo', p.tipo_sanguineo)}${linha('Alergias', p.alergias)}${linha('Doenças e condições', p.condicoes)}${linha('Cirurgias', p.cirurgias)}${linha('Médicos', p.medicos)}${linha('Convênio', [p.convenio, p.carteirinha].filter(Boolean).join(' · '))}${linha('Emergência', p.contato_emergencia)}
      ${linha('Remédios em uso', D.medicamentos.filter(m => m.ativo && m.pessoa_id === p.id).map(m => [m.nome, m.dose].filter(Boolean).join(' ')).join(', '))}</div></div>`).join('')}`;
  },
};
const depois = {
  ressarcimento() { setTimeout(conferirSozinho); },
  medicoes() { const l = medFiltradas().slice(0, 90).reverse(); if (l.length > 1) { const p = V.tipoMed === 'Pressão'; grafico($('#graf'), [{ nome: p ? 'Máxima' : V.tipoMed, pts: l.map(x => [+new Date(x.medido_em), Number(x.valor)]) }, ...(p ? [{ nome: 'Mínima', pts: l.map(x => [+new Date(x.medido_em), Number(x.valor2)]) }] : [])]); } },
  exames() { const s = historico().get(V.exame); if (!s || V.subEx !== 'evolucao') return; const l = s.pontos.filter(p => p.valor != null && unid(p.unidade) === unid(s.unidade)), u = l.at(-1); if (l.length > 1) grafico($('#graf'), [{ nome: s.nome, pts: l.map(p => [+new Date(p.data + 'T12:00'), Number(p.valor)]) }], { min: u.ref_min, max: u.ref_max }); },
};
const medFiltradas = () => { if (!pessoa(+V.pessoaMed)) V.pessoaMed = D.pessoas[0]?.id ?? ''; return D.medicoes.filter(x => x.tipo === V.tipoMed && x.pessoa_id == V.pessoaMed); };

// ---------- resumo financeiro ----------
function resumoAno() {
  const ds = D.despesas.filter(d => meu(d) && d.data_despesa), anos = [...new Set([hoje().slice(0, 4), ...ds.map(d => d.data_despesa.slice(0, 4))])].sort().reverse(), soma = (l, c = 'valor') => l.reduce((s, d) => s + Number(d[c] || 0), 0);
  const lim = m => D.limites.find(l => l.desde <= m + '-01'), do_ = ds.filter(d => d.data_despesa.startsWith(V.ano) && !jaFoi(d)), valem = do_.filter(d => !['Não pedir', 'Indeferida'].includes(d.situacao)); let previsto = 0;
  const linhas = [...Array(12)].map((_, i) => { const m = `${V.ano}-${String(i + 1).padStart(2, '0')}`, l = valem.filter(d => d.data_despesa.startsWith(m)), g = soma(l), x = lim(m), saldo = x ? Math.max(0, x.limite_mensal - x.mensalidades) : null, r = saldo == null ? g : Math.min(g, saldo); previsto += r;
    return `<tr><td>${new Date(+V.ano, i, 1).toLocaleDateString('pt-BR', { month: 'long' })}</td><td class="n">${fmtR$(g)}</td><td class="n">${saldo == null ? '—' : fmtR$(saldo)}</td><td class="n">${fmtR$(r)}</td><td class="n${saldo != null && g > saldo ? ' fora' : ''}">${saldo == null ? '—' : fmtR$(Math.max(0, g - saldo))}</td><td class="n">${fmtR$(soma(l, 'valor_pago'))}</td></tr>`; }).join('');
  return `<div class="linha"><select id="ano" aria-label="Ano">${optar(anos, V.ano)}</select><span class="sp"></span><button class="btn" data-csv>Baixar planilha</button></div>
    <div class="cards">${[['Gasto no ano', soma(do_)], [D.limites.length ? 'Cabe no limite' : 'Pode ser pedido', previsto], ['Já recebido', soma(do_, 'valor_pago')], ['Parado por pendência', soma(comPend().filter(d => d.data_despesa?.startsWith(V.ano)))]].map(([r, v]) => `<div class="stat" style="cursor:default"><b>${fmtR$(v)}</b><small>${r}</small></div>`).join('')}</div>
    ${D.limites.length ? '' : '<div class="aviso info">Informe o seu limite mensal do Salus para ver quanto ainda cabe em cada mês.</div>'}
    <div class="painel rolagem"><table><thead><tr><th>Mês da despesa</th><th class="n">Despesas</th><th class="n">Saldo do limite</th><th class="n">Cabe no limite</th><th class="n">Acima do limite</th><th class="n">Recebido</th></tr></thead><tbody>${linhas}</tbody></table></div>
    ${D.limites.length ? `<div class="painel"><h3>Limites informados</h3>${D.limites.map(l => `<div class="item"><div class="c"><button class="abre" data-abrir="limites_salus:${l.id}">${fmtR$(l.limite_mensal)} por mês</button><small>Desde ${l.desde.slice(5, 7)}/${l.desde.slice(0, 4)} · ${fmtR$(l.mensalidades)} usados com plano</small></div></div>`).join('')}</div>` : ''}`;
}
function baixar(nome, texto, tipo) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([texto], { type: tipo })); a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); } // um minuto: o celular pergunta antes de baixar
const csv = linhas => '\ufeff' + linhas.map(r => r.map(v => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v) && !/^-[\d.,]+$/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }).join(';')).join('\r\n'); // o apóstrofo impede que um texto vire fórmula
function baixarCsv() {
  const n = v => v == null ? '' : String(v).replace('.', ',');
  const l = D.despesas.filter(d => meu(d) && d.data_despesa?.startsWith(V.ano)).map(d => [fmtData(d.data_despesa), d.categoria, d.descricao, quem(d), d.fornecedor, d.comprovante_tipo, d.comprovante_numero, n(d.valor), jaFoi(d) ? `Cópia da ${codNota(d.no_conjuge)} de ${nomePar()}: ${d.no_conjuge.situacao}` : d.situacao, fmtData(d.data_envio), n(d.valor_pago), fmtData(d.data_pagamento), d.pendencias.join(' | ')]);
  baixar(`ressarcimento-${V.ano}.csv`, csv([['Data', 'Tipo', 'Descrição', 'Beneficiário', 'Emitente', 'Documento', 'Número', 'Valor', 'Situação', 'Enviada em', 'Recebido', 'Recebido em', 'Pendências'], ...l]), 'text/csv;charset=utf-8');
}
function baixarIcs(a) {
  const u = t => new Date(t).toISOString().replace(/[-:]|\.\d+/g, ''), e = s => String(s || '').replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
  baixar('compromisso.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Controle de Saude//PT', 'BEGIN:VEVENT', `UID:agenda-${a.id}@controle-saude`, `DTSTAMP:${u(Date.now())}`, `DTSTART:${u(a.inicio)}`, `DTEND:${u(a.fim || +new Date(a.inicio) + 36e5)}`, `SUMMARY:${e(a.titulo)}`, `LOCATION:${e(a.local)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Lembrete', 'TRIGGER:-PT2H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'), 'text/calendar');
}

// ---------- exames ----------
const linhaRes = r => [r.nome, r.valor != null ? exato(r.valor) : r.valor_texto, r.unidade || '', refTexto(r)].join('; ').replace(/(; )+$/, '');
const refTexto = r => { const f = exato; return r.ref_min != null && r.ref_max != null ? `${f(r.ref_min)}${r.ref_min < 0 ? ' a ' : '-'}${f(r.ref_max)}` : r.ref_max != null ? `até ${f(r.ref_max)}` : r.ref_min != null ? `acima de ${f(r.ref_min)}` : ''; };
const mostraValor = r => r.valor != null ? fmtN(r.valor) : r.valor_texto;
const acima = r => r.valor != null && r.ref_max != null && Number(r.valor) > Number(r.ref_max), abaixo = r => r.valor != null && r.ref_min != null && Number(r.valor) < Number(r.ref_min), foraRef = r => acima(r) || abaixo(r);
const seta = r => acima(r) ? '<span title="Acima da referência" aria-label="acima da referência">↑</span>' : abaixo(r) ? '<span title="Abaixo da referência" aria-label="abaixo da referência">↓</span>' : '';
function lerResultados(t) {
  return (t || '').split('\n').map(l => l.trim()).filter(Boolean).map((l, i) => {
    const [nome, val, un, ref] = l.split(/\s*[;\t]\s*/), erro = m => { throw new Error(`Resultado da linha ${i + 1}: ${m}`); };
    if (!nome || !val) erro('use nome; valor; unidade; referência.');
    const n = lerNum(val), o = { nome, valor: Number.isNaN(n) ? null : n, valor_texto: Number.isNaN(n) ? val : null, unidade: un || null, ref_min: null, ref_max: null };
    if (ref) { const N = '(-?\\d[\\d.,]*)', f = s => { const x = lerNum(s); if (Number.isNaN(x)) erro(`referência inválida (${ref}).`); return x; }; let m;
      if ((m = new RegExp(`^${N}\\s*(?:-|–|a|até)\\s*${N}$`, 'i').exec(ref))) { o.ref_min = f(m[1]); o.ref_max = f(m[2]); if (o.ref_min > o.ref_max) erro('a referência mínima é maior que a máxima.'); }
      else if ((m = new RegExp(`^(?:até|ate|<=?|≤|menor que|inferior a)\\s*${N}$`, 'i').exec(ref))) o.ref_max = f(m[1]);
      else if ((m = new RegExp(`^(?:acima de|>=?|≥|maior que|superior a)\\s*${N}$`, 'i').exec(ref))) o.ref_min = f(m[1]);
      else erro(`não entendi a referência "${ref}". Use 70-99, até 130 ou acima de 40.`); }
    return o; });
}
const examesDe = () => { if (!pessoa(+V.pessoaEx)) V.pessoaEx = D.pessoas[0]?.id ?? ''; return D.exames.filter(e => e.pessoa_id == V.pessoaEx); };
// a mesma unidade escrita de outro jeito: mm3 e mm³, mcg e µg, e contagem por µL, que é igual a por mm³
const unid = u => norm(u).replace(/³/g, '3').replace(/²/g, '2').replace(/μ/g, 'µ').replace(/^mcg/, 'µg').replace(/^(milhoes|mil)?\s*\/\s*µl$/, '$1/mm3');
// o mesmo exame com outro nome, conforme o laboratório; o nome gravado não muda
const MESMO_EXAME = [[/^testosterona( total)?$/, 'Testosterona total'], [/^(globulina ligadora de hormonios sexuais.*|shbg)$/, 'SHBG']];
const nomeHist = s => { const n = String(s).replace(/\s*\*+\s*$/, ''); return MESMO_EXAME.find(m => m[0].test(norm(n)))?.[1] || n; };
function historico(desde = '') { // junta os resultados pelo nome, do mais antigo para o mais recente
  const h = new Map(), porId = new Map(examesDe().filter(e => e.data >= desde).map(e => [e.id, e]));
  D.resultados.filter(r => porId.has(r.exame_id)).map(r => ({ ...r, unidade: r.unidade?.replace(/mm3/g, 'mm³').replace(/m2\b/g, 'm²'), data: porId.get(r.exame_id).data })).sort((a, b) => a.data.localeCompare(b.data) || a.id - b.id)
    .forEach(r => { const nome = nomeHist(r.nome), k = norm(nome); if (!h.has(k)) h.set(k, { pontos: [] }); const s = h.get(k); s.nome = nome; s.pontos.push(r); if (r.unidade) { if (s.unidade && unid(s.unidade) !== unid(r.unidade)) s.mistura = true; s.unidade = r.unidade; } });
  return h;
}
function montarPrompt(o) {
  const p = pessoa(+V.pessoaEx), d = new Date(); if (o.meses) d.setMonth(d.getMonth() - o.meses); const desde = o.meses ? isoLocal(d) : '', h = historico(desde), dt = x => fmtData(x);
  // tira dos textos livres os nomes das pessoas cadastradas, CPF, e-mail e telefone
  const limpa = t => D.pessoas.flatMap(x => [x.nome, ...x.nome.split(/\s+/)]).concat(D.perfis.map(x => x.nome)).filter(n => n.length > 2 && !/^(dos|das)$/i.test(n)).sort((a, b) => b.length - a.length).reduce((s, n) => s.replace(new RegExp(`(?<!\\p{L})${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'giu'), 'paciente'), String(t || '').replace(/\S+@\S+\.\w+|\b\d{3}\.?\d{3}\.?\d{3}-\d{2}\b|\(?\b\d{2}\)?\s?9?\d{4}-\d{4}\b/g, '[removido]')).replace(/\s*\n\s*/g, '; ').trim();
  const L = ['Caso clínico, sem identificação do paciente.', '', `Paciente: ${[p.sexo ? 'sexo ' + p.sexo.toLowerCase() : 'sexo não informado', p.nascimento ? `${idade(p.nascimento)} anos` : 'idade não informada'].join(', ')}.`];
  if (o.ficha) { L.push(`Condições conhecidas: ${limpa(p.condicoes) || 'não informadas'}.`, `Alergias: ${limpa(p.alergias) || 'não informadas'}.`); if (p.cirurgias) L.push(`Cirurgias e internações: ${limpa(p.cirurgias)}.`);
    const m = D.medicamentos.filter(x => x.ativo && x.pessoa_id === p.id); L.push(`Medicamentos em uso: ${m.map(x => limpa([x.nome, x.dose, x.horarios.length ? `${x.horarios.length}x ao dia${x.dias_semana.length && x.dias_semana.length < 7 ? `, ${x.dias_semana.length} dias por semana` : ''}` : 'se necessário'].filter(Boolean).join(' '))).join('; ') || 'não informados'}.`); }
  L.push('', 'Resultados de exames, do mais antigo para o mais recente (↑ acima e ↓ abaixo da referência):');
  [...h.values()].sort((a, b) => a.nome.localeCompare(b.nome)).filter(s => !o.alterados || s.pontos.some(foraRef)).forEach(s => { const u = s.pontos.at(-1), r = refTexto(u); L.push(`- ${limpa(s.nome)}${r ? ` (referência mais recente: ${r}${u.unidade ? ' ' + u.unidade : ''})` : ''}: ${s.pontos.map(x => `${dt(x.data)}: ${limpa(mostraValor(x))}${x.unidade ? ' ' + x.unidade : ''}${acima(x) ? ' ↑' : abaixo(x) ? ' ↓' : ''}`).join('; ')}`); });
  if (!h.size) L.push('- sem resultados no período');
  const la = examesDe().filter(e => e.laudo && e.data >= desde).reverse(); if (la.length) L.push('', 'Laudos:', ...la.map(e => `- ${dt(e.data)}, ${limpa(e.titulo)}: ${limpa(e.laudo)}`));
  if (o.medidas) { const g = {}; D.medicoes.filter(x => x.pessoa_id === p.id && isoLocal(new Date(x.medido_em)) >= desde).forEach(x => (g[x.tipo] ??= []).push(x)); const k = Object.entries(g);
    if (k.length) L.push('', 'Medições em casa (até 10 mais recentes de cada):', ...k.map(([t, l]) => `- ${t}: ${l.slice(0, 10).reverse().map(x => `${dt(isoLocal(new Date(x.medido_em)))}: ${fmtN(x.valor)}${x.valor2 ? '/' + fmtN(x.valor2) : ''}`).join('; ')}`)); }
  L.push('', 'Responda em português, com base em evidências e citando as fontes:', '1. Interprete os resultados alterados e a tendência ao longo do tempo.', '2. Liste as hipóteses mais prováveis, considerando condições e medicamentos em uso.', '3. Aponte interações ou efeitos dos medicamentos que expliquem as alterações.', '4. Indique exames complementares e o intervalo de acompanhamento, conforme as diretrizes.', '5. Destaque sinais de alerta que exijam avaliação rápida.');
  if (o.pergunta.trim()) L.push('', `Pergunta específica: ${limpa(o.pergunta)}`);
  return L.join('\n');
}
function abrirVera() {
  if (!examesDe().length) return toast('Cadastre um exame primeiro.');
  const d = janela('Prompt para o Vera Health', `<p class="dica">O nome não entra no texto, e os nomes cadastrados são trocados por "paciente". Releia antes de colar: outros dados que você digitou podem identificar alguém.</p>
    <form class="grid"><div class="f"><label for="vp">Período</label><select id="vp">${optar([['0', 'Todo o histórico'], ['12', 'Últimos 12 meses'], ['24', 'Últimos 2 anos'], ['60', 'Últimos 5 anos']], '0')}</select></div>
    <div class="f"><div class="f check"><input type="checkbox" id="va"><label for="va">Só resultados que já saíram da referência</label></div><div class="f check"><input type="checkbox" id="vf" checked><label for="vf">Condições, alergias e remédios</label></div><div class="f check"><input type="checkbox" id="vm" checked><label for="vm">Medições feitas em casa</label></div></div>
    <div class="f full"><label for="vq">Pergunta específica (opcional)</label><input id="vq"></div><div class="f full"><label for="vt">Texto</label><textarea id="vt" style="min-height:240px"></textarea></div></form>
    <div class="linha" style="margin-top:12px"><span class="sp"></span><button class="btn primary" data-copiar>Copiar</button></div><p class="dica">O Vera Health é feito para profissionais de saúde. Use a resposta para preparar a conversa com seu médico, não para mudar o tratamento.</p>`,
    async b => { if (!('copiar' in b.dataset)) return; const t = $('#vt', d); try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand('copy'); } b.textContent = 'Copiado'; setTimeout(() => b.textContent = 'Copiar', 2000); });
  const g = () => $('#vt', d).value = montarPrompt({ meses: +$('#vp', d).value, alterados: $('#va', d).checked, ficha: $('#vf', d).checked, medidas: $('#vm', d).checked, pergunta: $('#vq', d).value });
  ['vp', 'va', 'vf', 'vm', 'vq'].forEach(i => $('#' + i, d).addEventListener('input', g)); $('form', d).onsubmit = e => e.preventDefault(); g();
}

// ---------- gráfico de linha ----------
function grafico(el, series, ref = {}) {
  const W = Math.max(280, el.clientWidth), H = 220, m = { l: 44, r: 14, t: 12, b: 26 }, xs = series[0].pts.map(p => p[0]), vals = series.flatMap(s => s.pts.map(p => p[1])).concat([ref.min, ref.max].filter(v => v != null).map(Number));
  let lo = Math.min(...vals), hi = Math.max(...vals); const folga = (hi - lo || Math.abs(hi) || 1) * .12; lo = lo < 0 ? lo - folga : Math.max(0, lo - folga); hi += folga;
  const bruto = (hi - lo) / 4, pot = 10 ** Math.floor(Math.log10(bruto)), passo = [1, 2, 2.5, 5, 10].map(k => k * pot).find(k => k >= bruto); lo = Math.floor(lo / passo) * passo; hi = Math.ceil(hi / passo) * passo;
  m.l = Math.max(44, 14 + 8 * Math.max(...[lo, hi, lo + passo].map(v => fmtN(+v.toFixed(6)).length))); // número grande não sai cortado
  const x0 = xs[0], x1 = xs.at(-1), X = t => m.l + (x1 === x0 ? .5 : (t - x0) / (x1 - x0)) * (W - m.l - m.r), Y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b), cor = i => `var(--s${i + 1})`, dc = t => fmtData(isoLocal(new Date(t)));
  let g = ''; for (let v = lo; v <= hi + passo / 1e3; v += passo) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grade)"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtN(+v.toFixed(6))}</text>`;
  const topo = ref.max != null ? Y(+ref.max) : m.t, base = ref.min != null ? Y(+ref.min) : H - m.b, faixa = ref.min != null || ref.max != null ? `<rect x="${m.l}" y="${topo}" width="${W - m.l - m.r}" height="${Math.max(0, base - topo)}" fill="var(--faixa)"/>` : '';
  el.className = 'graf'; el.innerHTML = `${series.length > 1 ? `<div class="leg">${series.map((s, i) => `<span><i style="background:${cor(i)}"></i>${esc(s.nome)}</span>`).join('')}</div>` : faixa ? '<div class="leg"><span><i style="background:var(--faixa);height:10px"></i>Faixa de referência mais recente</span></div>' : ''}
    <svg viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="Gráfico de ${esc(series.map(s => s.nome).join(' e '))}: ${xs.length} registros de ${dc(x0)} a ${dc(x1)}. Os valores estão na lista abaixo.">${faixa}${g}<text x="${m.l}" y="${H - 6}">${dc(x0)}</text><text x="${W - m.r}" y="${H - 6}" text-anchor="end">${dc(x1)}</text>
    <line class="mira" y1="${m.t}" y2="${H - m.b}" stroke="var(--muted)" visibility="hidden"/>${series.map((s, i) => `<polyline fill="none" stroke="${cor(i)}" stroke-width="2" stroke-linejoin="round" points="${s.pts.map(p => `${X(p[0])},${Y(p[1])}`).join(' ')}"/>${s.pts.length <= 40 ? s.pts.map(p => `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="4" fill="${cor(i)}" stroke="var(--panel)" stroke-width="2"/>`).join('') : ''}`).join('')}</svg><div class="dicag hidden"></div>`;
  const svg = $('svg', el), mira = $('.mira', el), dica = $('.dicag', el); let k = xs.length - 1;
  const mostra = i => { k = i; const x = X(xs[i]), r = svg.getBoundingClientRect(), e = r.width / W; mira.setAttribute('x1', x); mira.setAttribute('x2', x); mira.setAttribute('visibility', 'visible'); dica.classList.remove('hidden'); dica.textContent = ''; const b = document.createElement('b'); b.textContent = series.map(s => fmtN(s.pts[i][1])).join(' / '); dica.append(b, ' · ' + dc(xs[i])); dica.style.left = Math.min(r.width - 70, Math.max(70, x * e)) + 'px'; dica.style.top = svg.offsetTop + Math.min(...series.map(s => Y(s.pts[i][1]))) + 'px'; dica.style.marginTop = '-10px'; };
  const some = () => { mira.setAttribute('visibility', 'hidden'); dica.classList.add('hidden'); };
  svg.onpointermove = svg.onpointerdown = e => { const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width; mostra(xs.reduce((b, t, i) => Math.abs(X(t) - x) < Math.abs(X(xs[b]) - x) ? i : b, 0)); };
  svg.onpointerleave = svg.onblur = some; svg.onfocus = () => mostra(k); svg.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); mostra(Math.min(xs.length - 1, Math.max(0, k + d))); } };
}

// ---------- casal e usuários ----------
const convites = () => casal() ? [] : D.casais.filter(c => c.status === 'pendente' && c.convidante !== eu);
function abrirCasal() {
  const c = casal(), env = D.casais.find(x => x.status === 'pendente' && x.convidante === eu), cs = convites();
  janela('Casal', (c ? `<p>Você e <b>${esc(nomePar())}</b> estão vinculados.</p><p class="dica">Cada um vê só o que o outro marcar como compartilhado. Os dois podem remarcar os compromissos do casal. Criança compartilhada fica com os dois: ambos veem e lançam a agenda, os remédios e as medições dela. Fotos e PDFs continuam só com quem enviou.</p><button class="btn danger" data-st="encerrado:${c.id}">Desfazer vínculo</button>`
    : (cs.map(x => `<div class="aviso info"><b>${esc(x.convidante_nome)}</b> quer vincular a conta com você. Nada do que você já cadastrou passa a aparecer sozinho.<div class="linha" style="margin:8px 0 0"><button class="btn primary small" data-st="ativo:${x.id}">Aceitar</button><button class="btn small" data-st="recusado:${x.id}">Recusar</button></div></div>`).join(''))
    + (env ? `<p>Convite enviado para <b>${esc(env.convidado_email)}</b>. Ele aparece quando a pessoa entrar no site.</p><button class="btn" data-st="encerrado:${env.id}">Cancelar convite</button>`
      : `<p class="dica">Convide pelo e-mail. A pessoa precisa ter acesso ao site e aceitar. Depois, vocês escolhem o que compartilhar, registro por registro.</p><form class="linha" id="fCasal"><input type="email" name="e" required placeholder="e-mail da outra pessoa" aria-label="E-mail da outra pessoa" style="flex:1"><button class="btn primary">Convidar</button></form>`)),
    async (b, d, fim) => { if (!b.dataset.st) return; const [s, id] = b.dataset.st.split(':'); if (s === 'encerrado' && c && !await confirmar('Desfazer vínculo?', 'Vocês deixam de ver os registros um do outro, e tudo o que estava compartilhado volta a ser só de quem criou.' + (criancas().length ? ' O que é de uma criança fica com quem a cadastrou, inclusive o que o outro lançou.' : '') + ' Nada é apagado.', 'Desfazer')) return;
      await tentar(async () => { await ok(sb.from('casais').update({ status: s }).eq('id', +id).select().single()); fim(); await atualizar(); toast({ ativo: 'Vínculo criado.', recusado: 'Convite recusado.', encerrado: 'Pronto.' }[s]); }); });
  const f = $('#fCasal'); if (f) f.onsubmit = e => { e.preventDefault(); tentar(async () => { await ok(sb.from('casais').insert({ convidado_email: f.e.value }).select().single()); f.closest('dialog').remove(); await atualizar(); toast('Convite criado.'); }); };
}
async function abrirUsuarios() {
  const l = await tentar(() => ok(sb.from('usuarios_autorizados').select('*').order('criado_em', { ascending: true }))); if (!l) return;
  janela('Pessoas com acesso', `${l.map(u => `<div class="item"><div class="c"><b>${esc(u.nome || u.email)}</b><small>${esc(u.email)}${u.admin ? ' · administrador' : ''}</small></div>${u.email === email ? '' : `<button class="btn small danger" data-tirar="${esc(u.email)}">Tirar acesso</button>`}</div>`).join('')}
    <form class="linha" id="fUsu" style="margin-top:12px"><input type="email" name="e" required placeholder="e-mail" aria-label="E-mail" style="flex:1"><input name="n" required placeholder="nome" aria-label="Nome" style="flex:1"><button class="btn primary">Dar acesso</button></form><p class="dica">Cada pessoa vê só os próprios dados. Avise que quem administra o banco no Supabase consegue, tecnicamente, ver tudo.</p>`,
    async (b, d, fim) => { if (b.dataset.tirar && await confirmar('Tirar acesso?', `${b.dataset.tirar} não poderá mais entrar. Os dados não são apagados.`, 'Tirar')) await tentar(async () => { await ok(sb.from('usuarios_autorizados').delete().eq('email', b.dataset.tirar)); fim(); abrirUsuarios(); }); });
  const f = $('#fUsu'); f.onsubmit = e => { e.preventDefault(); tentar(async () => { await ok(sb.from('usuarios_autorizados').insert({ email: f.e.value.trim().toLowerCase(), nome: f.n.value.trim() })); f.closest('dialog').remove(); abrirUsuarios(); }); };
}

// ---------- cliques ----------
const TAB = { limites_salus: 'limites' };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const s = b.dataset;
  if ('sair' in s) return (async () => { // ao sair, nada de saúde fica guardado no aparelho
    if (faltaLancar() && !await confirmar('Sair e perder a lista?', `A carga inicial tem ${plural(faltaLancar(), 'documento não lançado', 'documentos não lançados')}. Ao sair, a lista é apagada deste aparelho. Para continuar depois, só feche a página.`, 'Sair')) return;
    listaPronta = false; clearTimeout(esperaLista); if (eu) await esquecerLista(); await sb.auth.signOut({ scope: 'local' }); location.reload(); })();
  if (b.id === 'btnCasal' || 'casal' in s) return abrirCasal(); if (b.id === 'btnUsuarios') return abrirUsuarios();
  if (!b.closest('#telaApp')) return;
  if ('limpaBusca' in s) return ir(aba); if ('buscatudo' in s) { V.buscaTudo = s.buscatudo; return desenhar(); }
  if (s.aba) return ir(s.aba); if ('carga' in s) return ir('carga'); if ('copia' in s) return abrirCopia();
  if (s.atalho) return ATALHOS[s.atalho][2]();
  if ('personalizar' in s) return abrirAtalhos();
  if (s.novo) return novo(s.novo);
  if (s.abrir) { const [t, id] = s.abrir.split(':'); const r = D[TAB[t] || t].find(x => x.id === +id); return r ? abrirForm(t, r) : tentar(async () => { await atualizar(); toast('Esse registro não existe mais.'); }); }
  if (s.excluir) { const [t, id] = s.excluir.split(':'), r = D[t].find(x => x.id === +id); return r && excluir(t, r); }
  if (s.ver) return abrirArquivo(s.ver); if ('vera' in s) return abrirVera(); if ('csv' in s) return baixarCsv();
  if (s.despesa) { const a = D.agenda.find(x => x.id === +s.despesa); return abrirForm('despesas', null, { agenda_id: a.id, categoria: CATEG[a.tipo], descricao: a.titulo, fornecedor: a.profissional || a.local, pessoa_id: a.pessoa_id, data_despesa: isoLocal(new Date(a.inicio)) }, () => tentar(async () => { if (a.situacao === 'Agendado') { await ok(sb.from('agenda').update({ situacao: 'Realizado' }).eq('id', a.id)); await atualizar(); } })); }
  if (s.semcusto) { const a = D.agenda.find(x => x.id === +s.semcusto); return tentar(async () => { await ok(sb.from('despesas').insert({ agenda_id: a.id, categoria: CATEG[a.tipo], descricao: a.titulo, pessoa_id: a.pessoa_id, data_despesa: isoLocal(new Date(a.inicio)), situacao: 'Não pedir', observacoes: 'Sem custo' })); await atualizar(); }); }
  if (s.dose) { const [id, h, sit] = s.dose.split('|'), m = D.medicamentos.find(x => x.id === +id); b.disabled = true; return tentar(async () => { try { await ok(sb.from('doses').insert({ medicamento_id: m.id, data: hoje(), horario: h || null, situacao: sit, quantidade: m.qtd_por_dose })); } finally { await atualizar(); } }).then(() => b.disabled = false); }
  if (s.desfaz) return tentar(async () => { await ok(sb.from('doses').delete().eq('id', +s.desfaz)); await atualizar(); });
  if (s.comprei) { const m = D.medicamentos.find(x => x.id === +s.comprei), d = janela(`Comprei ${m.nome}`, `<form class="linha"><input name="q" inputmode="decimal" required placeholder="Quantas unidades" aria-label="Quantas unidades" style="flex:1"><button class="btn primary">Somar ao estoque</button></form>`);
    $('form', d).onsubmit = ev => { ev.preventDefault(); tentar(async () => { const q = lerNum(ev.target.q.value); if (!(q > 0)) throw new Error('Informe a quantidade.'); await ok(sb.from('medicamentos').update({ estoque: Math.max(0, Number(m.estoque || 0)) + q }).eq('id', m.id)); d.remove(); await atualizar(); toast('Estoque atualizado. Lance a nota em Ressarcimento.'); }); }; return; }
  if (s.passa) { const [q, id] = s.passa.split('|'); b.disabled = true; return tentar(() => passarPessoa(q, D.despesas.find(x => x.id === +id))).then(() => b.disabled = false); }
  if (s.escnota) return escolherNota(D.despesas.find(x => x.id === +s.escnota));
  if (s.escrec) return escolherRec(D.despesas.find(x => x.id === +s.escrec));
  if (s.ligar) { const [d, r] = s.ligar.split('|'); b.disabled = true; return tentar(async () => { try { await ok(sb.from('despesas').update({ receita_id: +r }).eq('id', +d).select().single()); await atualizar(); toast('Receita e nota ligadas. Para trocar, abra a despesa.'); } finally { b.disabled = false; } }); }
  if (s.tipo) return tipoENome(D.receitas.find(x => x.id === +s.tipo));
  if (s.notasde) return escolherNotaDe(D.receitas.find(x => x.id === +s.notasde));
  if ('confcpf' in s) return conferirCpfs();
  if ('descricoes' in s) return padronizarDescricoes();
  if (s.naodesp) return naoEhDespesa(D.despesas.find(x => x.id === +s.naodesp));
  if (s.enviada) { const d = D.despesas.find(x => x.id === +s.enviada); return (async () => { if (d.pendencias.length && !await confirmar('Marcar mesmo com pendências?', `Falta resolver: ${d.pendencias.join('; ')}. O pedido pode ser indeferido.`, 'Marcar')) return; await tentar(async () => { await ok(sb.from('despesas').update({ situacao: 'Enviada', data_envio: hoje() }).eq('id', d.id)); await atualizar(); }); })(); }
  if (s.mes) { if (s.mes === '0') { V.mes = hoje().slice(0, 7); V.dia = hoje(); } else { const [y, m] = V.mes.split('-').map(Number); V.mes = isoLocal(new Date(y, m - 1 + +s.mes, 1)).slice(0, 7); } return desenhar(); }
  if ('grupo' in s) { V.grupo = s.grupo; return desenhar(); }
  if ('quem' in s) { V.quem = s.quem; V.pessoaMed = V.pessoaEx = +s.quem || ''; return desenhar(); }
  if (s.compdocs) { const l = soEuDe(pessoa(+s.compdocs)), nomes = l.slice(0, 12).map(x => x.nome).join('; ') + (l.length > 12 ? `; e mais ${l.length - 12}` : ''); return (async () => { if (l.length && await confirmar(`Compartilhar ${plural(l.length, 'documento', 'documentos')}?`, `${nomePar()} passa a ver os dados de: ${nomes}. A foto ou o PDF só abre no seu login.`, 'Compartilhar')) await tentar(async () => {
    try { for (const t of new Set(l.map(x => x.t))) await ok(sb.from(t).update({ visibilidade: 'casal' }).in('id', l.filter(x => x.t === t).map(x => x.id)).select()); } finally { await atualizar(); } toast('Compartilhados.'); }); })(); }
  if (s.juntar) { const p = pessoa(+s.juntar); return (async () => { if (await confirmar(`Compartilhar ${p.nome}?`, `${nomePar()} passa a ver a ficha, a agenda, os remédios, as medições e os exames de ${p.nome}, inclusive o que já foi lançado. Os dois poderão lançar.`, 'Compartilhar')) await tentar(async () => { await ok(sb.from('pessoas').update({ visibilidade: 'casal' }).eq('id', p.id).select().single()); await atualizar(); toast('Compartilhada.'); }); })(); }
  const troca = { dia: 'dia', tipomed: 'tipoMed', sub: 'sub', filtro: 'filtro', subex: 'subEx', exame: 'exame' }; for (const k in troca) if (k in s) { V[troca[k]] = s[k]; return desenhar(); }
});
document.addEventListener('change', e => { const m = { pessoaMed: 'pessoaMed', pessoaEx: 'pessoaEx', selExame: 'exame', ano: 'ano' }[e.target.id]; if (m) { V[m] = e.target.value; desenhar(); } });

let esperaBusca; $('#busca').addEventListener('input', e => { clearTimeout(esperaBusca); esperaBusca = setTimeout(() => { V.busca = e.target.value.trim(); if (!V.busca) V.buscaTudo = ''; desenhar(); }, 200); });
$('#busca').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); }); // fecha o teclado do celular

// ---------- entrada ----------
const mostrar = id => ['telaLogin', 'telaSemAcesso', 'telaApp'].forEach(t => $('#' + t).classList.toggle('hidden', t !== id));
$('#formLogin').onsubmit = async e => { e.preventDefault(); const b = $('button', e.target), m = $('#loginMsg'); b.disabled = true; const { error } = await sb.auth.signInWithOtp({ email: $('#loginEmail').value.trim().toLowerCase(), options: { emailRedirectTo: location.origin + location.pathname } }); b.disabled = false; m.className = 'msg ' + (error ? 'err' : 'ok'); m.textContent = error ? 'Não foi possível enviar: ' + explicar(error) : 'Pronto! Abra seu e-mail e clique no link para entrar.'; };
let iniciado = false;
async function iniciar(session) {
  if (iniciado && session?.user.id !== eu) return location.reload(); // saiu ou trocou de conta em outra aba: limpa a tela
  if (!session) { if (erroLink) { $('#loginMsg').className = 'msg err'; $('#loginMsg').textContent = 'O link de entrada venceu ou já foi usado. Peça outro.'; } return mostrar('telaLogin'); }
  if (iniciado) return; iniciado = true; eu = session.user.id; email = session.user.email.toLowerCase();
  try {
    const u = (await ok(sb.from('usuarios_autorizados').select('*').eq('email', email)))[0]; if (!u) { $('#semEmail').textContent = email; return mostrar('telaSemAcesso'); }
    admin = u.admin; await carregar(); const nome = u.nome || email.split('@')[0];
    if (!D.perfis.some(p => p.id === eu)) { await ok(sb.from('perfis').insert({ nome })); if (!D.pessoas.some(meu)) await ok(sb.from('pessoas').insert({ nome, parentesco: 'Eu' })); await carregar(); }
    $('#quem').textContent = D.perfis.find(p => p.id === eu)?.nome || nome; $('#btnUsuarios').classList.toggle('hidden', !admin); let aberta = false; listaLida = recuperarLista().then(() => { if (aberta) rel(); }); await Promise.race([listaLida, new Promise(r => setTimeout(r, 3000))]); mostrar('telaApp'); desenhar(); aberta = true; // a lista guardada que demora a abrir aparece depois, e a busca espera por ela (lerPasta)
    let espera; const rel = () => { clearTimeout(espera); espera = setTimeout(recarrega, 300); }; // vários avisos seguidos viram uma atualização só
    const recarrega = () => { if (!$('dialog[open]') && !CG.andando) tentar(async () => { await carregar(); if (!document.activeElement?.matches('#tela :is(input,textarea,select)')) desenhar(); }); }; // não redesenha enquanto a pessoa digita
    ['agenda', 'casais', 'medicamentos', 'doses'].reduce((c, table) => c.on('postgres_changes', { event: '*', schema: 'public', table }, rel), sb.channel('casal')).subscribe();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) rel(); });
  } catch (e) { iniciado = false; mostrar('telaLogin'); $('#loginMsg').className = 'msg err'; $('#loginMsg').textContent = explicar(e) + ' Se continuar, recarregue a página.'; }
}
// só depois de todos os arquivos do site carregarem; e fora do callback, porque chamar o banco ali dentro trava a biblioteca
document.addEventListener('DOMContentLoaded', () => sb.auth.onAuthStateChange((_, s) => setTimeout(() => iniciar(s), 0)));
