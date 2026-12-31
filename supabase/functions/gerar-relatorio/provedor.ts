/**
 * Único ponto que conhece o fornecedor de IA. Para trocar, reescreva este arquivo
 * mantendo a assinatura: recebe instruções e texto, devolve o texto gerado.
 *
 * ATENÇÃO: os termos da API do Gemini vedam uso em prática clínica e, no plano
 * gratuito, o envio de dados pessoais ou sensíveis. Valide com o jurídico antes de
 * configurar a chave: https://ai.google.dev/gemini-api/terms
 */
export class ErroProvedor extends Error {}

export async function gerarTexto({ instrucoes, prompt, chave, modelo, buscar = fetch }) {
  const resposta = await buscar(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instrucoes }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 16384 },
      }),
      signal: AbortSignal.timeout(100_000),
    }
  );
  if (!resposta.ok) throw new ErroProvedor(`HTTP ${resposta.status}`);

  const dados = await resposta.json();
  const candidato = dados?.candidates?.[0];
  if (!candidato) throw new ErroProvedor(`bloqueado: ${dados?.promptFeedback?.blockReason || 'sem resposta'}`);
  // Relatório cortado ou interrompido não pode passar por completo.
  if (candidato.finishReason !== 'STOP') throw new ErroProvedor(`interrompido: ${candidato.finishReason}`);

  const texto = (candidato.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
  if (!texto) throw new ErroProvedor('resposta vazia');
  return texto;
}
