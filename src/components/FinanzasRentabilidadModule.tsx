'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Home,
  Scale,
  TrendingUp,
  Plus,
  Edit2,
  Trash2,
  AlertTriangle,
  RefreshCw,
  Calendar,
  X,
  CheckCircle2,
  Calculator,
  Info,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  CategoriaGastoFijo,
  FichaTecnica,
  FrecuenciaGastoFijo,
  GastoFijo,
  GastoFijoEjecucion,
  MovimientoCaja,
  PedidoConfeccion,
  PrendaRevision,
  Producto,
  Variante,
  Venta,
} from '@/lib/types';
import { formatCurrency } from '@/lib/formatters';
import {
  calcularGastoFijo,
  calcularRentabilidadAnual,
  isMissingTableError,
} from '@/lib/costingHelper';

interface FinanzasRentabilidadModuleProps {
  productos: Producto[];
}

const CATEGORIA_GASTO_LABELS: Record<CategoriaGastoFijo, string> = {
  arriendo: 'Arriendo Casa / Local',
  servicios: 'Servicios (Luz, Agua, Gas, Internet)',
  mantenimiento: 'Mantenimiento de Máquinas',
  depreciacion: 'Depreciación de Maquinaria y Equipos',
  nomina_fija: 'Nómina Fija / Administración / Ventas',
  transporte: 'Transporte Fijo / Mensajería',
  otro: 'Otros Gastos Fijos',
};

const FRECUENCIA_LABELS: Record<FrecuenciaGastoFijo, string> = {
  mensual: 'Mensual',
  bimestral: 'Bimestral (cada 2 meses)',
  anual: 'Anual (cada 12 meses)',
};

export const FinanzasRentabilidadModule: React.FC<FinanzasRentabilidadModuleProps> = ({
  productos,
}) => {
  const currentYear = new Date().getFullYear();
  const [anioSeleccionado, setAnioSeleccionado] = useState<number>(currentYear);
  const [loading, setLoading] = useState(true);
  const [tablaFaltante, setTablaFaltante] = useState(false);

  const [gastosFijos, setGastosFijos] = useState<GastoFijo[]>([]);
  const [gastosFijosEjecucion, setGastosFijosEjecucion] = useState<GastoFijoEjecucion[]>([]);
  const [ventasAnio, setVentasAnio] = useState<Venta[]>([]);
  const [pedidosAnio, setPedidosAnio] = useState<PedidoConfeccion[]>([]);
  const [movimientosCajaAnio, setMovimientosCajaAnio] = useState<MovimientoCaja[]>([]);
  const [prendasPerdidaAnio, setPrendasPerdidaAnio] = useState<PrendaRevision[]>([]);
  const [fichasMap, setFichasMap] = useState<Map<string, FichaTecnica>>(new Map());

  // Simulador por prenda específica
  const [simVarianteId, setSimVarianteId] = useState<string>('');

  // Modal Crear / Editar Gasto Fijo
  const [showGastoModal, setShowGastoModal] = useState(false);
  const [editingGasto, setEditingGasto] = useState<GastoFijo | null>(null);
  const [gastoConcepto, setGastoConcepto] = useState('');
  const [gastoCategoria, setGastoCategoria] = useState<CategoriaGastoFijo>('arriendo');
  const [gastoTotalHogar, setGastoTotalHogar] = useState('');
  const [gastoPctTaller, setGastoPctTaller] = useState('30');
  const [gastoFrecuencia, setGastoFrecuencia] = useState<FrecuenciaGastoFijo>('mensual');
  const [gastoVigenteDesde, setGastoVigenteDesde] = useState('');
  const [gastoVigenteHasta, setGastoVigenteHasta] = useState('');
  const [gastoNotas, setGastoNotas] = useState('');
  const [savingGasto, setSavingGasto] = useState(false);

  // Asistente rápido de m² dentro del modal
  const [m2Taller, setM2Taller] = useState('');
  const [m2Casa, setM2Casa] = useState('');

  // Asistente rápido de depreciación de maquinaria dentro del modal
  const [valorMaquina, setValorMaquina] = useState('');
  const [vidaUtilAnios, setVidaUtilAnios] = useState('5');

  const loadFinanzasData = useCallback(async (options?: { silent?: boolean }) => {
    const isSilent = options?.silent ?? false;
    if (!isSilent) {
      setLoading(true);
    }
    setTablaFaltante(false);
    try {
      const startIso = new Date(anioSeleccionado, 0, 1).toISOString();
      const endIso = new Date(anioSeleccionado + 1, 0, 1).toISOString();

      const buildVentasQuery = (withAjustes: boolean) =>
        withAjustes
          ? supabase
              .from('ventas')
              .select('*, detalles_venta(*), ajustes_venta(*)')
              .gte('created_at', startIso)
              .lt('created_at', endIso)
              .order('created_at', { ascending: true })
              .limit(10000)
          : supabase
              .from('ventas')
              .select('*, detalles_venta(*)')
              .gte('created_at', startIso)
              .lt('created_at', endIso)
              .order('created_at', { ascending: true })
              .limit(10000);

      const [gastosRes, ventasResRaw, fichasRes, pedidosRes, movCajaRes, perdidasRes, gfEjecRes] = await Promise.all([
        supabase.from('gastos_fijos').select('*').order('created_at', { ascending: true }),
        buildVentasQuery(true),
        supabase.from('fichas_tecnicas').select('variante_id, costo_variable_total'),
        supabase
          .from('pedidos_confeccion')
          .select('*')
          .gte('created_at', startIso)
          .lt('created_at', endIso)
          .limit(5000),
        supabase
          .from('movimientos_caja')
          .select('*')
          .eq('tipo', 'egreso')
          .gte('created_at', startIso)
          .lt('created_at', endIso)
          .limit(5000),
        supabase
          .from('prendas_revision')
          .select('*')
          .eq('estado', 'perdida_total')
          .gte('created_at', startIso)
          .lt('created_at', endIso)
          .limit(2000),
        supabase
          .from('gastos_fijos_ejecucion')
          .select('*')
          .eq('anio', anioSeleccionado)
          .limit(2000),
      ]);

      if (isMissingTableError(gastosRes.error)) {
        setTablaFaltante(true);
        setGastosFijos([]);
        return;
      }

      if (gastosRes.data) {
        setGastosFijos(gastosRes.data as GastoFijo[]);
      }

      let ventasRes: any = ventasResRaw;
      if (ventasRes.error && ventasRes.error.message?.includes('ajustes_venta')) {
        ventasRes = await buildVentasQuery(false);
      }
      if (ventasRes.data) {
        setVentasAnio(ventasRes.data as Venta[]);
      }

      setPedidosAnio(!pedidosRes.error && pedidosRes.data ? (pedidosRes.data as PedidoConfeccion[]) : []);
      setMovimientosCajaAnio(!movCajaRes.error && movCajaRes.data ? (movCajaRes.data as MovimientoCaja[]) : []);
      setPrendasPerdidaAnio(!perdidasRes.error && perdidasRes.data ? (perdidasRes.data as PrendaRevision[]) : []);
      setGastosFijosEjecucion(
        !gfEjecRes.error && gfEjecRes.data && !isMissingTableError(gfEjecRes.error)
          ? (gfEjecRes.data as GastoFijoEjecucion[])
          : []
      );

      if (fichasRes.data) {
        const fMap = new Map<string, FichaTecnica>();
        for (const f of fichasRes.data as any[]) {
          fMap.set(f.variante_id, f);
        }
        setFichasMap(fMap);
      }
    } catch (err) {
      console.error('Error cargando finanzas y rentabilidad:', err);
    } finally {
      if (!isSilent) {
        setLoading(false);
      }
    }
  }, [anioSeleccionado]);

  useEffect(() => {
    loadFinanzasData();
  }, [loadFinanzasData]);

  const analisis = useMemo(() => {
    return calcularRentabilidadAnual({
      anio: anioSeleccionado,
      ventas: ventasAnio,
      productos,
      gastosFijos,
      gastosFijosEjecucion,
      fichasMap,
      pedidos: pedidosAnio,
      movimientosCaja: movimientosCajaAnio,
      prendasPerdida: prendasPerdidaAnio,
    });
  }, [anioSeleccionado, ventasAnio, productos, gastosFijos, gastosFijosEjecucion, fichasMap, pedidosAnio, movimientosCajaAnio, prendasPerdidaAnio]);

  // Variantes con costo y precio para el Simulador de Equilibrio por Prenda
  // Prioriza Ficha BOM vigente (costo de reposición para ventas futuras) y si no existe usa Costo Bodega
  const variantesConCosto = useMemo(() => {
    const list: {
      producto: Producto;
      variante: Variante;
      costo: number;
      fuenteCosto: 'ficha' | 'bodega';
      mcu: number;
      pct: number;
    }[] = [];
    for (const p of productos) {
      for (const v of p.variantes || []) {
        const ficha = p.tipo_origen !== 'reventa' ? fichasMap.get(v.id) : undefined;
        const costoFicha = Number(ficha?.costo_variable_total) || 0;
        const costoBodega = Number(v.costo_unitario) || 0;
        const costo = costoFicha > 0 ? costoFicha : costoBodega;
        const fuenteCosto: 'ficha' | 'bodega' = costoFicha > 0 ? 'ficha' : 'bodega';
        if (costo > 0 && v.precio > 0) {
          const mcu = v.precio - costo;
          const pct = Math.round((mcu / v.precio) * 100);
          list.push({ producto: p, variante: v, costo, fuenteCosto, mcu, pct });
        }
      }
    }
    return list.sort((a, b) => a.producto.nombre.localeCompare(b.producto.nombre));
  }, [productos, fichasMap]);

  const simSeleccion = useMemo(() => {
    if (!variantesConCosto.length) return null;
    return (
      variantesConCosto.find((item) => item.variante.id === simVarianteId) ||
      variantesConCosto[0]
    );
  }, [variantesConCosto, simVarianteId]);

  // Handlers Gastos Fijos
  const openNewGasto = () => {
    setEditingGasto(null);
    setGastoConcepto('');
    setGastoCategoria('arriendo');
    setGastoTotalHogar('');
    setGastoPctTaller('30');
    setGastoFrecuencia('mensual');
    setGastoVigenteDesde('');
    setGastoVigenteHasta('');
    setGastoNotas('');
    setM2Taller('');
    setM2Casa('');
    setValorMaquina('');
    setVidaUtilAnios('5');
    setShowGastoModal(true);
  };

  const openEditGasto = (g: GastoFijo) => {
    setEditingGasto(g);
    setGastoConcepto(g.concepto);
    setGastoCategoria(g.categoria);
    setGastoTotalHogar(String(g.monto_total_hogar));
    setGastoPctTaller(String(g.porcentaje_taller));
    setGastoFrecuencia(g.frecuencia);
    setGastoVigenteDesde(g.vigente_desde || '');
    setGastoVigenteHasta(g.vigente_hasta || '');
    setGastoNotas(g.notas || '');
    setM2Taller('');
    setM2Casa('');
    setValorMaquina('');
    setVidaUtilAnios('5');
    setShowGastoModal(true);
  };

  const handleSaveGasto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gastoConcepto.trim()) return;
    if (gastoVigenteDesde && gastoVigenteHasta && gastoVigenteDesde > gastoVigenteHasta) {
      alert('La fecha "Vigente desde" no puede ser mayor que "Vigente hasta".');
      return;
    }
    const totalNum = parseFloat(gastoTotalHogar) || 0;
    const pctNum = Math.min(100, Math.max(0, parseFloat(gastoPctTaller) || 0));

    const calc = calcularGastoFijo({
      montoTotalHogar: totalNum,
      porcentajeTaller: pctNum,
      frecuencia: gastoFrecuencia,
    });

    setSavingGasto(true);
    try {
      const payload: Record<string, any> = {
        concepto: gastoConcepto.trim(),
        categoria: gastoCategoria,
        monto_total_hogar: totalNum,
        porcentaje_taller: pctNum,
        monto_asignado_taller: calc.montoAsignadoTaller,
        frecuencia: gastoFrecuencia,
        monto_mensual_equivalente: calc.montoMensualEquivalente,
        vigente_desde: gastoVigenteDesde || null,
        vigente_hasta: gastoVigenteHasta || null,
        notas: gastoNotas.trim() || null,
        updated_at: new Date().toISOString(),
      };

      const saveOp = async (dataToSave: Record<string, any>) =>
        editingGasto
          ? supabase.from('gastos_fijos').update(dataToSave).eq('id', editingGasto.id)
          : supabase.from('gastos_fijos').insert([{ ...dataToSave, activo: true }]);

      let { error } = await saveOp(payload);
      if (error && (error.message?.includes('vigente_') || error.code === 'PGRST204')) {
        const { vigente_desde: _d, vigente_hasta: _h, ...fallbackPayload } = payload;
        const retry = await saveOp(fallbackPayload);
        error = retry.error;
      }
      if (error) throw error;

      setShowGastoModal(false);
      await loadFinanzasData({ silent: true });
    } catch (err: any) {
      alert('Error guardando gasto fijo: ' + err.message);
    } finally {
      setSavingGasto(false);
    }
  };

  const handleToggleGastoActivo = async (g: GastoFijo) => {
    const { error } = await supabase
      .from('gastos_fijos')
      .update({ activo: !g.activo })
      .eq('id', g.id);
    if (!error) await loadFinanzasData({ silent: true });
  };

  const handleDeleteGasto = async (g: GastoFijo) => {
    if (!confirm(`¿Eliminar el gasto fijo "${g.concepto}"?`)) return;
    const { error } = await supabase.from('gastos_fijos').delete().eq('id', g.id);
    if (!error) await loadFinanzasData({ silent: true });
  };

  const calcModalPreview = calcularGastoFijo({
    montoTotalHogar: parseFloat(gastoTotalHogar) || 0,
    porcentajeTaller: parseFloat(gastoPctTaller) || 0,
    frecuencia: gastoFrecuencia,
  });

  if (tablaFaltante) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-3xl p-6 space-y-3">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1.5 text-xs text-amber-900">
            <h3 className="text-sm font-black text-amber-950">
              Falta ejecutar la migración de Gastos Fijos en Supabase
            </h3>
            <p>
              La tabla <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">gastos_fijos</code> aún no existe en tu base de datos.
            </p>
            <p>
              Ejecuta el bloque <strong>Sección 20</strong> de{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">supabase_schema.sql</code> en el SQL Editor de Supabase y luego recarga.
            </p>
            <button
              onClick={() => loadFinanzasData()}
              className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Verificar nuevamente</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Escala máxima para el gráfico de barras de estacionalidad
  const maxBarValue = Math.max(
    analisis.gastoFijoMensual,
    ...analisis.meses.map((m) =>
      Math.max(m.contribucionMarginal, m.ingresosNetos, m.gastoFijoMensual)
    ),
    1
  );

  return (
    <div className="space-y-6">
      {/* Encabezado y Selector de Año */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
            <Scale className="w-5 h-5 text-emerald-600" />
            <span>Gastos Fijos del Taller, Punto de Equilibrio y Estacionalidad</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Los gastos fijos no inflan el costo de cada prenda mes a mes: se comparan contra tu Margen de Contribución para ver la utilidad real del año.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Calendar className="w-4 h-4 text-slate-400" />
          <select
            value={anioSeleccionado}
            onChange={(e) => setAnioSeleccionado(Number(e.target.value))}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-900"
          >
            {[currentYear, currentYear - 1, currentYear - 2].map((y) => (
              <option key={y} value={y}>
                Año {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 1. KPIs DE EQUILIBRIO Y RENTABILIDAD ANUAL                */}
      {/* ========================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[10px] font-bold uppercase text-slate-400">
            Gastos Fijos del Taller
          </span>
          <p className="text-xl font-black text-slate-900">
            {formatCurrency(analisis.gastoFijoMensual)}{' '}
            <span className="text-xs font-semibold text-slate-400">/ mes</span>
          </p>
          <p className="text-[11px] text-slate-500">
            Proyección anual: <strong>{formatCurrency(analisis.gastoFijoAnual)}</strong>
          </p>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[10px] font-bold uppercase text-slate-400">
            Margen de Contribución Real ({anioSeleccionado})
          </span>
          <p className="text-xl font-black text-indigo-700">
            {Math.round(analisis.razonMargenContribucion * 100)}%{' '}
            <span className="text-xs font-semibold text-slate-500">
              ({formatCurrency(analisis.margenContribucionPromedioUnit)}/prenda)
            </span>
          </p>
          <p className="text-[11px] text-slate-500">
            Contribución acumulada: <strong>{formatCurrency(analisis.contribucionTotalAnio)}</strong>
          </p>
        </div>

        <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[10px] font-bold uppercase text-slate-400">
            Punto de Equilibrio Promedio
          </span>
          {analisis.puntoEquilibrioMensualPesos !== null ? (
            <>
              <p className="text-xl font-black text-slate-900">
                {formatCurrency(analisis.puntoEquilibrioMensualPesos)}{' '}
                <span className="text-xs font-semibold text-slate-400">/ mes</span>
              </p>
              <p className="text-[11px] text-slate-500">
                ≈ <strong>{analisis.puntoEquilibrioMensualUnidades}</strong> prendas/mes · Anual:{' '}
                <strong>{formatCurrency(analisis.puntoEquilibrioAnualPesos || 0)}</strong>
              </p>
            </>
          ) : (
            <p className="text-xs text-slate-500 pt-1">
              Registra ventas con costos de prenda para calcular el punto de equilibrio automáticamente.
            </p>
          )}
        </div>

        <div
          className={`p-4 rounded-3xl border shadow-sm space-y-1 ${
            analisis.utilidadNetaYtd >= 0
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-rose-50 border-rose-200'
          }`}
        >
          <span
            className={`text-[10px] font-bold uppercase ${
              analisis.utilidadNetaYtd >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            Utilidad Neta a la Fecha ({analisis.mesesTranscurridos}/12 meses)
          </span>
          <p
            className={`text-xl font-black ${
              analisis.utilidadNetaYtd >= 0 ? 'text-emerald-900' : 'text-rose-900'
            }`}
          >
            {formatCurrency(analisis.utilidadNetaYtd)}
          </p>
          <p className="text-[11px] text-slate-600">
            Meta 12 meses: <strong>{formatCurrency(analisis.utilidadNetaAnio)}</strong> · Equilibrio año:{' '}
            <strong>{analisis.avanceEquilibrioAnualPct}%</strong>
          </p>
        </div>
      </div>

      {/* Resumen de fuentes adicionales incluidas (Confección, Gastos Operativos Caja y Mermas) */}
      {(analisis.ingresosPedidosAnio > 0 ||
        analisis.gastosCajaOperativosAnio > 0 ||
        analisis.gastosCajaExcluidosAnio > 0 ||
        analisis.perdidasMermaAnio > 0) && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-700">
          <span className="font-black text-slate-900 uppercase text-[10px] tracking-wider">
            Incluido en el cálculo real:
          </span>
          <span>
            Encargos Confección:{' '}
            <strong className="text-indigo-700">{formatCurrency(analisis.ingresosPedidosAnio)}</strong>
          </span>
          <span>
            Gastos Operativos Caja:{' '}
            <strong className="text-rose-700">-{formatCurrency(analisis.gastosCajaOperativosAnio)}</strong>
          </span>
          <span>
            Pérdidas / Mermas:{' '}
            <strong className="text-rose-700">-{formatCurrency(analisis.perdidasMermaAnio)}</strong>
          </span>
          {analisis.gastosCajaExcluidosAnio > 0 && (
            <span className="px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-semibold">
              Salidas caja no duplicadas (insumos/fijos/retiros):{' '}
              <strong>{formatCurrency(analisis.gastosCajaExcluidosAnio)}</strong>
            </span>
          )}
        </div>
      )}

      {/* Aviso si hay pedidos de confección sin costo estimado */}
      {analisis.pedidosSinCostoCount > 0 && (
        <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-start gap-2.5 text-xs text-indigo-900">
          <AlertTriangle className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <div>
            <strong>
              {analisis.pedidosSinCostoCount}{' '}
              {analisis.pedidosSinCostoCount === 1
                ? 'pedido de confección sin costo estimado'
                : 'pedidos de confección sin costo estimado'}
              :
            </strong>{' '}
            Suman <strong>{formatCurrency(analisis.pedidosSinCostoIngresos)}</strong> en ingresos que aún no aportan contribución marginal. Asígnales su costo en el Dashboard de <strong>Costos</strong> o en <strong>Confección</strong>.
          </div>
        </div>
      )}

      {/* Alerta si falta cobertura de costos en ventas */}
      {analisis.ingresosTotalesAnio > 0 && analisis.coberturaCostosPct < 95 && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-2.5 text-xs text-amber-900">
          <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Nota de precisión ({analisis.coberturaCostosPct}% cubierto):</strong> En {anioSeleccionado}, el{' '}
            <strong>{100 - analisis.coberturaCostosPct}%</strong> de tus ingresos provienen de prendas que aún no tenían costo unitario asignado al momento de venderse. A medida que completes las <strong>Fichas Técnicas</strong> y costos de reventa, el Margen de Contribución y la Utilidad Neta serán 100% exactos.
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 2. GASTOS FIJOS DEL TALLER EN CASA + SIMULADOR            */}
      {/* ========================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Lista y CRUD de Gastos Fijos */}
        <div className="lg:col-span-7 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Home className="w-4 h-4 text-indigo-600" />
                <span>Gastos Fijos Prorrateados (Casa-Taller)</span>
              </h4>
              <p className="text-[11px] text-slate-500">
                Asigna solo el % que corresponde al espacio del taller (ej. 25%–35% del arriendo y luz).
              </p>
            </div>
            <button
              onClick={openNewGasto}
              className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Agregar Gasto</span>
            </button>
          </div>

          {gastosFijos.length === 0 ? (
            <div className="p-6 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl text-xs text-slate-500 space-y-1">
              <p className="font-bold text-slate-700">Aún no has registrado gastos fijos del taller.</p>
              <p>Agrega el porcentaje del arriendo, energía, internet o mantenimiento de máquinas.</p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-100 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
                  <tr>
                    <th className="py-2 px-3">Concepto</th>
                    <th className="py-2 px-3 text-right">Recibo Casa</th>
                    <th className="py-2 px-3 text-center">% Taller</th>
                    <th className="py-2 px-3 text-right">Mensual Taller</th>
                    <th className="py-2 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gastosFijos.map((g) => (
                    <tr key={g.id} className={!g.activo ? 'opacity-50 bg-slate-50' : 'hover:bg-slate-50'}>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{g.concepto}</div>
                        <div className="text-[10px] text-slate-500">
                          {CATEGORIA_GASTO_LABELS[g.categoria]} · {g.frecuencia}
                          {(g.vigente_desde || g.vigente_hasta) && (
                            <span className="ml-1 text-indigo-700 font-semibold">
                              · Vigencia: {g.vigente_desde || 'inicio'} → {g.vigente_hasta || 'hoy'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-600">
                        {formatCurrency(g.monto_total_hogar)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-bold text-[10px]">
                          {g.porcentaje_taller}%
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-black text-slate-900">
                        {formatCurrency(g.monto_mensual_equivalente)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => handleToggleGastoActivo(g)}
                            title={g.activo ? 'Pausar gasto' : 'Reactivar gasto'}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                              g.activo
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {g.activo ? 'Activo' : 'Pausado'}
                          </button>
                          <button
                            onClick={() => openEditGasto(g)}
                            className="p-1 text-slate-400 hover:text-indigo-700"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteGasto(g)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Simulador ¿Cuántas prendas necesito vender? */}
        <div className="lg:col-span-5 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div>
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Calculator className="w-4 h-4 text-emerald-600" />
              <span>Simulador de Equilibrio por Prenda</span>
            </h4>
            <p className="text-[11px] text-slate-500">
              Calcula cuántas unidades de una prenda específica cubren todos los gastos fijos del taller.
            </p>
          </div>

          {variantesConCosto.length === 0 ? (
            <div className="p-4 bg-slate-50 rounded-2xl text-xs text-slate-500 text-center">
              Aún no hay prendas con costo unitario registrado. Crea una Ficha Técnica o ingresa el costo de tus prendas de reventa.
            </div>
          ) : (
            <div className="space-y-3">
              <select
                value={simSeleccion?.variante.id || ''}
                onChange={(e) => setSimVarianteId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
              >
                {variantesConCosto.map((item) => (
                  <option key={item.variante.id} value={item.variante.id}>
                    {item.producto.nombre} ({item.variante.talla}) — {item.producto.colegios?.nombre || 'General'}
                  </option>
                ))}
              </select>

              {simSeleccion && (
                <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center border-b border-slate-700/80 pb-3">
                    <div>
                      <span className="block text-[10px] text-slate-400">Precio Venta</span>
                      <span className="text-xs font-black">
                        {formatCurrency(simSeleccion.variante.precio)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400">
                        {simSeleccion.fuenteCosto === 'ficha' ? 'Ficha BOM (Hoy)' : 'Costo Bodega'}
                      </span>
                      <span className="text-xs font-black text-amber-300">
                        {formatCurrency(simSeleccion.costo)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400">Margen (MCU)</span>
                      <span
                        className={`text-xs font-black ${
                          simSeleccion.mcu > 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatCurrency(simSeleccion.mcu)} ({simSeleccion.pct}%)
                      </span>
                    </div>
                  </div>

                  {analisis.gastoFijoMensual <= 0 ? (
                    <p className="text-[11px] text-slate-300 text-center">
                      Agrega al menos un gasto fijo a la izquierda para calcular las unidades necesarias.
                    </p>
                  ) : simSeleccion.mcu <= 0 ? (
                    <p className="text-[11px] text-rose-300 text-center font-bold">
                      Esta prenda no deja margen de contribución positivo (costo ≥ precio).
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 text-center">
                      <div className="bg-white/10 p-2.5 rounded-xl">
                        <span className="block text-[10px] text-indigo-200 uppercase font-bold">
                          Meta Mensual
                        </span>
                        <span className="text-lg font-black">
                          {Math.ceil(analisis.gastoFijoMensual / simSeleccion.mcu)} und.
                        </span>
                        <span className="block text-[10px] text-slate-300">para empatar el mes</span>
                      </div>
                      <div className="bg-white/10 p-2.5 rounded-xl">
                        <span className="block text-[10px] text-indigo-200 uppercase font-bold">
                          Meta Anual
                        </span>
                        <span className="text-lg font-black">
                          {Math.ceil(analisis.gastoFijoAnual / simSeleccion.mcu)} und.
                        </span>
                        <span className="block text-[10px] text-slate-300">para empatar el año</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* 3. ESTACIONALIDAD MES A MES (ENFÁSIS ENE-MAY VS DIC)      */}
      {/* ========================================================= */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-600" />
              <span>Comparativo Estacional Mes a Mes ({anioSeleccionado})</span>
            </h4>
            <p className="text-[11px] text-slate-500">
              Visualiza cómo la contribución marginal de los meses pico (Ene–May) cubre los gastos fijos de los meses flojos y construye la utilidad neta anual.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[10px] font-bold">
            <span className="flex items-center gap-1 text-indigo-700">
              <span className="w-2.5 h-2.5 rounded-sm bg-indigo-500 inline-block" /> Contribución Marginal
            </span>
            <span className="flex items-center gap-1 text-rose-700">
              <span className="w-2.5 h-0.5 bg-rose-500 inline-block" /> Gasto Fijo Mensual
            </span>
          </div>
        </div>

        {/* Gráfico simple de barras por mes */}
        {!loading && (
          <div className="relative pt-4 pb-2 px-2 bg-slate-50/70 border border-slate-100 rounded-2xl overflow-x-auto">
            <div className="min-w-[600px] grid grid-cols-12 gap-2 items-end h-40">
              {analisis.meses.map((m) => {
                const heightPct = Math.max(
                  2,
                  Math.round((Math.max(0, m.contribucionMarginal) / maxBarValue) * 100)
                );
                const gfPct = Math.round((m.gastoFijoMensual / maxBarValue) * 100);
                const superaEquilibrio = m.contribucionMarginal >= m.gastoFijoMensual;

                return (
                  <div key={m.mesIndex} className="flex flex-col items-center h-full justify-end gap-1 group relative">
                    <div className="w-full flex-1 flex items-end justify-center relative">
                      {m.gastoFijoMensual > 0 && (
                        <div
                          style={{ bottom: `${Math.min(100, gfPct)}%` }}
                          className="absolute left-0 right-0 border-t-2 border-dashed border-rose-400/70 pointer-events-none"
                        />
                      )}
                      <div
                        style={{ height: `${heightPct}%` }}
                        title={`${m.mesNombre}: Contribución ${formatCurrency(m.contribucionMarginal)} | Gasto Fijo ${formatCurrency(m.gastoFijoMensual)} | Neto ${formatCurrency(m.utilidadNeta)}`}
                        className={`w-7 sm:w-8 rounded-t-lg transition-all ${
                          m.contribucionMarginal === 0
                            ? 'bg-slate-200'
                            : superaEquilibrio
                            ? 'bg-emerald-500 hover:bg-emerald-600'
                            : 'bg-indigo-400 hover:bg-indigo-500'
                        }`}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-bold ${
                        m.esTemporadaAlta ? 'text-indigo-700' : 'text-slate-500'
                      }`}
                    >
                      {m.mesCorto}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tabla detallada 12 meses */}
        <div className="overflow-x-auto border border-slate-100 rounded-2xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
              <tr>
                <th className="py-2.5 px-3">Mes</th>
                <th className="py-2.5 px-3 text-center">Und.</th>
                <th className="py-2.5 px-3 text-right">Ventas Netas</th>
                <th className="py-2.5 px-3 text-right">Costo Variable</th>
                <th className="py-2.5 px-3 text-right">Contribución</th>
                <th className="py-2.5 px-3 text-right">Caja / Merma</th>
                <th className="py-2.5 px-3 text-right">Gastos Fijos</th>
                <th className="py-2.5 px-3 text-right">Utilidad Neta</th>
                <th className="py-2.5 px-3 text-right">Acumulado YTD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analisis.meses.map((m) => (
                <tr key={m.mesIndex} className={m.esMesFuturo ? 'bg-slate-50/60 opacity-60' : 'hover:bg-slate-50'}>
                  <td className="py-2 px-3">
                    <span className="font-bold text-slate-900">{m.mesNombre}</span>
                    {m.esTemporadaAlta && (
                      <span className="ml-1.5 text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                        Pico
                      </span>
                    )}
                    {m.esMesFuturo && (
                      <span className="ml-1 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                        Futuro
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-center text-slate-600 font-semibold">
                    {m.unidadesVendidas}
                  </td>
                  <td className="py-2 px-3 text-right font-semibold text-slate-800">
                    {formatCurrency(m.ingresosNetos)}
                  </td>
                  <td className="py-2 px-3 text-right text-slate-600">
                    {formatCurrency(m.costoVariable)}
                  </td>
                  <td className="py-2 px-3 text-right font-bold text-indigo-700">
                    {formatCurrency(m.contribucionMarginal)}
                  </td>
                  <td className="py-2 px-3 text-right text-amber-700">
                    {m.gastosCajaOperativos + m.perdidasMerma > 0
                      ? `-${formatCurrency(m.gastosCajaOperativos + m.perdidasMerma)}`
                      : '—'}
                  </td>
                  <td className="py-2 px-3 text-right text-rose-700">
                    {formatCurrency(m.gastoFijoMensual)}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-black ${
                      m.esMesFuturo
                        ? 'text-slate-400'
                        : m.utilidadNeta >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                    }`}
                  >
                    {m.esMesFuturo ? '—' : formatCurrency(m.utilidadNeta)}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-black ${
                      m.esMesFuturo
                        ? 'text-slate-400'
                        : m.acumuladoNetoAnual >= 0
                          ? 'text-emerald-800'
                          : 'text-amber-700'
                    }`}
                  >
                    {m.esMesFuturo ? '—' : formatCurrency(m.acumuladoNetoAnual)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ========================================================= */}
      {/* MODAL CREAR / EDITAR GASTO FIJO                           */}
      {/* ========================================================= */}
      {showGastoModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveGasto}
            className="bg-white w-full max-w-lg rounded-3xl shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-slate-900">
                {editingGasto ? 'Editar Gasto Fijo' : 'Nuevo Gasto Fijo del Taller'}
              </h4>
              <button
                type="button"
                onClick={() => setShowGastoModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                  Concepto *
                </label>
                <input
                  type="text"
                  required
                  value={gastoConcepto}
                  onChange={(e) => setGastoConcepto(e.target.value)}
                  placeholder="Ej. Arriendo casa-taller, Energía eléctrica, Internet, Revisión fileteadora"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Categoría
                  </label>
                  <select
                    value={gastoCategoria}
                    onChange={(e) => setGastoCategoria(e.target.value as CategoriaGastoFijo)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  >
                    {Object.entries(CATEGORIA_GASTO_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Frecuencia de pago
                  </label>
                  <select
                    value={gastoFrecuencia}
                    onChange={(e) => setGastoFrecuencia(e.target.value as FrecuenciaGastoFijo)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  >
                    {Object.entries(FRECUENCIA_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Valor Total Recibo / Pago ($) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    required
                    value={gastoTotalHogar}
                    onChange={(e) => setGastoTotalHogar(e.target.value)}
                    placeholder="Ej. 1200000"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    % Asignado al Taller *
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    required
                    value={gastoPctTaller}
                    onChange={(e) => setGastoPctTaller(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-slate-900"
                  />
                </div>
              </div>

              {/* Asistente contextual: depreciación de maquinaria o m² para prorratear casa vs taller */}
              {gastoCategoria === 'depreciacion' ? (
                <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-2xl space-y-2">
                  <p className="text-[10px] font-black text-amber-900 uppercase">
                    Asistente de Depreciación de Maquinaria
                  </p>
                  <div className="grid grid-cols-3 gap-2 items-end">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                        Valor compra ($)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="50000"
                        value={valorMaquina}
                        onChange={(e) => setValorMaquina(e.target.value)}
                        placeholder="Ej. 3000000"
                        className="w-full px-2 py-1.5 bg-white border border-amber-200 rounded-lg text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                        Vida útil (años)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="30"
                        step="0.5"
                        value={vidaUtilAnios}
                        onChange={(e) => setVidaUtilAnios(e.target.value)}
                        placeholder="Ej. 5"
                        className="w-full px-2 py-1.5 bg-white border border-amber-200 rounded-lg text-xs font-bold"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const val = parseFloat(valorMaquina) || 0;
                        const anios = parseFloat(vidaUtilAnios) || 0;
                        if (val > 0 && anios > 0) {
                          const cuotaMensual = Math.round(val / (anios * 12));
                          setGastoTotalHogar(String(cuotaMensual));
                          setGastoPctTaller('100');
                          setGastoFrecuencia('mensual');
                        }
                      }}
                      className="py-1.5 px-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[10px] font-bold leading-tight"
                    >
                      Calcular cuota mensual
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-2">
                  <p className="text-[10px] font-black text-indigo-900 uppercase">
                    Asistente opcional por metros cuadrados (m²)
                  </p>
                  <div className="grid grid-cols-3 gap-2 items-end">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                        m² del Taller
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={m2Taller}
                        onChange={(e) => setM2Taller(e.target.value)}
                        placeholder="Ej. 18"
                        className="w-full px-2 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                        m² totales Casa
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={m2Casa}
                        onChange={(e) => setM2Casa(e.target.value)}
                        placeholder="Ej. 75"
                        className="w-full px-2 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-bold"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const t = parseFloat(m2Taller) || 0;
                        const c = parseFloat(m2Casa) || 0;
                        if (t > 0 && c >= t) {
                          setGastoPctTaller(String(Math.round((t / c) * 1000) / 10));
                        }
                      }}
                      className="py-1.5 px-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-bold"
                    >
                      Aplicar %
                    </button>
                  </div>
                </div>
              )}

              {/* Vigencia opcional para no alterar reportes de años anteriores */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    Vigente desde (Opcional)
                  </label>
                  <input
                    type="date"
                    value={gastoVigenteDesde}
                    onChange={(e) => setGastoVigenteDesde(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    Vigente hasta (Opcional)
                  </label>
                  <input
                    type="date"
                    value={gastoVigenteHasta}
                    onChange={(e) => setGastoVigenteHasta(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                  />
                </div>
              </div>

              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-900">
                  Costo fijo mensual cargado al negocio:
                </span>
                <span className="text-base font-black text-emerald-900">
                  {formatCurrency(calcModalPreview.montoMensualEquivalente)}
                </span>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowGastoModal(false)}
                className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingGasto}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black"
              >
                {savingGasto ? 'Guardando...' : editingGasto ? 'Actualizar Gasto' : 'Guardar Gasto'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
