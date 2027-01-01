import { vencida } from '../datas.js';

const limpo = (v) => String(v || '').replace(/[\s./-]/g, '').toUpperCase();
const CPF = /^\d{11}$/;
/** CNPJ alfanumérico (IN RFB 2.229/2024): letras e números nas 12 primeiras posições; os dígitos seguem numéricos. */
const CNPJ = /^[0-9A-Z]{12}\d{2}$/;
/** Cada caractere vale o código ASCII menos 48: '0' a '9' valem 0 a 9 e 'A' vale 17. */
const digito = (base, pesos) => {
  const resto = pesos.reduce((s, p, i) => s + p * (base.charCodeAt(i) - 48), 0) % 11;
  return resto < 2 ? 0 : 11 - resto;
};

/** Confere os dígitos verificadores de CPF (11) ou CNPJ (14, numérico ou alfanumérico). */
export function documentoValido(valor, classificacao) {
  const d = limpo(valor);
  const cpf = classificacao === 'PF';
  if (!(cpf ? CPF : CNPJ).test(d) || /^(.)\1+$/.test(d)) return false;
  const n = d.length;
  const pesos = cpf ? [11, 10, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  return digito(d, pesos.slice(1)) === Number(d[n - 2]) && digito(d, pesos) === Number(d[n - 1]);
}

export function formatarDocumento(valor) {
  const d = limpo(valor);
  if (CNPJ.test(d)) return d.replace(/^(..)(...)(...)(....)(..)$/, '$1.$2.$3/$4-$5');
  if (CPF.test(d)) return d.replace(/^(...)(...)(...)(..)$/, '$1.$2.$3-$4');
  return valor || '';
}

export const CICLOS = { mensal: 'Mensal', trimestral: 'Trimestral', semestral: 'Semestral', anual: 'Anual' };
export const MESES_DO_CICLO = { mensal: 1, trimestral: 3, semestral: 6, anual: 12 };
/** Quanto a assinatura rende por mês. */
export const receitaMensal = (e) => (Number(e.valor) || 0) / (MESES_DO_CICLO[e.ciclo] || 1);
export const EVENTOS = {
  contratacao: 'Contratação', alteracao: 'Alteração', renovacao: 'Renovação', cancelamento: 'Cancelamento', suspensao: 'Suspensão', reativacao: 'Reativação',
  arquivamento: 'Arquivamento', restauracao: 'Restauração',
  cobranca_pagar: 'Pagamento registrado', cobranca_isentar: 'Cobrança isenta', cobranca_reabrir: 'Cobrança reaberta',
};
/** Situação de uma cobrança. `dias` = dias até o vencimento. */
export const situacaoDaCobranca = (c, dias) => {
  if (c.isenta) return { cor: 'cinza', texto: 'Isenta' };
  if (c.pago_em) return { cor: 'verde', texto: 'Paga' };
  return dias < 0 ? { cor: 'vermelho', texto: 'Em atraso' } : { cor: 'azul', texto: 'A vencer' };
};
/** Situação da assinatura do CliniCare: { cor, texto }. `dias` = dias até o fim da validade. */
export const situacaoDaAssinatura = (dias) => {
  if (dias < 0) return { cor: 'vermelho', texto: 'Vencida' };
  if (dias === 0) return { cor: 'amarelo', texto: 'Vence hoje' };
  if (dias <= 90) return { cor: 'amarelo', texto: dias === 1 ? 'Vence amanhã' : `Vence em ${dias} dias` };
  return { cor: 'verde', texto: 'Em dia' };
};
/** Mesma regra de assinatura_em_dia (schema.sql): a empresa precisa estar ativa e com assinatura dentro da validade. */
export const temAcesso = (e) => e.status === 'ativa' && Boolean(e.fim) && !vencida(e.fim);
/** 90, 60 e 30 dias antes; depois, toda semana e no último dia. */
const MARCOS = [0, 2, 9, 16, 23, 30, 60, 90];
/** Aviso em vigor: o último marco alcançado. Nulo antes dos 90 dias e depois de vencer. */
export const marcoDoAviso = (dias) => (dias >= 0 ? MARCOS.find((m) => dias <= m) ?? null : null);

/** Documento obrigatório e válido, já formatado. */
export function conferirDocumento(valor) {
  if (!documentoValido(valor, 'PJ') && !documentoValido(valor, 'PF')) throw new Error('Confira o CNPJ ou CPF: o número não é válido.');
  return formatarDocumento(valor);
}

export const TIPOS_EMPRESA = ['Fornecedor', 'Convênio', 'Cliente', 'Parceiro', 'Laboratório', 'Prestador de serviço'];
export const CANAIS = { ligacao: 'Ligação', reuniao: 'Reunião', email: 'E-mail', whatsapp: 'WhatsApp', visita: 'Visita', outro: 'Outro' };
