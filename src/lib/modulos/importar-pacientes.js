import { paraISO } from '../datas.js';
import { documentoValido, formatarDocumento } from './empresas.js';

/** Importação de pacientes por planilha. Módulo puro: a leitura do .xlsx fica na tela e a gravação, em importar_pacientes (schema.sql). */
export const LIMITE_LINHAS = 1000;

/** `nomes`: outros títulos de coluna reconhecidos, sem acento e em minúsculas. */
export const CAMPOS_IMPORTACAO = {
  nome_completo: { rotulo: 'Nome completo', nomes: ['nome', 'paciente', 'nome do paciente', 'nome paciente', 'cliente', 'nome do cliente'] },
  nome_social: { rotulo: 'Nome social', nomes: [] },
  cpf: { rotulo: 'CPF', tipo: 'cpf', nomes: ['cpf do paciente', 'documento'] },
  data_nascimento: { rotulo: 'Data de nascimento', tipo: 'data', nomes: ['nascimento', 'data nascimento', 'dt nascimento', 'data de nasc', 'dn', 'aniversario'] },
  telefone: { rotulo: 'Telefone', nomes: ['celular', 'whatsapp', 'fone', 'telefone celular', 'telefone 1', 'contato'] },
  telefone_emergencia: { rotulo: 'Telefone de emergência', nomes: ['contato de emergencia', 'telefone 2'] },
  email: { rotulo: 'E-mail', tipo: 'email', nomes: ['e mail', 'mail', 'email do paciente'] },
  endereco: { rotulo: 'Endereço', nomes: ['logradouro', 'rua', 'endereco completo'] },
  cidade: { rotulo: 'Cidade', nomes: ['municipio'] },
  estado: { rotulo: 'Estado', nomes: ['uf'] },
  cep: { rotulo: 'CEP', tipo: 'cep', nomes: [] },
  convenio: { rotulo: 'Convênio', nomes: ['plano', 'plano de saude', 'operadora'] },
  numero_convenio: { rotulo: 'Número no convênio', nomes: ['carteirinha', 'numero da carteirinha', 'matricula', 'numero do convenio'] },
  valor_sessao: { rotulo: 'Valor da sessão', tipo: 'valor', nomes: ['valor', 'valor sessao', 'preco'] },
  nome_responsavel_legal: { rotulo: 'Responsável legal', nomes: ['responsavel', 'nome do responsavel', 'mae', 'nome da mae'] },
  cpf_responsavel_legal: { rotulo: 'CPF do responsável', tipo: 'cpf', nomes: ['cpf responsavel'] },
  telefone_responsavel_legal: { rotulo: 'Telefone do responsável', nomes: ['telefone responsavel', 'celular do responsavel'] },
  email_responsavel_legal: { rotulo: 'E-mail do responsável', tipo: 'email', nomes: ['email responsavel'] },
  parentesco: { rotulo: 'Parentesco', nomes: ['grau de parentesco'] },
  observacoes: { rotulo: 'Observações', nomes: ['obs', 'observacao', 'anotacoes'] },
};

const titulo = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const digitos = (v) => String(v ?? '').replace(/\D/g, '');

/** O Excel do Brasil costuma salvar CSV em Windows-1252. */
export function decodificar(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** CSV com ponto e vírgula, vírgula ou tabulação. Aceita aspas, com quebra de linha dentro. */
export function lerCsv(texto) {
  const t = texto.replace(/^\uFEFF/, '');
  const primeira = t.split(/\r?\n/).find((l) => l.trim()) || '';
  const separador = [';', '\t', ','].map((s) => [s, primeira.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const linhas = [];
  let linha = [];
  let celula = '';
  let aspas = false;
  const fechar = () => { linha.push(celula); celula = ''; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c !== '"') celula += c;
      else if (t[i + 1] === '"') { celula += '"'; i++; } else aspas = false;
    } else if (c === '"' && !celula) aspas = true;
    else if (c === separador) fechar();
    else if (c === '\n') { fechar(); linhas.push(linha); linha = []; } else if (c !== '\r') celula += c;
  }
  if (celula || linha.length) { fechar(); linhas.push(linha); }
  return linhas;
}

const vazia = (linha) => !linha.some((c) => String(c ?? '').trim());

/** Separa o título das colunas dos dados. `numero` é a linha na planilha. */
export function separarCabecalho(linhas) {
  const i = linhas.findIndex((l) => !vazia(l));
  if (i < 0) return { colunas: [], dados: [] };
  return {
    colunas: linhas[i].map((c, n) => String(c ?? '').trim() || `Coluna ${n + 1}`),
    dados: linhas.slice(i + 1).map((celulas, n) => ({ numero: i + n + 2, celulas })).filter((l) => !vazia(l.celulas)),
  };
}

/** { campo: posição da coluna }: primeiro o título igual, depois os parecidos. Cada coluna serve a um campo só. */
export function sugerirColunas(colunas) {
  const limpas = colunas.map(titulo);
  const mapa = {};
  const usar = (campo, nomes) => {
    if (campo in mapa) return;
    const n = limpas.findIndex((c, i) => nomes.includes(c) && !Object.values(mapa).includes(i));
    if (n >= 0) mapa[campo] = n;
  };
  Object.entries(CAMPOS_IMPORTACAO).forEach(([campo, { rotulo }]) => usar(campo, [titulo(rotulo), titulo(campo)]));
  Object.entries(CAMPOS_IMPORTACAO).forEach(([campo, { nomes }]) => usar(campo, nomes));
  return mapa;
}

function lerData(v) {
  // A planilha guarda a data sem fuso, e o leitor a devolve em UTC.
  if (v instanceof Date) return paraISO(new Date(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate())) || null;
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let partes = m && [m[1], m[2], m[3]];
  if (!partes) {
    m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(\s|$)/);
    partes = m && [m[3], m[2], m[1]];
  }
  if (!partes) return null;
  let [ano, mes, dia] = partes.map(Number);
  if (ano < 100) ano += ano > new Date().getFullYear() % 100 ? 1900 : 2000;
  const d = new Date(ano, mes - 1, dia);
  return d.getMonth() === mes - 1 && d.getDate() === dia ? paraISO(d) : null;
}
function lerValor(v) {
  if (typeof v === 'number') return v;
  const t = String(v).replace(/[R$\s]/g, '');
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t);
  return t && Number.isFinite(n) ? n : null;
}

const LEITORES = {
  cpf: (v) => {
    // Célula numérica perde os zeros da frente.
    const d = digitos(v).padStart(11, '0');
    return documentoValido(d, 'PF') ? formatarDocumento(d) : null;
  },
  cep: (v) => {
    const d = digitos(v).padStart(8, '0');
    return d.length === 8 && Number(d) ? d.replace(/^(\d{5})(\d{3})$/, '$1-$2') : null;
  },
  data: (v) => {
    const d = lerData(v);
    return d && d >= '1900-01-01' && d <= paraISO(new Date()) ? d : null;
  },
  valor: (v) => {
    const n = lerValor(v);
    return n !== null && n >= 0 && n < 1e6 ? Math.round(n * 100) / 100 : null;
  },
  email: (v) => (/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(v).trim()) ? String(v).trim().toLowerCase() : null),
};

/** Uma linha da planilha: `erro` impede a importação; `avisos` são campos que ficam de fora. */
export function interpretar({ numero, celulas }, mapa) {
  const dados = {};
  const avisos = [];
  for (const [campo, coluna] of Object.entries(mapa)) {
    const bruto = celulas[coluna];
    if (bruto == null || String(bruto).trim() === '') continue;
    const { tipo, rotulo } = CAMPOS_IMPORTACAO[campo];
    const valor = tipo ? LEITORES[tipo](bruto) : String(bruto instanceof Date ? lerData(bruto) : bruto).trim().slice(0, campo === 'observacoes' ? 5000 : 300);
    if (valor === null) avisos.push(`${rotulo} inválido: ${bruto instanceof Date ? 'data' : String(bruto).trim().slice(0, 40)}`);
    else dados[campo] = valor;
  }
  const erro = dados.nome_completo ? '' : 'Sem nome';
  if (!erro && !dados.telefone && !dados.telefone_responsavel_legal) avisos.push('Sem telefone');
  return { numero, dados, avisos, erro };
}

/** Mesma regra de importar_pacientes: CPF igual, ou nome igual com nascimento ou telefone igual quando falta o CPF em um dos dois. */
export function mesmaPessoa(a, b) {
  const [ca, cb] = [digitos(a.cpf), digitos(b.cpf)];
  if (ca && cb) return ca === cb;
  if (String(a.nome_completo).trim().toLowerCase() !== String(b.nome_completo).trim().toLowerCase()) return false;
  if (a.data_nascimento && b.data_nascimento) return String(a.data_nascimento).slice(0, 10) === String(b.data_nascimento).slice(0, 10);
  return Boolean(digitos(a.telefone)) && digitos(a.telefone) === digitos(b.telefone);
}

/** Posições (a partir de 1) de quem já está no cadastro ou apareceu antes na própria lista. */
export function repetidos(lista, cadastrados) {
  const porChave = new Map();
  const chaves = (p) => [digitos(p.cpf) && `c${digitos(p.cpf)}`, `n${String(p.nome_completo).trim().toLowerCase()}`].filter(Boolean);
  const guardar = (p) => chaves(p).forEach((c) => porChave.set(c, [...(porChave.get(c) || []), p]));
  cadastrados.forEach(guardar);
  return lista.flatMap((p, i) => {
    const achou = chaves(p).some((c) => porChave.get(c)?.some((x) => mesmaPessoa(p, x)));
    guardar(p);
    return achou ? [i + 1] : [];
  });
}

/** Planilha vazia com os títulos reconhecidos. O BOM faz o Excel abrir os acentos certos. */
export const modeloCsv = () => `\uFEFF${Object.values(CAMPOS_IMPORTACAO).map((c) => c.rotulo).join(';')}\r\n`;
