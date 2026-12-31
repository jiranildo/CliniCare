import React, { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { diasAte, paraData } from '@/lib/datas';
import { marcoDoAviso, situacaoDaAssinatura } from '@/lib/modulos/empresas';
import { useLista, usePode } from '@/lib/modulos/use-dados';

/** Avisa o administrador sobre o vencimento. "Entendi" esconde até o próximo aviso (ver marcoDoAviso). */
export function AvisoAssinatura() {
  const { user } = useAuth();
  const ativo = usePode()('clinica.manage') && !user?.empresa?.suporte;
  const { linhas } = useLista('Assinatura', 'inicio', { ativo });
  const [, atualizar] = useState(0);
  const fim = linhas[0]?.fim;
  const dias = diasAte(fim);
  const marco = marcoDoAviso(dias);
  const chave = `clinicare:aviso-assinatura:${user?.id}:${fim}`;

  if (!ativo || marco === null || localStorage.getItem(chave) === String(marco)) return null;

  const entendi = () => {
    localStorage.setItem(chave, String(marco));
    atualizar((n) => n + 1);
  };

  return (
    <div role="status" className="shrink-0 bg-amber-50 text-amber-900 border-b border-amber-200 px-4 py-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
      <span className="flex items-center gap-2">
        <CalendarClock className="w-4 h-4 shrink-0" />
        <span>
          Assinatura do CliniCare: <strong>{situacaoDaAssinatura(dias).texto.toLowerCase()}</strong> ({paraData(fim).toLocaleDateString('pt-BR')}).
          Sem renovação, o acesso da equipe será bloqueado depois dessa data. Nada será apagado.
        </span>
      </span>
      <button type="button" onClick={entendi} className="font-bold underline underline-offset-2">Entendi</button>
    </div>
  );
}
