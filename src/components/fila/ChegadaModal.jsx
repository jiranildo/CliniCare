import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Modal } from '@/components/common/Modal';
import { Busca } from '@/components/common/Blocos';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { cn } from '@/lib/utils';
import { PRIORIDADES, prioridadeSugerida } from '@/lib/modulos/fila';
import { profissionalInicial, QUALQUER_PROFISSIONAL } from '@/lib/modulos/equipe-paciente';
import { nomeDoPaciente } from '@/lib/modulos/nome-paciente';

const semAcento = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Chegada de quem tem consulta hoje (`consulta`) ou direto no balcão, escolhendo o paciente. */
export function ChegadaModal({ consulta, pacientes, esperados = [], aoFechar, aoSalvar }) {
  const { user } = useAuth();
  const [escolhido, setEscolhido] = useState(consulta?.paciente_id || '');
  const [busca, setBusca] = useState('');
  const [profissional, setProfissional] = useState(profissionalInicial(user));
  const [prioridadeEscolhida, setPrioridade] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const { data: profissionais = [] } = useQuery({
    queryKey: ['profissionais-equipe'],
    queryFn: () => base44.acessos.listarProfissionais(),
    enabled: !consulta,
  });

  const paciente = pacientes.find((p) => p.id === escolhido);
  const prioridade = prioridadeEscolhida || prioridadeSugerida(paciente?.data_nascimento);
  // Quem tem consulta hoje entra na fila com ela, e não com uma segunda.
  const marcada = consulta || esperados.find((a) => a.paciente_id === escolhido);
  const achados = busca.trim() ? pacientes.filter((p) => semAcento(`${nomeDoPaciente(p)} ${p.nome_completo}`).includes(semAcento(busca.trim()))).slice(0, 8) : [];

  const salvar = async (e) => {
    e.preventDefault();
    if (!escolhido) return setErro('Escolha o paciente.');
    setErro('');
    setSalvando(true);
    try {
      await aoSalvar(marcada
        ? { agendamento: marcada.id, prioridade }
        : { paciente: escolhido, profissional: profissional || null, prioridade });
      return aoFechar();
    } catch (err) {
      setErro(err?.message || 'Não foi possível registrar a chegada.');
      return setSalvando(false);
    }
  };

  return (
    <Modal aoFechar={aoFechar} confirmarAoDescartar={false}>
      <form onSubmit={salvar} className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <h2 className="text-lg font-black text-[#1B365D]">{consulta ? 'Registrar chegada' : 'Chegada no balcão'}</h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto rolagem-suave space-y-5">
          {escolhido ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <div className="min-w-0">
                <p className="font-bold text-slate-800">{nomeDoPaciente(paciente) || consulta?.paciente_nome}</p>
                <p className="text-xs text-slate-500">
                  {marcada ? `Consulta às ${marcada.horario} · ${marcada.profissional_nome || QUALQUER_PROFISSIONAL}` : 'Sem consulta marcada para hoje'}
                </p>
              </div>
              {!consulta && <Button type="button" size="sm" variant="outline" onClick={() => { setEscolhido(''); setPrioridade(''); }}>Trocar</Button>}
            </div>
          ) : (
            <div className="space-y-2">
              <Busca valor={busca} mudar={setBusca} rotulo="Buscar paciente pelo nome" />
              {achados.length > 0 && (
                <ul className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                  {achados.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => setEscolhido(p.id)} className="w-full text-left px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                        {nomeDoPaciente(p)}
                        {p.telefone && <span className="block text-xs font-normal text-slate-500">{p.telefone}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {busca.trim() && !achados.length && (
                <p className="text-sm text-slate-600">
                  Nenhum paciente com este nome. <Link to="/Pacientes" className="font-semibold text-[#1B365D] underline">Cadastrar em Pacientes</Link>
                </p>
              )}
            </div>
          )}

          {escolhido && !marcada && (
            <label className="block">
              <span className="block text-xs font-semibold text-slate-600 mb-1">Profissional</span>
              <select value={profissional} onChange={(e) => setProfissional(e.target.value)} className={CLASSE_CAMPO}>
                <option value="">{QUALQUER_PROFISSIONAL}</option>
                {profissionais.map((p) => <option key={p.id} value={p.id}>{p.full_name}{p.especialidade ? ` - ${p.especialidade}` : ''}</option>)}
              </select>
              {!profissional && <span className="block text-[11px] text-slate-500 mt-1">Aparece na fila de quem tem acesso ao paciente. Quem chamar assume o atendimento.</span>}
            </label>
          )}

          <fieldset>
            <legend className="text-xs font-semibold text-slate-600 mb-1">Atendimento</legend>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(PRIORIDADES).map(([valor, rotulo]) => (
                <label key={valor} className={cn('flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-bold cursor-pointer',
                  prioridade !== valor && 'border-slate-200 text-slate-600 hover:bg-slate-50',
                  prioridade === valor && (valor === 'normal' ? 'border-[#1B365D] bg-[#f0f4fa] text-[#1B365D]' : 'border-amber-500 bg-amber-50 text-amber-800'))}>
                  <input type="radio" name="prioridade" value={valor} checked={prioridade === valor} data-autofocus={consulta && prioridade === valor ? true : undefined} onChange={() => setPrioridade(valor)} />
                  {rotulo}
                </label>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">
              Prioritário por lei: 60 anos ou mais, pessoa com deficiência ou autismo, gestante, lactante, com criança de colo, obesidade, mobilidade reduzida e doador de sangue. O motivo não aparece no painel.
            </p>
          </fieldset>
          {erro && <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{erro}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button type="submit" disabled={salvando || !escolhido}>{salvando ? 'Salvando...' : 'Colocar na fila'}</Button>
        </div>
      </form>
    </Modal>
  );
}
