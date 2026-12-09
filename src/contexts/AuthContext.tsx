import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from '../types';
import { storageService } from '../services/storageService';
import { useToast } from './ToastContext';

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<User>;
  completeFirstAccessPassword: (newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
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

  const logout = useCallback(async () => {
    await storageService.logout();
    setUser(null);
    window.history.replaceState({}, '', '/login');
    showToast('Sessão encerrada', { variant: 'info' });
  }, [showToast]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        login,
        completeFirstAccessPassword,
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
