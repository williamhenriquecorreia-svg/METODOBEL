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
  modeLabel?: string;
  warning?: string;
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
 * Builds a founder-only environment configuration diagnostic.
 * Strictly returns ONLY boolean/status flags, operational mode labels, and setup instructions —
 * NEVER returns secret values, prefixes, hashes, or internal env payloads.
 */
export async function buildAdminConfigDiagnostics(
  db: D1Database,
  env: Env
): Promise<AdminConfigDiagnostics> {
  const jwtStrongConfigured = hasEnvValue(env?.JWT_SECRET, 32);
  const jwtAnyConfigured = hasEnvValue(env?.JWT_SECRET, 1);
  const dedicatedTotpConfigured = hasEnvValue(env?.TOTP_ENCRYPTION_KEY, 16);
  const totpEncryptionActive = dedicatedTotpConfigured || jwtAnyConfigured;
  const usingDerivedTotpKey = !dedicatedTotpConfigured && jwtAnyConfigured;
  const appUrlConfigured = hasEnvValue(env?.APP_URL);

  const items: ConfigDiagnosticItem[] = [
    {
      key: 'ROBOT_VERIFICATION',
      label: 'Verificação anti-robô própria: ativa',
      category: 'SEGURANCA',
      status: hasEnvValue(env?.JWT_SECRET, 16) ? 'CONFIGURED' : 'PENDING',
      required: true,
      modeLabel: hasEnvValue(env?.JWT_SECRET, 16)
        ? 'Prova criptográfica própria (sem widget externo)'
        : undefined,
      cloudflarePath: 'Integrada automaticamente na plataforma',
      instruction:
        'A verificação anti-robô própria funciona nativamente sem widget externo, bastando que JWT_SECRET esteja configurado.',
    },
    {
      key: 'JWT_SECRET',
      label: 'Chave de Assinatura de Sessões (JWT)',
      category: 'SEGURANCA',
      status: jwtStrongConfigured ? 'CONFIGURED' : 'PENDING',
      required: true,
      modeLabel: jwtStrongConfigured
        ? usingDerivedTotpKey
          ? 'Configurada (também sustenta derivação 2FA v1)'
          : 'Configurada'
        : undefined,
      cloudflarePath: 'Workers & Pages → projeto BuffeTech → Settings → Variables and Secrets → Production',
      instruction:
        'Crie o secret JWT_SECRET (Encrypt / Secret) com uma string aleatória forte de no mínimo 32 caracteres e faça um novo deploy.',
    },
    {
      key: 'TOTP_ENCRYPTION_KEY',
      label: 'Criptografia 2FA (Google Authenticator AES-256-GCM)',
      category: 'SEGURANCA',
      status: totpEncryptionActive ? 'CONFIGURED' : 'PENDING',
      required: true,
      modeLabel: dedicatedTotpConfigured
        ? 'Chave dedicada configurada'
        : usingDerivedTotpKey
          ? 'Derivada automaticamente de JWT_SECRET (v1)'
          : undefined,
      warning: usingDerivedTotpKey
        ? 'Modo derivado ativo: não altere nem rotacione JWT_SECRET sem migração planejada, pois isso invalida as sessões e torna os segredos do Google Authenticator salvos neste modo ilegíveis.'
        : undefined,
      cloudflarePath: 'Workers & Pages → projeto BuffeTech → Settings → Variables and Secrets → Production',
      instruction: dedicatedTotpConfigured
        ? 'Chave dedicada TOTP_ENCRYPTION_KEY ativa. Segredos eventualmente cifrados no modo derivado v1 são migrados automaticamente após validação.'
        : 'Criptografia ativa automaticamente por HKDF-SHA256 derivada de JWT_SECRET (versão v1). Definir TOTP_ENCRYPTION_KEY (16+ caracteres) é opcional para separar as chaves; ao adicioná-la depois, os segredos existentes migram automaticamente sem exigir novo QR Code.',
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
      status: 'CONFIGURED',
      required: false,
      modeLabel: appUrlConfigured
        ? 'URL canônica definida em APP_URL'
        : 'Automática pela origem da requisição',
      cloudflarePath: 'Workers & Pages → projeto BuffeTech → Settings → Variables and Secrets → Production',
      instruction:
        'Opcional. Quando não definida, a plataforma deriva a origem automaticamente pela URL da requisição. Defina APP_URL apenas ao fixar domínio próprio único.',
    },
  ];

  const isValidPbkdf2Hash = (hash: unknown): boolean => {
    if (typeof hash !== 'string') return false;
    const parts = hash.split('$');
    return parts.length === 4 && parts[0] === 'pbkdf2_sha256' && Boolean(parts[2]) && Boolean(parts[3]);
  };

  const [founderRow, masterRow] = await Promise.all([
    db
      .prepare(
        `SELECT id, password_hash, must_change_password, temp_password_used, totp_enabled, totp_secret_enc
         FROM users
         WHERE LOWER(TRIM(email)) = ?
         ORDER BY totp_enabled DESC, created_at ASC
         LIMIT 1`
      )
      .bind(FOUNDER_EMAIL)
      .first<{
        id: string;
        password_hash: string;
        must_change_password: number;
        temp_password_used: number;
        totp_enabled: number;
        totp_secret_enc: string | null;
      }>(),
    db
      .prepare(
        `SELECT id, password_hash, must_change_password, temp_password_used, totp_enabled, totp_secret_enc
         FROM users
         WHERE LOWER(TRIM(email)) = ?
         ORDER BY totp_enabled DESC, created_at ASC
         LIMIT 1`
      )
      .bind(DEFAULT_MASTER_ADMIN_EMAIL)
      .first<{
        id: string;
        password_hash: string;
        must_change_password: number;
        temp_password_used: number;
        totp_enabled: number;
        totp_secret_enc: string | null;
      }>(),
  ]);

  const founderPresent = hasEnvValue(env?.INITIAL_ADMIN_PASSWORD);
  const founderCompleted = Boolean(
    founderRow &&
      Number(founderRow.must_change_password) === 0 &&
      Number(founderRow.totp_enabled) === 1 &&
      founderRow.totp_secret_enc &&
      founderRow.totp_secret_enc.trim().length > 0
  );
  const founderHasValidInitialHash = Boolean(
    founderRow &&
      isValidPbkdf2Hash(founderRow.password_hash) &&
      !(Number(founderRow.must_change_password) === 1 && Number(founderRow.temp_password_used) === 1)
  );

  const masterPresent = hasEnvValue(env?.INITIAL_MASTER_ADMIN_PASSWORD);
  const masterCompleted = Boolean(
    masterRow &&
      Number(masterRow.must_change_password) === 0 &&
      Number(masterRow.totp_enabled) === 1 &&
      masterRow.totp_secret_enc &&
      masterRow.totp_secret_enc.trim().length > 0
  );
  const masterHasValidInitialHash = Boolean(
    masterRow &&
      isValidPbkdf2Hash(masterRow.password_hash) &&
      !(Number(masterRow.must_change_password) === 1 && Number(masterRow.temp_password_used) === 1)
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
      needsSetupToCreateAccount:
        (!founderRow || (!founderCompleted && !founderHasValidInitialHash)) && !founderPresent,
    },
    {
      key: 'INITIAL_MASTER_ADMIN_PASSWORD',
      targetEmail: DEFAULT_MASTER_ADMIN_EMAIL,
      roleLabel: 'Admin Mestre (master_admin)',
      varPresent: masterPresent,
      accountExists: Boolean(masterRow),
      firstAccessCompleted: masterCompleted,
      canRemove: masterPresent && masterCompleted,
      needsSetupToCreateAccount:
        (!masterRow || (!masterCompleted && !masterHasValidInitialHash)) && !masterPresent,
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
