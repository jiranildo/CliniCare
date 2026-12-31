/** Função de IA (sem rede), mascaramento de dados e regras de arquivos. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { guardar } from '../../supabase/functions/_shared/cofre.ts';
import { tratar } from '../../supabase/functions/gerar-relatorio/tratar.ts';
import { criarMascara, escaparHtml, idadeEmAnos } from '../../src/lib/ia-privacidade.js';
import { caminhoNoBucket, linkDireto, montarCaminho, validarArquivo } from '../../src/lib/arquivos.js';

const PAC = '00000000-0000-0000-0000-000000000101';
const CLINICA = '00000000-0000-0000-0000-00000000000a';
const MESTRA = 'chave-mestra-de-teste';
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status });
const respostas = {
  gemini: (texto, fim = 'STOP') => ({ usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 20, thoughtsTokenCount: 5 }, candidates: [{ finishReason: fim, content: { parts: [{ text: 'pensando', thought: true }, { text: texto }] } }] }),
  anthropic: (texto, fim = 'end_turn') => ({ usage: { input_tokens: 40, cache_read_input_tokens: 10, output_tokens: 25 }, stop_reason: fim, content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: texto }] }),
  openai: (texto, fim = 'stop') => ({ usage: { prompt_tokens: 50, completion_tokens: 25 }, choices: [{ finish_reason: fim, message: { content: texto } }] }),
};
respostas.compativel = respostas.openai;
const FORA = /anthropic\.com|openai\.com|googleapis|ia\.exemplo\.com/;

async function chamar({ corpo = { prompt: 'texto', paciente_id: PAC }, cabecalhos = { Authorization: 'Bearer t', apikey: 'pub' }, metodo = 'POST', env = {}, permissao = json(true), pacientes = json([{ id: PAC }]), auditoria = json(null, 201),
  provedor = 'anthropic', opcoes = {}, reserva, dona = CLINICA, ia = () => json(respostas[provedor]('Relatório')) } = {}) {
  const chamadas = [];
  const variaveis = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'servico', INTEGRACOES_CHAVE: MESTRA, ...env };
  const cifrado = await guardar(() => MESTRA, dona, 'ia', { chave: 'segredo-da-empresa' });
  const erroOriginal = console.error;
  const logs = [];
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const r = await tratar(
      new Request('https://f', { method: metodo, headers: cabecalhos, body: metodo === 'POST' ? JSON.stringify(corpo) : undefined }),
      {
        env: (n) => variaveis[n],
        buscar: async (url, init = {}) => {
          chamadas.push({ url, ...init, corpo: init.body && JSON.parse(init.body) });
          if (url.endsWith('current_user_has_permission')) return permissao;
          if (url.endsWith('clinica_atual')) return json(CLINICA);
          if (url.endsWith('/auth/v1/user')) return json({ id: 'u1' });
          if (url.endsWith('ia_reservar')) return reserva || json({ id: 'uso1', provedor, opcoes: { modelo: 'modelo-x', ...opcoes }, limite_resposta: 9000, cifrado });
          if (url.endsWith('ia_concluir')) return new Response(null, { status: 204 });
          if (url.includes('/pacientes?')) return pacientes;
          if (url.includes('/audit_logs')) return auditoria;
          return ia();
        },
      }
    );
    const texto = await r.text();
    return {
      status: r.status, corpo: texto.startsWith('{') ? JSON.parse(texto) : texto, chamadas, logs,
      ia: chamadas.filter((c) => FORA.test(c.url)), concluir: chamadas.filter((c) => c.url.endsWith('ia_concluir')).map((c) => c.corpo),
    };
  } finally {
    console.error = erroOriginal;
  }
}

describe('função gerar-relatorio', () => {
  const FORMATOS = {
    anthropic: ['https://api.anthropic.com/v1/messages', 'x-api-key', 'segredo-da-empresa', (c) => [c.model, c.max_tokens, c.messages.length]],
    openai: ['https://api.openai.com/v1/chat/completions', 'Authorization', 'Bearer segredo-da-empresa', (c) => [c.model, c.max_completion_tokens, 1]],
    compativel: ['https://ia.exemplo.com/v1/chat/completions', 'Authorization', 'Bearer segredo-da-empresa', (c) => [c.model, c.max_tokens, 1]],
  };
  for (const [provedor, [url, cabecalho, valor, resumo]] of Object.entries(FORMATOS)) {
    test(`${provedor}: gera com a chave da empresa e anota os tokens reais`, async () => {
      const r = await chamar({ provedor, opcoes: { url_base: 'https://ia.exemplo.com/v1/' } });
      assert.deepEqual([r.status, r.corpo], [200, { texto: 'Relatório' }]);
      assert.equal(r.ia[0].url, url);
      assert.equal(r.ia[0].headers[cabecalho], valor);
      assert.equal(r.ia[0].redirect, 'manual');
      assert.deepEqual(resumo(r.ia[0].corpo), ['modelo-x', 9000, 1]);
      assert.deepEqual(r.concluir, [{ p_uso: 'uso1', p_ok: true, p_entrada: 50, p_saida: 25 }]);
    });
  }
  test('gemini: a chave vai no cabeçalho, e o raciocínio conta como saída', async () => {
    const r = await chamar({ provedor: 'gemini' });
    assert.equal(r.corpo.texto, 'Relatório');
    assert.equal(r.ia[0].headers['x-goog-api-key'], 'segredo-da-empresa');
    assert.ok(!r.ia[0].url.includes('segredo'));
    assert.equal(r.concluir[0].p_saida, 25);
  });
  test('permissão, paciente e auditoria usam o token do usuário; só a reserva usa a service role', async () => {
    const r = await chamar();
    for (const c of r.chamadas.filter((x) => /has_permission|pacientes|audit_logs|clinica_atual/.test(x.url))) assert.equal(c.headers.Authorization, 'Bearer t');
    for (const c of r.chamadas.filter((x) => /ia_reservar|ia_concluir/.test(x.url))) assert.equal(c.headers.Authorization, 'Bearer servico');
    const ordem = r.chamadas.map((c) => c.url);
    assert.ok(ordem.findIndex((u) => u.includes('audit_logs')) < ordem.findIndex((u) => FORA.test(u)));
  });
  const recusaDoBanco = (hint, message) => json({ code: 'P0001', message, hint }, 400);
  const casos = {
    'sem login': [401, { cabecalhos: {} }],
    'sessão vencida': [401, { permissao: json({}, 401) }],
    'sem permissão de IA': [403, { permissao: json(false) }],
    'paciente sem acesso': [403, { pacientes: json([]) }],
    'IA desligada': [409, { reserva: recusaDoBanco('desligada', 'A IA não está ativa') }],
    'limite de tokens atingido': [429, { reserva: recusaDoBanco('limite', 'Passa do limite') }],
    'auditoria indisponível': [500, { auditoria: json({}, 500) }],
    'cofre não configurado': [503, { env: { INTEGRACOES_CHAVE: undefined } }],
    'chave de outra empresa': [409, { dona: 'outra' }],
    'endereço interno': [400, { provedor: 'compativel', opcoes: { url_base: 'https://169.254.169.254/v1' } }],
    'texto vazio': [400, { corpo: { prompt: ' ', paciente_id: PAC } }],
    'paciente inválido': [400, { corpo: { prompt: 'x', paciente_id: 'x&select=*' } }],
    'texto grande demais': [413, { corpo: { prompt: 'x'.repeat(200_001), paciente_id: PAC } }],
    'método errado': [405, { metodo: 'GET' }],
  };
  for (const [nome, [status, opcoes]] of Object.entries(casos)) {
    test(`${nome}: recusa sem enviar nada à IA`, async () => {
      const r = await chamar(opcoes);
      assert.equal(r.status, status, JSON.stringify(r.corpo));
      assert.equal(r.ia.length, 0);
      // Tokens separados são devolvidos quando nada foi enviado.
      if (r.chamadas.some((c) => c.url.endsWith('ia_reservar')) && !opcoes.reserva) assert.deepEqual(r.concluir.map((c) => [c.p_ok, c.p_entrada]), [[false, 0]]);
    });
  }
  const falhas = {
    'cortada cobra o que gastou': [() => json(respostas.anthropic('parcial', 'max_tokens')), [[false, 50, 25]]],
    'recusada pelo modelo': [() => json(respostas.anthropic('', 'refusal')), [[false, 50, 25]]],
    'com erro devolve os tokens': [() => json({ error: { message: 'detalhe interno' } }, 500), [[false, 0, 0]]],
    'sem resposta mantém a reserva': [() => { throw new Error('rede interna'); }, []],
  };
  for (const [nome, [ia, gasto]] of Object.entries(falhas)) {
    test(`resposta ${nome}, sem vazar detalhes`, async () => {
      const r = await chamar({ ia, corpo: { prompt: 'dado sigiloso', paciente_id: PAC } });
      assert.equal(r.status, 502);
      assert.deepEqual(r.concluir.map((c) => [c.p_ok, c.p_entrada, c.p_saida]), gasto);
      assert.deepEqual(Object.keys(r.corpo), ['erro']);
      assert.ok(!/sigiloso|segredo/.test(r.logs.join()) && !JSON.stringify(r.corpo).includes('intern'));
    });
  }
  test('preflight do navegador', async () => assert.equal((await chamar({ metodo: 'OPTIONS' })).status, 200));
});

describe('mascaramento', () => {
  const m = criarMascara({ nome_completo: 'João da Costa Lima', nome_responsavel_legal: 'Márcia Lima', endereco: 'Rua A, 10', cpf: '123.456.789-00' });
  test('oculta dados pessoais e restaura os nomes', () => {
    const oculto = m.ocultar('JOÃO DA COSTA LIMA, CPF 123.456.789-00 ou 12345678900, tel (81) 98765-4321, joao@x.com.br, Rua A, 10, 50000-000. Mãe: Márcia Lima.');
    assert.equal(oculto, '[PACIENTE], CPF [CPF] ou [CPF], tel [TELEFONE], [EMAIL], [ENDERECO], [CEP]. Mãe: [RESPONSAVEL_LEGAL].');
    assert.equal(m.restaurar('[PACIENTE] e [RESPONSAVEL_LEGAL]'), 'João da Costa Lima e Márcia Lima');
  });
  test('oculta o primeiro nome sem estragar o texto clínico', () => {
    assert.equal(m.ocultar('João relatou dor na costa. PA 120/80, 36,5 °C, 20/10/2026.'), '[PACIENTE] relatou dor na costa. PA 120/80, 36,5 °C, 20/10/2026.');
  });
  test('funciona com cadastro incompleto', () => assert.equal(criarMascara().ocultar('texto'), 'texto'));
  test('idade respeita o aniversário', () => {
    assert.equal(idadeEmAnos('2000-12-31', new Date(2026, 11, 30)), 25);
    assert.equal(idadeEmAnos('2000-12-30', new Date(2026, 11, 30)), 26);
    assert.equal(idadeEmAnos(null), null);
  });
  test('escapa HTML', () => assert.equal(escaparHtml('<img onerror="x">'), '&lt;img onerror=&quot;x&quot;&gt;'));
});

describe('arquivos', () => {
  test('caminho não revela o nome original', () => {
    assert.match(montarCaminho('p1', 'prontuario', { name: 'Laudo João.PDF' }), /^pacientes\/p1\/prontuario\/[0-9a-f-]{36}\.pdf$/);
  });
  test('reconhece caminhos novos, links antigos e links externos', () => {
    assert.equal(caminhoNoBucket('pacientes/a/foto/b.png'), 'pacientes/a/foto/b.png');
    assert.equal(caminhoNoBucket('https://x.supabase.co/storage/v1/object/public/uploads/1_a%20b.png'), '1_a b.png');
    assert.equal(caminhoNoBucket('https://site.com/a.png'), null);
    assert.equal(linkDireto('javascript:alert(1)'), null);
    assert.equal(linkDireto('blob:http://x/1'), 'blob:http://x/1');
  });
  test('recusa tipo perigoso e arquivo grande', () => {
    assert.throws(() => validarArquivo({ name: 'a.svg', type: 'image/svg+xml', size: 1 }, 'foto'));
    assert.throws(() => validarArquivo({ name: 'a.html', type: 'text/html', size: 1 }, 'prontuario'));
    assert.throws(() => validarArquivo({ name: 'a.png', type: 'image/png', size: 6e6 }, 'foto'));
    validarArquivo({ name: 'a.pdf', type: 'application/pdf', size: 6e6 }, 'prontuario');
  });
});
