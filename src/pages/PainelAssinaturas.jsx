import React from 'react';
import { BarChart3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Indicador, Painel, Tabela } from '@/components/common/Blocos';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { Eventos } from '@/components/plataforma/Eventos';
import { diasAte, paraData, vencida } from '@/lib/datas';
import { receitaMensal, situacaoDaAssinatura } from '@/lib/modulos/empresas';
import { moeda } from '@/lib/modulos/financas';

const dia = (v) => paraData(v).toLocaleDateString('pt-BR');
const mes = (v) => paraData(v).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('. de ', '/');
const resumida = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
// Par conferido para daltonismo; os valores também estão em "Ver em tabela".
const SERIES = { previsto: ['Previsto (pelo vencimento)', '#2a78d6'], recebido: ['Recebido (pela data do pagamento)', '#1baf7a'] };
const FAIXAS = [['Vencidas', (d) => d < 0], ['Até 30 dias', (d) => d >= 0 && d <= 30], ['31 a 60 dias', (d) => d > 30 && d <= 60], ['61 a 90 dias', (d) => d > 60 && d <= 90]];

const Empresa = ({ id, nome }) => <Link to={`/EmpresasClientes?empresa=${id}`} className="font-semibold text-[#1B365D] hover:underline">{nome}</Link>;

/** Visão geral das assinaturas de todas as empresas. Só o Super Admin abre; o banco confere. */
export default function PainelAssinaturas() {
  const lista = useQuery({ queryKey: ['EmpresasClientes'], queryFn: base44.plataforma.listar });
  const painel = useQuery({ queryKey: ['PainelAssinaturas'], queryFn: base44.plataforma.painel });
  const todas = (lista.data || []).filter((e) => !e.administradora);
  // Arquivada só conta no que já foi recebido.
  const empresas = todas.filter((e) => e.status !== 'arquivada');
  const { meses = [], atrasadas = [], eventos = [] } = painel.data || {};
  const erro = lista.error || painel.error;

  const comAcesso = empresas.filter((e) => e.status === 'ativa' && !vencida(e.fim));
  const soma = (linhas, valor) => linhas.reduce((t, e) => t + Number(valor(e) || 0), 0);
  const semAssinatura = empresas.filter((e) => !e.fim);
  const aVencer = empresas.filter((e) => e.fim && diasAte(e.fim) <= 90).sort((a, b) => a.fim.localeCompare(b.fim));

  return (
    <PageContainer>
      <PageHeader icon={BarChart3} iconClassName="from-amber-600 to-[#1B365D]" title="Painel de Assinaturas"
        description="Receita, atrasos, vencimentos e renovações de todas as empresas clientes." />
      {erro && <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{erro.message}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Indicador rotulo="Empresas com acesso" valor={`${comAcesso.length} de ${empresas.length}`} />
        <Indicador rotulo="Receita mensal contratada" valor={moeda(soma(comAcesso, receitaMensal))} />
        <Indicador rotulo="Recebido neste mês" valor={moeda(soma(todas, (e) => e.recebido_no_mes))} />
        <Indicador rotulo="Em atraso" valor={moeda(soma(atrasadas, (c) => c.valor))} cor={atrasadas.length ? 'text-rose-700' : undefined} />
        <Indicador rotulo="Não vão renovar" valor={empresas.filter((e) => e.cancelada_em).length} />
      </div>
      {semAssinatura.length > 0 && (
        <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Sem assinatura cadastrada, fora dos valores e vencimentos: {semAssinatura.map((e, i) => <React.Fragment key={e.id}>{i > 0 && ', '}<Empresa id={e.id} nome={e.nome} /></React.Fragment>)}
        </p>
      )}

      <Painel titulo="Previsto e recebido por mês">
        <div className="p-5 h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={meses.map((m) => ({ ...m, mes: mes(m.mes) }))} barGap={2} barCategoryGap="25%" accessibilityLayer>
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="mes" tickLine={false} axisLine={{ stroke: '#cbd5e1' }} tick={{ fontSize: 12, fill: '#64748b' }} />
              <YAxis width={52} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#64748b' }} tickFormatter={(v) => resumida.format(v)} />
              <Tooltip cursor={{ fill: '#f1f5f9' }} formatter={(v) => moeda(v)} itemStyle={{ color: '#334155' }} />
              <Legend iconType="circle" formatter={(t) => <span className="text-sm text-slate-600">{t}</span>} />
              {Object.entries(SERIES).map(([campo, [nome, cor]]) => <Bar key={campo} dataKey={campo} name={nome} fill={cor} radius={[4, 4, 0, 0]} maxBarSize={24} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <details className="px-5 pb-4 text-sm">
          <summary className="cursor-pointer font-semibold text-[#1B365D]">Ver em tabela</summary>
          <Tabela linhas={meses.map((m) => ({ ...m, id: m.mes }))} colunas={[
            { titulo: 'Mês', valor: (m) => mes(m.mes) },
            { titulo: 'Previsto', valor: (m) => moeda(m.previsto), direita: true },
            { titulo: 'Recebido', valor: (m) => moeda(m.recebido), direita: true },
          ]} />
        </details>
      </Painel>

      <Painel titulo="Vencimentos e renovações (próximos 90 dias)">
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4 p-5 border-b border-slate-100">
          {FAIXAS.map(([rotulo, cabe]) => {
            const faixa = aVencer.filter((e) => cabe(diasAte(e.fim)));
            return (
              <div key={rotulo}>
                <dt className="text-xs font-semibold text-slate-500">{rotulo}</dt>
                <dd className="text-lg font-extrabold text-slate-900">{faixa.length} <span className="text-xs font-medium text-slate-500">{moeda(soma(faixa, receitaMensal))} por mês</span></dd>
              </div>
            );
          })}
        </dl>
        <Tabela carregando={lista.isLoading} linhas={aVencer} vazio="Nenhuma assinatura vence nos próximos 90 dias." colunas={[
          { titulo: 'Empresa', valor: (e) => <Empresa id={e.id} nome={e.nome} /> },
          { titulo: 'Plano', valor: (e) => e.plano },
          { titulo: 'Validade', valor: (e) => dia(e.fim) },
          { titulo: 'Situação', valor: (e) => { const s = situacaoDaAssinatura(diasAte(e.fim)); return <span className="flex flex-wrap gap-1"><Etiqueta cor={s.cor}>{s.texto}</Etiqueta>{e.cancelada_em && <Etiqueta>Não renova</Etiqueta>}</span>; } },
          { titulo: 'Receita mensal', valor: (e) => moeda(receitaMensal(e)), direita: true },
        ]} />
      </Painel>

      <Painel titulo="Cobranças em atraso">
        <Tabela carregando={painel.isLoading} linhas={atrasadas} vazio="Nenhuma cobrança em atraso." colunas={[
          { titulo: 'Empresa', valor: (c) => <Empresa id={c.clinica_id} nome={c.empresa} /> },
          { titulo: 'Vencimento', valor: (c) => dia(c.vencimento) },
          { titulo: 'Dias de atraso', valor: (c) => -diasAte(c.vencimento), direita: true },
          { titulo: 'Valor', valor: (c) => moeda(c.valor), direita: true },
        ]} />
      </Painel>
      <Painel titulo="Últimas movimentações"><Eventos eventos={eventos} comEmpresa /></Painel>
    </PageContainer>
  );
}
