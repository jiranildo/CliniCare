/** Atualização de um banco antigo e aberto: completa a estrutura, preserva os dados e fecha o acesso. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { criarBanco, SCHEMA } from '../apoio/banco.mjs';

const ANTIGO = readFileSync(new URL('../apoio/banco-antigo.sql', import.meta.url), 'utf8');

test('banco antigo é atualizado e deixa de ser público', { skip: Boolean(process.env.RLS_SCHEMA) }, async () => {
  const db = await criarBanco(ANTIGO);
  const linhas = async (sql) => (await db.query(sql)).rows;
  await db.exec(SCHEMA);

  const colunas = "select table_name || '.' || column_name || ':' || data_type c from information_schema.columns where table_schema = 'public' order by 1";
  const novo = await criarBanco();
  const esperadas = (await novo.query(colunas)).rows.map((r) => r.c);
  await novo.close();
  const atuais = new Set((await linhas(colunas)).map((r) => r.c));
  assert.deepEqual(esperadas.filter((c) => !atuais.has(c)), []);

  assert.deepEqual(await linhas('select created_date::text d from public.pacientes'), [{ d: '2025-03-01' }]);
  assert.deepEqual(await linhas('select horario from public.agendamentos'), [{ horario: '09:30' }]);
  assert.deepEqual(await linhas('select full_name from public.profissionais'), [{ full_name: 'Profa' }]);
  assert.deepEqual(await linhas("select policyname from pg_policies where policyname = 'Enable all'"), []);
  await db.exec('set role anon');
  for (const t of ['users', 'pacientes', 'profissionais', 'agendamentos']) {
    assert.deepEqual(await linhas(`select 1 from public.${t}`), [], `${t} visível sem login`);
  }
  await db.close();
});
