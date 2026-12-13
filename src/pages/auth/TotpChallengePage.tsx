import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, KeyRound, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { useAuth } from '../../contexts/AuthContext';
import { sanitizePublicAuthError } from '../../utils/validation';

export function TotpChallengePage() {
  const { verifyTotp, logout } = useAuth();

  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (useRecovery) {
      if (recoveryCode.replace(/[^A-Za-z0-9]/g, '').length < 8) {
        setErrorMessage('Informe o código de recuperação completo (8 caracteres).');
        return;
      }
    } else if (code.replace(/\D/g, '').length !== 6) {
      setErrorMessage('Informe os 6 dígitos do Google Authenticator.');
      return;
    }

    setSubmitting(true);
    try {
      await verifyTotp(
        useRecovery
          ? { recoveryCode: recoveryCode.trim().toUpperCase() }
          : { code: code.replace(/\D/g, '') }
      );
    } catch (err) {
      setErrorMessage(
        sanitizePublicAuthError(err, 'Não foi possível validar o código agora. Tente novamente.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="h-16 px-6 sm:px-10 bg-white border-b border-slate-200 flex items-center justify-between">
        <BrandLogo variant="full" surface="light" size="sm" />
        <button
          type="button"
          onClick={logout}
          className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg hover:bg-slate-100 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Voltar ao login
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>

          <div>
            <p className="text-xs font-medium text-amber-700">
              Verificação em Dois Fatores · Válido por 5 minutos
            </p>
            <h1 className="text-2xl font-semibold text-slate-900 mt-1">
              {useRecovery ? 'Informe um código de recuperação' : 'Código do Google Authenticator'}
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              {useRecovery
                ? 'Cada código de recuperação funciona uma única vez e é invalidado após o uso.'
                : 'Digite o código de 6 dígitos gerado pelo Google Authenticator no seu celular.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {useRecovery ? (
              <div>
                <label
                  htmlFor="totp-recovery-input"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Código de recuperação
                </label>
                <input
                  id="totp-recovery-input"
                  type="text"
                  autoComplete="off"
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                  placeholder="XXXX-XXXX"
                  className="w-full h-12 px-3.5 rounded-lg border border-slate-300 bg-white font-mono text-base tracking-widest text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="totp-code-input"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Código de 6 dígitos
                </label>
                <div className="relative">
                  <KeyRound
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    id="totp-code-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full h-12 pl-10 pr-4 rounded-lg border border-slate-300 bg-white font-mono text-lg tracking-[0.35em] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                  />
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
              >
                {errorMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {submitting ? 'Verificando...' : 'Confirmar Acesso'}
              {!submitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-100 text-center">
            <button
              type="button"
              onClick={() => {
                setUseRecovery((prev) => !prev);
                setErrorMessage(null);
              }}
              className="text-xs font-semibold text-amber-700 hover:text-amber-800"
            >
              {useRecovery
                ? 'Voltar para código de 6 dígitos do Google Authenticator'
                : 'Perdeu acesso ao celular? Usar um código de recuperação'}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
