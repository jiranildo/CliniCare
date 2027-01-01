import React from 'react';
import { ExternalLink, Printer, Upload } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/ui/button';
import { comoAssinar, PORTAL_ASSINAR, PORTAL_CONFERIR } from '@/lib/modulos/receita';
import { imprimirDocumento } from '@/lib/modulos/imprimir-documento';

const Link = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#1B365D] underline">{children} <ExternalLink className="w-3.5 h-3.5" /></a>
);

/** Passo a passo da assinatura, que é feita fora do CliniCare. */
export function AssinarDocumento({ documento, aoAnexar, aoFechar }) {
  const { digital, gov, motivo } = comoAssinar(documento);
  return (
    <Modal aoFechar={aoFechar}>
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <h2 className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 text-lg font-black text-[#1B365D]">Assinar {documento.titulo}</h2>
        <div className="p-6 overflow-y-auto rolagem-suave space-y-4 text-sm text-slate-700">
          <p className={digital && gov ? 'text-slate-700' : 'text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2'}>{motivo}</p>
          {digital ? (
            <ol className="space-y-4 list-decimal pl-5">
              <li className="space-y-2"><p>Salve o documento em PDF: na janela de impressão, escolha <strong>Salvar como PDF</strong>.</p>
                <Button size="sm" variant="outline" onClick={() => imprimirDocumento(documento)}><Printer /> Salvar em PDF</Button></li>
              <li>{gov ? <>Assine no <Link href={PORTAL_ASSINAR}>portal gov.br</Link> ou com seu certificado ICP-Brasil e baixe o arquivo assinado.</>
                : <>Assine com seu certificado ICP-Brasil e guarde o arquivo assinado.</>}</li>
              <li>Confira a assinatura no <Link href={PORTAL_CONFERIR}>validador oficial</Link>. O CliniCare não faz essa conferência.</li>
              <li className="space-y-2"><p>Anexe o PDF assinado. Ele não poderá ser trocado.</p>
                <Button size="sm" onClick={aoAnexar}><Upload /> Anexar assinado</Button></li>
            </ol>
          ) : <Button size="sm" onClick={() => imprimirDocumento(documento)}><Printer /> Imprimir</Button>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end"><Button variant="outline" onClick={aoFechar}>Fechar</Button></div>
      </div>
    </Modal>
  );
}
