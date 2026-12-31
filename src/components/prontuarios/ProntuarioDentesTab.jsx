import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { FormularioModal } from '@/components/common/FormularioModal';
import { LegendaDentes, MapaDentes } from '@/components/especialidades/MapaDentes';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { hojeISO, paraData } from '@/lib/datas';
import { idadeEmAnos } from '@/lib/ia-privacidade';
import { DENTICOES, denticaoPelaIdade, descreverDente, estadoDosDentes, FACES, facesEmTexto, nomeDaFace, SITUACOES } from '@/lib/modulos/odontograma';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';
import { isAdminRole } from '@/lib/rbac/access-control';

const COR = { tratar: 'vermelho', feito: 'azul', neutro: 'cinza' };
const MOTIVO = [{ nome: 'anulado_motivo', rotulo: 'Motivo da anulação', tipo: 'texto-longo', obrigatorio: true, dica: 'O registro continua no histórico, mas deixa de contar no mapa.' }];
const dia = (d) => paraData(d).toLocaleDateString('pt-BR');
const diaDoRegistro = (r) => new Date(r.created_at).toLocaleDateString('pt-BR');

/** Mapa dos dentes do paciente, com o histórico de cada dente por atendimento. */
export default function ProntuarioDentesTab({ paciente, evolucoes }) {
  const { user } = useAuth();
  const podeRegistrar = usePode()('prontuarios.manage');
  const { linhas, carregando } = useLista('RegistroDental', '-created_at', { filtro: { paciente_id: paciente.id } });
  const { salvar } = useGravar('RegistroDental');
  const [denticao, setDenticao] = useState(() => denticaoPelaIdade(idadeEmAnos(paciente.data_nascimento)));
  const [dente, setDente] = useState(null);
  const [ate, setAte] = useState('');
  const [registrando, setRegistrando] = useState(false);
  const [anulando, setAnulando] = useState(null);

  // Um ponto no tempo por dia com registro: o último do dia (a lista vem do mais novo para o mais antigo).
  const dias = [...new Map([...linhas].reverse().map((r) => [diaDoRegistro(r), r.created_at])).entries()].reverse();
  const estado = estadoDosDentes(linhas, ate);
  const historico = linhas.filter((r) => (!dente || r.dente === dente) && (!ate || r.created_at <= ate));
  const podeAnular = (r) => podeRegistrar && !r.anulado_em && (r.profissional_id === user?.id || isAdminRole(user?.role));
  const atendimento = (id) => evolucoes.find((e) => e.id === id);
  const deHoje = evolucoes.find((e) => e.profissional_id === user?.id && String(e.data_atendimento).slice(0, 10) === hojeISO());
  const classe = 'px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white';

  const campos = dente && [
    { nome: 'situacao', rotulo: 'Situação', obrigatorio: true, largo: true, opcoes: Object.entries(SITUACOES).map(([valor, s]) => ({ valor, rotulo: s.rotulo })) },
    { nome: 'faces', rotulo: 'Faces', tipo: 'marcacoes', padrao: [], quando: (d) => SITUACOES[d.situacao]?.face || d.situacao === 'higido',
      opcoes: FACES.map((f) => ({ valor: f, rotulo: nomeDaFace(dente, f) })), dica: 'Em Hígido, deixe sem marcar para valer no dente inteiro.' },
    { nome: 'evolucao_id', rotulo: 'Atendimento', largo: true, padrao: deHoje?.id || '', dica: evolucoes.length ? undefined : 'Este paciente ainda não tem atendimento registrado.',
      opcoes: evolucoes.map((e) => ({ valor: e.id, rotulo: [dia(e.data_atendimento), e.profissional_nome, e.queixa].filter(Boolean).join(' · ') })) },
    { nome: 'observacao', rotulo: 'Observação', tipo: 'texto-longo' },
  ];
  const registrar = async (dados) => {
    if (SITUACOES[dados.situacao].face && !dados.faces?.length) throw new Error('Marque ao menos uma face do dente.');
    await salvar({ ...dados, faces: dados.faces || [], dente, paciente_id: paciente.id });
    setAte('');
  };

  return (
    <div className="space-y-6">
      <Painel titulo="Mapa dos dentes" acoes={(
        <>
          {dias.length > 1 && (
            <select aria-label="Situação em" value={ate} onChange={(e) => setAte(e.target.value)} className={classe}>
              <option value="">Situação atual</option>
              {dias.slice(1).map(([rotulo, quando]) => <option key={quando} value={quando}>Como estava em {rotulo}</option>)}
            </select>
          )}
          <select aria-label="Dentição" value={denticao} onChange={(e) => { setDenticao(e.target.value); setDente(null); }} className={classe}>
            {Object.entries(DENTICOES).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
        </>
      )}>
        <MapaDentes denticao={denticao} estado={estado} escolhido={dente} aoEscolher={(n) => setDente(n === dente ? null : n)} />
        <div className="px-5 py-3 border-t border-slate-100 min-h-[57px] flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
          {dente ? <p className="text-slate-700"><strong>Dente {dente}:</strong> {descreverDente(dente, estado[dente])}</p>
            : <p className="text-slate-500">Escolha um dente para ver o histórico dele{podeRegistrar && ' ou registrar'}.</p>}
          {dente && podeRegistrar && <Button size="sm" onClick={() => setRegistrando(true)}><Plus /> Registrar no dente {dente}</Button>}
        </div>
        <LegendaDentes />
      </Painel>

      <Painel titulo={dente ? `Histórico do dente ${dente}` : 'Histórico'} acoes={dente && <Button size="sm" variant="outline" onClick={() => setDente(null)}>Ver todos</Button>}>
        <Tabela linhas={historico} carregando={carregando} vazio="Nenhum registro." colunas={[
          { titulo: 'Data', valor: diaDoRegistro },
          { titulo: 'Dente', valor: (r) => r.dente },
          { titulo: 'Situação', valor: (r) => (
            <>
              <Etiqueta cor={r.anulado_em ? 'cinza' : COR[SITUACOES[r.situacao]?.cor]}>{SITUACOES[r.situacao]?.rotulo}</Etiqueta>
              {r.faces?.length > 0 && <span className="block text-xs text-slate-500 mt-1">{facesEmTexto(r)}</span>}
              {r.observacao && <span className="block text-xs text-slate-600 mt-1 whitespace-pre-wrap break-words">{r.observacao}</span>}
              {r.anulado_em && <span className="block text-xs text-rose-700 mt-1">Anulado por {r.anulado_por}: {r.anulado_motivo}</span>}
            </>
          ) },
          { titulo: 'Atendimento', valor: (r) => (atendimento(r.evolucao_id) ? dia(atendimento(r.evolucao_id).data_atendimento) : '-') },
          { titulo: 'Profissional', valor: (r) => r.profissional_nome || '-' },
        ]} acoes={(r) => podeAnular(r) && <Button size="sm" variant="outline" onClick={() => setAnulando(r)}>Anular</Button>} />
      </Painel>

      {registrando && <FormularioModal titulo={`Dente ${dente}`} campos={campos} registro={{}} textoSalvar="Registrar" aoSalvar={registrar} aoFechar={() => setRegistrando(false)} />}
      {anulando && <FormularioModal titulo={`Anular registro do dente ${anulando.dente}`} campos={MOTIVO} registro={{}} textoSalvar="Anular registro"
        aoSalvar={(d) => salvar(d, anulando.id)} aoFechar={() => setAnulando(null)} />}
    </div>
  );
}

/** O que foi marcado no mapa em um atendimento. */
export function DentesDoAtendimento({ registros }) {
  const validos = registros.filter((r) => !r.anulado_em);
  if (!validos.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
      <p className="font-bold text-slate-800 mb-2">Mapa dos dentes</p>
      <ul className="space-y-1 text-slate-600">
        {validos.map((r) => <li key={r.id}><strong className="text-slate-700">{r.dente}</strong> {SITUACOES[r.situacao]?.rotulo}{r.faces?.length > 0 && ` (${facesEmTexto(r).toLowerCase()})`}</li>)}
      </ul>
    </div>
  );
}
