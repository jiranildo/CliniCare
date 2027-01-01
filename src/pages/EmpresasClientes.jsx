import React, { useState } from 'react';
import { Building } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { GestaoAssinatura } from '@/components/plataforma/GestaoAssinatura';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { FormularioModal } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { diasAte, paraData, vencida } from '@/lib/datas';
import { moeda } from '@/lib/modulos/financas';
import { CAMPOS } from '@/lib/modulos/campos';
import { conferirDocumento, situacaoDaAssinatura, temAcesso } from '@/lib/modulos/empresas';

// O que o administrador também altera em Minha Empresa.
const CADASTRO = CAMPOS.clinicas.filter((c) => !['nome', 'razao_social', 'documento', 'chave_pix'].includes(c.nome));
const CAMPOS_EMPRESA = [
  { nome: 'nome', rotulo: 'Nome da empresa', obrigatorio: true, largo: true },
  { nome: 'razao_social', rotulo: 'Razão social', obrigatorio: true },
  { nome: 'documento', rotulo: 'CNPJ ou CPF', obrigatorio: true },
  ...CAMPOS.assinaturas,
  ...CADASTRO.map((c) => ({ ...c, soEdicao: true })),
  { nome: 'motivo', rotulo: 'Motivo da alteração', tipo: 'texto-longo', soEdicao: true, dica: 'Obrigatório se mudar nome, razão social, CNPJ ou assinatura. Fica no histórico interno; a empresa não vê.' },
  { nome: 'admin_nome', rotulo: 'Nome do administrador', obrigatorio: true, soNovo: true },
  { nome: 'admin_email', rotulo: 'E-mail do administrador', tipo: 'email', obrigatorio: true, soNovo: true },
  { nome: 'admin_senha', rotulo: 'Senha provisória', tipo: 'senha', soNovo: true, minimo: 8, obrigatorio: true, dica: 'Mínimo de 8 caracteres. O administrador troca no primeiro acesso.' },
];

/** Empresas que usam o CliniCare. Só o Super Admin da Administradora abre; o banco confere. */
export default function EmpresasClientes() {
  const cliente = useQueryClient();
  // Empresa nova não se cria de dentro de outra.
  const emSuporte = useAuth().user?.empresa?.suporte;
  const { data: linhas = [], isLoading, error } = useQuery({ queryKey: ['EmpresasClientes'], queryFn: base44.plataforma.listar });
  // null = fechado; {} = empresa nova
  const [editando, setEditando] = useState(null);
  // Empresa aberta em Gerenciar: fica no endereço para o painel poder apontar para ela.
  const [parametros, setParametros] = useSearchParams();
  const aberta = linhas.find((e) => e.id === parametros.get('empresa') && !e.administradora);
  const [erro, setErro] = useState('');
  const [verArquivadas, setVerArquivadas] = useState(false);
  const arquivadas = linhas.filter((e) => e.status === 'arquivada').length;
  const alterar = (e) => setEditando({ ...e, ...e.cadastro });
  const atualizar = () => Promise.all(['EmpresasClientes', 'AssinaturaDetalhe', 'PainelAssinaturas'].map((k) => cliente.invalidateQueries({ queryKey: [k] })));

  const tentar = async (acao) => {
    setErro('');
    try {
      await acao();
    } catch (e) {
      setErro(e.message || 'Não foi possível concluir.');
    }
  };
  const entrar = (e) => tentar(async () => {
    await base44.plataforma.entrar(e.id);
    window.location.assign('/');
  });
  const salvar = async ({ admin_nome, admin_email, admin_senha, ...dados }) => {
    dados.documento = conferirDocumento(dados.documento);
    if (dados.fim < dados.inicio) throw new Error('O fim da validade precisa ser depois do início.');
    if (vencida(dados.fim) && dados.fim !== editando.fim && !window.confirm('A validade já passou: a empresa ficará bloqueada. Salvar mesmo assim?')) throw new Error('Informe o novo fim da validade.');
    if (editando.id) {
      // Só o que mudou, para não desfazer o que o administrador da empresa alterou nesse meio-tempo.
      for (const { nome } of CADASTRO) if ((dados[nome] ?? null) === (editando[nome] ?? null)) delete dados[nome];
      await base44.plataforma.salvarEmpresa(editando.id, dados);
    } else {
      try {
        await base44.plataforma.criarEmpresa(dados, { nome: admin_nome, email: admin_email, senha: admin_senha });
      } catch (e) {
        throw new Error(`Nada foi criado. ${e.message}`);
      }
    }
    await atualizar();
  };

  const colunas = [
    { titulo: 'Empresa', valor: (e) => <span className="font-semibold text-slate-800">{e.nome}</span> },
    { titulo: 'CNPJ ou CPF', valor: (e) => e.documento || '-' },
    { titulo: 'Administradores', valor: (e) => e.administradores || 'Nenhum' },
    { titulo: 'Plano', valor: (e) => e.plano || '-' },
    { titulo: 'Validade', valor: (e) => {
      if (!e.fim) return '-';
      const s = situacaoDaAssinatura(diasAte(e.fim));
      return <span className="flex flex-wrap items-center gap-2">{paraData(e.fim).toLocaleDateString('pt-BR')} <Etiqueta cor={s.cor}>{s.texto}</Etiqueta>{e.cancelada_em && <Etiqueta>Não renova</Etiqueta>}</span>;
    } },
    { titulo: 'Em atraso', valor: (e) => (Number(e.em_atraso) > 0 ? <span className="font-semibold text-rose-700">{moeda(e.em_atraso)}</span> : '-'), direita: true },
    { titulo: 'Usuários ativos', valor: (e) => `${e.usuarios}${e.limite_usuarios ? ` de ${e.limite_usuarios}` : ''}`, direita: true },
    { titulo: 'Situação', valor: (e) => (e.administradora
      ? <Etiqueta cor="azul">Administradora</Etiqueta>
      : <Etiqueta cor={temAcesso(e) ? 'verde' : 'vermelho'}>
        {e.status === 'arquivada' ? 'Arquivada' : e.status === 'suspensa' ? 'Suspensa' : temAcesso(e) ? 'Ativa' : e.fim ? 'Bloqueada' : 'Bloqueada: sem assinatura'}
      </Etiqueta>) },
  ];

  return (
    <PageContainer>
      <PageHeader icon={Building} iconClassName="from-amber-600 to-[#1B365D]" title="Empresas Clientes"
        description="Empresas que usam o CliniCare. Entre em uma para dar suporte: a entrada fica registrada na auditoria dela."
        actions={!emSuporte && <Button onClick={() => setEditando({})}>Nova empresa</Button>} />
      {(erro || error) && <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{erro || error.message}</p>}
      {aberta ? <GestaoAssinatura empresa={aberta} aoVoltar={() => setParametros({})} aoEditar={() => alterar(aberta)} /> : (
      <Painel titulo={verArquivadas ? 'Arquivadas' : 'Em atividade'} acoes={(arquivadas > 0 || verArquivadas) && (
        <Button size="sm" variant="outline" onClick={() => setVerArquivadas(!verArquivadas)}>{verArquivadas ? 'Ver em atividade' : `Ver arquivadas (${arquivadas})`}</Button>
      )}>
        <Tabela colunas={colunas} linhas={linhas.filter((e) => (e.status === 'arquivada') === verArquivadas)} carregando={isLoading} acoes={(e) => !e.administradora && (
          <>
            <Button size="sm" onClick={() => entrar(e)}>Entrar</Button>
            <Button size="sm" variant="outline" onClick={() => alterar(e)}>Alterar</Button>
            <Button size="sm" variant="outline" onClick={() => setParametros({ empresa: e.id })}>Gerenciar</Button>
          </>
        )} />
      </Painel>
      )}
      {editando && (
        <FormularioModal titulo={editando.id ? `Alterar ${editando.nome}` : 'Nova empresa'} campos={CAMPOS_EMPRESA.filter((c) => editando.id || !c.soEdicao)} registro={editando} aoSalvar={salvar}
          aoFechar={() => setEditando(null)} textoSalvar={editando.id ? 'Salvar' : 'Criar empresa'} />
      )}
    </PageContainer>
  );
}
