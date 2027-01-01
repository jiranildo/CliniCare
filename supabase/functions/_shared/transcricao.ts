/** Provedores de transcrição. Todos seguem o formato da OpenAI: recebem o arquivo de áudio e devolvem o texto. */
import { ErroProvedor, Falha, pedir } from './http.ts';
import { enderecoSeguro, listarModelos } from './ia.ts';

const BASES = { openai: 'https://api.openai.com/v1', groq: 'https://api.groq.com/openai/v1' };
const ESPERA = 140_000;
const baseDe = (provedor, urlBase) => {
  if (Object.hasOwn(BASES, provedor)) return BASES[provedor];
  if (provedor !== 'compativel') throw new Falha(400, 'Provedor de transcrição desconhecido.');
  return enderecoSeguro(urlBase);
};

/** Devolve o texto do trecho. Vazio é resposta válida: pode ter sido silêncio. */
export async function transcrever({ provedor, chave, modelo, urlBase, audio, buscar }) {
  const corpo = new FormData();
  // O nome do arquivo diz o formato ao provedor. Nada do paciente vai nele.
  corpo.append('file', audio, `trecho.${audio.type.startsWith('audio/mp4') ? 'm4a' : audio.type.startsWith('audio/ogg') ? 'ogg' : 'webm'}`);
  corpo.append('model', modelo);
  corpo.append('response_format', 'json');
  // O gpt-transcribe recebe o idioma em lista; os demais, em um campo só. Mandar os dois é erro.
  corpo.append(modelo.startsWith('gpt-transcribe') ? 'languages[]' : 'language', 'pt');
  const d = await pedir(buscar, `${baseDe(provedor, urlBase)}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${chave}` }, body: corpo }, ESPERA);
  if (typeof d?.text !== 'string') throw new ErroProvedor('o provedor respondeu em um formato inesperado');
  return d.text.trim();
}

/** Só os modelos que parecem transcrever; se nenhum nome indicar, mostra todos. */
export async function modelosDeTranscricao({ provedor, chave, urlBase, buscar }) {
  const todos = await listarModelos({ provedor: 'compativel', chave, urlBase: baseDe(provedor, urlBase), buscar });
  // Os "live" e "realtime" só atendem áudio ao vivo, por outro canal.
  const servem = todos.filter((m) => /transcri|whisper|voxtral|speech-to-text/i.test(m) && !/live|realtime|diarize/i.test(m));
  return servem.length ? servem : todos;
}
