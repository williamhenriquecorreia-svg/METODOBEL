import React, { useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { storageService } from '../../services/storageService';
import {
  evaluatePasswordStrength,
  sanitizePublicAuthError,
  validateNewPassword,
} from '../../utils/validation';

interface ResetPasswordPageProps {
  token: string;
}

export function ResetPasswordPage({ token }: ResetPasswordPageProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ password?: string; confirmPassword?: string; api?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [completedMessage, setCompletedMessage] = useState<string | null>(null);

  const strength = evaluatePasswordStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateNewPassword(password, confirmPassword);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setSubmitting(true);
    try {
      const msg = await storageService.resetPassword(token, password);
      setCompletedMessage(msg);
    } catch (err) {
      setErrors({
        api: sanitizePublicAuthError(
          err,
          'Este link de redefinição expirou ou já foi utilizado.'
        ),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoToLogin = () => {
    window.location.href = '/login';
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="h-16 px-6 sm:px-10 bg-white border-b border-slate-200 flex items-center justify-between">
        <BrandLogo variant="full" surface="light" size="sm" />
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
          {completedMessage ? (
            <div className="space-y-5 text-center">
              <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-2xl font-semibold text-slate-900">Senha redefinida</h1>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">{completedMessage}</p>
              </div>
              <button
                type="button"
                onClick={handleGoToLogin}
                className="w-full h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                Ir para o Login
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-700 flex items-center justify-center mb-5">
                <LockKeyhole className="w-5 h-5" aria-hidden="true" />
              </div>

              <p className="text-xs font-medium text-amber-700">
                Redefinição Segura de Senha · Link de Uso Único (30 min)
              </p>
              <h1 className="text-2xl font-semibold text-slate-900 mt-1">Crie sua nova senha</h1>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Após redefinir sua senha, todas as sessões anteriores serão encerradas e o código do
                Google Authenticator continuará sendo exigido no próximo login.
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="reset-new-password"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Nova senha
                  </label>
                  <div className="relative">
                    <input
                      id="reset-new-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 12 caracteres"
                      className={`w-full h-11 pl-3.5 pr-11 rounded-lg border text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 ${
                        errors.password ? 'border-red-400' : 'border-slate-300'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Exibir senha'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="text-xs text-red-600 mt-1" role="alert">
                      {errors.password}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="reset-confirm-password"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Confirmar nova senha
                  </label>
                  <input
                    id="reset-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repita a nova senha"
                    className={`w-full h-11 px-3.5 rounded-lg border text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 ${
                      errors.confirmPassword ? 'border-red-400' : 'border-slate-300'
                    }`}
                  />
                  {errors.confirmPassword && (
                    <p className="text-xs text-red-600 mt-1" role="alert">
                      {errors.confirmPassword}
                    </p>
                  )}
                </div>

                <div className="pt-2 space-y-2">
                  <div className="grid grid-cols-5 gap-1.5" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((level) => (
                      <div
                        key={level}
                        className={`h-1.5 rounded-full transition-colors ${
                          strength.score >= level
                            ? strength.score >= 4
                              ? 'bg-emerald-600'
                              : 'bg-amber-500'
                            : 'bg-slate-200'
                        }`}
                      />
                    ))}
                  </div>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-600 pt-1">
                    <li
                      className={`flex items-center gap-1.5 ${
                        strength.hasMinLength ? 'text-emerald-700 font-medium' : ''
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Mínimo de 12 caracteres
                    </li>
                    <li
                      className={`flex items-center gap-1.5 ${
                        strength.hasUppercase && strength.hasLowercase
                          ? 'text-emerald-700 font-medium'
                          : ''
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Maiúsculas e minúsculas
                    </li>
                    <li
                      className={`flex items-center gap-1.5 ${
                        strength.hasNumber ? 'text-emerald-700 font-medium' : ''
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Pelo menos 1 número
                    </li>
                    <li
                      className={`flex items-center gap-1.5 ${
                        strength.hasSpecial ? 'text-emerald-700 font-medium' : ''
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Caractere especial (recomendado)
                    </li>
                  </ul>
                </div>

                {errors.api && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                  >
                    {errors.api}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 mt-2 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  {submitting ? 'Salvando nova senha...' : 'Redefinir Senha'}
                  {!submitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
