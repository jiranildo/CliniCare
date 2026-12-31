import React, { useEffect, useState } from 'react';
import { LifeBuoy } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';

/** Aviso fixo enquanto o Super Admin está dentro de uma empresa cliente. */
export function FaixaSuporte() {
  const empresa = useAuth().user?.empresa;
  const [erro, setErro] = useState('');
  const [saindo, setSaindo] = useState(false);

  // No fim do prazo o banco já tirou o acesso: recarrega para a tela não mostrar dados antigos.
  useEffect(() => {
    if (!empresa?.suporte) return undefined;
    const espera = setTimeout(() => window.location.assign('/'), Math.max(0, new Date(empresa.expira_em) - Date.now()) + 1000);
    return () => clearTimeout(espera);
  }, [empresa]);

  if (!empresa?.suporte) return null;

  const sair = async () => {
    setSaindo(true);
    try {
      await base44.plataforma.sair();
      window.location.assign('/EmpresasClientes');
    } catch (e) {
      setErro(e.message || 'Não foi possível sair.');
      setSaindo(false);
    }
  };

  return (
    <div role="status" className="shrink-0 bg-amber-400 text-amber-950 px-4 py-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
      <span className="flex items-center gap-2">
        <LifeBuoy className="w-4 h-4 shrink-0" />
        <span>Suporte: você está em <strong>{empresa.nome}</strong>. Suas alterações ficam na auditoria desta empresa.</span>
      </span>
      <button type="button" onClick={sair} disabled={saindo} className="font-bold underline underline-offset-2 disabled:opacity-60">
        {saindo ? 'Saindo...' : 'Sair da empresa'}
      </button>
      {erro && <span role="alert">{erro}</span>}
    </div>
  );
}
