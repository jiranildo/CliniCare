/**
 * Campos dos formulários dos módulos corporativos. `nome` é a coluna em supabase/schema.sql:
 * npm run test:formularios confere.
 */
import { CATEGORIAS, TIPOS } from './chamados.js';
import { CLASSES } from './financas.js';
import { CANAIS, CICLOS, TIPOS_EMPRESA } from './empresas.js';

const opcoes = (mapa) => Object.entries(mapa).map(([valor, rotulo]) => ({ valor, rotulo }));
const lista = (...itens) => itens.map((i) => ({ valor: i, rotulo: i }));
const obs = (nome = 'observacoes', rotulo = 'Observações') => ({ nome, rotulo, tipo: 'texto-longo' });
const REGIMES = lista('Simples Nacional', 'Lucro presumido', 'Lucro real', 'MEI', 'Isento');
const contatoEEndereco = [
  { nome: 'email', rotulo: 'E-mail', tipo: 'email' }, { nome: 'telefone', rotulo: 'Telefone' }, { nome: 'site', rotulo: 'Site' },
  { nome: 'cep', rotulo: 'CEP' }, { nome: 'endereco', rotulo: 'Endereço' }, { nome: 'cidade', rotulo: 'Cidade' }, { nome: 'estado', rotulo: 'UF' },
];
const banco = [{ nome: 'banco', rotulo: 'Banco' }, { nome: 'agencia', rotulo: 'Agência' }, { nome: 'conta', rotulo: 'Conta' }];

export const CAMPOS = {
  horarios_atendimento: [
    { nome: 'inicio', rotulo: 'Das', tipo: 'hora', obrigatorio: true }, { nome: 'fim', rotulo: 'Até', tipo: 'hora', obrigatorio: true },
    { nome: 'duracao', rotulo: 'Duração de cada consulta (minutos)', tipo: 'numero', minimo: 5, maximo: 480, passo: 5, padrao: 50, obrigatorio: true },
    { nome: 'online', rotulo: 'Abrir no portal do paciente', tipo: 'sim-nao', padrao: false, dica: 'O paciente marca sozinho nestes horários e a consulta já vale.' },
  ],
  agenda_bloqueios: [
    { nome: 'inicio', rotulo: 'De', tipo: 'data', padrao: 'hoje', obrigatorio: true }, { nome: 'fim', rotulo: 'Até', tipo: 'data', padrao: 'hoje', obrigatorio: true },
    { nome: 'hora_inicio', rotulo: 'Das', tipo: 'hora', dica: 'Vazio = o dia inteiro.' }, { nome: 'hora_fim', rotulo: 'Até as', tipo: 'hora' },
    { nome: 'motivo', rotulo: 'Motivo', obrigatorio: true, largo: true, dica: 'Ex.: Férias, Feriado, Congresso' },
  ],
  salas: [
    { nome: 'nome', rotulo: 'Nome da sala', obrigatorio: true, dica: 'Como aparece no painel. Ex.: Sala 2, Consultório 1' },
    { nome: 'ativo', rotulo: 'Em uso', tipo: 'sim-nao', padrao: true },
  ],
  clinicas: [
    { nome: 'nome', rotulo: 'Nome da clínica', obrigatorio: true }, { nome: 'razao_social', rotulo: 'Razão social', soPlataforma: true },
    { nome: 'documento', rotulo: 'CNPJ ou CPF', soPlataforma: true }, { nome: 'regime_tributario', rotulo: 'Regime tributário', opcoes: REGIMES },
    { nome: 'inscricao_estadual', rotulo: 'Inscrição estadual' }, { nome: 'inscricao_municipal', rotulo: 'Inscrição municipal' },
    { nome: 'responsavel_tecnico', rotulo: 'Responsável técnico' }, { nome: 'registro_responsavel', rotulo: 'Registro no conselho', dica: 'Ex.: CRFa 2-12345' },
    { nome: 'chave_pix', rotulo: 'Chave PIX para cobranças', dica: 'Vai na mensagem de cobrança enviada ao paciente.' },
    ...contatoEEndereco,
  ],
  assinaturas: [
    { nome: 'plano', rotulo: 'Plano', obrigatorio: true },
    { nome: 'ciclo', rotulo: 'Cobrança', opcoes: opcoes(CICLOS), padrao: 'mensal', obrigatorio: true },
    { nome: 'valor', rotulo: 'Valor por cobrança (R$)', tipo: 'numero', minimo: 0 },
    { nome: 'inicio', rotulo: 'Início da validade', tipo: 'data', padrao: 'hoje', obrigatorio: true },
    { nome: 'fim', rotulo: 'Fim da validade', tipo: 'data', obrigatorio: true },
    { nome: 'limite_usuarios', rotulo: 'Limite de usuários', tipo: 'numero', minimo: 1, passo: 1, dica: 'Equipe ativa, sem contar pacientes. Vazio = sem limite.' },
  ],
  empresas: [
    { nome: 'classificacao', rotulo: 'Tipo de cadastro', opcoes: opcoes({ PJ: 'Pessoa jurídica', PF: 'Pessoa física' }), padrao: 'PJ', obrigatorio: true },
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
    { nome: 'razao_social', rotulo: 'Razão social' },
    { nome: 'documento', rotulo: 'CNPJ ou CPF' },
    { nome: 'tipos', rotulo: 'Relação com a clínica', tipo: 'marcacoes', opcoes: lista(...TIPOS_EMPRESA), padrao: [] },
    { nome: 'segmento', rotulo: 'Segmento' },
    { nome: 'regime_tributario', rotulo: 'Regime tributário', opcoes: REGIMES },
    { nome: 'inscricao_estadual', rotulo: 'Inscrição estadual' },
    { nome: 'inscricao_municipal', rotulo: 'Inscrição municipal' },
    ...contatoEEndereco,
    { nome: 'condicao_pagamento', rotulo: 'Condição de pagamento', dica: 'Ex.: 30 dias' },
    { nome: 'email_cobranca', rotulo: 'E-mail de cobrança', tipo: 'email' },
    { nome: 'status', rotulo: 'Situação', opcoes: opcoes({ ativa: 'Ativa', inativa: 'Inativa', bloqueada: 'Bloqueada' }), padrao: 'ativa', obrigatorio: true },
    obs(),
  ],
  empresa_contatos: [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true }, { nome: 'cargo', rotulo: 'Cargo' },
    { nome: 'email', rotulo: 'E-mail', tipo: 'email' }, { nome: 'telefone', rotulo: 'Telefone' },
    { nome: 'principal', rotulo: 'Contato principal', tipo: 'sim-nao', padrao: false }, obs(),
  ],
  empresa_contas: [
    ...banco,
    { nome: 'tipo_conta', rotulo: 'Tipo', opcoes: lista('Corrente', 'Poupança', 'Pagamento') }, { nome: 'chave_pix', rotulo: 'Chave Pix' },
  ],
  empresa_interacoes: [
    { nome: 'assunto', rotulo: 'Assunto', obrigatorio: true },
    { nome: 'canal', rotulo: 'Canal', opcoes: opcoes(CANAIS), padrao: 'ligacao', obrigatorio: true },
    { nome: 'data', rotulo: 'Data', tipo: 'data', padrao: 'hoje', obrigatorio: true },
    { nome: 'retorno_em', rotulo: 'Retornar em', tipo: 'data' }, obs('anotacoes', 'Anotações'),
  ],
  integracoes: [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
    { nome: 'tipo', rotulo: 'Tipo', opcoes: lista('API', 'Google', 'IA', 'Pagamentos', 'Nota fiscal', 'WhatsApp', 'Convênio', 'Laboratório'), padrao: 'API', obrigatorio: true },
    { nome: 'url_base', rotulo: 'Endereço base', tipo: 'url' }, { nome: 'responsavel', rotulo: 'Responsável' },
    { nome: 'ativa', rotulo: 'Ativa', tipo: 'sim-nao', padrao: true }, obs('descricao', 'Descrição'),
  ],
  integracao_endpoints: [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
    { nome: 'metodo', rotulo: 'Método', opcoes: lista('GET', 'POST', 'PUT', 'PATCH', 'DELETE'), padrao: 'GET', obrigatorio: true },
    { nome: 'caminho', rotulo: 'Caminho', obrigatorio: true }, obs('descricao', 'Descrição'),
  ],
  integracao_logs: [
    { nome: 'situacao', rotulo: 'Resultado', opcoes: opcoes({ sucesso: 'Sucesso', erro: 'Erro', pendente: 'Pendente' }), padrao: 'sucesso', obrigatorio: true },
    { nome: 'mensagem', rotulo: 'O que aconteceu', tipo: 'texto-longo', obrigatorio: true },
  ],
  chamados: [
    { nome: 'titulo', rotulo: 'Título', obrigatorio: true, minimo: 5, largo: true },
    { nome: 'tipo', rotulo: 'Tipo', opcoes: opcoes(TIPOS), padrao: 'incidente', obrigatorio: true },
    { nome: 'categoria', rotulo: 'Categoria', opcoes: opcoes(CATEGORIAS), padrao: 'sistema', obrigatorio: true },
    { nome: 'impacto', rotulo: 'Quem é afetado', opcoes: opcoes({ alto: 'A clínica toda', medio: 'Uma equipe', baixo: 'Só eu' }), padrao: 'baixo', obrigatorio: true },
    { nome: 'urgencia', rotulo: 'Urgência', opcoes: opcoes({ alta: 'O trabalho parou', media: 'Atrapalha', baixa: 'Pode esperar' }), padrao: 'media', obrigatorio: true },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto-longo', obrigatorio: true, dica: 'Não inclua dados de saúde nem CPF de pacientes.' },
  ],
  centros_custo: [
    { nome: 'codigo', rotulo: 'Código', obrigatorio: true }, { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
    { nome: 'ativo', rotulo: 'Ativo', tipo: 'sim-nao', padrao: true },
  ],
  plano_contas: [
    { nome: 'codigo', rotulo: 'Código', obrigatorio: true }, { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
    { nome: 'classe', rotulo: 'Linha da DRE', opcoes: opcoes(CLASSES), padrao: 'DESPESA', obrigatorio: true },
    { nome: 'ativo', rotulo: 'Ativa', tipo: 'sim-nao', padrao: true },
  ],
  contas_bancarias: [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true, dica: 'Ex.: Conta principal ou Caixa da recepção' }, ...banco,
    { nome: 'tipo_conta', rotulo: 'Tipo', opcoes: opcoes({ corrente: 'Corrente', poupanca: 'Poupança', investimento: 'Investimento', caixa: 'Dinheiro em caixa' }), padrao: 'corrente', obrigatorio: true },
    { nome: 'saldo_inicial', rotulo: 'Saldo inicial', tipo: 'numero', padrao: 0, obrigatorio: true },
    { nome: 'ativa', rotulo: 'Ativa', tipo: 'sim-nao', padrao: true },
  ],
  despesas_recorrentes: [
    { nome: 'descricao', rotulo: 'Descrição', obrigatorio: true }, { nome: 'empresa_id', rotulo: 'Empresa', referencia: 'empresas' },
    { nome: 'plano_conta_id', rotulo: 'Conta do plano', referencia: 'plano', obrigatorio: true },
    { nome: 'centro_custo_id', rotulo: 'Centro de custo', referencia: 'centros' },
    { nome: 'valor', rotulo: 'Valor mensal', tipo: 'numero', minimo: 0.01, obrigatorio: true },
    { nome: 'dia_vencimento', rotulo: 'Dia do vencimento', tipo: 'numero', passo: 1, minimo: 1, maximo: 31, padrao: 10, obrigatorio: true },
    { nome: 'inicio', rotulo: 'Início', tipo: 'data', padrao: 'hoje', obrigatorio: true }, { nome: 'fim', rotulo: 'Fim', tipo: 'data' },
    { nome: 'ativa', rotulo: 'Ativa', tipo: 'sim-nao', padrao: true },
  ],
  titulos: [
    { nome: 'descricao', rotulo: 'Descrição', obrigatorio: true }, { nome: 'empresa_id', rotulo: 'Empresa', referencia: 'empresas' },
    { nome: 'plano_conta_id', rotulo: 'Conta do plano', referencia: 'plano', obrigatorio: true },
    { nome: 'centro_custo_id', rotulo: 'Centro de custo', referencia: 'centros' },
    { nome: 'documento', rotulo: 'Nº do documento' },
    { nome: 'valor', rotulo: 'Valor total', tipo: 'numero', minimo: 0.01, obrigatorio: true },
    { nome: 'emissao', rotulo: 'Emissão', tipo: 'data', padrao: 'hoje', obrigatorio: true },
    { nome: 'vencimento', rotulo: 'Vencimento', tipo: 'data', padrao: 'hoje', obrigatorio: true },
    { nome: 'parcelas', rotulo: 'Parcelas mensais', tipo: 'numero', passo: 1, minimo: 1, maximo: 120, padrao: 1, obrigatorio: true, soNovo: true }, obs(),
  ],
  titulo_baixas: [
    { nome: 'conta_bancaria_id', rotulo: 'Conta bancária', referencia: 'contas', obrigatorio: true },
    { nome: 'data', rotulo: 'Data', tipo: 'data', padrao: 'hoje', obrigatorio: true },
    { nome: 'valor', rotulo: 'Valor', tipo: 'numero', minimo: 0, padrao: 0, obrigatorio: true },
    { nome: 'desconto', rotulo: 'Desconto', tipo: 'numero', minimo: 0, padrao: 0, obrigatorio: true },
    { nome: 'juros', rotulo: 'Juros e multa', tipo: 'numero', minimo: 0, padrao: 0, obrigatorio: true, dica: 'Somados ao valor no caixa' },
    { nome: 'forma', rotulo: 'Forma', opcoes: lista('Pix', 'Transferência', 'Boleto', 'Cartão', 'Dinheiro') },
  ],
  movimentos_bancarios: [
    { nome: 'tipo', rotulo: 'Tipo', opcoes: opcoes({ entrada: 'Entrada', saida: 'Saída', transferencia: 'Transferência' }), padrao: 'entrada', obrigatorio: true },
    { nome: 'conta_bancaria_id', rotulo: 'Conta', referencia: 'contas', obrigatorio: true },
    { nome: 'conta_destino_id', rotulo: 'Conta de destino', referencia: 'contas', obrigatorio: true, quando: (d) => d.tipo === 'transferencia' },
    { nome: 'descricao', rotulo: 'Descrição', obrigatorio: true },
    { nome: 'valor', rotulo: 'Valor', tipo: 'numero', minimo: 0.01, obrigatorio: true },
    { nome: 'data', rotulo: 'Data', tipo: 'data', padrao: 'hoje', obrigatorio: true },
    { nome: 'plano_conta_id', rotulo: 'Conta do plano', referencia: 'plano', quando: (d) => d.tipo !== 'transferencia', dica: 'Deixe vazio se o valor já está em Pacientes' },
  ],
  publicacoes: [
    { nome: 'titulo', rotulo: 'Título', largo: true },
    { nome: 'texto', rotulo: 'Mensagem', tipo: 'texto-longo', obrigatorio: true, maximo: 5000 },
  ],
};
