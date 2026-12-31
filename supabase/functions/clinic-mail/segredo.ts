/** Cifra do token do Google e assinatura do pedido de conexão, com a chave CLINIC_MAIL_CHAVE. */
import { base64Url, deBase64Url } from './mensagem.ts';

const bytes = (s) => new TextEncoder().encode(s);
async function derivar(chave, uso, algoritmo, usos) {
  const hash = await crypto.subtle.digest('SHA-256', bytes(`${uso}:${chave}`));
  return crypto.subtle.importKey('raw', hash, algoritmo, false, usos);
}

// O usuário entra como dado autenticado: o token de um não abre na linha de outro.
export async function cifrar(texto, chave, usuario) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await derivar(chave, 'token', 'AES-GCM', ['encrypt']);
  const cifra = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(usuario) }, k, bytes(texto));
  return `${base64Url(iv)}.${base64Url(new Uint8Array(cifra))}`;
}

export async function decifrar(valor, chave, usuario) {
  const [iv, cifra] = valor.split('.').map(deBase64Url);
  const k = await derivar(chave, 'token', 'AES-GCM', ['decrypt']);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: bytes(usuario) }, k, cifra));
}

const HMAC = { name: 'HMAC', hash: 'SHA-256' };
export async function assinarEstado(usuario, chave, agora = Date.now()) {
  const dados = `${usuario}.${agora + 10 * 60_000}`;
  const k = await derivar(chave, 'estado', HMAC, ['sign']);
  return `${dados}.${base64Url(new Uint8Array(await crypto.subtle.sign('HMAC', k, bytes(dados))))}`;
}

export async function estadoValido(estado, usuario, chave, agora = Date.now()) {
  const [dono, validade, assinatura] = String(estado || '').split('.');
  if (dono !== usuario || !(Number(validade) > agora) || !/^[\w-]+$/.test(assinatura || '')) return false;
  const k = await derivar(chave, 'estado', HMAC, ['verify']);
  return crypto.subtle.verify('HMAC', k, deBase64Url(assinatura), bytes(`${dono}.${validade}`));
}
