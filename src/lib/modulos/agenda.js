import { addDays } from 'date-fns';
import { paraData, paraISO } from '../datas.js';

/** Horários de atendimento, conflito e portal. Quem garante as regras é guard_agenda e portal_* em supabase/schema.sql. */
export const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/** Minutos desde a meia-noite; nulo quando o texto não é um horário. */
export const minutosDe = (texto) => {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(texto || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const texto = (minutos) => `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
const cruza = (inicioA, fimA, inicioB, fimB) => inicioA < fimB && inicioB < fimA;

/** Outro período do mesmo dia da semana que cruza com este. */
export const horarioSeSobrepoe = (periodos, novo) => periodos.some((p) => p.id !== novo.id && p.dia_semana === novo.dia_semana
  && cruza(minutosDe(novo.inicio), minutosDe(novo.fim), minutosDe(p.inicio), minutosDe(p.fim)));

/** Consultas do mesmo profissional que ocupam o período. Cancelada e falta não ocupam. */
export function consultasNoHorario(agendamentos, { profissional_id, data, horario, duracao, id }) {
  const inicio = minutosDe(horario);
  if (!profissional_id || inicio === null) return [];
  return agendamentos.filter((a) => {
    const deles = minutosDe(a.horario);
    return a.id !== id && a.profissional_id === profissional_id && a.data === data && deles !== null && !['cancelado', 'faltou'].includes(a.status)
      && cruza(inicio, inicio + (duracao || 1), deles, deles + (a.duracao || 1));
  });
}

/** Por que o profissional não pode atender neste horário; nulo = pode. */
export function impedimento({ agendamentos = [], bloqueios = [] }, consulta) {
  const ocupa = consultasNoHorario(agendamentos, consulta)
    .find((a) => !consulta.agendamento_serie_id || a.agendamento_serie_id !== consulta.agendamento_serie_id);
  if (ocupa) return `já tem consulta às ${ocupa.horario}`;
  const inicio = minutosDe(consulta.horario);
  const bloqueio = bloqueios.find((b) => (!b.profissional_id || b.profissional_id === consulta.profissional_id) && consulta.data >= b.inicio && consulta.data <= b.fim
    && (!b.hora_inicio || cruza(inicio, inicio + (consulta.duracao || 1), minutosDe(b.hora_inicio), minutosDe(b.hora_fim))));
  return bloqueio ? `não atende: ${bloqueio.motivo}` : null;
}

/** Horários livres entre duas datas, só a partir de agora. No portal, só os liberados e com 2 horas de antecedência. */
export function horariosLivres({ grade = [], agendamentos, bloqueios }, { profissional_id, de, ate, ignorar, online = false, agora = new Date() }) {
  const livres = [];
  const minimo = new Date(agora.getTime() + (online ? 2 * 3600000 : 0));
  for (let dia = paraData(de), n = 0; paraISO(dia) <= ate && n < 63; dia = addDays(dia, 1), n += 1) {
    const data = paraISO(dia);
    const vistos = new Set();
    grade.filter((g) => g.profissional_id === profissional_id && g.dia_semana === dia.getDay() && (g.online || !online)).forEach((g) => {
      for (let m = minutosDe(g.inicio); m + g.duracao <= minutosDe(g.fim); m += g.duracao) {
        const horario = texto(m);
        if (vistos.has(horario) || paraData(`${data}T${horario}:00`) <= minimo
          || impedimento({ agendamentos, bloqueios }, { profissional_id, data, horario, duracao: g.duracao, id: ignorar })) continue;
        vistos.add(horario);
        livres.push({ data, horario, duracao: g.duracao });
      }
    });
  }
  return livres.sort((a, b) => `${a.data}${a.horario}`.localeCompare(`${b.data}${b.horario}`));
}

const quando = (a) => paraData(`${a.data}T${minutosDe(a.horario) === null ? '00:00' : texto(minutosDe(a.horario))}:00`);
/** Consulta em aberto: o paciente ainda pode confirmar. */
export const emAberto = (a, agora = new Date()) => ['agendado', 'confirmado'].includes(a.status) && a.data >= paraISO(agora);
/** Remarcar e cancelar pelo portal, só até 24 horas antes. */
export const mudaPeloPortal = (a, agora = new Date()) => emAberto(a, agora) && quando(a) - agora >= 24 * 3600000;

/** Texto do lembrete: nada sobre o motivo da consulta, porque outra pessoa pode ler o aparelho. */
export const textoDoLembrete = (a, empresa) => [
  `Olá, ${(a.paciente_nome || '').trim().split(/\s+/)[0]}!`,
  `Lembramos da sua consulta ${a.profissional_nome ? `com ${a.profissional_nome} ` : ''}em ${paraData(a.data).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}, às ${a.horario}${empresa ? `, na ${empresa}` : ''}.`,
  'Responda SIM para confirmar ou avise se não puder vir.',
].join(' ');

/** Endereço do WhatsApp com a mensagem pronta; nulo sem telefone válido. Quem envia é a pessoa, no aplicativo. */
export function linkDoWhatsApp(telefone, mensagem) {
  const digitos = String(telefone || '').replace(/\D/g, '').replace(/^0+/, '');
  const numero = digitos.length === 10 || digitos.length === 11 ? `55${digitos}` : digitos;
  return /^55\d{10,11}$/.test(numero) ? `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}` : null;
}
