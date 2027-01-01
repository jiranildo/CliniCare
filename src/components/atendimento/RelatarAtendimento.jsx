import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { GravadorRelato, useServicosDeIA } from '@/components/atendimento/GravadorRelato';
import { FormularioModal } from '@/components/common/FormularioModal';
import { useAnexos } from '@/components/prontuarios/Anexos';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { aplicarRascunho, autorizacaoVale, camposDaAutorizacao, FALA_AO_PACIENTE, gravacoesDoAtendimento, juntar, lerRascunho, pedidoDeRascunho } from '@/lib/modulos/gravacao';
import { nomeDoPaciente } from '@/lib/modulos/nome-paciente';

const MODOS = { relato: 'Meu relato', conversa: 'Conversa com o paciente' };
const avisar = (title, e) => toast({ variant: 'destructive', title, description: e.message });

/**
 * Relato do atendimento por voz. O áudio e a transcrição ficam no prontuário, ligados a este atendimento.
 * O relato do profissional entra na descrição; a conversa com o paciente serve de base para a IA.
 */
export function RelatarAtendimento({ paciente, evolucaoId, prepararRegistro, registro, especialidade, aoOcupar, aoUsar }) {
  const cliente = useQueryClient();
  const { transcricao, ia } = useServicosDeIA();
  const [modo, setModo] = useState('relato');
  const [ocupado, setOcupado] = useState(false);
  const [autorizando, setAutorizando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [rascunho, setRascunho] = useState(null);
  const { data: arquivos = [] } = useAnexos(paciente.id);
  const { data: autorizacao, refetch } = useQuery({ queryKey: ['SessaoGravacao', evolucaoId], queryFn: () => base44.gravacao.daEvolucao(evolucaoId), enabled: transcricao && Boolean(evolucaoId), refetchOnWindowFocus: false });
  const [nova, setNova] = useState(null);
  const vigente = nova || autorizacao;
  const conversa = modo === 'conversa';
  const gravacoes = gravacoesDoAtendimento(arquivos, evolucaoId);
  const textoDaConversa = juntar(...gravacoes.filter((g) => g.origem === 'conversa').map((g) => g.transcricao));

  const mudarOcupado = React.useCallback((v) => { setOcupado(v); aoOcupar(v); }, [aoOcupar]);
  const incluir = (texto) => aoUsar((d) => ({ ...d, evolucao: juntar(d.evolucao, texto) }));
  const organizar = async () => {
    setGerando(true);
    try {
      setRascunho(lerRascunho(await base44.integrations.Core.InvokeLLM({ paciente, prompt: pedidoDeRascunho({ conversa: textoDaConversa, descricao: registro.evolucao, conduta: registro.conduta, queixa: registro.queixa, especialidade }) })));
    } catch (e) {
      avisar('Texto não gerado', e);
    } finally {
      setGerando(false);
    }
  };
  const retirar = async (gravador) => {
    if (!window.confirm('O paciente retirou a autorização? A gravação para, e o áudio e a transcrição da conversa são apagados. O que você já incluiu no atendimento precisa ser retirado por você.')) return;
    gravador.descartar();
    try {
      await base44.gravacao.retirar(vigente.id);
      setNova(null);
      toast({ title: 'Áudio e transcrição apagados' });
    } catch (e) {
      avisar('O áudio não foi apagado', e);
    }
    refetch();
    cliente.invalidateQueries({ queryKey: ['paciente-arquivos', paciente.id] });
  };

  return (
    <section aria-label="Relatar atendimento" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-800">Relatar atendimento</h3>
          <p className="text-xs text-slate-500">{conversa ? 'Grave a sessão, com autorização. A transcrição ajuda a IA a escrever o registro.' : 'Como foi a sessão? Grave e transcreva, ou digite na descrição abaixo.'} O áudio e a transcrição ficam no prontuário.</p>
        </div>
        {transcricao && (
          <div role="group" aria-label="O que gravar" className="flex rounded-lg border border-slate-200 p-0.5 bg-white">
            {Object.entries(MODOS).map(([v, r]) => (
              <button key={v} type="button" aria-pressed={modo === v} disabled={ocupado} onClick={() => setModo(v)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md disabled:opacity-60 ${modo === v ? 'bg-[#1B365D] text-white' : 'text-slate-600'}`}>{r}</button>
            ))}
          </div>
        )}
      </div>
      <GravadorRelato key={modo} paciente={paciente} conversa={conversa} aoOcupar={mudarOcupado}
        autorizado={!conversa || autorizacaoVale(vigente)} comecar={nova?.id} pedir={() => setAutorizando(true)}
        campos={async () => ({
          origem: modo, evolucao_id: await prepararRegistro(), descricao: conversa ? 'Conversa com o paciente' : 'Relato do atendimento',
          gravacao_id: conversa ? vigente?.id : null,
        })}
        mostrar={(a) => a.origem === modo && Boolean(evolucaoId) && a.evolucao_id === evolucaoId}
        aoTranscrever={conversa ? undefined : incluir} usarTexto={incluir}
        acoes={({ gravador }) => conversa && vigente && <Button type="button" size="sm" variant="ghost" onClick={() => retirar(gravador)}>Paciente retirou a autorização</Button>} />
      {ia && (
        <Button type="button" size="sm" variant="outline" disabled={ocupado || gerando || juntar(registro.evolucao, textoDaConversa).length < 40} onClick={organizar}>
          <Sparkles /> {gerando ? 'Organizando...' : 'Organizar o texto com IA'}
        </Button>
      )}

      {autorizando && (
        <FormularioModal titulo="Autorização para gravar" registro={{}} campos={camposDaAutorizacao(paciente)} textoSalvar="Registrar e gravar" aoFechar={() => setAutorizando(false)}
          aoSalvar={async ({ confirma, ...d }) => {
            if (!confirma) throw new Error('Só é possível gravar com a autorização do paciente ou do responsável.');
            setNova(await base44.gravacao.autorizar({ evolucao_id: await prepararRegistro(), paciente_id: paciente.id, ...d, autorizado_nome: d.autorizado_nome || nomeDoPaciente(paciente) }));
          }}>
          <div className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            <p className="font-semibold">Diga ao paciente, com estas ou outras palavras:</p>
            <p className="mt-1">{FALA_AO_PACIENTE}</p>
          </div>
        </FormularioModal>
      )}
      {rascunho && (
        <FormularioModal titulo="Revisar o texto da IA" textoSalvar="Usar no atendimento" registro={rascunho} aoFechar={() => setRascunho(null)}
          aoSalvar={async (d) => { aoUsar((atual) => aplicarRascunho(atual, d)); toast({ title: 'Texto atualizado', description: 'Confira a descrição e a conduta antes de concluir.' }); }}
          campos={[
            ...(registro.queixa?.trim() ? [] : [{ nome: 'queixa', rotulo: 'Queixa', largo: true }]),
            { nome: 'evolucao', rotulo: 'Descrição do atendimento', tipo: 'texto-longo', linhas: 10, obrigatorio: true },
            { nome: 'conduta', rotulo: 'Conduta e orientações', tipo: 'texto-longo' },
          ]}>
          <p className="text-sm text-slate-600">A IA pode errar nomes e medidas ou deixar algo de fora. Corrija aqui: ao usar, este texto <strong>troca</strong> a descrição e a conduta atuais. As transcrições originais continuam no prontuário.</p>
          {rascunho.conferir.length > 0 && (
            <div className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              <p className="font-semibold">Confira antes de usar</p>
              <ul className="list-disc pl-5 mt-1 space-y-1">{rascunho.conferir.map((c) => <li key={c}>{c}</li>)}</ul>
            </div>
          )}
        </FormularioModal>
      )}
    </section>
  );
}
