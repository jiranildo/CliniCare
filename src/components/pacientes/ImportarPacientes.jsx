import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Tabela } from '@/components/common/Blocos';
import { CLASSE_CAMPO } from '@/components/common/FormularioModal';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/ui/button';
import { CAMPOS_IMPORTACAO, decodificar, interpretar, lerCsv, LIMITE_LINHAS, modeloCsv, repetidos, separarCabecalho, sugerirColunas } from '@/lib/modulos/importar-pacientes';
import { QUALQUER_PROFISSIONAL } from '@/lib/modulos/equipe-paciente';

const ROTULO = 'block text-xs font-semibold text-slate-600 mb-1';
const MOSTRAR = 200;

async function lerPlanilha(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('A planilha passa de 10 MB.');
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    return readSheet(file).catch(() => { throw new Error('Não foi possível ler a planilha. Salve de novo como .xlsx ou .csv, sem senha.'); });
  }
  if (/\.(csv|txt)$/i.test(file.name)) return lerCsv(decodificar(new Uint8Array(await file.arrayBuffer())));
  throw new Error('Envie um arquivo .xlsx ou .csv. Planilha .xls antiga: abra e salve como .xlsx.');
}
function baixarModelo() {
  const url = URL.createObjectURL(new Blob([modeloCsv()], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: 'modelo-pacientes.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Escolhe a planilha, confere as colunas e as linhas e cadastra tudo de uma vez. */
export default function ImportarPacientes({ pacientes, aoFechar }) {
  const cliente = useQueryClient();
  const [planilha, setPlanilha] = useState(null); // { nome, colunas, dados }
  const [mapa, setMapa] = useState({});
  const [profissional, setProfissional] = useState('');
  const [estado, setEstado] = useState({ ocupado: false, erro: '' });
  const [resultado, setResultado] = useState(null);
  const { data: profissionais = [] } = useQuery({ queryKey: ['profissionais-equipe'], queryFn: () => base44.acessos.listarProfissionais() });

  const linhas = useMemo(() => {
    if (!planilha) return [];
    const lidas = planilha.dados.map((l) => interpretar(l, mapa));
    const validas = lidas.filter((l) => !l.erro);
    const ja = new Set(repetidos(validas.map((l) => l.dados), pacientes).map((n) => validas[n - 1]));
    return lidas.map((l) => ({ ...l, id: l.numero, repetido: ja.has(l) }));
  }, [planilha, mapa, pacientes]);
  const entram = linhas.filter((l) => !l.erro && !l.repetido);
  const comProblema = linhas.filter((l) => l.erro || l.repetido || l.avisos.length);
  const contar = (f) => linhas.filter(f).length;

  const escolher = async (e) => {
    const [file] = e.target.files;
    if (!file) return;
    setEstado({ ocupado: true, erro: '' });
    setPlanilha(null);
    try {
      const { colunas, dados } = separarCabecalho(await lerPlanilha(file));
      if (!dados.length) throw new Error('A planilha não tem linhas abaixo do título das colunas.');
      if (dados.length > LIMITE_LINHAS) throw new Error(`A planilha tem ${dados.length} linhas. Divida em partes de até ${LIMITE_LINHAS}.`);
      setMapa(sugerirColunas(colunas));
      setPlanilha({ nome: file.name, colunas, dados });
      setEstado({ ocupado: false, erro: '' });
    } catch (erro) {
      setEstado({ ocupado: false, erro: erro.message });
    }
  };
  const ligar = (campo, coluna) => setMapa((m) => {
    const novo = { ...m };
    if (coluna === '') delete novo[campo]; else novo[campo] = Number(coluna);
    return novo;
  });
  const importar = async () => {
    setEstado({ ocupado: true, erro: '' });
    try {
      const r = await base44.acessos.importarPacientes(entram.map((l) => l.dados), profissional);
      cliente.invalidateQueries({ queryKey: ['pacientes'] });
      cliente.invalidateQueries({ queryKey: ['paciente-acessos'] });
      // O banco confere de novo: alguém pode ter cadastrado a mesma pessoa enquanto isso.
      setResultado({ criados: r.criados, puladas: [...linhas.filter((l) => l.erro || l.repetido).map((l) => l.numero), ...r.repetidos.map((n) => entram[n - 1].numero)].sort((a, b) => a - b) });
      setEstado({ ocupado: false, erro: '' });
    } catch (erro) {
      setEstado({ ocupado: false, erro: `Nenhum paciente foi cadastrado. ${erro.message}` });
    }
  };

  return (
    <Modal aoFechar={() => { if (!estado.ocupado) aoFechar(); }} confirmarAoDescartar={!resultado}>
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <h2 className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 text-lg font-black text-[#1B365D]">Importar pacientes de uma planilha</h2>
        <div className="p-6 overflow-y-auto rolagem-suave space-y-5">
          {resultado ? (
            <div role="status" className="space-y-2 text-sm text-slate-700">
              <p className="text-base font-bold text-slate-900">{resultado.criados} paciente(s) cadastrado(s).</p>
              {resultado.puladas.length > 0 && <p className="break-words">Linhas da planilha que ficaram de fora, por falta de nome ou por já existirem: {resultado.puladas.join(', ')}.</p>}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <label className="block"><span className={ROTULO}>Planilha (.xlsx ou .csv, até {LIMITE_LINHAS} linhas)</span>
                  <input type="file" accept=".xlsx,.csv,.txt" disabled={estado.ocupado} onChange={escolher} className="block w-full text-sm" />
                </label>
                <Button type="button" size="sm" variant="outline" onClick={baixarModelo}><Download /> Baixar modelo</Button>
              </div>
              {!planilha && <p className="text-sm text-slate-600">A primeira linha precisa ter o título das colunas. No Excel, só a primeira aba é lida. Nada é gravado antes de você conferir.</p>}
              {planilha && (
                <>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-bold text-slate-800">1. Confira as colunas</legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {Object.entries(CAMPOS_IMPORTACAO).map(([campo, { rotulo }]) => (
                        <label key={campo} className="block"><span className={ROTULO}>{rotulo}{campo === 'nome_completo' && ' *'}</span>
                          <select value={mapa[campo] ?? ''} onChange={(e) => ligar(campo, e.target.value)} className={CLASSE_CAMPO}>
                            <option value="">Não importar</option>
                            {planilha.colunas.map((c, n) => <option key={n} value={n}>{c}</option>)}
                          </select>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <label className="block max-w-md"><span className="block text-sm font-bold text-slate-800 mb-1">2. Quem atende estes pacientes</span>
                    <select value={profissional} onChange={(e) => setProfissional(e.target.value)} className={CLASSE_CAMPO}>
                      <option value="">{QUALQUER_PROFISSIONAL}</option>
                      {profissionais.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                    </select>
                    <span className="block text-[11px] text-slate-500 mt-1">Escolhendo alguém, só essa pessoa vê o prontuário. Dá para mudar depois em cada cadastro.</span>
                  </label>
                  <div className="space-y-2">
                    <p className="text-sm font-bold text-slate-800">3. Confira as linhas</p>
                    <div className="flex flex-wrap gap-2">
                      <Etiqueta cor="verde">{entram.length} para cadastrar</Etiqueta>
                      <Etiqueta cor="amarelo">{contar((l) => !l.erro && !l.repetido && l.avisos.length)} com aviso</Etiqueta>
                      <Etiqueta cor="cinza">{contar((l) => l.repetido)} já cadastrado(s)</Etiqueta>
                      <Etiqueta cor="vermelho">{contar((l) => l.erro)} sem nome</Etiqueta>
                    </div>
                    {comProblema.length > 0 && <p className="text-xs text-slate-500">As linhas com aviso vêm primeiro. Um dado inválido fica de fora, mas o paciente é cadastrado.</p>}
                    <div className="border border-slate-200 rounded-xl max-h-80 overflow-y-auto rolagem-suave">
                      <Tabela linhas={[...comProblema, ...linhas.filter((l) => !comProblema.includes(l))].slice(0, MOSTRAR)} colunas={[
                        { titulo: 'Linha', valor: (l) => l.numero },
                        { titulo: 'Nome', valor: (l) => l.dados.nome_completo || '-' },
                        { titulo: 'CPF', valor: (l) => l.dados.cpf || '-' },
                        { titulo: 'Nascimento', valor: (l) => l.dados.data_nascimento?.split('-').reverse().join('/') || '-' },
                        { titulo: 'Telefone', valor: (l) => l.dados.telefone || '-' },
                        { titulo: 'Situação', valor: (l) => (l.erro ? <span className="text-rose-700">{l.erro}</span> : l.repetido ? 'Já cadastrado' : l.avisos.join('; ') || 'Certo') },
                      ]} />
                    </div>
                    {linhas.length > MOSTRAR && <p className="text-xs text-slate-500">Mostrando {MOSTRAR} de {linhas.length} linhas.</p>}
                  </div>
                </>
              )}
            </>
          )}
          {estado.erro && <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{estado.erro}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          {resultado ? <Button type="button" onClick={aoFechar}>Fechar</Button> : (
            <>
              <Button type="button" variant="outline" disabled={estado.ocupado} onClick={aoFechar}>Cancelar</Button>
              <Button type="button" disabled={estado.ocupado || !entram.length} onClick={importar}>{estado.ocupado ? 'Aguarde...' : `Cadastrar ${entram.length || ''} paciente(s)`}</Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
