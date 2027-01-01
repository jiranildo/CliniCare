import React from 'react';
import { Printer } from 'lucide-react';
import { Painel, Tabela } from '@/components/common/Blocos';
import { Button } from '@/components/ui/button';
import { paraData } from '@/lib/datas';
import { moeda } from '@/lib/modulos/financas';
import { imprimirRecibo } from '@/lib/modulos/imprimir-financeiro';
import { useLista } from '@/lib/modulos/use-dados';

export function MeusRecibos({ paciente }) {
  const { linhas, carregando } = useLista('Recibo', '-numero', { filtro: { paciente_id: paciente.id } });
  const validos = linhas.filter((r) => !r.cancelado_em);
  return (
    <Painel titulo={`Meus recibos (${validos.length})`}>
      <Tabela linhas={validos} carregando={carregando} vazio="Nenhum recibo emitido. Se precisar de um, peça à clínica." colunas={[
        { titulo: 'Nº', valor: (r) => r.numero },
        { titulo: 'Referente a', valor: (r) => r.descricao },
        { titulo: 'Pago em', valor: (r) => paraData(r.data_pagamento).toLocaleDateString('pt-BR') },
        { titulo: 'Valor', valor: (r) => moeda(r.valor), direita: true },
      ]} acoes={(r) => <Button size="sm" variant="outline" onClick={() => imprimirRecibo(r)}><Printer /> Abrir ou salvar em PDF</Button>} />
    </Painel>
  );
}
