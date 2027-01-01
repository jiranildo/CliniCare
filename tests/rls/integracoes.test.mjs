/** Central de Integração no banco: quem configura, o que fica escondido e os limites de uso. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADMIN: uuid(1), SEC: uuid(2), ANA: uuid(3), PORTAL: uuid(4), ADM_B: uuid(9) };
const PERFIL = { ADMIN: 'SUPER_ADMIN', SEC: 'SECRETARIA', ANA: 'PROFISSIONAL', PORTAL: 'PACIENTE' };
const PAC = uuid(101); const SEM = uuid(102); const CON = uuid(201); const CON_SEM = uuid(202); const DOC = uuid(301);
const PDF = `pacientes/${PAC}/prontuario/${uuid(77)}.pdf`;
let db; let A; let B;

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
const nova = (servico = 'ia', provedor = 'openai', extra = `'{"modelo":"m1"}'`, limite = 100000) => ['ADMIN', `insert into public.integracao_configs (servico, provedor, opcoes, limite_mes) values ('${servico}', '${provedor}', ${extra}, ${limite})`];
/** O que a Edge Function faz ao guardar a chave. */
const chave = (servico = 'ia') => ['BANCO', `with c as (update public.integracao_configs set chave_final = 'wxyz', chave_em = now() where servico = '${servico}' returning id, clinica_id)
  insert into public.integracao_segredos (clinica_id, config_id, cifrado) select clinica_id, id, 'segredo' from c`];
const ativar = (servico = 'ia') => ['ADMIN', `update public.integracao_configs set aceite = true, ativo = true where servico = '${servico}'`];
const pronta = (servico, provedor, extra, limite) => [nova(servico, provedor, extra, limite), chave(servico), ativar(servico)];
const reservar = (entrada = 1000, quem = 'ANA', clinica = A) => ['BANCO', `select public.ia_reservar('${clinica}', '${U[quem]}', ${entrada}) r`];
const lembrar = (consulta = CON) => ['BANCO', `select public.whatsapp_reservar('${A}', '${consulta}', '${U.SEC}') r`];
const ZAP = ['whatsapp', 'meta', `'{"numero_id":"12345","modelo":"lembrete"}'`, 2];

before(async () => {
  db = await criarBanco();
  for (const [nome, perfil] of Object.entries(PERFIL)) {
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [U[nome], `${nome.toLowerCase()}@a.com`, { full_name: nome }]);
    await db.query('update public.users set role = $2 where id = $1', [U[nome], perfil]);
  }
  await db.exec(`
    insert into public.pacientes (id, nome_completo, telefone, email, acesso_plataforma_ativo, sem_lembrete_whatsapp, atendimento_livre) values
      ('${PAC}', 'Maria Silva', '(11) 99999-0000', 'portal@a.com', true, false, true), ('${SEM}', 'João Lima', '11888880000', null, false, true, true);
    insert into public.agendamentos (id, paciente_id, data, horario, status) values
      ('${CON}', '${PAC}', public.hoje() + 1, '09:00', 'agendado'), ('${CON_SEM}', '${SEM}', public.hoje() + 1, '10:00', 'agendado');`);
  A = (await db.query(`select clinica_id c from public.users where id = '${U.ADMIN}'`)).rows[0].c;
  await db.query('insert into auth.users values ($1, $2, now(), $3)', [U.ADM_B, 'adm@b.com', {}]);
  await db.query("select public.criar_clinica('Clínica B', 'adm@b.com')");
  B = (await db.query(`select clinica_id c from public.users where id = '${U.ADM_B}'`)).rows[0].c;
});
after(() => db?.close());

describe('configuração', () => {
  test('só quem gerencia integrações lê e grava', async () => {
    for (const quem of ['SEC', 'ANA', 'PORTAL']) {
      assert.deepEqual(await passos(nova(), [quem, 'select id from public.integracao_configs']), []);
      await recusa(/42501/, [quem, "insert into public.integracao_configs (servico, provedor) values ('ia', 'openai')"]);
    }
    assert.equal((await passos(nova(), ['ADMIN', 'select id from public.integracao_configs'])).length, 1);
  });
  test('outra empresa não vê nem altera', async () => {
    assert.deepEqual(await passos(...pronta(), ['ADM_B', 'update public.integracao_configs set ativo = false returning id']), []);
    assert.deepEqual((await passos(...pronta(), ['ADM_B', 'select public.integracoes_ativas() s']))[0].s, []);
  });
  test('ninguém lê a chave pelo navegador, nem o administrador', async () => {
    assert.deepEqual(await passos(...pronta(), ['ADMIN', 'select * from public.integracao_segredos']), []);
    await recusa(/42501/, nova(), ['ADMIN', "insert into public.integracao_segredos (config_id, cifrado) select id, 'x' from public.integracao_configs"]);
  });
  test('campos do servidor não são aceitos do navegador', async () => {
    const [c] = await passos(nova(), ['ADMIN', "update public.integracao_configs set chave_final = 'fake', teste_ok = true, aceite_por = 'outro' returning chave_final, teste_ok, aceite_por"]);
    assert.deepEqual(c, { chave_final: null, teste_ok: null, aceite_por: null });
  });
  test('ativar exige chave, aceite e modelo', async () => {
    await recusa(/Cadastre a chave/, nova(), ativar());
    await recusa(/Confirme o uso/, nova(), chave(), ['ADMIN', 'update public.integracao_configs set ativo = true']);
    await recusa(/Escolha o modelo/, nova('ia', 'openai', "'{}'"), chave(), ativar());
    const [c] = await passos(...pronta(), ['ADMIN', 'select ativo, aceite_por from public.integracao_configs']);
    assert.deepEqual(c, { ativo: true, aceite_por: 'ADMIN' });
  });
  test('trocar provedor ou endereço apaga a chave e desativa', async () => {
    for (const mudanca of ["provedor = 'gemini'", `opcoes = '{"modelo":"m1","url_base":"https://outro.com"}'`]) {
      const [r] = await passos(...pronta(), ['ADMIN', `update public.integracao_configs set ${mudanca}`], ['BANCO', 'select ativo, aceite, chave_final, (select count(*)::int from public.integracao_segredos) n from public.integracao_configs']);
      assert.deepEqual(r, { ativo: false, aceite: false, chave_final: null, n: 0 });
    }
  });
  test('assinatura por provedor ainda não pode ser ativada; limite menor que a resposta é recusado', async () => {
    await recusa(/ainda não está disponível/, nova('assinatura', 'zapsign'), chave('assinatura'), ativar('assinatura'));
    await recusa(/precisa ser maior/, nova('ia', 'openai', "'{}'", 5000));
  });
  test('mudança fica na auditoria, sem a chave', async () => {
    const r = await passos(...pronta(), ['BANCO', "select details d from public.audit_logs where action = 'INTEGRACAO'"]);
    assert.equal(r.length, 3);
    assert.ok(!JSON.stringify(r).includes('segredo') && !JSON.stringify(r).includes('wxyz'));
  });
  test('a equipe sabe o que está ligado, e só isso', async () => {
    assert.deepEqual((await passos(...pronta(), ['SEC', 'select public.integracoes_ativas() s']))[0].s, ['ia']);
  });
});

describe('limite de tokens', () => {
  test('separa o pior caso e depois vale o gasto real', async () => {
    const consumo = ['ADMIN', 'select public.integracoes_consumo() c'];
    assert.equal((await passos(...pronta(), reservar(), consumo))[0].c.ia, 17000);
    const [{ c }] = await passos(...pronta(), reservar(), ['BANCO', 'select public.ia_concluir((select id from public.ia_uso), true, 900, 300)'], consumo);
    assert.deepEqual([c.ia, c.usuarios[0].nome, c.modelos[0].entrada], [1200, 'ANA', 900]);
  });
  test('recusa o que passaria do limite da empresa, contando pedidos em andamento', async () => {
    await recusa(/limite mensal de tokens da empresa/, ...pronta('ia', 'openai', undefined, 33999), reservar(), reservar(1000, 'SEC'));
    assert.ok((await passos(...pronta('ia', 'openai', undefined, 34000), reservar(), reservar(1000, 'SEC')))[0].r.cifrado);
  });
  test('limite por usuário não afeta os colegas', async () => {
    const limite = ['ADMIN', 'update public.integracao_configs set limite_usuario_mes = 20000'];
    await recusa(/seu limite mensal/, ...pronta(), limite, reservar(), reservar());
    await passos(...pronta(), limite, reservar(), reservar(1000, 'SEC'));
  });
  test('o mês anterior não conta', async () => {
    await passos(...pronta('ia', 'openai', undefined, 20000), reservar(), ['BANCO', "update public.ia_uso set created_at = public.inicio_do_mes() - interval '1 second'"], reservar());
  });
  test('desligada ou de outra empresa: recusa', async () => {
    await recusa(/não está ativa/, nova(), reservar());
    await recusa(/não está ativa/, ...pronta(), reservar(1000, 'ADM_B', B));
  });
  test('pedido do suporte conta para a empresa, sem ligar a usuário dela', async () => {
    const [r] = await passos(...pronta(), reservar(1000, 'ADM_B'), ['BANCO', 'select usuario_id, usuario_nome like \'%(suporte)\' s from public.ia_uso']);
    assert.deepEqual(r, { usuario_id: null, s: true });
  });
  test('ninguém grava consumo nem chama as funções internas pelo navegador', async () => {
    for (const sql of ["insert into public.ia_uso (provedor, modelo) values ('x', 'x')", 'select * from public.whatsapp_pendentes()',
      `select public.ia_reservar('${A}', '${U.ADMIN}', 1)`, `select public.ia_concluir('${A}', true, 0, 0)`,
      `select public.whatsapp_reservar('${A}', '${CON}', null)`, `select public.whatsapp_concluir('${A}', true, '', '')`]) {
      await recusa(/42501/, ['ADMIN', sql]);
    }
    assert.deepEqual(await passos(...pronta(), reservar(), ['ADMIN', 'delete from public.ia_uso returning id']), []);
  });
});

describe('lembretes', () => {
  test('prepara o envio com o mínimo de dados e marca a consulta', async () => {
    const [{ r }] = await passos(...pronta(...ZAP), lembrar());
    assert.deepEqual([r.telefone, r.paciente, r.horario, r.cifrado], ['5511999990000', 'Maria', '09:00', 'segredo']);
    const [a] = await passos(...pronta(...ZAP), lembrar(), ['BANCO', "select public.whatsapp_concluir((select id from public.whatsapp_envios), true, 'id', null)"], ['BANCO', `select lembrete_em is not null ok from public.agendamentos where id = '${CON}'`]);
    assert.equal(a.ok, true);
  });
  test('não repete o mesmo horário, mas permite de novo depois de erro ou remarcação', async () => {
    await recusa(/já foi enviado/, ...pronta(...ZAP), lembrar(), lembrar());
    await passos(...pronta(...ZAP), lembrar(), ['BANCO', "select public.whatsapp_concluir((select id from public.whatsapp_envios), false, null, 'x')"], lembrar());
    await passos(...pronta(...ZAP), lembrar(), ['BANCO', `update public.agendamentos set horario = '11:00' where id = '${CON}'`], lembrar());
  });
  test('respeita quem não quer, o limite do mês e a consulta cancelada', async () => {
    await recusa(/não recebe lembretes/, ...pronta(...ZAP), lembrar(CON_SEM));
    await recusa(/limite mensal de mensagens/, ...pronta('whatsapp', 'meta', ZAP[2], 1), lembrar(), ['BANCO', `update public.agendamentos set horario = '11:00' where id = '${CON}'`], lembrar());
    await recusa(/não está em aberto/, ...pronta(...ZAP), ['BANCO', `update public.agendamentos set status = 'cancelado' where id = '${CON}'`], lembrar());
  });
  test('fila do envio automático: só a hora, o dia e a empresa certos', async () => {
    const auto = (hora, dias = '1') => pronta('whatsapp', 'meta', `jsonb_build_object('automatico', true, 'dias_antes', '${dias}', 'hora', '${hora}')`, 5);
    const fila = ['BANCO', 'select agendamento from public.whatsapp_pendentes()'];
    const [{ h }] = await passos(['BANCO', "select to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI') h"]);
    // Depois das 20h nada sai: o teste vale em qualquer hora do dia.
    assert.deepEqual((await passos(...auto('00:00'), fila)).map((x) => x.agendamento), h <= '20:00' ? [CON] : []);
    assert.deepEqual(await passos(...auto('23:59'), fila), []);
    assert.deepEqual(await passos(...auto('00:00', '2'), fila), []);
    assert.deepEqual(await passos(...auto('00:00'), lembrar(), fila), []);
    assert.deepEqual(await passos(...auto('00:00'), ['BANCO', `insert into public.assinaturas (clinica_id, plano, valor, inicio, fim) values ('${A}', 'P', 1, public.hoje() - 30, public.hoje() - 1)`], fila), []);
    // Com uma Administradora no sistema, a empresa precisa de assinatura cadastrada.
    const adm = ['BANCO', "insert into public.clinicas (nome, administradora) values ('CliniCare', true)"];
    assert.deepEqual(await passos(...auto('00:00'), adm, fila), []);
    assert.equal((await passos(...auto('00:00'), adm, ['BANCO', `insert into public.assinaturas (clinica_id, plano, inicio, fim) values ('${A}', 'P', public.hoje(), public.hoje())`], fila)).length, h <= '20:00' ? 1 : 0);
    assert.deepEqual(await passos(...pronta(...ZAP), fila), []);
  });
});

describe('via assinada do documento', () => {
  const emitir = ['ANA', `insert into public.documentos_clinicos (id, paciente_id, tipo, titulo, conteudo, liberado_em, assinado_caminho) select '${DOC}', '${PAC}', nome, 'T', 'C', now(), 'forjado.pdf' from public.tipos_modelo where uso = 'documento' and ativo limit 1`];
  const anexar = (caminho = PDF, extra = '') => ['ANA', `update public.documentos_clinicos set assinado_caminho = '${caminho}'${extra} where id = '${DOC}'`];
  const pode = (quem, gravar) => [quem, `select public.storage_pode('${PDF}', ${gravar}) p`];
  test('entra uma vez, com autor e data do banco, sem mudar o texto', async () => {
    const [d] = await passos(emitir, anexar(PDF, ", assinado_por = 'outro'"), ['ANA', `select assinado_caminho c, assinado_por p, assinado_em is not null e from public.documentos_clinicos where id = '${DOC}'`]);
    assert.deepEqual(d, { c: PDF, p: 'ANA', e: true });
    await recusa(/não pode ser alterado/, emitir, anexar(), anexar(PDF.replace(uuid(77), uuid(78))));
    await recusa(/não pode ser alterado/, emitir, anexar(PDF, ", conteudo = 'outro'"));
  });
  test('recusa arquivo de outro paciente ou que não é PDF', async () => {
    await recusa(/PDF assinado deste documento/, emitir, anexar(PDF.replace(PAC, SEM)));
    await recusa(/PDF assinado deste documento/, emitir, anexar(PDF.replace('.pdf', '.png')));
  });
  test('o paciente abre só enquanto está no portal, e ninguém apaga', async () => {
    assert.equal((await passos(emitir, pode('PORTAL', false)))[0].p, false);
    assert.equal((await passos(emitir, anexar(), pode('PORTAL', false)))[0].p, true);
    assert.equal((await passos(emitir, anexar(), ['ANA', `update public.documentos_clinicos set liberado_em = null where id = '${DOC}'`], pode('PORTAL', false)))[0].p, false);
    assert.equal((await passos(emitir, anexar(), pode('ADM_B', false)))[0].p, false);
    for (const quem of ['ANA', 'ADMIN', 'PORTAL']) assert.equal((await passos(emitir, anexar(), pode(quem, true)))[0].p, false, quem);
  });
});
