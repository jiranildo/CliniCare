/** Recibo e repasse no banco: numeração, quem pode, o que trava, portal e conta a pagar. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADMIN: uuid(1), SEC: uuid(2), ANA: uuid(3), BIA: uuid(4), FIN: uuid(5), DIR: uuid(6), TEO: uuid(7), LIA: uuid(8) };
const PERFIL = { ADMIN: 'SUPER_ADMIN', SEC: 'SECRETARIA', ANA: 'PROFISSIONAL', BIA: 'PROFISSIONAL', FIN: 'FINANCEIRO', DIR: 'DIRETORIA', TEO: 'PACIENTE', LIA: 'PACIENTE' };
const PAC = uuid(101); const PAC2 = uuid(102); const AG = uuid(201);
const P = { PAGO: uuid(301), PARCIAL: uuid(302), ABERTO: uuid(303), SEM: uuid(304), DE_LIA: uuid(305) };
let db;

/** Cada passo roda como alguém, tudo em uma transação desfeita no fim. Devolve as linhas do último. */
async function passos(...lista) {
  await db.exec('begin');
  try {
    let r;
    for (const [quem, sql] of lista) {
      await db.exec(`reset role; set local app.uid = '${U[quem] || ''}'; ${quem === 'BANCO' ? '' : 'set local role authenticated;'}`);
      r = await db.query(sql);
    }
    return r.rows;
  } finally {
    await db.exec('rollback');
  }
}
const recusa = (padrao, ...lista) => assert.rejects(passos(...lista), (e) => { assert.match(`${e.code} ${e.message}`, padrao); return true; });
const emitir = (pag = P.PAGO, quem = 'FIN', extra = {}) => [quem, `select * from public.recibo_emitir('${pag}', '${JSON.stringify({ pagador_nome: 'Rita Lima', pagador_documento: '529.982.247-25', descricao: 'Consulta', ...extra })}')`];
const cancelar = (motivo = 'erro', quem = 'FIN') => [quem, `select public.recibo_cancelar((select id from public.recibos where cancelado_em is null order by numero limit 1), '${motivo}')`];
const mudar = (campos, pag = P.PAGO, quem = 'FIN') => [quem, `update public.pagamentos set ${campos} where id = '${pag}' returning *`];
const regra = (tipo = 'percentual', valor = 60, quem = 'FIN') => [quem, `insert into public.repasse_regras (profissional_id, tipo, valor) values ('${U.ANA}', '${tipo}', ${valor}) returning *`];
const fechar = (total, { de = "public.hoje() - 30", ate = 'public.hoje()', quem = 'FIN' } = {}) => [quem, `select public.repasse_fechar('${U.ANA}', ${de}, ${ate}, public.hoje() + 5, ${total}) id`];
const desfazer = ['FIN', "select public.repasse_cancelar((select id from public.repasses where cancelado_em is null), 'erro')"];
const ver = (tabela, quem = 'FIN') => [quem, `select * from public.${tabela} order by created_at, id`];

before(async () => {
  db = await criarBanco();
  for (const [nome, perfil] of Object.entries(PERFIL)) {
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [U[nome], `${nome.toLowerCase()}@a.com`, { full_name: nome }]);
    await db.query('update public.users set role = $2, registro_profissional = $3 where id = $1', [U[nome], perfil, nome === 'ANA' ? 'CRFa 2-1' : null]);
  }
  await db.exec(`
    insert into public.pacientes (id, nome_completo, cpf, email, usuario_id, acesso_plataforma_ativo) values ('${PAC}', 'Téo Lima', '111.444.777-35', 'teo@a.com', '${U.TEO}', true), ('${PAC2}', 'Lia Reis', null, 'lia@a.com', '${U.LIA}', true);
    insert into public.agendamentos (id, paciente_id, profissional_id, data, horario, status) values ('${AG}', '${PAC}', '${U.ANA}', public.hoje() - 3, '09:00', 'concluido');
    insert into public.pagamentos (id, paciente_id, paciente_nome, agendamento_id, valor, valor_pago, status, data_pagamento, data_vencimento, descricao) values
      ('${P.PAGO}', '${PAC}', 'Téo Lima', '${AG}', 180, 180, 'pago', public.hoje() - 2, public.hoje() - 3, 'Consulta');
    insert into public.pagamentos (id, paciente_id, paciente_nome, profissional_id, valor, valor_pago, status, data_pagamento, data_vencimento) values
      ('${P.PARCIAL}', '${PAC}', 'Téo Lima', '${U.ANA}', 100.05, 40, 'parcial', public.hoje() - 1, public.hoje()),
      ('${P.ABERTO}', '${PAC}', 'Téo Lima', '${U.ANA}', 50, 0, 'pendente', null, public.hoje()),
      ('${P.SEM}', '${PAC}', 'Téo Lima', null, 70, 0, 'pago', public.hoje(), public.hoje()),
      ('${P.DE_LIA}', '${PAC2}', 'Lia Reis', '${U.ANA}', 33.33, 33.33, 'pago', public.hoje() - 1, public.hoje());`);
});
after(() => db?.close());

describe('profissional do pagamento', () => {
  test('vem da consulta, e o nome vem do cadastro', async () => {
    const [p] = await passos(['FIN', `select * from public.pagamentos where id = '${P.PAGO}'`]);
    assert.deepEqual([p.profissional_id, p.profissional_nome], [U.ANA, 'ANA']);
    const [q] = await passos(mudar(`profissional_id = '${U.BIA}', profissional_nome = 'forjado'`, P.SEM));
    assert.equal(q.profissional_nome, 'BIA');
    assert.equal((await passos(mudar("profissional_nome = 'forjado'")))[0].profissional_nome, 'ANA');
  });
  test('acompanha a troca na consulta, menos depois do repasse', async () => {
    const trocar = ['ADMIN', `update public.agendamentos set profissional_id = '${U.BIA}' where id = '${AG}'`];
    const ler = ['FIN', `select profissional_nome n from public.pagamentos where id = '${P.PAGO}'`];
    assert.equal((await passos(trocar, ler))[0].n, 'BIA');
    assert.equal((await passos(regra(), fechar(128), trocar, ler))[0].n, 'ANA');
  });
  test('conta excluída: o nome fica, mesmo com recibo e repasse', async () => {
    const [p] = await passos(regra(), fechar(128), emitir(), ['BANCO', `delete from public.users where id = '${U.ANA}'`], ['FIN', `select profissional_id, profissional_nome from public.pagamentos where id = '${P.PAGO}'`]);
    assert.deepEqual(p, { profissional_id: null, profissional_nome: 'ANA' });
  });
  test('o financeiro consegue listar a equipe', async () => {
    assert.deepEqual((await passos(['FIN', 'select full_name from public.listar_profissionais()'])).map((x) => x.full_name), ['ADMIN', 'ANA', 'BIA']);
  });
});

describe('recibo', () => {
  test('guarda a cópia do que foi pago, com número e auditoria', async () => {
    const [r] = await passos(emitir());
    assert.deepEqual([r.numero, r.valor, r.paciente_nome, r.pagador_documento, r.emissor.profissional, r.emissor.registro, r.emitido_por], [1, '180.00', 'Téo Lima', '52998224725', 'ANA', 'CRFa 2-1', 'FIN']);
    assert.equal((await passos(emitir(), emitir(P.DE_LIA)))[0].numero, 2);
    assert.equal((await passos(emitir(), cancelar(), emitir()))[0].numero, 2);
    const [a] = await passos(emitir(), ['BANCO', "select details from public.audit_logs where action = 'RECIBO_EMITIDO'"]);
    assert.equal(a.details, 'Emitiu o recibo nº 1.');
  });
  test('só quem gerencia o financeiro emite, cancela e marca', async () => {
    for (const quem of ['SEC', 'ANA', 'DIR', 'TEO']) {
      await recusa(/42501/, emitir(P.PAGO, quem));
      await recusa(/42501/, emitir(), cancelar('x', quem));
      await recusa(/42501/, [quem, "select public.recibos_marcar_receita('{}')"]);
    }
  });
  test('nem quem gerencia grava direto na tabela', async () => {
    for (const t of ['recibos', 'repasses', 'repasse_itens']) {
      assert.deepEqual(await passos(regra(), fechar(128), emitir(), ['ADMIN', `delete from public.${t} returning id`]), [], t);
      assert.deepEqual(await passos(regra(), fechar(128), emitir(), ['ADMIN', `update public.${t} set valor = 1 returning id`]), [], t);
    }
    await recusa(/42501/, ['ADMIN', `insert into public.recibos (numero, pagamento_id, paciente_id, paciente_nome, pagador_nome, valor, data_pagamento, descricao, emissor) values (9, '${P.PAGO}', '${PAC}', 'x', 'x', 1, now(), 'x', '{}')`]);
  });
  test('sem pagamento, sem pagador ou com documento errado, recusa', async () => {
    await recusa(/já foi pago/, emitir(P.ABERTO));
    await recusa(/quem pagou/, emitir(P.PAGO, 'FIN', { pagador_nome: ' ' }));
    await recusa(/CPF ou CNPJ/, emitir(P.PAGO, 'FIN', { pagador_documento: '123' }));
    assert.equal((await passos(emitir(P.PAGO, 'FIN', { pagador_documento: '' })))[0].pagador_documento, null);
    await recusa(/já tem recibo/, emitir(), emitir());
  });
  test('parcial completado ganha um segundo recibo, só da diferença', async () => {
    const completar = mudar("status = 'pago', valor_pago = 100.05, data_pagamento = public.hoje()", P.PARCIAL);
    assert.equal((await passos(emitir(P.PARCIAL)))[0].valor, '40.00');
    assert.equal((await passos(emitir(P.PARCIAL), completar, emitir(P.PARCIAL)))[0].valor, '60.05');
  });
  test('pagamento com recibo não muda nem some; cancelado, volta a mudar', async () => {
    for (const c of ['valor_pago = 100', "status = 'pendente'", "status = 'cancelado'", `paciente_id = '${PAC2}'`, 'data_pagamento = public.hoje()']) await recusa(/Cancele o recibo/, emitir(), mudar(c));
    assert.equal((await passos(emitir(), mudar("observacoes = 'ok', cobrado_em = now()"))).length, 1);
    assert.equal((await passos(emitir(), cancelar(), mudar("status = 'cancelado'"))).length, 1);
    await recusa(/não pode ser excluído/, emitir(), cancelar(), ['ADMIN', `delete from public.pagamentos where id = '${P.PAGO}'`]);
    await recusa(/42501 Paciente com recibo/, emitir(), ['ADMIN', `delete from public.pacientes where id = '${PAC}'`]);
    await recusa(/motivo/, emitir(), cancelar('  '));
  });
  test('o paciente vê só os próprios', async () => {
    assert.equal((await passos(emitir(), emitir(P.DE_LIA), ver('recibos', 'TEO'))).map((r) => r.paciente_nome).join(), 'Téo Lima');
    for (const quem of ['ANA', 'SEC']) assert.deepEqual(await passos(emitir(), ver('recibos', quem)), []);
    assert.equal((await passos(emitir(), ver('recibos', 'DIR'))).length, 1);
  });
  test('marcar para a Receita vale uma vez', async () => {
    const marcar = ['FIN', 'select public.recibos_marcar_receita((select array_agg(id) from public.recibos)) n'];
    assert.equal((await passos(emitir(), marcar))[0].n, 1);
    assert.equal((await passos(emitir(), marcar, marcar))[0].n, 0);
  });
});

describe('repasse', () => {
  test('soma só os quitados do profissional no período e cria a conta a pagar', async () => {
    // 60% de 180,00 = 108,00 e de 33,33 = 20,00; parcial, pendente e sem profissional ficam fora.
    const [r] = await passos(regra(), fechar(128), ver('repasses'));
    assert.deepEqual([r.quantidade, r.recebido, r.valor, r.profissional_nome, r.fechado_por], [2, '213.33', '128.00', 'ANA', 'FIN']);
    const [t] = await passos(regra(), fechar(128), ['FIN', "select t.*, c.codigo from public.titulos t join public.plano_contas c on c.id = t.plano_conta_id"]);
    assert.deepEqual([t.lado, t.valor, t.aprovado, t.codigo], ['PAGAR', '128.00', false, '4.01']);
  });
  test('valor fixo não passa do recebido', async () => {
    assert.equal((await passos(regra('fixo', 100), fechar(133.33), ver('repasses')))[0].valor, '133.33');
  });
  test('recusa total diferente, sem regra, período no futuro e repetição', async () => {
    await recusa(/mudaram/, regra(), fechar(127));
    await recusa(/regra de repasse/, fechar(128));
    await recusa(/Confira as datas/, regra(), fechar(128, { ate: 'public.hoje() + 1' }));
    await recusa(/Não há valor/, regra(), fechar(128), fechar(128));
    await recusa(/Não há valor/, regra(), fechar(128, { de: 'public.hoje()' }));
  });
  test('só quem gerencia o financeiro', async () => {
    for (const quem of ['SEC', 'ANA', 'DIR']) {
      await recusa(/42501/, regra('percentual', 60, quem));
      await recusa(/42501/, regra(), fechar(128, { quem }));
    }
    assert.deepEqual(await passos(regra(), fechar(128), ver('repasses', 'ANA')), []);
    await recusa(/23514/, regra('percentual', 101));
  });
  test('pagamento repassado não muda; cancelar devolve e cancela a conta', async () => {
    for (const c of [`profissional_id = '${U.BIA}'`, 'valor_pago = 10', "status = 'pendente'", 'data_pagamento = public.hoje()']) await recusa(/Cancele o repasse/, regra(), fechar(128), mudar(c));
    assert.equal((await passos(regra(), fechar(128), desfazer, ['FIN', 'select cancelado from public.titulos']))[0].cancelado, true);
    assert.equal((await passos(regra(), fechar(128), desfazer, fechar(128), ver('repasses'))).length, 2);
  });
  test('com baixa na conta a pagar, primeiro estorna', async () => {
    const baixar = ['ADMIN', `with c as (insert into public.contas_bancarias (nome) values ('Banco') returning id) insert into public.titulo_baixas (titulo_id, conta_bancaria_id, valor) select t.id, c.id, 10 from public.titulos t, c`];
    await recusa(/Estorne a baixa/, regra(), fechar(128), ['ADMIN', 'update public.titulos set aprovado = true'], baixar, desfazer);
  });
});
