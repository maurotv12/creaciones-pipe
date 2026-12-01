'use client';

import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { Usuario } from './types';

const INACTIVITY_LIMIT_MS = 2 * 60 * 60 * 1000; // 2 horas
const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000; // Renovar cookie cada 5 min si hay actividad

interface AuthContextType {
  currentUser: Usuario | null;
  usuarios: Usuario[];
  authLoading: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (username: string, password: string) => Promise<{ success: boolean; message?: string }>;
  logout: (reason?: string) => Promise<void>;
  verifyExpressPin: (
    pin: string,
    userId?: string,
    requiredRole?: 'admin' | 'vendedor'
  ) => Promise<{ success: boolean; authorizedUser?: Usuario; message?: string }>;
  isAdmin: boolean;
  reloadUsuarios: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<Usuario | null>(null);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const lastActivityRef = useRef<number>(Date.now());
  const lastHeartbeatRef = useRef<number>(Date.now());

  const reloadUsuarios = useCallback(async () => {
    try {
      const res = await fetch('/api/usuarios', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.usuarios)) {
          setUsuarios(json.usuarios as Usuario[]);
        }
      }
    } catch (err) {
      console.warn('No se pudo cargar lista de empleados:', err);
    }
  }, []);

  const logout = useCallback(async (reason?: string) => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignorar si no hay red; limpiar estado local igualmente
    }
    setCurrentUser(null);
    setUsuarios([]);
    if (reason) {
      setSessionNotice(reason);
    }
  }, []);

  // Restaurar sesión activa desde cookie HttpOnly al iniciar
  useEffect(() => {
    let active = true;
    const safetyTimer = setTimeout(() => {
      if (active) setAuthLoading(false);
    }, 3500);

    const initSession = async () => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);

        const res = await fetch('/api/auth/session', {
          cache: 'no-store',
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (!active) return;
        const json = await res.json();

        if (json.user) {
          setCurrentUser(json.user as Usuario);
          lastActivityRef.current = Date.now();
          lastHeartbeatRef.current = Date.now();
          await reloadUsuarios();
        } else {
          setCurrentUser(null);
          if (json.expired) {
            setSessionNotice('Tu sesión expiró automáticamente tras 2 horas de inactividad. Ingresa nuevamente.');
          }
        }
      } catch {
        if (active) setCurrentUser(null);
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    initSession();
    return () => {
      active = false;
      clearTimeout(safetyTimer);
    };
  }, [reloadUsuarios]);

  // Control de inactividad de 2 horas y heartbeat de actividad
  useEffect(() => {
    if (!currentUser) return;

    const registerActivity = () => {
      const now = Date.now();
      lastActivityRef.current = now;

      if (now - lastHeartbeatRef.current >= HEARTBEAT_INTERVAL_MS) {
        lastHeartbeatRef.current = now;
        fetch('/api/auth/session', { method: 'POST' })
          .then((r) => r.json())
          .then((data) => {
            if (!data.user && data.expired) {
              logout('Tu sesión se cerró automáticamente tras 2 horas de inactividad.');
            }
          })
          .catch(() => {});
      }
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, registerActivity, { passive: true }));

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        if (now - lastActivityRef.current >= INACTIVITY_LIMIT_MS) {
          logout('Tu sesión se cerró automáticamente tras 2 horas sin actividad.');
        } else {
          // Verificar que la cookie siga vigente en el servidor
          fetch('/api/auth/session', { cache: 'no-store' })
            .then((r) => r.json())
            .then((data) => {
              if (!data.user) {
                logout(
                  data.expired
                    ? 'Tu sesión expiró automáticamente tras 2 horas de inactividad.'
                    : undefined
                );
              }
            })
            .catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // Chequeo periódico cada 60 segundos por si la pestaña queda abierta sin uso
    const idleInterval = setInterval(() => {
      if (Date.now() - lastActivityRef.current >= INACTIVITY_LIMIT_MS) {
        logout('Tu sesión se cerró automáticamente tras 2 horas de inactividad.');
      }
    }, 60 * 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, registerActivity));
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(idleInterval);
    };
  }, [currentUser, logout]);

  const login = async (
    username: string,
    password: string
  ): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      const json = await res.json();
      if (!res.ok || !json.user) {
        return {
          success: false,
          message: json.error || 'Usuario o contraseña incorrectos.',
        };
      }

      setSessionNotice(null);
      setCurrentUser(json.user as Usuario);
      lastActivityRef.current = Date.now();
      lastHeartbeatRef.current = Date.now();
      await reloadUsuarios();
      return { success: true };
    } catch {
      return {
        success: false,
        message: 'Error de conexión con el servidor. Verifica tu internet o Supabase.',
      };
    }
  };

  const verifyExpressPin = async (
    pin: string,
    userId?: string,
    requiredRole: 'admin' | 'vendedor' = 'admin'
  ): Promise<{ success: boolean; authorizedUser?: Usuario; message?: string }> => {
    try {
      const res = await fetch('/api/auth/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, userId, requiredRole }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        return {
          success: false,
          message: json.message || 'PIN incorrecto.',
        };
      }

      return {
        success: true,
        authorizedUser: json.authorizedUser as Usuario,
      };
    } catch {
      return {
        success: false,
        message: 'No se pudo verificar el PIN. Revisa tu conexión.',
      };
    }
  };

  const isAdmin = currentUser?.rol === 'admin';

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        usuarios,
        authLoading,
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(null),
        login,
        logout,
        verifyExpressPin,
        isAdmin,
        reloadUsuarios,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
};
