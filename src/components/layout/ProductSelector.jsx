import React, { useState, useRef, useEffect } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, Home, Search, Star } from 'lucide-react';
import {
  DEFAULT_PRODUCT_ID,
  getProductById,
  resolveProductByPath,
} from '@/lib/navigation-catalog';
import { useAccessibleProducts } from '@/lib/use-accessible-products';
import { useFavoritos } from '@/lib/use-favoritos';
import { DynamicIcon } from './DynamicIcon';

/**
 * Botão "Início" + Seletor "PRODUTO" exatamente no modelo e espaçamento do RARUS OS.
 */
export function ProductSelector() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();

  const productFromPath = resolveProductByPath(pathname);
  const currentProductId =
    productFromPath?.id || searchParams.get('product') || DEFAULT_PRODUCT_ID;
  const accessibleProducts = useAccessibleProducts();
  const activeProduct =
    productFromPath ||
    accessibleProducts.find((p) => p.id === currentProductId) ||
    accessibleProducts[0] ||
    getProductById(DEFAULT_PRODUCT_ID);

  const [isOpen, setIsOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const dropdownRef = useRef(null);
  const fav = useFavoritos();

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleSelectProduct = (productId) => {
    setIsOpen(false);
    setFilterQuery('');
    navigate(`/?product=${productId}`);
  };

  const q = filterQuery.trim().toLowerCase();
  const filteredProducts = accessibleProducts.filter((prod) => {
    if (!q) return true;
    return (
      prod.title.toLowerCase().includes(q) ||
      prod.shortTitle.toLowerCase().includes(q) ||
      prod.items.some((i) => i.label.toLowerCase().includes(q))
    );
  });

  const produtosFavoritos = filteredProducts.filter((p) => fav.ehProduto(p.id));
  const outrosProdutos = filteredProducts.filter((p) => !fav.ehProduto(p.id));

  const renderProductRow = (product) => {
    const isSelected = product.id === activeProduct?.id;
    return (
      <div
        key={product.id}
        className={`flex items-center gap-1 rounded-lg my-0.5 transition-colors ${
          isSelected
            ? 'bg-primary-50 border border-primary-100 text-[#1B365D]'
            : 'hover:bg-slate-100 text-slate-800'
        }`}
      >
        <button
          type="button"
          onClick={() => handleSelectProduct(product.id)}
          className="flex-1 min-w-0 flex items-center gap-3 p-2.5 text-left"
        >
          <div
            className={`w-8 h-8 rounded-lg bg-gradient-to-br ${product.colorClass} text-white flex items-center justify-center flex-shrink-0 shadow-xs`}
          >
            <DynamicIcon name={product.iconName} className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-bold text-sm truncate flex items-center gap-1.5">
              {product.shortTitle}
              {isSelected && <Check className="w-3.5 h-3.5 text-[#1B365D] flex-shrink-0" />}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {product.items.length} {product.items.length === 1 ? 'funcionalidade' : 'funcionalidades'}
            </div>
          </div>
        </button>
        <button
          type="button"
          title={fav.ehProduto(product.id) ? 'Remover dos favoritos' : 'Favoritar produto'}
          onClick={() => fav.alternarProduto(product.id)}
          className="p-2 mr-1 rounded-md hover:bg-white/80 text-slate-400 hover:text-[#C5A059]"
        >
          <Star
            className={`w-3.5 h-3.5 ${fav.ehProduto(product.id) ? 'fill-[#C5A059] text-[#C5A059]' : ''}`}
          />
        </button>
      </div>
    );
  };

  return (
    <div className="flex items-center gap-2 min-w-0">
      {/* Botão Início com rótulo (igual ao RARUS OS) */}
      <Link
        to="/"
        title="Ir para o Início"
        className="hidden sm:inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200/80 bg-slate-50/70 hover:bg-slate-100 text-slate-800 text-sm font-semibold transition-colors flex-shrink-0"
      >
        <Home className="w-4 h-4 text-slate-700" />
        <span>Início</span>
      </Link>

      <div className="hidden sm:block h-6 w-px bg-slate-200 mx-0.5 flex-shrink-0" />

      {/* Dropdown PRODUTO (exatamente como no RARUS OS) */}
      <div className="relative min-w-0" ref={dropdownRef}>
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg border text-sm transition-all min-w-0 ${
            isOpen
              ? 'bg-primary-50 border-[#1B365D]/40 text-[#1B365D] ring-2 ring-[#1B365D]/10'
              : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-200 hover:border-[#1B365D]/30'
          }`}
          title="Selecionar Produto / Módulo"
        >
          <div className="w-7 h-7 rounded-md bg-[#1B365D]/10 text-[#1B365D] flex items-center justify-center flex-shrink-0">
            <DynamicIcon name={activeProduct?.iconName} className="w-3.5 h-3.5" />
          </div>
          <div className="flex flex-col text-left leading-tight flex-1 min-w-0">
            <span className="hidden md:block text-[10px] uppercase font-bold tracking-wider text-slate-500">
              Produto
            </span>
            <span className="font-bold truncate max-w-[150px] md:max-w-[240px]">
              {activeProduct?.shortTitle || 'CliniCare OS'}
            </span>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-slate-500 transition-transform duration-200 flex-shrink-0 ml-1 ${
              isOpen ? 'rotate-180 text-[#1B365D]' : ''
            }`}
          />
        </button>

        {isOpen && (
          <div className="absolute left-0 top-full mt-2 w-[min(340px,calc(100vw-1.5rem))] md:w-[480px] bg-white border border-slate-200 rounded-xl shadow-2xl z-50 overflow-hidden">
            <div className="p-3 border-b border-slate-100 bg-slate-50/70">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Pesquisar produto ou funcionalidade..."
                  autoFocus
                  className="w-full pl-9 pr-3 py-1.5 bg-white text-sm rounded-md border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]"
                />
              </div>
            </div>

            <div className="max-h-[460px] overflow-y-auto rolagem-suave p-2">
              {filteredProducts.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  Nenhum produto encontrado para &quot;{filterQuery}&quot;
                </div>
              ) : (
                <>
                  {produtosFavoritos.length > 0 && (
                    <div className="py-1">
                      <p className="px-2.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Favoritos
                      </p>
                      {produtosFavoritos.map(renderProductRow)}
                    </div>
                  )}
                  {outrosProdutos.length > 0 && (
                    <div className="py-1">
                      {produtosFavoritos.length > 0 && (
                        <p className="px-2.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Todos os produtos
                        </p>
                      )}
                      {outrosProdutos.map(renderProductRow)}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="p-2.5 px-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span>{accessibleProducts.length} Produtos Clínicos</span>
              <span className="text-[#1B365D] font-semibold">Clique para abrir na tela inicial</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
