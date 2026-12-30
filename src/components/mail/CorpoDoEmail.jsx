import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';

/** Tira o que faria o quadro navegar sozinho e manda todo link para outra aba. */
function limpar(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('meta, base, script, iframe, frame, frameset, object, embed, form input, link').forEach((e) => e.remove());
  doc.querySelectorAll('a, area').forEach((a) => {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  });
  const estilos = [...doc.head.querySelectorAll('style')].map((e) => e.outerHTML).join('');
  return estilos + (doc.body?.innerHTML || '');
}

/**
 * HTML de e-mail vem de fora: abre num quadro isolado, sem scripts e sem acesso à sessão.
 * Imagens externas só carregam com um clique, porque avisam ao remetente que o e-mail foi lido.
 */
export function CorpoDoEmail({ html }) {
  const [imagens, setImagens] = useState(false);
  const conteudo = useMemo(() => limpar(html), [html]);
  const temImagem = /<img\b[^>]*https?:|\bbackground="https?:|url\([^)]*https?:/i.test(conteudo);
  const documento = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:${imagens ? ' https:' : ''}; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer"><base target="_blank">
<style>body{margin:0;font:14px/1.5 Arial,sans-serif;color:#1e293b;overflow-wrap:anywhere}img,table{max-width:100%}</style>
</head><body>${conteudo}</body></html>`;
  return (
    <>
      {temImagem && !imagens && (
        <p className="mb-3 flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 text-xs text-slate-600">
          As imagens externas estão ocultas.
          <Button size="sm" variant="link" onClick={() => setImagens(true)}>Mostrar imagens</Button>
        </p>
      )}
      <iframe key={String(imagens)} title="Conteúdo do e-mail" srcDoc={documento} sandbox="allow-popups allow-popups-to-escape-sandbox" className="w-full h-[55vh] border-0" />
    </>
  );
}
