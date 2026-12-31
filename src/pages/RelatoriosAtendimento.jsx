import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Indicador, Painel, Tabela } from '@/components/common/Blocos';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { hojeISO, paraData } from '@/lib/datas';
import { resumoDosAtendimentos } from '@/lib/modulos/atendimento';
import { ehProfissional } from '@/lib/modulos/equipe-paciente';
import { useLista, usePode } from '@/lib/modulos/use-dados';

const dia = (d) => paraData(d).toLocaleDateString('pt-BR');

export default function RelatoriosAtendimento() {
  const { user } = useAuth();
  const pode = usePode();
  const soMeus = ehProfissional(user);
  const [de, setDe] = useState(() => `${hojeISO().slice(0, 8)}01`);
  const [ate, setAte] = useState(hojeISO);
  const [escolhido, setEscolhido] = useState('');
  const { linhas: agendamentos, carregando } = useLista('Agendamento', '-data');
  const { linhas: evolucoes } = useLista('Evolucao', '-data_atendimento');
  const { data: profissionais = [] } = useQuery({ queryKey: ['profissionais-equipe'], queryFn: () => base44.acessos.listarProfissionais(), enabled: !soMeus });
  const profissional = soMeus ? user?.id : escolhido;
  const r = useMemo(() => resumoDosAtendimentos({ agendamentos, evolucoes, de, ate, profissional }), [agendamentos, evolucoes, de, ate, profissional]);

  return (
    <PageContainer>
      <PageHeader icon={BarChart3} title="Relatórios de Atendimento" description="Atendimentos, faltas, pacientes sem retorno e registros sem concluir." iconClassName="from-violet-600 to-[#1B365D]"
        actions={(
          <>
            <input type="date" aria-label="De" max={ate} value={de} onChange={(e) => e.target.value && setDe(e.target.value)} className={`${CLASSE_CAMPO} !w-auto`} />
            <input type="date" aria-label="Até" min={de} value={ate} onChange={(e) => e.target.value && setAte(e.target.value)} className={`${CLASSE_CAMPO} !w-auto`} />
            {!soMeus && (
              <select aria-label="Profissional" value={escolhido} onChange={(e) => setEscolhido(e.target.value)} className={`${CLASSE_CAMPO} !w-auto`}>
                <option value="">Todos os profissionais</option>
                {profissionais.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            )}
          </>
        )} />
      {carregando ? <Painel><p className="p-8 text-center text-slate-500">Carregando...</p></Painel> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <Indicador rotulo="Atendimentos" valor={r.atendimentos} />
            <Indicador rotulo="Pacientes atendidos" valor={r.pacientes} />
            <Indicador rotulo="Faltas" valor={`${r.faltas} (${r.taxa}%)`} cor={r.taxa >= 20 ? 'text-rose-700' : undefined} />
            <Indicador rotulo="Cancelamentos" valor={r.cancelados} />
            <Indicador rotulo="Marcadas pelo portal" valor={r.online} />
          </div>
          {!soMeus && (
            <Painel titulo="Por profissional">
              <Tabela linhas={r.porProfissional} vazio="Nenhuma consulta no período." colunas={[
                { titulo: 'Profissional', valor: (l) => <span className="font-semibold text-slate-800">{l.nome}</span> },
                { titulo: 'Atendimentos', direita: true, valor: (l) => l.atendimentos },
                { titulo: 'Faltas', direita: true, valor: (l) => `${l.faltas} (${l.taxa}%)` },
                { titulo: 'Cancelamentos', direita: true, valor: (l) => l.cancelados },
              ]} />
            </Painel>
          )}
          <Painel titulo={`Atendidos no período, sem próxima consulta (${r.semRetorno.length})`}>
            <Tabela linhas={r.semRetorno} vazio={r.pacientes ? 'Todos os pacientes atendidos têm consulta marcada.' : 'Nenhum paciente atendido no período.'} colunas={[
              { titulo: 'Paciente', valor: (a) => <span className="font-semibold text-slate-800">{a.paciente_nome}</span> },
              { titulo: 'Último atendimento', valor: (a) => dia(a.data) },
              { titulo: 'Profissional', valor: (a) => a.profissional_nome || '-' },
            ]} acoes={(a) => <Button asChild size="sm" variant="outline"><Link to={`/Prontuarios?paciente_id=${a.paciente_id}`}>Prontuário</Link></Button>} />
          </Painel>
          <Painel titulo={`Registros sem concluir, de qualquer data (${r.emAberto.length})`}>
            <Tabela linhas={r.emAberto} vazio="Nenhum registro em aberto." colunas={[
              { titulo: 'Paciente', valor: (e) => <span className="font-semibold text-slate-800">{e.paciente_nome}</span> },
              { titulo: 'Data', valor: (e) => dia(e.data_atendimento) },
              { titulo: 'Profissional', valor: (e) => e.profissional_nome || '-' },
            ]} acoes={(e) => pode('prontuarios.manage') && e.profissional_id === user?.id && <Button asChild size="sm" variant="outline"><Link to={`/Atendimento?evolucao_id=${e.id}`}>Continuar</Link></Button>} />
          </Painel>
        </>
      )}
    </PageContainer>
  );
}
