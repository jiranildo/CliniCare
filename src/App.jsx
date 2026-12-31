import './App.css';
import { Toaster } from '@/components/ui/toaster';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClientInstance } from '@/lib/query-client';
import VisualEditAgent from '@/lib/VisualEditAgent';
import NavigationTracker from '@/lib/NavigationTracker';
import { pagesConfig } from './pages.config';
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import Login from '@/pages/Login';
import PainelChamada from '@/pages/PainelChamada';
import AcessoBloqueado from '@/components/AcessoBloqueado';
import { soPainel } from '@/lib/modulos/fila';
import { RouteAccessGuard } from '@/components/layout/RouteAccessGuard';

const UserNotRegisteredError = () => (
  <div className="flex flex-col items-center justify-center min-h-screen bg-[#F8FAFC] p-6">
    <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-lg max-w-md w-full space-y-4">
      <h2 className="text-2xl font-black text-[#1B365D]">Erro de Cadastro</h2>
      <p className="text-sm text-slate-600">
        Seu usuário não está corretamente vinculado no sistema. Procure o administrador da clínica.
      </p>
      <button
        onClick={() => {
          localStorage.clear();
          window.location.href = '/';
        }}
        className="w-full px-4 py-2.5 text-white bg-[#1B365D] hover:bg-[#152c4e] rounded-xl text-sm font-bold transition-colors"
      >
        Voltar ao Login
      </button>
    </div>
  </div>
);

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, isAuthenticated, user } = useAuth();
  const { Layout: LayoutWrapper, Pages, mainPage: mainPageKey } = pagesConfig;
  const MainPage = Pages[mainPageKey];

  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center bg-[#F8FAFC] gap-3">
        <div className="w-9 h-9 border-4 border-slate-200 border-t-[#1B365D] rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-500">Carregando CliniCare OS...</p>
      </div>
    );
  }

  if (authError || !isAuthenticated) {
    if (authError?.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    }
    return <Login />;
  }

  if (user?.empresa?.bloqueio) return <AcessoBloqueado />;

  // A TV da recepção: esse usuário só tem o painel, sem menu em volta.
  if (soPainel(user)) return <PainelChamada />;

  return (
    <LayoutWrapper currentPageName={mainPageKey}>
      {/* Guard dentro do AppShell: quem não tem permissão vê "Acesso Restrito" com a navegação em volta. */}
      <RouteAccessGuard>
        <Routes>
          <Route path="/" element={<MainPage />} />
          {Object.entries(Pages).map(([path, Page]) => (
            <Route key={path} path={`/${path}`} element={<Page />} />
          ))}
          <Route path="*" element={<PageNotFound />} />
        </Routes>
      </RouteAccessGuard>
    </LayoutWrapper>
  );
};

function App() {
  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <NavigationTracker />
          <AuthenticatedApp />
        </Router>
        <Toaster />
        <VisualEditAgent />
      </QueryClientProvider>
    </AuthProvider>
  );
}

export default App;
