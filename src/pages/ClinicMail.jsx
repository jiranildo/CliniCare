import React, { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, Mail, MailOpen, Paperclip, PenLine, RefreshCw, Reply, Star, Trash2, Undo2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Abas, Busca, Painel } from '@/components/common/Blocos';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { CorpoDoEmail } from '@/components/mail/CorpoDoEmail';
import { EscreverEmail } from '@/components/mail/EscreverEmail';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';

const PASTAS = { entrada: 'Caixa de entrada', estrela: 'Com estrela', enviados: 'Enviados', todos: 'Todos', lixeira: 'Lixeira' };
const nome = (endereco) => endereco.replace(/\s*<[^>]*>/, '').replace(/^"|"$/g, '') || endereco;
const soEmail = (endereco) => endereco.match(/<([^>]+)>/)?.[1] || endereco.trim();
const quando = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function Mensagem({ id, pasta, voltar, marcar, responder }) {
  const { data: m, isLoading, error } = useQuery({ queryKey: ['mail', 'mensagem', id], queryFn: () => base44.mail('abrir', { id }), staleTime: Infinity });
  const baixar = useMutation({
    mutationFn: async (anexo) => {
      const { dados } = await base44.mail('anexo', { id, anexo: anexo.id });
      const bytes = Uint8Array.from(atob(dados.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      // Sempre como download: anexo nunca abre na origem do sistema.
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      Object.assign(document.createElement('a'), { href: url, download: anexo.nome }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  });
  return (
    <Painel titulo={m?.assunto || 'E-mail'} acoes={<>
      <Button size="sm" variant="outline" onClick={voltar}><ArrowLeft /> Voltar</Button>
      {m && <Button size="sm" onClick={() => responder(m)}><Reply /> Responder</Button>}
      <Button size="sm" variant="outline" onClick={() => marcar(id, 'nao_lido')}><Mail /> Não lido</Button>
      {pasta === 'entrada' && <Button size="sm" variant="outline" onClick={() => marcar(id, 'arquivar')}><Archive /> Arquivar</Button>}
      {pasta === 'lixeira'
        ? <Button size="sm" variant="outline" onClick={() => marcar(id, 'restaurar')}><Undo2 /> Restaurar</Button>
        : <Button size="sm" variant="outline" onClick={() => marcar(id, 'lixeira')}><Trash2 /> Lixeira</Button>}
    </>}>
      <div className="p-5">
        {isLoading && <p className="text-sm text-slate-500">Abrindo...</p>}
        {error && <p role="alert" className="text-sm text-rose-700">{error.message}</p>}
        {m && (
          <>
            <div className="text-sm text-slate-600 mb-4 break-words">
              <p><b className="text-slate-800">{m.de}</b> · {quando(m.data)}</p>
              <p className="text-xs">Para: {m.para}{m.cc && ` · Cópia: ${m.cc}`}</p>
            </div>
            <CorpoDoEmail html={m.html} />
            {m.anexos.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-4">
                {m.anexos.map((a) => (
                  <Button key={a.id} size="sm" variant="outline" disabled={baixar.isPending} onClick={() => baixar.mutate(a)}>
                    <Paperclip /> {a.nome} ({Math.max(1, Math.round(a.tamanho / 1024))} KB)
                  </Button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Painel>
  );
}

function Caixa({ escrever }) {
  const cliente = useQueryClient();
  const [pasta, setPasta] = useState('entrada');
  const [texto, setTexto] = useState('');
  const [busca, setBusca] = useState('');
  const [aberta, setAberta] = useState(null);
  const lista = useInfiniteQuery({
    queryKey: ['mail', 'lista', pasta, busca],
    queryFn: ({ pageParam }) => base44.mail('listar', { pasta, busca, pagina: pageParam }),
    initialPageParam: null,
    getNextPageParam: (ultima) => ultima.proxima || undefined,
  });
  const acao = useMutation({
    mutationFn: (dados) => base44.mail('marcar', dados),
    onSuccess: () => cliente.invalidateQueries({ queryKey: ['mail', 'lista'] }),
  });
  const mensagens = lista.data?.pages.flatMap((p) => p.mensagens) || [];
  const abrir = (m) => {
    setAberta(m.id);
    if (m.naoLido) acao.mutate({ id: m.id, como: 'lido' });
  };
  const marcar = (id, como) => acao.mutate({ id, como }, { onSuccess: () => setAberta(null) });
  const responder = (m) => escrever({
    para: pasta === 'enviados' ? m.para.split(',').map(soEmail).join(', ') : soEmail(m.responderPara),
    assunto: /^(re|res):/i.test(m.assunto) ? m.assunto : `Re: ${m.assunto}`, respondeA: m.id,
  });

  if (aberta) return <Mensagem id={aberta} pasta={pasta} voltar={() => setAberta(null)} marcar={marcar} responder={responder} />;
  return (
    <>
      <Abas abas={PASTAS} ativa={pasta} mudar={setPasta} />
      <Painel>
        <form className="p-4 flex gap-3 border-b border-slate-100" onSubmit={(e) => { e.preventDefault(); setBusca(texto.trim()); }}>
          <Busca valor={texto} mudar={setTexto} rotulo="Buscar no Gmail" />
          <Button type="submit" variant="outline">Buscar</Button>
          <Button type="button" variant="outline" size="icon" aria-label="Atualizar" onClick={() => lista.refetch()}><RefreshCw className={lista.isFetching ? 'animate-spin' : ''} /></Button>
        </form>
        {lista.error && <p role="alert" className="p-5 text-sm text-rose-700">{lista.error.message}</p>}
        {!lista.error && !mensagens.length && <p className="p-10 text-center text-sm text-slate-500">{lista.isLoading ? 'Carregando...' : 'Nenhum e-mail aqui.'}</p>}
        <ul className="divide-y divide-slate-100">
          {mensagens.map((m) => (
            <li key={m.id} className={cn('flex items-center gap-2 px-4 hover:bg-slate-50', m.naoLido ? 'bg-white' : 'bg-slate-50/50')}>
              <button type="button" aria-label={m.estrela ? 'Tirar estrela' : 'Marcar com estrela'} className="p-1.5" onClick={() => acao.mutate({ id: m.id, como: m.estrela ? 'sem_estrela' : 'estrela' })}>
                <Star className={cn('w-4 h-4', m.estrela ? 'fill-amber-400 text-amber-500' : 'text-slate-400')} />
              </button>
              <button type="button" onClick={() => abrir(m)} className="flex-1 min-w-0 py-3 grid grid-cols-[1fr_auto] md:grid-cols-[200px_1fr_auto] gap-x-3 text-left text-sm">
                <span className={cn('truncate', m.naoLido && 'font-bold')}>{nome(pasta === 'enviados' ? m.para : m.de)}</span>
                <span className="truncate col-span-2 md:col-span-1 row-start-2 md:row-start-1 md:col-start-2">
                  <span className={m.naoLido ? 'font-bold' : ''}>{m.assunto}</span> <span className="text-slate-500">{m.resumo}</span>
                </span>
                <span className="text-xs text-slate-500 whitespace-nowrap">{quando(m.data)}</span>
              </button>
            </li>
          ))}
        </ul>
        {lista.hasNextPage && <div className="p-4 text-center"><Button variant="outline" disabled={lista.isFetchingNextPage} onClick={() => lista.fetchNextPage()}>Mostrar mais</Button></div>}
      </Painel>
    </>
  );
}

export default function ClinicMail() {
  const cliente = useQueryClient();
  const [rascunho, setRascunho] = useState(null);
  const situacao = useQuery({ queryKey: ['mail', 'situacao'], queryFn: () => base44.mail('situacao'), retry: false });
  const recarregar = () => cliente.invalidateQueries({ queryKey: ['mail'] });
  const conectar = useMutation({ mutationFn: () => base44.mail('conectar'), onSuccess: ({ url }) => window.location.assign(url) });
  const desconectar = useMutation({ mutationFn: () => base44.mail('desconectar'), onSuccess: () => { cliente.removeQueries({ queryKey: ['mail', 'mensagem'] }); return recarregar(); } });
  const concluir = useMutation({
    mutationFn: (dados) => base44.mail('concluir', dados),
    onSuccess: ({ email }) => { toast({ title: 'Conta conectada', description: email }); return recarregar(); },
  });

  // Volta do Google: o código vale uma vez, então sai da URL antes de qualquer outra coisa.
  const tratado = useRef(false);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (tratado.current || !(p.has('code') || p.has('error'))) return;
    tratado.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    if (p.has('error')) toast({ variant: 'destructive', title: 'Conexão cancelada', description: 'O acesso ao Gmail não foi autorizado.' });
    else concluir.mutate({ codigo: p.get('code'), estado: p.get('state') });
  }, [concluir]);

  const conectado = situacao.data?.conectado;
  return (
    <PageContainer>
      <PageHeader icon={Mail} iconClassName="from-rose-600 to-orange-600" title="Clinic Mail" description={conectado ? situacao.data.email : 'Seu Gmail dentro do CliniCare.'}
        actions={conectado && <>
          <Button variant="outline" disabled={desconectar.isPending} onClick={() => window.confirm('Desconectar sua conta Google do CliniCare?') && desconectar.mutate()}>Desconectar</Button>
          <Button onClick={() => setRascunho({})}><PenLine /> Escrever</Button>
        </>} />
      {conectado ? <Caixa escrever={setRascunho} /> : (
        <Painel>
          <div className="p-10 text-center space-y-4">
            <MailOpen className="w-10 h-10 mx-auto text-slate-400" />
            {situacao.isLoading || concluir.isPending ? <p className="text-sm text-slate-500">Verificando sua conta...</p>
              : situacao.error ? <p role="alert" className="text-sm text-slate-600">{situacao.error.message}</p>
                : <>
                  <p className="text-sm text-slate-600">Conecte a conta Google com o mesmo e-mail do seu login. Só você vê suas mensagens.</p>
                  <Button disabled={conectar.isPending} onClick={() => conectar.mutate()}>Conectar conta Google</Button>
                </>}
          </div>
        </Painel>
      )}
      {rascunho && <EscreverEmail inicial={rascunho} aoFechar={() => setRascunho(null)} aoEnviar={() => cliente.invalidateQueries({ queryKey: ['mail', 'lista'] })} />}
    </PageContainer>
  );
}
