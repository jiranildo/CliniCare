import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, LifeBuoy, Plus } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Busca, Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { CLASSE_CAMPO, FormularioModal } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { CAMPOS } from '@/lib/modulos/campos';
import { CATEGORIAS, formatarNumero, prazoDoChamado, PRIORIDADES, STATUS, TIPOS } from '@/lib/modulos/chamados';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';
import { useEstadoDaUrl } from '@/lib/use-busca-da-url';

const COR_STATUS = { aberto: 'azul', em_atendimento: 'amarelo', aguardando_solicitante: 'cinza', resolvido: 'verde', encerrado: 'cinza' };
const COR_PRIORIDADE = { critica: 'vermelho', alta: 'amarelo', media: 'azul', baixa: 'cinza' };
const COR_PRAZO = { estourado: 'vermelho', risco: 'amarelo', no_prazo: 'verde', cumprido: 'verde', pausado: 'cinza' };
const Prazo = ({ chamado }) => {
  const p = prazoDoChamado(chamado);
  return <Etiqueta cor={COR_PRAZO[p.estado]}>{p.texto}</Etiqueta>;
};
const CAMPO_SOLUCAO = [{ nome: 'solucao', rotulo: 'Solução aplicada', tipo: 'texto-longo', obrigatorio: true }];
const CAMPOS_NOTA = [
  { nome: 'nota', rotulo: 'Nota do atendimento', opcoes: [5, 4, 3, 2, 1].map((n) => ({ valor: n, rotulo: `${n} de 5` })), padrao: 5, tipo: 'numero', obrigatorio: true },
  { nome: 'nota_comentario', rotulo: 'Comentário', tipo: 'texto-longo' },
];

function Detalhe({ chamado, voltar, atende, eu }) {
  const { salvar, atualizar } = useGravar('Chamado', ['ChamadoEvento']);
  const { linhas: eventos } = useLista('ChamadoEvento', 'created_at', { filtro: { chamado_id: chamado.id } });
  const { data: atendentes = [] } = useQuery({ queryKey: ['atendentes'], queryFn: base44.chamados.listarAtendentes, enabled: atende });
  const [texto, setTexto] = useState('');
  const [interno, setInterno] = useState(false);
  const [modal, setModal] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const aberto = !['resolvido', 'encerrado'].includes(chamado.status);
  const meu = chamado.aberto_por === eu?.id;

  const executar = async (acao) => {
    setOcupado(true);
    try { await acao(); } catch (e) {
      toast({ variant: 'destructive', title: 'Não foi possível atualizar o chamado', description: e.message });
    } finally { setOcupado(false); }
  };
  const mudar = (dados) => executar(() => salvar(dados, chamado.id));
  const comentar = (e) => {
    e.preventDefault();
    executar(async () => {
      await base44.entities.ChamadoEvento.create({ chamado_id: chamado.id, texto: texto.trim(), interno });
      setTexto('');
      await atualizar();
    });
  };

  return (
    <>
      <PageHeader icon={LifeBuoy} iconClassName="from-sky-600 to-blue-700" title={`${formatarNumero(chamado.numero)} ${chamado.titulo}`}
        description={`Aberto por ${chamado.aberto_por_nome || 'usuário removido'} em ${new Date(chamado.created_at).toLocaleString('pt-BR')}`}
        actions={<Button variant="outline" onClick={voltar}><ArrowLeft /> Voltar à lista</Button>} />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Painel titulo="Descrição"><p className="p-5 text-sm text-slate-700 whitespace-pre-wrap break-words">{chamado.descricao}</p></Painel>
          {chamado.solucao && <Painel titulo="Solução"><p className="p-5 text-sm text-slate-700 whitespace-pre-wrap break-words">{chamado.solucao}</p></Painel>}
          <Painel titulo="Conversa e histórico">
            <ol className="p-5 space-y-4">
              {eventos.map((e) => (
                <li key={e.id} className={e.tipo === 'comentario' ? `rounded-xl border p-3 ${e.interno ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200'}` : 'text-xs text-slate-500'}>
                  <p className="text-xs text-slate-500">
                    <b className="text-slate-700">{e.autor_nome || 'Sistema'}</b> · {new Date(e.created_at).toLocaleString('pt-BR')}{e.interno && ' · nota interna'}
                  </p>
                  <p className={e.tipo === 'comentario' ? 'text-sm text-slate-800 mt-1 whitespace-pre-wrap break-words' : ''}>{e.texto}</p>
                </li>
              ))}
            </ol>
            {chamado.status !== 'encerrado' && (
              <form onSubmit={comentar} className="p-5 border-t border-slate-100 space-y-3">
                <textarea aria-label="Mensagem" required rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva uma mensagem" className={CLASSE_CAMPO} />
                <div className="flex items-center justify-between gap-3">
                  {atende ? (
                    <label className="text-sm text-slate-600 flex items-center gap-2">
                      <input type="checkbox" checked={interno} onChange={(e) => setInterno(e.target.checked)} /> Nota interna (quem abriu não vê)
                    </label>
                  ) : <span />}
                  <Button type="submit" disabled={ocupado || !texto.trim()}>Enviar</Button>
                </div>
              </form>
            )}
          </Painel>
        </div>
        <Painel titulo="Atendimento">
          <div className="p-5 space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Etiqueta cor={COR_STATUS[chamado.status]}>{STATUS[chamado.status]}</Etiqueta>
              <Etiqueta cor={COR_PRIORIDADE[chamado.prioridade]}>Prioridade {PRIORIDADES[chamado.prioridade]?.toLowerCase()}</Etiqueta>
              <Prazo chamado={chamado} />
            </div>
            <p className="text-slate-600">{TIPOS[chamado.tipo]} · {CATEGORIAS[chamado.categoria] || chamado.categoria}</p>
            {atende && aberto ? (
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Responsável</span>
                <select disabled={ocupado} value={chamado.responsavel_id || ''} onChange={(e) => mudar({ responsavel_id: e.target.value || null })} className={CLASSE_CAMPO}>
                  <option value="">Sem responsável</option>
                  {atendentes.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
                </select>
              </label>
            ) : <p className="text-slate-600">Responsável: {chamado.responsavel_nome || 'ainda não definido'}</p>}
            {chamado.nota && <p className="text-slate-600">Avaliação: {chamado.nota} de 5 {chamado.nota_comentario && `· ${chamado.nota_comentario}`}</p>}
            <div className="flex flex-col gap-2">
              {atende && chamado.status === 'em_atendimento' && <Button variant="outline" disabled={ocupado} onClick={() => mudar({ status: 'aguardando_solicitante' })}>Aguardar quem abriu</Button>}
              {atende && chamado.status === 'aguardando_solicitante' && <Button variant="outline" disabled={ocupado} onClick={() => mudar({ status: 'em_atendimento' })}>Retomar atendimento</Button>}
              {atende && aberto && <Button disabled={ocupado} onClick={() => setModal('resolver')}>Resolver</Button>}
              {chamado.status === 'resolvido' && meu && <Button disabled={ocupado} onClick={() => setModal('avaliar')}>Confirmar solução e encerrar</Button>}
              {chamado.status === 'resolvido' && atende && !meu && <Button variant="outline" disabled={ocupado} onClick={() => mudar({ status: 'encerrado' })}>Encerrar</Button>}
              {(chamado.status === 'resolvido' && (meu || atende)) && <Button variant="outline" disabled={ocupado} onClick={() => mudar({ status: 'aberto' })}>Não resolveu, reabrir</Button>}
            </div>
          </div>
        </Painel>
      </div>
      {modal === 'resolver' && <FormularioModal titulo="Resolver chamado" campos={CAMPO_SOLUCAO} registro={{ solucao: chamado.solucao }} textoSalvar="Resolver"
        aoSalvar={(d) => salvar({ ...d, status: 'resolvido' }, chamado.id)} aoFechar={() => setModal(null)} />}
      {modal === 'avaliar' && <FormularioModal titulo="Encerrar chamado" campos={CAMPOS_NOTA} textoSalvar="Encerrar"
        aoSalvar={(d) => salvar({ ...d, status: 'encerrado' }, chamado.id)} aoFechar={() => setModal(null)} />}
    </>
  );
}

export default function Chamados() {
  const pode = usePode();
  const { user } = useAuth();
  const atende = pode('chamados.atender');
  const { linhas, carregando } = useLista('Chamado', '-created_at');
  const { salvar } = useGravar('Chamado', ['ChamadoEvento']);
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState('pendentes');
  const [abertoId, setAbertoId] = useEstadoDaUrl('abrir', null);
  const [novo, setNovo] = useState(false);
  const aberto = linhas.find((c) => c.id === abertoId);
  const q = busca.trim().toLowerCase();
  const filtrados = linhas.filter((c) =>
    (status === 'todos' || (status === 'pendentes' ? !['resolvido', 'encerrado'].includes(c.status) : c.status === status))
    && (!q || `${formatarNumero(c.numero)} ${c.titulo} ${c.aberto_por_nome || ''}`.toLowerCase().includes(q)));

  return (
    <PageContainer>
      {aberto ? <Detalhe chamado={aberto} voltar={() => setAbertoId(null)} atende={atende} eu={user} /> : (
        <>
          <PageHeader icon={LifeBuoy} iconClassName="from-sky-600 to-blue-700" title="Chamados"
            description={atende ? 'Pedidos e problemas de toda a equipe.' : 'Seus pedidos e problemas em andamento.'}
            actions={<Button onClick={() => setNovo(true)}><Plus /> Abrir chamado</Button>} />
          <Painel>
            <div className="p-4 flex flex-wrap gap-3 border-b border-slate-100">
              <Busca valor={busca} mudar={setBusca} rotulo="Buscar por número, título ou pessoa" />
              <select aria-label="Situação" value={status} onChange={(e) => setStatus(e.target.value)} className={`${CLASSE_CAMPO} sm:w-56`}>
                <option value="pendentes">Pendentes</option>
                <option value="todos">Todos</option>
                {Object.entries(STATUS).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
              </select>
            </div>
            <Tabela linhas={filtrados} carregando={carregando} vazio="Nenhum chamado nesta situação." aoAbrir={(c) => setAbertoId(c.id)}
              colunas={[
                { titulo: 'Chamado', valor: (c) => `${formatarNumero(c.numero)} ${c.titulo}` }, { titulo: 'Aberto por', valor: (c) => c.aberto_por_nome || '-' },
                { titulo: 'Prioridade', valor: (c) => <Etiqueta cor={COR_PRIORIDADE[c.prioridade]}>{PRIORIDADES[c.prioridade]}</Etiqueta> },
                { titulo: 'Situação', valor: (c) => <Etiqueta cor={COR_STATUS[c.status]}>{STATUS[c.status]}</Etiqueta> },
                { titulo: 'Responsável', valor: (c) => c.responsavel_nome || '-' }, { titulo: 'Prazo', valor: (c) => <Prazo chamado={c} /> },
              ]} />
          </Painel>
        </>
      )}
      {novo && <FormularioModal titulo="Abrir chamado" campos={CAMPOS.chamados} textoSalvar="Abrir chamado" aoFechar={() => setNovo(false)}
        aoSalvar={async (d) => setAbertoId((await salvar(d)).id)} />}
    </PageContainer>
  );
}
