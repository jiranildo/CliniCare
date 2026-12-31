import React, { useState } from 'react';
import { Building2 } from 'lucide-react';
import { Etiqueta, Painel, Tabela } from '@/components/common/Blocos';
import { FormularioModal } from '@/components/common/FormularioModal';
import { PageContainer } from '@/components/common/PageContainer';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { diasAte, paraData } from '@/lib/datas';
import { CAMPOS } from '@/lib/modulos/campos';
import { CICLOS, conferirDocumento, situacaoDaAssinatura, situacaoDaCobranca } from '@/lib/modulos/empresas';
import { moeda } from '@/lib/modulos/financas';
import { useGravar, useLista, usePode } from '@/lib/modulos/use-dados';

const Dados = ({ itens }) => (
  <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 p-5 text-sm">
    {itens.map(([rotulo, valor]) => (
      <div key={rotulo}>
        <dt className="text-xs text-slate-500">{rotulo}</dt>
        <dd className="font-medium text-slate-800 break-words">{valor || '-'}</dd>
      </div>
    ))}
  </dl>
);
const dia = (valor) => paraData(valor).toLocaleDateString('pt-BR');

/** Cadastro da empresa dona da conta. O banco só entrega a clínica de quem está logado. */
export default function MinhaEmpresa() {
  const gerencia = usePode()('clinica.manage');
  // Razão social e CNPJ identificam a assinatura: o banco só aceita a mudança do Super Admin.
  const plataforma = useAuth().user?.empresa?.plataforma;
  const { linhas, carregando } = useLista('Clinica', 'nome');
  const { linhas: assinaturas, carregando: carregandoAssinatura } = useLista('Assinatura', 'inicio');
  const { linhas: cobrancas } = useLista('AssinaturaCobranca', '-vencimento');
  const { salvar } = useGravar('Clinica');
  const [editando, setEditando] = useState(false);
  const clinica = linhas[0];
  const assinatura = assinaturas[0];
  const situacao = assinatura && situacaoDaAssinatura(diasAte(assinatura.fim));

  const gravar = async (dados) => {
    if (dados.documento) dados.documento = conferirDocumento(dados.documento);
    await salvar(dados, clinica.id);
  };

  return (
    <PageContainer>
      <PageHeader icon={Building2} iconClassName="from-emerald-600 to-[#1B365D]" title="Minha Empresa" description="Dados da clínica que usa este CliniCare. Só a sua equipe os vê."
        actions={gerencia && clinica && <Button onClick={() => setEditando(true)}>Editar dados</Button>} />
      <Painel titulo={clinica?.nome}>
        {clinica
          ? <Dados itens={CAMPOS.clinicas.filter((c) => c.nome !== 'nome').map((c) => [c.rotulo, clinica[c.nome]])} />
          : <p className="p-10 text-center text-sm text-slate-500">{carregando ? 'Carregando...' : 'Seu usuário não está ligado a uma empresa ativa.'}</p>}
      </Painel>
      {clinica && !clinica.administradora && (
        <Painel titulo="Assinatura do CliniCare" acoes={situacao && <Etiqueta cor={situacao.cor}>{situacao.texto}</Etiqueta>}>
          {assinatura ? (
            <Dados itens={[
              ['Plano', assinatura.plano],
              ['Validade', `${dia(assinatura.inicio)} a ${dia(assinatura.fim)}`],
              ['Cobrança', CICLOS[assinatura.ciclo]],
              ['Valor por cobrança', assinatura.valor == null ? null : moeda(assinatura.valor)],
              ['Limite de usuários', assinatura.limite_usuarios || 'Sem limite'],
              ['Assinante', clinica.razao_social],
              ['CNPJ ou CPF', clinica.documento],
            ]} />
          ) : <p className="p-10 text-center text-sm text-slate-500">{carregandoAssinatura ? 'Carregando...' : 'Assinatura ainda não cadastrada.'}</p>}
        </Painel>
      )}
      {cobrancas.length > 0 && (
        <Painel titulo="Cobranças da assinatura">
          <Tabela linhas={cobrancas} colunas={[
            { titulo: 'Vencimento', valor: (c) => dia(c.vencimento) },
            { titulo: 'Valor', valor: (c) => moeda(c.valor), direita: true },
            { titulo: 'Situação', valor: (c) => { const s = situacaoDaCobranca(c, diasAte(c.vencimento)); return <Etiqueta cor={s.cor}>{s.texto}</Etiqueta>; } },
            { titulo: 'Pagamento', valor: (c) => (c.pago_em ? dia(c.pago_em) : '-') },
          ]} />
        </Painel>
      )}
      {editando && (
        <FormularioModal titulo="Minha Empresa" campos={CAMPOS.clinicas.filter((c) => plataforma || !c.soPlataforma)} registro={clinica} aoSalvar={gravar} aoFechar={() => setEditando(false)}>
          {!plataforma && <p className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">Razão social e CNPJ fazem parte da assinatura. Para alterar, fale com o CliniCare.</p>}
        </FormularioModal>
      )}
    </PageContainer>
  );
}
