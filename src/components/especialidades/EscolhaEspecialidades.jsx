import React from 'react';
import { useLista } from '@/lib/modulos/use-dados';

/** Marcação de uma ou mais especialidades. `mudar` recebe os ids e os nomes, na ordem marcada. */
export function EscolhaEspecialidades({ valor, mudar, rotulo = 'Especialidades', dica }) {
  const { linhas, carregando } = useLista('Especialidade', 'nome');
  const marcadas = valor || [];
  const opcoes = linhas.filter((e) => e.ativo !== false || marcadas.includes(e.id));
  const alternar = (id) => {
    const ids = marcadas.includes(id) ? marcadas.filter((x) => x !== id) : [...marcadas, id];
    mudar(ids, ids.map((x) => linhas.find((e) => e.id === x)?.nome).filter(Boolean).join(', '));
  };
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700 mb-2">{rotulo}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {opcoes.map((e) => (
          <label key={e.id} className="flex items-center gap-1.5 text-sm text-slate-700">
            <input type="checkbox" checked={marcadas.includes(e.id)} onChange={() => alternar(e.id)} />
            {e.nome}
          </label>
        ))}
        {!opcoes.length && <p className="text-sm text-slate-500">{carregando ? 'Carregando...' : 'Nenhuma especialidade cadastrada.'}</p>}
      </div>
      {dica && <p className="text-xs text-slate-500 mt-1.5">{dica}</p>}
    </fieldset>
  );
}
