import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ChevronRight, Search, Sparkles, Star } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { DEFAULT_PRODUCT_ID, getProductById } from '@/lib/navigation-catalog';
import { useAccessibleProducts } from '@/lib/use-accessible-products';
import { useFavoritos } from '@/lib/use-favoritos';
import { DynamicIcon } from '@/components/layout/DynamicIcon';
import { PageContainer } from '@/components/common/PageContainer';

/**
 * Tela inicial (Launchpad) alinhada em distribuição, largura e modelo ao LaunchpadView do RARUS OS.
 * - Largura cheia (`w-full`) dentro da área principal (`p-4 md:p-6 lg:p-8`)
 * - Hero banner escuro com textura de pontos e badge dourado
 * - Barra horizontal do produto selecionado (ícone + TÍTULO + subtítulo + Filtrar itens...)
 * - Grid de 4 colunas com cards de ação `Abrir funcionalidade >`
 */
export default function Launchpad() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const accessibleProducts = useAccessibleProducts();
  const fav = useFavoritos();
  const [searchTerm, setSearchTerm] = useState('');

  const requestedProductId = searchParams.get('product') || DEFAULT_PRODUCT_ID;

  const activeProduct = useMemo(() => {
    const permitted = accessibleProducts.find((p) => p.id === requestedProductId);
    if (permitted) return permitted;
    return accessibleProducts[0] || { ...getProductById(requestedProductId), items: [] };
  }, [accessibleProducts, requestedProductId]);

  const userName = user?.full_name || user?.name || 'Colaborador';
  const firstName = userName.split(' ')[0];

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Bom dia';
    if (hour < 18) return 'Boa tarde';
    return 'Boa noite';
  }, []);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const base = activeProduct?.items || [];
    const matched = q
      ? base.filter(
          (i) =>
            i.label.toLowerCase().includes(q) ||
            i.description.toLowerCase().includes(q)
        )
      : base;

    return [
      ...matched.filter((i) => fav.ehFuncionalidade(activeProduct.id, i.id)),
      ...matched.filter((i) => !fav.ehFuncionalidade(activeProduct.id, i.id)),
    ];
  }, [activeProduct, searchTerm, fav]);

  return (
    <PageContainer className="space-y-8">
      {/* ─── Hero Banner idêntico ao RARUS OS ─────────────────────────────────────── */}
      <div className="relative rounded-2xl overflow-hidden shadow-md border border-slate-200/80 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white min-h-[200px] flex flex-col justify-end p-6 md:p-8">
        {/* Background Texture & Glow Padrão */}
        <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#38bdf8_1px,transparent_1px)] [background-size:16px_16px]" />
        <div className="absolute -right-20 -top-20 w-80 h-80 bg-[#1B365D]/40 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute right-40 -bottom-20 w-72 h-72 bg-amber-500/20 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-xs font-semibold tracking-wide text-amber-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>CliniCare Operating System • Health Suite</span>
          </div>

          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-white drop-shadow-sm">
            {greeting}, {firstName}!
          </h1>

          <p className="text-slate-200 text-sm md:text-base max-w-3xl leading-relaxed drop-shadow-sm">
            Bem-vindo à sua central integrada de atendimento, prontuário eletrônico e gestão clínica.
          </p>
        </div>
      </div>

      {/* ─── Seção Principal do Produto Selecionado ────────────────────────────────── */}
      <div className="space-y-6">
        {/* Cabeçalho do Produto Ativo com Busca Rápida */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-white border border-slate-200/80">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-12 h-12 rounded-xl bg-gradient-to-br ${
                activeProduct?.colorClass || 'from-[#1B365D] to-[#0a1628]'
              } text-white flex items-center justify-center shadow-sm flex-shrink-0`}
            >
              <DynamicIcon name={activeProduct?.iconName} className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold uppercase tracking-tight text-slate-900 truncate">
                {activeProduct?.title || 'CliniCare OS'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {activeProduct?.description}
              </p>
            </div>
          </div>

          <div className="relative w-full sm:w-64 flex-shrink-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filtrar itens..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
            />
          </div>
        </div>

        {/* Grid de Cards (4 colunas no desktop, igual ao RARUS OS) */}
        {filteredItems.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-xl p-12 text-center text-sm text-slate-500">
            Nenhuma funcionalidade encontrada para &quot;{searchTerm}&quot;.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {filteredItems.map((item) => {
              const isFav = fav.ehFuncionalidade(activeProduct.id, item.id);
              return (
                <div
                  key={item.id}
                  className="group relative h-full flex flex-col justify-between p-4 rounded-xl border border-slate-200/80 bg-white hover:border-[#1B365D]/50 hover:shadow-md transition-all duration-200 hover:-translate-y-0.5"
                >
                  {/* Top Icon & Actions */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div
                        className={`w-10 h-10 rounded-xl bg-gradient-to-br ${
                          item.colorClass || 'from-[#1B365D] to-slate-800'
                        } text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform duration-200`}
                      >
                        <DynamicIcon name={item.iconName} className="w-4 h-4" />
                      </div>

                      <span className="flex items-center gap-1 relative z-10">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            fav.alternarFuncionalidade(activeProduct.id, item.id);
                          }}
                          title={isFav ? 'Remover dos favoritos' : 'Favoritar funcionalidade'}
                          className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-[#C5A059] transition-colors"
                        >
                          <Star className={`w-4 h-4 ${isFav ? 'fill-[#C5A059] text-[#C5A059]' : ''}`} />
                        </button>
                        <span className="w-6 h-6 rounded-full bg-slate-100 group-hover:bg-[#1B365D] group-hover:text-white text-slate-500 flex items-center justify-center transition-colors">
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </span>
                    </div>

                    {/* Título & Descrição */}
                    <div>
                      <h4 className="font-bold text-sm text-slate-900 group-hover:text-[#1B365D] transition-colors line-clamp-1">
                        <Link to={item.href} className="after:absolute after:inset-0 focus:outline-none">
                          {item.label}
                        </Link>
                      </h4>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  </div>

                  {/* Bottom Action Hint */}
                  <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between text-[11px] font-medium">
                    <span className="text-[#1B365D] font-semibold flex items-center gap-1 group-hover:underline">
                      Abrir funcionalidade
                      <ChevronRight className="w-3 h-3" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </PageContainer>
  );
}
