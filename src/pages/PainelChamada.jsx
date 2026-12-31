import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { LogOut, Volume2, WifiOff } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { chamadasNovas, soPainel, textoFalado } from '@/lib/modulos/fila';
import { cn } from '@/lib/utils';

const POR_PAGINA = 7; // cabe mesmo com todos os nomes em duas linhas
const TEMPO_DA_CHAMADA = 9000;

function tocarSinal(audio) {
  [[880, 0], [660, 0.35]].forEach(([frequencia, quando]) => {
    const oscilador = audio.createOscillator();
    const volume = audio.createGain();
    const inicio = audio.currentTime + quando;
    oscilador.frequency.value = frequencia;
    volume.gain.setValueAtTime(0.0001, inicio);
    volume.gain.exponentialRampToValueAtTime(0.5, inicio + 0.03);
    volume.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.6);
    oscilador.connect(volume).connect(audio.destination);
    oscilador.start(inicio);
    oscilador.stop(inicio + 0.65);
  });
}

/** Só vozes instaladas no aparelho: as on-line mandariam o nome do paciente para outra empresa. */
function falar(texto) {
  const voz = window.speechSynthesis?.getVoices().find((v) => v.localService && /^pt/i.test(v.lang));
  if (!voz) return;
  const fala = new SpeechSynthesisUtterance(texto);
  fala.voice = voz;
  fala.lang = voz.lang;
  fala.rate = 0.9;
  window.speechSynthesis.speak(fala);
}

const Prioridade = ({ className }) => (
  <span className={cn('inline-flex items-center rounded-full bg-[#C5A059] text-[#0a1628] font-extrabold uppercase tracking-wide whitespace-nowrap', className)}>Prioritário</span>
);

/** Tela da TV da recepção. Ocupa a janela inteira; é a única tela sem PageContainer e PageHeader. */
export default function PainelChamada() {
  const { user, logout } = useAuth();
  const navegar = useNavigate();
  const exclusivo = soPainel(user);
  const [agora, setAgora] = useState(new Date());
  const [ligado, setLigado] = useState(false);
  const [pendentes, setPendentes] = useState([]);
  const vistas = useRef(null);
  const audio = useRef(null);

  const { data, isError } = useQuery({
    queryKey: ['painel-chamada'],
    queryFn: () => base44.fila.painel(),
    refetchInterval: 4000,
    refetchIntervalInBackground: true,
    retry: false,
  });

  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!data) return;
    const r = chamadasNovas(vistas.current, data.chamadas);
    vistas.current = r.vistas;
    if (r.novas.length) setPendentes((p) => [...p, ...r.novas]);
  }, [data]);

  // Uma chamada de cada vez: duas quase juntas não podem se atropelar.
  const anunciada = pendentes[0];
  useEffect(() => {
    if (!anunciada) return undefined;
    let fala;
    if (audio.current) {
      tocarSinal(audio.current);
      fala = setTimeout(() => falar(textoFalado(anunciada)), 1100);
    }
    const proxima = setTimeout(() => setPendentes((p) => p.slice(1)), TEMPO_DA_CHAMADA);
    return () => {
      clearTimeout(fala);
      clearTimeout(proxima);
    };
  }, [anunciada]);

  // Os navegadores só liberam som e tela cheia depois de um clique.
  const ligar = async () => {
    const Contexto = window.AudioContext || window.webkitAudioContext;
    if (Contexto) {
      audio.current = new Contexto();
      await audio.current.resume();
      tocarSinal(audio.current);
    }
    window.speechSynthesis?.getVoices();
    setLigado(true);
    await document.documentElement.requestFullscreen?.().catch(() => {});
    await navigator.wakeLock?.request('screen').catch(() => {});
  };
  const sair = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    if (exclusivo) logout();
    else navegar('/FilaAtendimento');
  };

  const chamadas = data?.chamadas || [];
  const destaque = anunciada || chamadas[0];
  const anteriores = chamadas.filter((c) => c.id !== destaque?.id).slice(0, 3);
  const aguardando = data?.aguardando || [];
  const paginas = Math.max(1, Math.ceil(aguardando.length / POR_PAGINA));
  const pagina = Math.floor(agora.getTime() / 10000) % paginas;

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-[#0a1628] text-white flex flex-col overflow-hidden">
      <header className="shrink-0 flex items-center justify-between gap-4 px-[2.5vw] py-[1.8vh] border-b border-white/10">
        <p className="font-extrabold truncate text-[clamp(1.1rem,2vw,2.6rem)]">{data?.empresa || 'CliniCare'}</p>
        <div className="flex items-center gap-[1.5vw] shrink-0">
          {isError && <span role="status" className="flex items-center gap-2 text-rose-300 text-[clamp(.8rem,1.1vw,1.4rem)] font-semibold"><WifiOff className="w-[1.2em] h-[1.2em]" /> Sem conexão. Tentando de novo.</span>}
          <p className="text-right leading-tight">
            <span className="block font-extrabold tabular-nums text-[clamp(1.2rem,2.2vw,3rem)]">{format(agora, 'HH:mm')}</span>
            <span className="block text-slate-300 text-[clamp(.7rem,.95vw,1.2rem)]">{format(agora, "EEEE, d 'de' MMMM", { locale: ptBR })}</span>
          </p>
        </div>
      </header>

      <main className="flex-1 min-h-0 grid grid-cols-1 grid-rows-[3fr_2fr] lg:grid-rows-1 lg:grid-cols-[1.9fr_1fr]">
        <section aria-live="assertive" className="min-h-0 flex flex-col p-[2.5vw] gap-[2.5vh]">
          {destaque ? (
            <div key={`${destaque.id}:${destaque.vez}`} className={cn('flex-1 min-h-0 rounded-3xl p-[2.5vw] flex flex-col justify-center gap-[2.2vh] overflow-hidden', anunciada ? 'bg-white text-[#0a1628] motion-safe:animate-in motion-safe:zoom-in-95' : 'bg-white/[.07]')}>
              <div className="flex flex-wrap items-center gap-[1vw]">
                <p className={cn('font-bold text-[clamp(1rem,1.8vw,2.4rem)]', anunciada ? 'text-[#1B365D]' : 'text-slate-300')}>{anunciada ? 'Chamando agora' : 'Última chamada'}</p>
                {destaque.prioridade === 'prioritario' && <Prioridade className="px-[1em] py-[.3em] text-[clamp(.75rem,1.2vw,1.6rem)]" />}
              </div>
              <p className="font-black leading-[1.05] break-words text-[clamp(2rem,5vw,7rem)]">{destaque.paciente}</p>
              <div>
                <p className={cn('font-black leading-tight break-words text-[clamp(1.7rem,4.2vw,6rem)]', anunciada ? 'text-[#8a6d33]' : 'text-[#C5A059]')}>{destaque.sala}</p>
                <p className={cn('font-semibold break-words text-[clamp(1.1rem,2.2vw,3rem)]', anunciada ? 'text-slate-700' : 'text-slate-200')}>{destaque.profissional}</p>
              </div>
            </div>
          ) : (
            <div className="flex-1 rounded-3xl bg-white/[.04] flex items-center justify-center p-8 text-center text-slate-300 font-semibold text-[clamp(1.2rem,2.4vw,3.2rem)]">
              Aguarde. Seu nome aparecerá aqui.
            </div>
          )}
          {anteriores.length > 0 && (
            <ul className="shrink-0 hidden lg:grid gap-[1vh]" aria-label="Chamadas anteriores">
              {anteriores.map((c) => (
                <li key={c.id} className="flex items-baseline justify-between gap-6 border-t border-white/10 pt-[1vh] text-[clamp(1rem,1.6vw,2.2rem)]">
                  <span className="font-bold truncate">{c.paciente}</span>
                  <span className="text-slate-300 shrink-0 max-w-[50%] truncate">{c.sala} · {c.profissional}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-h-0 flex flex-col bg-white/[.04] border-t lg:border-t-0 lg:border-l border-white/10 p-[2vw] gap-[1.5vh] overflow-hidden">
          <div className="flex items-baseline justify-between gap-4">
            <h1 className="font-extrabold text-[clamp(1.1rem,1.9vw,2.6rem)]">Aguardando ({aguardando.length})</h1>
            {paginas > 1 && <span className="text-slate-300 text-[clamp(.8rem,1.1vw,1.4rem)]">{pagina + 1} de {paginas}</span>}
          </div>
          <ul className="flex-1 min-h-0 overflow-hidden">
            {aguardando.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA).map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 border-b border-white/10 py-[1.25vh] text-[clamp(1rem,1.5vw,2.1rem)]">
                <span className="font-semibold leading-snug break-words min-w-0">{e.paciente}</span>
                {e.prioridade === 'prioritario' ? <Prioridade className="px-[.8em] py-[.25em] text-[.62em]" /> : <span className="text-slate-400 text-[.75em]">Normal</span>}
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="shrink-0 flex items-center justify-between px-[2.5vw] py-2 text-sm text-slate-400">
        {ligado ? <span /> : (
          <button type="button" onClick={ligar} className="flex items-center gap-2 rounded-xl bg-[#C5A059] px-5 py-2.5 font-bold text-[#0a1628] hover:bg-[#b4914c]">
            <Volume2 className="w-5 h-5" /> Ligar som e tela cheia
          </button>
        )}
        <button type="button" onClick={sair} className="flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-white/10 hover:text-white">
          <LogOut className="w-4 h-4" /> {exclusivo ? 'Sair da conta' : 'Fechar painel'}
        </button>
      </footer>
    </div>,
    document.body
  );
}
