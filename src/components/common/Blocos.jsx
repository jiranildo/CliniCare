import React from 'react';
import { Pencil, Search, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Peças visuais repetidas nos módulos corporativos (padrão do DESIGN.md). */
const CORES = {
  verde: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amarelo: 'bg-amber-50 text-amber-700 border-amber-200',
  vermelho: 'bg-rose-50 text-rose-700 border-rose-200',
  azul: 'bg-sky-50 text-sky-700 border-sky-200',
  cinza: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const Etiqueta = ({ cor = 'cinza', children }) => (
  <span className={cn('inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap', CORES[cor])}>{children}</span>
);

export const Painel = ({ titulo, acoes, children, className }) => (
  <section className={cn('bg-white border border-slate-200/80 rounded-2xl overflow-hidden', className)}>
    {(titulo || acoes) && (
      <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-800">{titulo}</h2>
        <div className="flex flex-wrap items-center gap-2">{acoes}</div>
      </div>
    )}
    {children}
  </section>
);

export const Indicador = ({ rotulo, valor, cor }) => (
  <div className="bg-white border border-slate-200/80 rounded-2xl p-5">
    <p className="text-xs font-semibold text-slate-500">{rotulo}</p>
    <p className={cn('text-xl font-extrabold mt-1 text-slate-900', cor)}>{valor}</p>
  </div>
);

export const Busca = ({ valor, mudar, rotulo }) => (
  <div className="relative flex-1 min-w-[200px]">
    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
    <input
      type="search"
      aria-label={rotulo}
      placeholder={rotulo}
      value={valor}
      onChange={(e) => mudar(e.target.value)}
      className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
    />
  </div>
);

export const Abas = ({ abas, ativa, mudar }) => (
  <div role="tablist" className="flex flex-wrap gap-1 bg-white border border-slate-200/80 rounded-2xl p-1.5">
    {Object.entries(abas).map(([id, rotulo]) => (
      <button key={id} type="button" role="tab" aria-selected={ativa === id} onClick={() => mudar(id)}
        className={cn('px-4 py-2 rounded-xl text-sm font-semibold', ativa === id ? 'bg-[#1B365D] text-white' : 'text-slate-600 hover:bg-slate-100')}>
        {rotulo}
      </button>
    ))}
  </div>
);

/** colunas: [{ titulo, valor: (linha) => conteúdo, direita }] */
export function Tabela({ colunas, linhas, carregando, vazio = 'Nenhum registro encontrado.', aoAbrir, aoEditar, aoExcluir, acoes }) {
  const temAcoes = aoEditar || aoExcluir || acoes;
  const total = colunas.length + (temAcoes ? 1 : 0);
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 border-b border-slate-200 text-left">
          <tr>
            {colunas.map((c) => (
              <th key={c.titulo} className={cn('px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500', c.direita && 'text-right')}>{c.titulo}</th>
            ))}
            {temAcoes && <th className="px-4 py-3"><span className="sr-only">Ações</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {(carregando || linhas.length === 0) && (
            <tr><td colSpan={total} className="px-4 py-10 text-center text-slate-500">{carregando ? 'Carregando...' : vazio}</td></tr>
          )}
          {!carregando && linhas.map((l) => (
            <tr key={l.id} className="hover:bg-slate-50/80">
              {colunas.map((c, i) => (
                <td key={c.titulo} className={cn('px-4 py-3 text-slate-700', c.direita && 'text-right whitespace-nowrap tabular-nums')}>
                  {i === 0 && aoAbrir
                    ? <button type="button" onClick={() => aoAbrir(l)} className="font-semibold text-[#1B365D] hover:underline text-left">{c.valor(l)}</button>
                    : c.valor(l)}
                </td>
              ))}
              {temAcoes && (
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-1">
                    {acoes?.(l)}
                    {aoEditar && (
                      <button type="button" aria-label="Editar" title="Editar" onClick={() => aoEditar(l)} className="p-1.5 rounded-lg text-slate-500 hover:text-[#1B365D] hover:bg-slate-100">
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                    {aoExcluir && (
                      <button type="button" aria-label="Excluir" title="Excluir" onClick={() => aoExcluir(l)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
