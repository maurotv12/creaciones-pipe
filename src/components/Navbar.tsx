'use client';

import React from 'react';
import {
  ShoppingCart,
  Package,
  Scissors,
  DollarSign,
  Settings,
  CircleDot,
  AlertCircle
} from 'lucide-react';
import { SesionCaja, ConfiguracionNegocio } from '@/lib/types';
import { formatCurrency } from '@/lib/formatters';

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
  const navItems = [
    { id: 'pos', label: 'Caja POS', icon: ShoppingCart },
    { id: 'inventario', label: 'Inventario', icon: Package },
    { id: 'confeccion', label: 'Confección & Pedidos', icon: Scissors },
    { id: 'caja', label: 'Turno de Caja', icon: DollarSign },
    { id: 'configuracion', label: 'Ajustes', icon: Settings },
  ];

  return (
    <>
      {/* Header superior para escritorio y móvil */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 shadow-sm print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            
            {/* Logo / Nombre del Negocio */}
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
                <Scissors className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-900 leading-tight">
                  {config?.nombre_negocio || 'Creaciones Pipe'}
                </h1>
                <p className="text-xs text-slate-500 font-medium hidden sm:block">
                  Uniformes Escolares & Confección
                </p>
              </div>
            </div>

            {/* Pestañas para pantallas medianas y grandes */}
            <nav className="hidden md:flex items-center gap-1 bg-slate-100 p-1.5 rounded-xl border border-slate-200/80">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setCurrentTab(item.id)}
                    className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                      isActive
                        ? 'bg-white text-blue-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isActive ? 'text-blue-600' : 'text-slate-500'}`} />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Estado de la Caja en Vivo */}
            <div className="flex items-center gap-2">
              {sesionActiva ? (
                <button
                  onClick={() => setCurrentTab('caja')}
                  className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold hover:bg-emerald-100 transition-colors shadow-sm"
                  title="Haz clic para ver el turno de caja"
                >
                  <CircleDot className="w-3.5 h-3.5 text-emerald-600 animate-pulse" />
                  <span className="hidden sm:inline">Caja Abierta:</span>
                  <span>Base {formatCurrency(sesionActiva.monto_apertura)}</span>
                </button>
              ) : (
                <button
                  onClick={() => setCurrentTab('caja')}
                  className="flex items-center gap-2 px-3 py-1.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold hover:bg-rose-100 transition-colors shadow-sm"
                >
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                  <span>Caja Cerrada</span>
                </button>
              )}
            </div>

          </div>
        </div>
      </header>

      {/* Barra de navegación inferior fija para teléfonos móviles */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-safe print:hidden shadow-lg">
        <div className="grid grid-cols-5 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setCurrentTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 transition-colors ${
                  isActive ? 'text-blue-600 font-bold' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.5]' : 'stroke-2'}`} />
                <span className="text-[10px] truncate max-w-[64px]">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
