import React from 'react';
import { Etiqueta } from '@/components/common/Blocos';

/** Marcada pelo portal, encaixe, e o que o paciente escreveu ao marcar ou cancelar. */
export function OrigemAgendamento({ agendamento: a }) {
  if (a.origem !== 'online' && !a.encaixe && !a.motivo && !a.cancelado_motivo) return null;
  return (
    <div className="my-2 space-y-1 text-xs text-slate-600">
      {(a.origem === 'online' || a.encaixe) && (
        <span className="flex gap-1">
          {a.origem === 'online' && <Etiqueta cor="azul">Pelo portal</Etiqueta>}
          {a.encaixe && <Etiqueta cor="amarelo">Encaixe</Etiqueta>}
        </span>
      )}
      {a.motivo && <p className="break-words"><strong>Motivo:</strong> {a.motivo}</p>}
      {a.cancelado_motivo && <p className="break-words">{a.cancelado_motivo}</p>}
    </div>
  );
}
