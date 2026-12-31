import React from 'react';
import { X } from 'lucide-react';

const CAMPO =
  'w-full h-10 px-3 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]';

function Lista({ rotulo, vazio, ids, opcoes, nomeDe, editavel, aoMudar }) {
  return (
    <div className="space-y-2 min-w-0">
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">{rotulo}</span>
        {editavel && (
          <select value="" onChange={(e) => aoMudar([...ids, e.target.value])} className={CAMPO}>
            <option value="">{ids.length ? 'Adicionar outro' : vazio}</option>
            {opcoes.map((p) => (
              <option key={p.id} value={p.id}>{p.full_name}{p.especialidade ? ` (${p.especialidade})` : ''}</option>
            ))}
          </select>
        )}
      </label>
      <ul className="flex flex-wrap gap-2">
        {ids.map((id) => (
          <li key={id} className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full bg-[#e1e9f5] text-[#1B365D] text-xs font-semibold">
            {nomeDe(id)}
            {editavel && (
              <button type="button" aria-label={`Remover ${nomeDe(id)}`} onClick={() => aoMudar(ids.filter((x) => x !== id))}
                className="p-0.5 rounded-full hover:bg-white/70">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Quem atende o paciente e com quem ele é compartilhado. */
export default function EquipeDoPaciente({ valor, livre, equipe, editavel, aoMudar }) {
  const { atende, compartilha } = valor;
  const nomeDe = (id) => equipe.find((p) => p.id === id)?.full_name || 'Profissional inativo';
  const opcoes = equipe.filter((p) => !atende.includes(p.id) && !compartilha.includes(p.id));
  const mudarAtende = (ids) => aoMudar({ atende: ids, compartilha: ids.length ? compartilha : [] });

  return (
    <section aria-label="Quem atende" className="md:col-span-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Lista rotulo="Profissional que atende" vazio="Selecione o profissional" ids={atende} opcoes={opcoes}
          nomeDe={nomeDe} editavel={editavel} aoMudar={mudarAtende} />
        {atende.length > 0 && (editavel || compartilha.length > 0) && (
          <Lista rotulo="Compartilhar com" vazio="Ninguém" ids={compartilha} opcoes={opcoes}
            nomeDe={nomeDe} editavel={editavel} aoMudar={(ids) => aoMudar({ atende, compartilha: ids })} />
        )}
      </div>
      {atende.length > 0 && <p className="text-xs text-slate-500">Só estes profissionais veem o prontuário e atendem o paciente.</p>}
      {!atende.length && livre && (
        <p className="text-xs text-slate-600">Sem profissional selecionado: <strong>qualquer profissional da clínica</strong> pode atender e ver o prontuário.</p>
      )}
      {!atende.length && !livre && (
        <p className="text-xs text-amber-800">
          Nenhum profissional tem acesso a este paciente.{' '}
          {editavel && (
            <button type="button" onClick={() => aoMudar({ atende: [], compartilha: [] })} className="font-semibold underline">
              Liberar para qualquer profissional
            </button>
          )}
        </p>
      )}
    </section>
  );
}
