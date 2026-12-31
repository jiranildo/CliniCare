import React, { useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Activity, AlertCircle, CheckCircle2, Database, Loader2, Lock, Mail, User } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import ForgotPasswordModal from '@/components/auth/ForgotPasswordModal';

const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@clinicare.com', pass: 'admin123', role: 'Acesso total + Segurança' },
  { label: 'Profissional', email: 'dra.camila@clinicare.com', pass: 'clinica123', role: 'Agenda + Prontuários' },
  { label: 'Secretária', email: 'recepcao@clinicare.com', pass: 'clinica123', role: 'Agenda + Pacientes' },
  { label: 'Financeiro', email: 'financeiro@clinicare.com', pass: 'clinica123', role: 'Financeiro + Contratos' },
  { label: 'Paciente', email: 'paciente@clinicare.com', pass: 'clinica123', role: 'Portal do Paciente' },
];

export default function Login() {
  const [isRegistering, setIsRegistering] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const { checkAppState } = useAuth();

  const isLocalMode = base44.system.isLocalMode();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');
    setSuccessMessage('');

    try {
      if (isRegistering) {
        const { data, error: signUpError } = await base44.auth.signUp(email, password, {
          full_name: fullName,
          role: 'PACIENTE',
        });
        if (signUpError) throw signUpError;

        if (data?.session) {
          await checkAppState();
        } else {
          setSuccessMessage('Cadastro realizado! Verifique seu email para confirmar a conta.');
          setIsRegistering(false);
        }
      } else {
        const { data, error: loginError } = await base44.auth.login(email, password);
        if (loginError) throw loginError;

        if (data?.user) {
          await checkAppState();
        }
      }
    } catch (err) {
      console.error('Auth failed:', err);
      let msg = err?.message || '';
      const msgLower = msg.toLowerCase();
      if (msgLower.includes('invalid login credentials')) {
        msg = base44.system.isLocalMode()
          ? 'O CliniCare está no modo de demonstração, que não conhece as contas reais. Clique em "Conectar ao sistema real" e tente de novo.'
          : 'E-mail ou senha incorretos.';
      }
      if (msgLower.includes('user already registered')) msg = 'Este e-mail já está cadastrado.';
      if (msgLower.includes('password should be at least')) msg = 'A senha deve ter pelo menos 6 caracteres.';
      if (msgLower.includes('email not confirmed')) msg = 'Confirme seu e-mail antes de fazer login.';

      setError(msg || 'Falha na autenticação. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  };

  const quickLogin = async (acc) => {
    setEmail(acc.email);
    setPassword(acc.pass);
    setError('');
    setIsLoading(true);
    try {
      const { data, error: loginError } = await base44.auth.login(acc.email, acc.pass);
      if (loginError) throw loginError;
      if (data?.user) await checkAppState();
    } catch (err) {
      setError(err?.message || 'Erro ao acessar conta de demonstração.');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleMode = () => {
    setIsRegistering((v) => !v);
    setError('');
    setSuccessMessage('');
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-[430px] bg-white border border-slate-200/80 rounded-2xl p-8 space-y-6 shadow-xl shadow-slate-100">
        {/* Cabeçalho no padrão RARUS OS */}
        <div className="text-center space-y-4">
          <div className="flex justify-center">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#1B365D] to-[#0a1628] flex items-center justify-center shadow-lg shadow-[#1B365D]/15">
              <Activity className="w-8 h-8 text-[#C5A059]" />
            </div>
          </div>
          <div>
            <h1 className="text-2xl font-black text-[#1B365D] tracking-tight">
              CliniCare <span className="text-[#C5A059]">OS</span>
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-1">
              O <span className="text-[#C5A059] font-black">Operating System</span> da sua clínica.
            </p>
          </div>
        </div>

        {error && (
          <div className="bg-rose-500/5 border border-rose-500/20 rounded-xl p-3.5 flex gap-2.5 text-rose-600 text-xs font-bold">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <p>{error}</p>
          </div>
        )}

        {successMessage && (
          <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-3.5 flex gap-2.5 text-emerald-700 text-xs font-bold">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <p>{successMessage}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isRegistering && (
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Nome completo
              </label>
              <div className="relative">
                <User className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Seu nome completo"
                  className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B365D]/10 focus:border-[#1B365D] transition-all placeholder-slate-400 font-medium"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Usuário / E-mail
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B365D]/10 focus:border-[#1B365D] transition-all placeholder-slate-400 font-medium"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Senha
              </label>
              {!isRegistering && (
                <button
                  type="button"
                  onClick={() => setShowForgotPassword(true)}
                  className="text-[10px] font-black text-[#1B365D] hover:underline"
                >
                  Esqueceu a senha?
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
              <input
                type={verSenha ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-20 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B365D]/10 focus:border-[#1B365D] transition-all placeholder-slate-400 font-medium"
              />
              <button
                type="button"
                aria-pressed={verSenha}
                onClick={() => setVerSenha((v) => !v)}
                className="absolute right-3 top-2.5 text-xs font-bold text-[#1B365D] hover:underline"
              >
                {verSenha ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 py-3 bg-[#1B365D] hover:bg-[#152c4e] text-white rounded-xl text-sm font-bold shadow-md shadow-[#1B365D]/10 active:scale-[0.99] transition-all disabled:opacity-50"
          >
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            {isRegistering ? 'Criar minha conta' : 'Entrar no CliniCare OS'}
          </button>
        </form>

        <div className="text-center text-xs text-slate-500">
          {isRegistering ? 'Já possui uma conta?' : 'Não tem uma conta?'}{' '}
          <button
            type="button"
            onClick={toggleMode}
            className="font-bold text-[#1B365D] hover:underline"
          >
            {isRegistering ? 'Entrar' : 'Cadastre-se'}
          </button>
        </div>

        {/* Acesso rápido para testar perfis RBAC enquanto Supabase estiver offline */}
        {isLocalMode ? (
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              <Database className="w-3.5 h-3.5 flex-shrink-0" />
              Modo de demonstração — só aceita os perfis de teste:
            </div>
            <button
              type="button"
              onClick={() => base44.system.tryReconnectSupabase()}
              className="w-full py-2 rounded-lg border border-[#1B365D] text-xs font-bold text-[#1B365D] hover:bg-slate-50"
            >
              Conectar ao sistema real
            </button>
            <div className="grid grid-cols-1 gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={isLoading}
                  onClick={() => quickLogin(acc)}
                  className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 hover:border-[#1B365D]/40 hover:bg-primary-50/60 text-left transition-colors"
                >
                  <div>
                    <div className="text-xs font-bold text-[#1B365D]">{acc.label}</div>
                    <div className="text-[10px] text-slate-500">{acc.email}</div>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">{acc.role}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-slate-100" />
              <span className="flex-shrink mx-3 text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                Ambiente Seguro
              </span>
              <div className="flex-grow border-t border-slate-100" />
            </div>
            <p className="text-[10px] text-slate-400 text-center leading-normal">
              Acesso restrito a usuários autorizados do <span className="font-bold text-[#1B365D]">CliniCare OS</span>.
            </p>
          </>
        )}
      </div>

      {showForgotPassword && (
        <ForgotPasswordModal
          isOpen={showForgotPassword}
          onClose={() => setShowForgotPassword(false)}
        />
      )}
    </div>
  );
}
