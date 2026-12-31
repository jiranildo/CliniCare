/** Mapa dos dentes: numeração FDI, faces, situações e o estado atual a partir dos registros. */
export const ARCADAS = {
  permanentes: [
    [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
    [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38],
  ],
  deciduos: [
    [55, 54, 53, 52, 51, 61, 62, 63, 64, 65],
    [85, 84, 83, 82, 81, 71, 72, 73, 74, 75],
  ],
};
export const DENTICOES = { adulto: 'Adulto', infantil: 'Infantil', mista: 'Adulto e infantil' };
export const denticaoPelaIdade = (idade) => (idade == null || idade > 12 ? 'adulto' : idade < 6 ? 'infantil' : 'mista');

const quadrante = (dente) => Math.floor(dente / 10);
export const ehSuperior = (dente) => [1, 2, 5, 6].includes(quadrante(dente));
/** Lado direito do paciente, que aparece à esquerda na tela. */
const ladoDireito = (dente) => [1, 4, 5, 8].includes(quadrante(dente));

/** V vestibular, L lingual ou palatina, M mesial, D distal, O oclusal ou incisal. */
export const FACES = ['V', 'L', 'M', 'D', 'O'];
export const nomeDaFace = (dente, face) => ({
  V: 'Vestibular', L: ehSuperior(dente) ? 'Palatina' : 'Lingual', M: 'Mesial', D: 'Distal', O: dente % 10 <= 3 ? 'Incisal' : 'Oclusal',
})[face];
/** Face em cada posição do desenho: a mesial fica sempre voltada para o meio da boca. */
export const posicoes = (dente) => ({
  cima: ehSuperior(dente) ? 'V' : 'L', baixo: ehSuperior(dente) ? 'L' : 'V',
  esquerda: ladoDireito(dente) ? 'D' : 'M', direita: ladoDireito(dente) ? 'M' : 'D', centro: 'O',
});

/**
 * cor: tratar (vermelho), feito (azul) ou neutro. face: exige marcar as faces.
 * troca: situações que deixam de valer. limpa: 'tudo' ou 'faces'. O banco confere a mesma lista.
 */
export const SITUACOES = {
  carie: { rotulo: 'Cárie', cor: 'tratar', face: true },
  fratura: { rotulo: 'Fratura', cor: 'tratar', face: true },
  restauracao_defeito: { rotulo: 'Restauração com defeito', cor: 'tratar', face: true },
  restauracao: { rotulo: 'Restauração', cor: 'feito', face: true },
  selante: { rotulo: 'Selante', cor: 'feito', face: true },
  canal_indicado: { rotulo: 'Canal indicado', sigla: 'Ca', cor: 'tratar', troca: ['canal'] },
  canal: { rotulo: 'Canal feito', sigla: 'Ca', cor: 'feito', troca: ['canal_indicado'] },
  coroa_indicada: { rotulo: 'Coroa indicada', sigla: 'Co', cor: 'tratar', troca: ['coroa'] },
  coroa: { rotulo: 'Coroa feita', sigla: 'Co', cor: 'feito', troca: ['coroa_indicada'], limpa: 'faces' },
  extracao_indicada: { rotulo: 'Extração indicada', sigla: 'Ex', cor: 'tratar' },
  implante: { rotulo: 'Implante', sigla: 'Im', cor: 'feito', limpa: 'tudo' },
  ausente: { rotulo: 'Ausente', sigla: 'Au', cor: 'neutro', limpa: 'tudo' },
  incluso: { rotulo: 'Incluso ou não irrompido', sigla: 'In', cor: 'neutro', limpa: 'tudo' },
  higido: { rotulo: 'Hígido (sem alteração)', cor: 'neutro' },
};

/** Situação de cada dente: { 16: { geral: ['canal'], faces: { O: 'restauracao' } } }. Anulados não contam. */
export function estadoDosDentes(registros, ate) {
  const estado = {};
  const validos = registros.filter((r) => !r.anulado_em && (!ate || r.created_at <= ate));
  for (const r of validos.sort((a, b) => new Date(a.created_at) - new Date(b.created_at))) {
    const d = (estado[r.dente] ||= { geral: [], faces: {} });
    const s = SITUACOES[r.situacao];
    const inteiro = !r.faces?.length;
    if (r.situacao === 'higido') {
      if (inteiro) Object.assign(d, { geral: [], faces: {} });
      else r.faces.forEach((f) => { delete d.faces[f]; });
    } else if (s?.face) {
      r.faces.forEach((f) => { d.faces[f] = r.situacao; });
    } else if (s) {
      if (s.limpa) d.faces = {};
      d.geral = s.limpa === 'tudo' ? [r.situacao] : [...d.geral.filter((g) => g !== r.situacao && !s.troca?.includes(g)), r.situacao];
    }
  }
  return estado;
}

export const facesEmTexto = (r) => (r.faces || []).map((f) => nomeDaFace(r.dente, f)).join(', ');
export function descreverDente(dente, estado) {
  const porSituacao = {};
  Object.entries(estado?.faces || {}).forEach(([f, s]) => (porSituacao[s] ||= []).push(nomeDaFace(dente, f).toLowerCase()));
  return [...(estado?.geral || []).map((g) => SITUACOES[g].rotulo),
    ...Object.entries(porSituacao).map(([s, f]) => `${SITUACOES[s].rotulo} (${f.join(', ')})`)].join('; ') || 'Sem marcação';
}

/** O mapa aparece para as especialidades marcadas. Quem não tem especialidade vê se a empresa tiver alguma. */
export const usaMapaDosDentes = (especialidades, minhas = []) =>
  especialidades.some((e) => e.ativo !== false && e.odontograma && (!minhas?.length || minhas.includes(e.id)));
