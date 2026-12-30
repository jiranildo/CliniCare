import React from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Home } from 'lucide-react';
import { DEFAULT_PRODUCT_ID, getProductById, resolveProductByPath } from '@/lib/navigation-catalog';
import { resolveNavLocation } from '@/lib/navigation-tree';

export function BreadcrumbBar() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  const crumbs = [];

  if (pathname === '/' || pathname === '/Home' || pathname === '/Launchpad') {
    const currentProductId = searchParams.get('product') || DEFAULT_PRODUCT_ID;
    const activeProduct = getProductById(currentProductId);
    crumbs.push({ label: 'Início', href: '/' });
    if (activeProduct) {
      crumbs.push({ label: activeProduct.shortTitle || activeProduct.title });
    }
  } else {
    crumbs.push({ label: 'Início', href: '/' });
    const product = resolveProductByPath(pathname);
    const location = resolveNavLocation(pathname);

    if (product) {
      crumbs.push({
        label: product.shortTitle || product.title,
        href: `/?product=${product.id}`,
      });
    }

    if (location) {
      crumbs.push({
        label: location.itemLabel,
        href: location.extraSegments.length > 0 ? location.itemHref : undefined,
      });
      if (location.extraSegments.length > 0) {
        crumbs.push({ label: location.extraSegments.join(' / ') });
      }
    } else {
      const seg = pathname.replace(/^\/+/, '');
      crumbs.push({ label: seg || 'Página' });
    }
  }

  return (
    <div className="w-full bg-white/60 backdrop-blur-md border-b border-slate-200/70 px-4 md:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-4 text-xs select-none">
      <div className="flex items-center gap-3 min-w-0 flex-1 overflow-x-auto no-scrollbar">
        <button
          onClick={handleBack}
          type="button"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200/80 text-slate-700 hover:text-[#1B365D] border border-slate-200/80 transition-all flex-shrink-0 active:scale-95"
          title="Voltar para a página anterior"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#1B365D]" />
          <span>Voltar</span>
        </button>

        <div className="h-4 w-px bg-slate-200 flex-shrink-0" />

        <nav aria-label="Caminho de navegação" className="flex items-center gap-1.5 min-w-0">
          {crumbs.map((crumb, idx) => {
            const isLast = idx === crumbs.length - 1;
            return (
              <React.Fragment key={`${crumb.label}-${idx}`}>
                {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />}
                {isLast || !crumb.href ? (
                  <span className="font-bold text-[#1B365D] truncate">
                    {idx === 0 && <Home className="w-3.5 h-3.5 inline-block mr-1 text-[#1B365D] -mt-0.5" />}
                    {crumb.label}
                  </span>
                ) : (
                  <Link
                    to={crumb.href}
                    className="font-medium text-slate-500 hover:text-[#1B365D] transition-colors inline-flex items-center truncate"
                  >
                    {idx === 0 && <Home className="w-3.5 h-3.5 inline-block mr-1 -mt-0.5" />}
                    {crumb.label}
                  </Link>
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
