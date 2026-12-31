import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Painel, Tabela } from '@/components/common/Blocos';
import { FormularioModal } from '@/components/common/FormularioModal';
import { useGravar, useLista } from '@/lib/modulos/use-dados';

/** Lista + formulário de um cadastro pequeno. `fixos` são os valores do registro pai. */
export function CadastroSimples({ titulo, singular, entidade, ordem = 'created_at', campos, colunas, fixos, podeEditar, referencias, semEdicao, semExclusao }) {
  const { linhas, carregando } = useLista(entidade, ordem, { filtro: fixos });
  const { salvar, excluir } = useGravar(entidade);
  const [editando, setEditando] = useState(null);
  return (
    <Painel titulo={titulo} acoes={podeEditar && (
      <Button size="sm" onClick={() => setEditando({})}><Plus /> Adicionar</Button>
    )}>
      <Tabela
        colunas={colunas}
        linhas={linhas}
        carregando={carregando}
        aoEditar={podeEditar && !semEdicao ? setEditando : undefined}
        aoExcluir={podeEditar && !semExclusao ? (l) => excluir(l, singular) : undefined}
      />
      {editando && (
        <FormularioModal
          titulo={`${editando.id ? 'Editar' : 'Adicionar'} ${singular}`}
          campos={campos}
          registro={editando}
          referencias={referencias}
          aoSalvar={(dados) => salvar({ ...dados, ...fixos }, editando.id)}
          aoFechar={() => setEditando(null)}
        />
      )}
    </Painel>
  );
}
