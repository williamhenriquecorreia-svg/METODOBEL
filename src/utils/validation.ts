import type { CompanyType, EventStatus, EventType, TaxRegime } from '../types';
import { isValidCNPJ, isValidCPF, onlyDigits } from './formatters';

export interface ValidationErrors {
  [field: string]: string;
}

export interface CompanyFormInput {
  type: CompanyType;
  fullName: string;
  cpf: string;
  commercialName: string;
  legalName: string;
  tradeName: string;
  cnpj: string;
  taxRegime: TaxRegime;
  whatsapp: string;
  cityState: string;
  pixKey: string;
}

export interface ClientFormInput {
  name: string;
  whatsapp: string;
  email: string;
  document: string;
  notes: string;
}

export interface EventFormInput {
  title: string;
  clientId: string;
  eventType: EventType;
  date: string;
  guests: string;
  venue: string;
  estimatedValue: number;
  status: EventStatus;
}

export interface PasswordStrengthResult {
  score: number;
  hasMinLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  isStrong: boolean;
}

export function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const hasMinLength = password.length >= 12;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  const score = [hasMinLength, hasUppercase, hasLowercase, hasNumber, hasSpecial].filter(Boolean)
    .length;

  return {
    score,
    hasMinLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecial,
    isStrong: hasMinLength && hasUppercase && hasLowercase && hasNumber,
  };
}

export function validateNewPassword(
  password: string,
  confirmPassword: string,
  options?: { email?: string; currentOrTempPassword?: string }
): ValidationErrors {
  const errors: ValidationErrors = {};
  const strength = evaluatePasswordStrength(password);

  if (!strength.hasMinLength) {
    errors.password = 'A senha deve ter no mínimo 12 caracteres.';
  } else if (!strength.hasUppercase || !strength.hasLowercase || !strength.hasNumber) {
    errors.password = 'Inclua letras maiúsculas, minúsculas e ao menos 1 número.';
  } else if (options?.email) {
    const cleanPass = password.trim().toLowerCase();
    const cleanEmail = options.email.trim().toLowerCase();
    const localPart = cleanEmail.split('@')[0] || '';
    if (cleanPass === cleanEmail || (localPart.length >= 4 && cleanPass.includes(localPart))) {
      errors.password = 'A nova senha não pode ser igual nem conter o seu e-mail.';
    }
  }

  if (
    !errors.password &&
    options?.currentOrTempPassword &&
    password === options.currentOrTempPassword
  ) {
    errors.password = 'A nova senha deve ser diferente da senha temporária ou atual.';
  }

  if (!confirmPassword) {
    errors.confirmPassword = 'Confirme sua nova senha.';
  } else if (password !== confirmPassword) {
    errors.confirmPassword = 'As senhas informadas não conferem.';
  }

  return errors;
}

export function validateCompanyForm(
  input: CompanyFormInput,
  options?: { skipExtendedFields?: boolean }
): ValidationErrors {
  const errors: ValidationErrors = {};
  const skipExtended = Boolean(options?.skipExtendedFields);

  if (input.type === 'PF') {
    if (input.fullName.trim().length < 3) {
      errors.fullName = 'Informe o nome completo (mínimo 3 caracteres).';
    }
    if (!isValidCPF(input.cpf)) {
      errors.cpf = 'Informe um CPF válido com 11 dígitos.';
    }
    if (input.commercialName.trim().length < 2) {
      errors.commercialName = 'Informe o nome comercial do seu buffet.';
    }
  } else {
    if (input.legalName.trim().length < 3) {
      errors.legalName = 'Informe a Razão Social completa.';
    }
    if (input.tradeName.trim().length < 2) {
      errors.tradeName = 'Informe o Nome Fantasia do buffet.';
    }
    if (!isValidCNPJ(input.cnpj)) {
      errors.cnpj = 'Informe um CNPJ válido com 14 dígitos.';
    }
    if (!skipExtended && !input.taxRegime) {
      errors.taxRegime = 'Selecione o regime tributário.';
    }
  }

  if (!skipExtended) {
    const phoneDigits = onlyDigits(input.whatsapp);
    if (phoneDigits.length < 10 || phoneDigits.length > 11) {
      errors.whatsapp = 'Informe um WhatsApp válido com DDD.';
    }

    if (input.cityState.trim().length < 4 || !input.cityState.includes('/')) {
      errors.cityState = 'Use o formato Cidade/UF (ex: São Paulo/SP).';
    }

    if (input.pixKey.trim().length < 5) {
      errors.pixKey = 'Informe uma chave Pix padrão (CPF, CNPJ, e-mail, telefone ou aleatória).';
    }
  }

  return errors;
}

export function validateClientForm(input: ClientFormInput): ValidationErrors {
  const errors: ValidationErrors = {};

  if (input.name.trim().length < 2) {
    errors.name = 'Informe o nome do cliente ou contratante.';
  }

  const phoneDigits = onlyDigits(input.whatsapp);
  if (phoneDigits.length < 10 || phoneDigits.length > 11) {
    errors.whatsapp = 'Informe um WhatsApp válido com DDD.';
  }

  if (input.email.trim() && !validateEmail(input.email)) {
    errors.email = 'Informe um e-mail válido.';
  }

  const docDigits = onlyDigits(input.document);
  if (docDigits.length > 0) {
    if (docDigits.length <= 11 && !isValidCPF(docDigits)) {
      errors.document = 'CPF informado é inválido.';
    } else if (docDigits.length > 11 && !isValidCNPJ(docDigits)) {
      errors.document = 'CNPJ informado é inválido.';
    }
  }

  return errors;
}

export function validateEventForm(input: EventFormInput): ValidationErrors {
  const errors: ValidationErrors = {};

  if (input.title.trim().length < 3) {
    errors.title = 'Informe o nome do evento (mínimo 3 caracteres).';
  }

  if (!input.clientId) {
    errors.clientId = 'Selecione o cliente contratante.';
  }

  if (!input.date) {
    errors.date = 'Informe a data do evento.';
  }

  const guestsNum = Number(input.guests);
  if (!Number.isFinite(guestsNum) || guestsNum < 1) {
    errors.guests = 'Informe a quantidade de convidados.';
  }

  if (input.venue.trim().length < 2) {
    errors.venue = 'Informe o local ou espaço do evento.';
  }

  if (!Number.isFinite(input.estimatedValue) || input.estimatedValue <= 0) {
    errors.estimatedValue = 'Informe um valor estimado maior que zero.';
  }

  return errors;
}

export function validateMentorInviteForm(input: {
  ownerName: string;
  email: string;
  companyName: string;
  cityState: string;
}): ValidationErrors {
  const errors: ValidationErrors = {};

  if (input.ownerName.trim().length < 3) {
    errors.ownerName = 'Informe o nome do responsável pelo buffet.';
  }
  if (!validateEmail(input.email)) {
    errors.email = 'Informe um e-mail válido.';
  }
  if (input.companyName.trim().length < 2) {
    errors.companyName = 'Informe o nome do buffet ou operação.';
  }
  if (input.cityState.trim().length < 4 || !input.cityState.includes('/')) {
    errors.cityState = 'Informe Cidade/UF (ex: Belo Horizonte/MG).';
  }

  return errors;
}

const INFRA_LEAK_PATTERN =
  /\b(TOTP_ENCRYPTION_KEY|JWT_SECRET|WEBHOOK_API_KEY|EMAIL_API_KEY|INITIAL_ADMIN_PASSWORD|INITIAL_MASTER_ADMIN_PASSWORD|APP_URL|D1_ERROR|SQLITE_|env\.DB|wrangler|Method Not Allowed|Not Found|Bad Gateway|Gateway Timeout|Internal Server Error|Failed to fetch|NetworkError|Load failed|TypeError|SyntaxError|Unexpected token)\b|Cloudflare\s+(Pages|D1|Workers)|Erro na API\s*\(\d{3}\)|\bHTTP\s*[45]\d{2}\b|\/api\/[a-z0-9/_-]+|\/auth\/[a-z0-9/_-]+/i;

export function sanitizePublicAuthError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;

  const status =
    'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : undefined;
  const code =
    'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : undefined;

  if (
    status === 0 ||
    status === 404 ||
    status === 405 ||
    (typeof status === 'number' && status >= 500) ||
    code === 'API_UNAVAILABLE' ||
    code === 'API_NON_JSON_RESPONSE' ||
    code === 'METHOD_NOT_ALLOWED' ||
    code === 'API_ROUTE_NOT_FOUND'
  ) {
    return fallback;
  }

  const msg = err.message?.trim();
  if (!msg || INFRA_LEAK_PATTERN.test(msg)) {
    return fallback;
  }
  return msg;
}
