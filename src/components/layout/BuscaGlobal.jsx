import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Modal } from '@/components/common/Modal';
import { useAuth } from '@/lib/AuthContext';
import { clientesEncontrados, combina, gruposDaPessoa, LIMITE, MINIMO } from '@/lib/busca-global';
import { canAccessRoute } from '@/lib/rbac/access-control';
import { useAccessibleProducts } from '@/lib/use-accessible-products';
import { cn } from '@/lib/utils';
import { DynamicIcon } from './DynamicIcon';

/** Espera a pessoa parar de digitar antes de consultar o banco. */
function useAtrasado(valor) {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setAtrasado(valor), 300);
    return () => clearTimeout(t);
  }, [valor]);
  return atrasado;
}

function useResultados(digitado) {
  const { user } = useAuth();
  const produtos = useAccessibleProducts();
  const termo = digitado.trim();
  const consultado = useAtrasado(termo);
  const buscando = termo.length >= MINIMO;
  const grupos = useMemo(() => gruposDaPessoa((rota) => canAccessRoute(rota, { role: user?.role, permissions: user?.permissions, empresa: user?.empresa })), [user]);
  const consultas = useQueries({
    queries: grupos.map((g) => ({
      queryKey: ['busca-global', user?.id, user?.empresa?.id, g.id, g.rota, consultado],
      queryFn: async () => (g.entidade ? base44.buscar(g, consultado, LIMITE + 1) : clientesEncontrados(await base44.plataforma.listar(), consultado)),
      enabled: consultado.length >= MINIMO,
      staleTime: 10_000,
      gcTime: 60_000,
      retry: false,
    })),
  });
  const telas = produtos.flatMap((p) => p.items.filter((i) => i.href && (!termo || combina(termo, [i.label, i.description, p.title])))
    .map((i) => ({ chave: `tela-${i.id}`, titulo: i.label, detalhe: p.shortTitle || p.title, icone: i.iconName, href: i.href })));
  const carregando = buscando && (termo !== consultado || consultas.some((c) => c.isLoading));
  // Enquanto o texto muda, os resultados do texto anterior não podem ser clicados por engano.
  const dados = !buscando || termo !== consultado ? [] : grupos.flatMap((g, n) => {
    const linhas = consultas[n].data || [];
    return linhas.length ? [{ id: g.id, titulo: g.titulo, mais: linhas.length > LIMITE,
      itens: linhas.slice(0, LIMITE).map((r) => ({ chave: `${g.id}-${r.id}`, icone: g.icone, ...g.item(r, g.rota) })) }] : [];
  });
  return {
    grupos: [...dados, ...(telas.length ? [{ id: 'telas', titulo: 'Telas', itens: telas }] : [])],
    falhas: buscando && termo === consultado ? grupos.filter((_, n) => consultas[n].isError).map((g) => g.titulo) : [],
    carregando,
    buscando,
  };
}

/** Campo e resultados. `solto`: dentro da janela do celular, onde a lista fica sempre à vista. */
function CampoDeBusca({ solto = false, campo, aoSair }) {
  const navigate = useNavigate();
  const id = useId();
  const caixa = useRef(null);
  const [texto, setTexto] = useState('');
  const [aberto, setAberto] = useState(solto);
  const [ativo, setAtivo] = useState(-1);
  const { grupos, falhas, carregando, buscando } = useResultados(texto);
  const itens = grupos.flatMap((g) => g.itens);
  const visivel = solto || aberto;

  useEffect(() => {
    if (solto) return undefined;
    const fora = (e) => !caixa.current?.contains(e.target) && setAberto(false);
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [solto]);
  useEffect(() => {
    if (ativo >= 0) document.getElementById(`${id}-${ativo}`)?.scrollIntoView({ block: 'nearest' });
  }, [ativo, id]);

  const ir = (item) => {
    setTexto('');
    setAtivo(-1);
    setAberto(false);
    campo.current?.blur();
    aoSair?.();
    navigate(item.href);
  };
  const tecla = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setAberto(true);
      if (itens.length) setAtivo((a) => (e.key === 'ArrowDown' ? (a + 1) % itens.length : (a <= 0 ? itens.length : a) - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // Sem escolha, abre o primeiro; mas só depois de a busca terminar.
      const item = itens[ativo] || (buscando && !carregando && itens[0]);
      if (item) ir(item);
    } else if (e.key === 'Escape' && !solto) {
      setAberto(false);
      campo.current?.blur();
    }
  };

  let n = -1;
  return (
    <div ref={caixa} className={solto ? 'flex flex-col min-h-0' : 'relative'} onBlur={(e) => !solto && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setAberto(false)}>
      <div className={cn('flex items-center gap-2.5 px-3.5 text-slate-500', solto ? 'h-14 border-b border-slate-100' : 'h-10 rounded-xl bg-slate-100/90 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#1B365D]/30')}>
        <Search className="w-4 h-4 flex-shrink-0" />
        <input ref={campo} type="text" role="combobox" aria-label="Busca global" aria-expanded={visivel} aria-controls={`${id}-lista`} aria-autocomplete="list"
          aria-activedescendant={ativo >= 0 ? `${id}-${ativo}` : undefined} autoComplete="off" spellCheck={false} autoFocus={solto} maxLength={80}
          title="Buscar (Ctrl + K)" placeholder="Buscar pacientes, agendas ou telas..." value={texto}
          onChange={(e) => { setTexto(e.target.value); setAtivo(-1); setAberto(true); }} onFocus={() => setAberto(true)} onClick={() => setAberto(true)} onKeyDown={tecla}
          className="flex-1 min-w-0 bg-transparent text-sm text-slate-800 placeholder:text-slate-500 focus:outline-none" />
        {texto && <button type="button" aria-label="Limpar busca" onClick={() => { setTexto(''); setAtivo(-1); campo.current?.focus(); }} className="p-1 rounded hover:bg-slate-200"><X className="w-3.5 h-3.5" /></button>}
        {solto && <button type="button" onClick={aoSair} className="text-sm font-semibold text-[#1B365D]">Fechar</button>}
      </div>
      {visivel && (
        <div className={cn('bg-white overflow-y-auto rolagem-suave p-2', solto ? 'min-h-0' : 'absolute left-0 top-full mt-2 z-50 w-[34rem] max-w-[calc(100vw-2rem)] max-h-[70vh] rounded-2xl border border-slate-200 shadow-2xl')}>
          <p role="status" className={cn('px-3 text-sm text-slate-500', (carregando || (buscando && !itens.length)) && 'py-3')}>
            {carregando ? 'Buscando...' : buscando && !itens.length && !falhas.length ? `Nada encontrado para "${texto.trim()}".` : ''}
          </p>
          <div id={`${id}-lista`} role="listbox" aria-label="Resultados da busca">
            {grupos.map((g) => (
              <div key={g.id} role="group" aria-labelledby={`${id}-${g.id}`} className="pb-2">
                <p id={`${id}-${g.id}`} className="px-3 pt-2 pb-1 text-xs font-bold text-slate-500">{g.titulo}</p>
                {g.itens.map((item) => {
                  n += 1;
                  const posicao = n;
                  return (
                    <div key={item.chave} id={`${id}-${posicao}`} role="option" aria-selected={posicao === ativo} onMouseDown={(e) => e.preventDefault()} onMouseMove={() => posicao !== ativo && setAtivo(posicao)} onClick={() => ir(item)}
                      className={cn('flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer', posicao === ativo && 'bg-primary-50')}>
                      <DynamicIcon name={item.icone} className="w-4 h-4 text-[#1B365D] flex-shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-800 truncate">{item.titulo}</span>
                        {item.detalhe && <span className="block text-xs text-slate-500 truncate">{item.detalhe}</span>}
                      </span>
                    </div>
                  );
                })}
                {g.mais && <p className="px-3 py-1 text-xs text-slate-500">Há mais resultados. Digite mais para refinar.</p>}
              </div>
            ))}
          </div>
          {falhas.length > 0 && <p role="alert" className="mx-2 mb-2 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">Não foi possível buscar em: {falhas.join(', ')}.</p>}
        </div>
      )}
    </div>
  );
}

/** Campo no cabeçalho em telas largas; nas menores, um botão que abre a busca em uma janela. Ctrl/⌘ + K nas duas. */
export function BuscaGlobal() {
  const campo = useRef(null);
  const campoDaJanela = useRef(null);
  const [janela, setJanela] = useState(false);
  useEffect(() => {
    const atalho = (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (campo.current?.offsetParent) campo.current.focus();
      else setJanela((v) => !v);
    };
    window.addEventListener('keydown', atalho);
    return () => window.removeEventListener('keydown', atalho);
  }, []);
  return (
    <>
      <div className="hidden lg:block w-64 xl:w-80 flex-shrink-0"><CampoDeBusca campo={campo} /></div>
      <button type="button" onClick={() => setJanela(true)} title="Buscar (Ctrl + K)" aria-label="Buscar" className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100">
        <Search className="w-4 h-4" />
      </button>
      {janela && (
        <Modal aoFechar={() => setJanela(false)} fecharAoClicarFora confirmarAoDescartar={false} rotulo="Busca global"
          className="fixed inset-0 z-50 flex items-start justify-center pt-[6vh] p-4 bg-slate-950/50 backdrop-blur-[2px]">
          <div className="w-full max-w-xl max-h-[80vh] flex flex-col bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            <CampoDeBusca solto campo={campoDaJanela} aoSair={() => setJanela(false)} />
          </div>
        </Modal>
      )}
    </>
  );
}
