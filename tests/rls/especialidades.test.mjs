/** Especialidades, modelos e documentos: quem vê, quem altera e o que não muda depois de emitido. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco, SCHEMA } from '../apoio/banco.mjs';
import { ARCADAS, SITUACOES } from '../../src/lib/modulos/odontograma.js';
import { ESPECIALIDADES_INICIAIS, MODELOS_INICIAIS, TIPOS_INICIAIS } from '../../src/lib/modulos/modelos-iniciais.js';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADM: uuid(1), PROF: uuid(2), OUTRO: uuid(3), SEC: uuid(4), PORTAL: uuid(5), SUPER: uuid(6), ADM_B: uuid(7), RH: uuid(8) };
const PAC = uuid(101);
let db; let A; let B; let FONO; let ODONTO; let ODONTO_B;

const linhas = async (sql) => (await db.query(sql)).rows;
async function como(...lista) {
  await db.exec('begin');
  try {
    let r;
    for (const [quem, sql] of lista) {
      await db.exec(`reset role; set local app.uid = '${quem ? U[quem] : ''}'; ${quem ? 'set local role authenticated;' : ''}`);
      r = await db.query(sql);
    }
    return { linhas: r.rows, n: r.rows.length || r.affectedRows || 0 };
  } catch (e) {
    return { erro: e.message, codigo: e.code, linhas: [], n: 0 };
  } finally {
    await db.exec('rollback');
  }
}
const conta = async (id, email, role) => {
  await db.query('insert into auth.users values ($1, $2, now(), $3)', [id, email, { full_name: email.split('@')[0] }]);
  if (role) await db.query('update public.users set role = $2 where id = $1', [id, role]);
};

before(async () => {
  db = await criarBanco();
  [{ id: A }] = await linhas('select id from public.clinicas');
  await conta(U.ADM, 'adm@a.com', 'SUPER_ADMIN');
  await conta(U.PROF, 'prof@a.com', 'PROFISSIONAL');
  await conta(U.OUTRO, 'outro@a.com', 'PROFISSIONAL');
  await conta(U.SEC, 'sec@a.com', 'SECRETARIA');
  await db.exec(`insert into public.pacientes (id, nome_completo, email, acesso_plataforma_ativo) values ('${PAC}', 'Ana Souza', 'ana@x.com', true)`);
  await conta(U.PORTAL, 'ana@x.com');
  await conta(U.RH, 'rh@a.com');
  await db.exec(`insert into public.roles (code, name, permissions) values ('RH', 'RH', '["especialidades.manage"]');
    update public.users set role = 'RH' where id = '${U.RH}';
    insert into public.paciente_acessos (paciente_id, profissional_id, tipo) values ('${PAC}', '${U.PROF}', 'atendimento')`);
  await conta(U.SUPER, 'super@p.com');
  await db.exec("select public.criar_administradora('Plataforma', 'super@p.com')");
  await conta(U.ADM_B, 'adm@b.com');
  [{ id: B }] = await linhas("select public.criar_clinica('Clínica B', 'adm@b.com') id");
  await db.exec(`insert into public.assinaturas (clinica_id, plano, inicio, fim) select id, 'Base', public.hoje(), public.hoje() + 400 from public.clinicas where not administradora`);
  const id = async (clinica, nome) => (await linhas(`select id from public.especialidades where clinica_id = '${clinica}' and nome = '${nome}'`))[0].id;
  [FONO, ODONTO, ODONTO_B] = [await id(A, 'Fonoaudiologia'), await id(A, 'Odontologia'), await id(B, 'Odontologia')];
  await db.exec(`update public.users set especialidades = '{${FONO}}', registro_profissional = 'CRFa 2-1' where id = '${U.PROF}'`);
});
after(() => db?.close());

test('o banco tem a mesma lista inicial do código (senão: node scripts/gerar-modelos-iniciais.mjs)', async () => {
  const [{ j }] = await linhas('select public.modelos_iniciais() j');
  assert.deepEqual(j, JSON.parse(JSON.stringify({ especialidades: ESPECIALIDADES_INICIAIS, tipos: TIPOS_INICIAIS, modelos: MODELOS_INICIAIS })));
});
test('cada empresa começa com a sua cópia; reexecutar não recria o que foi apagado', async () => {
  for (const c of [A, B]) {
    const [r] = await linhas(`select (select count(*)::int from public.especialidades where clinica_id = '${c}') e, (select count(*)::int from public.modelos_clinicos where clinica_id = '${c}') m,
      (select count(*)::int from public.modelos_clinicos where clinica_id = '${c}' and especialidades = '{}') gerais`);
    assert.deepEqual(r, { e: ESPECIALIDADES_INICIAIS.length, m: MODELOS_INICIAIS.length, gerais: MODELOS_INICIAIS.filter((m) => !m.especialidades.length).length });
  }
  const contar = async () => (await linhas(`select count(*)::int n from public.modelos_clinicos`))[0].n;
  await db.exec(`delete from public.modelos_clinicos where clinica_id = '${A}' and nome = 'Plano alimentar'`);
  const antes = await contar();
  await db.exec(SCHEMA);
  assert.equal(await contar(), antes);
});
test('incluir modelos padrão: só acrescenta o que falta, da própria empresa e das especialidades em uso', async () => {
  const incluir = (quem) => [quem, 'select public.incluir_modelos_padrao() n'];
  const total = MODELOS_INICIAIS.length;
  const contar = ['ADM', 'select count(*)::int n from public.modelos_clinicos'];
  assert.equal((await como(['ADM', 'delete from public.modelos_clinicos'], incluir('ADM'))).linhas[0].n, total);
  assert.equal((await como(['ADM', 'delete from public.modelos_clinicos'], incluir('ADM'), incluir('ADM'))).linhas[0].n, 0);
  const editado = await como(['ADM', "update public.modelos_clinicos set conteudo = 'MEU' where nome = 'Laudo psicológico'"], incluir('ADM'), ['ADM', "select conteudo from public.modelos_clinicos where nome = 'Laudo psicológico'"]);
  assert.deepEqual(editado.linhas, [{ conteudo: 'MEU' }]);
  const semOdonto = MODELOS_INICIAIS.filter((m) => m.especialidades.join() !== 'Odontologia').length;
  assert.equal((await como(['ADM', 'delete from public.modelos_clinicos'], ['ADM', `update public.especialidades set ativo = false where id = '${ODONTO}'`], incluir('ADM'), contar)).linhas[0].n, semOdonto);
  assert.equal((await como(['ADM', 'delete from public.modelos_clinicos'], incluir('ADM_B'), contar)).linhas[0].n, 0);
  assert.equal((await como(['SUPER', `select public.suporte_entrar('${A}')`], incluir('SUPER'))).erro, undefined);
  for (const quem of ['PROF', 'SEC', 'PORTAL']) assert.equal((await como(incluir(quem))).codigo, '42501', quem);
  // Fora do modo de suporte, o Super Admin só alcança a própria empresa.
  assert.equal((await como(['ADM', 'delete from public.modelos_clinicos'], incluir('SUPER'), contar)).linhas[0].n, 0);
});
test('especialidade digitada à mão é reconhecida; o resto fica como está', async () => {
  const antigo = await criarBanco();
  try {
    await antigo.exec('delete from public.modelos_clinicos; delete from public.especialidades');
    const textos = ['Fonoaudiologa', 'Fonoaudióloga', 'Dentista', 'Psicóloga', 'médica', 'Recepção', 'Psicopedagoga'];
    for (const [n, t] of textos.entries()) {
      await antigo.query('insert into auth.users values ($1, $2, now(), $3)', [uuid(n + 1), `u${n}@a.com`, {}]);
      await antigo.query('update public.users set especialidade = $2 where id = $1', [uuid(n + 1), t]);
    }
    await antigo.exec(SCHEMA);
    const r = (await antigo.query('select especialidade e, cardinality(especialidades) n from public.users order by id')).rows;
    assert.deepEqual(r.map((l) => [l.e, l.n]), [['Fonoaudiologia', 1], ['Fonoaudiologia', 1], ['Odontologia', 1], ['Psicologia', 1], ['Medicina', 1], ['Recepção', 0], ['Psicopedagoga', 0]]);
  } finally {
    await antigo.close();
  }
});

describe('cadastro', () => {
  const modelo = (esp) => `insert into public.modelos_clinicos (tipo_id, nome, especialidades, conteudo) values ((select id from public.tipos_modelo where nome = 'Parecer' and clinica_id = '${A}'), 'X', '{${esp}}', 'x')`;
  test('só quem gerencia altera; a equipe clínica lê os modelos; a outra empresa não vê', async () => {
    for (const quem of ['ADM', 'RH']) assert.equal((await como([quem, modelo(FONO)])).erro, undefined, quem);
    for (const quem of ['PROF', 'SEC', 'PORTAL']) assert.equal((await como([quem, modelo(FONO)])).codigo, '42501', quem);
    assert.ok((await como(['PROF', 'select 1 from public.modelos_clinicos'])).n > 0);
    for (const quem of ['SEC', 'PORTAL']) assert.equal((await como([quem, 'select 1 from public.modelos_clinicos'])).n, 0, quem);
    assert.equal((await como(['ADM_B', `select 1 from public.especialidades where id = '${FONO}'`])).n, 0);
  });
  test('não aceita especialidade de outra empresa nem inexistente', async () => {
    assert.match((await como(['ADM', modelo(ODONTO_B)])).erro, /não encontrada/);
    assert.match((await como(['ADM', `update public.users set especialidades = '{${uuid(999)}}' where id = '${U.PROF}'`])).erro, /não encontrada/);
  });
  test('o texto acompanha as especialidades, também ao renomear', async () => {
    const ver = [null, `select especialidade from public.users where id = '${U.PROF}'`];
    const mudar = (e) => ['ADM', `update public.users set especialidades = '{${e}}' where id = '${U.PROF}'`];
    assert.equal((await como(mudar(`${ODONTO},${FONO}`), ver)).linhas[0].especialidade, 'Odontologia, Fonoaudiologia');
    assert.equal((await como(mudar(''), ver)).linhas[0].especialidade, null);
    // Quem gerencia especialidades, mas não usuários, também pode renomear.
    const r = await como(['RH', `update public.especialidades set nome = 'Fono' where id = '${FONO}'`], ver);
    assert.equal(r.linhas[0]?.especialidade, 'Fono', r.erro);
  });
  test('profissional não muda a própria especialidade; especialidade em uso não é excluída', async () => {
    assert.equal((await como(['PROF', `update public.users set especialidades = '{${ODONTO}}' where id = '${U.PROF}'`])).codigo, '42501');
    assert.match((await como(['ADM', `delete from public.especialidades where id = '${FONO}'`])).erro, /em uso/);
    assert.equal((await como(['ADM', "insert into public.especialidades (nome) values ('Nova')"], ['ADM', "delete from public.especialidades where nome = 'Nova'"])).n, 1);
    assert.equal((await como(['ADM', "insert into public.especialidades (nome) values (' odontologia ')"])).codigo, '23505');
  });
});

describe('tipos de modelo', () => {
  const criar = (quem, nome = 'Carta') => [quem, `insert into public.tipos_modelo (nome, uso) values ('${nome}', 'documento') returning id`];
  test('só quem gerencia altera; a equipe clínica lê; a outra empresa não vê', async () => {
    for (const quem of ['ADM', 'RH']) assert.equal((await como(criar(quem))).n, 1, quem);
    for (const quem of ['PROF', 'SEC', 'PORTAL']) assert.equal((await como(criar(quem))).codigo, '42501', quem);
    assert.equal((await como(['PROF', 'select 1 from public.tipos_modelo'])).n, TIPOS_INICIAIS.length);
    for (const quem of ['SEC', 'PORTAL']) assert.equal((await como([quem, 'select 1 from public.tipos_modelo'])).n, 0, quem);
    assert.equal((await como(criar('ADM'), ['ADM_B', "select 1 from public.tipos_modelo where nome = 'Carta'"])).n, 0);
    assert.equal((await como(criar('ADM', ' receita '))).codigo, '23505');
    const [{ id }] = await linhas(`select id from public.tipos_modelo where clinica_id = '${B}' limit 1`);
    assert.equal((await como(['ADM', `insert into public.modelos_clinicos (tipo_id, nome) values ('${id}', 'X')`])).codigo, '23503');
  });
  test('tipo com modelos: renomeia e desativa, mas não troca o uso nem é excluído', async () => {
    const mudar = (sql) => como(['ADM', `${sql} where nome = 'Parecer' returning id`]);
    assert.equal((await mudar("update public.tipos_modelo set nome = 'Carta', ativo = false")).n, 1);
    assert.match((await mudar("update public.tipos_modelo set uso = 'anamnese'")).erro, /Crie outro tipo/);
    assert.match((await mudar('delete from public.tipos_modelo')).erro, /tem modelos/);
    assert.equal((await como(criar('ADM'), ['ADM', "delete from public.tipos_modelo where nome = 'Carta' returning id"])).n, 1);
  });
  test('documento usa tipo em uso e guarda o nome da emissão', async () => {
    const emitir = (tipo) => ['PROF', `insert into public.documentos_clinicos (paciente_id, tipo, titulo, conteudo) values ('${PAC}', '${tipo}', 'T', 'x') returning tipo`];
    for (const tipo of ['Anamnese', 'Inexistente']) assert.match((await como(emitir(tipo))).erro, /tipo de documento/, tipo);
    assert.match((await como(['ADM', "update public.tipos_modelo set ativo = false where nome = 'Parecer'"], emitir('Parecer'))).erro, /tipo de documento/);
    const r = await como(criar('ADM'), emitir('Carta'), ['ADM', "delete from public.tipos_modelo where nome = 'Carta'"], ['PROF', 'select tipo from public.documentos_clinicos']);
    assert.deepEqual(r.linhas, [{ tipo: 'Carta' }], r.erro);
  });
});

describe('documentos', () => {
  const emitir = (quem, mais = ['', '']) => [quem, `insert into public.documentos_clinicos (paciente_id, tipo, titulo, conteudo${mais[0]}) values ('${PAC}', 'Atestado ou declaração', 'Atestado', 'Texto'${mais[1]}) returning *`];
  const cancelar = (quem, motivo = 'Erro') => [quem, `update public.documentos_clinicos set cancelado_motivo = '${motivo}' returning *`];
  test('quem emitiu, registro e empresa vêm do banco', async () => {
    const r = await como(emitir('PROF', [', profissional_id, emissor, paciente_nome, cancelado_em', `, '${U.ADM}', '{"profissional":"Falso"}', 'Falso', now()`]));
    const d = r.linhas[0];
    assert.ok(d, r.erro);
    assert.deepEqual([d.profissional_id, d.paciente_nome, d.cancelado_em], [U.PROF, 'Ana Souza', null]);
    assert.deepEqual([d.emissor.profissional, d.emissor.especialidade, d.emissor.registro, d.emissor.empresa], ['prof', 'Fonoaudiologia', 'CRFa 2-1', 'Minha clínica']);
  });
  test('só quem atende o paciente emite e vê; o suporte não emite', async () => {
    for (const quem of ['OUTRO', 'SEC', 'PORTAL', 'ADM_B']) {
      assert.ok((await como(emitir(quem))).erro, quem);
      assert.equal((await como(emitir('PROF'), [quem, 'select 1 from public.documentos_clinicos'])).n, 0, quem);
    }
    assert.match((await como(['SUPER', `select public.suporte_entrar('${A}')`], emitir('SUPER'))).erro, /suporte/);
  });
  test('emitido não muda nem é apagado; cancela uma vez, com motivo, o autor ou o administrador', async () => {
    assert.match((await como(emitir('PROF'), ['PROF', "update public.documentos_clinicos set conteudo = 'Outro', cancelado_motivo = 'x'"])).erro, /não pode ser alterado/);
    for (const quem of ['PROF', 'ADM']) assert.equal((await como(emitir('PROF'), [quem, 'delete from public.documentos_clinicos'])).n, 0, quem);
    assert.match((await como(emitir('PROF'), cancelar('PROF', ' '))).erro, /motivo/);
    assert.match((await como(emitir('PROF'), cancelar('PROF'), cancelar('PROF'))).erro, /não pode ser alterado/);
    for (const quem of ['PROF', 'ADM']) assert.equal((await como(emitir('PROF'), cancelar(quem))).linhas[0]?.cancelado_por, quem.toLowerCase(), quem);
    const colega = [null, `insert into public.paciente_acessos (paciente_id, profissional_id, tipo) values ('${PAC}', '${U.OUTRO}', 'compartilhado')`];
    assert.equal((await como([null, colega[1].replace('(paciente_id', '(clinica_id, paciente_id').replace("values (", `values ('${A}', `)], emitir('PROF'), cancelar('OUTRO'))).n, 0);
  });
  test('a ficha fica guardada no registro, mesmo que o modelo seja apagado', async () => {
    const r = await como(['PROF', `insert into public.evolucoes (paciente_id, profissional_id, ficha) values ('${PAC}', '${U.PROF}', '{"modelo":"Sessão","itens":[{"rotulo":"Voz","valor":"Boa"}]}')`],
      ['ADM', 'delete from public.modelos_clinicos'], ['PROF', "select ficha -> 'itens' -> 0 ->> 'valor' v from public.evolucoes"]);
    assert.deepEqual(r.linhas, [{ v: 'Boa' }], r.erro);
  });
});

describe('mapa dos dentes', () => {
  const EVO = uuid(201);
  const marcar = (quem, { dente = 16, situacao = 'carie', faces = 'O', mais = ['', ''] } = {}) =>
    [quem, `insert into public.odontograma_registros (paciente_id, dente, situacao, faces${mais[0]}) values ('${PAC}', ${dente}, '${situacao}', '{${faces}}'${mais[1]}) returning *`];
  const anular = (quem, motivo = 'Erro') => [quem, `update public.odontograma_registros set anulado_motivo = '${motivo}' returning *`];
  const noAtendimento = { mais: [', evolucao_id', `, '${EVO}'`] };
  const evo = () => [null, `insert into public.evolucoes (id, clinica_id, paciente_id, profissional_id) values ('${EVO}', '${A}', '${PAC}', '${U.PROF}')`];

  test('a odontologia começa com o mapa ligado, as outras não', async () => {
    assert.deepEqual(await linhas(`select nome from public.especialidades where odontograma and clinica_id = '${A}'`), [{ nome: 'Odontologia' }]);
  });
  test('o banco aceita as situações da tela e recusa dente, face ou combinação inválida', async () => {
    for (const [situacao, s] of Object.entries(SITUACOES)) assert.equal((await como(marcar('PROF', { situacao, faces: s.face ? 'O,M' : '' }))).erro, undefined, situacao);
    for (const dente of [...ARCADAS.permanentes, ...ARCADAS.deciduos].flat()) assert.equal((await como(marcar('PROF', { dente }))).erro, undefined, String(dente));
    for (const dente of [10, 19, 49, 50, 56, 86, 0]) assert.equal((await como(marcar('PROF', { dente }))).codigo, '23514', String(dente));
    for (const x of [{ faces: '' }, { faces: 'X' }, { situacao: 'ausente' }, { situacao: 'nada' }]) assert.equal((await como(marcar('PROF', x))).codigo, '23514', JSON.stringify(x));
  });
  test('autor vem do banco; só quem atende o paciente registra e vê', async () => {
    const r = await como(marcar('PROF', { mais: [', profissional_id, profissional_nome', `, '${U.ADM}', 'Falso'`] }));
    assert.deepEqual([r.linhas[0]?.profissional_id, r.linhas[0]?.profissional_nome], [U.PROF, 'prof'], r.erro);
    for (const quem of ['OUTRO', 'SEC', 'PORTAL', 'ADM_B']) {
      assert.ok((await como(marcar(quem))).erro, quem);
      assert.equal((await como(marcar('PROF'), [quem, 'select 1 from public.odontograma_registros'])).n, 0, quem);
    }
    const s = await como(['SUPER', `select public.suporte_entrar('${A}')`], marcar('SUPER'));
    assert.deepEqual([s.linhas[0]?.profissional_id, s.linhas[0]?.profissional_nome], [null, 'super'], s.erro);
  });
  test('não muda nem é apagado; anula uma vez, com motivo, o autor ou o administrador', async () => {
    assert.match((await como(marcar('PROF'), ['PROF', "update public.odontograma_registros set dente = 17, anulado_motivo = 'x'"])).erro, /não pode ser alterado/);
    for (const quem of ['PROF', 'ADM']) assert.equal((await como(marcar('PROF'), [quem, 'delete from public.odontograma_registros'])).n, 0, quem);
    assert.match((await como(marcar('PROF'), anular('PROF', ' '))).erro, /motivo/);
    assert.match((await como(marcar('PROF'), anular('PROF'), anular('PROF', 'Outro'))).erro, /não pode ser alterado/);
    for (const quem of ['PROF', 'ADM']) assert.equal((await como(marcar('PROF'), anular(quem))).linhas[0]?.anulado_por, quem.toLowerCase(), quem);
  });
  test('atendimento precisa ser do paciente; excluí-lo só desfaz o vínculo', async () => {
    assert.match((await como(marcar('PROF', noAtendimento))).erro, /não é deste paciente/);
    const outro = [null, `insert into public.pacientes (id, clinica_id, nome_completo) values ('${uuid(102)}', '${A}', 'Bia')`];
    const [quem, sql] = evo();
    assert.match((await como(outro, [quem, sql.replace(PAC, uuid(102))], marcar('PROF', noAtendimento))).erro, /não é deste paciente/);
    const r = await como(evo(), marcar('PROF', noAtendimento), ['PROF', 'delete from public.evolucoes'], ['PROF', 'select evolucao_id, dente from public.odontograma_registros']);
    assert.deepEqual(r.linhas, [{ evolucao_id: null, dente: 16 }], r.erro);
  });
  test('excluir a conta do autor mantém o registro e o documento emitido, com o nome', async () => {
    const documento = ['PROF', `insert into public.documentos_clinicos (paciente_id, tipo, titulo, conteudo) values ('${PAC}', 'Atestado ou declaração', 'A', 'x')`];
    const r = await como(marcar('PROF'), documento,
      [null, `with s as materialized (select set_config('app.uid', '${U.ADM}', true)) delete from public.users where id = '${U.PROF}' and exists (select 1 from s)`],
      [null, "select o.profissional_id a, o.profissional_nome b, d.profissional_id c, d.emissor ->> 'profissional' d from public.odontograma_registros o, public.documentos_clinicos d"]);
    assert.deepEqual(r.linhas, [{ a: null, b: 'prof', c: null, d: 'prof' }], r.erro);
  });
  test('paciente com mapa não é excluído por quem não administra', async () => {
    const r = await como(marcar('PROF'), ['SEC', `delete from public.pacientes where id = '${PAC}'`]);
    assert.match(r.erro || '', /não pode ser excluído/);
  });
});
