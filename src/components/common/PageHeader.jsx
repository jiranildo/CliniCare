import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Cabeçalho padrão de módulo/tela no modelo exato do RARUS OS.
 * Usado no Launchpad e em todas as telas internas (existentes e futuras).
 */
export function PageHeader({
  icon: Icon,
  title,
  description,
  iconClassName = 'from-[#1B365D] to-[#0a1628]',
  actions,
  children,
  className,
}) {
  return (
    <div
      className={cn(
        'flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-white border border-slate-200/80',
        className
      )}
    >
      <div className="flex items-center gap-3.5 min-w-0">
        {Icon && (
          <div
            className={cn(
              'w-12 h-12 rounded-xl bg-gradient-to-br text-white flex items-center justify-center shadow-sm flex-shrink-0',
              iconClassName
            )}
          >
            <Icon className="w-6 h-6" />
          </div>
        )}
        <div className="min-w-0">
          <h1 className="text-base font-extrabold uppercase tracking-tight text-slate-900 truncate">
            {title}
          </h1>
          {description && (
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {description}
            </p>
          )}
        </div>
      </div>

      {(actions || children) && (
        <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
          {actions}
          {children}
        </div>
      )}
    </div>
  );
}
