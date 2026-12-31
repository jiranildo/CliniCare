import React, { createContext, useState, useContext, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { CHAVE_EMPRESA } from '@/api/shim_base44';
import ChangePasswordModal from '@/components/ChangePasswordModal';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings, setIsLoadingPublicSettings] = useState(false); // set to false as we skip this
  const [authError, setAuthError] = useState(null);
  const [appPublicSettings, setAppPublicSettings] = useState({});
  const [mustChangePassword, setMustChangePassword] = useState(false);

  useEffect(() => {
    checkAppState();
  }, []);

  // Outra aba trocou de empresa no suporte: esta mostraria dados da anterior.
  useEffect(() => {
    const aoTrocar = (e) => e.key === CHAVE_EMPRESA && window.location.assign('/');
    window.addEventListener('storage', aoTrocar);
    return () => window.removeEventListener('storage', aoTrocar);
  }, []);

  // Perdeu o acesso com o app aberto: recarrega para mostrar o motivo, e não telas vazias.
  const conferir = isAuthenticated && !user?.empresa?.bloqueio;
  useEffect(() => {
    if (!conferir) return undefined;
    const verificar = async () => {
      if (document.visibilityState === 'visible' && await base44.plataforma.bloqueada()) window.location.assign('/');
    };
    const intervalo = setInterval(verificar, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', verificar);
    return () => {
      clearInterval(intervalo);
      document.removeEventListener('visibilitychange', verificar);
    };
  }, [conferir]);

  const checkAppState = async () => {
    // Skip public settings check from legacy backend
    // Directly check user auth
    await checkUserAuth();
  };

  const checkUserAuth = async () => {
    try {
      setIsLoadingAuth(true);
      const currentUser = await base44.auth.me();
      if (currentUser) {
        setUser(currentUser);
        setIsAuthenticated(true);
        if (currentUser.must_change_password) {
          setMustChangePassword(true);
        }
      } else {
        setUser(null);
        setIsAuthenticated(false);
      }
    } catch (error) {
      console.error('User auth check failed:', error);
      setUser(null);
      setIsAuthenticated(false);
    } finally {
      setIsLoadingAuth(false);
    }
  };

  const logout = async (shouldRedirect = true) => {
    setUser(null);
    setIsAuthenticated(false);
    await base44.auth.logout();
    if (shouldRedirect) {
      // base44.auth.logout shim reloads the page already or we manage it here
    }
  };

  const navigateToLogin = () => {
    base44.auth.redirectToLogin(window.location.href);
  };

  const resolvePasswordChange = () => {
    setMustChangePassword(false);
    // Optionally refetch user to ensure backend sync
    checkUserAuth();
  };

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isLoadingAuth,
      isLoadingPublicSettings,
      authError,
      appPublicSettings,
      logout,
      navigateToLogin,
      checkAppState,
      setMustChangePassword,
      resolvePasswordChange
    }}>
      {children}
      {mustChangePassword && !user?.empresa?.bloqueio && (
        <ChangePasswordModal
          isOpen={true}
          onClose={() => {
            // Only allow closing if flag is cleared (handled inside modal submission usually, but here we can check user state again)
            // Ideally, we force them to stay unless they logout.
          }}
          onSuccess={resolvePasswordChange}
          forceChange={true}
        />
      )}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
