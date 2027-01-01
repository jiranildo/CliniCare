/** Nome social: chama a pessoa na agenda, na fila e na TV; recibo e documento guardam também o nome civil. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADMIN: uuid(1), SEC: uuid(2), ANA: uuid(3), TV: uuid(4), BRUNO: uuid(5), FIN: uuid(6) };
const PERFIL = { ADMIN: 'SUPER_ADMIN', SEC: 'SECRETARIA', ANA: 'PROFISSIONAL', TV: 'PAINEL', BRUNO: 'PROFISSIONAL', FIN: 'FINANCEIRO' };
const PAC = uuid(101); const SEM = uuid(102); const PAGO = uuid(401);
const C = { ONTEM: uuid(201), HOJE: uuid(202), AMANHA: uuid(203), CANCELADA: uuid(204) };
let db;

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
const nomes = ['BANCO', `select id, paciente_nome n from public.agendamentos where paciente_id = '${PAC}'`];
const porConsulta = async (...antes) => Object.fromEntries((await passos(...antes, nomes)).map((r) => [Object.keys(C).find((k) => C[k] === r.id), r.n]));
const social = (nome, quem = 'SEC') => [quem, `update public.pacientes set nome_social = '${nome}' where id = '${PAC}'`];
const documento = (mais = ['', '']) => ['ANA', `insert into public.documentos_clinicos (paciente_id, tipo, titulo, conteudo${mais[0]}) values ('${PAC}', 'Parecer', 'T', 'C'${mais[1]}) returning paciente_nome, paciente_nome_social, mostrar_nome_civil`];

before(async () => {
  db = await criarBanco();
  for (const [nome, perfil] of Object.entries(PERFIL)) {
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [U[nome], `${nome}@a.com`, { full_name: nome }]);
    await db.query('update public.users set role = $2 where id = $1', [U[nome], perfil]);
  }
  await db.exec(`
    insert into public.pacientes (id, nome_completo, cpf, telefone) values ('${PAC}', 'Carlos Lima Reis', '111', '11999990000'), ('${SEM}', 'Rita Alves', '222', '11999990001');
    insert into public.paciente_acessos (paciente_id, profissional_id, tipo) values ('${PAC}', '${U.ANA}', 'atendimento');
    insert into public.agendamentos (id, paciente_id, paciente_nome, profissional_id, data, horario, status) values
      ('${C.ONTEM}', '${PAC}', 'x', '${U.ANA}', public.hoje() - 1, '09:00', 'concluido'), ('${C.HOJE}', '${PAC}', 'x', '${U.ANA}', public.hoje(), '09:00', 'agendado'),
      ('${C.AMANHA}', '${PAC}', 'x', '${U.ANA}', public.hoje() + 1, '09:00', 'confirmado'), ('${C.CANCELADA}', '${PAC}', 'x', '${U.ANA}', public.hoje() + 2, '09:00', 'cancelado');
    insert into public.pagamentos (id, paciente_id, paciente_nome, profissional_id, valor, status, data_pagamento, data_vencimento, descricao) values ('${PAGO}', '${PAC}', 'Carla', '${U.ANA}', 100, 'pago', public.hoje(), public.hoje(), 'Sessão')`);
});
after(() => db?.close());

test('o nome da consulta vem do cadastro, não da tela', async () => {
  assert.equal((await porConsulta()).HOJE, 'Carlos Lima Reis');
  assert.equal((await porConsulta(['SEC', `update public.agendamentos set paciente_nome = 'Inventado' where id = '${C.HOJE}'`])).HOJE, 'Carlos Lima Reis');
  const [{ n }] = await passos(['SEC', `insert into public.agendamentos (paciente_id, paciente_nome, data, horario) values ('${SEM}', 'Outra', public.hoje() + 5, '08:00') returning paciente_nome n`]);
  assert.equal(n, 'Rita Alves');
});

test('informar o nome social muda as consultas por vir; as passadas e canceladas ficam', async () => {
  assert.deepEqual(await porConsulta(social('Carla Reis')), { ONTEM: 'Carlos Lima Reis', HOJE: 'Carla Reis', AMANHA: 'Carla Reis', CANCELADA: 'Carlos Lima Reis' });
  assert.equal((await porConsulta(social('Carla Reis'), social('  '))).HOJE, 'Carlos Lima Reis', 'em branco volta ao civil');
  assert.equal((await porConsulta(social('Carla Reis', 'BRUNO'))).HOJE, 'Carlos Lima Reis', 'quem não atende não muda');
});

test('fila, painel da TV e chegada sem consulta usam o nome social', async () => {
  const chegou = ['SEC', `select public.fila_registrar_chegada('${C.HOJE}', p_prioridade => 'normal')`];
  const painel = ['TV', 'select public.painel_de_chamadas() p'];
  const naTv = async (...l) => JSON.stringify((await passos(...l, painel))[0].p);
  for (const ordem of [[social('Carla Reis'), chegou], [chegou, social('Carla Reis')]]) {
    const tv = await naTv(...ordem);
    assert.ok(tv.includes('Carla Reis') && !tv.includes('Carlos'), tv);
  }
  const balcao = ['SEC', `select public.fila_registrar_chegada(p_paciente => '${PAC}', p_prioridade => 'normal')`];
  const tv = await naTv(social('Carla Reis'), balcao);
  assert.ok(tv.includes('Carla Reis') && !tv.includes('Carlos'), tv);
});

test('documento guarda os dois nomes e não muda depois; sem nome social, o civil sempre aparece', async () => {
  const escondido = [', mostrar_nome_civil', ', false'];
  assert.deepEqual(await passos(documento(escondido)), [{ paciente_nome: 'Carlos Lima Reis', paciente_nome_social: null, mostrar_nome_civil: true }]);
  assert.deepEqual(await passos(social('Carla Reis'), documento()), [{ paciente_nome: 'Carlos Lima Reis', paciente_nome_social: 'Carla Reis', mostrar_nome_civil: true }]);
  assert.equal((await passos(social('Carla Reis'), documento(escondido)))[0].mostrar_nome_civil, false);
  await assert.rejects(passos(social('Carla Reis'), documento(escondido), ['ANA', 'update public.documentos_clinicos set mostrar_nome_civil = true']), /não pode ser alterado/);
  await assert.rejects(passos(documento([', paciente_nome_social', ", 'Falso'"]), ['ANA', "update public.documentos_clinicos set paciente_nome_social = 'Falso'"]), /não pode ser alterado/);
});

test('o recibo sai com o nome civil e a função de uso interno não é chamada pela API', async () => {
  const [r] = await passos(social('Carla Reis'), ['FIN', `select public.recibo_emitir('${PAGO}', '{"pagador_nome":"Carlos Lima Reis","pagador_documento":"529.982.247-25","descricao":"Consulta"}')`], ['BANCO', 'select paciente_nome from public.recibos']);
  assert.equal(r.paciente_nome, 'Carlos Lima Reis');
  await assert.rejects(passos(['ANA', 'select public.nome_tratamento(p) from public.pacientes p']), /permission denied/);
});
