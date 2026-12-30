import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';

const CINQUENTA_MINUTOS = 50 * 60 * 1000; // os links valem 1 hora

/** Imagem guardada no bucket privado: gera o link temporário e o reaproveita entre telas. */
export function ArquivoImagem({ caminho, alt = '', className = '' }) {
  const { data: link } = useQuery({
    queryKey: ['arquivo-link', caminho],
    queryFn: () => base44.arquivos.link(caminho),
    enabled: Boolean(caminho),
    staleTime: CINQUENTA_MINUTOS,
    gcTime: CINQUENTA_MINUTOS,
  });
  if (!link) return <div role="img" aria-label={alt} className={`${className} bg-slate-200`} />;
  return <img src={link} alt={alt} className={className} />;
}

export default ArquivoImagem;
