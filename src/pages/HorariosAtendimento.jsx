import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck2, CalendarOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { CLASSE_CAMPO, FormularioModal } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { hojeISO, paraData } from '@/lib/datas';
import { DIAS_SEMANA, horarioSeSobrepoe } from '@/lib/modulos/agenda';
import { CAMPOS } from '@/lib/modulos/campos';
import { ehProfissional } from '@/lib/modulos/equipe-paciente';
import { useGravar, useLista } from '@/lib/modulos/use-dados';

const ORDEM = [1, 2, 3, 4, 5, 6, 0];
const dia = (d) => paraData(d).toLocaleDateString('pt-BR');
const DIAS = { nome: 'dias', rotulo: 'Dias', tipo: 'marcacoes', padrao: [], opcoes: ORDEM.map((d) => ({ valor: d, rotulo: DIAS_SEMANA[d] })) };

export default function HorariosAtendimento() {
  const { user } = useAuth();
  const soMeus = ehProfissional(user);
  const { data: profissionais = [] } = useQuery({ queryKey: ['profissionais-equipe'], queryFn: () => base44.acessos.listarProfissionais() });
  const [escolhido, setEscolhido] = useState('');
  const profissional = soMeus ? user.id : escolhido || profissionais[0]?.id;
  const { linhas, carregando } = useLista('HorarioAtendimento', 'inicio', { filtro: { profissional_id: profissional } });
  const { linhas: todosBloqueios, carregando: carregandoBloqueios } = useLista('AgendaBloqueio', 'inicio');
  const horarios = useGravar('HorarioAtendimento', ['horarios-livres']);
  const bloqueios = useGravar('AgendaBloqueio', ['horarios-livres']);
  const [horario, setHorario] = useState(null);
  const [bloqueio, setBloqueio] = useState(null);
  const nomeDe = (id) => profissionais.find((p) => p.id === id)?.full_name || 'Profissional';
  const visiveis = todosBloqueios.filter((b) => b.fim >= hojeISO() && (!b.profissional_id || b.profissional_id === profissional));
  const online = linhas.some((h) => h.online);

  const salvarHorario = async ({ dias, ...dados }) => {
    if (dados.fim <= dados.inicio) throw new Error('O fim precisa ser depois do início.');
    const alvo = horario.id ? [Number(dados.dia_semana)] : dias || [];
    if (!alvo.length) throw new Error('Marque ao menos um dia.');
    const ocupado = alvo.find((d) => horarioSeSobrepoe(linhas, { ...dados, dia_semana: d, id: horario.id }));
    if (ocupado !== undefined) throw new Error(`${DIAS_SEMANA[ocupado]} já tem um período que se sobrepõe a este.`);
    for (const dia_semana of alvo) await horarios.salvar({ ...dados, dia_semana, profissional_id: profissional }, horario.id);
  };
  const salvarBloqueio = async (dados) => {
    if (dados.fim < dados.inicio) throw new Error('A data final precisa ser igual ou depois da inicial.');
    if (Boolean(dados.hora_inicio) !== Boolean(dados.hora_fim) || (dados.hora_inicio && dados.hora_fim <= dados.hora_inicio)) {
      throw new Error('Informe as duas horas, a final depois da inicial, ou deixe as duas vazias.');
    }
    const { clinica_toda: todos, ...resto } = dados;
    await bloqueios.salvar({ ...resto, profissional_id: todos ? null : profissional }, bloqueio.id);
  };

  return (
    <PageContainer>
      <PageHeader icon={CalendarCheck2} title="Horários de Atendimento" description="Dias e horas de cada profissional, folgas e o que abre no portal." iconClassName="from-[#1B365D] to-teal-700"
        actions={!soMeus && (
          <select aria-label="Profissional" value={profissional || ''} onChange={(e) => setEscolhido(e.target.value)} className={CLASSE_CAMPO}>
            {!profissionais.length && <option value="">Nenhum profissional ativo</option>}
            {profissionais.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
        )} />
      {profissional && (
        <>
          <Painel titulo="Semana" acoes={<Button size="sm" onClick={() => setHorario({})}><Plus /> Adicionar período</Button>}>
            <p className="px-5 py-3 text-sm text-slate-600 border-b border-slate-100">
              {carregando ? 'Carregando...' : !linhas.length ? 'Sem períodos cadastrados: a agenda não mostra horários livres e o portal não oferece este profissional.'
                : online ? 'Os períodos marcados com Portal aparecem para os pacientes marcarem sozinhos.' : 'Nenhum período está aberto no portal: só a clínica marca consultas.'}
            </p>
            <div className="divide-y divide-slate-100">
              {ORDEM.map((d) => {
                const doDia = linhas.filter((h) => h.dia_semana === d);
                return (
                  <div key={d} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                    <p className="w-24 text-sm font-bold text-slate-800">{DIAS_SEMANA[d]}</p>
                    <div className="flex flex-wrap gap-2">
                      {!doDia.length && <span className="text-sm text-slate-500">Não atende</span>}
                      {doDia.map((h) => (
                        <span key={h.id} className="inline-flex items-center gap-2 border border-slate-200 rounded-lg pl-3 pr-1 py-1 text-sm text-slate-700">
                          <span className="tabular-nums font-semibold">{h.inicio} às {h.fim}</span>
                          <span className="text-slate-500">{h.duracao} min</span>
                          {h.online && <Etiqueta cor="azul">Portal</Etiqueta>}
                          <button type="button" aria-label={`Editar ${DIAS_SEMANA[d]} ${h.inicio}`} title="Editar" onClick={() => setHorario(h)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><Pencil className="w-3.5 h-3.5" /></button>
                          <button type="button" aria-label={`Excluir ${DIAS_SEMANA[d]} ${h.inicio}`} title="Excluir" onClick={() => horarios.excluir(h, `${DIAS_SEMANA[d]}, ${h.inicio} às ${h.fim}`)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50"><Trash2 className="w-3.5 h-3.5" /></button>
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </Painel>
          <Painel titulo="Folgas e bloqueios" acoes={<Button size="sm" variant="outline" onClick={() => setBloqueio({})}><CalendarOff /> Bloquear agenda</Button>}>
            <Tabela linhas={visiveis} carregando={carregandoBloqueios} vazio="Nenhum bloqueio daqui para a frente." colunas={[
              { titulo: 'Quando', valor: (b) => `${dia(b.inicio)}${b.fim !== b.inicio ? ` a ${dia(b.fim)}` : ''}${b.hora_inicio ? `, ${b.hora_inicio} às ${b.hora_fim}` : ''}` },
              { titulo: 'Motivo', valor: (b) => b.motivo },
              { titulo: 'Vale para', valor: (b) => (b.profissional_id ? nomeDe(b.profissional_id) : 'Clínica toda') },
            ]} acoes={(b) => (!soMeus || b.profissional_id) && (
              <>
                <Button size="sm" variant="outline" onClick={() => setBloqueio({ ...b, clinica_toda: !b.profissional_id })}>Editar</Button>
                <Button size="sm" variant="ghost" onClick={() => bloqueios.excluir(b, 'este bloqueio')}>Excluir</Button>
              </>
            )} />
            <p className="px-5 py-3 text-xs text-slate-500 border-t border-slate-100">O bloqueio impede novas consultas. As que já estavam marcadas continuam na agenda: remarque ou cancele cada uma.</p>
          </Painel>
        </>
      )}
      {horario && <FormularioModal titulo={horario.id ? 'Editar período' : 'Adicionar período'} registro={horario} aoSalvar={salvarHorario} aoFechar={() => setHorario(null)}
        campos={horario.id ? [{ nome: 'dia_semana', rotulo: 'Dia', obrigatorio: true, opcoes: DIAS.opcoes }, ...CAMPOS.horarios_atendimento] : [DIAS, ...CAMPOS.horarios_atendimento]} />}
      {bloqueio && <FormularioModal titulo={bloqueio.id ? 'Editar bloqueio' : 'Bloquear agenda'} registro={bloqueio} aoSalvar={salvarBloqueio} aoFechar={() => setBloqueio(null)}
        campos={[...CAMPOS.agenda_bloqueios, ...(soMeus ? [] : [{ nome: 'clinica_toda', rotulo: 'Vale para a clínica toda', tipo: 'sim-nao', padrao: false }])]} />}
    </PageContainer>
  );
}
