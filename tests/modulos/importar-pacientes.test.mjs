/** Planilha de pacientes: leitura, colunas, campos, repetidos e modo de demonstração. Também as regras de arquivo dos anexos. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { importarPacientes } from '../../src/api/localAcessos.js';
import { aoExcluir, aplicarRegras } from '../../src/api/localModulos.js';
import { ehMidia, montarCaminho, regraDoAnexo, tamanhoLegivel, tipoDoArquivo, validarArquivo } from '../../src/lib/arquivos.js';
import { CAMPOS_IMPORTACAO, decodificar, interpretar, lerCsv, mesmaPessoa, modeloCsv, repetidos, separarCabecalho, sugerirColunas } from '../../src/lib/modulos/importar-pacientes.js';

const linha = (campos) => interpretar({ numero: 2, celulas: Object.values(campos) }, Object.fromEntries(Object.keys(campos).map((c, i) => [c, i])));

describe('leitura', () => {
  test('CSV com ponto e vírgula, vírgula e tabulação, aspas e quebra de linha', () => {
    for (const s of [';', ',', '\t']) assert.deepEqual(lerCsv(`\uFEFFNome${s}Obs\r\nAna${s}"a${s} ""b""\nc"\r\n`), [['Nome', 'Obs'], ['Ana', `a${s} "b"\nc`]]);
  });
  test('acentos em UTF-8 e em Windows-1252', () => {
    assert.equal(decodificar(new TextEncoder().encode('João')), 'João');
    assert.equal(decodificar(new Uint8Array([0x4a, 0x6f, 0xe3, 0x6f])), 'João');
  });
  test('o número é o da linha na planilha, mesmo com linhas vazias', () => {
    const { colunas, dados } = separarCabecalho([['', ''], ['Nome', ''], ['Ana', 1], [null, ' '], ['Bia', 2]]);
    assert.deepEqual(colunas, ['Nome', 'Coluna 2']);
    assert.deepEqual(dados.map((d) => d.numero), [3, 5]);
    assert.deepEqual(separarCabecalho([]), { colunas: [], dados: [] });
  });
  test('o modelo em branco é reconhecido por inteiro', () => {
    const { colunas, dados } = separarCabecalho(lerCsv(modeloCsv()));
    assert.deepEqual(Object.keys(sugerirColunas(colunas)), Object.keys(CAMPOS_IMPORTACAO));
    assert.equal(dados.length, 0);
  });
  test('título igual vence o parecido, e cada coluna serve a um campo', () => {
    assert.deepEqual(sugerirColunas(['Paciente', 'Nome Completo', 'DT. NASCIMENTO', 'Celular', 'UF', 'Nada']), { nome_completo: 1, data_nascimento: 2, telefone: 3, estado: 4 });
  });
});

describe('campos', () => {
  test('CPF sem os zeros da frente, CEP, valor e e-mail', () => {
    const { dados, avisos, erro } = linha({ nome_completo: ' Ana ', cpf: 1234567890, cep: 1310100, valor_sessao: 'R$ 1.250,50', email: 'Ana@A.com ', telefone: 11999990000 });
    assert.deepEqual(dados, { nome_completo: 'Ana', cpf: '012.345.678-90', cep: '01310-100', valor_sessao: 1250.5, email: 'ana@a.com', telefone: '11999990000' });
    assert.deepEqual([avisos, erro], [[], '']);
  });
  test('datas do Brasil, ISO e da planilha; inválida ou futura fica de fora', () => {
    const data = (v) => linha({ nome_completo: 'A', data_nascimento: v }).dados.data_nascimento;
    for (const v of ['05/03/1980', '5-3-1980', '1980-03-05', '05/03/80', new Date(Date.UTC(1980, 2, 5))]) assert.equal(data(v), '1980-03-05', String(v));
    for (const v of ['31/02/1980', '05/03/2999', '01/01/1800', 'ontem', 29285]) assert.equal(data(v), undefined, String(v));
  });
  test('campo inválido vira aviso e a pessoa entra; sem nome não entra', () => {
    const r = linha({ nome_completo: 'Ana', cpf: '111.111.111-11', email: 'x', valor_sessao: 'dez' });
    assert.deepEqual(r.dados, { nome_completo: 'Ana' });
    assert.equal(r.avisos.length, 4);
    assert.equal(linha({ nome_completo: ' ', telefone: '1' }).erro, 'Sem nome');
  });
});

describe('repetidos', () => {
  const ana = { nome_completo: 'Ana Lima', cpf: '012.345.678-90', data_nascimento: '1980-03-05', telefone: '(11) 99999-0000' };
  test('quem é a mesma pessoa', () => {
    assert.ok(mesmaPessoa(ana, { nome_completo: 'Outro nome', cpf: '01234567890' }));
    assert.ok(mesmaPessoa(ana, { nome_completo: 'ana lima ', data_nascimento: '1980-03-05' }));
    assert.ok(mesmaPessoa(ana, { nome_completo: 'Ana Lima', telefone: '11999990000' }));
    assert.ok(!mesmaPessoa(ana, { ...ana, cpf: '111.444.777-35' }), 'CPF diferente');
    assert.ok(!mesmaPessoa(ana, { nome_completo: 'Ana Lima', telefone: '11999990000', data_nascimento: '2010-01-01' }), 'homônima na mesma casa');
    assert.ok(!mesmaPessoa(ana, { nome_completo: 'Ana Lima' }), 'só o nome');
  });
  test('posição a partir de 1, no cadastro e dentro da lista', () => {
    assert.deepEqual(repetidos([{ nome_completo: 'Bia', cpf: '1' }, ana, { nome_completo: 'Bia', cpf: '1' }], [ana]), [2, 3]);
  });
  test('demonstração: cadastra, pula e libera para quem atende', () => {
    const db = { pacientes: [ana], paciente_acessos: [] };
    const recepcao = { id: 's', permissions: ['pacientes.manage', 'pacientes.view_all'] };
    assert.deepEqual(importarPacientes(db, { p_pacientes: [ana, { nome_completo: 'Bia' }], p_profissional: 'p1' }, recepcao), { criados: 1, repetidos: [1] });
    assert.deepEqual([db.pacientes.length, db.pacientes[0].atendimento_livre, db.paciente_acessos[0].profissional_id], [2, false, 'p1']);
    assert.throws(() => importarPacientes(db, { p_pacientes: [ana] }, { id: 'p', permissions: ['pacientes.manage'] }), /recepção/);
  });
});

test('planilha .xlsx: o leitor entrega textos, números e datas que o módulo entende', async () => {
  const { readSheet } = await import('read-excel-file/node');
  const linhas = await readSheet(new URL('../apoio/pacientes.xlsx', import.meta.url).pathname);
  const { colunas, dados } = separarCabecalho(linhas);
  const lidas = dados.map((d) => interpretar(d, sugerirColunas(colunas)));
  assert.deepEqual(lidas[0], { numero: 2, erro: '', avisos: [], dados: { nome_completo: 'João da Silva', cpf: '012.345.678-90', data_nascimento: '1980-03-05', telefone: '11999990000', valor_sessao: 150.5 } });
  assert.equal(lidas[1].erro, 'Sem nome');
});

describe('anexos', () => {
  const arq = (name, type = '', size = 10) => ({ name, type, size });
  test('tipo sem codec ou pela extensão', () => {
    assert.equal(tipoDoArquivo(arq('a', 'audio/webm;codecs=opus')), 'audio/webm');
    assert.equal(tipoDoArquivo(arq('a.MOV')), 'video/quicktime');
    assert.ok(ehMidia('video/mp4') && !ehMidia('image/png') && !ehMidia(null));
  });
  test('som e vídeo até 50 MB, documento até 20 MB', () => {
    const validar = (f) => validarArquivo(f, regraDoAnexo(f));
    validar(arq('a.mp4', 'video/mp4', 50 * 1048576)); validar(arq('a.pdf', 'application/pdf', 20 * 1048576));
    assert.throws(() => validar(arq('a.mp4', 'video/mp4', 50 * 1048576 + 1)), /50 MB/);
    assert.throws(() => validar(arq('a.pdf', 'application/pdf', 20 * 1048576 + 1)), /20 MB/);
    for (const f of [arq('a.exe', 'application/x-msdownload'), arq('a.svg', 'image/svg+xml'), arq('a.html', 'text/html')]) assert.throws(() => validar(f), /envie/);
    assert.match(montarCaminho('p1', 'midia', arq('Ana.mp4')), /^pacientes\/p1\/prontuario\/[0-9a-f-]+\.mp4$/);
    assert.deepEqual([tamanhoLegivel(1572864), tamanhoLegivel(100)], ['1,5 MB', '1 KB']);
  });
  test('demonstração segue o banco: autorização e atendimento concluído', () => {
    const db = { evolucoes: [{ id: 'e1', concluido_em: '2026-01-01' }, { id: 'e2' }], paciente_arquivos: [{ id: 'a1', evolucao_id: 'e1' }, { id: 'a2', evolucao_id: 'e2' }] };
    const criar = (r) => aplicarRegras(db, 'paciente_arquivos', { tipo: 'audio/webm', ...r }, undefined, { id: 'u', permissions: [] });
    assert.throws(() => criar({}), /autorizou/);
    assert.throws(() => criar({ autorizado_por: 'Mãe', evolucao_id: 'e1' }), /concluído/);
    criar({ autorizado_por: 'Mãe', evolucao_id: 'e2' });
    assert.throws(() => aoExcluir(db, 'paciente_arquivos', 'a1'), /concluído/);
    aoExcluir(db, 'paciente_arquivos', 'a2');
  });
});
