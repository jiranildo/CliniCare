import React, { useState } from 'react';
import { Heart, MessageCircle, Pin, Plus, Radio, Trash2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Painel } from '@/components/common/Blocos';
import { CLASSE_CAMPO, FormularioModal } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { CAMPOS } from '@/lib/modulos/campos';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';

function Publicacao({ p, curtidas, comentarios, eu, pode, editar }) {
  const post = useGravar('Publicacao', ['PublicacaoCurtida', 'PublicacaoComentario']);
  const comentario = useGravar('PublicacaoComentario');
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const minha = curtidas.find((c) => c.autor_id === eu?.id);
  const modera = pode('social.moderar');
  const autor = p.autor_id === eu?.id && pode('social.post');

  const executar = async (acao) => {
    setOcupado(true);
    try { await acao(); } catch (e) {
      toast({ variant: 'destructive', title: 'Não foi possível concluir', description: e.message });
    } finally { setOcupado(false); }
  };
  const curtir = () => executar(async () => {
    if (minha) await base44.entities.PublicacaoCurtida.delete(minha.id);
    else await base44.entities.PublicacaoCurtida.create({ publicacao_id: p.id });
    await post.atualizar();
  });
  const comentar = (e) => {
    e.preventDefault();
    executar(async () => {
      await comentario.salvar({ publicacao_id: p.id, texto: texto.trim() });
      setTexto('');
    });
  };

  return (
    <Painel>
      <article className="p-5 space-y-3">
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-slate-800">{p.autor_nome || 'Usuário removido'} {p.fixada && <Etiqueta cor="amarelo">Fixada</Etiqueta>}</p>
            <p className="text-xs text-slate-500">{new Date(p.created_at).toLocaleString('pt-BR')}</p>
          </div>
          <div className="flex gap-1">
            {modera && <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => executar(() => post.salvar({ fixada: !p.fixada }, p.id))}><Pin /> {p.fixada ? 'Desafixar' : 'Fixar'}</Button>}
            {(modera || (autor && !p.fixada)) && <Button size="sm" variant="ghost" onClick={editar}>Editar</Button>}
            {(modera || autor) && <Button size="sm" variant="ghost" aria-label="Excluir publicação" onClick={() => post.excluir(p, 'a publicação')}><Trash2 /></Button>}
          </div>
        </header>
        {p.titulo && <h2 className="font-bold text-slate-900">{p.titulo}</h2>}
        <p className="text-sm text-slate-700 whitespace-pre-wrap break-words">{p.texto}</p>
        <footer className="flex gap-2 border-t border-slate-100 pt-3">
          <Button size="sm" variant="ghost" aria-pressed={Boolean(minha)} disabled={ocupado} onClick={curtir} title={curtidas.map((c) => c.autor_nome).join(', ')}>
            <Heart className={minha ? 'fill-rose-500 text-rose-500' : ''} /> {curtidas.length} {curtidas.length === 1 ? 'curtida' : 'curtidas'}
          </Button>
          <Button size="sm" variant="ghost" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
            <MessageCircle /> {comentarios.length} {comentarios.length === 1 ? 'comentário' : 'comentários'}
          </Button>
        </footer>
        {aberto && (
          <div className="space-y-3">
            {comentarios.map((c) => (
              <div key={c.id} className="bg-slate-50 rounded-xl p-3 flex justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500"><b className="text-slate-700">{c.autor_nome || 'Usuário removido'}</b> · {new Date(c.created_at).toLocaleString('pt-BR')}</p>
                  <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">{c.texto}</p>
                </div>
                {(modera || c.autor_id === eu?.id) && <Button size="icon" variant="ghost" aria-label="Excluir comentário" onClick={() => comentario.excluir(c, 'o comentário')}><Trash2 /></Button>}
              </div>
            ))}
            <form onSubmit={comentar} className="flex gap-2">
              <input aria-label="Comentário" required maxLength={2000} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva um comentário" className={CLASSE_CAMPO} />
              <Button type="submit" disabled={ocupado || !texto.trim()}>Comentar</Button>
            </form>
          </div>
        )}
      </article>
    </Painel>
  );
}

export default function ClinicSocial() {
  const pode = usePode();
  const { user } = useAuth();
  const { linhas, carregando } = useLista('Publicacao', '-created_at');
  const { linhas: curtidas } = useLista('PublicacaoCurtida', 'created_at');
  const { linhas: comentarios } = useLista('PublicacaoComentario', 'created_at');
  const { salvar } = useGravar('Publicacao');
  const [editando, setEditando] = useState(null);
  const [limite, setLimite] = useState(20);
  const ordenadas = [...linhas].sort((a, b) => Number(b.fixada) - Number(a.fixada));

  return (
    <PageContainer>
      <PageHeader icon={Radio} iconClassName="from-violet-600 to-indigo-700" title="Clinic Social" description="Novidades e recados da equipe."
        actions={pode('social.post', 'social.moderar') && <Button onClick={() => setEditando({})}><Plus /> Publicar</Button>} />
      {!linhas.length && <Painel><p className="p-10 text-center text-sm text-slate-500">{carregando ? 'Carregando...' : 'Nenhuma publicação ainda.'}</p></Painel>}
      {ordenadas.slice(0, limite).map((p) => (
        <Publicacao key={p.id} p={p} eu={user} pode={pode} editar={() => setEditando(p)}
          curtidas={curtidas.filter((c) => c.publicacao_id === p.id)} comentarios={comentarios.filter((c) => c.publicacao_id === p.id)} />
      ))}
      {ordenadas.length > limite && <Button variant="outline" onClick={() => setLimite(limite + 20)}>Mostrar mais</Button>}
      {editando && (
        <FormularioModal titulo={editando.id ? 'Editar publicação' : 'Nova publicação'} campos={CAMPOS.publicacoes} registro={editando} textoSalvar="Publicar"
          aoSalvar={(d) => salvar(d, editando.id)} aoFechar={() => setEditando(null)}>
          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">Toda a equipe vê o mural. Não publique dados de pacientes.</p>
        </FormularioModal>
      )}
    </PageContainer>
  );
}
