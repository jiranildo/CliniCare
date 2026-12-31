/** Função de IA (sem rede), mascaramento de dados e regras de arquivos. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { tratar } from '../../supabase/functions/gerar-relatorio/tratar.ts';
import { criarMascara, escaparHtml, idadeEmAnos } from '../../src/lib/ia-privacidade.js';
import { caminhoNoBucket, linkDireto, montarCaminho, validarArquivo } from '../../src/lib/arquivos.js';

const PAC = '00000000-0000-0000-0000-000000000101';
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status });
const resposta = (texto, finishReason = 'STOP') => ({ candidates: [{ finishReason, content: { parts: [{ text: 'pensando', thought: true }, { text: texto }] } }] });

async function chamar({ corpo = { prompt: 'texto', paciente_id: PAC }, cabecalhos = { Authorization: 'Bearer t', apikey: 'pub' }, metodo = 'POST', env = {}, permissao = json(true), pacientes = json([{ id: PAC }]), auditoria = json(null, 201), ia = json(resposta('Relatório')) } = {}) {
  const chamadas = [];
  const variaveis = { SUPABASE_URL: 'https://db', GEMINI_API_KEY: 'segredo', ...env };
  const erroOriginal = console.error;
  const logs = [];
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const r = await tratar(
      new Request('https://f', { method: metodo, headers: cabecalhos, body: metodo === 'POST' ? JSON.stringify(corpo) : undefined }),
      {
        env: (n) => variaveis[n],
        buscar: async (url, init = {}) => {
          chamadas.push({ url, ...init });
          if (url.includes('/rpc/')) return permissao;
          if (url.includes('/pacientes?')) return pacientes;
          if (url.includes('/audit_logs')) return auditoria;
          return ia;
        },
      }
    );
    const texto = await r.text();
    return { status: r.status, corpo: texto.startsWith('{') ? JSON.parse(texto) : texto, chamadas, logs, ia: chamadas.filter((c) => c.url.includes('googleapis')) };
  } finally {
    console.error = erroOriginal;
  }
}

describe('função gerar-relatorio', () => {
  test('gera, usando o token do usuário no banco e a chave só no provedor', async () => {
    const r = await chamar();
    assert.deepEqual([r.status, r.corpo], [200, { texto: 'Relatório' }]);
    const [perm, pac, aud, ia] = r.chamadas;
    for (const c of [perm, pac, aud]) assert.equal(c.headers.Authorization, 'Bearer t');
    assert.match(aud.url, /audit_logs/);
    assert.equal(ia.headers['x-goog-api-key'], 'segredo');
    assert.ok(!ia.url.includes('segredo') && !ia.headers.Authorization);
  });
  const casos = {
    'sem login': [401, { cabecalhos: {} }],
    'sessão vencida': [401, { permissao: json({}, 401) }],
    'sem permissão de IA': [403, { permissao: json(false) }],
    'paciente sem acesso': [403, { pacientes: json([]) }],
    'auditoria indisponível': [500, { auditoria: json({}, 500) }],
    'chave não configurada': [503, { env: { GEMINI_API_KEY: undefined } }],
    'texto vazio': [400, { corpo: { prompt: ' ', paciente_id: PAC } }],
    'paciente inválido': [400, { corpo: { prompt: 'x', paciente_id: 'x&select=*' } }],
    'texto grande demais': [413, { corpo: { prompt: 'x'.repeat(200_001), paciente_id: PAC } }],
    'método errado': [405, { metodo: 'GET' }],
  };
  for (const [nome, [status, opcoes]] of Object.entries(casos)) {
    test(`${nome}: recusa sem enviar nada à IA`, async () => {
      const r = await chamar(opcoes);
      assert.equal(r.status, status);
      assert.equal(r.ia.length, 0);
    });
  }
  for (const [nome, ia] of [['cortada', json(resposta('parcial', 'MAX_TOKENS'))], ['bloqueada', json({ promptFeedback: { blockReason: 'SAFETY' } })], ['com erro', json({ error: { message: 'detalhe interno' } }, 500)]]) {
    test(`resposta ${nome} vira erro, sem vazar detalhes`, async () => {
      const r = await chamar({ ia, corpo: { prompt: 'dado sigiloso', paciente_id: PAC } });
      assert.equal(r.status, 502);
      assert.deepEqual(Object.keys(r.corpo), ['erro']);
      assert.ok(!r.logs.join().includes('sigiloso') && !JSON.stringify(r.corpo).includes('interno'));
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
