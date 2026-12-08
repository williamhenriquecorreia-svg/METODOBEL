import React from 'react';
import {
  maskCNPJ,
  maskCPF,
  maskCpfOrCnpj,
  maskCurrencyBRLInput,
  maskPhoneBR,
} from '../../utils/formatters';

export type InputMaskType = 'cpf' | 'cnpj' | 'cpf-cnpj' | 'phone' | 'currency';

interface MaskedInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  id: string;
  label: string;
  mask: InputMaskType;
  value: string;
  onValueChange: (maskedValue: string) => void;
  error?: string;
  hint?: string;
}

function applyMask(mask: InputMaskType, raw: string): string {
  switch (mask) {
    case 'cpf':
      return maskCPF(raw);
    case 'cnpj':
      return maskCNPJ(raw);
    case 'cpf-cnpj':
      return maskCpfOrCnpj(raw);
    case 'phone':
      return maskPhoneBR(raw);
    case 'currency':
      return maskCurrencyBRLInput(raw);
  }
}

export function MaskedInput({
  id,
  label,
  mask,
  value,
  onValueChange,
  error,
  hint,
  className = '',
  ...rest
}: MaskedInputProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700 mb-1.5">
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={value}
        onChange={(e) => onValueChange(applyMask(mask, e.target.value))}
        className={`w-full h-11 px-3.5 rounded-lg border font-mono tabular-nums text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 transition-colors ${
          error ? 'border-red-400' : 'border-slate-300'
        } ${className}`}
        {...rest}
      />
      {hint && !error && <p className="text-xs text-slate-400 mt-1">{hint}</p>}
      {error && (
        <p className="text-xs text-red-600 mt-1" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
