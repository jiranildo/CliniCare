/**
 * Acesso por paciente no modo local de demonstração.
 * Espelha as regras de supabase/schema.sql (paciente_acessos); no Supabase quem
 * garante a restrição é a RLS, não este arquivo.
 */
const COLUNA_PACIENTE = {
  pacientes: 'id',
  agendamentos: 'paciente_id',
  anamneses: 'paciente_id',
  evolucoes: 'paciente_id',
  relatorios_gerados: 'paciente_id',
  paciente_arquivos: 'paciente_id',
  atividades: 'paciente_id',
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

/** O portal do paciente não passa por aqui: as telas dele já buscam o próprio cadastro. */
const ehRestrito = (ator) =>
  Boolean(ator) && !tem(ator, 'pacientes.view_all') && PERMISSOES_DE_EQUIPE.some((p) => tem(ator, p));

export function filtrarPorAcesso(db, tabela, linhas, ator) {
  if (!ehRestrito(ator)) return linhas;
  const coluna = tabela === 'paciente_acessos' ? 'paciente_id' : COLUNA_PACIENTE[tabela];
  if (!coluna || (tabela === 'paciente_acessos' && tem(ator, 'pacientes.acessos.manage'))) return linhas;
  const liberados = acessosDe(db, ator);
  return linhas.filter(
    (l) => liberados.has(l[coluna]) || (tabela === 'agendamentos' && l.profissional_id === ator.id)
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

/** Agendar com um profissional libera o paciente para ele; cadastrar libera para quem cadastrou. */
export function vincularAtendimento(db, tabela, novo, anterior, ator) {
  let alvo = null;
  if (tabela === 'pacientes' && !anterior && ehRestrito(ator)) {
    alvo = [novo.id, ator.id];
  } else if (
    tabela === 'agendamentos' &&
    tem(ator, 'pacientes.view_all') &&
    novo.paciente_id &&
    novo.profissional_id &&
    novo.status !== 'cancelado' &&
    !(anterior && anterior.paciente_id === novo.paciente_id && anterior.profissional_id === novo.profissional_id)
  ) {
    alvo = [novo.paciente_id, novo.profissional_id];
  }
  if (!alvo) return;
  const existente = db.paciente_acessos.find((a) => a.paciente_id === alvo[0] && a.profissional_id === alvo[1]);
  if (existente) existente.tipo = 'atendimento';
  else db.paciente_acessos.push(novoAcesso(alvo[0], alvo[1], 'atendimento', ator.id));
}
