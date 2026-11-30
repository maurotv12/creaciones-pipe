'use client';

import React, { useState, useEffect } from 'react';
import { ShieldAlert, Lock, ShoppingCart } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SesionCaja, ConfiguracionNegocio } from '@/lib/types';
import { AuthProvider, useAuth } from '@/lib/authContext';
import { Navbar } from '@/components/Navbar';
import { POSModule } from '@/components/POSModule';
import { InventarioModule } from '@/components/InventarioModule';
import { ConfeccionModule } from '@/components/ConfeccionModule';
import { CajaModule } from '@/components/CajaModule';
import { ConfiguracionModule } from '@/components/ConfiguracionModule';
import { AdminModule } from '@/components/AdminModule';
import { VentasModule } from '@/components/VentasModule';
import { PinLoginModal } from '@/components/PinLoginModal';

function AppContent() {
  const { currentUser, isAdmin } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('pos');
  const [sesionActiva, setSesionActiva] = useState<SesionCaja | null>(null);
  const [config, setConfig] = useState<ConfiguracionNegocio | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [showAdminPinModal, setShowAdminPinModal] = useState(false);
  const [dbOffline, setDbOffline] = useState(false);

  useEffect(() => {
    // Timeout de seguridad: Si la base de datos tarda más de 2.5s, no bloquear la pantalla
    const safetyTimeout = setTimeout(() => {
      setLoadingInitial(false);
    }, 2500);

    loadGlobalState();

    return () => clearTimeout(safetyTimeout);
  }, []);

  // Blindaje: Si el usuario activo no es admin y está en la pestaña admin, redirigir a pos
  useEffect(() => {
    if (!isAdmin && currentTab === 'admin') {
      setCurrentTab('pos');
    }
  }, [isAdmin, currentTab]);

  const loadGlobalState = async () => {
    try {
      setDbOffline(false);

      // Función con límite de tiempo para no congelar la carga
      const fetchWithTimeout = async (promiseLike: any, timeoutMs = 2500): Promise<any> => {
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

      // 1. Cargar turno de caja activo si existe
      try {
        const sesionRes: any = await fetchWithTimeout(
          supabase
            .from('sesiones_caja')
            .select('*')
            .eq('estado', 'abierta')
            .order('fecha_apertura', { ascending: false })
            .limit(1)
            .maybeSingle()
        );

        if (sesionRes?.error && (sesionRes.error.message?.includes('Failed to fetch') || sesionRes.error.message?.includes('fetch failed'))) {
          setDbOffline(true);
        }

        if (sesionRes?.data) {
          setSesionActiva(sesionRes.data as SesionCaja);
        } else {
          setSesionActiva(null);
        }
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
  };

  if (loadingInitial) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center space-y-4 max-w-sm bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
          <div className="inline-block animate-spin rounded-full h-10 w-10 border-4 border-blue-600 border-t-transparent" />
          <div>
            <h2 className="text-base font-bold text-slate-900">Iniciando Creaciones Pipe...</h2>
            <p className="text-xs text-slate-500 mt-1">Conectando con la base de datos...</p>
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
      {/* Barra de navegación con roles y PIN */}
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
            config={config}
            onOpenCajaTab={() => setCurrentTab('caja')}
          />
        )}

        {currentTab === 'ventas' && (
          <VentasModule
            config={config}
            onRefreshData={loadGlobalState}
          />
        )}

        {currentTab === 'inventario' && <InventarioModule />}

        {currentTab === 'confeccion' && (
          <ConfeccionModule sesionActiva={sesionActiva} config={config} />
        )}

        {currentTab === 'caja' && (
          <CajaModule
            sesionActiva={sesionActiva}
            config={config}
            onRefreshSesion={loadGlobalState}
          />
        )}

        {/* Protección de Ruta: Solo Administrador */}
        {currentTab === 'admin' && (
          isAdmin ? (
            <AdminModule
              config={config}
              onRefreshData={loadGlobalState}
            />
          ) : (
            <div className="max-w-md mx-auto my-16 p-8 bg-white rounded-3xl border border-rose-200 shadow-sm text-center space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center shadow-inner">
                <ShieldAlert className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Acceso Exclusivo de Administrador</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Has iniciado sesión como <strong className="text-slate-800">{currentUser?.nombre || 'Vendedor'}</strong>. El módulo administrativo contiene métricas financieras confidenciales y modificación de precios de la empresa.
              </p>
              <div className="flex gap-2 pt-2">
                <button
                  onClick={() => setCurrentTab('pos')}
                  className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors"
                >
                  Volver a Caja POS
                </button>
                <button
                  onClick={() => setShowAdminPinModal(true)}
                  className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 transition-all"
                >
                  Ingresar como Admin
                </button>
              </div>
            </div>
          )
        )}

        {currentTab === 'configuracion' && (
          <ConfiguracionModule
            config={config}
            onRefreshConfig={loadGlobalState}
          />
        )}
      </main>

      {/* Modal para elevar privilegios si un vendedor intenta entrar */}
      <PinLoginModal
        isOpen={showAdminPinModal}
        onClose={() => setShowAdminPinModal(false)}
        requiredRole="admin"
        title="Ingresar como Administrador"
        description="Ingresa el PIN de Administrador (1234) para desbloquear este módulo"
        onSuccess={() => {
          setShowAdminPinModal(false);
          setCurrentTab('admin');
        }}
      />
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
