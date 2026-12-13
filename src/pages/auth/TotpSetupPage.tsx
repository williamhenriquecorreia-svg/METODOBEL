import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type { TotpSetupPayload } from '../../types';
import { generateQrMatrix } from '../../utils/qrCode';
import { sanitizePublicAuthError } from '../../utils/validation';

interface TotpSetupPageProps {
  mode: 'onboarding' | 'recovery_only';
}

export function LocalQrCodeSvg({ value, label }: { value: string; label: string }) {
  const qr = useMemo(() => generateQrMatrix(value), [value]);
  const margin = 4;
  const viewSize = qr.size + margin * 2;
  const pathData = useMemo(() => {
    const parts: string[] = [];
    for (let r = 0; r < qr.size; r += 1) {
      for (let c = 0; c < qr.size; c += 1) {
        if (qr.modules[r][c]) {
          parts.push(`M${c + margin},${r + margin}h1v1h-1z`);
        }
      }
    }
    return parts.join('');
  }, [qr]);

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      shapeRendering="crispEdges"
      className="w-48 h-48 rounded-xl border border-slate-200 bg-white p-1"
    >
      <rect width={viewSize} height={viewSize} fill="#ffffff" />
      <path d={pathData} fill="#09090b" />
    </svg>
  );
}

export function TotpSetupPage({ mode }: TotpSetupPageProps) {
  const {
    user,
    pendingRecoveryCodes,
    setupTotp,
    activateTotp,
    acknowledgeRecoveryCodes,
    logout,
  } = useAuth();
  const { showToast } = useToast();

  const [payload, setPayload] = useState<TotpSetupPayload | null>(null);
  const [loadingSetup, setLoadingSetup] = useState(mode === 'onboarding');
  const [setupError, setSetupError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  const loadNewQrSecret = async () => {
    setLoadingSetup(true);
    setSetupError(null);
    try {
      const next = await setupTotp();
      setPayload(next);
    } catch (err) {
      setSetupError(
        sanitizePublicAuthError(
          err,
          'Não foi possível preparar o Google Authenticator no momento. Tente novamente em instantes.'
        )
      );
    } finally {
      setLoadingSetup(false);
    }
  };

  useEffect(() => {
    if (mode === 'onboarding') {
      loadNewQrSecret();
    }
  }, [mode]);

  const handleCopySecret = async () => {
    if (!payload?.manualSecret) return;
    try {
      await navigator.clipboard.writeText(payload.manualSecret);
      setCopiedSecret(true);
      showToast('Chave manual copiada', { variant: 'info' });
    } catch {
      showToast('Copie a chave manual exibida abaixo do QR Code', { variant: 'info' });
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setVerifyError('Digite os 6 dígitos exibidos no Google Authenticator.');
      return;
    }

    setVerifying(true);
    try {
      await activateTotp(digits);
    } catch (err) {
      setVerifyError(
        sanitizePublicAuthError(
          err,
          'Código inválido ou expirado. Confira o horário do celular e tente novamente.'
        )
      );
    } finally {
      setVerifying(false);
    }
  };

  const formatRecoveryText = () =>
    [
      'BuffeTech — Códigos de Recuperação (2FA Google Authenticator)',
      `Conta: ${user?.email || ''}`,
      `Emitido em: ${new Date().toLocaleString('pt-BR')}`,
      '',
      'Cada código abaixo é de uso único. Guarde em local seguro.',
      ...pendingRecoveryCodes.map((rc, idx) => `${String(idx + 1).padStart(2, '0')}. ${rc}`),
    ].join('\n');

  const handleCopyRecoveryCodes = async () => {
    try {
      await navigator.clipboard.writeText(formatRecoveryText());
      setCopiedCodes(true);
      showToast('Códigos de recuperação copiados', { variant: 'info' });
    } catch {
      showToast('Baixe o arquivo .txt ou anote os códigos exibidos na tela', { variant: 'info' });
    }
  };

  const handleDownloadRecoveryCodes = () => {
    const blob = new Blob([formatRecoveryText()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `buffetech-codigos-recuperacao-2fa.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('Arquivo .txt baixado com sucesso', { variant: 'success' });
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="h-16 px-6 sm:px-10 bg-white border-b border-slate-200 flex items-center justify-between">
        <BrandLogo variant="full" surface="light" size="sm" />
        <button
          type="button"
          onClick={logout}
          className="text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1.5 px-3 py-2 rounded-lg hover:bg-slate-100 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          Sair
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        {mode === 'recovery_only' ? (
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-emerald-700">
                  Google Authenticator Ativado com Sucesso
                </p>
                <h1 className="text-2xl font-semibold text-slate-900 mt-0.5">
                  Salve seus 10 códigos de recuperação
                </h1>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Estes códigos de uso único permitem entrar na sua conta caso você perca ou troque
                  de celular. Eles serão exibidos{' '}
                  <strong className="text-slate-900">uma única vez</strong>.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 p-4 rounded-xl bg-slate-50 border border-slate-200">
              {pendingRecoveryCodes.map((rc) => (
                <div
                  key={rc}
                  className="bg-white border border-slate-200 rounded-lg py-2 px-2.5 text-center font-mono text-xs font-semibold text-slate-900"
                >
                  {rc}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleCopyRecoveryCodes}
                className="h-10 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                {copiedCodes ? (
                  <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )}
                {copiedCodes ? 'Copiados' : 'Copiar códigos'}
              </button>
              <button
                type="button"
                onClick={handleDownloadRecoveryCodes}
                className="h-10 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                Baixar .txt
              </button>
            </div>

            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer text-xs text-amber-950">
              <input
                type="checkbox"
                checked={savedConfirmed}
                onChange={(e) => setSavedConfirmed(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
              />
              <span>
                Confirmo que salvei meus códigos de recuperação em local seguro e sei que cada
                código funciona uma única vez.
              </span>
            </label>

            <button
              type="button"
              disabled={!savedConfirmed}
              onClick={acknowledgeRecoveryCodes}
              className="w-full h-11 px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              Acessar Plataforma
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-medium text-amber-700">
                  Etapa 2 de 2 · Autenticação em Dois Fatores Obrigatória
                </p>
                <h1 className="text-2xl font-semibold text-slate-900 mt-1">
                  Ative o Google Authenticator
                </h1>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Abra o aplicativo <strong className="text-slate-900">Google Authenticator</strong>{' '}
                  no seu celular, escaneie o QR Code abaixo e informe o código de 6 dígitos para
                  liberar seu acesso.
                </p>
              </div>
            </div>

            {setupError ? (
              <div className="space-y-3">
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                >
                  {setupError}
                </div>
                <button
                  type="button"
                  onClick={loadNewQrSecret}
                  className="h-10 px-4 rounded-lg bg-zinc-900 text-white text-xs font-semibold inline-flex items-center gap-2"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Tentar novamente
                </button>
              </div>
            ) : loadingSetup || !payload ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Gerando chave segura localmente...
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="sm:col-span-5 flex justify-center">
                    <LocalQrCodeSvg
                      value={payload.otpauthUri}
                      label={`QR Code do Google Authenticator para ${payload.account}`}
                    />
                  </div>
                  <div className="sm:col-span-7 space-y-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Não conseguiu escanear a câmera?
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                        No Google Authenticator escolha &ldquo;Inserir chave de configuração&rdquo;,
                        conta <span className="font-mono text-slate-700">{payload.account}</span> e
                        digite a chave abaixo:
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-3">
                      <p className="font-mono text-xs font-semibold text-slate-900 break-all tracking-wider">
                        {payload.manualSecret}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopySecret}
                      className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition-colors"
                    >
                      {copiedSecret ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {copiedSecret ? 'Chave copiada' : 'Copiar chave manual'}
                    </button>
                  </div>
                </div>

                <form onSubmit={handleActivate} className="space-y-4" noValidate>
                  <div>
                    <label
                      htmlFor="totp-activate-code"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Código de 6 dígitos do aplicativo
                    </label>
                    <div className="relative">
                      <KeyRound
                        className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="totp-activate-code"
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

                  {verifyError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                    >
                      {verifyError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={verifying}
                    className="w-full h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    {verifying ? 'Validando código...' : 'Ativar Google Authenticator'}
                    {!verifying && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </form>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
