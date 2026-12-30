/**
 * Módulos corporativos no modo local de demonstração. Espelha as regras essenciais de
 * supabase/schema.sql; no Supabase quem garante é o banco, não este arquivo.
 */
import { calcularPrioridade, STATUS } from '../lib/modulos/chamados.js';
import { centavos } from '../lib/modulos/financas.js';
import { PERFIS_PADRAO } from '../lib/rbac/default-roles.js';

const NOVAS = /^(empresas|integracoes|chamados|controladoria|mail|social)\.|^financeiro\.aprovar$/;
const TABELAS = [
  'empresas', 'empresa_contatos', 'empresa_contas', 'empresa_interacoes', 'integracoes', 'integracao_endpoints', 'integracao_logs',
  'chamados', 'chamado_eventos', 'centros_custo', 'plano_contas', 'contas_bancarias', 'despesas_recorrentes', 'titulos',
  'titulo_baixas', 'movimentos_bancarios', 'orcamentos', 'publicacoes', 'publicacao_curtidas', 'publicacao_comentarios',
];
const CENTROS = [['100', 'Administração'], ['200', 'Atendimento clínico'], ['300', 'Recepção']];
const PLANO = [
  ['3.01', 'Atendimentos particulares', 'RECEITA'], ['3.02', 'Convênios', 'RECEITA'], ['3.03', 'Outras receitas', 'RECEITA'],
  ['3.90', 'Impostos sobre serviços', 'DEDUCAO'], ['4.01', 'Repasse a profissionais', 'CUSTO'], ['4.02', 'Materiais e insumos', 'CUSTO'],
  ['5.01', 'Salários e encargos', 'DESPESA'], ['5.02', 'Aluguel e condomínio', 'DESPESA'], ['5.03', 'Água, energia e internet', 'DESPESA'],
  ['5.04', 'Sistemas e assinaturas', 'DESPESA'], ['5.05', 'Marketing', 'DESPESA'], ['5.06', 'Serviços de terceiros', 'DESPESA'],
  ['5.90', 'Depreciação', 'DEPRECIACAO'], ['6.01', 'Tarifas e juros', 'FINANCEIRO'], ['7.01', 'Imposto sobre o lucro', 'IMPOSTO'],
  ['9.01', 'Investimentos e empréstimos', 'FORA'],
];

/** Carga única: tabelas, cadastros iniciais e permissões novas nos perfis padrão. */
export function prepararModulos(db) {
  if (Array.isArray(db.empresas)) return db;
  TABELAS.forEach((t) => { db[t] ??= []; });
  db.centros_custo = CENTROS.map(([codigo, nome]) => ({ id: `cc-${codigo}`, codigo, nome, ativo: true }));
  db.plano_contas = PLANO.map(([codigo, nome, classe]) => ({ id: `pc-${codigo}`, codigo, nome, classe, ativo: true }));
  (db.roles || []).forEach((r) => {
    const padrao = PERFIS_PADRAO.find((p) => p.code === r.code)?.permissions || [];
    r.permissions = [...new Set([...(r.permissions || []), ...padrao.filter((c) => NOVAS.test(c))])];
  });
  return db;
}

const tem = (ator, code) => Boolean(ator?.permissions?.includes(code));

export function filtrarModulos(db, tabela, linhas, ator) {
  if (!['chamados', 'chamado_eventos'].includes(tabela) || tem(ator, 'chamados.atender')) return linhas;
  if (tabela === 'chamados') return linhas.filter((c) => c.aberto_por === ator?.id);
  const meus = new Set(db.chamados.filter((c) => c.aberto_por === ator?.id).map((c) => c.id));
  return linhas.filter((e) => meus.has(e.chamado_id) && !e.interno);
}

const COM_AUTOR = ['empresa_interacoes', 'chamado_eventos', 'publicacoes', 'publicacao_curtidas', 'publicacao_comentarios'];
const evento = (db, chamado_id, tipo, texto, ator, agora) => db.chamado_eventos.push({
  id: `eve-${Math.random().toString(36).slice(2)}`, chamado_id, tipo, texto, interno: false,
  autor_id: ator?.id, autor_nome: ator?.full_name, created_at: agora,
});

function mudarStatus(c, antes, agora) {
  const desde = (inicio) => Math.max(0, Math.round((new Date(agora) - new Date(inicio)) / 1000));
  if (c.status === 'resolvido' && !c.solucao?.trim()) throw new Error('Descreva a solução antes de resolver.');
  if (c.status === 'encerrado' && antes.status !== 'resolvido') throw new Error('Resolva o chamado antes de encerrar.');
  if (['resolvido', 'encerrado'].includes(antes.status) && c.status === 'aberto' && c.responsavel_id) c.status = 'em_atendimento';
  if (antes.pausado_em) {
    c.pausa_segundos = (antes.pausa_segundos || 0) + desde(antes.pausado_em);
    c.pausado_em = null;
  }
  if (antes.resolvido_em && !['resolvido', 'encerrado'].includes(c.status)) {
    c.pausa_segundos = (c.pausa_segundos || 0) + desde(antes.resolvido_em);
    c.resolvido_em = null;
    c.encerrado_em = null;
  }
  if (c.status === 'aguardando_solicitante') c.pausado_em = agora;
  if (c.status === 'resolvido') c.resolvido_em = agora;
  if (c.status === 'encerrado') c.encerrado_em = agora;
}

/** Completa e valida o registro antes de gravar. `antes` é nulo em registro novo. */
export function aplicarRegras(db, tabela, r, antes, ator, agora = new Date().toISOString()) {
  if (COM_AUTOR.includes(tabela)) {
    r.autor_id = antes ? antes.autor_id : ator?.id;
    r.autor_nome = antes ? antes.autor_nome : ator?.full_name;
  }
  if (tabela === 'publicacao_curtidas' && db[tabela].some((c) => c !== antes && c.publicacao_id === r.publicacao_id && c.autor_id === r.autor_id)) {
    throw new Error('Você já curtiu esta publicação.');
  }
  if (tabela === 'chamado_eventos' && !antes) {
    r.tipo = 'comentario';
    const c = db.chamados.find((x) => x.id === r.chamado_id);
    if (c?.status === 'aguardando_solicitante' && c.aberto_por === ator?.id && !r.interno) {
      const anterior = { ...c };
      c.status = 'em_atendimento';
      mudarStatus(c, anterior, agora);
      evento(db, c.id, 'status', STATUS[c.status], ator, agora);
    }
  }
  if (tabela === 'chamados') {
    r.prioridade = calcularPrioridade(r.impacto, r.urgencia);
    if (!antes) {
      Object.assign(r, {
        numero: Math.max(0, ...db.chamados.map((c) => c.numero || 0)) + 1, status: 'aberto', pausa_segundos: 0,
        aberto_por: ator?.id, aberto_por_nome: ator?.full_name,
      });
      evento(db, r.id, 'abertura', 'Chamado aberto', ator, agora);
      return;
    }
    r.responsavel_nome = (db.users || []).find((u) => u.id === r.responsavel_id)?.full_name || null;
    const trocouResponsavel = r.responsavel_id !== antes.responsavel_id && (r.responsavel_id || antes.responsavel_id);
    if (trocouResponsavel && r.responsavel_id && r.status === 'aberto') r.status = 'em_atendimento';
    if (r.status !== antes.status) {
      mudarStatus(r, antes, agora);
      evento(db, r.id, 'status', STATUS[r.status], ator, agora);
    }
    if (trocouResponsavel) evento(db, r.id, 'responsavel', r.responsavel_nome ? `Responsável: ${r.responsavel_nome}` : 'Sem responsável', ator, agora);
    if (!r.primeira_resposta_em && r.status !== 'aberto') r.primeira_resposta_em = agora;
  }
  const baixado = (id) => db.titulo_baixas.filter((b) => b.titulo_id === id).reduce((s, b) => s + centavos(b.valor) + centavos(b.desconto), 0);
  if (tabela === 'titulos') {
    if (r.aprovado && !antes?.aprovado && !tem(ator, 'financeiro.aprovar')) throw new Error('Você não pode aprovar pagamentos.');
    if (antes && baixado(r.id) > 0 && (r.cancelado || centavos(r.valor) < baixado(r.id) || (antes.aprovado && !r.aprovado))) {
      throw new Error('O título já tem baixa. Estorne a baixa antes.');
    }
    if (antes?.aprovado && !tem(ator, 'financeiro.aprovar') && (Number(r.valor) !== Number(antes.valor) || r.empresa_id !== antes.empresa_id)) r.aprovado = false;
    if (!r.aprovado) Object.assign(r, { aprovado_em: null, aprovado_por_nome: null });
    else if (!antes?.aprovado) Object.assign(r, { aprovado_em: agora, aprovado_por_nome: ator?.full_name });
  }
  if (tabela === 'titulo_baixas') {
    const t = db.titulos.find((x) => x.id === r.titulo_id);
    if (!t || t.cancelado) throw new Error('Título cancelado não recebe baixa.');
    if (t.lado === 'PAGAR' && !t.aprovado) throw new Error('O pagamento precisa ser aprovado antes da baixa.');
    if (baixado(t.id) + centavos(r.valor) + centavos(r.desconto) > centavos(t.valor)) throw new Error('A baixa passa do saldo do título.');
  }
}

const FILHOS = {
  empresas: [['empresa_contatos', 'empresa_id'], ['empresa_contas', 'empresa_id'], ['empresa_interacoes', 'empresa_id']],
  integracoes: [['integracao_endpoints', 'integracao_id'], ['integracao_logs', 'integracao_id']],
  publicacoes: [['publicacao_curtidas', 'publicacao_id'], ['publicacao_comentarios', 'publicacao_id']],
};
const EM_USO = {
  empresas: [['titulos', 'empresa_id']],
  titulos: [['titulo_baixas', 'titulo_id']],
  contas_bancarias: [['titulo_baixas', 'conta_bancaria_id'], ['movimentos_bancarios', 'conta_bancaria_id'], ['movimentos_bancarios', 'conta_destino_id']],
  plano_contas: [['titulos', 'plano_conta_id'], ['despesas_recorrentes', 'plano_conta_id'], ['movimentos_bancarios', 'plano_conta_id']],
  centros_custo: [['titulos', 'centro_custo_id'], ['despesas_recorrentes', 'centro_custo_id']],
};

/** Bloqueia a exclusão de registro em uso e apaga os dependentes. */
export function aoExcluir(db, tabela, id) {
  if ((EM_USO[tabela] || []).some(([t, c]) => db[t].some((r) => r[c] === id))) {
    throw new Error('Este registro está em uso e não pode ser excluído. Inative-o.');
  }
  (FILHOS[tabela] || []).forEach(([t, c]) => { db[t] = db[t].filter((r) => r[c] !== id); });
}
