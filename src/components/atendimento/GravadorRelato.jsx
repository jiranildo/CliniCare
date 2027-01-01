import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Mic, Pause, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Tocador, Transcricao, useAnexos } from '@/components/prontuarios/Anexos';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { tipoDoArquivo } from '@/lib/arquivos';
import { criarGravador, podeGravar } from '@/lib/gravador';
import { tempo } from '@/lib/modulos/gravacao';
import { usePode } from '@/lib/modulos/use-dados';

export const LIMITE_RELATO = 20 * 60;
const PARTE = 10 * 60 * 1000; // conversa longa é guardada aos poucos, para perder pouco se algo falhar
const EXTENSAO = { 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' };
const avisar = (title, e) => toast({ variant: 'destructive', title, description: e.message });

/** Serviços ativos na empresa que esta pessoa pode usar. */
export function useServicosDeIA() {
  const pode = usePode()('relatorios.ai.generate');
  const { data = [] } = useQuery({ queryKey: ['IntegracaoConfig', 'ativas'], queryFn: () => base44.integracoes.ativas(), staleTime: 5 * 60 * 1000 });
  return { transcricao: pode && data.includes('transcricao'), ia: pode && data.includes('ia') };
}

/**
 * Grava, guarda o áudio no prontuário e transcreve.
 * `campos()`: dados do anexo, pedidos ao guardar (origem, evolucao_id, gravacao_id, descricao).
 * `mostrar(anexo)`: quais gravações aparecem aqui. `aoTranscrever(texto, anexo)`: o que fazer com cada texto.
 * `autorizado`: falso quando ainda falta a autorização do paciente; `pedir` abre o pedido.
 * `comecar`: muda quando a autorização acaba de ser registrada, para gravar sem outro clique.
 */
export function GravadorRelato({ paciente, campos, mostrar, aoTranscrever, aoOcupar, conversa = false, autorizado = true, comecar, pedir, acoes, usarTexto }) {
  const cliente = useQueryClient();
  const { transcricao } = useServicosDeIA();
  const { data = [] } = useAnexos(paciente.id);
  const gravacoes = data.filter(mostrar).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const [transcrevendo, setTranscrevendo] = useState(false);
  const pendentes = gravacoes.filter((g) => !g.transcrito_em);
  const atualizar = () => cliente.invalidateQueries({ queryKey: ['paciente-arquivos', paciente.id] });

  // Fora do React: se a pessoa sair da tela, o microfone para e o áudio já gravado termina de ser guardado.
  const contexto = useRef({});
  contexto.current = { ...contexto.current, campos, atualizar };
  const [gravador] = useState(() => criarGravador({
    enviar: async ({ audio, segundos }) => {
      const tipo = tipoDoArquivo(audio);
      const agora = new Date();
      const nome = `gravacao-${agora.toLocaleDateString('pt-BR').replaceAll('/', '-')}-${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h')}.${EXTENSAO[tipo] || 'webm'}`;
      try {
        await base44.arquivos.anexar({ file: new File([audio], nome, { type: tipo }), paciente_id: paciente.id, segundos, ...await contexto.current.campos() });
      } catch (e) {
        // Fora da tela não há onde tentar de novo: pelo menos a pessoa fica sabendo.
        if (!contexto.current.aberta) avisar('O áudio não foi guardado', e);
        throw e;
      }
      await contexto.current.atualizar();
    },
  }));
  const estado = useSyncExternalStore(gravador.ouvir, gravador.estado);
  const ocupado = estado.gravando || estado.pendentes > 0 || transcrevendo;
  useEffect(() => {
    aoOcupar?.(ocupado);
    if (!ocupado) return undefined;
    const segurar = (e) => e.preventDefault();
    window.addEventListener('beforeunload', segurar);
    return () => window.removeEventListener('beforeunload', segurar);
  }, [ocupado, aoOcupar]);
  useEffect(() => {
    contexto.current.aberta = true;
    return () => {
      contexto.current.aberta = false;
      if (gravador.estado().gravando) toast({ title: 'Gravação encerrada', description: 'Você saiu da tela. O áudio está sendo guardado nos anexos do paciente.' });
      gravador.parar();
    };
  }, [gravador]);
  useEffect(() => {
    if (!conversa && estado.gravando && estado.segundos >= LIMITE_RELATO) gravador.parar('A gravação chegou a 20 minutos. Grave outra para continuar.');
  }, [conversa, estado.gravando, estado.segundos, gravador]);

  const gravar = () => gravador.iniciar({ novo: true, trecho: conversa ? PARTE : Infinity }).catch((e) => avisar('A gravação não começou', e));
  const jaComecou = useRef(comecar);
  useEffect(() => {
    if (comecar && comecar !== jaComecou.current) gravar();
    jaComecou.current = comecar;
  }, [comecar]);

  const transcrever = async () => {
    setTranscrevendo(true);
    try {
      for (const g of pendentes) {
        const texto = await base44.gravacao.transcrever(g);
        if (texto) aoTranscrever?.(texto, g);
        else toast({ title: 'Nenhuma fala reconhecida', description: 'Ouça o áudio e confira o microfone.' });
      }
    } catch (e) {
      avisar('Áudio não transcrito', e);
    } finally {
      await atualizar();
      setTranscrevendo(false);
    }
  };
  const remover = async (g) => {
    if (!window.confirm('Apagar este áudio e a transcrição dele? O que você já incluiu no texto continua lá.')) return;
    try {
      await base44.arquivos.remover(g.caminho);
      await base44.entities.PacienteArquivo.delete(g.id);
    } catch (e) {
      avisar('Áudio não apagado', e);
    }
    atualizar();
  };
  const maximo = conversa ? null : LIMITE_RELATO;

  return (
    <div className="space-y-3">
      <div className={`flex flex-wrap items-center gap-3 rounded-xl border px-3 py-3 ${estado.gravando ? 'border-rose-200 bg-rose-50/60' : 'border-slate-200 bg-slate-50'}`}>
        {estado.gravando ? (
          <div className="flex gap-2">
            <Button type="button" size="icon" aria-label={estado.pausado ? 'Continuar' : 'Pausar'} onClick={estado.pausado ? gravador.continuar : gravador.pausar}>{estado.pausado ? <Play /> : <Pause />}</Button>
            <Button type="button" size="icon" variant="destructive" aria-label="Parar" onClick={() => gravador.parar()}><Square /></Button>
          </div>
        ) : (
          <Button type="button" disabled={!podeGravar() || ocupado} onClick={autorizado ? gravar : pedir}><Mic /> {gravacoes.length ? 'Gravar mais' : 'Gravar'}</Button>
        )}
        <div className="flex-1 min-w-[9rem]">
          {maximo && (
            <div role="progressbar" aria-label="Tempo gravado" aria-valuemin={0} aria-valuemax={maximo} aria-valuenow={estado.gravando ? estado.segundos : 0} className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
              <div className="h-full rounded-full bg-rose-500" style={{ width: `${estado.gravando ? Math.max(1, (estado.segundos / maximo) * 100) : 0}%` }} />
            </div>
          )}
          <div className="flex justify-between gap-2 text-xs text-slate-600 tabular-nums mt-1">
            <span>{tempo(estado.gravando ? estado.segundos : 0)}</span>
            <span role="status" className="font-semibold">
              {estado.pausado ? 'Pausado' : estado.gravando ? 'Gravando...' : estado.erro ? 'Áudio não guardado' : estado.pendentes ? 'Guardando no prontuário...' : transcrevendo ? 'Transcrevendo...' : pendentes.length ? 'Guardado. Falta transcrever' : gravacoes.length ? 'Guardado e transcrito' : podeGravar() ? 'Pronto para gravar' : 'Este navegador não grava áudio'}
            </span>
            <span>{maximo ? tempo(maximo) : ''}</span>
          </div>
        </div>
        <Button type="button" variant="outline" disabled={!transcricao || ocupado || !pendentes.length} onClick={transcrever}><FileText /> {transcrevendo ? 'Transcrevendo...' : 'Transcrever'}</Button>
      </div>
      {estado.gravando && <p className="text-xs text-slate-500">Não feche esta página. O áudio é guardado quando você parar{conversa ? ' e a cada 10 minutos' : ''}.</p>}
      {!transcricao && <p className="text-xs text-slate-500">O áudio fica guardado, mas a transcrição não está disponível: o administrador ativa na Central de Integração e libera no seu perfil.</p>}
      {estado.aviso && <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{estado.aviso}</p>}
      {estado.erro && (
        <div role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 space-y-2">
          <p>{estado.erro} O áudio continua nesta página.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={gravador.tentarDeNovo}><RotateCcw /> Tentar de novo</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => { if (window.confirm('O áudio que não foi guardado será perdido. Continuar?')) gravador.pularTrecho(); }}>Descartar</Button>
          </div>
        </div>
      )}
      {gravacoes.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {gravacoes.map((g) => (
            <li key={g.id} className="px-3 py-2 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-slate-700">{g.descricao}, {tempo(g.segundos || 0)}, às {new Date(g.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>
                <div className="flex gap-1">
                  {g.transcricao && usarTexto && <Button type="button" size="sm" variant="ghost" onClick={() => usarTexto(g.transcricao)}>Incluir no texto</Button>}
                  <Button type="button" size="sm" variant="ghost" disabled={ocupado} aria-label="Apagar áudio" onClick={() => remover(g)}><Trash2 /></Button>
                </div>
              </div>
              <Tocador anexo={g} />
              <Transcricao anexo={g} />
            </li>
          ))}
        </ul>
      )}
      {acoes?.({ gravador, gravacoes, ocupado })}
    </div>
  );
}

/** Relato gravado para completar um relatório. O áudio fica nos anexos do paciente; o texto vai para `aoTranscrever`. */
export function ComplementoGravado({ paciente, descricao, aoTranscrever }) {
  // Só as gravações feitas nesta tela: as outras estão na aba Anexos.
  const [desde] = useState(() => Date.now() - 1000);
  return (
    <GravadorRelato paciente={paciente} aoTranscrever={aoTranscrever} usarTexto={aoTranscrever}
      campos={async () => ({ origem: 'relato', evolucao_id: null, descricao })}
      mostrar={(a) => a.origem === 'relato' && a.descricao === descricao && new Date(a.created_at).getTime() >= desde} />
  );
}
