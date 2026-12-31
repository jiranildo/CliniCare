import React from 'react';
import { paraData } from '@/lib/datas';
import { CICLOS, EVENTOS } from '@/lib/modulos/empresas';
import { moeda } from '@/lib/modulos/financas';

const dia = (v) => paraData(v).toLocaleDateString('pt-BR');
const CAMPOS = {
  nome: ['Nome'], razao_social: ['Razão social'], documento: ['CNPJ ou CPF'], plano: ['Plano'], ciclo: ['Cobrança', (v) => CICLOS[v]], valor: ['Valor', moeda],
  inicio: ['Início', dia], fim: ['Validade', dia], limite_usuarios: ['Limite de usuários'], vencimento: ['Vencimento', dia], pago_em: ['Pago em', dia], forma: ['Forma'],
};
const texto = (v, formato = String) => (v == null ? 'vazio' : formato(v));

/** Só o que mudou, no formato "Valor: R$ 100 → R$ 150"; sem "antes", o que foi registrado. */
const mudancas = ({ antes, depois }) => Object.entries(CAMPOS)
  .filter(([c]) => depois && (antes ? antes[c] !== depois[c] : depois[c] != null))
  .map(([c, [rotulo, formato]]) => `${rotulo}: ${antes ? `${texto(antes[c], formato)} → ` : ''}${texto(depois[c], formato)}`);

export function Eventos({ eventos, comEmpresa }) {
  if (!eventos.length) return <p className="p-10 text-center text-sm text-slate-500">Nada registrado ainda.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {eventos.map((e) => (
        <li key={e.id} className="px-5 py-3 text-sm">
          <p className="font-semibold text-slate-800">{EVENTOS[e.tipo] || e.tipo}{comEmpresa && `: ${e.empresa}`}</p>
          {mudancas(e).length > 0 && <p className="text-slate-600 break-words">{mudancas(e).join(' · ')}</p>}
          {e.motivo && <p className="text-slate-600 break-words">Motivo: {e.motivo}</p>}
          <p className="text-xs text-slate-500 mt-0.5">{new Date(e.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · {e.autor_nome} ({e.autor_email})</p>
        </li>
      ))}
    </ul>
  );
}
