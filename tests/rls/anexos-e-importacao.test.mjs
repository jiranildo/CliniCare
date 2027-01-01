/** Anexos de atendimento e importação de pacientes, por perfil e por clínica. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADMIN: uuid(1), SEC: uuid(2), ANA: uuid(3), BRUNO: uuid(4), FIN: uuid(5), OUTRA: uuid(6) };
const PERFIL = { ADMIN: 'SUPER_ADMIN', SEC: 'SECRETARIA', ANA: 'PROFISSIONAL', BRUNO: 'PROFISSIONAL', FIN: 'FINANCEIRO' };
const PAC = uuid(101); const DOIS = uuid(102);
const ABERTA = uuid(201); const FEITA = uuid(202); const DE_DOIS = uuid(203);
let db;

async function passos(...lista) {
  await db.exec('begin');
  try {
    let r;
    for (const [quem, sql, valores] of lista) {
      await db.exec(`reset role; set local app.uid = '${U[quem] || ''}'; ${quem === 'BANCO' ? '' : `set local role ${quem === 'VISITANTE' ? 'anon' : 'authenticated'};`}`);
      r = await db.query(sql, valores);
    }
    return r.rows;
  } finally {
    await db.exec('rollback');
  }
}

before(async () => {
  db = await criarBanco();
  for (const [nome, perfil] of Object.entries(PERFIL)) {
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [U[nome], `${nome}@a.com`, { full_name: nome }]);
    await db.query('update public.users set role = $2 where id = $1', [U[nome], perfil]);
  }
  await db.exec(`
    insert into public.pacientes (id, nome_completo, cpf, data_nascimento, telefone) values ('${PAC}', 'Ana Lima', '012.345.678-90', '1980-03-05', '(11) 99999-0000'), ('${DOIS}', 'Caio Reis', null, null, '11988887777');
    insert into public.paciente_acessos (paciente_id, profissional_id, tipo) values ('${PAC}', '${U.ANA}', 'atendimento'), ('${DOIS}', '${U.ANA}', 'atendimento');
    insert into public.evolucoes (id, paciente_id, profissional_id, data_atendimento, descricao) values ('${ABERTA}', '${PAC}', '${U.ANA}', now(), 'a'), ('${FEITA}', '${PAC}', '${U.ANA}', now(), 'b'), ('${DE_DOIS}', '${DOIS}', '${U.ANA}', now(), 'c');
    insert into public.paciente_arquivos (paciente_id, evolucao_id, nome, caminho, tipo) values
      ('${PAC}', '${FEITA}', 'feita', 'pacientes/${PAC}/prontuario/feita.pdf', 'application/pdf'), ('${PAC}', '${ABERTA}', 'aberta', 'pacientes/${PAC}/prontuario/aberta.pdf', 'application/pdf');
    insert into storage.objects (bucket_id, name) values ('uploads', 'pacientes/${PAC}/prontuario/feita.pdf'), ('uploads', 'pacientes/${PAC}/prontuario/aberta.pdf');
    update public.evolucoes set concluido_em = now() where id = '${FEITA}'`);
  assert.equal((await db.query(`select 1 from public.evolucoes where id = '${FEITA}' and concluido_em is not null`)).rows.length, 1);
});
after(() => db?.close());

describe('anexos', () => {
  const anexar = (quem, { evolucao = ABERTA, tipo = 'application/pdf', autorizado = null, paciente = PAC } = {}) => [quem, `insert into public.paciente_arquivos (paciente_id, evolucao_id, nome, caminho, tipo, autorizado_por, enviado_por)
    values ($1, $2, 'n', 'pacientes/${paciente}/prontuario/n', $3, $4, '${U.BRUNO}') returning enviado_por, autorizado_por`, [paciente, evolucao, tipo, autorizado]];
  test('quem atende anexa, e o banco grava quem enviou', async () => {
    assert.deepEqual(await passos(anexar('ANA')), [{ enviado_por: U.ANA, autorizado_por: null }]);
    assert.equal((await passos(anexar('ANA', { evolucao: null }))).length, 1, 'sem atendimento');
    for (const quem of ['BRUNO', 'SEC', 'FIN', 'VISITANTE']) await assert.rejects(passos(anexar(quem)), undefined, quem);
  });
  test('som e vídeo exigem quem autorizou', async () => {
    for (const tipo of ['audio/webm', 'video/mp4', 'VIDEO/mp4']) for (const autorizado of [null, '  ']) await assert.rejects(passos(anexar('ANA', { tipo, autorizado })), /autorizou/);
    assert.equal((await passos(anexar('ANA', { tipo: 'audio/webm', autorizado: ' Mãe ' })))[0].autorizado_por, 'Mãe');
  });
  test('só em atendimento aberto do mesmo paciente', async () => {
    await assert.rejects(passos(anexar('ANA', { evolucao: DE_DOIS })), /não é deste paciente/);
    await assert.rejects(passos(anexar('ANA', { evolucao: FEITA })), /já foi concluído/);
  });
  test('anexo de atendimento concluído não sai, nem o arquivo; do aberto sai', async () => {
    const linha = (n, q = 'ANA') => [q, `delete from public.paciente_arquivos where nome = '${n}' returning id`];
    const objeto = (n, q = 'ANA') => [q, `delete from storage.objects where name like '%/${n}.pdf' returning id`];
    for (const q of ['ANA', 'ADMIN']) {
      await assert.rejects(passos(linha('feita', q)), /concluído/);
      assert.equal((await passos(objeto('feita', q))).length, 0);
    }
    assert.equal((await passos(linha('aberta'))).length, 1);
    assert.equal((await passos(objeto('aberta'))).length, 1);
    assert.equal((await passos(['ANA', "update public.paciente_arquivos set evolucao_id = null where nome = 'feita' returning id"])).length, 0, 'não dá para soltar o anexo');
    assert.equal((await passos(['ANA', "select 1 from storage.objects where name like '%/feita.pdf'"])).length, 1, 'continua legível');
  });
  test('bucket aceita som e vídeo até 50 MB e segue privado', async () => {
    const [b] = await passos(['BANCO', "select public, file_size_limit::int l, allowed_mime_types t from storage.buckets where id = 'uploads'"]);
    assert.deepEqual([b.public, b.l], [false, 50 * 1024 * 1024]);
    for (const t of ['audio/webm', 'audio/mp4', 'video/mp4', 'video/quicktime', 'application/pdf']) assert.ok(b.t.includes(t), t);
    assert.ok(!b.t.includes('text/html') && !b.t.includes('image/svg+xml'));
  });
});

describe('importação', () => {
  const importar = (quem, lista, prof = null) => [quem, 'select public.importar_pacientes($1::jsonb, $2) r', [JSON.stringify(lista), prof]];
  const novo = (n, mais) => ({ nome_completo: n, ...mais });
  const ver = (quem, colunas = 'nome_completo') => [quem, `select ${colunas} from public.pacientes where id not in ('${PAC}', '${DOIS}') order by nome_completo`];

  test('recepção e administrador importam; os outros, não', async () => {
    for (const q of ['SEC', 'ADMIN']) assert.deepEqual((await passos(importar(q, [novo('Bia')])))[0].r, { criados: 1, repetidos: [] });
    for (const q of ['ANA', 'FIN', 'VISITANTE']) await assert.rejects(passos(importar(q, [novo('Bia')])), /recepção|permission denied/, q);
  });
  test('grava os campos conhecidos e ignora o que não é da planilha', async () => {
    const [p] = await passos(importar('SEC', [novo(' Bia ', { convenio: 'Unimed', valor_sessao: 150.5, nome_responsavel_legal: 'Rui', data_nascimento: '2015-01-02', id: PAC, clinica_id: uuid(999), status: 'inativo', acesso_plataforma_ativo: true, criado_por: U.BRUNO })]),
      ver('SEC', `id <> '${PAC}' outro, nome_completo, tipo_pagamento, valor_sessao::float v, responsavel_financeiro_tipo f, eh_proprio_responsavel_financeiro e, atendimento_livre l, status, acesso_plataforma_ativo a, criado_por c, clinica_id = public.clinica_atual() da_clinica`));
    assert.deepEqual(p, { outro: true, nome_completo: 'Bia', tipo_pagamento: 'convenio', v: 150.5, f: 'responsavel_legal', e: false, l: true, status: 'ativo', a: false, c: U.SEC, da_clinica: true });
  });
  test('sem profissional, todos atendem; com um, só ele', async () => {
    const quemVe = async (prof) => Object.fromEntries(await ['ANA', 'BRUNO'].reduce(async (a, q) => [...await a, [q, (await passos(importar('SEC', [novo('Bia')], prof), ver(q))).length]], []));
    assert.deepEqual(await quemVe(U.BRUNO), { ANA: 0, BRUNO: 1 });
    const acessos = await passos(importar('SEC', [novo('Bia')]), ['BANCO', `select 1 from public.paciente_acessos where paciente_id not in ('${PAC}', '${DOIS}')`]);
    assert.equal(acessos.length, 0, 'quem importa não vira quem atende');
    await assert.rejects(passos(importar('SEC', [novo('Bia')], U.FIN)), /profissional ativo/);
  });
  test('quem já existe é pulado, no cadastro e na própria lista', async () => {
    const lista = [novo('Outro nome', { cpf: '01234567890' }), novo('Ana Lima', { cpf: '111.444.777-35', data_nascimento: '1980-03-05' }), novo('ana lima', { data_nascimento: '1980-03-05' }), novo('Caio Reis', { telefone: '(11) 98888-7777' }),
      novo('Bia', { telefone: '1' }), novo('Bia', { telefone: '1' }), novo('Bia')];
    assert.deepEqual((await passos(importar('SEC', lista)))[0].r, { criados: 3, repetidos: [1, 3, 4, 6] });
    assert.deepEqual((await passos(importar('SEC', lista), importar('SEC', lista)))[0].r.repetidos, [1, 2, 3, 4, 5, 6], 'repetir o arquivo só recria quem só tem o nome');
  });
  test('uma linha com erro desfaz tudo', async () => {
    await db.exec(`set app.uid = '${U.SEC}'; set role authenticated`);
    await assert.rejects(db.query(...importar('SEC', [novo('Bia'), novo('Léo', { data_nascimento: 'x' })]).slice(1)));
    await db.exec("reset role; set app.uid = ''");
    assert.equal((await passos(ver('BANCO'))).length, 0);
    await assert.rejects(passos(importar('SEC', [novo('Bia'), novo('  ')])), /sem nome/);
    for (const l of [[], {}, Array.from({ length: 1001 }, (_, i) => novo(`P${i}`))]) await assert.rejects(passos(importar('SEC', l)), /1 a 1.000/);
  });
  test('mil de uma vez, com um registro na auditoria', async () => {
    const mil = importar('ADMIN', Array.from({ length: 1000 }, (_, i) => novo(`Pessoa ${i}`, { telefone: String(i) })));
    assert.equal((await passos(mil))[0].r.criados, 1000);
    const logs = await passos(mil, ['BANCO', "select details, user_id from public.audit_logs where details like 'Importou%'"]);
    assert.equal(logs.length, 1);
    assert.ok(logs[0].details.includes('1000'));
  });
  test('não enxerga nem altera outra clínica', async () => {
    const OUTRA = uuid(900);
    const preparar = [['BANCO', `insert into public.clinicas (id, nome) values ('${OUTRA}', 'Outra')`], ['BANCO', `insert into public.pacientes (clinica_id, nome_completo, cpf) values ('${OUTRA}', 'Zeca', '111.444.777-35')`]];
    assert.deepEqual((await passos(...preparar, importar('SEC', [novo('Zeca', { cpf: '111.444.777-35' })])))[0].r, { criados: 1, repetidos: [] }, 'o CPF de outra clínica não é revelado');
    const r = await passos(...preparar, importar('SEC', [novo('Bia')]), ['BANCO', `select count(*)::int n from public.pacientes where clinica_id = '${OUTRA}'`]);
    assert.equal(r[0].n, 1);
  });
});
