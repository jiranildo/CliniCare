import React from 'react';
import { ARCADAS, descreverDente, posicoes, SITUACOES } from '@/lib/modulos/odontograma';
import { cn } from '@/lib/utils';

const PINTURA = { tratar: 'fill-rose-500', feito: 'fill-blue-500', neutro: 'fill-slate-300' };
const LETRA = { tratar: 'text-rose-700', feito: 'text-blue-700', neutro: 'text-slate-600' };
const DESENHO = { cima: '1,1 39,1 28,12 12,12', baixo: '12,28 28,28 39,39 1,39', esquerda: '1,1 12,12 12,28 1,39', direita: '39,1 39,39 28,28 28,12', centro: '12,12 28,12 28,28 12,28' };

function Dente({ numero, estado, ativo, aoEscolher }) {
  const onde = posicoes(numero);
  const geral = estado?.geral || [];
  const semDente = geral.includes('ausente');
  return (
    <button type="button" onClick={() => aoEscolher(numero)} aria-pressed={ativo} aria-label={`Dente ${numero}: ${descreverDente(numero, estado)}`} title={descreverDente(numero, estado)}
      className={cn('w-10 shrink-0 rounded-lg p-0.5 flex flex-col items-center hover:bg-slate-100', ativo && 'bg-sky-50 ring-2 ring-[#1B365D]')}>
      <span className="text-[11px] font-bold text-slate-700 tabular-nums">{numero}</span>
      <svg viewBox="0 0 40 40" className={cn('w-8 h-8', semDente && 'opacity-40')} aria-hidden="true">
        {Object.entries(DESENHO).map(([lugar, pontos]) => {
          const situacao = SITUACOES[estado?.faces[onde[lugar]]];
          return <polygon key={lugar} points={pontos} className={cn('stroke-slate-500', situacao ? PINTURA[situacao.cor] : 'fill-white')} strokeWidth="1" />;
        })}
        {semDente && <path d="M4 4 L36 36 M36 4 L4 36" className="stroke-slate-700" strokeWidth="3" />}
      </svg>
      <span className="h-4 text-[10px] font-bold flex gap-0.5">
        {geral.map((g) => <span key={g} className={LETRA[SITUACOES[g].cor]}>{SITUACOES[g].sigla}</span>)}
      </span>
    </button>
  );
}

/** Desenho das arcadas. O lado direito do paciente fica à esquerda, como em frente a ele. */
export function MapaDentes({ denticao, estado, escolhido, aoEscolher }) {
  const { permanentes, deciduos } = ARCADAS;
  const fileiras = { adulto: permanentes, infantil: deciduos, mista: [permanentes[0], deciduos[0], deciduos[1], permanentes[1]] }[denticao];
  return (
    <div className="overflow-x-auto rolagem-suave p-4">
      <div className="w-max mx-auto space-y-2">
        <div className="flex justify-between text-[11px] font-semibold text-slate-500"><span>Direita do paciente</span><span>Esquerda do paciente</span></div>
        {fileiras.map((dentes) => (
          <div key={dentes[0]} className="flex justify-center">
            {dentes.map((n, i) => (
              <div key={n} className={cn(i === dentes.length / 2 && 'border-l-2 border-slate-300 ml-1 pl-1')}>
                <Dente numero={n} estado={estado[n]} ativo={escolhido === n} aoEscolher={aoEscolher} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function LegendaDentes() {
  const siglas = Object.values(SITUACOES).filter((s) => s.sigla && s.cor !== 'tratar').map((s) => `${s.sigla} ${{ Ca: 'canal', Co: 'coroa' }[s.sigla] || s.rotulo.toLowerCase()}`);
  return (
    <div className="px-5 py-3 border-t border-slate-100 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded-sm bg-rose-500" />A tratar</span>
      <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded-sm bg-blue-500" />Tratado</span>
      <span>{[...siglas, 'Ex extração indicada'].join(' · ')}</span>
    </div>
  );
}
