import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LockKeyhole, Save, ShieldCheck } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useToast } from '@/components/ui/use-toast';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';

export default function PoliticaSenhas() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: policies = [], isLoading } = useQuery({
    queryKey: ['password-policies'],
    queryFn: () => base44.entities.PasswordPolicy.list(),
  });

  const current = policies[0];

  const [form, setForm] = useState({
    min_length: 6,
    require_uppercase: false,
    require_number: true,
    require_special: false,
    force_change_first_login: true,
    expiration_days: 90,
    max_attempts: 5,
  });

  useEffect(() => {
    if (current) {
      setForm({
        min_length: current.min_length ?? 6,
        require_uppercase: Boolean(current.require_uppercase),
        require_number: Boolean(current.require_number),
        require_special: Boolean(current.require_special),
        force_change_first_login: Boolean(current.force_change_first_login),
        expiration_days: current.expiration_days ?? 90,
        max_attempts: current.max_attempts ?? 5,
      });
    }
  }, [current]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (current?.id) {
        return base44.entities.PasswordPolicy.update(current.id, form);
      }
      return base44.entities.PasswordPolicy.create(form);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['password-policies'] });
      toast({
        title: 'Política de senhas atualizada',
        description: 'As novas regras serão aplicadas nas próximas criações/trocas de senha.',
      });
    },
  });

  return (
    <PageContainer>
      <PageHeader
        icon={LockKeyhole}
        iconClassName="from-slate-700 to-slate-900"
        title="Política de Senhas"
        description="Defina os padrões de segurança para contas e credenciais do CliniCare OS."
      />

      <div className="bg-white border border-slate-200/80 rounded-2xl p-6 space-y-6">
        {isLoading ? (
          <div className="text-slate-400 text-sm">Carregando política...</div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate();
            }}
            className="space-y-5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600">Tamanho mínimo</label>
                <input
                  type="number"
                  min={6}
                  max={32}
                  value={form.min_length}
                  onChange={(e) => setForm({ ...form, min_length: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600">Expiração (dias)</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={form.expiration_days}
                  onChange={(e) => setForm({ ...form, expiration_days: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600">Máx. tentativas</label>
                <input
                  type="number"
                  min={3}
                  max={20}
                  value={form.max_attempts}
                  onChange={(e) => setForm({ ...form, max_attempts: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                />
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Requisitos de Complexidade
              </h3>

              {[
                { key: 'require_uppercase', label: 'Exigir pelo menos uma letra maiúscula (A-Z)' },
                { key: 'require_number', label: 'Exigir pelo menos um número (0-9)' },
                { key: 'require_special', label: 'Exigir caractere especial (!@#$%...)' },
                { key: 'force_change_first_login', label: 'Forçar troca de senha no primeiro acesso de novos usuários' },
              ].map((item) => (
                <label key={item.key} className="flex items-center gap-3 cursor-pointer text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(form[item.key])}
                    onChange={(e) => setForm({ ...form, [item.key]: e.target.checked })}
                    className="rounded border-slate-300 text-[#1B365D] focus:ring-[#1B365D]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-slate-100">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Alterações registradas na auditoria
              </div>
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B365D] hover:bg-[#152c4e] text-white text-sm font-bold disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {saveMutation.isPending ? 'Salvando...' : 'Salvar política'}
              </button>
            </div>
          </form>
        )}
      </div>
    </PageContainer>
  );
}
