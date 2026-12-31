import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Calendar, Home, ShieldCheck, Users, DollarSign } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { canAccessRoute } from '@/lib/rbac/access-control';

/**
 * Barra inferior mobile (no fluxo, nunca fixa sobre o conteúdo).
 */
export function BarraDoCelular() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const ctx = { role: user?.role, permissions: user?.permissions };

  const links = [
    { label: 'Início', href: '/', icon: Home, always: true },
    { label: 'Agenda', href: '/Agenda', icon: Calendar },
    { label: 'Pacientes', href: '/Pacientes', icon: Users },
    { label: 'Financeiro', href: '/Financeiro', icon: DollarSign },
    { label: 'Acessos', href: '/Usuarios', icon: ShieldCheck },
  ].filter((item) => item.always || canAccessRoute(item.href, ctx));

  if (links.length <= 1) return null;

  return (
    <nav
      aria-label="Navegação rápida"
      className="md:hidden shrink-0 bg-white border-t border-slate-200 px-2 py-1.5 flex items-center justify-around"
    >
      {links.map((item) => {
        const Icon = item.icon;
        const active =
          item.href === '/'
            ? pathname === '/' || pathname === '/Home' || pathname === '/Launchpad'
            : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            to={item.href}
            className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-semibold transition-colors ${
              active ? 'text-[#1B365D] bg-primary-50' : 'text-slate-500'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
