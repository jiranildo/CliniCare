import { addDays, addMonths, differenceInCalendarDays, format, getDaysInMonth, isValid, parseISO } from 'date-fns';

/**
 * Datas de calendário (nascimento, vencimento, atendimento…) chegam como 'AAAA-MM-DD'.
 * `new Date('AAAA-MM-DD')` lê isso como meia-noite em UTC, que no Brasil ainda é o dia
 * anterior; e `toISOString()` devolve o dia em UTC, que à noite já é amanhã.
 * Use estas funções em vez dos dois.
 */
const SO_DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Data de calendário vira meia-noite local; data com hora continua sendo o instante exato. */
export const paraData = (valor) =>
  typeof valor === 'string' && SO_DATA.test(valor) ? parseISO(valor) : new Date(valor);

/** Dia local no formato 'AAAA-MM-DD', ou '' se a data for inválida. */
export const paraISO = (data) => (isValid(data) ? format(data, 'yyyy-MM-dd') : '');

export const hojeISO = () => paraISO(new Date());

/** Dias de calendário até a data: 0 é hoje, negativo já passou, NaN sem data válida. */
export const diasAte = (valor) =>
  valor ? differenceInCalendarDays(paraData(valor), new Date()) : NaN;

/** Só está vencido a partir do dia seguinte ao vencimento. */
export const vencida = (valor) => diasAte(valor) < 0;

/** Vencimento no mês atual; dia 31 em mês mais curto cai no último dia, não no mês seguinte. */
export const vencimentoNesteMes = (dia) => {
  const hoje = new Date();
  const diaValido = Math.min(Number(dia) || 10, getDaysInMonth(hoje));
  return paraISO(new Date(hoje.getFullYear(), hoje.getMonth(), diaValido));
};

const PASSOS = {
  diaria: (inicio, i) => addDays(inicio, i),
  semanal: (inicio, i) => addDays(inicio, 7 * i),
  quinzenal: (inicio, i) => addDays(inicio, 14 * i),
  mensal: (inicio, i) => addMonths(inicio, i),
};

/**
 * Datas de uma série, até `quantidade` ou até o dia `ate` (inclusive).
 * Calcula sempre a partir da primeira: somando mês a mês, o dia 31 viraria 28 para sempre.
 */
export const datasRecorrentes = (inicio, tipo, quantidade, ate) => {
  const passo = PASSOS[tipo] || ((data) => data);
  return Array.from({ length: quantidade }, (_, i) => paraISO(passo(paraData(inicio), i)))
    .filter((data) => !ate || data <= ate);
};
