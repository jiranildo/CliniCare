import React, { useState } from 'react';
import { EscolhaHorario } from '@/components/agenda/EscolhaHorario';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/ui/button';
import { hojeISO } from '@/lib/datas';
import { nomeDoPaciente } from '@/lib/modulos/nome-paciente';

const reais = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Última conferência: o que será fechado, o retorno e a cobrança. */
export function ConcluirModal({ paciente, agendamento, profissional, podeAgendar, aoConcluir, aoFechar }) {
  const [marcar, setMarcar] = useState(false);
  const [retorno, setRetorno] = useState({ data: '', horario: '', duracao: 50, encaixe: false });
  const [estado, setEstado] = useState({ enviando: false, erro: '' });
  const mudar = (campos) => setRetorno((r) => ({ ...r, ...campos }));
  const valor = Number(agendamento?.valor) || 0;
  const concluir = async (e) => {
    e.preventDefault();
    setEstado({ enviando: true, erro: '' });
    try {
      await aoConcluir(marcar ? retorno : null);
    } catch (err) {
      setEstado({ enviando: false, erro: err.message || 'Não foi possível concluir.' });
    }
  };
  const rotulo = 'block text-xs font-semibold text-slate-600 mb-1';
  return (
    <Modal aoFechar={aoFechar} confirmarAoDescartar={false}>
      <form onSubmit={concluir} className="w-full max-w-xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <h2 className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 text-lg font-black text-[#1B365D]">Concluir atendimento</h2>
        <div className="p-6 overflow-y-auto rolagem-suave space-y-4 text-sm text-slate-700">
          <p>Depois de concluir, o registro de <strong>{nomeDoPaciente(paciente)}</strong> não muda mais. Correções entram como complemento, com seu nome e a data.</p>
          {agendamento && (
            <ul className="list-disc pl-5 space-y-1">
              <li>A consulta fica como concluída e o paciente sai da fila.</li>
              <li>{valor > 0 ? `A cobrança de ${reais(valor)} vai para o financeiro, se não houver mensalidade, pacote ou pagamento registrado.` : 'A consulta está sem valor: nenhuma cobrança será criada.'}</li>
            </ul>
          )}
          {podeAgendar && (
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={marcar} onChange={(e) => setMarcar(e.target.checked)} /> Marcar o retorno agora
            </label>
          )}
          {marcar && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label><span className={rotulo}>Data *</span><input type="date" required min={hojeISO()} value={retorno.data} onChange={(e) => mudar({ data: e.target.value, horario: '' })} className={CLASSE_CAMPO} /></label>
                <label><span className={rotulo}>Horário *</span><input type="time" required value={retorno.horario} onChange={(e) => mudar({ horario: e.target.value })} className={CLASSE_CAMPO} /></label>
                <label><span className={rotulo}>Duração (min)</span><input type="number" required min={5} max={480} value={retorno.duracao} onChange={(e) => mudar({ duracao: Number(e.target.value) })} className={CLASSE_CAMPO} /></label>
              </div>
              <EscolhaHorario profissional={profissional} data={retorno.data} horario={retorno.horario} encaixe={retorno.encaixe} mudar={mudar} />
            </div>
          )}
          {estado.erro && <p role="alert" className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{estado.erro}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={aoFechar}>Voltar</Button>
          <Button type="submit" disabled={estado.enviando}>{estado.enviando ? 'Concluindo...' : 'Concluir atendimento'}</Button>
        </div>
      </form>
    </Modal>
  );
}
