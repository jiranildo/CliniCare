/** Empresa Administradora: o Super Admin entra em uma empresa por vez; ninguém mais ganha esse poder. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco, SCHEMA } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADM_A: uuid(1), PROF_A: uuid(2), ADM_B: uuid(3), SUPER: uuid(4), FUNC: uuid(5) };
const PAC = { A: uuid(101), B: uuid(102) };
let db; let A; let B; let P; let tabelas;

const linhas = async (sql) => (await db.query(sql)).rows;
/** Passos [usuário, sql] numa transação desfeita; devolve o último resultado. `null` = SQL Editor. */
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
// Assinatura em dia em qualquer ano em que os testes rodem.
const ANO = new Date().getFullYear();
const DADOS = { nome: 'Clínica C', razao_social: 'C Ltda', documento: '11.222.333/0001-81', plano: 'Completo', ciclo: 'anual', valor: 100, inicio: `${ANO}-01-01`, fim: `${ANO}-12-31`, motivo: 'Ajuste' };
const salvar = (c, mais = {}, quem = 'SUPER') => [quem, `select ${c ? '' : "set_config('clinicare.empresa_nova', 'sim', true), "}public.empresa_salvar(${c ? `'${c}'` : 'null'}, '${JSON.stringify({ ...DADOS, ...mais })}') id`];
const entrar = (c, quem = 'SUPER') => [quem, `select public.suporte_entrar('${c}')`];
const conta = (id, email) => db.query('insert into auth.users values ($1, $2, now(), $3)', [id, email, {}]);

before(async () => {
  db = await criarBanco();
  await conta(U.ADM_A, 'adm@a.com');
  await db.exec("update public.users set role = 'SUPER_ADMIN'");
  [{ id: A }] = await linhas('select id from public.clinicas');
  await conta(U.PROF_A, 'prof@a.com');
  await db.exec(`update public.users set role = 'PROFISSIONAL' where id = '${U.PROF_A}'`);
  await conta(U.SUPER, 'super@p.com');
  [{ id: P }] = await linhas("select public.criar_administradora('Plataforma', 'super@p.com') id");
  await conta(U.ADM_B, 'adm@b.com');
  [{ id: B }] = await linhas("select public.criar_clinica('Clínica B', 'adm@b.com') id");
  // Funcionário da Administradora que gerencia usuários, mas não é administrador.
  await conta(U.FUNC, 'func@p.com');
  await db.exec(`insert into public.roles (clinica_id, code, name, permissions) values ('${P}', 'ATENDENTE', 'Atendente', '["security.users.manage","security.roles.manage","clinica.manage","audit.view"]');
    update public.users set clinica_id = '${P}', role = 'ATENDENTE', role_id = (select id from public.roles where code = 'ATENDENTE') where id = '${U.FUNC}'`);
  for (const [l, c] of [['A', A], ['B', B]]) {
    await db.exec(`insert into public.pacientes (clinica_id, id, nome_completo) values ('${c}', '${PAC[l]}', 'Paciente ${l}');
      insert into public.evolucoes (clinica_id, paciente_id) values ('${c}', '${PAC[l]}');
      insert into storage.objects (bucket_id, name) values ('uploads', 'pacientes/${PAC[l]}/prontuario/a.pdf')`);
  }
  await db.exec(`insert into public.assinaturas (clinica_id, plano, inicio, fim) values ('${A}', 'Base', public.hoje(), public.hoje() + 400), ('${B}', 'Base', public.hoje(), public.hoje() + 400)`);
  tabelas = (await linhas('select public.tabelas_da_clinica() t')).map((r) => r.t);
});
after(() => db?.close());

describe('empresa sem assinatura cadastrada', () => {
  const sem = () => [null, `delete from public.assinaturas where clinica_id = '${A}'`];
  const ver = (q) => [q, 'select 1 from public.pacientes'];
  const contexto = (q) => [q, "select public.contexto_da_sessao() ->> 'bloqueio' b"];
  const motivo = async (...passos) => (await como(...passos)).linhas[0].b;
  test('ninguém dela acessa, e a tela diz o motivo; as outras seguem', async () => {
    for (const q of ['ADM_A', 'PROF_A']) {
      assert.equal(await motivo(contexto(q)), null, q);
      assert.equal(await motivo(sem(), contexto(q)), 'sem_assinatura', q);
    }
    assert.equal((await como(ver('ADM_A'))).n, 1);
    assert.equal((await como(sem(), ver('ADM_A'))).n, 0);
    assert.ok((await como(sem(), ['ADM_A', "insert into public.pacientes (nome_completo) values ('x')"])).erro);
    const config = [null, `insert into public.integracao_configs (clinica_id, servico, provedor) values ('${A}', 'ia', 'anthropic')`];
    const central = ['ADM_A', 'select 1 from public.integracao_configs'];
    assert.equal((await como(config, central)).n, 1);
    assert.equal((await como(config, sem(), central)).n, 0, 'Central de Integração');
    assert.equal((await como(sem(), ver('ADM_B'))).n, 1);
  });
  test('vencida continua com o aviso de vencida; vale até o fim do último dia', async () => {
    const fim = (dia) => [null, `update public.assinaturas set inicio = public.hoje() - 30, fim = public.hoje() - ${dia} where clinica_id = '${A}'`];
    assert.equal(await motivo(fim(1), contexto('ADM_A')), 'vencida');
    assert.equal(await motivo(fim(0), contexto('ADM_A')), null);
  });
  test('a Administradora fica de fora, e o suporte entra para resolver', async () => {
    assert.equal(await motivo(contexto('SUPER')), null);
    assert.equal((await como(sem(), entrar(A), ver('SUPER'))).n, 1);
  });
  test('cadastrar a assinatura libera na hora, sem perder nada', async () => {
    assert.equal((await como(sem(), salvar(A), ver('ADM_A'))).n, 1);
  });
  test('instalação que ainda não tem Administradora não trava', async () => {
    assert.equal(await motivo(sem(), [null, 'update public.clinicas set administradora = false where administradora'], contexto('ADM_A')), null);
  });
  test('só o banco consulta a situação de uma empresa pelo id', async () => {
    assert.equal((await como(['ADM_A', `select public.assinatura_em_dia('${B}')`])).codigo, '42501');
  });
});

describe('Super Admin', () => {
  test('fora do suporte só vê a própria empresa', async () => {
    for (const t of tabelas) assert.equal((await como(['SUPER', `select 1 from public.${t} where clinica_id <> '${P}'`])).n, 0, t);
    assert.equal((await como(['SUPER', 'select 1 from storage.objects'])).n, 0);
  });
  test('lista todas as empresas', async () => {
    const r = await como(['SUPER', 'select nome, administradora, usuarios, administradores from public.listar_clinicas()']);
    assert.deepEqual(r.linhas.map((c) => [c.nome, c.administradora, c.usuarios, c.administradores]),
      [['Plataforma', true, 2, 'super@p.com'], ['Clínica B', false, 1, 'adm@b.com'], ['Minha clínica', false, 2, 'adm@a.com']]);
  });
  test('dentro de uma empresa vê e altera tudo dela, e nada das outras', async () => {
    for (const t of tabelas) {
      const [{ n }] = await linhas(`select count(*)::int n from public.${t} where clinica_id = '${A}'`);
      const r = await como(entrar(A), ['SUPER', `select clinica_id from public.${t}${t === 'users' ? ` where id <> '${U.SUPER}'` : ''}`]);
      assert.equal(r.erro, undefined, t);
      assert.equal(r.n, n + (t === 'audit_logs' ? 1 : 0), t);
      assert.ok(r.linhas.every((l) => l.clinica_id === A), t);
    }
    assert.deepEqual((await como(entrar(A), ['SUPER', 'select name from storage.objects'])).linhas, [{ name: `pacientes/${PAC.A}/prontuario/a.pdf` }]);
    assert.equal((await como(entrar(A), ['SUPER', "update public.pacientes set nome_completo = 'x'"])).n, 1);
    assert.deepEqual((await como(entrar(A), entrar(B), ['SUPER', 'select id from public.pacientes'])).linhas, [{ id: PAC.B }]);
    assert.equal((await como(entrar(A), ['SUPER', 'select public.suporte_sair()'], ['SUPER', 'select 1 from public.pacientes'])).n, 0);
  });
  test('aba atrasada não grava na empresa errada', async () => {
    const r = await como(entrar(B), ['SUPER', `insert into public.pacientes (clinica_id, nome_completo) values ('${A}', 'x')`]);
    assert.equal(r.codigo, '42501');
  });
  test('grava sem virar usuário da empresa, em todas as tabelas que guardam autor', async () => {
    const casos = [
      `insert into public.pacientes (nome_completo) values ('x') returning criado_por autor`,
      `insert into public.evolucoes (paciente_id, profissional_id) values ('${PAC.A}', '${U.SUPER}') returning profissional_id autor`,
      `insert into public.paciente_arquivos (paciente_id, nome, caminho) values ('${PAC.A}', 'x', 'pacientes/${PAC.A}/prontuario/b.pdf') returning enviado_por autor`,
      `insert into public.paciente_acessos (paciente_id, profissional_id) values ('${PAC.A}', '${U.PROF_A}') returning concedido_por autor`,
      `insert into public.chamados (titulo, descricao) values ('Chamado', 'x') returning aberto_por autor`,
      `insert into public.publicacoes (texto) values ('x') returning autor_id autor`,
      `insert into public.audit_logs (action, entity, user_id) values ('x', 'x', '${U.SUPER}') returning user_id autor`,
    ];
    for (const sql of casos) {
      const r = await como(entrar(A), ['SUPER', sql]);
      assert.deepEqual(r.linhas, [{ autor: null }], r.erro || sql);
    }
    const doDono = await como(['PROF_A', "insert into public.publicacoes (texto) values ('x') returning autor_id"]);
    assert.equal(doDono.linhas[0]?.autor_id, U.PROF_A, 'quem é da empresa continua como autor');
  });
  test('entrada, saída e mudanças ficam na auditoria da empresa, com nome e e-mail', async () => {
    const r = await como(entrar(A), ['SUPER', "insert into public.audit_logs (action, entity) values ('UPDATE', 'Paciente')"],
      ['SUPER', 'select public.suporte_sair()'], ['ADM_A', "select action, user_email from public.audit_logs where user_email = 'super@p.com'"]);
    assert.deepEqual(r.linhas.map((l) => l.action).sort(), ['SUPORTE_ENTRADA', 'SUPORTE_SAIDA', 'UPDATE']);
  });
  test('o acesso termina no prazo, ao ser desativado ou rebaixado', async () => {
    const ver = ['SUPER', 'select 1 from public.pacientes'];
    assert.equal((await como(entrar(A), ver)).n, 1);
    assert.equal((await como(entrar(A), [null, "update public.suporte_acessos set expira_em = now() - interval '1 second'"], ver)).n, 0);
    assert.equal((await como(entrar(A), [null, `update public.users set status = 'inativo' where id = '${U.SUPER}'`], ver)).n, 0);
    assert.equal((await como(entrar(A), [null, `update public.users set role = 'ATENDENTE', role_id = null where id = '${U.SUPER}'`], ver)).n, 0);
  });
  describe('empresa nova: tudo ou nada', () => {
    const NOVO = uuid(90);
    const preparar = (email = 'Adm@C.com', mais = {}) => ['SUPER', `select public.empresa_preparar('${JSON.stringify({ ...DADOS, ...mais })}', 'Admin C', '${email}') id`];
    const cadastrar = (email = 'adm@c.com', pedido = '(select id from public.empresas_pendentes)') => [null, `insert into auth.users values ('${NOVO}', '${email}', now(), jsonb_build_object('empresa_pendente', ${pedido}))`];
    const sobrou = [null, "select (select count(*)::int from public.clinicas where nome = 'Clínica C') empresas, (select count(*)::int from auth.users where email = 'adm@c.com') contas, (select count(*)::int from public.users where email = 'adm@c.com') usuarios"];

    test('a empresa nasce pronta, com o administrador dela', async () => {
      const r = await como(preparar(), cadastrar(), [NOVO, `select (select nome from public.clinicas) nome, public.current_user_is_admin() admin, public.plataforma_admin() plataforma,
        (select count(*)::int from public.roles) perfis, (select must_change_password from public.users) trocar, (select full_name from public.users) usuario`]);
      assert.deepEqual(r.linhas, [{ nome: 'Clínica C', admin: true, plataforma: false, perfis: 7, trocar: true, usuario: 'Admin C' }], r.erro);
      const autor = await como(preparar(), cadastrar(), [null, "select distinct user_email e from public.audit_logs where clinica_id = (select id from public.clinicas where nome = 'Clínica C')"]);
      assert.deepEqual(autor.linhas, [{ e: 'super@p.com' }]);
      assert.equal((await como(preparar(), cadastrar(), [null, "select nullif(current_setting('request.jwt.claim.sub', true), '') s"])).linhas[0].s, null);
    });
    test('só preparar não cria nada', async () => {
      assert.deepEqual((await como(preparar(), sobrou)).linhas, [{ empresas: 0, contas: 0, usuarios: 0 }]);
      assert.equal((await como(preparar(), preparar(), [null, 'select 1 from public.empresas_pendentes'])).n, 1);
    });
    test('recusa antes de criar: e-mail com conta, CNPJ repetido, dados incompletos', async () => {
      assert.match((await como(preparar('PROF@a.com'))).erro, /já tem conta/);
      assert.match((await como(salvar(A), preparar())).erro, /Já existe uma empresa/);
      assert.match((await como(preparar('adm@c.com', { plano: null }))).erro, /Informe o plano/);
      assert.match((await como(preparar(' '))).erro, /Informe o nome/);
    });
    test('falha na hora de criar desfaz também a conta', async () => {
      for (const [passos, erro] of [
        [[cadastrar('outro@c.com')], /inválido/], [[cadastrar('adm@c.com', "'x'")], /inválido/],
        [[[null, "update public.empresas_pendentes set created_at = now() - interval '2 hours'"], cadastrar()], /vencido/],
        [[[null, `update public.users set status = 'inativo' where id = '${U.SUPER}'`], cadastrar()], /Só o Super Admin/],
        [[salvar(A), cadastrar()], /Já existe uma empresa/],
      ]) {
        // A conta é o comando que falha: o savepoint mostra o que sobraria no banco.
        await db.exec('begin');
        try {
          for (const [quem, sql] of [preparar(), ...passos]) {
            await db.exec(`reset role; set local app.uid = '${quem ? U[quem] : ''}'; ${quem ? 'set local role authenticated;' : ''} savepoint s`);
            if (sql.startsWith('insert into auth')) await assert.rejects(db.query(sql), erro);
            else await db.query(sql);
            if (sql.startsWith('insert into auth')) await db.exec('rollback to s');
          }
          const [r] = await linhas(sobrou[1]);
          assert.deepEqual([r.contas, r.usuarios], [0, 0]);
          assert.equal((await linhas('select 1 from public.clinicas')).length, 3);
        } finally {
          await db.exec('rollback');
        }
      }
    });
    test('empresa sem administrador não se cria', async () => {
      assert.match((await como(['SUPER', `select public.empresa_salvar(null, '${JSON.stringify(DADOS)}')`])).erro, /junto com o administrador/);
    });
    test('só o Super Admin prepara; ninguém lê nem grava os pedidos', async () => {
      for (const quem of ['ADM_A', 'FUNC']) assert.equal((await como([quem, preparar()[1]])).codigo, '42501', quem);
      for (const quem of ['ADM_A', 'SUPER', '']) {
        assert.equal((await como([quem, 'select * from public.empresas_pendentes'])).codigo, '42501');
        assert.equal((await como([quem, `select public.empresa_concluir('x', '${NOVO}', 'x')`])).codigo, '42501');
        assert.equal((await como([quem, "select public.criar_empresa_completa('{}')"])).codigo, '42501');
      }
    });
  });
  describe('arquivar, excluir e alterar', () => {
    const NOVO = uuid(91);
    const criar = [['SUPER', `select public.empresa_preparar('${JSON.stringify(DADOS)}', 'Admin C', 'adm@c.com')`],
      [null, `insert into auth.users select '${NOVO}', 'adm@c.com', now(), jsonb_build_object('empresa_pendente', id) from public.empresas_pendentes`]];
    const C = "(select id from public.listar_clinicas() where nome = 'Clínica C')";
    const excluir = (c = C, nome = 'Clínica C', motivo = 'Teste') => ['SUPER', `select public.empresa_excluir(${c}, '${nome}', '${motivo}')`];
    const noDono = (sql) => [null, sql.replace('$C', "(select id from public.clinicas where nome = 'Clínica C')")];

    test('arquivar bloqueia, guarda tudo e sai dos valores em aberto; restaurar devolve', async () => {
      const mudar = (s) => ['SUPER', `select public.clinica_situacao('${B}', '${s}', 'Saiu')`];
      const ver = ['ADM_B', 'select 1 from public.pacientes'];
      assert.equal((await como(mudar('arquivada'), ver)).n, 0);
      assert.equal((await como(mudar('arquivada'), mudar('ativa'), ver)).n, 1);
      assert.equal((await como(mudar('arquivada'), ['ADM_B', "select public.contexto_da_sessao() ->> 'bloqueio' b"])).linhas[0].b, 'suspensa');
      assert.deepEqual((await como(mudar('arquivada'), mudar('ativa'), [null, `select tipo from public.assinatura_eventos where clinica_id = '${B}' order by 1`])).linhas.map((l) => l.tipo), ['arquivamento', 'restauracao']);
      const divida = [null, `insert into public.assinatura_cobrancas (clinica_id, vencimento, valor) values ('${B}', public.hoje() - 5, 70)`];
      const painel = ['SUPER', "select jsonb_array_length(public.assinaturas_painel() -> 'atrasadas') n"];
      assert.equal((await como(divida, painel)).linhas[0].n, 1);
      assert.equal((await como(divida, mudar('arquivada'), painel)).linhas[0].n, 0);
    });
    test('exclui empresa sem uso, com os logins, e registra na Administradora', async () => {
      const r = await como(...criar, noDono('insert into public.profissionais (clinica_id, full_name) values ($C, \'x\')'), excluir(),
        [null, `select (select count(*)::int from public.clinicas) empresas, (select count(*)::int from auth.users where id = '${NOVO}') logins,
          (select row_to_json(l) from (select clinica_id, user_email, details, before ->> 'logins' logins from public.audit_logs where action = 'EMPRESA_EXCLUIDA') l) registro`]);
      assert.deepEqual(r.linhas, [{ empresas: 3, logins: 0, registro: { clinica_id: P, user_email: 'super@p.com', details: 'Excluiu a empresa Clínica C. Motivo: Teste', logins: 'adm@c.com' } }], r.erro);
      assert.equal((await como(...criar, excluir(), ...criar, [null, "select 1 from public.users where email = 'adm@c.com'"])).n, 1, 'CNPJ e e-mail ficam livres');
    });
    test('não exclui empresa usada, a Administradora, nem sem confirmação', async () => {
      assert.match((await como(excluir(`'${B}'`, 'Clínica B'))).erro, /já foi usada \(evolucoes, pacientes\).*Arquivar/);
      assert.match((await como(...criar, noDono("update public.assinatura_cobrancas set pago_em = public.hoje() where clinica_id = $C"), excluir())).erro, /pagamentos da assinatura/);
      assert.match((await como(excluir(`'${P}'`, 'Plataforma'))).erro, /não encontrada/);
      assert.match((await como(...criar, excluir(C, 'Clinica'))).erro, /nome digitado/);
      assert.match((await como(...criar, excluir(C, 'Clínica C', ' '))).erro, /motivo/);
      for (const quem of ['ADM_A', 'ADM_B', 'FUNC']) assert.equal((await como([quem, excluir(`'${B}'`, 'Clínica B')[1]])).codigo, '42501', quem);
    });
    test('altera dados cadastrais sem motivo, só os enviados, com auditoria', async () => {
      const mudar = (mais) => ['SUPER', `select public.empresa_salvar(${C}, '${JSON.stringify({ ...DADOS, motivo: null, ...mais })}')`];
      const r = await como(...criar, mudar({ telefone: '11 9', cidade: 'Santos', status: 'suspensa' }), mudar({ cidade: '' }),
        noDono("select telefone, cidade, status, (select count(*)::int from public.audit_logs a where a.clinica_id = c.id and details like 'Dados cadastrais%') registros from public.clinicas c where id = $C"));
      assert.deepEqual(r.linhas, [{ telefone: '11 9', cidade: null, status: 'ativa', registros: 2 }], r.erro);
      assert.match((await como(...criar, mudar({ telefone: '1', plano: 'Outro' }))).erro, /motivo/);
    });
  });
  test('suspende e reativa; atende empresa suspensa; a Administradora não se suspende', async () => {
    const mudar = (c, s) => ['SUPER', `select public.clinica_situacao('${c}', '${s}', 'Motivo')`];
    const ver = ['ADM_B', 'select 1 from public.pacientes'];
    assert.equal((await como(mudar(B, 'suspensa'), ver)).n, 0);
    assert.equal((await como(mudar(B, 'suspensa'), entrar(B), ['SUPER', 'select 1 from public.pacientes'])).n, 1);
    assert.equal((await como(mudar(B, 'suspensa'), mudar(B, 'ativa'), ver)).n, 1);
    assert.ok((await como(mudar(P, 'suspensa'))).erro);
    assert.ok((await como([null, "update public.clinicas set status = 'suspensa' where administradora"])).erro);
  });
});

test('ninguém além do Super Admin usa a plataforma', async () => {
  for (const quem of ['ADM_A', 'PROF_A', 'FUNC']) {
    for (const f of ['listar_clinicas()', 'assinaturas_painel()', `suporte_entrar('${B}')`, `clinica_situacao('${B}', 'suspensa', 'x')`, `assinatura_renovar('${B}', '2030-01-01', 1, 'x')`, `assinatura_cancelar('${B}', 'x')`, `assinatura_detalhe('${B}')`, `cobranca_registrar('${B}', 'pagar', '{}')`, `empresa_salvar(null, '${JSON.stringify(DADOS)}')`, `empresa_salvar('${A}', '${JSON.stringify(DADOS)}')`]) {
      assert.equal((await como([quem, `select * from public.${f}`])).codigo, '42501', `${quem}: ${f}`);
    }
    for (const sql of [`insert into public.suporte_acessos values ('${U[quem]}', '${B}', now() + interval '1 day')`,
      "select public.criar_administradora('x', 'adm@b.com')", 'select * from public.suporte_acessos', "update public.clinicas set administradora = true"]) {
      const r = await como([quem, sql], [quem, 'select public.plataforma_admin() p']);
      assert.ok(r.erro || r.linhas[0].p === false, `${quem}: ${sql}`);
    }
    // Mesmo com um registro de suporte forjado no banco, quem não é Super Admin continua na própria empresa.
    const r = await como([null, `insert into public.suporte_acessos values ('${U[quem]}', '${B}', now() + interval '1 day')`], [quem, `select 1 from public.pacientes where clinica_id = '${B}'`]);
    assert.equal(r.n, 0, quem);
  }
  assert.equal((await como(salvar(null, {}, ''))).codigo, '42501');
  // Funcionário com gestão de usuários não se promove nem promove outro.
  for (const alvo of [U.FUNC, U.SUPER]) assert.ok((await como(['FUNC', `update public.users set role = 'SUPER_ADMIN', role_id = null where id = '${alvo}'`])).erro);
  assert.ok((await como(['FUNC', `update public.roles set permissions = '["*"]' where code = 'ATENDENTE'`])).erro);
  // Nem dentro do suporte alguém leva a própria conta ou a de outro para a Administradora.
  assert.ok((await como(entrar(A), ['SUPER', `update public.users set clinica_id = '${P}' where id = '${U.PROF_A}'`])).erro);
  assert.ok((await como(['ADM_A', `update public.users set clinica_id = '${P}' where id = '${U.PROF_A}'`])).erro);
});

test('administrador de cada empresa cria usuário, perfil, profissional e edita os dados dela', async () => {
  const novo = uuid(91);
  const r = await como(['ADM_B', "insert into public.roles (code, name, permissions) values ('ESTAGIO', 'Estágio', '[\"agenda.view\"]')"],
    ['ADM_B', "insert into public.profissionais (full_name) values ('Bia')"],
    ['ADM_B', "insert into public.convites (email) values ('estagio@b.com')"],
    [null, `insert into auth.users values ('${novo}', 'estagio@b.com', now(), '{}')`],
    ['ADM_B', `update public.users set role = 'ESTAGIO', role_id = (select id from public.roles where code = 'ESTAGIO') where id = '${novo}'`],
    ['ADM_B', "update public.clinicas set telefone = '1'"],
    [novo, "select public.current_user_has_permission('agenda.view') agenda, public.current_user_is_admin() admin, (select telefone from public.clinicas) tel"]);
  assert.deepEqual(r.linhas, [{ agenda: true, admin: false, tel: '1' }], r.erro);
});

describe('usuários', () => {
  const nova = (id) => `select public.preparar_nova_senha('${id}')`;
  test('o Super Admin bloqueia, rebaixa e redefine a senha até do administrador da empresa', async () => {
    const bloqueia = `update public.users set status = 'inativo' where id = '${U.ADM_A}'`;
    assert.equal((await como(entrar(A), ['SUPER', bloqueia], ['ADM_A', 'select 1 from public.pacientes'])).n, 0);
    assert.deepEqual((await como(entrar(A), ['SUPER', bloqueia], ['ADM_A', "select public.contexto_da_sessao() ->> 'bloqueio' b"])).linhas, [{ b: 'usuario' }]);
    assert.equal((await como(entrar(A), ['SUPER', bloqueia], ['SUPER', bloqueia.replace('inativo', 'ativo')], ['ADM_A', 'select 1 from public.pacientes'])).n, 1);
    assert.equal((await como(entrar(A), ['SUPER', `update public.users set role = 'PROFISSIONAL', role_id = null where id = '${U.ADM_A}'`], ['ADM_A', 'select public.current_user_is_admin() a'])).linhas[0].a, false);
    const r = await como(entrar(A), ['SUPER', nova(U.ADM_A)], ['ADM_A', "select must_change_password m, (select user_email from public.audit_logs where action = 'USER_PASSWORD_RESET') quem from public.users where id = auth.uid()"]);
    assert.deepEqual(r.linhas, [{ m: true, quem: 'super@p.com' }], r.erro);
  });
  test('redefinir senha: só na própria empresa, nunca a de quem pode mais, nem a própria', async () => {
    assert.equal((await como(['ADM_A', nova(U.PROF_A)])).erro, undefined);
    const gestor = [null, `update public.roles set permissions = permissions || '["security.users.manage"]' where clinica_id = '${A}' and code = 'PROFISSIONAL'`];
    for (const [quem, alvo, ...antes] of [['ADM_A', U.ADM_B], ['ADM_A', U.SUPER], ['ADM_A', U.ADM_A], ['PROF_A', U.ADM_A], ['PROF_A', U.ADM_A, gestor], ['FUNC', U.SUPER], ['SUPER', U.ADM_A], ['SUPER', U.ADM_B, entrar(A)]]) {
      assert.equal((await como(...antes, [quem, nova(alvo)])).codigo, '42501', `${quem} -> ${alvo}`);
    }
    assert.equal((await como(['', nova(U.ADM_A)])).codigo, '42501');
  });
});

describe('assinatura e identificação fiscal', () => {
  const ver = "select plano, fim::text fim from public.assinaturas";
  test('só o Super Admin altera razão social e CNPJ; o administrador muda o resto', async () => {
    for (const c of ['razao_social', 'documento']) {
      for (const v of ["'novo'", 'null']) {
        const r = await como(salvar(A), ['ADM_A', `update public.clinicas set ${c} = ${v}`]);
        assert.match(r.erro || '', /só o CliniCare altera/, `${c} = ${v}`);
      }
    }
    assert.equal((await como(salvar(A), ['ADM_A', "update public.clinicas set nome = 'Outro', telefone = '1', razao_social = razao_social"])).n, 1);
    assert.equal((await como(entrar(A), ['SUPER', "update public.clinicas set razao_social = 'Novo'"])).n, 1);
  });
  test('o administrador vê só a própria assinatura e não a altera; a equipe não vê', async () => {
    assert.deepEqual((await como(salvar(A), ['ADM_A', ver])).linhas, [{ plano: 'Completo', fim: DADOS.fim }]);
    assert.deepEqual((await como(salvar(A), ['ADM_B', ver])).linhas.map((l) => l.plano), ['Base'], 'só a dela');
    assert.equal((await como(salvar(A), ['PROF_A', ver])).n, 0);
    for (const sql of ["update public.assinaturas set fim = '2099-01-01'", 'delete from public.assinaturas']) assert.equal((await como(salvar(A), ['ADM_A', sql])).n, 0, sql);
    assert.ok((await como(['ADM_A', "insert into public.assinaturas (plano, inicio, fim) values ('x', '2026-01-01', '2099-01-01')"])).erro);
  });
  test('vencida bloqueia a equipe toda a partir do dia seguinte; renovar libera sem perder nada', async () => {
    const [{ hoje, ontem }] = await linhas("select public.hoje()::text hoje, (public.hoje() - 1)::text ontem");
    const ate = (fim) => salvar(A, { inicio: '2020-01-01', fim });
    const pacientes = 'select id from public.pacientes';
    assert.equal((await como(ate(hoje), ['ADM_A', pacientes])).n, 1, 'último dia ainda vale');
    for (const t of tabelas.filter((x) => x !== 'users')) assert.equal((await como(ate(ontem), ['ADM_A', `select 1 from public.${t}`])).n, 0, t);
    for (const quem of ['ADM_A', 'PROF_A']) {
      assert.deepEqual((await como(ate(ontem), [quem, 'select public.current_user_permissions() p'])).linhas, [{ p: [] }], quem);
      assert.equal((await como(ate(ontem), [quem, 'select 1 from storage.objects'])).n, 0, quem);
    }
    assert.ok((await como(ate(ontem), ['ADM_A', "insert into public.pacientes (nome_completo) values ('x')"])).erro);
    assert.equal((await como(ate(ontem), ['ADM_B', pacientes])).n, 1, 'as outras empresas seguem');
    assert.equal((await como(ate(ontem), entrar(A), ['SUPER', pacientes])).n, 1, 'o suporte entra');
    assert.deepEqual((await como(ate(ontem), ate(hoje), ['ADM_A', pacientes])).linhas, [{ id: PAC.A }]);
    assert.equal((await como(ate(hoje), ate('2030-01-01'), ['ADM_A', ver])).n, 1, 'renovar não cria outra');
  });
  test('quem está bloqueado sabe o motivo; o paciente, só que está indisponível', async () => {
    const motivo = async (quem, ...antes) => (await como(...antes, [quem, "select public.contexto_da_sessao() ->> 'bloqueio' b"])).linhas[0].b;
    const venceu = salvar(A, { inicio: '2020-01-01', fim: '2020-02-01' });
    assert.equal(await motivo('ADM_A'), null);
    assert.equal(await motivo('PROF_A', venceu), 'vencida');
    assert.equal(await motivo('PROF_A', venceu, [null, `update public.users set role = 'PACIENTE' where id = '${U.PROF_A}'`]), 'indisponivel');
    assert.equal(await motivo('ADM_A', ['SUPER', `select public.clinica_situacao('${A}', 'suspensa', 'x')`]), 'suspensa');
    assert.equal(await motivo('SUPER', venceu, entrar(A)), null);
  });
  test('recusa CNPJ repetido, período invertido e cadastro incompleto', async () => {
    assert.match((await como(salvar(A), salvar(null, { documento: '11222333000181' }))).erro, /Já existe uma empresa/);
    assert.match((await como(salvar(A, { documento: '12.ABC.345/01DE-35' }), salvar(null, { documento: '12abc34501de35' }))).erro, /Já existe uma empresa/);
    assert.equal((await como(salvar(A, { documento: '12.ABC.345/01DE-35' }), salvar(null, { documento: '12.ABD.345/01DE-35' }))).erro, undefined);
    for (const mais of [{ fim: '2025-01-01' }, { razao_social: ' ' }, { documento: null }, { plano: null }, { fim: null }, { nome: '' }]) assert.ok((await como(salvar(null, mais))).erro, JSON.stringify(mais));
    assert.ok((await como(salvar(P))).erro, 'a Administradora não é cliente');
  });
});

test('contexto da sessão', async () => {
  const c = async (...p) => (await como(...p, [p.at(-1)?.[0] || 'ADM_A', 'select public.contexto_da_sessao() c'])).linhas[0].c;
  assert.deepEqual([await c()].map(({ id, plataforma, suporte }) => [id, plataforma, suporte]), [[A, false, false]]);
  const s = await c(entrar(B));
  assert.deepEqual([s.id, s.nome, s.plataforma, s.suporte, Boolean(s.expira_em)], [B, 'Clínica B', true, true, true]);
});

test('com a Administradora e uma só cliente, cadastro novo e arquivo antigo continuam na cliente', async () => {
  const [{ id }] = await linhas(`select public.clinica_atual() id`);
  assert.equal(id, null, 'com duas clientes, não adivinha');
  await db.exec('begin');
  try {
    await db.exec(`update public.clinicas set administradora = false; update public.clinicas set administradora = true where id = '${P}'; delete from public.evolucoes where clinica_id = '${B}'; delete from public.pacientes where clinica_id = '${B}'; delete from public.users where clinica_id = '${B}'`);
    for (const t of [...tabelas.filter((x) => !['users', 'especialidades', 'tipos_modelo'].includes(x)), 'especialidades', 'tipos_modelo']) await db.exec(`savepoint s; delete from public.${t} where clinica_id = '${B}'`);
    await db.exec(`delete from public.clinicas where id = '${B}'; insert into storage.objects (bucket_id, name) values ('uploads', 'orfa.png')`);
    assert.equal((await linhas('select public.clinica_atual() id'))[0].id, A);
    for (const [quem, n] of [['ADM_A', 1], ['SUPER', 0]]) {
      await db.exec(`set local app.uid = '${U[quem]}'; set local role authenticated`);
      assert.equal((await linhas("select 1 from storage.objects where name = 'orfa.png'")).length, n, quem);
      await db.exec('reset role');
    }
  } finally { await db.exec('rollback'); }
});

test('schema reexecutado preserva a Administradora', async () => {
  await db.exec(SCHEMA);
  assert.deepEqual(await linhas('select id from public.clinicas where administradora'), [{ id: P }]);
});

describe('governança da assinatura', () => {
  let D;
  before(async () => { [D] = await linhas("select public.hoje()::text hoje, (public.hoje() - 1)::text ontem, (public.hoje() + interval '3 months' - interval '1 day')::date::text em3, (public.hoje() + interval '6 months' - interval '1 day')::date::text em6"); });
  const nenhuma = [null, 'delete from public.assinaturas'];
  const mensal = (mais = {}) => salvar(A, { ciclo: 'mensal', valor: 100, inicio: D.hoje, fim: D.em3, ...mais });
  const cobr = "select vencimento::text v, valor::float, pago_em::text p, isenta from public.assinatura_cobrancas order by vencimento";
  const unica = (acao, dados) => ['SUPER', `select public.cobranca_registrar((select (c ->> 'id')::uuid from jsonb_array_elements(public.assinatura_detalhe('${A}') -> 'cobrancas') c order by c ->> 'vencimento' limit 1), '${acao}', '${JSON.stringify(dados)}')`];
  const eventos = () => ['SUPER', `select e ->> 'tipo' t, e ->> 'motivo' m, e ->> 'autor_email' a, e -> 'antes' ->> 'fim' de, e -> 'depois' ->> 'fim' para from jsonb_array_elements(public.assinatura_detalhe('${A}') -> 'eventos') e`];

  test('gera uma cobrança por ciclo; a empresa vê as suas e não altera', async () => {
    const r = await como(mensal(), ['ADM_A', cobr]);
    assert.deepEqual([r.n, r.linhas[0]], [3, { v: D.hoje, valor: 100, p: null, isenta: false }]);
    assert.equal((await como(salvar(A, { ciclo: 'anual', inicio: D.hoje, fim: D.em6 }), ['ADM_A', cobr])).n, 1);
    assert.equal((await como(mensal({ valor: null }), ['ADM_A', cobr])).n, 0);
    for (const quem of ['ADM_B', 'PROF_A']) assert.equal((await como(mensal(), [quem, cobr])).n, 0, quem);
    for (const sql of ['update public.assinatura_cobrancas set pago_em = current_date', 'delete from public.assinatura_cobrancas']) assert.equal((await como(mensal(), ['ADM_A', sql])).n, 0);
  });
  test('contrato antigo não gera cobranças do passado, só a do ciclo atual', async () => {
    const r = await como(salvar(A, { ciclo: 'mensal', inicio: '2020-01-01', fim: D.em3 }), ['ADM_A', `${cobr.replace('order by', 'where vencimento <= public.hoje() order by')}`]);
    assert.equal(r.n, 1, r.erro);
  });
  test('renovar estende, muda o valor só das próximas e mantém o que foi pago', async () => {
    const renova = ['SUPER', `select public.assinatura_renovar('${A}', '${D.em6}', 150, null)`];
    const r = await como(mensal(), unica('pagar', { pago_em: D.hoje, forma: 'Pix' }), renova, ['ADM_A', cobr]);
    assert.deepEqual([r.n, r.linhas.map((l) => l.valor), r.linhas[0].p], [6, [100, 150, 150, 150, 150, 150], D.hoje], r.erro);
    for (const fim of [D.em3, D.ontem, '2207-01-01']) assert.ok((await como(mensal(), ['SUPER', `select public.assinatura_renovar('${A}', '${fim}', 1, null)`])).erro, fim);
    assert.equal((await como(nenhuma, ['SUPER', `select public.assinatura_renovar('${A}', '${D.em6}', 1, null)`])).erro, 'Cadastre a assinatura antes de renovar.');
  });
  test('renovar vencida libera e cobra o ciclo atual', async () => {
    const r = await como(salvar(A, { ciclo: 'mensal', inicio: '2020-01-01', fim: D.ontem }), ['SUPER', `select public.assinatura_renovar('${A}', '${D.em3}', 100, null)`],
      ['ADM_A', 'select (select count(*)::int from public.pacientes) p, (select count(*)::int from public.assinatura_cobrancas where vencimento <= public.hoje()) c']);
    assert.deepEqual(r.linhas, [{ p: 1, c: 1 }], r.erro);
  });
  test('mudança exige motivo e fica no histórico com autor, antes e depois; salvar sem mudar não registra', async () => {
    assert.equal((await como(mensal(), mensal({ valor: 200, motivo: ' ' }))).erro, 'Informe o motivo.');
    const r = await como(nenhuma, mensal({ motivo: null }), mensal({ motivo: null }), mensal({ fim: D.em6, motivo: 'Promoção' }), eventos());
    assert.deepEqual(r.linhas.map((l) => l.t).sort(), ['alteracao', 'contratacao'], r.erro);
    assert.deepEqual(r.linhas.find((l) => l.t === 'alteracao'), { t: 'alteracao', m: 'Promoção', a: 'super@p.com', de: D.em3, para: D.em6 });
    // O motivo é interno: a empresa não lê o histórico, nem o Super Admin o altera.
    assert.equal((await como(mensal(), ['ADM_A', 'select 1 from public.assinatura_eventos'])).n, 0);
    for (const sql of ["update public.assinatura_eventos set motivo = 'x'", 'delete from public.assinatura_eventos']) assert.equal((await como(mensal(), entrar(A), ['SUPER', sql])).n, 0, sql);
    assert.ok((await como(['SUPER', `select public.clinica_situacao('${A}', 'suspensa', '')`])).erro);
  });
  test('cobrança: pagar, desfazer e isentar; sem data futura nem baixa dupla', async () => {
    const pagar = unica('pagar', { pago_em: D.hoje });
    assert.equal((await como(mensal(), pagar, pagar)).erro, 'Esta cobrança já mudou. Atualize a página.');
    assert.ok((await como(mensal(), unica('pagar', { pago_em: D.em3 }))).erro);
    assert.ok((await como(mensal(), pagar, unica('reabrir', {}))).erro, 'desfazer exige motivo');
    assert.equal((await como(mensal(), pagar, unica('reabrir', { motivo: 'Engano' }), ['ADM_A', cobr])).linhas[0].p, null);
    assert.equal((await como(mensal(), unica('isentar', { motivo: 'Cortesia' }), ['ADM_A', cobr])).linhas[0].isenta, true);
  });
  test('a lista mostra atraso e recebido; atraso não bloqueia', async () => {
    const atrasada = [null, `insert into public.assinatura_cobrancas (clinica_id, vencimento, valor) values ('${A}', public.hoje() - 5, 70)`];
    const r = await como(mensal(), atrasada, ['SUPER', `select em_atraso::float a, recebido_no_mes::float r from public.listar_clinicas() where id = '${A}'`]);
    assert.deepEqual(r.linhas, [{ a: 70, r: 0 }], r.erro);
    assert.equal((await como(mensal(), atrasada, ['ADM_A', 'select 1 from public.pacientes'])).n, 1);
  });
  test('painel soma todas as empresas', async () => {
    const r = await como(nenhuma, mensal(), salvar(B, { documento: '11.444.777/0001-61', ciclo: 'mensal', valor: 50, inicio: D.hoje, fim: D.em3 }), unica('pagar', { pago_em: D.hoje }),
      [null, `insert into public.assinatura_cobrancas (clinica_id, vencimento, valor) values ('${B}', public.hoje() - 200, 70)`], ['SUPER', 'select public.assinaturas_painel() p']);
    const { p } = r.linhas[0];
    assert.equal(p.meses.length, 12);
    assert.deepEqual([p.meses[5].previsto, p.meses[5].recebido, p.meses[6].previsto], [150, 100, 150]);
    assert.deepEqual(p.atrasadas.map((a) => [a.empresa, a.valor]), [['Clínica C', 70]]);
    assert.deepEqual(p.eventos.map((e) => e.tipo).sort(), ['cobranca_pagar', 'contratacao', 'contratacao']);
  });
  test('cancelar mantém o acesso até o fim; renovar desfaz', async () => {
    const cancela = ['SUPER', `select public.assinatura_cancelar('${A}', 'Fechou')`];
    const ver = ['ADM_A', 'select cancelada_em::text c, (select count(*)::int from public.pacientes) p from public.assinaturas'];
    assert.deepEqual((await como(mensal(), cancela, ver)).linhas, [{ c: D.hoje, p: 1 }]);
    assert.deepEqual((await como(mensal(), cancela, ['SUPER', `select public.assinatura_renovar('${A}', '${D.em6}', 1, null)`], ver)).linhas, [{ c: null, p: 1 }]);
  });
  test('limite de usuários barra convite, desbloqueio e promoção; paciente não conta', async () => {
    const convite = (perfil) => ['ADM_A', `insert into public.convites (email, perfil) values ('n@a.com', '${perfil}')`];
    assert.match((await como(mensal({ limite_usuarios: 2 }), convite('PROFISSIONAL'))).erro, /permite 2 usuários/);
    assert.equal((await como(mensal({ limite_usuarios: 2 }), convite('PACIENTE'))).n, 1);
    assert.equal((await como(mensal({ limite_usuarios: 3 }), convite('PROFISSIONAL'))).n, 1);
    assert.equal((await como(mensal(), convite('PROFISSIONAL'))).n, 1);
    const status = (s) => ['ADM_A', `update public.users set status = '${s}' where id = '${U.PROF_A}'`];
    assert.match((await como(mensal({ limite_usuarios: 1 }), status('inativo'), status('ativo'))).erro, /permite 1/);
    assert.equal((await como(mensal({ limite_usuarios: 1 }), ['ADM_A', `update public.users set especialidade = 'x' where id = '${U.PROF_A}'`])).n, 1, 'quem já estava continua editável');
    const papel = (p) => ['ADM_A', `update public.users set role = '${p}', role_id = null where id = '${U.PROF_A}'`];
    assert.match((await como(mensal({ limite_usuarios: 1 }), papel('PACIENTE'), papel('SECRETARIA'))).erro, /permite 1/);
  });
});
