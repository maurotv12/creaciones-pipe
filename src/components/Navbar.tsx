'use client';

import React, { useState } from 'react';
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
  Lock,
  LogOut
} from 'lucide-react';
import { SesionCaja, ConfiguracionNegocio } from '@/lib/types';
import { formatCurrency } from '@/lib/formatters';
import { useAuth } from '@/lib/authContext';
import { PinLoginModal } from './PinLoginModal';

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
  const [showPinModal, setShowPinModal] = useState(false);
  const [targetTabAfterPin, setTargetTabAfterPin] = useState<string | null>(null);

  const navItems = [
    { id: 'pos', label: 'Caja POS', icon: ShoppingCart, adminOnly: false },
    { id: 'ventas', label: 'Ventas', icon: ReceiptText, adminOnly: false },
    { id: 'inventario', label: 'Inventario', icon: Package, adminOnly: false },
    { id: 'confeccion', label: 'Confección', icon: Scissors, adminOnly: false },
    { id: 'caja', label: 'Turno Caja', icon: DollarSign, adminOnly: false },
    { id: 'admin', label: 'Administración', icon: ShieldCheck, adminOnly: true },
    { id: 'configuracion', label: 'Ajustes', icon: Settings, adminOnly: false },
  ];

  const handleTabClick = (itemId: string, adminOnly: boolean) => {
    if (adminOnly && !isAdmin) {
      setTargetTabAfterPin(itemId);
      setShowPinModal(true);
      return;
    }
    setCurrentTab(itemId);
  };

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
                    onClick={() => handleTabClick(item.id, item.adminOnly)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      isActive
                        ? 'bg-white text-blue-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isActive ? 'text-blue-600' : 'text-slate-500'}`} />
                    <span>{item.label}</span>
                    {item.adminOnly && !isAdmin && (
                      <Lock className="w-3 h-3 text-slate-400" />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Zona Derecha: Turno de Caja y Usuario con PIN */}
            <div className="flex items-center gap-2">
              
              {/* Estado de la Caja */}
              {sesionActiva ? (
                <button
                  onClick={() => setCurrentTab('caja')}
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold hover:bg-emerald-100 transition-colors shadow-sm"
                >
                  <CircleDot className="w-3 h-3 text-emerald-600 animate-pulse" />
                  <span>Base: {formatCurrency(sesionActiva.monto_apertura)}</span>
                </button>
              ) : (
                <button
                  onClick={() => setCurrentTab('caja')}
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold hover:bg-rose-100 transition-colors shadow-sm"
                >
                  <AlertCircle className="w-3 h-3 text-rose-600" />
                  <span>Caja Cerrada</span>
                </button>
              )}

              {/* Botón de Usuario Actual y Cambio de Rol */}
              <button
                onClick={() => setShowPinModal(true)}
                className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-all"
                title="Haz clic para cambiar de usuario o ingresar como Administrador"
              >
                <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-white text-xs font-bold ${
                  isAdmin ? 'bg-blue-600' : 'bg-emerald-600'
                }`}>
                  {isAdmin ? <ShieldCheck className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
                </div>
                <div className="text-left hidden md:block">
                  <p className="text-xs font-bold text-slate-900 leading-tight">
                    {currentUser?.nombre || 'Usuario'}
                  </p>
                  <span className={`text-[10px] font-bold uppercase ${
                    isAdmin ? 'text-blue-600' : 'text-emerald-600'
                  }`}>
                    {currentUser?.rol || 'Vendedor'}
                  </span>
                </div>
              </button>

            </div>

          </div>
        </div>
      </header>

      {/* Barra de Navegación Inferior Móvil */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-safe print:hidden shadow-lg">
        <div className="grid grid-cols-7 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleTabClick(item.id, item.adminOnly)}
                className={`flex flex-col items-center justify-center gap-1 transition-colors relative ${
                  isActive ? 'text-blue-600 font-bold' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.5]' : 'stroke-2'}`} />
                <span className="text-[9px] truncate max-w-[54px]">{item.label}</span>
                {item.adminOnly && !isAdmin && (
                  <Lock className="w-2.5 h-2.5 absolute top-2 right-3 text-slate-400" />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modal de PIN */}
      <PinLoginModal
        isOpen={showPinModal}
        onClose={() => {
          setShowPinModal(false);
          setTargetTabAfterPin(null);
        }}
        requiredRole={targetTabAfterPin === 'admin' ? 'admin' : undefined}
        title={targetTabAfterPin === 'admin' ? 'Acceso de Administrador Requerido' : 'Cambiar de Usuario'}
        description={
          targetTabAfterPin === 'admin'
            ? 'Ingresa el PIN de Administrador (1234) para acceder a este módulo'
            : 'Selecciona tu usuario e ingresa tu PIN de 4 dígitos'
        }
        onSuccess={() => {
          if (targetTabAfterPin) {
            setCurrentTab(targetTabAfterPin);
            setTargetTabAfterPin(null);
          }
        }}
      />
    </>
  );
};
