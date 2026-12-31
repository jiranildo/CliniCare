import React, { useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { FormularioModal } from '@/components/common/FormularioModal';
import { toast } from '@/components/ui/use-toast';

const LIMITE = 10 * 1024 * 1024;
const CAMPOS_EMAIL = [
  { nome: 'para', rotulo: 'Para', obrigatorio: true, largo: true, dica: 'Separe vários endereços com vírgula.' },
  { nome: 'cc', rotulo: 'Cópia', largo: true },
  { nome: 'assunto', rotulo: 'Assunto', obrigatorio: true, largo: true },
  { nome: 'texto', rotulo: 'Mensagem', tipo: 'texto-longo', obrigatorio: true },
];
const paraBase64 = (arquivo) => new Promise((resolve, reject) => {
  const leitor = new FileReader();
  leitor.onload = () => resolve(String(leitor.result).split(',')[1]);
  leitor.onerror = () => reject(new Error(`Não foi possível ler ${arquivo.name}.`));
  leitor.readAsDataURL(arquivo);
});

export function EscreverEmail({ inicial, aoFechar, aoEnviar }) {
  const [arquivos, setArquivos] = useState([]);
  const enviar = async (dados) => {
    if (arquivos.some((a) => !a.size)) throw new Error('Um dos anexos está vazio.');
    if (arquivos.reduce((s, a) => s + a.size, 0) > LIMITE) throw new Error('Os anexos passam de 10 MB.');
    const anexos = await Promise.all(arquivos.map(async (a) => ({ nome: a.name, tipo: a.type, base64: await paraBase64(a) })));
    await base44.mail('enviar', { ...dados, anexos, respondeA: inicial.respondeA });
    toast({ title: 'E-mail enviado' });
    aoEnviar();
  };
  return (
    <FormularioModal titulo={inicial.respondeA ? 'Responder' : 'Novo e-mail'} campos={CAMPOS_EMAIL} registro={inicial} textoSalvar="Enviar" aoSalvar={enviar} aoFechar={aoFechar}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="inline-flex items-center gap-2 px-3 py-1.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
          <Paperclip className="w-4 h-4" /> Anexar
          <input type="file" multiple className="sr-only" onChange={(e) => { const novos = [...e.target.files]; setArquivos((a) => [...a, ...novos]); e.target.value = ''; }} />
        </label>
        {arquivos.map((a, i) => (
          <span key={`${a.name}-${i}`} className="inline-flex items-center gap-1 bg-slate-100 rounded-lg px-2 py-1 text-xs">
            {a.name}
            <button type="button" aria-label={`Remover ${a.name}`} onClick={() => setArquivos(arquivos.filter((_, j) => j !== i))}><X className="w-3 h-3" /></button>
          </span>
        ))}
      </div>
    </FormularioModal>
  );
}
