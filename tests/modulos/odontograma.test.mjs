import { test } from 'node:test';
import assert from 'node:assert/strict';
import { denticaoPelaIdade, descreverDente, estadoDosDentes, nomeDaFace, posicoes, SITUACOES, usaMapaDosDentes } from '../../src/lib/modulos/odontograma.js';
import { aoExcluir, aplicarRegras, prepararModulos } from '../../src/api/localModulos.js';

let hora = 0;
const r = (dente, situacao, faces = [], mais = {}) => ({ dente, situacao, faces, created_at: new Date(1.8e12 + 1000 * (hora += 1)).toISOString(), ...mais });

test('a situação atual é a soma das marcações, em qualquer ordem de chegada', () => {
  const lista = [r(16, 'carie', ['O', 'M']), r(16, 'canal_indicado'), r(16, 'restauracao', ['O']), r(16, 'canal')];
  const esperado = { geral: ['canal'], faces: { O: 'restauracao', M: 'carie' } };
  assert.deepEqual(estadoDosDentes(lista)[16], esperado);
  assert.deepEqual(estadoDosDentes([...lista].reverse())[16], esperado);
  assert.deepEqual(estadoDosDentes(lista, lista[1].created_at)[16], { geral: ['canal_indicado'], faces: { O: 'carie', M: 'carie' } });
  assert.equal(descreverDente(16, esperado), 'Canal feito; Restauração (oclusal); Cárie (mesial)');
  assert.equal(descreverDente(11), 'Sem marcação');
});
test('coroa cobre as faces; ausente apaga tudo; hígido limpa a face ou o dente; anulado não conta', () => {
  const base = [r(11, 'carie', ['V', 'D']), r(11, 'canal')];
  assert.deepEqual(estadoDosDentes([...base, r(11, 'coroa')])[11], { geral: ['canal', 'coroa'], faces: {} });
  assert.deepEqual(estadoDosDentes([...base, r(11, 'ausente')])[11], { geral: ['ausente'], faces: {} });
  assert.deepEqual(estadoDosDentes([...base, r(11, 'higido', ['V'])])[11], { geral: ['canal'], faces: { D: 'carie' } });
  assert.deepEqual(estadoDosDentes([...base, r(11, 'higido')])[11], { geral: [], faces: {} });
  assert.deepEqual(estadoDosDentes([...base, r(11, 'ausente', [], { anulado_em: 'x' })])[11].geral, ['canal']);
});
test('faces: a mesial aponta para o meio da boca e os nomes seguem a arcada', () => {
  assert.deepEqual([16, 26, 36, 46].map((d) => posicoes(d).direita), ['M', 'D', 'D', 'M']);
  assert.deepEqual([16, 46].map((d) => posicoes(d).cima), ['V', 'L']);
  assert.deepEqual([nomeDaFace(16, 'L'), nomeDaFace(36, 'L'), nomeDaFace(11, 'O'), nomeDaFace(53, 'O'), nomeDaFace(54, 'O')], ['Palatina', 'Lingual', 'Incisal', 'Incisal', 'Oclusal']);
  assert.deepEqual([null, 3, 8, 30].map(denticaoPelaIdade), ['adulto', 'infantil', 'mista', 'adulto']);
  for (const s of Object.values(SITUACOES)) assert.ok(s.rotulo && s.cor);
});
test('a aba aparece para a especialidade marcada e em uso', () => {
  const e = [{ id: 'o', odontograma: true, ativo: true }, { id: 'f', ativo: true }];
  assert.deepEqual([['o'], ['f'], [], null].map((m) => usaMapaDosDentes(e, m)), [true, false, true, true]);
  assert.equal(usaMapaDosDentes([{ ...e[0], ativo: false }], []), false);
});
test('demonstração: registro não muda nem é apagado, só anulado', () => {
  const db = prepararModulos({ users: [], roles: [], pacientes: [] });
  const novo = r(16, 'carie', ['O']);
  aplicarRegras(db, 'odontograma_registros', novo, null, { id: 'u', full_name: 'U' });
  assert.equal(novo.profissional_nome, 'U');
  assert.throws(() => aplicarRegras(db, 'odontograma_registros', { ...novo, dente: 17 }, novo, {}), /não pode ser alterado/);
  const anulado = { ...novo, dente: 17, anulado_motivo: 'Erro' };
  aplicarRegras(db, 'odontograma_registros', anulado, novo, { full_name: 'A' });
  assert.deepEqual([anulado.dente, anulado.anulado_por], [16, 'A']);
  assert.throws(() => aoExcluir(db, 'odontograma_registros', 'x'), /anule/);
});
