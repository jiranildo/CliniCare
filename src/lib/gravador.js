/**
 * Grava a sessão em trechos e envia um por vez, na ordem. O áudio fica só na memória e é solto depois de transcrito.
 * Não depende do React: se a tela fechar, o microfone para e o que já foi gravado termina de ser enviado.
 */
const TRECHO = 5 * 60 * 1000; // cabe no limite dos provedores e perde pouco se algo falhar
const FORMATOS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

export const podeGravar = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

const MOTIVOS = {
  NotAllowedError: 'O navegador não tem permissão para usar o microfone. Libere no cadeado ao lado do endereço.',
  NotFoundError: 'Nenhum microfone foi encontrado.',
  NotReadableError: 'O microfone está em uso por outro programa.',
};

/** `enviar({ audio, segundos })` precisa falhar com uma mensagem que possa ser mostrada. */
export function criarGravador({ enviar, trecho = TRECHO, midia = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } }), Gravador = globalThis.MediaRecorder, taxa = 32000 }) {
  let estado = { gravando: false, segundos: 0, pendentes: 0, erro: '', aviso: '' };
  const ouvintes = new Set();
  const fila = [];
  let fluxo; let atual; let inicio = 0; let anteriores = 0; let relogio; let enviando = false; let abrindo = false; let desistiu = false; let descartado = false; let tela;

  const mudar = (novo) => {
    estado = { ...estado, ...novo };
    ouvintes.forEach((f) => f());
  };

  async function esvaziar() {
    if (enviando) return;
    enviando = true;
    while (fila.length && !estado.erro) {
      const [primeiro] = fila;
      try {
        await enviar(primeiro);
        if (fila[0] === primeiro) fila.shift();
        mudar({ pendentes: fila.length });
      } catch (e) {
        if (!descartado) mudar({ erro: e?.message || 'O trecho não foi transcrito.' });
      }
    }
    enviando = false;
  }

  function abrirTrecho() {
    const tipo = FORMATOS.find((f) => Gravador.isTypeSupported(f));
    const g = new Gravador(fluxo, { mimeType: tipo, audioBitsPerSecond: taxa });
    const comeco = Date.now();
    const partes = [];
    g.ondataavailable = (e) => { if (e.data?.size) partes.push(e.data); };
    g.onstop = () => {
      if (descartado) return;
      // Parou sem ninguém pedir: melhor avisar do que parecer que segue gravando.
      if (!g.fim) parar('A gravação foi interrompida pelo navegador.');
      const segundos = Math.round(((g.fim || Date.now()) - comeco) / 1000);
      // Menos de um segundo é só o clique no botão.
      if (partes.length && segundos >= 1) fila.push({ audio: new Blob(partes, { type: g.mimeType || tipo }), segundos });
      mudar({ pendentes: fila.length });
      esvaziar();
    };
    g.start();
    atual = { g, comeco };
  }
  function fecharTrecho() {
    if (!atual) return;
    atual.g.fim = Date.now();
    if (atual.g.state !== 'inactive') atual.g.stop();
    atual = undefined;
  }

  function parar(aviso = '') {
    if (abrindo) desistiu = true;
    if (!estado.gravando) return;
    clearInterval(relogio);
    anteriores += Date.now() - inicio;
    // O trecho que está fechando já conta como pendente, para ninguém concluir o atendimento antes dele.
    mudar({ gravando: false, segundos: Math.round(anteriores / 1000), pendentes: fila.length + 1, aviso });
    fecharTrecho();
    fluxo.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    tela?.release?.().catch(() => {});
    tela = undefined;
  }

  return {
    estado: () => estado,
    ouvir: (f) => { ouvintes.add(f); return () => ouvintes.delete(f); },
    parado: () => !estado.gravando && !fila.length && !enviando && !estado.pendentes,
    async iniciar() {
      if (estado.gravando || abrindo) return;
      abrindo = true;
      desistiu = false;
      descartado = false;
      try {
        fluxo = await midia();
        // Saiu da tela com o pedido de permissão aberto: não grava.
        if (desistiu) {
          fluxo.getTracks().forEach((t) => t.stop());
          return;
        }
        fluxo.getTracks().forEach((t) => { t.onended = () => parar('O microfone foi desligado. A gravação parou.'); });
        inicio = Date.now();
        abrirTrecho();
      } catch (e) {
        fluxo?.getTracks().forEach((t) => t.stop());
        throw new Error(MOTIVOS[e?.name] || 'Não foi possível usar o microfone.');
      } finally {
        abrindo = false;
      }
      mudar({ gravando: true, aviso: '' });
      relogio = setInterval(() => {
        if (Date.now() - atual.comeco >= trecho) {
          fecharTrecho();
          abrirTrecho();
        }
        mudar({ segundos: Math.round((anteriores + Date.now() - inicio) / 1000) });
      }, 1000);
      // Em celular e tablet, a tela apagada interrompe a gravação.
      globalThis.navigator?.wakeLock?.request('screen').then((t) => { if (estado.gravando) tela = t; else t.release(); }).catch(() => {});
    },
    parar,
    tentarDeNovo() {
      mudar({ erro: '' });
      return esvaziar();
    },
    /** Desiste do trecho que falhou e segue com os próximos. */
    pularTrecho() {
      fila.shift();
      mudar({ erro: '', pendentes: fila.length });
      return esvaziar();
    },
    /** O paciente retirou a autorização: nada mais é enviado. */
    descartar() {
      descartado = true;
      parar();
      fila.length = 0;
      mudar({ pendentes: 0, erro: '', segundos: 0 });
      anteriores = 0;
    },
  };
}
