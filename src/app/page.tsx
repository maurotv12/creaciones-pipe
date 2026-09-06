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

  useEffect(() => {
    loadGlobalState();
  }, []);

  // Blindaje: Si el usuario activo no es admin y está en la pestaña admin, redirigir a pos
  useEffect(() => {
    if (!isAdmin && currentTab === 'admin') {
      setCurrentTab('pos');
    }
  }, [isAdmin, currentTab]);

  const loadGlobalState = async () => {
    try {
      // 1. Cargar turno de caja activo si existe
      const { data: sesionData } = await supabase
        .from('sesiones_caja')
        .select('*')
        .eq('estado', 'abierta')
        .order('fecha_apertura', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (sesionData) {
        setSesionActiva(sesionData as SesionCaja);
      } else {
        setSesionActiva(null);
      }

      // 2. Cargar configuración del negocio
      const { data: configData } = await supabase
        .from('configuracion_negocio')
        .select('*')
        .limit(1)
        .maybeSingle();

      if (configData) {
        setConfig(configData as ConfiguracionNegocio);
      }
    } catch (err) {
      console.error('Error al cargar estado global:', err);
    } finally {
      setLoadingInitial(false);
    }
  };

  if (loadingInitial) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="inline-block animate-spin rounded-full h-10 w-10 border-4 border-blue-600 border-t-transparent" />
          <p className="text-sm font-bold text-slate-700">Iniciando Creaciones Pipe...</p>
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
