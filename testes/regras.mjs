import { criar, como, ANA, BETO, CAIO, INTRUSO } from './base.mjs';
const db = await criar('2026-12-28'); let ok = 0, ruim = 0;
const t = (n, c, extra) => { c ? ok++ : (ruim++, console.log('FALHOU:', n, extra ?? '')); };
const erro = async (n, p, re) => { try { await p; t(n, false, 'não deu erro'); } catch (e) { t(n, !re || re.test(e.message), e.message); } };
const q = (u, s, a) => como(db, u, s, a);
const um = async (u, s, a) => (await q(u, s, a))[0];

// --- acesso
await erro('anônimo não lê', q(null, 'select * from pessoas'), /permission denied/);
t('não autorizado não vê', (await q(INTRUSO, 'select * from usuarios_autorizados')).length === 0);
await erro('não autorizado não grava', q(INTRUSO, `insert into pessoas(nome) values('x')`), /row-level security/);
await erro('comum não dá acesso', q(BETO, `insert into usuarios_autorizados(email) values('z@z.com')`), /row-level security/);
t('admin dá acesso', (await q(ANA, `insert into usuarios_autorizados(email) values('z@z.com') returning email`)).length === 1);
await q(ANA, `delete from usuarios_autorizados where email='ana@teste.com'`);
t('admin não se rebaixa', (await q(ANA, `update usuarios_autorizados set admin=false where email='ana@teste.com' returning 1`)).length === 0);
t('admin muda o acesso de outro', (await q(ANA, `update usuarios_autorizados set nome='Zé' where email='z@z.com' returning 1`)).length === 1);
await erro('comum não vira admin', q(BETO, `insert into usuarios_autorizados(email,admin) values('beto2@teste.com',true)`), /row-level/);
t('comum não se promove', (await q(BETO, `update usuarios_autorizados set admin=true returning 1`)).length === 0);
t('admin não se exclui', (await q(ANA, 'select 1 from usuarios_autorizados where admin')).length === 1);
for (const [u, n] of [[ANA, 'Ana'], [BETO, 'Beto'], [CAIO, 'Caio']]) await q(u, 'insert into perfis(nome) values($1)', [n]);

await q(ANA, `update perfis set atalhos='{agenda,despesa}'`);
t('atalhos são de cada um', (await um(ANA, 'select atalhos from perfis')).atalhos.join() === 'agenda,despesa' && (await um(BETO, 'select atalhos from perfis')).atalhos === null);

t('data da cópia vale a hora do banco', (await um(ANA, "update perfis p set copia_em = j.copia_em from json_populate_record(null::perfis, '{\"copia_em\":\"now\"}') j returning p.copia_em > now() - interval '1 minute' and p.copia_em <= now() as c")).c);
t('data da cópia é de cada um', (await um(BETO, 'select copia_em from perfis')).copia_em === null);

// --- casal
const pa = (await um(ANA, `insert into pessoas(nome,salus) values('Ana','titular') returning id`)).id;
const pb = (await um(BETO, `insert into pessoas(nome,salus) values('Beto','titular') returning id`)).id;
await q(ANA, `insert into agenda(titulo,inicio,visibilidade,pessoa_id) values('Segredo',now(),'eu',$1),('Juntos',now(),'casal',$1)`, [pa]);
t('sem vínculo ninguém vê', (await q(BETO, 'select * from agenda')).length === 0);
await erro('não convida a si mesmo', q(ANA, `insert into casais(convidado_email) values('Ana@teste.com')`), /outra pessoa/);
const c1 = (await um(ANA, `insert into casais(convidado_email,status,convidado) values(' BETO@teste.com ','ativo',$1) returning *`, [BETO]));
t('convite nasce pendente', c1.status === 'pendente' && c1.convidado === null && c1.convidante_nome === 'Ana', c1);
t('pendente ainda não compartilha', (await q(BETO, 'select * from agenda')).length === 0);
await erro('quem convida não aceita', q(ANA, `update casais set status='ativo' where id=$1`, [c1.id]), /não permitida/);
t('terceiro não enxerga convite', (await q(CAIO, `update casais set status='ativo' returning id`)).length === 0);
t('convidado aceita', (await um(BETO, `update casais set status='ativo' returning convidado`)).convidado === BETO);
const v = await q(BETO, 'select * from agenda');
t('par vê só o que é do casal', v.length === 1 && v[0].titulo === 'Juntos', v);
t('terceiro continua sem ver', (await q(CAIO, 'select * from agenda')).length === 0);
t('ficha privada não aparece', (await q(BETO, 'select * from pessoas')).length === 1);
t('par vê o nome', (await q(BETO, 'select nome from perfis')).length === 2);
t('par remarca evento do casal', (await q(BETO, `update agenda set inicio=now()+interval '1 day' where titulo='Juntos' returning id`)).length === 1);
await erro('par não esconde evento', q(BETO, `update agenda set visibilidade='eu' where titulo='Juntos'`), /Só quem criou|row-level/);
await erro('par não toma posse', q(BETO, `update agenda set dono=$1 where titulo='Juntos'`, [BETO]), /dono/);
t('par não exclui', (await q(BETO, `delete from agenda returning id`)).length === 0);
await erro('não usa ficha alheia', q(BETO, `insert into agenda(titulo,inicio,pessoa_id) values('x',now(),$1)`, [pa]), /foreign key/);
await erro('não grava em nome do outro', q(BETO, `insert into agenda(titulo,inicio,dono) values('x',now(),$1)`, [ANA]), /row-level/);
await erro('vínculo único', q(BETO, `insert into casais(convidado_email) values('caio@teste.com')`), /vínculo ativo/);
const c2 = await um(CAIO, `insert into casais(convidado_email) values('beto@teste.com') returning id`);
await erro('não aceita segundo vínculo', q(BETO, `update casais set status='ativo' where id=$1`, [c2.id]), /vínculo ativo/);

// --- remédios e estoque
const m = (await um(ANA, `insert into medicamentos(nome,estoque,qtd_por_dose,horarios,visibilidade,pessoa_id) values('Losartana',10,2,'{08:00}','casal',$1) returning id`, [pa])).id;
const est = async () => Number((await um(ANA, 'select estoque from medicamentos where id=$1', [m])).estoque);
await q(ANA, `insert into doses(medicamento_id,data,horario,situacao,quantidade) values($1,'2026-12-28','08:00','Tomei',2)`, [m]);
t('tomar baixa estoque', await est() === 8, await est());
await erro('dose não repete', q(ANA, `insert into doses(medicamento_id,data,horario,situacao) values($1,'2026-12-28','08:00','Tomei')`, [m]), /duplicate/);
await q(ANA, `update doses set situacao='Pulei'`); t('trocar para pulei devolve', await est() === 10, await est());
await q(ANA, `update doses set situacao='Tomei'`); await q(ANA, `delete from doses`); t('desfazer devolve', await est() === 10, await est());
await q(ANA, `insert into doses(medicamento_id,data,situacao) values($1,'2026-12-28','Tomei')`, [m]);
t('par vê dose do remédio compartilhado', (await q(BETO, 'select * from doses')).length === 1);
for (const h of ['<img src=x onerror=alert(1)>', '8:00', '24:00', '08:00|x', '']) await erro('horário inválido ' + h, q(BETO, 'insert into medicamentos(nome,horarios) values($1,$2)', ['x', [h]]), /medicamentos_horarios_formato/);
await erro('horário nulo', q(BETO, `insert into medicamentos(nome,horarios) values('x',array[null]::text[])`), /medicamentos_horarios_formato/);
t('horários válidos', (await q(BETO, `insert into medicamentos(nome,horarios) values('x','{}'),('y','{00:00,23:59}') returning 1`)).length === 2);
await erro('par não registra dose', q(BETO, `insert into doses(medicamento_id,data,situacao) values($1,'2026-12-28','Tomei')`, [m]), /foreign key|row-level/);
await erro('pressão exige dois valores', q(ANA, `insert into medicoes(tipo,valor) values('Pressão',120)`), /check/);

// --- ressarcimento
const rec = async (o = {}) => { const x = { pessoa_id: pa, data_emissao: '2026-12-01', profissional: 'Dra. X', registro: 'CRM 1', itens: 'Losartana', em_nome_ok: true, legivel_ok: true, arquivo: 'a/r.pdf', uso_continuo: false, ...o };
  const k = Object.keys(x); return (await um(ANA, `insert into receitas(${k}) values(${k.map((_, i) => '$' + (i + 1))}) returning id`, Object.values(x))).id; };
const desp = async (o = {}) => { const x = { pessoa_id: pa, categoria: 'Medicamento', descricao: 'd', fornecedor: 'Farmácia', data_despesa: '2026-12-10', valor: 50, comprovante_tipo: 'Nota fiscal', comprovante_numero: '1', comprovante_arquivo: 'a/n.pdf', cpf_ok: true, exclusiva_ok: true, requisitos_ok: true, ...o };
  const k = Object.keys(x); const id = (await um(ANA, `insert into despesas(${k}) values(${k.map((_, i) => '$' + (i + 1))}) returning id`, Object.values(x))).id;
  return um(ANA, 'select * from despesas_conferidas where id=$1', [id]); };
const so = (n, d, re) => t(n, d.pendencias.length === 1 && re.test(d.pendencias[0]), d.pendencias);
const limpo = (n, d) => t(n, d.pendencias.length === 0, d.pendencias);
const r1 = await rec();
limpo('medicamento completo', await desp({ receita_id: r1 }));
so('sem receita', await desp(), /Falta a receita/);
limpo('30 dias exatos', await desp({ receita_id: await rec({ data_emissao: '2026-11-10' }) }));
so('31 dias', await desp({ receita_id: await rec({ data_emissao: '2026-11-09' }) }), /31 dias/);
limpo('uso contínuo 12 meses', await desp({ receita_id: await rec({ data_emissao: '2025-12-10', uso_continuo: true }) }));
so('uso contínuo vencido', await desp({ receita_id: await rec({ data_emissao: '2025-12-09', uso_continuo: true }) }), /12 meses/);
so('nota antes da receita', await desp({ receita_id: await rec({ data_emissao: '2026-12-11' }) }), /anterior/);
so('receita sem CRM', await desp({ receita_id: await rec({ registro: null }) }), /CRM/);
so('nota com outros itens', await desp({ receita_id: r1, exclusiva_ok: false }), /só os medicamentos/);
{ // receita para ressarcimento cobra a nota, só do dono e só enquanto falta
  const pend = async (u, id) => (await um(u, 'select pendencias from receitas_conferidas where id=$1', [id])).pendencias, a = await rec({ ressarcir: true, visibilidade: 'casal' }), b = await rec();
  t('receita marcada cobra a nota', (await pend(ANA, a)).join() === 'Falta a nota fiscal', await pend(ANA, a)); t('receita sem marca não cobra', (await pend(ANA, b)).length === 0);
  const vista = await um(BETO, 'select pendencias from receitas_conferidas where id=$1', [a]); t('cônjuge vê a receita, sem a cobrança', vista?.pendencias.length === 0, vista);
  limpo('nota ligada', await desp({ receita_id: a })); t('com a nota, para de cobrar', (await pend(ANA, a)).length === 0);
  const x = await rec({ ressarcir: true, tipo: 'Anexo' }); t('anexo não cobra nota', (await pend(ANA, x)).length === 0); await q(ANA, `update receitas set visibilidade='eu' where id=$1`, [a]);
}
{ // o CPF é só do dono, mesmo com a ficha compartilhada
  const p = (await um(ANA, `insert into pessoas(nome,visibilidade) values('Com CPF','casal') returning id`)).id, põe = (u, id, c = '52998224725') => q(u, 'insert into cpfs(pessoa_id,cpf) values($1,$2)', [id, c]); await põe(ANA, p);
  t('dono lê o CPF', (await q(ANA, 'select * from cpfs')).length === 1); for (const u of [BETO, CAIO, INTRUSO]) t('ninguém mais lê o CPF', (await q(u, 'select * from cpfs')).length === 0); await erro('anônimo não lê CPF', q(null, 'select * from cpfs'), /permission denied/);
  await erro('CPF em ficha alheia', põe(BETO, p), /foreign key|duplicate/); await erro('CPF em nome de outro', q(BETO, 'insert into cpfs(pessoa_id,cpf,dono) values($1,$2,$3)', [p, '52998224725', ANA]), /row-level security/); await erro('dois CPFs na ficha', põe(ANA, p), /duplicate/);
  await q(BETO, `update cpfs set cpf='11144477735'`); await q(BETO, 'delete from cpfs'); t('outro não muda nem apaga o CPF', (await um(ANA, 'select cpf from cpfs')).cpf === '52998224725'); await erro('CPF com letra', q(ANA, `update cpfs set cpf='abc'`), /check constraint/);
  await q(ANA, 'delete from pessoas where id=$1', [p]); t('CPF sai com a ficha', (await q(ANA, 'select * from cpfs')).length === 0);
}
so('sem CPF', await desp({ receita_id: r1, cpf_ok: false }), /CPF/);
so('sem arquivo', await desp({ receita_id: r1, comprovante_arquivo: null }), /Anexar/);
so('recibo não serve para remédio', await desp({ receita_id: r1, comprovante_tipo: 'Receita Saúde' }), /Só vale nota/);
const pn = (await um(ANA, `insert into pessoas(nome) values('Tia') returning id`)).id;
so('não dependente', await desp({ pessoa_id: pn, receita_id: await rec({ pessoa_id: pn }) }), /Falta informar na ficha de .* se é titular ou dependente/);
so('pessoas diferentes', await desp({ receita_id: await rec({ pessoa_id: pn }) }), /pessoas diferentes/);
limpo('consulta com Receita Saúde, sem receita médica', await desp({ categoria: 'Consulta médica', comprovante_tipo: 'Receita Saúde', servico_ok: true }));
so('consulta sem especificar serviço', await desp({ categoria: 'Consulta médica' }), /especifica/);
limpo('consulta em 01/10', await desp({ categoria: 'Consulta médica', servico_ok: true, data_despesa: '2026-10-01' }));
so('consulta em 30/09', await desp({ categoria: 'Psicoterapia', servico_ok: true, data_despesa: '2026-09-30' }), /outubro/);
const vac = await desp({ categoria: 'Vacina', receita_id: r1 }); limpo('vacina completa', vac); t('vacina avisa', /vacinas/.test(vac.avisos[0]), vac.avisos);
so('vacina sem receita', await desp({ categoria: 'Vacina' }), /Falta a receita/);
for (const categoria of ['Serviço hospitalar', 'Exame laboratorial']) { // a norma pede só a nota
  const x = await desp({ categoria }); limpo(categoria + ' sem requisição não é pendência', x); t(categoria + ' avisa para guardar a guia', x.avisos.length === 1 && /só a nota fiscal/.test(x.avisos[0]), x.avisos);
  const y = await desp({ categoria, receita_id: await rec({ registro: null }) }); limpo(categoria + ' com guia incompleta não é pendência', y); t(categoria + ' com guia não avisa', y.avisos.length === 0, y.avisos);
  so(categoria + ' ainda exige a nota', await desp({ categoria, comprovante_arquivo: null }), /Anexar o documento fiscal/);
  t(categoria + ' paga não avisa', (await desp({ categoria, situacao: 'Paga' })).avisos.length === 0); }
so('vacina sem receita continua pendente', await desp({ categoria: 'Vacina' }), /Falta a receita/); so('medicamento sem receita continua pendente', await desp(), /Falta a receita/);
so('coparticipação sem pagamento', await desp({ categoria: 'Coparticipação', comprovante_tipo: 'Boleto ou extrato' }), /pagamento/);
limpo('coparticipação completa', await desp({ categoria: 'Coparticipação', comprovante_tipo: 'Boleto ou extrato', pagamento_arquivo: 'a/p.pdf', cpf_ok: false, comprovante_numero: null }));
const d25 = await desp({ data_despesa: '2025-06-10', receita_id: await rec({ data_emissao: '2025-06-01' }) });
so('prazo de 2025 encerrado', d25, /Prazo encerrado em 31\/01\/2026/);
limpo('não pedir não gera pendência', await desp({ situacao: 'Não pedir', valor: null, receita_id: null }));
const vazia = await um(ANA, `insert into despesas(categoria,descricao) values('Medicamento','só o nome') returning id`);
t('incompleta é aceita e marcada', (await um(ANA, 'select pendencias from despesas_conferidas where id=$1', [vazia.id])).pendencias.length >= 8);
await q(ANA, `insert into despesas(categoria,descricao,visibilidade,pessoa_id,receita_id) values('Medicamento','compart','casal',$1,$2)`, [pa, r1]);
const dv = await q(BETO, 'select * from despesas_conferidas');
t('par vê despesa compartilhada, sem a receita privada', dv.length === 1 && dv[0].avisos.some(a => /não foi compartilhada/.test(a)), dv);
{ const v = async id => um(ANA, 'select pendencias, valida_ate from receitas_conferidas where id=$1', [id]), nu = { tipo: 'Anexo', pessoa_id: null, data_emissao: null, profissional: null, registro: null, em_nome_ok: false, legivel_ok: false };
  const a = await rec(nu), b = await rec({ ...nu, arquivo: null }), c = await rec({ tipo: 'Anexo' }); t('anexo não cobra dados de receita', (await v(a)).pendencias.length === 0); t('anexo sem arquivo é pendência', (await v(b)).pendencias.length === 1); t('anexo não tem validade', (await v(c)).valida_ate === null);
  so('anexo não vale como receita da despesa', await desp({ receita_id: c }), /anexo/); await erro('tipo desconhecido recusado', rec({ tipo: 'Outro' }), /check/); t('outro usuário não vê o anexo', (await q(BETO, 'select 1 from receitas where id=$1', [a])).length === 0); }
{ const g = async x => (await um(ANA, `insert into receitas(tipo,itens,grupo) values('Anexo','x',$1) returning id`, [x])).id, id = await g('plano'); t('tipo do anexo aparece na lista', (await um(ANA, 'select grupo from receitas_conferidas where id=$1', [id])).grupo === 'plano'); await g(null); await erro('tipo de anexo desconhecido recusado', g('qualquer'), /check/); }
t('receita privada não vaza', (await q(BETO, 'select * from receitas_conferidas')).length === 0);
await q(ANA, `insert into storage.objects(bucket_id,name) values('documentos',$1)`, [ANA + '/n.pdf']);
t('par não abre arquivos', (await q(BETO, 'select * from storage.objects')).length === 0);
await erro('não grava na pasta alheia', q(BETO, `insert into storage.objects(bucket_id,name) values('documentos',$1)`, [ANA + '/x.pdf']), /row-level/);

// --- exames
const ex = async v => (await um(ANA, `insert into exames(titulo,data,pessoa_id,visibilidade) values('Sangue','2026-12-01',$1,$2) returning id`, [pa, v])).id;
const e1 = await ex('eu'), e2 = await ex('casal');
for (const e of [e1, e2]) await q(ANA, `insert into exame_resultados(exame_id,nome,valor,unidade,ref_min,ref_max) values($1,'Glicose',92,'mg/dL',70,99)`, [e]);
t('resultados acumulam', (await q(ANA, `select * from exame_resultados where nome='Glicose'`)).length === 2);
const rp = await q(BETO, 'select * from exame_resultados');
t('par vê só resultado do exame compartilhado', rp.length === 1 && rp[0].exame_id === e2, rp);
await erro('par não inclui resultado', q(BETO, `insert into exame_resultados(exame_id,nome,valor) values($1,'X',1)`, [e2]), /foreign key/);
await erro('resultado precisa de valor', q(ANA, `insert into exame_resultados(exame_id,nome) values($1,'X')`, [e1]), /check/);
await q(ANA, 'delete from exames where id=$1', [e1]); t('excluir exame leva os resultados', (await q(ANA, 'select * from exame_resultados')).length === 1);

// --- espaço dos arquivos
await db.exec(`insert into storage.objects(bucket_id,name,metadata) values ('documentos','${ANA}/a.pdf','{"size":1000}'),('documentos','${BETO}/b.pdf','{"size":234}'),('outro','x','{"size":9}')`);
t('espaço soma os dois usuários', Number((await um(BETO, 'select public.espaco_usado() v')).v) === 1234); t('sem acesso não vê o espaço', (await um(INTRUSO, 'select public.espaco_usado() v')).v === null);
await erro('sem entrar não vê o espaço', q(null, 'select public.espaco_usado()'), /permission denied/); await db.exec("delete from storage.objects where name in ('" + ANA + "/a.pdf','" + BETO + "/b.pdf','x')");

// --- a mesma nota nos dois usuários
{ const h = '0123456789abcdef0123456789abcdef01234567', nova = async (u, num, dt, sit, arq) => (await um(u, `insert into despesas(descricao,categoria,valor,data_despesa,comprovante_numero,situacao,comprovante_arquivo) values('Particular','Vacina',20,$2,$1,$3,$4) returning id`, [num, dt, sit, arq])).id;
  const ve = async (u, id) => (await um(u, 'select no_conjuge from despesas_conferidas where id=$1', [id])).no_conjuge;
  const a1 = await nova(ANA, '7001', '2026-09-18', 'Enviada', ANA + '/' + h + '.pdf'), a2 = await nova(ANA, '7002', '2026-09-18', 'A enviar', null), a3 = await nova(ANA, '7003', '2026-09-18', 'Não pedir', null), a4 = await nova(ANA, '12', '2026-09-18', 'Enviada', null);
  const b1 = await nova(BETO, '1', '2026-09-18', 'A enviar', BETO + '/' + h + '.pdf'), b2 = await nova(BETO, '07.002', '2026-09-18', 'A enviar', null), b3 = await nova(BETO, '7003', '2026-09-18', 'A enviar', null), b4 = await nova(BETO, '7001', '2026-09-19', 'A enviar', null), b5 = await nova(BETO, '12', '2026-09-18', 'A enviar', null), b6 = await nova(BETO, null, '2026-09-18', 'A enviar', null);
  const x = await ve(BETO, b1); t('mesmo arquivo: mostra a que já foi', x?.id === a1 && x.situacao === 'Enviada' && Object.keys(x).length === 5, x); t('mesmo número e data', (await ve(BETO, b2))?.id === a2); t('vale para os dois lados', (await ve(ANA, a1))?.id === b1);
  t('sem relação: outra data, número curto, sem número e não pedir', (await Promise.all([b3, b4, b5, b6].map(i => ve(BETO, i)))).every(v => v === null)); t('a nota do cônjuge segue sem aparecer', (await q(BETO, 'select 1 from despesas_conferidas where id = any($1)', [[a1, a2, a3, a4]])).length === 0);
  const c1 = await nova(CAIO, '7001', '2026-09-18', 'A enviar', CAIO + '/' + h + '.pdf'); t('quem não é do casal não vê nada', (await ve(CAIO, c1)) === null); await db.query('delete from despesas where id = any($1)', [[a1, a2, a3, a4, b1, b2, b3, b4, b5, b6, c1]]); }

// --- desfazer vínculo
await q(BETO, `update casais set status='encerrado' where status='ativo'`);
t('desfeito, para de ver', (await q(BETO, 'select * from agenda')).length === 0 && (await q(BETO, 'select * from despesas_conferidas')).length === 0);
const TV = ['pessoas', 'agenda', 'medicamentos', 'medicoes', 'receitas', 'despesas', 'exames'];
for (const x of TV) t('nada segue compartilhado em ' + x, (await db.query(`select count(*)::int n from ${x} where visibilidade='casal'`)).rows[0].n === 0);
t('desfazer não muda o dono nem apaga', (await q(ANA, `select 1 from agenda where titulo='Juntos'`)).length === 1);
// novo par não herda o que foi mostrado ao anterior; convite antigo perde o efeito
await q(ANA, `update agenda set visibilidade='eu'`);
const c3 = await um(ANA, `insert into casais(convidado_email) values('caio@teste.com') returning id`); await q(CAIO, `update casais set status='ativo' where id=$1`, [c3.id]);
for (const x of TV) t('novo par não vê nada antigo em ' + x, (await q(CAIO, `select 1 from ${x} where dono=$1`, [ANA])).length === 0);
t('convite de Caio caiu ao formar outro vínculo', (await db.query('select status from casais where id=$1', [c2.id])).rows[0].status === 'encerrado');
await erro('convite antigo não é aceito', q(BETO, `update casais set status='ativo' where id=$1`, [c2.id]), /não permitida/);
await q(CAIO, `update casais set status='encerrado' where id=$1`, [c3.id]);
await erro('não reativa sozinho', q(ANA, `update casais set status='ativo' where id=$1`, [c1.id]), /não permitida/);
console.log(`${ok} passaram, ${ruim} falharam`); process.exit(ruim ? 1 : 0);
