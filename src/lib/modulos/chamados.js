/** Regras dos chamados. No Supabase quem as garante é guard_chamados (supabase/schema.sql). */
export const TIPOS = { incidente: 'Problema', requisicao: 'Pedido', duvida: 'Dúvida' };
export const CATEGORIAS = {
  sistema: 'Sistema', acesso: 'Acesso e senha', equipamento: 'Equipamento', instalacoes: 'Instalações', outro: 'Outro',
};
export const STATUS = {
  aberto: 'Na fila', em_atendimento: 'Em atendimento', aguardando_solicitante: 'Aguardando solicitante',
  resolvido: 'Resolvido', encerrado: 'Encerrado',
};
export const PRIORIDADES = { critica: 'Crítica', alta: 'Alta', media: 'Média', baixa: 'Baixa' };
const NIVEL = { alto: 0, alta: 0, medio: 1, media: 1, baixo: 2, baixa: 2 };

/** Prioridade = impacto × urgência. */
export const calcularPrioridade = (impacto, urgencia) =>
  ['critica', 'alta', 'media', 'baixa', 'baixa'][(NIVEL[impacto] ?? 2) + (NIVEL[urgencia] ?? 2)];

/** Metas em horas corridas. Pedido tem prazo próprio; o resto segue a prioridade. */
const METAS = {
  critica: { resposta: 0.5, solucao: 4 }, alta: { resposta: 1, solucao: 8 },
  media: { resposta: 4, solucao: 24 }, baixa: { resposta: 8, solucao: 48 },
};
export const metaDoChamado = (c) => (c.tipo === 'requisicao' ? { resposta: 8, solucao: 72 } : METAS[c.prioridade] || METAS.media);

const HORA = 3600e3;
/** Prazo de solução, descontado o tempo parado à espera de quem abriu. */
export function prazoDoChamado(c, agora = new Date()) {
  const fim = c.resolvido_em ? new Date(c.resolvido_em) : agora;
  const pausaAtual = c.pausado_em ? Math.max(0, fim - new Date(c.pausado_em)) : 0;
  const decorrido = fim - new Date(c.created_at) - (Number(c.pausa_segundos) || 0) * 1000 - pausaAtual;
  const restante = metaDoChamado(c).solucao * HORA - decorrido;
  const horas = Math.max(1, Math.round(Math.abs(restante) / HORA));
  if (c.resolvido_em) return restante >= 0 ? { estado: 'cumprido', texto: 'No prazo' } : { estado: 'estourado', texto: 'Fora do prazo' };
  if (c.pausado_em) return { estado: 'pausado', texto: 'Prazo pausado' };
  if (restante < 0) return { estado: 'estourado', texto: `Atrasado ${horas} h` };
  return { estado: restante < metaDoChamado(c).solucao * HORA * 0.25 ? 'risco' : 'no_prazo', texto: `Restam ${horas} h` };
}

export const formatarNumero = (n) => `#${String(n ?? 0).padStart(4, '0')}`;
