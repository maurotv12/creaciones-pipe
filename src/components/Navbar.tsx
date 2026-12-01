'use client';

import React from 'react';
import {
  ShoppingCart,
  Package,
  Scissors,
  DollarSign,
  Settings,
  ShieldCheck,
  ReceiptText,
  CircleDot,
  AlertCircle,
  User,
  LogOut
} from 'lucide-react';
import { SesionCaja, ConfiguracionNegocio } from '@/lib/types';
import { formatCurrency } from '@/lib/formatters';
import { useAuth } from '@/lib/authContext';

interface NavbarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  sesionActiva: SesionCaja | null;
  config: ConfiguracionNegocio | null;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  setCurrentTab,
  sesionActiva,
  config
}) => {
  const { currentUser, isAdmin, logout } = useAuth();

  const allNavItems = [
    { id: 'pos', label: 'Caja POS', icon: ShoppingCart, adminOnly: false },
    { id: 'ventas', label: 'Ventas', icon: ReceiptText, adminOnly: false },
    { id: 'inventario', label: 'Inventario', icon: Package, adminOnly: false },
    { id: 'confeccion', label: 'Confección', icon: Scissors, adminOnly: false },
    { id: 'caja', label: 'Turno Caja', icon: DollarSign, adminOnly: false },
    { id: 'admin', label: 'Administración', icon: ShieldCheck, adminOnly: true },
    { id: 'configuracion', label: 'Ajustes', icon: Settings, adminOnly: false },
  ];

  const navItems = allNavItems.filter((item) => !item.adminOnly || isAdmin);

  return (
    <>
      {/* Header superior */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 shadow-sm print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            {/* Logo / Nombre del Negocio */}
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
                <Scissors className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                  {config?.nombre_negocio || 'Creaciones Pipe'}
                </h1>
                <p className="text-[11px] text-slate-500 font-medium hidden sm:block">
                  Uniformes Escolares & Confección
                </p>
              </div>
            </div>

            {/* Pestañas para Escritorio */}
            <nav className="hidden lg:flex items-center gap-1 bg-slate-100 p-1.5 rounded-2xl border border-slate-200/80">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setCurrentTab(item.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      isActive
                        ? 'bg-white text-blue-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isActive ? 'text-blue-600' : 'text-slate-500'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Zona Derecha: Mi Caja + Usuario + Cerrar Sesión */}
            <div className="flex items-center gap-2">
              {sesionActiva ? (
                <button
                  onClick={() => setCurrentTab('caja')}
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold hover:bg-emerald-100 transition-colors shadow-sm"
                  title="Tu turno de caja está abierto"
                >
                  <CircleDot className="w-3 h-3 text-emerald-600 animate-pulse" />
                  <span>Mi Caja: {formatCurrency(sesionActiva.monto_apertura)}</span>
                </button>
              ) : (
                <button
                  onClick={() => setCurrentTab('caja')}
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold hover:bg-rose-100 transition-colors shadow-sm"
                  title="Debes abrir tu turno de caja para poder vender"
                >
                  <AlertCircle className="w-3 h-3 text-rose-600" />
                  <span>Sin Turno Abierto</span>
                </button>
              )}

              {/* Tarjeta de Usuario Logueado */}
              <div className="flex items-center gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-bold ${
                    isAdmin ? 'bg-blue-600' : 'bg-emerald-600'
                  }`}
                >
                  {isAdmin ? <ShieldCheck className="w-4 h-4" /> : <User className="w-4 h-4" />}
                </div>
                <div className="text-left hidden md:block">
                  <p className="text-xs font-bold text-slate-900 leading-tight max-w-[120px] truncate">
                    {currentUser?.nombre || 'Usuario'}
                  </p>
                  <span
                    className={`text-[10px] font-bold uppercase ${
                      isAdmin ? 'text-blue-600' : 'text-emerald-600'
                    }`}
                  >
                    {currentUser?.rol || 'vendedor'}
                  </span>
                </div>
              </div>

              {/* Botón Cerrar Sesión */}
              <button
                onClick={() => logout()}
                className="flex items-center gap-1.5 px-2.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-colors"
                title="Cerrar sesión"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden xl:inline">Salir</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Barra de Navegación Inferior Móvil */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-safe print:hidden shadow-lg">
        <div className={`grid h-16 ${isAdmin ? 'grid-cols-7' : 'grid-cols-6'}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setCurrentTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 transition-colors relative ${
                  isActive ? 'text-blue-600 font-bold' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.5]' : 'stroke-2'}`} />
                <span className="text-[9px] truncate max-w-[54px]">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
