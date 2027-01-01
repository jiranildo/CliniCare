/** Símbolos do Alfabeto Fonético Internacional usados para transcrever o português do Brasil: [símbolo, descrição]. */
export const SIMBOLOS_FONETICOS = {
  'Consoantes': [
    ['p', 'pato'], ['b', 'bola'], ['t', 'tatu'], ['d', 'dado'], ['k', 'casa'], ['ɡ', 'gato'], ['tʃ', 'tia, em boa parte do país'], ['dʒ', 'dia, em boa parte do país'],
    ['f', 'faca'], ['v', 'vaca'], ['s', 'sapo'], ['z', 'casa, com som de z'], ['ʃ', 'chave'], ['ʒ', 'janela'],
    ['m', 'mala'], ['n', 'nada'], ['ɲ', 'ninho'], ['l', 'lata'], ['ʎ', 'palha'], ['ɾ', 'caro'],
  ],
  'Sons do R': [['x', 'rato, fricativa velar'], ['ɣ', 'fricativa velar vozeada'], ['χ', 'fricativa uvular'], ['ʁ', 'fricativa uvular vozeada'], ['h', 'rato, fricativa glotal'], ['ɦ', 'fricativa glotal vozeada'], ['r', 'vibrante múltipla'], ['ɹ', 'aproximante alveolar'], ['ɻ', 'retroflexa, o R caipira']],
  'Vogais': [['a', 'pá'], ['ɐ', 'casa, o último a'], ['e', 'você'], ['ɛ', 'pé'], ['i', 'vi'], ['ɪ', 'leite, o último e'], ['o', 'avô'], ['ɔ', 'avó'], ['u', 'tatu'], ['ʊ', 'pato, o último o'], ['ə', 'vogal central']],
  'Nasais e semivogais': [['ɐ̃', 'maçã'], ['ẽ', 'vento'], ['ĩ', 'cinto'], ['õ', 'ponte'], ['ũ', 'mundo'], ['j', 'pai'], ['w', 'mau'], ['j̃', 'mãe'], ['w̃', 'mão']],
  'Outros sons': [['ʔ', 'golpe de glote'], ['θ', 'interdental surda, como no ceceio anterior'], ['ð', 'interdental vozeada'], ['ɬ', 'fricativa lateral surda'], ['ɮ', 'fricativa lateral vozeada'], ['ŋ', 'nasal velar']],
  'Sinais': [
    ['ˈ', 'sílaba tônica, antes dela'], ['ˌ', 'acento secundário'], ['.', 'divisão de sílabas'], ['ː', 'som prolongado'], ['ʰ', 'aspirado'], ['ʲ', 'palatalizado'], ['ʷ', 'labializado'],
    ['\u0303', 'nasalizado, depois do som'], ['\u0325', 'desvozeado, depois do som'], ['\u032A', 'dental, depois do som'], ['∅', 'som omitido'], ['→', 'virou'], ['[', 'abre transcrição fonética'], [']', 'fecha transcrição fonética'], ['/', 'transcrição fonológica'],
  ],
};

/** Troca o trecho selecionado pelo símbolo e devolve o texto e onde fica o cursor. */
export const inserirNoTexto = (texto, de, ate, simbolo) => ({ texto: texto.slice(0, de) + simbolo + texto.slice(ate), cursor: de + simbolo.length });
