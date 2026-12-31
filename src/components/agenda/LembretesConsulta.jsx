import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { addDays } from 'date-fns';
import { MessageCircle, Send } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { useAuth } from '@/lib/AuthContext';
import { paraData, paraISO } from '@/lib/datas';
import { linkDoWhatsApp, textoDoLembrete } from '@/lib/modulos/agenda';
import { QUALQUER_PROFISSIONAL } from '@/lib/modulos/equipe-paciente';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';

/** Consultas do dia escolhido, com a mensagem pronta para o WhatsApp e a confirmação. */
export function LembretesConsulta() {
  const { user } = useAuth();
  const [data, setData] = useState(() => paraISO(addDays(new Date(), 1)));
  // Só a recepção: o profissional não vê o telefone de quem não é paciente dele.
  const pode = usePode();
  const ativo = pode('pacientes.view_all') && pode('agendamentos.manage', 'agenda.manage');
  const { linhas, carregando } = useLista('Agendamento', 'horario', { filtro: { data }, ativo });
  const { data: pacientes = [] } = useQuery({ queryKey: ['pacientes'], queryFn: () => base44.entities.Paciente.list('nome_completo'), enabled: ativo });
  const { salvar, atualizar } = useGravar('Agendamento', ['agendamentos', 'agendamentos-secretaria', 'fila']);
  const { data: servicos = [] } = useQuery({ queryKey: ['IntegracaoConfig', 'ativas'], queryFn: () => base44.integracoes.ativas(), enabled: ativo });
  const envio = useMutation({
    mutationFn: (id) => base44.integracoes.enviarLembrete(id),
    onSuccess: () => toast({ title: 'Lembrete enviado' }),
    onError: (e) => toast({ variant: 'destructive', title: 'Lembrete não enviado', description: e.message }),
    onSettled: atualizar,
  });
  if (!ativo) return null;
  const consultas = linhas.filter((a) => ['agendado', 'confirmado'].includes(a.status) && a.paciente_id);
  const empresa = user?.empresa?.nome;
  const mudar = (a, dados) => salvar(dados, a.id).catch((e) => toast({ variant: 'destructive', title: 'Consulta não alterada', description: e.message }));
  const pacienteDe = (a) => pacientes.find((p) => p.id === a.paciente_id);
  const link = (a) => linkDoWhatsApp(pacienteDe(a)?.telefone, textoDoLembrete(a, empresa));
  return (
    <Painel titulo={`Lembretes de ${paraData(data).toLocaleDateString('pt-BR')} (${consultas.length})`}
      acoes={<input type="date" aria-label="Dia das consultas" value={data} onChange={(e) => e.target.value && setData(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm bg-white" />}>
      <Tabela linhas={consultas} carregando={carregando} vazio="Nenhuma consulta para lembrar neste dia." colunas={[
        { titulo: 'Horário', valor: (a) => a.horario },
        { titulo: 'Paciente', valor: (a) => <span className="font-semibold text-slate-800">{a.paciente_nome}</span> },
        { titulo: 'Profissional', valor: (a) => a.profissional_nome || QUALQUER_PROFISSIONAL },
        { titulo: 'Situação', valor: (a) => (
          <span className="flex flex-wrap gap-1">
            <Etiqueta cor={a.status === 'confirmado' ? 'verde' : 'amarelo'}>{a.status === 'confirmado' ? 'Confirmada' : 'A confirmar'}</Etiqueta>
            {a.lembrete_em && <Etiqueta cor="azul">Lembrete feito</Etiqueta>}
          </span>
        ) },
      ]} acoes={(a) => (
        <>
          {servicos.includes('whatsapp') && link(a) && !pacienteDe(a)?.sem_lembrete_whatsapp && (
            <Button size="sm" variant="outline" disabled={envio.isPending} onClick={() => envio.mutate(a.id)}><Send /> Enviar lembrete</Button>
          )}
          {pacienteDe(a)?.sem_lembrete_whatsapp ? <span className="text-xs text-slate-500">Não quer lembretes</span> : link(a)
            ? <Button asChild size="sm" variant="outline"><a href={link(a)} target="_blank" rel="noopener noreferrer" onClick={() => mudar(a, { lembrete_em: new Date().toISOString() })}><MessageCircle /> WhatsApp</a></Button>
            : <span className="text-xs text-slate-500">Sem telefone válido</span>}
          {a.status === 'agendado' && <Button size="sm" onClick={() => mudar(a, { status: 'confirmado' })}>Confirmou</Button>}
        </>
      )} />
    </Painel>
  );
}
