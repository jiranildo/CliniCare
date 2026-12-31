import { PRODUCTS_CATALOG } from '../navigation-catalog';
import { PERMISSION_MAP } from './permission-catalog';
import { ROUTE_PERMISSIONS } from './access-control';

/**
 * Vincula cada código de permissão à sua "casa" no catálogo de produtos:
 * [productId, itemId]. Usado pela Matriz de Permissões.
 */
export const CASA_DA_PERMISSAO = {
  // Início & Painéis
  'dashboard.view': ['inicio-atendimento', 'dashboard'],
  'area.profissional.view': ['inicio-atendimento', 'area-profissional'],
  'area.secretaria.view': ['inicio-atendimento', 'area-secretaria'],
  'area.paciente.view': ['portal-paciente', 'area-paciente'],

  // Agenda & Atividades
  'agenda.view': ['agenda-consultas', 'agenda'],
  'agenda.manage': ['agenda-consultas', 'agenda'],
  'agendamentos.view': ['agenda-consultas', 'agendamentos'],
  'agendamentos.manage': ['agenda-consultas', 'agendamentos'],
  'painel.view': ['agenda-consultas', 'painel-chamada'],
  'salas.manage': ['agenda-consultas', 'fila-atendimento'],
  'atividades.view': ['agenda-consultas', 'atividades'],
  'atividades.manage': ['agenda-consultas', 'atividades'],

  // Pacientes & Clínico
  'pacientes.view': ['pacientes-clinico', 'pacientes'],
  'pacientes.manage': ['pacientes-clinico', 'pacientes'],
  'pacientes.view_all': ['pacientes-clinico', 'pacientes'],
  'pacientes.acessos.manage': ['pacientes-clinico', 'pacientes'],
  'prontuarios.view': ['pacientes-clinico', 'prontuarios'],
  'prontuarios.manage': ['pacientes-clinico', 'prontuarios'],
  'prontuarios.compartilhar': ['pacientes-clinico', 'prontuarios'],
  'relatorios.ai.generate': ['pacientes-clinico', 'prontuarios'],

  // Contratos & Pacotes
  'contratos.view': ['comercial-contratos', 'contratos'],
  'contratos.manage': ['comercial-contratos', 'contratos'],
  'contrato_modelos.manage': ['comercial-contratos', 'contrato-modelos'],
  'pacotes.view': ['comercial-contratos', 'pacotes'],
  'pacotes.manage': ['comercial-contratos', 'pacotes'],

  // Financeiro & Fiscal
  'financeiro.view': ['financeiro-fiscal', 'financeiro'],
  'financeiro.manage': ['financeiro-fiscal', 'financeiro'],
  'notafiscal.manage': ['financeiro-fiscal', 'financeiro'],

  // Equipe & Estrutura
  'profissionais.view': ['equipe-estrutura', 'profissionais'],
  'profissionais.manage': ['equipe-estrutura', 'profissionais'],
  'especialidades.manage': ['equipe-estrutura', 'especialidades'],
  'estoque.view': ['equipe-estrutura', 'estoque'],
  'estoque.manage': ['equipe-estrutura', 'estoque'],

  // Módulos corporativos
  'mail.use': ['colaboracao', 'clinic-mail'],
  'social.view': ['colaboracao', 'clinic-social'],
  'social.post': ['colaboracao', 'clinic-social'],
  'social.moderar': ['colaboracao', 'clinic-social'],
  'chamados.abrir': ['colaboracao', 'chamados'],
  'chamados.atender': ['colaboracao', 'chamados'],
  'financeiro.aprovar': ['financeiro-fiscal', 'contas'],
  'controladoria.view': ['financeiro-fiscal', 'controladoria'],
  'controladoria.manage': ['financeiro-fiscal', 'controladoria'],
  'empresas.view': ['equipe-estrutura', 'empresas'],
  'empresas.manage': ['equipe-estrutura', 'empresas'],
  'clinica.manage': ['administracao-seguranca', 'minha-empresa'],
  'integracoes.manage': ['administracao-seguranca', 'central-integracao'],

  // Portal do Paciente
  'portal.agendamentos.view': ['portal-paciente', 'meus-agendamentos'],
  'portal.prontuario.view': ['portal-paciente', 'meu-prontuario'],
  'portal.pagamentos.view': ['portal-paciente', 'meus-pagamentos'],

  // Administração & Segurança
  'security.users.manage': ['administracao-seguranca', 'usuarios'],
  'security.roles.manage': ['administracao-seguranca', 'perfis-acesso'],
  'security.password_policy.manage': ['administracao-seguranca', 'politica-senhas'],
  'audit.view': ['administracao-seguranca', 'auditoria'],
};

/**
 * Estrutura hierárquica Produto -> Funcionalidade -> Permissões para a Matriz.
 */
export const PERMISSOES_POR_PRODUTO = PRODUCTS_CATALOG.map((produto) => ({
  id: produto.id,
  titulo: produto.title,
  funcionalidades: produto.items
    .map((item) => ({
      id: item.id,
      label: item.label,
      href: item.href,
      abreCom: item.href ? ROUTE_PERMISSIONS[item.href] || [] : [],
      permissoes: Object.entries(CASA_DA_PERMISSAO)
        .filter(([, [p, f]]) => p === produto.id && f === item.id)
        .map(([code]) => PERMISSION_MAP.get(code))
        .filter(Boolean),
    }))
    .filter((f) => f.permissoes.length > 0),
})).filter((p) => p.funcionalidades.length > 0);

export const codesDoProduto = (produto) =>
  produto.funcionalidades.flatMap((f) => f.permissoes.map((x) => x.code));
