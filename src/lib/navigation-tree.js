import { PRODUCTS_CATALOG } from './navigation-catalog';

/**
 * Resolve o item de menu correspondente a uma URL para o BreadcrumbBar.
 */
export function resolveNavLocation(pathname) {
  if (!pathname || pathname === '/') return null;
  const clean = pathname.split('?')[0];

  let best = null;

  for (const product of PRODUCTS_CATALOG) {
    for (const item of product.items) {
      if (!item.href) continue;
      if (clean === item.href || clean.startsWith(`${item.href}/`)) {
        if (!best || item.href.length > best.itemHref.length) {
          const rest = clean.slice(item.href.length).replace(/^\/+/, '');
          best = {
            productId: product.id,
            productTitle: product.shortTitle || product.title,
            itemId: item.id,
            itemHref: item.href,
            itemLabel: item.label,
            extraSegments: rest ? rest.split('/') : [],
          };
        }
      }
    }
  }

  return best;
}
