import { useState, useCallback, useEffect } from 'react';
import { useAuth } from '@/lib/AuthContext';

const getStorageKey = (userId) => `clinicare_favoritos_${userId || 'anon'}`;

const readFavs = (key) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { produtos: [], funcionalidades: [] };
    const parsed = JSON.parse(raw);
    return {
      produtos: Array.isArray(parsed.produtos) ? parsed.produtos : [],
      funcionalidades: Array.isArray(parsed.funcionalidades) ? parsed.funcionalidades : [],
    };
  } catch {
    return { produtos: [], funcionalidades: [] };
  }
};

/**
 * Favoritos de produtos e funcionalidades persistidos localmente por usuário.
 */
export function useFavoritos() {
  const { user } = useAuth();
  const key = getStorageKey(user?.id);
  const [favs, setFavs] = useState(() => readFavs(key));

  useEffect(() => {
    setFavs(readFavs(key));
  }, [key]);

  const persist = useCallback(
    (next) => {
      setFavs(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Ignora erro de quota
      }
    },
    [key]
  );

  const alternarProduto = useCallback(
    (produtoId) => {
      const exists = favs.produtos.includes(produtoId);
      const produtos = exists
        ? favs.produtos.filter((id) => id !== produtoId)
        : [...favs.produtos, produtoId];
      persist({ ...favs, produtos });
    },
    [favs, persist]
  );

  const alternarFuncionalidade = useCallback(
    (produtoId, itemId) => {
      const chave = `${produtoId}:${itemId}`;
      const exists = favs.funcionalidades.includes(chave);
      const funcionalidades = exists
        ? favs.funcionalidades.filter((id) => id !== chave)
        : [...favs.funcionalidades, chave];
      persist({ ...favs, funcionalidades });
    },
    [favs, persist]
  );

  return {
    produtos: favs.produtos,
    funcionalidades: favs.funcionalidades,
    ehProduto: (id) => favs.produtos.includes(id),
    ehFuncionalidade: (pid, iid) => favs.funcionalidades.includes(`${pid}:${iid}`),
    alternarProduto,
    alternarFuncionalidade,
  };
}
