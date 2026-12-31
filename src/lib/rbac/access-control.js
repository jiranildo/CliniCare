/**
 * Fonte única de verdade de controle de acesso a rotas (RBAC).
 *
 * Módulo puro (sem React): o seletor de produtos, o Launchpad, a busca global
 * (Ctrl+K) e o RouteAccessGuard consomem todos daqui — mesmo padrão do RARUS OS.
 *
 * Regra: a permissão é satisfeita por QUALQUER um dos códigos listados (OR).
 * Admin (SUPER_ADMIN / TENANT_ADMIN) passa por tudo, sempre.
 */

export const ADMIN_ROLES = ['SUPER_ADMIN', 'TENANT_ADMIN', 'admin'];

export const isAdminRole = (role) => {
  if (!role) return false;
  return ADMIN_ROLES.includes(String(role));
};

/** Código de papel atual equivalente aos códigos antigos (admin, profissional, secretaria...). */
export const normalizeRoleCode = (role) => {
  if (isAdminRole(role)) return 'SUPER_ADMIN';
  if (role === 'user' || role === 'profissional_saude') return 'PROFISSIONAL';
  return role ? String(role).toUpperCase() : '';
};

/**
 * Rotas deliberadamente abertas a qualquer usuário autenticado.
 */
export const PUBLIC_AUTHENTICATED_ROUTES = [
  '/',
  '/Home',
  '/Launchpad',
];

/**
 * Mapa rota -> permissões aceitas.
 * A resolução utiliza o prefixo MAIS LONGO que casar.
 */
export const ROUTE_PERMISSIONS = {
  // Início & Painéis
  '/Dashboard': ['dashboard.view'],
  '/AreaProfissional': ['area.profissional.view'],
  '/AreaSecretaria': ['area.secretaria.view'],
  '/AreaPaciente': ['area.paciente.view', 'portal.agendamentos.view'],

  // Agenda & Atividades
  '/Agenda': ['agenda.view', 'agenda.manage'],
  '/Agendamentos': ['agendamentos.view', 'agendamentos.manage'],
  '/FilaAtendimento': ['agenda.view', 'agenda.manage', 'agendamentos.view', 'agendamentos.manage'],
  '/PainelChamada': ['painel.view'],
  '/HorariosAtendimento': ['agenda.manage'],
  '/Atividades': ['atividades.view', 'atividades.manage'],

  // Pacientes & Prontuários
  '/Pacientes': ['pacientes.view', 'pacientes.manage'],
  '/Prontuarios': ['prontuarios.view', 'prontuarios.manage'],
  '/Atendimento': ['prontuarios.view', 'prontuarios.manage'],
  '/RelatoriosAtendimento': ['prontuarios.view', 'prontuarios.manage'],

  // Contratos & Pacotes
  '/Contratos': ['contratos.view', 'contratos.manage'],
  '/ContratoModelos': ['contrato_modelos.manage', 'contratos.manage'],
  '/Pacotes': ['pacotes.view', 'pacotes.manage'],

  // Financeiro & Fiscal
  '/Financeiro': ['financeiro.view', 'financeiro.manage', 'notafiscal.manage'],

  // Equipe & Estrutura
  '/Profissionais': ['profissionais.view', 'profissionais.manage'],
  '/Especialidades': ['especialidades.manage'],
  '/Estoque': ['estoque.view', 'estoque.manage'],

  // Módulos corporativos
  '/ClinicMail': ['mail.use'],
  '/ClinicSocial': ['social.view', 'social.post', 'social.moderar'],
  '/Chamados': ['chamados.abrir', 'chamados.atender'],
  '/Contas': ['financeiro.view', 'financeiro.manage', 'financeiro.aprovar'],
  '/Tesouraria': ['financeiro.view', 'financeiro.manage'],
  '/Controladoria': ['controladoria.view', 'controladoria.manage'],
  '/Empresas': ['empresas.view', 'empresas.manage'],
  '/MinhaEmpresa': ['clinica.manage'],
  '/CentralIntegracao': ['integracoes.manage'],

  // Plataforma: só o Super Admin da empresa Administradora (ver hasAnyPermission)
  '/EmpresasClientes': ['plataforma'],
  '/PainelAssinaturas': ['plataforma'],

  // Portal do Paciente
  '/MeusAgendamentos': ['portal.agendamentos.view', 'area.paciente.view'],
  '/MeuProntuario': ['portal.prontuario.view', 'area.paciente.view'],
  '/MeusPagamentos': ['portal.pagamentos.view', 'area.paciente.view'],

  // Administração & Segurança
  '/Usuarios': ['security.users.manage'],
  '/PerfisAcesso': ['security.roles.manage'],
  '/Permissoes': ['security.roles.manage'],
  '/PoliticaSenhas': ['security.password_policy.manage', 'security.users.manage'],
  '/Auditoria': ['audit.view'],
};

const ROUTE_KEYS_BY_SPECIFICITY = Object.keys(ROUTE_PERMISSIONS).sort(
  (a, b) => b.length - a.length
);

const matchesPrefix = (pathname, prefix) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/**
 * Permissões exigidas por uma rota.
 * Retorna `null` quando a rota é aberta a qualquer usuário autenticado.
 */
export function resolveRoutePermissions(pathname) {
  if (!pathname) return null;
  const cleanPath = pathname.split('?')[0];

  const key = ROUTE_KEYS_BY_SPECIFICITY.find((prefix) => matchesPrefix(cleanPath, prefix));
  const publica = PUBLIC_AUTHENTICATED_ROUTES
    .filter((p) => (p === '/' ? cleanPath === '/' : matchesPrefix(cleanPath, p)))
    .sort((a, b) => b.length - a.length)[0];

  if (publica !== undefined && !(key && key.length > publica.length)) {
    return null;
  }
  return key ? ROUTE_PERMISSIONS[key] : null;
}

/**
 * Verifica se o contexto satisfaz ao menos uma das permissões exigidas.
 */
export function hasAnyPermission(required, ctx = {}) {
  if (!required || required.length === 0) return true;
  // Não é permissão de perfil: nem o administrador de uma empresa cliente tem.
  if (required.includes('plataforma')) return Boolean(ctx.empresa?.plataforma);
  if (isAdminRole(ctx.role)) return true;

  const owned = Array.isArray(ctx.permissions) ? ctx.permissions : [];
  if (owned.includes('*')) return true;
  return required.some((code) => owned.includes(code));
}

export function canAccessRoute(pathname, ctx) {
  return hasAnyPermission(resolveRoutePermissions(pathname), ctx);
}

export function canAccessHref(href, ctx) {
  if (!href) return true;
  return canAccessRoute(href, ctx);
}

/**
 * Filtra um catálogo de produtos/grupos pelo acesso do usuário.
 * Um produto só aparece se restar ao menos UM item com destino acessível.
 */
export function filterAccessibleGroups(groups, ctx) {
  const result = [];
  for (const group of groups) {
    const items = group.items.filter((item) => canAccessHref(item.href, ctx));
    const hasReachableItem = items.some((item) => Boolean(item.href));
    if (!hasReachableItem) continue;
    result.push({ ...group, items });
  }
  return result;
}
