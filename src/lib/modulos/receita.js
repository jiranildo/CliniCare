/** Receita simples: monta o texto do documento e reconhece o que ela não pode levar. */
export const VIAS = ['Oral', 'Sublingual', 'Tópica', 'Oftálmica', 'Otológica', 'Nasal', 'Inalatória', 'Retal', 'Vaginal', 'Subcutânea', 'Intramuscular', 'Intravenosa'];
export const novoItem = () => ({ chave: crypto.randomUUID(), medicamento: '', via: 'Oral', quantidade: '', uso: '' });

/** Portais oficiais de assinatura e de conferência. */
export const PORTAL_ASSINAR = 'https://assinador.iti.br';
export const PORTAL_CONFERIR = 'https://validar.iti.gov.br';

const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/*
 * Nomes mais receitados, sem acento e pelo começo da palavra. NÃO é a lista completa da Anvisa: serve de
 * trava para o erro comum, e a tela avisa que a conferência é do profissional.
 */
const CONTROLADOS = `alprazolam bromazepam clonazepam diazepam lorazepam midazolam clobazam cloxazolam estazolam flunitrazepam flurazepam nitrazepam
zolpidem zopiclona eszopiclona fenobarbital metilfenidato lisdexanfetamina dexmetilfenidato modafinila sibutramina anfepramona femproporex mazindol
morfina codeina tramadol oxicodona metadona fentanil fentanila buprenorfina tapentadol hidromorfona petidina meperidina nalbufina
fluoxetina sertralina paroxetina citalopram escitalopram fluvoxamina venlafaxina desvenlafaxina duloxetina bupropiona mirtazapina trazodona vortioxetina
amitriptilina nortriptilina clomipramina imipramina agomelatina litio carbamazepina oxcarbazepina valpro divalproato lamotrigina topiramato
gabapentina pregabalina fenitoina levetiracetam lacosamida primidona vigabatrina quetiapina risperidona olanzapina aripiprazol clozapina haloperidol
clorpromazina levomepromazina ziprasidona paliperidona lurasidona periciazina sulpirida donepezila memantina rivastigmina galantamina biperideno
pramipexol isotretinoina acitretina talidomida testosterona nandrolona oxandrolona estanozolol oximetolona somatropina
cetamina escetamina canabidiol cannabis naltrexona dissulfiram buspirona atomoxetina rivotril ritalina venvanse`.split(/\s+/);
const RETIDOS = `amoxicilina ampicilina penicilina benzilpenicilina benzetacil oxacilina cefalexina cefadroxila cefaclor cefuroxima ceftriaxona cefixima cefazolina cefepima
azitromicina claritromicina eritromicina clindamicina ciprofloxacin levofloxacin moxifloxacin norfloxacin ofloxacin gatifloxacin doxiciclina minociclina tetraciclina limeciclina
sulfametoxazol sulfadiazina trimetoprima metronidazol secnidazol tinidazol nitrofurantoina fosfomicina gentamicina tobramicina amicacina neomicina bacitracina mupirocina
acido_fusidico retapamulina rifampicina rifamicina linezolida vancomicina cloranfenicol polimixina
semaglutida liraglutida dulaglutida exenatida lixisenatida tirzepatida ozempic wegovy mounjaro saxenda`.split(/\s+/).map((n) => n.replace('_', ' '));
const procurar = (nomes) => {
  const padrao = new RegExp(`\\b(?:${nomes.join('|')})[a-z]*`, 'g');
  return (texto) => [...new Set(semAcento(texto).match(padrao) || [])];
};
/** Controle especial: não pode sair em receita simples. */
export const controladosEm = procurar(CONTROLADOS);
/** Antibióticos e agonistas de GLP-1: a farmácia retém a receita. */
export const retidosEm = procurar(RETIDOS);

/** Itens agrupados por via, na ordem em que foram escritos, com numeração única. */
export function textoDaReceita({ endereco, itens, orientacoes }) {
  let n = 0;
  const grupos = [...new Set(itens.map((i) => i.via))].map((via) => [
    `VIA ${via.toUpperCase()}`,
    ...itens.filter((i) => i.via === via).map((i) => {
      n += 1;
      return `${n}. ${i.medicamento.trim()}\n   Quantidade: ${i.quantidade.trim()}\n   ${i.uso.trim().replace(/\n/g, '\n   ')}`;
    }),
  ].join('\n\n'));
  return [`Endereço: ${endereco.trim()}`, ...grupos, orientacoes?.trim() && `ORIENTAÇÕES\n\n${orientacoes.trim()}`].filter(Boolean).join('\n\n');
}

export const tipoReceita = (tipos) => tipos.find((t) => t.uso === 'documento' && t.ativo !== false && /^receita/i.test(t.nome.trim()));

/** Como o documento pode ser assinado. `digital: false` é papel, assinado à mão. */
export function comoAssinar({ tipo = '', titulo = '', conteudo = '' }) {
  const nome = `${tipo} ${titulo}`;
  if (/receita|prescri/i.test(nome)) {
    // "Alérgico a penicilina" nas orientações não é medicamento receitado.
    const receitado = conteudo.split(/\n\s*(?:orienta[çc][õo]es|recomenda[çc][õo]es)\b/i)[0];
    if (controladosEm(receitado).length) return { digital: false, motivo: 'Esta receita parece ter medicamento de controle especial. Use o receituário próprio, em papel: o CliniCare ainda não emite a versão digital.' };
    if (retidosEm(receitado).length) return { digital: false, motivo: 'Esta receita parece ter antibiótico ou outro medicamento que a farmácia retém. Imprima duas vias e assine à mão: a versão digital precisa do número da Anvisa (SNCR), que o CliniCare ainda não gera.' };
  }
  if (/atestado/i.test(nome)) return { digital: true, gov: false, motivo: 'Atestado médico digital só vale com certificado ICP-Brasil. A assinatura gov.br não serve.' };
  return { digital: true, gov: true, motivo: 'Vale a assinatura gov.br (conta prata ou ouro) ou o certificado ICP-Brasil.' };
}
