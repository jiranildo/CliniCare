import { paraData } from '../datas.js';
import { documentoValido } from './empresas.js';
import { centavos, moeda } from './financas.js';

/** Recibo, cobrança e repasse. Mesmas contas de valor_recebido, recibo_emitir e repasse_fechar em supabase/schema.sql. */
export const FORMAS = {
  dinheiro: 'Dinheiro', cartao_credito: 'Cartão de crédito', cartao_debito: 'Cartão de débito', pix: 'PIX',
  transferencia: 'Transferência', cheque: 'Cheque', convenio: 'Convênio', boleto: 'Boleto',
};
const dia = (v) => paraData(v).toLocaleDateString('pt-BR');
const digitos = (v) => String(v || '').replace(/\D/g, '');

/** Quanto já entrou de um pagamento. */
export function valorRecebido(p) {
  if (p.status === 'pago') return Number(p.valor_pago) || Number(p.valor) || 0;
  return p.status === 'parcial' ? Number(p.valor_pago) || 0 : 0;
}
export const emAbertoDe = (p) => (['pago', 'cancelado'].includes(p.status) ? 0 : Math.max(0, centavos(p.valor) - centavos(p.valor_pago)) / 100);

/** Parte paga que ainda não tem recibo: pagamento parcial completado depois ganha um segundo recibo. */
export const semRecibo = (p, recibos) => (centavos(valorRecebido(p))
  - recibos.filter((r) => r.pagamento_id === p.id && !r.cancelado_em).reduce((s, r) => s + centavos(r.valor), 0)) / 100;

/** Quem paga pelo paciente, conforme o cadastro. */
export function pagadorDe(paciente = {}) {
  const proprio = { nome: paciente.nome_completo, documento: paciente.cpf, telefone: paciente.telefone, email: paciente.email, proprio: true };
  const de = (tipo) => ({
    nome: paciente[`nome_responsavel_${tipo}`], documento: paciente[`cpf_responsavel_${tipo}`],
    telefone: paciente[`telefone_responsavel_${tipo}`], email: paciente[`email_responsavel_${tipo}`], proprio: false,
  });
  if (paciente.responsavel_financeiro_tipo === 'proprio_paciente') return proprio;
  const outro = de(paciente.responsavel_financeiro_tipo === 'responsavel_legal' ? 'legal' : 'financeiro');
  return outro.nome ? outro : proprio;
}

/** Mensagem de cobrança: só o primeiro nome e o valor, sem o serviço, porque outra pessoa pode ler o aparelho. */
export function textoDaCobranca({ paciente, pagador, valor, vencimento, empresa, chavePix, atrasado }) {
  const primeiro = (n) => String(n || '').trim().split(/\s+/)[0];
  return [
    `Olá, ${primeiro(pagador.nome)}! Aqui é da ${empresa || 'clínica'}.`,
    `${atrasado ? 'Consta em aberto o' : 'Lembramos do'} pagamento de ${moeda(valor).replace(/\s/g, ' ')}${pagador.proprio ? '' : `, referente a ${primeiro(paciente)}`}${vencimento ? `, com vencimento em ${dia(vencimento)}` : ''}.`,
    chavePix ? `Chave PIX: ${chavePix}` : '',
    'Se já pagou, desconsidere esta mensagem. Obrigado!',
  ].filter(Boolean).join('\n');
}

const ATE_19 = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CENTENAS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
function ate999(n) {
  if (n === 100) return 'cem';
  const resto = n % 100;
  const dezena = resto < 20 ? ATE_19[resto] : [DEZENAS[Math.floor(resto / 10)], ATE_19[resto % 10]].filter(Boolean).join(' e ');
  return [CENTENAS[Math.floor(n / 100)], dezena].filter(Boolean).join(' e ');
}
function inteiro(n) {
  const milhoes = Math.floor(n / 1e6);
  const mil = Math.floor(n / 1000) % 1000;
  const resto = n % 1000;
  const partes = [];
  if (milhoes) partes.push(`${ate999(milhoes)} ${milhoes === 1 ? 'milhão' : 'milhões'}`);
  if (mil) partes.push(mil === 1 ? 'mil' : `${ate999(mil)} mil`);
  if (resto) partes.push(ate999(resto));
  // "mil e cem", "mil e vinte", mas "mil duzentos e dez".
  const ultimo = resto || mil;
  const liga = partes.length > 1 && (ultimo <= 100 || ultimo % 100 === 0);
  return liga ? `${partes.slice(0, -1).join(' ')} e ${partes.at(-1)}` : partes.join(' ');
}
/** 1234.5 → "mil duzentos e trinta e quatro reais e cinquenta centavos". */
export function porExtenso(valor) {
  const total = centavos(valor);
  const reais = Math.floor(total / 100);
  const cents = total % 100;
  return [
    reais && `${inteiro(reais)} ${reais === 1 ? 'real' : `${reais % 1e6 === 0 ? 'de ' : ''}reais`}`,
    cents && `${ate999(cents)} ${cents === 1 ? 'centavo' : 'centavos'}`,
  ].filter(Boolean).join(' e ') || 'zero real';
}

export const textoDaRegra = (r) => (r.tipo === 'fixo' ? `${moeda(r.valor)} por pagamento` : `${Number(r.valor).toLocaleString('pt-BR')}% do recebido`);
/** O percentual entra em centésimos para a conta ser toda em inteiros, com o mesmo arredondamento do banco. */
export const valorDoRepasse = (regra, recebido) => (regra.tipo === 'fixo'
  ? Math.min(centavos(regra.valor), centavos(recebido))
  : Math.round((centavos(recebido) * centavos(regra.valor)) / 10000)) / 100;

/**
 * Pagamentos quitados no período e ainda sem repasse, por profissional. O grupo sem id reúne os que não têm profissional.
 * `anteriores`: quitados antes do período que também não foram repassados.
 */
export function repassesEmAberto({ pagamentos, itens, regras, de, ate }) {
  const feitos = new Set(itens.filter((i) => i.ativo).map((i) => i.pagamento_id));
  const grupos = new Map();
  pagamentos.forEach((p) => {
    const recebido = valorRecebido(p);
    if (p.status !== 'pago' || !p.data_pagamento || recebido <= 0 || feitos.has(p.id) || p.data_pagamento > ate) return;
    const id = p.profissional_id || null;
    if (!grupos.has(id)) grupos.set(id, { id, nome: p.profissional_nome, regra: regras.find((r) => r.profissional_id === id), linhas: [], anteriores: 0 });
    const g = grupos.get(id);
    g.nome ||= p.profissional_nome;
    if (p.data_pagamento < de) g.anteriores += 1;
    else g.linhas.push({ ...p, recebido, repasse: g.regra ? valorDoRepasse(g.regra, recebido) : null });
  });
  const soma = (linhas, campo) => linhas.reduce((s, l) => s + centavos(l[campo]), 0) / 100;
  return [...grupos.values()].map((g) => ({ ...g, recebido: soma(g.linhas, 'recebido'), total: soma(g.linhas, 'repasse') }))
    .sort((a, b) => Number(!a.id) - Number(!b.id) || String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
}

// Códigos do manual do Receita Saúde (versão 2.1), pergunta 24.
export const OCUPACOES = { 225: 'Médico', 226: 'Odontólogo', 230: 'Fonoaudiólogo', 231: 'Fisioterapeuta', 232: 'Terapeuta ocupacional', 255: 'Psicólogo' };
const PISTAS = [[/fono/i, '230'], [/fisio/i, '231'], [/psic[oó]l/i, '255'], [/odont|dentist/i, '226'], [/ocupacional/i, '232'], [/m[eé]dic|psiquiatr/i, '225']];
export const ocupacaoDe = (especialidade) => PISTAS.find(([p]) => p.test(especialidade || ''))?.[1] || '';
const LIMITE_DO_LOTE = 1000;

/**
 * Arquivo de emissão em lote do Receita Saúde, para importar no Carnê-Leão Web.
 * Devolve o texto, os recibos que entraram e os que ficaram fora, com o motivo.
 */
export function arquivoReceitaSaude({ recibos, ocupacao, cpf, registro = '' }) {
  const fora = [];
  const dentro = recibos.filter((r) => {
    const motivo = !documentoValido(r.pagador_documento, 'PF') ? 'sem CPF válido de quem pagou' : !documentoValido(r.paciente_cpf, 'PF') && 'sem CPF válido do paciente';
    if (motivo) fora.push({ recibo: r, motivo });
    return !motivo;
  });
  dentro.splice(LIMITE_DO_LOTE).forEach((recibo) => fora.push({ recibo, motivo: 'passou do limite de 1.000 por arquivo; gere outro depois' }));
  // Sem acento nem ponto e vírgula: o manual não diz qual codificação o importador espera.
  const limpo = (t, n) => String(t || '').normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/[;"]/g, ',').trim().slice(0, n);
  const linhas = dentro.map((r) => [
    dia(r.data_pagamento), 'R01.001.001', ocupacao, (centavos(r.valor) / 100).toFixed(2).replace('.', ','), '', limpo(r.descricao, 255), 'PF',
    digitos(r.pagador_documento), digitos(r.paciente_cpf), '', '', '', '', 'S', digitos(cpf), limpo(registro, 15),
  ].join(';'));
  return { texto: linhas.length ? `${linhas.join('\r\n')}\r\n` : '', dentro, fora };
}
