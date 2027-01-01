/** Regras da gravação da sessão: autorização, pedido à IA e leitura do rascunho. */
import { idadeEmAnos } from '../ia-privacidade.js';

const VALIDADE = 12 * 60 * 60 * 1000; // a mesma de transcricao_reservar em schema.sql

export const FALA_AO_PACIENTE = 'Posso gravar o áudio desta sessão? Ele é enviado a um serviço de inteligência artificial, que transforma a conversa em texto e me ajuda a escrever o registro. '
  + 'O áudio não fica guardado aqui, e eu reviso tudo antes de entrar no seu prontuário. Se preferir que não, o atendimento segue igual, e você pode mudar de ideia a qualquer momento.';

export const menorDeIdade = (paciente, hoje) => {
  const idade = idadeEmAnos(paciente?.data_nascimento, hoje);
  return idade !== null && idade < 18;
};

export const camposDaAutorizacao = (paciente) => [
  { nome: 'autorizado_por', rotulo: 'Quem autorizou', obrigatorio: true, padrao: menorDeIdade(paciente) ? 'responsavel' : 'paciente',
    opcoes: [...(menorDeIdade(paciente) ? [] : [{ valor: 'paciente', rotulo: 'O paciente' }]), { valor: 'responsavel', rotulo: 'O responsável legal' }] },
  { nome: 'autorizado_forma', rotulo: 'Como autorizou', obrigatorio: true, padrao: 'verbal', opcoes: [{ valor: 'verbal', rotulo: 'De viva voz, agora' }, { valor: 'escrita', rotulo: 'Por escrito' }] },
  { nome: 'autorizado_nome', rotulo: 'Nome do responsável legal', obrigatorio: true, largo: true, minimo: 3, padrao: paciente?.nome_responsavel_legal || '', quando: (d) => d.autorizado_por === 'responsavel' },
  { nome: 'confirma', rotulo: 'Expliquei e recebi a autorização', tipo: 'sim-nao', padrao: false, largo: true, dica: 'Seu nome, a data e a hora ficam registrados.' },
];

export const autorizacaoVale = (gravacao, agora = Date.now()) => Boolean(gravacao) && !gravacao.retirada_em && agora - new Date(gravacao.autorizado_em).getTime() < VALIDADE;

export const tempo = (segundos) => {
  const h = Math.floor(segundos / 3600);
  const resto = [Math.floor((segundos % 3600) / 60), segundos % 60].map((v) => String(v).padStart(2, '0')).join(':');
  return h ? `${h}:${resto}` : resto;
};

/** Junta dois textos com uma linha em branco, sem sobras. */
export const juntar = (...partes) => partes.map((p) => String(p || '').trim()).filter(Boolean).join('\n\n');

export const pedidoDeRascunho = ({ transcricao, queixa, especialidade }) => `
Você apoia um profissional da área de ${especialidade || 'saúde'}. Abaixo está a transcrição automática de uma sessão. Ela não separa quem falou e pode ter palavras erradas.
Escreva o rascunho do registro no prontuário, com os termos da área, em texto corrido e sem formatação.

Regras:
- Use só o que foi dito. Não deduza diagnóstico, medida, dose nem exame que não apareça na conversa.
- Não copie falas inteiras e deixe de fora conversa sem relação com o atendimento, inclusive sobre terceiros.
- Se não der para saber quem disse algo importante, ou se um trecho parecer transcrito errado, não escolha: leve para CONFERIR.

Responda exatamente com estas quatro partes, cada título sozinho em uma linha:
QUEIXA
(uma frase com o motivo do atendimento)
EVOLUÇÃO
(o que foi relatado, observado e realizado)
CONDUTA
(orientações, tarefas e próximos passos combinados)
CONFERIR
(uma dúvida por linha; escreva "Nada a conferir" se não houver)

Queixa já registrada: "${queixa || 'não informada'}"

Transcrição:
"""
${transcricao}
"""`;

const PARTES = { QUEIXA: 'queixa', EVOLUCAO: 'evolucao', CONDUTA: 'conduta', CONFERIR: 'conferir' };
const semAcento = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Separa a resposta da IA. Se ela não usar os títulos, tudo vira evolução: nada se perde. */
export function lerRascunho(texto) {
  const partes = { queixa: [], evolucao: [], conduta: [], conferir: [] };
  let atual = 'evolucao';
  String(texto || '').split('\n').forEach((linha) => {
    const [, titulo, resto] = semAcento(linha).match(/^[\s#*]*(QUEIXA|EVOLUCAO|CONDUTA|CONFERIR)[\s*]*(?::[\s*]*(.*))?$/) || [];
    if (!titulo) partes[atual].push(linha);
    else {
      atual = PARTES[titulo];
      if (resto) partes[atual].push(linha.slice(linha.indexOf(':') + 1).replace(/^[\s*]+/, ''));
    }
  });
  const r = Object.fromEntries(Object.entries(partes).map(([c, l]) => [c, l.join('\n').trim()]));
  r.conferir = r.conferir.split('\n').map((l) => l.replace(/^[\s*•-]+/, '').trim()).filter((l) => l && !/^nada a conferir/i.test(l));
  return r;
}

/** O rascunho revisado entra depois do que já estava escrito. A queixa do profissional não é trocada. */
export const aplicarRascunho = (registro, r) => ({
  ...registro,
  queixa: registro.queixa?.trim() ? registro.queixa : r.queixa || '',
  evolucao: juntar(registro.evolucao, r.evolucao),
  conduta: juntar(registro.conduta, r.conduta),
});
