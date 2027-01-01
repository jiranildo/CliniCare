import React, { useState } from 'react';
import { ArrowLeftRight, Ban, Check, HandCoins, Plus, Undo2, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Abas, Busca, Etiqueta, Indicador, Painel, Tabela } from '@/components/common/Blocos';
import { CadastroSimples } from '@/components/common/CadastroSimples';
import { CLASSE_CAMPO, FormularioModal } from '@/components/common/FormularioModal';
import { Modal } from '@/components/common/Modal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { useFinancas } from '@/components/financeiro/use-financas';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { hojeISO, paraData } from '@/lib/datas';
import { CAMPOS } from '@/lib/modulos/campos';
import { centavos, gerarParcelas, moeda, recorrentesDoMes, situacaoDoTitulo } from '@/lib/modulos/financas';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';
import { useEstadoDaUrl } from '@/lib/use-busca-da-url';

const dia = (d) => paraData(d).toLocaleDateString('pt-BR');
const SITUACAO = {
  aberto: ['azul', 'Em aberto'], parcial: ['amarelo', 'Baixa parcial'], vencido: ['vermelho', 'Vencido'], pago: ['verde', 'Quitado'], cancelado: ['cinza', 'Cancelado'],
};
const somar = (lista) => lista.reduce((s, t) => s + centavos(t.saldo), 0) / 100;

function Recorrentes({ financas, gerencia, titulos }) {
  const { linhas } = useLista('DespesaRecorrente', 'descricao');
  const { atualizar } = useGravar('Titulo');
  const [mes, setMes] = useState(hojeISO().slice(0, 7));
  const [gerando, setGerando] = useState(false);
  const faltam = mes ? recorrentesDoMes(linhas, titulos, mes) : [];
  const gerar = async () => {
    setGerando(true);
    let criados = 0;
    try {
      for (const t of faltam) {
        await base44.entities.Titulo.create(t);
        criados += 1;
      }
      toast({ title: `${criados} título(s) gerado(s)` });
    } catch (e) {
      toast({ variant: 'destructive', title: `Parou após gerar ${criados} de ${faltam.length}`, description: e.message });
    } finally {
      await atualizar();
      setGerando(false);
    }
  };
  return (
    <>
      {gerencia && (
        <Painel titulo="Gerar títulos do mês" acoes={<>
          <input type="month" aria-label="Mês" value={mes} onChange={(e) => setMes(e.target.value)} className={`${CLASSE_CAMPO} w-44`} />
          <Button disabled={gerando || !faltam.length} onClick={gerar}>{faltam.length ? `Gerar ${faltam.length}` : 'Tudo gerado'}</Button>
        </>} />
      )}
      <CadastroSimples titulo="Despesas recorrentes" singular="despesa recorrente" entidade="DespesaRecorrente" ordem="descricao" campos={CAMPOS.despesas_recorrentes}
        referencias={financas.referencias} podeEditar={gerencia}
        colunas={[
          { titulo: 'Descrição', valor: (r) => r.descricao }, { titulo: 'Dia', valor: (r) => r.dia_vencimento },
          { titulo: 'Situação', valor: (r) => <Etiqueta cor={r.ativa ? 'verde' : 'cinza'}>{r.ativa ? 'Ativa' : 'Inativa'}</Etiqueta> },
          { titulo: 'Valor', direita: true, valor: (r) => moeda(r.valor) },
        ]} />
    </>
  );
}

export default function Contas() {
  const pode = usePode();
  const financas = useFinancas();
  const { salvar, excluir, atualizar } = useGravar('Titulo', ['TituloBaixa']);
  const baixa = useGravar('TituloBaixa');
  const [aba, setAba] = useState('PAGAR');
  const [filtro, setFiltro] = useState('pendentes');
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState(null);
  const [baixandoId, setBaixandoId] = useState(null);
  const [vendoId, setVendoId] = useEstadoDaUrl('abrir', null);
  const [ocupado, setOcupado] = useState(false);
  const gerencia = pode('financeiro.manage');
  const aprova = pode('financeiro.aprovar');

  const nomeEmpresa = new Map(financas.empresas.map((e) => [e.id, e.nome]));
  const nomeConta = new Map(financas.contas.map((c) => [c.id, c.nome]));
  const todos = financas.titulos.map((t) => ({ ...t, ...situacaoDoTitulo(t, financas.baixas) }));
  const doLado = todos.filter((t) => t.lado === aba);
  const q = busca.trim().toLowerCase();
  const linhas = doLado.filter((t) =>
    (filtro === 'todos' || (filtro === 'pendentes' ? t.saldo > 0 : filtro === 'aprovar' ? t.saldo > 0 && !t.aprovado : t.status === filtro))
    && (!q || `${t.descricao} ${t.documento || ''} ${nomeEmpresa.get(t.empresa_id) || ''}`.toLowerCase().includes(q)));
  const baixando = todos.find((t) => t.id === baixandoId);
  const vendo = todos.find((t) => t.id === vendoId);
  const vence30 = hojeISO().slice(0, 7);

  const mudar = async (dados, id) => {
    setOcupado(true);
    try { await salvar(dados, id); } catch (e) {
      toast({ variant: 'destructive', title: 'Não foi possível atualizar o título', description: e.message });
    } finally { setOcupado(false); }
  };
  const gravar = async (dados) => {
    if (dados.vencimento < dados.emissao) throw new Error('O vencimento não pode ser antes da emissão.');
    if (editando.id) return salvar(dados, editando.id);
    const parcelas = gerarParcelas({ ...dados, lado: aba });
    let criadas = 0;
    try {
      for (const p of parcelas) {
        await base44.entities.Titulo.create(p);
        criadas += 1;
      }
    } catch (e) {
      throw new Error(criadas ? `Foram criadas ${criadas} de ${parcelas.length} parcelas. Confira a lista antes de tentar de novo. ${e.message}` : e.message);
    } finally { await atualizar(); }
  };

  return (
    <PageContainer>
      <PageHeader icon={ArrowLeftRight} iconClassName="from-teal-600 to-emerald-700" title="Contas a pagar e receber"
        description="Fornecedores, convênios e outras contas. Mensalidades de pacientes ficam em Gestão Financeira."
        actions={gerencia && aba !== 'RECORRENTES' && <Button onClick={() => setEditando({})}><Plus /> {aba === 'PAGAR' ? 'Nova conta a pagar' : 'Nova conta a receber'}</Button>} />
      <Abas abas={{ PAGAR: 'A pagar', RECEBER: 'A receber', RECORRENTES: 'Recorrentes' }} ativa={aba} mudar={setAba} />
      {aba === 'RECORRENTES' ? <Recorrentes financas={financas} gerencia={gerencia} titulos={financas.titulos} /> : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Indicador rotulo="Em aberto" valor={moeda(somar(doLado))} />
            <Indicador rotulo="Vencido" valor={moeda(somar(doLado.filter((t) => t.status === 'vencido')))} cor="text-rose-700" />
            <Indicador rotulo="Vence neste mês" valor={moeda(somar(doLado.filter((t) => t.vencimento.startsWith(vence30))))} />
          </div>
          <Painel>
            <div className="p-4 flex flex-wrap gap-3 border-b border-slate-100">
              <Busca valor={busca} mudar={setBusca} rotulo="Buscar por descrição, documento ou empresa" />
              <select aria-label="Situação" value={filtro} onChange={(e) => setFiltro(e.target.value)} className={`${CLASSE_CAMPO} sm:w-56`}>
                <option value="pendentes">Pendentes</option>
                {aba === 'PAGAR' && <option value="aprovar">Aguardando aprovação</option>}
                <option value="todos">Todos</option>
                {Object.entries(SITUACAO).map(([v, [, r]]) => <option key={v} value={v}>{r}</option>)}
              </select>
            </div>
            <Tabela linhas={linhas} carregando={financas.carregando} vazio="Nenhum título nesta situação." aoAbrir={(t) => setVendoId(t.id)}
              colunas={[
                { titulo: 'Descrição', valor: (t) => `${t.descricao}${t.parcelas > 1 ? ` (${t.parcela}/${t.parcelas})` : ''}` },
                { titulo: 'Empresa', valor: (t) => nomeEmpresa.get(t.empresa_id) || '-' }, { titulo: 'Vencimento', valor: (t) => dia(t.vencimento) },
                { titulo: 'Situação', valor: (t) => <div className="flex flex-wrap gap-1"><Etiqueta cor={SITUACAO[t.status][0]}>{SITUACAO[t.status][1]}</Etiqueta>{aba === 'PAGAR' && !t.aprovado && !t.cancelado && <Etiqueta cor="amarelo">A aprovar</Etiqueta>}</div> },
                { titulo: 'Valor', direita: true, valor: (t) => moeda(t.valor) }, { titulo: 'Saldo', direita: true, valor: (t) => moeda(t.saldo) },
              ]}
              acoes={(t) => t.saldo > 0 && <>
                {aba === 'PAGAR' && aprova && !t.aprovado && <Button size="sm" variant="outline" disabled={ocupado} onClick={() => mudar({ aprovado: true }, t.id)}><Check /> Aprovar</Button>}
                {gerencia && (aba === 'RECEBER' || t.aprovado) && <Button size="sm" variant="outline" onClick={() => setBaixandoId(t.id)}><HandCoins /> Dar baixa</Button>}
              </>} />
          </Painel>
        </>
      )}

      {editando && <FormularioModal titulo={editando.id ? 'Editar título' : aba === 'PAGAR' ? 'Nova conta a pagar' : 'Nova conta a receber'} campos={CAMPOS.titulos}
        registro={editando} referencias={financas.referencias} aoSalvar={gravar} aoFechar={() => setEditando(null)} />}
      {baixando && <FormularioModal titulo={`Dar baixa: ${baixando.descricao}`} campos={CAMPOS.titulo_baixas} registro={{ valor: baixando.saldo }} referencias={financas.referencias}
        textoSalvar="Confirmar baixa" aoSalvar={(d) => baixa.salvar({ ...d, titulo_id: baixando.id })} aoFechar={() => setBaixandoId(null)}>
        <p className="text-sm text-slate-600">Saldo do título: <b>{moeda(baixando.saldo)}</b></p>
        {!financas.referencias.contas.length && <p className="text-sm text-amber-700">Cadastre uma conta bancária na Tesouraria antes de dar baixa.</p>}
      </FormularioModal>}
      {vendo && (
        <Modal aoFechar={() => setVendoId(null)} confirmarAoDescartar={false} fecharAoClicarFora>
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-lg font-black text-[#1B365D]">{vendo.descricao}</h2>
              <button type="button" aria-label="Fechar" onClick={() => setVendoId(null)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 space-y-4 text-sm text-slate-700">
              <p>{nomeEmpresa.get(vendo.empresa_id) || 'Sem empresa'} · emissão {dia(vendo.emissao)} · vencimento {dia(vendo.vencimento)}{vendo.documento && ` · documento ${vendo.documento}`}</p>
              <p>Valor {moeda(vendo.valor)} · saldo {moeda(vendo.saldo)}</p>
              {vendo.aprovado && <p>Aprovado por {vendo.aprovado_por_nome || 'administração'} em {new Date(vendo.aprovado_em).toLocaleString('pt-BR')}</p>}
              {vendo.observacoes && <p className="whitespace-pre-wrap">{vendo.observacoes}</p>}
              <Painel titulo="Baixas">
                <Tabela linhas={vendo.baixas} vazio="Nenhuma baixa." colunas={[
                  { titulo: 'Data', valor: (b) => dia(b.data) }, { titulo: 'Conta', valor: (b) => nomeConta.get(b.conta_bancaria_id) || '-' },
                  { titulo: 'Desconto', direita: true, valor: (b) => moeda(b.desconto) }, { titulo: 'Juros', direita: true, valor: (b) => moeda(b.juros) }, { titulo: 'Valor', direita: true, valor: (b) => moeda(b.valor) },
                ]} acoes={gerencia ? (b) => <Button size="sm" variant="outline" onClick={() => baixa.excluir(b, 'esta baixa')}><Undo2 /> Estornar</Button> : undefined} />
              </Painel>
              {gerencia && !vendo.baixas.length && (
                <div className="flex flex-wrap gap-2 justify-end">
                  {!vendo.cancelado && <Button variant="outline" onClick={() => { setEditando(vendo); setVendoId(null); }}>Editar</Button>}
                  <Button variant="outline" disabled={ocupado} onClick={() => mudar({ cancelado: !vendo.cancelado }, vendo.id)}><Ban /> {vendo.cancelado ? 'Reativar' : 'Cancelar título'}</Button>
                  <Button variant="outline" onClick={() => excluir(vendo, 'o título')}>Excluir</Button>
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
    </PageContainer>
  );
}
