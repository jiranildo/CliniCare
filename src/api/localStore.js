import { PERFIS_PADRAO } from '@/lib/rbac/default-roles';
import { prepararAcessos } from './localAcessos';
import { prepararModulos } from './localModulos';
import { hojeISO, paraISO } from '@/lib/datas';

const DB_KEY = 'clinicare_local_db_v1';
const SESSION_KEY = 'clinicare_local_session_v1';
const MODE_KEY = 'clinicare_data_mode_v1';

const todayISO = hojeISO;
const offsetDateISO = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return paraISO(d);
};
const nowISO = () => new Date().toISOString();

const makeId = (prefix = 'id') =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Seed inicial realista para o ambiente local de demonstração (quando o Supabase
 * está inacessível ou ainda não foi configurado).
 */
export function buildInitialSeed() {
  const roles = PERFIS_PADRAO.map((r) => ({ ...r, permissions: [...r.permissions], created_at: nowISO(), updated_at: nowISO() }));

  const users = [
    {
      id: 'user-admin',
      email: 'admin@clinicare.com',
      password_local: 'admin123',
      full_name: 'Administrador CliniCare',
      role: 'SUPER_ADMIN',
      role_id: 'role-admin',
      especialidade: 'Gestão Clínica',
      status: 'ativo',
      must_change_password: false,
      created_at: nowISO(),
    },
    {
      id: 'user-prof',
      email: 'dra.camila@clinicare.com',
      password_local: 'clinica123',
      full_name: 'Dra. Camila Duarte',
      role: 'PROFISSIONAL',
      role_id: 'role-profissional',
      especialidade: 'Fonoaudiologia',
      registro_conselho: 'CRFa 2-19482',
      status: 'ativo',
      must_change_password: false,
      created_at: nowISO(),
    },
    {
      id: 'user-sec',
      email: 'recepcao@clinicare.com',
      password_local: 'clinica123',
      full_name: 'Mariana Lopes',
      role: 'SECRETARIA',
      role_id: 'role-secretaria',
      especialidade: 'Atendimento & Recepção',
      status: 'ativo',
      must_change_password: false,
      created_at: nowISO(),
    },
    {
      id: 'user-fin',
      email: 'financeiro@clinicare.com',
      password_local: 'clinica123',
      full_name: 'Rafael Mendonça',
      role: 'FINANCEIRO',
      role_id: 'role-financeiro',
      especialidade: 'Controladoria & Financeiro',
      status: 'ativo',
      must_change_password: false,
      created_at: nowISO(),
    },
    {
      id: 'user-pac',
      email: 'paciente@clinicare.com',
      password_local: 'clinica123',
      full_name: 'Lucas Ferreira',
      role: 'PACIENTE',
      role_id: 'role-paciente',
      status: 'ativo',
      must_change_password: false,
      created_at: nowISO(),
    },
  ];

  const pacientes = [
    {
      id: 'pac-1',
      nome_completo: 'Lucas Ferreira',
      email: 'paciente@clinicare.com',
      telefone: '(11) 98765-4321',
      cpf: '123.456.789-00',
      data_nascimento: '2017-04-12',
      status: 'ativo',
      responsavel_nome: 'Carla Ferreira',
      responsavel_financeiro_nome: 'Carla Ferreira',
      valor_sessao: 220,
      created_date: offsetDateISO(-120),
    },
    {
      id: 'pac-2',
      nome_completo: 'Sofia Andrade',
      email: 'sofia.andrade@exemplo.com',
      telefone: '(11) 99123-4567',
      cpf: '234.567.890-11',
      data_nascimento: '2019-09-25',
      status: 'ativo',
      responsavel_nome: 'Bruno Andrade',
      responsavel_financeiro_nome: 'Bruno Andrade',
      valor_sessao: 250,
      created_date: offsetDateISO(-90),
    },
    {
      id: 'pac-3',
      nome_completo: 'Miguel Ribeiro',
      email: 'miguel.ribeiro@exemplo.com',
      telefone: '(11) 98444-1122',
      cpf: '345.678.901-22',
      data_nascimento: '2015-02-08',
      status: 'ativo',
      responsavel_nome: 'Patrícia Ribeiro',
      responsavel_financeiro_nome: 'Patrícia Ribeiro',
      valor_sessao: 200,
      created_date: offsetDateISO(-45),
    },
    {
      id: 'pac-4',
      nome_completo: 'Helena Costa',
      email: 'helena.costa@exemplo.com',
      telefone: '(11) 97222-3344',
      cpf: '456.789.012-33',
      data_nascimento: '1988-11-19',
      status: 'ativo',
      responsavel_nome: 'Helena Costa',
      responsavel_financeiro_nome: 'Helena Costa',
      valor_sessao: 280,
      created_date: offsetDateISO(-30),
    },
  ];

  const profissionais = [
    {
      id: 'user-prof',
      full_name: 'Dra. Camila Duarte',
      nome: 'Dra. Camila Duarte',
      email: 'dra.camila@clinicare.com',
      especialidade: 'Fonoaudiologia',
      registro_conselho: 'CRFa 2-19482',
      role: 'PROFISSIONAL',
      status: 'ativo',
    },
    {
      id: 'prof-2',
      full_name: 'Dr. Henrique Azevedo',
      nome: 'Dr. Henrique Azevedo',
      email: 'dr.henrique@clinicare.com',
      especialidade: 'Psicologia Infantil',
      registro_conselho: 'CRP 06/148920',
      role: 'PROFISSIONAL',
      status: 'ativo',
    },
  ];

  const agendamentos = [
    {
      id: 'ag-1',
      paciente_id: 'pac-1',
      paciente_nome: 'Lucas Ferreira',
      profissional_id: 'user-prof',
      profissional_nome: 'Dra. Camila Duarte',
      data: todayISO(),
      horario: '09:00',
      duracao: 50,
      tipo_consulta: 'retorno',
      status: 'confirmado',
      valor: 220,
      observacoes: 'Sessão semanal de acompanhamento.',
    },
    {
      id: 'ag-2',
      paciente_id: 'pac-2',
      paciente_nome: 'Sofia Andrade',
      profissional_id: 'user-prof',
      profissional_nome: 'Dra. Camila Duarte',
      data: todayISO(),
      horario: '10:30',
      duracao: 50,
      tipo_consulta: 'retorno',
      status: 'agendado',
      valor: 250,
      observacoes: 'Avaliação de progresso fonético.',
    },
    {
      id: 'ag-3',
      paciente_id: 'pac-3',
      paciente_nome: 'Miguel Ribeiro',
      profissional_id: 'prof-2',
      profissional_nome: 'Dr. Henrique Azevedo',
      data: offsetDateISO(1),
      horario: '14:00',
      duracao: 60,
      tipo_consulta: 'primeira_vez',
      status: 'agendado',
      valor: 200,
      observacoes: 'Anamnese inicial com responsáveis.',
    },
    {
      id: 'ag-4',
      paciente_id: 'pac-4',
      paciente_nome: 'Helena Costa',
      profissional_id: 'user-prof',
      profissional_nome: 'Dra. Camila Duarte',
      data: offsetDateISO(-2),
      horario: '16:00',
      duracao: 50,
      tipo_consulta: 'retorno',
      status: 'concluido',
      valor: 280,
      observacoes: 'Alta evolução vocal.',
    },
  ];

  const contratos = [
    {
      id: 'ctr-1',
      paciente_id: 'pac-1',
      paciente_nome: 'Lucas Ferreira',
      titulo: 'Plano Mensal Fonoaudiologia — 4 sessões',
      valor_mensal: 880,
      valor_sessao: 220,
      frequencia: 'semanal',
      status: 'ativo',
      data_inicio: offsetDateISO(-120),
      created_date: offsetDateISO(-120),
    },
    {
      id: 'ctr-2',
      paciente_id: 'pac-2',
      paciente_nome: 'Sofia Andrade',
      titulo: 'Plano Mensal Intensivo — 4 sessões',
      valor_mensal: 1000,
      valor_sessao: 250,
      frequencia: 'semanal',
      status: 'ativo',
      data_inicio: offsetDateISO(-90),
      created_date: offsetDateISO(-90),
    },
  ];

  const contratos_modelo = [
    {
      id: 'mod-1',
      titulo: 'Contrato Padrão de Prestação de Serviços Clínicos',
      categoria: 'fonoaudiologia',
      conteudo: 'Pelo presente instrumento, a clínica CliniCare presta serviços de acompanhamento terapêutico para {{paciente_nome}}, com valor mensal de {{valor_mensal}}.',
      ativo: true,
      created_date: offsetDateISO(-180),
    },
  ];

  const pacotes_servico = [
    {
      id: 'pkg-1',
      nome: 'Pacote Mensal (4 sessões)',
      descricao: 'Acompanhamento semanal de 50 minutos.',
      quantidade_sessoes: 4,
      valor_total: 880,
      ativo: true,
    },
    {
      id: 'pkg-2',
      nome: 'Pacote Trimestral (12 sessões)',
      descricao: 'Plano com desconto para continuidade terapêutica.',
      quantidade_sessoes: 12,
      valor_total: 2400,
      ativo: true,
    },
  ];

  const pagamentos = [
    {
      id: 'pay-1',
      paciente_id: 'pac-1',
      paciente_nome: 'Lucas Ferreira',
      descricao: 'Mensalidade Fonoaudiologia',
      valor: 880,
      valor_pago: 880,
      data_vencimento: offsetDateISO(-5),
      data_pagamento: offsetDateISO(-6),
      status: 'pago',
      forma_pagamento: 'pix',
    },
    {
      id: 'pay-2',
      paciente_id: 'pac-2',
      paciente_nome: 'Sofia Andrade',
      descricao: 'Mensalidade Intensiva',
      valor: 1000,
      valor_pago: 0,
      data_vencimento: offsetDateISO(3),
      status: 'pendente',
      forma_pagamento: 'boleto',
    },
    {
      id: 'pay-3',
      paciente_id: 'pac-3',
      paciente_nome: 'Miguel Ribeiro',
      descricao: 'Avaliação Inicial',
      valor: 200,
      valor_pago: 0,
      data_vencimento: offsetDateISO(-4),
      status: 'atrasado',
      forma_pagamento: 'pix',
    },
  ];

  const notas_fiscais = [
    {
      id: 'nf-1',
      paciente_id: 'pac-1',
      paciente_nome: 'Lucas Ferreira',
      numero_nota: '2026-000145',
      mes_referencia: todayISO().slice(0, 7),
      data_emissao: offsetDateISO(-5),
      valor_total: 880,
      quantidade_consultas: 4,
      descricao_servicos: 'Sessões de fonoaudiologia clínica.',
      status: 'emitida',
    },
  ];

  const evolucoes = [
    {
      id: 'ev-1',
      paciente_id: 'pac-1',
      paciente_nome: 'Lucas Ferreira',
      profissional_id: 'user-prof',
      profissional_nome: 'Dra. Camila Duarte',
      data_atendimento: offsetDateISO(-7),
      descricao: 'Boa articulação de fonemas fricativos. Mantém engajamento nas atividades lúdicas.',
      valor_sessao: 220,
      status: 'concluido',
    },
    {
      id: 'ev-2',
      paciente_id: 'pac-2',
      paciente_nome: 'Sofia Andrade',
      profissional_id: 'user-prof',
      profissional_nome: 'Dra. Camila Duarte',
      data_atendimento: offsetDateISO(-3),
      descricao: 'Avanço expressivo em consciência fonológica. Orientada família para reforço domiciliar.',
      valor_sessao: 250,
      status: 'concluido',
    },
  ];

  const anamneses = [
    {
      id: 'ana-1',
      paciente_id: 'pac-1',
      paciente_nome: 'Lucas Ferreira',
      queixa_principal: 'Dificuldade na articulação de fonemas /r/ e /s/.',
      historico: 'Desenvolvimento motor adequado; início de fala aos 2 anos.',
      created_date: offsetDateISO(-120),
    },
  ];

  const estoque_itens = [
    {
      id: 'est-1',
      nome: 'Luvas descartáveis (caixa c/ 100)',
      categoria: 'Descartáveis',
      quantidade: 12,
      estoque_minimo: 5,
      unidade: 'caixa',
      valor_unitario: 29.9,
    },
    {
      id: 'est-2',
      nome: 'Espátulas de madeira (pct c/ 100)',
      categoria: 'Fonoaudiologia',
      quantidade: 3,
      estoque_minimo: 5,
      unidade: 'pacote',
      valor_unitario: 18.5,
    },
    {
      id: 'est-3',
      nome: 'Álcool 70% (1L)',
      categoria: 'Higienização',
      quantidade: 8,
      estoque_minimo: 4,
      unidade: 'frasco',
      valor_unitario: 14.0,
    },
  ];

  const atividades = [
    {
      id: 'atv-1',
      paciente_id: 'pac-1',
      paciente_nome: 'Lucas Ferreira',
      titulo: 'Exercícios de respiração e sopro',
      descricao: 'Praticar 10 minutos por dia com canudo e algodão.',
      tipo: 'exercicio',
      status: 'em_andamento',
      data_limite: offsetDateISO(5),
    },
    {
      id: 'atv-2',
      paciente_id: 'pac-2',
      paciente_nome: 'Sofia Andrade',
      titulo: 'Jogo de rimas em família',
      descricao: 'Realizar lista de 10 pares de palavras que rimam.',
      tipo: 'orientacao',
      status: 'pendente',
      data_limite: offsetDateISO(7),
    },
  ];

  const password_policies = [
    {
      id: 'policy-default',
      min_length: 6,
      require_uppercase: false,
      require_number: true,
      require_special: false,
      force_change_first_login: true,
      expiration_days: 90,
      max_attempts: 5,
      updated_at: nowISO(),
    },
  ];

  const audit_logs = [
    {
      id: 'aud-1',
      action: 'SYSTEM_SEED',
      entity: 'system',
      entity_id: 'local-db',
      user_id: 'system',
      user_name: 'CliniCare OS',
      user_email: 'sistema@clinicare.com',
      details: 'Base local inicializada com perfis padrão RBAC e dados de demonstração.',
      created_at: nowISO(),
    },
  ];

  return {
    roles,
    users,
    pacientes,
    profissionais,
    agendamentos,
    contratos,
    contratos_modelo,
    contratos_pacote: [],
    pacotes_servico,
    estoque_itens,
    financeiro: [],
    pagamentos,
    recebimentos: [],
    notas_fiscais,
    atividades,
    anamneses,
    evolucoes,
    prontuarios: [],
    relatorios_gerados: [],
    password_policies,
    audit_logs,
  };
}

export function loadLocalDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      const seed = prepararModulos(prepararAcessos(buildInitialSeed()));
      localStorage.setItem(DB_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.roles) || parsed.roles.length === 0) {
      parsed.roles = PERFIS_PADRAO.map((r) => ({ ...r, permissions: [...r.permissions], created_at: nowISO(), updated_at: nowISO() }));
    }
    if (!Array.isArray(parsed.audit_logs)) parsed.audit_logs = [];
    if (!Array.isArray(parsed.password_policies) || parsed.password_policies.length === 0) {
      parsed.password_policies = buildInitialSeed().password_policies;
    }
    return prepararModulos(prepararAcessos(parsed));
  } catch {
    return prepararModulos(prepararAcessos(buildInitialSeed()));
  }
}

export function saveLocalDb(db) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch (e) {
    console.warn('[LocalStore] Falha ao persistir no localStorage:', e);
  }
}

export function resetLocalDb() {
  const seed = prepararModulos(prepararAcessos(buildInitialSeed()));
  saveLocalDb(seed);
  return seed;
}

export function getLocalSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setLocalSession(session) {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignora
  }
}

export function getDataMode() {
  try {
    return localStorage.getItem(MODE_KEY) || 'auto';
  } catch {
    return 'auto';
  }
}

export function setDataMode(mode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // ignora
  }
}

export function sortRows(rows, sortStr) {
  if (!sortStr || !Array.isArray(rows)) return [...(rows || [])];
  const desc = sortStr.startsWith('-');
  const col = desc ? sortStr.slice(1) : sortStr;
  return [...rows].sort((a, b) => {
    const av = a?.[col] ?? '';
    const bv = b?.[col] ?? '';
    if (av < bv) return desc ? 1 : -1;
    if (av > bv) return desc ? -1 : 1;
    return 0;
  });
}

export function appendLocalAudit(db, { action, entity, entity_id, user, details, before = null, after = null }) {
  if (!Array.isArray(db.audit_logs)) db.audit_logs = [];
  db.audit_logs.unshift({
    id: makeId('aud'),
    action,
    entity,
    entity_id: entity_id || null,
    user_id: user?.id || 'system',
    user_name: user?.full_name || user?.name || 'Sistema',
    user_email: user?.email || 'sistema@clinicare.com',
    details: details || '',
    before,
    after,
    created_at: nowISO(),
  });
  // Mantém histórico enxuto no navegador
  if (db.audit_logs.length > 500) {
    db.audit_logs = db.audit_logs.slice(0, 500);
  }
}

export { makeId, nowISO };
