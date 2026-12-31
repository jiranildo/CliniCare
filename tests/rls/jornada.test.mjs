/** Agenda sem conflito, atendimento concluído, agendamento pelo portal e documentos liberados. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco, SCHEMA } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADMIN: uuid(1), SEC: uuid(2), ANA: uuid(3), BRUNO: uuid(4), DIR: uuid(5), FIN: uuid(6), PORTAL: uuid(7), OUTRO_PORTAL: uuid(8), ADM_B: uuid(9) };
const PERFIL = { ADMIN: 'SUPER_ADMIN', SEC: 'SECRETARIA', ANA: 'PROFISSIONAL', BRUNO: 'PROFISSIONAL', DIR: 'DIRETORIA', FIN: 'FINANCEIRO', PORTAL: 'PACIENTE', OUTRO_PORTAL: 'PACIENTE' };
const PAC = { MARIA: uuid(101), JOAO: uuid(102) };
const CONSULTA = uuid(201); const EVO = uuid(301);
const DIA = 'public.hoje() + 3';
let db;
let clinica;
// Sem usuário não há clínica atual: o que o BANCO insere leva a clínica A.
const comClinica = (sql) => sql.replace(/^(insert into public\.\w+ \()([^)]*\) (?:values \(|select ))/, (_, a, b) => `${a}clinica_id, ${b}'${clinica}', `);

/** Passos [usuário, sql] em uma transação desfeita; devolve as linhas do último. */
async function passos(...lista) {
  await db.exec('begin');
  try {
    let r;
    for (const [quem, sql] of lista) {
      await db.exec(`reset role; set local app.uid = '${U[quem] || ''}'; ${quem === 'BANCO' ? '' : `set local role ${quem ? 'authenticated' : 'anon'};`}`);
      r = await db.query(quem === 'BANCO' ? comClinica(sql) : sql);
    }
    return r.rows;
  } finally {
    await db.exec('rollback');
  }
}
const recusa = (padrao, ...lista) => assert.rejects(passos(...lista), (e) => {
  assert.match(`${e.code} ${e.message}`, padrao);
  return true;
});
const marcar = (quem, horario, { prof = U.ANA, dia = DIA, pac = PAC.JOAO, mais = ['', ''] } = {}) =>
  [quem, `insert into public.agendamentos (paciente_id, profissional_id, data, horario, duracao${mais[0]}) values ('${pac}', '${prof}', ${dia}, '${horario}', 50${mais[1]}) returning id`];
const livres = (quem, prof = U.ANA, mais = '') => [quem, `select horario from public.horarios_livres('${prof}', ${DIA}, ${DIA}${mais}) order by 1`];
const horas = async (...l) => (await passos(...l)).map((r) => r.horario);

before(async () => {
  db = await criarBanco();
  for (const [nome, perfil] of Object.entries(PERFIL)) {
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [U[nome], `${nome.toLowerCase()}@a.com`, { full_name: nome }]);
    await db.query('update public.users set role = $2 where id = $1', [U[nome], perfil]);
  }
  await db.exec(`
    insert into public.pacientes (id, nome_completo, cpf, email, acesso_plataforma_ativo, valor_sessao) values
      ('${PAC.MARIA}', 'Maria', '111.222.333-44', 'portal@a.com', true, 180), ('${PAC.JOAO}', 'João', null, 'outro_portal@a.com', true, 0);
    insert into public.paciente_acessos (paciente_id, profissional_id, tipo) values ('${PAC.MARIA}', '${U.ANA}', 'atendimento');
    insert into public.agendamentos (id, paciente_id, paciente_nome, profissional_id, data, horario, duracao, valor, status) values ('${CONSULTA}', '${PAC.MARIA}', 'Maria', '${U.ANA}', public.hoje(), '09:00', 50, 200, 'em_atendimento');
    insert into public.agendamentos (paciente_id, profissional_id, data, horario, duracao) values ('${PAC.MARIA}', '${U.ANA}', ${DIA}, '09:00', 50);
    insert into public.horarios_atendimento (profissional_id, dia_semana, inicio, fim, duracao, online)
      select '${U.ANA}', d, h.i, h.f, 50, h.o from generate_series(0, 6) d, (values ('08:00', '11:20', true), ('14:00', '15:40', false)) h(i, f, o);
    insert into public.evolucoes (id, paciente_id, profissional_id, agendamento_id, evolucao, status) values ('${EVO}', '${PAC.MARIA}', '${U.ANA}', '${CONSULTA}', 'Paciente bem.', 'rascunho');`);
  await db.query('insert into auth.users values ($1, $2, now(), $3)', [U.ADM_B, 'adm@b.com', {}]);
  await db.query("select public.criar_clinica('Clínica B', 'adm@b.com')");
  clinica = (await db.query(`select clinica_id c from public.users where id = '${U.ADMIN}'`)).rows[0].c;
});
after(() => db?.close());

test('aplicar o schema de novo não muda nada', async () => {
  const conta = async () => (await db.query('select (select count(*) from public.horarios_atendimento) h, (select count(*) from public.evolucoes where concluido_em is null) e')).rows;
  const antes = await conta();
  await db.exec(SCHEMA);
  assert.deepEqual(await conta(), antes);
});

describe('conflito de agenda', () => {
  test('dois pacientes no mesmo horário do profissional são recusados, para qualquer perfil', async () => {
    for (const h of ['09:00', '09:30', '08:30']) await recusa(/23514 ANA em .*já tem consulta às 09:00/, marcar('SEC', h));
    await recusa(/já tem consulta/, marcar('ANA', '09:00', { pac: PAC.MARIA }));
    for (const h of ['08:10', '09:50']) assert.equal((await passos(marcar('SEC', h))).length, 1, h);
    assert.equal((await passos(marcar('SEC', '09:00', { prof: U.BRUNO }))).length, 1);
  });
  test('encaixe passa; cancelada e falta liberam o horário; reativar confere de novo', async () => {
    assert.equal((await passos(marcar('SEC', '09:00', { mais: [', encaixe', ', true'] }))).length, 1);
    for (const s of ['cancelado', 'faltou']) {
      const soltar = ['BANCO', `update public.agendamentos set status = '${s}' where data = ${DIA}`];
      assert.equal((await passos(soltar, marcar('SEC', '09:00'))).length, 1);
      await recusa(/já tem consulta/, soltar, marcar('SEC', '09:00'), ['SEC', `update public.agendamentos set status = 'agendado' where data = ${DIA} and status = '${s}'`]);
    }
  });
  test('mudar situação, valor ou assumir a consulta não esbarra em conflito antigo', async () => {
    const antigo = ['BANCO', marcar('', '09:00')[1]];
    assert.equal((await passos(antigo, ['SEC', `update public.agendamentos set status = 'confirmado', valor = 10 where data = ${DIA} returning 1`])).length, 2);
    await recusa(/já tem consulta/, antigo, ['SEC', `update public.agendamentos set horario = '09:10' where data = ${DIA} and paciente_id = '${PAC.JOAO}'`]);
    const semProf = ['BANCO', `insert into public.agendamentos (paciente_id, data, horario) values ('${PAC.MARIA}', ${DIA}, '09:00')`];
    assert.equal((await passos(semProf, ['ANA', `update public.agendamentos set profissional_id = '${U.ANA}' where data = ${DIA} and profissional_id is null returning 1`])).length, 1);
  });
  test('a série inteira muda de dia sem conflitar consigo mesma; horário malformado não trava', async () => {
    const serie = ['BANCO', `insert into public.agendamentos (paciente_id, profissional_id, data, horario, agendamento_serie_id) select '${PAC.JOAO}', '${U.ANA}', public.hoje() + d, '16:00', 's' from unnest(array[10, 11]) d`];
    assert.equal((await passos(serie, ['SEC', "update public.agendamentos set data = data + 1 where agendamento_serie_id = 's' returning 1"])).length, 2);
    assert.equal((await passos(['BANCO', `update public.agendamentos set horario = '9' where data = ${DIA}`], marcar('SEC', '09:00'))).length, 1);
  });
  test('férias, feriado da clínica e parte do dia bloqueiam', async () => {
    const bloquear = (prof, h = 'null, null') => ['SEC', `insert into public.agenda_bloqueios (profissional_id, inicio, fim, hora_inicio, hora_fim, motivo) values (${prof}, ${DIA}, ${DIA}, ${h}, 'Férias')`];
    await recusa(/não atende: Férias/, bloquear(`'${U.ANA}'`), marcar('SEC', '16:00'));
    await recusa(/não atende/, bloquear('null'), marcar('SEC', '16:00', { prof: U.BRUNO }));
    assert.equal((await passos(bloquear(`'${U.ANA}'`), marcar('SEC', '16:00', { prof: U.BRUNO }))).length, 1);
    await recusa(/não atende/, bloquear(`'${U.ANA}'`, "'15:00', '17:00'"), marcar('SEC', '16:00'));
    assert.equal((await passos(bloquear(`'${U.ANA}'`, "'15:00', '16:00'"), marcar('SEC', '16:00'))).length, 1);
  });
});

describe('horários livres', () => {
  test('a equipe vê todos; o paciente, só os liberados para o portal', async () => {
    assert.deepEqual(await horas(livres('SEC')), ['08:00', '10:30', '14:00', '14:50']);
    assert.deepEqual(await horas(livres('PORTAL')), ['08:00', '10:30']);
  });
  test('cancelada libera os horários; a que se remarca não ocupa a si mesma, se for do próprio paciente', async () => {
    const esta = `, (select id from public.agendamentos where data = ${DIA})`;
    assert.equal((await horas(livres('SEC', U.ANA, esta))).length, 6);
    assert.equal((await horas(livres('PORTAL', U.ANA, esta))).length, 4);
    assert.equal((await passos(['BANCO', `create temp table x as select id from public.agendamentos where data = ${DIA}; `], ['BANCO', 'grant select on x to authenticated'], livres('OUTRO_PORTAL', U.ANA, ', (select id from x)'))).length, 2);
    const soltar = ['BANCO', `update public.agendamentos set status = 'cancelado' where data = ${DIA}`];
    assert.deepEqual(await horas(soltar, livres('SEC')), ['08:00', '08:50', '09:40', '10:30', '14:00', '14:50']);
    assert.deepEqual(await horas(soltar, livres('PORTAL')), ['08:00', '08:50', '09:40', '10:30']);
  });
  test('quem não usa a agenda nem o portal não consulta; profissional de outra empresa não aparece', async () => {
    for (const quem of ['FIN', '']) await recusa(/42501/, livres(quem));
    assert.deepEqual(await horas(livres('ADM_B')), []);
    assert.deepEqual(await horas(['BANCO', `update public.users set status = 'inativo' where id = '${U.ANA}'`], livres('SEC')), []);
  });
  test('cada profissional cuida dos próprios horários; a recepção, de todos', async () => {
    const novo = (quem, prof) => [quem, `insert into public.horarios_atendimento (profissional_id, dia_semana, inicio, fim) values (${prof}, 1, '08:00', '12:00') returning id`];
    for (const [quem, prof] of [['SEC', U.ANA], ['ADMIN', U.ANA], ['ANA', U.ANA]]) assert.equal((await passos(novo(quem, `'${prof}'`))).length, 1);
    for (const [quem, prof] of [['ANA', U.BRUNO], ['DIR', U.ANA], ['PORTAL', U.ANA], ['ADM_B', U.ANA]]) await recusa(/42501|23503/, novo(quem, `'${prof}'`));
    await recusa(/42501/, ['ANA', "insert into public.agenda_bloqueios (inicio, fim, motivo) values (public.hoje(), public.hoje(), 'Feriado')"]);
    await recusa(/23514/, ['SEC', `insert into public.horarios_atendimento (profissional_id, dia_semana, inicio, fim) values ('${U.ANA}', 1, '12:00', '08:00')`]);
  });
});

describe('agendamento pelo portal', () => {
  const livrar = ['BANCO', `delete from public.agendamentos where data = ${DIA}`];
  const agendar = (quem, horario = '08:00', { pac = PAC.MARIA, prof = U.ANA, dia = DIA, remarcar = 'null' } = {}) =>
    [quem, `select public.portal_agendar('${pac}', '${prof}', ${dia}, '${horario}', 'Dor', ${remarcar}) id`];
  const daMaria = (cond) => `(select id from public.agendamentos where paciente_id = '${PAC.MARIA}' and ${cond})`;
  test('marca na hora, com valor, origem e motivo, e dá acesso ao profissional', async () => {
    const r = await passos(livrar, agendar('OUTRO_PORTAL', '08:00', { pac: PAC.JOAO }), agendar('PORTAL', '08:50'),
      ['BANCO', `select horario, status, origem, motivo, valor::float valor, duracao, profissional_nome from public.agendamentos where origem = 'online' order by horario`]);
    assert.deepEqual(r, [{ horario: '08:00', status: 'agendado', origem: 'online', motivo: 'Dor', valor: 0, duracao: 50, profissional_nome: 'ANA' },
      { horario: '08:50', status: 'agendado', origem: 'online', motivo: 'Dor', valor: 180, duracao: 50, profissional_nome: 'ANA' }]);
    assert.equal((await passos(livrar, agendar('OUTRO_PORTAL', '08:00', { pac: PAC.JOAO }), ['ANA', `select 1 from public.pacientes where id = '${PAC.JOAO}'`])).length, 1);
  });
  test('horário ocupado, fora da grade, não liberado, distante ou de outra pessoa é recusado', async () => {
    await recusa(/não está mais livre/, agendar('PORTAL', '08:50'));
    for (const h of ['08:10', '14:00', '23:00']) await recusa(/não está mais livre/, livrar, agendar('PORTAL', h));
    await recusa(/não está mais livre/, livrar, agendar('PORTAL', '08:00', { prof: U.BRUNO }));
    await recusa(/60 dias/, agendar('PORTAL', '08:00', { dia: 'public.hoje() + 61' }));
    await recusa(/não está mais livre/, agendar('PORTAL', '08:00', { dia: 'public.hoje() - 1' }));
    for (const quem of ['OUTRO_PORTAL', 'SEC', 'ADM_B', '']) await recusa(/42501/, livrar, agendar(quem));
  });
  test('no máximo 3 marcações online em aberto', async () => {
    const dias = [4, 5, 6].map((d) => agendar('PORTAL', '08:00', { dia: `public.hoje() + ${d}` }));
    await recusa(/3 consultas/, livrar, ...dias, agendar('PORTAL', '08:00'));
  });
  test('confirma, remarca e cancela a própria consulta', async () => {
    const id = daMaria(`data = ${DIA}`);
    assert.equal((await passos(['PORTAL', `select public.portal_confirmar(${id})`], ['BANCO', `select status from public.agendamentos where id = ${id}`]))[0].status, 'confirmado');
    const [r] = await passos(agendar('PORTAL', '10:30', { remarcar: id }), ['BANCO', `select horario, status, origem from public.agendamentos where data = ${DIA}`]);
    assert.deepEqual(r, { horario: '10:30', status: 'agendado', origem: 'clinica' });
    const [c] = await passos(['PORTAL', `select public.portal_cancelar(${id}, 'Viagem')`], ['SEC', `select status, cancelado_motivo m from public.agendamentos where data = ${DIA}`]);
    assert.deepEqual(c, { status: 'cancelado', m: 'Cancelado pelo paciente no portal. Viagem' });
  });
  test('menos de 24 horas, consulta de outro e consulta em andamento são recusadas', async () => {
    const id = daMaria(`data = ${DIA}`);
    const perto = ['BANCO', `update public.agendamentos set data = (now() at time zone 'America/Sao_Paulo' + interval '23 hours')::date, horario = to_char(now() at time zone 'America/Sao_Paulo' + interval '23 hours', 'HH24:MI') where id = ${id}`];
    const proxima = daMaria("status = 'agendado'");
    await recusa(/24 horas/, perto, ['PORTAL', `select public.portal_cancelar(${proxima})`]);
    await recusa(/24 horas/, perto, agendar('PORTAL', '08:00', { dia: 'public.hoje() + 5', remarcar: proxima }));
    for (const quem of ['ADM_B', 'SEC']) await recusa(/42501/, [quem, `select public.portal_cancelar('${CONSULTA}')`]);
    await recusa(/42501/, ['OUTRO_PORTAL', `select public.portal_cancelar('${CONSULTA}')`]);
    await recusa(/não pode mais/, ['PORTAL', `select public.portal_cancelar('${CONSULTA}')`]);
  });
  test('sem portal liberado não marca nem vê profissionais; e o paciente não grava direto na tabela', async () => {
    const tirar = ['BANCO', 'update public.pacientes set acesso_plataforma_ativo = false'];
    await recusa(/42501/, livrar, tirar, agendar('PORTAL'));
    const lista = (quem) => [quem, 'select full_name n from public.portal_profissionais()'];
    assert.deepEqual(await passos(lista('PORTAL')), [{ n: 'ANA' }]);
    for (const quem of ['SEC', 'ADM_B']) assert.equal((await passos(lista(quem))).length, 0);
    assert.equal((await passos(tirar, lista('PORTAL'))).length, 0);
    await recusa(/42501/, marcar('PORTAL', '16:00', { pac: PAC.MARIA }));
  });
});

describe('concluir o atendimento', () => {
  const concluir = (quem = 'ANA', retorno = 'null') => [quem, `select public.concluir_atendimento('${EVO}', ${retorno}) r`];
  const retorno = (h, mais = '') => `jsonb_build_object('data', ${DIA}, 'horario', '${h}', 'duracao', 50${mais})`;
  test('fecha a consulta, a fila e cria a cobrança pendente', async () => {
    const chegou = ['BANCO', `insert into public.fila_atendimento (agendamento_id, paciente_id, paciente_nome, situacao) values ('${CONSULTA}', '${PAC.MARIA}', 'Maria', 'em_atendimento')`];
    assert.deepEqual(await passos(chegou, concluir()), [{ r: { cobranca: 'criada', retorno: null } }]);
    const [r] = await passos(chegou, concluir(), ['BANCO', `select a.status, f.situacao, p.valor::float valor, p.status pag, p.tipo, e.concluido_em is not null fechado, e.status st
      from public.agendamentos a join public.fila_atendimento f on f.agendamento_id = a.id join public.pagamentos p on p.agendamento_id = a.id join public.evolucoes e on e.agendamento_id = a.id`]);
    assert.deepEqual(r, { status: 'concluido', situacao: 'finalizado', valor: 200, pag: 'pendente', tipo: 'consulta', fechado: true, st: 'concluido' });
  });
  test('não cobra duas vezes, nem quem tem mensalidade ou pacote, nem consulta sem valor', async () => {
    const cobranca = async (sql) => (await passos(['BANCO', sql], concluir()))[0].r.cobranca;
    assert.equal(await cobranca(`insert into public.pagamentos (agendamento_id, paciente_id, valor, status) values ('${CONSULTA}', '${PAC.MARIA}', 200, 'pago')`), 'existente');
    assert.equal(await cobranca(`insert into public.contratos (paciente_id, status, valor_mensal) values ('${PAC.MARIA}', 'ativo', 500)`), 'plano');
    assert.equal(await cobranca(`insert into public.contratos_pacote (paciente_id, status) values ('${PAC.MARIA}', 'ativo')`), 'plano');
    assert.equal(await cobranca(`update public.agendamentos set valor = 0 where id = '${CONSULTA}'`), null);
  });
  test('marca o retorno em horário livre; em horário ocupado, nada é gravado', async () => {
    const [r] = await passos(concluir('ANA', retorno('14:00')), ['ANA', `select horario, tipo_consulta t, status, profissional_nome p from public.agendamentos where horario = '14:00'`]);
    assert.deepEqual(r, { horario: '14:00', t: 'retorno', status: 'agendado', p: 'ANA' });
    await recusa(/já tem consulta/, concluir('ANA', retorno('09:00')));
    assert.equal((await passos(concluir('ANA', retorno('09:00', ", 'encaixe', true")))).length, 1);
    await recusa(/Escolha a data/, concluir('ANA', "'{\"data\":\"2020-01-01\",\"horario\":\"09:00\"}'"));
  });
  test('só quem atendeu conclui, uma vez, com o atendimento descrito e a consulta válida', async () => {
    for (const quem of ['BRUNO', 'ADMIN', 'SEC', 'DIR', 'PORTAL', 'ADM_B', '']) await recusa(/42501/, concluir(quem));
    await recusa(/já foi concluído/, concluir(), concluir());
    await recusa(/Descreva/, ['ANA', `update public.evolucoes set evolucao = ' ' where id = '${EVO}'`], concluir());
    await recusa(/cancelada/, ['BANCO', `update public.agendamentos set status = 'cancelado' where id = '${CONSULTA}'`], concluir());
    await recusa(/42501/, ['BANCO', `update public.agendamentos set profissional_id = '${U.BRUNO}' where id = '${CONSULTA}'`], concluir());
  });
  test('concluído não muda nem é excluído, nem pelo administrador; ninguém marca concluído por fora', async () => {
    for (const quem of ['ANA', 'ADMIN']) {
      await recusa(/23514.*complemento/, concluir(), [quem, `update public.evolucoes set evolucao = 'x' where id = '${EVO}'`]);
      await recusa(/23514.*complemento/, concluir(), [quem, `delete from public.evolucoes where id = '${EVO}'`]);
    }
    assert.deepEqual(await passos(['ANA', `update public.evolucoes set concluido_em = now() where id = '${EVO}' returning concluido_em c`]), [{ c: null }]);
    assert.equal((await passos(['ANA', `delete from public.evolucoes where id = '${EVO}' returning 1`])).length, 1);
    assert.equal((await passos(concluir(), ['SEC', `delete from public.agendamentos where id = '${CONSULTA}' returning 1`])).length, 1);
  });
  test('complemento: só no concluído, com autor do banco, e não se altera', async () => {
    const texto = (quem) => [quem, `insert into public.evolucao_complementos (evolucao_id, paciente_id, texto, autor_nome) values ('${EVO}', '${PAC.JOAO}', 'Correção', 'Falso') returning autor_nome a, paciente_id p`];
    assert.deepEqual(await passos(concluir(), texto('ANA')), [{ a: 'ANA', p: PAC.MARIA }]);
    await recusa(/Só atendimento concluído/, texto('ANA'));
    for (const quem of ['BRUNO', 'SEC', 'PORTAL', 'ADM_B']) await recusa(/42501|23514/, concluir(), texto(quem));
    for (const sql of ["update public.evolucao_complementos set texto = 'x' returning 1", 'delete from public.evolucao_complementos returning 1']) assert.equal((await passos(concluir(), texto('ANA'), ['ADMIN', sql])).length, 0);
  });
  test('o paciente não vê o rascunho; vê depois de concluído', async () => {
    const ver = ['PORTAL', 'select 1 from public.evolucoes'];
    assert.equal((await passos(ver)).length, 0);
    assert.equal((await passos(concluir(), ver)).length, 1);
  });
});

describe('documentos no portal', () => {
  const emitir = (mais = ['', '']) => ['ANA', `insert into public.documentos_clinicos (paciente_id, tipo, titulo, conteudo${mais[0]}) values ('${PAC.MARIA}', 'Receita', 'Receita', 'Texto'${mais[1]}) returning paciente_cpf, liberado_em is not null l`];
  const liberar = (v = 'now()', quem = 'ANA') => [quem, `update public.documentos_clinicos set liberado_em = ${v} returning liberado_em is not null l`];
  const ver = (quem = 'PORTAL') => [quem, 'select 1 from public.documentos_clinicos'];
  test('só aparece quando liberado, para o próprio paciente, e some se for recolhido ou cancelado', async () => {
    assert.deepEqual(await passos(emitir()), [{ paciente_cpf: '111.222.333-44', l: false }]);
    const n = async (...l) => (await passos(emitir(), ...l)).length;
    assert.equal(await n(ver()), 0);
    assert.equal(await n(liberar(), ver()), 1);
    assert.equal(await n(liberar(), ver('OUTRO_PORTAL')), 0);
    assert.equal(await n(liberar(), liberar('null'), ver()), 0);
    assert.equal(await n(liberar(), ['ANA', "update public.documentos_clinicos set cancelado_motivo = 'Erro'"], ver()), 0);
  });
  test('liberar não permite mudar o texto; o paciente e o colega não liberam', async () => {
    await recusa(/não pode ser alterado/, emitir(), ['ANA', "update public.documentos_clinicos set liberado_em = now(), conteudo = 'x'"]);
    for (const quem of ['PORTAL', 'BRUNO', 'SEC']) assert.equal((await passos(emitir(), liberar('now()', quem))).length, 0);
  });
  test('ligado ao atendimento do mesmo paciente; apagar o rascunho mantém o documento', async () => {
    const ligado = emitir([', evolucao_id', `, '${EVO}'`]);
    assert.equal((await passos(ligado, ['ANA', 'delete from public.evolucoes'], ['ANA', 'select 1 from public.documentos_clinicos where evolucao_id is null'])).length, 1);
    await recusa(/não é deste paciente/, ['BANCO', `update public.evolucoes set paciente_id = '${PAC.JOAO}'`], ligado);
  });
});
