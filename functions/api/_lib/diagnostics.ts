import { DEFAULT_MASTER_ADMIN_EMAIL, FOUNDER_EMAIL, type D1Database, type Env } from './types';

export interface ConfigDiagnosticItem {
  key:
    | 'ROBOT_VERIFICATION'
    | 'JWT_SECRET'
    | 'TOTP_ENCRYPTION_KEY'
    | 'EMAIL_PROVIDER'
    | 'EMAIL_API_KEY'
    | 'EMAIL_FROM'
    | 'APP_URL';
  label: string;
  category: 'SEGURANCA' | 'EMAIL' | 'DOMINIO';
  status: 'CONFIGURED' | 'PENDING';
  required: boolean;
  cloudflarePath: string;
  instruction: string;
}

export interface InitialPasswordVarDiagnostic {
  key: 'INITIAL_ADMIN_PASSWORD' | 'INITIAL_MASTER_ADMIN_PASSWORD';
  targetEmail: string;
  roleLabel: string;
  varPresent: boolean;
  accountExists: boolean;
  firstAccessCompleted: boolean;
  canRemove: boolean;
  needsSetupToCreateAccount: boolean;
}

export interface AdminConfigDiagnostics {
  items: ConfigDiagnosticItem[];
  initialPasswordVars: InitialPasswordVarDiagnostic[];
  summary: {
    configuredCount: number;
    totalCount: number;
    hasCriticalPending: boolean;
    removableInitialVarsCount: number;
  };
}

function hasEnvValue(value: unknown, minLength = 1): boolean {
  return typeof value === 'string' && value.trim().length >= minLength;
}

/**
 * Builds an administrator-only environment configuration diagnostic.
 * Strictly returns ONLY boolean/status flags and exact manual instructions —
 * NEVER returns secret values, prefixes, hashes, or internal env payloads.
 */
export async function buildAdminConfigDiagnostics(
  db: D1Database,
  env: Env
): Promise<AdminConfigDiagnostics> {
  const jwtConfigured = hasEnvValue(env?.JWT_SECRET, 32);

  const items: ConfigDiagnosticItem[] = [
    {
      key: 'ROBOT_VERIFICATION',
      label: 'Verificação anti-robô própria: ativa',
      category: 'SEGURANCA',
      status: hasEnvValue(env?.JWT_SECRET, 16) ? 'CONFIGURED' : 'PENDING',
      required: true,
      cloudflarePath: 'Integrada automaticamente na plataforma',
      instruction:
        'A verificação anti-robô própria funciona nativamente sem widget externo, bastando que JWT_SECRET esteja configurado.',
    },
    {
      key: 'JWT_SECRET',
      label: 'Chave de Assinatura de Sessões (JWT)',
      category: 'SEGURANCA',
      status: jwtConfigured ? 'CONFIGURED' : 'PENDING',
      required: true,
      cloudflarePath: 'Workers & Pages → projeto BuffeTech → Settings → Variables and Secrets → Production',
      instruction:
        'Crie o secret JWT_SECRET (Encrypt / Secret) com uma string aleatória forte de no mínimo 32 caracteres e faça um novo deploy.',
    },
    {
      key: 'TOTP_ENCRYPTION_KEY',
      label: 'Chave de Criptografia 2FA (AES-256-GCM)',
      category: 'SEGURANCA',
      status: hasEnvValue(env?.TOTP_ENCRYPTION_KEY, 16) ? 'CONFIGURED' : 'PENDING',
      required: true,
      cloudflarePath: 'Workers & Pages → projeto BuffeTech → Settings → Variables and Secrets → Production',
      instruction:
        'Crie o secret TOTP_ENCRYPTION_KEY (Encrypt / Secret) com no mínimo 16 caracteres aleatórios para cifrar os segredos do Google Authenticator no D1 e faça um novo deploy.',
    },
    {
      key: 'EMAIL_PROVIDER',
      label: 'Provedor Transacional de E-mail',
      category: 'EMAIL',
      status: hasEnvValue(env?.EMAIL_PROVIDER) ? 'CONFIGURED' : 'PENDING',
      required: false,
      cloudflarePath: 'Workers & Pages → projeto BuffeTech → Settings → Variables and Secrets → Production',
      instruction:
        'Adicione a variável EMAIL_PROVIDER com o valor resend (Text) para habilitar o envio automático de redefinição de senha.',
    },
    {
      key: 'EMAIL_API_KEY',
      label: 'Chave da API Transacional de E-mail',
      category: 'EMAIL',
      status: hasEnvValue(env?.EMAIL_API_KEY) ? 'CONFIGURED' : 'PENDING',
      required: false,
      cloudflarePath: 'Workers & Pages → projeto BuffeTech → Settings → Variables and Secrets → Production',
      instruction:
        'Crie o secret EMAIL_API_KEY (Encrypt / Secret) com a chave da API do provedor transacional configurado para o domínio buffetech.com.br.',
    },
    {
      key: 'EMAIL_FROM',
      label: 'Remetente Autenticado (SPF/DKIM/DMARC)',
      category: 'EMAIL',
      status: hasEnvValue(env?.EMAIL_FROM) ? 'CONFIGURED' : 'PENDING',
      required: false,
      cloudflarePath: 'Workers & Pages → projeto BuffeTech → Settings → Variables and Secrets → Production',
      instruction:
        'Adicione a variável EMAIL_FROM com um remetente verificado do domínio buffetech.com.br (ex.: BuffeTech Segurança <seguranca@buffetech.com.br>) após configurar SPF, DKIM e DMARC no DNS.',
    },
    {
      key: 'APP_URL',
      label: 'URL Pública da Plataforma',
      category: 'DOMINIO',
      status: hasEnvValue(env?.APP_URL) ? 'CONFIGURED' : 'PENDING',
      required: true,
      cloudflarePath: 'Workers & Pages → projeto BuffeTech → Settings → Variables and Secrets → Production',
      instruction:
        'Adicione a variável APP_URL com a URL canônica da plataforma publicada (ex.: https://app.buffetech.com.br) para validação de origem e geração de links seguros.',
    },
  ];

  const [founderRow, masterRow] = await Promise.all([
    db
      .prepare(
        `SELECT id, must_change_password, totp_enabled
         FROM users WHERE LOWER(email) = ? LIMIT 1`
      )
      .bind(FOUNDER_EMAIL)
      .first<{ id: string; must_change_password: number; totp_enabled: number }>(),
    db
      .prepare(
        `SELECT id, must_change_password, totp_enabled
         FROM users WHERE LOWER(email) = ? LIMIT 1`
      )
      .bind(DEFAULT_MASTER_ADMIN_EMAIL)
      .first<{ id: string; must_change_password: number; totp_enabled: number }>(),
  ]);

  const founderPresent = hasEnvValue(env?.INITIAL_ADMIN_PASSWORD);
  const founderCompleted = Boolean(
    founderRow &&
      Number(founderRow.must_change_password) === 0 &&
      Number(founderRow.totp_enabled) === 1
  );

  const masterPresent = hasEnvValue(env?.INITIAL_MASTER_ADMIN_PASSWORD);
  const masterCompleted = Boolean(
    masterRow &&
      Number(masterRow.must_change_password) === 0 &&
      Number(masterRow.totp_enabled) === 1
  );

  const initialPasswordVars: InitialPasswordVarDiagnostic[] = [
    {
      key: 'INITIAL_ADMIN_PASSWORD',
      targetEmail: FOUNDER_EMAIL,
      roleLabel: 'Fundador (founder)',
      varPresent: founderPresent,
      accountExists: Boolean(founderRow),
      firstAccessCompleted: founderCompleted,
      canRemove: founderPresent && founderCompleted,
      needsSetupToCreateAccount: !founderRow && !founderPresent,
    },
    {
      key: 'INITIAL_MASTER_ADMIN_PASSWORD',
      targetEmail: DEFAULT_MASTER_ADMIN_EMAIL,
      roleLabel: 'Admin Mestre (master_admin)',
      varPresent: masterPresent,
      accountExists: Boolean(masterRow),
      firstAccessCompleted: masterCompleted,
      canRemove: masterPresent && masterCompleted,
      needsSetupToCreateAccount: !masterRow && !masterPresent,
    },
  ];

  const configuredCount = items.filter((item) => item.status === 'CONFIGURED').length;
  const hasCriticalPending = items.some((item) => item.required && item.status === 'PENDING');
  const removableInitialVarsCount = initialPasswordVars.filter((v) => v.canRemove).length;

  return {
    items,
    initialPasswordVars,
    summary: {
      configuredCount,
      totalCount: items.length,
      hasCriticalPending,
      removableInitialVarsCount,
    },
  };
}
