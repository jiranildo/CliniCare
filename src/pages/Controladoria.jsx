import React, { useState } from 'react';
import { ChartPie } from 'lucide-react';
import { Abas, Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { CadastroSimples } from '@/components/common/CadastroSimples';
import { CLASSE_CAMPO, FormularioModal } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { useFinancas } from '@/components/financeiro/use-financas';
import { Button } from '@/components/ui/button';
import { hojeISO } from '@/lib/datas';
import { CAMPOS } from '@/lib/modulos/campos';
import { CLASSES, moeda, montarDre, projetarCaixa, realizadoPorConta, saldosPorConta, total } from '@/lib/modulos/financas';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';
import { cn } from '@/lib/utils';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const curto = (v) => (v ? Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-');
const Regime = ({ regime, mudar }) => (
  <select aria-label="Regime" value={regime} onChange={(e) => mudar(e.target.value)} className={`${CLASSE_CAMPO} w-44`}>
    <option value="competencia">Competência</option>
    <option value="caixa">Caixa</option>
  </select>
);

function Dre({ linhas, seletor }) {
  const Celulas = ({ meses }) => [...meses, total(meses)].map((v, i) => (
    <td key={i} className={cn('px-2 py-2 text-right tabular-nums whitespace-nowrap', v < 0 && 'text-rose-700', i === 12 && 'font-bold')}>{curto(v)}</td>
  ));
  return (
    <Painel titulo="Demonstração do resultado" acoes={seletor}>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-500"><tr>
            <th className="px-4 py-2 text-left">Linha</th>
            {[...MESES, 'Ano'].map((m) => <th key={m} className="px-2 py-2 text-right">{m}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {linhas.map((l) => (
              <React.Fragment key={l.rotulo}>
                <tr className={l.subtotal ? 'bg-slate-100 font-bold' : 'font-semibold'}>
                  <th scope="row" className="px-4 py-2 text-left whitespace-nowrap">{l.rotulo}</th><Celulas meses={l.meses} />
                </tr>
                {l.contas?.map((c) => (
                  <tr key={c.id} className="text-slate-600"><th scope="row" className="pl-8 pr-4 py-2 text-left font-normal whitespace-nowrap">{c.rotulo}</th><Celulas meses={c.meses} /></tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </Painel>
  );
}

function Orcamento({ ano, plano, realizado, gerencia, seletor }) {
  const { linhas, carregando } = useLista('Orcamento', 'created_at', { filtro: { ano } });
  const { salvar } = useGravar('Orcamento');
  const [editando, setEditando] = useState(null);
  // Orçamento é digitado positivo; na comparação, gasto entra negativo como na DRE.
  const sinal = (conta) => (['RECEITA', 'FINANCEIRO'].includes(conta.classe) ? 1 : -1);
  const dados = plano.filter((c) => c.classe !== 'FORA').map((c) => {
    const orcamento = linhas.find((o) => o.plano_conta_id === c.id);
    const previsto = orcamento ? sinal(c) * total(orcamento.valores) : 0;
    const feito = realizado.has(c.id) ? total(realizado.get(c.id)) : 0;
    return { id: c.id, conta: c, orcamento, previsto, feito, desvio: feito - previsto };
  }).filter((l) => l.conta.ativo || l.orcamento || l.feito);
  return (
    <Painel titulo={`Orçado e realizado em ${ano}`} acoes={seletor}>
      <p className="px-5 py-2 text-xs text-slate-600 border-b border-slate-100">Desvio positivo melhora o resultado; negativo piora. Pagamentos de pacientes não têm conta do plano e aparecem só na DRE.</p>
      <Tabela linhas={dados} carregando={carregando} aoEditar={gerencia ? setEditando : undefined} colunas={[
        { titulo: 'Conta', valor: (l) => `${l.conta.codigo} ${l.conta.nome}` }, { titulo: 'Orçado', direita: true, valor: (l) => moeda(l.previsto) },
        { titulo: 'Realizado', direita: true, valor: (l) => moeda(l.feito) },
        { titulo: 'Desvio', direita: true, valor: (l) => <span className={l.desvio < 0 ? 'text-rose-700' : 'text-emerald-700'}>{moeda(l.desvio)}</span> },
      ]} />
      {editando && (
        <FormularioModal titulo={`Orçamento ${ano}: ${editando.conta.nome}`}
          campos={MESES.map((m, i) => ({ nome: `m${i}`, rotulo: m, tipo: 'numero', padrao: 0, obrigatorio: true, minimo: editando.conta.classe === 'FINANCEIRO' ? undefined : 0 }))}
          registro={Object.fromEntries((editando.orcamento?.valores || []).map((v, i) => [`m${i}`, v]))}
          aoSalvar={(d) => salvar({ ano, plano_conta_id: editando.id, valores: MESES.map((_, i) => d[`m${i}`]) }, editando.orcamento?.id)} aoFechar={() => setEditando(null)}>
          <p className="text-xs text-slate-600">{editando.conta.classe === 'FINANCEIRO' ? 'Use valor negativo para despesa financeira.' : 'Informe valores positivos, inclusive para gastos.'}</p>
        </FormularioModal>
      )}
    </Painel>
  );
}

export default function Controladoria() {
  const gerencia = usePode()('controladoria.manage');
  const f = useFinancas();
  const { linhas: pagamentos } = useLista('Pagamento', 'created_at');
  const [aba, setAba] = useState('dre');
  const [ano, setAno] = useState(Number(hojeISO().slice(0, 4)));
  const [regime, setRegime] = useState('competencia');
  const realizado = realizadoPorConta({ ...f, pagamentos, ano, regime });
  const saldoInicial = [...saldosPorConta(f.contas, f.titulos, f.baixas, f.movimentos).values()].reduce((s, v) => s + v, 0);
  const atual = Number(hojeISO().slice(0, 4));
  const seletor = <Regime regime={regime} mudar={setRegime} />;

  return (
    <PageContainer>
      <PageHeader icon={ChartPie} iconClassName="from-[#C5A059] to-[#8a6d33]" title="Controladoria" description="Resultado, orçamento, fluxo de caixa e cadastros contábeis."
        actions={['dre', 'orcamento'].includes(aba) && (
          <select aria-label="Ano" value={ano} onChange={(e) => setAno(Number(e.target.value))} className={`${CLASSE_CAMPO} w-28`}>
            {[1, 0, -1, -2, -3, -4].map((d) => <option key={d}>{atual + d}</option>)}
          </select>)} />
      <Abas abas={{ dre: 'DRE', orcamento: 'Orçamento', fluxo: 'Fluxo de caixa', plano: 'Plano de contas', centros: 'Centros de custo' }} ativa={aba} mudar={setAba} />
      {aba === 'dre' && <Dre linhas={montarDre(f.plano, realizado)} seletor={seletor} />}
      {aba === 'orcamento' && <Orcamento ano={ano} plano={f.plano} realizado={realizado} gerencia={gerencia} seletor={seletor} />}
      {aba === 'fluxo' && (
        <Painel titulo="Projeção dos próximos 6 meses">
          <p className="px-5 py-2 text-xs text-slate-600 border-b border-slate-100">Parte do saldo da Tesouraria e soma títulos e pagamentos de pacientes em aberto. O que já venceu entra no mês atual.</p>
          <Tabela linhas={projetarCaixa({ ...f, pagamentos, saldoInicial }).map((l) => ({ ...l, id: l.mes }))} carregando={f.carregando} colunas={[
            { titulo: 'Mês', valor: (l) => `${MESES[Number(l.mes.slice(5)) - 1]}/${l.mes.slice(0, 4)}` }, { titulo: 'Saldo inicial', direita: true, valor: (l) => moeda(l.inicial) },
            { titulo: 'Entradas', direita: true, valor: (l) => moeda(l.entradas) }, { titulo: 'Saídas', direita: true, valor: (l) => moeda(l.saidas) },
            { titulo: 'Saldo final', direita: true, valor: (l) => <b className={l.final < 0 ? 'text-rose-700' : ''}>{moeda(l.final)}</b> },
          ]} />
        </Painel>
      )}
      {aba === 'plano' && <CadastroSimples titulo="Plano de contas" singular="conta" entidade="PlanoConta" ordem="codigo" campos={CAMPOS.plano_contas} podeEditar={gerencia} colunas={[
        { titulo: 'Código', valor: (c) => c.codigo }, { titulo: 'Nome', valor: (c) => c.nome }, { titulo: 'Linha da DRE', valor: (c) => CLASSES[c.classe] },
        { titulo: 'Situação', valor: (c) => <Etiqueta cor={c.ativo ? 'verde' : 'cinza'}>{c.ativo ? 'Ativa' : 'Inativa'}</Etiqueta> },
      ]} />}
      {aba === 'centros' && <CadastroSimples titulo="Centros de custo" singular="centro de custo" entidade="CentroCusto" ordem="codigo" campos={CAMPOS.centros_custo} podeEditar={gerencia} colunas={[
        { titulo: 'Código', valor: (c) => c.codigo }, { titulo: 'Nome', valor: (c) => c.nome },
        { titulo: 'Situação', valor: (c) => <Etiqueta cor={c.ativo ? 'verde' : 'cinza'}>{c.ativo ? 'Ativo' : 'Inativo'}</Etiqueta> },
      ]} />}
    </PageContainer>
  );
}
