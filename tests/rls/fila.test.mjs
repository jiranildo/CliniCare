/** Fila do dia e painel de chamada: quem registra, quem chama, o que a TV recebe. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADMIN: uuid(1), SEC: uuid(2), ANA: uuid(3), BRUNO: uuid(4), TV: uuid(5), DIR: uuid(6), FIN: uuid(7), PORTAL: uuid(8), ADM_B: uuid(9), TV_B: uuid(10) };
const PERFIL = { ADMIN: 'SUPER_ADMIN', SEC: 'SECRETARIA', ANA: 'PROFISSIONAL', BRUNO: 'PROFISSIONAL', TV: 'PAINEL', DIR: 'DIRETORIA', FIN: 'FINANCEIRO', PORTAL: 'PACIENTE' };
const PAC = { ANA: uuid(101), LIVRE: uuid(102) };
const CONSULTA = { ANA: uuid(201), LIVRE: uuid(202), AMANHA: uuid(203) };
const SALA = uuid(301); const FORA_DE_USO = uuid(302);
let db;

/** Passos [usuário, sql] em uma transação desfeita; devolve as linhas do último. */
async function passos(...lista) {
  await db.exec('begin');
  try {
    let r;
    for (const [quem, sql] of lista) {
      await db.exec(`reset role; set local app.uid = '${U[quem] || ''}'; ${quem === 'BANCO' ? '' : `set local role ${quem ? 'authenticated' : 'anon'};`}`);
      r = await db.query(sql);
    }
    return r.rows;
  } finally {
    await db.exec('rollback');
  }
}
const recusa = (codigo, ...lista) => assert.rejects(passos(...lista), (e) => { assert.equal(e.code, codigo, e.message); return true; });
const item = (consulta) => `(select id from public.fila_atendimento where agendamento_id = '${consulta}')`;
const chegou = (consulta, quem = 'SEC', prioridade = 'normal') => [quem, `select public.fila_registrar_chegada('${consulta}', p_prioridade => '${prioridade}')`];
const balcao = (pac, quem = 'SEC', prof = 'null') => [quem, `select public.fila_registrar_chegada(p_paciente => '${pac}', p_profissional => ${prof})`];
const chamar = (quem, consulta, sala = SALA) => [quem, `select public.fila_chamar(${item(consulta)}, '${sala}')`];
const mudar = (quem, consulta, situacao) => [quem, `select public.fila_mudar(${item(consulta)}, '${situacao}')`];
const estado = (consulta) => ['BANCO', `select f.situacao, f.sala_nome sala, f.profissional_nome prof, f.chamadas, a.status, a.profissional_id is not null tem_prof from public.fila_atendimento f join public.agendamentos a on a.id = f.agendamento_id where a.id = '${consulta}'`];
const painel = async (...antes) => (await passos(...antes, ['TV', 'select public.painel_de_chamadas() p']))[0].p;

before(async () => {
  db = await criarBanco();
  for (const [nome, perfil] of Object.entries(PERFIL)) {
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [U[nome], `${nome}@a.com`, { full_name: nome }]);
    await db.query('update public.users set role = $2 where id = $1', [U[nome], perfil]);
  }
  await db.exec(`
    insert into public.salas (id, nome, ativo) values ('${SALA}', 'Sala 2', true), ('${FORA_DE_USO}', 'Antiga', false);
    insert into public.pacientes (id, nome_completo, telefone, atendimento_livre) values ('${PAC.ANA}', 'Maria Silva Santos', '11999', false), ('${PAC.LIVRE}', 'João Lima', '11888', true);
    insert into public.paciente_acessos (paciente_id, profissional_id, tipo) values ('${PAC.ANA}', '${U.ANA}', 'atendimento');
    insert into public.agendamentos (id, paciente_id, profissional_id, data, horario) values
      ('${CONSULTA.ANA}', '${PAC.ANA}', '${U.ANA}', public.hoje(), '09:00'),
      ('${CONSULTA.LIVRE}', '${PAC.LIVRE}', null, public.hoje(), '10:00'),
      ('${CONSULTA.AMANHA}', '${PAC.ANA}', '${U.ANA}', public.hoje() + 1, '09:00');`);
  await db.query('insert into auth.users values ($1, $2, now(), $3)', [U.ADM_B, 'adm@b.com', {}]);
  await db.query("select public.criar_clinica('Clínica B', 'adm@b.com')");
  await db.query('insert into auth.users values ($1, $2, now(), $3)', [U.TV_B, 'tv@b.com', {}]);
  await db.query(`update public.users set clinica_id = (select clinica_id from public.users where id = '${U.ADM_B}'), role = 'PAINEL' where id = '${U.TV_B}'`);
});
after(() => db?.close());

describe('chegada', () => {
  test('com consulta marcada: confirma a consulta e entra na fila uma vez só', async () => {
    const r = await passos(chegou(CONSULTA.ANA), chegou(CONSULTA.ANA), estado(CONSULTA.ANA));
    assert.deepEqual(r, [{ situacao: 'aguardando', sala: null, prof: 'ANA', chamadas: 0, status: 'confirmado', tem_prof: true }]);
  });
  test('no balcão: cria a consulta de agora e não duplica o paciente', async () => {
    const r = await passos(balcao(PAC.LIVRE), ['SEC', "select a.status, a.data = public.hoje() hoje, f.horario from public.fila_atendimento f join public.agendamentos a on a.id = f.agendamento_id"]);
    assert.deepEqual(r, [{ status: 'confirmado', hoje: true, horario: null }]);
    await recusa('23514', balcao(PAC.LIVRE), balcao(PAC.LIVRE));
    await recusa('23514', balcao(PAC.LIVRE, 'SEC', `'${U.FIN}'`));
  });
  test('outro dia, consulta encerrada e prioridade inventada são recusados', async () => {
    await recusa('23514', chegou(CONSULTA.AMANHA));
    await recusa('23514', ['BANCO', `update public.agendamentos set status = 'concluido' where id = '${CONSULTA.ANA}'`], chegou(CONSULTA.ANA));
    await recusa('23514', chegou(CONSULTA.ANA, 'SEC', 'vip'));
  });
  test('só quem mexe na agenda e tem acesso ao paciente', async () => {
    await passos(chegou(CONSULTA.ANA, 'ANA'));
    for (const quem of ['BRUNO', 'DIR', 'FIN', 'TV', 'PORTAL', 'ADM_B', '']) {
      await recusa('42501', chegou(CONSULTA.ANA, quem));
      await recusa('42501', balcao(PAC.ANA, quem));
    }
  });
});

describe('chamada', () => {
  test('mostra sala e profissional; chamar de novo conta', async () => {
    const r = await passos(chegou(CONSULTA.ANA), chamar('ANA', CONSULTA.ANA), chamar('ANA', CONSULTA.ANA), estado(CONSULTA.ANA));
    assert.deepEqual(r, [{ situacao: 'chamado', sala: 'Sala 2', prof: 'ANA', chamadas: 2, status: 'confirmado', tem_prof: true }]);
  });
  test('consulta sem profissional fica com quem chamou primeiro', async () => {
    const r = await passos(chegou(CONSULTA.LIVRE), chamar('BRUNO', CONSULTA.LIVRE), estado(CONSULTA.LIVRE));
    assert.deepEqual([r[0].prof, r[0].tem_prof], ['BRUNO', true]);
    await recusa('42501', chegou(CONSULTA.LIVRE), ['BRUNO', `select public.fila_chamar(id, '${SALA}') from public.fila_atendimento`],
      ['ANA', `select public.fila_chamar(id, '${SALA}') from public.fila_atendimento`]);
  });
  test('ninguém chama o paciente de outro, nem a recepção, nem outra empresa', async () => {
    const id = async (quem) => {
      const [{ id: f }] = await passos(chegou(CONSULTA.ANA), ['BANCO', `select ${item(CONSULTA.ANA)} id`]);
      return [quem, `select public.fila_chamar('${f}', '${SALA}')`];
    };
    for (const quem of ['BRUNO', 'ADM_B', 'TV', '']) await recusa('42501', chegou(CONSULTA.ANA), await id(quem));
    for (const quem of ['SEC', 'ADMIN']) await recusa('42501', chegou(CONSULTA.ANA), chamar(quem, CONSULTA.ANA));
  });
  test('sala é obrigatória e precisa estar em uso', async () => {
    await recusa('23514', chegou(CONSULTA.ANA), ['ANA', `select public.fila_chamar(${item(CONSULTA.ANA)}, null)`]);
    await recusa('23514', chegou(CONSULTA.ANA), chamar('ANA', CONSULTA.ANA, FORA_DE_USO));
  });
  test('fila de outro dia não é chamada', async () => {
    await recusa('23514', chegou(CONSULTA.ANA), ['BANCO', "update public.fila_atendimento set chegou_em = now() - interval '1 day'"], chamar('ANA', CONSULTA.ANA));
  });
});

describe('andamento', () => {
  const chamado = [chegou(CONSULTA.ANA), chamar('ANA', CONSULTA.ANA)];
  const situacao = async (...lista) => (await passos(...lista, estado(CONSULTA.ANA))).map((r) => [r.situacao, r.status])[0];
  test('atender, finalizar, voltar para a espera e ir embora', async () => {
    const atendendo = [...chamado, mudar('ANA', CONSULTA.ANA, 'em_atendimento')];
    assert.deepEqual(await situacao(...atendendo), ['em_atendimento', 'em_atendimento']);
    assert.deepEqual(await situacao(...atendendo, mudar('ANA', CONSULTA.ANA, 'finalizado')), ['finalizado', 'concluido']);
    assert.deepEqual(await situacao(...atendendo, mudar('SEC', CONSULTA.ANA, 'aguardando')), ['aguardando', 'confirmado']);
    assert.deepEqual(await situacao(...chamado, mudar('SEC', CONSULTA.ANA, 'retirado')), ['retirado', 'confirmado']);
    assert.deepEqual(await situacao(...chamado, mudar('SEC', CONSULTA.ANA, 'retirado'), chegou(CONSULTA.ANA)), ['aguardando', 'confirmado']);
  });
  test('passo fora de ordem e atender pelo colega são recusados', async () => {
    await recusa('23514', chegou(CONSULTA.ANA), mudar('ANA', CONSULTA.ANA, 'finalizado'));
    await recusa('23514', chegou(CONSULTA.ANA), mudar('ANA', CONSULTA.ANA, 'xyz'));
    await recusa('42501', ...chamado, mudar('SEC', CONSULTA.ANA, 'em_atendimento'));
  });
  test('o que muda na agenda muda na fila', async () => {
    const agenda = (sql) => ['SEC', `update public.agendamentos set ${sql} where id = '${CONSULTA.ANA}'`];
    assert.deepEqual(await situacao(...chamado, agenda("status = 'em_atendimento'")), ['em_atendimento', 'em_atendimento']);
    assert.deepEqual(await situacao(...chamado, agenda("status = 'cancelado'")), ['retirado', 'cancelado']);
    assert.deepEqual(await situacao(...chamado, agenda('data = data + 2')), ['retirado', 'confirmado']);
    const [r] = await passos(...chamado, agenda(`profissional_id = '${U.BRUNO}'`), estado(CONSULTA.ANA));
    assert.deepEqual([r.situacao, r.prof], ['aguardando', 'BRUNO']);
  });
  test('prioridade pode ser corrigida', async () => {
    const [r] = await passos(chegou(CONSULTA.ANA), ['SEC', `select public.fila_mudar(${item(CONSULTA.ANA)}, null, 'prioritario')`], ['SEC', 'select prioridade from public.fila_atendimento']);
    assert.equal(r.prioridade, 'prioritario');
  });
});

describe('leitura e gravação direta', () => {
  test('cada um vê a fila que lhe cabe; a TV e o portal não leem a tabela', async () => {
    const ve = async (quem) => (await passos(chegou(CONSULTA.ANA), chegou(CONSULTA.LIVRE), [quem, 'select paciente_nome n from public.fila_atendimento order by 1'])).length;
    assert.deepEqual(await Promise.resolve([await ve('SEC'), await ve('DIR'), await ve('ANA'), await ve('BRUNO')]), [2, 2, 2, 1]);
    for (const quem of ['TV', 'PORTAL', 'FIN', 'ADM_B', 'TV_B', '']) assert.equal(await ve(quem), 0, quem);
  });
  test('nem o administrador grava direto na fila', async () => {
    for (const sql of ["update public.fila_atendimento set situacao = 'chamado' returning 1", 'delete from public.fila_atendimento returning 1']) {
      assert.equal((await passos(chegou(CONSULTA.ANA), ['ADMIN', sql])).length, 0, sql);
    }
    await recusa('42501', ['ADMIN', `insert into public.fila_atendimento (agendamento_id, paciente_id, paciente_nome) values ('${CONSULTA.ANA}', '${PAC.ANA}', 'x')`]);
  });
  test('salas: recepção e administrador cadastram', async () => {
    const nova = "insert into public.salas (nome) values ('Sala 9') returning id";
    for (const quem of ['SEC', 'ADMIN']) assert.equal((await passos([quem, nova])).length, 1);
    for (const quem of ['ANA', 'DIR', 'TV', '']) await recusa('42501', [quem, nova]);
    await recusa('23505', ['SEC', "insert into public.salas (nome) values (' sala 2')"]);
  });
  test('o usuário da TV não lê mais nada', async () => {
    for (const t of ['pacientes', 'agendamentos', 'evolucoes', 'salas', 'pagamentos', 'audit_logs', 'users']) {
      assert.equal((await passos(['TV', `select 1 from public.${t}`])).length, t === 'users' ? 1 : 0, t);
    }
  });
});

describe('painel da TV', () => {
  test('nome completo, sala, profissional e prioridade; nada além disso', async () => {
    const p = await painel(chegou(CONSULTA.ANA), chegou(CONSULTA.LIVRE, 'SEC', 'prioritario'), chamar('ANA', CONSULTA.ANA));
    assert.deepEqual(Object.keys(p).sort(), ['aguardando', 'chamadas', 'empresa']);
    const [{ id, chamado_em: em, ...c }] = p.chamadas;
    assert.ok(id && em);
    assert.deepEqual(c, { vez: 1, paciente: 'Maria Silva Santos', profissional: 'ANA', sala: 'Sala 2', prioridade: 'normal' });
    assert.deepEqual(p.aguardando.map(({ id: _, ...x }) => x), [{ paciente: 'João Lima', prioridade: 'prioritario' }]);
  });
  test('prioritário vem antes, mesmo chegando depois', async () => {
    const p = await painel(chegou(CONSULTA.ANA), ['BANCO', "update public.fila_atendimento set chegou_em = now() - interval '1 second'"], chegou(CONSULTA.LIVRE, 'SEC', 'prioritario'));
    assert.deepEqual(p.aguardando.map((x) => x.paciente), ['João Lima', 'Maria Silva Santos']);
  });
  test('quem entrou na sala some em 1 minuto; quem não veio, em 15; ontem não aparece', async () => {
    const ha = (t) => ['BANCO', `update public.fila_atendimento set chamado_em = now() - interval '${t}'`];
    const chamado = [chegou(CONSULTA.ANA), chamar('ANA', CONSULTA.ANA)];
    const dentro = mudar('ANA', CONSULTA.ANA, 'em_atendimento');
    const n = async (...l) => (await painel(...chamado, ...l)).chamadas.length;
    assert.deepEqual([await n(dentro), await n(dentro, ha('2 minutes')), await n(ha('10 minutes')), await n(ha('16 minutes'))], [1, 0, 1, 0]);
    assert.deepEqual((await painel(chegou(CONSULTA.ANA), ['BANCO', "update public.fila_atendimento set chegou_em = now() - interval '1 day'"])).aguardando, []);
  });
  test('só quem tem a permissão, e só a própria empresa', async () => {
    const ver = (quem) => passos(chegou(CONSULTA.ANA), [quem, 'select public.painel_de_chamadas() p']);
    for (const quem of ['SEC', 'DIR', 'ADMIN']) assert.equal((await ver(quem))[0].p.aguardando.length, 1);
    for (const quem of ['ANA', 'FIN', 'PORTAL', '']) await assert.rejects(ver(quem), { code: '42501' });
    const [{ p }] = await ver('TV_B');
    assert.deepEqual([p.empresa, p.aguardando], ['Clínica B', []]);
  });
});
