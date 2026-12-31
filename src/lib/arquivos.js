/**
 * Regras dos arquivos no bucket privado "uploads". O banco guarda só o caminho; o link
 * é gerado na hora, com validade curta.
 *   pacientes/<paciente_id>/foto/<arquivo>        quem vê o cadastro
 *   pacientes/<paciente_id>/prontuario/<arquivo>  quem vê o prontuário
 */
export const BUCKET = 'uploads';

const DOCUMENTO = 'application/vnd.openxmlformats-officedocument';
export const REGRAS = {
  foto: { mb: 5, tipos: ['image/jpeg', 'image/png', 'image/webp'], descricao: 'JPG, PNG ou WebP' },
  prontuario: {
    mb: 20,
    tipos: [
      'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'application/msword',
      `${DOCUMENTO}.wordprocessingml.document`, 'application/vnd.ms-excel', `${DOCUMENTO}.spreadsheetml.sheet`,
    ],
    descricao: 'PDF, imagem, Word, Excel ou texto',
  },
};

/** Via assinada de um documento: fica na pasta do prontuário e só aceita PDF. */
export function validarAssinado(file) {
  if (file?.type !== 'application/pdf') throw new Error('Envie o arquivo PDF que você assinou.');
}

export function validarArquivo(file, tipo) {
  const regra = REGRAS[tipo];
  if (!regra) throw new Error('Tipo de arquivo desconhecido.');
  if (!regra.tipos.includes(file.type)) throw new Error(`${file.name}: envie ${regra.descricao}.`);
  if (file.size > regra.mb * 1024 * 1024) throw new Error(`${file.name}: o limite é ${regra.mb} MB.`);
}

/** O nome original não entra no caminho: costuma conter o nome do paciente. */
export function montarCaminho(pacienteId, tipo, file) {
  const extensao = (file.name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || 'bin').toLowerCase();
  return `pacientes/${pacienteId}/${tipo}/${crypto.randomUUID()}.${extensao}`;
}

/** Caminho no bucket, aceitando os links públicos antigos. Nulo quando não é do bucket. */
export function caminhoNoBucket(valor) {
  if (!valor) return null;
  const antigo = String(valor).match(/\/storage\/v1\/object\/public\/uploads\/([^?#]+)/);
  if (antigo) return decodeURIComponent(antigo[1]);
  return /^[a-z][a-z0-9+.-]*:/i.test(valor) ? null : String(valor);
}

/** Valores que já são links e podem ser usados direto. Bloqueia javascript: e afins. */
export const linkDireto = (valor) => (/^(https:|blob:|data:image\/(png|jpeg|webp);)/i.test(valor || '') ? valor : null);
