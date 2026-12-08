import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User, UserRole } from '../types';
import { storageService } from '../services/storageService';
import { useToast } from './ToastContext';

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<User>;
  completeFirstAccessPassword: (newPassword: string) => Promise<void>;
  switchDemoRole: (role: UserRole) => Promise<void>;
  prepareFirstAccessSimulation: () => Promise<void>;
  logout: () => Promise<void>;
  resetPlatformDemo: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const { showToast } = useToast();

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') {
          const demoUser = await storageService.autostartDemoWorkspace();
          if (active) setUser(demoUser);
          return;
        }
        const session = await storageService.getCurrentSession();
        if (active) setUser(session);
      } finally {
        if (active) setIsLoading(false);
      }
    }
    bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const authenticated = await storageService.authenticate(email, password);
    setUser(authenticated);
    return authenticated;
  }, []);

  const completeFirstAccessPassword = useCallback(
    async (newPassword: string) => {
      if (!user) return;
      const updated = await storageService.updatePassword(user.id, newPassword);
      setUser(updated);
      showToast('Nova senha definida com sucesso', {
        description: 'Seu acesso agora está protegido com sua senha pessoal.',
        variant: 'success',
      });
    },
    [user, showToast]
  );

  const switchDemoRole = useCallback(
    async (role: UserRole) => {
      const nextUser = await storageService.switchDemoRole(role);
      setUser(nextUser);
      showToast(
        role === 'MENTOR_ADMIN'
          ? 'Modo Super Admin / Mentor ativado'
          : 'Modo Cliente (Dono de Buffet) ativado',
        {
          description:
            role === 'MENTOR_ADMIN'
              ? 'Torre do Mentor liberada na navegação lateral.'
              : 'Visualizando a experiência padrão do assinante.',
          variant: 'info',
        }
      );
    },
    [showToast]
  );

  const prepareFirstAccessSimulation = useCallback(async () => {
    await storageService.resetDemoFirstAccessCredentials();
  }, []);

  const logout = useCallback(async () => {
    await storageService.logout();
    setUser(null);
    window.history.replaceState({}, '', '/login');
    showToast('Sessão encerrada', { variant: 'info' });
  }, [showToast]);

  const resetPlatformDemo = useCallback(async () => {
    await storageService.resetAllDemoData();
    setUser(null);
    window.history.replaceState({}, '', '/login');
    showToast('Ambiente de demonstração restaurado', {
      description: 'Você pode testar novamente o fluxo completo de 1º acesso e onboarding.',
      variant: 'info',
    });
  }, [showToast]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        login,
        completeFirstAccessPassword,
        switchDemoRole,
        prepareFirstAccessSimulation,
        logout,
        resetPlatformDemo,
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
