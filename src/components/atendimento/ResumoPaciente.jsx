import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { ArquivoImagem } from '@/components/common/ArquivoImagem';
import { Painel } from '@/components/common/Blocos';
import { LeituraRegistro } from '@/components/atendimento/LeituraRegistro';
import { paraData } from '@/lib/datas';
import { idadeEmAnos } from '@/lib/ia-privacidade';
import { alertasDoPaciente, RASCUNHO } from '@/lib/modulos/atendimento';
import { useLista } from '@/lib/modulos/use-dados';
import { cn } from '@/lib/utils';
import { inicialDoPaciente, nomeDoPaciente, nomeSocial } from '@/lib/modulos/nome-paciente';

/** Quem é o paciente, o que exige cuidado e o que foi feito antes. */
export function ResumoPaciente({ paciente, evolucoes, atual, agendamento }) {
  const { linhas: anamneses, carregando } = useLista('Anamnese', '-data_anamnese', { filtro: { paciente_id: paciente.id } });
  const [quantos, setQuantos] = useState(3);
  const alertas = alertasDoPaciente(anamneses);
  const idade = idadeEmAnos(paciente.data_nascimento);
  const anteriores = evolucoes.filter((e) => e.id !== atual && e.status !== RASCUNHO);
  return (
    <div className="space-y-4">
      <Painel>
        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3">
            {paciente.foto_url
              ? <ArquivoImagem caminho={paciente.foto_url} alt="" className="w-12 h-12 rounded-full object-cover flex-shrink-0" />
              : <span aria-hidden="true" className="w-12 h-12 rounded-full bg-[#e1e9f5] text-[#1B365D] font-black flex items-center justify-center flex-shrink-0">{inicialDoPaciente(paciente)}</span>}
            <div className="min-w-0">
              <h2 className="font-black text-slate-900 break-words">{nomeDoPaciente(paciente)}</h2>
              {nomeSocial(paciente) && <p className="text-xs text-slate-500">Nome civil: {paciente.nome_completo}</p>}
              <p className="text-xs text-slate-500">{[idade != null && `${idade} ${idade === 1 ? 'ano' : 'anos'}`, paciente.convenio].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          {agendamento?.motivo && <p className="text-sm text-slate-700"><strong className="block text-xs text-slate-500">Motivo informado ao agendar</strong>{agendamento.motivo}</p>}
          {alertas.map((a) => (
            <div key={a.campo} className={cn('rounded-lg border px-3 py-2 text-sm', a.atencao ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-slate-50 border-slate-200 text-slate-700')}>
              <p className="text-xs font-bold flex items-center gap-1.5">{a.atencao && <AlertTriangle className="w-3.5 h-3.5" />}{a.rotulo}</p>
              <p className="whitespace-pre-wrap break-words">{a.valor}</p>
            </div>
          ))}
          {!carregando && !alertas.length && <p className="text-sm text-slate-500">Alergias e medicamentos ainda não foram informados na anamnese.</p>}
          <Link to={`/Prontuarios?paciente_id=${paciente.id}`} target="_blank" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1B365D] hover:underline">
            Prontuário completo <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>
      </Painel>
      <Painel titulo={`Atendimentos anteriores (${anteriores.length})`}>
        {!anteriores.length && <p className="p-5 text-sm text-slate-500">Primeiro atendimento registrado.</p>}
        <div className="divide-y divide-slate-100">
          {anteriores.slice(0, quantos).map((e) => (
            <details key={e.id} className="group">
              <summary className="px-5 py-3 cursor-pointer text-sm hover:bg-slate-50">
                <strong className="text-slate-800">{paraData(e.data_atendimento).toLocaleDateString('pt-BR')}</strong>
                <span className="block text-xs text-slate-500">{e.profissional_nome}</span>
                <span className="block text-slate-600 truncate group-open:hidden">{e.queixa || e.evolucao}</span>
              </summary>
              <div className="px-5 pb-4"><LeituraRegistro evolucao={e} /></div>
            </details>
          ))}
        </div>
        {anteriores.length > quantos && (
          <button type="button" onClick={() => setQuantos(quantos + 10)} className="w-full px-5 py-3 border-t border-slate-100 text-sm font-semibold text-[#1B365D] hover:bg-slate-50">Ver mais</button>
        )}
      </Painel>
    </div>
  );
}
