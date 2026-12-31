import { addMonths, startOfMonth } from 'date-fns';
import { diasAte, hojeISO, paraData, paraISO } from '../datas.js';

/** Contas em centavos: soma de decimais em ponto flutuante erra na conferência de saldo. */
export const centavos = (v) => Math.round((Number(v) || 0) * 100);
const somar = (lista, f) => lista.reduce((total, x) => total + centavos(f(x)), 0) / 100;
export const moeda = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const CLASSES = {
  RECEITA: 'Receita', DEDUCAO: 'Dedução da receita', CUSTO: 'Custo do atendimento', DESPESA: 'Despesa operacional',
  DEPRECIACAO: 'Depreciação', FINANCEIRO: 'Resultado financeiro', IMPOSTO: 'Imposto sobre o lucro', FORA: 'Fora da DRE',
};

/** Situação calculada a partir das baixas do título. */
export function situacaoDoTitulo(titulo, baixas) {
  const dele = baixas.filter((b) => b.titulo_id === titulo.id);
  const baixado = somar(dele, (b) => Number(b.valor) + Number(b.desconto || 0));
  const saldo = titulo.cancelado ? 0 : (centavos(titulo.valor) - centavos(baixado)) / 100;
  let status = 'aberto';
  if (titulo.cancelado) status = 'cancelado';
  else if (saldo <= 0) status = 'pago';
  else if (diasAte(titulo.vencimento) < 0) status = 'vencido';
  else if (baixado > 0) status = 'parcial';
  return { status, saldo, baixado, baixas: dele };
}

/** Divide o valor em parcelas mensais; os centavos que sobram ficam na última. */
export function gerarParcelas({ parcelas, valor, vencimento, ...resto }) {
  const total = Math.min(120, Math.max(1, Math.trunc(Number(parcelas) || 1)));
  const cada = Math.floor(centavos(valor) / total);
  if (cada < 1) throw new Error('O valor é pequeno demais para tantas parcelas.');
  return Array.from({ length: total }, (_, i) => ({
    ...resto,
    parcela: i + 1,
    parcelas: total,
    valor: (i === total - 1 ? centavos(valor) - cada * (total - 1) : cada) / 100,
    vencimento: paraISO(addMonths(paraData(vencimento), i)),
  }));
}

/** Títulos que faltam gerar no mês (AAAA-MM) a partir das despesas recorrentes. */
export function recorrentesDoMes(recorrentes, titulos, competencia) {
  const [ano, mes] = competencia.split('-').map(Number);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  return recorrentes
    .filter((r) => r.ativa && r.inicio.slice(0, 7) <= competencia && (!r.fim || r.fim.slice(0, 7) >= competencia))
    .filter((r) => !titulos.some((t) => t.recorrente_id === r.id && t.competencia === competencia))
    .map((r) => ({
      lado: 'PAGAR', descricao: r.descricao, empresa_id: r.empresa_id, plano_conta_id: r.plano_conta_id,
      centro_custo_id: r.centro_custo_id, valor: r.valor, recorrente_id: r.id, competencia,
      emissao: `${competencia}-01`,
      vencimento: `${competencia}-${String(Math.min(r.dia_vencimento, ultimoDia)).padStart(2, '0')}`,
    }));
}

const sinal = (lado) => (lado === 'RECEBER' ? 1 : -1);
const caixaDaBaixa = (b) => (centavos(b.valor) + centavos(b.juros)) / 100;

/** Saldo por conta: inicial + baixas + movimentos (transferência sai de uma e entra na outra). */
export function saldosPorConta(contas, titulos, baixas, movimentos) {
  const lado = new Map(titulos.map((t) => [t.id, t.lado]));
  return new Map(contas.map((c) => [c.id, somar([
    { v: c.saldo_inicial },
    ...baixas.filter((b) => b.conta_bancaria_id === c.id).map((b) => ({ v: sinal(lado.get(b.titulo_id)) * caixaDaBaixa(b) })),
    ...movimentos.filter((m) => m.conta_bancaria_id === c.id).map((m) => ({ v: m.tipo === 'entrada' ? m.valor : -m.valor })),
    ...movimentos.filter((m) => m.conta_destino_id === c.id).map((m) => ({ v: m.valor })),
  ], (x) => x.v)]));
}

/**
 * Valores por conta do plano e mês (0 a 11), com sinal: receita positiva, gasto negativo.
 * competencia = quando o valor é devido (emissão; vencimento na mensalidade do paciente).
 * caixa = quando o dinheiro entrou ou saiu.
 */
export function realizadoPorConta({ ano, regime, titulos, baixas, movimentos, pagamentos }) {
  const mapa = new Map();
  const lancar = (conta, dia, valor) => {
    if (!conta || !dia || Number(dia.slice(0, 4)) !== ano) return;
    if (!mapa.has(conta)) mapa.set(conta, Array(12).fill(0));
    const meses = mapa.get(conta);
    const mes = Number(dia.slice(5, 7)) - 1;
    meses[mes] = (centavos(meses[mes]) + centavos(valor)) / 100;
  };
  const porId = new Map(titulos.map((t) => [t.id, t]));
  if (regime === 'caixa') {
    baixas.forEach((b) => {
      const t = porId.get(b.titulo_id);
      if (t) lancar(t.plano_conta_id, b.data, sinal(t.lado) * caixaDaBaixa(b));
    });
    pagamentos.filter((p) => ['pago', 'parcial'].includes(p.status)).forEach((p) =>
      lancar('PACIENTES', p.data_pagamento, p.status === 'pago' ? p.valor_pago || p.valor : p.valor_pago));
  } else {
    titulos.filter((t) => !t.cancelado).forEach((t) => lancar(t.plano_conta_id, t.emissao, sinal(t.lado) * t.valor));
    pagamentos.filter((p) => p.status !== 'cancelado').forEach((p) => lancar('PACIENTES', p.data_vencimento || p.data_pagamento, p.valor));
  }
  movimentos.filter((m) => m.tipo !== 'transferencia').forEach((m) =>
    lancar(m.plano_conta_id, m.data, m.tipo === 'entrada' ? m.valor : -m.valor));
  return mapa;
}

const LINHAS_DRE = [
  ['RECEITA', 'Receita bruta'], ['DEDUCAO', 'Deduções'], ['=', 'Receita líquida'], ['CUSTO', 'Custos do atendimento'],
  ['=', 'Lucro bruto'], ['DESPESA', 'Despesas operacionais'], ['=', 'EBITDA'], ['DEPRECIACAO', 'Depreciação'],
  ['FINANCEIRO', 'Resultado financeiro'], ['=', 'Resultado antes do imposto'], ['IMPOSTO', 'Imposto sobre o lucro'],
  ['=', 'Resultado do período'],
];
const somarMeses = (a, b) => a.map((v, i) => (centavos(v) + centavos(b[i])) / 100);
const zeros = () => Array(12).fill(0);
export const total = (meses) => somar(meses, (v) => v);

export function montarDre(plano, realizado) {
  let acumulado = zeros();
  return LINHAS_DRE.map(([classe, rotulo]) => {
    if (classe === '=') return { rotulo, meses: acumulado, subtotal: true };
    const contas = plano.filter((c) => c.classe === classe && realizado.has(c.id))
      .map((c) => ({ id: c.id, rotulo: `${c.codigo} ${c.nome}`, meses: realizado.get(c.id) }));
    if (classe === 'RECEITA' && realizado.has('PACIENTES')) {
      contas.unshift({ id: 'PACIENTES', rotulo: 'Mensalidades e consultas de pacientes', meses: realizado.get('PACIENTES') });
    }
    const meses = contas.reduce((s, c) => somarMeses(s, c.meses), zeros());
    acumulado = somarMeses(acumulado, meses);
    return { rotulo, meses, contas };
  });
}

/** Projeção mensal a partir de hoje. Vencidos em aberto entram no mês atual. */
export function projetarCaixa({ saldoInicial, titulos, baixas, pagamentos, meses = 6 }) {
  const atual = hojeISO().slice(0, 7);
  const linhas = Array.from({ length: meses }, (_, i) => ({
    mes: paraISO(addMonths(startOfMonth(new Date()), i)).slice(0, 7), entradas: 0, saidas: 0,
  }));
  const lancar = (dia, valor) => {
    if (!dia) return;
    const linha = linhas.find((l) => l.mes === (dia.slice(0, 7) < atual ? atual : dia.slice(0, 7)));
    if (!linha) return;
    const campo = valor >= 0 ? 'entradas' : 'saidas';
    linha[campo] = (centavos(linha[campo]) + Math.abs(centavos(valor))) / 100;
  };
  titulos.forEach((t) => lancar(t.vencimento, sinal(t.lado) * situacaoDoTitulo(t, baixas).saldo));
  pagamentos.filter((p) => !['pago', 'cancelado'].includes(p.status))
    .forEach((p) => lancar(p.data_vencimento, Number(p.valor || 0) - Number(p.valor_pago || 0)));
  let saldo = centavos(saldoInicial);
  return linhas.map((l) => {
    const inicial = saldo / 100;
    saldo += centavos(l.entradas) - centavos(l.saidas);
    return { ...l, inicial, final: saldo / 100 };
  });
}
