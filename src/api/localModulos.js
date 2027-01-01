/**
 * Módulos corporativos no modo local de demonstração. Espelha as regras essenciais de
 * supabase/schema.sql; no Supabase quem garante é o banco, não este arquivo.
 */
import { calcularPrioridade, STATUS } from '../lib/modulos/chamados.js';
import { hojeISO } from '../lib/datas.js';
import { centavos } from '../lib/modulos/financas.js';
import { ESPECIALIDADES_INICIAIS, MODELOS_INICIAIS, TIPOS_INICIAIS } from '../lib/modulos/modelos-iniciais.js';
import { regrasDaConfig } from '../lib/modulos/integracoes.js';
import { nomeDoPaciente, nomeSocial } from '../lib/modulos/nome-paciente.js';
import { prepararFila } from './localFila.js';
import { aoExcluirPagamento, prepararFinancas, regrasDoPagamento } from './localFinancas.js';
import { aoExcluirDaJornada, prepararJornada, regrasDaJornada } from './localJornada.js';
import { PERFIS_PADRAO } from '../lib/rbac/default-roles.js';

const NOVAS = /^(empresas|integracoes|chamados|controladoria|mail|social|clinica)\.|^financeiro\.aprovar$/;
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

const idDaEspecialidade = (nome) => `esp-${ESPECIALIDADES_INICIAIS.findIndex((e) => e.nome === nome)}`;
const idDoTipo = (codigo) => `tipo-${codigo}`;
function prepararEspecialidades(db) {
  db.odontograma_registros ||= [];
  if (!db.tipos_modelo) {
    db.tipos_modelo = TIPOS_INICIAIS.map(({ codigo, ...t }) => ({ aviso: null, ...t, id: idDoTipo(codigo), ativo: true }));
    (db.modelos_clinicos || []).forEach((m) => { m.tipo_id ||= idDoTipo(m.tipo); });
    (db.documentos_clinicos || []).forEach((d) => { d.tipo = TIPOS_INICIAIS.find((t) => t.codigo === d.tipo)?.nome || d.tipo; });
  }
  if (Array.isArray(db.especialidades)) return;
  db.especialidades = ESPECIALIDADES_INICIAIS.map((e) => ({ ...e, id: idDaEspecialidade(e.nome), ativo: true }));
  db.modelos_clinicos = MODELOS_INICIAIS.map(({ tipo, ...m }, n) => ({ campos: [], conteudo: null, ...m, tipo_id: idDoTipo(tipo), id: `mod-${n}`, especialidades: m.especialidades.map(idDaEspecialidade), ativo: true }));
  db.documentos_clinicos = [];
  (db.users || []).filter((u) => u.especialidade === 'Fonoaudiologia').forEach((u) => { u.especialidades = [idDaEspecialidade(u.especialidade)]; });
  (db.roles || []).filter((r) => r.code === 'SUPER_ADMIN').forEach((r) => { r.permissions = [...new Set([...(r.permissions || []), 'especialidades.manage'])]; });
}

/** Mesma regra de incluir_modelos em schema.sql. Devolve quantos modelos entraram. */
export function incluirModelosPadrao(db) {
  const igual = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  TIPOS_INICIAIS.forEach(({ codigo, ...t }) => {
    if (!db.tipos_modelo.some((x) => igual(x.nome, t.nome))) db.tipos_modelo.push({ aviso: null, ...t, id: `${idDoTipo(codigo)}-${Date.now()}`, ativo: true });
  });
  let incluidos = 0;
  MODELOS_INICIAIS.forEach(({ tipo, ...m }, n) => {
    const padrao = TIPOS_INICIAIS.find((t) => t.codigo === tipo);
    const doTipo = db.tipos_modelo.find((x) => x.uso === padrao.uso && igual(x.nome, padrao.nome));
    const especialidades = db.especialidades.filter((e) => e.ativo && m.especialidades.includes(e.nome)).map((e) => e.id);
    if (!doTipo || (m.especialidades.length && !especialidades.length) || db.modelos_clinicos.some((x) => x.tipo_id === doTipo.id && igual(x.nome, m.nome))) return;
    db.modelos_clinicos.push({ campos: [], conteudo: null, ...m, id: `mod-${n}-${Date.now()}`, tipo_id: doTipo.id, especialidades, ativo: true });
    incluidos += 1;
  });
  return incluidos;
}

/** Carga única: tabelas, cadastros iniciais e permissões novas nos perfis padrão. */
export function prepararModulos(db) {
  if (!Array.isArray(db.clinicas)) {
    db.clinicas = [{ id: 'clinica-demo', nome: 'Clínica de demonstração', status: 'ativa' }];
    (db.roles || []).filter((r) => r.code === 'SUPER_ADMIN').forEach((r) => { r.permissions = [...new Set([...(r.permissions || []), 'clinica.manage'])]; });
  }
  db.assinaturas ??= [];
  db.integracao_configs ??= [];
  prepararFila(db);
  prepararJornada(db);
  prepararFinancas(db);
  prepararEspecialidades(db);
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
  if (tabela === 'assinaturas' || (tabela === 'clinicas' && ['razao_social', 'documento'].some((c) => (r[c] || null) !== (antes?.[c] || null)))) {
    throw new Error('Razão social, CNPJ e assinatura: só o CliniCare altera.');
  }
  regrasDaJornada(db, tabela, r, antes, ator);
  regrasDoPagamento(db, tabela, r, antes);
  if (tabela === 'integracao_configs') regrasDaConfig(r, antes);
  if (tabela === 'paciente_arquivos' && !antes && /^(audio|video)\//i.test(r.tipo || '') && r.origem !== 'relato' && !r.autorizado_por?.trim()) {
    throw new Error('Informe quem autorizou guardar o som ou o vídeo.');
  }
  if (tabela === 'paciente_arquivos' && !antes && r.evolucao_id && db.evolucoes?.find((e) => e.id === r.evolucao_id)?.concluido_em) {
    throw new Error('O atendimento já foi concluído. Guarde o anexo na aba Anexos do prontuário.');
  }
  if (tabela === 'agendamentos' && (r.paciente_id !== antes?.paciente_id || r.paciente_nome !== antes?.paciente_nome)) {
    r.paciente_nome = nomeDoPaciente((db.pacientes || []).find((p) => p.id === r.paciente_id)) || r.paciente_nome;
  }
  if (tabela === 'pacientes' && antes && nomeDoPaciente(r) !== nomeDoPaciente(antes)) {
    const doPaciente = (x) => x.paciente_id === r.id;
    (db.agendamentos || []).filter((a) => doPaciente(a) && a.data >= hojeISO() && ['agendado', 'confirmado', 'em_atendimento'].includes(a.status))
      .concat((db.fila_atendimento || []).filter((f) => doPaciente(f) && ['aguardando', 'chamado', 'em_atendimento'].includes(f.situacao)))
      .forEach((x) => { x.paciente_nome = nomeDoPaciente(r); });
  }
  if (tabela === 'documentos_clinicos') {
    const iguais = (a, b) => ['tipo', 'titulo', 'conteudo', 'cancelado_motivo'].every((c) => (a[c] || null) === (b[c] || null));
    if (antes && !antes.cancelado_em && !antes.assinado_caminho && r.assinado_caminho && iguais(r, antes)) {
      Object.assign(r, antes, { assinado_caminho: r.assinado_caminho, assinado_em: agora, assinado_por: ator?.full_name });
    } else if (antes && !antes.cancelado_em && iguais(r, antes)) {
      Object.assign(r, antes, { liberado_em: r.liberado_em ? agora : null });
    } else if (antes) {
      if (antes.cancelado_em || !r.cancelado_motivo?.trim()) throw new Error('Documento emitido não pode ser alterado. Cancele, com motivo, e emita outro.');
      Object.assign(r, antes, { cancelado_em: agora, cancelado_por: ator?.full_name, cancelado_motivo: r.cancelado_motivo });
    } else {
      const c = db.clinicas[0] || {};
      r.profissional_id = ator?.id;
      const paciente = (db.pacientes || []).find((p) => p.id === r.paciente_id);
      r.paciente_nome = paciente?.nome_completo;
      r.paciente_nome_social = nomeSocial(paciente) || null;
      r.mostrar_nome_civil = r.mostrar_nome_civil !== false || !r.paciente_nome_social;
      r.paciente_cpf = paciente?.cpf;
      r.emissor = {
        profissional: ator?.full_name, especialidade: ator?.especialidade, registro: ator?.registro_profissional || ator?.registro_conselho,
        empresa: c.nome, documento: c.documento, endereco: c.endereco, cidade: c.cidade, estado: c.estado, telefone: c.telefone,
      };
    }
  }
  if (tabela === 'tipos_modelo' && antes && r.uso !== antes.uso && db.modelos_clinicos.some((m) => m.tipo_id === r.id)) {
    throw new Error('Este tipo já tem modelos: não é possível mudar onde ele é usado. Crie outro tipo.');
  }
  if (tabela === 'odontograma_registros') {
    if (antes) {
      if (antes.anulado_em || !r.anulado_motivo?.trim()) throw new Error('Registro do mapa dos dentes não pode ser alterado. Anule, com motivo, e registre de novo.');
      Object.assign(r, antes, { anulado_em: agora, anulado_por: ator?.full_name, anulado_motivo: r.anulado_motivo });
    } else Object.assign(r, { profissional_id: ator?.id, profissional_nome: ator?.full_name });
  }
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
  aoExcluirDaJornada(db, tabela, id);
  aoExcluirPagamento(db, tabela, id);
  if (tabela === 'documentos_clinicos') throw new Error('Documento emitido não é excluído: cancele-o.');
  if (tabela === 'paciente_arquivos') {
    const anexo = db.paciente_arquivos?.find((a) => a.id === id);
    if (anexo?.evolucao_id && db.evolucoes?.find((e) => e.id === anexo.evolucao_id)?.concluido_em) throw new Error('Este anexo é de um atendimento concluído e não pode ser removido.');
  }
  if (tabela === 'tipos_modelo' && db.modelos_clinicos.some((m) => m.tipo_id === id)) throw new Error('Este tipo tem modelos. Desative-o em vez de excluir.');
  if (tabela === 'odontograma_registros') throw new Error('Registro do mapa dos dentes não é excluído: anule-o.');
  if (tabela === 'especialidades' && ['users', 'modelos_clinicos', 'contratos_modelo'].some((t) => (db[t] || []).some((r) => r.especialidades?.includes(id)))) {
    throw new Error('Esta especialidade está em uso por profissionais ou modelos. Desative-a em vez de excluir.');
  }
  if ((EM_USO[tabela] || []).some(([t, c]) => db[t].some((r) => r[c] === id))) {
    throw new Error('Este registro está em uso e não pode ser excluído. Inative-o.');
  }
  (FILHOS[tabela] || []).forEach(([t, c]) => { db[t] = db[t].filter((r) => r[c] !== id); });
}
