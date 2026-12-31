import { useMemo } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { PRODUCTS_CATALOG } from '@/lib/navigation-catalog';
import { filterAccessibleGroups } from '@/lib/rbac/access-control';

/**
 * Produtos e funcionalidades acessíveis ao usuário autenticado.
 * Usado pelo ProductSelector, Launchpad e CommandPalette.
 */
export function useAccessibleProducts() {
  const { user } = useAuth();

  return useMemo(() => {
    if (!user) return [];
    return filterAccessibleGroups(PRODUCTS_CATALOG, {
      role: user.role,
      permissions: user.permissions,
      empresa: user.empresa,
    });
  }, [user]);
}
