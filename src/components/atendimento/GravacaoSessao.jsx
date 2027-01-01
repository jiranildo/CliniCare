import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Mic, RotateCcw, Sparkles, Square } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Painel } from '@/components/common/Blocos';
import { CLASSE_CAMPO, FormularioModal } from '@/components/common/FormularioModal';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { criarGravador, podeGravar } from '@/lib/gravador';
import { aplicarRascunho, autorizacaoVale, camposDaAutorizacao, FALA_AO_PACIENTE, juntar, lerRascunho, pedidoDeRascunho, tempo } from '@/lib/modulos/gravacao';

const avisar = (title, e) => toast({ variant: 'destructive', title, description: e.message });

/**
 * Uma gravação em uso, fora da árvore do React: se a pessoa sair da tela, o microfone para, mas
 * os trechos já gravados terminam de ser transcritos e guardados. Ao voltar, a tela reencontra a mesma.
 */
const emUso = new Map();
function abrirSessao(gravacao) {
  if (emUso.has(gravacao.id)) return emUso.get(gravacao.id);
  const sessao = { texto: gravacao.transcricao || '', ouvintes: new Set(), porSalvar: false };
  sessao.mudarTexto = (texto) => {
    sessao.texto = texto;
    sessao.porSalvar = true;
    sessao.ouvintes.forEach((f) => f());
  };
  sessao.salvar = async () => {
    if (!sessao.porSalvar) return;
    await base44.gravacao.atualizar(gravacao.id, { transcricao: sessao.texto });
    sessao.porSalvar = false;
  };
  sessao.gravador = criarGravador({
    enviar: async (trecho) => {
      const texto = await base44.gravacao.transcrever(gravacao.id, trecho);
      if (sessao.retirada) return;
      sessao.mudarTexto(juntar(sessao.texto, texto));
      // O trecho já foi pago: se só o salvamento falhar, ele fica na tela e vai junto com o próximo.
      await sessao.salvar().catch((e) => avisar('A transcrição ainda não foi salva', e));
    },
  });
  sessao.ouvir = (f) => {
    sessao.ouvintes.add(f);
    const solta = sessao.gravador.ouvir(f);
    return () => { sessao.ouvintes.delete(f); solta(); };
  };
  emUso.set(gravacao.id, sessao);
  return sessao;
}

function Sessao({ gravacao, paciente, registro, especialidade, comIA, iniciarJa, aoOcupar, aoUsar, aoRetirar }) {
  const sessao = useRef(null);
  sessao.current ??= abrirSessao(gravacao);
  const { gravador, ouvir, mudarTexto, salvar } = sessao.current;
  const estado = useSyncExternalStore(ouvir, gravador.estado);
  const texto = useSyncExternalStore(ouvir, () => sessao.current.texto);
  const [gerando, setGerando] = useState(false);
  const [rascunho, setRascunho] = useState(null);
  const [revisando, setRevisando] = useState(false);
  const ocupado = estado.gravando || estado.pendentes > 0;
  const vale = autorizacaoVale(gravacao);

  const gravar = () => gravador.iniciar().catch((e) => avisar('A gravação não começou', e));
  const jaIniciou = useRef(false);
  useEffect(() => {
    if (!iniciarJa || jaIniciou.current) return;
    jaIniciou.current = true;
    gravar();
  }, [iniciarJa]);
  useEffect(() => {
    aoOcupar(ocupado);
    if (!ocupado) return undefined;
    const segurar = (e) => e.preventDefault();
    window.addEventListener('beforeunload', segurar);
    return () => window.removeEventListener('beforeunload', segurar);
  }, [ocupado, aoOcupar]);
  useEffect(() => () => {
    const gravava = gravador.estado().gravando;
    gravador.parar();
    if (gravava) {
      toast({ title: 'Gravação encerrada', description: 'Você saiu do atendimento. O que já foi gravado está sendo transcrito.' });
    }
    if (gravador.parado()) emUso.delete(gravacao.id);
  }, [gravador, gravacao.id]);

  const escrever = async () => {
    setGerando(true);
    try {
      await salvar();
      setRascunho(lerRascunho(await base44.integrations.Core.InvokeLLM({ paciente, prompt: pedidoDeRascunho({ transcricao: texto, queixa: registro.queixa, especialidade }) })));
      setRevisando(true);
    } catch (e) {
      avisar('Rascunho não gerado', e);
    } finally {
      setGerando(false);
    }
  };
  const usar = async ({ queixa, evolucao, conduta }) => {
    // Primeiro a marca de uso da IA: sem ela, o prontuário não diria como o texto nasceu.
    await base44.gravacao.atualizar(gravacao.id, { rascunho_em: new Date().toISOString() });
    aoUsar((d) => aplicarRascunho(d, { queixa, evolucao, conduta }));
    setRascunho(null);
    toast({ title: 'Texto incluído no atendimento', description: 'Confira a descrição e a conduta antes de concluir.' });
  };
  const retirar = async () => {
    if (!window.confirm('O paciente retirou a autorização? A gravação para e a transcrição é apagada. O que você já incluiu no atendimento precisa ser retirado por você.')) return;
    gravador.descartar();
    sessao.current.retirada = true;
    try {
      await base44.gravacao.atualizar(gravacao.id, { retirada_em: new Date().toISOString() });
      emUso.delete(gravacao.id);
      aoRetirar();
    } catch (e) {
      sessao.current.retirada = false;
      avisar('A transcrição não foi apagada', e);
    }
  };
  const situacao = estado.gravando ? ['vermelho', `Gravando, ${tempo(estado.segundos)}`]
    : estado.erro ? ['amarelo', 'Um trecho falhou'] : estado.pendentes ? ['azul', 'Transcrevendo'] : ['verde', texto ? 'Transcrita' : 'Autorizada'];

  return (
    <Painel titulo="Gravação da sessão" acoes={<Etiqueta cor={situacao[0]}>{situacao[1]}</Etiqueta>}>
      <div className="p-5 space-y-3">
        <div className="flex flex-wrap gap-2">
          {estado.gravando
            ? <Button type="button" size="sm" variant="destructive" onClick={() => gravador.parar()}><Square /> Parar gravação</Button>
            : vale && <Button type="button" size="sm" variant="outline" onClick={gravar}><Mic /> {texto || estado.segundos ? 'Continuar gravando' : 'Gravar'}</Button>}
          {comIA && <Button type="button" size="sm" disabled={ocupado || gerando || texto.length < 40} onClick={rascunho ? () => setRevisando(true) : escrever}><Sparkles /> {gerando ? 'Escrevendo...' : rascunho ? 'Revisar rascunho' : 'Escrever a evolução com IA'}</Button>}
          <Button type="button" size="sm" variant="ghost" disabled={gerando} onClick={retirar}>Paciente retirou a autorização</Button>
        </div>
        <p className="text-sm text-slate-600">
          {estado.gravando ? 'O texto aparece a cada 5 minutos e quando você parar. Não feche esta página.'
            : 'O áudio não é guardado. Esta transcrição só você vê, e ela é apagada quando o atendimento for concluído.'}
          {!comIA && ' Para a IA escrever a evolução, o administrador ativa a inteligência artificial na Central de Integração.'}
        </p>
        {estado.aviso && <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{estado.aviso}</p>}
        {estado.erro && (
          <div role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 space-y-2">
            <p>{estado.erro} O áudio do trecho continua nesta página.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={gravador.tentarDeNovo}><RotateCcw /> Tentar de novo</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => {
                if (!window.confirm('Seguir sem este trecho? O áudio dele será perdido.')) return;
                mudarTexto(juntar(texto, '[trecho não transcrito]'));
                salvar().catch(() => {});
                gravador.pularTrecho();
              }}>Seguir sem ele</Button>
            </div>
          </div>
        )}
        {texto && (
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">Transcrição</span>
            <textarea rows={7} readOnly={ocupado} value={texto} onChange={(e) => mudarTexto(e.target.value)} onBlur={() => salvar().catch((e) => avisar('A transcrição não foi salva', e))} className={CLASSE_CAMPO} />
          </label>
        )}
      </div>
      {revisando && rascunho && (
        <FormularioModal titulo="Revisar o rascunho da IA" textoSalvar="Usar no atendimento" registro={rascunho} aoSalvar={usar} aoFechar={() => setRevisando(false)}
          campos={[
            ...(registro.queixa?.trim() ? [] : [{ nome: 'queixa', rotulo: 'Queixa', largo: true }]),
            { nome: 'evolucao', rotulo: 'Descrição do atendimento', tipo: 'texto-longo', linhas: 10, obrigatorio: true },
            { nome: 'conduta', rotulo: 'Conduta e orientações', tipo: 'texto-longo' },
          ]}>
          <p className="text-sm text-slate-600">A IA pode errar nomes, medidas e quem disse o quê. Corrija aqui: o texto será acrescentado ao que já está escrito no atendimento.</p>
          {rascunho.conferir.length > 0 && (
            <div className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              <p className="font-semibold">Confira antes de usar</p>
              <ul className="list-disc pl-5 mt-1 space-y-1">{rascunho.conferir.map((c) => <li key={c}>{c}</li>)}</ul>
            </div>
          )}
        </FormularioModal>
      )}
    </Painel>
  );
}

/** Grava e transcreve a sessão, com autorização registrada. Só aparece se a empresa ativou a transcrição. */
export function GravacaoSessao({ paciente, evolucaoId, prepararRegistro, registro, especialidade, aoOcupar, aoUsar }) {
  const { data: servicos = [] } = useQuery({ queryKey: ['IntegracaoConfig', 'ativas'], queryFn: () => base44.integracoes.ativas(), staleTime: 5 * 60 * 1000 });
  const ativa = servicos.includes('transcricao');
  const [autorizando, setAutorizando] = useState(false);
  const [nova, setNova] = useState(null);
  const chave = ['SessaoGravacao', evolucaoId];
  const { data: guardada, isLoading, refetch } = useQuery({ queryKey: chave, queryFn: () => base44.gravacao.daEvolucao(evolucaoId), enabled: ativa && Boolean(evolucaoId), refetchOnWindowFocus: false, gcTime: 0 });
  if (!ativa || (evolucaoId && isLoading && !nova && !autorizando)) return null;
  const gravacao = nova || guardada;

  if (gravacao) {
    return <Sessao key={gravacao.id} gravacao={gravacao} iniciarJa={Boolean(nova)} paciente={paciente} registro={registro} especialidade={especialidade} comIA={servicos.includes('ia')}
      aoOcupar={aoOcupar} aoUsar={aoUsar} aoRetirar={() => { setNova(null); refetch(); aoOcupar(false); }} />;
  }
  return (
    <Painel titulo="Gravação da sessão" acoes={<Button type="button" size="sm" variant="outline" disabled={!podeGravar()} onClick={() => setAutorizando(true)}><Mic /> Gravar sessão</Button>}>
      <p className="p-5 text-sm text-slate-600">
        {podeGravar() ? 'Opcional. Com a autorização do paciente, a conversa vira texto e a IA escreve um rascunho da evolução para você revisar.' : 'Este navegador não permite gravar áudio.'}
      </p>
      {autorizando && (
        <FormularioModal titulo="Autorização para gravar" registro={{}} campos={camposDaAutorizacao(paciente)} textoSalvar="Registrar e gravar" aoFechar={() => setAutorizando(false)}
          aoSalvar={async ({ confirma, ...d }) => {
            if (!confirma) throw new Error('Só é possível gravar com a autorização do paciente ou do responsável.');
            setNova(await base44.gravacao.autorizar({ evolucao_id: await prepararRegistro(), paciente_id: paciente.id, ...d, autorizado_nome: d.autorizado_nome || paciente.nome_completo }));
          }}>
          <div className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            <p className="font-semibold">Diga ao paciente, com estas ou outras palavras:</p>
            <p className="mt-1">{FALA_AO_PACIENTE}</p>
          </div>
        </FormularioModal>
      )}
    </Painel>
  );
}
