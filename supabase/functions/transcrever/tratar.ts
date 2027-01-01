import { abrir } from '../_shared/cofre.ts';
import { atender, conectar, ErroProvedor, Falha } from '../_shared/http.ts';
import { transcrever } from '../_shared/transcricao.ts';

// O app grava áudios de até 20 minutos. Os provedores aceitam até 25 MB por arquivo.
const MAXIMO_BYTES = 20 * 1024 * 1024;
const MAXIMO_SEGUNDOS = 21 * 60;
// Nem a 128 kbps (16 mil bytes por segundo) um áudio passa disto: arquivo maior indica tempo informado a menos.
const BYTES_POR_SEGUNDO = 20_000;
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function lerAudio(req) {
  if (Number(req.headers.get('content-length')) > MAXIMO_BYTES + 10_000) throw new Falha(413, 'O áudio é grande demais.');
  const dados = await req.formData().catch(() => null);
  return { arquivo: dados?.get('arquivo_id'), segundos: Number(dados?.get('segundos')), audio: dados?.get('audio') };
}

/** Transcreve um áudio já guardado no prontuário. O texto é guardado junto dele e volta para quem gravou. */
export const tratar = (req, { env, buscar = fetch }) => atender(req, 'transcrever', async ({ arquivo, segundos, audio }) => {
  if (!UUID.test(arquivo || '') || !(audio instanceof Blob) || !audio.size || !/^audio\/(webm|mp4|ogg)/.test(audio.type) || !(segundos > 0 && segundos <= MAXIMO_SEGUNDOS)) {
    throw new Falha(400, 'Pedido inválido.');
  }
  if (audio.size > MAXIMO_BYTES) throw new Falha(413, 'O áudio é grande demais.');

  const { usuario, rpc, rpcInterno, quem } = conectar(req, env, buscar);
  if ((await rpc('current_user_has_permission', { perm: 'relatorios.ai.generate' })) !== true) throw new Falha(403, 'Seu perfil não pode usar a transcrição.');
  // Pela RLS: só de paciente que a pessoa ainda acompanha. Quem gravou é conferido na reserva.
  if ((await usuario(`paciente_arquivos?select=id&id=eq.${arquivo}`)).length !== 1) throw new Falha(403, 'Você não tem acesso a este áudio.');
  const [clinica, pessoa] = await Promise.all([rpc('clinica_atual'), quem()]);
  if (!clinica) throw new Falha(403, 'Sua empresa está sem acesso.');

  const uso = await rpcInterno('transcricao_reservar', {
    p_clinica: clinica, p_usuario: pessoa, p_arquivo: arquivo, p_segundos: Math.ceil(Math.max(segundos, audio.size / BYTES_POR_SEGUNDO)),
  });
  const concluir = (ok, texto = null) => rpcInterno('transcricao_concluir', { p_uso: uso.id, p_ok: ok, p_texto: texto });

  let chave;
  try {
    ({ chave } = await abrir(env, clinica, 'transcricao', uso.cifrado));
    // Registra antes de enviar, uma vez por áudio: sem auditoria, nenhum áudio sai.
    if (uso.primeiro) {
      await usuario('audit_logs', {
        method: 'POST', prefer: 'return=minimal',
        corpo: { action: 'IA_TRANSCREVER', entity: 'Paciente', entity_id: uso.paciente_id, details: `Enviou um áudio gravado para transcrição (${uso.provedor}, ${uso.opcoes.modelo}).` },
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
    throw new Falha(502, `O áudio não foi transcrito: ${e instanceof ErroProvedor ? e.message : 'erro inesperado'}.`);
  }
  // O texto já foi pago: tenta guardar de novo antes de desistir.
  await concluir(true, texto).catch(() => concluir(true, texto)).catch((e) => {
    console.error('transcricao_concluir:', e?.message);
    throw new Falha(502, 'O áudio foi transcrito, mas o texto não foi guardado. Tente de novo em alguns minutos.');
  });
  return { texto };
}, lerAudio);
