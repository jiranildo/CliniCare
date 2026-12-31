/** Função redefinir-senha, sem rede: o banco decide antes de a service role ser usada. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tratar } from '../../supabase/functions/redefinir-senha/tratar.ts';

const ID = '00000000-0000-0000-0000-000000000001';
async function chamar({ corpo = { usuario_id: ID, senha: 'Provisoria1' }, cabecalhos = { Authorization: 'Bearer t', apikey: 'pub' }, banco = [204, null], auth = [200, {}] } = {}) {
  const chamadas = []; const logs = [];
  const original = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  const json = ([status, c]) => new Response(c === null ? null : JSON.stringify(c), { status });
  try {
    const r = await tratar(new Request('https://f', { method: 'POST', headers: cabecalhos, body: JSON.stringify(corpo) }), {
      env: (n) => ({ SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'servico' })[n],
      buscar: async (url, init) => { chamadas.push({ url, ...init }); return json(url.includes('/rpc/') ? banco : auth); },
    });
    return { status: r.status, corpo: await r.json(), chamadas, logs };
  } finally { console.error = original; }
}

test('pede licença com o token de quem chamou e só então usa a service role', async () => {
  const r = await chamar();
  assert.equal(r.status, 200);
  assert.deepEqual(r.chamadas.map((c) => [c.url, c.headers.Authorization]), [
    ['https://db/rest/v1/rpc/preparar_nova_senha', 'Bearer t'], [`https://db/auth/v1/admin/users/${ID}`, 'Bearer servico']]);
  assert.ok(!r.chamadas[0].body.includes('Provisoria1'), 'a senha não vai para o banco');
});
test('negado, sem login ou inválido: a senha não muda', async () => {
  const negado = await chamar({ banco: [403, { code: '42501', message: 'Você não pode redefinir a senha deste usuário.' }] });
  assert.deepEqual([negado.status, negado.corpo.erro, negado.chamadas.length], [403, 'Você não pode redefinir a senha deste usuário.', 1]);
  assert.equal((await chamar({ banco: [401, {}] })).status, 401);
  assert.equal((await chamar({ banco: [500, { message: 'interno' }] })).corpo.erro, 'Você não pode redefinir esta senha.');
  for (const c of [{ cabecalhos: {} }, { corpo: { usuario_id: '../x', senha: 'Provisoria1' } }, { corpo: { usuario_id: ID, senha: 'curta' } }, { corpo: null }]) {
    const r = await chamar(c);
    assert.ok(r.status >= 400 && r.chamadas.length === 0, JSON.stringify(c));
  }
});
test('falha do servidor não expõe a senha', async () => {
  const r = await chamar({ auth: [500, {}] });
  assert.equal(r.status, 500);
  assert.ok(!JSON.stringify([r.corpo, r.logs]).includes('Provisoria1'));
});
