const digitos = (v) => String(v || '').replace(/\D/g, '');
const digito = (base, pesos) => {
  const resto = pesos.reduce((s, p, i) => s + p * Number(base[i]), 0) % 11;
  return resto < 2 ? 0 : 11 - resto;
};

/** Confere os dígitos verificadores de CPF (11) ou CNPJ (14). */
export function documentoValido(valor, classificacao) {
  const d = digitos(valor);
  const n = classificacao === 'PF' ? 11 : 14;
  if (d.length !== n || /^(\d)\1+$/.test(d)) return false;
  const pesos = n === 11 ? [11, 10, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  return digito(d, pesos.slice(1)) === Number(d[n - 2]) && digito(d, pesos) === Number(d[n - 1]);
}

export function formatarDocumento(valor) {
  const d = digitos(valor);
  if (d.length === 14) return d.replace(/^(..)(...)(...)(....)(..)$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(...)(...)(...)(..)$/, '$1.$2.$3-$4');
  return valor || '';
}

export const TIPOS_EMPRESA = ['Fornecedor', 'Convênio', 'Cliente', 'Parceiro', 'Laboratório', 'Prestador de serviço'];
export const CANAIS = { ligacao: 'Ligação', reuniao: 'Reunião', email: 'E-mail', whatsapp: 'WhatsApp', visita: 'Visita', outro: 'Outro' };
