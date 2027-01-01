import React, { useEffect, useId, useRef } from 'react';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { CampoFonetico } from '@/components/especialidades/CampoFonetico';
import { useAuth } from '@/lib/AuthContext';
import { modelosDoUso, modelosPara, modeloSugerido, novaFicha, respondidas, respostaLegivel } from '@/lib/modulos/especialidades';
import { useLista } from '@/lib/modulos/use-dados';

const LARGAS = ['texto-longo', 'fonetica'];

function Pergunta({ item, mudar }) {
  const id = useId();
  const comum = { id, value: item.valor ?? '', required: item.obrigatorio, onChange: (e) => mudar(e.target.value), className: CLASSE_CAMPO };
  const opcoes = item.tipo === 'sim-nao' ? ['Sim', 'Não'] : item.tipo === 'opcoes' && (item.opcoes || []);
  return (
    <div className={LARGAS.includes(item.tipo) ? 'sm:col-span-2' : ''}>
      <label htmlFor={id} className="block text-xs font-semibold text-slate-600 mb-1">{item.rotulo}{item.obrigatorio && ' *'}</label>
      {opcoes ? (
        <select {...comum}>
          <option value="">Não informado</option>
          {opcoes.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : item.tipo === 'fonetica' ? <CampoFonetico id={id} valor={item.valor} mudar={mudar} obrigatorio={item.obrigatorio} />
        : item.tipo === 'texto-longo' ? <textarea {...comum} rows={2} />
        : <input {...comum} type={{ numero: 'number', data: 'date' }[item.tipo] || 'text'} step={item.tipo === 'numero' ? 'any' : undefined} />}
    </div>
  );
}

/** Perguntas da especialidade dentro da anamnese (`tipo` anamnese) ou do atendimento. */
export function FichaEspecialidade({ tipo, valor, mudar, novo }) {
  const id = useId();
  const minhas = useAuth().user?.especialidades;
  const { linhas } = useLista('ModeloClinico', 'nome');
  const { linhas: tipos } = useLista('TipoModelo', 'nome');
  const modelos = modelosPara(modelosDoUso(linhas, tipos, tipo), minhas);
  // Registro novo já abre com a ficha da especialidade de quem atende.
  const sugerido = novo && !valor && minhas?.length ? modeloSugerido(modelos, tipos) : null;
  const sugeriu = useRef(false);
  useEffect(() => {
    if (!sugerido || sugeriu.current) return;
    sugeriu.current = true;
    mudar(novaFicha(sugerido));
  }, [sugerido, mudar]);

  if (!modelos.length && !valor) return null;
  const trocar = (modeloId) => {
    if (respondidas(valor).length && !window.confirm('Trocar a ficha apaga as respostas já preenchidas nela. Continuar?')) return;
    const modelo = modelos.find((m) => m.id === modeloId);
    mudar(modelo ? novaFicha(modelo) : null);
  };
  const atual = valor?.modelo_id || '';
  return (
    <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
      <div>
        <label htmlFor={id} className="block text-sm font-bold text-slate-800 mb-1">Ficha da especialidade</label>
        <select id={id} value={atual} onChange={(e) => trocar(e.target.value)} className={CLASSE_CAMPO}>
          <option value="">Nenhuma</option>
          {valor && !modelos.some((m) => m.id === atual) && <option value={atual}>{valor.modelo}</option>}
          {modelos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
        </select>
      </div>
      {valor && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {valor.itens.map((item, n) => (
            <Pergunta key={n} item={item} mudar={(v) => mudar({ ...valor, itens: valor.itens.map((x, i) => (i === n ? { ...x, valor: v } : x)) })} />
          ))}
        </div>
      )}
    </section>
  );
}

export function LeituraDaFicha({ ficha }) {
  const itens = respondidas(ficha);
  if (!itens.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <p className="text-sm font-bold text-slate-800 mb-2">{ficha.modelo}</p>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        {itens.map((i, n) => (
          <div key={n} className={LARGAS.includes(i.tipo) ? 'sm:col-span-2' : ''}>
            <dt className="font-semibold text-slate-700">{i.rotulo}</dt>
            <dd className="text-slate-600 whitespace-pre-wrap break-words">{respostaLegivel(i)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
