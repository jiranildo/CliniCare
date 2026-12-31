/**
 * Envio do lembrete pelo WhatsApp. O modelo aprovado recebe, nesta ordem:
 * {{1}} primeiro nome, {{2}} clínica, {{3}} data, {{4}} horário.
 * Nada sobre especialidade, profissional ou motivo: outra pessoa pode ler o aparelho.
 */
import { ErroProvedor, Falha, pedir } from './http.ts';

const META = 'https://graph.facebook.com/v27.0';
const D360 = 'https://waba-v2.360dialog.io';
const TWILIO = 'https://api.twilio.com/2010-04-01/Accounts';
const ZAPI = 'https://api.z-api.io/instances';

const campo = (opcoes, nome, formato, rotulo) => {
  const valor = String(opcoes?.[nome] || '').trim();
  if (!formato.test(valor)) throw new Falha(400, `Revise o campo "${rotulo}" do WhatsApp na Central de Integração.`);
  return valor;
};
const json = (corpo, cabecalhos) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...cabecalhos }, body: JSON.stringify(corpo) });
const valores = (l) => [l.paciente, l.empresa, l.data, l.horario].map((v) => String(v || '-').replace(/\s+/g, ' ').trim());

const modeloDaMeta = (o, l) => ({
  messaging_product: 'whatsapp', recipient_type: 'individual', to: l.telefone, type: 'template',
  template: {
    name: campo(o, 'modelo', /^[a-z0-9_]{1,512}$/, 'Nome do modelo'),
    language: { code: campo({ idioma: 'pt_BR', ...o }, 'idioma', /^[a-z]{2}(_[A-Z]{2})?$/, 'Idioma do modelo') },
    components: [{ type: 'body', parameters: valores(l).map((text) => ({ type: 'text', text })) }],
  },
});
const idDaMeta = (d) => d.messages?.[0]?.id;

const twilio = (o, s) => {
  const conta = campo(o, 'conta', /^AC[0-9a-f]{32}$/i, 'Account SID');
  return { url: `${TWILIO}/${conta}`, cabecalhos: { Authorization: `Basic ${btoa(`${conta}:${s.chave}`)}` } };
};
const zapi = (o, s) => ({
  url: `${ZAPI}/${campo(o, 'instancia', /^[\w-]{8,64}$/, 'ID da instância')}/token/${encodeURIComponent(s.chave)}`,
  cabecalhos: { 'Client-Token': s.chave2 || '' },
});

const PROVEDORES = {
  meta: {
    enviar: async (o, s, l, buscar) => idDaMeta(await pedir(buscar, `${META}/${campo(o, 'numero_id', /^\d{5,30}$/, 'ID do número')}/messages`,
      json(modeloDaMeta(o, l), { Authorization: `Bearer ${s.chave}` }))),
    testar: async (o, s, buscar) => {
      const d = await pedir(buscar, `${META}/${campo(o, 'numero_id', /^\d{5,30}$/, 'ID do número')}?fields=display_phone_number,verified_name`, { headers: { Authorization: `Bearer ${s.chave}` } });
      return `Conectado ao número ${d.display_phone_number || 'informado'}.`;
    },
  },
  d360: {
    enviar: async (o, s, l, buscar) => idDaMeta(await pedir(buscar, `${D360}/messages`, json(modeloDaMeta(o, l), { 'D360-API-KEY': s.chave }))),
  },
  twilio: {
    enviar: async (o, s, l, buscar) => {
      const { url, cabecalhos } = twilio(o, s);
      const d = await pedir(buscar, `${url}/Messages.json`, {
        method: 'POST',
        headers: { ...cabecalhos, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          From: `whatsapp:${campo(o, 'remetente', /^\+\d{10,15}$/, 'Número remetente')}`, To: `whatsapp:+${l.telefone}`,
          ContentSid: campo(o, 'modelo', /^HX[0-9a-f]{32}$/i, 'Nome do modelo'),
          ContentVariables: JSON.stringify(Object.fromEntries(valores(l).map((v, i) => [i + 1, v]))),
        }).toString(),
      });
      return d.sid;
    },
    testar: async (o, s, buscar) => {
      const { url, cabecalhos } = twilio(o, s);
      const d = await pedir(buscar, `${url}.json`, { headers: cabecalhos });
      if (d.status !== 'active') throw new ErroProvedor('a conta não está ativa');
      return 'Conta da Twilio ativa.';
    },
  },
  zapi: {
    enviar: async (o, s, l, buscar) => {
      const { url, cabecalhos } = zapi(o, s);
      const [paciente, empresa, data, horario] = valores(l);
      const d = await pedir(buscar, `${url}/send-text`, json({
        phone: l.telefone,
        message: `Olá, ${paciente}! Lembramos da sua consulta na ${empresa} em ${data}, às ${horario}. Para remarcar ou cancelar, fale com a clínica.`,
      }, cabecalhos));
      return d.messageId || d.id;
    },
    testar: async (o, s, buscar) => {
      const { url, cabecalhos } = zapi(o, s);
      const d = await pedir(buscar, `${url}/status`, { headers: cabecalhos });
      if (!d.connected) throw new ErroProvedor('a instância não está conectada a um aparelho');
      return 'Instância conectada.';
    },
  },
};
const de = (provedor) => {
  if (!Object.hasOwn(PROVEDORES, provedor)) throw new Falha(400, 'Provedor de WhatsApp desconhecido.');
  return PROVEDORES[provedor];
};
export async function enviarLembrete({ provedor, opcoes, segredos, lembrete, buscar }) {
  const id = await de(provedor).enviar(opcoes, segredos, lembrete, buscar);
  if (!id) throw new ErroProvedor('o provedor não confirmou o envio');
  return String(id);
}
export async function testarWhatsApp({ provedor, opcoes, segredos, buscar }) {
  const p = de(provedor);
  if (!p.testar) throw new Falha(409, 'Este provedor não oferece teste sem enviar mensagem. Ative e envie um lembrete para conferir.');
  return p.testar(opcoes, segredos, buscar);
}
