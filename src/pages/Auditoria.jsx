import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, ScrollText, Search, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Modal } from '@/components/common/Modal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';

const ACTION_BADGE = {
  LOGIN: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  LOGOUT: 'bg-slate-100 text-slate-600 border-slate-200',
  SIGNUP: 'bg-sky-50 text-sky-700 border-sky-200',
  CREATE: 'bg-blue-50 text-blue-700 border-blue-200',
  USER_CREATE: 'bg-blue-50 text-blue-700 border-blue-200',
  UPDATE: 'bg-amber-50 text-amber-700 border-amber-200',
  USER_UPDATE: 'bg-amber-50 text-amber-700 border-amber-200',
  USER_PASSWORD_RESET: 'bg-orange-50 text-orange-700 border-orange-200',
  PASSWORD_CHANGE: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  DELETE: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function Auditoria() {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('TODAS');
  const [selected, setSelected] = useState(null);

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => base44.entities.AuditLog.list('-created_at'),
  });

  const actions = useMemo(
    () => Array.from(new Set(logs.map((l) => l.action).filter(Boolean))).sort(),
    [logs]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (actionFilter !== 'TODAS' && log.action !== actionFilter) return false;
      if (!q) return true;
      return (
        String(log.details || '').toLowerCase().includes(q) ||
        String(log.entity || '').toLowerCase().includes(q) ||
        String(log.user_name || '').toLowerCase().includes(q) ||
        String(log.user_email || '').toLowerCase().includes(q)
      );
    });
  }, [logs, search, actionFilter]);

  return (
    <PageContainer>
      <PageHeader
        icon={ScrollText}
        iconClassName="from-emerald-700 to-teal-900"
        title="Trilha de Auditoria"
        description="Histórico cronológico de acessos, alterações de permissão e operações nas entidades do sistema."
      />

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por usuário, entidade ou descrição..."
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
        >
          <option value="TODAS">Todas as ações</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-left">
              <tr>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Data/Hora</th>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Ação</th>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Usuário</th>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Entidade</th>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Detalhes</th>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500 text-right">Ver</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Carregando auditoria...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Nenhum registro de auditoria encontrado.
                  </td>
                </tr>
              ) : (
                filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 whitespace-nowrap text-xs font-mono text-slate-600">
                      {log.created_at ? new Date(log.created_at).toLocaleString('pt-BR') : '-'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          ACTION_BADGE[log.action] || 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800 text-xs">{log.user_name || 'Sistema'}</div>
                      <div className="text-[11px] text-slate-400">{log.user_email}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600">{log.entity}</td>
                    <td className="px-4 py-3 text-xs text-slate-700 max-w-md truncate">{log.details}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(log)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#1B365D] hover:bg-primary-50"
                        title="Inspecionar evento"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <Modal aoFechar={() => setSelected(null)} fecharAoClicarFora confirmarAoDescartar={false}>
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[85vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h2 className="text-lg font-black text-[#1B365D]">Evento de Auditoria</h2>
                <p className="text-xs text-slate-500 font-mono">
                  {selected.action} • {selected.entity} • {selected.entity_id || 'sem id'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto rolagem-suave text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                  <div className="text-slate-400 font-bold uppercase text-[10px]">Usuário</div>
                  <div className="text-slate-800 font-semibold mt-0.5">{selected.user_name} ({selected.user_email})</div>
                </div>
                <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                  <div className="text-slate-400 font-bold uppercase text-[10px]">Data/Hora</div>
                  <div className="text-slate-800 font-mono mt-0.5">
                    {selected.created_at ? new Date(selected.created_at).toLocaleString('pt-BR') : '-'}
                  </div>
                </div>
              </div>
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                <div className="text-slate-400 font-bold uppercase text-[10px]">Descrição</div>
                <div className="text-slate-800 mt-0.5">{selected.details}</div>
              </div>
              {selected.before && (
                <div>
                  <div className="text-slate-500 font-bold uppercase text-[10px] mb-1">Estado Anterior</div>
                  <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg overflow-x-auto text-[11px]">
                    {JSON.stringify(selected.before, null, 2)}
                  </pre>
                </div>
              )}
              {selected.after && (
                <div>
                  <div className="text-slate-500 font-bold uppercase text-[10px] mb-1">Novo Estado</div>
                  <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg overflow-x-auto text-[11px]">
                    {JSON.stringify(selected.after, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
    </PageContainer>
  );
}
