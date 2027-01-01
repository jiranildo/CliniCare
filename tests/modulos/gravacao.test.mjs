/** Gravação sem rede nem microfone: gravador, função transcrever e regras do texto organizado. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { guardar } from '../../supabase/functions/_shared/cofre.ts';
import { tratar } from '../../supabase/functions/transcrever/tratar.ts';
import { criarGravador } from '../../src/lib/gravador.js';
import { aplicarRascunho, autorizacaoVale, camposDaAutorizacao, gravacoesDoAtendimento, lerRascunho, menorDeIdade, pedidoDeRascunho, tempo } from '../../src/lib/modulos/gravacao.js';

const ARQ = '00000000-0000-0000-0000-000000000301';
const CLINICA = '00000000-0000-0000-0000-00000000000a';
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status });
const espera = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });

async function chamar({ arquivo = ARQ, segundos = '300', audio = new Blob(['a'.repeat(1000)], { type: 'audio/webm;codecs=opus' }), cabecalhos = { Authorization: 'Bearer t' }, permissao = true, visiveis = [{ id: ARQ }],
  provedor = 'openai', modelo = 'gpt-transcribe', url_base: urlBase, primeiro = true, reserva, auditoria = json(null, 201), guardou = () => new Response(null, { status: 204 }), resposta = () => json({ text: ' Olá. ' }) } = {}) {
  const dados = new FormData();
  Object.entries({ arquivo_id: arquivo, segundos }).forEach(([c, v]) => dados.append(c, v));
  if (audio) dados.append('audio', audio, 'trecho');
  const cifrado = await guardar(() => 'mestra', CLINICA, 'transcricao', { chave: 'segredo' });
  const chamadas = []; const logs = [];
  const original = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const r = await tratar(new Request('https://f', { method: 'POST', headers: cabecalhos, body: dados }), {
      env: (n) => ({ SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'servico', INTEGRACOES_CHAVE: 'mestra' })[n],
      buscar: async (url, init = {}) => {
        chamadas.push({ url, ...init });
        if (url.endsWith('has_permission')) return json(permissao);
        if (url.endsWith('clinica_atual')) return json(CLINICA);
        if (url.endsWith('/user')) return json({ id: 'u1' });
        if (url.includes('paciente_arquivos')) return json(visiveis);
        if (url.endsWith('transcricao_reservar')) return reserva || json({ id: 'uso', provedor, opcoes: { modelo, url_base: urlBase }, paciente_id: 'p1', primeiro, cifrado });
        if (url.endsWith('transcricao_concluir')) return guardou();
        if (url.includes('audit_logs')) return auditoria;
        return resposta();
      },
    });
    const de = (t) => chamadas.filter((c) => c.url.includes(t));
    return { status: r.status, corpo: await r.json(), logs: logs.join(), de, fora: chamadas.filter((c) => !c.url.startsWith('https://db')), concluir: de('transcricao_concluir').map((c) => JSON.parse(c.body).p_ok), textos: de('transcricao_concluir').map((c) => JSON.parse(c.body).p_texto) };
  } finally {
    console.error = original;
  }
}

describe('função transcrever', () => {
  test('envia o áudio com a chave da empresa, guarda e devolve o texto', async () => {
    for (const [provedor, modelo, url, idioma, outro] of [['openai', 'gpt-transcribe', 'https://api.openai.com/v1', 'languages[]', 'language'], ['groq', 'whisper-large-v3', 'https://api.groq.com/openai/v1', 'language', 'languages[]'], ['compativel', 'x', 'https://ia.exemplo.com/v1', 'language', 'languages[]']]) {
      const r = await chamar({ provedor, modelo, url_base: 'https://ia.exemplo.com/v1' });
      assert.deepEqual([r.status, r.corpo, r.concluir, r.textos], [200, { texto: 'Olá.' }, [true], ['Olá.']]);
      const [c] = r.fora;
      assert.equal(c.url, `${url}/audio/transcriptions`);
      assert.deepEqual([c.headers.Authorization, c.redirect, c.body.get('model'), c.body.get(idioma), c.body.get(outro), c.body.get('file').name], ['Bearer segredo', 'manual', modelo, 'pt', null, 'trecho.webm']);
    }
  });
  test('silêncio é resposta válida', async () => assert.deepEqual((await chamar({ resposta: () => json({ text: '' }) })).corpo, { texto: '' }));
  test('nada sai sem login, permissão, acesso, autorização ou auditoria', async () => {
    const casos = [[{ cabecalhos: {} }, 401], [{ permissao: false }, 403], [{ visiveis: [] }, 403], [{ reserva: json({ code: 'P0001', message: 'Não há autorização' }, 400) }, 409],
      [{ reserva: json({ code: 'P0001', message: 'Limite', hint: 'limite' }, 400) }, 429], [{ auditoria: json({}, 500) }, 500]];
    for (const [caso, status] of casos) {
      const r = await chamar(caso);
      assert.deepEqual([r.status, r.fora.length], [status, 0]);
    }
  });
  test('recusa pedido malformado', async () => {
    for (const caso of [{ arquivo: 'x&id=eq.1' }, { audio: null }, { audio: new Blob(['x'], { type: 'text/html' }) }, { segundos: '0' }, { segundos: '1261' }, { segundos: 'x' }]) assert.equal((await chamar(caso)).status, 400);
  });
  test('texto não guardado: tenta de novo e, se falhar, avisa', async () => {
    let vez = 0;
    const segunda = await chamar({ guardou: () => (vez++ ? new Response(null, { status: 204 }) : json({}, 500)) });
    assert.deepEqual([segunda.status, segunda.concluir], [200, [true, true]]);
    const nunca = await chamar({ guardou: () => json({}, 500) });
    assert.deepEqual([nunca.status, /não foi guardado/.test(nunca.corpo.erro)], [502, true]);
  });
  test('registra na auditoria só a primeira tentativa, sem conteúdo', async () => {
    assert.equal((await chamar()).de('audit_logs').length, 1);
    assert.equal((await chamar({ primeiro: false })).de('audit_logs').length, 0);
  });
  test('tempo informado a menos não escapa do limite', async () => {
    const r = await chamar({ segundos: '1', audio: new Blob(['a'.repeat(400_000)], { type: 'audio/mp4' }) });
    assert.equal(JSON.parse(r.de('transcricao_reservar')[0].body).p_segundos, 20);
  });
  test('recusa do provedor não conta; sem resposta, conta. Nada do conteúdo vai para o log', async () => {
    const recusado = await chamar({ resposta: () => json({ error: 'conteúdo' }, 401) });
    assert.deepEqual([recusado.status, recusado.concluir], [502, [false]]);
    assert.match(recusado.corpo.erro, /a chave foi recusada/);
    assert.ok(!recusado.logs.includes('conteúdo'));
    const mudo = await chamar({ resposta: () => { throw new Error('rede'); } });
    assert.deepEqual([mudo.status, mudo.concluir], [502, []]);
  });
});

/** MediaRecorder de mentira: entrega um pedaço ao parar. */
class Falso {
  static isTypeSupported = (t) => t.startsWith('audio/webm');
  constructor(fluxo, { mimeType }) { Object.assign(this, { mimeType, state: 'inactive' }); Falso.todos.push(this); }
  start() { this.state = 'recording'; }
  pause() { this.state = 'paused'; }
  resume() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; setTimeout(() => { this.ondataavailable({ data: new Blob(['x']) }); this.onstop(); }, 1); }
}
function montar(t, enviar) {
  Falso.todos = [];
  const pista = { parada: false, stop() { this.parada = true; } };
  const enviados = [];
  const g = criarGravador({ trecho: 3000, Gravador: Falso, midia: async () => ({ getTracks: () => [pista] }), enviar: enviar || (async (x) => { enviados.push(x.segundos); }) });
  let agora = 1_000_000;
  t.mock.method(Date, 'now', () => agora);
  t.after(() => g.parar());
  return { g, pista, enviados, passar: (ms) => { agora += ms; } };
}

describe('gravador', () => {
  test('troca de trecho sozinho, envia na ordem e solta o microfone', async (t) => {
    const { g, pista, enviados, passar } = montar(t);
    await g.iniciar();
    passar(3000);
    await espera(1100);
    assert.deepEqual([Falso.todos.length, enviados, g.estado().gravando], [2, [3], true]);
    passar(2000);
    g.parar();
    assert.equal(g.parado(), false);
    await espera(20);
    assert.deepEqual([enviados, pista.parada, g.parado(), g.estado().segundos], [[3, 2], true, true, 5]);
  });
  test('o tempo em pausa não conta, nem quando para pausado', async (t) => {
    const { g, enviados, passar } = montar(t);
    await g.iniciar(); passar(1000); g.pausar(); passar(60_000); g.continuar(); passar(1000); g.pausar();
    assert.deepEqual([g.estado().pausado, Falso.todos[0].state], [true, 'paused']);
    passar(60_000); g.parar(); await espera(20);
    assert.deepEqual([enviados, g.estado().segundos, g.estado().pausado, g.parado()], [[2], 2, false, true]);
    await g.iniciar({ novo: true }); passar(4000); g.parar(); await espera(20);
    assert.deepEqual([enviados, g.estado().segundos], [[2, 4], 4]);
  });
  test('falha guarda o trecho e espera a pessoa decidir', async (t) => {
    let falhar = true; const ok = [];
    const { g, passar } = montar(t, async (x) => { if (falhar) throw new Error('sem rede'); ok.push(x.segundos); });
    await g.iniciar(); passar(2000); g.parar(); await espera(20);
    assert.deepEqual([g.estado().erro, g.estado().pendentes, g.parado()], ['sem rede', 1, false]);
    falhar = false;
    await g.tentarDeNovo();
    assert.deepEqual([ok, g.estado().erro, g.parado()], [[2], '', true]);
  });
  test('autorização retirada: nem o último trecho é enviado', async (t) => {
    const { g, enviados, passar, pista } = montar(t);
    await g.iniciar(); passar(2000); g.descartar(); await espera(20);
    assert.deepEqual([enviados, g.parado(), pista.parada], [[], true, true]);
  });
  test('sair da tela com o pedido de permissão aberto não grava', async (t) => {
    const { g, pista } = montar(t);
    const pedido = g.iniciar(); g.parar(); await pedido;
    assert.deepEqual([g.estado().gravando, pista.parada, Falso.todos.length], [false, true, 0]);
  });
  test('microfone desligado ou gravador interrompido: para, avisa e aproveita o que gravou', async (t) => {
    for (const interromper of [(pista) => pista.onended(), () => Falso.todos[0].stop()]) {
      const { g, pista, enviados, passar } = montar(t);
      await g.iniciar(); passar(2000); interromper(pista); await espera(20);
      assert.deepEqual([g.estado().gravando, enviados, g.parado()], [false, [2], true]);
      assert.ok(g.estado().aviso);
      t.mock.restoreAll();
    }
  });
});

describe('autorização e rascunho', () => {
  test('menor de idade: só o responsável autoriza', () => {
    const hoje = new Date(2026, 11, 31);
    assert.deepEqual([menorDeIdade({ data_nascimento: '2009-01-01' }, hoje), menorDeIdade({ data_nascimento: '2008-12-31' }, hoje), menorDeIdade({}, hoje)], [true, false, false]);
    assert.deepEqual(camposDaAutorizacao({ data_nascimento: `${new Date().getFullYear() - 5}-01-01` })[0].opcoes.map((o) => o.valor), ['responsavel']);
  });
  test('autorização vale 12 horas e cai se for retirada', () => {
    const g = { autorizado_em: '2026-12-31T10:00:00Z' };
    const em = (h) => Date.parse(`2026-12-31T${h}:00:00Z`);
    assert.deepEqual([autorizacaoVale(g, em('21')), autorizacaoVale(g, em('22')), autorizacaoVale({ ...g, retirada_em: 'x' }, em('11')), autorizacaoVale(null)], [true, false, false, false]);
  });
  test('lê as quatro partes, com ou sem enfeites', () => {
    const esperado = { queixa: 'Troca de fonemas', evolucao: 'Treinou /r/.\nBoa adesão.', conduta: 'Exercícios em casa', conferir: ['Quem citou a escola?'] };
    assert.deepEqual(lerRascunho('QUEIXA\nTroca de fonemas\nEVOLUÇÃO\nTreinou /r/.\nBoa adesão.\nCONDUTA\nExercícios em casa\nCONFERIR\n- Quem citou a escola?'), esperado);
    assert.deepEqual(lerRascunho('**QUEIXA:** Troca de fonemas\n\n## EVOLUÇÃO\nTreinou /r/.\nBoa adesão.\n**CONDUTA**\nExercícios em casa\nCONFERIR:\nQuem citou a escola?'), esperado);
    assert.deepEqual(lerRascunho('CONFERIR\nNada a conferir.').conferir, []);
  });
  test('resposta sem títulos não se perde, e frase que começa com a palavra não vira título', () => {
    assert.equal(lerRascunho('Texto solto.\nConduta verbal adequada.').evolucao, 'Texto solto.\nConduta verbal adequada.');
  });
  test('o texto organizado troca o anterior, sem trocar a queixa nem apagar com vazio', () => {
    const { ia_em: em, ...novo } = aplicarRascunho({ queixa: 'minha', evolucao: 'A', conduta: 'C', x: 1 }, { queixa: 'nova', evolucao: 'B', conduta: null });
    assert.deepEqual(novo, { queixa: 'minha', evolucao: 'B', conduta: 'C', x: 1 });
    assert.ok(em);
    assert.deepEqual([aplicarRascunho({ queixa: '', ia_em: 'antes' }, { queixa: 'nova' }).queixa, aplicarRascunho({ ia_em: 'antes' }, {}).ia_em], ['nova', 'antes']);
  });
  test('o pedido leva as anotações e a conversa, e proíbe inventar', () => {
    assert.match(pedidoDeRascunho({ descricao: 'ANOTEI', conduta: 'CASA', conversa: 'FALA' }), /Use só o que está abaixo[\s\S]*ANOTEI[\s\S]*CASA[\s\S]*FALA/);
    assert.doesNotMatch(pedidoDeRascunho({ descricao: 'ANOTEI' }), /[Cc]onversa da sessão|undefined/);
  });
  test('gravações do atendimento, na ordem em que foram feitas', () => {
    const l = [{ id: 3, origem: 'relato', evolucao_id: 'e', created_at: '3' }, { id: 1, origem: 'conversa', evolucao_id: 'e', created_at: '1' }, { id: 2, evolucao_id: 'e' }, { id: 4, origem: 'relato', evolucao_id: null }];
    assert.deepEqual([gravacoesDoAtendimento(l, 'e').map((x) => x.id), gravacoesDoAtendimento(l, undefined)], [[1, 3], []]);
  });
  test('tempo', () => assert.deepEqual([tempo(65), tempo(3725)], ['01:05', '1:02:05']));
});
