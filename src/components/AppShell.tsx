'use client';

import React, { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from '@/lib/authContext';
import { AppStateProvider, useAppState } from '@/lib/appStateContext';
import { LoginScreen } from '@/components/LoginScreen';
import { Navbar } from '@/components/Navbar';

const ADMIN_ONLY_PREFIXES = ['/costos', '/admin', '/qr', '/configuracion', '/confeccion'];

function AppShellContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { currentUser, isAdmin, authLoading } = useAuth();
  const { sesionActiva, config, loadingInitial, setLoadingInitial, dbOffline } = useAppState();

  const isAdminRoute = ADMIN_ONLY_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  // Blindaje en cliente: redirigir a /pos si un no-admin navega a ruta exclusiva de administrador
  useEffect(() => {
    if (!authLoading && currentUser && !isAdmin && isAdminRoute) {
      router.replace('/pos');
    }
  }, [authLoading, currentUser, isAdmin, isAdminRoute, router]);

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
      <Navbar sesionActiva={sesionActiva} config={config} />

      {/* Aviso si la base de datos no responde */}
      {dbOffline && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-3">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="text-xs text-amber-900 space-y-0.5">
              <p className="font-bold text-sm flex items-center gap-1.5 text-amber-800">
                <span>⚠️ Sin conexión con la base de datos</span>
              </p>
              <p>
                {isAdmin
                  ? 'Verifica tu conexión a internet o revisa en tu panel de Supabase que el proyecto esté activo.'
                  : 'No fue posible conectar con el servidor. Intenta recargar o avisa al Administrador.'}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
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

      {/* Contenido de la ruta activa */}
      <main className="flex-1">
        {!isAdmin && isAdminRoute ? (
          <div className="max-w-md mx-auto my-16 p-8 bg-white rounded-3xl border border-rose-200 shadow-sm text-center space-y-4">
            <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center shadow-inner">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Acceso Exclusivo de Administrador</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Has iniciado sesión como <strong className="text-slate-800">{currentUser.nombre}</strong>. Cierra sesión e ingresa con una cuenta de Administrador para ver este módulo.
            </p>
            <button
              onClick={() => router.replace('/pos')}
              className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors"
            >
              Volver a Caja POS
            </button>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <AuthProvider>
      <AppStateProvider>
        <AppShellContent>{children}</AppShellContent>
      </AppStateProvider>
    </AuthProvider>
  );
};
