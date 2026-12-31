import React from 'react';
import { Printer } from 'lucide-react';
import { Painel, Tabela } from '@/components/common/Blocos';
import { Button } from '@/components/ui/button';
import { imprimirDocumento } from '@/lib/modulos/imprimir-documento';
import { useLista } from '@/lib/modulos/use-dados';

/** Receitas, atestados e relatórios que o profissional liberou para o paciente. */
export function MeusDocumentos({ paciente }) {
  const { linhas, carregando } = useLista('DocumentoClinico', '-created_at', { filtro: { paciente_id: paciente.id } });
  // Quem administra também abre esta tela: mostra o mesmo que o paciente vê.
  const liberados = linhas.filter((d) => d.liberado_em && !d.cancelado_em);
  return (
    <Painel titulo={`Meus documentos (${liberados.length})`}>
      <Tabela linhas={liberados} carregando={carregando} vazio="Nenhum documento liberado. Eles aparecem aqui quando o profissional libera." colunas={[
        { titulo: 'Documento', valor: (d) => <span className="font-semibold text-slate-800">{d.titulo}</span> },
        { titulo: 'Data', valor: (d) => new Date(d.created_at).toLocaleDateString('pt-BR') },
        { titulo: 'Profissional', valor: (d) => d.emissor?.profissional || '-' },
      ]} acoes={(d) => <Button size="sm" variant="outline" onClick={() => imprimirDocumento(d)}><Printer /> Abrir ou salvar em PDF</Button>} />
      <p className="px-5 py-3 text-xs text-slate-500 border-t border-slate-100">Estes documentos não têm assinatura digital. Se for entregar a alguém, peça a via assinada na clínica.</p>
    </Painel>
  );
}
