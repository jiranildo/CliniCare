import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { addMonths } from 'date-fns';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Indicador, Painel, Tabela } from '@/components/common/Blocos';
import { FormularioModal } from '@/components/common/FormularioModal';
import { Button } from '@/components/ui/button';
import { diasAte, hojeISO, paraData, paraISO } from '@/lib/datas';
import { CICLOS, MESES_DO_CICLO, situacaoDaAssinatura, situacaoDaCobranca } from '@/lib/modulos/empresas';
import { moeda } from '@/lib/modulos/financas';
import { Eventos } from './Eventos';

const dia = (v) => paraData(v).toLocaleDateString('pt-BR');
const motivo = { nome: 'motivo', rotulo: 'Motivo', tipo: 'texto-longo', obrigatorio: true, dica: 'Fica no histórico interno. A empresa não vê.' };
const FORMAS = ['Pix', 'Boleto', 'Cartão', 'Transferência', 'Dinheiro'].map((f) => ({ valor: f, rotulo: f }));
const RENOVACAO = [
  { nome: 'fim', rotulo: 'Nova validade', tipo: 'data', obrigatorio: true },
  { nome: 'valor', rotulo: 'Valor por cobrança (R$)', tipo: 'numero', minimo: 0, dica: 'Vale para as próximas cobranças.' },
  { ...motivo, rotulo: 'Observação', obrigatorio: false },
];
const PAGAMENTO = [
  { nome: 'pago_em', rotulo: 'Data do pagamento', tipo: 'data', padrao: 'hoje', obrigatorio: true },
  { nome: 'forma', rotulo: 'Forma', opcoes: FORMAS },
];

/** Assinatura de uma empresa: contrato, cobranças e histórico. Só o Super Admin abre. */
export function GestaoAssinatura({ empresa, aoVoltar, aoEditar }) {
  const cliente = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['AssinaturaDetalhe', empresa.id], queryFn: () => base44.plataforma.detalhe(empresa.id) });
  // { titulo, campos, registro, acao, texto }
  const [formulario, setFormulario] = useState(null);
  const temAssinatura = Boolean(empresa.fim);
  const situacao = temAssinatura && situacaoDaAssinatura(diasAte(empresa.fim));
  const suspensa = empresa.status === 'suspensa';
  const arquivada = empresa.status === 'arquivada';

  const gravar = async (dados) => {
    await formulario.acao(dados);
    if (formulario.sai) aoVoltar();
    await Promise.all(['AssinaturaDetalhe', 'EmpresasClientes', 'PainelAssinaturas'].map((k) => cliente.invalidateQueries({ queryKey: [k] })));
  };
  const renovar = () => {
    const base = diasAte(empresa.fim) < 0 ? new Date() : paraData(empresa.fim);
    setFormulario({
      titulo: 'Renovar assinatura', texto: 'Renovar', campos: RENOVACAO, acao: (d) => base44.plataforma.renovar(empresa.id, d),
      registro: { fim: paraISO(addMonths(base, MESES_DO_CICLO[empresa.ciclo] || 1)), valor: empresa.valor },
    });
  };
  const comMotivo = (titulo, texto, acao) => setFormulario({ titulo, texto, campos: [motivo], acao });
  const situacaoPara = (titulo, texto, status) => comMotivo(titulo, texto, (d) => base44.plataforma.mudarSituacao(empresa.id, status, d.motivo));
  const excluir = () => setFormulario({
    titulo: `Excluir ${empresa.nome}`, texto: 'Excluir de vez', sai: true,
    aviso: 'Apaga a empresa, a assinatura e as contas de login dela. Não dá para desfazer. Só funciona para empresa cadastrada por engano ou para teste; se ela já foi usada, prefira Arquivar.',
    campos: [{ nome: 'nome', rotulo: 'Digite o nome da empresa para confirmar', obrigatorio: true, largo: true }, { ...motivo, dica: 'Fica na auditoria da Administradora.' }],
    acao: (d) => base44.plataforma.excluir(empresa.id, d),
  });
  const cobranca = (c, acao, titulo, texto) => comMotivo(titulo, texto, (d) => base44.plataforma.cobranca(c.id, acao, d));

  const colunas = [
    { titulo: 'Vencimento', valor: (c) => dia(c.vencimento) },
    { titulo: 'Valor', valor: (c) => moeda(c.valor), direita: true },
    { titulo: 'Situação', valor: (c) => { const s = situacaoDaCobranca(c, diasAte(c.vencimento)); return <Etiqueta cor={s.cor}>{s.texto}</Etiqueta>; } },
    { titulo: 'Pagamento', valor: (c) => (c.pago_em ? `${dia(c.pago_em)}${c.forma ? ` · ${c.forma}` : ''}` : '-') },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={aoVoltar}><ArrowLeft className="w-4 h-4 mr-1" />Todas as empresas</Button>
        <h2 className="text-lg font-black text-[#1B365D] mr-auto">{empresa.nome}</h2>
        {temAssinatura && !arquivada && <Button onClick={renovar}>Renovar</Button>}
        <Button variant="outline" onClick={aoEditar}>{temAssinatura ? 'Alterar' : 'Cadastrar assinatura'}</Button>
        {temAssinatura && !arquivada && !empresa.cancelada_em && (
          <Button variant="outline" onClick={() => comMotivo('Não renovar', 'Confirmar', (d) => base44.plataforma.cancelarRenovacao(empresa.id, d.motivo))}>Não renovar</Button>
        )}
        {!arquivada && (suspensa
          ? <Button variant="outline" onClick={() => situacaoPara('Reativar empresa', 'Reativar', 'ativa')}>Reativar</Button>
          : <Button variant="outline" onClick={() => situacaoPara('Suspender empresa', 'Suspender', 'suspensa')}>Suspender</Button>)}
        {arquivada
          ? <Button onClick={() => situacaoPara('Restaurar empresa', 'Restaurar', 'ativa')}>Restaurar</Button>
          : <Button variant="outline" onClick={() => situacaoPara('Arquivar empresa', 'Arquivar', 'arquivada')}>Arquivar</Button>}
        <Button variant="destructive" onClick={excluir}>Excluir</Button>
      </div>
      {arquivada && <p className="text-sm text-slate-700 bg-slate-100 border border-slate-200 rounded-lg px-3 py-2">Empresa arquivada: ninguém dela acessa o sistema e os dados continuam guardados.</p>}
      {error && <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error.message}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Indicador rotulo={temAssinatura ? `Plano · ${CICLOS[empresa.ciclo]}` : 'Plano'} valor={empresa.plano || 'Sem assinatura'} />
        <Indicador rotulo={situacao ? `Validade · ${situacao.texto}${empresa.cancelada_em ? ' · não renova' : ''}` : 'Validade'} valor={temAssinatura ? dia(empresa.fim) : '-'} />
        <Indicador rotulo="Em atraso" valor={moeda(empresa.em_atraso)} cor={Number(empresa.em_atraso) > 0 ? 'text-rose-700' : undefined} />
        <Indicador rotulo="Usuários ativos" valor={`${empresa.usuarios}${empresa.limite_usuarios ? ` de ${empresa.limite_usuarios}` : ''}`} />
      </div>
      <Painel titulo="Cobranças">
        <Tabela colunas={colunas} linhas={data?.cobrancas || []} carregando={isLoading} vazio="Nenhuma cobrança. Elas nascem do valor e da validade da assinatura."
          acoes={(c) => (c.pago_em || c.isenta
            ? <Button size="sm" variant="outline" onClick={() => cobranca(c, 'reabrir', 'Reabrir cobrança', 'Reabrir')}>Reabrir</Button>
            : (
              <>
                <Button size="sm" onClick={() => setFormulario({ titulo: `Registrar pagamento de ${moeda(c.valor)}`, texto: 'Registrar', campos: PAGAMENTO, acao: (d) => base44.plataforma.cobranca(c.id, 'pagar', d) })}>Registrar pagamento</Button>
                <Button size="sm" variant="outline" onClick={() => cobranca(c, 'isentar', 'Isentar cobrança', 'Isentar')}>Isentar</Button>
              </>
            ))} />
      </Painel>
      <Painel titulo="Histórico"><Eventos eventos={data?.eventos || []} /></Painel>
      {formulario && <FormularioModal titulo={formulario.titulo} campos={formulario.campos} registro={formulario.registro} aoSalvar={gravar} aoFechar={() => setFormulario(null)} textoSalvar={formulario.texto}>
        {formulario.aviso && <p className="text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{formulario.aviso}</p>}
      </FormularioModal>}
    </>
  );
}
