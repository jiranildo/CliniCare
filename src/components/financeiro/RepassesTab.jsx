import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, Printer, Settings2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { CLASSE_CAMPO, FormularioModal } from '@/components/common/FormularioModal';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { hojeISO, paraData } from '@/lib/datas';
import { moeda, situacaoDoTitulo } from '@/lib/modulos/financas';
import { imprimirRepasse } from '@/lib/modulos/imprimir-financeiro';
import { repassesEmAberto, textoDaRegra } from '@/lib/modulos/recibos';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';

const dia = (v) => paraData(v).toLocaleDateString('pt-BR');
const REGRA = [
  { nome: 'tipo', rotulo: 'Como repassar', opcoes: [{ valor: 'percentual', rotulo: 'Percentual do valor recebido' }, { valor: 'fixo', rotulo: 'Valor fixo por pagamento' }], padrao: 'percentual', obrigatorio: true },
  { nome: 'valor', rotulo: 'Percentual (%) ou valor (R$)', tipo: 'numero', minimo: 0.01, obrigatorio: true, dica: 'O valor fixo nunca passa do que foi recebido.' },
];
const FECHAR = [{ nome: 'vencimento', rotulo: 'Pagar ao profissional até', tipo: 'data', padrao: 'hoje', obrigatorio: true }];
const MOTIVO = [{ nome: 'motivo', rotulo: 'Motivo do cancelamento', tipo: 'texto-longo', linhas: 3, obrigatorio: true }];
const SITUACAO = { aberto: ['amarelo', 'A pagar'], parcial: ['azul', 'Pago em parte'], vencido: ['vermelho', 'Vencido'], pago: ['verde', 'Pago'], cancelado: ['vermelho', 'Conta cancelada'] };

export default function RepassesTab({ pagamentos }) {
  const gerencia = usePode()('financeiro.manage');
  const cliente = useQueryClient();
  const [de, setDe] = useState(`${hojeISO().slice(0, 7)}-01`);
  const [ate, setAte] = useState(hojeISO());
  const [aberto, setAberto] = useState(null); // { acao: 'regra' | 'fechar' | 'cancelar', alvo }
  const { data: profissionais = [] } = useQuery({ queryKey: ['profissionais-equipe'], queryFn: () => base44.acessos.listarProfissionais() });
  const itens = useLista('RepasseItem', 'data_pagamento');
  const regras = useLista('RepasseRegra', 'created_at');
  const repasses = useLista('Repasse', '-created_at');
  const { linhas: titulos } = useLista('Titulo', '-vencimento');
  const { linhas: baixas } = useLista('TituloBaixa', '-data');
  const { linhas: [clinica] } = useLista('Clinica', 'nome');
  const regra = useGravar('RepasseRegra');
  const { atualizar } = useGravar('Repasse', ['RepasseItem', 'Titulo']);

  const carregando = itens.carregando || regras.carregando;
  const falhou = itens.erro || regras.erro || repasses.erro;
  const emAberto = repassesEmAberto({ pagamentos, itens: itens.linhas, regras: regras.linhas, de, ate });
  const porId = new Map(emAberto.map((g) => [g.id, g]));
  // Quem tem regra ou pagamento aparece; os demais da equipe também, para poder cadastrar a regra.
  const grupos = [...emAberto.filter((g) => g.id), ...profissionais.filter((p) => !porId.has(p.id)).map((p) => (
    { id: p.id, nome: p.full_name, regra: regras.linhas.find((r) => r.profissional_id === p.id), linhas: [], anteriores: 0, recebido: 0, total: 0 }))];
  const semProfissional = porId.get(null)?.linhas || [];
  const fechar = () => setAberto(null);
  // Pelo id: se algo mudar com a janela aberta, ela mostra o total novo.
  const fechando = aberto?.acao === 'fechar' && grupos.find((g) => g.id === aberto.alvo.id);

  const atribuir = async (pagamento, profissional_id) => {
    try {
      await base44.entities.Pagamento.update(pagamento.id, { profissional_id });
      await cliente.invalidateQueries({ queryKey: ['pagamentos'] });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Profissional não gravado', description: e.message });
    }
  };
  const fecharRepasse = async ({ vencimento }) => {
    try {
      await base44.financeiro.fecharRepasse({ profissional: fechando.id, de, ate, vencimento, total: fechando.total });
    } finally {
      await Promise.all([atualizar(), cliente.invalidateQueries({ queryKey: ['pagamentos'] })]);
    }
    toast({ title: 'Repasse fechado', description: 'A conta a pagar foi criada e espera aprovação em Contas a pagar e receber.' });
  };
  const cancelar = async ({ motivo }) => {
    await base44.financeiro.cancelarRepasse(aberto.alvo.id, motivo);
    await atualizar();
  };

  if (falhou) return <Painel titulo="Repasses"><p role="alert" className="p-10 text-center text-sm text-rose-700">Não foi possível carregar os repasses. Atualize a página.</p></Painel>;
  return (
    <div className="space-y-6">
      <Painel titulo="A repassar" acoes={<>
        <label className="text-xs font-semibold text-slate-600">Recebido de <input type="date" value={de} max={ate} onChange={(e) => e.target.value && setDe(e.target.value)} className={`${CLASSE_CAMPO} !w-auto ml-1`} /></label>
        <label className="text-xs font-semibold text-slate-600">até <input type="date" value={ate} min={de} max={hojeISO()} onChange={(e) => e.target.value && setAte(e.target.value)} className={`${CLASSE_CAMPO} !w-auto ml-1`} /></label>
      </>}>
        <Tabela carregando={carregando} linhas={grupos} vazio="Nenhum profissional na equipe." colunas={[
          { titulo: 'Profissional', valor: (g) => <><span className="font-semibold text-slate-800">{g.nome}</span>
            {g.anteriores > 0 && <span className="block text-xs text-amber-700">{g.anteriores} pagamento(s) antes deste período sem repasse</span>}</> },
          { titulo: 'Regra', valor: (g) => (g.regra ? textoDaRegra(g.regra) : <Etiqueta cor="amarelo">Sem regra</Etiqueta>) },
          { titulo: 'Pagamentos', valor: (g) => g.linhas.length, direita: true },
          { titulo: 'Recebido', valor: (g) => moeda(g.recebido), direita: true },
          { titulo: 'Repasse', valor: (g) => (g.regra ? <strong>{moeda(g.total)}</strong> : '-'), direita: true },
        ]} acoes={gerencia ? (g) => (
          <>
            <Button size="sm" variant="ghost" onClick={() => setAberto({ acao: 'regra', alvo: g })}><Settings2 /> Regra</Button>
            <Button size="sm" disabled={!g.total} onClick={() => setAberto({ acao: 'fechar', alvo: g })}>Fechar repasse</Button>
          </>
        ) : undefined} />
        <p className="px-5 py-3 text-xs text-slate-500 border-t border-slate-100">Entram só os pagamentos já quitados, pela data em que foram recebidos. Cada pagamento é repassado uma vez.</p>
      </Painel>

      {semProfissional.length > 0 && (
        <Painel titulo={`Pagamentos sem profissional no período (${semProfissional.length})`}>
          <Tabela linhas={semProfissional} colunas={[
            { titulo: 'Paciente', valor: (p) => p.paciente_nome || '-' },
            { titulo: 'Descrição', valor: (p) => p.descricao || p.tipo || '-' },
            { titulo: 'Pago em', valor: (p) => dia(p.data_pagamento) },
            { titulo: 'Recebido', valor: (p) => moeda(p.recebido), direita: true },
            { titulo: 'Profissional', valor: (p) => (gerencia ? (
              <select aria-label={`Profissional do pagamento de ${p.paciente_nome}`} value="" onChange={(e) => atribuir(p, e.target.value)} className={CLASSE_CAMPO}>
                <option value="">Escolher</option>
                {profissionais.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
              </select>
            ) : '-') },
          ]} />
        </Painel>
      )}

      <Painel titulo="Repasses fechados">
        <Tabela carregando={repasses.carregando} linhas={repasses.linhas} vazio="Nenhum repasse fechado." colunas={[
          { titulo: 'Profissional', valor: (r) => <span className="font-semibold text-slate-800">{r.profissional_nome}</span> },
          { titulo: 'Período', valor: (r) => `${dia(r.de)} a ${dia(r.ate)}` },
          { titulo: 'Pagamentos', valor: (r) => r.quantidade, direita: true },
          { titulo: 'Situação', valor: (r) => {
            if (r.cancelado_em) return <span title={r.cancelado_motivo}><Etiqueta>Cancelado</Etiqueta></span>;
            const titulo = titulos.find((t) => t.id === r.titulo_id);
            const [cor, texto] = titulo ? SITUACAO[situacaoDoTitulo(titulo, baixas).status] : ['cinza', 'Fechado'];
            return <Link to={`/Contas?abrir=${r.titulo_id}`} title="Abrir a conta a pagar" className="hover:underline"><Etiqueta cor={cor}>{texto}</Etiqueta></Link>;
          } },
          { titulo: 'Repasse', valor: (r) => moeda(r.valor), direita: true },
        ]} acoes={(r) => (
          <>
            <Button size="sm" variant="outline" onClick={() => imprimirRepasse(r, itens.linhas.filter((i) => i.repasse_id === r.id), clinica?.nome)}><Printer /> Demonstrativo</Button>
            {gerencia && !r.cancelado_em && <Button size="sm" variant="ghost" onClick={() => setAberto({ acao: 'cancelar', alvo: r })}><Ban /> Cancelar</Button>}
          </>
        )} />
      </Painel>

      {aberto?.acao === 'regra' && (
        <FormularioModal titulo={`Regra de repasse: ${aberto.alvo.nome}`} campos={REGRA} registro={aberto.alvo.regra} aoFechar={fechar}
          aoSalvar={async (d) => {
            if (d.tipo === 'percentual' && d.valor > 100) throw new Error('O percentual vai até 100.');
            await regra.salvar({ ...d, profissional_id: aberto.alvo.id }, aberto.alvo.regra?.id);
          }}>
          <p className="text-sm text-slate-600">Vale para os próximos fechamentos. Os já fechados não mudam.</p>
        </FormularioModal>
      )}
      {fechando && (
        <FormularioModal titulo="Fechar repasse" textoSalvar="Fechar repasse" campos={FECHAR} aoSalvar={fecharRepasse} aoFechar={fechar}>
          <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            {fechando.nome}: <strong>{moeda(fechando.total)}</strong> de {fechando.linhas.length} pagamento(s), recebidos de {dia(de)} a {dia(ate)}. Será criada uma conta a pagar com este valor.
          </p>
        </FormularioModal>
      )}
      {aberto?.acao === 'cancelar' && (
        <FormularioModal titulo="Cancelar repasse" textoSalvar="Cancelar repasse" campos={MOTIVO} aoSalvar={cancelar} aoFechar={fechar}>
          <p className="text-sm text-slate-600">A conta a pagar também é cancelada, e os pagamentos voltam para a lista. Se já houve baixa, estorne antes em Contas a pagar e receber.</p>
        </FormularioModal>
      )}
    </div>
  );
}
