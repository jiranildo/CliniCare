/**
 * Garante que o banco aceita o que as telas gravam.
 * Os campos são lidos do código dos formulários: campo novo sem coluna quebra o teste.
 *
 * Uso: npm run test:formularios
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { nomeDoPaciente } from '../../src/lib/modulos/nome-paciente.js';
import { profissionalInicial } from '../../src/lib/modulos/equipe-paciente.js';
import { readdirSync, readFileSync } from 'node:fs';
import { criarBanco } from '../apoio/banco.mjs';
import { hojeISO } from '../../src/lib/datas.js';

const SRC = new URL('../../src/', import.meta.url);
const ler = (arquivo) => readFileSync(new URL(arquivo, SRC), 'utf8');
const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const USUARIOS = { SUPER_ADMIN: uuid(1), PROFISSIONAL: uuid(3), SECRETARIA: uuid(4), FINANCEIRO: uuid(5) };
const REF = { paciente: uuid(101), pacote: uuid(102), contratoPacote: uuid(103), agendamento: uuid(104) };
const paciente = { id: REF.paciente, nome_completo: 'Paciente' };
const user = { id: USUARIOS.PROFISSIONAL, full_name: 'Prof' };

/** Recorta o objeto literal que começa em `marcador` ou logo depois dele. */
function literal(arquivo, marcador) {
  const fonte = ler(arquivo);
  const i = fonte.indexOf(marcador);
  assert.notEqual(i, -1, `marcador não encontrado em ${arquivo}: ${marcador}`);
  const inicio = marcador.endsWith('{') ? i + marcador.length - 1 : fonte.indexOf('{', i);
  for (let p = inicio, nivel = 0; p < fonte.length; p++) {
    if (fonte[p] === '{') nivel++;
    if (fonte[p] === '}' && --nivel === 0) return fonte.slice(inicio, p + 1);
  }
  throw new Error(`objeto sem fim em ${arquivo}`);
}
/** Nomes das propriedades do primeiro nível, sem avaliar o código. */
function chaves(texto) {
  const nomes = [];
  let nivel = 0;
  for (const linha of texto.split('\n')) {
    const m = nivel === 1 && linha.match(/^\s*(\w+)\s*(:|,|$)/);
    if (m) nomes.push(m[1]);
    nivel += (linha.match(/[{[(]/g) || []).length - (linha.match(/[}\])]/g) || []).length;
  }
  return nomes;
}
const avaliar = (texto) =>
  new Function('paciente', 'user', 'pacienteId', 'nota', 'agendamento', 'contrato', 'modelo', 'evolucao', 'hojeISO', 'profissionalInicial', 'nomeDoPaciente', `return (${texto});`)(
    paciente, user, undefined, undefined, undefined, undefined, undefined, undefined, hojeISO, profissionalInicial, nomeDoPaciente,
  );
/** Mesma conversão feita por sanitizePayload no shim. */
const sanear = (dados) => Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, v === '' ? null : v]));

const ESTADO = 'setFormData] = useState(';
const FORMULARIOS = [
  { nome: 'Paciente', arquivo: 'components/pacientes/PacienteModal.jsx', tabela: 'pacientes', perfil: 'SECRETARIA', minimo: { nome_completo: 'Novo' } },
  { nome: 'Agendamento', arquivo: 'components/agendamentos/AgendamentoModal.jsx', tabela: 'agendamentos', perfil: 'SECRETARIA', minimo: { paciente_id: REF.paciente, paciente_nome: 'Paciente', profissional_id: user.id, data: '2026-03-04', horario: '09:00' } },
  { nome: 'Contrato', arquivo: 'components/contratos/ContratoModal.jsx', tabela: 'contratos', perfil: 'SECRETARIA', minimo: { paciente_id: REF.paciente, titulo: 'Contrato' } },
  { nome: 'Modelo de contrato', arquivo: 'components/contratos/ContratoModeloModal.jsx', tabela: 'contratos_modelo', perfil: 'FINANCEIRO', minimo: { nome_modelo: 'M', titulo: 'Contrato' } },
  { nome: 'Contrato de pacote', arquivo: 'components/pacotes/ContratoPacoteModal.jsx', tabela: 'contratos_pacote', perfil: 'FINANCEIRO', minimo: { paciente_id: REF.paciente, pacote_id: REF.pacote } },
  { nome: 'Estoque', arquivo: 'components/estoque/EstoqueModal.jsx', tabela: 'estoque_itens', perfil: 'SUPER_ADMIN', minimo: { nome: 'Luva' } },
  { nome: 'Atividade', arquivo: 'components/atividades/AtividadeModal.jsx', tabela: 'atividades', perfil: 'PROFISSIONAL', minimo: { paciente_id: REF.paciente, titulo: 'Exercício' } },
  { nome: 'Pagamento', arquivo: 'components/financeiro/PagamentoModal.jsx', tabela: 'pagamentos', perfil: 'FINANCEIRO', minimo: { paciente_id: REF.paciente, valor: 100 } },
  { nome: 'Nota fiscal', arquivo: 'components/financeiro/NotaFiscalModal.jsx', tabela: 'notas_fiscais', perfil: 'FINANCEIRO', minimo: { paciente_id: REF.paciente } },
  { nome: 'Anamnese', arquivo: 'components/prontuarios/ProntuarioModal.jsx', tabela: 'anamneses', perfil: 'PROFISSIONAL', minimo: { paciente_id: REF.paciente } },
  { nome: 'Atendimento', arquivo: 'components/atendimento/RegistroAtendimento.jsx', tabela: 'evolucoes', perfil: 'PROFISSIONAL', minimo: {} },
];
// Gravações montadas direto nas telas: aqui só os nomes dos campos são conferidos.
const OUTRAS = [
  ['components/agendamentos/AgendamentoModal.jsx', 'const dataToSave = {', 'agendamentos'],
  ['components/financeiro/NotaFiscalModal.jsx', 'const payload = {', 'notas_fiscais'],
  ['components/financeiro/GestaoFinanceiraPacientes.jsx', 'Pagamento.create({', 'pagamentos'],
  ['components/prontuarios/ProntuarioRelatoriosTab.jsx', 'const novoRelatorio = {', 'relatorios_gerados'],
  ['components/prontuarios/ProntuarioRelatoriosTab.jsx', 'PacienteArquivo.create({', 'paciente_arquivos'],
  ['components/prontuarios/PacienteAcessosButton.jsx', 'PacienteAcesso.create({', 'paciente_acessos'],
  ['components/profissionais/ProfissionalModal.jsx', 'const updatePayload = {', 'users'],
  ['pages/Agenda.jsx', 'const novoAgendamento = {', 'agendamentos'],
  ['pages/Agenda.jsx', 'createPagamento.mutateAsync({', 'pagamentos'],
  ['pages/Agenda.jsx', 'createNotaFiscalMutation.mutateAsync({', 'notas_fiscais'],
  ['pages/Usuarios.jsx', 'adminUpdateUser(editing.id, form.password || null, {', 'users'],
  ['pages/Usuarios.jsx', 'adminCreateUser(form.email, form.password, {', 'users'],
  ['pages/PerfisAcesso.jsx', 'Role.create({', 'roles'],
  ['pages/PoliticaSenhas.jsx', 'useState({', 'password_policies'],
];

let db;
let colunas;

async function gravar(perfil, sql, dados) {
  await db.exec(`begin; set local app.uid = '${USUARIOS[perfil]}'; set local role authenticated;`);
  try {
    const { rows } = await db.query(sql, [JSON.stringify(dados)]);
    await db.exec('commit');
    assert.equal(rows.length, 1, 'nenhuma linha gravada');
    return rows[0].linha;
  } catch (e) {
    await db.exec('rollback');
    throw e;
  }
}
// Como a API do Supabase: converte o JSON para os tipos das colunas enviadas.
const inserir = (perfil, tabela, dados) => {
  const c = Object.keys(dados).map((k) => `"${k}"`).join(', ');
  return gravar(perfil, `insert into public.${tabela} as t (${c}) select ${c} from jsonb_populate_record(null::public.${tabela}, $1::text::jsonb) returning to_jsonb(t) as linha`, dados);
};
const atualizar = (perfil, tabela, id, dados) => {
  const c = Object.keys(dados).map((k) => `"${k}" = d."${k}"`).join(', ');
  return gravar(perfil, `update public.${tabela} t set ${c} from jsonb_populate_record(null::public.${tabela}, $1::text::jsonb) d where t.id = '${id}' returning to_jsonb(t) as linha`, dados);
};

const EXEMPLO = { date: '2026-05-06', integer: 3, numeric: 1.5, boolean: true, text: 'texto', jsonb: [{ titulo: 'Ficha', campos: [] }], 'timestamp with time zone': '2026-05-06T12:00:00+00:00' };
const REFERENCIA = {
  paciente_id: REF.paciente, profissional_id: user.id, usuario_id: user.id, pacote_id: REF.pacote,
  contrato_pacote_id: REF.contratoPacote, agendamento_id: REF.agendamento,
};

before(async () => {
  db = await criarBanco();
  await db.exec("set timezone = 'UTC'");
  for (const [perfil, id] of Object.entries(USUARIOS)) {
    await db.query('insert into auth.users values ($1, $2, now(), $3)', [id, `${perfil}@t.com`, {}]);
    await db.query('update public.users set role = $2 where id = $1', [id, perfil]);
  }
  await db.exec(`
    insert into public.pacientes (id, nome_completo) values ('${REF.paciente}', 'Paciente');
    insert into public.pacotes_servico (id, nome) values ('${REF.pacote}', 'Pacote');
    insert into public.contratos_pacote (id) values ('${REF.contratoPacote}');
    insert into public.agendamentos (id, paciente_id, profissional_id, data, horario)
      values ('${REF.agendamento}', '${REF.paciente}', '${user.id}', '2026-01-01', '08:00');
  `);
  const { rows } = await db.query("select table_name t, column_name c, data_type d from information_schema.columns where table_schema = 'public'");
  colunas = {};
  rows.forEach(({ t, c, d }) => ((colunas[t] ??= {})[c] = d));
});
after(() => db?.close());

const semColuna = (tabela, nomes) => nomes.filter((n) => !colunas[tabela][n]);

for (const f of FORMULARIOS) {
  describe(`formulário ${f.nome}`, () => {
    const inicial = avaliar(literal(f.arquivo, ESTADO));
    test('todo campo tem coluna', () => {
      assert.ok(Object.keys(inicial).length > 5);
      assert.deepEqual(semColuna(f.tabela, Object.keys(inicial)), []);
    });
    test('salva só com os campos obrigatórios', async () => {
      assert.ok((await inserir(f.perfil, f.tabela, sanear({ ...inicial, ...f.minimo }))).id);
    });
    test('salva completo, devolve os mesmos valores e aceita edição', async () => {
      const completo = { ...inicial, ...f.minimo };
      for (const [campo, valor] of Object.entries(completo)) {
        if (valor !== '' && valor != null) continue;
        completo[campo] = REFERENCIA[campo] ?? EXEMPLO[colunas[f.tabela][campo]];
        assert.notEqual(completo[campo], undefined, `sem exemplo para ${campo}`);
      }
      if ('clausulas' in completo) completo.clausulas = [{ titulo: 'T', descricao: 'D', obrigatoria: true }];
      if ('servicos_inclusos' in completo) completo.servicos_inclusos = [{ servico: 'S', quantidade: 2, periodicidade: 'mensal' }];
      const salvo = await inserir(f.perfil, f.tabela, completo);
      for (const [campo, valor] of Object.entries(completo)) assert.deepEqual(salvo[campo], valor, campo);
      // As telas editam reenviando a linha inteira.
      const texto = Object.keys(completo).find((k) => EXEMPLO[colunas[f.tabela][k]] === 'texto' && completo[k] === 'texto');
      const editado = await atualizar(f.perfil, f.tabela, salvo.id, { ...salvo, [texto]: 'editado' });
      assert.equal(editado[texto], 'editado');
    });
  });
}

describe('gravações feitas direto nas telas', () => {
  for (const [arquivo, marcador, tabela] of OUTRAS) {
    test(`${arquivo}: ${marcador}`, () => {
      const nomes = chaves(literal(arquivo, marcador));
      assert.ok(nomes.length > 0, 'nenhum campo encontrado');
      assert.deepEqual(semColuna(tabela, nomes), []);
    });
  }
  test('cadastro de profissional (sem a senha)', () => {
    const nomes = chaves(literal('components/profissionais/ProfissionalModal.jsx', 'const novoUsuario = {')).filter((n) => n !== 'password');
    assert.deepEqual(semColuna('users', nomes), []);
  });
});

test('entidades, filtros e ordenações usados nas telas existem no banco', () => {
  const mapa = Object.fromEntries([...literal('api/shim_base44.js', 'const entityMap = {').matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]));
  const erros = [];
  let conferidos = 0;
  for (const arquivo of readdirSync(SRC, { recursive: true }).filter((a) => a.endsWith('.jsx'))) {
    const fonte = ler(arquivo);
    for (const [, entidade] of fonte.matchAll(/entities\.(\w+)\./g)) if (!colunas[mapa[entidade]]) erros.push(`${arquivo}: ${entidade}`);
    const usos = [
      ...fonte.matchAll(/entities\.(\w+)\.list\(['"]-?(\w+)['"]\)/g),
      ...fonte.matchAll(/entities\.(\w+)\.filter\([^)]*?,\s*['"]-?(\w+)['"]\)/g),
      ...fonte.matchAll(/entities\.(\w+)\.filter\(\{\s*(\w+):/g),
    ];
    for (const [, entidade, coluna] of usos) {
      conferidos++;
      if (!colunas[mapa[entidade]]?.[coluna]) erros.push(`${arquivo}: ${entidade}.${coluna}`);
    }
  }
  assert.ok(conferidos > 30);
  assert.deepEqual(erros, []);
});
