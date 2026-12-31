import { useEffect, useRef, useState } from 'react';

/** Ditado por voz do navegador. `aoOuvir` recebe cada trecho já reconhecido. */
export function useDitado(aoOuvir) {
  const [ouvindo, setOuvindo] = useState(false);
  const reconhecimento = useRef(null);
  const ouvir = useRef(aoOuvir);
  ouvir.current = aoOuvir;
  const Reconhecedor = window.SpeechRecognition || window.webkitSpeechRecognition;
  useEffect(() => () => reconhecimento.current?.abort(), []);

  const alternar = () => {
    if (ouvindo) {
      reconhecimento.current?.stop();
      return;
    }
    const r = new Reconhecedor();
    r.lang = 'pt-BR';
    r.continuous = true;
    r.onstart = () => setOuvindo(true);
    r.onend = () => setOuvindo(false);
    r.onresult = (evento) => {
      const trechos = [...evento.results].slice(evento.resultIndex).filter((x) => x.isFinal).map((x) => x[0].transcript.trim());
      if (trechos.length) ouvir.current(trechos.join(' '));
    };
    reconhecimento.current = r;
    r.start();
  };
  return { disponivel: Boolean(Reconhecedor), ouvindo, alternar };
}
