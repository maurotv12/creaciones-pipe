'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { SesionCaja, ConfiguracionNegocio } from '@/lib/types';
import { useAuth } from '@/lib/authContext';

interface AppStateContextType {
  sesionActiva: SesionCaja | null;
  cajasAbiertas: SesionCaja[];
  config: ConfiguracionNegocio | null;
  loadingInitial: boolean;
  setLoadingInitial: React.Dispatch<React.SetStateAction<boolean>>;
  dbOffline: boolean;
  refreshGlobalState: (userId?: string, options?: { silent?: boolean }) => Promise<void>;
}

const AppStateContext = createContext<AppStateContextType | undefined>(undefined);

export const AppStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const [sesionActiva, setSesionActiva] = useState<SesionCaja | null>(null);
  const [cajasAbiertas, setCajasAbiertas] = useState<SesionCaja[]>([]);
  const [config, setConfig] = useState<ConfiguracionNegocio | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [dbOffline, setDbOffline] = useState(false);

  const refreshGlobalState = useCallback(
    async (userId?: string, options?: { silent?: boolean }) => {
      const targetUserId = userId || currentUser?.id;
      if (!targetUserId) return;

      const isSilent = options?.silent ?? true;
      if (!isSilent) {
        setLoadingInitial(true);
      }
      try {
        setDbOffline(false);

        const fetchWithTimeout = async (promiseLike: any, timeoutMs = 3000): Promise<any> => {
          let timer: any;
          const timeoutPromise = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Failed to fetch (timeout)')), timeoutMs);
          });
          try {
            return await Promise.race([Promise.resolve(promiseLike), timeoutPromise]);
          } finally {
            clearTimeout(timer);
          }
        };

        // 1. Cargar cajas abiertas (un vendedor solo recibe la suya gracias a RBAC en /api/db)
        try {
          const cajasRes: any = await fetchWithTimeout(
            supabase
              .from('sesiones_caja')
              .select('*')
              .eq('estado', 'abierta')
              .order('fecha_apertura', { ascending: false })
          );

          if (
            cajasRes?.error &&
            (cajasRes.error.message?.includes('Failed to fetch') ||
              cajasRes.error.message?.includes('fetch failed'))
          ) {
            setDbOffline(true);
          }

          const abiertas: SesionCaja[] = (cajasRes?.data as SesionCaja[]) || [];
          setCajasAbiertas(abiertas);

          const miCaja = abiertas.find((c) => c.usuario_id === targetUserId) || null;
          setSesionActiva(miCaja);
        } catch (e: any) {
          console.warn('Aviso al cargar sesiones_caja:', e?.message);
          if (e?.message?.includes('Failed to fetch') || e?.message?.includes('timeout')) {
            setDbOffline(true);
          }
        }

        // 2. Cargar configuración del negocio
        try {
          const configRes: any = await fetchWithTimeout(
            supabase.from('configuracion_negocio').select('*').limit(1).maybeSingle()
          );

          if (configRes?.data) {
            setConfig(configRes.data as ConfiguracionNegocio);
          }
        } catch (e: any) {
          console.warn('Aviso al cargar configuracion_negocio:', e?.message);
        }
      } catch (err: any) {
        console.error('Error al cargar estado global:', err);
        if (err?.message?.includes('Failed to fetch') || err?.message?.includes('fetch failed')) {
          setDbOffline(true);
        }
      } finally {
        if (!isSilent) {
          setLoadingInitial(false);
        }
      }
    },
    [currentUser?.id]
  );

  useEffect(() => {
    if (currentUser?.id) {
      const safetyTimeout = setTimeout(() => {
        setLoadingInitial(false);
      }, 2500);
      refreshGlobalState(currentUser.id, { silent: false });
      return () => clearTimeout(safetyTimeout);
    } else {
      setSesionActiva(null);
      setCajasAbiertas([]);
      setLoadingInitial(false);
    }
  }, [currentUser?.id, refreshGlobalState]);

  return (
    <AppStateContext.Provider
      value={{
        sesionActiva,
        cajasAbiertas,
        config,
        loadingInitial,
        setLoadingInitial,
        dbOffline,
        refreshGlobalState,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
};

export function useAppState(): AppStateContextType {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState debe usarse dentro de AppStateProvider');
  }
  return ctx;
}
