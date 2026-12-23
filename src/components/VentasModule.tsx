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
  RotateCcw,
  RefreshCw,
  AlertTriangle,
  Download
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Venta, DetalleVenta, ConfiguracionNegocio, SesionCaja, AjusteVenta } from '@/lib/types';
import { formatCurrency, formatDateTime, formatNumeroVenta, getDesglosePagoVenta } from '@/lib/formatters';
import { registrarMovimientoInventario } from '@/lib/kardex';
import { exportToCsv } from '@/lib/exportCsv';
import { useAuth } from '@/lib/authContext';
import { TicketImpresion, TicketData } from './TicketImpresion';
import { PinLoginModal } from './PinLoginModal';
import { CambioDevolucionModal } from './CambioDevolucionModal';

interface VentasModuleProps {
  sesionActiva?: SesionCaja | null;
  config: ConfiguracionNegocio | null;
  onRefreshData?: () => void;
}

export const VentasModule: React.FC<VentasModuleProps> = ({ sesionActiva = null, config, onRefreshData }) => {
  const { isAdmin, currentUser, usuarios } = useAuth();

  const [ventas, setVentas] = useState<Venta[]>([]);
  const [loading, setLoading] = useState(true);

  // Filtros
  const [presetFecha, setPresetFecha] = useState<'hoy' | 'ayer' | 'semana' | 'mes' | 'todas' | 'personalizado'>('hoy');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [metodoPagoFiltro, setMetodoPagoFiltro] = useState<string>('todos');
  const [estadoFiltro, setEstadoFiltro] = useState<string>('todas');
  const [vendedorFiltro, setVendedorFiltro] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState('');

  // Modales
  const [selectedVentaForDetail, setSelectedVentaForDetail] = useState<Venta | null>(null);
  const [ventaParaAjuste, setVentaParaAjuste] = useState<Venta | null>(null);
  const [ticketParaImprimir, setTicketParaImprimir] = useState<TicketData | null>(null);

  // Anulación de venta
  const [ventaParaAnular, setVentaParaAnular] = useState<Venta | null>(null);
  const [turnoOriginalCerrado, setTurnoOriginalCerrado] = useState<boolean>(false);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [condicionAnulacion, setCondicionAnulacion] = useState<'buen_estado' | 'arreglo' | 'perdida_total'>('buen_estado');
  const [showAdminPinModal, setShowAdminPinModal] = useState(false);
  const [authorizedAdminName, setAuthorizedAdminName] = useState<string | null>(null);
  const [anulando, setAnulando] = useState(false);

  const getDateRangeIso = () => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (presetFecha === 'hoy') {
      return { from: startOfToday.toISOString(), to: endOfToday.toISOString() };
    }
    if (presetFecha === 'ayer') {
      const s = new Date(startOfToday);
      s.setDate(s.getDate() - 1);
      const e = new Date(endOfToday);
      e.setDate(e.getDate() - 1);
      return { from: s.toISOString(), to: e.toISOString() };
    }
    if (presetFecha === 'semana') {
      const s = new Date(startOfToday);
      s.setDate(s.getDate() - 7);
      return { from: s.toISOString(), to: null };
    }
    if (presetFecha === 'mes') {
      const s = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: s.toISOString(), to: null };
    }
    if (presetFecha === 'personalizado') {
      return {
        from: fechaDesde ? new Date(fechaDesde + 'T00:00:00').toISOString() : null,
        to: fechaHasta ? new Date(fechaHasta + 'T23:59:59').toISOString() : null,
      };
    }
    return { from: null, to: null };
  };

  useEffect(() => {
    loadVentas();
  }, [presetFecha, fechaDesde, fechaHasta]);

  const loadVentas = async () => {
    setLoading(true);
    try {
      const { from, to } = getDateRangeIso();

      const buildQuery = (withAjustes: boolean) => {
        let q = supabase
          .from('ventas')
          .select(
            withAjustes
              ? `*, detalles_venta (*), ajustes_venta (*)`
              : `*, detalles_venta (*)`
          )
          .order('created_at', { ascending: false });
        if (from) q = q.gte('created_at', from);
        if (to) q = q.lte('created_at', to);
        if (presetFecha === 'todas') q = q.limit(300);
        return q;
      };

      let { data, error } = await buildQuery(true);
      if (error) {
        // Fallback si aún no existe la tabla ajustes_venta en Supabase
        const retry = await buildQuery(false);
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      if (data) {
        const normalized: Venta[] = (data as any[]).map((v) => {
          const items: DetalleVenta[] = v.detalles_venta || v.detalles || [];
          const ajustes: AjusteVenta[] = (v.ajustes_venta || []).sort(
            (a: AjusteVenta, b: AjusteVenta) =>
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
          return {
            ...v,
            detalles: items,
            detalles_venta: items,
            ajustes_venta: ajustes,
          };
        });
        setVentas(normalized);
        setSelectedVentaForDetail((prev) =>
          prev ? normalized.find((n) => n.id === prev.id) || prev : null
        );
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

  // Helper para calcular ingreso neto por venta considerando desglose mixto y ajustes_venta
  const getNetoVenta = (v: Venta) => {
    if (v.estado === 'anulada') {
      return { efectivo: 0, transferencia: 0, total: 0 };
    }
    const base = getDesglosePagoVenta(v);
    const ajustes = v.ajustes_venta || [];
    const deltaEfectivo = ajustes
      .filter((a) => a.metodo_pago === 'efectivo')
      .reduce((acc, a) => acc + (Number(a.diferencia_monto) || 0), 0);
    const deltaTransf = ajustes
      .filter((a) => a.metodo_pago === 'transferencia')
      .reduce((acc, a) => acc + (Number(a.diferencia_monto) || 0), 0);
    const efectivo = base.efectivo + deltaEfectivo;
    const transferencia = base.transferencia + deltaTransf;
    return {
      efectivo,
      transferencia,
      total: efectivo + transferencia,
    };
  };

  // Listado filtrado
  const filteredVentas = ventas.filter((v) => {
    const matchesFecha = matchesDatePreset(v.created_at);
    const matchesMetodo = metodoPagoFiltro === 'todos' || v.metodo_pago === metodoPagoFiltro;

    // Estado
    const vEstado = v.estado || 'completada';
    const matchesEstado =
      estadoFiltro === 'todas' ||
      (estadoFiltro === 'validas'
        ? vEstado !== 'anulada'
        : vEstado === estadoFiltro);

    // Vendedor
    const matchesVendedor =
      vendedorFiltro === 'todos' ||
      v.vendedor_id === vendedorFiltro ||
      v.vendedor_nombre === vendedorFiltro;

    // Búsqueda libre (incluye número consecutivo #0001)
    const query = searchQuery.trim().toLowerCase();
    const numFormateado = formatNumeroVenta(v.numero_venta, v.id).toLowerCase();
    const numPlano = v.numero_venta ? String(v.numero_venta) : '';
    const items = v.detalles || v.detalles_venta || [];
    const matchesSearch =
      !query ||
      numFormateado.includes(query) ||
      numPlano === query.replace(/^#/, '') ||
      (v.cliente_nombre && v.cliente_nombre.toLowerCase().includes(query)) ||
      (v.cliente_telefono && v.cliente_telefono.includes(query)) ||
      (v.vendedor_nombre && v.vendedor_nombre.toLowerCase().includes(query)) ||
      items.some(
        (d) =>
          d.nombre_producto.toLowerCase().includes(query) ||
          d.talla.toLowerCase().includes(query)
      ) ||
      v.id.toLowerCase().includes(query);

    return matchesFecha && matchesMetodo && matchesEstado && matchesVendedor && matchesSearch;
  });

  // Métricas del período filtrado
  const ventasValidas = filteredVentas.filter((v) => v.estado !== 'anulada');
  const ventasAnuladas = filteredVentas.filter((v) => v.estado === 'anulada');

  const resumenNeto = ventasValidas.reduce(
    (acc, v) => {
      const n = getNetoVenta(v);
      return {
        total: acc.total + n.total,
        efectivo: acc.efectivo + n.efectivo,
        transferencia: acc.transferencia + n.transferencia,
      };
    },
    { total: 0, efectivo: 0, transferencia: 0 }
  );

  const totalFacturadoValido = resumenNeto.total;
  const totalEfectivo = resumenNeto.efectivo;
  const totalTransferencia = resumenNeto.transferencia;
  const totalDineroAnulado = ventasAnuladas.reduce((acc, v) => acc + v.total, 0);

  // Iniciar flujo de anulación
  const handleSolicitarAnulacion = async (venta: Venta) => {
    if ((venta.ajustes_venta?.length || 0) > 0) {
      alert(
        'Esta venta ya tiene cambios o devoluciones parciales registradas. Usa el botón "Cambio / Devolución" para continuar ajustándola.'
      );
      return;
    }

    // Verificar si el turno original de esta venta está cerrado o todavía abierto
    let estaCerrado = false;
    if (!venta.sesion_caja_id) {
      estaCerrado = true;
    } else if (venta.sesion_caja_id !== sesionActiva?.id) {
      const { data: sesRow } = await supabase
        .from('sesiones_caja')
        .select('estado')
        .eq('id', venta.sesion_caja_id)
        .maybeSingle();
      estaCerrado = !sesRow || sesRow.estado !== 'abierta';
    }

    setTurnoOriginalCerrado(estaCerrado);
    setVentaParaAnular(venta);
    setMotivoAnulacion('');
    setCondicionAnulacion('buen_estado');
    setAuthorizedAdminName(null);
    if (!isAdmin) {
      setShowAdminPinModal(true);
    }
  };

  // Confirmar y procesar anulación con devolución trazable de stock y validación de caja
  const handleConfirmarAnulacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ventaParaAnular) return;
    if (!motivoAnulacion.trim()) {
      alert('Por favor ingresa un motivo para la anulación.');
      return;
    }

    const efectivoVenta = getDesglosePagoVenta(ventaParaAnular).efectivo;
    // Revalidar estado real del turno original en BD para evitar doble descuento si el turno del vendedor sigue abierto
    let esTurnoCerrado = !ventaParaAnular.sesion_caja_id;
    if (ventaParaAnular.sesion_caja_id) {
      const { data: sesRow } = await supabase
        .from('sesiones_caja')
        .select('estado')
        .eq('id', ventaParaAnular.sesion_caja_id)
        .maybeSingle();
      esTurnoCerrado = !sesRow || sesRow.estado !== 'abierta';
    }

    if (efectivoVenta > 0 && esTurnoCerrado && !sesionActiva) {
      alert(
        `Esta venta tuvo ${formatCurrency(efectivoVenta)} en efectivo en un turno ya cerrado. Abre tu caja hoy antes de anularla para registrar la salida del dinero.`
      );
      return;
    }

    setAnulando(true);
    const numFmt = formatNumeroVenta(ventaParaAnular.numero_venta, ventaParaAnular.id);
    const adminActor = authorizedAdminName || currentUser?.nombre || 'Administrador';

    try {
      // 1. Marcar venta como anulada condicionalmente en Supabase (evita doble anulación)
      const { data: anuladaRow, error: ventaError } = await supabase
        .from('ventas')
        .update({
          estado: 'anulada',
          motivo_anulacion: motivoAnulacion.trim(),
          anulada_at: new Date().toISOString(),
          anulada_por: adminActor,
        })
        .eq('id', ventaParaAnular.id)
        .neq('estado', 'anulada')
        .select()
        .single();

      if (ventaError || !anuladaRow) {
        alert('No se pudo anular: es posible que esta venta ya haya sido anulada desde otro dispositivo.');
        loadVentas();
        setVentaParaAnular(null);
        return;
      }

      // 2. Devolver stock (o enviar a revisión/merma) y registrar en Kardex
      if (ventaParaAnular.detalles && ventaParaAnular.detalles.length > 0) {
        for (const item of ventaParaAnular.detalles) {
          if (item.variante_id) {
            const { data: varianteData } = await supabase
              .from('variantes')
              .select('stock, producto_id, costo_unitario')
              .eq('id', item.variante_id)
              .single();

            if (varianteData) {
              if (condicionAnulacion === 'buen_estado') {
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
                  motivo: `Anulación venta ${numFmt}: ${motivoAnulacion.trim()}`,
                  usuarioId: currentUser?.id,
                  usuarioNombre: adminActor,
                });
              } else {
                const estadoRev =
                  condicionAnulacion === 'arreglo' ? 'pendiente_arreglo' : 'perdida_total';

                await supabase.from('prendas_revision').insert({
                  venta_id: ventaParaAnular.id,
                  numero_venta: ventaParaAnular.numero_venta || null,
                  variante_id: item.variante_id,
                  producto_id: varianteData.producto_id,
                  producto_nombre: item.nombre_producto,
                  talla: item.talla,
                  cantidad: item.cantidad,
                  costo_unitario: Number(varianteData.costo_unitario) || 0,
                  estado: estadoRev,
                  motivo: `Anulación ${numFmt}: ${motivoAnulacion.trim()}`,
                  registrado_por: adminActor,
                  resuelto_por: condicionAnulacion === 'perdida_total' ? adminActor : null,
                  resuelto_at:
                    condicionAnulacion === 'perdida_total' ? new Date().toISOString() : null,
                });

                await registrarMovimientoInventario({
                  varianteId: item.variante_id,
                  productoId: varianteData.producto_id,
                  productoNombre: item.nombre_producto,
                  talla: item.talla,
                  tipo:
                    condicionAnulacion === 'arreglo'
                      ? 'devolucion_arreglo'
                      : 'devolucion_merma',
                  cantidad: 0,
                  stockAnterior: varianteData.stock,
                  stockNuevo: varianteData.stock,
                  motivo: `Anulación ${numFmt} (${condicionAnulacion === 'arreglo' ? 'Para arreglo' : 'Pérdida total'}): ${motivoAnulacion.trim()}`,
                  usuarioId: currentUser?.id,
                  usuarioNombre: adminActor,
                });
              }
            }
          }
        }
      }

      // 3. Si tuvo efectivo y pertenecía a un turno YA CERRADO, registrar egreso en el turno abierto hoy
      // (Si el turno original sigue abierto, al marcar la venta como 'anulada' ya se descuenta automáticamente de ese turno)
      if (efectivoVenta > 0 && esTurnoCerrado && sesionActiva) {
        await supabase.from('movimientos_caja').insert({
          sesion_id: sesionActiva.id,
          tipo: 'egreso',
          concepto: `Anulación venta ${numFmt} (turno cerrado): ${motivoAnulacion.trim()}`,
          monto: efectivoVenta,
        });
      }

      setVentaParaAnular(null);
      setMotivoAnulacion('');
      loadVentas();
      if (onRefreshData) onRefreshData();
      alert(
        condicionAnulacion === 'buen_estado'
          ? 'Venta anulada con éxito. Las prendas regresaron al inventario.'
          : condicionAnulacion === 'arreglo'
            ? 'Venta anulada. Las prendas pasaron a "En Arreglo / Revisión".'
            : 'Venta anulada y prendas registradas como pérdida total.'
      );
    } catch (err: any) {
      alert('Error al anular la venta: ' + err.message);
    } finally {
      setAnulando(false);
    }
  };

  // Preparar ticket para imprimir
  const handlePrepararTicket = (v: Venta) => {
    const items = v.detalles || v.detalles_venta || [];
    const desglose = getDesglosePagoVenta(v);
    const notasAjuste = (v.ajustes_venta || []).map(
      (a) =>
        `${a.tipo === 'cambio' ? 'Cambio' : 'Devolución'} (${formatCurrency(Math.abs(a.diferencia_monto))}): ${a.motivo}`
    );

    setTicketParaImprimir({
      tipo: 'venta',
      ventaId: v.id,
      numeroVenta: v.numero_venta,
      fecha: v.created_at,
      clienteNombre: v.cliente_nombre || undefined,
      clienteTelefono: v.cliente_telefono || undefined,
      vendedorNombre: v.vendedor_nombre || undefined,
      metodoPago: v.metodo_pago,
      total: v.total,
      montoRecibido: v.monto_recibido || v.total,
      montoEfectivo: v.monto_efectivo ?? desglose.efectivo,
      montoTransferencia: v.monto_transferencia ?? desglose.transferencia,
      cambio: v.cambio || 0,
      notasAjuste: notasAjuste.length > 0 ? notasAjuste.join(' | ') : undefined,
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

        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          {isAdmin && (
          <button
            type="button"
            onClick={() =>
              isAdmin &&
              exportToCsv(
                `ventas_${new Date().toISOString().slice(0, 10)}`,
                [
                  'Numero',
                  'Fecha',
                  'Cliente',
                  'Telefono',
                  'Vendedor',
                  'Metodo',
                  'Efectivo Neto',
                  'Transferencia Neta',
                  'Total Original',
                  'Neto Actual',
                  'Estado',
                ],
                filteredVentas.map((v) => {
                  const n = getNetoVenta(v);
                  return [
                    formatNumeroVenta(v.numero_venta, v.id),
                    formatDateTime(v.created_at),
                    v.cliente_nombre || 'Consumidor Final',
                    v.cliente_telefono || '',
                    v.vendedor_nombre || '',
                    v.metodo_pago,
                    n.efectivo,
                    n.transferencia,
                    v.total,
                    v.estado === 'anulada' ? 0 : n.total,
                    v.estado || 'completada',
                  ];
                })
              )
            }
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold transition-all"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar Excel (CSV)</span>
          </button>
          )}

          <button
            onClick={loadVentas}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Actualizar Lista</span>
          </button>
        </div>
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
            {ventasValidas.length} ventas válidas (neto tras cambios)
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

        {/* Filtros secundarios: Método de Pago, Estado, Vendedor y Buscador */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          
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
            <option value="validas">Todas las Válidas (sin anuladas)</option>
            <option value="completada">Completadas sin ajustes</option>
            <option value="con_cambio">Con Cambio de Prenda</option>
            <option value="devolucion_parcial">Devolución Parcial</option>
            <option value="devolucion_total">Devolución Total</option>
            <option value="anulada">Solo Ventas Anuladas</option>
          </select>

          {/* Vendedor */}
          <select
            value={vendedorFiltro}
            onChange={(e) => setVendedorFiltro(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
          >
            <option value="todos">Todos los Vendedores</option>
            {usuarios
              .filter((u) => u.activo)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  Vendedor: {u.nombre}
                </option>
              ))}
          </select>

          {/* Buscador */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar # venta (#0001), cliente, teléfono o prenda..."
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
                  const neto = getNetoVenta(v);
                  const numVentaFmt = formatNumeroVenta(v.numero_venta, v.id);
                  const tieneAjustes = (v.ajustes_venta?.length || 0) > 0;

                  return (
                    <tr
                      key={v.id}
                      className={`hover:bg-slate-50 transition-colors ${
                        esAnulada ? 'bg-rose-50/40 text-slate-500 line-through' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                        <span className="inline-block text-[11px] font-black text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-lg mb-0.5">
                          {numVentaFmt}
                        </span>
                        <div>{formatDateTime(v.created_at)}</div>
                        {v.vendedor_nombre && (
                          <span className="text-[10px] font-semibold text-slate-500 block mt-0.5">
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
                        <div>{v.metodo_pago}</div>
                        {v.metodo_pago === 'mixto' && (
                          <span className="text-[10px] font-normal text-slate-400 normal-case block">
                            Ef: {formatCurrency(getDesglosePagoVenta(v).efectivo)} · Tr: {formatCurrency(getDesglosePagoVenta(v).transferencia)}
                          </span>
                        )}
                      </td>

                      <td className={`py-3 px-4 font-black text-sm ${
                        esAnulada ? 'text-slate-400' : 'text-slate-900'
                      }`}>
                        <div>{formatCurrency(esAnulada ? v.total : neto.total)}</div>
                        {!esAnulada && tieneAjustes && neto.total !== v.total && (
                          <span className="text-[10px] font-semibold text-slate-400 block">
                            Orig: {formatCurrency(v.total)}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {esAnulada ? (
                          <span className="inline-flex items-center gap-1 bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full text-[10px] font-bold">
                            <Ban className="w-3 h-3" /> Anulada
                          </span>
                        ) : v.estado === 'con_cambio' ? (
                          <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full text-[10px] font-bold">
                            <RefreshCw className="w-3 h-3" /> Con Cambio
                          </span>
                        ) : v.estado === 'devolucion_parcial' ? (
                          <span className="inline-flex items-center gap-1 bg-orange-100 text-orange-800 px-2 py-0.5 rounded-full text-[10px] font-bold">
                            <RotateCcw className="w-3 h-3" /> Dev. Parcial
                          </span>
                        ) : v.estado === 'devolucion_total' ? (
                          <span className="inline-flex items-center gap-1 bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full text-[10px] font-bold">
                            <RotateCcw className="w-3 h-3" /> Dev. Total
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
                            title="Ver desglose completo de prendas e historial"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {/* Cambio o Devolución */}
                          {!esAnulada && v.estado !== 'devolucion_total' && (
                            <button
                              onClick={() => setVentaParaAjuste(v)}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                              title="Registrar cambio de prenda/talla o devolución de dinero"
                            >
                              <RefreshCw className="w-4 h-4" />
                            </button>
                          )}

                          {/* Reimprimir en DigitalPOS */}
                          <button
                            onClick={() => handlePrepararTicket(v)}
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                            title="Reimprimir en ticketera DigitalPOS"
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          {/* Anular Venta (solo si no está anulada ni tiene cambios previos) */}
                          {!esAnulada && !tieneAjustes && (
                            <button
                              onClick={() => handleSolicitarAnulacion(v)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Anular venta completa y devolver stock"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 border border-slate-200 space-y-4 my-auto max-h-[90vh] overflow-y-auto">
            
            <div className="flex justify-between items-start border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-blue-600">
                  Comprobante de Venta {formatNumeroVenta(selectedVentaForDetail.numero_venta, selectedVentaForDetail.id)}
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

            {/* Aviso interno informativo de garantía / plazo (nunca aparece en facturas/WhatsApp) */}
            {(() => {
              const dias = Math.max(
                0,
                Math.floor((Date.now() - new Date(selectedVentaForDetail.created_at).getTime()) / (1000 * 60 * 60 * 24))
              );
              return dias > 30 ? (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-[11px] text-amber-800 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Aviso interno: han pasado {dias} días (plazo referencial de 30 días vencido; requiere excepción Admin).</span>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                  Plazo referencial interno de garantía/cambios: 30 días ({dias} día{dias === 1 ? '' : 's'} transcurrido{dias === 1 ? '' : 's'}).
                </div>
              );
            })()}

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
              {selectedVentaForDetail.descuento_autorizado_por && (
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Descuento autorizado por:</span>
                  <span className="font-bold text-emerald-700">{selectedVentaForDetail.descuento_autorizado_por}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Medio de Pago:</span>
                <span className="font-bold uppercase text-blue-700">{selectedVentaForDetail.metodo_pago}</span>
              </div>
              {selectedVentaForDetail.metodo_pago === 'mixto' && (
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>Desglose Mixto:</span>
                  <span className="font-semibold">
                    Efectivo {formatCurrency(getDesglosePagoVenta(selectedVentaForDetail).efectivo)} · Transf. {formatCurrency(getDesglosePagoVenta(selectedVentaForDetail).transferencia)}
                  </span>
                </div>
              )}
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
                <span className="text-xs font-bold text-slate-600 uppercase">Total Original Pagado:</span>
                <span className="text-xl font-black text-slate-900">
                  {formatCurrency(selectedVentaForDetail.total)}
                </span>
              </div>
              {(selectedVentaForDetail.ajustes_venta?.length || 0) > 0 && selectedVentaForDetail.estado !== 'anulada' && (
                <div className="flex justify-between items-baseline text-blue-700">
                  <span className="text-xs font-bold uppercase">Neto Actual (con ajustes):</span>
                  <span className="text-2xl font-black">
                    {formatCurrency(getNetoVenta(selectedVentaForDetail).total)}
                  </span>
                </div>
              )}
            </div>

            {/* Historial de Cambios y Devoluciones Trazables */}
            {(selectedVentaForDetail.ajustes_venta?.length || 0) > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <h4 className="text-xs font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Historial de Cambios y Devoluciones</span>
                </h4>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {selectedVentaForDetail.ajustes_venta!.map((aj) => (
                    <div key={aj.id} className="p-3 bg-amber-50/70 border border-amber-200 rounded-2xl text-[11px] space-y-1">
                      <div className="flex justify-between items-center font-bold text-amber-900">
                        <span className="uppercase">
                          {aj.tipo === 'cambio' ? 'Cambio de prenda' : aj.tipo === 'devolucion_parcial' ? 'Devolución parcial' : 'Devolución total'}
                        </span>
                        <span className="text-[10px] font-medium text-slate-500">
                          {formatDateTime(aj.created_at)}
                        </span>
                      </div>
                      {aj.items_devueltos?.length > 0 && (
                        <div className="text-slate-700">
                          <strong>Devuelve:</strong>{' '}
                          {aj.items_devueltos
                            .map(
                              (i) =>
                                `${i.cantidad}x ${i.nombre_producto} (T.${i.talla}${
                                  i.condicion === 'arreglo'
                                    ? ', A arreglo'
                                    : i.condicion === 'perdida_total'
                                      ? ', Pérdida total'
                                      : ''
                                })`
                            )
                            .join(', ')}
                        </div>
                      )}
                      {aj.items_entregados?.length > 0 && (
                        <div className="text-emerald-800">
                          <strong>Lleva:</strong>{' '}
                          {aj.items_entregados.map((i) => `${i.cantidad}x ${i.nombre_producto} (T.${i.talla})`).join(', ')}
                        </div>
                      )}
                      <div className="flex flex-wrap justify-between gap-2 pt-1 text-[10px] text-slate-600 border-t border-amber-200/70">
                        <span>
                          Diferencia:{' '}
                          <strong className={aj.diferencia_monto > 0 ? 'text-emerald-700' : aj.diferencia_monto < 0 ? 'text-rose-700' : ''}>
                            {aj.diferencia_monto === 0
                              ? '$0 (mano a mano)'
                              : `${aj.diferencia_monto > 0 ? '+' : '-'}${formatCurrency(Math.abs(aj.diferencia_monto))} (${aj.metodo_pago})`}
                          </strong>
                        </span>
                        <span>Autorizó: <strong>{aj.autorizado_por || 'Admin'}</strong></span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="text-slate-600 italic">Motivo: {aj.motivo}</div>
                        <button
                          type="button"
                          onClick={() => {
                            setTicketParaImprimir({
                              tipo: 'ajuste_venta',
                              ventaId: selectedVentaForDetail.id,
                              numeroVenta: selectedVentaForDetail.numero_venta,
                              fecha: aj.created_at,
                              clienteNombre: selectedVentaForDetail.cliente_nombre || undefined,
                              clienteTelefono: selectedVentaForDetail.cliente_telefono || undefined,
                              ajusteTipo: aj.tipo,
                              ajusteDevueltos: (aj.items_devueltos || []).map(
                                (i) => `${i.cantidad}x ${i.nombre_producto} (T.${i.talla})`
                              ),
                              ajusteEntregados: (aj.items_entregados || []).map(
                                (i) => `${i.cantidad}x ${i.nombre_producto} (T.${i.talla})`
                              ),
                              ajusteDiferencia: aj.diferencia_monto,
                              ajusteMetodo: aj.metodo_pago,
                              ajusteMotivo: aj.motivo,
                              ajusteAutorizadoPor: aj.autorizado_por || undefined,
                            });
                            setSelectedVentaForDetail(null);
                          }}
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 text-[10px] font-bold"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Comprobante</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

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

              {selectedVentaForDetail.estado !== 'anulada' && selectedVentaForDetail.estado !== 'devolucion_total' && (
                <button
                  onClick={() => {
                    const target = selectedVentaForDetail;
                    setSelectedVentaForDetail(null);
                    setVentaParaAjuste(target);
                  }}
                  className="py-2.5 px-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold shadow-md shadow-amber-500/20 flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Cambio / Devolución</span>
                </button>
              )}

              {selectedVentaForDetail.cliente_telefono && (
                <a
                  href={`https://wa.me/57${selectedVentaForDetail.cliente_telefono.replace(/\D/g, '')}?text=${encodeURIComponent(
                    `¡Hola ${selectedVentaForDetail.cliente_nombre || ''}! Te enviamos el comprobante de tu compra ${formatNumeroVenta(selectedVentaForDetail.numero_venta, selectedVentaForDetail.id)} en *${config?.nombre_negocio || 'Creaciones Pipe'}* por valor de ${formatCurrency(selectedVentaForDetail.total)}.\n` +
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
                <h3 className="text-base font-bold text-slate-900">
                  Anular Venta {formatNumeroVenta(ventaParaAnular.numero_venta, ventaParaAnular.id)}
                </h3>
                <p className="text-xs text-rose-600 font-semibold">Valor: {formatCurrency(ventaParaAnular.total)}</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed bg-rose-50/50 p-3 rounded-2xl border border-rose-100">
              ⚠️ <strong>Atención:</strong> Indica el estado en que regresan las prendas y el motivo de la anulación.
            </p>

            {getDesglosePagoVenta(ventaParaAnular).efectivo > 0 && turnoOriginalCerrado && (
                <div className={`p-3 rounded-2xl border text-xs ${
                  sesionActiva
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-rose-50 border-rose-200 text-rose-800 font-bold'
                }`}>
                  {sesionActiva
                    ? `Esta venta en efectivo pertenece a un turno cerrado: al anularla se registrará un egreso de ${formatCurrency(getDesglosePagoVenta(ventaParaAnular).efectivo)} en tu caja actual.`
                    : `Bloqueado: esta venta tuvo ${formatCurrency(getDesglosePagoVenta(ventaParaAnular).efectivo)} en efectivo de un turno cerrado. Abre un turno en Caja antes de anularla.`}
                </div>
              )}

            <form onSubmit={handleConfirmarAnulacion} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Condición de las prendas devueltas:
                </label>
                <select
                  value={condicionAnulacion}
                  onChange={(e) => setCondicionAnulacion(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                >
                  <option value="buen_estado">Buen estado (Reingresa inmediato a stock)</option>
                  <option value="arreglo">Requiere arreglo (Pasa a Revisión / Arreglo)</option>
                  <option value="perdida_total">Pérdida total (No reingresa a stock)</option>
                </select>
              </div>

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

      {/* MODAL: CAMBIO O DEVOLUCIÓN PARCIAL/TOTAL */}
      {ventaParaAjuste && (
        <CambioDevolucionModal
          venta={ventaParaAjuste}
          sesionActiva={sesionActiva}
          onClose={() => setVentaParaAjuste(null)}
          onSuccess={(_nota, ticketAjuste) => {
            setVentaParaAjuste(null);
            loadVentas();
            if (onRefreshData) onRefreshData();
            if (ticketAjuste) {
              setTicketParaImprimir(ticketAjuste);
            }
          }}
        />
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
