import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Edit2,
  KeyRound,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  UsersRound,
  X,
} from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Modal } from '@/components/common/Modal';
import { ROLE_LABELS } from '@/lib/rbac/default-roles';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { EscolhaEspecialidades } from '@/components/especialidades/EscolhaEspecialidades';
import { useEstadoDaUrl } from '@/lib/use-busca-da-url';

export default function Usuarios() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user: eu } = useAuth();
  const [search, setSearch] = useEstadoDaUrl('busca');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [resetModal, setResetModal] = useState(null);
  const [newPassword, setNewPassword] = useState('');

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    role_id: '',
    especialidade: '',
    especialidades: undefined,
    status: 'ativo',
    must_change_password: true,
  });

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['users-admin'],
    queryFn: () => base44.entities.User.list('full_name'),
  });

  const { data: roles = [] } = useQuery({
    queryKey: ['roles'],
    queryFn: () => base44.entities.Role.list('name'),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== 'todos' && (u.status || 'ativo') !== statusFilter) return false;
      if (!q) return true;
      return (
        String(u.full_name || '').toLowerCase().includes(q) ||
        String(u.email || '').toLowerCase().includes(q) ||
        String(u.role_name || u.role || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      full_name: '',
      email: '',
      password: '',
      role_id: roles[0]?.id || '',
      especialidade: '',
      especialidades: undefined,
      status: 'ativo',
      must_change_password: true,
    });
    setModalOpen(true);
  };

  const openEdit = (user) => {
    setEditing(user);
    const matched =
      roles.find((r) => r.id === user.role_id) ||
      roles.find((r) => r.code === user.role);
    setForm({
      full_name: user.full_name || '',
      email: user.email || '',
      password: '',
      role_id: matched?.id || '',
      especialidade: user.especialidade || '',
      especialidades: user.especialidades,
      status: user.status || 'ativo',
      must_change_password: Boolean(user.must_change_password),
    });
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const selectedRole = roles.find((r) => r.id === form.role_id);
      if (editing) {
        return base44.auth.adminUpdateUser(editing.id, form.password || null, {
          full_name: form.full_name,
          role_id: selectedRole?.id || editing.role_id,
          role: selectedRole?.code || editing.role,
          especialidade: form.especialidade,
          especialidades: form.especialidades,
          status: form.status,
          must_change_password: form.must_change_password,
        });
      }
      if (!form.password || form.password.length < 6) {
        throw new Error('A senha inicial deve ter pelo menos 6 caracteres.');
      }
      return base44.auth.adminCreateUser(form.email, form.password, {
        full_name: form.full_name,
        role_id: selectedRole?.id || null,
        role: selectedRole?.code || 'PROFISSIONAL',
        especialidade: form.especialidade,
        especialidades: form.especialidades,
        status: form.status,
        must_change_password: form.must_change_password,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users-admin'] });
      toast({
        title: editing ? 'Usuário atualizado' : 'Usuário criado',
        description: 'As permissões entram em vigor imediatamente.',
      });
      setModalOpen(false);
    },
    onError: (err) => {
      toast({
        title: 'Erro ao salvar usuário',
        description: err?.message || 'Verifique os campos preenchidos.',
        variant: 'destructive',
      });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async (user) => {
      const nextStatus = (user.status || 'ativo') === 'ativo' ? 'inativo' : 'ativo';
      return base44.auth.adminUpdateUser(user.id, null, { status: nextStatus });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users-admin'] });
      toast({ title: 'Situação atualizada', description: 'O bloqueio vale na hora. Nada do que a pessoa registrou é apagado.' });
    },
    onError: (err) => toast({ title: 'Não foi possível alterar', description: err?.message, variant: 'destructive' }),
  });

  const resetPasswordMutation = useMutation({
    mutationFn: async () => {
      if (newPassword.length < 8) throw new Error('A nova senha deve ter pelo menos 8 caracteres.');
      // O banco marca a troca obrigatória no próximo acesso.
      return base44.auth.adminUpdateUser(resetModal.id, newPassword, base44.system.isLocalMode() ? { must_change_password: true } : null);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users-admin'] });
      toast({
        title: 'Senha redefinida',
        description: 'O usuário precisará trocar a senha no próximo login.',
      });
      setResetModal(null);
      setNewPassword('');
    },
    onError: (err) => {
      toast({
        title: 'Não foi possível redefinir a senha',
        description: err?.message,
        variant: 'destructive',
      });
    },
  });

  const activeCount = users.filter((u) => (u.status || 'ativo') === 'ativo').length;

  return (
    <PageContainer>
      <PageHeader
        icon={UsersRound}
        title="Gestão de Usuários"
        description="Controle de contas, perfis RBAC, bloqueio imediato e troca obrigatória de senha."
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B365D] hover:bg-[#152c4e] text-white text-sm font-bold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            Novo Usuário
          </button>
        }
      />

      {/* KPIs rápidos */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Total de Contas</div>
          <div className="text-2xl font-black text-[#1B365D] mt-1">{users.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Usuários Ativos</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">{activeCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Perfis Disponíveis</div>
          <div className="text-2xl font-black text-[#C5A059] mt-1">{roles.length}</div>
        </div>
      </div>

      {/* Barra de filtros */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, e-mail ou perfil..."
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
        >
          <option value="todos">Todos os status</option>
          <option value="ativo">Ativos</option>
          <option value="inativo">Inativos</option>
        </select>
      </div>

      {/* Tabela */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-left">
              <tr>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Usuário</th>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Perfil</th>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Status</th>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Segurança</th>
                <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    Carregando usuários...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    Nenhum usuário encontrado.
                  </td>
                </tr>
              ) : (
                filtered.map((user) => {
                  const isActive = (user.status || 'ativo') === 'ativo';
                  return (
                    <tr key={user.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{user.full_name}</div>
                        <div className="text-xs text-slate-500">{user.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-primary-50 text-[#1B365D] border border-primary-100">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {user.role_name || ROLE_LABELS[user.role] || user.role}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            Ativo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            <UserX className="w-3 h-3" />
                            Bloqueado
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {user.must_change_password ? (
                          <span className="text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full font-semibold">
                            Troca de senha pendente
                          </span>
                        ) : (
                          <span>Regular</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(user)}
                            title="Editar usuário e perfil"
                            className="p-2 rounded-lg text-slate-500 hover:text-[#1B365D] hover:bg-primary-50 transition-colors"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetModal(user);
                              setNewPassword('');
                            }}
                            disabled={user.id === eu?.id}
                            title="Redefinir senha"
                            className="p-2 disabled:opacity-30 rounded-lg text-slate-500 hover:text-[#C5A059] hover:bg-secondary-50 transition-colors"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isActive && !window.confirm(`Bloquear ${user.full_name}? A pessoa perde o acesso na hora. Nada é apagado.`)) return;
                              toggleStatusMutation.mutate(user);
                            }}
                            disabled={user.id === eu?.id}
                            title={isActive ? 'Bloquear usuário' : 'Desbloquear usuário'}
                            className={`p-2 disabled:opacity-30 rounded-lg transition-colors ${
                              isActive
                                ? 'text-slate-500 hover:text-rose-600 hover:bg-rose-50'
                                : 'text-emerald-600 hover:bg-emerald-50'
                            }`}
                          >
                            {isActive ? <UserX className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Criar/Editar */}
      {modalOpen && (
        <Modal aoFechar={() => setModalOpen(false)}>
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <h2 className="text-lg font-black text-[#1B365D]">
                {editing ? 'Editar Usuário' : 'Novo Usuário'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className="p-6 space-y-4"
            >
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600">Nome completo *</label>
                <input
                  type="text"
                  required
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600">E-mail *</label>
                <input
                  type="email"
                  required
                  disabled={Boolean(editing)}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                />
              </div>

              {!editing && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Senha inicial *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Perfil de Acesso *</label>
                  <select
                    required
                    value={form.role_id}
                    onChange={(e) => setForm({ ...form, role_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                  >
                    {roles.map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                  >
                    <option value="ativo">Ativo</option>
                    <option value="inativo">Bloqueado</option>
                  </select>
                </div>
              </div>

              <EscolhaEspecialidades valor={form.especialidades} mudar={(especialidades, especialidade) => setForm({ ...form, especialidades, especialidade })} />
              {!form.especialidades?.length && (
                <div className="space-y-1.5">
                  <label htmlFor="usuario-area" className="text-xs font-bold text-slate-600">Área (para quem não atende pacientes)</label>
                  <input
                    id="usuario-area"
                    type="text"
                    value={form.especialidade}
                    onChange={(e) => setForm({ ...form, especialidade: e.target.value })}
                    placeholder="Ex: Recepção, Financeiro..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                  />
                </div>
              )}

              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.must_change_password}
                  onChange={(e) => setForm({ ...form, must_change_password: e.target.checked })}
                  className="rounded border-slate-300 text-[#1B365D] focus:ring-[#1B365D]"
                />
                <span>Exigir troca de senha no próximo login</span>
              </label>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="px-4 py-2 rounded-lg bg-[#1B365D] hover:bg-[#152c4e] text-white text-sm font-bold disabled:opacity-50"
                >
                  {saveMutation.isPending ? 'Salvando...' : editing ? 'Salvar alterações' : 'Criar usuário'}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {/* Modal Redefinir Senha */}
      {resetModal && (
        <Modal aoFechar={() => setResetModal(null)}>
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70">
              <h2 className="text-lg font-black text-[#1B365D]">Redefinir senha</h2>
              <p className="text-xs text-slate-500 mt-0.5">{resetModal.email}</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                resetPasswordMutation.mutate();
              }}
              className="p-6 space-y-4"
            >
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600">Nova senha temporária *</label>
                <input
                  type="text"
                  autoComplete="off"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo de 8 caracteres"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                />
              </div>
              <p className="text-xs text-slate-500">
                Passe esta senha à pessoa por um canal seguro. Ela será obrigada a criar outra no próximo acesso.
              </p>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setResetModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={resetPasswordMutation.isPending}
                  className="px-4 py-2 rounded-lg bg-[#1B365D] hover:bg-[#152c4e] text-white text-sm font-bold disabled:opacity-50"
                >
                  Redefinir senha
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </PageContainer>
  );
}
