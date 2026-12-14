import React from 'react';
import { CheckCircle2, Info, ServerCog, ShieldAlert } from 'lucide-react';
import { StatusBadge } from '../../../components/ui';
import { useAuth } from '../../../contexts/AuthContext';
import { isFounderRole, type AdminConfigDiagnostics } from '../../../types';

interface ConfigDiagnosticsPanelProps {
  diagnostics?: AdminConfigDiagnostics | null;
}

export function ConfigDiagnosticsPanel({ diagnostics }: ConfigDiagnosticsPanelProps) {
  const { user } = useAuth();
  if (!isFounderRole(user?.role, user?.email) || !diagnostics) return null;

  const { items, initialPasswordVars, summary } = diagnostics;
  const removableVars = initialPasswordVars.filter((v) => v.canRemove);
  const missingAccountVars = initialPasswordVars.filter((v) => v.needsSetupToCreateAccount);

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <ServerCog className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Diagnóstico de Configuração do Ambiente (Cloudflare Pages)
            </h3>
            <p className="text-xs text-slate-500">
              Visível apenas para o Fundador autenticado. Exibe somente o status
              (&quot;configurado&quot; ou &quot;pendente&quot;), sem expor nenhum valor ou segredo.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <StatusBadge
            label={`${summary.configuredCount}/${summary.totalCount} configuradas`}
            tone={summary.hasCriticalPending ? 'warning' : 'success'}
          />
        </div>
      </div>

      {/* Discrete reminder when INITIAL_* vars are still present after first access */}
      {removableVars.length > 0 && (
        <div
          role="status"
          className="mx-6 mt-5 p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-xs text-amber-950"
        >
          <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-semibold">
              Limpeza recomendada após primeiro acesso concluído:{' '}
              <span className="font-mono">{removableVars.map((v) => v.key).join(', ')}</span>
            </p>
            <p className="text-amber-900">
              {removableVars.length === 1
                ? 'A conta correspondente já concluiu a troca de senha e ativou o Google Authenticator, portanto essa variável já está inerte.'
                : 'As contas correspondentes já concluíram a troca de senha e ativaram o Google Authenticator, portanto essas variáveis já estão inertes.'}{' '}
              Você já pode removê-la(s) no painel do Cloudflare Pages (<strong>Production</strong>{' '}
              e <strong>Preview</strong>), fazer um novo deploy e testar o login normalmente.
            </p>
          </div>
        </div>
      )}

      {/* Alert if an admin account does not exist and its INITIAL_* var is absent */}
      {missingAccountVars.length > 0 && (
        <div
          role="alert"
          className="mx-6 mt-4 p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3 text-xs text-red-900"
        >
          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-semibold">
              Pendência de provisionamento inicial:{' '}
              <span className="font-mono">
                {missingAccountVars.map((v) => v.targetEmail).join(', ')}
              </span>
            </p>
            <p>
              A conta ainda não existe ou está com primeiro acesso incompleto sem senha inicial
              válida, e nenhuma senha padrão foi inventada. Defina{' '}
              <span className="font-mono font-semibold">
                {missingAccountVars.map((v) => v.key).join(' / ')}
              </span>{' '}
              em Cloudflare Pages → Settings → Variables and Secrets (Production), faça novo deploy
              e conclua o primeiro acesso.
            </p>
          </div>
        </div>
      )}

      {/* Environment variables status grid */}
      <div className="p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {items.map((item) => {
            const isConfigured = item.status === 'CONFIGURED';
            return (
              <div
                key={item.key}
                className={`rounded-xl border p-4 space-y-2 ${
                  isConfigured
                    ? 'border-slate-200 bg-slate-50/40'
                    : item.required
                      ? 'border-amber-300 bg-amber-50/50'
                      : 'border-slate-200 bg-amber-50/30'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-slate-900 break-all">
                      {item.key === 'ROBOT_VERIFICATION' ? item.label : item.key}
                    </p>
                    {item.key !== 'ROBOT_VERIFICATION' && (
                      <p className="text-xs text-slate-500 mt-0.5">{item.label}</p>
                    )}
                    {item.modeLabel && (
                      <p className="text-[11px] font-medium text-emerald-700 mt-1">
                        Modo: {item.modeLabel}
                      </p>
                    )}
                  </div>
                  <StatusBadge
                    label={
                      item.key === 'TOTP_ENCRYPTION_KEY' && isConfigured
                        ? 'Ativa'
                        : isConfigured
                          ? 'Configurado'
                          : 'Pendente'
                    }
                    tone={isConfigured ? 'success' : item.required ? 'danger' : 'warning'}
                  />
                </div>

                {item.warning && (
                  <div className="pt-2 border-t border-amber-200/70 rounded-lg bg-amber-50/80 p-2.5 text-[11px] text-amber-950 leading-relaxed">
                    {item.warning}
                  </div>
                )}

                {!isConfigured && (
                  <div className="pt-2 border-t border-amber-200/70 space-y-1 text-[11px] text-slate-700 leading-relaxed">
                    <p className="font-medium text-slate-800">
                      Onde configurar: <span className="font-mono">{item.cloudflarePath}</span>
                    </p>
                    <p>{item.instruction}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Initial bootstrap password variables lifecycle status */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-slate-900">
                Variáveis de Provisionamento Inicial (Inertes após 1º Acesso)
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Contas existentes nunca têm senha ou 2FA sobrescritos por estas variáveis em novos
                deploys.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {initialPasswordVars.map((item) => (
              <div
                key={item.key}
                className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono font-semibold text-slate-900">{item.key}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {item.roleLabel} · <span className="font-mono">{item.targetEmail}</span>
                    </p>
                  </div>
                  <StatusBadge
                    label={item.varPresent ? 'Presente no ambiente' : 'Removida'}
                    tone={item.canRemove ? 'warning' : item.varPresent ? 'neutral' : 'success'}
                  />
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-slate-600 pt-1">
                  <CheckCircle2
                    className={`w-3.5 h-3.5 shrink-0 ${
                      item.firstAccessCompleted
                        ? 'text-emerald-600'
                        : item.accountExists
                          ? 'text-amber-600'
                          : 'text-red-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {item.firstAccessCompleted
                      ? '1º acesso e 2FA concluídos — variável ignorada pelo sistema.'
                      : item.accountExists
                        ? 'Conta criada e aguardando conclusão do 1º acesso (troca de senha + 2FA).'
                        : item.varPresent
                          ? 'Aguardando criação no próximo bootstrap.'
                          : 'Conta não existe e variável não está configurada.'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
