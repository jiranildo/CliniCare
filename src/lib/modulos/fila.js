import { differenceInMinutes, differenceInYears } from 'date-fns';
import { paraData } from '../datas.js';

/** Fila do dia e painel de chamada. Quem garante as regras são as funções fila_* em supabase/schema.sql. */
export const SITUACOES = {
  chamado: { rotulo: 'Chamado', cor: 'azul' },
  aguardando: { rotulo: 'Aguardando', cor: 'amarelo' },
  em_atendimento: { rotulo: 'Em atendimento', cor: 'verde' },
  finalizado: { rotulo: 'Finalizado', cor: 'cinza' },
  retirado: { rotulo: 'Saiu da fila', cor: 'cinza' },
};
export const PRIORIDADES = { normal: 'Normal', prioritario: 'Prioritário' };

export const naFila = (item) => ['aguardando', 'chamado', 'em_atendimento'].includes(item.situacao);

const ORDEM = Object.keys(SITUACOES);
/** Chamados, depois quem espera (prioritários antes, na ordem de chegada), depois quem está em atendimento. */
export const ordenarFila = (itens) => [...itens].sort((a, b) =>
  ORDEM.indexOf(a.situacao) - ORDEM.indexOf(b.situacao)
  || (b.prioridade === 'prioritario') - (a.prioridade === 'prioritario')
  || a.chegou_em.localeCompare(b.chegou_em));

export const minutosDeEspera = (item, agora = new Date()) => Math.max(0, differenceInMinutes(agora, new Date(item.chegou_em)));

/** 60 anos ou mais já vem como prioritário. Os demais casos da lei, a recepção marca. */
export const prioridadeSugerida = (nascimento, hoje = new Date()) =>
  nascimento && differenceInYears(hoje, paraData(nascimento)) >= 60 ? 'prioritario' : 'normal';

/** Usuário da TV: não tem mais nada além do painel. */
export const soPainel = (pessoa) => pessoa?.permissions?.length === 1 && pessoa.permissions[0] === 'painel.view';

const chave = (c) => `${c.id}:${c.vez}`;
/**
 * Chamadas que a TV ainda não anunciou, da mais antiga para a mais nova. Chamar de novo conta como nova.
 * `vistas` nulo = painel acabou de abrir: o que já estava na tela não é anunciado outra vez.
 */
export function chamadasNovas(vistas, chamadas) {
  const novas = vistas ? chamadas.filter((c) => !vistas.has(chave(c))).reverse() : [];
  return { novas, vistas: new Set([...(vistas || []), ...chamadas.map(chave)]) };
}

export const textoFalado = (c) => [c.paciente, c.sala, c.profissional].filter(Boolean).join('. ');
