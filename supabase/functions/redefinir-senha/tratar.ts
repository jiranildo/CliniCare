const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (status, corpo) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/**
 * Troca a senha de outra pessoa. Quem decide se pode é o banco (preparar_nova_senha), com o
 * token de quem pediu; a service role só entra depois, para gravar a senha.
 */
export async function tratar(req, { env, buscar = fetch }) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder(405, { erro: 'Método não permitido.' });

  const autorizacao = req.headers.get('Authorization');
  if (!autorizacao) return responder(401, { erro: 'Faça login novamente.' });

  const { usuario_id: usuario, senha } = (await req.json().catch(() => null)) || {};
  if (typeof senha !== 'string' || !UUID.test(usuario || '')) return responder(400, { erro: 'Pedido inválido.' });
  if (senha.length < 8 || senha.length > 72) return responder(400, { erro: 'A senha precisa ter de 8 a 72 caracteres.' });

  const base = env('SUPABASE_URL');
  const servico = env('SUPABASE_SERVICE_ROLE_KEY');
  try {
    const permitido = await buscar(`${base}/rest/v1/rpc/preparar_nova_senha`, {
      method: 'POST',
      headers: { Authorization: autorizacao, apikey: req.headers.get('apikey') || env('SUPABASE_ANON_KEY') || '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_usuario: usuario }),
    });
    if (permitido.status === 401) return responder(401, { erro: 'Faça login novamente.' });
    if (!permitido.ok) {
      const { code, message } = await permitido.json().catch(() => ({}));
      return responder(403, { erro: code === '42501' && message ? message : 'Você não pode redefinir esta senha.' });
    }
    const troca = await buscar(`${base}/auth/v1/admin/users/${usuario}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${servico}`, apikey: servico, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: senha }),
    });
    if (troca.status === 422) return responder(422, { erro: 'O servidor recusou esta senha. Use uma mais forte.' });
    if (!troca.ok) throw new Error(`auth: HTTP ${troca.status}`);
    return responder(200, { ok: true });
  } catch (e) {
    // Só o motivo: a senha nunca vai para o log.
    console.error('Falha ao redefinir a senha:', e?.message);
    return responder(500, { erro: 'Não foi possível redefinir a senha. Tente novamente.' });
  }
}
