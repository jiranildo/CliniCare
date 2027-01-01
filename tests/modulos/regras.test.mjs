/** Contas, chamados, empresas e modo local, sem banco nem rede. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularPrioridade, prazoDoChamado } from '../../src/lib/modulos/chamados.js';
import { documentoValido, formatarDocumento, marcoDoAviso, temAcesso } from '../../src/lib/modulos/empresas.js';
import { gerarParcelas, montarDre, projetarCaixa, realizadoPorConta, recorrentesDoMes, saldosPorConta, situacaoDoTitulo, total } from '../../src/lib/modulos/financas.js';
import { aoExcluir, aplicarRegras, filtrarModulos, prepararModulos } from '../../src/api/localModulos.js';
import { hojeISO } from '../../src/lib/datas.js';

describe('contas', () => {
  test('parcelas somam o total e respeitam o fim do mês', () => {
    const p = gerarParcelas({ parcelas: 3, valor: 100, vencimento: '2026-01-31', descricao: 'x' });
    assert.deepEqual(p.map((x) => [x.valor, x.vencimento, x.parcela]), [[33.33, '2026-01-31', 1], [33.33, '2026-02-28', 2], [33.34, '2026-03-31', 3]]);
    assert.throws(() => gerarParcelas({ parcelas: 10, valor: 0.05, vencimento: '2026-01-01' }));
  });
  test('situação vem das baixas', () => {
    const t = { id: 't', valor: 0.3, vencimento: '2999-01-01' };
    const b = (valor, desconto = 0) => ({ titulo_id: 't', valor, desconto });
    assert.equal(situacaoDoTitulo(t, []).status, 'aberto');
    assert.deepEqual([situacaoDoTitulo(t, [b(0.1)]).status, situacaoDoTitulo(t, [b(0.1)]).saldo], ['parcial', 0.2]);
    assert.equal(situacaoDoTitulo(t, [b(0.1), b(0.1, 0.1)]).status, 'pago');
    assert.equal(situacaoDoTitulo({ ...t, vencimento: '2020-01-01' }, []).status, 'vencido');
    assert.equal(situacaoDoTitulo({ ...t, cancelado: true }, []).saldo, 0);
  });
  test('recorrentes: não duplica e ajusta o dia', () => {
    const r = { id: 'r', ativa: true, inicio: '2026-01-15', fim: null, dia_vencimento: 31, valor: 10 };
    const [t] = recorrentesDoMes([r], [], '2026-02');
    assert.equal(t.vencimento, '2026-02-28');
    assert.deepEqual(recorrentesDoMes([r], [t], '2026-02'), []);
    assert.deepEqual(recorrentesDoMes([r, { ...r, ativa: false }], [], '2025-12'), []);
  });

  const titulos = [
    { id: 'p', lado: 'PAGAR', valor: 100, emissao: '2026-01-10', vencimento: '2026-02-10', plano_conta_id: 'desp' },
    { id: 'r', lado: 'RECEBER', valor: 500, emissao: '2026-01-05', vencimento: '2026-01-20', plano_conta_id: 'rec' },
    { id: 'c', lado: 'PAGAR', valor: 999, emissao: '2026-01-05', vencimento: '2026-01-20', plano_conta_id: 'desp', cancelado: true },
  ];
  const baixas = [
    { titulo_id: 'p', conta_bancaria_id: 'a', data: '2026-02-11', valor: 90, desconto: 10, juros: 2 },
    { titulo_id: 'r', conta_bancaria_id: 'a', data: '2026-01-20', valor: 500, desconto: 0, juros: 0 },
  ];
  const movimentos = [{ conta_bancaria_id: 'a', conta_destino_id: 'b', tipo: 'transferencia', valor: 50, data: '2026-01-21' }];
  const pagamentos = [{ status: 'pago', valor: 200, valor_pago: 200, data_vencimento: '2026-01-30', data_pagamento: '2026-02-01' }];
  test('saldo por conta', () => {
    const s = saldosPorConta([{ id: 'a', saldo_inicial: 10 }, { id: 'b', saldo_inicial: 0 }], titulos, baixas, movimentos);
    assert.deepEqual([...s], [['a', 368], ['b', 50]]);
  });
  test('DRE por competência e por caixa', () => {
    const plano = [{ id: 'desp', codigo: '5', nome: 'D', classe: 'DESPESA' }, { id: 'rec', codigo: '3', nome: 'R', classe: 'RECEITA' }];
    const dre = (regime) => montarDre(plano, realizadoPorConta({ ano: 2026, regime, titulos, baixas, movimentos, pagamentos })).at(-1).meses;
    assert.deepEqual([dre('competencia')[0], total(dre('competencia'))], [600, 600]);
    assert.deepEqual([dre('caixa')[0], dre('caixa')[1]], [500, 108]);
  });
  test('projeção põe o vencido no mês atual', () => {
    const [l] = projetarCaixa({ saldoInicial: 100, baixas: [], titulos: [{ id: 'v', lado: 'PAGAR', valor: 30, vencimento: '2020-01-01' }],
      pagamentos: [{ status: 'pendente', valor: 50, valor_pago: 20, data_vencimento: hojeISO() }] });
    assert.deepEqual([l.entradas, l.saidas, l.final], [30, 30, 100]);
  });
});

test('documentos', () => {
  assert.ok(documentoValido('11.222.333/0001-81', 'PJ') && documentoValido('529.982.247-25', 'PF'));
  for (const [d, t] of [['11.222.333/0001-82', 'PJ'], ['111.111.111-11', 'PF'], ['529.982.247-25', 'PJ']]) assert.ok(!documentoValido(d, t));
});
test('CNPJ alfanumérico', () => {
  // 12.ABC.345/01DE-35 é o exemplo da Receita Federal.
  for (const d of ['12.ABC.345/01DE-35', '12abc34501de35', 'W8.XR0.FU1/0001-05']) assert.ok(documentoValido(d, 'PJ'), d);
  for (const d of ['12.ABC.345/01DE-36', '12.ABD.345/01DE-35', '12.ABC.345/01DE-3A', '12.ÁBC.345/01DE-35', '12ABC34501DE']) assert.ok(!documentoValido(d, 'PJ'), d);
  assert.ok(!documentoValido('5299822472A', 'PF'));
  assert.equal(formatarDocumento('12abc34501de35'), '12.ABC.345/01DE-35');
  assert.equal(formatarDocumento('529.982.247-25'), '529.982.247-25');
  assert.equal(formatarDocumento('ABCDEFGHIJK'), 'ABCDEFGHIJK');
});
test('prazo do chamado desconta a pausa', () => {
  const agora = new Date('2026-01-02T12:00:00Z');
  const c = { tipo: 'incidente', prioridade: 'critica', created_at: '2026-01-02T06:00:00Z' };
  assert.equal(prazoDoChamado(c, agora).estado, 'estourado');
  assert.equal(prazoDoChamado({ ...c, pausa_segundos: 4 * 3600 }, agora).estado, 'no_prazo');
  assert.equal(prazoDoChamado({ ...c, pausado_em: '2026-01-02T07:00:00Z' }, agora).estado, 'pausado');
  assert.equal(prazoDoChamado({ ...c, resolvido_em: '2026-01-02T08:00:00Z' }, agora).estado, 'cumprido');
});

describe('modo local', () => {
  const abre = { id: 'u', full_name: 'Ana', permissions: ['chamados.abrir', 'financeiro.manage'] };
  const atende = { id: 'g', full_name: 'Gil', permissions: ['chamados.atender', 'financeiro.aprovar'] };
  const novo = () => prepararModulos({ users: [abre, atende], roles: [{ code: 'SECRETARIA', permissions: [] }] });
  test('carga única com permissões novas', () => {
    const db = novo();
    assert.ok(db.roles[0].permissions.includes('chamados.abrir') && !db.roles[0].permissions.includes('chamados.atender'));
    db.plano_contas = [];
    assert.deepEqual(prepararModulos(db).plano_contas, []);
  });
  test('chamado: numera, prioriza e só mostra o próprio', () => {
    const db = novo();
    const c = { id: 'c', impacto: 'alto', urgencia: 'alta' };
    aplicarRegras(db, 'chamados', c, null, abre);
    db.chamados.push(c);
    assert.deepEqual([c.numero, c.prioridade, c.status], [1, calcularPrioridade('alto', 'alta'), 'aberto']);
    assert.equal(filtrarModulos(db, 'chamados', db.chamados, { id: 'z', permissions: [] }).length, 0);
    assert.throws(() => aplicarRegras(db, 'chamados', { ...c, status: 'resolvido' }, c, atende), /solução/);
  });
  test('título: aprovação, saldo e exclusão', () => {
    const db = novo();
    const t = { id: 't', lado: 'PAGAR', valor: 100, aprovado: false };
    db.titulos.push(t);
    assert.throws(() => aplicarRegras(db, 'titulo_baixas', { titulo_id: 't', valor: 10 }, null, abre), /aprovado/);
    assert.throws(() => aplicarRegras(db, 'titulos', { ...t, aprovado: true }, t, abre), /aprovar/);
    t.aprovado = true;
    assert.throws(() => aplicarRegras(db, 'titulo_baixas', { titulo_id: 't', valor: 100.01 }, null, abre), /saldo/);
    db.titulo_baixas.push({ titulo_id: 't', valor: 100 });
    assert.throws(() => aoExcluir(db, 'titulos', 't'), /em uso/);
  });
});

test('aviso de vencimento: 90, 60 e 30 dias, depois toda semana até o último dia', () => {
  const novos = [];
  for (let d = 100; d >= -1; d -= 1) if (marcoDoAviso(d) !== null && marcoDoAviso(d) !== marcoDoAviso(d + 1)) novos.push(d);
  assert.deepEqual(novos, [90, 60, 30, 23, 16, 9, 2, 0]);
  assert.deepEqual([91, -1, NaN].map(marcoDoAviso), [null, null, null]);
});

test('empresa só tem acesso ativa e com assinatura na validade', () => {
  assert.ok(temAcesso({ status: 'ativa', fim: '2999-12-31' }));
  for (const e of [{ status: 'ativa' }, { status: 'ativa', fim: null }, { status: 'ativa', fim: '2020-01-01' }, { status: 'suspensa', fim: '2999-12-31' }]) assert.ok(!temAcesso(e), JSON.stringify(e));
});
