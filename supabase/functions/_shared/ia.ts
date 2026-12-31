/**
 * Provedores de IA. Todos recebem instruções e texto e devolvem { texto, entrada, saida }, em tokens.
 * Resposta cortada, bloqueada ou vazia vira erro: não pode passar por documento completo.
 */
import { ErroProvedor, Falha, pedir } from './http.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1';
const OPENAI = 'https://api.openai.com/v1';
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
// Um pouco menos que o limite de execução da Edge Function.
const ESPERA = 140_000;

/** Endereço informado pela empresa: só https, por nome e público. Impede apontar para a rede interna. */
export function enderecoSeguro(valor) {
  let url;
  try {
    url = new URL(String(valor || ''));
  } catch {
    throw new Falha(400, 'Informe o endereço da API do provedor.');
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const interno = !host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') || /\.(local|localhost|internal|intranet|lan|home|arpa|test)$/.test(host);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash || interno) {
    throw new Falha(400, 'O endereço da API precisa ser público e começar com https://.');
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

const json = (corpo, cabecalhos) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...cabecalhos }, body: JSON.stringify(corpo) });
const conferir = (texto, completo, motivo, uso) => {
  if (!completo) throw new ErroProvedor(`resposta interrompida: ${motivo || 'sem motivo'}`, uso);
  if (!texto.trim()) throw new ErroProvedor('resposta vazia', uso);
  return { texto: texto.trim(), ...uso };
};

const anthropic = {
  cabecalhos: (chave) => ({ 'x-api-key': chave, 'anthropic-version': '2026-10-21' }),
  async gerar({ chave, modelo, instrucoes, prompt, limite, buscar }) {
    const d = await pedir(buscar, `${ANTHROPIC}/messages`, json(
      { model: modelo, max_tokens: limite, system: instrucoes, messages: [{ role: 'user', content: prompt }] }, this.cabecalhos(chave)), ESPERA);
    const u = d.usage || {};
    const uso = { entrada: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), saida: u.output_tokens || 0 };
    const texto = (d.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    return conferir(texto, d.stop_reason === 'end_turn', d.stop_reason, uso);
  },
  async modelos({ chave, buscar }) {
    return (await pedir(buscar, `${ANTHROPIC}/models?limit=1000`, { headers: this.cabecalhos(chave) })).data?.map((m) => m.id);
  },
};

/** OpenAI e os que seguem o mesmo formato (endereço informado pela empresa). */
const formatoOpenAI = (propria) => ({
  base: (urlBase) => (propria ? OPENAI : enderecoSeguro(urlBase)),
  async gerar({ chave, modelo, urlBase, instrucoes, prompt, limite, buscar }) {
    const d = await pedir(buscar, `${this.base(urlBase)}/chat/completions`, json({
      model: modelo,
      messages: [{ role: propria ? 'developer' : 'system', content: instrucoes }, { role: 'user', content: prompt }],
      // store: false pede à OpenAI que não guarde a conversa no painel da conta.
      ...(propria ? { max_completion_tokens: limite, store: false } : { max_tokens: limite }),
    }, { Authorization: `Bearer ${chave}` }), ESPERA);
    const escolha = d.choices?.[0];
    const uso = { entrada: d.usage?.prompt_tokens || 0, saida: d.usage?.completion_tokens || 0 };
    return conferir(escolha?.message?.content || '', escolha?.finish_reason === 'stop', escolha?.finish_reason, uso);
  },
  async modelos({ chave, urlBase, buscar }) {
    return (await pedir(buscar, `${this.base(urlBase)}/models`, { headers: { Authorization: `Bearer ${chave}` } })).data?.map((m) => m.id);
  },
});

const gemini = {
  async gerar({ chave, modelo, instrucoes, prompt, limite, buscar }) {
    const d = await pedir(buscar, `${GEMINI}/models/${encodeURIComponent(modelo)}:generateContent`, json({
      systemInstruction: { parts: [{ text: instrucoes }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: limite },
    }, { 'x-goog-api-key': chave }), ESPERA);
    const u = d.usageMetadata || {};
    const uso = { entrada: u.promptTokenCount || 0, saida: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
    const c = d.candidates?.[0];
    const texto = (c?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
    return conferir(texto, c?.finishReason === 'STOP', c?.finishReason || d.promptFeedback?.blockReason, uso);
  },
  async modelos({ chave, buscar }) {
    const d = await pedir(buscar, `${GEMINI}/models?pageSize=1000`, { headers: { 'x-goog-api-key': chave } });
    return d.models?.filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
  },
};

const PROVEDORES = { anthropic, openai: formatoOpenAI(true), gemini, compativel: formatoOpenAI(false) };
const de = (provedor) => {
  if (!Object.hasOwn(PROVEDORES, provedor)) throw new Falha(400, 'Provedor de IA desconhecido.');
  return PROVEDORES[provedor];
};
export const gerarTexto = ({ provedor, ...dados }) => de(provedor).gerar(dados);
/** Lista os modelos que a chave pode usar. Não gasta tokens, por isso também serve de teste. */
export async function listarModelos({ provedor, ...dados }) {
  const lista = await de(provedor).modelos(dados);
  if (!Array.isArray(lista)) throw new ErroProvedor('o provedor respondeu em um formato inesperado');
  return lista.filter((m) => typeof m === 'string').sort();
}
