import React from 'react';
import { Link } from 'react-router-dom';
import { Activity, Pencil, Plus, Trash2 } from 'lucide-react';
import { LeituraRegistro } from '@/components/atendimento/LeituraRegistro';
import { Etiqueta, Painel } from '@/components/common/Blocos';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { paraData } from '@/lib/datas';
import { concluido, RASCUNHO } from '@/lib/modulos/atendimento';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';
import { isAdminRole } from '@/lib/rbac/access-control';

/** Atendimentos do paciente. A escrita acontece na tela Atendimento. */
export default function ProntuarioEvolucoesTab({ paciente }) {
  const { user } = useAuth();
  const podeEscrever = usePode()('prontuarios.manage') && !user?.empresa?.suporte;
  const { linhas, carregando } = useLista('Evolucao', '-data_atendimento', { filtro: { paciente_id: paciente.id } });
  const { excluir } = useGravar('Evolucao', ['evolucoes']);
  const novo = podeEscrever && <Button asChild size="sm"><Link to={`/Atendimento?paciente_id=${paciente.id}`}><Plus /> Novo atendimento</Link></Button>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold text-slate-800">Atendimentos ({linhas.length})</h3>
        {novo}
      </div>
      {!linhas.length && (
        <div className="text-center py-12 bg-slate-50 rounded-2xl border border-slate-200 text-slate-500">
          <Activity className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          {carregando ? 'Carregando atendimentos...' : 'Nenhum atendimento registrado.'}
        </div>
      )}
      {linhas.map((e) => {
        const aberto = !concluido(e);
        const meu = e.profissional_id === user?.id;
        return (
          <Painel key={e.id} titulo={`${paraData(e.data_atendimento).toLocaleDateString('pt-BR')}${e.hora_atendimento ? ` às ${e.hora_atendimento}` : ''} · ${e.profissional_nome || 'Profissional não informado'}`}
            acoes={(
              <>
                {e.status === RASCUNHO && <Etiqueta cor="amarelo">Sem concluir</Etiqueta>}
                {!aberto && <Etiqueta cor="verde">Concluído</Etiqueta>}
                {podeEscrever && aberto && meu && <Button asChild size="sm" variant="outline"><Link to={`/Atendimento?evolucao_id=${e.id}`}><Pencil /> {e.status === RASCUNHO ? 'Continuar' : 'Editar'}</Link></Button>}
                {podeEscrever && aberto && (meu || isAdminRole(user?.role)) && (
                  <Button size="sm" variant="ghost" aria-label="Excluir atendimento" title="Excluir" onClick={() => excluir(e, 'este atendimento')}><Trash2 /></Button>
                )}
              </>
            )}>
            <div className="p-5"><LeituraRegistro evolucao={e} /></div>
          </Painel>
        );
      })}
    </div>
  );
}
