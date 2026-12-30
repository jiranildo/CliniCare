/** Datas que o banco preenche sozinho seguem o dia da clínica, não o do servidor (UTC). */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco } from '../apoio/banco.mjs';

let db;
before(async () => { db = await criarBanco(); });
after(() => db.close());

const PADROES = [
  ['anamneses', 'created_date'], ['anamneses', 'data_anamnese'], ['contratos', 'created_date'],
  ['contratos_modelo', 'created_date'], ['estoque_itens', 'created_date'], ['evolucoes', 'data_atendimento'],
  ['pacientes', 'created_date'], ['pacotes_servico', 'created_date'], ['users', 'created_date'],
];

describe('hoje()', () => {
  // now() não pode ser simulado: roda o corpo real da função com um instante fixo.
  const em = async (instante) => {
    const { rows } = await db.query("select prosrc from pg_proc where oid = 'public.hoje()'::regprocedure");
    assert.ok(rows[0].prosrc.includes('now()'));
    const corpo = rows[0].prosrc.replace('now()', `timestamptz '${instante}'`).replace(';', '');
    return (await db.query(`select (${corpo})::text as dia`)).rows[0].dia;
  };
  for (const [instante, dia] of [
    ['2026-12-31T00:30:00Z', '2026-12-30'], // 21h30 em Brasília
    ['2026-12-31T02:59:00Z', '2026-12-30'],
    ['2026-12-31T03:00:00Z', '2026-12-31'],
    ['2026-12-31T15:00:00Z', '2026-12-31'],
  ]) {
    test(`${instante} é ${dia}`, async () => assert.equal(await em(instante), dia));
  }

  test('não depende do fuso da sessão', async () => {
    const dias = [];
    for (const fuso of ['UTC', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      await db.exec(`set timezone = '${fuso}'`);
      dias.push((await db.query('select public.hoje()::text as dia')).rows[0].dia);
    }
    await db.exec('reset timezone');
    const esperado = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    assert.deepEqual(dias, [esperado, esperado, esperado]);
  });
});

test('toda data automática do banco usa hoje()', async () => {
  const { rows } = await db.query(`
    select table_name, column_name, column_default from information_schema.columns
    where table_schema = 'public' and data_type = 'date' and column_default is not null
    order by table_name, column_name`);
  const achadas = new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
  for (const [tabela, coluna] of PADROES) assert.ok(achadas.has(`${tabela}.${coluna}`), `${tabela}.${coluna}`);
  for (const r of rows) assert.match(r.column_default, /^(public\.)?hoje\(\)$/, `${r.table_name}.${r.column_name}`);
});

test('usuário comum grava sem informar a data', async () => {
  const id = '00000000-0000-4000-8000-0000000000aa';
  await db.exec(`
    insert into auth.users values ('${id}', 's@t.com', now(), '{}');
    update public.users set role = 'SECRETARIA' where id = '${id}';
    begin; set local app.uid = '${id}'; set local role authenticated;`);
  try {
    const { rows } = await db.query(
      "insert into public.pacientes (nome_completo) values ('Novo') returning created_date = public.hoje() as ok");
    assert.deepEqual(rows, [{ ok: true }]);
  } finally {
    await db.exec('rollback');
  }
});
