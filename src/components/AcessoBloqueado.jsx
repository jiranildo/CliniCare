import React from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';

const TEXTOS = {
  vencida: ['Assinatura vencida', 'A assinatura do CliniCare venceu e o acesso está bloqueado. Nada foi apagado: tudo volta assim que ela for renovada. O administrador da empresa deve falar com o CliniCare.'],
  sem_assinatura: ['Sem assinatura', 'A empresa não tem uma assinatura do CliniCare cadastrada e o acesso está bloqueado. Nada foi apagado. O administrador da empresa deve falar com o CliniCare.'],
  suspensa: ['Acesso suspenso', 'O acesso da empresa ao CliniCare está suspenso. Nada foi apagado. O administrador da empresa deve falar com o CliniCare.'],
  usuario: ['Acesso bloqueado', 'Seu acesso a esta empresa está bloqueado. Fale com o administrador dela.'],
  indisponivel: ['Portal indisponível', 'O portal está indisponível no momento. Fale com a clínica.'],
};

/** O banco já não entrega dados: esta tela só explica o motivo. */
export default function AcessoBloqueado() {
  const { user, logout } = useAuth();
  const [titulo, texto] = TEXTOS[user.empresa.bloqueio] || TEXTOS.indisponivel;
  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-6">
      <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-lg max-w-md w-full space-y-4">
        <Lock className="w-10 h-10 mx-auto text-amber-600" />
        <p className="text-sm font-semibold text-slate-500">{user.empresa.nome}</p>
        <h1 className="text-2xl font-black text-[#1B365D]">{titulo}</h1>
        <p className="text-sm text-slate-600">{texto}</p>
        <div className="flex justify-center gap-2">
          <Button variant="outline" onClick={() => logout()}>Sair</Button>
          <Button onClick={() => window.location.assign('/')}>Tentar de novo</Button>
        </div>
      </div>
    </main>
  );
}
