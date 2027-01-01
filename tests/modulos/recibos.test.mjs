/** Recibo, cobrança e repasse: contas, textos, arquivo da Receita e o modo de demonstração. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { aplicarRegras, aoExcluir } from '../../src/api/localModulos.js';
import { cancelarRecibo, cancelarRepasse, emitirRecibo, fecharRepasse, marcarReceita, prepararFinancas } from '../../src/api/localFinancas.js';
import { paginaDoRecibo, paginaDoRepasse } from '../../src/lib/modulos/imprimir-financeiro.js';
import { arquivoReceitaSaude, emAbertoDe, ocupacaoDe, pagadorDe, porExtenso, repassesEmAberto, semRecibo, textoDaCobranca, valorDoRepasse, valorRecebido } from '../../src/lib/modulos/recibos.js';

const CPF = '529.982.247-25'; const CPF2 = '111.444.777-35';

test('valor por extenso', () => {
  for (const [v, t] of [
    [0.01, 'um centavo'], [1, 'um real'], [2.5, 'dois reais e cinquenta centavos'], [100, 'cem reais'], [101, 'cento e um reais'], [180, 'cento e oitenta reais'],
    [1000, 'mil reais'], [1020, 'mil e vinte reais'], [1100, 'mil e cem reais'], [1200, 'mil e duzentos reais'], [1234.56, 'mil duzentos e trinta e quatro reais e cinquenta e seis centavos'],
    [2015, 'dois mil e quinze reais'], [21000, 'vinte e um mil reais'], [1000000, 'um milhão de reais'], [1500000, 'um milhão e quinhentos mil reais'], [2000001, 'dois milhões e um reais'],
  ]) assert.equal(porExtenso(v), t);
});

test('recebido, em aberto e parte sem recibo', () => {
  const p = (status, valor, valor_pago) => ({ id: 'p', status, valor, valor_pago });
  assert.deepEqual([p('pago', 100, 0), p('pago', 100, 90), p('parcial', 100, 40), p('pendente', 100, 40), p('cancelado', 100, 100)].map(valorRecebido), [100, 90, 40, 0, 0]);
  assert.deepEqual([p('pago', 100, 0), p('parcial', 100.1, 40), p('atrasado', 100, 0), p('cancelado', 100, 0)].map(emAbertoDe), [0, 60.1, 100, 0]);
  const r = [{ pagamento_id: 'p', valor: 40 }, { pagamento_id: 'p', valor: 30, cancelado_em: 'x' }, { pagamento_id: 'z', valor: 9 }];
  assert.equal(semRecibo(p('pago', 100.1, 100.1), r), 60.1);
});

test('quem paga', () => {
  const base = { nome_completo: 'Téo', cpf: '1', nome_responsavel_legal: 'Rita', cpf_responsavel_legal: '2', nome_responsavel_financeiro: 'Rui', telefone_responsavel_financeiro: '9' };
  assert.equal(pagadorDe({ ...base, responsavel_financeiro_tipo: 'proprio_paciente' }).nome, 'Téo');
  assert.deepEqual([pagadorDe({ ...base, responsavel_financeiro_tipo: 'responsavel_legal' })].map((x) => [x.nome, x.documento]), [['Rita', '2']]);
  assert.deepEqual([pagadorDe({ ...base, responsavel_financeiro_tipo: 'outra_pessoa' })].map((x) => [x.nome, x.telefone]), [['Rui', '9']]);
  assert.equal(pagadorDe({ nome_completo: 'Sem nada', responsavel_financeiro_tipo: 'outra_pessoa' }).nome, 'Sem nada');
});

test('mensagem de cobrança não leva sobrenome nem serviço', () => {
  const t = textoDaCobranca({ paciente: 'Téo Lima', pagador: { nome: 'Rita Lima', proprio: false }, valor: 180, vencimento: '2026-05-10', empresa: 'Clínica X', chavePix: 'pix@x.com', atrasado: true });
  assert.equal(t, 'Olá, Rita! Aqui é da Clínica X.\nConsta em aberto o pagamento de R$ 180,00, referente a Téo, com vencimento em 10/05/2026.\nChave PIX: pix@x.com\nSe já pagou, desconsidere esta mensagem. Obrigado!');
  assert.doesNotMatch(textoDaCobranca({ paciente: 'Ana', pagador: { nome: 'Ana', proprio: true }, valor: 1 }), /PIX|referente|undefined|null/);
});

describe('arquivo do Receita Saúde', () => {
  const r = (extra) => ({ numero: 1, data_pagamento: '2026-03-05', valor: 1234.5, descricao: 'Sessão; "fono"\ncom Ana', pagador_documento: CPF, paciente_cpf: CPF2, ...extra });
  test('uma linha com os 16 campos do manual', () => {
    const { texto, dentro } = arquivoReceitaSaude({ recibos: [r()], ocupacao: '230', cpf: CPF, registro: 'CRFa 2-1' });
    assert.equal(texto, '05/03/2026;R01.001.001;230;1234,50;;Sessao, ,fono,com Ana;PF;52998224725;11144477735;;;;;S;52998224725;CRFa 2-1\r\n');
    assert.equal(texto.trim().split(';').length, 16);
    assert.equal(dentro.length, 1);
  });
  test('sem CPF, com CNPJ ou além de mil ficam de fora, com motivo', () => {
    const { texto, fora } = arquivoReceitaSaude({ recibos: [r({ pagador_documento: null }), r({ pagador_documento: '11.222.333/0001-81' }), r({ paciente_cpf: '123' })], ocupacao: '230', cpf: CPF });
    assert.deepEqual([texto, fora.length], ['', 3]);
    const muitos = arquivoReceitaSaude({ recibos: Array.from({ length: 1001 }, () => r()), ocupacao: '230', cpf: CPF });
    assert.deepEqual([muitos.dentro.length, muitos.fora.length], [1000, 1]);
  });
  test('ocupação pela especialidade', () => {
    assert.deepEqual(['Fonoaudiologia', 'Psicologia', 'Terapia Ocupacional', 'Medicina', 'Odontologia', 'Fisioterapia', 'Nutrição', null].map(ocupacaoDe), ['230', '255', '232', '225', '226', '231', '', '']);
  });
});

test('repasse: percentual arredonda como o banco, fixo não passa do recebido', () => {
  assert.equal(valorDoRepasse({ tipo: 'percentual', valor: 50 }, 10.05), 5.03);
  assert.equal(valorDoRepasse({ tipo: 'percentual', valor: 33.33 }, 199.99), 66.66);
  assert.equal(valorDoRepasse({ tipo: 'fixo', valor: 80 }, 50), 50);
  const pago = (id, data_pagamento, profissional_id = 'a') => ({ id, status: 'pago', valor: 100, data_pagamento, profissional_id, profissional_nome: profissional_id && 'Ana' });
  const [ana, sem] = repassesEmAberto({
    pagamentos: [pago(1, '2026-01-31'), pago(2, '2026-02-01'), pago(3, '2026-02-28'), pago(4, '2026-03-01'), pago(5, '2026-02-10'), pago(6, '2026-02-10', null), { ...pago(7, '2026-02-10'), status: 'parcial', valor_pago: 10 }],
    itens: [{ pagamento_id: 5, ativo: true }, { pagamento_id: 3, ativo: false }], regras: [{ profissional_id: 'a', tipo: 'percentual', valor: 60 }], de: '2026-02-01', ate: '2026-02-28',
  });
  assert.deepEqual([ana.linhas.map((l) => l.id), ana.anteriores, ana.recebido, ana.total], [[2, 3], 1, 200, 120]);
  assert.deepEqual([sem.id, sem.linhas.length, sem.total], [null, 1, 0]);
});

test('páginas impressas: texto escapado, pagador e cancelamento', () => {
  const r = { numero: 7, valor: 180, paciente_nome: 'Téo <b>', paciente_cpf: CPF2, pagador_nome: 'Rita', pagador_documento: '52998224725', descricao: '<script>', data_pagamento: '2026-01-01', created_at: '2026-01-02T12:00:00Z', emissor: { empresa: 'X', documento: '11222333000181' } };
  const h = paginaDoRecibo(r);
  for (const t of ['Recibo nº 7', 'cento e oitenta reais', '529.982.247-25', '11.222.333/0001-81', 'Téo &lt;b&gt;', '&lt;script&gt;', '01/01/2026']) assert.ok(h.includes(t), t);
  assert.doesNotMatch(h, /<script>|undefined|null|CANCELADO/);
  assert.match(paginaDoRecibo({ ...r, cancelado_em: 'x', cancelado_motivo: 'erro' }), /RECIBO CANCELADO: erro/);
  const d = paginaDoRepasse({ profissional_nome: 'Ana', de: '2026-01-01', ate: '2026-01-31', valor: 60, recebido: 100, regra_tipo: 'percentual', regra_valor: 60 }, [{ data_pagamento: '2026-01-02', recebido: 100, valor: 60 }], 'X');
  assert.match(d, /60% do recebido/);
  assert.doesNotMatch(d, /undefined|null/);
});

test('demonstração segue as mesmas regras do banco', () => {
  const ator = { id: 'u', full_name: 'Fin', permissions: ['financeiro.manage'] };
  const db = {
    clinicas: [{ nome: 'X' }], users: [{ id: 'a', full_name: 'Ana' }], agendamentos: [{ id: 'g', profissional_id: 'a' }], pacientes: [{ id: 'c', nome_completo: 'Téo' }],
    pagamentos: [], titulos: [], titulo_baixas: [], plano_contas: [{ id: 'pc', codigo: '4.01' }],
  };
  prepararFinancas(db);
  const p = { id: 'p', paciente_id: 'c', agendamento_id: 'g', status: 'parcial', valor: 100, valor_pago: 40, data_pagamento: '2026-01-10' };
  aplicarRegras(db, 'pagamentos', p, null, ator);
  db.pagamentos.push(p);
  assert.equal(p.profissional_nome, 'Ana');
  const mudar = (campos) => { const novo = { ...p, ...campos }; aplicarRegras(db, 'pagamentos', novo, { ...p }, ator); Object.assign(p, novo); };
  const dados = { pagador_nome: 'Rita', descricao: 'Consulta' };
  assert.throws(() => emitirRecibo(db, { p_pagamento: 'p', p_dados: dados }, { permissions: [] }), /permissão/);
  assert.deepEqual([emitirRecibo(db, { p_pagamento: 'p', p_dados: dados }, ator)].map((r) => [r.numero, r.valor]), [[1, 40]]);
  assert.throws(() => emitirRecibo(db, { p_pagamento: 'p', p_dados: dados }, ator), /já tem recibo/);
  assert.throws(() => mudar({ valor_pago: 30 }), /Cancele o recibo/);
  mudar({ status: 'pago', valor_pago: 100, data_pagamento: '2026-01-20' });
  assert.equal(emitirRecibo(db, { p_pagamento: 'p', p_dados: dados }, ator).valor, 60);
  assert.equal(marcarReceita(db, { p_ids: db.recibos.map((r) => r.id) }, ator), 2);
  db.repasse_regras.push({ id: 'r', profissional_id: 'a', tipo: 'percentual', valor: 60 });
  const periodo = { p_profissional: 'a', p_de: '2026-01-01', p_ate: '2026-01-31', p_vencimento: '2026-02-05' };
  assert.throws(() => fecharRepasse(db, { ...periodo, p_total: 1 }, ator), /mudaram/);
  const id = fecharRepasse(db, { ...periodo, p_total: 60 }, ator);
  assert.deepEqual([db.titulos[0].valor, db.repasse_itens.length], [60, 1]);
  assert.throws(() => mudar({ profissional_id: null }), /repasse/);
  assert.throws(() => aoExcluir(db, 'pagamentos', 'p'), /não pode ser excluído/);
  assert.throws(() => cancelarRepasse(db, { p_repasse: id, p_motivo: ' ' }, ator), /motivo/);
  cancelarRepasse(db, { p_repasse: id, p_motivo: 'erro' }, ator);
  db.recibos.forEach((r) => cancelarRecibo(db, { p_recibo: r.id, p_motivo: 'erro' }, ator));
  mudar({ status: 'cancelado' });
  assert.equal(db.titulos[0].cancelado, true);
});
