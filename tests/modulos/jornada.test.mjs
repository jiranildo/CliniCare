/** Agenda, portal, conclusão e relatórios: contas e modo de demonstração, sem banco nem rede. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from 'date-fns';
import { consultasNoHorario, emAberto, horarioSeSobrepoe, horariosLivres, impedimento, linkDoWhatsApp, mudaPeloPortal, textoDoLembrete } from '../../src/lib/modulos/agenda.js';
import { alertasDoPaciente, relatorioDoPeriodo, resumoDosAtendimentos } from '../../src/lib/modulos/atendimento.js';
import * as jornada from '../../src/api/localJornada.js';
import { prepararFila } from '../../src/api/localFila.js';
import { paraISO } from '../../src/lib/datas.js';

const consulta = (campos) => ({ id: 'x', profissional_id: 'ana', data: '2026-03-02', horario: '09:00', duracao: 60, status: 'agendado', ...campos });

describe('agenda', () => {
  test('conflito: cruza no mesmo profissional; encostar, cancelada e falta não contam', () => {
    const outras = [consulta({ id: 'a' }), consulta({ id: 'b', horario: '11:00', status: 'cancelado' }), consulta({ id: 'c', horario: '13:00', status: 'faltou' })];
    const n = (campos) => consultasNoHorario(outras, consulta(campos)).length;
    assert.deepEqual([n({ horario: '09:30' }), n({ horario: '10:00' }), n({ horario: '08:00' }), n({ horario: '11:00' }), n({ horario: '13:00' }), n({ profissional_id: 'bia' }), n({ profissional_id: null }), n({ id: 'a' })],
      [1, 0, 0, 0, 0, 0, 0, 0]);
  });
  test('impedimento: série não briga com ela mesma; bloqueio de dia, de horas e da clínica', () => {
    const agendamentos = [consulta({ id: 'a', agendamento_serie_id: 's' })];
    assert.equal(impedimento({ agendamentos }, consulta({ agendamento_serie_id: 's' })), null);
    assert.match(impedimento({ agendamentos }, consulta()), /já tem consulta às 09:00/);
    const b = (campos) => ({ bloqueios: [{ profissional_id: null, inicio: '2026-03-02', fim: '2026-03-03', motivo: 'Feriado', ...campos }] });
    assert.equal(impedimento(b(), consulta()), 'não atende: Feriado');
    assert.equal(impedimento(b({ profissional_id: 'bia' }), consulta()), null);
    assert.equal(impedimento(b({ hora_inicio: '10:00', hora_fim: '12:00' }), consulta()), null);
    assert.equal(impedimento(b(), consulta({ data: '2026-03-04' })), null);
  });
  test('livres: respeita a grade, o que já passou, o portal e a consulta que está sendo remarcada', () => {
    const grade = [{ profissional_id: 'ana', dia_semana: 1, inicio: '08:00', fim: '11:30', duracao: 60, online: true }, { profissional_id: 'ana', dia_semana: 1, inicio: '14:00', fim: '15:00', duracao: 60, online: false }];
    const livres = (campos, agendamentos = [consulta()]) => horariosLivres({ grade, agendamentos }, { profissional_id: 'ana', de: '2026-03-02', ate: '2026-03-08', agora: new Date(2026, 2, 1), ...campos }).map((l) => l.horario);
    assert.deepEqual(livres({}), ['08:00', '10:00', '14:00']);
    assert.deepEqual(livres({ online: true }), ['08:00', '10:00']);
    assert.deepEqual(livres({ ignorar: 'x' }), ['08:00', '09:00', '10:00', '14:00']);
    assert.deepEqual(livres({ online: true, agora: new Date(2026, 2, 2, 7) }), ['10:00'], 'portal pede 2 horas');
    assert.deepEqual(livres({ agora: new Date(2026, 2, 2, 9, 30) }), ['10:00', '14:00']);
  });
  test('períodos que se sobrepõem no mesmo dia', () => {
    const p = [{ id: 1, dia_semana: 1, inicio: '08:00', fim: '12:00' }];
    const s = (campos) => horarioSeSobrepoe(p, { dia_semana: 1, inicio: '11:00', fim: '13:00', ...campos });
    assert.deepEqual([s(), s({ inicio: '12:00' }), s({ dia_semana: 2 }), s({ id: 1 })], [true, false, false, false]);
  });
  test('prazo de 24 horas no portal', () => {
    const agora = new Date(2026, 2, 1, 9);
    assert.equal(mudaPeloPortal(consulta(), agora), true);
    assert.equal(mudaPeloPortal(consulta({ horario: '08:59' }), agora), false);
    assert.equal(emAberto(consulta({ horario: '08:59' }), agora), true);
    assert.equal(emAberto(consulta({ status: 'concluido' }), agora), false);
  });
  test('lembrete não fala do motivo; telefone inválido não gera link', () => {
    const t = textoDoLembrete(consulta({ paciente_nome: 'Lia Souza', profissional_nome: 'Ana', motivo: 'segredo' }), 'Clínica X');
    assert.match(t, /^Olá, Lia! .*com Ana.*às 09:00, na Clínica X\./);
    assert.doesNotMatch(t, /segredo|Souza/);
    assert.match(linkDoWhatsApp('(11) 98765-4321', 'oi, tudo?'), /^https:\/\/wa\.me\/5511987654321\?text=oi%2C%20tudo%3F$/);
    assert.match(linkDoWhatsApp('+55 11 98765-4321', 'a'), /\/5511987654321\?/);
    assert.deepEqual([linkDoWhatsApp('123', 'a'), linkDoWhatsApp(null, 'a')], [null, null]);
  });
});

describe('atendimento', () => {
  test('alertas: usa a anamnese mais recente e destaca alergia que existe', () => {
    const r = alertasDoPaciente([{ data_anamnese: '2025-01-01', alergias: 'Não', medicamentos_uso: 'Losartana' }, { data_anamnese: '2026-01-01', alergias: 'Dipirona' }]);
    assert.deepEqual(r.map((a) => [a.campo, a.valor, a.atencao]), [['alergias', 'Dipirona', true], ['medicamentos_uso', 'Losartana', false]]);
    assert.equal(alertasDoPaciente([{ alergias: 'Nega alergias' }])[0].atencao, false);
    assert.equal(alertasDoPaciente([{ alergias: 'Não tolera dipirona, látex' }])[0].atencao, true);
  });
  test('relatório do período não leva rascunho nem o que está fora das datas', () => {
    const e = (id, data, status = 'concluido') => ({ id, data_atendimento: data, evolucao: `texto-${id}`, status, profissional_nome: 'Ana' });
    const r = relatorioDoPeriodo({ paciente: { nome_completo: 'Lia' }, de: '2026-03-01', ate: '2026-03-31', evolucoes: [e(2, '2026-03-31'), e(1, '2026-03-01'), e(3, '2026-04-01'), e(4, '2026-03-05', 'rascunho')],
      complementos: [{ evolucao_id: 1, autor_nome: 'Ana', texto: 'corrigido', created_at: '2026-03-02T12:00:00Z' }] });
    assert.equal(r.total, 2);
    assert.match(r.texto, /texto-1[\s\S]*corrigido[\s\S]*texto-2/);
    assert.doesNotMatch(r.texto, /texto-[34]/);
  });
  test('indicadores do período', () => {
    const a = (id, campos) => consulta({ id, paciente_id: id, profissional_nome: 'Ana', ...campos });
    const dados = {
      agendamentos: [a('1', { status: 'concluido' }), a('2', { status: 'concluido', origem: 'online' }), a('3', { status: 'faltou' }), a('4', { status: 'cancelado', profissional_id: 'bia', profissional_nome: 'Bia' }),
        a('5', { paciente_id: '2', data: '2026-05-01' }), a('6', { data: '2026-01-01', status: 'concluido' })],
      evolucoes: [{ id: 'e', status: 'rascunho', profissional_id: 'ana' }, { id: 'f', status: 'concluido', profissional_id: 'ana' }],
      de: '2026-03-01', ate: '2026-03-31', hoje: '2026-04-01',
    };
    const r = resumoDosAtendimentos(dados);
    assert.deepEqual([r.atendimentos, r.faltas, r.cancelados, r.taxa, r.pacientes, r.online], [2, 1, 1, 33, 2, 1]);
    assert.deepEqual([r.semRetorno.map((x) => x.id), r.emAberto.map((x) => x.id), r.porProfissional.map((x) => x.nome)], [['1'], ['e'], ['Ana', 'Bia']]);
    assert.equal(resumoDosAtendimentos({ ...dados, profissional: 'bia' }).atendimentos, 0);
  });
});

describe('demonstração', () => {
  const ana = { id: 'ana', full_name: 'Ana', role: 'PROFISSIONAL', permissions: ['prontuarios.manage', 'agenda.manage'] };
  const lia = { id: 'lia', email: 'lia@t.com', full_name: 'Lia', permissions: ['portal.agendamentos.view', 'portal.prontuario.view'] };
  const segunda = (() => { let d = addDays(new Date(), 3); while (d.getDay() !== 1) d = addDays(d, 1); return paraISO(d); })();
  const novo = () => {
    const db = { users: [ana, lia], pacientes: [{ id: 'p', nome_completo: 'Lia', email: 'LIA@t.com', valor_sessao: 220 }, { id: 'q', nome_completo: 'Outra' }], paciente_acessos: [], roles: [], agendamentos: [], evolucoes: [], pagamentos: [] };
    prepararFila(db);
    jornada.prepararJornada(db);
    return db;
  };
  const pedir = (db, campos) => jornada.agendarPeloPortal(db, { p_paciente: 'p', p_profissional: 'ana', p_data: segunda, p_horario: '08:00', ...campos }, lia);

  test('portal: marca, dá acesso ao profissional, não repete o horário, remarca e cancela', () => {
    const db = novo();
    const id = pedir(db);
    const a = db.agendamentos[0];
    assert.deepEqual([a.valor, a.origem, a.status, a.tipo_consulta], [220, 'online', 'agendado', 'primeira_vez']);
    assert.ok(db.paciente_acessos.some((x) => x.paciente_id === 'p' && x.profissional_id === 'ana'));
    assert.throws(() => pedir(db), /não está mais livre/);
    assert.throws(() => pedir(db, { p_horario: '14:00' }), /não está mais livre/, 'tarde não abre no portal');
    assert.throws(() => pedir(db, { p_paciente: 'q', p_horario: '09:00' }), /não pode agendar/);
    assert.equal(pedir(db, { p_remarcar: id, p_horario: '10:00' }), id);
    assert.equal(a.horario, '10:00');
    jornada.confirmarPeloPortal(db, { p_agendamento: id }, lia);
    assert.equal(a.status, 'confirmado');
    jornada.cancelarPeloPortal(db, { p_agendamento: id, p_motivo: 'viagem' }, lia);
    assert.match(a.cancelado_motivo, /viagem/);
    assert.ok(pedir(db, { p_horario: '10:00' }));
  });
  test('portal: no máximo 3 em aberto', () => {
    const db = novo();
    ['08:00', '09:00', '10:00'].forEach((p_horario) => pedir(db, { p_horario }));
    assert.throws(() => pedir(db, { p_horario: '11:00' }), /3 consultas/);
  });
  test('recepção: conflito barra, encaixe passa', () => {
    const db = novo();
    pedir(db);
    const c = consulta({ data: segunda, horario: '08:30' });
    assert.throws(() => jornada.regrasDaJornada(db, 'agendamentos', c, null, ana), /encaixe/);
    jornada.regrasDaJornada(db, 'agendamentos', { ...c, encaixe: true }, null, ana);
  });
  test('concluir: cobra uma vez, marca o retorno e trava o registro', () => {
    const db = novo();
    db.agendamentos.push(consulta({ id: 'c', paciente_id: 'p', data: paraISO(new Date()), valor: 220, status: 'em_atendimento' }));
    db.evolucoes.push({ id: 'e', paciente_id: 'p', profissional_id: 'ana', agendamento_id: 'c', evolucao: 'ok', status: 'rascunho' });
    assert.throws(() => jornada.concluirAtendimento(db, { p_evolucao: 'e' }, { ...ana, id: 'bia' }), /Só quem atendeu/);
    db.agenda_bloqueios.push({ inicio: segunda, fim: segunda, motivo: 'Folga' });
    assert.throws(() => jornada.concluirAtendimento(db, { p_evolucao: 'e', p_retorno: { data: segunda, horario: '09:00' } }, ana), /Folga/);
    assert.equal(db.pagamentos.length, 0, 'retorno recusado não conclui nada');
    db.agenda_bloqueios = [];
    const r = jornada.concluirAtendimento(db, { p_evolucao: 'e', p_retorno: { data: segunda, horario: '09:00' } }, ana);
    assert.equal(r.cobranca, 'criada');
    assert.deepEqual([db.pagamentos.length, db.pagamentos[0].valor, db.agendamentos.find((a) => a.id === 'c').status, db.agendamentos.length], [1, 220, 'concluido', 2]);
    assert.throws(() => jornada.regrasDaJornada(db, 'evolucoes', {}, db.evolucoes[0], ana), /complemento/);
    assert.throws(() => jornada.aoExcluirDaJornada(db, 'evolucoes', 'e'), /complemento/);
    const c = { evolucao_id: 'e', texto: 'x' };
    jornada.regrasDaJornada(db, 'evolucao_complementos', c, null, ana);
    assert.deepEqual([c.autor_nome, c.paciente_id], ['Ana', 'p']);
  });
  test('paciente não vê rascunho nem documento sem liberação', () => {
    assert.equal(jornada.filtrarPortal('evolucoes', [{ status: 'rascunho' }, { status: 'concluido' }], lia).length, 1);
    assert.equal(jornada.filtrarPortal('documentos_clinicos', [{}, { liberado_em: 'x' }, { liberado_em: 'x', cancelado_em: 'y' }], lia).length, 1);
  });
});
