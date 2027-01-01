/**
 * Recibo e repasse no modo local de demonstração. Espelha guard_pagamentos, recibo_* e repasse_* de
 * supabase/schema.sql; no Supabase quem garante as regras é o banco, não este arquivo.
 */
import { hojeISO, paraData } from '../lib/datas.js';
import { centavos } from '../lib/modulos/financas.js';
import { repassesEmAberto, semRecibo, valorRecebido } from '../lib/modulos/recibos.js';

const novoId = (prefixo) => `${prefixo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const agora = () => new Date().toISOString();
const dia = (v) => paraData(v).toLocaleDateString('pt-BR');
const exigir = (ator) => {
  if (!ator?.permissions?.some((p) => p === '*' || p === 'financeiro.manage')) throw new Error('Você não tem permissão para gerenciar o financeiro.');
};
const exigirMotivo = (motivo) => {
  if (!motivo?.trim()) throw new Error('Informe o motivo.');
};

export function prepararFinancas(db) {
  ['recibos', 'repasse_regras', 'repasses', 'repasse_itens'].forEach((t) => { db[t] ??= []; });
}

export function regrasDoPagamento(db, tabela, r, antes) {
  if (tabela === 'repasse_regras') {
    if (!(Number(r.valor) > 0) || (r.tipo === 'percentual' && Number(r.valor) > 100)) throw new Error('Confira o valor da regra.');
    if (db.repasse_regras.some((x) => x.profissional_id === r.profissional_id && x.id !== r.id)) throw new Error('Este profissional já tem regra de repasse.');
  }
  if (tabela !== 'pagamentos') return;
  if (r.agendamento_id && !r.profissional_id && r.agendamento_id !== antes?.agendamento_id) {
    r.profissional_id = db.agendamentos.find((a) => a.id === r.agendamento_id)?.profissional_id || null;
  }
  r.profissional_nome = db.users.find((u) => u.id === r.profissional_id)?.full_name || null;
  if (!antes) return;
  const mudou = (...campos) => campos.some((c) => (r[c] || null) !== (antes[c] || null));
  const recibos = db.recibos.filter((x) => x.pagamento_id === r.id && !x.cancelado_em);
  if (recibos.length && (mudou('paciente_id') || semRecibo(r, recibos) < 0 || (valorRecebido(r) <= valorRecebido(antes) && mudou('data_pagamento')))) {
    throw new Error('Este pagamento tem recibo emitido. Cancele o recibo antes de mudar o valor, a data, a situação ou o paciente.');
  }
  if ((mudou('paciente_id', 'profissional_id', 'data_pagamento') || valorRecebido(r) !== valorRecebido(antes)) && db.repasse_itens.some((i) => i.pagamento_id === r.id && i.ativo)) {
    throw new Error('Este pagamento já entrou em um repasse. Cancele o repasse antes de mudar o valor, a data, a situação ou o profissional.');
  }
}

export function aoExcluirPagamento(db, tabela, id) {
  if (tabela === 'titulos' && db.repasses.some((r) => r.titulo_id === id)) throw new Error('Este registro está em uso e não pode ser excluído.');
  if (tabela === 'pagamentos' && ['recibos', 'repasse_itens'].some((t) => db[t].some((r) => r.pagamento_id === id))) {
    throw new Error('Este pagamento tem recibo ou repasse no histórico e não pode ser excluído. Use a situação Cancelado.');
  }
  if (tabela === 'pacientes' && (db.recibos.some((r) => r.paciente_id === id)
    || db.pagamentos.some((p) => p.paciente_id === id && db.repasse_itens.some((i) => i.pagamento_id === p.id)))) {
    throw new Error('Paciente com recibo ou repasse não pode ser excluído. Inative o cadastro.');
  }
}

export function emitirRecibo(db, { p_pagamento, p_dados }, ator) {
  exigir(ator);
  const p = db.pagamentos.find((x) => x.id === p_pagamento);
  const paciente = db.pacientes.find((x) => x.id === p?.paciente_id);
  if (!paciente) throw new Error('Pagamento não encontrado, ou sem paciente.');
  if (valorRecebido(p) <= 0) throw new Error('Só o que já foi pago tem recibo.');
  const valor = semRecibo(p, db.recibos);
  if (valor <= 0) throw new Error('Todo o valor pago já tem recibo.');
  if (!p.data_pagamento || p.data_pagamento > hojeISO()) throw new Error('Corrija a data do pagamento antes de emitir o recibo.');
  if (!p_dados.pagador_nome?.trim() || !p_dados.descricao?.trim()) throw new Error('Informe quem pagou e a descrição do serviço.');
  const c = db.clinicas[0] || {};
  const u = db.users.find((x) => x.id === p.profissional_id) || {};
  const recibo = {
    id: novoId('rec'), numero: Math.max(0, ...db.recibos.map((r) => r.numero)) + 1, pagamento_id: p.id, paciente_id: paciente.id, profissional_id: p.profissional_id || null,
    paciente_nome: paciente.nome_completo, paciente_cpf: paciente.cpf || null, pagador_nome: p_dados.pagador_nome.trim(), pagador_documento: p_dados.pagador_documento || null,
    valor, data_pagamento: p.data_pagamento, forma_pagamento: p.forma_pagamento || null, descricao: p_dados.descricao.trim(), emitido_por: ator.full_name, created_at: agora(),
    emissor: {
      empresa: c.nome, razao_social: c.razao_social, documento: c.documento, endereco: c.endereco, cidade: c.cidade, estado: c.estado, telefone: c.telefone,
      profissional: u.full_name || p.profissional_nome, especialidade: u.especialidade, registro: u.registro_profissional || u.registro_conselho,
    },
    cancelado_em: null,
  };
  db.recibos.unshift(recibo);
  return recibo;
}

export function cancelarRecibo(db, { p_recibo, p_motivo }, ator) {
  exigir(ator);
  exigirMotivo(p_motivo);
  const r = db.recibos.find((x) => x.id === p_recibo && !x.cancelado_em);
  if (!r) throw new Error('Este recibo não existe ou já foi cancelado.');
  Object.assign(r, { cancelado_em: agora(), cancelado_por: ator.full_name, cancelado_motivo: p_motivo.trim() });
}

export function marcarReceita(db, { p_ids }, ator) {
  exigir(ator);
  const novos = db.recibos.filter((r) => p_ids.includes(r.id) && !r.cancelado_em && !r.receita_saude_em);
  novos.forEach((r) => { r.receita_saude_em = agora(); });
  return novos.length;
}

export function fecharRepasse(db, { p_profissional, p_de, p_ate, p_vencimento, p_total }, ator) {
  exigir(ator);
  const regra = db.repasse_regras.find((r) => r.profissional_id === p_profissional);
  if (!regra) throw new Error('Cadastre antes a regra de repasse deste profissional.');
  if (!p_de || !p_ate || !p_vencimento || p_de > p_ate || p_ate > hojeISO()) throw new Error('Confira as datas: o período vai até hoje, no máximo.');
  const conta = db.plano_contas.find((c) => c.codigo === '4.01');
  if (!conta) throw new Error('Crie no plano de contas a conta 4.01, Repasse a profissionais.');
  const grupo = repassesEmAberto({ pagamentos: db.pagamentos, itens: db.repasse_itens, regras: [regra], de: p_de, ate: p_ate }).find((g) => g.id === p_profissional);
  if (!grupo?.total) throw new Error('Não há valor a repassar neste período.');
  if (centavos(grupo.total) !== centavos(p_total)) throw new Error('Os pagamentos mudaram enquanto você conferia. Veja o novo total antes de fechar.');
  const nome = db.users.find((u) => u.id === p_profissional)?.full_name;
  const titulo = {
    id: novoId('tit'), lado: 'PAGAR', descricao: `Repasse a ${nome}, de ${dia(p_de)} a ${dia(p_ate)}`, plano_conta_id: conta.id, valor: grupo.total,
    emissao: hojeISO(), vencimento: p_vencimento, parcela: 1, parcelas: 1, aprovado: false, cancelado: false, created_at: agora(),
  };
  const repasse = {
    id: novoId('rep'), profissional_id: p_profissional, profissional_nome: nome, de: p_de, ate: p_ate, regra_tipo: regra.tipo, regra_valor: regra.valor,
    quantidade: grupo.linhas.length, recebido: grupo.recebido, valor: grupo.total, titulo_id: titulo.id, fechado_por: ator.full_name, cancelado_em: null, created_at: agora(),
  };
  db.titulos.unshift(titulo);
  db.repasses.unshift(repasse);
  db.repasse_itens.push(...grupo.linhas.map((l) => ({
    id: novoId('rit'), repasse_id: repasse.id, pagamento_id: l.id, ativo: true, paciente_nome: l.paciente_nome, descricao: l.descricao || l.tipo,
    data_pagamento: l.data_pagamento, recebido: l.recebido, valor: l.repasse,
  })));
  return repasse.id;
}

export function cancelarRepasse(db, { p_repasse, p_motivo }, ator) {
  exigir(ator);
  exigirMotivo(p_motivo);
  const r = db.repasses.find((x) => x.id === p_repasse && !x.cancelado_em);
  if (!r) throw new Error('Este repasse não existe ou já foi cancelado.');
  if (db.titulo_baixas.some((b) => b.titulo_id === r.titulo_id)) throw new Error('O título já tem baixa. Estorne a baixa antes.');
  Object.assign(db.titulos.find((t) => t.id === r.titulo_id) || {}, { cancelado: true });
  db.repasse_itens.filter((i) => i.repasse_id === r.id).forEach((i) => { i.ativo = false; });
  Object.assign(r, { cancelado_em: agora(), cancelado_por: ator.full_name, cancelado_motivo: p_motivo.trim() });
}
