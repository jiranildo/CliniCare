import { test, describe, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { format } from 'date-fns';
import {
  datasRecorrentes, diasAte, hojeISO, paraData, paraISO, vencida, vencimentoNesteMes,
} from '../../src/lib/datas.js';

const fusoOriginal = process.env.TZ;
const em = (instante) => mock.timers.enable({ apis: ['Date'], now: new Date(instante) });
afterEach(() => mock.timers.reset());

// Noronha, Recife, São Paulo, Manaus, Rio Branco; UTC e Tóquio como controle.
for (const fuso of ['America/Noronha', 'America/Recife', 'America/Sao_Paulo', 'America/Manaus', 'America/Rio_Branco', 'UTC', 'Asia/Tokyo']) {
  describe(fuso, () => {
    const comFuso = (nome, fn) => test(nome, () => {
      process.env.TZ = fuso;
      try { fn(); } finally {
        if (fusoOriginal === undefined) delete process.env.TZ; else process.env.TZ = fusoOriginal;
      }
    });

    comFuso('mostra o mesmo dia que foi gravado', () => {
      for (const dia of ['1990-05-10', '2026-01-01', '2024-02-29', '2018-11-04']) {
        assert.equal(paraISO(paraData(dia)), dia);
      }
      assert.equal(format(paraData('1990-05-10'), 'dd/MM/yyyy'), '10/05/1990');
    });

    comFuso('data com hora continua sendo o instante exato', () => {
      const instante = '2026-03-10T02:30:00.000Z';
      assert.equal(paraData(instante).toISOString(), instante);
    });

    comFuso('hoje é o dia local, inclusive perto da meia-noite', () => {
      em(new Date(2026, 11, 30, 23, 50).getTime());
      assert.equal(hojeISO(), '2026-12-30');
      mock.timers.reset();
      em(new Date(2026, 11, 30, 0, 10).getTime());
      assert.equal(hojeISO(), '2026-12-30');
    });

    comFuso('só vence no dia seguinte ao vencimento', () => {
      em(new Date(2026, 11, 30, 22, 0).getTime());
      assert.equal(vencida('2026-12-31'), false);
      assert.equal(vencida('2026-12-30'), false);
      assert.equal(vencida('2026-12-29'), true);
      assert.equal(diasAte('2026-12-29'), -1);
      assert.equal(diasAte('2027-01-02'), 3);
    });

    comFuso('recorrência mensal mantém o dia', () => {
      assert.deepEqual(datasRecorrentes('2026-01-01', 'mensal', 4), ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01']);
      assert.deepEqual(datasRecorrentes('2026-03-01', 'mensal', 3), ['2026-03-01', '2026-04-01', '2026-05-01']);
      assert.deepEqual(datasRecorrentes('2026-01-31', 'mensal', 3), ['2026-01-31', '2026-02-28', '2026-03-31']);
    });

    comFuso('recorrência diária, semanal e quinzenal respeitam o limite', () => {
      assert.deepEqual(datasRecorrentes('2026-02-27', 'diaria', 3), ['2026-02-27', '2026-02-28', '2026-03-01']);
      assert.deepEqual(datasRecorrentes('2026-05-01', 'semanal', 9, '2026-05-15'), ['2026-05-01', '2026-05-08', '2026-05-15']);
      assert.deepEqual(datasRecorrentes('2026-05-01', 'quinzenal', 2), ['2026-05-01', '2026-05-15']);
    });

    comFuso('vencimento dia 31 não passa para o mês seguinte', () => {
      em(new Date(2026, 1, 10, 22, 0).getTime());
      assert.equal(vencimentoNesteMes(31), '2026-02-28');
      assert.equal(vencimentoNesteMes(5), '2026-02-05');
      assert.equal(vencimentoNesteMes(null), '2026-02-10');
    });
  });
}

test('data vazia ou inválida não quebra nem conta como vencida', () => {
  for (const vazio of [null, undefined, '', 'abc']) assert.equal(vencida(vazio), false);
  assert.equal(paraISO(paraData('')), '');
});

test('o código não volta a ler ou gravar dia em UTC', () => {
  const src = new URL('../../src/', import.meta.url);
  const proibido = /toISOString\(\)\s*\.(split|slice|substring)|new Date\([\w.?]+\.(data|created_date|recorrencia_ate|data_(nascimento|vencimento|pagamento|emissao|inicio|termino|fim|validade|prazo|limite|anamnese|atendimento|conclusao|assinatura|proximo_pagamento))\b\s*(\)|\|\|)/;
  const achados = readdirSync(src, { recursive: true })
    .filter((f) => /\.(jsx?|tsx?)$/.test(f))
    .flatMap((f) => readFileSync(new URL(f, src), 'utf8').split('\n')
      .flatMap((linha, i) => (proibido.test(linha) ? [`${f}:${i + 1}`] : [])));
  assert.deepEqual(achados, [], 'use as funções de src/lib/datas.js');
});
