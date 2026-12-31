import { base44 } from '@/api/base44Client';

/**
 * Estilo do indicador de ambiente no Header (espelhando o appEnvStyle do RARUS OS).
 */
export function getAppEnvStyle() {
  const isLocal = base44.system.isLocalMode();
  if (isLocal) {
    return {
      key: 'LOCAL',
      label: 'LOCAL DEMO',
      color: 'text-amber-600',
      dot: 'bg-amber-500',
    };
  }
  return {
    key: 'PRD',
    label: 'SUPABASE',
    color: 'text-emerald-600',
    dot: 'bg-emerald-500',
  };
}
