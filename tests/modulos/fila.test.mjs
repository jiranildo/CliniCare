import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chamadasNovas, ordenarFila, prioridadeSugerida, soPainel, textoFalado } from '../../src/lib/modulos/fila.js';
import { chamarDaFila, mudarFila, painelDeChamadas, prepararFila, registrarChegada, sincronizarFila } from '../../src/api/localFila.js';
import { hojeISO } from '../../src/lib/datas.js';

test('ordem: chamados, espera (prioritário antes, depois chegada), em atendimento', () => {
  const f = (id, situacao, prioridade, chegou_em) => ({ id, situacao, prioridade, chegou_em });
  const r = ordenarFila([f(1, 'em_atendimento', 'normal', '08'), f(2, 'aguardando', 'normal', '09'), f(3, 'aguardando', 'normal', '08'), f(4, 'aguardando', 'prioritario', '10'), f(5, 'chamado', 'normal', '11')]);
  assert.deepEqual(r.map((x) => x.id), [5, 4, 3, 2, 1]);
});
test('prioridade sugerida a partir do aniversário de 60 anos', () => {
  const hoje = new Date(2026, 5, 10);
  assert.deepEqual(['1966-06-10', '1966-06-11', null].map((n) => prioridadeSugerida(n, hoje)), ['prioritario', 'normal', 'normal']);
});
test('a TV anuncia cada chamada uma vez, na ordem, e de novo quando repetida', () => {
  const c = (id, vez) => ({ id, vez });
  let r = chamadasNovas(null, [c('a', 1)]);
  assert.deepEqual(r.novas, [], 'ao abrir não repete o que já estava');
  r = chamadasNovas(r.vistas, [c('c', 1), c('b', 1), c('a', 1)]);
  assert.deepEqual(r.novas, [c('b', 1), c('c', 1)]);
  r = chamadasNovas(r.vistas, [c('c', 1), c('b', 1)]);
  assert.deepEqual(r.novas, []);
  assert.deepEqual(chamadasNovas(r.vistas, [c('a', 2), c('c', 1)]).novas, [c('a', 2)]);
});
test('texto falado e usuário exclusivo da TV', () => {
  assert.equal(textoFalado({ paciente: 'Maria Silva', sala: 'Sala 2', profissional: 'Dra. Ana' }), 'Maria Silva. Sala 2. Dra. Ana');
  assert.deepEqual([['painel.view'], ['painel.view', 'agenda.view'], [], undefined].map((permissions) => soPainel({ permissions })), [true, false, false, false]);
});
test('demonstração: chegada, chamada, atendimento e painel', () => {
  const ana = { id: 'ana', full_name: 'Ana', permissions: ['prontuarios.manage', 'agenda.manage'] };
  const db = {
    users: [ana, { id: 'bia', full_name: 'Bia' }], pacientes: [{ id: 'p', nome_completo: 'Maria', atendimento_livre: true }], paciente_acessos: [],
    roles: [{ code: 'SECRETARIA', permissions: [] }], agendamentos: [{ id: 'a', paciente_id: 'p', paciente_nome: 'Maria', data: hojeISO(), horario: '09:00', status: 'agendado' }],
  };
  prepararFila(db);
  prepararFila(db);
  assert.deepEqual(db.roles.map((r) => r.permissions), [['painel.view', 'salas.manage'], ['painel.view']]);
  const id = registrarChegada(db, { p_agendamento: 'a', p_prioridade: 'prioritario' }, ana);
  assert.equal(registrarChegada(db, { p_agendamento: 'a', p_prioridade: 'normal' }, ana), id);
  assert.throws(() => registrarChegada(db, { p_paciente: 'p', p_prioridade: 'normal' }, ana), /já está na fila/);
  assert.equal(painelDeChamadas(db).aguardando[0].prioridade, 'prioritario');
  assert.throws(() => chamarDaFila(db, { p_fila: id, p_sala: null }, ana), /Escolha a sala/);
  chamarDaFila(db, { p_fila: id, p_sala: 'sala-2' }, ana);
  assert.throws(() => chamarDaFila(db, { p_fila: id, p_sala: 'sala-1' }, { ...ana, id: 'bia' }), /atendido por Ana/);
  assert.deepEqual(painelDeChamadas(db).chamadas.map((c) => [c.paciente, c.profissional, c.sala, c.vez]), [['Maria', 'Ana', 'Sala 2', 1]]);
  mudarFila(db, { p_fila: id, p_situacao: 'em_atendimento' }, ana);
  assert.deepEqual([db.agendamentos[0].status, db.agendamentos[0].profissional_id], ['em_atendimento', 'ana']);
  const antes = { ...db.agendamentos[0] };
  db.agendamentos[0].status = 'concluido';
  sincronizarFila(db, db.agendamentos[0], antes);
  assert.equal(db.fila_atendimento[0].situacao, 'finalizado');
});
