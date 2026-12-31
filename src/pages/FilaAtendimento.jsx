import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { DoorOpen, ListOrdered, MonitorPlay, X } from 'lucide-react';
import { CadastroSimples } from '@/components/common/CadastroSimples';
import { Etiqueta } from '@/components/common/Blocos';
import { Modal } from '@/components/common/Modal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { LembretesConsulta } from '@/components/agenda/LembretesConsulta';
import { FilaDoDia } from '@/components/fila/FilaDoDia';
import { Button } from '@/components/ui/button';
import { CAMPOS } from '@/lib/modulos/campos';
import { usePode } from '@/lib/modulos/use-dados';

export default function FilaAtendimento() {
  const pode = usePode();
  const [salas, setSalas] = useState(false);
  return (
    <PageContainer>
      <PageHeader
        icon={ListOrdered}
        title="Fila de Atendimento"
        description="Quem chegou, quem está esperando e a chamada para a sala."
        iconClassName="from-amber-600 to-[#1B365D]"
        actions={(
          <>
            {pode('salas.manage') && <Button variant="outline" onClick={() => setSalas(true)}><DoorOpen /> Salas</Button>}
            {pode('painel.view') && (
              <Button asChild variant="outline"><Link to="/PainelChamada" target="_blank"><MonitorPlay /> Abrir painel da TV</Link></Button>
            )}
          </>
        )}
      />
      <FilaDoDia />
      <LembretesConsulta />
      {salas && (
        <Modal aoFechar={() => setSalas(false)} rotulo="Salas" confirmarAoDescartar={false}>
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <CadastroSimples
              titulo="Salas"
              singular="sala"
              entidade="Sala"
              ordem="nome"
              campos={CAMPOS.salas}
              podeEditar
              colunas={[
                { titulo: 'Sala', valor: (s) => <span className="font-semibold text-slate-800">{s.nome}</span> },
                { titulo: 'Situação', valor: (s) => <Etiqueta cor={s.ativo ? 'verde' : 'cinza'}>{s.ativo ? 'Em uso' : 'Fora de uso'}</Etiqueta> },
              ]}
            />
            <div className="p-4 flex justify-end border-t border-slate-100">
              <Button variant="outline" onClick={() => setSalas(false)}><X /> Fechar</Button>
            </div>
          </div>
        </Modal>
      )}
    </PageContainer>
  );
}
