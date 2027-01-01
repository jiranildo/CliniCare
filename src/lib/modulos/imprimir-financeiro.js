import { paraData } from '../datas.js';
import { escaparHtml as e } from '../ia-privacidade.js';
import { formatarDocumento } from './empresas.js';
import { moeda } from './financas.js';
import { imprimirPagina } from './imprimir-documento.js';
import { FORMAS, porExtenso, textoDaRegra } from './recibos.js';

const dia = (v) => paraData(v).toLocaleDateString('pt-BR');
const ESTILO = `
@page { size: A4; margin: 18mm; }
body { font: 12pt/1.6 Arial, sans-serif; color: #111; margin: 0; }
header { text-align: center; border-bottom: 1px solid #999; padding-bottom: 10px; }
header strong { font-size: 14pt; } header div, footer, .nota { font-size: 10pt; color: #444; }
.topo { display: flex; justify-content: space-between; align-items: baseline; margin: 24px 0 16px; }
h1 { font-size: 15pt; margin: 0; text-transform: uppercase; } .valor { font-size: 15pt; font-weight: bold; white-space: nowrap; }
p { overflow-wrap: anywhere; } dl { margin: 16px 0; } dl div { display: flex; gap: 8px; } dt { color: #444; } dd { margin: 0; font-weight: bold; }
.assinatura { margin: 64px auto 24px; width: 90mm; border-top: 1px solid #111; text-align: center; padding-top: 6px; break-inside: avoid; }
.cancelado { border: 2px solid #b91c1c; color: #b91c1c; padding: 8px; text-align: center; font-weight: bold; margin-top: 16px; }
.nota { border-top: 1px solid #ccc; padding-top: 8px; }
table { width: 100%; border-collapse: collapse; font-size: 10pt; } th, td { border-bottom: 1px solid #ccc; padding: 5px 6px; text-align: left; } .d { text-align: right; white-space: nowrap; } tr { break-inside: avoid; }`;
const pagina = (titulo, corpo) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${e(titulo)}</title><style>${ESTILO}</style></head><body>${corpo}</body></html>`;
const com = (valor, antes = '') => (valor ? `${antes}${e(valor)}` : '');

/** Recibo emitido: usa só o que foi guardado na emissão. */
export function paginaDoRecibo(r) {
  const m = r.emissor || {};
  const contato = [m.endereco, [m.cidade, m.estado].filter(Boolean).join('/'), m.telefone].filter(Boolean).join(' · ');
  const documento = r.pagador_documento && formatarDocumento(r.pagador_documento);
  const mesmo = r.pagador_nome === r.paciente_nome;
  const emitido = new Date(r.created_at).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  return pagina(`Recibo ${r.numero} - ${r.paciente_nome}`, `
<header><strong>${e(m.razao_social || m.empresa)}</strong>${m.razao_social && m.empresa && m.razao_social !== m.empresa ? `<div>${e(m.empresa)}</div>` : ''}${com(m.documento && formatarDocumento(m.documento), '<div>CNPJ/CPF ')}${m.documento ? '</div>' : ''}${contato ? `<div>${e(contato)}</div>` : ''}</header>
${r.cancelado_em ? `<p class="cancelado">RECIBO CANCELADO: ${e(r.cancelado_motivo)}</p>` : ''}
<div class="topo"><h1>Recibo nº ${e(r.numero)}</h1><span class="valor">${e(moeda(r.valor))}</span></div>
<p>Recebemos de <strong>${e(r.pagador_nome)}</strong>${documento ? `, CPF/CNPJ ${e(documento)}` : ''}, a quantia de <strong>${e(moeda(r.valor))}</strong> (${e(porExtenso(r.valor))}), referente a: ${e(r.descricao)}.</p>
<dl>
<div><dt>Paciente:</dt><dd>${e(r.paciente_nome)}${!mesmo && r.paciente_cpf ? `, CPF ${e(formatarDocumento(r.paciente_cpf))}` : ''}</dd></div>
<div><dt>Data do pagamento:</dt><dd>${e(dia(r.data_pagamento))}</dd></div>
${r.forma_pagamento ? `<div><dt>Forma:</dt><dd>${e(FORMAS[r.forma_pagamento] || r.forma_pagamento)}</dd></div>` : ''}
${m.profissional ? `<div><dt>Profissional:</dt><dd>${e([m.profissional, m.especialidade, m.registro].filter(Boolean).join(' · '))}</dd></div>` : ''}
</dl>
<p>${m.cidade ? `${e(m.cidade)}, ` : ''}${e(emitido)}.</p>
<div class="assinatura">${e(m.razao_social || m.empresa)}</div>
<p class="nota">Este recibo comprova o pagamento, mas não substitui a nota fiscal nem o Receita Saúde.</p>`);
}

/** Demonstrativo entregue ao profissional. */
export function paginaDoRepasse(r, itens, empresa) {
  return pagina(`Repasse - ${r.profissional_nome}`, `
<header><strong>${e(empresa)}</strong></header>
${r.cancelado_em ? `<p class="cancelado">REPASSE CANCELADO: ${e(r.cancelado_motivo)}</p>` : ''}
<div class="topo"><h1>Demonstrativo de repasse</h1><span class="valor">${e(moeda(r.valor))}</span></div>
<dl><div><dt>Profissional:</dt><dd>${e(r.profissional_nome)}</dd></div>
<div><dt>Pagamentos recebidos:</dt><dd>de ${e(dia(r.de))} a ${e(dia(r.ate))}</dd></div>
<div><dt>Regra:</dt><dd>${e(textoDaRegra({ tipo: r.regra_tipo, valor: r.regra_valor }))}</dd></div></dl>
<table><thead><tr><th>Pago em</th><th>Paciente</th><th>Descrição</th><th class="d">Recebido</th><th class="d">Repasse</th></tr></thead>
<tbody>${itens.map((i) => `<tr><td>${e(dia(i.data_pagamento))}</td><td>${e(i.paciente_nome)}</td><td>${e(i.descricao)}</td><td class="d">${e(moeda(i.recebido))}</td><td class="d">${e(moeda(i.valor))}</td></tr>`).join('')}</tbody>
<tfoot><tr><th colspan="3">Total (${itens.length})</th><th class="d">${e(moeda(r.recebido))}</th><th class="d">${e(moeda(r.valor))}</th></tr></tfoot></table>`);
}

export const imprimirRecibo = (r) => imprimirPagina(paginaDoRecibo(r));
export const imprimirRepasse = (...dados) => imprimirPagina(paginaDoRepasse(...dados));
