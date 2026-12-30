import Agenda from './pages/Agenda';
import Agendamentos from './pages/Agendamentos';
import AreaPaciente from './pages/AreaPaciente';
import AreaProfissional from './pages/AreaProfissional';
import AreaSecretaria from './pages/AreaSecretaria';
import Atividades from './pages/Atividades';
import Auditoria from './pages/Auditoria';
import ContratoModelos from './pages/ContratoModelos';
import Contratos from './pages/Contratos';
import Dashboard from './pages/Dashboard';
import Estoque from './pages/Estoque';
import Financeiro from './pages/Financeiro';
import Home from './pages/Home';
import Launchpad from './pages/Launchpad';
import MeuProntuario from './pages/MeuProntuario';
import MeusAgendamentos from './pages/MeusAgendamentos';
import MeusPagamentos from './pages/MeusPagamentos';
import Pacientes from './pages/Pacientes';
import Pacotes from './pages/Pacotes';
import PerfisAcesso from './pages/PerfisAcesso';
import Permissoes from './pages/Permissoes';
import PoliticaSenhas from './pages/PoliticaSenhas';
import Profissionais from './pages/Profissionais';
import Prontuarios from './pages/Prontuarios';
import Usuarios from './pages/Usuarios';
import CentralIntegracao from './pages/CentralIntegracao';
import Chamados from './pages/Chamados';
import ClinicMail from './pages/ClinicMail';
import ClinicSocial from './pages/ClinicSocial';
import Contas from './pages/Contas';
import Controladoria from './pages/Controladoria';
import Empresas from './pages/Empresas';
import Tesouraria from './pages/Tesouraria';
import __Layout from './Layout.jsx';

export const PAGES = {
  Agenda,
  Agendamentos,
  AreaPaciente,
  AreaProfissional,
  AreaSecretaria,
  Atividades,
  Auditoria,
  ContratoModelos,
  Contratos,
  Dashboard,
  Estoque,
  Financeiro,
  Home,
  Launchpad,
  MeuProntuario,
  MeusAgendamentos,
  MeusPagamentos,
  Pacientes,
  Pacotes,
  PerfisAcesso,
  Permissoes,
  PoliticaSenhas,
  Profissionais,
  Prontuarios,
  Usuarios,
  CentralIntegracao,
  Chamados,
  ClinicMail,
  ClinicSocial,
  Contas,
  Controladoria,
  Empresas,
  Tesouraria,
};

export const pagesConfig = {
  mainPage: 'Launchpad',
  Pages: PAGES,
  Layout: __Layout,
};
