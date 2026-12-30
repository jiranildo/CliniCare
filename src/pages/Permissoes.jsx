import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, KeyRound, Save, Search } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { PERMISSOES_POR_PRODUTO, codesDoProduto } from '@/lib/rbac/permission-groups';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';

export default function Permissoes() {
  const queryClient = useQueryClient();
  const { checkAppState } = useAuth();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState({});

  const { data: roles = [], isLoading } = useQuery({
    queryKey: ['roles'],
    queryFn: () => base44.entities.Role.list('name'),
  });

  const editableRoles = useMemo(
    () => roles.filter((r) => r.code !== 'SUPER_ADMIN'),
    [roles]
  );

  const getRolePerms = (role) => {
    if (drafts[role.id]) return drafts[role.id];
    return new Set(role.permissions || []);
  };

  const togglePerm = (role, code) => {
    const next = new Set(getRolePerms(role));
    if (next.has(code)) next.delete(code);
    else next.add(code);
    setDrafts((prev) => ({ ...prev, [role.id]: next }));
  };

  const toggleProduto = (role, produto) => {
    const codes = codesDoProduto(produto);
    const next = new Set(getRolePerms(role));
    const allSelected = codes.every((c) => next.has(c));
    codes.forEach((c) => {
      if (allSelected) next.delete(c);
      else next.add(c);
    });
    setDrafts((prev) => ({ ...prev, [role.id]: next }));
  };

  const dirtyCount = Object.keys(drafts).length;

  const saveMutation = useMutation({
    mutationFn: async () => {
      for (const [roleId, permSet] of Object.entries(drafts)) {
        await base44.entities.Role.update(roleId, {
          permissions: Array.from(permSet),
        });
      }
    },
    onSuccess: async () => {
      setDrafts({});
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      await checkAppState();
      toast({
        title: 'Matriz de Permissões salva',
        description: 'As alterações já estão registradas na trilha de auditoria.',
      });
    },
    onError: (err) => {
      toast({ title: 'Erro ao salvar permissões', description: err?.message, variant: 'destructive' });
    },
  });

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return PERMISSOES_POR_PRODUTO;
    return PERMISSOES_POR_PRODUTO.map((produto) => ({
      ...produto,
      funcionalidades: produto.funcionalidades
        .map((func) => ({
          ...func,
          permissoes: func.permissoes.filter(
            (p) =>
              p.label.toLowerCase().includes(q) ||
              p.code.toLowerCase().includes(q) ||
              func.label.toLowerCase().includes(q) ||
              produto.titulo.toLowerCase().includes(q)
          ),
        }))
        .filter((f) => f.permissoes.length > 0),
    })).filter((p) => p.funcionalidades.length > 0);
  }, [search]);

  return (
    <PageContainer>
      <PageHeader
        icon={KeyRound}
        iconClassName="from-indigo-700 to-[#1B365D]"
        title="Matriz de Permissões"
        description="Agrupada por Módulo → Funcionalidade → Permissão. O perfil Administrador possui acesso total irrestrito."
        actions={
          <button
            type="button"
            disabled={dirtyCount === 0 || saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B365D] hover:bg-[#152c4e] text-white text-sm font-bold shadow-sm disabled:opacity-40 transition-colors"
          >
            <Save className="w-4 h-4" />
            {saveMutation.isPending
              ? 'Salvando...'
              : dirtyCount > 0
                ? `Salvar alterações (${dirtyCount})`
                : 'Sem alterações'}
          </button>
        }
      />

      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar módulo, tela ou código de permissão..."
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-slate-400">Carregando matriz...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500 min-w-[280px]">
                    Módulo / Permissão
                  </th>
                  {editableRoles.map((role) => (
                    <th
                      key={role.id}
                      className="px-3 py-3 text-center text-[11px] font-bold uppercase tracking-wider text-[#1B365D] min-w-[110px]"
                    >
                      {role.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((produto) => (
                  <React.Fragment key={produto.id}>
                    <tr className="bg-primary-50/70 border-y border-primary-100">
                      <td className="px-4 py-2.5 font-black text-xs uppercase tracking-wider text-[#1B365D]">
                        {produto.titulo}
                      </td>
                      {editableRoles.map((role) => {
                        const codes = codesDoProduto(produto);
                        const perms = getRolePerms(role);
                        const allChecked = codes.length > 0 && codes.every((c) => perms.has(c));
                        return (
                          <td key={role.id} className="px-3 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => toggleProduto(role, produto)}
                              title={`Marcar/desmarcar todo o módulo ${produto.titulo} para ${role.name}`}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition-colors ${
                                allChecked
                                  ? 'bg-[#1B365D] text-white border-[#1B365D]'
                                  : 'bg-white text-slate-500 border-slate-300 hover:border-[#1B365D]'
                              }`}
                            >
                              {allChecked ? 'Tudo' : 'Marcar'}
                            </button>
                          </td>
                        );
                      })}
                    </tr>

                    {produto.funcionalidades.map((func) =>
                      func.permissoes.map((perm) => (
                        <tr
                          key={perm.code}
                          className="border-b border-slate-100 hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-800">{perm.label}</div>
                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                              <span>{func.label}</span>
                              <span className="font-mono text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                                {perm.code}
                              </span>
                            </div>
                          </td>
                          {editableRoles.map((role) => {
                            const checked = getRolePerms(role).has(perm.code);
                            return (
                              <td key={role.id} className="px-3 py-2.5 text-center">
                                <button
                                  type="button"
                                  aria-label={`${perm.label} - ${role.name}`}
                                  onClick={() => togglePerm(role, perm.code)}
                                  className={`w-6 h-6 rounded-md border inline-flex items-center justify-center transition-all ${
                                    checked
                                      ? 'bg-[#1B365D] border-[#1B365D] text-white shadow-xs'
                                      : 'bg-white border-slate-300 hover:border-[#1B365D]'
                                  }`}
                                >
                                  {checked && <Check className="w-3.5 h-3.5" />}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </PageContainer>
  );
}
