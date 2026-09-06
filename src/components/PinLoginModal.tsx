'use client';

import React, { useState, useEffect } from 'react';
import { ShieldCheck, User, Delete, X, Lock, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/authContext';
import { Usuario } from '@/lib/types';

interface PinLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  requiredRole?: 'admin' | 'vendedor';
  onSuccess?: () => void;
  title?: string;
  description?: string;
}

export const PinLoginModal: React.FC<PinLoginModalProps> = ({
  isOpen,
  onClose,
  requiredRole,
  onSuccess,
  title = 'Autenticación con PIN',
  description = 'Ingresa tu PIN de 4 dígitos para continuar',
}) => {
  const { usuarios, loginWithPin } = useAuth();

  // Filtrar estrictamente según el rol requerido
  const availableUsers = requiredRole
    ? usuarios.filter((u) => u.rol === requiredRole)
    : usuarios;

  const [selectedUser, setSelectedUser] = useState<Usuario | null>(null);
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Reiniciar estado cada vez que se abre el modal o cambia el rol requerido
  useEffect(() => {
    if (isOpen) {
      setPin('');
      setErrorMsg('');
      const users = requiredRole
        ? usuarios.filter((u) => u.rol === requiredRole)
        : usuarios;

      setSelectedUser(users[0] || null);
    }
  }, [isOpen, requiredRole, usuarios]);

  if (!isOpen) return null;

  const handleKeyPress = (digit: string) => {
    if (pin.length < 4) {
      const newPin = pin + digit;
      setPin(newPin);
      setErrorMsg('');
      if (newPin.length === 4) {
        verifyPin(newPin);
      }
    }
  };

  const handleBackspace = () => {
    setPin((prev) => prev.slice(0, -1));
    setErrorMsg('');
  };

  const handleClear = () => {
    setPin('');
    setErrorMsg('');
  };

  const verifyPin = async (inputPin: string) => {
    if (!selectedUser) {
      setErrorMsg('No hay un usuario seleccionado');
      return;
    }

    // Validación estricta de seguridad de rol
    if (requiredRole && selectedUser.rol !== requiredRole) {
      setErrorMsg(`Este módulo requiere un usuario con rol ${requiredRole.toUpperCase()}`);
      setPin('');
      return;
    }

    const res = await loginWithPin(inputPin, selectedUser.id);
    if (res.success) {
      setPin('');
      setErrorMsg('');
      if (onSuccess) onSuccess();
      onClose();
    } else {
      setErrorMsg(res.message || 'PIN incorrecto');
      setPin('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl max-w-xs w-full p-6 border border-slate-200 text-center animate-in fade-in zoom-in-95 duration-200 relative">
        
        {/* Botón Cerrar */}
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg absolute right-4 top-4 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Icono Cabecera */}
        <div className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center mb-3 shadow-inner ${
          requiredRole === 'admin'
            ? 'bg-blue-50 text-blue-600 border border-blue-100'
            : 'bg-slate-100 text-slate-700'
        }`}>
          {requiredRole === 'admin' ? (
            <ShieldCheck className="w-6 h-6" />
          ) : (
            <Lock className="w-6 h-6" />
          )}
        </div>

        <h3 className="text-base font-bold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-1">{description}</p>

        {/* Selector de Usuario o Indicador Fijo */}
        <div className="my-4">
          {requiredRole === 'admin' ? (
            /* Si se requiere admin, mostrar tarjeta clara del admin sin opción de elegir vendedor */
            <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-2xl flex items-center justify-center gap-2.5 text-blue-950">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <div className="text-left">
                <p className="text-xs font-bold leading-tight">
                  {selectedUser?.nombre || 'Administrador Pipe'}
                </p>
                <span className="text-[10px] uppercase font-bold text-blue-600 tracking-wider">
                  Rol Requerido: Administrador
                </span>
              </div>
            </div>
          ) : availableUsers.length > 1 ? (
            /* Si es cambio de usuario general, permitir elegir entre todos */
            <select
              value={selectedUser?.id || ''}
              onChange={(e) => {
                const u = availableUsers.find((x) => x.id === e.target.value);
                if (u) {
                  setSelectedUser(u);
                  setPin('');
                  setErrorMsg('');
                }
              }}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-blue-500"
            >
              {availableUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre} — ({u.rol.toUpperCase()})
                </option>
              ))}
            </select>
          ) : (
            <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-xs font-bold text-slate-700">
              {selectedUser?.nombre}
            </div>
          )}
        </div>

        {/* Indicadores de PIN (4 Puntos) */}
        <div className="flex justify-center gap-3 my-3">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`w-3.5 h-3.5 rounded-full border-2 transition-all ${
                idx < pin.length
                  ? 'bg-blue-600 border-blue-600 scale-110'
                  : 'bg-transparent border-slate-300'
              }`}
            />
          ))}
        </div>

        {/* Mensaje de Error */}
        {errorMsg && (
          <p className="text-xs font-bold text-rose-600 mb-2 py-1 px-2 bg-rose-50 rounded-lg border border-rose-100">
            {errorMsg}
          </p>
        )}

        {/* Teclado Numérico Táctil */}
        <div className="grid grid-cols-3 gap-2 max-w-[220px] mx-auto mt-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKeyPress(digit)}
              className="w-16 h-12 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-900 font-bold text-lg flex items-center justify-center transition-all shadow-xs"
            >
              {digit}
            </button>
          ))}

          <button
            type="button"
            onClick={handleClear}
            className="w-16 h-12 rounded-xl bg-slate-50 hover:bg-slate-100 active:scale-95 text-slate-500 font-bold text-xs flex items-center justify-center"
          >
            Borrar
          </button>

          <button
            type="button"
            onClick={() => handleKeyPress('0')}
            className="w-16 h-12 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-900 font-bold text-lg flex items-center justify-center transition-all shadow-xs"
          >
            0
          </button>

          <button
            type="button"
            onClick={handleBackspace}
            className="w-16 h-12 rounded-xl bg-slate-50 hover:bg-slate-100 active:scale-95 text-slate-600 font-bold flex items-center justify-center"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <p className="text-[10px] text-slate-400 mt-4">
          {requiredRole === 'admin'
            ? 'PIN Administrador por defecto: 1234'
            : 'Admin: 1234 • Vendedor: 0000'}
        </p>

      </div>
    </div>
  );
};
