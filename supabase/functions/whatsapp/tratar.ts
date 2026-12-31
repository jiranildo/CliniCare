/**
 * Lembretes de consulta pelo WhatsApp da empresa.
 *   lembrete    alguém da recepção envia o de uma consulta
 *   automatico  o agendador do banco chama de hora em hora, com o cabeçalho x-agendador
 */
import { abrir } from '../_shared/cofre.ts';
import { atender, conectar, ErroProvedor, Falha } from '../_shared/http.ts';
import { enviarLembrete } from '../_shared/whatsapp.ts';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export const tratar = (req, { env, buscar = fetch }) => atender(req, 'whatsapp', async ({ acao, agendamento_id: agendamento }) => {
  const { usuario, rpc, rpcInterno, quem } = conectar(req, env, buscar);

  const enviar = async (clinica, consulta, pessoa) => {
    const l = await rpcInterno('whatsapp_reservar', { p_clinica: clinica, p_agendamento: consulta, p_usuario: pessoa });
    try {
      const segredos = await abrir(env, clinica, 'whatsapp', l.cifrado);
      const id = await enviarLembrete({ provedor: l.provedor, opcoes: l.opcoes, segredos, lembrete: l, buscar });
      await rpcInterno('whatsapp_concluir', { p_envio: l.id, p_ok: true, p_mensagem: id, p_erro: null });
    } catch (e) {
      const conhecido = e instanceof ErroProvedor || e instanceof Falha;
      await rpcInterno('whatsapp_concluir', { p_envio: l.id, p_ok: false, p_mensagem: null, p_erro: conhecido ? e.message : 'falha interna' });
      throw e instanceof ErroProvedor ? new Falha(502, `O WhatsApp não enviou: ${e.message}.`) : e;
    }
  };

  if (acao === 'automatico') {
    const segredo = env('INTEGRACOES_AGENDADOR');
    if (!segredo || req.headers.get('x-agendador') !== segredo) throw new Falha(403, 'Pedido não autorizado.');
    const pendentes = await rpcInterno('whatsapp_pendentes');
    const total = { enviados: 0, falhas: 0 };
    // Em fila, para não estourar o limite de pedidos do provedor; o que sobrar sai na próxima hora.
    const ate = Date.now() + 110_000;
    for (const p of pendentes) {
      if (Date.now() > ate) break;
      try {
        await enviar(p.clinica, p.agendamento, null);
        total.enviados += 1;
      } catch (e) {
        total.falhas += 1;
        console.error('whatsapp automático:', e?.message);
      }
    }
    return total;
  }

  if (acao !== 'lembrete' || !UUID.test(agendamento || '')) throw new Falha(400, 'Pedido inválido.');
  // A mesma regra da tela: quem cuida da agenda e vê todos os pacientes.
  const [agenda, todos, clinica, pessoa] = await Promise.all([
    rpc('current_user_has_any', { perms: ['agendamentos.manage', 'agenda.manage'] }),
    rpc('current_user_has_permission', { perm: 'pacientes.view_all' }),
    rpc('clinica_atual'), quem(),
  ]);
  if (agenda !== true || todos !== true || !clinica) throw new Falha(403, 'Seu perfil não pode enviar lembretes.');
  if ((await usuario(`agendamentos?select=id&id=eq.${agendamento}`)).length !== 1) throw new Falha(404, 'Consulta não encontrada.');
  await enviar(clinica, agendamento, pessoa);
  return { ok: true };
});
