/** Módulos corporativos no banco: colunas dos formulários, regras e acesso por perfil. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco } from '../apoio/banco.mjs';
import { CAMPOS } from '../../src/lib/modulos/campos.js';
import { calcularPrioridade } from '../../src/lib/modulos/chamados.js';
import { PERFIS_PADRAO } from '../../src/lib/rbac/default-roles.js';
import { prepararModulos } from '../../src/api/localModulos.js';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADMIN: uuid(1), DIRETORIA: uuid(2), PROFISSIONAL: uuid(3), SECRETARIA: uuid(4), FINANCEIRO: uuid(5), PACIENTE: uuid(6), COLEGA: uuid(7) };
const EMP = uuid(50); const BANCO = uuid(51); const PAGAR = uuid(52); const RECEBER = uuid(53); const CH = uuid(54); const POST = uuid(55); const INTEG = uuid(56);
let db; let plano;

/** Passos [usuário, sql] em uma transação sempre desfeita; devolve o resultado do último. */
async function passos(...lista) {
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
const pode = (r) => assert.ok(!r.erro && r.n > 0, r.erro || '0 linhas');
const barra = (r) => { if (r.erro) assert.equal(r.codigo, '42501', r.erro); assert.equal(r.n, 0); };
const recusa = (r, texto) => assert.match(r.erro || 'sem erro', texto);

before(async () => {
  db = await criarBanco();
  for (const [nome, id] of Object.entries(U)) {
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [id, `${nome}@t.com`, {}]);
    await db.query('update public.users set role = $2, full_name = $3 where id = $1', [id, { ADMIN: 'SUPER_ADMIN', COLEGA: 'PROFISSIONAL' }[nome] || nome, nome]);
  }
  plano = (await db.query("select id from public.plano_contas where codigo = '5.02'")).rows[0].id;
  await db.exec(`
    insert into public.empresas (id, nome) values ('${EMP}', 'Forn');
    insert into public.empresa_contas (empresa_id, banco) values ('${EMP}', 'B');
    insert into public.contas_bancarias (id, nome) values ('${BANCO}', 'Principal');
    insert into public.titulos (id, lado, descricao, plano_conta_id, valor, vencimento, empresa_id) values
      ('${PAGAR}', 'PAGAR', 'Aluguel', '${plano}', 100, '2026-01-10', '${EMP}'), ('${RECEBER}', 'RECEBER', 'Convênio', '${plano}', 100, '2026-01-10', null);
    insert into public.integracoes (id, nome) values ('${INTEG}', 'API');
    insert into public.google_conexoes values ('${U.SECRETARIA}', 'x', 'y');
    set app.uid = '${U.SECRETARIA}';
    insert into public.chamados (id, titulo, descricao, impacto, urgencia, status) values ('${CH}', 'Sem acesso', 'x', 'alto', 'alta', 'resolvido');
    insert into public.publicacoes (id, texto) values ('${POST}', 'Oi');
    set app.uid = '';`);
});
after(() => db?.close());

test('todo campo de formulário tem coluna e os cadastros iniciais batem com o modo local', async () => {
  const { rows } = await db.query("select table_name t, column_name c from information_schema.columns where table_schema = 'public'");
  const colunas = new Set(rows.map((r) => `${r.t}.${r.c}`));
  const faltam = Object.entries(CAMPOS).flatMap(([t, cs]) => cs.map((c) => `${t}.${c.nome}`)).filter((c) => !colunas.has(c));
  assert.deepEqual(faltam, []);
  const local = prepararModulos({});
  const sql = async (t, c) => (await db.query(`select ${c} from public.${t} order by codigo`)).rows;
  assert.deepEqual(await sql('plano_contas', 'codigo, nome, classe'), local.plano_contas.map(({ codigo, nome, classe }) => ({ codigo, nome, classe })));
  assert.deepEqual(await sql('centros_custo', 'codigo, nome'), local.centros_custo.map(({ codigo, nome }) => ({ codigo, nome })));
});
test('perfis padrão do banco são os mesmos do app', async () => {
  const { rows } = await db.query('select code, permissions from public.roles where is_system');
  const ordenar = (l) => Object.fromEntries(l.map((r) => [r.code, [...r.permissions].sort()]));
  const doBanco = ordenar(rows);
  const doApp = ordenar(PERFIS_PADRAO);
  // SUPER_ADMIN é "*" no banco e a lista completa no app.
  for (const code of Object.keys(doBanco).filter((c) => c !== 'SUPER_ADMIN')) assert.deepEqual(doBanco[code], doApp[code], code);
});

const LEITURA = {
  empresas: 'ADMIN DIRETORIA SECRETARIA FINANCEIRO', empresa_contas: 'ADMIN FINANCEIRO', integracoes: 'ADMIN',
  titulos: 'ADMIN DIRETORIA FINANCEIRO', contas_bancarias: 'ADMIN DIRETORIA FINANCEIRO',
  chamados: 'ADMIN SECRETARIA', publicacoes: 'ADMIN DIRETORIA PROFISSIONAL SECRETARIA FINANCEIRO COLEGA', google_conexoes: '',
};
describe('leitura por perfil', () => {
  for (const [tabela, quem] of Object.entries(LEITURA)) {
    test(tabela, async () => {
      for (const p of Object.keys(U)) {
        const r = await passos([p, `select * from public.${tabela}`]);
        assert.equal(r.n > 0, quem.split(' ').includes(p), `${p}: ${r.erro || r.n}`);
      }
    });
  }
});

const aprovar = `update public.titulos set aprovado = true where id = '${PAGAR}'`;
const baixa = (id, valor, desconto = 0) => `insert into public.titulo_baixas (titulo_id, conta_bancaria_id, valor, desconto) values ('${id}', '${BANCO}', ${valor}, ${desconto})`;
describe('títulos', () => {
  test('pagar exige aprovação de quem pode', async () => {
    recusa(await passos(['FINANCEIRO', baixa(PAGAR, 10)]), /precisa ser aprovado/);
    barra(await passos(['FINANCEIRO', aprovar]));
    pode(await passos(['DIRETORIA', aprovar], ['FINANCEIRO', baixa(PAGAR, 90, 10)]));
    pode(await passos(['FINANCEIRO', baixa(RECEBER, 100)]));
    barra(await passos(['SECRETARIA', baixa(RECEBER, 1)]));
  });
  test('baixas não passam do saldo nem são editadas', async () => {
    recusa(await passos(['FINANCEIRO', baixa(RECEBER, 60)], ['FINANCEIRO', baixa(RECEBER, 40.01)]), /passa do saldo/);
    barra(await passos(['FINANCEIRO', baixa(RECEBER, 60)], ['FINANCEIRO', 'update public.titulo_baixas set valor = 1']));
    recusa(await passos(['FINANCEIRO', baixa(RECEBER, 60)], ['FINANCEIRO', `update public.titulos set cancelado = true where id = '${RECEBER}'`]), /Estorne/);
    pode(await passos(['FINANCEIRO', baixa(RECEBER, 60)], ['FINANCEIRO', 'delete from public.titulo_baixas'], ['FINANCEIRO', `delete from public.titulos where id = '${RECEBER}'`]));
  });
  test('mudar o valor derruba a aprovação; quem só aprova não muda o valor', async () => {
    const r = await passos(['DIRETORIA', aprovar], ['FINANCEIRO', `update public.titulos set valor = 900 where id = '${PAGAR}' returning aprovado, aprovado_por_nome`]);
    assert.deepEqual(r.linhas, [{ aprovado: false, aprovado_por_nome: null }], r.erro);
    barra(await passos(['DIRETORIA', `update public.titulos set aprovado = true, valor = 1 where id = '${PAGAR}'`]));
  });
});

const mudar = (campos) => `update public.chamados set ${campos} where id = '${CH}'`;
const ver = `select status, pausa_segundos, nota from public.chamados where id = '${CH}'`;
describe('chamados', () => {
  test('abre com autor e prioridade do banco, igual à tela', async () => {
    const { linhas: [c] } = await passos([null, `select * from public.chamados where id = '${CH}'`]);
    assert.deepEqual([c.aberto_por, c.status, c.prioridade], [U.SECRETARIA, 'aberto', 'critica']);
    for (const i of ['alto', 'medio', 'baixo']) for (const u of ['alta', 'media', 'baixa']) {
      const { linhas } = await passos([null, `select public.prioridade_chamado('${i}', '${u}') p`]);
      assert.equal(linhas[0].p, calcularPrioridade(i, u), `${i} ${u}`);
    }
  });
  test('quem abriu não mexe no atendimento, mas avalia e encerra', async () => {
    barra(await passos(['SECRETARIA', mudar("status = 'resolvido', solucao = 'x'")]));
    barra(await passos(['SECRETARIA', mudar("impacto = 'baixo'")]));
    recusa(await passos(['ADMIN', mudar("status = 'resolvido'")]), /solução/);
    const r = await passos(['ADMIN', mudar("status = 'resolvido', solucao = 'ok'")], ['SECRETARIA', mudar("status = 'encerrado', nota = 5")], ['SECRETARIA', ver]);
    assert.deepEqual([r.linhas[0]?.status, r.linhas[0]?.nota], ['encerrado', 5], r.erro);
  });
  test('responder retoma o atendimento; nota interna fica com a equipe', async () => {
    const comentar = (interno) => `insert into public.chamado_eventos (chamado_id, texto, interno) values ('${CH}', 'oi', ${interno})`;
    const r = await passos(['ADMIN', mudar("status = 'aguardando_solicitante'")], ['SECRETARIA', comentar(false)], ['SECRETARIA', ver]);
    assert.equal(r.linhas[0]?.status, 'em_atendimento', r.erro);
    barra(await passos(['SECRETARIA', comentar(true)]));
    barra(await passos(['PROFISSIONAL', comentar(false)]));
    barra(await passos(['ADMIN', comentar(true)], ['SECRETARIA', 'select 1 from public.chamado_eventos where interno']));
  });
  test('responsável precisa poder atender', async () => {
    barra(await passos(['ADMIN', mudar(`responsavel_id = '${U.COLEGA}'`)]));
    pode(await passos(['ADMIN', mudar(`responsavel_id = '${U.ADMIN}'`)]));
    assert.equal((await passos(['SECRETARIA', 'select * from public.listar_atendentes()'])).n, 0);
  });
});

describe('Clinic Social', () => {
  test('autor vem da sessão e só ele ou a moderação alteram', async () => {
    const r = await passos(['PROFISSIONAL', `insert into public.publicacoes (texto, autor_id) values ('a', '${U.ADMIN}') returning autor_id`]);
    assert.equal(r.linhas[0]?.autor_id, U.PROFISSIONAL, r.erro);
    const editar = `update public.publicacoes set texto = 'b' where id = '${POST}'`;
    pode(await passos(['SECRETARIA', editar]));
    barra(await passos(['COLEGA', editar]));
    barra(await passos(['COLEGA', `delete from public.publicacoes where id = '${POST}'`]));
    pode(await passos(['ADMIN', `update public.publicacoes set fixada = true where id = '${POST}'`]));
    barra(await passos(['SECRETARIA', `update public.publicacoes set fixada = true where id = '${POST}'`]));
  });
  test('uma curtida por pessoa; paciente fica de fora', async () => {
    const curtir = `insert into public.publicacao_curtidas (publicacao_id) values ('${POST}')`;
    pode(await passos(['COLEGA', curtir]));
    assert.equal((await passos(['COLEGA', curtir], ['COLEGA', curtir])).codigo, '23505');
    barra(await passos(['PACIENTE', curtir]));
  });
});
