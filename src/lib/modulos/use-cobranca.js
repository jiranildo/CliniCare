import { useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { toast } from '@/components/ui/use-toast';
import { vencida } from '@/lib/datas';
import { linkDoWhatsApp } from './agenda';
import { nomeDoPaciente } from './nome-paciente';
import { pagadorDe, textoDaCobranca } from './recibos';
import { useLista } from './use-dados';

/** Abre o WhatsApp (ou o e-mail) com a cobrança pronta para quem paga. Quem envia é a pessoa. */
export function useCobranca() {
  const cliente = useQueryClient();
  const { linhas: [clinica] } = useLista('Clinica', 'nome');
  return async ({ paciente, pagamento, valor, vencimento }) => {
    if (!paciente || !(valor > 0)) {
      toast({ title: 'Nada a cobrar', description: 'Não há valor em aberto para este paciente.' });
      return;
    }
    const pagador = pagadorDe(paciente);
    const mensagem = textoDaCobranca({
      paciente: nomeDoPaciente(paciente), pagador, valor, vencimento, empresa: clinica?.nome, chavePix: clinica?.chave_pix, atrasado: vencida(vencimento),
    });
    const whatsapp = linkDoWhatsApp(pagador.telefone, mensagem) || linkDoWhatsApp(paciente.telefone, mensagem);
    const email = pagador.email || paciente.email;
    if (whatsapp) window.open(whatsapp, '_blank', 'noopener');
    else if (email) window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Pagamento em aberto')}&body=${encodeURIComponent(mensagem)}`;
    else {
      toast({ variant: 'destructive', title: 'Sem telefone nem e-mail', description: 'Complete o cadastro do paciente ou de quem paga.' });
      return;
    }
    if (!pagamento?.id) return;
    try {
      await base44.entities.Pagamento.update(pagamento.id, { cobrado_em: new Date().toISOString() });
      await cliente.invalidateQueries({ queryKey: ['pagamentos'] });
    } catch (e) {
      toast({ variant: 'destructive', title: 'A data da cobrança não foi registrada', description: e.message });
    }
  };
}
