import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientesEncontrados, combina, GRUPOS, gruposDaPessoa, numeroDigitado, padroes } from '../../src/lib/busca-global.js';
import { ROUTE_PERMISSIONS } from '../../src/lib/rbac/access-control.js';
import { criarBanco } from '../apoio/banco.mjs';

test('ignora acento, maiúscula e ordem; exige todas as palavras', () => {
  assert.ok(combina('jose conceicao', ['CONCEIÇÃO, José']));
  assert.ok(combina('joão', ['Joao Lima']));
  assert.ok(!combina('jose lima', ['José Souza']));
});
test('CPF e telefone com ou sem pontuação', () => {
  assert.ok(combina('12345678900', ['123.456.789-00']));
  assert.ok(combina('123.456', ['12345678900']));
  assert.ok(combina('(11) 98765', ['11987654321']));
  assert.ok(!combina('999', ['123.456.789-00']));
});
test('o que a pessoa digita não vira comando da expressão nem do filtro', () => {
  for (const t of ['a"),id.gt.0,(', '(((', '.*', 'x\\', '[a', 'a,b"c']) {
    for (const p of padroes(t)) {
      assert.match(p, /^[a-z0-9.[\]áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ^*-]*$/);
      assert.doesNotThrow(() => new RegExp(p));
    }
  }
  assert.deepEqual([numeroDigitado('#0012'), numeroDigitado('12'), numeroDigitado('12a')], [12, 12, null]);
});
test('só consulta o que a pessoa pode abrir', () => {
  assert.deepEqual(gruposDaPessoa(() => false), []);
  const [g] = gruposDaPessoa((r) => r === '/Pacientes');
  assert.match(g.item({ id: 'x', nome_completo: 'Ana & Bia' }, g.rota).href, /^\/Pacientes\?busca=Ana\+%26\+Bia$/);
  for (const r of GRUPOS.flatMap((x) => x.rotas)) assert.ok(ROUTE_PERMISSIONS[r], r);
});
test('empresa administradora não aparece entre as clientes', () => {
  assert.deepEqual(clientesEncontrados([{ id: 1, nome: 'Clínica A' }, { id: 2, nome: 'Clínica Mãe', administradora: true }], 'clinica').map((e) => e.id), [1]);
});
test('as colunas existem no banco, a expressão funciona nele e cada item monta um endereço', async () => {
  const db = await criarBanco();
  const mapa = Object.fromEntries([...readFileSync(new URL('../../src/api/shim_base44.js', import.meta.url), 'utf8').matchAll(/^ {2}(\w+): '(\w+)',$/gm)].map((m) => [m[1], m[2]]));
  for (const g of GRUPOS.filter((x) => x.entidade)) {
    const [p] = padroes('josé');
    await db.query(`select id, ${[...g.colunas, ...g.campos].join(', ')} from public.${mapa[g.entidade]} where ${g.colunas.map((c) => `${c} ~* '${p}'`).join(' or ')} order by ${g.ordem.replace('-', '')}`);
    assert.ok(g.item({ id: 'x' }, g.rotas[0]).href.startsWith(g.rotas[0]), g.id);
  }
});
