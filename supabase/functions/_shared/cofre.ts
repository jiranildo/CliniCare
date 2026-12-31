/** Chaves dos provedores, cifradas com INTEGRACOES_CHAVE. Fora das Edge Functions ninguém as lê. */
import { cifrar, decifrar } from '../clinic-mail/segredo.ts';
import { Falha } from './http.ts';

function chaveMestra(env) {
  const chave = env('INTEGRACOES_CHAVE');
  if (!chave) throw new Falha(503, 'O cofre de chaves ainda não foi configurado pelo CliniCare. Fale com o suporte.');
  return chave;
}
// Empresa e serviço entram como dado autenticado: a chave de uma empresa não abre na linha de outra.
const dono = (clinica, servico) => `${clinica}:${servico}`;

export const guardar = (env, clinica, servico, segredos) => cifrar(JSON.stringify(segredos), chaveMestra(env), dono(clinica, servico));

export async function abrir(env, clinica, servico, cifrado) {
  const mestra = chaveMestra(env);
  if (!cifrado) throw new Falha(409, 'Cadastre a chave do provedor na Central de Integração.');
  try {
    return JSON.parse(await decifrar(cifrado, mestra, dono(clinica, servico)));
  } catch {
    throw new Falha(409, 'A chave guardada não pôde ser lida. Cadastre-a de novo na Central de Integração.');
  }
}
