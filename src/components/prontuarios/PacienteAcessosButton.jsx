import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Trash2, UserPlus, Users, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Modal } from '@/components/common/Modal';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { nomeDoPaciente } from '@/lib/modulos/nome-paciente';

const TIPOS = {
  atendimento: { label: 'Atende', className: 'bg-[#e1e9f5] text-[#1B365D]' },
  compartilhado: { label: 'Compartilhado', className: 'bg-[#f5ecd8] text-[#8a6a2f]' },
};
const CAMPO =
  'w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]';

/** Mostra quem acessa o paciente e permite liberar ou retirar acesso. */
export default function PacienteAcessosButton({ paciente }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [profissionalId, setProfissionalId] = useState('');
  const [tipo, setTipo] = useState('compartilhado');

  const permissoes = user?.permissions || [];
  const gerencia = permissoes.includes('pacientes.acessos.manage');
  const compartilha = permissoes.includes('prontuarios.compartilhar');

  const { data: acessos = [], isLoading } = useQuery({
    queryKey: ['paciente-acessos', paciente.id],
    queryFn: () => base44.entities.PacienteAcesso.filter({ paciente_id: paciente.id }),
    enabled: gerencia || compartilha,
  });
  const atende = acessos.some((a) => a.profissional_id === user?.id && a.tipo === 'atendimento');
  const livre = Boolean(paciente.atendimento_livre);
  const podeAlterar = gerencia || (compartilha && atende);

  const { data: equipe = [] } = useQuery({
    queryKey: ['profissionais-equipe'],
    queryFn: () => base44.acessos.listarProfissionais(),
    enabled: aberto,
  });
  const disponiveis = equipe.filter((p) => !acessos.some((a) => a.profissional_id === p.id));

  const aoConcluir = (title) => {
    queryClient.invalidateQueries({ queryKey: ['paciente-acessos', paciente.id] });
    toast({ title });
  };
  const aoFalhar = (err) =>
    toast({ title: 'Não foi possível alterar o acesso', description: err?.message, variant: 'destructive' });

  const liberar = useMutation({
    mutationFn: () =>
      base44.entities.PacienteAcesso.create({
        paciente_id: paciente.id,
        profissional_id: profissionalId,
        tipo: gerencia ? tipo : 'compartilhado',
      }),
    onSuccess: () => {
      setProfissionalId('');
      aoConcluir('Acesso liberado');
    },
    onError: aoFalhar,
  });
  const retirar = useMutation({
    mutationFn: (id) => base44.entities.PacienteAcesso.delete(id),
    onSuccess: () => aoConcluir('Acesso retirado'),
    onError: aoFalhar,
  });

  if (!podeAlterar) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-[#1B365D] hover:bg-[#f0f4fa] transition-colors"
      >
        <Users className="w-4 h-4" />
        Acessos
      </button>

      {aberto && (
        <Modal aoFechar={() => setAberto(false)} confirmarAoDescartar={false}>
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h2 className="text-lg font-black text-[#1B365D]">Quem acessa este paciente</h2>
                <p className="text-xs text-slate-500">{nomeDoPaciente(paciente)}</p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setAberto(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto">
              {livre && (
                <p className="text-sm text-slate-600">
                  Qualquer profissional da clínica pode atender este paciente. Para definir um profissional, edite o cadastro em Pacientes.
                </p>
              )}
              {!livre && <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  liberar.mutate();
                }}
              >
                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-slate-600">Profissional</span>
                  <select required value={profissionalId} onChange={(e) => setProfissionalId(e.target.value)} className={CAMPO}>
                    <option value="">Selecione</option>
                    {disponiveis.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                        {p.especialidade ? ` (${p.especialidade})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {gerencia && (
                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-slate-600">Tipo de acesso</span>
                    <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={CAMPO}>
                      <option value="compartilhado">Compartilhado: acessa o paciente</option>
                      <option value="atendimento">Atende: acessa e pode compartilhar</option>
                    </select>
                  </label>
                )}
                <p className="text-xs text-slate-500">
                  O profissional verá o cadastro e o prontuário completo e poderá registrar atendimentos.
                </p>
                <button
                  type="submit"
                  disabled={!profissionalId || liberar.isPending}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B365D] hover:bg-[#152c4e] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {liberar.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  Liberar acesso
                </button>
              </form>}

              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {!isLoading && !livre && acessos.length === 0 && (
                  <li className="py-4 text-sm text-slate-500">Nenhum profissional vinculado a este paciente.</li>
                )}
                {acessos.map((a) => {
                  const pessoa = equipe.find((p) => p.id === a.profissional_id);
                  const info = TIPOS[a.tipo] || TIPOS.compartilhado;
                  return (
                    <li key={a.id} className="py-3 flex items-center gap-3">
                      <span className="flex-1 min-w-0 truncate text-sm font-semibold text-slate-700">
                        {pessoa?.full_name || 'Profissional inativo'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${info.className}`}>{info.label}</span>
                      {(gerencia || a.tipo === 'compartilhado') && (
                        <button
                          type="button"
                          aria-label={`Retirar acesso de ${pessoa?.full_name || 'profissional inativo'}`}
                          disabled={retirar.isPending}
                          onClick={() => {
                            if (window.confirm('Retirar o acesso deste profissional?')) retirar.mutate(a.id);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
