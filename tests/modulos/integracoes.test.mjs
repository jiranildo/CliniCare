/** Central de Integração sem rede: chaves, testes de conexão, envio do lembrete e regras das telas. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { abrir, guardar } from '../../supabase/functions/_shared/cofre.ts';
import { enderecoSeguro } from '../../supabase/functions/_shared/ia.ts';
import { tratar as central } from '../../supabase/functions/integracoes/tratar.ts';
import { tratar as whatsapp } from '../../supabase/functions/whatsapp/tratar.ts';
import { camposDoServico, paraConfig, paraFormulario, regrasDaConfig, situacaoDe, usoDoLimite } from '../../src/lib/modulos/integracoes.js';

const A = '00000000-0000-0000-0000-00000000000a';
const CON = '00000000-0000-0000-0000-000000000201';
const CHAVE = 'chave-secreta-1234';
const VARS = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'servico', INTEGRACOES_CHAVE: 'mestra', INTEGRACOES_AGENDADOR: 'relogio' };
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status });

async function chamar(funcao, corpo, { rotas = {}, cabecalhos = {}, vars = {} } = {}) {
  const chamadas = [];
  const original = console.error;
  const logs = [];
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const r = await funcao(new Request('https://f', { method: 'POST', headers: { Authorization: 'Bearer t', ...cabecalhos }, body: JSON.stringify(corpo) }), {
      env: (n) => ({ ...VARS, ...vars })[n],
      buscar: async (url, init = {}) => {
        chamadas.push({ url, ...init });
        const rota = Object.keys(rotas).find((k) => url.includes(k));
        if (rota) return rotas[rota](init, url);
        if (url.includes('has_permission') || url.includes('has_any')) return json(true);
        if (url.endsWith('clinica_atual')) return json(A);
        if (url.endsWith('/auth/v1/user')) return json({ id: 'u1' });
        if (url.startsWith('https://db')) return init.method === 'PATCH' || init.method === 'POST' || init.method === 'DELETE' ? new Response(null, { status: 204 }) : json([]);
        throw new Error(`sem rota: ${url}`);
      },
    });
    return { status: r.status, corpo: await r.json(), chamadas, logs: logs.join(), gravado: (t, m) => chamadas.filter((c) => c.url.includes(t) && c.method === m).map((c) => JSON.parse(c.body || 'null')) };
  } finally {
    console.error = original;
  }
}
const config = (servico, provedor, opcoes = {}) => () => json([{ id: 'c1', clinica_id: A, provedor, opcoes, servico }]);
const cofre = async (servico, chave2 = '') => { const cifrado = await guardar((n) => VARS[n], A, servico, { chave: CHAVE, chave2 }); return () => json([{ cifrado }]); };

describe('chaves', () => {
  test('grava cifrada, só com os 4 últimos caracteres à vista', async () => {
    const r = await chamar(central, { acao: 'salvar_chave', servico: 'ia', chave: ` ${CHAVE} ` }, { rotas: { 'integracao_configs?select': config('ia', 'openai') } });
    assert.deepEqual([r.status, r.corpo], [200, { ok: true }]);
    const [segredo] = r.gravado('integracao_segredos', 'POST');
    assert.ok(!JSON.stringify(segredo).includes(CHAVE));
    assert.equal((await abrir((n) => VARS[n], A, 'ia', segredo.cifrado)).chave, CHAVE);
    await assert.rejects(abrir((n) => VARS[n], 'outra', 'ia', segredo.cifrado), /não pôde ser lida/);
    const [alterado] = r.gravado('integracao_configs', 'PATCH');
    assert.equal(alterado.chave_final, '1234');
    assert.ok(!JSON.stringify(alterado).includes(CHAVE));
  });
  test('recusa perfil sem permissão, chave quebrada, serviço inventado e provedor não escolhido', async () => {
    const pedido = { acao: 'salvar_chave', servico: 'ia', chave: CHAVE };
    const rotas = { 'integracao_configs?select': config('ia', 'openai') };
    assert.equal((await chamar(central, pedido, { rotas: { ...rotas, has_permission: () => json(false) } })).status, 403);
    assert.equal((await chamar(central, { ...pedido, chave: 'com espaço no meio' }, { rotas })).status, 400);
    assert.equal((await chamar(central, { ...pedido, servico: 'x&id=eq.1' }, { rotas })).status, 400);
    assert.equal((await chamar(central, pedido)).status, 404);
    assert.equal((await chamar(central, pedido, { rotas, vars: { INTEGRACOES_CHAVE: '' } })).status, 503);
  });
});

describe('teste de conexão', () => {
  test('IA lista os modelos e avisa se o escolhido não existe', async () => {
    const r = await chamar(central, { acao: 'modelos', servico: 'ia' }, { rotas: {
      'integracao_configs?select': config('ia', 'gemini', { modelo: 'antigo' }), 'integracao_segredos?select': await cofre('ia'),
      'googleapis.com': () => json({ models: [{ name: 'models/b', supportedGenerationMethods: ['generateContent'] }, { name: 'models/e', supportedGenerationMethods: ['embedContent'] }] }),
    } });
    assert.deepEqual(r.corpo.modelos, ['b']);
    assert.match(r.corpo.mensagem, /antigo não está na lista/);
    assert.equal(r.gravado('integracao_configs', 'PATCH')[0].teste_ok, true);
  });
  test('chave recusada vira falha registrada, sem vazar a resposta do provedor', async () => {
    for (const [servico, provedor, host, opcoes] of [['ia', 'anthropic', 'anthropic.com'], ['whatsapp', 'meta', 'facebook.com', { numero_id: '12345' }], ['assinatura', 'zapsign', 'zapsign'], ['assinatura', 'clicksign', 'clicksign']]) {
      const r = await chamar(central, { acao: 'testar', servico }, { rotas: { 'integracao_configs?select': config(servico, provedor, opcoes), 'integracao_segredos?select': await cofre(servico), [host]: () => json({ erro: 'detalhe' }, 401) } });
      assert.deepEqual(r.corpo, { ok: false, mensagem: 'Não conectou: a chave foi recusada.' }, provedor);
      assert.equal(r.gravado('integracao_configs', 'PATCH')[0].teste_ok, false);
    }
  });
  test('endereço de IA: só público e https', () => {
    for (const ruim of ['http://a.com', 'https://localhost', 'https://10.0.0.1', 'https://[::1]', 'https://2130706433', 'https://db.internal', 'https://u:p@a.com', 'https://a.com:8443', 'ftp://a.com', '']) assert.throws(() => enderecoSeguro(ruim), ruim);
    assert.equal(enderecoSeguro('https://api.provedor.com/v1/'), 'https://api.provedor.com/v1');
  });
});

describe('transcrição na Central', () => {
  test('lista só os modelos que transcrevem arquivo, no endereço do provedor', async () => {
    const r = await chamar(central, { acao: 'modelos', servico: 'transcricao' }, { rotas: {
      'integracao_configs?select': config('transcricao', 'groq', { modelo: 'whisper-large-v3' }), 'integracao_segredos?select': await cofre('transcricao'),
      'https://api.groq.com/openai/v1/models': () => json({ data: [{ id: 'llama' }, { id: 'whisper-large-v3' }, { id: 'gpt-transcribe' }, { id: 'gpt-live-transcribe' }] }),
    } });
    assert.deepEqual(r.corpo.modelos, ['gpt-transcribe', 'whisper-large-v3']);
    assert.equal(r.gravado('integracao_configs', 'PATCH')[0].teste_ok, true);
  });
  test('sem modelo escolhido, o cartão avisa', () => {
    assert.equal(situacaoDe('transcricao', { chave_final: 'x', opcoes: {} }).texto, 'Falta o modelo');
  });
});

describe('lembrete pelo WhatsApp', () => {
  const conta = `AC${'0'.repeat(32)}`;
  const PROVEDORES = {
    meta: [{ numero_id: '12345', modelo: 'lembrete' }, 'https://graph.facebook.com/v27.0/12345/messages', { messages: [{ id: 'w1' }] }],
    d360: [{ modelo: 'lembrete' }, 'https://waba-v2.360dialog.io/messages', { messages: [{ id: 'w1' }] }],
    twilio: [{ conta, remetente: '+5511999990000', modelo: `HX${'0'.repeat(32)}` }, `https://api.twilio.com/2010-04-01/Accounts/${conta}/Messages.json`, { sid: 'w1' }],
    zapi: [{ instancia: 'INSTANCIA1' }, `https://api.z-api.io/instances/INSTANCIA1/token/${CHAVE}/send-text`, { messageId: 'w1' }],
  };
  const reserva = async (provedor, opcoes) => {
    const cifrado = await guardar((n) => VARS[n], A, 'whatsapp', { chave: CHAVE, chave2: 'cliente' });
    return () => json({ id: 'e1', provedor, opcoes, telefone: '5511988887777', paciente: 'Maria', empresa: 'Clínica', data: '02/01/2027', horario: '09:00', cifrado });
  };
  for (const [provedor, [opcoes, url, ok]] of Object.entries(PROVEDORES)) {
    test(`${provedor}: envia e registra`, async () => {
      const r = await chamar(whatsapp, { acao: 'lembrete', agendamento_id: CON }, { rotas: { 'agendamentos?select': () => json([{ id: CON }]), whatsapp_reservar: await reserva(provedor, opcoes), [new URL(url).hostname]: () => json(ok) } });
      assert.deepEqual([r.status, r.corpo], [200, { ok: true }]);
      const envio = r.chamadas.find((c) => c.url === url);
      const corpo = decodeURIComponent(envio.body.replaceAll('+', ' '));
      for (const v of ['5511988887777', 'Maria', 'Clínica', '09:00']) assert.ok(corpo.includes(v), v);
      assert.deepEqual(r.gravado('whatsapp_concluir', 'POST'), [{ p_envio: 'e1', p_ok: true, p_mensagem: 'w1', p_erro: null }]);
    });
  }
  test('falha do provedor e campo errado ficam registrados', async () => {
    const enviar = async (opcoes, resposta) => chamar(whatsapp, { acao: 'lembrete', agendamento_id: CON }, { rotas: { 'agendamentos?select': () => json([{ id: CON }]), whatsapp_reservar: await reserva('meta', opcoes), 'graph.facebook.com': () => resposta } });
    const recusado = await enviar({ numero_id: '12345', modelo: 'lembrete' }, json({}, 429));
    assert.equal(recusado.status, 502);
    assert.equal(recusado.gravado('whatsapp_concluir', 'POST')[0].p_ok, false);
    const errado = await enviar({ numero_id: '../outro', modelo: 'lembrete' }, json({}));
    assert.equal(errado.status, 400);
    assert.ok(!errado.chamadas.some((c) => c.url.includes('facebook')));
  });
  test('sem permissão ou consulta fora do alcance: não envia', async () => {
    const pedido = { acao: 'lembrete', agendamento_id: CON };
    assert.equal((await chamar(whatsapp, pedido, { rotas: { has_any: () => json(false) } })).status, 403);
    assert.equal((await chamar(whatsapp, pedido)).status, 404);
  });
  test('automático: só com a senha do agendador, e uma falha não para as outras', async () => {
    assert.equal((await chamar(whatsapp, { acao: 'automatico' })).status, 403);
    assert.equal((await chamar(whatsapp, { acao: 'automatico' }, { cabecalhos: { 'x-agendador': '' }, vars: { INTEGRACOES_AGENDADOR: '' } })).status, 403);
    let n = 0;
    const r = await chamar(whatsapp, { acao: 'automatico' }, { cabecalhos: { 'x-agendador': 'relogio' }, rotas: {
      whatsapp_pendentes: () => json([{ clinica: A, agendamento: CON }, { clinica: A, agendamento: CON }]),
      whatsapp_reservar: await reserva('meta', PROVEDORES.meta[0]), 'graph.facebook.com': () => { n += 1; return n === 1 ? json({}, 500) : json(PROVEDORES.meta[2]); },
    } });
    assert.deepEqual(r.corpo, { enviados: 1, falhas: 1 });
    assert.ok(!r.logs.includes('5511') && !r.logs.includes(CHAVE));
  });
});

describe('telas', () => {
  test('formulário vai e volta sem perder "sem limite"', () => {
    const linha = paraConfig('ia', { provedor: 'openai', modelo: ' m ', url_base: null, limite_mes: null, limite_usuario_mes: null, limite_resposta: 16000 });
    assert.deepEqual(linha, { servico: 'ia', provedor: 'openai', opcoes: { modelo: 'm' }, limite_mes: null, limite_usuario_mes: null, limite_resposta: 16000 });
    assert.equal(paraFormulario(linha).limite_mes, '');
    assert.equal(paraFormulario(linha).modelo, 'm');
    assert.ok(camposDoServico('whatsapp').find((c) => c.nome === 'conta').quando({ provedor: 'twilio' }));
  });
  test('situação e uso do limite', () => {
    assert.equal(situacaoDe('ia', null).texto, 'Não configurado');
    assert.equal(situacaoDe('ia', { chave_final: 'x', opcoes: {} }).texto, 'Falta o modelo');
    assert.deepEqual([usoDoLimite(79, 100).cor, usoDoLimite(80, 100).cor, usoDoLimite(100, 100).cor, usoDoLimite(5, null).parte], ['verde', 'amarelo', 'vermelho', null]);
  });
  test('demonstração não ativa e confere o limite', () => {
    assert.throws(() => regrasDaConfig({ servico: 'ia', ativo: true, limite_resposta: 1000 }, {}), /demonstração/);
    assert.throws(() => regrasDaConfig({ servico: 'ia', limite_mes: 1000, limite_resposta: 1000 }, null), /maior/);
    regrasDaConfig({ servico: 'ia', limite_resposta: 1000 }, null);
  });
});
