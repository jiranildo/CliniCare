import React, { useState } from 'react';
import { Landmark } from 'lucide-react';
import { Abas, Etiqueta, Indicador, Painel, Tabela } from '@/components/common/Blocos';
import { CadastroSimples } from '@/components/common/CadastroSimples';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { useFinancas } from '@/components/financeiro/use-financas';
import { paraData } from '@/lib/datas';
import { CAMPOS } from '@/lib/modulos/campos';
import { centavos, moeda, saldosPorConta } from '@/lib/modulos/financas';
import { usePode } from '@/lib/modulos/use-dados';

const dia = (d) => paraData(d).toLocaleDateString('pt-BR');

export default function Tesouraria() {
  const gerencia = usePode()('financeiro.manage');
  const { titulos, baixas, contas, movimentos, carregando, referencias } = useFinancas();
  const [aba, setAba] = useState('extrato');
  const [conta, setConta] = useState('');
  const saldos = saldosPorConta(contas, titulos, baixas, movimentos);
  const nomes = new Map(contas.map((c) => [c.id, c.nome]));
  const porId = new Map(titulos.map((t) => [t.id, t]));

  const extrato = [
    ...baixas.map((b) => {
      const t = porId.get(b.titulo_id);
      const caixa = Number(b.valor) + Number(b.juros);
      return { id: b.id, data: b.data, conta: b.conta_bancaria_id, descricao: t?.descricao || 'Baixa', valor: t?.lado === 'RECEBER' ? caixa : -caixa };
    }),
    ...movimentos.map((m) => ({ id: m.id, data: m.data, conta: m.conta_bancaria_id, descricao: m.descricao, valor: m.tipo === 'entrada' ? Number(m.valor) : -m.valor })),
    ...movimentos.filter((m) => m.conta_destino_id).map((m) => ({ id: `${m.id}-destino`, data: m.data, conta: m.conta_destino_id, descricao: m.descricao, valor: Number(m.valor) })),
  ].filter((l) => l.valor && (!conta || l.conta === conta)).sort((a, b) => b.data.localeCompare(a.data));

  return (
    <PageContainer>
      <PageHeader icon={Landmark} iconClassName="from-[#1B365D] to-emerald-700" title="Tesouraria" description="Saldos, extratos, movimentos e transferências." />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Indicador rotulo="Saldo total" valor={moeda([...saldos.values()].reduce((s, v) => s + centavos(v), 0) / 100)} />
        {contas.filter((c) => c.ativa).map((c) => <Indicador key={c.id} rotulo={c.nome} valor={moeda(saldos.get(c.id))} cor={saldos.get(c.id) < 0 ? 'text-rose-700' : ''} />)}
      </div>
      <p className="text-xs text-slate-600">
        Pagamentos de pacientes não informam a conta bancária. Para entrarem no saldo, lance o total depositado como uma entrada, sem conta do plano, para não somar duas vezes na DRE.
      </p>
      <Abas abas={{ extrato: 'Extrato', movimentos: 'Movimentos e transferências', contas: 'Contas bancárias' }} ativa={aba} mudar={setAba} />
      {aba === 'extrato' && (
        <Painel titulo="Extrato" acoes={
          <select aria-label="Conta" value={conta} onChange={(e) => setConta(e.target.value)} className={`${CLASSE_CAMPO} w-56`}>
            <option value="">Todas as contas</option>
            {contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>}>
          <Tabela linhas={extrato} carregando={carregando} colunas={[
            { titulo: 'Data', valor: (l) => dia(l.data) }, { titulo: 'Descrição', valor: (l) => l.descricao }, { titulo: 'Conta', valor: (l) => nomes.get(l.conta) || '-' },
            { titulo: 'Valor', direita: true, valor: (l) => <span className={l.valor < 0 ? 'text-rose-700' : 'text-emerald-700'}>{moeda(l.valor)}</span> },
          ]} />
        </Painel>
      )}
      {aba === 'movimentos' && (
        <CadastroSimples titulo="Movimentos e transferências" singular="movimento" entidade="MovimentoBancario" ordem="-data" campos={CAMPOS.movimentos_bancarios} referencias={referencias} podeEditar={gerencia}
          colunas={[
            { titulo: 'Data', valor: (m) => dia(m.data) }, { titulo: 'Descrição', valor: (m) => m.descricao }, { titulo: 'Tipo', valor: (m) => <Etiqueta>{{ entrada: 'Entrada', saida: 'Saída', transferencia: 'Transferência' }[m.tipo]}</Etiqueta> },
            { titulo: 'Conta', valor: (m) => [nomes.get(m.conta_bancaria_id), nomes.get(m.conta_destino_id)].filter(Boolean).join(' → ') }, { titulo: 'Valor', direita: true, valor: (m) => moeda(m.valor) },
          ]} />
      )}
      {aba === 'contas' && (
        <CadastroSimples titulo="Contas bancárias" singular="conta bancária" entidade="ContaBancaria" ordem="nome" campos={CAMPOS.contas_bancarias} podeEditar={gerencia}
          colunas={[
            { titulo: 'Nome', valor: (c) => c.nome }, { titulo: 'Banco', valor: (c) => [c.banco, c.agencia, c.conta].filter(Boolean).join(' · ') || '-' },
            { titulo: 'Situação', valor: (c) => <Etiqueta cor={c.ativa ? 'verde' : 'cinza'}>{c.ativa ? 'Ativa' : 'Inativa'}</Etiqueta> },
            { titulo: 'Saldo inicial', direita: true, valor: (c) => moeda(c.saldo_inicial) }, { titulo: 'Saldo atual', direita: true, valor: (c) => moeda(saldos.get(c.id)) },
          ]} />
      )}
    </PageContainer>
  );
}
