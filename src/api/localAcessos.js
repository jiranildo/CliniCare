/**
 * Acesso por paciente no modo local de demonstração.
 * Espelha as regras de supabase/schema.sql (paciente_acessos); no Supabase quem
 * garante a restrição é a RLS, não este arquivo.
 */
import { hojeISO } from '../lib/datas.js';
import { podeDefinirEquipe } from '../lib/modulos/equipe-paciente.js';
import { repetidos } from '../lib/modulos/importar-pacientes.js';

const COLUNA_PACIENTE = {
  pacientes: 'id',
  agendamentos: 'paciente_id',
  anamneses: 'paciente_id',
  evolucoes: 'paciente_id',
  relatorios_gerados: 'paciente_id',
  paciente_arquivos: 'paciente_id',
  documentos_clinicos: 'paciente_id',
  odontograma_registros: 'paciente_id',
  evolucao_complementos: 'paciente_id',
  atividades: 'paciente_id',
  fila_atendimento: 'paciente_id',
};
const PERMISSOES_DE_EQUIPE = ['pacientes.view', 'prontuarios.view', 'agenda.view', 'agendamentos.view', 'atividades.view'];

const tem = (ator, code) => Boolean(ator?.permissions?.includes(code));
const novoAcesso = (paciente_id, profissional_id, tipo, concedido_por = null) => ({
  id: `ace-${paciente_id}-${profissional_id}`,
  paciente_id,
  profissional_id,
  tipo,
  concedido_por,
  created_at: new Date().toISOString(),
});

/** Carga única: cria os vínculos a partir da agenda/evoluções e atualiza os perfis padrão. */
export function prepararAcessos(db) {
  if (!db.profissional_cadastra) {
    (db.roles || []).filter((r) => r.code === 'PROFISSIONAL' && !(r.permissions || []).includes('pacientes.manage'))
      .forEach((r) => { r.permissions = [...(r.permissions || []), 'pacientes.manage']; });
    db.profissional_cadastra = true;
  }
  if (Array.isArray(db.paciente_acessos)) return db;
  const vinculos = new Map();
  [...(db.agendamentos || []).filter((a) => a.status !== 'cancelado'), ...(db.evolucoes || [])].forEach((r) => {
    if (!r.paciente_id || !r.profissional_id) return;
    const acesso = novoAcesso(r.paciente_id, r.profissional_id, 'atendimento');
    vinculos.set(acesso.id, acesso);
  });
  db.paciente_acessos = [...vinculos.values()];

  const incluir = (codes, permissao) =>
    (db.roles || []).forEach((r) => {
      if (codes.includes(r.code) && !(r.permissions || []).includes(permissao)) {
        r.permissions = [...(r.permissions || []), permissao];
      }
    });
  incluir(['DIRETORIA', 'SECRETARIA', 'FINANCEIRO'], 'pacientes.view_all');
  incluir(['PROFISSIONAL'], 'prontuarios.compartilhar');
  return db;
}

const acessosDe = (db, ator, tipo) =>
  new Set(
    (db.paciente_acessos || [])
      .filter((a) => a.profissional_id === ator?.id && (!tipo || a.tipo === tipo))
      .map((a) => a.paciente_id)
  );

/** Os vinculados e, para quem atende, os livres. */
const pacientesDe = (db, ator) => {
  const ids = acessosDe(db, ator);
  if (tem(ator, 'prontuarios.manage')) (db.pacientes || []).filter((p) => p.atendimento_livre).forEach((p) => ids.add(p.id));
  return ids;
};

/** O portal do paciente não passa por aqui: as telas dele já buscam o próprio cadastro. */
const ehRestrito = (ator) =>
  Boolean(ator) && !tem(ator, 'pacientes.view_all') && PERMISSOES_DE_EQUIPE.some((p) => tem(ator, p));

export function filtrarPorAcesso(db, tabela, linhas, ator) {
  if (!ehRestrito(ator)) return linhas;
  const coluna = tabela === 'paciente_acessos' ? 'paciente_id' : COLUNA_PACIENTE[tabela];
  if (!coluna || (tabela === 'paciente_acessos' && tem(ator, 'pacientes.acessos.manage'))) return linhas;
  const liberados = pacientesDe(db, ator);
  return linhas.filter(
    (l) => liberados.has(l[coluna]) || (['agendamentos', 'fila_atendimento'].includes(tabela) && l.profissional_id === ator.id)
  );
}

/** Regras para conceder ou retirar acesso. Lança erro quando não é permitido. */
export function validarAcesso(db, tabela, acesso, ator) {
  if (tabela !== 'paciente_acessos' || tem(ator, 'pacientes.acessos.manage')) return;
  const podeCompartilhar =
    acesso.tipo === 'compartilhado' &&
    tem(ator, 'prontuarios.compartilhar') &&
    acessosDe(db, ator, 'atendimento').has(acesso.paciente_id);
  if (!podeCompartilhar) throw new Error('Você não pode alterar os acessos deste paciente.');
}

/** Mesma regra de definir_equipe_do_paciente em schema.sql: a lista substitui a anterior; vazia = paciente livre. */
export function definirEquipe(db, pacienteId, atende, compartilha, ator) {
  const paciente = db.pacientes.find((p) => p.id === pacienteId);
  const acessos = db.paciente_acessos.filter((a) => a.paciente_id === pacienteId);
  if (!paciente || !podeDefinirEquipe(ator, paciente, acessos)) throw new Error('Você não pode definir quem atende este paciente.');
  const equipe = new Map(atende.length ? [...compartilha.map((id) => [id, 'compartilhado']), ...atende.map((id) => [id, 'atendimento'])] : []);
  db.paciente_acessos = [
    ...db.paciente_acessos.filter((a) => a.paciente_id !== pacienteId),
    ...[...equipe].map(([id, tipo]) => ({
      ...(acessos.find((a) => a.profissional_id === id) || novoAcesso(pacienteId, id, tipo, ator.id)), tipo,
    })),
  ];
  paciente.atendimento_livre = !atende.length;
}

/** Espelha importar_pacientes de schema.sql. */
export function importarPacientes(db, { p_pacientes, p_profissional }, ator) {
  if (!tem(ator, 'pacientes.manage') || !tem(ator, 'pacientes.view_all')) throw new Error('Só a recepção e o administrador importam pacientes.');
  const pular = repetidos(p_pacientes, db.pacientes);
  const agora = new Date().toISOString();
  const novos = p_pacientes.filter((_, i) => !pular.includes(i + 1)).map((p, i) => ({
    ...p, id: `pac-${Date.now().toString(36)}-${i}`, status: 'ativo', valor_sessao: p.valor_sessao ?? 0, tipo_pagamento: p.convenio ? 'convenio' : 'particular',
    responsavel_financeiro_tipo: p.nome_responsavel_legal ? 'responsavel_legal' : 'proprio_paciente', eh_proprio_responsavel_financeiro: !p.nome_responsavel_legal,
    acesso_plataforma_ativo: false, atendimento_livre: !p_profissional, criado_por: ator.id, created_at: agora, created_date: hojeISO(), updated_at: agora,
  }));
  db.pacientes.unshift(...novos);
  if (p_profissional) novos.forEach((p) => db.paciente_acessos.push(novoAcesso(p.id, p_profissional, 'atendimento', ator.id)));
  return { criados: novos.length, repetidos: pular };
}

/** Agendar com um profissional libera o paciente para ele; cadastrar libera para quem cadastrou. */
export function vincularAtendimento(db, tabela, novo, anterior, ator) {
  let alvo = null;
  let tipo = 'atendimento';
  if (tabela === 'agendamentos' && db.pacientes?.find((p) => p.id === novo.paciente_id)?.atendimento_livre) return;
  if (tabela === 'pacientes' && !anterior && ehRestrito(ator)) {
    novo.criado_por = ator.id;
    alvo = [novo.id, ator.id];
  } else if (
    tabela === 'agendamentos' &&
    novo.paciente_id &&
    novo.profissional_id &&
    novo.status !== 'cancelado' &&
    !(anterior && anterior.paciente_id === novo.paciente_id && anterior.profissional_id === novo.profissional_id)
  ) {
    alvo = [novo.paciente_id, novo.profissional_id];
    if (!tem(ator, 'pacientes.view_all')) tipo = 'compartilhado';
  }
  if (!alvo) return;
  const existente = db.paciente_acessos.find((a) => a.paciente_id === alvo[0] && a.profissional_id === alvo[1]);
  if (tipo === 'compartilhado') {
    // O profissional que agenda com um colega compartilha o paciente; não libera acesso para si.
    if (existente || alvo[1] === ator?.id) return;
    if (!tem(ator, 'prontuarios.compartilhar') || !acessosDe(db, ator, 'atendimento').has(alvo[0])) {
      throw new Error('Este profissional não tem acesso ao paciente. Peça a quem o atende para compartilhar.');
    }
  }
  if (existente) existente.tipo = tipo;
  else db.paciente_acessos.push(novoAcesso(alvo[0], alvo[1], tipo, ator?.id));
}
