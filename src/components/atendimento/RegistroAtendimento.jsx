import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Mic, MicOff, Save, Sparkles } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { ConcluirModal } from '@/components/atendimento/ConcluirModal';
import { useServicosDeIA } from '@/components/atendimento/GravadorRelato';
import { RelatarAtendimento } from '@/components/atendimento/RelatarAtendimento';
import { useDitado } from '@/components/atendimento/useDitado';
import { Abas, Painel } from '@/components/common/Blocos';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { FichaEspecialidade } from '@/components/especialidades/FichaEspecialidade';
import { nomeDoPaciente } from '@/lib/modulos/nome-paciente';
import { Anexos } from '@/components/prontuarios/Anexos';
import ProntuarioDentesTab from '@/components/prontuarios/ProntuarioDentesTab';
import ProntuarioDocumentosTab from '@/components/prontuarios/ProntuarioDocumentosTab';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { hojeISO } from '@/lib/datas';
import { RASCUNHO } from '@/lib/modulos/atendimento';
import { fichaEmTexto, respondidas } from '@/lib/modulos/especialidades';
import { usePode } from '@/lib/modulos/use-dados';

const TIPOS = { consulta: 'Consulta', retorno: 'Retorno', emergencia: 'Emergência', procedimento: 'Procedimento', terapia: 'Terapia', avaliacao: 'Avaliação' };
const SINAIS = { pressao_arterial: 'Pressão arterial', frequencia_cardiaca: 'Frequência cardíaca', temperatura: 'Temperatura (°C)', peso: 'Peso (kg)' };
const PAUSA = 15000; // salva sozinho depois deste tempo sem digitar
const ROTULO = 'block text-xs font-semibold text-slate-600 mb-1';
const COBRANCA = {
  criada: 'A cobrança foi para o financeiro.', plano: 'Sem cobrança avulsa: há mensalidade ou pacote em vigor.', existente: 'A cobrança desta consulta já estava registrada.',
};

const pedidoDeResumo = (d, especialidade) => `
Você apoia um profissional da área de ${especialidade || 'saúde'}.
Analise a descrição de um atendimento e, com os termos dessa área, gere um RESUMO TÉCNICO ESTRUTURADO com:
1. Pontos principais abordados
2. Hipótese diagnóstica ou evolução observada
3. Recomendações e conduta para os próximos passos

Descrição do atendimento:
"${d.evolucao}"

Queixa do paciente:
"${d.queixa}"

Ficha da especialidade:
${fichaEmTexto(d.ficha) || 'Não preenchida'}

Use só o que está escrito acima. Gere apenas o texto do resumo, de forma direta e profissional.`;

/** Escrita do atendimento, mapa dos dentes, documentos e conclusão. Salva sozinho enquanto é rascunho. */
export function RegistroAtendimento({ paciente, agendamento, evolucao, evolucoes, user, comDentes, aoConcluir }) {
  const cliente = useQueryClient();
  const pode = usePode();
  const [formData, setFormData] = useState({
    paciente_id: paciente.id,
    paciente_nome: nomeDoPaciente(paciente),
    profissional_id: user?.id || '',
    profissional_nome: user?.full_name || '',
    agendamento_id: agendamento?.id || '',
    data_atendimento: agendamento?.data || hojeISO(),
    hora_atendimento: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    tipo_atendimento: agendamento?.tipo_consulta === 'retorno' ? 'retorno' : 'consulta',
    queixa: agendamento?.motivo || '',
    evolucao: '',
    resumo: '',
    pressao_arterial: '',
    frequencia_cardiaca: '',
    temperatura: '',
    peso: '',
    conduta: '',
    ficha: null,
    status: 'rascunho',
    ...evolucao,
  });
  const [id, setId] = useState(evolucao?.id);
  const [aba, setAba] = useState('registro');
  const [salvo, setSalvo] = useState({ salvando: false, em: null, erro: '' });
  const [gerando, setGerando] = useState(false);
  const [concluindo, setConcluindo] = useState(false);
  const [gravandoSessao, setGravandoSessao] = useState(false);

  const atual = useRef(formData);
  atual.current = formData;
  const gravado = useRef(JSON.stringify(formData));
  const idGravado = useRef(evolucao?.id);
  const espera = useRef(Promise.resolve());
  const jaSalvar = useRef(false); // texto transcrito ou da IA não espera a pausa
  // Só abrir a tela não cria registro: precisa haver algo escrito.
  const queixaInicial = agendamento?.motivo || '';
  const escrito = () => {
    const d = atual.current;
    return ['evolucao', 'conduta', 'resumo', ...Object.keys(SINAIS)].some((c) => d[c]) || (d.queixa || '') !== queixaInicial || respondidas(d.ficha).length > 0;
  };
  const pendente = () => JSON.stringify(atual.current) !== gravado.current && Boolean(idGravado.current || escrito());

  /** Uma gravação por vez: dois cliques não criam dois registros. Devolve o id. */
  const salvar = useCallback((sempre = false) => {
    const tarefa = espera.current.catch(() => {}).then(async () => {
      const texto = JSON.stringify(atual.current);
      if (idGravado.current && texto === gravado.current) return idGravado.current;
      if (!idGravado.current && !sempre && texto === gravado.current) return undefined;
      setSalvo((s) => ({ ...s, salvando: true, erro: '' }));
      try {
        const { id: _id, clinica_id: _c, created_at: _k, updated_at: _u, concluido_em: _f, ...dados } = atual.current;
        const r = idGravado.current ? await base44.entities.Evolucao.update(idGravado.current, dados) : await base44.entities.Evolucao.create(dados);
        idGravado.current = r.id;
        gravado.current = texto;
        setId(r.id);
        setSalvo({ salvando: false, em: new Date(), erro: '' });
        return r.id;
      } catch (e) {
        setSalvo((s) => ({ ...s, salvando: false, erro: e.message || 'Não foi possível salvar.' }));
        throw e;
      }
    });
    espera.current = tarefa;
    return tarefa;
  }, []);

  useEffect(() => {
    if (!pendente()) return undefined;
    const t = setTimeout(() => salvar().catch(() => {}), jaSalvar.current ? 0 : PAUSA);
    jaSalvar.current = false;
    return () => clearTimeout(t);
  }, [formData, salvar]);
  // Saiu da tela ou trocou de aba do navegador: guarda o que falta.
  useEffect(() => {
    const guardar = () => { if (pendente()) salvar().catch(() => {}); };
    const aoEsconder = () => { if (document.hidden) guardar(); };
    const avisar = (e) => { if (pendente()) e.preventDefault(); };
    document.addEventListener('visibilitychange', aoEsconder);
    window.addEventListener('beforeunload', avisar);
    return () => {
      document.removeEventListener('visibilitychange', aoEsconder);
      window.removeEventListener('beforeunload', avisar);
      guardar();
      cliente.invalidateQueries({ queryKey: ['Evolucao'] });
      cliente.invalidateQueries({ queryKey: ['evolucoes'] });
    };
  }, [salvar, cliente]);

  const usarRelato = useCallback((f) => { jaSalvar.current = true; setFormData(f); }, []);
  const prepararRegistro = useCallback(() => salvar(true), [salvar]);
  const { transcricao } = useServicosDeIA();
  const mudar = (campo) => (e) => setFormData((d) => ({ ...d, [campo]: e.target.value }));
  const mudarFicha = useCallback((ficha) => setFormData((d) => ({ ...d, ficha })), []);
  const ditado = useDitado((trecho) => setFormData((d) => ({ ...d, evolucao: [d.evolucao, trecho].filter(Boolean).join(' ') })));

  // Dentes e documentos ficam ligados a este atendimento: ele precisa existir antes.
  const abrir = async (nova) => {
    if (nova !== 'registro') {
      try {
        await salvar(true);
        await cliente.invalidateQueries({ queryKey: ['Evolucao'] });
      } catch {
        return;
      }
    }
    setAba(nova);
  };
  const gerarResumo = async () => {
    setGerando(true);
    try {
      const resumo = await base44.integrations.Core.InvokeLLM({ prompt: pedidoDeResumo(formData, user?.especialidade), paciente });
      setFormData((d) => ({ ...d, resumo, ia_em: d.ia_em || new Date().toISOString() }));
    } catch (e) {
      toast({ variant: 'destructive', title: 'Resumo não gerado', description: e.message });
    } finally {
      setGerando(false);
    }
  };
  const concluir = async (retorno) => {
    const registro = await salvar(true);
    const r = await base44.atendimento.concluir(registro, retorno);
    gravado.current = JSON.stringify(atual.current);
    toast({ title: 'Atendimento concluído', description: [COBRANCA[r?.cobranca], r?.retorno && 'O retorno está na agenda.'].filter(Boolean).join(' ') || undefined });
    await aoConcluir(registro);
  };

  const abas = { registro: 'Registro', ...(comDentes && { dentes: 'Mapa dos dentes' }), documentos: 'Documentos', anexos: 'Anexos' };
  const situacao = salvo.erro || (salvo.salvando ? 'Salvando...' : pendente() ? 'Alterações ainda não salvas' : salvo.em ? `Salvo às ${salvo.em.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : id ? 'Salvo' : 'Rascunho novo');

  return (
    <div className="space-y-4">
      <Abas abas={abas} ativa={aba} mudar={abrir} />
      <div className={aba === 'registro' ? 'space-y-4' : 'hidden'}>
        <Painel>
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label><span className={ROTULO}>Data *</span><input type="date" value={formData.data_atendimento} onChange={mudar('data_atendimento')} className={CLASSE_CAMPO} /></label>
              <label><span className={ROTULO}>Horário *</span><input type="time" value={formData.hora_atendimento || ''} onChange={mudar('hora_atendimento')} className={CLASSE_CAMPO} /></label>
              <label><span className={ROTULO}>Tipo</span>
                <select value={formData.tipo_atendimento || ''} onChange={mudar('tipo_atendimento')} className={CLASSE_CAMPO}>
                  {Object.entries(TIPOS).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
                </select>
              </label>
            </div>
            <label className="block"><span className={ROTULO}>Queixa</span><input value={formData.queixa || ''} onChange={mudar('queixa')} placeholder="Motivo do atendimento" className={CLASSE_CAMPO} /></label>
            {!user?.empresa?.suporte && (
              <RelatarAtendimento paciente={paciente} evolucaoId={id} prepararRegistro={prepararRegistro} registro={formData} especialidade={user?.especialidade}
                aoOcupar={setGravandoSessao} aoUsar={usarRelato} />
            )}
            <div>
              <div className="flex flex-wrap items-end justify-between gap-2 mb-1">
                <label htmlFor="descricao-do-atendimento" className="text-xs font-semibold text-slate-600">Descrição do atendimento *</label>
                {ditado.disponivel && !transcricao && (
                  <Button type="button" size="sm" variant={ditado.ouvindo ? 'destructive' : 'outline'} onClick={ditado.alternar}>
                    {ditado.ouvindo ? <><MicOff /> Parar ditado</> : <><Mic /> Ditar</>}
                  </Button>
                )}
              </div>
              <textarea id="descricao-do-atendimento" rows={12} value={formData.evolucao || ''} onChange={mudar('evolucao')} placeholder="O que foi observado e realizado" className={CLASSE_CAMPO} />
            </div>
            <label className="block"><span className={ROTULO}>Conduta e orientações</span><textarea rows={3} value={formData.conduta || ''} onChange={mudar('conduta')} className={CLASSE_CAMPO} /></label>
            <details open={Object.keys(SINAIS).some((c) => evolucao?.[c])}>
              <summary className="cursor-pointer text-sm font-semibold text-[#1B365D]">Sinais vitais</summary>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-3">
                {Object.entries(SINAIS).map(([c, r]) => <label key={c}><span className={ROTULO}>{r}</span><input value={formData[c] || ''} onChange={mudar(c)} className={CLASSE_CAMPO} /></label>)}
              </div>
            </details>
          </div>
        </Painel>
        <FichaEspecialidade tipo="atendimento" valor={formData.ficha} mudar={mudarFicha} novo={!evolucao?.id} />
        {pode('relatorios.ai.generate') && (
          <Painel titulo="Resumo com IA" acoes={(
            <Button type="button" size="sm" variant="outline" disabled={gerando || (formData.evolucao || '').length < 10} onClick={gerarResumo}><Sparkles /> {gerando ? 'Gerando...' : 'Gerar resumo'}</Button>
          )}>
            <div className="p-5">
              <textarea aria-label="Resumo com IA" rows={4} value={formData.resumo || ''} onChange={mudar('resumo')} placeholder="Opcional. Revise antes de concluir: o texto entra no prontuário." className={CLASSE_CAMPO} />
            </div>
          </Painel>
        )}
      </div>
      {aba === 'dentes' && <ProntuarioDentesTab paciente={paciente} evolucoes={evolucoes} />}
      {aba === 'anexos' && <Anexos paciente={paciente} evolucaoId={id} />}
      {aba === 'documentos' && <ProntuarioDocumentosTab paciente={paciente} evolucao={{ ...formData, id }} />}

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-white border border-slate-200 rounded-2xl px-4 py-2 sm:px-5 sm:py-3">
        <p role="status" className={`text-xs sm:text-sm ${salvo.erro ? 'text-rose-700' : 'text-slate-500'}`}>{situacao}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={salvo.salvando} onClick={() => salvar(true).catch(() => {})}><Save /> {formData.status === RASCUNHO ? 'Salvar rascunho' : 'Salvar'}</Button>
          <Button type="button" disabled={gravandoSessao || !formData.evolucao?.trim()} title={gravandoSessao ? 'Pare a gravação e espere terminar de guardar e transcrever' : formData.evolucao?.trim() ? undefined : 'Descreva o atendimento antes'} onClick={() => setConcluindo(true)}><CheckCircle2 /> Concluir</Button>
        </div>
      </div>
      {concluindo && <ConcluirModal paciente={paciente} agendamento={agendamento} profissional={user?.id} podeAgendar={pode('agenda.manage', 'agendamentos.manage')}
        aoConcluir={concluir} aoFechar={() => setConcluindo(false)} />}
    </div>
  );
}
