/**
 * Catálogo de Produtos / Módulos do CliniCare OS (sem sidebar — padrão RARUS OS).
 *
 * Toda nova tela deve ser registrada aqui e em `ROUTE_PERMISSIONS` (`access-control.js`).
 */

export const DEFAULT_PRODUCT_ID = 'inicio-atendimento';

export const PRODUCTS_CATALOG = [
  {
    id: 'inicio-atendimento',
    title: 'Início & Painéis',
    shortTitle: 'Início & Painéis',
    description: 'Visão executiva da clínica e painéis rápidos por função.',
    iconName: 'LayoutDashboard',
    colorClass: 'from-[#1B365D] to-[#0a1628]',
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard Geral',
        description: 'KPIs de atendimento, pacientes ativos, receita e vencimentos.',
        href: '/Dashboard',
        iconName: 'LayoutDashboard',
        colorClass: 'from-[#1B365D] to-[#2c5282]',
        status: 'available',
      },
      {
        id: 'area-profissional',
        label: 'Área do Profissional',
        description: 'Painel do dia para terapeutas e médicos com sessões e registros.',
        href: '/AreaProfissional',
        iconName: 'Stethoscope',
        colorClass: 'from-violet-600 to-purple-700',
        status: 'available',
      },
      {
        id: 'area-secretaria',
        label: 'Área da Secretária',
        description: 'Recepção, check-in, confirmações e atendimentos do dia.',
        href: '/AreaSecretaria',
        iconName: 'ClipboardCheck',
        colorClass: 'from-sky-600 to-blue-700',
        status: 'available',
      },
    ],
  },
  {
    id: 'colaboracao',
    title: 'Colaboração',
    shortTitle: 'Colaboração',
    description: 'E-mail, mural da equipe e chamados internos.',
    iconName: 'MessagesSquare',
    colorClass: 'from-indigo-600 to-[#1B365D]',
    items: [
      {
        id: 'clinic-mail',
        label: 'Clinic Mail',
        description: 'Seu Gmail dentro do CliniCare: ler, responder e enviar.',
        href: '/ClinicMail',
        iconName: 'Mail',
        colorClass: 'from-rose-600 to-orange-600',
        status: 'available',
      },
      {
        id: 'clinic-social',
        label: 'Clinic Social',
        description: 'Mural da equipe com publicações, curtidas e comentários.',
        href: '/ClinicSocial',
        iconName: 'Radio',
        colorClass: 'from-violet-600 to-indigo-700',
        status: 'available',
      },
      {
        id: 'chamados',
        label: 'Chamados',
        description: 'Abertura e acompanhamento de pedidos e problemas.',
        href: '/Chamados',
        iconName: 'LifeBuoy',
        colorClass: 'from-sky-600 to-blue-700',
        status: 'available',
      },
    ],
  },
  {
    id: 'agenda-consultas',
    title: 'Agenda & Atividades',
    shortTitle: 'Agenda & Consultas',
    description: 'Gestão de horários, recorrências, consultas e atividades terapêuticas.',
    iconName: 'CalendarDays',
    colorClass: 'from-sky-600 to-indigo-700',
    items: [
      {
        id: 'agenda',
        label: 'Agenda Visual',
        description: 'Grade semanal e diária com detecção de conflitos e drag-and-drop.',
        href: '/Agenda',
        iconName: 'Calendar',
        colorClass: 'from-[#1B365D] to-sky-700',
        status: 'available',
      },
      {
        id: 'agendamentos',
        label: 'Agendamentos',
        description: 'Listagem completa, filtros, status e agendamentos recorrentes.',
        href: '/Agendamentos',
        iconName: 'CalendarClock',
        colorClass: 'from-indigo-600 to-blue-700',
        status: 'available',
      },
      {
        id: 'atividades',
        label: 'Atividades',
        description: 'Plano de exercícios, orientações e tarefas por paciente.',
        href: '/Atividades',
        iconName: 'CheckSquare',
        colorClass: 'from-teal-600 to-emerald-700',
        status: 'available',
      },
    ],
  },
  {
    id: 'pacientes-clinico',
    title: 'Pacientes & Clínico',
    shortTitle: 'Pacientes & Clínico',
    description: 'Prontuário eletrônico, anamnese, evoluções e relatórios assistidos por IA.',
    iconName: 'Users',
    colorClass: 'from-violet-600 to-indigo-800',
    items: [
      {
        id: 'pacientes',
        label: 'Pacientes',
        description: 'Cadastro completo, responsáveis, documentos e histórico.',
        href: '/Pacientes',
        iconName: 'Users',
        colorClass: 'from-purple-600 to-violet-700',
        status: 'available',
      },
      {
        id: 'prontuarios',
        label: 'Prontuários',
        description: 'Ficha clínica, anamneses, evoluções diárias e relatórios com IA.',
        href: '/Prontuarios',
        iconName: 'FileHeart',
        colorClass: 'from-[#1B365D] to-violet-700',
        status: 'available',
      },
    ],
  },
  {
    id: 'comercial-contratos',
    title: 'Contratos & Pacotes',
    shortTitle: 'Contratos & Pacotes',
    description: 'Modelos jurídicos, contratos ativos e pacotes de sessões.',
    iconName: 'FileSignature',
    colorClass: 'from-[#C5A059] to-[#8a6d33]',
    items: [
      {
        id: 'contratos',
        label: 'Contratos',
        description: 'Contratos firmados, vigências, valores mensais e status.',
        href: '/Contratos',
        iconName: 'FileSignature',
        colorClass: 'from-[#C5A059] to-[#8a6d33]',
        status: 'available',
      },
      {
        id: 'contrato-modelos',
        label: 'Modelos de Contrato',
        description: 'Templates reutilizáveis com variáveis dinâmicas.',
        href: '/ContratoModelos',
        iconName: 'FileCode2',
        colorClass: 'from-amber-600 to-orange-700',
        status: 'available',
      },
      {
        id: 'pacotes',
        label: 'Pacotes de Serviço',
        description: 'Combos de sessões e condições comerciais da clínica.',
        href: '/Pacotes',
        iconName: 'Package',
        colorClass: 'from-[#1B365D] to-[#C5A059]',
        status: 'available',
      },
    ],
  },
  {
    id: 'financeiro-fiscal',
    title: 'Financeiro & Fiscal',
    shortTitle: 'Financeiro & Fiscal',
    description: 'Controle de recebimentos, inadimplência, mensalidades e notas fiscais.',
    iconName: 'DollarSign',
    colorClass: 'from-emerald-600 to-teal-800',
    items: [
      {
        id: 'financeiro',
        label: 'Gestão Financeira',
        description: 'Recebimentos, cobranças por paciente e emissão de notas fiscais.',
        href: '/Financeiro',
        iconName: 'DollarSign',
        colorClass: 'from-emerald-600 to-green-700',
        status: 'available',
      },
      {
        id: 'contas',
        label: 'Contas a Pagar e Receber',
        description: 'Títulos, parcelas, aprovações e baixas.',
        href: '/Contas',
        iconName: 'ArrowLeftRight',
        colorClass: 'from-teal-600 to-emerald-700',
        status: 'available',
      },
      {
        id: 'tesouraria',
        label: 'Tesouraria',
        description: 'Saldos, extratos, movimentos e transferências.',
        href: '/Tesouraria',
        iconName: 'Landmark',
        colorClass: 'from-[#1B365D] to-emerald-700',
        status: 'available',
      },
      {
        id: 'controladoria',
        label: 'Controladoria',
        description: 'DRE, orçamento, fluxo de caixa e plano de contas.',
        href: '/Controladoria',
        iconName: 'ChartPie',
        colorClass: 'from-[#C5A059] to-[#8a6d33]',
        status: 'available',
      },
    ],
  },
  {
    id: 'equipe-estrutura',
    title: 'Equipe & Estrutura',
    shortTitle: 'Equipe & Estrutura',
    description: 'Corpo clínico, especialidades e controle de estoque/materiais.',
    iconName: 'Building2',
    colorClass: 'from-slate-700 to-[#1B365D]',
    items: [
      {
        id: 'profissionais',
        label: 'Profissionais',
        description: 'Equipe clínica, conselhos de classe, agendas e acessos.',
        href: '/Profissionais',
        iconName: 'UserCog',
        colorClass: 'from-[#1B365D] to-slate-700',
        status: 'available',
      },
      {
        id: 'estoque',
        label: 'Estoque & Materiais',
        description: 'Controle de insumos, alertas de estoque mínimo e movimentações.',
        href: '/Estoque',
        iconName: 'Boxes',
        colorClass: 'from-orange-500 to-amber-600',
        status: 'available',
      },
      {
        id: 'empresas',
        label: 'Empresas',
        description: 'Fornecedores, convênios, parceiros e seus contatos.',
        href: '/Empresas',
        iconName: 'Building2',
        colorClass: 'from-sky-700 to-[#1B365D]',
        status: 'available',
      },
    ],
  },
  {
    id: 'portal-paciente',
    title: 'Portal do Paciente',
    shortTitle: 'Portal do Paciente',
    description: 'Experiência self-service de agendamentos, prontuário e pagamentos.',
    iconName: 'HeartHandshake',
    colorClass: 'from-teal-600 to-cyan-700',
    items: [
      {
        id: 'area-paciente',
        label: 'Minha Área',
        description: 'Resumo de próximas consultas e pendências do paciente.',
        href: '/AreaPaciente',
        iconName: 'Home',
        colorClass: 'from-teal-600 to-cyan-700',
        status: 'available',
      },
      {
        id: 'meus-agendamentos',
        label: 'Meus Agendamentos',
        description: 'Histórico e próximas sessões agendadas.',
        href: '/MeusAgendamentos',
        iconName: 'CalendarCheck2',
        colorClass: 'from-sky-600 to-cyan-700',
        status: 'available',
      },
      {
        id: 'meu-prontuario',
        label: 'Meu Prontuário',
        description: 'Resumo clínico e documentos compartilhados.',
        href: '/MeuProntuario',
        iconName: 'ClipboardList',
        colorClass: 'from-violet-600 to-indigo-700',
        status: 'available',
      },
      {
        id: 'meus-pagamentos',
        label: 'Meus Pagamentos',
        description: 'Faturas, quitações e histórico financeiro.',
        href: '/MeusPagamentos',
        iconName: 'Receipt',
        colorClass: 'from-emerald-600 to-teal-700',
        status: 'available',
      },
    ],
  },
  {
    id: 'administracao-seguranca',
    title: 'Administração & Segurança',
    shortTitle: 'Segurança & Acessos',
    description: 'Gestão de usuários, perfis, matriz de permissões, senhas e auditoria.',
    iconName: 'ShieldCheck',
    colorClass: 'from-[#0a1628] to-[#1B365D]',
    items: [
      {
        id: 'usuarios',
        label: 'Usuários',
        description: 'Contas de acesso, vínculos de perfil, bloqueio e troca de senha.',
        href: '/Usuarios',
        iconName: 'UsersRound',
        colorClass: 'from-[#1B365D] to-[#0a1628]',
        status: 'available',
      },
      {
        id: 'perfis-acesso',
        label: 'Perfis de Acesso',
        description: 'Criação de papéis, escopos e restauração dos perfis padrão.',
        href: '/PerfisAcesso',
        iconName: 'Shield',
        colorClass: 'from-[#C5A059] to-[#8a6d33]',
        status: 'available',
      },
      {
        id: 'permissoes',
        label: 'Matriz de Permissões',
        description: 'Controle granular por módulo, funcionalidade e perfil.',
        href: '/Permissoes',
        iconName: 'KeyRound',
        colorClass: 'from-indigo-700 to-[#1B365D]',
        status: 'available',
      },
      {
        id: 'politica-senhas',
        label: 'Política de Senhas',
        description: 'Requisitos de força, expiração e troca obrigatória no 1º acesso.',
        href: '/PoliticaSenhas',
        iconName: 'LockKeyhole',
        colorClass: 'from-slate-700 to-slate-900',
        status: 'available',
      },
      {
        id: 'auditoria',
        label: 'Trilha de Auditoria',
        description: 'Registro de logins, mudanças de permissão e ações sensíveis.',
        href: '/Auditoria',
        iconName: 'ScrollText',
        colorClass: 'from-emerald-700 to-teal-900',
        status: 'available',
      },
      {
        id: 'central-integracao',
        label: 'Central de Integração',
        description: 'Sistemas conectados, endpoints e ocorrências.',
        href: '/CentralIntegracao',
        iconName: 'Network',
        colorClass: 'from-indigo-700 to-sky-700',
        status: 'available',
      },
    ],
  },
];

export function getProductById(productId) {
  return PRODUCTS_CATALOG.find((p) => p.id === productId) || PRODUCTS_CATALOG[0];
}

export function resolveProductByPath(pathname) {
  if (!pathname || pathname === '/') return null;
  const clean = pathname.split('?')[0];
  for (const product of PRODUCTS_CATALOG) {
    const matched = product.items.some(
      (item) => item.href && (clean === item.href || clean.startsWith(`${item.href}/`))
    );
    if (matched) return product;
  }
  return null;
}

export function getAllCatalogItems() {
  return PRODUCTS_CATALOG.flatMap((product) =>
    product.items.map((item) => ({
      ...item,
      productId: product.id,
      productTitle: product.shortTitle || product.title,
    }))
  );
}
