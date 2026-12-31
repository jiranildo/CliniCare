import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { addDays, format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { BotoesDeHorario, useHorariosLivres } from '@/components/agenda/EscolhaHorario';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/ui/button';
import { paraData, paraISO } from '@/lib/datas';

const SEMANA = 7;
const LIMITE = 60; // dias à frente, como no banco

/** O paciente escolhe profissional, dia e horário livre. Com `consulta`, muda a que já existe. */
export function AgendarOnline({ paciente, consulta, aoAgendar, aoFechar }) {
  const [escolhido, setEscolhido] = useState(consulta?.profissional_id || '');
  const [inicio, setInicio] = useState(0);
  const [vaga, setVaga] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [estado, setEstado] = useState({ enviando: false, erro: '' });
  const { data: profissionais = [], isLoading } = useQuery({ queryKey: ['portal-profissionais'], queryFn: () => base44.portal.profissionais() });
  const profissional = escolhido || (profissionais.length === 1 ? profissionais[0].id : '');
  const de = paraISO(addDays(new Date(), inicio));
  const ate = paraISO(addDays(new Date(), Math.min(inicio + SEMANA - 1, LIMITE)));
  const { data: livres = [], isFetching, isError, refetch } = useHorariosLivres({ profissional, de, ate, ignorar: consulta?.id });
  const dias = [...new Set(livres.map((l) => l.data))];
  const nome = profissionais.find((p) => p.id === profissional)?.full_name || consulta?.profissional_nome;
  const mudarSemana = (n) => { setInicio(n); setVaga(null); };

  const confirmar = async (e) => {
    e.preventDefault();
    setEstado({ enviando: true, erro: '' });
    try {
      await aoAgendar({ paciente: paciente.id, profissional, data: vaga.data, horario: vaga.horario, motivo: motivo.trim() || null, remarcar: consulta?.id || null });
      aoFechar();
    } catch (err) {
      setEstado({ enviando: false, erro: err.message || 'Não foi possível agendar.' });
      setVaga(null);
      refetch();
    }
  };
  return (
    <Modal aoFechar={aoFechar} confirmarAoDescartar={false}>
      <form onSubmit={confirmar} className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <h2 className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 text-lg font-black text-[#1B365D]">{consulta ? 'Remarcar consulta' : 'Agendar consulta'}</h2>
        <div className="p-6 overflow-y-auto rolagem-suave space-y-5 text-sm">
          {!isLoading && !profissionais.length && <p className="text-slate-700">A clínica ainda não abriu horários para marcar pelo portal. Entre em contato para agendar.</p>}
          {consulta ? <p className="text-slate-700">Com <strong>{consulta.profissional_nome}</strong>. A consulta atual só muda depois que você confirmar o novo horário.</p> : profissionais.length > 0 && (
            <label className="block"><span className="block text-xs font-semibold text-slate-600 mb-1">Profissional</span>
              <select required value={profissional} onChange={(e) => { setEscolhido(e.target.value); setVaga(null); }} className={CLASSE_CAMPO}>
                <option value="">Escolha</option>
                {profissionais.map((p) => <option key={p.id} value={p.id}>{[p.full_name, p.especialidade].filter(Boolean).join(' - ')}</option>)}
              </select>
            </label>
          )}
          {profissional && !vaga && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <Button type="button" size="sm" variant="outline" aria-label="Dias anteriores" disabled={inicio === 0} onClick={() => mudarSemana(Math.max(0, inicio - SEMANA))}><ChevronLeft /></Button>
                <p className="font-semibold text-slate-700 text-center">{format(paraData(de), "d 'de' MMM", { locale: ptBR })} a {format(paraData(ate), "d 'de' MMM", { locale: ptBR })}</p>
                <Button type="button" size="sm" variant="outline" aria-label="Próximos dias" disabled={inicio + SEMANA > LIMITE} onClick={() => mudarSemana(inicio + SEMANA)}><ChevronRight /></Button>
              </div>
              <div aria-live="polite" className="space-y-4 min-h-24">
                {isError ? <p className="text-rose-700">Não foi possível buscar os horários. Tente de novo.</p>
                  : !dias.length && <p className="text-slate-500">{isFetching ? 'Buscando horários...' : 'Nenhum horário livre nestes dias. Veja os próximos.'}</p>}
                {dias.map((d) => (
                  <div key={d}>
                    <p className="font-bold text-slate-800 mb-2 first-letter:uppercase">{format(paraData(d), "EEEE, d 'de' MMMM", { locale: ptBR })}</p>
                    <BotoesDeHorario livres={livres.filter((l) => l.data === d)} aoEscolher={setVaga} />
                  </div>
                ))}
              </div>
            </section>
          )}
          {vaga && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
                <p className="font-semibold text-slate-800 first-letter:uppercase">{format(paraData(vaga.data), "EEEE, d 'de' MMMM", { locale: ptBR })}, às {vaga.horario}, com {nome}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => setVaga(null)}>Trocar horário</Button>
              </div>
              <label className="block"><span className="block text-xs font-semibold text-slate-600 mb-1">Motivo da consulta (opcional)</span>
                <textarea rows={2} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CLASSE_CAMPO} />
              </label>
              <p className="text-xs text-slate-500">Você pode remarcar ou cancelar por aqui até 24 horas antes. {!consulta && 'O profissional escolhido passa a ter acesso ao seu prontuário nesta clínica.'}</p>
            </div>
          )}
          {estado.erro && <p role="alert" className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{estado.erro}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={aoFechar}>Fechar</Button>
          <Button type="submit" disabled={!vaga || estado.enviando}>{estado.enviando ? 'Confirmando...' : consulta ? 'Remarcar' : 'Agendar'}</Button>
        </div>
      </form>
    </Modal>
  );
}
