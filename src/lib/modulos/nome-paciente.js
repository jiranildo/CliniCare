/**
 * Como chamar o paciente na tela: pelo nome social, se houver. O banco faz igual em nome_tratamento().
 * Recibo, nota fiscal, contrato e autorização de gravação usam o nome civil (`nome_completo`).
 */
export const nomeSocial = (p) => p?.nome_social?.trim() || '';
export const nomeDoPaciente = (p) => nomeSocial(p) || p?.nome_completo || '';
export const inicialDoPaciente = (p) => nomeDoPaciente(p).charAt(0).toUpperCase();
/** Procura nos dois nomes. */
export const nomeContem = (p, termo) => [p.nome_social, p.nome_completo].some((n) => n?.toLowerCase().includes(termo.toLowerCase()));
