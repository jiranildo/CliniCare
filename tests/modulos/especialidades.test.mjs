import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ehFicha, fichaEmTexto, modelosDoUso, modelosPara, novaFicha, preencher, TIPOS_PERGUNTA, USOS, valoresDasVariaveis, VARIAVEIS } from '../../src/lib/modulos/especialidades.js';
import { paginaDoDocumento } from '../../src/lib/modulos/imprimir-documento.js';
import { ESPECIALIDADES_INICIAIS, MODELOS_INICIAIS, TIPOS_INICIAIS } from '../../src/lib/modulos/modelos-iniciais.js';
import { aoExcluir, aplicarRegras, incluirModelosPadrao, prepararModulos } from '../../src/api/localModulos.js';

test('variáveis: preenche o que há, deixa linha no que falta e não mexe no desconhecido', () => {
  const v = valoresDasVariaveis({ paciente: { nome_completo: 'Ana $& Souza', data_nascimento: '2020-03-10' }, profissional: { registro_conselho: 'CRO 1' }, empresa: {}, hoje: new Date(2026, 2, 9) });
  assert.equal(preencher('{paciente}, {idade}, {nascimento}, {registro}, {data}, {cpf}, {xyz}', v), 'Ana $& Souza, 5 anos, 10/03/2020, CRO 1, 09/03/2026, ____________, {xyz}');
  assert.deepEqual(Object.keys(v).sort(), Object.keys(VARIAVEIS).sort());
});
test('modelos: os da especialidade e os gerais; sem especialidade, todos; desativado, nunca', () => {
  const m = [{ id: 1, especialidades: ['a'] }, { id: 2, especialidades: ['b'] }, { id: 3, especialidades: [] }, { id: 4, especialidades: [], ativo: false }];
  assert.deepEqual(modelosPara(m, ['a']).map((x) => x.id), [1, 3]);
  assert.deepEqual(modelosPara(m, null).map((x) => x.id), [1, 2, 3]);
});
test('a ficha é uma cópia do modelo e só mostra o que foi respondido', () => {
  const modelo = { id: 'm', nome: 'F', campos: [{ rotulo: 'Dor', tipo: 'numero' }, { rotulo: 'Em', tipo: 'data' }, { rotulo: 'Obs', tipo: 'texto' }] };
  const f = novaFicha(modelo);
  f.itens[0].valor = 0;
  f.itens[1].valor = '2026-01-31';
  assert.equal(modelo.campos[0].valor, undefined);
  assert.equal(fichaEmTexto(f), '**Dor:** 0\n**Em:** 31/01/2026');
  assert.equal(fichaEmTexto(null), '');
});
test('modelos iniciais são válidos', () => {
  const nomes = ESPECIALIDADES_INICIAIS.map((e) => e.nome);
  for (const m of MODELOS_INICIAIS) {
    assert.ok(m.especialidades.every((e) => nomes.includes(e)), m.nome);
    const uso = TIPOS_INICIAIS.find((t) => t.codigo === m.tipo)?.uso;
    assert.ok(uso in USOS, m.nome);
    if (ehFicha(uso)) assert.ok(m.campos.length && m.campos.every((c) => c.rotulo && c.tipo in TIPOS_PERGUNTA), m.nome);
    else assert.ok([...m.conteudo.matchAll(/\{(\w+)\}/g)].every(([, v]) => v in VARIAVEIS), m.nome);
  }
  for (const e of nomes) for (const t of ['anamnese', 'atendimento']) assert.ok(MODELOS_INICIAIS.some((m) => m.tipo === t && m.especialidades.includes(e)), `${e}: ${t}`);
});
test('todo modelo inicial cita a base e cada especialidade tem o conjunto básico', () => {
  assert.equal(new Set(MODELOS_INICIAIS.map((m) => `${m.tipo}|${m.nome.toLowerCase()}`)).size, MODELOS_INICIAIS.length);
  assert.ok(MODELOS_INICIAIS.every((m) => m.referencia));
  for (const { nome } of ESPECIALIDADES_INICIAIS) {
    const tipos = MODELOS_INICIAIS.filter((m) => m.especialidades.includes(nome)).map((m) => m.tipo);
    for (const t of ['anamnese', 'atendimento', 'parecer', 'relatorio', 'consentimento']) assert.ok(tipos.includes(t), `${nome}: ${t}`);
  }
  // CFP 06/2019: itens obrigatórios do laudo, na ordem.
  const laudo = MODELOS_INICIAIS.find((m) => m.nome === 'Laudo psicológico').conteudo;
  const itens = ['IDENTIFICAÇÃO', 'DESCRIÇÃO DA DEMANDA', 'PROCEDIMENTO', 'ANÁLISE', 'CONCLUSÃO', 'REFERÊNCIAS', 'Validade'].map((i) => laudo.indexOf(i));
  assert.ok(itens[0] >= 0 && itens.every((p, i) => !i || p > itens[i - 1]));
});
test('demonstração: incluir modelos padrão só acrescenta o que falta', () => {
  const db = prepararModulos({ users: [], roles: [], pacientes: [] });
  assert.equal(incluirModelosPadrao(db), 0);
  db.modelos_clinicos = [];
  db.especialidades.find((e) => e.nome === 'Odontologia').ativo = false;
  assert.equal(incluirModelosPadrao(db), MODELOS_INICIAIS.filter((m) => m.especialidades.join() !== 'Odontologia').length);
});
test('a impressão escapa o texto e mostra o cancelamento', () => {
  const doc = { titulo: 'A', conteudo: '<img src=x onerror=alert(1)>', paciente_nome: '<b>', created_at: '2026-03-09T12:00:00Z', emissor: { empresa: '<script>', profissional: 'P' } };
  const html = paginaDoDocumento(doc);
  assert.ok(!/<img|<script|<b>/.test(html) && html.includes('Registro: ____') && !html.includes('CANCELADO'));
  assert.ok(paginaDoDocumento({ ...doc, cancelado_em: 'x', cancelado_motivo: 'Erro' }).includes('CANCELADO: Erro'));
});
test('demonstração: documento não muda nem é apagado; especialidade em uso também não', () => {
  const db = prepararModulos({ users: [{ id: 'u', especialidade: 'Fonoaudiologia' }], roles: [], pacientes: [{ id: 'p', nome_completo: 'Ana' }] });
  assert.deepEqual(db.users[0].especialidades, ['esp-0']);
  const doc = { paciente_id: 'p', conteudo: 'x' };
  aplicarRegras(db, 'documentos_clinicos', doc, null, { id: 'u', full_name: 'U' });
  assert.deepEqual([doc.paciente_nome, doc.emissor.profissional], ['Ana', 'U']);
  assert.throws(() => aplicarRegras(db, 'documentos_clinicos', { ...doc, conteudo: 'y' }, doc, {}), /não pode ser alterado/);
  const cancelado = { ...doc, conteudo: 'y', cancelado_motivo: 'Erro' };
  aplicarRegras(db, 'documentos_clinicos', cancelado, doc, { full_name: 'U' });
  assert.deepEqual([cancelado.conteudo, cancelado.cancelado_por], ['x', 'U']);
  assert.throws(() => aoExcluir(db, 'documentos_clinicos', 'd'), /cancele/);
  assert.throws(() => aoExcluir(db, 'especialidades', 'esp-0'), /em uso/);
});
test('demonstração: tipos ligam os modelos, também em dados salvos antes deles', () => {
  const db = prepararModulos({ users: [], roles: [], pacientes: [], especialidades: [], modelos_clinicos: [{ id: 'm', tipo: 'receita' }], documentos_clinicos: [{ tipo: 'receita' }] });
  assert.equal(modelosDoUso(db.modelos_clinicos, db.tipos_modelo, 'documento').length, 1);
  assert.equal(db.documentos_clinicos[0].tipo, 'Receita');
  const tipo = db.tipos_modelo.find((t) => t.nome === 'Receita');
  assert.throws(() => aplicarRegras(db, 'tipos_modelo', { ...tipo, uso: 'anamnese' }, tipo, {}), /Crie outro tipo/);
  assert.throws(() => aoExcluir(db, 'tipos_modelo', tipo.id), /tem modelos/);
  assert.equal(modelosDoUso(db.modelos_clinicos, [{ ...tipo, ativo: false }], 'documento').length, 0);
});
