'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { ShieldAlert } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SesionCaja, ConfiguracionNegocio } from '@/lib/types';
import { AuthProvider, useAuth } from '@/lib/authContext';
import { LoginScreen } from '@/components/LoginScreen';
import { Navbar } from '@/components/Navbar';
import { POSModule } from '@/components/POSModule';
import { InventarioModule } from '@/components/InventarioModule';
import { ConfeccionModule } from '@/components/ConfeccionModule';
import { CajaModule } from '@/components/CajaModule';
import { ConfiguracionModule } from '@/components/ConfiguracionModule';
import { AdminModule } from '@/components/AdminModule';
import { VentasModule } from '@/components/VentasModule';
import { QrGeneratorModule } from '@/components/QrGeneratorModule';

function AppContent() {
  const { currentUser, isAdmin, authLoading } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('pos');
  const [sesionActiva, setSesionActiva] = useState<SesionCaja | null>(null);
  const [cajasAbiertas, setCajasAbiertas] = useState<SesionCaja[]>([]);
  const [config, setConfig] = useState<ConfiguracionNegocio | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [dbOffline, setDbOffline] = useState(false);

  const loadGlobalState = useCallback(async (userId?: string) => {
    const targetUserId = userId || currentUser?.id;
    if (!targetUserId) return;

    setLoadingInitial(true);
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

      // 1. Cargar todas las cajas abiertas para soportar múltiples cajas simultáneas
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

        // Buscar la caja abierta que pertenece al usuario actualmente logueado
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
          supabase
            .from('configuracion_negocio')
            .select('*')
            .limit(1)
            .maybeSingle()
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
      setLoadingInitial(false);
    }
  }, [currentUser?.id]);

  // Cargar datos globales cuando el usuario inicia sesión
  useEffect(() => {
    if (currentUser?.id) {
      setCurrentTab('pos');
      const safetyTimeout = setTimeout(() => {
        setLoadingInitial(false);
      }, 2500);
      loadGlobalState(currentUser.id);
      return () => clearTimeout(safetyTimeout);
    } else {
      setSesionActiva(null);
      setCajasAbiertas([]);
      setLoadingInitial(false);
    }
  }, [currentUser?.id, loadGlobalState]);

  // Blindaje: Si el usuario activo no es admin y está en admin, qr o ajustes, redirigir a pos
  useEffect(() => {
    if (!isAdmin && (currentTab === 'admin' || currentTab === 'configuracion' || currentTab === 'qr')) {
      setCurrentTab('pos');
    }
  }, [isAdmin, currentTab]);

  // 1. Verificando cookie de sesión
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center space-y-3 bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
          <div className="inline-block animate-spin rounded-full h-10 w-10 border-4 border-blue-600 border-t-transparent" />
          <p className="text-sm font-bold text-slate-800">Verificando sesión...</p>
        </div>
      </div>
    );
  }

  // 2. Bloqueo inicial obligatorio hasta que el empleado o admin inicie sesión
  if (!currentUser) {
    return <LoginScreen />;
  }

  // 3. Carga rápida del estado del usuario logueado
  if (loadingInitial) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center space-y-4 max-w-sm bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
          <div className="inline-block animate-spin rounded-full h-10 w-10 border-4 border-blue-600 border-t-transparent" />
          <div>
            <h2 className="text-base font-bold text-slate-900">Iniciando Creaciones Pipe...</h2>
            <p className="text-xs text-slate-500 mt-1">Cargando tu turno de caja y configuración...</p>
          </div>
          <button
            type="button"
            onClick={() => setLoadingInitial(false)}
            className="w-full py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-colors"
          >
            Entrar al Mostrador ahora →
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col selection:bg-blue-600 selection:text-white">
      <Navbar
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        sesionActiva={sesionActiva}
        config={config}
      />

      {/* Aviso si la base de datos de Supabase está pausada o sin conexión */}
      {dbOffline && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-3">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="text-xs text-amber-900 space-y-0.5">
              <p className="font-bold text-sm flex items-center gap-1.5 text-amber-800">
                <span>⚠️ Base de datos en pausa o sin conexión (Failed to fetch)</span>
              </p>
              <p>
                En el plan gratuito de Supabase, la base de datos se <strong>pausa automáticamente tras 7 días sin uso</strong>. Entra a tu panel de Supabase y haz clic en <strong>&quot;Restore project&quot;</strong> (toma ~1 minuto en encender).
              </p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <a
                href="https://supabase.com/dashboard/project/pakaxnqxmxjxxywtetkz"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-sm transition-colors"
              >
                Abrir Supabase ↗
              </a>
              <button
                onClick={() => window.location.reload()}
                className="px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs rounded-xl transition-colors"
              >
                🔄 Reintentar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Contenido de la pestaña activa */}
      <main className="flex-1">
        {currentTab === 'pos' && (
          <POSModule
            sesionActiva={sesionActiva}
            cajasAbiertas={cajasAbiertas}
            config={config}
            onOpenCajaTab={() => setCurrentTab('caja')}
          />
        )}

        {currentTab === 'ventas' && (
          <VentasModule
            sesionActiva={sesionActiva}
            config={config}
            onRefreshData={() => loadGlobalState(currentUser.id)}
          />
        )}

        {currentTab === 'inventario' && <InventarioModule />}

        {currentTab === 'confeccion' && (
          <ConfeccionModule sesionActiva={sesionActiva} config={config} />
        )}

        {currentTab === 'caja' && (
          <CajaModule
            sesionActiva={sesionActiva}
            cajasAbiertas={cajasAbiertas}
            config={config}
            onRefreshSesion={() => loadGlobalState(currentUser.id)}
          />
        )}

        {currentTab === 'admin' && (
          isAdmin ? (
            <AdminModule
              config={config}
              onRefreshData={() => loadGlobalState(currentUser.id)}
            />
          ) : (
            <div className="max-w-md mx-auto my-16 p-8 bg-white rounded-3xl border border-rose-200 shadow-sm text-center space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center shadow-inner">
                <ShieldAlert className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Acceso Exclusivo de Administrador</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Has iniciado sesión como <strong className="text-slate-800">{currentUser.nombre}</strong>. Cierra sesión e ingresa con una cuenta de Administrador para ver este módulo.
              </p>
              <button
                onClick={() => setCurrentTab('pos')}
                className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors"
              >
                Volver a Caja POS
              </button>
            </div>
          )
        )}

        {currentTab === 'qr' && (
          isAdmin ? (
            <QrGeneratorModule />
          ) : null
        )}

        {currentTab === 'configuracion' && isAdmin && (
          <ConfiguracionModule
            config={config}
            onRefreshConfig={() => loadGlobalState(currentUser.id)}
          />
        )}
      </main>
    </div>
  );
}

export default function Home() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
