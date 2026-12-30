import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Database, KeyRound, LogOut, Search, ShieldCheck, UserRound } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { base44 } from '@/api/base44Client';
import { getAppEnvStyle } from '@/lib/app-env';
import { ROLE_LABELS } from '@/lib/rbac/default-roles';
import { canAccessRoute } from '@/lib/rbac/access-control';
import { ProductSelector } from './ProductSelector';
import ChangePasswordModal from '@/components/ChangePasswordModal';

export function Header({ onOpenSearch }) {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const envStyle = getAppEnvStyle();
  const roleLabel = user?.role_name || ROLE_LABELS[user?.role] || user?.role || 'Usuário';
  const displayName = user?.full_name || user?.name || user?.email || 'Usuário';
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const canManageAccess = canAccessRoute('/Usuarios', {
    role: user?.role,
    permissions: user?.permissions,
  });

  return (
    <header className="h-[68px] min-h-[68px] bg-white border-b border-slate-200 px-3 md:px-6 flex items-center justify-between gap-2 md:gap-4 flex-shrink-0 z-30">
      {/* Esquerda: Marca + Divisor + Início + Seletor Produto + Busca Global (igual ao RARUS OS) */}
      <div className="flex items-center gap-3 md:gap-4 flex-1 min-w-0">
        <Link to="/" className="flex items-center gap-2.5 md:mr-1 flex-shrink-0 group" title="Ir para o Início">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#1B365D] to-[#0a1628] flex items-center justify-center shadow-sm group-hover:scale-[1.02] transition-transform">
            <Activity className="w-5 h-5 text-[#C5A059]" />
          </div>
          <div className="hidden lg:flex flex-col leading-none">
            <span className="text-base font-black text-[#1B365D] tracking-tight">
              CliniCare
            </span>
            <span className="text-[11px] font-semibold text-[#C5A059] tracking-wide">
              Health OS
            </span>
          </div>
        </Link>

        <div className="h-6 w-px bg-slate-200 hidden md:block flex-shrink-0" />

        <ProductSelector />

        {/* Campo de busca expandido (dispara a Command Palette Ctrl+K) */}
        <button
          type="button"
          onClick={onOpenSearch}
          title="Buscar telas e funcionalidades (Ctrl + K)"
          className="hidden lg:flex items-center gap-2.5 px-3.5 h-10 w-64 xl:w-80 rounded-xl bg-slate-100/90 hover:bg-slate-200/70 text-slate-500 text-sm transition-colors text-left flex-shrink-0"
        >
          <Search className="w-4 h-4 text-slate-500 flex-shrink-0" />
          <span className="truncate flex-1 font-normal">Buscar pacientes, agendas ou telas...</span>
        </button>

        <button
          type="button"
          onClick={onOpenSearch}
          title="Buscar (Ctrl + K)"
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100"
        >
          <Search className="w-4 h-4" />
        </button>
      </div>

      {/* Direita: Atalhos + Bloco do Usuário + Alterar Senha + Sair (igual ao RARUS OS) */}
      <div className="flex items-center gap-1 md:gap-3 flex-shrink-0">
        {envStyle.key === 'LOCAL' && (
          <button
            type="button"
            onClick={() => base44.system.tryReconnectSupabase()}
            title="Rodando em modo local de demonstração. Clique para tentar conectar ao Supabase configurado no .env."
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-semibold transition-colors"
          >
            <Database className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Reconectar DB</span>
          </button>
        )}

        {canManageAccess && (
          <Link
            to="/Usuarios"
            title="Administração & Controle de Acesso"
            className="hidden md:flex p-2 text-slate-500 hover:text-[#1B365D] hover:bg-primary-50 rounded-lg transition-colors"
          >
            <ShieldCheck className="w-5 h-5" />
          </Link>
        )}

        {user && (
          <div className="relative flex items-center gap-2 md:pl-3 md:border-l border-slate-200">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="flex items-center gap-3 cursor-pointer hover:bg-slate-50 p-1 md:px-2 rounded-lg transition-colors"
              title="Ver meu perfil"
            >
              <div className="text-right hidden md:block leading-tight">
                <div className="text-xs font-bold text-slate-900 max-w-[180px] truncate">
                  {displayName}
                </div>
                <div className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
                  {roleLabel}
                </div>
                <div className={`flex items-center justify-end gap-1 text-[10px] font-semibold ${envStyle.color}`}>
                  <span className={`inline-block h-1.5 w-1.5 rounded-full ${envStyle.dot}`} />
                  {envStyle.label}
                </div>
              </div>

              <div className="relative w-9 h-9">
                <div className="w-9 h-9 rounded-full border border-[#1B365D]/20 bg-[#1B365D]/10 text-[#1B365D] font-bold text-xs flex items-center justify-center overflow-hidden">
                  {initials || 'U'}
                </div>
                <span
                  className={`md:hidden absolute -right-0.5 -bottom-0.5 w-3 h-3 rounded-full border-2 border-white ${envStyle.dot}`}
                />
              </div>
            </button>

            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-2 z-50 w-64 bg-white border border-slate-200 rounded-xl shadow-2xl py-1.5 overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/70">
                    <div className="text-sm font-bold text-slate-900 truncate">{displayName}</div>
                    <div className="text-xs text-slate-500 truncate">{user.email}</div>
                    <div className="flex items-center justify-between mt-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#1B365D] bg-primary-50 px-2 py-0.5 rounded-full border border-primary-100">
                        {roleLabel}
                      </span>
                      <span className={`flex items-center gap-1 text-[10px] font-bold ${envStyle.color}`}>
                        <span className={`inline-block h-1.5 w-1.5 rounded-full ${envStyle.dot}`} />
                        {envStyle.label}
                      </span>
                    </div>
                  </div>
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setChangingPassword(true);
                      }}
                      className="w-full px-3.5 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-slate-50 text-slate-700"
                    >
                      <KeyRound className="w-4 h-4 text-slate-400" />
                      Alterar minha senha
                    </button>
                    {canManageAccess && (
                      <Link
                        to="/Permissoes"
                        onClick={() => setMenuOpen(false)}
                        className="w-full px-3.5 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-slate-50 text-slate-700"
                      >
                        <UserRound className="w-4 h-4 text-slate-400" />
                        Matriz de Permissões
                      </Link>
                    )}
                    {envStyle.key === 'LOCAL' && (
                      <button
                        type="button"
                        onClick={() => base44.system.tryReconnectSupabase()}
                        className="w-full px-3.5 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-amber-50 text-amber-800"
                      >
                        <Database className="w-4 h-4" />
                        Tentar reconectar Supabase
                      </button>
                    )}
                  </div>
                  <div className="border-t border-slate-100 pt-1">
                    <button
                      type="button"
                      onClick={() => logout()}
                      className="w-full px-3.5 py-2 text-left text-sm flex items-center gap-2.5 hover:bg-rose-50 text-rose-600 font-medium"
                    >
                      <LogOut className="w-4 h-4" />
                      Sair do sistema
                    </button>
                  </div>
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => setChangingPassword(true)}
              title="Alterar minha senha"
              className="hidden md:block p-2 text-slate-500 hover:text-[#1B365D] hover:bg-primary-50 rounded-lg transition-colors flex-shrink-0"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => logout()}
              title="Sair"
              className="hidden md:block p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors flex-shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {changingPassword && (
        <ChangePasswordModal
          isOpen={changingPassword}
          onClose={() => setChangingPassword(false)}
          onSuccess={() => setChangingPassword(false)}
          forceChange={false}
        />
      )}
    </header>
  );
}
