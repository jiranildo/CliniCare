import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inserirNoTexto, SIMBOLOS_FONETICOS } from '../../src/lib/modulos/fonetica.js';
import { inicialDoPaciente, nomeContem, nomeDoPaciente } from '../../src/lib/modulos/nome-paciente.js';
import { modeloSugerido, modelosDoUso, preencher, valoresDasVariaveis } from '../../src/lib/modulos/especialidades.js';
import { paginaDoDocumento } from '../../src/lib/modulos/imprimir-documento.js';
import { MODELOS_INICIAIS } from '../../src/lib/modulos/modelos-iniciais.js';
import { criarMascara } from '../../src/lib/ia-privacidade.js';
import { hojeISO } from '../../src/lib/datas.js';
import { aplicarRegras, prepararModulos } from '../../src/api/localModulos.js';

const P = { id: 'p', nome_completo: 'Carlos Lima Reis', nome_social: ' Carla Reis ', convenio: 'Vida', numero_convenio: '99' };

test('a tela chama pelo nome social e acha pelos dois', () => {
  assert.deepEqual([nomeDoPaciente(P), inicialDoPaciente(P), nomeDoPaciente({ nome_completo: 'Rita', nome_social: ' ' }), nomeDoPaciente(undefined)], ['Carla Reis', 'C', 'Rita', '']);
  assert.ok(nomeContem(P, 'carla') && nomeContem(P, 'LIMA') && !nomeContem(P, 'rita'));
});
test('documento: o texto usa o social; o civil só onde o modelo pede', () => {
  assert.equal(preencher('{paciente}|{nome_civil}|{convenio}|{carteirinha}', valoresDasVariaveis({ paciente: P })), 'Carla Reis|Carlos Lima Reis|Vida|99');
  for (const m of MODELOS_INICIAIS.filter((x) => x.conteudo?.includes('{nome_civil}'))) assert.match(m.nome, /convênio|Justiça/);
});
test('impressão: os dois nomes, só o social quando pedido, e nada novo em documento antigo', () => {
  const doc = { titulo: 'T', conteudo: 'x', created_at: '2026-03-09T12:00:00Z', paciente_nome: 'Carlos Lima', paciente_nome_social: 'Carla <b>', mostrar_nome_civil: true };
  assert.ok(paginaDoDocumento(doc).includes('<strong>Carla &lt;b&gt;</strong> · Nome civil: Carlos Lima'));
  assert.ok(!paginaDoDocumento({ ...doc, mostrar_nome_civil: false }).includes('Carlos'));
  const antigo = paginaDoDocumento({ ...doc, paciente_nome_social: undefined, mostrar_nome_civil: undefined });
  assert.ok(antigo.includes('<strong>Carlos Lima</strong>') && !antigo.includes('Nome civil'));
});
test('IA: nenhum dos dois nomes sai e a resposta volta com o social', () => {
  const m = criarMascara(P);
  const enviado = m.ocultar('Carla Reis (Carlos Lima Reis) veio. Carla falou; Lima ouviu.');
  assert.ok(!/Carl|Reis|Lima/.test(enviado), enviado);
  assert.equal(m.restaurar('[PACIENTE] evoluiu.'), 'Carla Reis evoluiu.');
});
test('demonstração: a regra do banco vale também sem ele', () => {
  const consulta = (id, data, status) => ({ id, paciente_id: 'p', paciente_nome: 'Carlos Lima Reis', data, status });
  const db = prepararModulos({ users: [], roles: [], pacientes: [P], agendamentos: [consulta('a', hojeISO(), 'agendado'), consulta('b', '2020-01-01', 'concluido')] });
  aplicarRegras(db, 'pacientes', P, { ...P, nome_social: '' }, {});
  assert.deepEqual(db.agendamentos.map((a) => a.paciente_nome), ['Carla Reis', 'Carlos Lima Reis']);
  const doc = { paciente_id: 'p', conteudo: 'x', mostrar_nome_civil: false };
  aplicarRegras(db, 'documentos_clinicos', doc, null, {});
  assert.deepEqual([doc.paciente_nome, doc.paciente_nome_social, doc.mostrar_nome_civil], ['Carlos Lima Reis', 'Carla Reis', false]);
});
test('a ficha sugerida continua a de sessão; avaliação por área é escolhida', () => {
  const db = prepararModulos({ users: [], roles: [], pacientes: [] });
  const fono = db.especialidades.find((e) => e.nome === 'Fonoaudiologia').id;
  const modelos = modelosDoUso(db.modelos_clinicos, db.tipos_modelo, 'atendimento').filter((m) => m.especialidades.includes(fono)).sort((a, b) => a.nome.localeCompare(b.nome));
  assert.ok(modelos.length > 10 && modelos[0].nome.startsWith('Avaliação'));
  assert.equal(modeloSugerido(modelos, db.tipos_modelo).nome, 'Sessão de fonoaudiologia');
});
test('alfabeto fonético: sem símbolo repetido, e o símbolo entra no cursor', () => {
  const todos = Object.values(SIMBOLOS_FONETICOS).flat();
  assert.equal(new Set(todos.map(([s]) => s)).size, todos.length);
  assert.ok(todos.every(([s, nome]) => s && nome));
  assert.deepEqual(inserirNoTexto('kaza', 2, 3, 'tʃ'), { texto: 'katʃa', cursor: 4 });
});
