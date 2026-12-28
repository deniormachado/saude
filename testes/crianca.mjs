// Regras da criança: um login só, dois pais cuidando.
import { criar, como, ANA, BETO, CAIO } from './base.mjs';
const db = await criar('2026-12-28'); let ok = 0, ruim = 0;
const t = (n, a, b = true) => { const x = JSON.stringify(a), y = JSON.stringify(b); x === y ? ok++ : (ruim++, console.log('FALHOU:', n, '\n  veio    ', x, '\n  esperado', y)); };
const erro = async (n, p, re) => { try { await p; t(n, 'não deu erro', ''); } catch (e) { t(n, re.test(e.message) || e.message); } };
const q = (u, s, a) => como(db, u, s, a), um = async (u, s, a) => (await q(u, s, a))[0], conta = async (u, tab) => (await q(u, `select 1 from ${tab}`)).length;
for (const [u, n] of [[ANA, 'Ana'], [BETO, 'Beto'], [CAIO, 'Caio']]) { await q(u, 'insert into perfis(nome) values($1)', [n]); await q(u, 'insert into pessoas(nome) values($1)', [n]); }
const vincula = async (a, b, e) => { const { id } = await um(a, 'insert into casais(convidado_email) values($1) returning id', [e]); await q(b, `update casais set status='ativo' where id=$1`, [id]); return id; };
const lia = (await um(ANA, `insert into pessoas(nome,parentesco,crianca) values('Lia','Filho(a)',true) returning id`)).id, mae = (await um(ANA, `insert into pessoas(nome,parentesco) values('Vó','Pai/Mãe') returning id`)).id;
const ped = (await um(ANA, `insert into agenda(titulo,inicio,pessoa_id) values('Pediatra',now(),$1) returning id,visibilidade`, [lia]));
t('ficha não compartilhada: registro é só meu', ped.visibilidade, 'eu');
await q(ANA, `insert into exames(pessoa_id,titulo,data) values($1,'Hemograma','2026-12-01')`, [lia]); await q(ANA, `insert into agenda(titulo,inicio) values('Segredo da Ana',now())`);
let k = await vincula(ANA, BETO, 'beto@teste.com');
t('vincular não compartilha a criança sozinho', [await conta(BETO, 'pessoas'), await conta(BETO, 'agenda')], [1, 0]);
await erro('par não lança para criança não compartilhada', q(BETO, `insert into agenda(titulo,inicio,pessoa_id) values('x',now(),$1)`, [lia]), /foreign key|row-level/);

// --- compartilhada
await q(ANA, `update pessoas set visibilidade='casal' where id=$1`, [lia]);
t('par vê a criança, a agenda e o exame que já existiam', [(await q(BETO, 'select nome from pessoas order by id')).map(x => x.nome), (await q(BETO, 'select titulo from agenda')).map(x => x.titulo), await conta(BETO, 'exames')], [['Beto', 'Lia'], ['Pediatra'], 1]);
const vac = await um(BETO, `insert into agenda(titulo,inicio,pessoa_id) values('Vacina',now(),$1) returning id,dono,visibilidade`, [lia]);
t('par lança na agenda dela, no login em que ela está', [vac.dono, vac.visibilidade], [ANA, 'casal']);
t('os dois veem os dois compromissos', [(await q(ANA, 'select 1 from agenda where pessoa_id=$1', [lia])).length, await conta(BETO, 'agenda')], [2, 2]);
t('"só eu" não vale para a criança compartilhada', (await um(ANA, `insert into agenda(titulo,inicio,pessoa_id,visibilidade) values('Dentista',now(),$1,'eu') returning visibilidade`, [lia])).visibilidade, 'casal');
const rem = await um(BETO, `insert into medicamentos(nome,pessoa_id,horarios,estoque) values('Antibiótico',$1,'{08:00}',10) returning id,dono`, [lia]); t('par cadastra remédio', rem.dono, ANA);
const dose = await um(BETO, `insert into doses(medicamento_id,data,horario,situacao) values($1,'2026-12-28','08:00','Tomei') returning id,dono`, [rem.id]); t('par registra a dose', dose.dono, ANA);
await erro('a mesma dose não entra duas vezes', q(ANA, `insert into doses(medicamento_id,data,horario,situacao) values($1,'2026-12-28','08:00','Tomei')`, [rem.id]), /doses_medicamento_id_data_horario_key/);
t('estoque desce uma vez só', Number((await um(ANA, 'select estoque from medicamentos where id=$1', [rem.id])).estoque), 9);
await q(BETO, 'delete from doses where id=$1', [dose.id]); t('par desfaz a dose e o estoque volta', Number((await um(ANA, 'select estoque from medicamentos where id=$1', [rem.id])).estoque), 10);
t('par altera o remédio', (await q(BETO, `update medicamentos set dose='5 ml' where id=$1 returning 1`, [rem.id])).length, 1);
await q(BETO, `insert into medicoes(tipo,valor,pessoa_id) values('Temperatura',38.2,$1)`, [lia]); t('par anota febre', await conta(ANA, 'medicoes'), 1);
t('par exclui o que é da criança', (await q(BETO, 'delete from agenda where id=$1 returning 1', [vac.id])).length, 1);
await erro('par não muda a pessoa', q(BETO, 'update medicamentos set pessoa_id=null where id=$1', [rem.id]), /Só quem criou/);
await erro('par não troca o dono', q(BETO, 'update medicamentos set dono=$2 where id=$1', [rem.id, BETO]), /dono/);
t('par não altera nem exclui a ficha', [(await q(BETO, `update pessoas set nome='x' where id=$1 returning 1`, [lia])).length, (await q(BETO, 'delete from pessoas where id=$1 returning 1', [lia])).length], [0, 0]);
await erro('exame continua com quem cadastrou a criança', q(BETO, `insert into exames(pessoa_id,titulo,data) values($1,'x','2026-12-01')`, [lia]), /row-level/);
await erro('despesa também', q(BETO, `insert into despesas(pessoa_id,descricao,categoria) values($1,'x','Vacina')`, [lia]), /foreign key|row-level/);

// --- só criança: adulto compartilhado continua só leitura
await q(ANA, `update pessoas set visibilidade='casal' where id=$1`, [mae]); const rv = (await um(ANA, `insert into medicamentos(nome,pessoa_id,visibilidade) values('Losartana',$1,'casal') returning id`, [mae])).id;
await erro('par não lança para adulto do outro', q(BETO, `insert into medicoes(tipo,valor,pessoa_id) values('Peso',50,$1)`, [mae]), /foreign key|row-level/);
await erro('nem se passando pelo outro', q(BETO, `insert into medicoes(tipo,valor,pessoa_id,dono) values('Peso',50,$1,$2)`, [mae, ANA]), /row-level/);
await erro('nem sem pessoa', q(BETO, `insert into agenda(titulo,inicio,dono,visibilidade) values('x',now(),$1,'casal')`, [ANA]), /row-level/);
await erro('nem dose de adulto', q(BETO, `insert into doses(medicamento_id,data,situacao) values($1,'2026-12-28','Tomei')`, [rv]), /row-level/);
t('nem altera ou exclui', [(await q(BETO, `update medicamentos set dose='x' where id=$1 returning 1`, [rv])).length, (await q(BETO, 'delete from medicamentos where id=$1 returning 1', [rv])).length], [0, 0]);
await erro('terceiro não lança', q(CAIO, `insert into agenda(titulo,inicio,pessoa_id) values('x',now(),$1)`, [lia]), /foreign key|row-level/);
await erro('terceiro não lança nem dizendo ser do login dela', q(CAIO, `insert into agenda(titulo,inicio,pessoa_id,dono) values('x',now(),$1,$2)`, [lia, ANA]), /row-level/);
await erro('terceiro não registra dose', q(CAIO, `insert into doses(medicamento_id,data,situacao) values($1,'2026-12-28','Tomei')`, [rem.id]), /foreign key|row-level/);
t('terceiro não vê', [await conta(CAIO, 'agenda'), await conta(CAIO, 'medicamentos'), await conta(CAIO, 'pessoas')], [0, 0, 1]);

// --- mudar de pessoa, deixar de compartilhar, desfazer o vínculo
const meuDepois = await um(ANA, `update medicoes set pessoa_id=(select id from pessoas where nome='Ana'), visibilidade='eu' where tipo='Temperatura' returning visibilidade`); t('registro que sai da criança volta a obedecer a escolha', [meuDepois.visibilidade, await conta(BETO, 'medicoes')], ['eu', 0]);
await q(ANA, `update pessoas set visibilidade='eu' where id=$1`, [lia]); t('deixar de compartilhar esconde tudo', [await conta(BETO, 'agenda'), (await q(BETO, `select 1 from medicamentos where nome='Antibiótico'`)).length, await conta(BETO, 'exames')], [0, 0, 0]);
await q(ANA, `update pessoas set visibilidade='casal' where id=$1`, [lia]); t('compartilhar de novo devolve', await conta(BETO, 'agenda'), 2);
await q(ANA, `update pessoas set crianca=false where id=$1`, [lia]); t('deixou de ser criança: volta para só eu', await conta(BETO, 'agenda'), 0); await q(ANA, `update pessoas set crianca=true where id=$1`, [lia]);
await q(BETO, `update casais set status='encerrado' where id=$1`, [k]);
t('desfeito o vínculo, tudo da criança fica com o login dela', [(await q(ANA, 'select 1 from agenda where pessoa_id=$1', [lia])).length, (await q(ANA, `select 1 from agenda where visibilidade='casal'`)).length, await conta(BETO, 'agenda'), await conta(BETO, 'pessoas')], [2, 0, 0, 1]);
k = await vincula(CAIO, ANA, 'ana@teste.com'); t('novo par não vê a criança', [await conta(CAIO, 'pessoas'), await conta(CAIO, 'agenda')], [1, 0]);
console.log(`${ok} passaram, ${ruim} falharam`); process.exit(ruim ? 1 : 0);
