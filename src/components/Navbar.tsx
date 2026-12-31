'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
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
  LogOut,
  KeyRound,
  X,
  CheckCircle2,
  QrCode,
  Calculator
} from 'lucide-react';
import { SesionCaja, ConfiguracionNegocio } from '@/lib/types';
import { formatCurrency } from '@/lib/formatters';
import { useAuth } from '@/lib/authContext';

interface NavbarProps {
  sesionActiva: SesionCaja | null;
  config: ConfiguracionNegocio | null;
}

export const Navbar: React.FC<NavbarProps> = ({
  sesionActiva,
  config
}) => {
  const pathname = usePathname() || '/pos';
  const { currentUser, isAdmin, logout } = useAuth();
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);
  const [credsMsg, setCredsMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredsMsg(null);
    setSavingCreds(true);
    try {
      const res = await fetch('/api/auth/change-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword: newPassword.trim() || undefined,
          newPin: isAdmin && newPin.trim() ? newPin.trim() : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCredsMsg({ type: 'err', text: json.error || 'No se pudo actualizar.' });
      } else {
        setCredsMsg({ type: 'ok', text: '¡Credenciales actualizadas con éxito!' });
        setCurrentPassword('');
        setNewPassword('');
        setNewPin('');
      }
    } catch {
      setCredsMsg({ type: 'err', text: 'Error de conexión con el servidor.' });
    } finally {
      setSavingCreds(false);
    }
  };

  const allNavItems = [
    { id: 'pos', href: '/pos', label: 'Caja', icon: ShoppingCart, adminOnly: false, iconOnly: false },
    { id: 'ventas', href: '/ventas', label: 'Ventas', icon: ReceiptText, adminOnly: false, iconOnly: false },
    { id: 'inventario', href: '/inventario', label: 'Inventario', icon: Package, adminOnly: false, iconOnly: false },
    { id: 'confeccion', href: '/confeccion', label: 'Confección', icon: Scissors, adminOnly: true, iconOnly: false },
    { id: 'caja', href: '/caja', label: 'Turno Caja', icon: DollarSign, adminOnly: false, iconOnly: false },
    { id: 'qr', href: '/qr', label: 'QR', icon: QrCode, adminOnly: true, iconOnly: false },
    { id: 'costos', href: '/costos', label: 'Costos', icon: Calculator, adminOnly: true, iconOnly: false },
    { id: 'admin', href: '/admin', label: 'Admin', icon: ShieldCheck, adminOnly: true, iconOnly: false },
    { id: 'configuracion', href: '/configuracion', label: 'Ajustes', icon: Settings, adminOnly: true, iconOnly: true },
  ];

  const navItems = allNavItems.filter((item) => !item.adminOnly || isAdmin);
  const isPathActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
      {/* Header superior */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 shadow-sm print:hidden">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-4 lg:px-5">
          <div className="flex items-center justify-between gap-2 h-16">
            {/* Logo / Nombre del Negocio */}
            <Link href="/pos" className="flex items-center gap-2 shrink-0">
              <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 shrink-0">
                <Scissors className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-slate-900 leading-tight whitespace-nowrap">
                  {config?.nombre_negocio || 'Creaciones Pipe'}
                </h1>
                <p className="text-[10px] text-slate-500 font-medium hidden xl:block whitespace-nowrap">
                  Uniformes Escolares
                </p>
              </div>
            </Link>

            {/* Pestañas para Escritorio */}
            <nav className="hidden lg:flex items-center gap-0.5 bg-slate-100 p-1 rounded-2xl border border-slate-200/80 min-w-0 overflow-x-auto no-scrollbar">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = isPathActive(item.href);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    title={item.label}
                    aria-label={item.label}
                    className={`flex items-center gap-1 shrink-0 rounded-xl text-[11px] xl:text-xs font-bold whitespace-nowrap transition-all ${
                      item.iconOnly ? 'p-1.5' : 'px-2 py-1.5'
                    } ${
                      isActive
                        ? 'bg-white text-blue-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-500'}`} />
                    {!item.iconOnly && <span>{item.label}</span>}
                  </Link>
                );
              })}
            </nav>

            {/* Zona Derecha: Mi Caja + Usuario + Cerrar Sesión */}
            <div className="flex items-center gap-2 shrink-0">
              {sesionActiva ? (
                <Link
                  href="/caja"
                  className="hidden sm:flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 hover:bg-emerald-100 transition-colors shadow-sm"
                  title="Mi Caja abierta"
                >
                  <CircleDot className="w-3 h-3 text-emerald-600 animate-pulse shrink-0" />
                  <span>
                    <span className="hidden 2xl:inline">Mi Caja: </span>
                    {formatCurrency(sesionActiva.monto_apertura)}
                  </span>
                </Link>
              ) : (
                <Link
                  href="/caja"
                  className="hidden sm:flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 hover:bg-rose-100 transition-colors shadow-sm"
                  title="Debes abrir tu turno de caja para poder vender"
                >
                  <AlertCircle className="w-3 h-3 text-rose-600 shrink-0" />
                  <span>
                    <span className="2xl:hidden">Sin Caja</span>
                    <span className="hidden 2xl:inline">Sin Turno Abierto</span>
                  </span>
                </Link>
              )}

              {/* Tarjeta de Usuario Logueado (clic para cambiar clave/PIN) */}
              <button
                type="button"
                onClick={() => {
                  setCredsMsg(null);
                  setCurrentPassword('');
                  setNewPassword('');
                  setNewPin('');
                  setShowProfileModal(true);
                }}
                title="Mi Cuenta: cambiar mi contraseña o PIN"
                className="flex items-center gap-2 px-2 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors shrink-0"
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0 ${
                    isAdmin ? 'bg-blue-600' : 'bg-emerald-600'
                  }`}
                >
                  {isAdmin ? <ShieldCheck className="w-4 h-4" /> : <User className="w-4 h-4" />}
                </div>
                <div className="text-left hidden 2xl:block">
                  <p className="text-xs font-bold text-slate-900 leading-tight max-w-[120px] truncate whitespace-nowrap">
                    {currentUser?.nombre || 'Usuario'}
                  </p>
                  <span
                    className={`text-[10px] font-bold uppercase whitespace-nowrap ${
                      isAdmin ? 'text-blue-600' : 'text-emerald-600'
                    }`}
                  >
                    {currentUser?.rol || 'vendedor'} · Clave
                  </span>
                </div>
              </button>

              {/* Botón Cerrar Sesión */}
              <button
                onClick={() => logout()}
                className="flex items-center gap-1.5 px-2.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
                title="Cerrar sesión"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span className="hidden 2xl:inline">Salir</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Barra de Navegación Inferior Móvil */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-safe print:hidden shadow-lg">
        <div
          className={
            isAdmin
              ? 'flex items-stretch h-16 overflow-x-auto no-scrollbar px-1'
              : 'grid grid-cols-5 h-16'
          }
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = isPathActive(item.href);
            return (
              <Link
                key={item.id}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 transition-colors relative ${
                  isAdmin ? 'min-w-[70px] flex-1 shrink-0 px-1.5' : ''
                } ${
                  isActive ? 'text-blue-600 font-bold' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.5]' : 'stroke-2'}`} />
                <span className="text-[10px] truncate max-w-[66px]">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Modal Mi Cuenta: Cambiar Contraseña / PIN */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-blue-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Mi Cuenta y Seguridad</h3>
                  <p className="text-[11px] text-slate-500">
                    {currentUser?.nombre} (@{currentUser?.username || currentUser?.rol})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCredentials} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Contraseña Actual *
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  placeholder="Ingresa tu contraseña actual"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Nueva Contraseña (opcional)
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  placeholder="Mínimo 6 caracteres"
                />
              </div>

              {isAdmin && (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                    Nuevo PIN Exprés (4 dígitos, opcional)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-center text-sm font-mono font-bold tracking-widest"
                    placeholder="••••"
                  />
                </div>
              )}

              {credsMsg && (
                <div
                  className={`p-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                    credsMsg.type === 'ok'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                  }`}
                >
                  {credsMsg.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                  <span>{credsMsg.text}</span>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProfileModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={savingCreds}
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold disabled:opacity-60"
                >
                  {savingCreds ? 'Guardando...' : 'Actualizar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
