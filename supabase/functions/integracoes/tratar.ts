/** Central de Integração: guarda a chave do provedor, testa a conexão e lista os modelos de IA. A chave nunca volta ao navegador. */
import { abrir, guardar } from '../_shared/cofre.ts';
import { atender, conectar, ErroProvedor, Falha, pedir } from '../_shared/http.ts';
import { listarModelos } from '../_shared/ia.ts';
import { modelosDeTranscricao } from '../_shared/transcricao.ts';
import { testarWhatsApp } from '../_shared/whatsapp.ts';

const SERVICOS = ['ia', 'transcricao', 'whatsapp', 'assinatura'];
/** Serviços em que se escolhe o modelo. Listar não gasta, por isso também serve de teste. */
const COM_MODELOS = { ia: listarModelos, transcricao: modelosDeTranscricao };
const chaveValida = (v) => typeof v === 'string' && /^[\x21-\x7e]{8,4000}$/.test(v);

/** Consultas simples, que não criam documento. */
const ASSINATURA = {
  zapsign: (chave) => ['https://api.zapsign.com.br/api/v1/docs/?page=1', { Authorization: `Bearer ${chave}` }],
  clicksign: (chave) => ['https://app.clicksign.com/api/v3/envelopes', { Authorization: chave, Accept: 'application/vnd.api+json', 'Content-Type': 'application/vnd.api+json' }],
};

export const tratar = (req, { env, buscar = fetch }) => atender(req, 'integracoes', async ({ acao, servico, chave, chave2 }) => {
  if (!SERVICOS.includes(servico)) throw new Falha(400, 'Pedido inválido.');
  const { usuario, interno, rpc } = conectar(req, env, buscar);
  if ((await rpc('current_user_has_permission', { perm: 'integracoes.manage' })) !== true) throw new Falha(403, 'Seu perfil não pode alterar as integrações.');
  // Pela RLS de quem pediu: só vem a configuração da empresa em uso.
  const [config] = await usuario(`integracao_configs?select=id,clinica_id,provedor,opcoes&servico=eq.${servico}`);
  if (!config) throw new Falha(404, 'Escolha o provedor antes.');
  const atualizar = (corpo) => interno(`integracao_configs?id=eq.${config.id}`, { method: 'PATCH', corpo, prefer: 'return=minimal' });

  if (acao === 'salvar_chave') {
    const limpa = typeof chave === 'string' ? chave.trim() : chave;
    const outra = typeof chave2 === 'string' ? chave2.trim() : '';
    if (!chaveValida(limpa) || (outra && !chaveValida(outra))) throw new Falha(400, 'A chave parece incompleta. Copie-a de novo do site do provedor.');
    const cifrado = await guardar(env, config.clinica_id, servico, { chave: limpa, chave2: outra });
    await interno('integracao_segredos?on_conflict=config_id', {
      method: 'POST', corpo: { clinica_id: config.clinica_id, config_id: config.id, cifrado }, prefer: 'resolution=merge-duplicates,return=minimal',
    });
    await atualizar({ chave_final: limpa.slice(-4), chave_em: new Date().toISOString(), testado_em: null, teste_ok: null, teste_mensagem: null });
    return { ok: true };
  }
  if (acao === 'remover_chave') {
    await atualizar({ ativo: false, chave_final: null, chave_em: null, testado_em: null, teste_ok: null, teste_mensagem: null });
    await interno(`integracao_segredos?config_id=eq.${config.id}`, { method: 'DELETE', prefer: 'return=minimal' });
    return { ok: true };
  }
  if (!['testar', 'modelos'].includes(acao) || (acao === 'modelos' && !COM_MODELOS[servico])) throw new Falha(400, 'Pedido inválido.');

  const [segredo] = await interno(`integracao_segredos?select=cifrado&config_id=eq.${config.id}`);
  const segredos = await abrir(env, config.clinica_id, servico, segredo?.cifrado);
  const { provedor, opcoes } = config;
  try {
    let mensagem;
    let modelos;
    if (COM_MODELOS[servico]) {
      modelos = await COM_MODELOS[servico]({ provedor, chave: segredos.chave, urlBase: opcoes.url_base, buscar });
      mensagem = `Chave aceita. ${modelos.length} modelos disponíveis.`;
      if (opcoes.modelo && !modelos.includes(opcoes.modelo)) mensagem += ` O modelo ${opcoes.modelo} não está na lista: confira o nome.`;
    } else if (servico === 'whatsapp') {
      mensagem = await testarWhatsApp({ provedor, opcoes, segredos, buscar });
    } else {
      if (!Object.hasOwn(ASSINATURA, provedor)) throw new Falha(409, 'Ainda não há teste para este provedor.');
      const [url, headers] = ASSINATURA[provedor](segredos.chave);
      await pedir(buscar, url, { headers });
      mensagem = 'Chave aceita.';
    }
    await atualizar({ testado_em: new Date().toISOString(), teste_ok: true, teste_mensagem: mensagem });
    return { ok: true, mensagem, modelos };
  } catch (e) {
    if (!(e instanceof ErroProvedor)) throw e;
    const mensagem = `Não conectou: ${e.message}.`;
    await atualizar({ testado_em: new Date().toISOString(), teste_ok: false, teste_mensagem: mensagem });
    return { ok: false, mensagem };
  }
});
