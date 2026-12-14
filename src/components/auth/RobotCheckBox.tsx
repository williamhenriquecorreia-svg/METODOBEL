import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiClient, isCloudflareApiConfigured } from '../../services/apiClient';
import type { RobotChallengeAction, RobotProofSubmission } from '../../types';
import { solveRobotPow } from '../../utils/robotPow';
import { sanitizePublicAuthError } from '../../utils/validation';

interface RobotCheckBoxProps {
  action: RobotChallengeAction;
  email?: string;
  resetKey: number;
  onProofChange: (proof: RobotProofSubmission | null) => void;
}

type VerificationStatus = 'idle' | 'verifying' | 'verified' | 'expired' | 'error';

const MIN_VISUAL_VERIFY_MS = 550;

function createLocalPreviewChallenge(action: RobotChallengeAction) {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return {
    challengeId: `rob-local-${rand}`,
    nonce: `nnc-local-${rand}`,
    action,
    difficulty: 14,
    expiresAt: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
    expiresInSeconds: 120,
    signature: `local-preview-sig-${rand}`,
  };
}

export function RobotCheckBox({
  action,
  email,
  resetKey,
  onProofChange,
}: RobotCheckBoxProps) {
  const checkboxId = useId();
  const honeypotId = useId();

  const [status, setStatus] = useState<VerificationStatus>('idle');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [honeypotValue, setHoneypotValue] = useState('');

  const mountedAtRef = useRef<number>(Date.now());
  const abortControllerRef = useRef<AbortController | null>(null);
  const expiryTimerRef = useRef<number | null>(null);
  const currentProofRef = useRef<RobotProofSubmission | null>(null);

  const clearTimersAndWork = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (expiryTimerRef.current !== null) {
      window.clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimersAndWork();
    };
  }, [clearTimersAndWork]);

  // Reset verification when parent requests reset (e.g. failed login or screen mode switch)
  useEffect(() => {
    if (resetKey === 0) return;
    clearTimersAndWork();
    currentProofRef.current = null;
    onProofChange(null);
    setStatus('idle');
    setFeedback(null);
  }, [resetKey, clearTimersAndWork, onProofChange]);

  // Keep honeypot synchronized with active proof if anything fills the hidden field
  const handleHoneypotChange = (value: string) => {
    setHoneypotValue(value);
    if (currentProofRef.current) {
      const updated: RobotProofSubmission = {
        ...currentProofRef.current,
        honeypot: value,
      };
      currentProofRef.current = updated;
      onProofChange(updated);
    }
  };

  const runVerification = useCallback(async () => {
    clearTimersAndWork();
    currentProofRef.current = null;
    onProofChange(null);
    setStatus('verifying');
    setFeedback(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const startedVerifyAt = Date.now();

    try {
      const challenge = isCloudflareApiConfigured()
        ? await apiClient.requestRobotChallenge(action, email)
        : createLocalPreviewChallenge(action);

      if (controller.signal.aborted) return;

      const counter = await solveRobotPow(
        challenge.challengeId,
        challenge.nonce,
        challenge.difficulty,
        controller.signal
      );

      if (controller.signal.aborted) return;

      const elapsedVerify = Date.now() - startedVerifyAt;
      if (elapsedVerify < MIN_VISUAL_VERIFY_MS) {
        await new Promise((resolve) =>
          window.setTimeout(resolve, MIN_VISUAL_VERIFY_MS - elapsedVerify)
        );
      }

      if (controller.signal.aborted) return;

      const expiresMs = Date.parse(challenge.expiresAt);
      const remainingMs = Number.isFinite(expiresMs) ? expiresMs - Date.now() : 120_000;
      if (remainingMs <= 1500) {
        setStatus('expired');
        setFeedback('A verificação expirou. Marque a caixinha novamente para continuar.');
        return;
      }

      const proof: RobotProofSubmission = {
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        difficulty: challenge.difficulty,
        expiresAt: challenge.expiresAt,
        signature: challenge.signature,
        counter,
        honeypot: honeypotValue,
        elapsedMs: Math.max(0, Date.now() - mountedAtRef.current),
      };

      currentProofRef.current = proof;
      onProofChange(proof);
      setStatus('verified');
      setFeedback(null);

      expiryTimerRef.current = window.setTimeout(() => {
        currentProofRef.current = null;
        onProofChange(null);
        setStatus('expired');
        setFeedback('Verificação expirada. Marque a caixinha novamente para tentar de novo.');
      }, Math.max(5_000, remainingMs - 2_000));
    } catch (err) {
      if (controller.signal.aborted) return;
      currentProofRef.current = null;
      onProofChange(null);
      setStatus('error');
      setFeedback(
        err instanceof Error && err.message === 'POW_ABORTED'
          ? 'Não foi possível concluir a verificação agora. Marque a caixinha para tentar de novo.'
          : sanitizePublicAuthError(
              err,
              'Não foi possível concluir a verificação agora. Marque a caixinha para tentar de novo.'
            )
      );
    }
  }, [action, clearTimersAndWork, email, honeypotValue, onProofChange]);

  const handleCheckboxToggle = (checked: boolean) => {
    if (!checked) {
      clearTimersAndWork();
      currentProofRef.current = null;
      onProofChange(null);
      setStatus('idle');
      setFeedback(null);
      return;
    }

    if (status === 'verifying') return;
    void runVerification();
  };

  const isChecked = status === 'verified';
  const isVerifying = status === 'verifying';

  return (
    <div className="space-y-1.5">
      {/* Silent invisible honeypot input — never visible or focusable for humans */}
      <div className="sr-only" aria-hidden="true">
        <label htmlFor={honeypotId}>Site da operação</label>
        <input
          id={honeypotId}
          name="company_website_url"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={honeypotValue}
          onChange={(e) => handleHoneypotChange(e.target.value)}
        />
      </div>

      <div
        className={`rounded-lg border px-3.5 py-3 flex items-center justify-between gap-3 transition-colors ${
          isChecked
            ? 'border-emerald-300 bg-emerald-50/50'
            : status === 'error' || status === 'expired'
              ? 'border-amber-300 bg-amber-50/50'
              : 'border-slate-300 bg-slate-50/70'
        }`}
      >
        <label
          htmlFor={checkboxId}
          className="flex items-center gap-3 cursor-pointer select-none min-h-[24px] flex-1"
        >
          <span className="relative flex items-center justify-center w-5 h-5 shrink-0">
            <input
              id={checkboxId}
              type="checkbox"
              checked={isChecked}
              disabled={isVerifying}
              aria-busy={isVerifying}
              aria-describedby={feedback ? `${checkboxId}-feedback` : undefined}
              onChange={(e) => handleCheckboxToggle(e.target.checked)}
              className="peer sr-only"
            />
            <span
              className={`w-5 h-5 rounded border flex items-center justify-center transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-amber-500/40 peer-focus-visible:ring-offset-1 ${
                isChecked
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : isVerifying
                    ? 'bg-amber-50 border-amber-500 text-amber-700'
                    : 'bg-white border-slate-400'
              }`}
            >
              {isVerifying ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : isChecked ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : null}
            </span>
          </span>
          <span className="text-sm font-medium text-slate-800">
            {isVerifying ? 'Verificando...' : 'Não sou um robô'}
          </span>
        </label>

        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0" aria-live="polite">
          <ShieldCheck
            className={`w-4 h-4 ${isChecked ? 'text-emerald-600' : 'text-amber-600'}`}
            aria-hidden="true"
          />
          <span>{isChecked ? 'Verificado' : isVerifying ? 'Aguarde' : 'Proteção BuffeTech'}</span>
        </div>
      </div>

      {feedback && (
        <div
          id={`${checkboxId}-feedback`}
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 text-xs text-amber-800"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => void runVerification()}
            className="font-semibold underline hover:text-amber-950 shrink-0"
          >
            Tentar novamente
          </button>
        </div>
      )}
    </div>
  );
}
