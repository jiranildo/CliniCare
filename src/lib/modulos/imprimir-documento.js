import { escaparHtml as e } from '../ia-privacidade.js';

/** Página A4 do documento emitido: usa só o que foi guardado na emissão. */
export function paginaDoDocumento(doc) {
  const m = doc.emissor || {};
  const nome = doc.paciente_nome_social || doc.paciente_nome;
  const civil = doc.paciente_nome_social && doc.mostrar_nome_civil !== false ? ` · Nome civil: ${e(doc.paciente_nome)}` : '';
  const data = new Date(doc.created_at).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  const contato = [m.endereco, [m.cidade, m.estado].filter(Boolean).join('/'), m.telefone].filter(Boolean).join(' · ');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${e(doc.titulo)} - ${e(nome)}</title><style>
@page { size: A4; margin: 20mm 18mm; @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 9pt Arial, sans-serif; color: #444; } }
body { font: 12pt/1.6 Arial, sans-serif; color: #111; margin: 0; }
header { text-align: center; border-bottom: 1px solid #999; padding-bottom: 10px; }
header strong { font-size: 14pt; } header div, footer { font-size: 10pt; color: #444; }
h1 { font-size: 14pt; text-align: center; margin: 28px 0; text-transform: uppercase; }
.texto { white-space: pre-wrap; overflow-wrap: anywhere; min-height: 90mm; }
.assinatura { margin: 60px auto 0; width: 80mm; border-top: 1px solid #111; text-align: center; padding-top: 6px; break-inside: avoid; }
.cancelado { border: 2px solid #b91c1c; color: #b91c1c; padding: 8px; text-align: center; font-weight: bold; margin-top: 16px; }
</style></head><body>
<header><strong>${e(m.empresa)}</strong>${m.documento ? `<div>${e(m.documento)}</div>` : ''}${contato ? `<div>${e(contato)}</div>` : ''}</header>
${doc.cancelado_em ? `<p class="cancelado">DOCUMENTO CANCELADO: ${e(doc.cancelado_motivo)}</p>` : ''}
<h1>${e(doc.titulo)}</h1>
<p class="paciente">Paciente: <strong>${e(nome)}</strong>${civil}${doc.paciente_cpf ? ` · CPF ${e(doc.paciente_cpf)}` : ''}</p>
<div class="texto">${e(doc.conteudo)}</div>
<p>${m.cidade ? `${e(m.cidade)}, ` : ''}${e(data)}.</p>
<div class="assinatura">${e(m.profissional)}<br>${m.especialidade ? `${e(m.especialidade)}<br>` : ''}${m.registro ? e(m.registro) : 'Registro: ____________'}</div>
</body></html>`;
}

/** Abre a impressão do navegador, de onde também se salva em PDF. */
export function imprimirPagina(html) {
  const quadro = document.createElement('iframe');
  quadro.title = 'Impressão';
  quadro.style.cssText = 'position:fixed;width:0;height:0;border:0';
  quadro.srcdoc = html;
  quadro.onload = () => {
    quadro.contentWindow.onafterprint = () => quadro.remove();
    quadro.contentWindow.focus();
    quadro.contentWindow.print();
  };
  document.body.append(quadro);
}
export const imprimirDocumento = (doc) => imprimirPagina(paginaDoDocumento(doc));
