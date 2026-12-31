import React, { useRef } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { TIPOS_PERGUNTA, VARIAVEIS } from '@/lib/modulos/especialidades';

const Acao = ({ rotulo, icone: Icone, ...props }) => (
  <button type="button" aria-label={rotulo} title={rotulo} className="p-1.5 rounded-lg text-slate-500 hover:text-[#1B365D] hover:bg-slate-100 disabled:opacity-30" {...props}>
    <Icone className="w-4 h-4" />
  </button>
);

/** Perguntas de uma ficha: incluir, ordenar e remover. */
export function EditorDePerguntas({ valor, mudar }) {
  const itens = valor || [];
  const alterar = (n, dados) => mudar(itens.map((x, i) => (i === n ? { ...x, ...dados } : x)));
  const mover = (n, para) => {
    const nova = [...itens];
    nova.splice(para, 0, nova.splice(n, 1)[0]);
    mudar(nova);
  };
  return (
    <div className="space-y-2">
      {itens.map((item, n) => (
        <div key={n} className="rounded-lg border border-slate-200 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label={`Pergunta ${n + 1}`} placeholder="Pergunta" required value={item.rotulo} onChange={(e) => alterar(n, { rotulo: e.target.value })} className={`${CLASSE_CAMPO} flex-1 min-w-[180px]`} />
            <select aria-label={`Tipo da pergunta ${n + 1}`} value={item.tipo} onChange={(e) => alterar(n, { tipo: e.target.value })} className={`${CLASSE_CAMPO} !w-40`}>
              {Object.entries(TIPOS_PERGUNTA).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input type="checkbox" checked={Boolean(item.obrigatorio)} onChange={(e) => alterar(n, { obrigatorio: e.target.checked })} /> Obrigatória
            </label>
            <Acao rotulo="Subir" icone={ArrowUp} disabled={n === 0} onClick={() => mover(n, n - 1)} />
            <Acao rotulo="Descer" icone={ArrowDown} disabled={n === itens.length - 1} onClick={() => mover(n, n + 1)} />
            <Acao rotulo="Remover pergunta" icone={Trash2} onClick={() => mudar(itens.filter((_, i) => i !== n))} />
          </div>
          {item.tipo === 'opcoes' && (
            <textarea aria-label={`Opções da pergunta ${n + 1}`} placeholder="Uma opção por linha" required rows={3} value={(item.opcoes || []).join('\n')}
              onChange={(e) => alterar(n, { opcoes: e.target.value.split('\n') })} className={CLASSE_CAMPO} />
          )}
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => mudar([...itens, { rotulo: '', tipo: 'texto' }])}><Plus /> Adicionar pergunta</Button>
    </div>
  );
}

/** Texto de um documento, com botões que inserem os dados preenchidos na emissão. */
export function EditorDeTexto({ valor, mudar }) {
  const caixa = useRef(null);
  const inserir = (nome) => {
    const { selectionStart: a, selectionEnd: b } = caixa.current;
    const texto = valor || '';
    mudar(`${texto.slice(0, a)}{${nome}}${texto.slice(b)}`);
    caixa.current.focus();
  };
  return (
    <div className="space-y-2">
      <textarea ref={caixa} aria-label="Texto do documento" required rows={12} value={valor || ''} onChange={(e) => mudar(e.target.value)} className={CLASSE_CAMPO} />
      <p className="text-[11px] text-slate-500">Clique para inserir um dado que o sistema preenche na emissão:</p>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(VARIAVEIS).map(([nome, rotulo]) => (
          <button key={nome} type="button" onClick={() => inserir(nome)} className="px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-100">{rotulo}</button>
        ))}
      </div>
    </div>
  );
}
