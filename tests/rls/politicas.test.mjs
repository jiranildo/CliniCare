/**
 * Testes das políticas de acesso (RLS) de supabase/schema.sql, perfil por perfil.
 * Rodam em um Postgres em memória (PGlite): não acessam o Supabase nem a rede.
 *
 * Uso: npm run test:rls
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco, SCHEMA } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const ID = {
  SUPER_ADMIN: uuid(1), DIRETORIA: uuid(2), PROFISSIONAL: uuid(3), SECRETARIA: uuid(4),
  FINANCEIRO: uuid(5), PACIENTE: uuid(6),
  INATIVO: uuid(11), NAO_CONFIRMADO: uuid(12), SEM_CONVITE: uuid(13), VINCULADO: uuid(14),
  GESTOR: uuid(15), OUTRO: uuid(16), COLEGA: uuid(17), COLEGA2: uuid(18),
};
const PERFIS = ['SUPER_ADMIN', 'DIRETORIA', 'PROFISSIONAL', 'SECRETARIA', 'FINANCEIRO', 'PACIENTE'];
const PAC_PROPRIO = uuid(101);
const PAC_ALHEIO = uuid(102);
const PAC_SEM_HISTORICO = uuid(105);

let db;

/** Executa como o usuário informado, dentro de uma transação sempre desfeita. */
const como = (uid, sql, papel) => passos([[uid, sql]], papel);

/** Executa vários passos [usuário, sql] na mesma transação e devolve o resultado do último. */
async function passos(lista, papel = 'authenticated') {
  await db.exec('begin');
  try {
    let r;
    for (const [uid, sql] of lista) {
      await db.exec(`reset role; set local app.uid = '${uid}'; set local role ${papel};`);
      r = await db.query(sql);
    }
    return { linhas: r.rows, n: r.rows.length || r.affectedRows || 0 };
  } catch (e) {
    return { erro: e.message, codigo: e.code, linhas: [], n: 0 };
  } finally {
    await db.exec('rollback');
  }
}
const permitido = (r, msg) => assert.ok(!r.erro && r.n > 0, `${msg}: deveria permitir (${r.erro || '0 linhas'})`);
// Só conta como bloqueio 0 linhas ou "permissão insuficiente": erro de SQL não pode passar por acerto.
const negado = (r, msg) => {
  if (r.erro) assert.equal(r.codigo, '42501', `${msg}: erro inesperado: ${r.erro}`);
  assert.equal(r.n, 0, `${msg}: deveria bloquear`);
};

before(async () => {
  db = await criarBanco();

  const usuario = async (chave, papel, extra = {}) => {
    const email = extra.email || `${chave.toLowerCase()}@teste.com`;
    await db.query('insert into auth.users values ($1, $2, $3, $4)', [
      ID[chave], email, extra.naoConfirmado ? null : new Date(), {},
    ]);
    await db.query(
      `insert into public.users (id, email, full_name, role, status) values ($1, $2, $3, $4, $5)
       on conflict (id) do update set role = excluded.role, status = excluded.status, full_name = excluded.full_name`,
      [ID[chave], email, chave, papel, extra.status || 'ativo']
    );
  };
  await db.exec(`insert into public.roles (code, name, permissions) values
    ('GESTOR', 'Gestor de acessos', '["security.users.manage","security.roles.manage","estoque.view"]'),
    ('ESTOQUISTA', 'Estoquista', '["estoque.view"]')`);
  for (const p of PERFIS) await usuario(p, p);
  await usuario('INATIVO', 'DIRETORIA', { status: 'inativo' });
  await usuario('NAO_CONFIRMADO', 'PACIENTE', { naoConfirmado: true });
  await usuario('SEM_CONVITE', 'PACIENTE');
  await usuario('VINCULADO', 'PACIENTE');
  await usuario('GESTOR', 'GESTOR');
  await usuario('OUTRO', 'ESTOQUISTA');
  await usuario('COLEGA', 'PROFISSIONAL');
  await usuario('COLEGA2', 'PROFISSIONAL');

  await db.exec(`
    insert into public.pacientes (id, nome_completo, email, acesso_plataforma_ativo, usuario_id) values
      ('${PAC_PROPRIO}', 'Próprio', 'Paciente@teste.com', true, null),
      ('${PAC_ALHEIO}', 'Alheio', 'alheio@teste.com', true, '${ID.VINCULADO}'),
      ('${uuid(103)}', 'Não confirmado', 'nao_confirmado@teste.com', true, null),
      ('${uuid(104)}', 'Sem convite', 'sem_convite@teste.com', false, null),
      ('${PAC_SEM_HISTORICO}', 'Sem histórico', null, false, null);
    insert into public.profissionais (full_name) values ('Prof');
    insert into public.contratos_modelo (titulo, conteudo) values ('Modelo', 'x');
    insert into public.pacotes_servico (nome) values ('Pacote');
    insert into public.estoque_itens (nome) values ('Item');
    insert into public.audit_logs (action, entity) values ('SEED', 'Teste');
  `);
  for (const p of [PAC_PROPRIO, PAC_ALHEIO]) {
    await db.exec(`
      insert into public.agendamentos (paciente_id, data, horario, profissional_id) values
        ('${p}', '2026-01-10', '10:00', '${p === PAC_PROPRIO ? ID.PROFISSIONAL : ID.COLEGA}');
      insert into public.anamneses (paciente_id) values ('${p}');
      insert into public.evolucoes (paciente_id) values ('${p}');
      insert into public.relatorios_gerados (paciente_id) values ('${p}');
      insert into public.pagamentos (paciente_id, valor) values ('${p}', 100);
      insert into public.notas_fiscais (paciente_id) values ('${p}');
      insert into public.contratos (paciente_id) values ('${p}');
      insert into public.contratos_pacote (paciente_id) values ('${p}');
      insert into public.atividades (paciente_id, titulo) values ('${p}', 'x');
    `);
  }
});
after(() => db?.close());

// PROFISSIONAL atende só PAC_PROPRIO; COLEGA atende só PAC_ALHEIO (vínculo criado pela agenda).
// "restrito" = PROFISSIONAL vê só os pacientes liberados para ele.
// Matriz esperada. "le" = vê registros de qualquer paciente; "portal" = PACIENTE vê só os próprios.
const T = {
  pacientes: { le: 'DIRETORIA PROFISSIONAL SECRETARIA FINANCEIRO', grava: 'PROFISSIONAL SECRETARIA', naoApaga: 'PROFISSIONAL', portal: true, restrito: true, novo: "(nome_completo) values ('N')", muda: 'nome_completo = nome_completo', apaga: `id = '${PAC_SEM_HISTORICO}'` },
  agendamentos: { le: 'DIRETORIA PROFISSIONAL SECRETARIA', grava: 'PROFISSIONAL SECRETARIA', portal: true, restrito: true, novo: `(data, horario, paciente_id, profissional_id) values ('2026-01-01', '08:00', '${PAC_PROPRIO}', auth.uid())`, muda: 'status = status' },
  anamneses: { le: 'DIRETORIA PROFISSIONAL', grava: 'PROFISSIONAL', portal: true, restrito: true, novo: `(historico, paciente_id) values ('x', '${PAC_PROPRIO}')`, muda: 'historico = historico' },
  evolucoes: { le: 'DIRETORIA PROFISSIONAL', grava: 'PROFISSIONAL', portal: true, restrito: true, novo: `(descricao, paciente_id) values ('x', '${PAC_PROPRIO}')`, muda: 'descricao = descricao' },
  relatorios_gerados: { le: 'DIRETORIA PROFISSIONAL', grava: 'PROFISSIONAL', restrito: true, novo: `(conteudo, paciente_id) values ('x', '${PAC_PROPRIO}')`, muda: 'conteudo = conteudo' },
  pagamentos: { le: 'DIRETORIA FINANCEIRO', grava: 'FINANCEIRO', portal: true, novo: '(valor) values (1)', muda: 'valor = valor' },
  notas_fiscais: { le: 'DIRETORIA FINANCEIRO', grava: 'FINANCEIRO', novo: "(numero_nota) values ('1')", muda: 'status = status' },
  contratos: { le: 'DIRETORIA SECRETARIA FINANCEIRO', grava: 'SECRETARIA FINANCEIRO', novo: "(titulo) values ('x')", muda: 'status = status' },
  contratos_modelo: { le: 'DIRETORIA SECRETARIA FINANCEIRO', grava: 'FINANCEIRO', novo: "(titulo, conteudo) values ('x', 'x')", muda: 'titulo = titulo' },
  pacotes_servico: { le: 'DIRETORIA SECRETARIA FINANCEIRO', grava: 'FINANCEIRO', novo: "(nome) values ('x')", muda: 'nome = nome' },
  contratos_pacote: { le: 'DIRETORIA SECRETARIA FINANCEIRO', grava: 'SECRETARIA FINANCEIRO', novo: "(status) values ('ativo')", muda: 'status = status' },
  estoque_itens: { le: 'DIRETORIA SECRETARIA', grava: '', novo: "(nome) values ('x')", muda: 'nome = nome' },
  atividades: { le: 'DIRETORIA PROFISSIONAL', grava: 'PROFISSIONAL', restrito: true, novo: `(titulo, paciente_id) values ('x', '${PAC_PROPRIO}')`, muda: 'titulo = titulo' },
  profissionais: { le: 'DIRETORIA SECRETARIA', grava: '', novo: "(full_name) values ('x')", muda: 'full_name = full_name' },
  password_policies: { le: PERFIS.join(' '), grava: '', novo: '(min_length) values (8)', muda: 'min_length = min_length' },
};
const inclui = (lista, perfil) => perfil === 'SUPER_ADMIN' || lista.split(' ').includes(perfil);

for (const perfil of PERFIS) {
  describe(`perfil ${perfil}`, () => {
    for (const [tabela, r] of Object.entries(T)) {
      test(tabela, async () => {
        const total = (await db.query(`select 1 from public.${tabela}`)).rows.length;
        const lidas = await como(ID[perfil], `select * from public.${tabela}`);
        assert.equal(lidas.erro, undefined);
        const soOProprio = (perfil === 'PACIENTE' && r.portal) || (perfil === 'PROFISSIONAL' && r.restrito);
        const esperado = soOProprio ? 1 : inclui(r.le, perfil) ? total : 0;
        assert.equal(lidas.n, esperado, 'linhas visíveis');
        if (soOProprio) {
          assert.equal(lidas.linhas[0].paciente_id ?? lidas.linhas[0].id, PAC_PROPRIO);
        }
        const confere = inclui(r.grava, perfil) ? permitido : negado;
        confere(await como(ID[perfil], `insert into public.${tabela} ${r.novo}`), 'insert');
        confere(await como(ID[perfil], `update public.${tabela} set ${r.muda}`), 'update');
        (perfil === r.naoApaga ? negado : confere)(await como(ID[perfil], `delete from public.${tabela} where ${r.apaga || 'true'}`), 'delete');
      });
    }
  });
}

describe('sem acesso', () => {
  for (const tabela of [...Object.keys(T), 'users', 'roles', 'audit_logs', 'paciente_acessos']) {
    test(`visitante não lê ${tabela}`, async () => negado(await como('', `select * from public.${tabela}`, 'anon'), tabela));
  }
  test('usuário inativo perde todas as permissões', async () => {
    for (const t of ['pacientes', 'evolucoes', 'pagamentos', 'audit_logs']) {
      negado(await como(ID.INATIVO, `select * from public.${t}`), t);
    }
  });
});

describe('portal do paciente', () => {
  const ve = async (chave) => (await como(ID[chave], 'select paciente_id from public.evolucoes')).linhas.map((l) => l.paciente_id);
  test('vínculo direto por usuario_id', async () => assert.deepEqual(await ve('VINCULADO'), [PAC_ALHEIO]));
  test('e-mail não confirmado não vê cadastro', async () => negado(await como(ID.NAO_CONFIRMADO, 'select * from public.pacientes'), 'pacientes'));
  test('sem liberação da clínica não vê cadastro', async () => negado(await como(ID.SEM_CONVITE, 'select * from public.pacientes'), 'pacientes'));
});

describe('escalada de privilégio', () => {
  test('cadastro novo sempre nasce PACIENTE, mesmo pedindo admin', async () => {
    await db.exec('begin');
    try {
      await db.query('insert into auth.users values ($1, $2, now(), $3)', [uuid(50), 'x@x.com', { role: 'SUPER_ADMIN', full_name: 'Xis' }]);
      const { rows } = await db.query('select role, role_id, full_name from public.users where id = $1', [uuid(50)]);
      assert.deepEqual(rows, [{ role: 'PACIENTE', role_id: null, full_name: 'Xis' }]);
    } finally {
      await db.exec('rollback');
    }
  });
  test('conta sem perfil não cria o próprio perfil', async () => {
    await db.exec('begin; set local session_replication_role = replica;');
    await db.exec(`insert into auth.users values ('${uuid(51)}', 'y@x.com', now(), '{}'); commit;`);
    negado(await como(uuid(51), `insert into public.users (id, email, full_name, role) values ('${uuid(51)}', 'y@x.com', 'Y', 'SUPER_ADMIN')`), 'insert');
  });
  for (const perfil of PERFIS.slice(1)) {
    test(`${perfil} não muda o próprio acesso`, async () => {
      const eu = `where id = '${ID[perfil]}'`;
      negado(await como(ID[perfil], `update public.users set role = 'SUPER_ADMIN' ${eu}`), 'role');
      negado(await como(ID[perfil], `update public.users set role_id = (select id from public.roles where code = 'SUPER_ADMIN') ${eu}`), 'role_id');
      negado(await como(ID[perfil], `update public.users set email = 'z@z.com' ${eu}`), 'email');
      negado(await como(ID[perfil], `update public.users set full_name = 'x' where id = '${ID.OUTRO}'`), 'outro usuário');
      negado(await como(ID[perfil], `update public.roles set permissions = '["*"]'`), 'roles');
      permitido(await como(ID[perfil], `update public.users set full_name = 'Novo', must_change_password = false ${eu}`), 'próprio nome');
    });
  }
  test('admin gerencia usuários e perfis', async () => {
    permitido(await como(ID.SUPER_ADMIN, `update public.users set role = 'SUPER_ADMIN' where id = '${ID.OUTRO}'`), 'promover');
    permitido(await como(ID.SUPER_ADMIN, `update public.roles set permissions = '["agenda.view"]' where code = 'SECRETARIA'`), 'perfil');
    permitido(await como(ID.SUPER_ADMIN, `insert into public.users (id, email, full_name, role) values ('${ID.OUTRO}', 'outro@teste.com', 'O', 'PROFISSIONAL') on conflict (id) do update set role = excluded.role`), 'upsert do adminCreateUser');
  });
  test('gestor de acessos não ultrapassa as próprias permissões', async () => {
    const g = (sql) => como(ID.GESTOR, sql);
    permitido(await g(`update public.users set status = 'inativo' where id = '${ID.OUTRO}'`), 'inativar usuário');
    permitido(await g(`update public.users set role = 'ESTOQUISTA' where id = '${ID.PACIENTE}'`), 'perfil menor');
    negado(await g(`update public.users set role = 'SUPER_ADMIN' where id = '${ID.GESTOR}'`), 'virar admin');
    negado(await g(`update public.users set role = 'FINANCEIRO' where id = '${ID.OUTRO}'`), 'perfil com permissões que não tem');
    negado(await g(`update public.users set status = 'inativo' where id = '${ID.SUPER_ADMIN}'`), 'inativar admin');
    negado(await g(`update public.roles set permissions = '["*"]' where code = 'GESTOR'`), 'ampliar o próprio perfil');
    negado(await g(`insert into public.roles (code, name, permissions) values ('N', 'N', '["financeiro.view"]')`), 'criar perfil forte');
    negado(await g(`delete from public.roles where code = 'SUPER_ADMIN'`), 'apagar perfil admin');
    permitido(await g(`insert into public.roles (code, name, permissions) values ('N', 'N', '["estoque.view"]')`), 'criar perfil menor');
  });
});

describe('acesso por paciente', () => {
  const { PROFISSIONAL: PROF, COLEGA, COLEGA2, SUPER_ADMIN: ADMIN, SECRETARIA } = ID;
  const verEvolucao = (pac) => `select * from public.evolucoes where paciente_id = '${pac}'`;
  const liberar = (pac, prof, tipo = 'compartilhado') =>
    `insert into public.paciente_acessos (paciente_id, profissional_id, tipo) values ('${pac}', '${prof}', '${tipo}')`;
  const retirar = (pac, prof) => `delete from public.paciente_acessos where paciente_id = '${pac}' and profissional_id = '${prof}'`;
  const agendar = (pac, prof) =>
    `insert into public.agendamentos (paciente_id, profissional_id, data, horario) values ('${pac}', '${prof}', '2026-02-01', '09:00')`;

  test('profissional não registra nada em paciente de colega', async () => {
    negado(await como(PROF, `insert into public.evolucoes (paciente_id) values ('${PAC_ALHEIO}')`), 'evolução');
    negado(await como(PROF, `insert into public.anamneses (paciente_id) values ('${PAC_ALHEIO}')`), 'anamnese');
    negado(await como(PROF, `insert into public.relatorios_gerados (paciente_id) values ('${PAC_ALHEIO}')`), 'relatório');
    negado(await como(PROF, `update public.evolucoes set paciente_id = '${PAC_ALHEIO}'`), 'mover evolução');
  });
  test('profissional não libera acesso para si mesmo', async () => {
    negado(await como(PROF, liberar(PAC_ALHEIO, PROF)), 'compartilhado');
    negado(await como(PROF, liberar(PAC_ALHEIO, PROF, 'atendimento')), 'atendimento');
    negado(await como(PROF, agendar(PAC_ALHEIO, PROF)), 'pela agenda');
    negado(await como(PROF, `update public.agendamentos set paciente_id = '${PAC_ALHEIO}'`), 'trocando o paciente da consulta');
    negado(await como(PROF, 'update public.paciente_acessos set profissional_id = profissional_id'), 'update');
  });
  test('quem atende compartilha, e o colega passa a ver e registrar', async () => {
    negado(await como(COLEGA, verEvolucao(PAC_PROPRIO)), 'antes');
    permitido(await passos([[PROF, liberar(PAC_PROPRIO, COLEGA)], [COLEGA, verEvolucao(PAC_PROPRIO)]]), 'ver');
    permitido(await passos([[PROF, liberar(PAC_PROPRIO, COLEGA)], [COLEGA, `select * from public.pacientes where id = '${PAC_PROPRIO}'`]]), 'cadastro');
    permitido(await passos([[PROF, liberar(PAC_PROPRIO, COLEGA)], [COLEGA, `insert into public.evolucoes (paciente_id) values ('${PAC_PROPRIO}') returning id`]]), 'registrar');
  });
  test('quem recebeu acesso não repassa nem retira acessos', async () => {
    negado(await passos([[PROF, liberar(PAC_PROPRIO, COLEGA)], [COLEGA, liberar(PAC_PROPRIO, COLEGA2)]]), 'repassar');
    negado(await passos([[PROF, liberar(PAC_PROPRIO, COLEGA)], [COLEGA, retirar(PAC_PROPRIO, PROF)]]), 'retirar');
  });
  test('quem atende desfaz o compartilhamento, mas não cria vínculo de atendimento', async () => {
    negado(await passos([[PROF, liberar(PAC_PROPRIO, COLEGA)], [PROF, retirar(PAC_PROPRIO, COLEGA)], [COLEGA, verEvolucao(PAC_PROPRIO)]]), 'após retirar');
    negado(await como(PROF, liberar(PAC_PROPRIO, COLEGA, 'atendimento')), 'atendimento');
  });
  test('autor da liberação vem da sessão', async () => {
    const r = await como(PROF, `insert into public.paciente_acessos (paciente_id, profissional_id, concedido_por) values ('${PAC_PROPRIO}', '${COLEGA}', '${ADMIN}') returning concedido_por`);
    assert.deepEqual(r.linhas, [{ concedido_por: PROF }]);
  });
  test('admin concede e retira qualquer acesso', async () => {
    permitido(await passos([[ADMIN, liberar(PAC_ALHEIO, PROF, 'atendimento')], [PROF, verEvolucao(PAC_ALHEIO)]]), 'conceder');
    negado(await passos([[ADMIN, retirar(PAC_PROPRIO, PROF)], [PROF, verEvolucao(PAC_PROPRIO)]]), 'retirar');
  });
  test('admin configura pela matriz de permissões', async () => {
    const perfil = (expr) => `update public.roles set permissions = ${expr} where code = 'PROFISSIONAL'`;
    permitido(await passos([[ADMIN, perfil(`permissions || '["pacientes.view_all"]'`)], [PROF, verEvolucao(PAC_ALHEIO)]]), 'ver todos');
    negado(await passos([[ADMIN, perfil(`permissions - 'prontuarios.compartilhar'`)], [PROF, liberar(PAC_PROPRIO, COLEGA)]]), 'compartilhamento desligado');
  });
  test('agendamento feito pela recepção libera o paciente', async () => {
    permitido(await passos([[SECRETARIA, agendar(PAC_ALHEIO, PROF)], [PROF, verEvolucao(PAC_ALHEIO)]]), 'agendar');
  });
  test('editar consulta antiga não devolve acesso retirado', async () => {
    negado(await passos([[ADMIN, retirar(PAC_PROPRIO, PROF)], [SECRETARIA, "update public.agendamentos set status = 'confirmado', profissional_id = profissional_id"], [PROF, verEvolucao(PAC_PROPRIO)]]), 'após edição');
  });
  test('recepção vê quem atende, só muda pelo cadastro e não lê prontuário', async () => {
    permitido(await como(SECRETARIA, 'select * from public.paciente_acessos'), 'listar');
    negado(await como(SECRETARIA, liberar(PAC_PROPRIO, COLEGA)), 'liberar direto');
    negado(await como(SECRETARIA, verEvolucao(PAC_PROPRIO)), 'prontuário');
  });
  test('profissional autorizado a cadastrar passa a atender o paciente criado', async () => {
    const lista = [
      [ADMIN, `update public.roles set permissions = permissions || '["pacientes.manage"]' where code = 'PROFISSIONAL'`],
      [PROF, `insert into public.pacientes (id, nome_completo) values ('${uuid(190)}', 'Novo') returning id`],
    ];
    permitido(await passos(lista), 'cadastrar');
    permitido(await passos([...lista, [PROF, `insert into public.evolucoes (paciente_id) values ('${uuid(190)}') returning id`]]), 'registrar');
    negado(await passos([lista[0], [PROF, `update public.pacientes set criado_por = auth.uid() where id = '${PAC_ALHEIO}'`]]), 'assumir autoria');
  });
  test('lista da equipe traz só quem atende e não vaza para pacientes', async () => {
    const r = await como(PROF, 'select * from public.listar_profissionais()');
    assert.deepEqual(r.linhas.map((l) => l.full_name), ['COLEGA', 'COLEGA2', 'PROFISSIONAL', 'SUPER_ADMIN']);
    assert.deepEqual(Object.keys(r.linhas[0]), ['id', 'full_name', 'especialidade']);
    negado(await como(ID.PACIENTE, 'select * from public.listar_profissionais()'), 'paciente');
  });
});

describe('paciente com ou sem profissional', () => {
  const { PROFISSIONAL: PROF, COLEGA, COLEGA2, SUPER_ADMIN: ADMIN, SECRETARIA, DIRETORIA, FINANCEIRO, PACIENTE, OUTRO } = ID;
  const NOVO = uuid(190);
  const lista = (ids) => `array[${ids.map((i) => `'${i}'`)}]::uuid[]`;
  const equipe = (pac, atende, compartilha = []) => `select public.definir_equipe_do_paciente('${pac}', ${lista(atende)}, ${lista(compartilha)})`;
  const cadastrar = `insert into public.pacientes (id, nome_completo) values ('${NOVO}', 'Novo') returning id`;
  const ver = `select * from public.pacientes where id = '${NOVO}'`;
  const registrar = (pac) => `insert into public.evolucoes (paciente_id) values ('${pac}') returning id`;
  const agendar = (pac, prof) => `insert into public.agendamentos (paciente_id, profissional_id, data, horario) values ('${pac}', ${prof ? `'${prof}'` : 'null'}, '2026-02-01', '09:00') returning id`;
  const acessos = (pac) => [ADMIN, `select profissional_id p, tipo from public.paciente_acessos where paciente_id = '${pac}' order by 1`];
  const livre = [[SECRETARIA, cadastrar], [SECRETARIA, equipe(NOVO, [])]];

  test('sem profissional: todos os profissionais atendem, e só eles', async () => {
    for (const p of [PROF, COLEGA]) {
      permitido(await passos([...livre, [p, ver]]), 'cadastro');
      permitido(await passos([...livre, [p, registrar(NOVO)]]), 'atender');
      permitido(await passos([...livre, [p, agendar(NOVO, p)]]), 'agendar');
    }
    for (const p of [PACIENTE, OUTRO, ID.INATIVO]) negado(await passos([...livre, [p, ver]]), 'sem perfil clínico');
    negado(await passos([...livre, [PROF, `delete from public.pacientes where id = '${NOVO}'`]]), 'excluir');
  });
  test('cadastro que não passou pela escolha fica fechado', async () => {
    negado(await passos([[SECRETARIA, cadastrar], [PROF, ver]]), 'sem escolha');
  });
  test('a marca de livre não é gravada direto, nem ao tirar o último profissional', async () => {
    negado(await passos([[SECRETARIA, `insert into public.pacientes (id, nome_completo, atendimento_livre) values ('${NOVO}', 'Novo', true)`], [PROF, ver]]), 'insert');
    negado(await passos([[SECRETARIA, `update public.pacientes set atendimento_livre = true`], [COLEGA, `select * from public.evolucoes where paciente_id = '${PAC_PROPRIO}'`]]), 'update');
    negado(await passos([[ADMIN, `delete from public.paciente_acessos where paciente_id = '${PAC_PROPRIO}'`], [COLEGA, `select * from public.pacientes where id = '${PAC_PROPRIO}'`]]), 'sem ninguém');
  });
  test('consulta marcada não muda o paciente livre; a escolha no cadastro muda', async () => {
    permitido(await passos([...livre, [SECRETARIA, agendar(NOVO, PROF)], [COLEGA, registrar(NOVO)]]), 'continua livre');
    assert.deepEqual((await passos([...livre, [SECRETARIA, agendar(NOVO, PROF)], acessos(NOVO)])).linhas, []);
    const fechado = [...livre, [SECRETARIA, equipe(NOVO, [PROF], [COLEGA2])]];
    permitido(await passos([...fechado, [PROF, ver]]), 'quem atende');
    permitido(await passos([...fechado, [COLEGA2, ver]]), 'compartilhado');
    negado(await passos([...fechado, [COLEGA, ver]]), 'colega');
  });
  test('profissional cadastra para si, compartilha, passa a outro ou deixa livre', async () => {
    const meu = [PROF, cadastrar];
    assert.deepEqual((await passos([meu, acessos(NOVO)])).linhas, [{ p: PROF, tipo: 'atendimento' }]);
    assert.deepEqual((await passos([meu, [PROF, equipe(NOVO, [PROF], [COLEGA])], acessos(NOVO)])).linhas,
      [{ p: PROF, tipo: 'atendimento' }, { p: COLEGA, tipo: 'compartilhado' }]);
    negado(await passos([meu, [PROF, equipe(NOVO, [COLEGA])], [PROF, registrar(NOVO)]]), 'passou a outro');
    permitido(await passos([meu, [PROF, equipe(NOVO, [COLEGA])], [COLEGA, registrar(NOVO)]]), 'outro atende');
    permitido(await passos([meu, [PROF, equipe(NOVO, [])], [COLEGA2, registrar(NOVO)]]), 'livre');
  });
  test('profissional não redefine paciente alheio, livre, nem o que a recepção atribuiu', async () => {
    negado(await como(PROF, equipe(PAC_ALHEIO, [PROF])), 'alheio');
    negado(await como(PROF, equipe(PAC_PROPRIO, [])), 'não cadastrou');
    negado(await passos([...livre, [PROF, equipe(NOVO, [PROF])]]), 'livre');
    negado(await passos([[PROF, cadastrar], [SECRETARIA, equipe(NOVO, [PROF, COLEGA])], [PROF, equipe(NOVO, [PROF])]]), 'atribuído pela recepção');
    for (const p of [DIRETORIA, FINANCEIRO, PACIENTE]) negado(await como(p, equipe(PAC_PROPRIO, [])), 'sem permissão');
    assert.equal((await como(SECRETARIA, equipe(PAC_PROPRIO, [FINANCEIRO]))).codigo, '23514');
  });
  test('consulta sem profissional: só quem tem acesso vê e assume', async () => {
    const marcada = [SECRETARIA, agendar(PAC_PROPRIO, null)];
    const consulta = 'from public.agendamentos where profissional_id is null';
    permitido(await passos([marcada, [PROF, `select * ${consulta}`]]), 'quem atende');
    negado(await passos([marcada, [COLEGA, `select * ${consulta}`]]), 'colega vê');
    const assumir = (p) => [p, 'update public.agendamentos set profissional_id = auth.uid() where profissional_id is null returning id'];
    permitido(await passos([marcada, assumir(PROF)]), 'assumir');
    negado(await passos([marcada, assumir(COLEGA)]), 'colega assume');
    permitido(await passos([...livre, [SECRETARIA, agendar(NOVO, null)], assumir(COLEGA2)]), 'livre');
    negado(await passos([...livre, [SECRETARIA, agendar(NOVO, null)], assumir(COLEGA2), [PROF, `update public.agendamentos set status = 'cancelado' where paciente_id = '${NOVO}'`]]), 'já assumida');
  });
  test('profissional agenda com colega: compartilha se atende; quem só recebeu não repassa', async () => {
    permitido(await passos([[PROF, agendar(PAC_PROPRIO, COLEGA)], [COLEGA, registrar(PAC_PROPRIO)]]), 'compartilha');
    const recebido = [PROF, `insert into public.paciente_acessos (paciente_id, profissional_id) values ('${PAC_PROPRIO}', '${COLEGA}')`];
    negado(await passos([recebido, [COLEGA, agendar(PAC_PROPRIO, COLEGA2)]]), 'repassar');
    permitido(await passos([recebido, [COLEGA, agendar(PAC_PROPRIO, PROF)]]), 'com quem já atende');
    permitido(await como(PROF, agendar(PAC_PROPRIO, null)), 'sem profissional');
  });
});

describe('arquivos', () => {
  const NOVO = uuid(900);
  const doc = (pac) => `pacientes/${pac}/prontuario/a.pdf`;
  const foto = (pac) => `pacientes/${pac}/foto/a.png`;
  const URL_ANTIGA = 'https://x.supabase.co/storage/v1/object/public/uploads/';
  const ler = (uid, nome, papel) => como(uid, `select * from storage.objects where name = '${nome}'`, papel);
  const enviar = (uid, nome) => como(uid, `insert into storage.objects (bucket_id, name) values ('uploads', '${nome}') returning id`);
  const apagar = (uid, nome) => como(uid, `delete from storage.objects where name = '${nome}'`);
  before(async () => {
    for (const n of [doc(PAC_PROPRIO), doc(PAC_ALHEIO), foto(PAC_PROPRIO), foto(PAC_ALHEIO), 'antigo.pdf', 'antiga.png', 'solto.pdf']) {
      await db.query("insert into storage.objects (bucket_id, name) values ('uploads', $1)", [n]);
    }
    await db.exec(`
      insert into public.paciente_arquivos (paciente_id, nome, caminho) values
        ('${PAC_PROPRIO}', 'a', '${doc(PAC_PROPRIO)}'), ('${PAC_ALHEIO}', 'b', '${doc(PAC_ALHEIO)}'), ('${PAC_ALHEIO}', 'c', 'antigo.pdf');
      update public.pacientes set foto_url = '${URL_ANTIGA}antiga.png' where id = '${PAC_ALHEIO}';
      update public.pacientes set foto_url = '${URL_ANTIGA}antigo.pdf' where id = '${PAC_PROPRIO}';`);
  });

  test('bucket é privado', async () => {
    assert.deepEqual((await db.query("select public from storage.buckets where id = 'uploads'")).rows, [{ public: false }]);
  });
  test('visitante e usuário inativo não veem nada', async () => {
    negado(await ler('', doc(PAC_PROPRIO), 'anon'), 'visitante');
    negado(await ler(ID.INATIVO, doc(PAC_PROPRIO)), 'inativo');
  });
  // [perfil, lê doc próprio, lê doc alheio, lê foto alheia, grava doc, grava foto]
  for (const [perfil, ...esperado] of [
    ['SUPER_ADMIN', 1, 1, 1, 1, 1],
    ['DIRETORIA', 1, 1, 1, 0, 0],
    ['PROFISSIONAL', 1, 0, 0, 1, 1],
    ['SECRETARIA', 0, 0, 1, 0, 1],
    ['FINANCEIRO', 0, 0, 1, 0, 0],
    ['PACIENTE', 0, 0, 0, 0, 0],
  ]) {
    test(`${perfil}: leitura, envio e exclusão conforme o acesso`, async () => {
      const u = ID[perfil];
      const novo = `pacientes/${PAC_PROPRIO}`;
      const casos = [
        await ler(u, doc(PAC_PROPRIO)), await ler(u, doc(PAC_ALHEIO)), await ler(u, foto(PAC_ALHEIO)),
        await enviar(u, `${novo}/prontuario/n.pdf`), await enviar(u, `${novo}/foto/n.png`),
      ];
      casos.forEach((c, i) => (esperado[i] ? permitido : negado)(c, `caso ${i}`));
      (esperado[3] ? permitido : negado)(await apagar(u, doc(PAC_PROPRIO)), 'apagar doc');
      if (perfil !== 'SUPER_ADMIN') negado(await enviar(u, 'solto2.pdf'), 'fora das pastas');
    });
  }
  test('paciente vê só a própria foto', async () => {
    permitido(await ler(ID.PACIENTE, foto(PAC_PROPRIO)), 'própria');
    negado(await ler(ID.PACIENTE, foto(PAC_ALHEIO)), 'alheia');
  });
  test('profissional não alcança paciente de colega', async () => {
    negado(await enviar(ID.PROFISSIONAL, `pacientes/${PAC_ALHEIO}/prontuario/n.pdf`), 'enviar');
    negado(await apagar(ID.PROFISSIONAL, doc(PAC_ALHEIO)), 'apagar');
    negado(await como(ID.PROFISSIONAL, `select * from public.paciente_arquivos where paciente_id = '${PAC_ALHEIO}'`), 'lista');
    negado(await como(ID.PROFISSIONAL, `insert into public.paciente_arquivos (id, paciente_id, nome, caminho) values ('${NOVO}', '${PAC_PROPRIO}', 'x', 'solto.pdf')`), 'registrar arquivo de fora da pasta');
    negado(await como(ID.PROFISSIONAL, `insert into public.paciente_arquivos (id, paciente_id, nome, caminho) values ('${NOVO}', '${PAC_PROPRIO}', 'x', 'pacientes/${PAC_ALHEIO}/prontuario/z.pdf')`), 'registrar arquivo alheio');
    permitido(await como(ID.PROFISSIONAL, `insert into public.paciente_arquivos (id, paciente_id, nome, caminho) values ('${NOVO}', '${PAC_PROPRIO}', 'x', 'pacientes/${PAC_PROPRIO}/prontuario/z.pdf') returning id`), 'registrar próprio');
  });
  test('arquivos antigos seguem o paciente vinculado', async () => {
    permitido(await ler(ID.COLEGA, 'antigo.pdf'), 'documento de quem atende');
    negado(await ler(ID.PROFISSIONAL, 'antigo.pdf'), 'documento de colega');
    negado(await ler(ID.SECRETARIA, 'antigo.pdf'), 'documento apontado como foto');
    permitido(await ler(ID.SECRETARIA, 'antiga.png'), 'foto');
    negado(await ler(ID.SECRETARIA, 'solto.pdf'), 'sem vínculo');
  });
});

describe('auditoria', () => {
  test('autor vem da sessão, não do navegador', async () => {
    await db.exec(`begin; set local app.uid = '${ID.SECRETARIA}'; set local role authenticated;`);
    try {
      await db.exec(`insert into public.audit_logs (action, entity, user_id, user_name) values ('FORJA', 'x', '${ID.SUPER_ADMIN}', 'Outro')`);
      await db.exec('reset role');
      const { rows } = await db.query("select user_id, user_name from public.audit_logs where action = 'FORJA'");
      assert.deepEqual(rows, [{ user_id: ID.SECRETARIA, user_name: 'SECRETARIA' }]);
    } finally {
      await db.exec('rollback');
    }
  });
  for (const perfil of PERFIS) {
    test(`${perfil}: leitura conforme perfil e registros imutáveis`, async () => {
      const confere = inclui('DIRETORIA', perfil) ? permitido : negado;
      confere(await como(ID[perfil], 'select * from public.audit_logs'), 'select');
      negado(await como(ID[perfil], "update public.audit_logs set details = 'x'"), 'update');
      negado(await como(ID[perfil], 'delete from public.audit_logs'), 'delete');
    });
  }
});

describe('exclusão de paciente com histórico', () => {
  const sql = `delete from public.pacientes where id = '${PAC_PROPRIO}'`;
  test('secretaria é bloqueada', async () => negado(await como(ID.SECRETARIA, sql), 'delete'));
  test('admin pode excluir', async () => permitido(await como(ID.SUPER_ADMIN, sql), 'delete'));
});

test('toda tabela do schema public tem RLS e ao menos uma política', async () => {
  const { rows } = await db.query(`
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and (not c.relrowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))`);
  assert.deepEqual(rows, []);
});

test('schema pode ser reexecutado sem erro', async () => {
  await db.exec(SCHEMA);
});
