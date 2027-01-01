import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Complementos } from '@/components/atendimento/Complementos';
import { FormularioModal } from '@/components/common/FormularioModal';
import { LeituraDaFicha } from '@/components/especialidades/FichaEspecialidade';
import { AnexosDoAtendimento } from '@/components/prontuarios/Anexos';
import { DentesDoAtendimento } from '@/components/prontuarios/ProntuarioDentesTab';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { concluido } from '@/lib/modulos/atendimento';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';

const TEXTOS = {
  queixa: 'Queixa', evolucao: 'Atendimento', exame_fisico: 'Exame físico', hipotese_diagnostica: 'Hipótese diagnóstica', conduta: 'Conduta e orientações',
  prescricao: 'Prescrição', observacoes: 'Observações', resumo: 'Resumo com IA', apoio_ia: 'Gravação e uso de IA',
};
const SINAIS = { pressao_arterial: 'Pressão', frequencia_cardiaca: 'Frequência cardíaca', temperatura: 'Temperatura', peso: 'Peso' };
const COMPLEMENTO = [{ nome: 'texto', rotulo: 'Complemento', tipo: 'texto-longo', obrigatorio: true, dica: 'Entra com seu nome e a data de agora. O registro original não muda.' }];

/** Registro de atendimento só para leitura, com os complementos. */
export function LeituraRegistro({ evolucao }) {
  const sinais = Object.entries(SINAIS).filter(([c]) => evolucao[c]);
  const { user } = useAuth();
  const podeComplementar = usePode()('prontuarios.manage') && !user?.empresa?.suporte && concluido(evolucao);
  const { linhas: dentes } = useLista('RegistroDental', '-created_at', { filtro: { evolucao_id: evolucao.id } });
  const { salvar } = useGravar('EvolucaoComplemento');
  const [novo, setNovo] = useState(false);
  return (
    <div className="space-y-4 text-sm">
      {Object.entries(TEXTOS).filter(([c]) => evolucao[c]).map(([c, rotulo]) => (
        <div key={c}>
          <p className="text-xs font-bold text-slate-500">{rotulo}</p>
          <p className="text-slate-700 whitespace-pre-wrap break-words">{evolucao[c]}</p>
        </div>
      ))}
      {sinais.length > 0 && <p className="text-slate-700">{sinais.map(([c, r]) => `${r}: ${evolucao[c]}`).join(' · ')}</p>}
      <LeituraDaFicha ficha={evolucao.ficha} />
      <DentesDoAtendimento registros={dentes} />
      <AnexosDoAtendimento evolucao={evolucao} />
      <Complementos evolucao={evolucao} />
      {podeComplementar && <Button size="sm" variant="outline" onClick={() => setNovo(true)}><Plus /> Complemento</Button>}
      {novo && <FormularioModal titulo="Complementar atendimento" campos={COMPLEMENTO} registro={{}} textoSalvar="Registrar complemento"
        aoSalvar={(d) => salvar({ ...d, evolucao_id: evolucao.id, paciente_id: evolucao.paciente_id })} aoFechar={() => setNovo(false)} />}
    </div>
  );
}
