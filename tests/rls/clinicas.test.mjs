/** Duas empresas no mesmo banco: nada de uma pode aparecer, mudar ou ser citado pela outra. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco, SCHEMA } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADM_A: uuid(1), PROF_A: uuid(2), ADM_B: uuid(3), PROF_B: uuid(4), PAC_B: uuid(5) };
const PAC = { A: uuid(101), B: uuid(102) };
const EMP = { A: uuid(111), B: uuid(112) };
const FOTO = 'https://x/storage/v1/object/public/uploads/antiga.png';
let db; let A; let B; let tabelas;

const linhas = async (sql, p) => (await db.query(sql, p)).rows;
/** Passos [usuário, sql] numa transação desfeita; devolve o último resultado. */
async function como(...lista) {
  await db.exec('begin');
  try {
    let r;
    for (const [quem, sql] of lista) {
      await db.exec(`reset role; set local app.uid = '${quem ? U[quem] || quem : ''}'; ${quem === null ? '' : `set local role ${quem ? 'authenticated' : 'anon'};`}`);
      r = await db.query(sql);
    }
    return { linhas: r.rows, n: r.rows.length || r.affectedRows || 0 };
  } catch (e) {
    return { erro: e.message, codigo: e.code, linhas: [], n: 0 };
  } finally {
    await db.exec('rollback');
  }
}
const conta = (id, email) => db.query('insert into auth.users values ($1, $2, now(), $3)', [id, email, {}]);

before(async () => {
  db = await criarBanco();
  await conta(U.ADM_A, 'adm@a.com');
  await db.exec(`update public.users set role = 'SUPER_ADMIN'`);
  [{ id: A }] = await linhas('select id from public.clinicas');
  await conta(U.ADM_B, 'adm@b.com');
  [{ id: B }] = await linhas("select public.criar_clinica('Clínica B', 'adm@b.com') id");
  for (const [l, c] of [['A', A], ['B', B]]) {
    const papel = `(select id from public.roles where clinica_id = '${c}' and code = 'PROFISSIONAL')`;
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [U[`PROF_${l}`], `prof@${l}.com`, {}]);
    await db.exec(`update public.users set clinica_id = '${c}', role = 'PROFISSIONAL', role_id = ${papel} where id = '${U[`PROF_${l}`]}';
      insert into public.pacientes (clinica_id, id, nome_completo, email, acesso_plataforma_ativo) values ('${c}', '${PAC[l]}', 'Paciente ${l}', 'mesmo@paciente.com', ${l === 'B'});
      insert into public.empresas (clinica_id, id, nome) values ('${c}', '${EMP[l]}', 'Fornecedor');`);
    for (const t of ['agendamentos', 'evolucoes', 'anamneses', 'pagamentos', 'notas_fiscais', 'contratos', 'contratos_pacote', 'relatorios_gerados', 'atividades']) {
      const extra = { agendamentos: ['data, horario, profissional_id', `'2026-01-01', '9', '${U[`PROF_${l}`]}'`], pagamentos: ['valor', '1'], atividades: ['titulo', "'x'"] }[t];
      await db.exec(`insert into public.${t} (clinica_id, paciente_id${extra ? `, ${extra[0]}` : ''}) values ('${c}', '${PAC[l]}'${extra ? `, ${extra[1]}` : ''})`);
    }
    await db.exec(`insert into public.paciente_arquivos (clinica_id, paciente_id, nome, caminho) values ('${c}', '${PAC[l]}', 'x', 'pacientes/${PAC[l]}/prontuario/a.pdf');
      insert into public.titulos (clinica_id, lado, descricao, plano_conta_id, valor, vencimento) select '${c}', 'RECEBER', 'x', id, 10, '2026-01-01' from public.plano_contas where clinica_id = '${c}' limit 1;
      insert into public.audit_logs (clinica_id, action, entity) values ('${c}', 'x', 'x');
      set app.uid = '${U[`ADM_${l}`]}';
      insert into public.chamados (titulo, descricao) values ('Chamado ${l}', 'x'); insert into public.publicacoes (texto) values ('Oi');
      insert into public.estoque_itens (nome) values ('x'); insert into public.contas_bancarias (nome) values ('x'); insert into public.integracoes (nome) values ('x');
      set app.uid = '';
      insert into storage.objects (bucket_id, name) values ('uploads', 'pacientes/${PAC[l]}/prontuario/a.pdf'), ('uploads', 'pacientes/${PAC[l]}/foto/f.png');`);
  }
  await db.exec(`insert into storage.objects (bucket_id, name) values ('uploads', 'antiga.png'), ('uploads', 'orfa.png'); update public.pacientes set foto_url = '${FOTO}' where id = '${PAC.A}'`);
  tabelas = (await linhas('select public.tabelas_da_clinica() t')).map((r) => r.t);
});
after(() => db?.close());

describe('estrutura', () => {
  test('toda tabela tem clínica, com as quatro travas restritivas', async () => {
    const r = await linhas(`select c.relname t, (select string_agg(p.polcmd::text, '' order by p.polcmd::text) from pg_policy p where p.polrelid = c.oid and not p.polpermissive) travas
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`);
    for (const { t, travas } of r.filter((x) => !['clinicas', 'google_conexoes', 'suporte_acessos', 'empresas_pendentes'].includes(x.t))) assert.equal(travas, 'adrw', t);
    assert.ok(r.length > 35);
  });
  test('toda ligação entre tabelas inclui a clínica', async () => {
    const r = await linhas(`select conrelid::regclass::text || '.' || conname c from pg_constraint where contype = 'f' and cardinality(conkey) = 1
      and conrelid::regclass::text not in ('users', 'google_conexoes') and confrelid <> 'public.clinicas'::regclass and connamespace = 'public'::regnamespace`);
    assert.deepEqual(r, []);
  });
  // Função que ignora a RLS pode vazar dado de outra clínica: função nova precisa ser revista e entrar aqui.
  test('funções chamáveis pela API são as conhecidas', async () => {
    const r = await linhas(`select proname p from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and prorettype <> 'trigger'::regtype
      and has_function_privilege('authenticated', oid, 'execute') order by 1`);
    assert.deepEqual(r.map((x) => x.p), ['assinatura_cancelar', 'assinatura_detalhe', 'assinatura_renovar', 'assinaturas_painel', 'clinica_atual', 'clinica_situacao', 'cobranca_registrar', 'concluir_atendimento', 'contexto_da_sessao', 'current_user_has_any', 'current_user_has_permission', 'current_user_is_admin', 'current_user_paciente_ids',
      'current_user_pacientes_acesso', 'current_user_permissions', 'current_user_role', 'definir_equipe_do_paciente', 'empresa_excluir', 'empresa_preparar', 'empresa_salvar', 'fila_chamar', 'fila_mudar', 'fila_registrar_chegada', 'horarios_livres', 'importar_pacientes', 'incluir_modelos_padrao', 'integracoes_ativas', 'listar_atendentes', 'listar_clinicas', 'listar_profissionais', 'painel_de_chamadas', 'plataforma_admin', 'portal_agendar', 'portal_cancelar', 'portal_confirmar', 'portal_profissionais', 'preparar_nova_senha', 'recibo_cancelar', 'recibo_emitir', 'recibos_marcar_receita', 'repasse_cancelar', 'repasse_fechar', 'storage_pode', 'suporte_entrar', 'suporte_sair']);
  });
  test('reexecutar com duas clínicas não troca o dono de nada', async () => {
    const foto = async () => Object.fromEntries(await Promise.all(tabelas.map(async (t) => [t, await linhas(`select id, clinica_id from public.${t} order by id`)])));
    const antes = await foto();
    await db.exec(SCHEMA);
    assert.deepEqual(await foto(), antes);
  });
});

test('administrador só enxerga, altera e apaga o que é da própria empresa', async () => {
  let comDados = 0;
  for (const t of tabelas) {
    const [{ n }] = await linhas(`select count(*)::int n from public.${t} where clinica_id = '${A}'`);
    if (n) comDados += 1;
    const ve = await como(['ADM_B', `select 1 from public.${t} where clinica_id is distinct from '${B}'`]);
    assert.deepEqual([ve.n, ve.erro], [0, undefined], `${t}: leitura`);
    for (const sql of [`update public.${t} set clinica_id = clinica_id where clinica_id = '${A}'`, `delete from public.${t} where clinica_id = '${A}'`]) {
      assert.equal((await como(['ADM_B', sql])).n, 0, sql);
    }
    assert.equal((await como(['ADM_B', `update public.${t} set clinica_id = '${A}'`])).n, 0, `${t}: mandar para outra empresa`);
  }
  assert.ok(comDados >= 24, `só ${comDados} tabelas com dados para testar`);
  assert.equal((await como(['ADM_A', 'select 1 from public.pacientes'])).n, 1);
});

test('não grava em nome da outra nem aponta para registros dela', async () => {
  for (const sql of [
    `insert into public.pacientes (clinica_id, nome_completo) values ('${A}', 'x')`,
    `insert into public.pagamentos (paciente_id, valor) values ('${PAC.A}', 1)`,
    `insert into public.agendamentos (paciente_id, profissional_id, data, horario) values ('${PAC.A}', '${U.PROF_B}', '2026-01-01', '9')`,
    `insert into public.paciente_acessos (paciente_id, profissional_id) values ('${PAC.A}', '${U.PROF_B}')`,
    `insert into public.paciente_acessos (paciente_id, profissional_id) values ('${PAC.B}', '${U.PROF_A}')`,
    `insert into public.empresa_contatos (empresa_id, nome) values ('${EMP.A}', 'x')`,
    `update public.users set role_id = (select id from public.roles where clinica_id = '${A}' limit 1) where id = '${U.PROF_B}' and exists (select 1 from public.roles where clinica_id = '${A}')`,
    `update public.chamados set responsavel_id = '${U.ADM_A}'`,
  ]) {
    const r = await como(['ADM_B', sql]);
    assert.equal(r.n, 0, sql);
    if (r.erro) assert.ok(['42501', '23503'].includes(r.codigo), r.erro);
  }
});

test('recibo e repasse: cada empresa com os seus, e a numeração de cada uma começa em 1', async () => {
  const pagar = (l) => [`ADM_${l}`, `update public.pagamentos set status = 'pago', data_pagamento = public.hoje(), profissional_id = '${U[`PROF_${l}`]}'`];
  const emitir = (quem, de) => [quem, `select numero from public.recibo_emitir((select id from public.pagamentos where paciente_id = '${PAC[de]}'), '{"pagador_nome":"Rita","descricao":"x"}')`];
  const regra = (l) => [`ADM_${l}`, `insert into public.repasse_regras (profissional_id, tipo, valor) values ('${U[`PROF_${l}`]}', 'percentual', 50)`];
  const [{ id: pagA }] = await linhas(`select id from public.pagamentos where clinica_id = '${A}'`);
  assert.deepEqual((await como(pagar('A'), emitir('ADM_A', 'A'), pagar('B'), emitir('ADM_B', 'B'))).linhas, [{ numero: 1 }]);
  assert.match((await como(pagar('A'), ['ADM_B', `select public.recibo_emitir('${pagA}', '{"pagador_nome":"Rita","descricao":"x"}')`])).erro, /não encontrado/);
  const guardar = [null, "select set_config('t.recibo', (select id::text from public.recibos), true), set_config('t.repasse', (select id::text from public.repasses), true)"];
  const fechar = (quem, de) => [quem, `select public.repasse_fechar('${U[`PROF_${de}`]}', public.hoje(), public.hoje(), public.hoje(), 0.5)`];
  const feito = [pagar('A'), emitir('ADM_A', 'A'), regra('A'), fechar('ADM_A', 'A'), guardar];
  assert.equal((await como(...feito)).erro, undefined);
  assert.match((await como(...feito, ['ADM_B', "select public.recibo_cancelar(current_setting('t.recibo')::uuid, 'x')"])).erro, /não existe/);
  assert.match((await como(...feito, ['ADM_B', "select public.repasse_cancelar(current_setting('t.repasse')::uuid, 'x')"])).erro, /não existe/);
  assert.deepEqual((await como(...feito, ['ADM_B', "select public.recibos_marcar_receita(array[current_setting('t.recibo')::uuid]) n"])).linhas, [{ n: 0 }]);
  assert.match((await como(pagar('A'), regra('A'), fechar('ADM_B', 'A'))).erro, /regra de repasse/);
  for (const t of ['recibos', 'repasses', 'repasse_itens', 'repasse_regras']) assert.equal((await como(...feito, ['ADM_B', `select 1 from public.${t}`])).n, 0, t);
});

test('listas de equipe, perfis e números são de cada empresa', async () => {
  assert.deepEqual((await como(['ADM_B', 'select id from public.listar_profissionais()'])).linhas.map((r) => r.id).sort(), [U.ADM_B, U.PROF_B]);
  assert.deepEqual((await como(['ADM_B', 'select id from public.listar_atendentes()'])).linhas.map((r) => r.id), [U.ADM_B]);
  assert.deepEqual((await como(['ADM_B', 'select numero::int from public.chamados'])).linhas, [{ numero: 1 }]);
  const mudar = "update public.roles set permissions = '[]' where code = 'PROFISSIONAL'";
  const r = await como(['ADM_A', mudar], ['PROF_B', "select public.current_user_has_permission('prontuarios.view') p"]);
  assert.deepEqual(r.linhas, [{ p: true }]);
  assert.equal((await como(['ADM_A', mudar], ['PROF_A', "select public.current_user_has_permission('prontuarios.view') p"])).linhas[0].p, false);
});

test('arquivos: nem o administrador abre os da outra, nem forjando a foto', async () => {
  const ve = async (...antes) => (await como(...antes, ['ADM_B', 'select name from storage.objects order by 1'])).linhas.map((r) => r.name);
  const meus = [`pacientes/${PAC.B}/foto/f.png`, `pacientes/${PAC.B}/prontuario/a.pdf`];
  assert.deepEqual(await ve(), meus);
  assert.deepEqual(await ve(['ADM_B', `update public.pacientes set foto_url = '${FOTO}'`]), meus);
  assert.equal((await como(['ADM_B', `insert into storage.objects (bucket_id, name) values ('uploads', 'pacientes/${PAC.A}/foto/z.png')`])).n, 0);
  assert.equal((await como(['ADM_B', 'delete from storage.objects'])).n, 2);
  assert.ok((await como(['ADM_A', "select 1 from storage.objects where name = 'antiga.png'"])).n);
});

describe('contas novas', () => {
  const criar = (email) => [null, `insert into auth.users values ('${uuid(90)}', '${email}', now(), '{}')`];
  const ver = [null, `select clinica_id, role from public.users where id = '${uuid(90)}'`];
  test('convite define a empresa; sem convite, a conta não vê nada', async () => {
    assert.deepEqual((await como(['ADM_B', "insert into public.convites (email) values ('novo@b.com')"], criar('Novo@b.com'), ver)).linhas, [{ clinica_id: B, role: 'PACIENTE' }]);
    assert.deepEqual((await como(criar('solto@x.com'), ver)).linhas, [{ clinica_id: null, role: 'PACIENTE' }]);
    for (const t of tabelas.filter((x) => x !== 'users')) assert.equal((await como(criar('solto@x.com'), [uuid(90), `select 1 from public.${t}`])).n, 0, t);
    assert.equal((await como(criar('solto@x.com'), [uuid(90), `update public.users set clinica_id = '${B}'`])).n, 0);
    assert.equal((await como(['PROF_B', "insert into public.convites (email) values ('novo@b.com')"])).n, 0);
  });
  test('paciente entra na clínica que liberou o portal e só vê o próprio cadastro dela', async () => {
    const r = await como(criar('mesmo@paciente.com'), [uuid(90), 'select id from public.pacientes']);
    assert.deepEqual(r.linhas, [{ id: PAC.B }], r.erro);
    const depois = await como(criar('tarde@x.com'), ['ADM_A', `update public.pacientes set email = 'tarde@x.com', acesso_plataforma_ativo = true`], [uuid(90), 'select id from public.pacientes']);
    assert.deepEqual(depois.linhas, [{ id: PAC.A }], depois.erro);
  });
  test('criar empresa é só do SQL Editor e não toma conta alheia', async () => {
    assert.equal((await como(['ADM_A', "select public.criar_clinica('C', 'adm@b.com')"])).codigo, '42501');
    assert.match((await como([null, "select public.criar_clinica('C', 'adm@b.com')"])).erro, /já pertence/);
    assert.match((await como([null, "select public.criar_clinica('C', 'nao@existe.com')"])).erro, /Crie antes/);
  });
});

test('Minha Empresa: cada um vê a sua; só o administrador edita; a situação não muda', async () => {
  assert.deepEqual((await como(['PROF_B', 'select nome from public.clinicas'])).linhas, [{ nome: 'Clínica B' }]);
  assert.equal((await como(['PROF_B', "update public.clinicas set nome = 'x'"])).n, 0);
  assert.deepEqual((await como(['ADM_B', "update public.clinicas set nome = 'Nova', status = 'suspensa' returning nome, status"])).linhas, [{ nome: 'Nova', status: 'ativa' }]);
  assert.equal((await como(['ADM_B', "insert into public.clinicas (nome) values ('x')"])).n, 0);
  assert.equal((await como(['', 'select 1 from public.clinicas'])).n, 0);
});
test('empresa suspensa perde o acesso; a outra não', async () => {
  const suspender = [null, `update public.clinicas set status = 'suspensa' where id = '${B}'`];
  assert.equal((await como(suspender, ['ADM_B', 'select 1 from public.pacientes'])).n, 0);
  assert.equal((await como(suspender, ['ADM_A', 'select 1 from public.pacientes'])).n, 1);
});
