import { paraData } from './datas.js';
import { formatarNumero, STATUS as STATUS_CHAMADO } from './modulos/chamados.js';
import { moeda } from './modulos/financas.js';
import { nomeDoPaciente } from './modulos/nome-paciente.js';

/** Busca do cabeçalho. Módulo puro: a consulta fica em base44.buscar e a permissão, em canAccessRoute. */
export const MINIMO = 2;
/** Resultados por grupo. */
export const LIMITE = 5;

export const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const ACENTOS = { a: 'áàâãäÁÀÂÃÄ', e: 'éèêëÉÈÊË', i: 'íìîïÍÌÎÏ', o: 'óòôõöÓÒÔÕÖ', u: 'úùûüÚÙÛÜ', c: 'çÇ', n: 'ñÑ' };
/** Só letras, números e classes: nada do que a pessoa digita vira comando da expressão ou do filtro. */
const letra = (l) => (ACENTOS[l] ? `[${l}${ACENTOS[l]}]` : /[a-z0-9]/.test(l) ? l : '.');

/**
 * Uma expressão por palavra, e o registro precisa ter todas. Ignora acentos e maiúsculas.
 * CPF, CNPJ e telefone são achados com ou sem pontuação.
 */
export function padroes(termo) {
  const limpo = semAcento(termo).trim();
  const digitos = limpo.replace(/\D/g, '');
  if (digitos.length > 2 && /^[\d\s().\-/+#]+$/.test(limpo)) return [[...digitos].join('[^0-9]*')];
  return limpo.split(/\s+/).filter(Boolean).slice(0, 6).map((p) => [...p].map(letra).join(''));
}
/** Número inteiro digitado sozinho, como #0012. */
export const numeroDigitado = (termo) => (/^#?\d{1,9}$/.test(termo.trim()) ? Number(termo.trim().replace('#', '')) : null);

export const combina = (termo, textos) => {
  const regras = padroes(termo).map((p) => new RegExp(p, 'i'));
  return regras.every((r) => textos.some((t) => r.test(String(t ?? ''))));
};

const dia = (v) => (v ? paraData(String(v).slice(0, 10)).toLocaleDateString('pt-BR') : '');
const junta = (...partes) => partes.filter(Boolean).join(' · ');
const com = (rota, parametros) => `${rota}?${new URLSearchParams(Object.entries(parametros).filter(([, v]) => v))}`;
const legivel = (v) => String(v || '').replaceAll('_', ' ');

/**
 * `rotas`: a primeira que a pessoa pode abrir recebe o clique; sem nenhuma, o grupo nem é consultado.
 * `colunas`: onde procurar. `campos`: o que trazer além delas. `numero`: coluna inteira.
 */
export const GRUPOS = [
  { id: 'pacientes', titulo: 'Pacientes', icone: 'Users', rotas: ['/Prontuarios', '/Pacientes'], entidade: 'Paciente', ordem: 'nome_completo',
    colunas: ['nome_completo', 'nome_social', 'cpf', 'telefone', 'email', 'nome_responsavel_legal'], campos: [],
    item: (r, rota) => ({ titulo: nomeDoPaciente(r), detalhe: junta(r.cpf, r.telefone, r.email),
      href: com(rota, rota === '/Prontuarios' ? { paciente_id: r.id } : { busca: nomeDoPaciente(r) }) }) },
  { id: 'agendamentos', titulo: 'Agendamentos', icone: 'CalendarDays', rotas: ['/Agendamentos'], entidade: 'Agendamento', ordem: '-data',
    colunas: ['paciente_nome', 'profissional_nome', 'observacoes'], campos: ['data', 'horario', 'status'],
    item: (r, rota) => ({ titulo: r.paciente_nome || 'Sem paciente', detalhe: junta(`${dia(r.data)} ${String(r.horario || '').slice(0, 5)}`.trim(), r.profissional_nome, legivel(r.status)),
      href: com(rota, { busca: r.paciente_nome, data: String(r.data || '').slice(0, 10) }) }) },
  { id: 'documentos', titulo: 'Documentos clínicos', icone: 'FileText', rotas: ['/Prontuarios'], entidade: 'DocumentoClinico', ordem: '-created_at',
    colunas: ['titulo', 'tipo', 'paciente_nome', 'paciente_nome_social'], campos: ['paciente_id', 'created_at', 'cancelado_em'],
    item: (r, rota) => ({ titulo: r.titulo, detalhe: junta(r.paciente_nome_social || r.paciente_nome, r.tipo, dia(r.created_at), r.cancelado_em && 'cancelado'), href: com(rota, { paciente_id: r.paciente_id, aba: 'documentos' }) }) },
  { id: 'contratos', titulo: 'Contratos', icone: 'FileSignature', rotas: ['/Contratos'], entidade: 'Contrato', ordem: '-created_at',
    colunas: ['titulo', 'numero_contrato', 'paciente_nome'], campos: ['status', 'created_at'],
    item: (r, rota) => ({ titulo: r.titulo || r.numero_contrato || 'Contrato', detalhe: junta(r.numero_contrato, r.paciente_nome, legivel(r.status)), href: com(rota, { busca: r.numero_contrato || r.titulo || r.paciente_nome }) }) },
  { id: 'pagamentos', titulo: 'Pagamentos', icone: 'CreditCard', rotas: ['/Financeiro'], entidade: 'Pagamento', ordem: '-data_vencimento',
    colunas: ['paciente_nome', 'descricao'], campos: ['valor', 'data_vencimento', 'status'],
    item: (r, rota) => ({ titulo: r.descricao || r.paciente_nome || 'Pagamento', detalhe: junta(r.paciente_nome, moeda(r.valor), r.data_vencimento && `vence ${dia(r.data_vencimento)}`, legivel(r.status)), href: com(rota, { aba: 'gestao-pacientes', busca: r.paciente_nome }) }) },
  { id: 'notas', titulo: 'Notas fiscais', icone: 'Receipt', rotas: ['/Financeiro'], entidade: 'NotaFiscal', ordem: '-data_emissao',
    colunas: ['numero_nota', 'paciente_nome'], campos: ['valor_total', 'data_emissao'],
    item: (r, rota) => ({ titulo: r.numero_nota ? `Nota ${r.numero_nota}` : 'Nota sem número', detalhe: junta(r.paciente_nome, moeda(r.valor_total), dia(r.data_emissao)), href: com(rota, { aba: 'notas' }) }) },
  { id: 'contas', titulo: 'Contas a pagar e receber', icone: 'ArrowLeftRight', rotas: ['/Contas'], entidade: 'Titulo', ordem: '-vencimento',
    colunas: ['descricao', 'documento'], campos: ['lado', 'valor', 'vencimento'],
    item: (r, rota) => ({ titulo: r.descricao, detalhe: junta(r.lado === 'PAGAR' ? 'A pagar' : 'A receber', moeda(r.valor), `vence ${dia(r.vencimento)}`), href: com(rota, { abrir: r.id }) }) },
  { id: 'empresas', titulo: 'Fornecedores e convênios', icone: 'Building2', rotas: ['/Empresas'], entidade: 'Empresa', ordem: 'nome',
    colunas: ['nome', 'razao_social', 'documento', 'email', 'telefone'], campos: ['cidade'],
    item: (r, rota) => ({ titulo: r.nome, detalhe: junta(r.documento, r.telefone, r.cidade), href: com(rota, { abrir: r.id }) }) },
  { id: 'equipe', titulo: 'Equipe e usuários', icone: 'UserCog', rotas: ['/Usuarios', '/Profissionais'], entidade: 'User', ordem: 'full_name',
    colunas: ['full_name', 'email', 'especialidade', 'registro_profissional'], campos: ['role'],
    serve: (r, rota) => rota === '/Usuarios' || r.role !== 'PACIENTE',
    item: (r, rota) => ({ titulo: r.full_name || r.email, detalhe: junta(r.especialidade, r.registro_profissional, r.email), href: com(rota, { busca: r.email || r.full_name }) }) },
  { id: 'atividades', titulo: 'Atividades', icone: 'ClipboardList', rotas: ['/Atividades'], entidade: 'Atividade', ordem: '-created_at',
    colunas: ['titulo', 'paciente_nome', 'descricao'], campos: ['status', 'created_at'],
    item: (r, rota) => ({ titulo: r.titulo, detalhe: junta(r.paciente_nome, legivel(r.status)), href: com(rota, { busca: r.titulo }) }) },
  { id: 'chamados', titulo: 'Chamados', icone: 'LifeBuoy', rotas: ['/Chamados'], entidade: 'Chamado', ordem: '-numero', numero: 'numero',
    colunas: ['titulo', 'descricao', 'aberto_por_nome'], campos: ['numero', 'status'],
    item: (r, rota) => ({ titulo: `${formatarNumero(r.numero)} ${r.titulo}`, detalhe: junta(r.aberto_por_nome, STATUS_CHAMADO[r.status]), href: com(rota, { abrir: r.id }) }) },
  { id: 'estoque', titulo: 'Estoque', icone: 'Package', rotas: ['/Estoque'], entidade: 'EstoqueItem', ordem: 'nome',
    colunas: ['nome', 'codigo', 'fornecedor', 'lote'], campos: ['quantidade', 'unidade'],
    item: (r, rota) => ({ titulo: r.nome, detalhe: junta(r.codigo, `${Number(r.quantidade) || 0} ${r.unidade || ''}`.trim(), r.fornecedor), href: com(rota, { busca: r.nome }) }) },
  { id: 'pacotes', titulo: 'Pacotes', icone: 'Boxes', rotas: ['/Pacotes'], entidade: 'PacoteServico', ordem: 'nome',
    colunas: ['nome', 'descricao'], campos: ['valor_total'],
    item: (r, rota) => ({ titulo: r.nome, detalhe: junta(moeda(r.valor_total), r.descricao), href: com(rota, { busca: r.nome }) }) },
  { id: 'modelos', titulo: 'Modelos de contrato', icone: 'FileSignature', rotas: ['/ContratoModelos'], entidade: 'ContratoModelo', ordem: 'titulo',
    colunas: ['titulo', 'nome_modelo', 'tipo_contrato'], campos: [],
    item: (r, rota) => ({ titulo: r.nome_modelo || r.titulo, detalhe: legivel(r.tipo_contrato), href: com(rota, { busca: r.nome_modelo || r.titulo }) }) },
  { id: 'clientes', titulo: 'Empresas clientes', icone: 'Building', rotas: ['/EmpresasClientes'],
    item: (r, rota) => ({ titulo: r.nome, detalhe: junta(r.documento, r.plano, legivel(r.status)), href: com(rota, { empresa: r.id }) }) },
];
/** A lista de empresas clientes vem pronta do banco: o filtro é aqui. */
export const clientesEncontrados = (linhas, termo) => linhas.filter((e) => !e.administradora && combina(termo, [e.nome, e.documento, e.administradores]));

export function gruposDaPessoa(pode) {
  return GRUPOS.flatMap((g) => {
    const rota = g.rotas.find(pode);
    return rota ? [{ ...g, rota }] : [];
  });
}
