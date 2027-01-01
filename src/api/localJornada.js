/**
 * Agenda sem conflito, conclusão do atendimento e portal no modo local de demonstração. Espelha guard_agenda,
 * concluir_atendimento e portal_* de supabase/schema.sql; no Supabase quem garante as regras é o banco, não este arquivo.
 */
import { hojeISO, paraData } from '../lib/datas.js';
import { emAberto, horariosLivres, impedimento, minutosDe, mudaPeloPortal } from '../lib/modulos/agenda.js';
import { concluido } from '../lib/modulos/atendimento.js';
import { nomeDoPaciente } from '../lib/modulos/nome-paciente.js';
import { vincularAtendimento } from './localAcessos.js';
import { sincronizarFila } from './localFila.js';

const novoId = (prefixo) => `${prefixo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const agora = () => new Date().toISOString();
const tem = (ator, code) => Boolean(ator?.permissions?.includes(code));
const nomeDe = (db, id) => db.users.find((u) => u.id === id)?.full_name || null;
const dados = (db) => ({ grade: db.horarios_atendimento, agendamentos: db.agendamentos, bloqueios: db.agenda_bloqueios });

/** Carga única: cada profissional de exemplo atende de segunda a sexta, com as manhãs abertas no portal. */
export function prepararJornada(db) {
  if (Array.isArray(db.horarios_atendimento)) return;
  db.evolucao_complementos = [];
  db.agenda_bloqueios = [];
  db.horarios_atendimento = (db.users || []).filter((u) => u.role === 'PROFISSIONAL').flatMap((u) => [1, 2, 3, 4, 5].flatMap((dia_semana) => [
    { id: `hor-${u.id}-${dia_semana}-m`, profissional_id: u.id, dia_semana, inicio: '08:00', fim: '12:00', duracao: 60, online: true },
    { id: `hor-${u.id}-${dia_semana}-t`, profissional_id: u.id, dia_semana, inicio: '14:00', fim: '18:00', duracao: 60, online: false },
  ]));
}

const FORA = ['cancelado', 'faltou', 'concluido'];
/** Mesma regra de guard_agenda: só confere quando o horário, o profissional ou a situação passam a ocupar a agenda. */
function conferirAgenda(db, novo, antes, ator) {
  if (novo.encaixe || !novo.profissional_id || minutosDe(novo.horario) === null || novo.data < hojeISO() || FORA.includes(novo.status)) return;
  const igual = antes && ['data', 'horario', 'duracao'].every((c) => novo[c] === antes[c]) && Boolean(antes.encaixe) === Boolean(novo.encaixe) && !FORA.includes(antes.status)
    && (novo.profissional_id === antes.profissional_id || (!antes.profissional_id && novo.profissional_id === ator?.id));
  if (igual) return;
  const motivo = impedimento(dados(db), novo);
  if (motivo) {
    throw new Error(`${nomeDe(db, novo.profissional_id) || 'O profissional'} em ${paraData(novo.data).toLocaleDateString('pt-BR')}: ${motivo}. Escolha outro horário ou marque como encaixe.`);
  }
}

/** Regras de gravação destas tabelas, chamadas antes de salvar. `antes` é nulo em registro novo. */
export function regrasDaJornada(db, tabela, r, antes, ator) {
  if (tabela === 'agendamentos') conferirAgenda(db, r, antes, ator);
  if (tabela === 'evolucoes') {
    if (concluido(antes)) throw new Error('Atendimento concluído não pode ser alterado nem excluído. Registre um complemento.');
    r.concluido_em = null;
  }
  if (tabela === 'evolucao_complementos') {
    const e = db.evolucoes.find((x) => x.id === r.evolucao_id);
    if (antes || !concluido(e)) throw new Error('Só atendimento concluído recebe complemento, e complemento não se altera.');
    Object.assign(r, { paciente_id: e.paciente_id, autor_id: ator?.id, autor_nome: ator?.full_name });
  }
  if (['horarios_atendimento', 'agenda_bloqueios'].includes(tabela) && !tem(ator, 'pacientes.view_all') && r.profissional_id !== ator?.id) {
    throw new Error('Você só altera os próprios horários.');
  }
}

export function aoExcluirDaJornada(db, tabela, id) {
  if (tabela === 'evolucao_complementos') throw new Error('Complemento não é excluído.');
  if (tabela === 'evolucoes' && concluido(db.evolucoes.find((e) => e.id === id))) {
    throw new Error('Atendimento concluído não pode ser alterado nem excluído. Registre um complemento.');
  }
}

const novaConsulta = (db, campos, ator) => {
  const a = { id: novoId('age'), status: 'agendado', encaixe: false, origem: 'clinica', created_at: agora(), ...campos };
  conferirAgenda(db, a, null, ator);
  return a;
};

export function concluirAtendimento(db, { p_evolucao, p_retorno }, ator) {
  const e = db.evolucoes.find((x) => x.id === p_evolucao);
  if (!e || e.profissional_id !== ator?.id || !tem(ator, 'prontuarios.manage')) throw new Error('Só quem atendeu conclui o atendimento.');
  if (concluido(e)) throw new Error('Este atendimento já foi concluído.');
  if (!e.evolucao?.trim()) throw new Error('Descreva o atendimento antes de concluir.');
  const a = db.agendamentos.find((x) => x.id === e.agendamento_id);
  if (a && ['cancelado', 'faltou'].includes(a.status)) throw new Error('A consulta está cancelada ou com falta. Corrija na agenda antes de concluir.');
  // O retorno é conferido primeiro: se não der, nada muda.
  let retorno = null;
  if (p_retorno) {
    if (!p_retorno.data || p_retorno.data < hojeISO() || minutosDe(p_retorno.horario) === null) throw new Error('Escolha a data e o horário do retorno.');
    retorno = novaConsulta(db, {
      paciente_id: e.paciente_id, paciente_nome: e.paciente_nome, profissional_id: ator.id, profissional_nome: ator.full_name, tipo_consulta: 'retorno',
      duracao: 50, valor: a?.valor || 0, ...p_retorno, encaixe: Boolean(p_retorno.encaixe),
    }, ator);
  }
  let cobranca = null;
  if (a) {
    const antes = { ...a };
    Object.assign(a, { status: 'concluido', profissional_id: ator.id, profissional_nome: ator.full_name });
    sincronizarFila(db, a, antes);
    if (db.pagamentos.some((p) => p.agendamento_id === a.id && p.status !== 'cancelado')) cobranca = 'existente';
    else if (Number(a.valor) > 0) {
      const coberto = (db.contratos || []).some((c) => c.paciente_id === a.paciente_id && c.status === 'ativo' && Number(c.valor_mensal) > 0)
        || (db.contratos_pacote || []).some((c) => c.paciente_id === a.paciente_id && c.status === 'ativo');
      cobranca = coberto ? 'plano' : 'criada';
      if (!coberto) {
        db.pagamentos.unshift({
          id: novoId('pag'), agendamento_id: a.id, profissional_id: ator.id, profissional_nome: ator.full_name, paciente_id: a.paciente_id, paciente_nome: a.paciente_nome, valor: a.valor, valor_pago: 0, data_vencimento: a.data,
          status: 'pendente', tipo: 'consulta', descricao: `Consulta de ${paraData(a.data).toLocaleDateString('pt-BR')} com ${ator.full_name}`, created_at: agora(),
        });
      }
    }
  }
  if (retorno) db.agendamentos.unshift(retorno);
  Object.assign(e, { concluido_em: agora(), status: 'concluido', profissional_nome: ator.full_name, retorno_em: p_retorno?.data || e.retorno_em });
  return { cobranca, retorno: retorno?.id || null };
}

const EQUIPE = ['agenda.view', 'agenda.manage', 'agendamentos.view', 'agendamentos.manage'];
export const livresDaAgenda = (db, { p_profissional, p_de, p_ate, p_ignorar }, ator) => horariosLivres(dados(db), {
  profissional_id: p_profissional, de: p_de < hojeISO() ? hojeISO() : p_de, ate: p_ate, ignorar: p_ignorar, online: !EQUIPE.some((p) => tem(ator, p)),
});

export const profissionaisDoPortal = (db) => db.users.filter((u) => u.status !== 'inativo' && db.horarios_atendimento.some((h) => h.profissional_id === u.id && h.online))
  .map(({ id, full_name, especialidade }) => ({ id, full_name, especialidade }));

const minha = (db, id, ator, comPrazo) => {
  const a = db.agendamentos.find((x) => x.id === id);
  if (!a || !doPortal(db, a.paciente_id, ator)) throw new Error('Consulta não encontrada.');
  if (!emAberto(a)) throw new Error('Esta consulta não pode mais ser alterada.');
  if (comPrazo && !mudaPeloPortal(a)) throw new Error('Faltam menos de 24 horas. Fale com a clínica para mudar esta consulta.');
  return a;
};
const doPortal = (db, pacienteId, ator) => tem(ator, 'portal.agendamentos.view')
  && db.pacientes.find((p) => p.id === pacienteId && p.acesso_plataforma_ativo !== false && (p.usuario_id === ator.id || p.email?.toLowerCase() === ator.email?.toLowerCase()));
const mudar = (db, a, campos) => {
  const antes = { ...a };
  Object.assign(a, campos);
  sincronizarFila(db, a, antes);
};

export function agendarPeloPortal(db, { p_paciente, p_profissional, p_data, p_horario, p_motivo, p_remarcar }, ator) {
  const atual = p_remarcar ? minha(db, p_remarcar, ator, true) : null;
  const paciente = doPortal(db, atual?.paciente_id || p_paciente, ator);
  if (!paciente) throw new Error('Você não pode agendar para este paciente.');
  const profissional_id = atual?.profissional_id || p_profissional;
  const vaga = livresDaAgenda(db, { p_profissional: profissional_id, p_de: p_data, p_ate: p_data, p_ignorar: p_remarcar }, { permissions: [] }).find((l) => l.horario === p_horario);
  if (!vaga) throw new Error('Este horário não está mais livre. Escolha outro.');
  const motivo = p_motivo?.trim().slice(0, 500) || null;
  if (atual) {
    mudar(db, atual, { data: p_data, horario: p_horario, duracao: vaga.duracao, status: 'agendado', encaixe: false, lembrete_em: null, motivo: motivo || atual.motivo });
    return atual.id;
  }
  if (db.agendamentos.filter((a) => a.paciente_id === paciente.id && a.origem === 'online' && emAberto(a)).length >= 3) {
    throw new Error('Você já tem 3 consultas marcadas pelo portal. Fale com a clínica para marcar mais.');
  }
  const conhecido = db.agendamentos.some((a) => a.paciente_id === paciente.id && a.profissional_id === profissional_id && a.status === 'concluido');
  const a = novaConsulta(db, {
    paciente_id: paciente.id, paciente_nome: nomeDoPaciente(paciente), profissional_id, profissional_nome: nomeDe(db, profissional_id), data: p_data, horario: p_horario,
    duracao: vaga.duracao, tipo_consulta: conhecido ? 'retorno' : 'primeira_vez', valor: paciente.valor_sessao || 0, origem: 'online', motivo,
  }, ator);
  db.agendamentos.unshift(a);
  // Escolher o profissional dá a ele acesso ao prontuário, como quando a recepção agenda.
  vincularAtendimento(db, 'agendamentos', a, null, { ...ator, permissions: ['pacientes.view_all'] });
  return a.id;
}
export const confirmarPeloPortal = (db, { p_agendamento }, ator) => mudar(db, minha(db, p_agendamento, ator, false), { status: 'confirmado' });
export const cancelarPeloPortal = (db, { p_agendamento, p_motivo }, ator) =>
  mudar(db, minha(db, p_agendamento, ator, true), { status: 'cancelado', cancelado_motivo: `Cancelado pelo paciente no portal. ${p_motivo?.trim() || ''}` });

/** O paciente não vê rascunho nem documento que o profissional não liberou. */
export function filtrarPortal(tabela, linhas, ator) {
  if (!tem(ator, 'portal.prontuario.view') || tem(ator, 'prontuarios.view')) return linhas;
  if (tabela === 'evolucoes') return linhas.filter((e) => e.status !== 'rascunho');
  if (tabela === 'documentos_clinicos') return linhas.filter((d) => d.liberado_em && !d.cancelado_em);
  return linhas;
}
