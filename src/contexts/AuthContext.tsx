import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  AuthStage,
  PendingAuthSteps,
  RobotProofSubmission,
  TotpRotationStartPayload,
  TotpSetupPayload,
  TrustedDeviceTrustMode,
  User,
} from '../types';
import { storageService } from '../services/storageService';
import { useToast } from './ToastContext';

interface AuthContextValue {
  user: User | null;
  authStage: AuthStage;
  pendingSteps: PendingAuthSteps;
  pendingRecoveryCodes: string[];
  recoveryWarning: string | null;
  isLoading: boolean;
  login: (
    email: string,
    password: string,
    robotProof: RobotProofSubmission
  ) => Promise<{
    authStage: 'AUTHENTICATED' | 'ONBOARDING' | 'TOTP_CHALLENGE';
    pendingSteps?: PendingAuthSteps;
    user?: User;
    trustedDeviceUsed?: boolean;
  }>;
  completeFirstAccessPassword: (newPassword: string) => Promise<void>;
  updateAccountPassword: (
    currentPassword: string,
    newPassword: string,
    totpCode?: string
  ) => Promise<void>;
  setupTotp: () => Promise<TotpSetupPayload>;
  activateTotp: (code: string) => Promise<{ user: User; recoveryCodes: string[] }>;
  startTotpRotation: (payload: {
    currentPassword: string;
    currentTotpCode?: string;
    currentRecoveryCode?: string;
    confirmed: boolean;
  }) => Promise<TotpRotationStartPayload>;
  confirmTotpRotation: (
    rotationToken: string,
    code: string
  ) => Promise<{ user: User; recoveryCodes: string[] }>;
  acknowledgeRecoveryCodes: () => void;
  verifyTotp: (payload: {
    code?: string;
    recoveryCode?: string;
    trustMode?: TrustedDeviceTrustMode;
  }) => Promise<User>;
  regenerateRecoveryCodes: (currentPassword: string, totpCode: string) => Promise<string[]>;
  dismissRecoveryWarning: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authStage, setAuthStage] = useState<AuthStage>('UNAUTHENTICATED');
  const [pendingSteps, setPendingSteps] = useState<PendingAuthSteps>({
    mustChangePassword: false,
    mustSetupTotp: false,
  });
  const [pendingRecoveryCodes, setPendingRecoveryCodes] = useState<string[]>([]);
  const [recoveryWarning, setRecoveryWarning] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const { showToast } = useToast();

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const session = await storageService.getCurrentSessionState();
        if (!active) return;
        if (session) {
          setAuthStage(session.authStage);
          setPendingSteps(
            session.pendingSteps || {
              mustChangePassword: Boolean(session.user?.mustChangePassword),
              mustSetupTotp: session.user ? session.user.totpEnabled === false : false,
            }
          );
          setUser(session.user);
        } else {
          setAuthStage('UNAUTHENTICATED');
          setUser(null);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (email: string, password: string, robotProof: RobotProofSubmission) => {
      const result = await storageService.authenticate(email, password, robotProof);
      setPendingRecoveryCodes([]);
      setRecoveryWarning(null);
      setAuthStage(result.authStage);
      setPendingSteps(
        result.pendingSteps || {
          mustChangePassword: false,
          mustSetupTotp: false,
        }
      );
      setUser(result.user || null);
      if (result.authStage === 'AUTHENTICATED' && result.user) {
        showToast(`Bem-vindo(a), ${result.user.name.split(' ')[0]}`, {
          description: result.trustedDeviceUsed
            ? 'Acesso liberado por dispositivo confiável.'
            : undefined,
          variant: 'success',
        });
      }
      return result;
    },
    [showToast]
  );

  const completeFirstAccessPassword = useCallback(
    async (newPassword: string) => {
      if (!user) return;
      const result = await storageService.updatePassword(user.id, newPassword);
      if (result.user) {
        setUser(result.user);
      }
      setPendingSteps(
        result.pendingSteps || {
          mustChangePassword: false,
          mustSetupTotp: result.user ? result.user.totpEnabled === false : false,
        }
      );
      setAuthStage(result.authStage);
      showToast('Nova senha definida com sucesso', {
        description:
          result.authStage === 'TOTP_CHALLENGE'
            ? 'Informe agora o código de 6 dígitos do seu Google Authenticator já ativo.'
            : result.authStage === 'ONBOARDING'
              ? 'Agora ative o Google Authenticator para concluir seu primeiro acesso.'
              : 'Seu acesso agora está protegido com sua senha pessoal.',
        variant: 'success',
      });
    },
    [user, showToast]
  );

  const updateAccountPassword = useCallback(
    async (currentPassword: string, newPassword: string, totpCode?: string) => {
      if (!user) return;
      const result = await storageService.updatePassword(
        user.id,
        newPassword,
        currentPassword,
        totpCode
      );
      if (result.user) {
        setUser(result.user);
      }
      showToast('Senha atualizada com sucesso', {
        description:
          'Suas próximas autenticações exigirão a nova senha e todos os dispositivos confiáveis foram revogados.',
        variant: 'success',
      });
    },
    [user, showToast]
  );

  const setupTotp = useCallback(async () => {
    return storageService.setupTotp();
  }, []);

  const activateTotp = useCallback(
    async (code: string) => {
      const result = await storageService.activateTotp(code);
      setUser(result.user);
      setPendingSteps({ mustChangePassword: false, mustSetupTotp: false });
      setRecoveryWarning(null);
      setPendingRecoveryCodes(result.recoveryCodes);
      setAuthStage('RECOVERY_CODES');
      showToast('Google Authenticator ativado', {
        description: 'Salve seus 10 códigos de recuperação antes de continuar.',
        variant: 'success',
      });
      return result;
    },
    [showToast]
  );

  const startTotpRotation = useCallback(
    async (payload: {
      currentPassword: string;
      currentTotpCode?: string;
      currentRecoveryCode?: string;
      confirmed: boolean;
    }) => {
      return storageService.startTotpRotation(payload);
    },
    []
  );

  const confirmTotpRotation = useCallback(
    async (rotationToken: string, code: string) => {
      const result = await storageService.confirmTotpRotation(rotationToken, code);
      setUser(result.user);
      setPendingSteps({ mustChangePassword: false, mustSetupTotp: false });
      setRecoveryWarning(null);
      setAuthStage('AUTHENTICATED');
      setPendingRecoveryCodes([]);
      showToast('Google Authenticator trocado com sucesso', {
        description: 'Outras sessões foram encerradas e 10 novos códigos de recuperação foram gerados.',
        variant: 'success',
      });
      return result;
    },
    [showToast]
  );

  const acknowledgeRecoveryCodes = useCallback(() => {
    setPendingRecoveryCodes([]);
    setAuthStage('AUTHENTICATED');
    if (user) {
      showToast(`Bem-vindo(a), ${user.name.split(' ')[0]}`, {
        description: 'Autenticação em dois fatores concluída.',
        variant: 'success',
      });
    }
  }, [user, showToast]);

  const verifyTotp = useCallback(
    async (payload: {
      code?: string;
      recoveryCode?: string;
      trustMode?: TrustedDeviceTrustMode;
    }) => {
      const result = await storageService.verifyTotp(payload);
      setUser(result.user);
      setPendingSteps({ mustChangePassword: false, mustSetupTotp: false });
      setPendingRecoveryCodes([]);
      setRecoveryWarning(result.recoveryWarning || null);
      setAuthStage('AUTHENTICATED');
      showToast(`Bem-vindo(a), ${result.user.name.split(' ')[0]}`, {
        description:
          result.trustedDeviceNotice ||
          (result.usedRecoveryCode
            ? 'Código de recuperação validado. Gere novos códigos em Configurações.'
            : undefined),
        variant: result.usedRecoveryCode ? 'warning' : 'success',
      });
      return result.user;
    },
    [showToast]
  );

  const regenerateRecoveryCodes = useCallback(
    async (currentPassword: string, totpCode: string) => {
      const codes = await storageService.regenerateRecoveryCodes(currentPassword, totpCode);
      setRecoveryWarning(null);
      showToast('Novos códigos de recuperação gerados', {
        description: 'Os códigos anteriores foram invalidados.',
        variant: 'success',
      });
      return codes;
    },
    [showToast]
  );

  const dismissRecoveryWarning = useCallback(() => {
    setRecoveryWarning(null);
  }, []);

  const logout = useCallback(async () => {
    await storageService.logout();
    setUser(null);
    setAuthStage('UNAUTHENTICATED');
    setPendingSteps({ mustChangePassword: false, mustSetupTotp: false });
    setPendingRecoveryCodes([]);
    setRecoveryWarning(null);
    window.history.replaceState({}, '', '/login');
    showToast('Sessão encerrada', { variant: 'info' });
  }, [showToast]);

  return (
    <AuthContext.Provider
      value={{
        user,
        authStage,
        pendingSteps,
        pendingRecoveryCodes,
        recoveryWarning,
        isLoading,
        login,
        completeFirstAccessPassword,
        updateAccountPassword,
        setupTotp,
        activateTotp,
        startTotpRotation,
        confirmTotpRotation,
        acknowledgeRecoveryCodes,
        verifyTotp,
        regenerateRecoveryCodes,
        dismissRecoveryWarning,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser usado dentro de AuthProvider.');
  }
  return ctx;
}
