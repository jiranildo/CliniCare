import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Mic, Paperclip, Play, Square, Trash2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Painel } from '@/components/common/Blocos';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { ehMidia, REGRAS, regraDoAnexo, tamanhoLegivel, tipoDoArquivo, validarArquivo } from '@/lib/arquivos';
import { useAuth } from '@/lib/AuthContext';
import { paraData } from '@/lib/datas';
import { criarGravador, podeGravar } from '@/lib/gravador';
import { concluido } from '@/lib/modulos/atendimento';
import { nomeDoPaciente } from '@/lib/modulos/nome-paciente';
import { usePode } from '@/lib/modulos/use-dados';

const ACEITOS = [...REGRAS.prontuario.tipos, ...REGRAS.midia.tipos, '.mp3', '.m4a', '.ogg', '.opus', '.mov'].join(',');
const MAXIMO = 20 * 60; // segundos de gravação: cabe com folga em 50 MB
const ROTULO = 'block text-xs font-semibold text-slate-600 mb-1';
const relogio = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const avisar = (title) => (e) => toast({ variant: 'destructive', title, description: e.message });

export const useAnexos = (pacienteId) => useQuery({
  queryKey: ['paciente-arquivos', pacienteId],
  queryFn: () => base44.entities.PacienteArquivo.filter({ paciente_id: pacienteId }, '-created_at'),
  enabled: Boolean(pacienteId),
});

/** Toca som ou vídeo na própria tela. O link só é pedido no clique. */
export function Tocador({ anexo }) {
  const [link, setLink] = useState('');
  const [falhou, setFalhou] = useState(false);
  const abrir = async () => {
    try {
      const novo = await base44.arquivos.link(anexo.caminho);
      if (!novo) throw new Error('O arquivo não foi encontrado.');
      setLink(novo);
    } catch (e) {
      avisar('Anexo não aberto')(e);
    }
  };
  const video = anexo.tipo.startsWith('video/');
  if (!link) return <Button type="button" size="sm" variant="outline" onClick={abrir}><Play /> {video ? 'Ver vídeo' : 'Ouvir'}</Button>;
  if (falhou) return <p className="text-xs text-slate-500">Este navegador não toca o formato. Use Abrir para baixar.</p>;
  const comum = { src: link, controls: true, autoPlay: true, 'aria-label': anexo.descricao || anexo.nome, onError: () => setFalhou(true) };
  return video ? <video {...comum} playsInline className="w-full max-w-xl max-h-96 rounded-lg bg-slate-950" /> : <audio {...comum} className="w-full max-w-xl" />;
}

/** Texto original devolvido pela transcrição, só para ler. */
export function Transcricao({ anexo, aberta = false }) {
  if (!anexo.transcrito_em) return null;
  return (
    <details open={aberta} className="text-sm text-slate-700">
      <summary className="cursor-pointer font-semibold text-[#1B365D]">Transcrição</summary>
      <p className="mt-1 whitespace-pre-wrap break-words max-h-60 overflow-y-auto rolagem-suave">{anexo.transcricao || 'Nenhuma fala foi reconhecida neste áudio.'}</p>
    </details>
  );
}

function Lista({ anexos, aoRemover, atendimentoDe }) {
  return (
    <ul className="divide-y divide-slate-100">
      {anexos.map((a) => (
        <li key={a.id} className="px-5 py-3 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800 break-words">{a.descricao || a.nome}</p>
              <p className="text-xs text-slate-500 break-words">
                {[a.descricao && a.nome, new Date(a.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }), a.tamanho && tamanhoLegivel(a.tamanho),
                  atendimentoDe?.(a), a.origem === 'relato' ? 'voz do profissional' : a.autorizado_por && `autorizado por ${a.autorizado_por}`].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="flex gap-1">
              <Button type="button" size="sm" variant="outline" onClick={() => base44.arquivos.abrir(a.caminho).catch(avisar('Anexo não aberto'))}><ExternalLink /> Abrir</Button>
              {aoRemover?.(a)}
            </div>
          </div>
          {ehMidia(a.tipo) && <Tocador anexo={a} />}
          <Transcricao anexo={a} />
        </li>
      ))}
    </ul>
  );
}

/** Grava um som curto, como a voz ou a amostra de fala. Sem redução de ruído, para não mudar a voz. */
function GravarSom({ aoGravar, aoOcupar }) {
  const entregar = useRef(aoGravar);
  entregar.current = aoGravar;
  const [gravador] = useState(() => criarGravador({
    trecho: Infinity, taxa: 96000,
    midia: () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }),
    enviar: async ({ audio }) => entregar.current(audio),
  }));
  const { gravando, segundos, aviso } = useSyncExternalStore(gravador.ouvir, gravador.estado);
  useEffect(() => () => gravador.descartar(), [gravador]);
  useEffect(() => { aoOcupar(gravando); }, [gravando, aoOcupar]);
  useEffect(() => { if (gravando && segundos >= MAXIMO) gravador.parar('A gravação chegou ao limite de 20 minutos.'); }, [gravando, segundos, gravador]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {gravando
        ? <Button type="button" variant="destructive" onClick={() => gravador.parar()}><Square /> Parar</Button>
        : <Button type="button" variant="outline" onClick={() => gravador.iniciar().catch(avisar('Gravação não iniciada'))}><Mic /> Gravar som</Button>}
      <span role="status" className="text-sm text-slate-600 tabular-nums">{gravando ? `Gravando ${relogio(segundos)}` : aviso}</span>
    </div>
  );
}

function NovoAnexo({ paciente, evolucaoId, aoFechar }) {
  const cliente = useQueryClient();
  const [arquivos, setArquivos] = useState([]);
  const [descricao, setDescricao] = useState('');
  const [autorizado, setAutorizado] = useState('');
  const [gravando, setGravando] = useState(false);
  const [estado, setEstado] = useState({ enviando: false, erro: '' });
  const comMidia = arquivos.some((f) => ehMidia(tipoDoArquivo(f)));

  const escolher = (lista) => {
    try {
      lista.forEach((f) => validarArquivo(f, regraDoAnexo(f)));
      setArquivos(lista);
      setEstado({ enviando: false, erro: '' });
    } catch (e) {
      setEstado({ enviando: false, erro: e.message });
    }
  };
  const gravou = (audio) => {
    const tipo = tipoDoArquivo(audio);
    const agora = new Date();
    escolher([new File([audio], `gravacao-${agora.toLocaleDateString('pt-BR').replaceAll('/', '-')}.${{ 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }[tipo] || 'webm'}`, { type: tipo })]);
  };
  const enviarUm = async (file) => {
    const tipo = tipoDoArquivo(file);
    await base44.arquivos.anexar({
      file, paciente_id: paciente.id, evolucao_id: evolucaoId || null,
      descricao: descricao.trim() || null, autorizado_por: ehMidia(tipo) ? autorizado.trim() : null,
    });
  };
  const salvar = async (e) => {
    e.preventDefault();
    if (!arquivos.length) return setEstado({ enviando: false, erro: 'Escolha um arquivo ou grave um som.' });
    setEstado({ enviando: true, erro: '' });
    // Um por vez: vídeo é grande, e assim só o que falhou fica na lista.
    const falhas = [];
    for (const f of arquivos) {
      try { await enviarUm(f); } catch (erro) { falhas.push([f, erro.message]); }
    }
    cliente.invalidateQueries({ queryKey: ['paciente-arquivos', paciente.id] });
    if (!falhas.length) {
      toast({ title: arquivos.length > 1 ? `${arquivos.length} anexos guardados` : 'Anexo guardado' });
      return aoFechar();
    }
    setArquivos(falhas.map(([f]) => f));
    setEstado({ enviando: false, erro: `Não enviado: ${falhas.map(([f, m]) => `${f.name} (${m})`).join('; ')}` });
  };

  return (
    <Modal aoFechar={() => { if (!estado.enviando) aoFechar(); }}>
      <form onSubmit={salvar} className="w-full max-w-xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <h2 className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 text-lg font-black text-[#1B365D]">Novo anexo</h2>
        <div className="p-6 overflow-y-auto rolagem-suave space-y-4">
          <label className="block"><span className={ROTULO}>Arquivos</span>
            <input type="file" multiple accept={ACEITOS} disabled={gravando || estado.enviando} onChange={(e) => escolher([...e.target.files])} className="block w-full text-sm" />
            <span className="block text-[11px] text-slate-500 mt-1">Documento ou imagem até 20 MB. Som ou vídeo até 50 MB. No celular, dá para filmar na hora.</span>
          </label>
          {podeGravar() && <GravarSom aoGravar={gravou} aoOcupar={setGravando} />}
          {arquivos.length > 0 && <ul className="text-sm text-slate-700 space-y-1">{arquivos.map((f) => <li key={f.name + f.size} className="break-words">{f.name} ({tamanhoLegivel(f.size)})</li>)}</ul>}
          <label className="block"><span className={ROTULO}>Descrição</span>
            <input value={descricao} maxLength={200} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: amostra de fala, vogal sustentada, audiometria" className={CLASSE_CAMPO} />
          </label>
          {comMidia && (
            <label className="block"><span className={ROTULO}>Quem autorizou guardar o som ou o vídeo *</span>
              <input required value={autorizado} maxLength={200} onChange={(e) => setAutorizado(e.target.value)} placeholder={paciente.nome_responsavel_legal || nomeDoPaciente(paciente)} className={CLASSE_CAMPO} />
              <span className="block text-[11px] text-slate-500 mt-1">O paciente ou o responsável legal. Voz e imagem identificam a pessoa: explique o motivo e guarde a autorização por escrito.</span>
            </label>
          )}
          {estado.erro && <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 break-words">{estado.erro}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={estado.enviando} onClick={aoFechar}>Cancelar</Button>
          <Button type="submit" disabled={gravando || estado.enviando}>{estado.enviando ? 'Enviando...' : 'Guardar'}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Anexos do paciente ou, com `evolucaoId`, os do atendimento aberto. */
export function Anexos({ paciente, evolucaoId, evolucoes = [] }) {
  const cliente = useQueryClient();
  const pode = usePode()('prontuarios.manage');
  const { data = [], isLoading, isError } = useAnexos(paciente.id);
  const [novo, setNovo] = useState(false);
  const anexos = evolucaoId ? data.filter((a) => a.evolucao_id === evolucaoId) : data;
  const evolucaoDe = (a) => evolucoes.find((e) => e.id === a.evolucao_id);
  const remover = async (a) => {
    if (!window.confirm(`Remover "${a.descricao || a.nome}"? O arquivo é apagado e não volta.`)) return;
    try {
      await base44.arquivos.remover(a.caminho);
      await base44.entities.PacienteArquivo.delete(a.id);
    } catch (e) {
      avisar('Anexo não removido')(e);
    }
    cliente.invalidateQueries({ queryKey: ['paciente-arquivos', paciente.id] });
  };
  const vazio = isLoading ? 'Carregando...' : isError ? 'Não foi possível carregar os anexos.' : !anexos.length && (evolucaoId ? 'Nenhum anexo neste atendimento.' : 'Nenhum anexo. Guarde aqui exames, fotos, sons e vídeos do paciente.');
  return (
    <Painel titulo={`Anexos (${anexos.length})`} acoes={pode && <Button type="button" size="sm" onClick={() => setNovo(true)}><Paperclip /> Novo anexo</Button>}>
      {vazio ? <p className="p-5 text-sm text-slate-500">{vazio}</p> : (
        <Lista anexos={anexos}
          atendimentoDe={(a) => evolucaoDe(a) && `atendimento de ${paraData(evolucaoDe(a).data_atendimento).toLocaleDateString('pt-BR')}`}
          aoRemover={(a) => pode && !(evolucaoDe(a) && concluido(evolucaoDe(a))) && (
            <Button type="button" size="sm" variant="outline" aria-label={`Remover ${a.descricao || a.nome}`} onClick={() => remover(a)}><Trash2 /></Button>
          )} />
      )}
      {novo && <NovoAnexo paciente={paciente} evolucaoId={evolucaoId} aoFechar={() => setNovo(false)} />}
    </Painel>
  );
}

/** Anexos de um registro, só para ver e ouvir. Quem não abre o prontuário da equipe (portal) não os recebe. */
export function AnexosDoAtendimento({ evolucao }) {
  const { user } = useAuth();
  const equipe = usePode()('prontuarios.view', 'prontuarios.manage');
  const { data = [] } = useAnexos(user && equipe ? evolucao.paciente_id : null);
  const anexos = data.filter((a) => a.evolucao_id === evolucao.id);
  if (!anexos.length) return null;
  return (
    <div className="rounded-lg border border-slate-200">
      <p className="px-5 pt-3 text-xs font-bold text-slate-500">Anexos</p>
      <Lista anexos={anexos} />
    </div>
  );
}
