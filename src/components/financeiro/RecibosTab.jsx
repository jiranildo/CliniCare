import React, { useState } from 'react';
import { Ban, FileDown, Printer } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Busca, Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { FormularioModal } from '@/components/common/FormularioModal';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { semAcento } from '@/lib/busca-global';
import { hojeISO, paraData } from '@/lib/datas';
import { documentoValido, formatarDocumento } from '@/lib/modulos/empresas';
import { moeda } from '@/lib/modulos/financas';
import { imprimirRecibo } from '@/lib/modulos/imprimir-financeiro';
import { arquivoReceitaSaude, OCUPACOES, ocupacaoDe } from '@/lib/modulos/recibos';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';

const dia = (v) => paraData(v).toLocaleDateString('pt-BR');
const MOTIVO = [{ nome: 'motivo', rotulo: 'Motivo do cancelamento', tipo: 'texto-longo', linhas: 3, obrigatorio: true }];

function ReceitaSaude({ recibos, aoFechar, atualizar }) {
  const { data: profissionais, isLoading } = useQuery({ queryKey: ['profissionais-equipe'], queryFn: () => base44.acessos.listarProfissionais() });
  const { linhas: [clinica], carregando } = useLista('Clinica', 'nome');
  if (isLoading || carregando) return null;
  // Autônomo: o documento da empresa é o CPF de quem atende.
  const cpfDaEmpresa = documentoValido(clinica?.documento, 'PF') ? formatarDocumento(clinica.documento) : '';
  const comRecibo = (profissionais || []).filter((p) => recibos.some((r) => r.profissional_id === p.id));
  // Com mais de um, a pessoa escolhe: ocupação ou CPF de outro profissional iria errado para a Receita.
  const unico = comRecibo.length === 1 ? comRecibo[0] : null;
  const campos = [
    { nome: 'profissional', rotulo: 'Profissional', opcoes: comRecibo.map((p) => ({ valor: p.id, rotulo: p.full_name })), obrigatorio: true },
    { nome: 'cpf', rotulo: 'CPF do profissional', obrigatorio: true, dica: 'O mesmo usado no Carnê-Leão. Não fica guardado aqui.' },
    { nome: 'ocupacao', rotulo: 'Ocupação no Carnê-Leão', opcoes: Object.entries(OCUPACOES).map(([valor, nome]) => ({ valor, rotulo: `${valor} - ${nome}` })), obrigatorio: true },
    { nome: 'registro', rotulo: 'Registro no conselho', dica: 'Só se houver mais de um registro ativo.' },
    { nome: 'ano', rotulo: 'Ano dos pagamentos', tipo: 'numero', passo: 1, minimo: 2025, maximo: Number(hojeISO().slice(0, 4)), obrigatorio: true },
    { nome: 'repetir', rotulo: 'Incluir recibos que já saíram em outro arquivo', tipo: 'sim-nao', padrao: false, dica: 'Só se o arquivo anterior se perdeu e não foi importado.' },
  ];
  const gerar = async (d) => {
    if (!documentoValido(d.cpf, 'PF')) throw new Error('Confira o CPF do profissional.');
    const lote = arquivoReceitaSaude({
      ...d, recibos: recibos.filter((r) => !r.cancelado_em && (d.repetir || !r.receita_saude_em) && r.profissional_id === d.profissional && r.data_pagamento.startsWith(String(d.ano))),
    });
    if (!lote.dentro.length) {
      throw new Error(lote.fora.length ? `Nenhum recibo pode entrar: ${[...new Set(lote.fora.map((f) => f.motivo))].join('; ')}.` : 'Não há recibo deste profissional e ano que ainda não tenha saído em arquivo.');
    }
    await base44.financeiro.marcarReceitaSaude(lote.dentro.map((r) => r.id));
    const endereco = URL.createObjectURL(new Blob([lote.texto], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: endereco, download: `receita-saude-${d.ano}-${hojeISO()}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(endereco), 10000);
    await atualizar();
    toast({ title: `${lote.dentro.length} recibo(s) no arquivo`, description: lote.fora.length ? `${lote.fora.length} ficaram de fora: ${[...new Set(lote.fora.map((f) => `nº ${f.recibo.numero}, ${f.motivo}`))].slice(0, 5).join('; ')}.` : undefined });
  };
  return (
    <FormularioModal titulo="Arquivo para o Receita Saúde" textoSalvar="Gerar arquivo" campos={campos} aoSalvar={gerar} aoFechar={aoFechar}
      registro={{ cpf: unico ? cpfDaEmpresa : '', ano: hojeISO().slice(0, 4), profissional: unico?.id, ocupacao: ocupacaoDe(unico?.especialidade) }}>
      <div className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 space-y-1">
        <p>Para quem atende como pessoa física. Clínica que recebe pelo CNPJ não usa este arquivo.</p>
        <p>No e-CAC, abra o Carnê-Leão do profissional, entre em Escrituração, Importar Escrituração, e escolha o arquivo. Use Analisar Arquivo antes de importar.</p>
        <p>Só entram recibos com CPF de quem pagou e do paciente. Não lance de novo os que o profissional já emitiu no aplicativo da Receita.</p>
      </div>
    </FormularioModal>
  );
}

export default function RecibosTab() {
  const gerencia = usePode()('financeiro.manage');
  const { linhas, carregando, erro } = useLista('Recibo', '-numero');
  const { atualizar } = useGravar('Recibo');
  const [busca, setBusca] = useState('');
  const [cancelando, setCancelando] = useState(null);
  const [gerando, setGerando] = useState(false);
  const q = semAcento(busca).trim();
  const vistos = linhas.filter((r) => !q || semAcento(`${r.numero} ${r.paciente_nome} ${r.pagador_nome}`).includes(q));
  const cancelar = async ({ motivo }) => {
    await base44.financeiro.cancelarRecibo(cancelando.id, motivo);
    await atualizar();
  };
  return (
    <Painel titulo={`Recibos (${linhas.length})`} acoes={gerencia && <Button size="sm" variant="outline" onClick={() => setGerando(true)}><FileDown /> Arquivo para o Receita Saúde</Button>}>
      <div className="p-4 flex"><Busca rotulo="Buscar por número, paciente ou quem pagou" valor={busca} mudar={setBusca} /></div>
      <Tabela carregando={carregando} linhas={vistos} vazio={erro ? 'Não foi possível carregar os recibos.' : 'Nenhum recibo. Emita pela aba Pagamentos, no botão Recibo de um pagamento recebido.'}
        colunas={[
          { titulo: 'Nº', valor: (r) => <span className="font-semibold text-slate-800">{r.numero}</span> },
          { titulo: 'Paciente', valor: (r) => r.paciente_nome },
          { titulo: 'Quem pagou', valor: (r) => <>{r.pagador_nome}{!r.pagador_documento && <span className="block text-xs text-amber-700">Sem CPF</span>}</> },
          { titulo: 'Pago em', valor: (r) => dia(r.data_pagamento) },
          { titulo: 'Situação', valor: (r) => (r.cancelado_em ? <span title={r.cancelado_motivo}><Etiqueta cor="vermelho">Cancelado</Etiqueta></span>
            : r.receita_saude_em ? <Etiqueta cor="azul">No arquivo da Receita</Etiqueta> : <Etiqueta cor="verde">Emitido</Etiqueta>) },
          { titulo: 'Valor', valor: (r) => moeda(r.valor), direita: true },
        ]}
        acoes={(r) => (
          <>
            <Button size="sm" variant="outline" onClick={() => imprimirRecibo(r)}><Printer /> Imprimir</Button>
            {gerencia && !r.cancelado_em && <Button size="sm" variant="ghost" onClick={() => setCancelando(r)}><Ban /> Cancelar</Button>}
          </>
        )} />
      {cancelando && (
        <FormularioModal titulo={`Cancelar o recibo nº ${cancelando.numero}`} textoSalvar="Cancelar recibo" campos={MOTIVO} aoSalvar={cancelar} aoFechar={() => setCancelando(null)}>
          <p className="text-sm text-slate-600">O recibo continua guardado, marcado como cancelado. O número não é usado de novo.</p>
          {cancelando.receita_saude_em && <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Este recibo saiu no arquivo do Receita Saúde. Se foi importado, cancele também lá: o prazo é de 10 dias.</p>}
        </FormularioModal>
      )}
      {gerando && <ReceitaSaude recibos={linhas} atualizar={atualizar} aoFechar={() => setGerando(false)} />}
    </Painel>
  );
}
