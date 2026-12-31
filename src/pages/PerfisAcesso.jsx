import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, KeyRound, Plus, RotateCcw, Shield, Trash2, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { PERFIS_PADRAO } from '@/lib/rbac/default-roles';
import { ALL_PERMISSION_CODES } from '@/lib/rbac/permission-catalog';
import { Modal } from '@/components/common/Modal';
import { useToast } from '@/components/ui/use-toast';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';

export default function PerfisAcesso() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', code: '', description: '' });

  const { data: roles = [], isLoading } = useQuery({
    queryKey: ['roles'],
    queryFn: () => base44.entities.Role.list('name'),
  });

  const { data: users = [] } = useQuery({
    queryKey: ['users-admin'],
    queryFn: () => base44.entities.User.list(),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const code = String(form.code || form.name)
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');

      if (editing) {
        return base44.entities.Role.update(editing.id, {
          name: form.name,
          description: form.description,
        });
      }
      return base44.entities.Role.create({
        name: form.name,
        code,
        description: form.description,
        is_system: false,
        permissions: [],
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      toast({ title: editing ? 'Perfil atualizado' : 'Perfil criado' });
      setModalOpen(false);
    },
    onError: (err) => {
      toast({ title: 'Erro ao salvar perfil', description: err?.message, variant: 'destructive' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => base44.entities.Role.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      toast({ title: 'Perfil removido' });
    },
  });

  const restoreDefaultsMutation = useMutation({
    mutationFn: async () => {
      for (const def of PERFIS_PADRAO) {
        const existing = roles.find((r) => r.code === def.code);
        if (existing) {
          await base44.entities.Role.update(existing.id, {
            name: def.name,
            description: def.description,
            permissions: [...def.permissions],
            is_system: true,
          });
        } else {
          await base44.entities.Role.create({ ...def, permissions: [...def.permissions] });
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      toast({
        title: 'Perfis padrão restaurados',
        description: 'Todas as permissões base foram reaplicadas.',
      });
    },
  });

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', code: '', description: '' });
    setModalOpen(true);
  };

  const openEdit = (role) => {
    setEditing(role);
    setForm({ name: role.name, code: role.code, description: role.description || '' });
    setModalOpen(true);
  };

  return (
    <PageContainer>
      <PageHeader
        icon={Shield}
        iconClassName="from-[#C5A059] to-[#8a6d33]"
        title="Perfis de Acesso"
        description="Gerencie papéis do sistema e personalize o escopo de cada grupo na Matriz de Permissões."
        actions={
          <>
            <button
              type="button"
              disabled={restoreDefaultsMutation.isPending}
              onClick={() => {
                if (window.confirm('Restaurar as permissões de todos os perfis padrão do sistema?')) {
                  restoreDefaultsMutation.mutate();
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Restaurar padrão
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B365D] hover:bg-[#152c4e] text-white text-sm font-bold shadow-sm transition-colors"
            >
              <Plus className="w-4 h-4" />
              Novo Perfil
            </button>
          </>
        }
      />

      {isLoading ? (
        <div className="text-center py-12 text-slate-400">Carregando perfis...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {roles.map((role) => {
            const countUsers = users.filter((u) => u.role_id === role.id || u.role === role.code).length;
            const permCount = role.code === 'SUPER_ADMIN'
              ? ALL_PERMISSION_CODES.length
              : (role.permissions || []).length;

            return (
              <div
                key={role.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-[#1B365D]/40 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-black text-[#1B365D]">{role.name}</h3>
                        {role.is_system && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-secondary-50 text-secondary-800 border border-secondary-200">
                            Sistema
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-slate-400 mt-0.5">{role.code}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(role)}
                        title="Editar perfil"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#1B365D] hover:bg-primary-50"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      {!role.is_system && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Excluir o perfil "${role.name}"?`)) {
                              deleteMutation.mutate(role.id);
                            }
                          }}
                          title="Excluir perfil"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {role.description || 'Sem descrição cadastrada.'}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                  <div className="flex items-center gap-3 text-slate-500 font-semibold">
                    <span>{permCount}/{ALL_PERMISSION_CODES.length} permissões</span>
                    <span>•</span>
                    <span>{countUsers} {countUsers === 1 ? 'usuário' : 'usuários'}</span>
                  </div>
                  <Link
                    to="/Permissoes"
                    className="inline-flex items-center gap-1 text-[#1B365D] font-bold hover:underline"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Permissões
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <Modal aoFechar={() => setModalOpen(false)}>
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <h2 className="text-lg font-black text-[#1B365D]">
                {editing ? 'Editar Perfil' : 'Novo Perfil de Acesso'}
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
                <label className="text-xs font-bold text-slate-600">Nome do Perfil *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex: Coordenação Pedagógica"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                />
              </div>
              {!editing && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Código interno (opcional)</label>
                  <input
                    type="text"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    placeholder="Ex: COORDENACAO"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600">Descrição</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Explique as responsabilidades deste perfil..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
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
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </PageContainer>
  );
}
