'use client';

import React, { useState, useEffect } from 'react';
import {
  ReceiptText,
  Search,
  Calendar,
  Filter,
  Eye,
  Printer,
  MessageCircle,
  Ban,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  DollarSign,
  Smartphone,
  Banknote,
  X,
  Lock,
  RotateCcw
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Venta, DetalleVenta, ConfiguracionNegocio } from '@/lib/types';
import { formatCurrency, formatDateTime } from '@/lib/formatters';
import { registrarMovimientoInventario } from '@/lib/kardex';
import { useAuth } from '@/lib/authContext';
import { TicketImpresion, TicketData } from './TicketImpresion';
import { PinLoginModal } from './PinLoginModal';

interface VentasModuleProps {
  config: ConfiguracionNegocio | null;
  onRefreshData?: () => void;
}

export const VentasModule: React.FC<VentasModuleProps> = ({ config, onRefreshData }) => {
  const { isAdmin, currentUser } = useAuth();

  const [ventas, setVentas] = useState<Venta[]>([]);
  const [loading, setLoading] = useState(true);

  // Filtros
  const [presetFecha, setPresetFecha] = useState<'hoy' | 'ayer' | 'semana' | 'mes' | 'todas' | 'personalizado'>('hoy');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [metodoPagoFiltro, setMetodoPagoFiltro] = useState<string>('todos');
  const [estadoFiltro, setEstadoFiltro] = useState<string>('todas');
  const [searchQuery, setSearchQuery] = useState('');

  // Modales
  const [selectedVentaForDetail, setSelectedVentaForDetail] = useState<Venta | null>(null);
  const [ticketParaImprimir, setTicketParaImprimir] = useState<TicketData | null>(null);

  // Anulación de venta
  const [ventaParaAnular, setVentaParaAnular] = useState<Venta | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [showAdminPinModal, setShowAdminPinModal] = useState(false);
  const [authorizedAdminName, setAuthorizedAdminName] = useState<string | null>(null);
  const [anulando, setAnulando] = useState(false);

  useEffect(() => {
    loadVentas();
  }, []);

  const loadVentas = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('ventas')
        .select(`
          *,
          detalles_venta (*)
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (data) {
        const normalized: Venta[] = (data as any[]).map((v) => {
          const items: DetalleVenta[] = v.detalles_venta || v.detalles || [];
          return {
            ...v,
            detalles: items,
            detalles_venta: items,
          };
        });
        setVentas(normalized);
      }
    } catch (err) {
      console.error('Error cargando ventas:', err);
    } finally {
      setLoading(false);
    }
  };

  // Filtrar según preset de fecha
  const matchesDatePreset = (dateStr: string) => {
    if (presetFecha === 'todas') return true;

    const vDate = new Date(dateStr);
    const now = new Date();

    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (presetFecha === 'hoy') {
      return vDate >= startOfToday && vDate <= endOfToday;
    }

    if (presetFecha === 'ayer') {
      const startOfYesterday = new Date(startOfToday);
      startOfYesterday.setDate(startOfYesterday.getDate() - 1);
      const endOfYesterday = new Date(endOfToday);
      endOfYesterday.setDate(endOfYesterday.getDate() - 1);
      return vDate >= startOfYesterday && vDate <= endOfYesterday;
    }

    if (presetFecha === 'semana') {
      const startOfWeek = new Date(startOfToday);
      startOfWeek.setDate(startOfWeek.getDate() - 7);
      return vDate >= startOfWeek;
    }

    if (presetFecha === 'mes') {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      return vDate >= startOfMonth;
    }

    if (presetFecha === 'personalizado') {
      if (!fechaDesde && !fechaHasta) return true;
      const start = fechaDesde ? new Date(fechaDesde + 'T00:00:00') : new Date(0);
      const end = fechaHasta ? new Date(fechaHasta + 'T23:59:59') : new Date(8640000000000000);
      return vDate >= start && vDate <= end;
    }

    return true;
  };

  // Listado filtrado
  const filteredVentas = ventas.filter((v) => {
    const matchesFecha = matchesDatePreset(v.created_at);
    const matchesMetodo = metodoPagoFiltro === 'todos' || v.metodo_pago === metodoPagoFiltro;
    
    // Estado
    const vEstado = v.estado || 'completada';
    const matchesEstado = estadoFiltro === 'todas' || vEstado === estadoFiltro;

    // Búsqueda libre
    const query = searchQuery.toLowerCase();
    const items = v.detalles || v.detalles_venta || [];
    const matchesSearch =
      (v.cliente_nombre && v.cliente_nombre.toLowerCase().includes(query)) ||
      (v.cliente_telefono && v.cliente_telefono.includes(query)) ||
      (v.vendedor_nombre && v.vendedor_nombre.toLowerCase().includes(query)) ||
      (items.some((d) => d.nombre_producto.toLowerCase().includes(query) || d.talla.toLowerCase().includes(query))) ||
      v.id.toLowerCase().includes(query);

    return matchesFecha && matchesMetodo && matchesEstado && matchesSearch;
  });

  // Métricas del período filtrado
  const ventasCompletadas = filteredVentas.filter((v) => (v.estado || 'completada') === 'completada');
  const ventasAnuladas = filteredVentas.filter((v) => v.estado === 'anulada');

  const totalFacturadoValido = ventasCompletadas.reduce((acc, v) => acc + v.total, 0);
  const totalEfectivo = ventasCompletadas
    .filter((v) => v.metodo_pago === 'efectivo' || v.metodo_pago === 'mixto')
    .reduce((acc, v) => acc + v.total, 0);
  const totalTransferencia = ventasCompletadas
    .filter((v) => v.metodo_pago === 'transferencia')
    .reduce((acc, v) => acc + v.total, 0);
  const totalDineroAnulado = ventasAnuladas.reduce((acc, v) => acc + v.total, 0);

  // Iniciar flujo de anulación
  const handleSolicitarAnulacion = (venta: Venta) => {
    setVentaParaAnular(venta);
    setMotivoAnulacion('');
    setAuthorizedAdminName(null);
    if (!isAdmin) {
      setShowAdminPinModal(true);
    }
  };

  // Confirmar y procesar anulación con devolución automática de stock
  const handleConfirmarAnulacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ventaParaAnular) return;
    if (!motivoAnulacion.trim()) {
      alert('Por favor ingresa un motivo para la anulación.');
      return;
    }

    setAnulando(true);
    try {
      // 1. Marcar venta como anulada en Supabase
      const { error: ventaError } = await supabase
        .from('ventas')
        .update({
          estado: 'anulada',
          motivo_anulacion: motivoAnulacion.trim(),
          anulada_at: new Date().toISOString(),
          anulada_por: authorizedAdminName || currentUser?.nombre || 'Administrador',
        })
        .eq('id', ventaParaAnular.id);

      if (ventaError) throw ventaError;

      // 2. Devolver stock a cada variante de los productos vendidos y registrar en Kardex
      if (ventaParaAnular.detalles && ventaParaAnular.detalles.length > 0) {
        for (const item of ventaParaAnular.detalles) {
          if (item.variante_id) {
            // Consultar stock actual y producto_id
            const { data: varianteData } = await supabase
              .from('variantes')
              .select('stock, producto_id')
              .eq('id', item.variante_id)
              .single();

            if (varianteData) {
              const stockRestaurado = varianteData.stock + item.cantidad;
              await supabase
                .from('variantes')
                .update({ stock: stockRestaurado })
                .eq('id', item.variante_id);

              await registrarMovimientoInventario({
                varianteId: item.variante_id,
                productoId: varianteData.producto_id,
                productoNombre: item.nombre_producto,
                talla: item.talla,
                tipo: 'entrada_anulacion',
                cantidad: item.cantidad,
                stockAnterior: varianteData.stock,
                stockNuevo: stockRestaurado,
                motivo: `Anulación venta #${ventaParaAnular.id.slice(0, 8)}: ${motivoAnulacion.trim()}`,
                usuarioId: currentUser?.id,
                usuarioNombre: authorizedAdminName || currentUser?.nombre || 'Administrador',
              });
            }
          }
        }
      }

      setVentaParaAnular(null);
      setMotivoAnulacion('');
      loadVentas();
      if (onRefreshData) onRefreshData();
      alert('Venta anulada con éxito. Las prendas han sido devueltas al inventario.');
    } catch (err: any) {
      alert('Error al anular la venta: ' + err.message);
    } finally {
      setAnulando(false);
    }
  };

  // Preparar ticket para imprimir
  const handlePrepararTicket = (v: Venta) => {
    const items = v.detalles || v.detalles_venta || [];
    setTicketParaImprimir({
      tipo: 'venta',
      fecha: v.created_at,
      clienteNombre: v.cliente_nombre || undefined,
      clienteTelefono: v.cliente_telefono || undefined,
      vendedorNombre: v.vendedor_nombre || undefined,
      metodoPago: v.metodo_pago,
      total: v.total,
      montoRecibido: v.monto_recibido || v.total,
      cambio: v.cambio || 0,
      items: items.length > 0
        ? items.map((d) => ({
            nombre: d.nombre_producto,
            talla: d.talla,
            cantidad: d.cantidad,
            precioUnitario: d.precio_unitario,
            descuento: d.descuento || 0,
            subtotal: d.subtotal,
          }))
        : [{
            nombre: 'Venta de Mostrador',
            talla: 'General',
            cantidad: 1,
            precioUnitario: v.total,
            subtotal: v.total,
          }],
    });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8 space-y-6">
      
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <ReceiptText className="w-6 h-6 text-blue-600" />
            <span>Consultar & Validar Ventas</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Historial detallado de transacciones, reimpresión de comprobantes y control de anulaciones.
          </p>
        </div>

        <button
          onClick={loadVentas}
          className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Actualizar Lista</span>
        </button>
      </div>

      {/* Tarjetas de Métricas del Período */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Total Facturado Válido
          </span>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {formatCurrency(totalFacturadoValido)}
          </div>
          <p className="text-[11px] text-emerald-600 font-semibold mt-0.5">
            {ventasCompletadas.length} ventas válidas
          </p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Efectivo Recaudado
          </span>
          <div className="text-2xl font-black text-emerald-700 mt-1">
            {formatCurrency(totalEfectivo)}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">Dinero en mostrador</p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Transferencias Digitales
          </span>
          <div className="text-2xl font-black text-blue-700 mt-1">
            {formatCurrency(totalTransferencia)}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">Nequi / Daviplata / Banco</p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
            Ventas Anuladas
          </span>
          <div className="text-2xl font-black text-rose-700 mt-1">
            {formatCurrency(totalDineroAnulado)}
          </div>
          <p className="text-[11px] text-rose-500 font-semibold mt-0.5">
            {ventasAnuladas.length} cancelaciones registradas
          </p>
        </div>

      </div>

      {/* Barra de Filtros Completa */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
        
        {/* Presets de Fecha */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: 'hoy', label: 'Hoy' },
            { id: 'ayer', label: 'Ayer' },
            { id: 'semana', label: 'Últimos 7 días' },
            { id: 'mes', label: 'Este Mes' },
            { id: 'todas', label: 'Histórico Total' },
            { id: 'personalizado', label: 'Rango de Fechas' },
          ].map((preset) => (
            <button
              key={preset.id}
              onClick={() => setPresetFecha(preset.id as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                presetFecha === preset.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Si seleccionó rango personalizado */}
        {presetFecha === 'personalizado' && (
          <div className="flex flex-col sm:flex-row gap-3 pt-2 border-t border-slate-100 items-center">
            <div className="w-full sm:w-1/2 flex items-center gap-2">
              <span className="text-xs font-bold text-slate-500 whitespace-nowrap">Desde:</span>
              <input
                type="date"
                value={fechaDesde}
                onChange={(e) => setFechaDesde(e.target.value)}
                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>
            <div className="w-full sm:w-1/2 flex items-center gap-2">
              <span className="text-xs font-bold text-slate-500 whitespace-nowrap">Hasta:</span>
              <input
                type="date"
                value={fechaHasta}
                onChange={(e) => setFechaHasta(e.target.value)}
                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>
          </div>
        )}

        {/* Filtros secundarios: Método de Pago, Estado y Buscador */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
          
          {/* Método de pago */}
          <select
            value={metodoPagoFiltro}
            onChange={(e) => setMetodoPagoFiltro(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
          >
            <option value="todos">Todos los Métodos de Pago</option>
            <option value="efectivo">Solo Efectivo</option>
            <option value="transferencia">Solo Transferencia (Nequi/Banco)</option>
            <option value="mixto">Mixto</option>
          </select>

          {/* Estado */}
          <select
            value={estadoFiltro}
            onChange={(e) => setEstadoFiltro(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
          >
            <option value="todas">Todos los Estados</option>
            <option value="completada">Solo Ventas Válidas</option>
            <option value="anulada">Solo Ventas Anuladas</option>
          </select>

          {/* Buscador */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar cliente, teléfono o prenda..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
            />
          </div>

        </div>

      </div>

      {/* Tabla de Ventas */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent mb-3" />
            <p className="text-sm font-medium">Cargando registro de ventas...</p>
          </div>
        ) : filteredVentas.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <ReceiptText className="w-12 h-12 mx-auto text-slate-300 mb-3" />
            <p className="font-bold text-base text-slate-700">No se encontraron ventas</p>
            <p className="text-xs text-slate-400 mt-1">Prueba cambiando el rango de fechas o los filtros de búsqueda.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Fecha y Hora</th>
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">Prendas Vendidas</th>
                  <th className="py-3 px-4">Método</th>
                  <th className="py-3 px-4">Total</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredVentas.map((v) => {
                  const esAnulada = v.estado === 'anulada';
                  const items = v.detalles || v.detalles_venta || [];
                  const totalPrendas = items.reduce((s, i) => s + i.cantidad, 0);

                  return (
                    <tr
                      key={v.id}
                      className={`hover:bg-slate-50 transition-colors ${
                        esAnulada ? 'bg-rose-50/40 text-slate-500 line-through' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                        <div>{formatDateTime(v.created_at)}</div>
                        {v.vendedor_nombre && (
                          <span className="text-[10px] font-semibold text-blue-600 block mt-0.5">
                            Vendedor: {v.vendedor_nombre}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">
                          {v.cliente_nombre || <span className="text-slate-400 italic">Consumidor Final</span>}
                        </div>
                        {v.cliente_telefono && (
                          <span className="text-[10px] text-slate-500">{v.cliente_telefono}</span>
                        )}
                        {/* Resumen rápido para móviles */}
                        {items.length > 0 && (
                          <div className="md:hidden mt-1 text-[11px] text-slate-600 bg-slate-100/80 p-1.5 rounded-lg">
                            <span className="font-bold text-blue-700">👗 {totalPrendas} prendas: </span>
                            <span>{items.map((i) => `${i.cantidad}x ${i.nombre_producto} (${i.talla})`).join(', ')}</span>
                          </div>
                        )}
                      </td>

                      {/* Columna de Prendas Vendidas en pantalla de escritorio */}
                      <td className="py-3 px-4">
                        {items.length === 0 ? (
                          <span className="text-slate-400 italic text-[11px]">Venta general</span>
                        ) : (
                          <div className="space-y-1 max-w-xs">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              {totalPrendas} {totalPrendas === 1 ? 'prenda' : 'prendas'}
                            </span>
                            <div className="space-y-0.5">
                              {items.slice(0, 3).map((d, i) => (
                                <div key={i} className="text-[11px] text-slate-700 flex items-center gap-1 truncate" title={`${d.cantidad}x ${d.nombre_producto} (Talla ${d.talla})${d.descuento ? ` [Desc: -$${d.descuento}]` : ''}`}>
                                  <span className="font-bold text-slate-900">{d.cantidad}x</span>
                                  <span className="truncate max-w-[180px]">{d.nombre_producto}</span>
                                  <span className="text-[10px] font-bold text-blue-700 bg-slate-100 px-1 py-0.2 rounded border border-slate-200 flex-shrink-0">
                                    {d.talla}
                                  </span>
                                  {d.descuento && d.descuento > 0 ? (
                                    <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 rounded flex-shrink-0">
                                      Desc
                                    </span>
                                  ) : null}
                                </div>
                              ))}
                              {items.length > 3 && (
                                <span className="text-[10px] font-medium text-slate-400">
                                  +{items.length - 3} prenda(s) más...
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 uppercase font-bold text-[11px] text-slate-600">
                        {v.metodo_pago}
                      </td>

                      <td className={`py-3 px-4 font-black text-sm ${
                        esAnulada ? 'text-slate-400' : 'text-slate-900'
                      }`}>
                        {formatCurrency(v.total)}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {esAnulada ? (
                          <span className="inline-flex items-center gap-1 bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full text-[10px] font-bold">
                            <Ban className="w-3 h-3" /> Anulada
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full text-[10px] font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Completada
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          
                          {/* Ver Detalle */}
                          <button
                            onClick={() => setSelectedVentaForDetail(v)}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Ver desglose completo de prendas"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {/* Reimprimir en DigitalPOS */}
                          <button
                            onClick={() => handlePrepararTicket(v)}
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                            title="Reimprimir en ticketera DigitalPOS"
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          {/* Anular Venta (solo si no está anulada ya) */}
                          {!esAnulada && (
                            <button
                              onClick={() => handleSolicitarAnulacion(v)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Anular venta y reponer stock al inventario"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          )}

                        </div>
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL: VER DETALLE COMPLETO DE LA VENTA */}
      {selectedVentaForDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-4">
            
            <div className="flex justify-between items-start border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                  Comprobante de Venta
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-0.5">
                  {formatDateTime(selectedVentaForDetail.created_at)}
                </h3>
              </div>
              <button
                onClick={() => setSelectedVentaForDetail(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Datos del Cliente */}
            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Cliente:</span>
                <span className="font-bold text-slate-800">
                  {selectedVentaForDetail.cliente_nombre || 'Consumidor Final'}
                </span>
              </div>
              {selectedVentaForDetail.cliente_telefono && (
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Teléfono / WhatsApp:</span>
                  <span className="font-bold text-slate-800">{selectedVentaForDetail.cliente_telefono}</span>
                </div>
              )}
              {selectedVentaForDetail.vendedor_nombre && (
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Vendedor:</span>
                  <span className="font-bold text-slate-800">{selectedVentaForDetail.vendedor_nombre}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Medio de Pago:</span>
                <span className="font-bold uppercase text-blue-700">{selectedVentaForDetail.metodo_pago}</span>
              </div>
              {selectedVentaForDetail.estado === 'anulada' && (
                <div className="pt-2 border-t border-rose-200 text-rose-700">
                  <span className="font-bold">Motivo de Anulación: </span>
                  <span>{selectedVentaForDetail.motivo_anulacion || 'No especificado'}</span>
                </div>
              )}
            </div>

            {/* Artículos Vendidos */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Prendas Vendidas
                </h4>
                {(() => {
                  const items = selectedVentaForDetail.detalles || selectedVentaForDetail.detalles_venta || [];
                  const totalPrendas = items.reduce((s, i) => s + i.cantidad, 0);
                  return totalPrendas > 0 ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-100 text-blue-800 rounded-full">
                      {totalPrendas} {totalPrendas === 1 ? 'prenda' : 'prendas'}
                    </span>
                  ) : null;
                })()}
              </div>

              {(() => {
                const items = selectedVentaForDetail.detalles || selectedVentaForDetail.detalles_venta || [];
                if (items.length === 0) {
                  return (
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-center">
                      <p className="text-xs text-slate-600 font-medium">
                        No hay prendas desglosadas para esta venta.
                      </p>
                      <p className="text-[10px] text-slate-400 mt-1">
                        Se registró como venta de mostrador por valor total de {formatCurrency(selectedVentaForDetail.total)}.
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden max-h-56 overflow-y-auto">
                    {items.map((d, i) => (
                      <div key={i} className="p-3 flex items-center justify-between text-xs bg-white hover:bg-slate-50 transition-colors">
                        <div className="space-y-0.5">
                          <p className="font-bold text-slate-900">{d.nombre_producto}</p>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <span className="font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded text-[10px] border border-blue-200">
                              Talla: {d.talla}
                            </span>
                            <span>
                              {d.cantidad} {d.cantidad === 1 ? 'unid.' : 'unids.'} × {formatCurrency(d.precio_unitario)}
                            </span>
                            {d.descuento && d.descuento > 0 ? (
                              <span className="font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded text-[10px]">
                                Desc: -{formatCurrency(d.descuento)} c/u
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="font-black text-slate-900 text-sm block">
                            {formatCurrency(d.subtotal)}
                          </span>
                          {d.descuento && d.descuento > 0 ? (
                            <span className="text-[10px] text-slate-400 line-through">
                              {formatCurrency(d.precio_unitario * d.cantidad)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            {/* Total */}
            <div className="pt-2 border-t border-slate-200 space-y-1">
              {(() => {
                const totalDescuentosModal = (selectedVentaForDetail.detalles || selectedVentaForDetail.detalles_venta || []).reduce(
                  (sum, d) => sum + (d.descuento || 0) * d.cantidad,
                  0
                );
                if (totalDescuentosModal > 0) {
                  return (
                    <>
                      <div className="flex justify-between text-xs text-slate-500">
                        <span>Subtotal sin descuento:</span>
                        <span>{formatCurrency(selectedVentaForDetail.total + totalDescuentosModal)}</span>
                      </div>
                      <div className="flex justify-between text-xs font-semibold text-emerald-600">
                        <span>Descuento total aplicado:</span>
                        <span>-{formatCurrency(totalDescuentosModal)}</span>
                      </div>
                    </>
                  );
                }
                return null;
              })()}
              <div className="flex justify-between items-baseline pt-1">
                <span className="text-xs font-bold text-slate-600 uppercase">Total Pagado:</span>
                <span className="text-2xl font-black text-slate-900">
                  {formatCurrency(selectedVentaForDetail.total)}
                </span>
              </div>
            </div>

            {/* Acciones */}
            <div className="flex gap-2 pt-2 flex-wrap">
              <button
                onClick={() => {
                  handlePrepararTicket(selectedVentaForDetail);
                  setSelectedVentaForDetail(null);
                }}
                className="flex-1 min-w-[130px] py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>Reimprimir Ticket</span>
              </button>

              {selectedVentaForDetail.cliente_telefono && (
                <a
                  href={`https://wa.me/57${selectedVentaForDetail.cliente_telefono.replace(/\D/g, '')}?text=${encodeURIComponent(
                    `¡Hola ${selectedVentaForDetail.cliente_nombre || ''}! Te enviamos el comprobante de tu compra en *${config?.nombre_negocio || 'Creaciones Pipe'}* por valor de ${formatCurrency(selectedVentaForDetail.total)}.\n` +
                    `Prendas:\n${(selectedVentaForDetail.detalles || selectedVentaForDetail.detalles_venta || []).map((d) => `• ${d.cantidad}x ${d.nombre_producto} (Talla ${d.talla}) - ${formatCurrency(d.subtotal)}${d.descuento && d.descuento > 0 ? ` (Desc: -${formatCurrency(d.descuento * d.cantidad)})` : ''}`).join('\n')}\n\n¡Gracias por tu compra!`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-500/20 flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>WhatsApp</span>
                </a>
              )}

              <button
                onClick={() => setSelectedVentaForDetail(null)}
                className="py-2.5 px-4 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-100"
              >
                Cerrar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* MODAL: CONFIRMAR ANULACIÓN Y DEVOLUCIÓN DE STOCK */}
      {ventaParaAnular && (isAdmin || !showAdminPinModal) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-4">
            
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 flex items-center justify-center">
                <Ban className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Anular Venta #{ventaParaAnular.id.slice(0, 8)}</h3>
                <p className="text-xs text-rose-600 font-semibold">Valor: {formatCurrency(ventaParaAnular.total)}</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed bg-rose-50/50 p-3 rounded-2xl border border-rose-100">
              ⚠️ <strong>Atención:</strong> Al confirmar la anulación, las prendas vendidas se sumarán automáticamente de vuelta al inventario físico en Supabase.
            </p>

            <form onSubmit={handleConfirmarAnulacion} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Motivo de la Anulación / Devolución:
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Cambio de talla, cliente desistió, error de digitación..."
                  value={motivoAnulacion}
                  onChange={(e) => setMotivoAnulacion(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-rose-500"
                  autoFocus
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setVentaParaAnular(null);
                    setMotivoAnulacion('');
                  }}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={anulando}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md shadow-rose-500/20 disabled:opacity-50"
                >
                  {anulando ? 'Anulando...' : 'Confirmar Anulación'}
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

      {/* MODAL PIN DE ADMINISTRADOR PARA AUTORIZAR ANULACIÓN */}
      <PinLoginModal
        isOpen={showAdminPinModal}
        onClose={() => {
          setShowAdminPinModal(false);
          setVentaParaAnular(null);
          setAuthorizedAdminName(null);
        }}
        requiredRole="admin"
        title="Autorización Exprés de Administrador"
        description="Solicita al Administrador su PIN de 4 dígitos para autorizar la anulación sin cerrar tu sesión"
        onSuccess={(authorizedUser) => {
          setAuthorizedAdminName(authorizedUser?.nombre || 'Administrador');
          setShowAdminPinModal(false);
          // Ya fue autorizado, el modal de anulación queda visible para ingresar el motivo
        }}
      />

      {/* MODAL REIMPRESIÓN DIGITALPOS & WHATSAPP */}
      {ticketParaImprimir && (
        <TicketImpresion
          data={ticketParaImprimir}
          config={config}
          onClose={() => setTicketParaImprimir(null)}
        />
      )}

    </div>
  );
};
