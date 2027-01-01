import React, { useState } from 'react';
import { KeyRound, PlugZap, Power, Settings2, Sparkles } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Painel } from '@/components/common/Blocos';
import { FormularioModal } from '@/components/common/FormularioModal';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { camposDoServico, paraConfig, paraFormulario, provedorDe, situacaoDe, TEM_MODELO } from '@/lib/modulos/integracoes';

const quando = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const Linha = ({ rotulo, children }) => (
  <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
    <dt className="text-slate-500">{rotulo}</dt>
    <dd className="font-semibold text-slate-800 text-right break-all">{children}</dd>
  </div>
);

/** Um serviço da Central: provedor, chave, teste e ativação. */
export function CartaoServico({ servico, titulo, descricao, aceite, config, gravar, children }) {
  const [aberto, setAberto] = useState(null);
  const [modelos, setModelos] = useState([]);
  const [ocupado, setOcupado] = useState(false);
  const p = provedorDe(servico, config?.provedor);
  const situacao = situacaoDe(servico, config);
  const temModelo = TEM_MODELO.includes(servico);

  const executar = async (acao) => {
    setOcupado(true);
    try {
      await acao();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Não foi possível concluir', description: e.message });
    } finally {
      await gravar.atualizar();
      setOcupado(false);
    }
  };
  const testar = () => executar(async () => {
    const r = await base44.integracoes.testar(servico);
    toast({ variant: r.ok ? undefined : 'destructive', title: r.ok ? 'Conexão testada' : 'Falha no teste', description: r.mensagem });
  });
  const buscarModelos = () => executar(async () => {
    const r = await base44.integracoes.modelos(servico);
    if (!r.ok) throw new Error(r.mensagem);
    setModelos(r.modelos.map((m) => ({ valor: m, rotulo: m })));
    setAberto('modelo');
  });
  const desligar = () => executar(() => gravar.salvar({ ativo: false }, config.id));
  const removerChave = () => {
    if (window.confirm('Remover a chave guardada? O serviço será desativado.')) executar(() => base44.integracoes.removerChave(servico));
  };

  return (
    <Painel titulo={titulo} acoes={<Etiqueta cor={situacao.cor}>{situacao.texto}</Etiqueta>}>
      <div className="p-5 space-y-4">
        <p className="text-sm text-slate-600">{descricao}</p>
        {config && (
          <dl className="space-y-1.5">
            <Linha rotulo="Provedor">{p.nome}</Linha>
            {temModelo && <Linha rotulo="Modelo">{config.opcoes?.modelo || '-'}</Linha>}
            <Linha rotulo="Chave">{config.chave_final ? `termina em ${config.chave_final}, de ${quando(config.chave_em)}` : 'não cadastrada'}</Linha>
            {config.testado_em && <Linha rotulo="Último teste">{quando(config.testado_em)}</Linha>}
            {config.aceite_em && <Linha rotulo="Uso dos dados confirmado por">{config.aceite_por}, em {quando(config.aceite_em)}</Linha>}
          </dl>
        )}
        {config?.teste_mensagem && (
          <p className={`text-sm rounded-lg border px-3 py-2 ${config.teste_ok ? 'text-emerald-800 bg-emerald-50 border-emerald-200' : 'text-rose-700 bg-rose-50 border-rose-200'}`}>{config.teste_mensagem}</p>
        )}
        {p.aviso && <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{p.aviso}</p>}
        {children}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={config ? 'outline' : 'default'} disabled={ocupado} onClick={() => setAberto('config')}><Settings2 /> {config ? 'Alterar' : 'Configurar'}</Button>
          {config && <Button size="sm" variant="outline" disabled={ocupado} onClick={() => setAberto('chave')}><KeyRound /> {config.chave_final ? 'Trocar chave' : 'Guardar chave'}</Button>}
          {config?.chave_final && !p.semTeste && <Button size="sm" variant="outline" disabled={ocupado} onClick={testar}><PlugZap /> Testar conexão</Button>}
          {config?.chave_final && temModelo && <Button size="sm" variant="outline" disabled={ocupado} onClick={buscarModelos}><Sparkles /> Escolher modelo</Button>}
          {config?.chave_final && <Button size="sm" variant="outline" disabled={ocupado} onClick={removerChave}>Remover chave</Button>}
          {config && servico !== 'assinatura' && (config.ativo
            ? <Button size="sm" variant="outline" disabled={ocupado} onClick={desligar}><Power /> Desativar</Button>
            : <Button size="sm" disabled={ocupado || !config.chave_final} onClick={() => setAberto('ativar')}><Power /> Ativar</Button>)}
        </div>
      </div>

      {aberto === 'config' && <FormularioModal titulo={titulo} campos={camposDoServico(servico)} registro={paraFormulario(config)}
        aoSalvar={(d) => gravar.salvar(paraConfig(servico, d), config?.id)} aoFechar={() => setAberto(null)} />}
      {aberto === 'chave' && <FormularioModal titulo={`Chave: ${p.nome}`} registro={{}} textoSalvar="Guardar"
        campos={[{ nome: 'chave', rotulo: p.chave, tipo: 'senha', obrigatorio: true, largo: true }, ...(p.chave2 ? [{ nome: 'chave2', rotulo: p.chave2, tipo: 'senha', obrigatorio: true, largo: true }] : [])]}
        aoSalvar={async (d) => { await base44.integracoes.salvarChave(servico, d); await gravar.atualizar(); }} aoFechar={() => setAberto(null)}>
        <p className="text-sm text-slate-600">Onde encontrar: {p.onde}. A chave é cifrada no servidor e não aparece de novo, nem para você. A tela mostra só os 4 últimos caracteres.</p>
      </FormularioModal>}
      {aberto === 'modelo' && <FormularioModal titulo="Escolher modelo" registro={{ modelo: modelos.some((m) => m.valor === config.opcoes?.modelo) ? config.opcoes.modelo : '' }}
        campos={[{ nome: 'modelo', rotulo: 'Modelo', opcoes: modelos, obrigatorio: true, largo: true, dica: `Lista informada agora pelo provedor. Escolha um modelo de ${servico === 'ia' ? 'texto' : 'transcrição'}; o preço está no site dele.` }]}
        aoSalvar={(d) => gravar.salvar({ opcoes: { ...config.opcoes, modelo: d.modelo } }, config.id)} aoFechar={() => setAberto(null)} />}
      {aberto === 'ativar' && <FormularioModal titulo={`Ativar ${titulo}`} registro={{}} textoSalvar="Ativar"
        campos={[{ nome: 'aceite', rotulo: 'Confirmo em nome da empresa', tipo: 'sim-nao', padrao: false, largo: true, dica: 'Seu nome e a data ficam registrados.' }]}
        aoSalvar={(d) => { if (!d.aceite) throw new Error('É preciso confirmar para ativar.'); return gravar.salvar({ aceite: true, ativo: true }, config.id); }} aoFechar={() => setAberto(null)}>
        <p className="text-sm text-slate-600">{aceite}</p>
      </FormularioModal>}
    </Painel>
  );
}
