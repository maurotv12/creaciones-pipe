'use client';

import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { Usuario } from './types';

const INACTIVITY_LIMIT_8H_MS = 8 * 60 * 60 * 1000; // 8 horas por defecto
const REMEMBER_LIMIT_7D_MS = 7 * 24 * 60 * 60 * 1000; // 7 días si recuerda dispositivo
const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000; // Renovar cookie cada 5 min si hay actividad
const LAST_ACTIVITY_STORAGE_KEY = 'creacionespipe_last_activity';

interface AuthContextType {
  currentUser: Usuario | null;
  usuarios: Usuario[];
  authLoading: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (
    username: string,
    password: string,
    remember?: boolean
  ) => Promise<{ success: boolean; message?: string }>;
  logout: (reason?: string) => Promise<void>;
  verifyExpressPin: (
    pin: string,
    userId?: string,
    requiredRole?: 'admin' | 'vendedor',
    scope?: 'descuento' | 'anulacion' | 'ajuste_venta' | 'inventario_crear'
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
  const lastStorageSyncRef = useRef<number>(0);
  const lastHeartbeatRef = useRef<number>(Date.now());
  const rememberDeviceRef = useRef<boolean>(false);

  const getSharedLastActivity = useCallback((): number => {
    let stored = 0;
    try {
      if (typeof window !== 'undefined') {
        stored = Number(window.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY) || 0) || 0;
      }
    } catch {
      stored = 0;
    }
    return Math.max(lastActivityRef.current, stored);
  }, []);

  const touchSharedActivity = useCallback((now = Date.now(), forceWrite = false) => {
    lastActivityRef.current = now;
    if (forceWrite || now - lastStorageSyncRef.current >= 5000) {
      lastStorageSyncRef.current = now;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(now));
        }
      } catch {
        // Ignorar
      }
    }
  }, []);

  const reloadUsuarios = useCallback(async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('/api/usuarios', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.usuarios)) {
          setUsuarios(json.usuarios as Usuario[]);
        }
      }
    } catch (err) {
      console.warn('No se pudo cargar lista de empleados:', err);
    } finally {
      clearTimeout(timeoutId);
    }
  }, []);

  const logout = useCallback(async (reason?: string) => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignorar si no hay red; limpiar estado local igualmente
    }
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
      }
    } catch {
      // Ignorar
    }
    rememberDeviceRef.current = false;
    setCurrentUser(null);
    setUsuarios([]);
    if (reason) {
      setSessionNotice(reason);
    }
  }, []);

  // Restaurar sesión activa desde cookie HttpOnly al iniciar
  useEffect(() => {
    let active = true;

    const initSession = async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch('/api/auth/session', {
          cache: 'no-store',
          signal: controller.signal,
        });

        if (!active) return;
        const json = await res.json();

        if (res.ok && json.user) {
          rememberDeviceRef.current = Boolean(json.remember);
          setCurrentUser(json.user as Usuario);
          const now = Date.now();
          touchSharedActivity(now, true);
          lastHeartbeatRef.current = now;
          void reloadUsuarios();
        } else if (res.ok && !json.error) {
          rememberDeviceRef.current = false;
          setCurrentUser(null);
          if (json.expired) {
            setSessionNotice(
              'Tu sesión expiró por inactividad (8 horas por defecto o 7 días en dispositivo recordado). Ingresa nuevamente.'
            );
          }
        }
      } catch {
        // Si hubo error temporal de red, no borrar cookie; el usuario podrá reintentar
        if (active) setCurrentUser(null);
      } finally {
        clearTimeout(timeoutId);
        if (active) setAuthLoading(false);
      }
    };

    initSession();
    return () => {
      active = false;
    };
  }, [reloadUsuarios, touchSharedActivity]);

  // Control de inactividad (8 horas por defecto / 7 días si recordó el dispositivo)
  useEffect(() => {
    if (!currentUser) return;

    const getLimitMs = () =>
      rememberDeviceRef.current ? REMEMBER_LIMIT_7D_MS : INACTIVITY_LIMIT_8H_MS;

    const getExpiredMsg = () =>
      rememberDeviceRef.current
        ? 'Tu sesión de 7 días en este dispositivo expiró. Ingresa nuevamente.'
        : 'Tu sesión se cerró automáticamente tras 8 horas de inactividad.';

    const registerActivity = () => {
      const now = Date.now();
      touchSharedActivity(now);

      if (now - lastHeartbeatRef.current >= HEARTBEAT_INTERVAL_MS) {
        lastHeartbeatRef.current = now;
        fetch('/api/auth/session', { method: 'POST' })
          .then(async (r) => ({ ok: r.ok, data: await r.json() }))
          .then(({ ok, data }) => {
            if (ok && !data.error && !data.user && data.expired) {
              logout(getExpiredMsg());
            } else if (ok && data.user) {
              rememberDeviceRef.current = Boolean(data.remember);
            }
          })
          .catch(() => {});
      }
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll', 'pointerdown'];
    events.forEach((ev) => window.addEventListener(ev, registerActivity, { passive: true }));

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        const sharedLast = getSharedLastActivity();
        if (now - sharedLast >= getLimitMs()) {
          logout(getExpiredMsg());
        } else {
          // Verificar que la cookie siga vigente en el servidor (ignorando fallos 503 temporales)
          fetch('/api/auth/session', { cache: 'no-store' })
            .then(async (r) => ({ ok: r.ok, data: await r.json() }))
            .then(({ ok, data }) => {
              if (!ok || data.error) return;
              if (!data.user) {
                logout(data.expired ? getExpiredMsg() : undefined);
              } else {
                rememberDeviceRef.current = Boolean(data.remember);
                touchSharedActivity(Date.now(), true);
              }
            })
            .catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const idleInterval = setInterval(() => {
      if (Date.now() - getSharedLastActivity() >= getLimitMs()) {
        logout(getExpiredMsg());
      }
    }, 60 * 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, registerActivity));
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(idleInterval);
    };
  }, [currentUser, logout, getSharedLastActivity, touchSharedActivity]);

  const login = async (
    username: string,
    password: string,
    remember = false
  ): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, remember }),
      });

      const json = await res.json();
      if (!res.ok || !json.user) {
        return {
          success: false,
          message: json.error || 'Usuario o contraseña incorrectos.',
        };
      }

      setSessionNotice(null);
      rememberDeviceRef.current = Boolean(json.remember ?? remember);
      setCurrentUser(json.user as Usuario);
      const now = Date.now();
      touchSharedActivity(now, true);
      lastHeartbeatRef.current = now;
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
    requiredRole: 'admin' | 'vendedor' = 'admin',
    scope: 'descuento' | 'anulacion' | 'ajuste_venta' | 'inventario_crear' = 'descuento'
  ): Promise<{ success: boolean; authorizedUser?: Usuario; message?: string }> => {
    try {
      const res = await fetch('/api/auth/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, userId, requiredRole, scope }),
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
