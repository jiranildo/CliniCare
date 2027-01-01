/** Gravação no banco: autorização, áudio e transcrição no prontuário, limite e aviso. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco } from '../apoio/banco.mjs';

const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const U = { ADMIN: uuid(1), ANA: uuid(3), BIA: uuid(5), SEC: uuid(2), SUPER: uuid(9) };
const PERFIL = { ADMIN: 'SUPER_ADMIN', ANA: 'PROFISSIONAL', BIA: 'PROFISSIONAL', SEC: 'SECRETARIA' };
const ADULTO = uuid(101); const MENOR = uuid(102); const EV = uuid(201); const EV_MENOR = uuid(202); const G = uuid(301); const F = uuid(401);
let db; let A;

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
const autorizar = (quem = 'ANA', ev = EV, por = 'paciente', nome = 'Outro Nome', pac = ADULTO) => [quem, `insert into public.sessao_gravacoes (id, evolucao_id, paciente_id, autorizado_por, autorizado_nome, autorizado_forma, autorizado_em, retirada_em, profissional_nome)
  values ('${G}', '${ev}', '${pac}', '${por}', '${nome}', 'verbal', '2020-01-01', now(), 'forjado') returning *`];
const audio = (origem = 'relato', { quem = 'ANA', ev = EV, id = F, grav = G, tipo = 'audio/webm', pac = ADULTO } = {}) => [quem, `insert into public.paciente_arquivos (id, paciente_id, evolucao_id, nome, caminho, tipo, origem, gravacao_id, segundos, transcricao, transcrito_em)
  values ('${id}', '${pac}', ${ev ? `'${ev}'` : 'null'}, 'a.webm', 'pacientes/${pac}/prontuario/${id}.webm', '${tipo}', '${origem}', '${grav}', 300, 'forjada', now()) returning *`];
const guardar = (t = 'texto falado') => ['BANCO', `select public.transcricao_concluir((select id from public.transcricao_uso where situacao = 'reservado'), true, '${t}')`];
const ler = (quem) => [quem, 'select * from public.paciente_arquivos'];
const retirar = ['ANA', "update public.sessao_gravacoes set retirada_em = '2020-01-01' returning *"];
const concluir = ['ANA', `select public.concluir_atendimento('${EV}')`];
const ligar = (limite = 100, extra = 'null') => ['BANCO', `with c as (insert into public.integracao_configs (clinica_id, servico, provedor, opcoes, limite_mes, limite_usuario_mes, ativo, aceite, chave_final) values ('${A}', 'transcricao', 'openai', '{"modelo":"m"}', ${limite}, ${extra}, true, true, 'wxyz') returning id, clinica_id)
  insert into public.integracao_segredos (clinica_id, config_id, cifrado) select clinica_id, id, 'segredo' from c`];
const reservar = (segundos = 300, quem = 'ANA', id = F) => ['BANCO', `select public.transcricao_reservar('${A}', '${U[quem]}', '${id}', ${segundos}) r`];

before(async () => {
  db = await criarBanco();
  for (const [nome, perfil] of Object.entries(PERFIL)) {
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [U[nome], `${nome.toLowerCase()}@a.com`, { full_name: nome }]);
    await db.query('update public.users set role = $2 where id = $1', [U[nome], perfil]);
  }
  A = (await db.query(`select clinica_id c from public.users where id = '${U.ADMIN}'`)).rows[0].c;
  await db.exec(`
    insert into public.pacientes (id, nome_completo, data_nascimento, atendimento_livre) values ('${ADULTO}', 'Maria Silva', '1990-01-01', true), ('${MENOR}', 'Téo Lima', public.hoje() - interval '17 years', true);
    insert into public.evolucoes (id, paciente_id, profissional_id, evolucao, status, data_atendimento) values ('${EV}', '${ADULTO}', '${U.ANA}', 'texto', 'rascunho', public.hoje()), ('${EV_MENOR}', '${MENOR}', '${U.ANA}', 'texto', 'rascunho', public.hoje());`);
});
after(() => db?.close());

describe('autorização', () => {
  test('autor, nome do paciente e hora vêm do banco, e fica na auditoria', async () => {
    const [g] = await passos(autorizar());
    assert.deepEqual([g.profissional_id, g.profissional_nome, g.autorizado_nome, g.retirada_em, new Date(g.autorizado_em).getFullYear() > 2020], [U.ANA, 'ANA', 'Maria Silva', null, true]);
    const [a] = await passos(autorizar(), ['BANCO', "select details from public.audit_logs where action = 'GRAVACAO'"]);
    assert.match(a.details, /Autorização verbal/);
  });
  test('menor de idade: só pelo responsável', async () => {
    await recusa(/responsável legal/, autorizar('ANA', EV_MENOR, 'paciente', 'Téo', MENOR));
    assert.equal((await passos(autorizar('ANA', EV_MENOR, 'responsavel', 'Rita Lima', MENOR)))[0].autorizado_nome, 'Rita Lima');
  });
  test('só quem atende grava, e só em rascunho', async () => {
    for (const quem of ['BIA', 'SEC', 'ADMIN']) await recusa(/42501/, autorizar(quem));
    await recusa(/já foi concluído/, concluir, autorizar());
  });
  test('o paciente da autorização é sempre o do atendimento', async () => {
    assert.equal((await passos(autorizar('ANA', EV, 'paciente', 'x x', MENOR)))[0].paciente_id, ADULTO);
  });
  test('depois de registrada, não muda nem é excluída', async () => {
    const [g] = await passos(autorizar(), ['ANA', `update public.sessao_gravacoes set autorizado_nome = 'Outra', autorizado_forma = 'escrita', evolucao_id = '${EV}', autorizado_em = '2030-01-01' returning *`]);
    assert.deepEqual([g.autorizado_nome, g.autorizado_forma, new Date(g.autorizado_em).getFullYear() < 2030], ['Maria Silva', 'verbal', true]);
    assert.deepEqual(await passos(autorizar(), ['ANA', 'delete from public.sessao_gravacoes returning id']), []);
  });
});

describe('áudio e transcrição no prontuário', () => {
  test('o relato do profissional não pede autorização; a conversa pede', async () => {
    const [f] = await passos(audio());
    assert.deepEqual([f.origem, f.gravacao_id, f.autorizado_por, f.transcricao, f.transcrito_em, f.enviado_por], ['relato', null, null, null, null, U.ANA]);
    await recusa(/Não há autorização/, audio('conversa'));
    await recusa(/Não há autorização/, autorizar(), retirar, audio('conversa'));
    await recusa(/Não há autorização/, autorizar(), ['BANCO', "alter table public.sessao_gravacoes disable trigger user"], ['BANCO', "update public.sessao_gravacoes set autorizado_em = now() - interval '13 hours'"], audio('conversa'));
    const [c] = await passos(autorizar(), audio('conversa'));
    assert.deepEqual([c.gravacao_id, c.autorizado_por], [G, 'Maria Silva']);
    await recusa(/precisa ser um áudio/, audio('relato', { tipo: 'video/mp4' }));
  });
  test('o relato para um relatório não precisa de atendimento', async () => assert.equal((await passos(audio('relato', { ev: null })))[0].evolucao_id, null));
  test('o texto é guardado junto do áudio, para quem abre o prontuário', async () => {
    const feito = [ligar(), audio(), reservar(), guardar()];
    for (const quem of ['ANA', 'ADMIN']) assert.equal((await passos(...feito, ler(quem)))[0].transcricao, 'texto falado');
    assert.deepEqual(await passos(...feito, ler('SEC')), []);
    assert.deepEqual(await passos(...feito, ['ANA', "update public.paciente_arquivos set transcricao = 'outra' returning id"]), []);
  });
  test('retirar a autorização apaga a conversa e mantém o relato', async () => {
    const r = await passos(ligar(), autorizar(), audio('conversa'), reservar(), guardar(), audio('relato', { id: uuid(402) }), retirar, ler('ANA'));
    assert.deepEqual(r.map((f) => f.origem), ['relato']);
    await recusa(/já foi encerrada/, autorizar(), retirar, retirar);
  });
  test('concluir mantém o áudio e a transcrição e avisa no prontuário', async () => {
    const nota = ['ANA', `select e.apoio_ia, a.transcricao t from public.evolucoes e left join public.paciente_arquivos a on a.evolucao_id = e.id where e.id = '${EV}'`];
    const [conversa] = await passos(ligar(), autorizar(), audio('conversa'), reservar(), guardar(), concluir, nota);
    assert.match(conversa.apoio_ia, /^Sessão gravada com autorização verbal de Maria Silva em .*\. Áudio transcrito por inteligência artificial\. O áudio e a transcrição estão nos anexos deste atendimento\.$/);
    assert.equal(conversa.t, 'texto falado');
    const marcar = ['ANA', `update public.evolucoes set ia_em = '2020-01-01' where id = '${EV}' returning ia_em`];
    const [relato] = await passos(ligar(), audio(), reservar(), guardar(), marcar, ['ANA', `update public.evolucoes set ia_em = null where id = '${EV}'`], concluir, nota);
    assert.match(relato.apoio_ia, /^Áudio transcrito .* Texto escrito com apoio de inteligência artificial e revisado por ANA\.$/);
    assert.ok(new Date((await passos(marcar))[0].ia_em).getFullYear() > 2020);
    assert.equal((await passos(autorizar(), audio(), concluir, nota))[0].apoio_ia, null);
    await recusa(/concluído/, audio(), concluir, ['ANA', 'delete from public.paciente_arquivos']);
  });
  test('o aviso não pode ser escrito pelo navegador', async () => {
    assert.equal((await passos(['ANA', `update public.evolucoes set apoio_ia = 'forjado' where id = '${EV}' returning apoio_ia`]))[0].apoio_ia, null);
  });
  test('excluir o profissional não esbarra na trava', async () => {
    assert.equal((await passos(autorizar(), ['BANCO', `update public.evolucoes set profissional_id = null`], ['BANCO', `delete from public.users where id = '${U.ANA}'`], ['BANCO', 'select profissional_id p from public.sessao_gravacoes']))[0].p, null);
  });
});

describe('limite e funções internas', () => {
  const outro = uuid(402);
  test('recusa sem serviço, de outra pessoa, repetido ou de atendimento concluído', async () => {
    await recusa(/não está ativa/, audio(), reservar());
    await recusa(/Só quem gravou/, ligar(), audio(), reservar(300, 'BIA'));
    await recusa(/Só quem gravou/, ligar(), reservar());
    await recusa(/já está sendo transcrito/, ligar(), audio(), reservar(), reservar());
    await recusa(/já foi transcrito/, ligar(), audio(), reservar(), guardar(), reservar());
    await recusa(/já foi concluído/, ligar(), audio(), concluir, reservar());
  });
  test('conta em minutos, pela empresa e por usuário; erro não conta', async () => {
    const [{ r }] = await passos(ligar(10), audio(), reservar());
    assert.deepEqual([r.primeiro, r.cifrado, r.paciente_id], [true, 'segredo', ADULTO]);
    await recusa(/mensal de transcrição da empresa/, ligar(5), audio(), audio('relato', { id: outro }), reservar(), reservar(1, 'ANA', outro));
    await recusa(/seu limite mensal/, ligar(100, 5), audio(), audio('relato', { id: outro }), reservar(), reservar(1, 'ANA', outro));
    const [de] = await passos(ligar(5), audio(), reservar(), ['BANCO', 'select public.transcricao_concluir((select id from public.transcricao_uso), false)'], reservar());
    assert.equal(de.r.primeiro, false);
  });
  test('o consumo aparece para quem cuida das integrações', async () => {
    const [{ c }] = await passos(ligar(), audio(), audio('relato', { id: outro }), reservar(), reservar(60, 'ANA', outro), ['ADMIN', 'select public.integracoes_consumo() c']);
    assert.deepEqual([c.transcricao, c.transcricao_usuarios[0].nome, c.transcricao_usuarios[0].sessoes], [360, 'ANA', 2]);
    assert.deepEqual(await passos(ligar(), audio(), reservar(), ['ANA', 'select * from public.transcricao_uso']), []);
  });
  test('o navegador não chama as funções internas', async () => {
    for (const sql of [`select public.transcricao_reservar('${A}', '${U.ANA}', '${F}', 1)`, `select public.transcricao_concluir('${F}', true, 'x')`, "insert into public.transcricao_uso (provedor, modelo, segundos) values ('x', 'x', 1)"]) await recusa(/42501/, ['ADMIN', sql]);
  });
});
