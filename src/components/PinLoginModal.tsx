'use client';

import React, { useState, useEffect } from 'react';
import { ShieldCheck, Delete, X, Lock } from 'lucide-react';
import { useAuth } from '@/lib/authContext';
import { Usuario } from '@/lib/types';

interface PinLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  requiredRole?: 'admin' | 'vendedor';
  scope?: 'descuento' | 'anulacion' | 'ajuste_venta' | 'inventario_crear';
  onSuccess?: (authorizedUser?: Usuario) => void;
  title?: string;
  description?: string;
}

export const PinLoginModal: React.FC<PinLoginModalProps> = ({
  isOpen,
  onClose,
  requiredRole = 'admin',
  scope = 'descuento',
  onSuccess,
  title = 'Autorización Exprés',
  description = 'Ingresa el PIN de 4 dígitos de Administrador para autorizar esta acción',
}) => {
  const { usuarios, verifyExpressPin } = useAuth();

  const availableUsers = usuarios.filter((u) => u.activo && u.rol === requiredRole);

  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setErrorMsg('');
      const admins = usuarios.filter((u) => u.activo && u.rol === requiredRole);
      setSelectedUserId(admins[0]?.id || '');
    }
  }, [isOpen, requiredRole, usuarios]);

  if (!isOpen) return null;

  const verifyPin = async (inputPin: string) => {
    setVerifying(true);
    const res = await verifyExpressPin(inputPin, selectedUserId || undefined, requiredRole, scope);
    setVerifying(false);

    if (res.success) {
      setPin('');
      setErrorMsg('');
      if (onSuccess) {
        onSuccess(res.authorizedUser);
      } else {
        onClose();
      }
    } else {
      setErrorMsg(res.message || 'PIN incorrecto');
      setPin('');
    }
  };

  const handleKeyPress = (digit: string) => {
    if (verifying) return;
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
    if (verifying) return;
    setPin((prev) => prev.slice(0, -1));
    setErrorMsg('');
  };

  const handleClear = () => {
    if (verifying) return;
    setPin('');
    setErrorMsg('');
  };

  const selectedUser = availableUsers.find((u) => u.id === selectedUserId) || availableUsers[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl max-w-xs w-full p-6 border border-slate-200 text-center animate-in fade-in zoom-in-95 duration-200 relative">
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg absolute right-4 top-4 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center mb-3 shadow-inner bg-blue-50 text-blue-600 border border-blue-100">
          {requiredRole === 'admin' ? <ShieldCheck className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
        </div>

        <h3 className="text-base font-bold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-1">{description}</p>

        {/* Selector de Administrador si hay más de uno */}
        <div className="my-4">
          {availableUsers.length > 1 ? (
            <select
              value={selectedUserId}
              onChange={(e) => {
                setSelectedUserId(e.target.value);
                setPin('');
                setErrorMsg('');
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
            <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-2xl flex items-center justify-center gap-2.5 text-blue-950">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <div className="text-left">
                <p className="text-xs font-bold leading-tight">
                  {selectedUser?.nombre || 'Administrador'}
                </p>
                <span className="text-[10px] uppercase font-bold text-blue-600 tracking-wider">
                  Autorización sin cerrar tu sesión
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Indicadores de PIN */}
        <div className="flex justify-center gap-3 my-3">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`w-3.5 h-3.5 rounded-full border-2 transition-all ${
                idx < pin.length ? 'bg-blue-600 border-blue-600 scale-110' : 'bg-transparent border-slate-300'
              }`}
            />
          ))}
        </div>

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
              disabled={verifying}
              onClick={() => handleKeyPress(digit)}
              className="w-16 h-12 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-900 font-bold text-lg flex items-center justify-center transition-all shadow-xs disabled:opacity-50"
            >
              {digit}
            </button>
          ))}

          <button
            type="button"
            disabled={verifying}
            onClick={handleClear}
            className="w-16 h-12 rounded-xl bg-slate-50 hover:bg-slate-100 active:scale-95 text-slate-500 font-bold text-xs flex items-center justify-center"
          >
            Borrar
          </button>

          <button
            type="button"
            disabled={verifying}
            onClick={() => handleKeyPress('0')}
            className="w-16 h-12 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-900 font-bold text-lg flex items-center justify-center transition-all shadow-xs disabled:opacity-50"
          >
            0
          </button>

          <button
            type="button"
            disabled={verifying}
            onClick={handleBackspace}
            className="w-16 h-12 rounded-xl bg-slate-50 hover:bg-slate-100 active:scale-95 text-slate-600 font-bold flex items-center justify-center"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <p className="text-[10px] text-slate-400 mt-4">
          Permiso exprés: tu turno y sesión actual permanecerán abiertos.
        </p>
      </div>
    </div>
  );
};
