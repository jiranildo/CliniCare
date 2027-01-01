import React, { useId, useState } from 'react';
import { X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/ui/button';
import { hojeISO } from '@/lib/datas';

export const CLASSE_CAMPO =
  'w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B365D]/15 focus:border-[#1B365D]';

const inicial = (campo) => (campo.padrao === 'hoje' ? hojeISO() : campo.padrao ?? '');

function Campo({ campo, valor, mudar, referencias }) {
  const id = useId();
  const comum = { id, required: campo.obrigatorio, value: valor ?? '', onChange: (e) => mudar(e.target.value), className: CLASSE_CAMPO };
  const opcoes = campo.referencia ? referencias[campo.referencia] || [] : campo.opcoes;
  const { Componente } = campo;
  const largo = campo.largo || Componente || ['texto-longo', 'marcacoes'].includes(campo.tipo);

  let controle;
  if (Componente) {
    controle = <Componente valor={valor} mudar={mudar} />;
  } else if (campo.tipo === 'marcacoes') {
    controle = (
      <div className="flex flex-wrap gap-3" role="group" aria-labelledby={`${id}-r`}>
        {opcoes.map((o) => (
          <label key={o.valor} className="flex items-center gap-1.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={(valor || []).includes(o.valor)}
              onChange={(e) => mudar(e.target.checked ? [...(valor || []), o.valor] : valor.filter((v) => v !== o.valor))}
            />
            {o.rotulo}
          </label>
        ))}
      </div>
    );
  } else if (campo.tipo === 'sim-nao') {
    controle = (
      <select {...comum} value={valor ? 'sim' : 'nao'} onChange={(e) => mudar(e.target.value === 'sim')}>
        <option value="sim">Sim</option>
        <option value="nao">Não</option>
      </select>
    );
  } else if (opcoes) {
    controle = (
      <select {...comum}>
        {(!campo.obrigatorio || campo.referencia || !valor) && <option value="">Selecione</option>}
        {opcoes.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
      </select>
    );
  } else if (campo.tipo === 'texto-longo') {
    controle = <textarea {...comum} rows={campo.linhas || 4} maxLength={campo.maximo} />;
  } else {
    const tipo = { numero: 'number', data: 'date', hora: 'time', email: 'email', url: 'url', senha: 'password' }[campo.tipo] || 'text';
    const limites = campo.tipo === 'numero'
      ? { min: campo.minimo, max: campo.maximo, step: campo.passo || 0.01 }
      : { minLength: campo.minimo };
    controle = <input {...comum} type={tipo} {...limites} autoComplete={campo.tipo === 'senha' ? 'new-password' : undefined} />;
  }

  return (
    <div className={largo ? 'sm:col-span-2' : ''}>
      <label id={`${id}-r`} htmlFor={Componente || campo.tipo === 'marcacoes' ? undefined : id} className="block text-xs font-semibold text-slate-600 mb-1">
        {campo.rotulo}{campo.obrigatorio && ' *'}
      </label>
      {controle}
      {campo.dica && <p className="text-[11px] text-slate-500 mt-1">{campo.dica}</p>}
    </div>
  );
}

/** Formulário padrão em modal, montado a partir de src/lib/modulos/campos.js. */
export function FormularioModal({ titulo, campos, registro, referencias = {}, aoSalvar, aoFechar, textoSalvar = 'Salvar', children }) {
  const visiveis = campos.filter((c) => !(registro?.id && c.soNovo));
  const [dados, setDados] = useState(() => Object.fromEntries(visiveis.map((c) => [c.nome, registro?.[c.nome] ?? inicial(c)])));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const aparece = (c) => !c.quando || c.quando(dados);

  const salvar = async (e) => {
    e.preventDefault();
    setErro('');
    setSalvando(true);
    try {
      await aoSalvar(Object.fromEntries(visiveis.map((c) => {
        const v = dados[c.nome];
        if (!aparece(c) || v === '') return [c.nome, null];
        return [c.nome, c.tipo === 'numero' ? Number(v) : v];
      })));
      aoFechar();
    } catch (err) {
      setErro(err?.message || 'Não foi possível salvar.');
      setSalvando(false);
    }
  };

  return (
    <Modal aoFechar={aoFechar}>
      <form onSubmit={salvar} className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <h2 className="text-lg font-black text-[#1B365D]">{titulo}</h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto rolagem-suave space-y-4">
          {children}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {visiveis.filter(aparece).map((c) => (
              <Campo key={c.nome} campo={c} valor={dados[c.nome]} referencias={referencias}
                mudar={(v) => setDados((d) => ({ ...d, [c.nome]: v }))} />
            ))}
          </div>
          {erro && <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{erro}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button type="submit" disabled={salvando}>{salvando ? 'Salvando...' : textoSalvar}</Button>
        </div>
      </form>
    </Modal>
  );
}
