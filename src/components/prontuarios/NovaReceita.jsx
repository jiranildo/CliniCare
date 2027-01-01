import React, { useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { alertasDoPaciente } from '@/lib/modulos/atendimento';
import { controladosEm, novoItem, retidosEm, textoDaReceita, VIAS } from '@/lib/modulos/receita';
import { useLista } from '@/lib/modulos/use-dados';
import { cn } from '@/lib/utils';

const ROTULO = 'block text-xs font-semibold text-slate-600 mb-1';
const AVISO = 'text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2';
const ERRO = 'text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2';

/** Receita simples, com um bloco por medicamento. Vira um documento clínico comum: depois de emitida, não muda. */
export function NovaReceita({ paciente, tipo, evolucao, aoEmitir, aoFechar }) {
  const { user } = useAuth();
  const { linhas: anamneses, carregando, erro: semAnamnese } = useLista('Anamnese', '-data_anamnese', { filtro: { paciente_id: paciente.id } });
  const alertas = alertasDoPaciente(anamneses).filter((a) => a.campo !== 'doencas_preexistentes');
  const [itens, setItens] = useState(() => [novoItem()]);
  const [endereco, setEndereco] = useState(paciente.endereco || '');
  const [orientacoes, setOrientacoes] = useState('');
  const [noPortal, setNoPortal] = useState(false);
  const [estado, setEstado] = useState({ enviando: false, erro: '' });
  const mudar = (chave, campo) => (e) => setItens((l) => l.map((i) => (i.chave === chave ? { ...i, [campo]: e.target.value } : i)));
  const nomes = itens.map((i) => i.medicamento).join('\n');
  const controlados = controladosEm(nomes);
  const retidos = retidosEm(nomes);
  const registro = user?.registro_profissional || user?.registro_conselho;

  const emitir = async (e) => {
    e.preventDefault();
    if (controlados.length) return;
    if (!endereco.trim() || itens.some((i) => !i.medicamento.trim() || !i.quantidade.trim() || !i.uso.trim())) {
      setEstado({ enviando: false, erro: 'Preencha o endereço do paciente e todos os campos de cada medicamento.' });
      return;
    }
    setEstado({ enviando: true, erro: '' });
    try {
      await aoEmitir({ paciente_id: paciente.id, tipo: tipo.nome, titulo: 'Receita', conteudo: textoDaReceita({ endereco, itens, orientacoes }),
        evolucao_id: evolucao?.id || null, liberado_em: noPortal ? new Date().toISOString() : null });
    } catch (err) {
      setEstado({ enviando: false, erro: err.message || 'Não foi possível emitir.' });
    }
  };

  return (
    <Modal aoFechar={aoFechar}>
      <form onSubmit={emitir} className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <h2 className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 text-lg font-black text-[#1B365D]">Nova receita</h2>
        <div className="p-6 overflow-y-auto rolagem-suave space-y-4">
          {alertas.map((a) => (
            <div key={a.campo} className={cn('rounded-lg border px-3 py-2 text-sm', a.atencao ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-slate-50 border-slate-200 text-slate-700')}>
              <p className="text-xs font-bold flex items-center gap-1.5">{a.atencao && <AlertTriangle className="w-3.5 h-3.5" />}{a.rotulo}</p>
              <p className="whitespace-pre-wrap break-words">{a.valor}</p>
            </div>
          ))}
          {semAnamnese && <p className={AVISO}>Não foi possível ler a anamnese. Confirme as alergias com o paciente.</p>}
          {!carregando && !semAnamnese && !alertas.some((a) => a.campo === 'alergias') && <p className={AVISO}>As alergias deste paciente não estão na anamnese. Confirme antes de receitar.</p>}

          {itens.map((i, n) => (
            <fieldset key={i.chave} className="rounded-xl border border-slate-200 p-4 space-y-3">
              <legend className="px-1 text-sm font-bold text-[#1B365D]">Medicamento {n + 1}</legend>
              <label className="block"><span className={ROTULO}>Nome, concentração e forma *</span>
                <input required value={i.medicamento} onChange={mudar(i.chave, 'medicamento')} placeholder="Dipirona 500 mg, comprimido" className={CLASSE_CAMPO} />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block"><span className={ROTULO}>Via *</span>
                  <select value={i.via} onChange={mudar(i.chave, 'via')} className={CLASSE_CAMPO}>{VIAS.map((v) => <option key={v}>{v}</option>)}</select>
                </label>
                <label className="block"><span className={ROTULO}>Quantidade *</span>
                  <input required value={i.quantidade} onChange={mudar(i.chave, 'quantidade')} placeholder="1 caixa com 20 comprimidos" className={CLASSE_CAMPO} />
                </label>
              </div>
              <label className="block"><span className={ROTULO}>Como usar *</span>
                <textarea required rows={2} value={i.uso} onChange={mudar(i.chave, 'uso')} placeholder="Tomar 1 comprimido a cada 6 horas, por 3 dias, se houver dor" className={CLASSE_CAMPO} />
              </label>
              {itens.length > 1 && <Button type="button" size="sm" variant="outline" onClick={() => setItens((l) => l.filter((x) => x.chave !== i.chave))}><Trash2 /> Retirar medicamento {n + 1}</Button>}
            </fieldset>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => setItens((l) => [...l, novoItem()])}><Plus /> Outro medicamento</Button>

          {controlados.length > 0 && <p role="alert" className={ERRO}><strong>{controlados.join(', ')}</strong>: medicamento de controle especial não pode sair em receita simples. Use o receituário próprio.</p>}
          {retidos.length > 0 && <p role="alert" className={AVISO}><strong>{retidos.join(', ')}</strong>: a farmácia retém esta receita. Imprima duas vias e assine à mão. A versão digital ainda não é possível pelo CliniCare.</p>}

          <label className="block"><span className={ROTULO}>Orientações</span>
            <textarea rows={3} value={orientacoes} onChange={(e) => setOrientacoes(e.target.value)} className={CLASSE_CAMPO} />
          </label>
          <label className="block"><span className={ROTULO}>Endereço do paciente *</span>
            <input required value={endereco} onChange={(e) => setEndereco(e.target.value)} className={CLASSE_CAMPO} />
            <span className="block text-[11px] text-slate-500 mt-1">A lei exige o endereço na receita. Mudar aqui não altera o cadastro.</span>
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-1" checked={noPortal} onChange={(e) => setNoPortal(e.target.checked)} />
            <span>Mostrar no portal do paciente{!paciente.acesso_plataforma_ativo && <span className="text-slate-500"> (o acesso deste paciente ao portal ainda não foi liberado no cadastro)</span>}</span>
          </label>
          <p className="text-xs text-slate-500">
            O sistema reconhece os controlados e antibióticos mais comuns, não todos. Ele também não compara o medicamento com as alergias nem com os outros remédios em uso. A conferência é do profissional.
          </p>
          {!registro && <p className={AVISO}>Seu cadastro está sem registro profissional. Preencha antes de assinar digitalmente: o PDF sairá com esse espaço em branco.</p>}
          {estado.erro && <p role="alert" className={ERRO}>{estado.erro}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button type="submit" disabled={estado.enviando || controlados.length > 0}>{estado.enviando ? 'Emitindo...' : 'Emitir receita'}</Button>
        </div>
      </form>
    </Modal>
  );
}
