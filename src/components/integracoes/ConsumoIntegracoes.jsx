import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { provedorDe, usoDoLimite } from '@/lib/modulos/integracoes';

const n = (v) => Number(v || 0).toLocaleString('pt-BR');
const quando = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const BARRA = { verde: 'bg-emerald-500', amarelo: 'bg-amber-500', vermelho: 'bg-rose-500' };
const SITUACAO = { enviado: ['verde', 'Enviado'], enviando: ['amarelo', 'Sem confirmação'], erro: ['vermelho', 'Não enviado'] };

function Limite({ rotulo, usado, limite, extra }) {
  const u = usoDoLimite(usado, limite);
  return (
    <div className="bg-white border border-slate-200/80 rounded-2xl p-5">
      <p className="text-xs font-semibold text-slate-500">{rotulo}</p>
      <p className="text-lg font-extrabold mt-1 text-slate-900">{u.texto}</p>
      {u.parte !== null && (
        <div role="progressbar" aria-label={rotulo} aria-valuenow={u.parte} aria-valuemin={0} aria-valuemax={100} className="h-2 mt-3 rounded-full bg-slate-100 overflow-hidden">
          <div className={`h-full ${BARRA[u.cor]}`} style={{ width: `${u.parte}%` }} />
        </div>
      )}
      <p className="text-xs text-slate-500 mt-2">{extra}</p>
    </div>
  );
}

/** Tokens e mensagens do mês, por pessoa e por modelo. */
export function ConsumoIntegracoes({ configs }) {
  const { data: c, isLoading } = useQuery({ queryKey: ['IntegracaoConfig', 'consumo'], queryFn: () => base44.integracoes.consumo() });
  const de = (servico) => configs.find((x) => x.servico === servico);
  const limitePessoa = de('ia')?.limite_usuario_mes;
  const minutos = (segundos) => Math.ceil((segundos || 0) / 60);
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Limite rotulo="Tokens de IA neste mês" usado={c?.ia || 0} limite={de('ia')?.limite_mes} extra={`${n(c?.pedidos)} pedidos. Ao chegar ao limite, novos pedidos são recusados até o mês seguinte.`} />
        <Limite rotulo="Minutos transcritos neste mês" usado={minutos(c?.transcricao)} limite={de('transcricao')?.limite_mes} extra="Conta o tempo gravado e enviado ao provedor." />
        <Limite rotulo="Mensagens de WhatsApp neste mês" usado={c?.whatsapp || 0} limite={de('whatsapp')?.limite_mes} extra={`${n(c?.whatsapp_erros)} não enviadas.`} />
      </div>
      <Painel titulo="Tokens por usuário, neste mês">
        <Tabela linhas={c?.usuarios || []} carregando={isLoading} vazio="Nenhum uso neste mês." colunas={[
          { titulo: 'Usuário', valor: (u) => <span className="font-semibold text-slate-800">{u.nome}</span> },
          { titulo: 'Pedidos', valor: (u) => n(u.pedidos), direita: true },
          { titulo: 'Tokens', valor: (u) => usoDoLimite(u.tokens, limitePessoa).texto.replace(' usados, sem limite', ''), direita: true },
        ]} />
      </Painel>
      <Painel titulo="Tokens por modelo, neste mês">
        <Tabela linhas={c?.modelos || []} carregando={isLoading} vazio="Nenhum uso neste mês." colunas={[
          { titulo: 'Modelo', valor: (m) => <span className="font-semibold text-slate-800">{m.modelo}</span> },
          { titulo: 'Provedor', valor: (m) => provedorDe('ia', m.provedor).nome },
          { titulo: 'Enviados', valor: (m) => n(m.entrada), direita: true }, { titulo: 'Recebidos', valor: (m) => n(m.saida), direita: true },
          { titulo: 'Total', valor: (m) => n(m.tokens), direita: true },
        ]} />
      </Painel>
      <Painel titulo="Transcrição por usuário, neste mês">
        <Tabela linhas={c?.transcricao_usuarios || []} carregando={isLoading} vazio="Nenhuma sessão transcrita neste mês." colunas={[
          { titulo: 'Usuário', valor: (u) => <span className="font-semibold text-slate-800">{u.nome}</span> },
          { titulo: 'Sessões', valor: (u) => n(u.sessoes), direita: true },
          { titulo: 'Minutos', valor: (u) => usoDoLimite(minutos(u.segundos), de('transcricao')?.limite_usuario_mes).texto.replace(' usados, sem limite', ''), direita: true },
        ]} />
      </Painel>
      <Painel titulo="Últimos lembretes de WhatsApp">
        <Tabela linhas={c?.envios || []} carregando={isLoading} vazio="Nenhum lembrete enviado." colunas={[
          { titulo: 'Quando', valor: (e) => quando(e.created_at) },
          { titulo: 'Consulta', valor: (e) => `${e.data.split('-').reverse().join('/')}, ${e.horario}` },
          { titulo: 'Enviado por', valor: (e) => (e.automatico ? 'Automático' : e.usuario_nome || '-') },
          { titulo: 'Situação', valor: (e) => <Etiqueta cor={SITUACAO[e.situacao]?.[0]}>{SITUACAO[e.situacao]?.[1]}</Etiqueta> },
          { titulo: 'Motivo', valor: (e) => e.erro || '-' },
        ]} />
      </Painel>
    </>
  );
}
