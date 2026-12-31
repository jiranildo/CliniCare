import React, { useState } from 'react';
import { Library, Plus, Stethoscope } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Abas, Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { CadastroSimples } from '@/components/common/CadastroSimples';
import { FormularioModal } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { EditorDePerguntas, EditorDeTexto } from '@/components/especialidades/EditoresDeModelo';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { CORES_ESPECIALIDADE, ehFicha, USOS } from '@/lib/modulos/especialidades';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';

const opcoes = (mapa) => Object.entries(mapa).map(([valor, rotulo]) => ({ valor, rotulo }));
const ATIVO = { nome: 'ativo', rotulo: 'Em uso', tipo: 'sim-nao', padrao: true };
const Situacao = ({ ativo }) => <Etiqueta cor={ativo ? 'verde' : 'cinza'}>{ativo ? 'Em uso' : 'Desativado'}</Etiqueta>;
const CAMPOS = [
  { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
  { nome: 'conselho', rotulo: 'Conselho profissional', dica: 'Ex.: CRO, CRFa, CRM, CRP' },
  { nome: 'cor', rotulo: 'Cor', opcoes: opcoes(CORES_ESPECIALIDADE), padrao: 'azul', obrigatorio: true },
  ATIVO,
  { nome: 'odontograma', rotulo: 'Usa o mapa dos dentes', tipo: 'sim-nao', padrao: false, dica: 'Mostra a aba Dentes no prontuário.' },
];

const CAMPOS_TIPO = [
  { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
  { nome: 'uso', rotulo: 'Onde é usado', opcoes: opcoes(USOS), padrao: 'documento', obrigatorio: true, dica: 'Anamnese e atendimento têm perguntas; documento tem texto. Não muda se já houver modelos.' },
  ATIVO,
  { nome: 'aviso', rotulo: 'Aviso ao emitir', largo: true, quando: (d) => d.uso === 'documento', dica: 'Aparece para o profissional antes de emitir. Não sai impresso.' },
];

function Modelos({ podeEditar }) {
  const { linhas: especialidades } = useLista('Especialidade', 'nome');
  const { linhas, carregando } = useLista('ModeloClinico', 'nome');
  const { linhas: tipos } = useLista('TipoModelo', 'nome');
  const { salvar, excluir, atualizar } = useGravar('ModeloClinico', ['TipoModelo']);
  const [incluindo, setIncluindo] = useState(false);
  const [tipo, setTipo] = useState('');
  const [especialidade, setEspecialidade] = useState('');
  const [editando, setEditando] = useState(null);
  const tipoDe = (id) => tipos.find((t) => t.id === id);
  const usoDe = (d) => tipoDe(d.tipo_id)?.uso;
  const tiposEmUso = tipos.filter((t) => t.ativo || t.id === editando?.tipo_id);
  const visiveis = linhas.filter((m) => (!tipo || m.tipo_id === tipo) && (!especialidade || !m.especialidades?.length || m.especialidades.includes(especialidade)));
  const classe = 'px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white';

  const campos = [
    { nome: 'nome', rotulo: 'Nome do modelo', obrigatorio: true, largo: true },
    { nome: 'tipo_id', rotulo: 'Tipo', opcoes: tiposEmUso.map((t) => ({ valor: t.id, rotulo: t.nome })), padrao: tiposEmUso[0]?.id, obrigatorio: true, dica: 'Para criar outro, use a aba Tipos.' },
    ATIVO,
    { nome: 'especialidades', rotulo: 'Especialidades', tipo: 'marcacoes', padrao: [], dica: 'Nenhuma marcada = vale para todas.',
      opcoes: especialidades.filter((e) => e.ativo || editando?.especialidades?.includes(e.id)).map((e) => ({ valor: e.id, rotulo: e.nome })) },
    { nome: 'referencia', rotulo: 'Base normativa', largo: true, dica: 'Norma do conselho ou prática em que o modelo se baseia. Não sai impressa.' },
    { nome: 'campos', rotulo: 'Perguntas', Componente: EditorDePerguntas, padrao: [], quando: (d) => ehFicha(usoDe(d)), dica: 'Mudanças valem para os próximos registros. Os já feitos não mudam.' },
    { nome: 'conteudo', rotulo: 'Texto', Componente: EditorDeTexto, quando: (d) => usoDe(d) === 'documento', dica: 'O profissional ainda pode ajustar o texto antes de emitir.' },
  ];
  const incluirPadrao = async () => {
    if (!window.confirm('Incluir os modelos padrão que faltam para as especialidades em uso? Os que você já tem não mudam; os padrão que você excluiu ou renomeou voltam.')) return;
    setIncluindo(true);
    try {
      const n = await base44.incluirModelosPadrao();
      await atualizar();
      toast({ title: n ? `${n} modelo(s) incluído(s)` : 'Você já tem todos os modelos padrão' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Não foi possível incluir', description: e.message });
    } finally {
      setIncluindo(false);
    }
  };
  const gravar = async (dados) => {
    const perguntas = (dados.campos || []).map((c) => (c.tipo === 'opcoes' ? { ...c, opcoes: (c.opcoes || []).map((o) => o.trim()).filter(Boolean) } : c));
    if (ehFicha(usoDe(dados)) && !perguntas.length) throw new Error('Inclua ao menos uma pergunta.');
    await salvar({ ...dados, campos: perguntas }, editando.id);
  };

  return (
    <Painel titulo="Modelos" acoes={(
      <>
        <select aria-label="Filtrar por tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={classe}>
          <option value="">Todos os tipos</option>
          {tipos.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
        </select>
        <select aria-label="Filtrar por especialidade" value={especialidade} onChange={(e) => setEspecialidade(e.target.value)} className={classe}>
          <option value="">Todas as especialidades</option>
          {especialidades.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </select>
        {podeEditar && <Button size="sm" variant="outline" disabled={incluindo} onClick={incluirPadrao}><Library /> {incluindo ? 'Incluindo...' : 'Incluir modelos padrão'}</Button>}
        {podeEditar && <Button size="sm" onClick={() => setEditando({})}><Plus /> Novo modelo</Button>}
      </>
    )}>
      <Tabela linhas={visiveis} carregando={carregando} colunas={[
        { titulo: 'Modelo', valor: (m) => <><span className="font-semibold text-slate-800">{m.nome}</span>{m.referencia && <span className="block text-xs text-slate-500 max-w-md">{m.referencia}</span>}</> },
        { titulo: 'Tipo', valor: (m) => tipoDe(m.tipo_id)?.nome || '-' },
        { titulo: 'Especialidades', valor: (m) => (m.especialidades?.length
          ? <span className="flex flex-wrap gap-1">{especialidades.filter((e) => m.especialidades.includes(e.id)).map((e) => <Etiqueta key={e.id} cor={e.cor}>{e.nome}</Etiqueta>)}</span>
          : 'Todas') },
        { titulo: 'Situação', valor: (m) => <Situacao ativo={m.ativo} /> },
      ]} aoEditar={podeEditar ? setEditando : undefined} aoExcluir={podeEditar ? (m) => excluir(m, `o modelo ${m.nome}`) : undefined} />
      {editando && <FormularioModal titulo={editando.id ? 'Editar modelo' : 'Novo modelo'} campos={campos} registro={editando} aoSalvar={gravar} aoFechar={() => setEditando(null)} />}
    </Painel>
  );
}

/** Especialidades da empresa e os modelos que cada uma usa no prontuário. */
export default function Especialidades() {
  const podeEditar = usePode()('especialidades.manage');
  const [aba, setAba] = useState('especialidades');
  return (
    <PageContainer>
      <PageHeader icon={Stethoscope} iconClassName="from-teal-600 to-[#1B365D]" title="Especialidades"
        description="Fichas, receitas, atestados, pareceres e relatórios que cada especialidade encontra no prontuário." />
      <Abas abas={{ especialidades: 'Especialidades', tipos: 'Tipos', modelos: 'Modelos' }} ativa={aba} mudar={setAba} />
      {aba === 'modelos' && <Modelos podeEditar={podeEditar} />}
      {aba === 'tipos' && (
        <CadastroSimples titulo="Tipos de modelo" singular="tipo" entidade="TipoModelo" ordem="nome" campos={CAMPOS_TIPO} podeEditar={podeEditar} colunas={[
          { titulo: 'Tipo', valor: (t) => <span className="font-semibold text-slate-800">{t.nome}</span> },
          { titulo: 'Onde é usado', valor: (t) => USOS[t.uso] },
          { titulo: 'Situação', valor: (t) => <Situacao ativo={t.ativo} /> },
        ]} />
      )}
      {aba === 'especialidades' && (
        <CadastroSimples titulo="Especialidades" singular="especialidade" entidade="Especialidade" ordem="nome" campos={CAMPOS} podeEditar={podeEditar} colunas={[
          { titulo: 'Especialidade', valor: (e) => <Etiqueta cor={e.cor}>{e.nome}</Etiqueta> },
          { titulo: 'Conselho', valor: (e) => e.conselho || '-' },
          { titulo: 'Mapa dos dentes', valor: (e) => (e.odontograma ? 'Sim' : '-') },
          { titulo: 'Situação', valor: (e) => <Situacao ativo={e.ativo} /> },
        ]} />
      )}
    </PageContainer>
  );
}
