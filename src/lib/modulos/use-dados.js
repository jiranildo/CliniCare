import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { hasAnyPermission } from '@/lib/rbac/access-control';

export const usePode = () => {
  const { user } = useAuth();
  return (...codigos) => hasAnyPermission(codigos, user || {});
};

/** Lista de uma entidade. Com `filtro`, só busca quando os valores existem. */
export function useLista(entidade, ordem, { filtro, ativo = true } = {}) {
  const { data = [], isLoading, isError } = useQuery({
    queryKey: [entidade, ordem, filtro],
    queryFn: () => (filtro ? base44.entities[entidade].filter(filtro, ordem) : base44.entities[entidade].list(ordem)),
    enabled: ativo && (!filtro || Object.values(filtro).every(Boolean)),
  });
  return { linhas: data, carregando: isLoading, erro: isError };
}

/** Salvar e excluir com atualização das telas. `tambem` = outras entidades que mudam junto. */
export function useGravar(entidade, tambem = []) {
  const cliente = useQueryClient();
  const atualizar = () => Promise.all([entidade, ...tambem].map((e) => cliente.invalidateQueries({ queryKey: [e] })));
  const api = base44.entities[entidade];
  const excluir = useMutation({ mutationFn: (id) => api.delete(id), onSuccess: atualizar });
  return {
    salvar: async (dados, id) => {
      const salvo = id ? await api.update(id, dados) : await api.create(dados);
      await atualizar();
      return salvo;
    },
    excluir: (linha, nome) => {
      if (window.confirm(`Excluir ${nome}? Não é possível desfazer.`)) excluir.mutate(linha.id);
    },
    atualizar,
  };
}
