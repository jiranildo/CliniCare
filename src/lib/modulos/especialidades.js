import { idadeEmAnos } from '../ia-privacidade.js';
import { paraData } from '../datas.js';
import { nomeDoPaciente } from './nome-paciente.js';

/** Onde os modelos de um tipo são usados. Anamnese e atendimento são fichas com perguntas; documento é texto. */
export const USOS = { anamnese: 'Anamnese', atendimento: 'Registro de atendimento', documento: 'Documento para imprimir' };
export const ehFicha = (uso) => uso === 'anamnese' || uso === 'atendimento';
export const TIPOS_PERGUNTA = {
  texto: 'Texto curto', 'texto-longo': 'Texto longo', numero: 'Número', data: 'Data', 'sim-nao': 'Sim ou não', opcoes: 'Lista de opções', fonetica: 'Transcrição fonética',
};
export const CORES_ESPECIALIDADE = { azul: 'Azul', verde: 'Verde', amarelo: 'Amarelo', vermelho: 'Vermelho', cinza: 'Cinza' };

/** O que pode ser escrito entre chaves no texto de um documento. */
export const VARIAVEIS = {
  paciente: 'Nome do paciente (social, se houver)', nome_civil: 'Nome civil do paciente', convenio: 'Convênio', carteirinha: 'Número no convênio', cpf: 'CPF do paciente', nascimento: 'Data de nascimento', endereco: 'Endereço do paciente', idade: 'Idade', responsavel: 'Responsável legal', data: 'Data de hoje',
  profissional: 'Nome do profissional', registro: 'Registro profissional', especialidade: 'Especialidade', empresa: 'Nome da empresa', cidade: 'Cidade', telefone: 'Telefone da empresa',
  queixa: 'Queixa do atendimento', atendimento: 'Descrição do atendimento', conduta: 'Conduta do atendimento',
};

const dia = (v) => (v ? paraData(v).toLocaleDateString('pt-BR') : '');

export function valoresDasVariaveis({ paciente = {}, profissional = {}, empresa = {}, evolucao, hoje = new Date() }) {
  const idade = idadeEmAnos(paciente.data_nascimento, hoje);
  return {
    paciente: nomeDoPaciente(paciente), nome_civil: paciente.nome_completo, convenio: paciente.convenio, carteirinha: paciente.numero_convenio, cpf: paciente.cpf, endereco: paciente.endereco, nascimento: dia(paciente.data_nascimento), responsavel: paciente.nome_responsavel_legal,
    idade: idade == null ? '' : `${idade} ${idade === 1 ? 'ano' : 'anos'}`, data: hoje.toLocaleDateString('pt-BR'),
    profissional: profissional.full_name, registro: profissional.registro_profissional || profissional.registro_conselho, especialidade: profissional.especialidade,
    empresa: empresa.nome, cidade: empresa.cidade, telefone: empresa.telefone,
    queixa: evolucao?.queixa, atendimento: evolucao?.evolucao, conduta: evolucao?.conduta,
  };
}
/** Troca {variavel} pelo valor. Sem valor, deixa uma linha para preencher à mão. */
export const preencher = (texto, valores) =>
  String(texto || '').replace(/\{(\w+)\}/g, (trecho, nome) => (nome in VARIAVEIS ? valores[nome] || '____________' : trecho));

/** Modelos que servem ao profissional: os das especialidades dele e os gerais. Quem não tem especialidade vê todos. */
export const modelosPara = (modelos, minhas = []) =>
  modelos.filter((m) => m.ativo !== false && (!minhas?.length || !m.especialidades?.length || m.especialidades.some((e) => minhas.includes(e))));

/** Modelos dos tipos em uso naquele lugar do prontuário. */
export const modelosDoUso = (modelos, tipos, uso) => {
  const ids = tipos.filter((t) => t.uso === uso && t.ativo !== false).map((t) => t.id);
  return modelos.filter((m) => ids.includes(m.tipo_id));
};

/** Ficha que já abre em registro novo: a da especialidade de quem atende. Avaliação só entra quando é escolhida. */
export const modeloSugerido = (modelos, tipos) =>
  modelos.find((m) => m.especialidades?.length && !/avalia/i.test(tipos.find((t) => t.id === m.tipo_id)?.nome || ''));

/** Cópia das perguntas do modelo, para o registro não mudar quando o modelo mudar. */
export const novaFicha = (modelo) => ({
  modelo_id: modelo.id, modelo: modelo.nome, itens: (modelo.campos || []).map((c) => ({ ...c, valor: '' })),
});
export const respondidas = (ficha) => (ficha?.itens || []).filter((i) => String(i.valor ?? '').trim());
export const respostaLegivel = (item) => (item.tipo === 'data' ? dia(item.valor) : String(item.valor));
export const fichaEmTexto = (ficha) => respondidas(ficha).map((i) => `**${i.rotulo}:** ${respostaLegivel(i)}`).join('\n');
