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
  QrCode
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
    { id: 'pos', href: '/pos', label: 'Caja POS', icon: ShoppingCart, adminOnly: false },
    { id: 'ventas', href: '/ventas', label: 'Ventas', icon: ReceiptText, adminOnly: false },
    { id: 'inventario', href: '/inventario', label: 'Inventario', icon: Package, adminOnly: false },
    { id: 'confeccion', href: '/confeccion', label: 'Confección', icon: Scissors, adminOnly: false },
    { id: 'caja', href: '/caja', label: 'Turno Caja', icon: DollarSign, adminOnly: false },
    { id: 'qr', href: '/qr', label: 'Códigos QR', icon: QrCode, adminOnly: true },
    { id: 'admin', href: '/admin', label: 'Administración', icon: ShieldCheck, adminOnly: true },
    { id: 'configuracion', href: '/configuracion', label: 'Ajustes', icon: Settings, adminOnly: true },
  ];

  const navItems = allNavItems.filter((item) => !item.adminOnly || isAdmin);
  const isPathActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
      {/* Header superior */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 shadow-sm print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            {/* Logo / Nombre del Negocio */}
            <Link href="/pos" className="flex items-center gap-3">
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
            </Link>

            {/* Pestañas para Escritorio */}
            <nav className="hidden lg:flex items-center gap-1 bg-slate-100 p-1.5 rounded-2xl border border-slate-200/80">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = isPathActive(item.href);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      isActive
                        ? 'bg-white text-blue-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isActive ? 'text-blue-600' : 'text-slate-500'}`} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            {/* Zona Derecha: Mi Caja + Usuario + Cerrar Sesión */}
            <div className="flex items-center gap-2">
              {sesionActiva ? (
                <Link
                  href="/caja"
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold hover:bg-emerald-100 transition-colors shadow-sm"
                  title="Tu turno de caja está abierto"
                >
                  <CircleDot className="w-3 h-3 text-emerald-600 animate-pulse" />
                  <span>Mi Caja: {formatCurrency(sesionActiva.monto_apertura)}</span>
                </Link>
              ) : (
                <Link
                  href="/caja"
                  className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold hover:bg-rose-100 transition-colors shadow-sm"
                  title="Debes abrir tu turno de caja para poder vender"
                >
                  <AlertCircle className="w-3 h-3 text-rose-600" />
                  <span>Sin Turno Abierto</span>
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
                className="flex items-center gap-2 px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors"
              >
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
                    {currentUser?.rol || 'vendedor'} · Clave
                  </span>
                </div>
              </button>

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
