import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link, useSearchParams } from "react-router-dom";
import { createPageUrl } from "@/utils";
import {
  Calendar,
  Clock,
  ArrowLeft,
  CheckCircle,
  AlertCircle,
  XCircle,
  Activity
} from "lucide-react";
import { format, parseISO, isFuture, isToday } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AgendarOnline } from "@/components/portal/AgendarOnline";
import { FormularioModal } from "@/components/common/FormularioModal";
import { toast } from "@/components/ui/use-toast";
import { emAberto, mudaPeloPortal } from "@/lib/modulos/agenda";
import { nomeDoPaciente } from '@/lib/modulos/nome-paciente';

const MOTIVO = [{ nome: 'motivo', rotulo: 'Motivo (opcional)', tipo: 'texto-longo', maximo: 500 }];

export default function MeusAgendamentos() {
  const [paciente, setPaciente] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [parametros, setParametros] = useSearchParams();
  const [remarcando, setRemarcando] = useState(null);
  const [cancelando, setCancelando] = useState(null);
  const cliente = useQueryClient();
  const novo = parametros.has('novo');
  const fecharNovo = () => setParametros({}, { replace: true });
  const atualizar = () => Promise.all(['meus-agendamentos', 'horarios-livres'].map((c) => cliente.invalidateQueries({ queryKey: [c] })));
  const agendar = async (dados) => {
    await base44.portal.agendar(dados);
    toast({ title: dados.remarcar ? 'Consulta remarcada' : 'Consulta agendada' });
    await atualizar();
  };
  const confirmar = async (a) => {
    try {
      await base44.portal.confirmar(a.id);
      toast({ title: 'Presença confirmada' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Não foi possível confirmar', description: e.message });
    }
    await atualizar();
  };

  useEffect(() => {
    const loadPaciente = async () => {
      try {
        const userData = await base44.auth.me();
        setIsAdmin(userData.role === 'admin');
        
        if (userData.role === 'admin') {
          // Admin: buscar paciente selecionado do localStorage
          const pacienteSelecionadoId = localStorage.getItem('admin_paciente_selecionado');
          if (pacienteSelecionadoId) {
            const pacientes = await base44.entities.Paciente.filter({ id: pacienteSelecionadoId });
            if (pacientes && pacientes.length > 0) {
              setPaciente(pacientes[0]);
            }
          }
        } else {
          // Paciente: buscar pelo email
          const pacientes = await base44.entities.Paciente.filter({ email: userData.email });
          if (pacientes && pacientes.length > 0) {
            setPaciente(pacientes[0]);
          }
        }
      } catch (error) {
        console.error("Error loading paciente:", error);
      }
    };
    loadPaciente();
  }, []);

  const { data: agendamentos = [], isLoading } = useQuery({
    queryKey: ['meus-agendamentos', paciente?.id],
    queryFn: () => paciente ? base44.entities.Agendamento.filter({ paciente_id: paciente.id }, '-data') : [],
    enabled: !!paciente,
  });

  if (isLoading || !paciente) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cyan-600"></div>
      </div>
    );
  }

  const agendamentosFuturos = agendamentos.filter(a => 
    a.data && (isFuture(parseISO(a.data)) || isToday(parseISO(a.data))) && a.status !== 'cancelado'
  ).sort((a, b) => `${a.data}${a.horario}`.localeCompare(`${b.data}${b.horario}`));

  // A cancelada vai para o histórico, mesmo com data futura.
  const agendamentosPassados = agendamentos.filter(a => a.data && !agendamentosFuturos.includes(a));

  const statusConfig = {
    agendado: { label: 'Agendado', color: 'bg-blue-100 text-blue-700', icon: Clock },
    confirmado: { label: 'Confirmado', color: 'bg-green-100 text-green-700', icon: CheckCircle },
    em_atendimento: { label: 'Em Atendimento', color: 'bg-purple-100 text-purple-700', icon: Activity },
    concluido: { label: 'Concluído', color: 'bg-slate-100 text-slate-700', icon: CheckCircle },
    cancelado: { label: 'Cancelado', color: 'bg-red-100 text-red-700', icon: XCircle },
    faltou: { label: 'Faltou', color: 'bg-orange-100 text-orange-700', icon: AlertCircle }
  };

  const AgendamentoCard = ({ agendamento }) => {
    const StatusIcon = statusConfig[agendamento.status]?.icon || Clock;
    
    return (
      <Card className="border-none shadow-lg hover:shadow-xl transition-all">
        <CardContent className="p-6">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex items-center gap-4">
              <div className="w-20 h-20 rounded-full bg-gradient-to-br from-cyan-500 to-teal-500 flex flex-col items-center justify-center text-white shadow-lg">
                <span className="text-2xl font-bold">
                  {format(parseISO(agendamento.data), 'dd')}
                </span>
                <span className="text-[10px] uppercase">
                  {format(parseISO(agendamento.data), 'MMM', { locale: ptBR })}
                </span>
              </div>

              <div className="flex-1">
                <h3 className="font-bold text-lg text-slate-800">
                  {agendamento.profissional_nome || 'Qualquer profissional'}
                </h3>
                <div className="space-y-1 mt-2">
                  <div className="flex items-center gap-2 text-sm text-slate-600">
                    <Calendar className="w-4 h-4 text-cyan-600" />
                    <span>{format(parseISO(agendamento.data), "EEEE, dd 'de' MMMM 'de' yyyy", { locale: ptBR })}</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-slate-600">
                    <Clock className="w-4 h-4 text-cyan-600" />
                    <span>{agendamento.horario}</span>
                    <span className="text-slate-400">•</span>
                    <span>{agendamento.duracao || 60} minutos</span>
                  </div>
                </div>

                {!isAdmin && emAberto(agendamento) && (
                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    {agendamento.status === 'agendado' && <Button size="sm" onClick={() => confirmar(agendamento)}>Confirmar presença</Button>}
                    {mudaPeloPortal(agendamento) ? (
                      <>
                        {agendamento.profissional_id && <Button size="sm" variant="outline" onClick={() => setRemarcando(agendamento)}>Remarcar</Button>}
                        <Button size="sm" variant="outline" onClick={() => setCancelando(agendamento)}>Cancelar</Button>
                      </>
                    ) : <p className="text-xs text-slate-500">Para remarcar ou cancelar com menos de 24 horas, fale com a clínica.</p>}
                  </div>
                )}

                {agendamento.observacoes && (
                  <div className="mt-3 p-3 bg-blue-50 rounded-lg border border-blue-200">
                    <p className="text-sm text-blue-800">
                      <strong>Observações:</strong> {agendamento.observacoes}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col items-end justify-between">
              <span className={`px-3 py-1 rounded-full text-xs font-semibold ${statusConfig[agendamento.status]?.color || 'bg-slate-100 text-slate-700'}`}>
                {statusConfig[agendamento.status]?.label || agendamento.status}
              </span>

              {agendamento.eh_substituicao && (
                <span className="mt-2 px-3 py-1 bg-orange-100 text-orange-700 rounded-full text-xs font-semibold">
                  Substituição
                </span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="w-full">
      <div className="w-full space-y-6 pb-12">
        <div className="flex flex-wrap items-center gap-4">
          <Link to={createPageUrl("AreaPaciente")}>
            <Button variant="outline" size="icon">
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </Link>
          <div className="flex-1">
            <h1 className="text-3xl font-bold text-slate-800">Meus Agendamentos</h1>
            <p className="text-slate-500 mt-1">
              {isAdmin ? `🔐 Visualizando como: ${nomeDoPaciente(paciente)}` : 'Consultas e procedimentos agendados'}
            </p>
          </div>
          {!isAdmin && <Button onClick={() => setParametros({ novo: '1' })}><Calendar className="w-4 h-4 mr-2" /> Agendar consulta</Button>}
        </div>

        {!isAdmin && (novo || remarcando) && <AgendarOnline paciente={paciente} consulta={remarcando} aoAgendar={agendar} aoFechar={() => { setRemarcando(null); fecharNovo(); }} />}
        {cancelando && (
          <FormularioModal titulo="Cancelar consulta" campos={MOTIVO} registro={{}} textoSalvar="Cancelar consulta" aoFechar={() => setCancelando(null)}
            aoSalvar={async (d) => { await base44.portal.cancelar(cancelando.id, d.motivo); toast({ title: 'Consulta cancelada' }); await atualizar(); }}>
            <p className="text-sm text-slate-700">{format(parseISO(cancelando.data), "EEEE, dd 'de' MMMM", { locale: ptBR })}, às {cancelando.horario}{cancelando.profissional_nome && `, com ${cancelando.profissional_nome}`}. O horário fica livre para outra pessoa.</p>
          </FormularioModal>
        )}

        <Card className="border-none shadow-lg">
          <CardHeader className="bg-gradient-to-r from-cyan-500 to-teal-500 text-white rounded-t-lg">
            <CardTitle className="flex items-center gap-2">
              <Calendar className="w-5 h-5" />
              Próximas Consultas ({agendamentosFuturos.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6">
            {agendamentosFuturos.length === 0 ? (
              <div className="text-center py-12">
                <Calendar className="w-16 h-16 text-slate-300 mx-auto mb-4" />
                <p className="text-slate-500">Nenhuma consulta futura agendada</p>
              </div>
            ) : (
              <div className="space-y-4">
                {agendamentosFuturos.map((agendamento) => (
                  <AgendamentoCard key={agendamento.id} agendamento={agendamento} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-none shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-slate-600" />
              Histórico de Consultas ({agendamentosPassados.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6">
            {agendamentosPassados.length === 0 ? (
              <div className="text-center py-12">
                <Activity className="w-16 h-16 text-slate-300 mx-auto mb-4" />
                <p className="text-slate-500">Nenhuma consulta anterior</p>
              </div>
            ) : (
              <div className="space-y-4">
                {agendamentosPassados.slice(0, 10).map((agendamento) => (
                  <AgendamentoCard key={agendamento.id} agendamento={agendamento} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}