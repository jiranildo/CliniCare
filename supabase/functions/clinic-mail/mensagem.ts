/** Leitura e montagem de e-mails, sem rede. */
const paraBytes = (texto) => new TextEncoder().encode(texto);
export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const base64Url = (bytes) => base64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const deBase64Url = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const escapar = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const textoParaHtml = (texto) => `<div style="white-space:pre-wrap">${escapar(texto)}</div>`;

export const cabecalho = (headers, nome) => headers?.find((h) => h.name?.toLowerCase() === nome.toLowerCase())?.value ?? '';
export const emailValido = (s) => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/.test(s);

/** Quase tudo chega em UTF-8; mensagens antigas ainda usam a codificação do Windows. */
const ler = (bytes) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
};

/** Prefere o HTML; sem ele, converte o texto. */
export function corpoEAnexos(payload) {
  let html = '';
  let texto = '';
  const anexos = [];
  const visitar = (p) => {
    const tipo = (p.mimeType || '').toLowerCase();
    if (p.body?.attachmentId) {
      anexos.push({ id: p.body.attachmentId, nome: p.filename || 'anexo', tipo: tipo || 'application/octet-stream', tamanho: p.body.size || 0 });
    } else if (p.body?.data && !p.filename) {
      const conteudo = ler(deBase64Url(p.body.data));
      if (tipo === 'text/html' && !html) html = conteudo;
      else if (tipo === 'text/plain' && !texto) texto = conteudo;
    }
    p.parts?.forEach(visitar);
  };
  if (payload) visitar(payload);
  return { html: html || (texto ? textoParaHtml(texto) : ''), anexos };
}

/** RFC 2047. Quebra de linha também cai aqui: impede injetar outro cabeçalho. */
export const codificar = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${base64(paraBytes(s))}?=`);
const quebrar = (b64) => b64.replace(/(.{76})/g, '$1\r\n');

export function montarMime({ de, para, cc = [], assunto, texto, respondeA, referencias, anexos = [] }) {
  const fronteira = `clinicare_${crypto.randomUUID()}`;
  const umaLinha = (s) => s.replace(/[\r\n]+/g, ' ');
  const topo = [`From: ${de}`, `To: ${para.join(', ')}`, ...(cc.length ? [`Cc: ${cc.join(', ')}`] : []), `Subject: ${codificar(assunto)}`];
  if (respondeA) topo.push(`In-Reply-To: ${umaLinha(respondeA)}`, `References: ${umaLinha([referencias, respondeA].filter(Boolean).join(' '))}`);
  topo.push('MIME-Version: 1.0');
  const corpo = ['Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', quebrar(base64(paraBytes(textoParaHtml(texto))))];
  if (!anexos.length) return [...topo, ...corpo].join('\r\n');
  const partes = [...topo, `Content-Type: multipart/mixed; boundary="${fronteira}"`, '', `--${fronteira}`, ...corpo];
  for (const a of anexos) {
    const nome = codificar(a.nome.replace(/["\r\n]/g, ''));
    const tipo = /^[\w.+-]+\/[\w.+-]+$/.test(a.tipo) ? a.tipo : 'application/octet-stream';
    partes.push(`--${fronteira}`, `Content-Type: ${tipo}; name="${nome}"`, `Content-Disposition: attachment; filename="${nome}"`, 'Content-Transfer-Encoding: base64', '', quebrar(a.base64));
  }
  return [...partes, `--${fronteira}--`, ''].join('\r\n');
}
