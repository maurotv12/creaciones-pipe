'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from './supabase';
import { Usuario } from './types';

interface AuthContextType {
  currentUser: Usuario | null;
  usuarios: Usuario[];
  loginWithPin: (pin: string, userId?: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  isAdmin: boolean;
  reloadUsuarios: () => Promise<void>;
  setCurrentUser: (user: Usuario | null) => void;
}

const DEFAULT_USERS: Usuario[] = [
  {
    id: 'default-admin',
    nombre: 'Administrador Pipe',
    pin: '1234',
    rol: 'admin',
    activo: true,
  },
  {
    id: 'default-vendedor',
    nombre: 'Vendedor Mostrador',
    pin: '0000',
    rol: 'vendedor',
    activo: true,
  },
];

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<Usuario | null>(null);
  const [usuarios, setUsuarios] = useState<Usuario[]>(DEFAULT_USERS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadUsuarios();
  }, []);

  const loadUsuarios = async () => {
    try {
      const { data, error } = await supabase
        .from('usuarios')
        .select('*')
        .eq('activo', true)
        .order('rol');

      if (!error && data && data.length > 0) {
        setUsuarios(data as Usuario[]);
        // Restaurar sesión guardada o usar el primer usuario
        const savedUserId = typeof window !== 'undefined' ? localStorage.getItem('pipe_user_id') : null;
        const matched = (data as Usuario[]).find((u) => u.id === savedUserId);
        if (matched) {
          setCurrentUser(matched);
        } else {
          // Por defecto iniciar como vendedor para mayor seguridad
          const defaultVend = (data as Usuario[]).find((u) => u.rol === 'vendedor') || (data as Usuario[])[0];
          setCurrentUser(defaultVend);
        }
      } else {
        // Fallback a usuarios locales por defecto si la tabla aún no se ha creado en Supabase
        setUsuarios(DEFAULT_USERS);
        const savedUserId = typeof window !== 'undefined' ? localStorage.getItem('pipe_user_id') : null;
        const matched = DEFAULT_USERS.find((u) => u.id === savedUserId) || DEFAULT_USERS[1];
        setCurrentUser(matched);
      }
    } catch (err) {
      console.warn('Usando usuarios por defecto:', err);
      setUsuarios(DEFAULT_USERS);
      setCurrentUser(DEFAULT_USERS[1]);
    } finally {
      setLoading(false);
    }
  };

  const loginWithPin = async (pin: string, userId?: string): Promise<{ success: boolean; message?: string }> => {
    let targetUser: Usuario | undefined;

    if (userId) {
      targetUser = usuarios.find((u) => u.id === userId);
    } else {
      targetUser = usuarios.find((u) => u.pin === pin);
    }

    if (!targetUser) {
      return { success: false, message: 'Usuario no encontrado' };
    }

    if (targetUser.pin !== pin) {
      return { success: false, message: 'PIN incorrecto. Intenta de nuevo.' };
    }

    setCurrentUser(targetUser);
    if (typeof window !== 'undefined') {
      localStorage.setItem('pipe_user_id', targetUser.id);
    }
    return { success: true };
  };

  const logout = () => {
    // Alternar al vendedor por defecto o requerir PIN
    const vendedor = usuarios.find((u) => u.rol === 'vendedor') || usuarios[0];
    if (vendedor) {
      setCurrentUser(vendedor);
      if (typeof window !== 'undefined') {
        localStorage.setItem('pipe_user_id', vendedor.id);
      }
    } else {
      setCurrentUser(null);
      if (typeof window !== 'undefined') {
        localStorage.removeItem('pipe_user_id');
      }
    }
  };

  const isAdmin = currentUser?.rol === 'admin';

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        usuarios,
        loginWithPin,
        logout,
        isAdmin,
        reloadUsuarios: loadUsuarios,
        setCurrentUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider');
  }
  return context;
};
