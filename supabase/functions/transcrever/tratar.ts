import { abrir } from '../_shared/cofre.ts';
import { atender, conectar, ErroProvedor, Falha } from '../_shared/http.ts';
import { transcrever } from '../_shared/transcricao.ts';

// O app envia trechos de 5 minutos. Os provedores aceitam até 25 MB por arquivo.
const MAXIMO_BYTES = 20 * 1024 * 1024;
const MAXIMO_SEGUNDOS = 15 * 60;
// Nem a 128 kbps (16 mil bytes por segundo) um áudio passa disto: arquivo maior indica tempo informado a menos.
const BYTES_POR_SEGUNDO = 20_000;
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function lerAudio(req) {
  if (Number(req.headers.get('content-length')) > MAXIMO_BYTES + 10_000) throw new Falha(413, 'O trecho gravado é grande demais.');
  const dados = await req.formData().catch(() => null);
  return { gravacao: dados?.get('gravacao_id'), segundos: Number(dados?.get('segundos')), audio: dados?.get('audio') };
}

/** Transcreve um trecho da sessão. O áudio passa pela memória e não é guardado; o texto volta só para quem gravou. */
export const tratar = (req, { env, buscar = fetch }) => atender(req, 'transcrever', async ({ gravacao, segundos, audio }) => {
  if (!UUID.test(gravacao || '') || !(audio instanceof Blob) || !audio.size || !/^audio\/(webm|mp4|ogg)/.test(audio.type) || !(segundos > 0 && segundos <= MAXIMO_SEGUNDOS)) {
    throw new Falha(400, 'Pedido inválido.');
  }
  if (audio.size > MAXIMO_BYTES) throw new Falha(413, 'O trecho gravado é grande demais.');

  const { usuario, rpc, rpcInterno, quem } = conectar(req, env, buscar);
  if ((await rpc('current_user_has_permission', { perm: 'relatorios.ai.generate' })) !== true) throw new Falha(403, 'Seu perfil não pode usar a transcrição.');
  // Pela RLS: só a própria gravação, de paciente que a pessoa ainda acompanha.
  if ((await usuario(`sessao_gravacoes?select=id&id=eq.${gravacao}`)).length !== 1) throw new Falha(403, 'Você não tem acesso a esta gravação.');
  const [clinica, pessoa] = await Promise.all([rpc('clinica_atual'), quem()]);
  if (!clinica) throw new Falha(403, 'Sua empresa está sem acesso.');

  const uso = await rpcInterno('transcricao_reservar', {
    p_clinica: clinica, p_usuario: pessoa, p_gravacao: gravacao, p_segundos: Math.ceil(Math.max(segundos, audio.size / BYTES_POR_SEGUNDO)),
  });
  const concluir = (ok) => rpcInterno('transcricao_concluir', { p_uso: uso.id, p_ok: ok });

  let chave;
  try {
    ({ chave } = await abrir(env, clinica, 'transcricao', uso.cifrado));
    // Registra antes de enviar, uma vez por gravação: sem auditoria, nenhum áudio sai.
    if (uso.primeiro) {
      await usuario('audit_logs', {
        method: 'POST', prefer: 'return=minimal',
        corpo: { action: 'IA_TRANSCREVER', entity: 'Paciente', entity_id: uso.paciente_id, details: `Começou a enviar o áudio da sessão para transcrição (${uso.provedor}, ${uso.opcoes.modelo}).` },
      });
    }
  } catch (e) {
    await concluir(false);
    throw e;
  }

  let texto;
  try {
    texto = await transcrever({ provedor: uso.provedor, modelo: uso.opcoes.modelo, urlBase: uso.opcoes.url_base, chave, audio, buscar });
  } catch (e) {
    // Recusado não gasta. Sem resposta não se sabe: o tempo continua contando.
    if (e?.status) await concluir(false);
    if (e instanceof Falha) throw e;
    console.error('Falha no provedor de transcrição:', e instanceof ErroProvedor ? e.message : e?.name);
    throw new Falha(502, `O trecho não foi transcrito: ${e instanceof ErroProvedor ? e.message : 'erro inesperado'}.`);
  }
  await concluir(true).catch((e) => console.error('transcricao_concluir:', e?.message));
  return { texto };
}, lerAudio);
