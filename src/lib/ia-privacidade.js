/**
 * Troca dados que identificam o paciente por marcadores antes de enviar texto à IA e
 * devolve os nomes na resposta. Reduz a exposição, mas não garante anonimato: nomes de
 * terceiros citados em texto livre não são detectados.
 */
const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LETRA = '\\p{L}\\p{N}';
const palavra = (t, flags) => new RegExp(`(?<![${LETRA}])${escapar(t)}(?![${LETRA}])`, flags);

const PADROES = [
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[EMAIL]'],
  [/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g, '[CPF]'],
  [/(?<!\d)(\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}(?!\d)/g, '[TELEFONE]'],
  [/(?<!\d)\d{5}-\d{3}(?!\d)/g, '[CEP]'],
];

export function criarMascara(paciente = {}) {
  const pessoas = [
    // O nome social vem antes: é ele que volta na resposta.
    ['[PACIENTE]', paciente.nome_social],
    ['[PACIENTE]', paciente.nome_completo],
    ['[RESPONSAVEL_LEGAL]', paciente.nome_responsavel_legal],
    ['[RESPONSAVEL_FINANCEIRO]', paciente.nome_responsavel_financeiro],
  ].filter(([, nome]) => nome?.trim());
  const valores = [
    ['[ENDERECO]', paciente.endereco],
    ['[CONVENIO]', paciente.numero_convenio],
    ['[RG]', paciente.rg_responsavel_legal],
  ].filter(([, v]) => v?.trim().length >= 4);

  return {
    ocultar(texto) {
      let t = String(texto ?? '');
      [...pessoas, ...valores].forEach(([marca, valor]) => {
        t = t.replace(palavra(valor.trim(), 'giu'), marca);
      });
      PADROES.forEach(([padrao, marca]) => {
        t = t.replace(padrao, marca);
      });
      // Partes do nome só com a grafia do cadastro: "Costa" é nome, "costa" é texto clínico.
      pessoas.forEach(([marca, nome]) => {
        nome.trim().split(/\s+/).filter((p) => p.length >= 3 && /^\p{Lu}/u.test(p)).forEach((parte) => {
          t = t.replace(palavra(parte, 'gu'), marca);
        });
        t = t.replace(new RegExp(`${escapar(marca)}(\\s+${escapar(marca)})+`, 'g'), marca);
      });
      return t;
    },
    restaurar(texto) {
      return pessoas.reduce((t, [marca, nome]) => t.split(marca).join(nome.trim()), String(texto ?? ''));
    },
  };
}

export function idadeEmAnos(dataNascimento, hoje = new Date()) {
  const [ano, mes, dia] = String(dataNascimento || '').slice(0, 10).split('-').map(Number);
  if (!ano || !mes || !dia) return null;
  const fezAniversario = hoje.getMonth() + 1 > mes || (hoje.getMonth() + 1 === mes && hoje.getDate() >= dia);
  return hoje.getFullYear() - ano - (fezAniversario ? 0 : 1);
}

export const escaparHtml = (t) =>
  String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
