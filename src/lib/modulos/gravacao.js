/** Regras do relato e da gravação da sessão: autorização, pedido à IA e leitura do texto organizado. */
import { idadeEmAnos } from '../ia-privacidade.js';

const VALIDADE = 12 * 60 * 60 * 1000; // a mesma de guard_paciente_arquivos em schema.sql

export const FALA_AO_PACIENTE = 'Posso gravar o áudio desta sessão? Ele fica guardado no seu prontuário, com o sigilo de sempre, e é enviado a um serviço de inteligência artificial que transforma a conversa em texto e me ajuda a escrever o registro. '
  + 'Eu reviso tudo antes de entrar no seu prontuário. Se preferir que não, o atendimento segue igual, e durante a sessão você pode pedir para apagar.';

/** Áudios de um atendimento, do mais antigo para o mais novo. */
export const gravacoesDoAtendimento = (arquivos, evolucaoId) => arquivos.filter((a) => a.origem && evolucaoId && a.evolucao_id === evolucaoId)
  .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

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

export const pedidoDeRascunho = ({ conversa, descricao, conduta, queixa, especialidade }) => `
Você apoia um profissional da área de ${especialidade || 'saúde'}. Organize o registro de um atendimento no prontuário, com os termos da área, em texto corrido e sem formatação.
As anotações são do profissional, digitadas ou ditadas: mantenha todas as informações delas.${conversa ? ' A conversa é a transcrição automática da sessão: ela não separa quem falou e pode ter palavras erradas.' : ''}

Regras:
- Use só o que está abaixo. Não deduza diagnóstico, medida, dose nem exame que não apareça.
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

Anotações do profissional:
"""
${descricao || 'nenhuma'}
"""

Conduta já registrada:
"""
${conduta || 'nenhuma'}
"""${conversa ? `

Conversa da sessão:
"""
${conversa}
"""` : ''}`;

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

/** O texto organizado já inclui o que estava escrito, por isso troca. Parte vazia não apaga nada, e a queixa do profissional fica. */
export const aplicarRascunho = (registro, r) => ({
  ...registro,
  queixa: registro.queixa?.trim() ? registro.queixa : r.queixa || '',
  evolucao: r.evolucao?.trim() || registro.evolucao,
  conduta: r.conduta?.trim() || registro.conduta,
  ia_em: registro.ia_em || new Date().toISOString(),
});
