import React from 'react';
import { useLista } from '@/lib/modulos/use-dados';

/** O que foi acrescentado depois que o atendimento foi concluído. */
export function Complementos({ evolucao }) {
  const { linhas } = useLista('EvolucaoComplemento', 'created_at', { filtro: { evolucao_id: evolucao.id } });
  return linhas.map((c) => (
    <div key={c.id} className="border-l-4 border-[#C5A059] pl-3 text-sm">
      <p className="text-xs font-bold text-slate-500">Complemento de {c.autor_nome} em {new Date(c.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</p>
      <p className="text-slate-700 whitespace-pre-wrap break-words">{c.texto}</p>
    </div>
  ));
}
