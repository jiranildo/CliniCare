import React, { useRef, useState } from 'react';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { inserirNoTexto, SIMBOLOS_FONETICOS } from '@/lib/modulos/fonetica';

// Sinal que se apoia no som anterior aparece sozinho no botão, sobre um espaço.
const visivel = (s) => (/^\p{M}$/u.test(s) ? `\u00A0${s}` : s);

/** Botões do alfabeto fonético para um campo de texto: o símbolo entra onde está o cursor. `caixa`: ref do campo. */
export function PaletaFonetica({ caixa, valor, mudar }) {
  const [aberta, setAberta] = useState(false);
  const inserir = (simbolo) => {
    const campo = caixa.current;
    const { texto, cursor } = inserirNoTexto(valor || '', campo.selectionStart, campo.selectionEnd, simbolo);
    mudar(texto);
    requestAnimationFrame(() => {
      campo.focus();
      campo.setSelectionRange(cursor, cursor);
    });
  };
  return (
    <div>
      <button type="button" aria-expanded={aberta} onClick={() => setAberta(!aberta)} className="text-xs font-semibold text-[#1B365D] hover:underline">
        {aberta ? 'Fechar alfabeto fonético' : 'Abrir alfabeto fonético'}
      </button>
      {aberta && (
        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3 space-y-2">
          {Object.entries(SIMBOLOS_FONETICOS).map(([grupo, simbolos]) => (
            <div key={grupo} role="group" aria-label={grupo}>
              <p className="text-[11px] font-semibold text-slate-500 mb-1">{grupo}</p>
              <div className="flex flex-wrap gap-1">
                {simbolos.map(([s, nome]) => (
                  <button key={s} type="button" title={nome} aria-label={`${s}: ${nome}`} onMouseDown={(e) => e.preventDefault()} onClick={() => inserir(s)}
                    className="min-w-9 h-9 px-2 rounded-lg border border-slate-200 text-base text-slate-800 hover:bg-slate-100">{visivel(s)}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Resposta do tipo transcrição fonética. */
export function CampoFonetico({ id, valor, mudar, obrigatorio }) {
  const caixa = useRef(null);
  return (
    <div className="space-y-1">
      <textarea ref={caixa} id={id} rows={3} required={obrigatorio} spellCheck={false} placeholder="Ex.: [ˈkazɐ]" value={valor ?? ''} onChange={(e) => mudar(e.target.value)} className={CLASSE_CAMPO} />
      <PaletaFonetica caixa={caixa} valor={valor} mudar={mudar} />
    </div>
  );
}
