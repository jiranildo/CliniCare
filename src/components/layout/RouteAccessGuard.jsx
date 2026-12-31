import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { canAccessRoute, resolveRoutePermissions } from '@/lib/rbac/access-control';

/**
 * Guard centralizado de rotas (padrão RARUS OS).
 * Esconder no menu não é segurança: este guard bloqueia também o acesso direto por URL.
 */
export function RouteAccessGuard({ children }) {
  const { pathname } = useLocation();
  const { user } = useAuth();

  if (!user) return children;

  const required = resolveRoutePermissions(pathname);
  if (!required) return children;

  const allowed = canAccessRoute(pathname, {
    role: user.role,
    permissions: user.permissions,
    empresa: user.empresa,
  });

  if (allowed) return children;

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
      <div className="w-16 h-16 rounded-full bg-rose-500/10 text-rose-600 border border-rose-500/20 flex items-center justify-center">
        <ShieldAlert className="w-8 h-8" />
      </div>
      <h2 className="text-xl font-black text-[#1B365D]">Acesso Restrito</h2>
      <p className="text-sm text-slate-600 max-w-md">
        Seu perfil ({user.role_name || user.role}) não tem permissão para abrir esta tela. Se você precisa
        deste acesso, solicite ao administrador na Matriz de Permissões.
      </p>
      <p className="text-[11px] font-mono text-slate-500 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-lg">
        {pathname} · requer: {required.join(' ou ')}
      </p>
      <Link
        to="/"
        className="px-4 py-2 bg-[#1B365D] hover:bg-[#152c4e] text-white rounded-lg text-sm font-semibold transition-colors"
      >
        Voltar ao início
      </Link>
    </div>
  );
}
