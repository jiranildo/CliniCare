import React from 'react';
import { base44 } from '@/api/base44Client';
import { FormularioModal } from '@/components/common/FormularioModal';
import { toast } from '@/components/ui/use-toast';
import { paraData } from '@/lib/datas';
import { conferirDocumento, formatarDocumento } from '@/lib/modulos/empresas';
import { moeda } from '@/lib/modulos/financas';
import { imprimirRecibo } from '@/lib/modulos/imprimir-financeiro';
import { pagadorDe, semRecibo } from '@/lib/modulos/recibos';
import { useGravar } from '@/lib/modulos/use-dados';

const CAMPOS = [
  { nome: 'pagador_nome', rotulo: 'Quem pagou', obrigatorio: true },
  { nome: 'pagador_documento', rotulo: 'CPF ou CNPJ de quem pagou', dica: 'Sem ele, o recibo não serve para o Imposto de Renda.' },
  { nome: 'descricao', rotulo: 'Referente a', obrigatorio: true, largo: true, dica: 'Não escreva diagnóstico.' },
];
const TIPOS = { consulta: 'Consulta', procedimento: 'Procedimento', exame: 'Exame', retorno: 'Retorno', mensalidade: 'Mensalidade' };

/** Emite o recibo da parte paga que ainda não tem um. */
export function ReciboModal({ pagamento, paciente, recibos, aoFechar }) {
  const { atualizar } = useGravar('Recibo');
  const pagador = pagadorDe(paciente);
  const emitir = async (dados) => {
    const documento = dados.pagador_documento ? conferirDocumento(dados.pagador_documento) : null;
    const recibo = await base44.financeiro.emitirRecibo(pagamento.id, { ...dados, pagador_documento: documento });
    await atualizar();
    toast({ title: `Recibo nº ${recibo.numero} emitido`, description: 'Ele fica guardado na aba Recibos.' });
    imprimirRecibo(recibo);
  };
  return (
    <FormularioModal titulo="Emitir recibo" textoSalvar="Emitir e imprimir" campos={CAMPOS} aoSalvar={emitir} aoFechar={aoFechar}
      registro={{
        pagador_nome: pagador.nome || '', pagador_documento: formatarDocumento(pagador.documento),
        descricao: pagamento.descricao || `${TIPOS[pagamento.tipo] || 'Atendimento'}${pagamento.profissional_nome ? ` com ${pagamento.profissional_nome}` : ''}`,
      }}>
      <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
        {paciente?.nome_completo}: <strong>{moeda(semRecibo(pagamento, recibos))}</strong>
        {pagamento.data_pagamento && `, pago em ${paraData(pagamento.data_pagamento).toLocaleDateString('pt-BR')}`}. Depois de emitido, o recibo não muda: só pode ser cancelado, com motivo.
      </p>
    </FormularioModal>
  );
}
