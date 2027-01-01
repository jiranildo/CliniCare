import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { LogOut, Megaphone, Stethoscope, Undo2, UserPlus } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { ChegadaModal } from '@/components/fila/ChegadaModal';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { hojeISO } from '@/lib/datas';
import { minutosDeEspera, naFila, ordenarFila, SITUACOES } from '@/lib/modulos/fila';
import { ehProfissional, QUALQUER_PROFISSIONAL } from '@/lib/modulos/equipe-paciente';
import { nomeDoPaciente } from '@/lib/modulos/nome-paciente';
import { useLista, usePode } from '@/lib/modulos/use-dados';

const INTERVALO = 10000;
const BotaoIcone = ({ rotulo, Icone, ...props }) => (
  <button type="button" aria-label={rotulo} title={rotulo} className="p-2 rounded-lg text-slate-500 hover:text-[#1B365D] hover:bg-slate-100 disabled:opacity-50" {...props}>
    <Icone className="w-4 h-4" />
  </button>
);

/** Quem chegou, quem espera e a chamada para a sala. O profissional vê os seus e os que qualquer um pode atender. */
export function FilaDoDia() {
  const { user } = useAuth();
  const pode = usePode();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [chegada, setChegada] = useState(null); // {} = balcão; com id = consulta marcada
  const lembranca = `clinicare:sala:${user?.id}`;
  const [salaEscolhida, setSala] = useState(() => localStorage.getItem(lembranca) || '');
  const [, atualizarRelogio] = useState(0);
  useEffect(() => {
    const t = setInterval(() => atualizarRelogio((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const hoje = hojeISO();
  const atende = pode('prontuarios.manage');
  const recebe = pode('agenda.manage', 'agendamentos.manage');
  const daMinhaFila = (x) => !ehProfissional(user) || !x.profissional_id || x.profissional_id === user.id;
  const { data: itens = [], isLoading, isError } = useQuery({ queryKey: ['fila', hoje], queryFn: () => base44.fila.hoje(), refetchInterval: INTERVALO });
  const { data: consultas = [] } = useQuery({
    queryKey: ['fila', 'consultas', hoje],
    queryFn: () => base44.entities.Agendamento.filter({ data: hoje }, 'horario'),
    refetchInterval: INTERVALO,
    enabled: recebe,
  });
  const { data: pacientes = [] } = useQuery({ queryKey: ['pacientes'], queryFn: () => base44.entities.Paciente.list('nome_completo'), enabled: recebe });
  const { linhas: todasSalas, carregando: carregandoSalas } = useLista('Sala', 'nome');
  const salas = todasSalas.filter((s) => s.ativo);
  const sala = salas.some((s) => s.id === salaEscolhida) ? salaEscolhida : salas.length === 1 ? salas[0].id : '';

  const fila = ordenarFila(itens.filter((f) => naFila(f) && daMinhaFila(f)));
  const presentes = new Set(itens.filter((f) => f.situacao !== 'retirado').map((f) => f.agendamento_id));
  const esperados = consultas.filter((a) => a.paciente_id && ['agendado', 'confirmado'].includes(a.status) && !presentes.has(a.id) && daMinhaFila(a));

  const atualizar = () => Promise.all(['fila', 'agendamentos', 'agendamentos-secretaria', 'agendamentos-profissional']
    .map((c) => cliente.invalidateQueries({ queryKey: [c] })));
  const acao = useMutation({
    mutationFn: (fazer) => fazer(),
    onError: (e) => toast({ variant: 'destructive', title: 'Não foi possível', description: e.message }),
    onSettled: atualizar,
  });
  const fazer = (f, depois) => acao.mutate(f, { onSuccess: depois });
  const mudar = (f, situacao, depois) => fazer(() => base44.fila.mudar(f.id, { situacao }), depois);

  const colunas = [
    { titulo: 'Paciente', valor: (f) => (
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-slate-800">{f.paciente_nome}</span>
        {f.prioridade === 'prioritario' && <Etiqueta cor="amarelo">Prioritário</Etiqueta>}
      </span>
    ) },
    { titulo: 'Chegada', valor: (f) => (
      <span className="whitespace-nowrap">
        {format(new Date(f.chegou_em), 'HH:mm')}
        {f.situacao === 'aguardando' && ` · espera há ${minutosDeEspera(f)} min`}
        <span className="block text-xs text-slate-500">{f.horario ? `Consulta às ${f.horario}` : 'Sem agendamento'}</span>
      </span>
    ) },
    { titulo: 'Profissional', valor: (f) => f.profissional_nome || QUALQUER_PROFISSIONAL },
    { titulo: 'Situação', valor: (f) => (
      <span className="flex flex-col items-start gap-1">
        <Etiqueta cor={SITUACOES[f.situacao].cor}>{SITUACOES[f.situacao].rotulo}</Etiqueta>
        {f.sala_nome && f.situacao !== 'aguardando' && (
          <span className="text-xs text-slate-500">{f.sala_nome}{f.situacao === 'chamado' && f.chamadas > 1 && ` · ${f.chamadas}ª chamada`}</span>
        )}
      </span>
    ) },
  ];

  const acoes = (f) => {
    const meu = atende && (!f.profissional_id || f.profissional_id === user?.id);
    const ocupado = acao.isPending;
    const esperando = ['aguardando', 'chamado'].includes(f.situacao);
    return (
      <>
        {meu && esperando && (
          <Button size="sm" variant={f.situacao === 'chamado' ? 'outline' : 'default'} disabled={ocupado || !sala}
            title={sala ? undefined : 'Escolha a sala antes de chamar'} onClick={() => fazer(() => base44.fila.chamar(f.id, sala))}>
            <Megaphone /> {f.situacao === 'chamado' ? 'Chamar de novo' : 'Chamar'}
          </Button>
        )}
        {meu && esperando && (
          <Button size="sm" className="bg-green-700 hover:bg-green-800" disabled={ocupado}
            onClick={() => mudar(f, 'em_atendimento', () => navegar(`/Atendimento?agendamento_id=${f.agendamento_id}`))}>
            <Stethoscope /> Atender
          </Button>
        )}
        {atende && f.situacao === 'em_atendimento' && f.profissional_id === user?.id && (
          <Button asChild size="sm"><Link to={`/Atendimento?agendamento_id=${f.agendamento_id}`}><Stethoscope /> Continuar</Link></Button>
        )}
        {recebe && f.situacao === 'em_atendimento' && (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => mudar(f, 'finalizado')}>Finalizar</Button>
        )}
        {recebe && f.situacao === 'aguardando' && (
          <Button size="sm" variant="ghost" disabled={ocupado}
            onClick={() => fazer(() => base44.fila.mudar(f.id, { prioridade: f.prioridade === 'normal' ? 'prioritario' : 'normal' }))}>
            {f.prioridade === 'normal' ? 'Tornar prioritário' : 'Tornar normal'}
          </Button>
        )}
        {recebe && ['chamado', 'em_atendimento'].includes(f.situacao) && (
          <BotaoIcone rotulo="Voltar para a espera" Icone={Undo2} disabled={ocupado} onClick={() => mudar(f, 'aguardando')} />
        )}
        {recebe && esperando && (
          <BotaoIcone rotulo="Tirar da fila (foi embora)" Icone={LogOut} disabled={ocupado}
            onClick={() => window.confirm(`Tirar ${f.paciente_nome} da fila? A consulta continua na agenda.`) && mudar(f, 'retirado')} />
        )}
      </>
    );
  };

  return (
    <div className="space-y-6">
      <Painel
        titulo={`Fila de hoje (${fila.length})`}
        acoes={(
          <>
            {atende && salas.length > 0 && (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <span className="whitespace-nowrap">Chamar para</span>
                <select value={sala} className={CLASSE_CAMPO} onChange={(e) => { setSala(e.target.value); localStorage.setItem(lembranca, e.target.value); }}>
                  <option value="">Escolha a sala</option>
                  {salas.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
                </select>
              </label>
            )}
            {recebe && <Button size="sm" onClick={() => setChegada({})}><UserPlus /> Chegada no balcão</Button>}
          </>
        )}
      >
        {isError && <p role="alert" className="px-5 py-3 text-sm text-rose-700 bg-rose-50">Não foi possível atualizar a fila. Tentando de novo.</p>}
        {atende && !carregandoSalas && !salas.length && (
          <p className="px-5 py-3 text-sm text-amber-800 bg-amber-50 border-b border-amber-100">
            {pode('salas.manage') ? 'Para chamar pacientes, cadastre as salas em Fila de Atendimento, botão Salas.' : 'Para chamar pacientes, peça à recepção que cadastre as salas.'}
          </p>
        )}
        <Tabela colunas={colunas} linhas={fila} carregando={isLoading} vazio="Ninguém na fila agora." acoes={acoes} />
      </Painel>

      {recebe && esperados.length > 0 && (
        <Painel titulo={`Ainda não chegaram (${esperados.length})`}>
          <Tabela
            linhas={esperados}
            colunas={[
              { titulo: 'Horário', valor: (a) => a.horario },
              { titulo: 'Paciente', valor: (a) => <span className="font-semibold text-slate-800">{a.paciente_nome || nomeDoPaciente(pacientes.find((p) => p.id === a.paciente_id))}</span> },
              { titulo: 'Profissional', valor: (a) => a.profissional_nome || QUALQUER_PROFISSIONAL },
            ]}
            acoes={(a) => <Button size="sm" variant="outline" onClick={() => setChegada(a)}>Chegou</Button>}
          />
        </Painel>
      )}

      {chegada && (
        <ChegadaModal
          consulta={chegada.id ? chegada : null}
          pacientes={pacientes}
          esperados={esperados}
          aoFechar={() => setChegada(null)}
          aoSalvar={async (dados) => { await base44.fila.registrarChegada(dados); await atualizar(); }}
        />
      )}
    </div>
  );
}
