'use client';

import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { SesionCaja, ConfiguracionNegocio } from '@/lib/types';
import { AuthProvider } from '@/lib/authContext';
import { Navbar } from '@/components/Navbar';
import { POSModule } from '@/components/POSModule';
import { InventarioModule } from '@/components/InventarioModule';
import { ConfeccionModule } from '@/components/ConfeccionModule';
import { CajaModule } from '@/components/CajaModule';
import { ConfiguracionModule } from '@/components/ConfiguracionModule';
import { AdminModule } from '@/components/AdminModule';

function AppContent() {
  const [currentTab, setCurrentTab] = useState<string>('pos');
  const [sesionActiva, setSesionActiva] = useState<SesionCaja | null>(null);
  const [config, setConfig] = useState<ConfiguracionNegocio | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(true);

  useEffect(() => {
    loadGlobalState();
  }, []);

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

        {currentTab === 'admin' && (
          <AdminModule
            config={config}
            onRefreshData={loadGlobalState}
          />
        )}

        {currentTab === 'configuracion' && (
          <ConfiguracionModule
            config={config}
            onRefreshConfig={loadGlobalState}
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
