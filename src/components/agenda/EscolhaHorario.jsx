import React, { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { cn } from '@/lib/utils';

export const useHorariosLivres = ({ profissional, de, ate = de, ignorar, ativo = true }) => useQuery({
  queryKey: ['horarios-livres', profissional, de, ate, ignorar],
  queryFn: () => base44.agenda.livres({ profissional, de, ate, ignorar }),
  enabled: Boolean(ativo && profissional && de),
  staleTime: 0,
});

export const BotoesDeHorario = ({ livres, escolhido, aoEscolher }) => (
  <div className="flex flex-wrap gap-2">
    {livres.map((l) => (
      <button key={l.horario} type="button" aria-pressed={escolhido === l.horario} onClick={() => aoEscolher(l)}
        className={cn('px-3 py-1.5 rounded-lg border text-sm font-semibold tabular-nums',
          escolhido === l.horario ? 'bg-[#1B365D] border-[#1B365D] text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-[#1B365D]')}>
        {l.horario}
      </button>
    ))}
  </div>
);

/** Horários livres do profissional no dia, para quem agenda pela clínica. O encaixe libera qualquer horário. */
export function EscolhaHorario({ profissional, data, horario, encaixe, ignorar, mudar }) {
  const id = useId();
  const { data: livres = [], isLoading, isError } = useHorariosLivres({ profissional, de: data, ignorar });
  if (!profissional || !data) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
      <p className="text-xs font-semibold text-slate-600" aria-live="polite">
        {isLoading ? 'Buscando horários livres...'
          : isError ? 'Não foi possível buscar os horários livres. Digite o horário.'
            : livres.length ? 'Horários livres neste dia'
              : 'Nenhum horário livre neste dia. O profissional pode estar com a agenda cheia, de folga ou sem horários cadastrados.'}
      </p>
      <BotoesDeHorario livres={livres} escolhido={horario} aoEscolher={(l) => mudar({ horario: l.horario, duracao: l.duracao, encaixe: false })} />
      <label htmlFor={id} className="flex items-start gap-2 text-sm text-slate-700">
        <input id={id} type="checkbox" className="mt-1" checked={Boolean(encaixe)} onChange={(e) => mudar({ encaixe: e.target.checked })} />
        <span>Encaixe <span className="text-slate-500">(marca mesmo com outro paciente no horário ou com a agenda bloqueada)</span></span>
      </label>
    </div>
  );
}
