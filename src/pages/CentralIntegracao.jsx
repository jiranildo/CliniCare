import React, { useState } from 'react';
import { ArrowLeft, Network } from 'lucide-react';
import { Etiqueta, Painel } from '@/components/common/Blocos';
import { CadastroSimples } from '@/components/common/CadastroSimples';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { CAMPOS } from '@/lib/modulos/campos';
import { useLista } from '@/lib/modulos/use-dados';

const COR = { sucesso: 'verde', erro: 'vermelho', pendente: 'amarelo' };

export default function CentralIntegracao() {
  const { linhas } = useLista('Integracao', 'nome');
  const [abertaId, setAbertaId] = useState(null);
  const aberta = linhas.find((i) => i.id === abertaId);
  const fixos = { integracao_id: abertaId };

  return (
    <PageContainer>
      <PageHeader icon={Network} iconClassName="from-indigo-700 to-sky-700" title={aberta ? aberta.nome : 'Central de Integração'}
        description={aberta ? aberta.url_base || aberta.tipo : 'Inventário dos sistemas conectados, com endpoints e ocorrências.'}
        actions={aberta && <Button variant="outline" onClick={() => setAbertaId(null)}><ArrowLeft /> Voltar à lista</Button>} />
      {aberta ? (
        <>
          <CadastroSimples titulo="Endpoints" singular="endpoint" entidade="IntegracaoEndpoint" ordem="nome" campos={CAMPOS.integracao_endpoints} fixos={fixos} podeEditar
            colunas={[
              { titulo: 'Nome', valor: (e) => e.nome }, { titulo: 'Método', valor: (e) => <Etiqueta cor="azul">{e.metodo}</Etiqueta> },
              { titulo: 'Caminho', valor: (e) => <code className="text-xs break-all">{e.caminho}</code> }, { titulo: 'Descrição', valor: (e) => e.descricao || '-' },
            ]} />
          <CadastroSimples titulo="Ocorrências" singular="ocorrência" entidade="IntegracaoLog" ordem="-created_at" campos={CAMPOS.integracao_logs} fixos={fixos} podeEditar semEdicao
            colunas={[
              { titulo: 'Quando', valor: (l) => new Date(l.created_at).toLocaleString('pt-BR') },
              { titulo: 'Resultado', valor: (l) => <Etiqueta cor={COR[l.situacao]}>{l.situacao}</Etiqueta> }, { titulo: 'O que aconteceu', valor: (l) => l.mensagem },
            ]} />
        </>
      ) : (
        <>
          <Painel>
            <p className="px-5 py-3 text-sm text-slate-600">
              Não registre senhas nem chaves aqui. Elas ficam nos secrets das funções do Supabase, fora do alcance do navegador.
            </p>
          </Painel>
          <CadastroSimples titulo="Sistemas" singular="sistema" entidade="Integracao" ordem="nome" campos={CAMPOS.integracoes} podeEditar
            colunas={[
              { titulo: 'Nome', valor: (i) => <button type="button" onClick={() => setAbertaId(i.id)} className="font-semibold text-[#1B365D] hover:underline">{i.nome}</button> },
              { titulo: 'Tipo', valor: (i) => i.tipo }, { titulo: 'Endereço', valor: (i) => i.url_base || '-' }, { titulo: 'Responsável', valor: (i) => i.responsavel || '-' },
              { titulo: 'Situação', valor: (i) => <Etiqueta cor={i.ativa ? 'verde' : 'cinza'}>{i.ativa ? 'Ativa' : 'Inativa'}</Etiqueta> },
            ]} />
        </>
      )}
    </PageContainer>
  );
}
