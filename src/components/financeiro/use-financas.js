import { useLista } from '@/lib/modulos/use-dados';

const opcao = (rotulo) => (l) => ({ valor: l.id, rotulo: rotulo(l) });

/** Dados comuns de Contas, Tesouraria e Controladoria, e as opções dos formulários. */
export function useFinancas() {
  const { linhas: titulos, carregando } = useLista('Titulo', 'vencimento');
  const { linhas: baixas, carregando: carregandoBaixas } = useLista('TituloBaixa', '-data');
  const { linhas: contas } = useLista('ContaBancaria', 'nome');
  const { linhas: movimentos } = useLista('MovimentoBancario', '-data');
  const { linhas: plano } = useLista('PlanoConta', 'codigo');
  const { linhas: centros } = useLista('CentroCusto', 'codigo');
  const { linhas: empresas } = useLista('Empresa', 'nome');
  return {
    titulos, baixas, contas, movimentos, plano, centros, empresas, carregando: carregando || carregandoBaixas,
    referencias: {
      contas: contas.filter((c) => c.ativa).map(opcao((c) => c.nome)),
      plano: plano.filter((p) => p.ativo).map(opcao((p) => `${p.codigo} ${p.nome}`)),
      centros: centros.filter((c) => c.ativo).map(opcao((c) => `${c.codigo} ${c.nome}`)),
      empresas: empresas.filter((e) => e.status === 'ativa').map(opcao((e) => e.nome)),
    },
  };
}
