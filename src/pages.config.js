import Agenda from './pages/Agenda';
import Agendamentos from './pages/Agendamentos';
import AreaPaciente from './pages/AreaPaciente';
import AreaProfissional from './pages/AreaProfissional';
import AreaSecretaria from './pages/AreaSecretaria';
import Atendimento from './pages/Atendimento';
import Atividades from './pages/Atividades';
import Auditoria from './pages/Auditoria';
import ContratoModelos from './pages/ContratoModelos';
import Contratos from './pages/Contratos';
import Dashboard from './pages/Dashboard';
import Estoque from './pages/Estoque';
import FilaAtendimento from './pages/FilaAtendimento';
import Financeiro from './pages/Financeiro';
import HorariosAtendimento from './pages/HorariosAtendimento';
import Home from './pages/Home';
import Launchpad from './pages/Launchpad';
import MeuProntuario from './pages/MeuProntuario';
import MeusAgendamentos from './pages/MeusAgendamentos';
import MeusPagamentos from './pages/MeusPagamentos';
import Pacientes from './pages/Pacientes';
import Pacotes from './pages/Pacotes';
import PainelChamada from './pages/PainelChamada';
import PerfisAcesso from './pages/PerfisAcesso';
import Permissoes from './pages/Permissoes';
import PainelAssinaturas from './pages/PainelAssinaturas';
import PoliticaSenhas from './pages/PoliticaSenhas';
import Profissionais from './pages/Profissionais';
import Especialidades from './pages/Especialidades';
import Prontuarios from './pages/Prontuarios';
import RelatoriosAtendimento from './pages/RelatoriosAtendimento';
import Usuarios from './pages/Usuarios';
import CentralIntegracao from './pages/CentralIntegracao';
import Chamados from './pages/Chamados';
import ClinicMail from './pages/ClinicMail';
import ClinicSocial from './pages/ClinicSocial';
import Contas from './pages/Contas';
import Controladoria from './pages/Controladoria';
import Empresas from './pages/Empresas';
import EmpresasClientes from './pages/EmpresasClientes';
import MinhaEmpresa from './pages/MinhaEmpresa';
import Tesouraria from './pages/Tesouraria';
import __Layout from './Layout.jsx';

export const PAGES = {
  Agenda,
  Agendamentos,
  AreaPaciente,
  AreaProfissional,
  AreaSecretaria,
  Atendimento,
  Atividades,
  Auditoria,
  ContratoModelos,
  Contratos,
  Dashboard,
  Estoque,
  FilaAtendimento,
  Financeiro,
  HorariosAtendimento,
  Home,
  Launchpad,
  MeuProntuario,
  MeusAgendamentos,
  MeusPagamentos,
  Pacientes,
  Pacotes,
  PainelChamada,
  PerfisAcesso,
  Permissoes,
  PainelAssinaturas,
  PoliticaSenhas,
  Profissionais,
  Especialidades,
  Prontuarios,
  RelatoriosAtendimento,
  Usuarios,
  CentralIntegracao,
  Chamados,
  ClinicMail,
  ClinicSocial,
  Contas,
  Controladoria,
  Empresas,
  EmpresasClientes,
  MinhaEmpresa,
  Tesouraria,
};

export const pagesConfig = {
  mainPage: 'Launchpad',
  Pages: PAGES,
  Layout: __Layout,
};
