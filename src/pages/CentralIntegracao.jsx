import React, { useState } from 'react';
import { ArrowLeft, Network } from 'lucide-react';
import { Abas, Etiqueta, Painel } from '@/components/common/Blocos';
import { CadastroSimples } from '@/components/common/CadastroSimples';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { CartaoServico } from '@/components/integracoes/CartaoServico';
import { ConsumoIntegracoes } from '@/components/integracoes/ConsumoIntegracoes';
import { Button } from '@/components/ui/button';
import { CAMPOS } from '@/lib/modulos/campos';
import { MODELO_WHATSAPP } from '@/lib/modulos/integracoes';
import { useGravar, useLista } from '@/lib/modulos/use-dados';

const COR = { sucesso: 'verde', erro: 'vermelho', pendente: 'amarelo' };
const ABAS = { servicos: 'Serviços', consumo: 'Consumo e limites', sistemas: 'Outros sistemas' };

export default function CentralIntegracao() {
  const { linhas } = useLista('Integracao', 'nome');
  const { linhas: configs, carregando } = useLista('IntegracaoConfig', 'servico');
  const gravar = useGravar('IntegracaoConfig');
  const [aba, setAba] = useState('servicos');
  const [abertaId, setAbertaId] = useState(null);
  const aberta = linhas.find((i) => i.id === abertaId);
  const fixos = { integracao_id: abertaId };
  const de = (servico) => ({ servico, gravar, config: configs.find((c) => c.servico === servico) });

  if (aberta) {
    return (
      <PageContainer>
        <PageHeader icon={Network} iconClassName="from-indigo-700 to-sky-700" title={aberta.nome} description={aberta.url_base || aberta.tipo}
          actions={<Button variant="outline" onClick={() => setAbertaId(null)}><ArrowLeft /> Voltar à lista</Button>} />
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
      </PageContainer>
    );
  }
  return (
    <PageContainer>
      <PageHeader icon={Network} iconClassName="from-indigo-700 to-sky-700" title="Central de Integração"
        description="Escolha os provedores da sua empresa, guarde as chaves e defina os limites de uso." />
      <Abas abas={ABAS} ativa={aba} mudar={setAba} />
      {aba === 'servicos' && carregando && <Painel><p className="p-5 text-sm text-slate-500">Carregando...</p></Painel>}
      {aba === 'servicos' && !carregando && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <CartaoServico {...de('ia')} titulo="Inteligência artificial (LLM)"
            descricao="Escreve os rascunhos de relatórios e o resumo do atendimento. Nome, CPF, telefone, e-mail e endereço do paciente são ocultados antes do envio."
            aceite="O texto do prontuário, sem os dados de identificação que o sistema reconhece, será enviado ao provedor escolhido. Confirme que a empresa tem contrato com ele, que os termos permitem dados de saúde e que o uso está de acordo com a LGPD." />
          <CartaoServico {...de('transcricao')} titulo="Transcrição da sessão"
            descricao="Transforma em texto a sessão gravada no atendimento, com a autorização do paciente registrada. Depois, a inteligência artificial ao lado escreve o rascunho da evolução para o profissional revisar."
            aceite="O áudio da conversa será enviado ao provedor escolhido. Nele, os nomes e os dados ditos em voz alta não podem ser ocultados. Confirme que a empresa tem contrato com o provedor, que os termos permitem dados de saúde e que o uso está de acordo com a LGPD. O CliniCare não guarda o áudio." />
          <CartaoServico {...de('whatsapp')} titulo="WhatsApp"
            descricao="Envia o lembrete da consulta pelo número da sua empresa, com um clique na Fila de Atendimento ou sozinho."
            aceite="O primeiro nome, o telefone, a data e a hora da consulta serão enviados ao provedor. Confirme que os pacientes autorizaram receber mensagens. Quem não quiser é marcado no cadastro do paciente.">
            <div className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <p className="font-semibold text-slate-700">Modelo para cadastrar no provedor (categoria Utilidade):</p>
              <p className="mt-1">{MODELO_WHATSAPP}</p>
              <p className="mt-1 text-xs">Na Z-API não é preciso cadastrar: o texto vai pronto. Respostas do paciente chegam no WhatsApp da clínica, não aqui.</p>
            </div>
          </CartaoServico>
          <CartaoServico {...de('assinatura')} titulo="Assinatura digital"
            descricao="Já funciona sem contratar nada: salve o documento em PDF, assine com seu certificado ou no gov.br e use Anexar assinado, em Documentos do prontuário.">
            <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Aqui você já pode guardar o provedor e a chave, mas o envio do documento para assinatura por dentro do sistema ainda não está pronto.
            </p>
          </CartaoServico>
        </div>
      )}
      {aba === 'consumo' && <ConsumoIntegracoes configs={configs} />}
      {aba === 'sistemas' && (
        <>
          <Painel><p className="px-5 py-3 text-sm text-slate-600">Inventário dos demais sistemas que a empresa usa. Não registre senhas nem chaves aqui.</p></Painel>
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
