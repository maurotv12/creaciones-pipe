'use client';

import React, { useState, useEffect } from 'react';
import {
  DollarSign,
  ArrowUpRight,
  ArrowDownLeft,
  Lock,
  Unlock,
  AlertCircle,
  CheckCircle2,
  Calendar,
  Clock,
  Printer,
  History,
  FileText,
  Users,
  Download
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SesionCaja, MovimientoCaja, Venta, Abono, ConfiguracionNegocio, AjusteVenta, CategoriaEgresoCaja } from '@/lib/types';
import { formatCurrency, formatDateTime, getDesglosePagoVenta } from '@/lib/formatters';
import { exportToCsv } from '@/lib/exportCsv';
import { useAuth } from '@/lib/authContext';
import { TicketImpresion, TicketData } from './TicketImpresion';

interface CajaModuleProps {
  sesionActiva: SesionCaja | null;
  cajasAbiertas?: SesionCaja[];
  config: ConfiguracionNegocio | null;
  onRefreshSesion: () => void;
}

const CATEGORIA_EGRESO_CONFIG: Record<
  Exclude<CategoriaEgresoCaja, 'devolucion'>,
  { label: string; shortLabel: string; badge: string; badgeClass: string; prefixFallback: string }
> = {
  gasto_operativo: {
    label: 'Gasto operativo (aseo, almuerzo, papelería, flete)',
    shortLabel: 'Operativo',
    badge: 'Impacta P&G',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    prefixFallback: '',
  },
  compra_insumos: {
    label: 'Compra de insumos/telas/hilos (ya va en Ficha/Inv.)',
    shortLabel: 'Insumos',
    badge: 'No duplica en P&G',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    prefixFallback: '[Insumos] ',
  },
  pago_gasto_fijo: {
    label: 'Pago de gasto fijo (arriendo, luz, agua, mant.)',
    shortLabel: 'Gasto Fijo',
    badge: 'No duplica en P&G',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    prefixFallback: '[Gasto Fijo] ',
  },
  retiro_socio: {
    label: 'Retiro personal / traslado a banco',
    shortLabel: 'Retiro',
    badge: 'No es gasto',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    prefixFallback: '[Retiro] ',
  },
};

function resolveCategoriaEgresoBadge(mov: MovimientoCaja) {
  if (mov.tipo !== 'egreso') return null;
  if (mov.categoria_egreso && mov.categoria_egreso !== 'devolucion') {
    return CATEGORIA_EGRESO_CONFIG[mov.categoria_egreso];
  }
  const c = (mov.concepto || '').trim().toLowerCase();
  if (c.startsWith('[insumos]')) return CATEGORIA_EGRESO_CONFIG.compra_insumos;
  if (c.startsWith('[gasto fijo]')) return CATEGORIA_EGRESO_CONFIG.pago_gasto_fijo;
  if (c.startsWith('[retiro]')) return CATEGORIA_EGRESO_CONFIG.retiro_socio;
  if (c.startsWith('devolución') || c.startsWith('devolucion') || c.startsWith('anulación') || c.startsWith('anulacion')) {
    return {
      shortLabel: 'Devolución',
      badge: 'Ajuste venta',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return null;
}

export const CajaModule: React.FC<CajaModuleProps> = ({
  sesionActiva,
  cajasAbiertas = [],
  config,
  onRefreshSesion,
}) => {
  const { currentUser, isAdmin } = useAuth();
  // Datos del turno activo
  const [ventasSesion, setVentasSesion] = useState<Venta[]>([]);
  const [abonosSesion, setAbonosSesion] = useState<Abono[]>([]);
  const [movimientosSesion, setMovimientosSesion] = useState<MovimientoCaja[]>([]);
  const [ajustesSesion, setAjustesSesion] = useState<AjusteVenta[]>([]);
  const [loading, setLoading] = useState(false);

  // Modales
  const [showAbrirCajaModal, setShowAbrirCajaModal] = useState(false);
  const [montoAperturaInput, setMontoAperturaInput] = useState('50000');

  const [showGastoModal, setShowGastoModal] = useState(false);
  const [tipoMovimientoModal, setTipoMovimientoModal] = useState<'egreso' | 'ingreso'>('egreso');
  const [categoriaEgresoModal, setCategoriaEgresoModal] = useState<Exclude<CategoriaEgresoCaja, 'devolucion'>>('gasto_operativo');
  const [conceptoGasto, setConceptoGasto] = useState('');
  const [montoGasto, setMontoGasto] = useState('');

  const [showCerrarCajaModal, setShowCerrarCajaModal] = useState(false);
  const [efectivoContadoInput, setEfectivoContadoInput] = useState('');
  const [observacionesCierre, setObservacionesCierre] = useState('');
  const [closingCaja, setClosingCaja] = useState(false);

  // Historial de turnos y monitor en vivo Admin
  const [historialSesiones, setHistorialSesiones] = useState<SesionCaja[]>([]);
  const [ticketParaImprimir, setTicketParaImprimir] = useState<TicketData | null>(null);
  const [resumenCajasAbiertas, setResumenCajasAbiertas] = useState<
    Record<
      string,
      {
        ventasEfectivo: number;
        ventasTransferencia: number;
        abonosEfectivo: number;
        ingresosExtra: number;
        egresos: number;
        efectivoEsperado: number;
      }
    >
  >({});
  const [cajaParaCerrarAdmin, setCajaParaCerrarAdmin] = useState<SesionCaja | null>(null);
  const [contadoAdminInput, setContadoAdminInput] = useState('');
  const [obsAdminCierre, setObsAdminCierre] = useState('');

  useEffect(() => {
    if (sesionActiva) {
      loadDatosSesion(sesionActiva.id);
    }
    loadHistorial();
    if (isAdmin && cajasAbiertas.length > 0) {
      loadResumenCajasAbiertas();
    }
  }, [sesionActiva, cajasAbiertas.length, currentUser?.id, isAdmin]);

  const loadResumenCajasAbiertas = async () => {
    if (!isAdmin || cajasAbiertas.length === 0) return;
    const ids = cajasAbiertas.map((c) => c.id);
    try {
      const [venRes, aboRes, movRes, ajRes] = await Promise.all([
        supabase.from('ventas').select('*').in('sesion_caja_id', ids),
        supabase.from('abonos').select('*, pedidos_confeccion(estado)').in('sesion_caja_id', ids),
        supabase.from('movimientos_caja').select('*').in('sesion_id', ids),
        supabase.from('ajustes_venta').select('*').in('sesion_caja_id', ids),
      ]);

      const ventasAll = (venRes.data as Venta[]) || [];
      const abonosAll = (aboRes.data as any[]) || [];
      const movsAll = (movRes.data as MovimientoCaja[]) || [];
      const ajustesAll = !ajRes.error && ajRes.data ? (ajRes.data as AjusteVenta[]) : [];

      const map: Record<string, any> = {};
      for (const caja of cajasAbiertas) {
        const ven = ventasAll.filter((v) => v.sesion_caja_id === caja.id && v.estado !== 'anulada');
        const abo = abonosAll.filter((a) => a.sesion_caja_id === caja.id);
        const mov = movsAll.filter((m) => m.sesion_id === caja.id);
        const aj = ajustesAll.filter((a) => a.sesion_caja_id === caja.id);

        const ventasEfectivo = ven.reduce((s, v) => s + getDesglosePagoVenta(v).efectivo, 0);
        const abonosEfectivo = abo
          .filter((a) => a.metodo_pago === 'efectivo')
          .reduce((s, a) => s + a.monto, 0);
        const abonosTransferencia = abo
          .filter(
            (a) =>
              a.metodo_pago === 'transferencia' &&
              a.pedidos_confeccion?.estado !== 'anulado'
          )
          .reduce((s, a) => s + a.monto, 0);
        const ventasTransferencia =
          ven.reduce((s, v) => s + getDesglosePagoVenta(v).transferencia, 0) +
          abonosTransferencia +
          aj
            .filter((x) => x.metodo_pago === 'transferencia')
            .reduce((s, x) => s + (Number(x.diferencia_monto) || 0), 0);
        const ingresosExtra = mov
          .filter((m) => m.tipo === 'ingreso')
          .reduce((s, m) => s + m.monto, 0);
        const egresos = mov
          .filter((m) => m.tipo === 'egreso')
          .reduce((s, m) => s + m.monto, 0);

        map[caja.id] = {
          ventasEfectivo,
          ventasTransferencia,
          abonosEfectivo,
          ingresosExtra,
          egresos,
          efectivoEsperado:
            caja.monto_apertura + ventasEfectivo + abonosEfectivo + ingresosExtra - egresos,
        };
      }
      setResumenCajasAbiertas(map);
    } catch {
      // Silencioso
    }
  };

  const loadDatosSesion = async (sesionId: string) => {
    setLoading(true);
    try {
      const abonosSelect = isAdmin ? '*, pedidos_confeccion(estado)' : '*';
      const [ventasRes, abonosRes, movRes, ajustesRes] = await Promise.all([
        supabase.from('ventas').select('*').eq('sesion_caja_id', sesionId),
        supabase.from('abonos').select(abonosSelect).eq('sesion_caja_id', sesionId),
        supabase.from('movimientos_caja').select('*').eq('sesion_id', sesionId).order('created_at', { ascending: false }),
        supabase.from('ajustes_venta').select('*').eq('sesion_caja_id', sesionId),
      ]);

      if (ventasRes.data) setVentasSesion(ventasRes.data as Venta[]);
      if (abonosRes.data) setAbonosSesion(abonosRes.data as Abono[]);
      if (movRes.data) setMovimientosSesion(movRes.data as MovimientoCaja[]);
      if (ajustesRes.data && !ajustesRes.error) {
        setAjustesSesion(ajustesRes.data as AjusteVenta[]);
      } else {
        setAjustesSesion([]);
      }
    } catch (err) {
      console.error('Error cargando turno de caja:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadHistorial = async () => {
    let query = supabase
      .from('sesiones_caja')
      .select('*')
      .eq('estado', 'cerrada')
      .order('fecha_apertura', { ascending: false })
      .limit(20);

    // Cada vendedor ve el historial de sus propios cierres; el Admin ve todos
    if (!isAdmin && currentUser?.id) {
      query = query.eq('usuario_id', currentUser.id);
    }

    const { data } = await query;
    if (data) setHistorialSesiones(data as SesionCaja[]);
  };

  // Cálculos en Vivo de la Caja (excluyendo ventas anuladas, respetando desglose mixto)
  const ventasValidasSesion = ventasSesion.filter((v) => v.estado !== 'anulada');

  const totalVentasEfectivo = ventasValidasSesion.reduce(
    (acc, v) => acc + getDesglosePagoVenta(v).efectivo,
    0
  );

  const ajustesTransferenciaSesion = ajustesSesion
    .filter((a) => a.metodo_pago === 'transferencia')
    .reduce((acc, a) => acc + (Number(a.diferencia_monto) || 0), 0);

  const totalVentasTransferencia =
    ventasValidasSesion.reduce((acc, v) => acc + getDesglosePagoVenta(v).transferencia, 0) +
    ajustesTransferenciaSesion;

  const totalAbonosEfectivo = abonosSesion
    .filter((a) => a.metodo_pago === 'efectivo')
    .reduce((acc, a) => acc + a.monto, 0);

  const totalAbonosTransferencia = abonosSesion
    .filter(
      (a: any) =>
        a.metodo_pago === 'transferencia' &&
        a.pedidos_confeccion?.estado !== 'anulado'
    )
    .reduce((acc, a) => acc + a.monto, 0);

  const totalIngresosExtra = movimientosSesion
    .filter((m) => m.tipo === 'ingreso')
    .reduce((acc, m) => acc + m.monto, 0);

  const egresosLista = movimientosSesion.filter((m) => m.tipo === 'egreso');
  const totalEgresos = egresosLista.reduce((acc, m) => acc + m.monto, 0);

  const baseInicial = sesionActiva ? sesionActiva.monto_apertura : 0;
  const efectivoEsperadoEnCaja =
    baseInicial + totalVentasEfectivo + totalAbonosEfectivo + totalIngresosExtra - totalEgresos;

  // Abrir Turno de Caja propio del usuario logueado
  const handleAbrirCaja = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sesionActiva) {
      alert('Ya tienes un turno de caja abierto en este momento.');
      return;
    }
    const monto = parseFloat(montoAperturaInput) || 0;

    try {
      const payload: any = {
        usuario_id: currentUser?.id || null,
        usuario_nombre: currentUser?.nombre || 'Vendedor',
        monto_apertura: monto,
        estado: 'abierta',
        fecha_apertura: new Date().toISOString(),
      };

      const { error } = await supabase.from('sesiones_caja').insert(payload);

      if (error) {
        if (
          error.code === '23505' ||
          String(error.message || '').toLowerCase().includes('ya tienes un turno') ||
          String(error.message || '').toLowerCase().includes('un_turno_abierto')
        ) {
          setShowAbrirCajaModal(false);
          onRefreshSesion();
          alert(
            'Ya tienes un turno de caja abierto (por ejemplo, desde otro dispositivo o pestaña). Se ha sincronizado tu turno actual.'
          );
          return;
        }
        throw error;
      }
      setShowAbrirCajaModal(false);
      onRefreshSesion();
    } catch (err: any) {
      alert('Error abriendo caja: ' + err.message);
    }
  };

  // Registrar Movimiento de Efectivo (Egreso / Gasto o Ingreso / Sencillo)
  const handleRegistrarGasto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sesionActiva) return;
    const monto = parseFloat(montoGasto) || 0;

    if (!conceptoGasto.trim() || monto <= 0) {
      alert('Ingresa el concepto y un valor válido mayor a $0.');
      return;
    }

    try {
      const payload: Record<string, any> = {
        sesion_id: sesionActiva.id,
        tipo: tipoMovimientoModal,
        concepto: conceptoGasto.trim(),
        monto: monto,
      };
      if (tipoMovimientoModal === 'egreso') {
        payload.categoria_egreso = categoriaEgresoModal;
      }

      let { error } = await supabase.from('movimientos_caja').insert(payload);

      if (
        error &&
        tipoMovimientoModal === 'egreso' &&
        (error.message?.includes('categoria_egreso') || error.code === 'PGRST204')
      ) {
        const prefix = CATEGORIA_EGRESO_CONFIG[categoriaEgresoModal]?.prefixFallback || '';
        const fallbackConcepto =
          prefix && !conceptoGasto.trim().toLowerCase().startsWith(prefix.trim().toLowerCase())
            ? `${prefix}${conceptoGasto.trim()}`
            : conceptoGasto.trim();
        const retry = await supabase.from('movimientos_caja').insert({
          sesion_id: sesionActiva.id,
          tipo: tipoMovimientoModal,
          concepto: fallbackConcepto,
          monto: monto,
        });
        error = retry.error;
      }

      if (error) throw error;
      setConceptoGasto('');
      setMontoGasto('');
      setCategoriaEgresoModal('gasto_operativo');
      setShowGastoModal(false);
      loadDatosSesion(sesionActiva.id);
    } catch (err: any) {
      alert('Error registrando movimiento: ' + err.message);
    }
  };

  // Calcular totales frescos de una sesión desde Supabase (usado en cierre y reimpresión histórica)
  const fetchResumenFrescoSesion = async (sesion: SesionCaja) => {
    const [venRes, aboRes, movRes] = await Promise.all([
      supabase.from('ventas').select('*').eq('sesion_caja_id', sesion.id),
      supabase.from('abonos').select('*').eq('sesion_caja_id', sesion.id),
      supabase.from('movimientos_caja').select('*').eq('sesion_id', sesion.id),
    ]);

    const venValidas = ((venRes.data as Venta[]) || []).filter((v) => v.estado !== 'anulada');
    const aboList = (aboRes.data as Abono[]) || [];
    const movList = (movRes.data as MovimientoCaja[]) || [];

    const ventasEfec = venValidas.reduce((acc, v) => acc + getDesglosePagoVenta(v).efectivo, 0);
    const abonosEfec = aboList
      .filter((a) => a.metodo_pago === 'efectivo')
      .reduce((acc, a) => acc + a.monto, 0);
    const ingresosExt = movList
      .filter((m) => m.tipo === 'ingreso')
      .reduce((acc, m) => acc + m.monto, 0);
    const egresosTot = movList
      .filter((m) => m.tipo === 'egreso')
      .reduce((acc, m) => acc + m.monto, 0);
    const esperado = sesion.monto_apertura + ventasEfec + abonosEfec + ingresosExt - egresosTot;

    return {
      ventasEfectivo: ventasEfec,
      abonosEfectivo: abonosEfec,
      ingresosExtra: ingresosExt,
      egresos: egresosTot,
      efectivoEsperado: esperado,
    };
  };

  // Reimprimir ticket completo de un cierre histórico
  const handleReimprimirCierre = async (ses: SesionCaja) => {
    try {
      const fresco = await fetchResumenFrescoSesion(ses);
      setTicketParaImprimir({
        tipo: 'cierre_caja',
        fecha: ses.fecha_cierre || ses.fecha_apertura,
        vendedorNombre: ses.usuario_nombre || undefined,
        montoApertura: ses.monto_apertura,
        totalVentasEfectivo: fresco.ventasEfectivo + fresco.ingresosExtra,
        totalAbonosEfectivo: fresco.abonosEfectivo,
        totalEgresos: fresco.egresos,
        efectivoEsperado: ses.monto_esperado ?? fresco.efectivoEsperado,
        efectivoContado: ses.monto_cierre || 0,
        diferencia: ses.diferencia || 0,
      });
    } catch {
      setTicketParaImprimir({
        tipo: 'cierre_caja',
        fecha: ses.fecha_cierre || ses.fecha_apertura,
        vendedorNombre: ses.usuario_nombre || undefined,
        montoApertura: ses.monto_apertura,
        efectivoEsperado: ses.monto_esperado || 0,
        efectivoContado: ses.monto_cierre || 0,
        diferencia: ses.diferencia || 0,
      });
    }
  };

  // Cerrar Caja / Arqueo (cálculo y cierre atómico en servidor vía /api/caja/cerrar)
  const handleCerrarCaja = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sesionActiva || closingCaja) return;
    const contado = parseFloat(efectivoContadoInput);

    if (isNaN(contado) || contado < 0) {
      alert('Por favor ingresa el valor de dinero físico contado en la caja.');
      return;
    }

    setClosingCaja(true);
    try {
      const res = await fetch('/api/caja/cerrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sesion_id: sesionActiva.id,
          monto_cierre: contado,
          observaciones: observacionesCierre.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.resumen) {
        throw new Error(json.error || 'No se pudo cerrar el turno de caja.');
      }
      const { resumen } = json;

      // Imprimir reporte de arqueo en DigitalPOS
      setTicketParaImprimir({
        tipo: 'cierre_caja',
        fecha: json.sesion?.fecha_cierre || new Date().toISOString(),
        vendedorNombre: sesionActiva.usuario_nombre || currentUser?.nombre,
        montoApertura: sesionActiva.monto_apertura,
        totalVentasEfectivo: resumen.ventasEfectivo + resumen.ingresosExtra,
        totalAbonosEfectivo: resumen.abonosEfectivo,
        totalEgresos: resumen.egresos,
        efectivoEsperado: resumen.efectivoEsperado,
        efectivoContado: contado,
        diferencia: resumen.diferencia,
      });

      setShowCerrarCajaModal(false);
      setEfectivoContadoInput('');
      setObservacionesCierre('');
      onRefreshSesion();
      loadHistorial();
    } catch (err: any) {
      alert('Error al cerrar caja: ' + err.message);
    } finally {
      setClosingCaja(false);
    }
  };

  // Cerrar caja de otro empleado (Solo Admin, vía /api/caja/cerrar)
  const handleConfirmarCierreAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !cajaParaCerrarAdmin || closingCaja) return;
    const contado = parseFloat(contadoAdminInput);
    if (isNaN(contado) || contado < 0) {
      alert('Ingresa el valor de efectivo contado físicamente.');
      return;
    }

    setClosingCaja(true);
    try {
      const res = await fetch('/api/caja/cerrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sesion_id: cajaParaCerrarAdmin.id,
          monto_cierre: contado,
          observaciones: obsAdminCierre.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.resumen) {
        throw new Error(json.error || 'No se pudo cerrar el turno de caja del empleado.');
      }
      const { resumen } = json;

      setTicketParaImprimir({
        tipo: 'cierre_caja',
        fecha: json.sesion?.fecha_cierre || new Date().toISOString(),
        vendedorNombre: cajaParaCerrarAdmin.usuario_nombre || 'Vendedor',
        montoApertura: cajaParaCerrarAdmin.monto_apertura,
        totalVentasEfectivo: resumen.ventasEfectivo + resumen.ingresosExtra,
        totalAbonosEfectivo: resumen.abonosEfectivo,
        totalEgresos: resumen.egresos,
        efectivoEsperado: resumen.efectivoEsperado,
        efectivoContado: contado,
        diferencia: resumen.diferencia,
      });

      setCajaParaCerrarAdmin(null);
      setContadoAdminInput('');
      setObsAdminCierre('');
      onRefreshSesion();
      loadHistorial();
    } catch (err: any) {
      alert('Error al cerrar caja del empleado: ' + err.message);
    } finally {
      setClosingCaja(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8 space-y-6">
      
      {/* Estado del Turno: Abierto o Cerrado */}
      {sesionActiva ? (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-6">
          
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-emerald-500 animate-ping" />
                <h2 className="text-xl font-bold text-slate-900">
                  Mi Turno de Caja ({sesionActiva.usuario_nombre || currentUser?.nombre})
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                Abierto desde: {formatDateTime(sesionActiva.fecha_apertura)}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => {
                  setTipoMovimientoModal('ingreso');
                  setConceptoGasto('');
                  setMontoGasto('');
                  setShowGastoModal(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition-colors border border-emerald-200"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Ingresar Efectivo</span>
              </button>

              <button
                onClick={() => {
                  setTipoMovimientoModal('egreso');
                  setCategoriaEgresoModal('gasto_operativo');
                  setConceptoGasto('');
                  setMontoGasto('');
                  setShowGastoModal(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-colors border border-rose-200"
              >
                <ArrowDownLeft className="w-4 h-4" />
                <span>Registrar Gasto</span>
              </button>

              <button
                onClick={() => {
                  setEfectivoContadoInput(efectivoEsperadoEnCaja.toString());
                  setShowCerrarCajaModal(true);
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all shadow-md active:scale-95"
              >
                <Lock className="w-4 h-4 text-rose-400" />
                <span>Cerrar Turno (Arqueo)</span>
              </button>
            </div>
          </div>

          {/* Tarjetas de Dinero en Vivo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Base Inicial</span>
              <div className="text-2xl font-black text-slate-900 mt-1">
                {formatCurrency(baseInicial)}
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5">Efectivo de inicio de caja</p>
            </div>

            <div className="bg-emerald-50/70 p-4 rounded-2xl border border-emerald-200">
              <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">(+) Entradas Efectivo</span>
              <div className="text-2xl font-black text-emerald-800 mt-1">
                {formatCurrency(totalVentasEfectivo + totalAbonosEfectivo + totalIngresosExtra)}
              </div>
              <p className="text-[10px] text-emerald-600 mt-0.5">
                Ventas: {formatCurrency(totalVentasEfectivo)} | Abonos: {formatCurrency(totalAbonosEfectivo)}
                {totalIngresosExtra > 0 ? ` | Extra cambios: ${formatCurrency(totalIngresosExtra)}` : ''}
              </p>
            </div>

            <div className="bg-rose-50/70 p-4 rounded-2xl border border-rose-200">
              <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider">(-) Salidas / Gastos</span>
              <div className="text-2xl font-black text-rose-800 mt-1">
                {formatCurrency(totalEgresos)}
              </div>
              <p className="text-[10px] text-rose-600 mt-0.5">
                {egresosLista.length} {egresosLista.length === 1 ? 'salida registrada' : 'salidas registradas'}
              </p>
            </div>

            <div className="bg-blue-600 p-4 rounded-2xl text-white shadow-md shadow-blue-500/20">
              <span className="text-[11px] font-bold text-blue-200 uppercase tracking-wider">(=) Efectivo en Gaveta</span>
              <div className="text-2xl font-black text-white mt-1">
                {formatCurrency(efectivoEsperadoEnCaja)}
              </div>
              <p className="text-[10px] text-blue-200 mt-0.5">Total que debe haber físicamente</p>
            </div>

          </div>

          {/* Dinero por Transferencias (Nequi, Daviplata, etc.) */}
          <div className="p-4 bg-indigo-50/70 rounded-2xl border border-indigo-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-indigo-900">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                Pagos Recibidos por Transferencia Digital (Nequi / Banco):
              </span>
              <p className="text-xs text-indigo-700 mt-0.5">
                Dinero que ingresó a tu cuenta digital (no suma al efectivo de la gaveta).
              </p>
            </div>
            <div className="text-xl font-black text-indigo-950">
              {formatCurrency(totalVentasTransferencia + totalAbonosTransferencia)}
            </div>
          </div>

          {/* Listado de Movimientos (Gastos, Devoluciones e Ingresos Extra) de este turno */}
          {movimientosSesion.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-slate-800 mb-2">Movimientos de Efectivo en este Turno:</h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden bg-white">
                {movimientosSesion.map((mov) => {
                  const catInfo = resolveCategoriaEgresoBadge(mov);
                  return (
                    <div key={mov.id} className="p-3 flex items-center justify-between text-xs gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-bold text-slate-800">{mov.concepto}</p>
                          {catInfo && (
                            <span className={`px-1.5 py-0.5 rounded-full border text-[9px] font-bold ${catInfo.badgeClass}`}>
                              {catInfo.shortLabel} · {catInfo.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400">{formatDateTime(mov.created_at)}</p>
                      </div>
                      <span className={`font-bold shrink-0 ${mov.tipo === 'ingreso' ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {mov.tipo === 'ingreso' ? '+' : '-'}{formatCurrency(mov.monto)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>
      ) : (
        /* CAJA CERRADA - PANTALLA DE APERTURA */
        <div className="bg-white p-8 sm:p-12 rounded-3xl border border-slate-200 shadow-sm text-center max-w-lg mx-auto space-y-4">
          <div className="w-16 h-16 rounded-3xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center shadow-inner">
            <DollarSign className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">
            Tu Caja está Cerrada ({currentUser?.nombre})
          </h2>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Cada vendedor maneja su propio turno de caja. Abre tu caja con el dinero base inicial para poder registrar ventas en el mostrador.
          </p>
          <button
            onClick={() => setShowAbrirCajaModal(true)}
            className="py-3 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-lg shadow-blue-500/25 transition-all active:scale-95"
          >
            Abrir Mi Turno de Caja
          </button>
        </div>
      )}

      {/* MONITOR EN VIVO DE OTRAS CAJAS ABIERTAS (SOLO ADMINISTRADOR) */}
      {isAdmin && cajasAbiertas.length > 0 && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-600" />
              <span>Cajas Abiertas Simultáneamente ({cajasAbiertas.length})</span>
            </h3>
            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
              Monitor Administrador
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {cajasAbiertas.map((caja) => {
              const info = resumenCajasAbiertas[caja.id];
              return (
                <div
                  key={caja.id}
                  className={`p-4 rounded-2xl border space-y-2 ${
                    caja.usuario_id === currentUser?.id
                      ? 'bg-blue-50/60 border-blue-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-bold text-slate-900">
                      {caja.usuario_nombre || 'Caja Sin Nombre'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" /> Abierta
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Desde: {formatDateTime(caja.fecha_apertura)}
                  </p>
                  <div className="text-xs space-y-0.5 pt-1 border-t border-slate-200/70">
                    <div className="flex justify-between text-slate-600">
                      <span>Base apertura:</span>
                      <span className="font-bold">{formatCurrency(caja.monto_apertura)}</span>
                    </div>
                    {info && (
                      <>
                        <div className="flex justify-between text-emerald-700">
                          <span>Ventas efec. + abonos:</span>
                          <span className="font-bold">
                            {formatCurrency(info.ventasEfectivo + info.abonosEfectivo + info.ingresosExtra)}
                          </span>
                        </div>
                        <div className="flex justify-between text-indigo-700">
                          <span>Transferencias:</span>
                          <span className="font-bold">{formatCurrency(info.ventasTransferencia)}</span>
                        </div>
                        <div className="flex justify-between text-slate-900 font-black pt-1 border-t border-slate-200">
                          <span>Esperado en gaveta:</span>
                          <span>{formatCurrency(info.efectivoEsperado)}</span>
                        </div>
                      </>
                    )}
                  </div>

                  {caja.usuario_id !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setCajaParaCerrarAdmin(caja);
                        setContadoAdminInput(
                          String(info ? info.efectivoEsperado : caja.monto_apertura)
                        );
                        setObsAdminCierre('');
                      }}
                      className="w-full py-1.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Lock className="w-3 h-3 text-rose-400" />
                      <span>Cerrar Turno (Admin)</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* HISTORIAL DE CIERRES ANTERIORES */}
      {historialSesiones.length > 0 && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <History className="w-5 h-5 text-slate-500" />
              <span>{isAdmin ? 'Historial Global de Turnos y Cierres' : 'Mi Historial de Cierres Anteriores'}</span>
            </h3>
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  `cierres_caja_${new Date().toISOString().slice(0, 10)}`,
                  ['Fecha Cierre', 'Responsable', 'Base', 'Esperado', 'Contado', 'Diferencia', 'Observaciones'],
                  historialSesiones.map((s) => [
                    formatDateTime(s.fecha_cierre || s.fecha_apertura),
                    s.usuario_nombre || 'General',
                    s.monto_apertura,
                    s.monto_esperado || 0,
                    s.monto_cierre || 0,
                    s.diferencia || 0,
                    s.observaciones || '',
                  ])
                )
              }
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar Excel (CSV)</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-3">Fecha de Cierre</th>
                  <th className="py-2.5 px-3">Responsable</th>
                  <th className="py-2.5 px-3">Base</th>
                  <th className="py-2.5 px-3">Esperado</th>
                  <th className="py-2.5 px-3">Contado</th>
                  <th className="py-2.5 px-3">Diferencia</th>
                  <th className="py-2.5 px-3 text-right">Ticket</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {historialSesiones.map((ses) => (
                  <tr key={ses.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-medium text-slate-800">
                      {formatDateTime(ses.fecha_cierre || ses.fecha_apertura)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-700">
                      {ses.usuario_nombre || <span className="text-slate-400 italic">General</span>}
                    </td>
                    <td className="py-2.5 px-3">{formatCurrency(ses.monto_apertura)}</td>
                    <td className="py-2.5 px-3 font-semibold">{formatCurrency(ses.monto_esperado || 0)}</td>
                    <td className="py-2.5 px-3 font-bold text-slate-900">{formatCurrency(ses.monto_cierre || 0)}</td>
                    <td className="py-2.5 px-3 font-bold">
                      <span className={(ses.diferencia || 0) < 0 ? 'text-rose-600' : 'text-emerald-600'}>
                        {formatCurrency(ses.diferencia || 0)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        onClick={() => handleReimprimirCierre(ses)}
                        className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"
                        title="Ver / Imprimir Ticket de Cierre"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: ABRIR CAJA */}
      {showAbrirCajaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-1">Apertura de Caja</h3>
            <p className="text-xs text-slate-500 mb-4">¿Con cuánto dinero en efectivo inicias hoy?</p>

            <form onSubmit={handleAbrirCaja} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Monto Base Inicial ($):
                </label>
                <input
                  type="number"
                  required
                  value={montoAperturaInput}
                  onChange={(e) => setMontoAperturaInput(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xl font-black text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowAbrirCajaModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20"
                >
                  Confirmar Apertura
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REGISTRAR MOVIMIENTO DE EFECTIVO (GASTO / INGRESO) */}
      {showGastoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-1">
              {tipoMovimientoModal === 'egreso'
                ? 'Registrar Salida de Efectivo'
                : 'Registrar Ingreso de Efectivo'}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              {tipoMovimientoModal === 'egreso'
                ? 'Anota cualquier gasto menor sacado de la caja.'
                : 'Registra dinero adicional ingresado a la gaveta (ej. sencillo para vueltos o refuerzo de base).'}
            </p>

            <div className="grid grid-cols-2 gap-2 mb-3 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setTipoMovimientoModal('egreso')}
                className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
                  tipoMovimientoModal === 'egreso'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Salida / Gasto (-)
              </button>
              <button
                type="button"
                onClick={() => setTipoMovimientoModal('ingreso')}
                className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
                  tipoMovimientoModal === 'ingreso'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ingreso / Sencillo (+)
              </button>
            </div>

            <form onSubmit={handleRegistrarGasto} className="space-y-3">
              {tipoMovimientoModal === 'egreso' && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase">
                    Tipo de Salida:
                  </label>
                  <select
                    value={categoriaEgresoModal}
                    onChange={(e) =>
                      setCategoriaEgresoModal(
                        e.target.value as Exclude<CategoriaEgresoCaja, 'devolucion'>
                      )
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  >
                    {(Object.keys(CATEGORIA_EGRESO_CONFIG) as Exclude<CategoriaEgresoCaja, 'devolucion'>[]).map(
                      (key) => (
                        <option key={key} value={key}>
                          {CATEGORIA_EGRESO_CONFIG[key].label}
                        </option>
                      )
                    )}
                  </select>
                  <p className="text-[10px] text-slate-500 leading-snug">
                    Compras de insumos, pagos de recibos fijos y retiros <strong>no se restan doble</strong> de la utilidad en el Dashboard de Costos.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Concepto / Motivo:
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    tipoMovimientoModal === 'egreso'
                      ? 'Ej: Compra de hilos, almuerzo...'
                      : 'Ej: Sencillo para vueltos, refuerzo de base...'
                  }
                  value={conceptoGasto}
                  onChange={(e) => setConceptoGasto(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  {tipoMovimientoModal === 'egreso' ? 'Monto Sacado ($):' : 'Monto Ingresado ($):'}
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  placeholder="Ej: 15000"
                  value={montoGasto}
                  onChange={(e) => setMontoGasto(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowGastoModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={`flex-1 py-2.5 text-white rounded-xl text-xs font-bold shadow-md ${
                    tipoMovimientoModal === 'egreso'
                      ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-500/20'
                      : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/20'
                  }`}
                >
                  {tipoMovimientoModal === 'egreso' ? 'Registrar Salida' : 'Registrar Ingreso'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CERRAR CAJA / ARQUEO */}
      {showCerrarCajaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-1">Cierre de Caja & Arqueo</h3>
            <p className="text-xs text-slate-500 mb-4">Compara el dinero del sistema contra tu conteo físico.</p>

            <form onSubmit={handleCerrarCaja} className="space-y-4">
              
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Efectivo Esperado según Sistema:</span>
                  <span className="font-bold text-slate-900">{formatCurrency(efectivoEsperadoEnCaja)}</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Efectivo Realmente Contado en la Gaveta ($):
                </label>
                <input
                  type="number"
                  required
                  value={efectivoContadoInput}
                  onChange={(e) => setEfectivoContadoInput(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xl font-black text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Cálculo de diferencia */}
              {efectivoContadoInput !== '' && !isNaN(parseFloat(efectivoContadoInput)) && (
                <div className="p-3 rounded-xl bg-slate-100 text-xs flex justify-between items-center">
                  <span className="font-semibold">Diferencia:</span>
                  <span
                    className={`font-black text-sm ${
                      parseFloat(efectivoContadoInput) - efectivoEsperadoEnCaja === 0
                        ? 'text-emerald-600'
                        : parseFloat(efectivoContadoInput) - efectivoEsperadoEnCaja < 0
                        ? 'text-rose-600'
                        : 'text-blue-600'
                    }`}
                  >
                    {formatCurrency(parseFloat(efectivoContadoInput) - efectivoEsperadoEnCaja)}
                    {parseFloat(efectivoContadoInput) - efectivoEsperadoEnCaja === 0
                      ? ' (¡Exacto!)'
                      : parseFloat(efectivoContadoInput) - efectivoEsperadoEnCaja < 0
                      ? ' (Faltante)'
                      : ' (Sobrante)'}
                  </span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Observaciones de Cierre (Opcional):
                </label>
                <input
                  type="text"
                  placeholder="Ej: Turno finalizado sin novedades"
                  value={observacionesCierre}
                  onChange={(e) => setObservacionesCierre(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCerrarCajaModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={closingCaja}
                  className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-md disabled:opacity-50"
                >
                  {closingCaja ? 'Cerrando...' : 'Confirmar y Cerrar Turno'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CIERRE ADMINISTRATIVO DE CAJA AJENA */}
      {cajaParaCerrarAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Cierre Administrativo: {cajaParaCerrarAdmin.usuario_nombre || 'Empleado'}
            </h3>
            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-xs flex justify-between">
              <span>Esperado en gaveta:</span>
              <span className="font-black text-slate-900">
                {formatCurrency(
                  resumenCajasAbiertas[cajaParaCerrarAdmin.id]?.efectivoEsperado ??
                    cajaParaCerrarAdmin.monto_apertura
                )}
              </span>
            </div>

            <form onSubmit={handleConfirmarCierreAdmin} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                  Efectivo físico contado ($):
                </label>
                <input
                  type="number"
                  required
                  value={contadoAdminInput}
                  onChange={(e) => setContadoAdminInput(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-lg font-black text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                  Observaciones (opcional):
                </label>
                <input
                  type="text"
                  placeholder="Ej: Empleado olvidó cerrar turno"
                  value={obsAdminCierre}
                  onChange={(e) => setObsAdminCierre(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCajaParaCerrarAdmin(null)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={closingCaja}
                  className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold disabled:opacity-50"
                >
                  {closingCaja ? 'Cerrando...' : 'Confirmar Cierre Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TICKET DE CIERRE DIGITALPOS */}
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
