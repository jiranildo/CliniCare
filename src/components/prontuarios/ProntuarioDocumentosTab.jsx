import React, { useRef, useState } from 'react';
import { FileCheck2, FileText, PenLine, Pill, Plus, Printer } from 'lucide-react';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { CLASSE_CAMPO, FormularioModal } from '@/components/common/FormularioModal';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/ui/button';
import { base44 } from '@/api/base44Client';
import { toast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { ComplementoGravado } from '@/components/atendimento/GravadorRelato';
import { AssinarDocumento } from '@/components/prontuarios/AssinarDocumento';
import { PaletaFonetica } from '@/components/especialidades/CampoFonetico';
import { NovaReceita } from '@/components/prontuarios/NovaReceita';
import { validarAssinado } from '@/lib/arquivos';
import { hojeISO } from '@/lib/datas';
import { relatorioDoPeriodo } from '@/lib/modulos/atendimento';
import { modelosDoUso, modelosPara, preencher, valoresDasVariaveis } from '@/lib/modulos/especialidades';
import { imprimirDocumento } from '@/lib/modulos/imprimir-documento';
import { nomeSocial } from '@/lib/modulos/nome-paciente';
import { tipoReceita } from '@/lib/modulos/receita';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';
import { isAdminRole } from '@/lib/rbac/access-control';

const MOTIVO = [{ nome: 'cancelado_motivo', rotulo: 'Motivo do cancelamento', tipo: 'texto-longo', obrigatorio: true, dica: 'O documento continua guardado, marcado como cancelado.' }];

const PERIODO = [
  { nome: 'de', rotulo: 'De', tipo: 'data', obrigatorio: true },
  { nome: 'ate', rotulo: 'Até', tipo: 'data', obrigatorio: true, padrao: 'hoje' },
];
const TRECHOS = { queixa: 'Queixa', evolucao: 'Descrição', conduta: 'Conduta' };

/** `evolucao`: atendimento de onde vêm os textos. `inicial`: documento já começado (relatório do período). */
function NovoDocumento({ paciente, evolucao, inicial, aoEmitir, aoFechar }) {
  const { user } = useAuth();
  const { linhas } = useLista('ModeloClinico', 'nome');
  const { linhas: empresas } = useLista('Clinica', 'nome');
  const { linhas: todosOsTipos } = useLista('TipoModelo', 'nome');
  const tipos = todosOsTipos.filter((t) => t.uso === 'documento' && t.ativo !== false);
  const modelos = modelosPara(modelosDoUso(linhas, tipos, 'documento'), user?.especialidades);
  const [dados, setDados] = useState({ modelo: '', tipo: '', titulo: '', conteudo: '', ...inicial });
  const [noPortal, setNoPortal] = useState(false);
  const [nomeCivil, setNomeCivil] = useState(true);
  const texto = useRef(null);
  const trechos = Object.entries(TRECHOS).filter(([c]) => evolucao?.[c]?.trim());
  const [preenchido, setPreenchido] = useState('');
  const [estado, setEstado] = useState({ enviando: false, erro: '' });
  const mudar = (campo) => (e) => setDados((d) => ({ ...d, [campo]: e.target.value }));
  const registro = user?.registro_profissional || user?.registro_conselho;

  const escolher = (id) => {
    if (dados.conteudo !== preenchido && !window.confirm('Trocar o modelo descarta o que você escreveu. Continuar?')) return;
    const modelo = modelos.find((m) => m.id === id);
    const conteudo = modelo ? preencher(modelo.conteudo, valoresDasVariaveis({ paciente, profissional: user, empresa: empresas[0], evolucao })) : '';
    setPreenchido(conteudo);
    setDados({ modelo: id, tipo: tipos.find((t) => t.id === modelo?.tipo_id)?.nome || dados.tipo, titulo: modelo?.nome || '', conteudo });
  };
  const emitir = async (e) => {
    e.preventDefault();
    setEstado({ enviando: true, erro: '' });
    try {
      await aoEmitir({ paciente_id: paciente.id, tipo: dados.tipo, titulo: dados.titulo, conteudo: dados.conteudo,
        evolucao_id: evolucao?.id || null, liberado_em: noPortal ? new Date().toISOString() : null,
        ...(nomeSocial(paciente) && { mostrar_nome_civil: nomeCivil }) });
      aoFechar();
    } catch (err) {
      setEstado({ enviando: false, erro: err.message || 'Não foi possível emitir.' });
    }
  };
  /** Copia do atendimento para onde está o cursor. */
  const inserir = (campo) => {
    const { selectionStart: de, selectionEnd: ate } = texto.current;
    setDados((d) => ({ ...d, conteudo: d.conteudo.slice(0, de) + evolucao[campo].trim() + d.conteudo.slice(ate) }));
    texto.current.focus();
  };
  const ditado = (texto_) => {
    const { selectionStart: de, selectionEnd: ate } = texto.current;
    setDados((d) => {
      const [antes, depois] = [d.conteudo.slice(0, de), d.conteudo.slice(ate)];
      return { ...d, conteudo: `${antes}${antes && !/\s$/.test(antes) ? '\n' : ''}${texto_}${depois && !/^\s/.test(depois) ? '\n' : ''}${depois}` };
    });
  };
  const referencia = modelos.find((m) => m.id === dados.modelo)?.referencia;
  const aviso = tipos.find((t) => t.nome === dados.tipo)?.aviso;
  const rotulo = 'block text-xs font-semibold text-slate-600 mb-1';

  return (
    <Modal aoFechar={aoFechar}>
      <form onSubmit={emitir} className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <h2 className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 text-lg font-black text-[#1B365D]">Novo documento</h2>
        <div className="p-6 overflow-y-auto rolagem-suave space-y-4">
          <label className="block"><span className={rotulo}>Modelo</span>
            <select value={dados.modelo} onChange={(e) => escolher(e.target.value)} className={CLASSE_CAMPO}>
              <option value="">Em branco</option>
              {tipos.map((t) => {
                const doTipo = modelos.filter((m) => m.tipo_id === t.id);
                return doTipo.length > 0 && <optgroup key={t.id} label={t.nome}>{doTipo.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</optgroup>;
              })}
            </select>
            {referencia && <span className="block text-[11px] text-slate-500 mt-1">Base: {referencia}</span>}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block"><span className={rotulo}>Tipo *</span>
              <select required value={dados.tipo} onChange={mudar('tipo')} className={CLASSE_CAMPO}>
                <option value="">Selecione</option>
                {tipos.map((t) => <option key={t.id} value={t.nome}>{t.nome}</option>)}
              </select>
            </label>
            <label className="block"><span className={rotulo}>Título *</span>
              <input required value={dados.titulo} onChange={mudar('titulo')} className={CLASSE_CAMPO} />
            </label>
          </div>
          {trechos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600">Inserir do atendimento, onde está o cursor:</span>
              {trechos.map(([c, r]) => <Button key={c} type="button" size="sm" variant="outline" onClick={() => inserir(c)}>{r}</Button>)}
            </div>
          )}
          <label className="block"><span className={rotulo}>Texto *</span>
            <textarea ref={texto} required rows={14} value={dados.conteudo} onChange={mudar('conteudo')} className={CLASSE_CAMPO} />
          </label>
          <div>
            <p className={rotulo}>Complementar por voz</p>
            <p className="text-xs text-slate-500 mb-2">Grave, transcreva e o texto entra onde está o cursor. O áudio fica nos anexos do paciente.</p>
            <ComplementoGravado paciente={paciente} descricao="Relato para documento" aoTranscrever={ditado} />
          </div>
          {/^fono/i.test(user?.especialidade || '') && <PaletaFonetica caixa={texto} valor={dados.conteudo} mudar={(conteudo) => setDados((d) => ({ ...d, conteudo }))} />}
          {nomeSocial(paciente) && (
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-1" checked={nomeCivil} onChange={(e) => setNomeCivil(e.target.checked)} />
              <span>Imprimir também o nome civil<span className="block text-xs text-slate-500">O documento sai com o nome social. Deixe marcado quando quem recebe precisa conferir a identidade, como farmácia, convênio ou empregador; desmarque nos outros casos, como a escola.</span></span>
            </label>
          )}
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-1" checked={noPortal} onChange={(e) => setNoPortal(e.target.checked)} />
            <span>Mostrar no portal do paciente{!paciente.acesso_plataforma_ativo && <span className="text-slate-500"> (o acesso deste paciente ao portal ainda não foi liberado no cadastro)</span>}</span>
          </label>
          <p className="text-xs text-slate-500">
            O cabeçalho da empresa, o nome e o CPF do paciente, a data e o seu nome entram sozinhos. Depois de emitido, o documento não muda. Para assinar, use "Assinar" na lista de documentos.
          </p>
          {aviso && <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{aviso}</p>}
          {!registro && <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Seu cadastro está sem registro profissional: o documento sairá com um espaço para preencher à mão.</p>}
          {estado.erro && <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{estado.erro}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button type="submit" disabled={estado.enviando}>{estado.enviando ? 'Emitindo...' : 'Emitir'}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Receitas, atestados, pareceres e relatórios emitidos para o paciente. */
export default function ProntuarioDocumentosTab({ paciente, evolucao }) {
  const { user } = useAuth();
  // O suporte não assina pela empresa; o banco também recusa.
  const podeEmitir = usePode()('prontuarios.manage') && !user?.empresa?.suporte;
  const { linhas, carregando } = useLista('DocumentoClinico', '-created_at', { filtro: { paciente_id: paciente.id } });
  const { salvar } = useGravar('DocumentoClinico');
  const [novo, setNovo] = useState(false);
  const [aberto, setAberto] = useState(null);
  const [cancelando, setCancelando] = useState(null);
  const liberar = (d) => salvar({ liberado_em: d.liberado_em ? null : new Date().toISOString() }, d.id)
    .catch((e) => toast({ variant: 'destructive', title: 'Documento não alterado', description: e.message }));
  const [periodo, setPeriodo] = useState(false);
  const { linhas: tipos } = useLista('TipoModelo', 'nome');
  const montarRelatorio = async ({ de, ate }) => {
    if (de > ate) throw new Error('A data inicial precisa ser antes da final.');
    const filtro = { paciente_id: paciente.id };
    const [evolucoes, complementos] = await Promise.all([base44.entities.Evolucao.filter(filtro), base44.entities.EvolucaoComplemento.filter(filtro, 'created_at')]);
    const r = relatorioDoPeriodo({ paciente, evolucoes, complementos, de, ate });
    if (!r.total) throw new Error('Nenhum atendimento registrado neste período.');
    setNovo({ tipo: tipos.find((t) => t.uso === 'documento' && t.ativo !== false && /relat[óo]rio/i.test(t.nome))?.nome || '', titulo: 'Relatório de atendimentos', conteudo: r.texto });
  };
  const seletor = useRef(null);
  const [assinando, setAssinando] = useState(null);
  const [receitando, setReceitando] = useState(false);
  const receita = tipoReceita(tipos);
  // Emitida a receita, o próximo passo é assinar.
  const emitirReceita = async (d) => {
    const nova = await salvar(d);
    setReceitando(false);
    setAssinando(nova);
  };
  const abrirAssinado = (d) => base44.arquivos.abrir(d.assinado_caminho).catch((e) => toast({ variant: 'destructive', title: 'PDF não aberto', description: e.message }));
  const anexar = async (e) => {
    const [file] = e.target.files;
    e.target.value = '';
    if (!file || !window.confirm(`Anexar "${file.name}" como via assinada de "${assinando.titulo}"? O sistema não confere a assinatura, e o arquivo não poderá ser trocado.`)) return;
    let caminho;
    try {
      validarAssinado(file);
      caminho = await base44.arquivos.enviar({ pacienteId: paciente.id, tipo: 'prontuario', file });
      await salvar({ assinado_caminho: caminho }, assinando.id);
      setAssinando(null);
      toast({ title: 'Via assinada anexada' });
    } catch (erro) {
      if (caminho) await base44.arquivos.remover(caminho).catch(() => {});
      toast({ variant: 'destructive', title: 'Via assinada não anexada', description: erro.message });
    }
  };
  const podeCancelar = (d) => podeEmitir && !d.cancelado_em && (d.profissional_id === user?.id || isAdminRole(user?.role));

  return (
    <>
      <Painel titulo="Documentos emitidos" acoes={podeEmitir && (
        <>
          <Button size="sm" variant="outline" onClick={() => setPeriodo(true)}><FileText /> Relatório do período</Button>
          {receita && <Button size="sm" variant="outline" onClick={() => setReceitando(true)}><Pill /> Nova receita</Button>}
          <Button size="sm" onClick={() => setNovo({})}><Plus /> Novo documento</Button>
        </>
      )}>
        <Tabela linhas={linhas} carregando={carregando} vazio="Nenhum documento emitido." aoAbrir={setAberto} colunas={[
          { titulo: 'Documento', valor: (d) => d.titulo },
          { titulo: 'Tipo', valor: (d) => d.tipo },
          { titulo: 'Emitido em', valor: (d) => new Date(d.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) },
          { titulo: 'Profissional', valor: (d) => d.emissor?.profissional || '-' },
          { titulo: 'Situação', valor: (d) => <Etiqueta cor={d.cancelado_em ? 'vermelho' : 'verde'}>{d.cancelado_em ? 'Cancelado' : d.assinado_caminho ? 'PDF assinado' : 'Emitido'}</Etiqueta> },
          { titulo: 'Portal', valor: (d) => (d.liberado_em && !d.cancelado_em ? <Etiqueta cor="azul">No portal</Etiqueta> : '-') },
        ]} acoes={(d) => (
          <>
            {d.assinado_caminho
              ? <Button size="sm" variant="outline" onClick={() => abrirAssinado(d)}><FileCheck2 /> Ver assinado</Button>
              : <Button size="sm" variant="outline" onClick={() => imprimirDocumento(d)}><Printer /> Imprimir</Button>}
            {podeCancelar(d) && !d.assinado_caminho && <Button size="sm" variant="outline" onClick={() => setAssinando(d)}><PenLine /> Assinar</Button>}
            {podeCancelar(d) && <Button size="sm" variant="outline" onClick={() => liberar(d)}>{d.liberado_em ? 'Tirar do portal' : 'Pôr no portal'}</Button>}
            {podeCancelar(d) && <Button size="sm" variant="outline" onClick={() => setCancelando(d)}>Cancelar</Button>}
          </>
        )} />
      </Painel>
      <input ref={seletor} type="file" accept="application/pdf" className="hidden" aria-label="PDF assinado" onChange={anexar} />
      {receitando && <NovaReceita paciente={paciente} tipo={receita} evolucao={evolucao} aoEmitir={emitirReceita} aoFechar={() => setReceitando(false)} />}
      {assinando && <AssinarDocumento documento={assinando} aoAnexar={() => seletor.current.click()} aoFechar={() => setAssinando(null)} />}
      {periodo && <FormularioModal titulo="Relatório do período" campos={PERIODO} registro={{ de: hojeISO().slice(0, 8) + '01' }} textoSalvar="Montar relatório"
        aoSalvar={montarRelatorio} aoFechar={() => setPeriodo(false)}>
        <p className="text-sm text-slate-600">Reúne os atendimentos registrados. Você revisa e completa o texto antes de emitir.</p>
      </FormularioModal>}
      {novo && <NovoDocumento paciente={paciente} evolucao={evolucao} inicial={novo} aoEmitir={(d) => salvar(d)} aoFechar={() => setNovo(false)} />}
      {cancelando && <FormularioModal titulo={`Cancelar ${cancelando.titulo}`} campos={MOTIVO} registro={{}} textoSalvar="Cancelar documento"
        aoSalvar={(d) => salvar(d, cancelando.id)} aoFechar={() => setCancelando(null)} />}
      {aberto && (
        <Modal aoFechar={() => setAberto(null)}>
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <h2 className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 text-lg font-black text-[#1B365D]">{aberto.titulo}</h2>
            <div className="p-6 overflow-y-auto rolagem-suave space-y-4 text-sm">
              {aberto.cancelado_em && <p className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">Cancelado por {aberto.cancelado_por}: {aberto.cancelado_motivo}</p>}
              <p className="whitespace-pre-wrap break-words text-slate-700">{aberto.conteudo}</p>
              <p className="text-slate-500">{[aberto.emissor?.profissional, aberto.emissor?.especialidade, aberto.emissor?.registro].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setAberto(null)}>Fechar</Button>
              <Button onClick={() => imprimirDocumento(aberto)}><Printer /> Imprimir ou salvar em PDF</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
