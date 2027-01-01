import { paraData, paraISO } from '../datas.js';
import { fichaEmTexto } from './especialidades.js';
import { nomeDoPaciente } from './nome-paciente.js';

/** Registro do atendimento e relatórios. Quem garante as regras é concluir_atendimento e guard_evolucoes em supabase/schema.sql. */
export const RASCUNHO = 'rascunho';
export const concluido = (e) => Boolean(e?.concluido_em);
/** Rascunho esquecido ou registro antigo que ainda não foi concluído? Só o rascunho pede ação. */
export const emAbertoRegistro = (e) => e.status === RASCUNHO && !concluido(e);

const ALERTAS = { alergias: 'Alergias', medicamentos_uso: 'Medicamentos em uso', doencas_preexistentes: 'Doenças preexistentes' };
const NEGATIVA = /^(n[ãa]o|nega|nenhum|nenhuma|nada|sem|-)\b[^,;]*$/i;
/** O que o profissional precisa ver antes de atender, da anamnese mais recente que tem o dado. */
export function alertasDoPaciente(anamneses) {
  const recentes = [...anamneses].sort((a, b) => String(b.data_anamnese || '').localeCompare(String(a.data_anamnese || '')));
  return Object.entries(ALERTAS).flatMap(([campo, rotulo]) => {
    const valor = recentes.find((a) => a[campo]?.trim())?.[campo].trim();
    return valor ? [{ campo, rotulo, valor, atencao: campo === 'alergias' && !NEGATIVA.test(valor) }] : [];
  });
}

const dia = (v) => (v ? paraData(String(v).slice(0, 10)).toLocaleDateString('pt-BR') : '');

/** Texto do relatório do paciente no período: só atendimentos já registrados, do mais antigo para o mais novo. */
export function relatorioDoPeriodo({ paciente, evolucoes, complementos = [], de, ate }) {
  const linhas = evolucoes
    .filter((e) => e.status !== RASCUNHO && String(e.data_atendimento) >= de && String(e.data_atendimento).slice(0, 10) <= ate)
    .sort((a, b) => `${a.data_atendimento}${a.hora_atendimento || ''}`.localeCompare(`${b.data_atendimento}${b.hora_atendimento || ''}`));
  const blocos = linhas.map((e) => [
    `${dia(e.data_atendimento)} - ${e.profissional_nome || 'Profissional não informado'}`,
    e.queixa && `Queixa: ${e.queixa}`,
    e.evolucao && `Atendimento: ${e.evolucao}`,
    fichaEmTexto(e.ficha).replaceAll('**', ''),
    e.conduta && `Conduta: ${e.conduta}`,
    ...complementos.filter((c) => c.evolucao_id === e.id).map((c) => `Complemento de ${c.autor_nome} em ${dia(paraISO(new Date(c.created_at)))}: ${c.texto}`),
  ].filter(Boolean).join('\n'));
  return {
    total: linhas.length,
    texto: [
      `Paciente: ${nomeDoPaciente(paciente)}${paciente.data_nascimento ? `, nascimento em ${dia(paciente.data_nascimento)}` : ''}.`,
      `Período: ${dia(de)} a ${dia(ate)}. Atendimentos: ${linhas.length}.`,
      ...blocos,
      'Conclusão: ',
    ].join('\n\n'),
  };
}

const contar = (lista, status) => lista.filter((a) => a.status === status).length;
const percentual = (parte, total) => (total ? Math.round((parte / total) * 100) : 0);

/** Números do período. Falta é medida sobre as consultas que chegaram ao dia (atendidas + faltas). */
export function resumoDosAtendimentos({ agendamentos, evolucoes, de, ate, profissional = '', hoje = paraISO(new Date()) }) {
  const deQuem = (x) => !profissional || x.profissional_id === profissional;
  const noPeriodo = agendamentos.filter((a) => deQuem(a) && a.data >= de && a.data <= ate);
  const atendidos = noPeriodo.filter((a) => a.status === 'concluido');
  const linha = (lista) => {
    const feitos = contar(lista, 'concluido');
    const faltas = contar(lista, 'faltou');
    return { atendimentos: feitos, faltas, cancelados: contar(lista, 'cancelado'), taxa: percentual(faltas, feitos + faltas) };
  };
  const porProfissional = [...new Set(noPeriodo.map((a) => a.profissional_id || ''))].map((id) => {
    const lista = noPeriodo.filter((a) => (a.profissional_id || '') === id);
    return { id: id || 'sem', nome: lista[0].profissional_nome || 'Qualquer profissional', ...linha(lista) };
  }).sort((a, b) => b.atendimentos - a.atendimentos || a.nome.localeCompare(b.nome));

  // Quem foi atendido no período e não tem nada marcado daqui para a frente.
  const comFuturo = new Set(agendamentos.filter((a) => a.data >= hoje && ['agendado', 'confirmado', 'em_atendimento'].includes(a.status)).map((a) => a.paciente_id));
  const ultimos = new Map();
  atendidos.forEach((a) => { if (!ultimos.has(a.paciente_id) || ultimos.get(a.paciente_id).data < a.data) ultimos.set(a.paciente_id, a); });
  return {
    ...linha(noPeriodo),
    pacientes: ultimos.size,
    online: noPeriodo.filter((a) => a.origem === 'online').length,
    porProfissional,
    semRetorno: [...ultimos.values()].filter((a) => a.paciente_id && !comFuturo.has(a.paciente_id)).sort((a, b) => a.data.localeCompare(b.data)),
    emAberto: evolucoes.filter((e) => deQuem(e) && emAbertoRegistro(e)).sort((a, b) => String(a.data_atendimento).localeCompare(String(b.data_atendimento))),
  };
}
