import { base64Url, cabecalho, corpoEAnexos, emailValido, montarMime } from './mensagem.ts';
import { assinarEstado, cifrar, decifrar, estadoValido } from './segredo.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
// Ler, enviar, marcar, arquivar e mover para a lixeira. Não permite apagar de vez.
const ESCOPO = 'https://www.googleapis.com/auth/gmail.modify';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const PASTAS = { entrada: ['INBOX'], estrela: ['STARRED'], enviados: ['SENT'], lixeira: ['TRASH'], todos: [] };
const MARCAR = {
  lido: { removeLabelIds: ['UNREAD'] }, nao_lido: { addLabelIds: ['UNREAD'] },
  estrela: { addLabelIds: ['STARRED'] }, sem_estrela: { removeLabelIds: ['STARRED'] },
  arquivar: { removeLabelIds: ['INBOX'] },
};
const LIMITE_ANEXOS = 10 * 1024 * 1024;

class Falha extends Error {
  constructor(status, erro, codigo) {
    super(erro);
    Object.assign(this, { status, codigo });
  }
}
const responder = (status, corpo) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const idGmail = (id) => {
  if (!/^[\w-]{5,1000}$/.test(id || '')) throw new Falha(400, 'Mensagem inválida.');
  return id;
};
const enderecos = (valor, obrigatorio) => {
  const lista = String(valor || '').split(/[,;]/).map((e) => e.trim()).filter(Boolean);
  if ((obrigatorio && !lista.length) || lista.length > 50) throw new Falha(400, 'Informe de 1 a 50 destinatários.');
  const ruim = lista.find((e) => !emailValido(e));
  if (ruim) throw new Falha(400, `Endereço inválido: ${ruim}`);
  return lista;
};

/** A service role só toca a linha de google_conexoes do próprio usuário, já autenticado. */
export async function tratar(req, { env, buscar = fetch }) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder(405, { erro: 'Método não permitido.' });
  try {
    return responder(200, await executar(req, env, buscar));
  } catch (e) {
    if (e instanceof Falha) return responder(e.status, { erro: e.message, codigo: e.codigo });
    // Nunca o conteúdo do e-mail nem o token.
    console.error('Clinic Mail:', e?.name, e?.message);
    return responder(500, { erro: 'Não foi possível concluir. Tente novamente.' });
  }
}

async function executar(req, env, buscar) {
  const autorizacao = req.headers.get('Authorization');
  const dados = await req.json().catch(() => null);
  if (!autorizacao) throw new Falha(401, 'Faça login novamente.');
  if (!dados?.acao) throw new Falha(400, 'Pedido inválido.');

  const base = env('SUPABASE_URL');
  const doUsuario = { Authorization: autorizacao, apikey: req.headers.get('apikey') || env('SUPABASE_ANON_KEY') || '', 'Content-Type': 'application/json' };
  const [quem, permissao] = await Promise.all([
    buscar(`${base}/auth/v1/user`, { headers: doUsuario }),
    buscar(`${base}/rest/v1/rpc/current_user_has_permission`, { method: 'POST', headers: doUsuario, body: JSON.stringify({ perm: 'mail.use' }) }),
  ]);
  if (!quem.ok) throw new Falha(401, 'Faça login novamente.');
  if (!permissao.ok || (await permissao.json()) !== true) throw new Falha(403, 'Seu perfil não pode usar o Clinic Mail.');
  const usuario = await quem.json();

  const cfg = {
    id: env('GOOGLE_CLIENT_ID'), segredo: env('GOOGLE_CLIENT_SECRET'), chave: env('CLINIC_MAIL_CHAVE'),
    retorno: env('CLINIC_MAIL_RETORNO'), servico: env('SUPABASE_SERVICE_ROLE_KEY'),
  };
  if (Object.values(cfg).some((v) => !v)) throw new Falha(503, 'O Clinic Mail ainda não foi configurado nesta clínica.', 'nao_configurado');

  const conexoes = async (metodo, corpo) => {
    const url = `${base}/rest/v1/google_conexoes${metodo === 'POST' ? '?on_conflict=user_id' : `?user_id=eq.${usuario.id}`}`;
    const r = await buscar(url, {
      method: metodo,
      headers: { Authorization: `Bearer ${cfg.servico}`, apikey: cfg.servico, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: corpo && JSON.stringify(corpo),
    });
    if (!r.ok) throw new Error(`google_conexoes ${metodo}: HTTP ${r.status}`);
    return metodo === 'GET' ? (await r.json())[0] : null;
  };
  const pedirToken = (campos) => buscar('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.id, client_secret: cfg.segredo, ...campos }).toString(),
  });

  if (dados.acao === 'conectar') {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: cfg.id, redirect_uri: cfg.retorno, response_type: 'code', scope: `openid email ${ESCOPO}`,
      access_type: 'offline', prompt: 'consent', login_hint: usuario.email, state: await assinarEstado(usuario.id, cfg.chave),
    }).toString();
    return { url: url.toString() };
  }

  if (dados.acao === 'concluir') {
    if (!(await estadoValido(dados.estado, usuario.id, cfg.chave))) throw new Falha(400, 'O pedido de conexão venceu. Tente de novo.');
    const r = await pedirToken({ grant_type: 'authorization_code', code: String(dados.codigo || ''), redirect_uri: cfg.retorno });
    const token = r.ok ? await r.json() : null;
    if (!token?.refresh_token) throw new Falha(400, 'O Google não concluiu a conexão. Tente de novo.');
    if (!String(token.scope || '').split(' ').includes(ESCOPO)) throw new Falha(400, 'Autorize o acesso ao Gmail para usar o Clinic Mail.');
    const perfil = await buscar(`${GMAIL}/profile`, { headers: { Authorization: `Bearer ${token.access_token}` } });
    if (!perfil.ok) throw new Falha(502, 'O Gmail não respondeu. Tente de novo.');
    const email = String((await perfil.json()).emailAddress || '').toLowerCase();
    // Sem isto, alguém leria aqui a caixa de outra pessoa com a própria conta do CliniCare.
    if (!email || email !== String(usuario.email || '').toLowerCase()) {
      throw new Falha(403, `Conecte a conta Google ${usuario.email}, a mesma do seu login.`);
    }
    await conexoes('POST', { user_id: usuario.id, email, token_cifrado: await cifrar(token.refresh_token, cfg.chave, usuario.id) });
    return { conectado: true, email };
  }

  const conexao = await conexoes('GET');
  if (dados.acao === 'situacao') return { conectado: Boolean(conexao), email: conexao?.email || null };
  if (!conexao) throw new Falha(409, 'Conecte sua conta Google.', 'desconectado');
  // Chave trocada torna o token ilegível: a pessoa conecta de novo.
  const renovacao = await decifrar(conexao.token_cifrado, cfg.chave, usuario.id).catch(() => null);

  if (dados.acao === 'desconectar') {
    if (renovacao) {
      await buscar('https://oauth2.googleapis.com/revoke', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: renovacao }).toString(),
      }).catch(() => null);
    }
    await conexoes('DELETE');
    return { conectado: false };
  }

  const r = renovacao && await pedirToken({ grant_type: 'refresh_token', refresh_token: renovacao });
  if (!r || r.status === 400) {
    await conexoes('DELETE');
    throw new Falha(409, 'A conexão com o Google expirou. Conecte de novo.', 'desconectado');
  }
  if (!r.ok) throw new Falha(502, 'O Google não respondeu. Tente de novo.');
  const { access_token: acesso } = await r.json();
  const gmail = async (caminho, corpo) => {
    const resposta = await buscar(`${GMAIL}/${caminho}`, {
      method: corpo ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${acesso}`, 'Content-Type': 'application/json' },
      body: corpo && JSON.stringify(corpo),
    });
    if (resposta.status === 404) throw new Falha(404, 'Mensagem não encontrada.');
    if (!resposta.ok) throw new Falha(502, 'O Gmail recusou o pedido. Tente de novo.');
    return resposta.json();
  };

  switch (dados.acao) {
    case 'listar': {
      const filtro = new URLSearchParams({ maxResults: '25' });
      if (!Object.hasOwn(PASTAS, dados.pasta)) throw new Falha(400, 'Pasta inválida.');
      PASTAS[dados.pasta].forEach((l) => filtro.append('labelIds', l));
      if (dados.pasta === 'lixeira') filtro.set('includeSpamTrash', 'true');
      if (dados.busca) filtro.set('q', String(dados.busca).slice(0, 200));
      if (dados.pagina) filtro.set('pageToken', String(dados.pagina));
      const lista = await gmail(`messages?${filtro}`);
      const mensagens = await Promise.all((lista.messages || []).map(async ({ id }) => {
        const m = await gmail(`messages/${idGmail(id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject`);
        return {
          id, de: cabecalho(m.payload?.headers, 'From'), para: cabecalho(m.payload?.headers, 'To'),
          assunto: cabecalho(m.payload?.headers, 'Subject') || '(sem assunto)', resumo: m.snippet || '',
          data: new Date(Number(m.internalDate)).toISOString(),
          naoLido: (m.labelIds || []).includes('UNREAD'), estrela: (m.labelIds || []).includes('STARRED'),
        };
      }));
      return { mensagens, proxima: lista.nextPageToken || null };
    }
    case 'abrir': {
      const m = await gmail(`messages/${idGmail(dados.id)}?format=full`);
      const h = (nome) => cabecalho(m.payload?.headers, nome);
      return {
        id: m.id, de: h('From'), para: h('To'), cc: h('Cc'), responderPara: h('Reply-To') || h('From'),
        assunto: h('Subject') || '(sem assunto)', data: new Date(Number(m.internalDate)).toISOString(), ...corpoEAnexos(m.payload),
      };
    }
    case 'anexo': {
      const a = await gmail(`messages/${idGmail(dados.id)}/attachments/${idGmail(dados.anexo)}`);
      return { dados: a.data };
    }
    case 'marcar': {
      const id = idGmail(dados.id);
      if (dados.como === 'lixeira') await gmail(`messages/${id}/trash`, {});
      else if (dados.como === 'restaurar') await gmail(`messages/${id}/untrash`, {});
      else if (Object.hasOwn(MARCAR, dados.como)) await gmail(`messages/${id}/modify`, MARCAR[dados.como]);
      else throw new Falha(400, 'Ação inválida.');
      return { ok: true };
    }
    case 'enviar': {
      const para = enderecos(dados.para, true);
      const cc = enderecos(dados.cc);
      const texto = String(dados.texto || '');
      const anexos = Array.isArray(dados.anexos) ? dados.anexos : [];
      if (!texto.trim() || texto.length > 200_000) throw new Falha(400, 'Escreva a mensagem.');
      if (anexos.some((a) => typeof a?.nome !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(a.base64 || ''))) throw new Falha(400, 'Anexo inválido.');
      if (anexos.reduce((s, a) => s + a.base64.length * 0.75, 0) > LIMITE_ANEXOS) throw new Falha(413, 'Os anexos passam de 10 MB.');
      let resposta = {};
      if (dados.respondeA) {
        const m = await gmail(`messages/${idGmail(dados.respondeA)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References`);
        resposta = { threadId: m.threadId, respondeA: cabecalho(m.payload?.headers, 'Message-ID'), referencias: cabecalho(m.payload?.headers, 'References') };
      }
      const mime = montarMime({ de: conexao.email, para, cc, assunto: String(dados.assunto || '').slice(0, 500), texto, anexos, ...resposta });
      await gmail('messages/send', { raw: base64Url(new TextEncoder().encode(mime)), ...(resposta.threadId && { threadId: resposta.threadId }) });
      return { ok: true };
    }
    default:
      throw new Falha(400, 'Ação inválida.');
  }
}
