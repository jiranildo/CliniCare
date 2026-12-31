import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ListOrdered, Stethoscope } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { LeituraRegistro } from '@/components/atendimento/LeituraRegistro';
import { RegistroAtendimento } from '@/components/atendimento/RegistroAtendimento';
import { ResumoPaciente } from '@/components/atendimento/ResumoPaciente';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { FilaDoDia } from '@/components/fila/FilaDoDia';
import ProntuarioDocumentosTab from '@/components/prontuarios/ProntuarioDocumentosTab';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { paraData } from '@/lib/datas';
import { concluido, emAbertoRegistro } from '@/lib/modulos/atendimento';
import { usaMapaDosDentes } from '@/lib/modulos/odontograma';
import { useLista, usePode } from '@/lib/modulos/use-dados';

const dia = (d) => paraData(d).toLocaleDateString('pt-BR');

/** Sem paciente escolhido: o que ficou sem concluir e a fila de hoje. */
function Inicio({ user }) {
  const { linhas, carregando } = useLista('Evolucao', 'data_atendimento', { filtro: { profissional_id: user?.id } });
  const abertos = linhas.filter(emAbertoRegistro);
  return (
    <>
      {abertos.length > 0 && (
        <Painel titulo={`Seus atendimentos sem concluir (${abertos.length})`}>
          <Tabela linhas={abertos} carregando={carregando} colunas={[
            { titulo: 'Paciente', valor: (e) => <span className="font-semibold text-slate-800">{e.paciente_nome}</span> },
            { titulo: 'Data', valor: (e) => dia(e.data_atendimento) },
          ]} acoes={(e) => <Button asChild size="sm" variant="outline"><Link to={`/Atendimento?evolucao_id=${e.id}`}>Continuar</Link></Button>} />
        </Painel>
      )}
      <FilaDoDia />
    </>
  );
}

const ler = (entidade, id) => ({ queryKey: [entidade, 'um', id], queryFn: () => base44.entities[entidade].get(id), enabled: Boolean(id), retry: false });

function Aberto({ user, parametros, setParametros }) {
  const cliente = useQueryClient();
  const pode = usePode();
  const podeEscrever = pode('prontuarios.manage') && !user?.empresa?.suporte;
  const evolucaoId = parametros.get('evolucao_id');
  const pelaEvolucao = useQuery(ler('Evolucao', evolucaoId));
  const consultaId = parametros.get('agendamento_id') || pelaEvolucao.data?.agendamento_id;
  const consulta = useQuery(ler('Agendamento', consultaId));
  const pacienteId = pelaEvolucao.data?.paciente_id || consulta.data?.paciente_id || parametros.get('paciente_id');
  const paciente = useQuery(ler('Paciente', pacienteId));
  const { linhas: evolucoes, carregando } = useLista('Evolucao', '-data_atendimento', { filtro: { paciente_id: pacienteId } });
  const { linhas: especialidades } = useLista('Especialidade', 'nome');

  // Consulta apagada depois do atendimento não impede de ler o registro.
  const falhou = pelaEvolucao.isError || paciente.isError || (consulta.isError && !evolucaoId);
  if (falhou) return <Painel><p role="alert" className="p-8 text-center text-slate-600">Atendimento não encontrado, ou você não tem acesso a este paciente.</p></Painel>;
  if (!paciente.data || carregando || (consultaId && consulta.isLoading)) return <Painel><p className="p-8 text-center text-slate-500">Carregando...</p></Painel>;

  const daConsulta = evolucoes.filter((e) => consultaId && e.agendamento_id === consultaId);
  const registro = evolucaoId ? evolucoes.find((e) => e.id === evolucaoId) || pelaEvolucao.data
    : consultaId ? daConsulta.find((e) => e.profissional_id === user?.id) || daConsulta[0]
      : evolucoes.find((e) => !e.agendamento_id && e.profissional_id === user?.id && emAbertoRegistro(e));
  const meu = !registro || registro.profissional_id === user?.id;
  const editavel = podeEscrever && meu && !concluido(registro);
  const pacienteAtual = paciente.data;

  const aoConcluir = async (id) => {
    await Promise.all(['Evolucao', 'evolucoes', 'Agendamento', 'agendamentos', 'agendamentos-profissional', 'fila', 'horarios-livres', 'pagamentos'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
    setParametros({ evolucao_id: id }, { replace: true });
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[320px_minmax(0,1fr)] gap-6 items-start">
      <ResumoPaciente paciente={pacienteAtual} evolucoes={evolucoes} atual={registro?.id} agendamento={consulta.data} />
      {editavel ? (
        <RegistroAtendimento key={consultaId || evolucaoId || pacienteId} paciente={pacienteAtual} agendamento={consulta.data} evolucao={registro} evolucoes={evolucoes} user={user}
          comDentes={usaMapaDosDentes(especialidades, user?.especialidades)} aoConcluir={aoConcluir} />
      ) : (
        <div className="space-y-6 min-w-0">
          <Painel titulo={registro ? `Atendimento de ${dia(registro.data_atendimento)}` : 'Atendimento'} acoes={registro && (
            <Etiqueta cor={concluido(registro) ? 'verde' : 'amarelo'}>{concluido(registro) ? 'Concluído' : 'Sem concluir'}</Etiqueta>
          )}>
            <div className="p-5">
              {registro ? (
                <>
                  <p className="text-sm text-slate-500 mb-4">{registro.profissional_nome}{concluido(registro) && `, concluído em ${new Date(registro.concluido_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`}</p>
                  <LeituraRegistro evolucao={registro} />
                </>
              ) : <p className="text-sm text-slate-600">Só quem atende pacientes escreve no prontuário.</p>}
            </div>
          </Painel>
          {registro && <ProntuarioDocumentosTab paciente={pacienteAtual} evolucao={registro} />}
        </div>
      )}
    </div>
  );
}

export default function Atendimento() {
  const { user } = useAuth();
  const [parametros, setParametros] = useSearchParams();
  const escolhido = ['agendamento_id', 'evolucao_id', 'paciente_id'].some((p) => parametros.get(p));
  return (
    <PageContainer>
      <PageHeader icon={Stethoscope} title="Atendimento" description="Histórico, registro, documentos e conclusão na mesma tela." iconClassName="from-teal-600 to-[#1B365D]"
        actions={escolhido && <Button asChild variant="outline"><Link to="/Atendimento"><ListOrdered /> Voltar para a fila</Link></Button>} />
      {escolhido ? <Aberto key={parametros.get('agendamento_id') || parametros.get('paciente_id') || 'registro'} user={user} parametros={parametros} setParametros={setParametros} /> : <Inicio user={user} />}
    </PageContainer>
  );
}
