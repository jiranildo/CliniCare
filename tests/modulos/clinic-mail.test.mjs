/** Clinic Mail com Google e Supabase simulados: nada sai para a rede. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { tratar } from '../../supabase/functions/clinic-mail/tratar.ts';
import { corpoEAnexos, montarMime } from '../../supabase/functions/clinic-mail/mensagem.ts';
import { assinarEstado, cifrar, decifrar, estadoValido } from '../../supabase/functions/clinic-mail/segredo.ts';

const EU = 'aaaaaaaa-0000-0000-0000-000000000001';
const OUTRO = 'aaaaaaaa-0000-0000-0000-000000000002';
const CHAVE = 'chave-de-teste';
const ESCOPO = 'openid https://www.googleapis.com/auth/gmail.modify';
const json = (corpo, status = 200) => new Response(corpo === null ? null : JSON.stringify(corpo), { status });
const b64 = (s) => Buffer.from(s).toString('base64url');

async function chamar(corpo, { permissao = true, sessao = 200, env = {}, conectado = true, gmailDe = 'eu@t.com', escopo = ESCOPO, renovar = 200, gmail = () => json({}) } = {}) {
  const vars = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'servico', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'seg', CLINIC_MAIL_CHAVE: CHAVE, CLINIC_MAIL_RETORNO: 'https://app/ClinicMail', ...env };
  const linha = conectado ? [{ email: 'eu@t.com', token_cifrado: await cifrar('renovacao', CHAVE, EU) }] : [];
  const chamadas = []; const logs = []; const original = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const r = await tratar(new Request('https://f', { method: 'POST', headers: { Authorization: 'Bearer usuario' }, body: JSON.stringify(corpo) }), {
      env: (n) => vars[n],
      buscar: async (url, init = {}) => {
        chamadas.push({ url: String(url), metodo: init.method || 'GET', ...init });
        if (url.includes('/auth/v1/user')) return json({ id: EU, email: 'Eu@t.com' }, sessao);
        if (url.includes('/rpc/')) return json(permissao);
        if (url.includes('google_conexoes')) return (init.method || 'GET') === 'GET' ? json(linha) : json(null, 201);
        if (url.includes('/token')) return json({ access_token: 'acesso', refresh_token: 'renovacao', scope: escopo }, renovar);
        if (url.endsWith('/profile')) return json({ emailAddress: gmailDe });
        return gmail(url, init);
      },
    });
    return { status: r.status, corpo: await r.json(), chamadas, logs, google: chamadas.filter((c) => /google/.test(new URL(c.url).host)), banco: chamadas.filter((c) => c.url.includes('google_conexoes')) };
  } finally { console.error = original; }
}

test('recusa sem falar com o Google', async () => {
  for (const [status, opcoes] of [[403, { permissao: false }], [401, { sessao: 401 }], [503, { env: { GOOGLE_CLIENT_ID: '' } }], [409, { conectado: false }]]) {
    const r = await chamar({ acao: 'listar', pasta: 'entrada' }, opcoes);
    assert.deepEqual([r.status, r.google.length], [status, 0]);
  }
});
test('service role só na própria conexão', async () => {
  const r = await chamar({ acao: 'situacao', user_id: OUTRO });
  assert.deepEqual(r.corpo, { conectado: true, email: 'eu@t.com' });
  const comServico = r.chamadas.filter((c) => c.headers?.Authorization === 'Bearer servico');
  assert.deepEqual(comServico.map((c) => c.url), [`https://db/rest/v1/google_conexoes?user_id=eq.${EU}`]);
});

describe('conexão', () => {
  const concluir = async (opcoes, dono = EU, quando) => chamar({ acao: 'concluir', codigo: 'c', estado: await assinarEstado(dono, CHAVE, quando) }, { conectado: false, ...opcoes });
  test('guarda o token cifrado', async () => {
    const r = await concluir();
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    const salvo = JSON.parse(r.banco[0].body);
    assert.equal(salvo.user_id, EU);
    assert.ok(!r.banco[0].body.includes('renovacao'));
    assert.equal(await decifrar(salvo.token_cifrado, CHAVE, EU), 'renovacao');
    await assert.rejects(decifrar(salvo.token_cifrado, CHAVE, OUTRO));
  });
  test('recusa pedido de outra pessoa, vencido, conta diferente ou sem Gmail', async () => {
    for (const [status, r] of [[400, await concluir({}, OUTRO)], [400, await concluir({}, EU, 0)], [403, await concluir({ gmailDe: 'chefe@t.com' })], [400, await concluir({ escopo: 'openid' })]]) {
      assert.deepEqual([r.status, r.banco.length], [status, 0]);
    }
    const bom = await assinarEstado(EU, CHAVE);
    assert.ok(await estadoValido(bom, EU, CHAVE));
    assert.ok(!(await estadoValido(bom.replace(/\.\d+\./, '.9999999999999.'), EU, CHAVE)));
  });
  test('autorização revogada no Google apaga a conexão; instabilidade não', async () => {
    const r = await chamar({ acao: 'listar', pasta: 'entrada' }, { renovar: 400 });
    assert.deepEqual([r.status, r.corpo.codigo, r.banco.at(-1).metodo], [409, 'desconectado', 'DELETE']);
    const s = await chamar({ acao: 'listar', pasta: 'entrada' }, { renovar: 503 });
    assert.deepEqual([s.status, s.banco.length], [502, 1]);
  });
});

test('lista e abre', async () => {
  const m = { id: 'msg-123', internalDate: '1767225600000', snippet: 'oi', labelIds: ['UNREAD'], payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: 'Bia <bia@x.com>' }, { name: 'subject', value: 'Olá' }], parts: [
    { mimeType: 'text/plain', body: { data: b64('texto') } }, { mimeType: 'text/html', body: { data: b64('<b>ação</b>') } }, { mimeType: 'application/pdf', filename: 'a.pdf', body: { attachmentId: 'anexo-1', size: 9 } }] } };
  const gmail = (url) => json(url.includes('messages?') ? { messages: [{ id: m.id }], nextPageToken: 'p2' } : m);
  const l = await chamar({ acao: 'listar', pasta: 'entrada', busca: 'a&b' }, { gmail });
  assert.deepEqual([l.corpo.proxima, l.corpo.mensagens[0].assunto, l.corpo.mensagens[0].naoLido], ['p2', 'Olá', true]);
  assert.ok(l.google.some((c) => c.url.includes('q=a%26b')));
  const a = await chamar({ acao: 'abrir', id: m.id }, { gmail });
  assert.deepEqual([a.corpo.html, a.corpo.anexos[0].nome, a.corpo.responderPara], ['<b>ação</b>', 'a.pdf', 'Bia <bia@x.com>']);
  assert.equal((await chamar({ acao: 'abrir', id: '../../x' }, { gmail })).status, 400);
  assert.match(corpoEAnexos({ mimeType: 'text/plain', body: { data: b64('<script>') } }).html, /&lt;script&gt;/);
});

describe('envio', () => {
  const lerEnvio = (r) => { const c = r.google.find((x) => x.url.endsWith('/send')); const corpo = JSON.parse(c.body); return { ...corpo, mime: Buffer.from(corpo.raw, 'base64url').toString() }; };
  test('responde na mesma conversa', async () => {
    const gmail = () => json({ threadId: 't1', payload: { headers: [{ name: 'Message-Id', value: '<a@x>' }] } });
    const e = lerEnvio(await chamar({ acao: 'enviar', para: 'bia@x.com', assunto: 'Re: Olá', texto: 'ok', respondeA: 'msg-123' }, { gmail }));
    assert.equal(e.threadId, 't1');
    assert.match(e.mime, /^From: eu@t\.com\r\nTo: bia@x\.com\r\n/);
    assert.match(e.mime, /In-Reply-To: <a@x>\r\nReferences: <a@x>\r\n/);
  });
  test('assunto e nome de anexo não criam cabeçalho', () => {
    const mime = montarMime({ de: 'a@b.co', para: ['c@d.co'], assunto: 'x\r\nBcc: z@z.com', texto: 'oi', anexos: [{ nome: 'n"\r\nX: 1', tipo: 'a/b\r\nX: 2', base64: 'YQ==' }] });
    assert.ok(!/^(Bcc|X):/m.test(mime));
  });
  test('recusa destinatário, texto e anexo inválidos sem enviar', async () => {
    const base = { acao: 'enviar', para: 'bia@x.com', assunto: 'a', texto: 'b' };
    for (const [status, extra] of [[400, { para: 'bia@x.com\r\nBcc: z@z.com' }], [400, { para: '' }], [400, { texto: ' ' }], [400, { anexos: [{ nome: 'a', base64: '\r\nX' }] }], [413, { anexos: [{ nome: 'a', base64: 'A'.repeat(14_000_000) }] }]]) {
      const r = await chamar({ ...base, ...extra });
      assert.equal(r.status, status);
      assert.ok(!r.google.some((c) => c.url.endsWith('/send')));
    }
  });
  test('erro do Google não vaza conteúdo nem token', async () => {
    const r = await chamar({ acao: 'enviar', para: 'bia@x.com', assunto: 'a', texto: 'sigilo' }, { gmail: () => { throw new Error('rede'); } });
    assert.equal(r.status, 500);
    assert.ok(!/sigilo|acesso|renovacao/.test(JSON.stringify(r.corpo) + r.logs.join()));
  });
});
