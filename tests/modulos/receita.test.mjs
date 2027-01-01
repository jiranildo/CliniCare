import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comoAssinar, controladosEm, novoItem, retidosEm, textoDaReceita, tipoReceita } from '../../src/lib/modulos/receita.js';

test('receita: agrupa por via, numera em sequência e leva o endereço', () => {
  const item = (medicamento, via, uso = 'Usar 1 vez ao dia') => ({ ...novoItem(), medicamento, via, quantidade: '1 caixa', uso });
  const t = textoDaReceita({ endereco: ' Rua A, 1 ', itens: [item('Dipirona 500 mg', 'Oral', 'Tomar 1\nse houver dor'), item('Colírio X', 'Oftálmica'), item('Loratadina 10 mg', 'Oral')], orientacoes: ' Repouso ' });
  assert.equal(t, 'Endereço: Rua A, 1\n\nVIA ORAL\n\n1. Dipirona 500 mg\n   Quantidade: 1 caixa\n   Tomar 1\n   se houver dor\n\n2. Loratadina 10 mg\n   Quantidade: 1 caixa\n   Usar 1 vez ao dia\n\nVIA OFTÁLMICA\n\n3. Colírio X\n   Quantidade: 1 caixa\n   Usar 1 vez ao dia\n\nORIENTAÇÕES\n\nRepouso');
  assert.ok(!textoDaReceita({ endereco: 'x', itens: [item('A', 'Oral')], orientacoes: ' ' }).includes('ORIENTAÇÕES'));
});
test('reconhece controlados e retidos com acento, maiúscula e variação, e deixa os comuns passarem', () => {
  assert.deepEqual(controladosEm('CLONAZEPAM 2 mg\nÁcido valproico\nCodeína'), ['clonazepam', 'valproico', 'codeina']);
  assert.deepEqual(retidosEm('Amoxicilina + clavulanato\nCiprofloxacino\nÁcido fusídico\nOzempic'), ['amoxicilina', 'ciprofloxacino', 'acido fusidico', 'ozempic']);
  const comuns = 'Dipirona\nParacetamol\nIbuprofeno\nLoratadina\nOmeprazol\nLosartana\nMetformina\nFluconazol\nNistatina\nPrednisolona\nCiclobenzaprina\nSinvastatina\nHidróxido de alumínio\nVitamina D\nCitrato de cálcio';
  assert.deepEqual([...controladosEm(comuns), ...retidosEm(comuns)], []);
});
test('assinatura: simples aceita gov.br, atestado só ICP-Brasil, retido e controlado só papel', () => {
  const receita = (conteudo) => comoAssinar({ tipo: 'Receita', titulo: 'Receita', conteudo });
  assert.equal(receita('1. Dipirona').gov, true);
  assert.equal(receita('1. Azitromicina').digital, false);
  assert.match(receita('1. Sertralina').motivo, /controle especial/);
  assert.equal(receita('1. Dipirona\n\nORIENTAÇÕES\n\nAlergia a penicilina').gov, true);
  const a = comoAssinar({ tipo: 'Atestado ou declaração', titulo: 'Atestado de afastamento' });
  assert.deepEqual([a.digital, a.gov], [true, false]);
  // Citar o remédio em um relatório não muda a assinatura dele.
  assert.equal(comoAssinar({ tipo: 'Relatório ou encaminhamento', titulo: 'R', conteudo: 'em uso de sertralina' }).gov, true);
});
test('o tipo usado é o de receita que a empresa mantém ativo', () => {
  const t = (nome, ativo = true, uso = 'documento') => ({ nome, ativo, uso });
  assert.equal(tipoReceita([t('Laudo'), t('Receita', false), t('Receita médica')]).nome, 'Receita médica');
  assert.equal(tipoReceita([t('Receita', true, 'anamnese')]), undefined);
});
