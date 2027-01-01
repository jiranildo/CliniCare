/** Peças comuns às Edge Functions da Central de Integração. */
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
export const responder = (status, corpo) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** Erro que pode ser mostrado a quem pediu. */
export class Falha extends Error {
  constructor(status, erro) {
    super(erro);
    this.status = status;
  }
}
/** O provedor recusou ou não respondeu. `uso`: tokens já gastos, quando ele informa. */
export class ErroProvedor extends Error {
  constructor(motivo, uso) {
    super(motivo);
    this.uso = uso;
  }
}

export const MOTIVO_HTTP = {
  400: 'o provedor recusou os dados enviados', 401: 'a chave foi recusada', 403: 'a chave não tem permissão', 404: 'o endereço, o modelo ou a conta não existe',
  429: 'o provedor está sem cota ou recebeu pedidos demais',
};
export const motivoHttp = (status) => MOTIVO_HTTP[status] || `o provedor respondeu com erro ${status}`;

/** Chama o provedor sem seguir redirecionamento: a chave não pode ir parar em outro endereço. */
export async function pedir(buscar, url, init = {}, espera = 20_000) {
  let r;
  try {
    r = await buscar(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(espera) });
  } catch (e) {
    throw new ErroProvedor(e?.name === 'TimeoutError' ? 'o provedor demorou demais para responder' : 'não foi possível falar com o provedor');
  }
  if (!r.ok) throw Object.assign(new ErroProvedor(motivoHttp(r.status)), { status: r.status });
  return r.json().catch(() => {
    throw new ErroProvedor('o provedor respondeu em um formato inesperado');
  });
}

/** Banco com o token de quem pediu (vale a RLS) e com a service role (só para o que o navegador não pode). */
export function conectar(req, env, buscar) {
  const base = `${env('SUPABASE_URL')}/rest/v1`;
  const servico = env('SUPABASE_SERVICE_ROLE_KEY');
  const autorizacao = req.headers.get('Authorization');
  const chamada = (cabecalhos) => async (caminho, { method = 'GET', corpo, prefer } = {}) => {
    const r = await buscar(`${base}/${caminho}`, {
      method,
      headers: { ...cabecalhos, 'Content-Type': 'application/json', ...(prefer && { Prefer: prefer }) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    if (r.status === 401) throw new Falha(401, 'Faça login novamente.');
    if (!r.ok) {
      const { code, message, hint } = await r.json().catch(() => ({}));
      // P0001 é recusa escrita por nós no banco; o resto é defeito e não vai para a tela.
      if (code === 'P0001') throw new Falha(hint === 'limite' ? 429 : 409, message);
      throw new Error(`${caminho.split('?')[0]}: HTTP ${r.status}`);
    }
    const texto = await r.text();
    return texto ? JSON.parse(texto) : null;
  };
  const usuario = chamada({ Authorization: autorizacao, apikey: req.headers.get('apikey') || env('SUPABASE_ANON_KEY') || '' });
  const interno = chamada({ Authorization: `Bearer ${servico}`, apikey: servico });
  return {
    usuario,
    interno,
    rpc: (nome, corpo = {}) => usuario(`rpc/${nome}`, { method: 'POST', corpo }),
    rpcInterno: (nome, corpo = {}) => interno(`rpc/${nome}`, { method: 'POST', corpo }),
    /** Quem pediu. O id vem do servidor de login, não do navegador. */
    quem: async () => {
      const r = await buscar(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: autorizacao, apikey: req.headers.get('apikey') || env('SUPABASE_ANON_KEY') || '' } });
      if (!r.ok) throw new Falha(401, 'Faça login novamente.');
      return (await r.json()).id;
    },
  };
}

const lerJson = async (req) => (await req.json().catch(() => null)) || {};
/** Cuida de método, login e erros. Só o motivo vai para o log: nunca conteúdo, chave ou telefone. */
export async function atender(req, nome, executar, ler = lerJson) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder(405, { erro: 'Método não permitido.' });
  if (!req.headers.get('Authorization')) return responder(401, { erro: 'Faça login novamente.' });
  try {
    return responder(200, await executar(await ler(req)));
  } catch (e) {
    if (e instanceof Falha) return responder(e.status, { erro: e.message });
    console.error(`${nome}:`, e?.message);
    return responder(500, { erro: 'Não foi possível concluir. Tente novamente.' });
  }
}
