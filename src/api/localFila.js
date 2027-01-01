/**
 * Fila do dia e painel de chamada no modo local de demonstração. Espelha as funções fila_* de
 * supabase/schema.sql; no Supabase quem garante as regras é o banco, não este arquivo.
 */
import { format } from 'date-fns';
import { hojeISO, paraISO } from '../lib/datas.js';
import { naFila } from '../lib/modulos/fila.js';
import { nomeDoPaciente } from '../lib/modulos/nome-paciente.js';
import { vincularAtendimento } from './localAcessos.js';

const novoId = (prefixo) => `${prefixo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const agora = () => new Date().toISOString();
const deHoje = (f) => paraISO(new Date(f.chegou_em)) === hojeISO();
const nomeDe = (db, id) => db.users.find((u) => u.id === id)?.full_name || null;

/** Carga única: salas de exemplo, perfil da TV e permissões novas. */
export function prepararFila(db) {
  if (Array.isArray(db.fila_atendimento)) return;
  db.fila_atendimento = [];
  db.salas = ['Sala 1', 'Sala 2'].map((nome, n) => ({ id: `sala-${n + 1}`, nome, ativo: true }));
  const incluir = (codigos, permissao) => (db.roles || []).filter((r) => codigos.includes(r.code) && !(r.permissions || []).includes(permissao))
    .forEach((r) => { r.permissions = [...(r.permissions || []), permissao]; });
  incluir(['SUPER_ADMIN', 'SECRETARIA', 'DIRETORIA'], 'painel.view');
  incluir(['SUPER_ADMIN', 'SECRETARIA'], 'salas.manage');
  if (db.roles && !db.roles.some((r) => r.code === 'PAINEL')) {
    db.roles.push({ id: 'role-painel', code: 'PAINEL', name: 'Painel de Chamada', description: 'Para a TV da recepção: só abre o painel de chamada.', is_system: true, permissions: ['painel.view'] });
  }
}

/** Atender, concluir, cancelar ou transferir pela agenda também muda a fila. */
export function sincronizarFila(db, novo, antes) {
  const f = db.fila_atendimento.find((x) => x.agendamento_id === novo.id && naFila(x));
  if (!f || ['status', 'profissional_id', 'data'].every((c) => novo[c] === antes[c])) return;
  if (['cancelado', 'faltou'].includes(novo.status) || novo.data !== antes.data) f.situacao = 'retirado';
  else if (novo.status === 'concluido') f.situacao = 'finalizado';
  else if (novo.status === 'em_atendimento') f.situacao = 'em_atendimento';
  else if (antes.status === 'em_atendimento' || (f.situacao === 'chamado' && novo.profissional_id !== antes.profissional_id)) f.situacao = 'aguardando';
  f.profissional_id = novo.profissional_id;
  f.profissional_nome = nomeDe(db, novo.profissional_id);
}

const mudarConsulta = (db, id, dados) => {
  const a = db.agendamentos.find((x) => x.id === id);
  const antes = { ...a };
  Object.assign(a, dados);
  sincronizarFila(db, a, antes);
  return a;
};

export function registrarChegada(db, { p_agendamento, p_paciente, p_profissional, p_prioridade }, ator) {
  let a;
  if (p_agendamento) {
    a = db.agendamentos.find((x) => x.id === p_agendamento);
    if (a?.data !== hojeISO() || !['agendado', 'confirmado', 'faltou'].includes(a.status)) {
      throw new Error('A chegada só pode ser registrada no dia da consulta, antes do atendimento.');
    }
    a.status = 'confirmado';
  } else {
    if (db.fila_atendimento.some((f) => f.paciente_id === p_paciente && naFila(f) && deHoje(f))) throw new Error('Este paciente já está na fila de hoje.');
    const conhecido = db.agendamentos.some((x) => x.paciente_id === p_paciente);
    a = {
      id: novoId('age'), paciente_id: p_paciente, paciente_nome: nomeDoPaciente(db.pacientes.find((p) => p.id === p_paciente)),
      profissional_id: p_profissional, profissional_nome: nomeDe(db, p_profissional), data: hojeISO(), horario: format(new Date(), 'HH:mm'),
      duracao: 50, tipo_consulta: conhecido ? 'retorno' : 'primeira_vez', status: 'confirmado', valor: 0, observacoes: 'Chegou sem agendamento.', encaixe: true,
    };
    vincularAtendimento(db, 'agendamentos', a, null, ator);
    db.agendamentos.unshift(a);
  }
  const existente = db.fila_atendimento.find((f) => f.agendamento_id === a.id);
  if (existente && naFila(existente)) return existente.id;
  db.fila_atendimento = db.fila_atendimento.filter((f) => f !== existente);
  const f = {
    id: existente?.id || novoId('fil'), agendamento_id: a.id, paciente_id: a.paciente_id, paciente_nome: a.paciente_nome,
    profissional_id: a.profissional_id, profissional_nome: a.profissional_nome, sala_id: null, sala_nome: null,
    horario: p_agendamento ? a.horario : null, prioridade: p_prioridade, situacao: 'aguardando', chegou_em: agora(), chamado_em: null, chamadas: 0,
  };
  db.fila_atendimento.push(f);
  return f.id;
}

const assumir = (f, ator) => {
  if (!ator?.permissions?.includes('prontuarios.manage') || (f.profissional_id && f.profissional_id !== ator.id)) {
    throw new Error(`Este paciente vai ser atendido por ${f.profissional_nome || 'outro profissional'}.`);
  }
  return { profissional_id: ator.id, profissional_nome: ator.full_name };
};

export function chamarDaFila(db, { p_fila, p_sala }, ator) {
  const f = db.fila_atendimento.find((x) => x.id === p_fila);
  const quem = assumir(f, ator);
  const sala = db.salas.find((s) => s.id === p_sala && s.ativo);
  if (!['aguardando', 'chamado'].includes(f.situacao)) throw new Error('Este paciente já está em atendimento ou saiu da fila.');
  if (!sala) throw new Error('Escolha a sala para onde o paciente deve ir.');
  if (!f.profissional_id) mudarConsulta(db, f.agendamento_id, quem);
  Object.assign(f, quem, { situacao: 'chamado', sala_id: sala.id, sala_nome: sala.nome, chamado_em: agora(), chamadas: f.chamadas + 1 });
}

const PARTIDA = { em_atendimento: ['aguardando', 'chamado'], finalizado: ['em_atendimento'], aguardando: ['chamado', 'em_atendimento'], retirado: ['aguardando', 'chamado'] };
export function mudarFila(db, { p_fila, p_situacao, p_prioridade }, ator) {
  const f = db.fila_atendimento.find((x) => x.id === p_fila);
  if (p_situacao && !PARTIDA[p_situacao].includes(f.situacao)) throw new Error('A situação deste paciente já mudou. Atualize a página.');
  if (p_prioridade) f.prioridade = p_prioridade;
  if (p_situacao === 'em_atendimento') mudarConsulta(db, f.agendamento_id, { ...assumir(f, ator), status: 'em_atendimento' });
  else if (p_situacao === 'finalizado') mudarConsulta(db, f.agendamento_id, { status: 'concluido' });
  else if (p_situacao) {
    if (f.situacao === 'em_atendimento') mudarConsulta(db, f.agendamento_id, { status: 'confirmado' });
    f.situacao = p_situacao;
  }
}

export function painelDeChamadas(db) {
  const hoje = db.fila_atendimento.filter(deHoje);
  const recente = (f, minutos) => f.chamado_em && Date.now() - new Date(f.chamado_em) < minutos * 60000;
  return {
    empresa: db.clinicas?.[0]?.nome,
    chamadas: hoje.filter((f) => (f.situacao === 'chamado' && recente(f, 15)) || (f.situacao === 'em_atendimento' && recente(f, 1)))
      .sort((a, b) => b.chamado_em.localeCompare(a.chamado_em)).slice(0, 5)
      .map((f) => ({ id: f.id, vez: f.chamadas, paciente: f.paciente_nome, profissional: f.profissional_nome, sala: f.sala_nome, prioridade: f.prioridade, chamado_em: f.chamado_em })),
    aguardando: hoje.filter((f) => f.situacao === 'aguardando')
      .sort((a, b) => (b.prioridade === 'prioritario') - (a.prioridade === 'prioritario') || a.chegou_em.localeCompare(b.chegou_em))
      .map((f) => ({ id: f.id, paciente: f.paciente_nome, prioridade: f.prioridade })),
  };
}
