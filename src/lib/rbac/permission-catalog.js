/**
 * Catálogo completo de permissões granulares do CliniCare OS.
 * Espelha a organização do RARUS OS: domínio -> lista de códigos com rótulo e descrição.
 */
export const ALL_SYSTEM_PERMISSIONS = [
  {
    category: 'Início & Painéis',
    permissions: [
      { code: 'dashboard.view', label: 'Ver Dashboard Geral', description: 'Acessa indicadores gerais, gráficos de atendimento e visão financeira consolidada.' },
      { code: 'area.profissional.view', label: 'Acessar Área do Profissional', description: 'Painel operacional do profissional com atendimentos do dia.' },
      { code: 'area.secretaria.view', label: 'Acessar Área da Secretária', description: 'Painel operacional de recepção e confirmação de agenda.' },
      { code: 'area.paciente.view', label: 'Acessar Área do Paciente', description: 'Portal de autoatendimento do paciente.' },
    ],
  },
  {
    category: 'Agenda & Atividades',
    permissions: [
      { code: 'agenda.view', label: 'Ver Agenda', description: 'Visualiza a grade de horários da clínica.' },
      { code: 'agenda.manage', label: 'Gerenciar Agenda', description: 'Cria, move e altera agendamentos diretamente na grade.' },
      { code: 'agendamentos.view', label: 'Ver Agendamentos', description: 'Consulta a lista e histórico de agendamentos.' },
      { code: 'agendamentos.manage', label: 'Gerenciar Agendamentos', description: 'Cria, edita, confirma e cancela agendamentos.' },
      { code: 'painel.view', label: 'Abrir o Painel de Chamada', description: 'Tela da TV da recepção, com o nome de quem espera e de quem foi chamado.' },
      { code: 'salas.manage', label: 'Gerenciar Salas', description: 'Cadastra as salas e consultórios usados na chamada.' },
      { code: 'atividades.view', label: 'Ver Atividades', description: 'Consulta tarefas e atividades terapêuticas.' },
      { code: 'atividades.manage', label: 'Gerenciar Atividades', description: 'Cria, edita e conclui atividades terapêuticas.' },
    ],
  },
  {
    category: 'Pacientes & Prontuários',
    permissions: [
      { code: 'pacientes.view', label: 'Ver Pacientes', description: 'Acessa cadastro e dados gerais de pacientes.' },
      { code: 'pacientes.view_all', label: 'Acessar Todos os Pacientes', description: 'Sem esta permissão, o usuário acessa só os pacientes que atende ou que foram compartilhados com ele.' },
      { code: 'pacientes.acessos.manage', label: 'Gerenciar Acessos por Paciente', description: 'Define quais profissionais acessam cada paciente.' },
      { code: 'pacientes.manage', label: 'Gerenciar Pacientes', description: 'Cadastra, edita e inativa pacientes.' },
      { code: 'prontuarios.view', label: 'Ver Prontuários', description: 'Acessa ficha clínica, anamnese e evoluções.' },
      { code: 'prontuarios.manage', label: 'Editar Prontuários', description: 'Registra anamneses, evoluções e anexos clínicos.' },
      { code: 'prontuarios.compartilhar', label: 'Compartilhar Pacientes', description: 'Libera os pacientes que atende para outros profissionais.' },
      { code: 'relatorios.ai.generate', label: 'Gerar Relatórios com IA', description: 'Utiliza geração assistida de relatórios clínicos.' },
    ],
  },
  {
    category: 'Contratos & Pacotes',
    permissions: [
      { code: 'contratos.view', label: 'Ver Contratos', description: 'Consulta contratos firmados com pacientes.' },
      { code: 'contratos.manage', label: 'Gerenciar Contratos', description: 'Cria, edita e encerra contratos.' },
      { code: 'contrato_modelos.manage', label: 'Gerenciar Modelos de Contrato', description: 'Cria e mantém modelos reutilizáveis de contrato.' },
      { code: 'pacotes.view', label: 'Ver Pacotes', description: 'Consulta pacotes de serviços oferecidos.' },
      { code: 'pacotes.manage', label: 'Gerenciar Pacotes', description: 'Cria e altera pacotes de sessões.' },
    ],
  },
  {
    category: 'Financeiro & Fiscal',
    permissions: [
      { code: 'financeiro.view', label: 'Ver Financeiro', description: 'Visualiza cobranças, recebimentos e situação financeira.' },
      { code: 'financeiro.manage', label: 'Gerenciar Financeiro', description: 'Registra pagamentos, renegociações e baixas.' },
      { code: 'notafiscal.manage', label: 'Gerenciar Notas Fiscais', description: 'Emite, edita e acompanha notas fiscais.' },
      { code: 'financeiro.aprovar', label: 'Aprovar Pagamentos', description: 'Libera contas a pagar para a baixa.' },
    ],
  },
  {
    category: 'Equipe & Estrutura',
    permissions: [
      { code: 'profissionais.view', label: 'Ver Profissionais', description: 'Consulta a equipe clínica e especialidades.' },
      { code: 'profissionais.manage', label: 'Gerenciar Profissionais', description: 'Cadastra e edita profissionais e vínculos.' },
      { code: 'especialidades.manage', label: 'Gerenciar Especialidades', description: 'Cadastra especialidades e os modelos de fichas, receitas, atestados e pareceres.' },
      { code: 'estoque.view', label: 'Ver Estoque', description: 'Consulta itens e saldo de materiais.' },
      { code: 'estoque.manage', label: 'Gerenciar Estoque', description: 'Cadastra itens e movimenta entradas/saídas.' },
      { code: 'empresas.view', label: 'Ver Fornecedores e Convênios', description: 'Consulta fornecedores, convênios e parceiros.' },
      { code: 'empresas.manage', label: 'Gerenciar Fornecedores e Convênios', description: 'Cadastra e edita essas empresas, seus contatos e dados bancários.' },
    ],
  },
  {
    category: 'Colaboração',
    permissions: [
      { code: 'mail.use', label: 'Usar o Clinic Mail', description: 'Conecta a própria conta Google e usa o e-mail.' },
      { code: 'social.view', label: 'Ver o Clinic Social', description: 'Lê, curte e comenta publicações.' },
      { code: 'social.post', label: 'Publicar no Clinic Social', description: 'Cria publicações para a equipe.' },
      { code: 'social.moderar', label: 'Moderar o Clinic Social', description: 'Fixa e apaga publicações de qualquer pessoa.' },
      { code: 'chamados.abrir', label: 'Abrir Chamados', description: 'Abre e acompanha os próprios chamados.' },
      { code: 'chamados.atender', label: 'Atender Chamados', description: 'Vê e responde todos os chamados.' },
    ],
  },
  {
    category: 'Controladoria',
    permissions: [
      { code: 'controladoria.view', label: 'Ver Controladoria', description: 'Consulta DRE, orçamento e fluxo de caixa.' },
      { code: 'controladoria.manage', label: 'Gerenciar Controladoria', description: 'Edita orçamento, plano de contas e centros de custo.' },
    ],
  },
  {
    category: 'Portal do Paciente',
    permissions: [
      { code: 'portal.agendamentos.view', label: 'Meus Agendamentos', description: 'Paciente visualiza os próprios agendamentos.' },
      { code: 'portal.prontuario.view', label: 'Meu Prontuário', description: 'Paciente visualiza resumo do próprio prontuário.' },
      { code: 'portal.pagamentos.view', label: 'Meus Pagamentos', description: 'Paciente visualiza boletos e pagamentos próprios.' },
    ],
  },
  {
    category: 'Administração & Segurança',
    permissions: [
      { code: 'security.users.manage', label: 'Gerenciar Usuários', description: 'Cria, edita, inativa usuários e força troca de senha.' },
      { code: 'security.roles.manage', label: 'Gerenciar Perfis e Permissões', description: 'Edita perfis de acesso e a matriz de permissões.' },
      { code: 'security.password_policy.manage', label: 'Política de Senhas', description: 'Configura regras de complexidade e troca obrigatória.' },
      { code: 'audit.view', label: 'Ver Trilha de Auditoria', description: 'Consulta registros de ações e alterações do sistema.' },
      { code: 'clinica.manage', label: 'Editar Minha Empresa', description: 'Altera os dados cadastrais e fiscais da clínica.' },
      { code: 'integracoes.manage', label: 'Gerenciar Integrações', description: 'Acessa a Central de Integração: provedores, chaves, limites e consumo.' },
    ],
  },
];

export const ALL_PERMISSION_CODES = ALL_SYSTEM_PERMISSIONS.flatMap((group) =>
  group.permissions.map((perm) => perm.code)
);

export const PERMISSION_MAP = new Map(
  ALL_SYSTEM_PERMISSIONS.flatMap((group) =>
    group.permissions.map((perm) => [perm.code, { ...perm, category: group.category }])
  )
);
