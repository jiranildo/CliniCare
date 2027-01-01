import React, { useMemo, useState } from 'react';
import { ArrowLeft, Building2, Plus } from 'lucide-react';
import { Busca, Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { CadastroSimples } from '@/components/common/CadastroSimples';
import { CLASSE_CAMPO, FormularioModal } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { paraData } from '@/lib/datas';
import { CAMPOS } from '@/lib/modulos/campos';
import { CANAIS, documentoValido, formatarDocumento, TIPOS_EMPRESA } from '@/lib/modulos/empresas';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';
import { useEstadoDaUrl } from '@/lib/use-busca-da-url';

const COR_STATUS = { ativa: 'verde', inativa: 'cinza', bloqueada: 'vermelho' };
const dia = (d) => (d ? paraData(d).toLocaleDateString('pt-BR') : '-');
const OCULTOS = ['nome', 'status', 'tipos'];

function Detalhe({ empresa, voltar, editar, pode }) {
  const gerencia = pode('empresas.manage');
  const fixos = { empresa_id: empresa.id };
  return (
    <>
      <PageHeader icon={Building2} iconClassName="from-sky-700 to-[#1B365D]" title={empresa.nome}
        description={(empresa.tipos || []).join(', ') || 'Sem relação definida'}
        actions={<>
          <Button variant="outline" onClick={voltar}><ArrowLeft /> Voltar à lista</Button>
          {gerencia && <Button onClick={editar}>Editar cadastro</Button>}
        </>} />
      <Painel titulo="Cadastro" acoes={<Etiqueta cor={COR_STATUS[empresa.status]}>{empresa.status}</Etiqueta>}>
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-5 text-sm">
          {CAMPOS.empresas.filter((c) => !OCULTOS.includes(c.nome) && empresa[c.nome]).map((c) => (
            <div key={c.nome}>
              <dt className="text-xs text-slate-500">{c.rotulo}</dt>
              <dd className="font-medium text-slate-800 break-words">
                {c.nome === 'documento' ? formatarDocumento(empresa.documento) : c.opcoes?.find((o) => o.valor === empresa[c.nome])?.rotulo || empresa[c.nome]}
              </dd>
            </div>
          ))}
        </dl>
      </Painel>
      <CadastroSimples titulo="Contatos" singular="contato" entidade="EmpresaContato" ordem="nome" campos={CAMPOS.empresa_contatos} fixos={fixos} podeEditar={gerencia}
        colunas={[
          { titulo: 'Nome', valor: (c) => <>{c.nome} {c.principal && <Etiqueta cor="azul">Principal</Etiqueta>}</> },
          { titulo: 'Cargo', valor: (c) => c.cargo || '-' }, { titulo: 'E-mail', valor: (c) => c.email || '-' }, { titulo: 'Telefone', valor: (c) => c.telefone || '-' },
        ]} />
      {pode('empresas.manage', 'financeiro.manage') && (
        <CadastroSimples titulo="Dados bancários" singular="conta" entidade="EmpresaConta" campos={CAMPOS.empresa_contas} fixos={fixos} podeEditar={gerencia}
          colunas={[
            { titulo: 'Banco', valor: (c) => c.banco || '-' }, { titulo: 'Agência', valor: (c) => c.agencia || '-' },
            { titulo: 'Conta', valor: (c) => [c.conta, c.tipo_conta].filter(Boolean).join(' · ') || '-' }, { titulo: 'Pix', valor: (c) => c.chave_pix || '-' },
          ]} />
      )}
      <CadastroSimples titulo="Histórico de contatos" singular="interação" entidade="EmpresaInteracao" ordem="-data" campos={CAMPOS.empresa_interacoes} fixos={fixos} podeEditar={gerencia}
        colunas={[
          { titulo: 'Data', valor: (i) => dia(i.data) }, { titulo: 'Assunto', valor: (i) => <><b>{i.assunto}</b><p className="text-xs text-slate-500 whitespace-pre-wrap">{i.anotacoes}</p></> },
          { titulo: 'Canal', valor: (i) => CANAIS[i.canal] || i.canal }, { titulo: 'Retorno', valor: (i) => dia(i.retorno_em) }, { titulo: 'Por', valor: (i) => i.autor_nome || '-' },
        ]} />
    </>
  );
}

export default function Empresas() {
  const pode = usePode();
  const { linhas, carregando } = useLista('Empresa', 'nome');
  const { salvar, excluir } = useGravar('Empresa', ['EmpresaContato', 'EmpresaConta', 'EmpresaInteracao']);
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState('');
  const [abertaId, setAbertaId] = useEstadoDaUrl('abrir', null);
  const [editando, setEditando] = useState(null);
  const aberta = linhas.find((e) => e.id === abertaId);
  const gerencia = pode('empresas.manage');

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const numeros = q.replace(/\D/g, '');
    return linhas.filter((e) => (!tipo || (e.tipos || []).includes(tipo)) && (!q
      || [e.nome, e.razao_social, e.email, e.cidade].some((v) => String(v || '').toLowerCase().includes(q))
      || (numeros && String(e.documento || '').replace(/\D/g, '').includes(numeros))));
  }, [linhas, busca, tipo]);

  const gravar = (dados) => {
    if (dados.documento && !documentoValido(dados.documento, dados.classificacao)) {
      throw new Error(`Confira o ${dados.classificacao === 'PF' ? 'CPF' : 'CNPJ'}: o número não é válido.`);
    }
    return salvar({ ...dados, documento: formatarDocumento(dados.documento) || null, tipos: dados.tipos || [] }, editando.id);
  };

  return (
    <PageContainer>
      {aberta ? (
        <Detalhe empresa={aberta} voltar={() => setAbertaId(null)} editar={() => setEditando(aberta)} pode={pode} />
      ) : (
        <>
          <PageHeader icon={Building2} iconClassName="from-sky-700 to-[#1B365D]" title="Fornecedores e Convênios" description="Empresas com que a clínica trabalha. Os dados da sua empresa ficam em Minha Empresa."
            actions={gerencia && <Button onClick={() => setEditando({})}><Plus /> Novo cadastro</Button>} />
          <Painel>
            <div className="p-4 flex flex-wrap gap-3 border-b border-slate-100">
              <Busca valor={busca} mudar={setBusca} rotulo="Buscar por nome, documento, e-mail ou cidade" />
              <select aria-label="Relação com a clínica" value={tipo} onChange={(e) => setTipo(e.target.value)} className={`${CLASSE_CAMPO} sm:w-56`}>
                <option value="">Todas as relações</option>
                {TIPOS_EMPRESA.map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
            <Tabela linhas={filtradas} carregando={carregando} vazio="Nenhuma empresa encontrada." aoAbrir={(e) => setAbertaId(e.id)}
              aoEditar={gerencia ? setEditando : undefined} aoExcluir={gerencia ? (e) => excluir(e, e.nome) : undefined}
              colunas={[
                { titulo: 'Nome', valor: (e) => e.nome }, { titulo: 'Documento', valor: (e) => formatarDocumento(e.documento) || '-' },
                { titulo: 'Relação', valor: (e) => (e.tipos || []).join(', ') || '-' }, { titulo: 'Contato', valor: (e) => e.telefone || e.email || '-' },
                { titulo: 'Cidade', valor: (e) => [e.cidade, e.estado].filter(Boolean).join('/') || '-' },
                { titulo: 'Situação', valor: (e) => <Etiqueta cor={COR_STATUS[e.status]}>{e.status}</Etiqueta> },
              ]} />
          </Painel>
        </>
      )}
      {editando && (
        <FormularioModal titulo={editando.id ? 'Editar cadastro' : 'Novo fornecedor ou convênio'} campos={CAMPOS.empresas} registro={editando}
          aoSalvar={async (d) => gravar(d)} aoFechar={() => setEditando(null)} />
      )}
    </PageContainer>
  );
}
