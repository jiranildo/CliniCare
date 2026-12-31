/** Regras de acesso por paciente no modo local de demonstração. */
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { definirEquipe, filtrarPorAcesso, prepararAcessos, validarAcesso, vincularAtendimento } from '../../src/api/localAcessos.js';

const EQUIPE = ['pacientes.view', 'prontuarios.view', 'agenda.view'];
const prof = { id: 'p1', permissions: [...EQUIPE, 'prontuarios.compartilhar'] };
const colega = { id: 'p2', permissions: prof.permissions };
const recepcao = { id: 's', permissions: [...EQUIPE, 'pacientes.view_all'] };
const admin = { id: 'a', permissions: [...recepcao.permissions, 'pacientes.acessos.manage'] };
const paciente = { id: 'x', permissions: ['portal.prontuario.view'] };
let db;
const ve = (ator) => filtrarPorAcesso(db, 'pacientes', db.pacientes, ator).map((p) => p.id);

beforeEach(() => {
  db = prepararAcessos({
    pacientes: [{ id: 'A' }, { id: 'B' }],
    agendamentos: [
      { paciente_id: 'A', profissional_id: 'p1', status: 'agendado' },
      { paciente_id: 'B', profissional_id: 'p1', status: 'cancelado' },
      { paciente_id: 'B', profissional_id: 'p2', status: 'agendado' },
    ],
    roles: [{ code: 'SECRETARIA', permissions: [] }, { code: 'PROFISSIONAL', permissions: [] }],
  });
});

test('carga inicial atualiza perfis e roda uma única vez', () => {
  assert.deepEqual(db.roles.map((r) => r.permissions), [['pacientes.view_all'], ['pacientes.manage', 'prontuarios.compartilhar']]);
  db.paciente_acessos = [];
  assert.deepEqual(prepararAcessos(db).paciente_acessos, []);
});
test('cada um vê o que deve', () => {
  assert.deepEqual(ve(prof), ['A']);
  assert.deepEqual(ve(colega), ['B']);
  assert.deepEqual(ve(recepcao), ['A', 'B']);
  assert.deepEqual(ve(paciente), ['A', 'B'], 'o portal filtra nas próprias telas');
});
test('só quem atende ou o admin altera acessos', () => {
  const novo = (paciente_id, tipo = 'compartilhado') => ({ paciente_id, profissional_id: 'p3', tipo });
  validarAcesso(db, 'paciente_acessos', novo('A'), prof);
  validarAcesso(db, 'paciente_acessos', novo('B', 'atendimento'), admin);
  assert.throws(() => validarAcesso(db, 'paciente_acessos', novo('B'), prof));
  assert.throws(() => validarAcesso(db, 'paciente_acessos', novo('A', 'atendimento'), prof));
  assert.throws(() => validarAcesso(db, 'paciente_acessos', novo('A'), recepcao));
});
test('paciente livre, passado a outro e fora do alcance', () => {
  const p = (id) => ({ ...prof, id, permissions: [...prof.permissions, 'prontuarios.manage', 'pacientes.manage'] });
  const novo = { id: 'C' };
  db.pacientes.push(novo);
  vincularAtendimento(db, 'pacientes', novo, null, p('p1'));
  definirEquipe(db, 'C', ['p1'], ['p2'], p('p1'));
  assert.deepEqual(ve(p('p2')), ['B', 'C']);
  definirEquipe(db, 'C', [], [], p('p1'));
  assert.deepEqual(ve(p('p3')), ['C']);
  vincularAtendimento(db, 'agendamentos', { paciente_id: 'C', profissional_id: 'p2', status: 'agendado' }, null, recepcao);
  assert.deepEqual(ve(p('p3')), ['C'], 'consulta não fecha');
  assert.throws(() => definirEquipe(db, 'C', ['p1'], [], p('p1')));
  definirEquipe(db, 'C', ['p2'], [], admin);
  assert.deepEqual(ve(p('p3')), []);
});
test('agendar libera o paciente apenas quando feito por quem vê todos', () => {
  const ag = { paciente_id: 'B', profissional_id: 'p1', status: 'agendado' };
  assert.throws(() => vincularAtendimento(db, 'agendamentos', { ...ag, profissional_id: 'p9' }, null, prof));
  vincularAtendimento(db, 'agendamentos', ag, null, prof);
  assert.deepEqual(ve(prof), ['A']);
  vincularAtendimento(db, 'agendamentos', ag, ag, recepcao);
  assert.deepEqual(ve(prof), ['A'], 'edição sem troca não vincula');
  vincularAtendimento(db, 'agendamentos', ag, null, recepcao);
  assert.deepEqual(ve(prof), ['A', 'B']);
});
