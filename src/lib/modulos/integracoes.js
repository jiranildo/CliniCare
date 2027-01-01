/** Serviços que cada empresa configura na Central de Integração. Os códigos são os mesmos das Edge Functions. */
const numero = (v) => Number(v || 0).toLocaleString('pt-BR');

const PROVEDORES = {
  ia: {
    anthropic: { nome: 'Anthropic (Claude)', chave: 'Chave da API', onde: 'platform.claude.com, em API keys' },
    openai: { nome: 'OpenAI', chave: 'Chave da API', onde: 'platform.openai.com, em API keys' },
    gemini: { nome: 'Google Gemini', chave: 'Chave da API', onde: 'aistudio.google.com, em API keys', aviso: 'Os termos da API do Gemini vedam o uso em prática clínica. Valide com o jurídico antes de ativar.' },
    compativel: { nome: 'Outro, compatível com OpenAI', chave: 'Chave da API', onde: 'site do provedor' },
  },
  transcricao: {
    openai: { nome: 'OpenAI', chave: 'Chave da API', onde: 'platform.openai.com, em API keys', aviso: 'Use o modelo gpt-transcribe. A OpenAI desliga em 26/02/2027 os modelos whisper-1, gpt-4o-transcribe e gpt-4o-mini-transcribe.' },
    groq: { nome: 'Groq', chave: 'Chave da API', onde: 'console.groq.com, em API Keys' },
    compativel: { nome: 'Outro, compatível com OpenAI', chave: 'Chave da API', onde: 'site do provedor' },
  },
  whatsapp: {
    meta: { nome: 'Meta (API oficial)', chave: 'Token de acesso permanente', onde: 'business.facebook.com, em Usuários do sistema' },
    twilio: { nome: 'Twilio', chave: 'Auth Token', onde: 'console.twilio.com' },
    d360: { nome: '360dialog', chave: 'Chave da API (D360-API-KEY)', onde: 'hub.360dialog.com', semTeste: true },
    zapi: { nome: 'Z-API', chave: 'Token da instância', chave2: 'Client-Token (token de segurança da conta)', onde: 'painel da Z-API', aviso: 'Conecta um aparelho em vez de usar a API oficial da Meta: há risco de o número ser bloqueado.' },
  },
  assinatura: {
    zapsign: { nome: 'ZapSign', chave: 'Token da API', onde: 'app.zapsign.com.br, em Configurações > Integrações' },
    clicksign: { nome: 'Clicksign', chave: 'Access token', onde: 'app.clicksign.com, em Configurações > API' },
    safeid: { nome: 'SafeID (Safeweb)', chave: 'Credencial da API', onde: 'contrato com a Safeweb', semTeste: true },
    vidaas: { nome: 'VIDaaS (Valid)', chave: 'Credencial da API', onde: 'contrato com a Valid', semTeste: true },
    rapidsign: { nome: 'RapidSign', chave: 'Token da API', onde: 'painel da RapidSign', semTeste: true },
  },
};
/** Serviços em que a empresa escolhe o modelo. */
export const TEM_MODELO = ['ia', 'transcricao'];
export const provedorDe = (servico, codigo) => PROVEDORES[servico]?.[codigo] || { nome: codigo || '-', chave: 'Chave' };

const com = (...codigos) => (d) => codigos.includes(d.provedor);
const automatico = (d) => d.automatico;
const provedor = (servico) => ({
  nome: 'provedor', rotulo: 'Provedor', obrigatorio: true, largo: true,
  opcoes: Object.entries(PROVEDORES[servico]).map(([valor, p]) => ({ valor, rotulo: p.nome })),
  dica: 'Trocar o provedor apaga a chave guardada e desativa o serviço.',
});
const inteiro = (campo) => ({ tipo: 'numero', passo: 1, minimo: 1, ...campo });

/** `opcao`: vai para a coluna jsonb `opcoes`; os demais são colunas de integracao_configs. */
const CAMPOS = {
  ia: [
    provedor('ia'),
    { nome: 'url_base', opcao: true, rotulo: 'Endereço da API', tipo: 'url', obrigatorio: true, largo: true, quando: com('compativel'), dica: 'Ex.: https://api.provedor.com/v1. Trocar o endereço apaga a chave.' },
    { nome: 'modelo', opcao: true, rotulo: 'Modelo', largo: true, dica: 'Pode deixar vazio agora e usar "Escolher modelo" depois de guardar a chave.' },
    inteiro({ nome: 'limite_mes', rotulo: 'Limite da empresa por mês (tokens)', padrao: 1000000, dica: 'Soma do que é enviado e recebido. Vazio: sem limite.' }),
    inteiro({ nome: 'limite_usuario_mes', rotulo: 'Limite de cada usuário por mês (tokens)', dica: 'Vazio: só vale o limite da empresa.' }),
    inteiro({ nome: 'limite_resposta', rotulo: 'Tamanho máximo da resposta (tokens)', padrao: 16000, minimo: 1000, maximo: 32000, obrigatorio: true, dica: 'Inclui o raciocínio do modelo. Baixo demais, o texto é cortado e recusado.' }),
  ],
  transcricao: [
    provedor('transcricao'),
    { nome: 'url_base', opcao: true, rotulo: 'Endereço da API', tipo: 'url', obrigatorio: true, largo: true, quando: com('compativel'), dica: 'Ex.: https://api.provedor.com/v1. Trocar o endereço apaga a chave.' },
    { nome: 'modelo', opcao: true, rotulo: 'Modelo', largo: true, dica: 'Pode deixar vazio agora e usar "Escolher modelo" depois de guardar a chave.' },
    inteiro({ nome: 'limite_mes', rotulo: 'Limite da empresa por mês (minutos)', padrao: 3000, dica: 'Ex.: 60 sessões de 50 minutos são 3.000. Vazio: sem limite.' }),
    inteiro({ nome: 'limite_usuario_mes', rotulo: 'Limite de cada usuário por mês (minutos)', dica: 'Vazio: só vale o limite da empresa.' }),
  ],
  whatsapp: [
    provedor('whatsapp'),
    { nome: 'numero_id', opcao: true, rotulo: 'ID do número (Phone number ID)', obrigatorio: true, quando: com('meta') },
    { nome: 'conta', opcao: true, rotulo: 'Account SID', obrigatorio: true, quando: com('twilio'), dica: 'Começa com AC.' },
    { nome: 'remetente', opcao: true, rotulo: 'Número remetente', obrigatorio: true, quando: com('twilio'), dica: 'Ex.: +5511999990000' },
    { nome: 'instancia', opcao: true, rotulo: 'ID da instância', obrigatorio: true, quando: com('zapi') },
    { nome: 'modelo', opcao: true, rotulo: 'Nome do modelo', obrigatorio: true, quando: com('meta', 'd360', 'twilio'), dica: 'O nome aprovado na Meta; na Twilio, o Content SID, que começa com HX.' },
    { nome: 'idioma', opcao: true, rotulo: 'Idioma do modelo', padrao: 'pt_BR', obrigatorio: true, quando: com('meta', 'd360') },
    inteiro({ nome: 'limite_mes', rotulo: 'Limite de mensagens por mês', padrao: 1000, dica: 'Vazio: sem limite.' }),
    { nome: 'automatico', opcao: true, rotulo: 'Enviar lembretes sozinho', tipo: 'sim-nao', padrao: false, dica: 'Em "Não", a recepção envia pela Fila de Atendimento.' },
    { nome: 'dias_antes', opcao: true, rotulo: 'Enviar quantos dias antes', obrigatorio: true, padrao: '1', quando: automatico, opcoes: ['1', '2', '3'].map((valor) => ({ valor, rotulo: valor })) },
    { nome: 'hora', opcao: true, rotulo: 'A partir de que horas', tipo: 'hora', obrigatorio: true, padrao: '09:00', quando: automatico, dica: 'O envio é feito de hora em hora, até as 20h.' },
  ],
  assinatura: [
    provedor('assinatura'),
    { nome: 'plano', opcao: true, rotulo: 'Plano contratado' },
    inteiro({ nome: 'limite_mes', rotulo: 'Documentos por mês no plano' }),
  ],
};
export const camposDoServico = (servico) => CAMPOS[servico];

/** Da linha do banco para o formulário, e de volta. */
export const paraFormulario = (config) => (config
  // Limite vazio é "sem limite": o formulário não pode trocá-lo pelo valor inicial.
  ? { ...config.opcoes, ...config, limite_mes: config.limite_mes ?? '', limite_usuario_mes: config.limite_usuario_mes ?? '' }
  : {});
export function paraConfig(servico, dados) {
  const linha = { servico, opcoes: {} };
  CAMPOS[servico].forEach(({ nome, opcao }) => {
    if (!opcao) linha[nome] = dados[nome] ?? null;
    else if (dados[nome] !== null && dados[nome] !== undefined) linha.opcoes[nome] = typeof dados[nome] === 'string' ? dados[nome].trim() : dados[nome];
  });
  return linha;
}

/** Situação para a etiqueta do cartão. */
export function situacaoDe(servico, config) {
  if (!config) return { cor: 'cinza', texto: 'Não configurado' };
  if (config.ativo) return config.teste_ok === false ? { cor: 'vermelho', texto: 'Ativo, com falha no teste' } : { cor: 'verde', texto: 'Ativo' };
  if (!config.chave_final) return { cor: 'amarelo', texto: 'Falta a chave' };
  if (TEM_MODELO.includes(servico) && !config.opcoes?.modelo) return { cor: 'amarelo', texto: 'Falta o modelo' };
  return { cor: 'amarelo', texto: servico === 'assinatura' ? 'Chave guardada' : 'Desativado' };
}

/** Quanto do limite já foi. A partir de 80% é hora de avisar. */
export function usoDoLimite(usado, limite) {
  if (!limite) return { texto: `${numero(usado)} usados, sem limite`, parte: null, cor: 'verde' };
  const parte = Math.min(100, Math.round((usado / limite) * 100));
  return { texto: `${numero(usado)} de ${numero(limite)} (${parte}%)`, parte, cor: parte >= 100 ? 'vermelho' : parte >= 80 ? 'amarelo' : 'verde' };
}

export const MODELO_WHATSAPP = 'Olá, {{1}}! Lembramos da sua consulta na {{2}} em {{3}}, às {{4}}. Para remarcar ou cancelar, fale com a clínica.';

/** Mesma regra de guard_integracao_configs em schema.sql, para o modo de demonstração (que não guarda chaves). */
export function regrasDaConfig(r, antes) {
  const doServidor = ['chave_final', 'chave_em', 'testado_em', 'teste_ok', 'teste_mensagem', 'aceite_em', 'aceite_por'];
  doServidor.forEach((c) => { r[c] = null; });
  if (!antes) Object.assign(r, { ativo: false, aceite: false });
  if (r.ativo) throw new Error('No modo de demonstração as chaves não são guardadas, por isso o serviço não pode ser ativado.');
  const menor = Math.min(...[r.limite_mes, r.limite_usuario_mes].filter(Boolean));
  if (r.servico === 'ia' && menor <= r.limite_resposta) throw new Error('O limite do mês precisa ser maior que o tamanho máximo da resposta.');
}
