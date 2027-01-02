'use client';

import React, { useState, useEffect } from 'react';
import {
  Settings,
  Printer,
  MessageCircle,
  Building,
  Save,
  CheckCircle2,
  Database,
  RefreshCw,
  AlertTriangle
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { ConfiguracionNegocio } from '@/lib/types';
import { useAuth } from '@/lib/authContext';
import { TicketImpresion, TicketData } from './TicketImpresion';

interface ConfiguracionModuleProps {
  config: ConfiguracionNegocio | null;
  onRefreshConfig: () => void;
}

export const ConfiguracionModule: React.FC<ConfiguracionModuleProps> = ({
  config,
  onRefreshConfig,
}) => {
  const { isAdmin } = useAuth();
  const [nombreNegocio, setNombreNegocio] = useState(config?.nombre_negocio || 'Creaciones Pipe');
  const [telefonoWhatsApp, setTelefonoWhatsApp] = useState(config?.telefono_whatsapp || '');
  const [direccion, setDireccion] = useState(config?.direccion || '');
  const [mensajeTicket, setMensajeTicket] = useState(
    config?.mensaje_ticket || '¡Gracias por su compra! Uniformes de calidad.'
  );
  const [anchoPapel, setAnchoPapel] = useState<number>(config?.ancho_papel_mm || 58);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Sincronizar campos del formulario si `config` llega después del montaje inicial
  useEffect(() => {
    if (!config) return;
    setNombreNegocio(config.nombre_negocio || 'Creaciones Pipe');
    setTelefonoWhatsApp(config.telefono_whatsapp || '');
    setDireccion(config.direccion || '');
    setMensajeTicket(
      config.mensaje_ticket || '¡Gracias por su compra! Uniformes de calidad.'
    );
    setAnchoPapel(config.ancho_papel_mm || 58);
  }, [config]);

  // Ticket de prueba para la ticketera
  const [testTicket, setTestTicket] = useState<TicketData | null>(null);

  // Estado real de conexión a Supabase
  const [dbStatus, setDbStatus] = useState<'checking' | 'ok' | 'error'>('checking');
  const [dbLatencyMs, setDbLatencyMs] = useState<number | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);

  const checkDbConnection = async () => {
    setDbStatus('checking');
    setDbError(null);
    const t0 = performance.now();
    try {
      const { error } = await supabase
        .from('configuracion_negocio')
        .select('id')
        .limit(1);
      if (error) throw error;
      setDbLatencyMs(Math.round(performance.now() - t0));
      setDbStatus('ok');
    } catch (err: any) {
      setDbStatus('error');
      setDbError(err?.message || 'No se pudo contactar la base de datos.');
    }
  };

  useEffect(() => {
    if (isAdmin) {
      checkDbConnection();
    }
  }, [isAdmin]);

  if (!isAdmin) {
    return null;
  }

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setSavedSuccess(false);

    try {
      if (config?.id) {
        const { error } = await supabase
          .from('configuracion_negocio')
          .update({
            nombre_negocio: nombreNegocio.trim(),
            telefono_whatsapp: telefonoWhatsApp.trim(),
            direccion: direccion.trim(),
            mensaje_ticket: mensajeTicket.trim(),
            ancho_papel_mm: anchoPapel,
            updated_at: new Date().toISOString(),
          })
          .eq('id', config.id);

        if (error) throw error;
      } else {
        const { error } = await supabase.from('configuracion_negocio').insert({
          nombre_negocio: nombreNegocio.trim(),
          telefono_whatsapp: telefonoWhatsApp.trim(),
          direccion: direccion.trim(),
          mensaje_ticket: mensajeTicket.trim(),
          ancho_papel_mm: anchoPapel,
        });

        if (error) throw error;
      }

      setSavedSuccess(true);
      onRefreshConfig();
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err: any) {
      alert('Error guardando configuración: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleProbarImpresora = () => {
    setTestTicket({
      tipo: 'venta',
      fecha: new Date().toISOString(),
      clienteNombre: 'Prueba de Impresión',
      metodoPago: 'efectivo',
      items: [
        {
          nombre: 'Camisa Polo Prueba',
          talla: 'Talla 10',
          cantidad: 1,
          precioUnitario: 35000,
          subtotal: 35000,
        },
      ],
      total: 35000,
      montoRecibido: 50000,
      cambio: 15000,
    });
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8 space-y-6">
      
      {/* Encabezado */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
        <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <Settings className="w-6 h-6 text-blue-600" />
          <span>Ajustes del Sistema & Ticketera DigitalPOS</span>
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          Personaliza los datos de Creaciones Pipe para los tickets impresos y los mensajes de WhatsApp.
        </p>
      </div>

      <form onSubmit={handleGuardar} className="space-y-6">
        
        {/* Datos del Negocio */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building className="w-4 h-4 text-blue-600" />
            <span>Información del Negocio</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Nombre del Negocio:
              </label>
              <input
                type="text"
                required
                value={nombreNegocio}
                onChange={(e) => setNombreNegocio(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Teléfono / WhatsApp para Recibos:
              </label>
              <input
                type="tel"
                placeholder="Ej: 3101234567"
                value={telefonoWhatsApp}
                onChange={(e) => setTelefonoWhatsApp(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
              Dirección o Local comercial:
            </label>
            <input
              type="text"
              placeholder="Ej: Carrera 15 # 8-40"
              value={direccion}
              onChange={(e) => setDireccion(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
              Mensaje al Pie del Ticket:
            </label>
            <input
              type="text"
              value={mensajeTicket}
              onChange={(e) => setMensajeTicket(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Configuración de Impresora Térmica DigitalPOS */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Printer className="w-4 h-4 text-emerald-600" />
              <span>Impresora de Tickets (DigitalPOS)</span>
            </h3>
            <button
              type="button"
              onClick={handleProbarImpresora}
              className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir Ticket de Prueba</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase mb-2">
              Ancho del Rollo de Papel Térmico:
            </label>
            <div className="grid grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setAnchoPapel(58)}
                className={`p-4 rounded-2xl border text-left transition-all ${
                  anchoPapel === 58
                    ? 'border-blue-600 bg-blue-50/60 ring-2 ring-blue-500/20'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className="block font-bold text-slate-900 text-sm">Rollo 58 mm (Recomendado)</span>
                <span className="block text-xs text-slate-500 mt-1">
                  El rollo compacto estándar de la mayoría de impresoras DigitalPOS portátiles y de mostrador.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAnchoPapel(80)}
                className={`p-4 rounded-2xl border text-left transition-all ${
                  anchoPapel === 80
                    ? 'border-blue-600 bg-blue-50/60 ring-2 ring-blue-500/20'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className="block font-bold text-slate-900 text-sm">Rollo 80 mm</span>
                <span className="block text-xs text-slate-500 mt-1">
                  Rollo térmico ancho para impresoras de alta velocidad.
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Estado Real de la Base de Datos */}
        <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-700 font-bold">
              <Database
                className={`w-4 h-4 ${
                  dbStatus === 'ok'
                    ? 'text-emerald-600'
                    : dbStatus === 'error'
                      ? 'text-rose-600'
                      : 'text-amber-500'
                }`}
              />
              <span>Conexión a Base de Datos Supabase:</span>
              {dbStatus === 'checking' && (
                <span className="text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full text-[11px]">
                  Verificando...
                </span>
              )}
              {dbStatus === 'ok' && (
                <span className="text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full text-[11px]">
                  Conectado{dbLatencyMs !== null ? ` (${dbLatencyMs} ms)` : ''}
                </span>
              )}
              {dbStatus === 'error' && (
                <span className="text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full text-[11px] inline-flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" />
                  Sin conexión
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={checkDbConnection}
              disabled={dbStatus === 'checking'}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${dbStatus === 'checking' ? 'animate-spin' : ''}`} />
              <span>Probar conexión</span>
            </button>
          </div>
          {dbStatus === 'error' && dbError ? (
            <p className="text-rose-600 font-medium">{dbError}</p>
          ) : (
            <p className="text-slate-500">
              Tu información se almacena y sincroniza de forma segura en tu proyecto de Supabase en la nube.
            </p>
          )}
        </div>

        {/* Botón Guardar */}
        <div className="flex items-center justify-between pt-2">
          {savedSuccess && (
            <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-600">
              <CheckCircle2 className="w-4 h-4" />
              ¡Cambios guardados con éxito!
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="ml-auto flex items-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl shadow-lg shadow-blue-500/25 transition-all disabled:opacity-50 active:scale-95"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Guardando...' : 'Guardar Ajustes'}</span>
          </button>
        </div>

      </form>

      {/* Ticket de prueba */}
      {testTicket && (
        <TicketImpresion
          data={testTicket}
          config={{
            id: 'demo',
            nombre_negocio: nombreNegocio,
            telefono_whatsapp: telefonoWhatsApp,
            direccion: direccion,
            mensaje_ticket: mensajeTicket,
            ancho_papel_mm: anchoPapel,
            simbolo_moneda: '$',
          }}
          onClose={() => setTestTicket(null)}
        />
      )}

    </div>
  );
};
