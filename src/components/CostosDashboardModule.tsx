'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Calculator,
  Calendar,
  Layers,
  Scale,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Download,
  RefreshCw,
  Search,
  Scissors,
  Package,
  DollarSign,
  Wallet,
  UserCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  Colegio,
  ConfiguracionNegocio,
  FichaTecnica,
  GastoFijo,
  LoteInventario,
  MovimientoCaja,
  PedidoConfeccion,
  PrendaRevision,
  Producto,
  Variante,
  Venta,
} from '@/lib/types';
import { formatCurrency, formatDate, sortVariantes } from '@/lib/formatters';
import { exportToCsv } from '@/lib/exportCsv';
import { useAuth } from '@/lib/authContext';
import {
  calcularMetasDiariasEstacionales,
  calcularPuntoEquilibrioPesos,
  calcularRentabilidadAnual,
  isMissingTableError,
} from '@/lib/costingHelper';
import { CosteoProductosModule } from './CosteoProductosModule';
import { FinanzasRentabilidadModule } from './FinanzasRentabilidadModule';

interface CostosDashboardModuleProps {
  config: ConfiguracionNegocio | null;
  onRefreshData?: () => void;
}

const SUELDO_DUENO_PRESETS = [0, 1500000, 2000000, 2500000];
const PESO_ALTA_OPTIONS = [60, 70, 75, 80];

export const CostosDashboardModule: React.FC<CostosDashboardModuleProps> = ({
  config,
  onRefreshData,
}) => {
  const { isAdmin } = useAuth();
  const currentYear = new Date().getFullYear();

  const [activeTab, setActiveTab] = useState<'resumen' | 'fichas' | 'gastos'>('resumen');
  const [anioSeleccionado, setAnioSeleccionado] = useState<number>(currentYear);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [colegios, setColegios] = useState<Colegio[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [fichas, setFichas] = useState<FichaTecnica[]>([]);
  const [gastosFijos, setGastosFijos] = useState<GastoFijo[]>([]);
  const [ventasAnio, setVentasAnio] = useState<Venta[]>([]);
  const [pedidosAnio, setPedidosAnio] = useState<PedidoConfeccion[]>([]);
  const [movimientosCajaAnio, setMovimientosCajaAnio] = useState<MovimientoCaja[]>([]);
  const [prendasPerdidaAnio, setPrendasPerdidaAnio] = useState<PrendaRevision[]>([]);
  const [lotesSinCosto, setLotesSinCosto] = useState<LoteInventario[]>([]);

  // Simulador de Sueldo del Dueño y Punto de Equilibrio en Pesos
  const [sueldoDuenoSim, setSueldoDuenoSim] = useState<string>('0');
  const [utilidadMetaMensualSim, setUtilidadMetaMensualSim] = useState<string>('0');
  const [pesoTempAltaPct, setPesoTempAltaPct] = useState<number>(70);

  // Pedidos sin costo estimado (edición rápida inline)
  const [draftCostosPedidos, setDraftCostosPedidos] = useState<Record<string, string>>({});
  const [savingPedidoId, setSavingPedidoId] = useState<string | null>(null);
  const pedidosSinCostoRef = useRef<HTMLDivElement | null>(null);

  // Filtros y controles de la Matriz Maestra
  const [filtroColegio, setFiltroColegio] = useState<string>('todos');
  const [filtroOrigen, setFiltroOrigen] = useState<'todos' | 'confeccion_propia' | 'reventa'>('todos');
  const [searchMatriz, setSearchMatriz] = useState<string>('');
  const [soloAlertas, setSoloAlertas] = useState<boolean>(false);
  const [metaReventaPct, setMetaReventaPct] = useState<string>('40');
  const [simularCifMod, setSimularCifMod] = useState<boolean>(false);
  const [tasaCifModPct, setTasaCifModPct] = useState<string>('50');
  const matrizRef = useRef<HTMLDivElement | null>(null);

  const loadDashboardData = useCallback(
    async (options?: { silent?: boolean }) => {
      const isSilent = options?.silent ?? false;
      if (!isSilent) setLoading(true);
      else setRefreshing(true);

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

        const [
          colRes,
          prodRes,
          ficRes,
          gastosRes,
          ventasResRaw,
          pedidosRes,
          movCajaRes,
          perdidasRes,
          lotesCeroRes,
        ] = await Promise.all([
          supabase.from('colegios').select('*').order('nombre'),
          supabase
            .from('productos')
            .select('*, colegios(*), categorias(*), variantes(*)')
            .order('nombre'),
          supabase
            .from('fichas_tecnicas')
            .select('*, ficha_tecnica_items(*)')
            .order('updated_at', { ascending: false }),
          supabase.from('gastos_fijos').select('*').order('created_at', { ascending: true }),
          buildVentasQuery(true),
          supabase
            .from('pedidos_confeccion')
            .select('*')
            .gte('created_at', startIso)
            .lt('created_at', endIso)
            .order('created_at', { ascending: false })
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
            .from('lotes_inventario')
            .select('id, variante_id, codigo_lote, cantidad_disponible, costo_unitario')
            .gt('cantidad_disponible', 0)
            .eq('costo_unitario', 0),
        ]);

        if (colRes.data) setColegios(colRes.data as Colegio[]);
        if (prodRes.data) {
          const sorted = (prodRes.data as Producto[]).map((p) => ({
            ...p,
            variantes: sortVariantes(p.variantes),
          }));
          setProductos(sorted);
        }
        setFichas(!ficRes.error && ficRes.data ? (ficRes.data as FichaTecnica[]) : []);
        setGastosFijos(
          !gastosRes.error && gastosRes.data && !isMissingTableError(gastosRes.error)
            ? (gastosRes.data as GastoFijo[])
            : []
        );

        let ventasRes: any = ventasResRaw;
        if (ventasRes.error && ventasRes.error.message?.includes('ajustes_venta')) {
          ventasRes = await buildVentasQuery(false);
        }
        setVentasAnio(ventasRes.data ? (ventasRes.data as Venta[]) : []);

        setPedidosAnio(
          !pedidosRes.error && pedidosRes.data ? (pedidosRes.data as PedidoConfeccion[]) : []
        );
        setMovimientosCajaAnio(
          !movCajaRes.error && movCajaRes.data ? (movCajaRes.data as MovimientoCaja[]) : []
        );
        setPrendasPerdidaAnio(
          !perdidasRes.error && perdidasRes.data ? (perdidasRes.data as PrendaRevision[]) : []
        );
        setLotesSinCosto(
          !lotesCeroRes.error && lotesCeroRes.data && !isMissingTableError(lotesCeroRes.error)
            ? (lotesCeroRes.data as LoteInventario[])
            : []
        );
      } catch (err) {
        console.error('Error cargando Dashboard de Costos:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [anioSeleccionado]
  );

  useEffect(() => {
    if (isAdmin) {
      loadDashboardData();
    }
  }, [isAdmin, loadDashboardData]);

  const fichasMap = useMemo(() => {
    const map = new Map<string, FichaTecnica>();
    for (const f of fichas) {
      map.set(f.variante_id, f);
    }
    return map;
  }, [fichas]);

  const analisis = useMemo(() => {
    return calcularRentabilidadAnual({
      anio: anioSeleccionado,
      ventas: ventasAnio,
      productos,
      gastosFijos,
      fichasMap,
      pedidos: pedidosAnio,
      movimientosCaja: movimientosCajaAnio,
      prendasPerdida: prendasPerdidaAnio,
    });
  }, [
    anioSeleccionado,
    ventasAnio,
    productos,
    gastosFijos,
    fichasMap,
    pedidosAnio,
    movimientosCajaAnio,
    prendasPerdidaAnio,
  ]);

  // Pedidos activos sin costo_estimado en el año seleccionado
  const pedidosSinCosto = useMemo(() => {
    return pedidosAnio.filter(
      (p) => p.estado !== 'anulado' && (Number(p.costo_estimado) || 0) <= 0
    );
  }, [pedidosAnio]);

  const handleGuardarCostoPedido = async (pedido: PedidoConfeccion) => {
    const raw = draftCostosPedidos[pedido.id];
    const costo = Math.round(Number(raw));
    if (isNaN(costo) || costo <= 0) {
      alert('Ingresa un costo estimado válido mayor a $0.');
      return;
    }

    setSavingPedidoId(pedido.id);
    try {
      const { error } = await supabase
        .from('pedidos_confeccion')
        .update({ costo_estimado: costo })
        .eq('id', pedido.id);
      if (error) throw error;

      setDraftCostosPedidos((prev) => {
        const next = { ...prev };
        delete next[pedido.id];
        return next;
      });
      await loadDashboardData({ silent: true });
    } catch (err: any) {
      alert('Error guardando costo del pedido: ' + err.message);
    } finally {
      setSavingPedidoId(null);
    }
  };

  // Matriz Maestra de Costeo basada en Margen de Contribución real vs. Meta
  // (Sin cuota fija plana por unidad, sin reparto circular por precio, sin minutos;
  // simulación opcional de CIF de taller proporcional a MOD a destajo SOLO para confección propia)
  const { matrizFilas, tallasSinFichaCount, alertasMargenCount, margenPromedioCatalogoPct } = useMemo(() => {
    const metaRevNum = Math.max(5, parseFloat(metaReventaPct) || 40);
    const tasaCifNum = Math.max(0, parseFloat(tasaCifModPct) || 0);

    const filas: {
      producto: Producto;
      variante: Variante;
      esReventa: boolean;
      tieneFicha: boolean;
      cvu: number;
      fuenteCvu: 'ficha' | 'bodega' | 'sin_costo';
      modUnit: number;
      margenContribucionUnit: number;
      margenContribucionPct: number;
      metaMargenPct: number;
      cifTallerSim: number;
      costoProdSim: number;
      estado: 'optimo' | 'bajo_meta' | 'bajo_costo' | 'sin_costo';
    }[] = [];

    let sinFicha = 0;
    let alertas = 0;
    let sumaMargenesPct = 0;
    let conteoMargenes = 0;

    for (const p of productos) {
      if (p.activo === false) continue;
      const esReventa = p.tipo_origen === 'reventa';
      for (const v of p.variantes || []) {
        const ficha = !esReventa ? fichasMap.get(v.id) : undefined;
        const tieneFicha = Boolean(ficha);
        if (!esReventa && !tieneFicha) sinFicha += 1;

        const costoFicha = Number(ficha?.costo_variable_total) || 0;
        const costoBodega = Number(v.costo_unitario) || 0;
        const cvu = costoFicha > 0 ? costoFicha : costoBodega;
        const fuenteCvu: 'ficha' | 'bodega' | 'sin_costo' =
          costoFicha > 0 ? 'ficha' : costoBodega > 0 ? 'bodega' : 'sin_costo';

        const modUnit = !esReventa ? Number(ficha?.costo_mano_obra) || 0 : 0;
        const precio = Number(v.precio) || 0;
        const mcu = cvu > 0 ? precio - cvu : 0;
        const mcuPct = cvu > 0 && precio > 0 ? Math.round((mcu / precio) * 100) : 0;

        if (cvu > 0 && precio > 0) {
          sumaMargenesPct += (mcu / precio) * 100;
          conteoMargenes += 1;
        }

        const metaMargenPct = !esReventa
          ? Number(ficha?.margen_objetivo_pct) || 40
          : metaRevNum;

        const cifTallerSim =
          !esReventa && modUnit > 0 ? Math.round(modUnit * (tasaCifNum / 100)) : 0;
        const costoProdSim = cvu > 0 ? cvu + cifTallerSim : 0;

        let estado: 'optimo' | 'bajo_meta' | 'bajo_costo' | 'sin_costo' = 'sin_costo';
        if (cvu <= 0) {
          estado = 'sin_costo';
        } else if (mcu <= 0) {
          estado = 'bajo_costo';
          alertas += 1;
        } else if (mcuPct < metaMargenPct) {
          estado = 'bajo_meta';
          alertas += 1;
        } else {
          estado = 'optimo';
        }

        filas.push({
          producto: p,
          variante: v,
          esReventa,
          tieneFicha,
          cvu,
          fuenteCvu,
          modUnit,
          margenContribucionUnit: mcu,
          margenContribucionPct: mcuPct,
          metaMargenPct,
          cifTallerSim,
          costoProdSim,
          estado,
        });
      }
    }

    const avgCatalogo =
      conteoMargenes > 0 ? Math.round((sumaMargenesPct / conteoMargenes) * 10) / 10 : 0;

    return {
      matrizFilas: filas,
      tallasSinFichaCount: sinFicha,
      alertasMargenCount: alertas,
      margenPromedioCatalogoPct: avgCatalogo,
    };
  }, [productos, fichasMap, metaReventaPct, tasaCifModPct]);

  // Margen base (%) para Punto de Equilibrio en Pesos
  const { margenBasePct, margenBaseLabel } = useMemo(() => {
    if (analisis.ingresosConCostoAnio > 0 && analisis.razonMargenContribucion > 0) {
      return {
        margenBasePct: Math.round(analisis.razonMargenContribucion * 1000) / 10,
        margenBaseLabel: 'Margen real de ventas',
      };
    }
    return {
      margenBasePct: margenPromedioCatalogoPct,
      margenBaseLabel: 'Margen promedio del catálogo',
    };
  }, [analisis.ingresosConCostoAnio, analisis.razonMargenContribucion, margenPromedioCatalogoPct]);

  // Simulador de Sueldo del Dueño + Punto de Equilibrio en Pesos ($)
  const simuladorEquilibrio = useMemo(() => {
    const fijosMensualBase = analisis.gastoFijoMensual;
    const fijosAnualBase = analisis.gastoFijoAnual;
    const sueldoMensual = Math.max(0, parseFloat(sueldoDuenoSim) || 0);
    const utilidadMetaMensual = Math.max(0, parseFloat(utilidadMetaMensualSim) || 0);

    const totalCubrirMensual = fijosMensualBase + sueldoMensual + utilidadMetaMensual;
    const totalCubrirAnual = fijosAnualBase + (sueldoMensual + utilidadMetaMensual) * 12;

    const peMensualPesos = calcularPuntoEquilibrioPesos(totalCubrirMensual, margenBasePct);
    const peAnualPesos = calcularPuntoEquilibrioPesos(totalCubrirAnual, margenBasePct);
    const peBaseAnualPesos = calcularPuntoEquilibrioPesos(fijosAnualBase, margenBasePct);

    const metasDiarias = calcularMetasDiariasEstacionales({
      ventaAnualMeta: peAnualPesos || 0,
      pesoTemporadaAltaPct: pesoTempAltaPct,
      diasLaboralesMes: 26,
    });

    return {
      fijosMensualBase,
      fijosAnualBase,
      sueldoMensual,
      utilidadMetaMensual,
      totalCubrirMensual,
      totalCubrirAnual,
      peMensualPesos,
      peAnualPesos,
      peBaseAnualPesos,
      metasDiarias,
    };
  }, [
    analisis.gastoFijoMensual,
    analisis.gastoFijoAnual,
    sueldoDuenoSim,
    utilidadMetaMensualSim,
    margenBasePct,
    pesoTempAltaPct,
  ]);

  const matrizFiltrada = useMemo(() => {
    const q = searchMatriz.toLowerCase().trim();
    return matrizFilas.filter((f) => {
      if (filtroColegio !== 'todos' && f.producto.colegio_id !== filtroColegio) return false;
      if (filtroOrigen === 'confeccion_propia' && f.esReventa) return false;
      if (filtroOrigen === 'reventa' && !f.esReventa) return false;
      if (soloAlertas && f.estado === 'optimo') return false;
      if (q) {
        const match =
          f.producto.nombre.toLowerCase().includes(q) ||
          (f.producto.colegios?.nombre || '').toLowerCase().includes(q) ||
          f.variante.talla.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [matrizFilas, filtroColegio, filtroOrigen, soloAlertas, searchMatriz]);

  // Datos para la barra visual de estructura de costos
  const estructuraCostos = useMemo(() => {
    const base = Math.max(analisis.ingresosTotalesAnio, 0);
    const cv = Math.max(0, analisis.costoVariableAnio);
    const gf = Math.max(0, analisis.gastoFijoYtd);
    const cajaMerma = Math.max(0, analisis.gastosCajaOperativosAnio + analisis.perdidasMermaAnio);
    const utilidadPos = Math.max(0, analisis.utilidadNetaYtd);
    const denom = Math.max(base, cv + gf + cajaMerma + utilidadPos, 1);

    const pct = (val: number) => Math.round((val / denom) * 1000) / 10;

    return {
      cv,
      gf,
      cajaMerma,
      utilidad: analisis.utilidadNetaYtd,
      cvPct: pct(cv),
      gfPct: pct(gf),
      cajaMermaPct: pct(cajaMerma),
      utilidadPct: pct(utilidadPos),
    };
  }, [analisis]);

  const handleExportarMatriz = () => {
    const headers = [
      'Colegio',
      'Prenda',
      'Talla',
      'Origen',
      'Precio POS',
      'CVU',
      'Fuente CVU',
      'MOD Destajo',
      'Margen Contribucion ($)',
      'Margen Contribucion (%)',
      'Meta Margen (%)',
      ...(simularCifMod ? ['CIF Taller Sim s/MOD ($)', 'Costo Prod Est ($)'] : []),
      'Estado',
    ];

    exportToCsv(
      `matriz_costos_${anioSeleccionado}_${new Date().toISOString().slice(0, 10)}`,
      headers,
      matrizFiltrada.map((f) => [
        f.producto.colegios?.nombre || 'General',
        f.producto.nombre,
        f.variante.talla,
        f.esReventa ? 'Reventa' : 'Confección Propia',
        f.variante.precio,
        f.cvu,
        f.fuenteCvu === 'ficha' ? 'Ficha BOM' : f.fuenteCvu === 'bodega' ? 'Costo Bodega' : 'Sin costo',
        f.modUnit,
        f.margenContribucionUnit,
        f.margenContribucionPct,
        f.metaMargenPct,
        ...(simularCifMod ? [f.cifTallerSim, f.costoProdSim] : []),
        f.estado === 'optimo'
          ? 'Óptimo'
          : f.estado === 'bajo_meta'
          ? 'Bajo meta'
          : f.estado === 'bajo_costo'
          ? 'Bajo costo'
          : 'Sin costo',
      ])
    );
  };

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-white rounded-3xl border border-rose-200 shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center shadow-inner">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h3 className="text-lg font-bold text-slate-900">Acceso Restringido</h3>
        <p className="text-xs text-slate-500">
          El Centro y Dashboard de Costos solo puede ser visualizado por el Administrador.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8 space-y-6">
      {/* Encabezado Principal */}
      <div className="bg-slate-900 text-white p-6 rounded-3xl shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Calculator className="w-6 h-6 text-emerald-400" />
            <h2 className="text-xl font-black tracking-wide">Centro & Dashboard de Costos</h2>
            <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">
              Costeo Variable & Punto de Equilibrio
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Evalúa el margen real de cada uniforme y accesorio (sin castigar reventa), tus gastos fijos y el punto de equilibrio en pesos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-800/80 px-2.5 py-1.5 rounded-xl border border-slate-700/80">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={anioSeleccionado}
              onChange={(e) => setAnioSeleccionado(Number(e.target.value))}
              className="bg-transparent text-xs font-black text-white focus:outline-none"
            >
              {[currentYear, currentYear - 1, currentYear - 2].map((y) => (
                <option key={y} value={y} className="text-slate-900">
                  Año {y}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => loadDashboardData({ silent: true })}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 transition-colors"
            title="Recargar datos de costos"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>

          <div className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-2xl border border-slate-700/80 overflow-x-auto">
            {[
              { id: 'resumen', label: 'Dashboard', icon: TrendingUp },
              { id: 'fichas', label: 'Fichas & Insumos', icon: Layers },
              { id: 'gastos', label: 'Gastos Fijos & Equilibrio', icon: Scale },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* SUB-PESTAÑA 1: DASHBOARD UNIFICADO DE COSTOS              */}
      {/* ========================================================= */}
      {activeTab === 'resumen' && (
        <div className="space-y-6">
          {/* Bloque: Punto de Equilibrio en Pesos & Simulador de Sueldo del Dueño */}
          <div className="bg-white p-5 rounded-3xl border border-indigo-200/80 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="space-y-1 max-w-xl">
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-indigo-600" />
                  <span>Punto de Equilibrio en Pesos & Simulador de Sueldo del Dueño</span>
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  No necesitas adivinar cuántas prendas vendes al año ni castigar accesorios de reventa (como medias de $2.000). Cualquier mezcla de uniformes y medias que alcance esta meta en <strong>pesos ($)</strong> cubre el 100% de tus gastos fijos y el sueldo simulado.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold">
                    {margenBaseLabel}: {margenBasePct}%
                  </span>
                  <span className="text-slate-500">
                    Fijos registrados: <strong>{formatCurrency(simuladorEquilibrio.fijosMensualBase)}/mes</strong> ({formatCurrency(simuladorEquilibrio.fijosAnualBase)}/año)
                  </span>
                </div>
              </div>

              {/* Controles de simulación */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200 shrink-0 lg:min-w-[460px]">
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase text-slate-600">
                    Sueldo dueño / mes ($)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100000"
                    value={sueldoDuenoSim}
                    onChange={(e) => setSueldoDuenoSim(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-black text-slate-900"
                  />
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {SUELDO_DUENO_PRESETS.map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setSueldoDuenoSim(String(val))}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold border transition-colors ${
                          Number(sueldoDuenoSim) === val
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-indigo-50'
                        }`}
                      >
                        {val === 0 ? '$0' : `$${val / 1000000}M`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase text-slate-600">
                    Utilidad extra / mes ($)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100000"
                    value={utilidadMetaMensualSim}
                    onChange={(e) => setUtilidadMetaMensualSim(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-black text-slate-900"
                  />
                  <p className="text-[9px] text-slate-500">Para reinvertir / ahorrar</p>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase text-slate-600">
                    Peso Temp. Alta (Ene–May)
                  </label>
                  <select
                    value={pesoTempAltaPct}
                    onChange={(e) => setPesoTempAltaPct(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-black text-slate-900"
                  >
                    {PESO_ALTA_OPTIONS.map((pct) => (
                      <option key={pct} value={pct}>
                        {pct}% Alta / {100 - pct}% Baja
                      </option>
                    ))}
                  </select>
                  <p className="text-[9px] text-slate-500">Base 26 días lab./mes</p>
                </div>
              </div>
            </div>

            {/* Resultados del Equilibrio en Pesos */}
            {simuladorEquilibrio.peAnualPesos === null ? (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900">
                Registra gastos fijos y al menos una prenda con costo y precio para calcular tu Punto de Equilibrio en pesos.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200">
                  <span className="text-[10px] font-bold uppercase text-indigo-700">
                    Equilibrio Mensual Promedio
                  </span>
                  <p className="text-lg font-black text-indigo-950 mt-0.5">
                    {formatCurrency(simuladorEquilibrio.peMensualPesos || 0)}
                  </p>
                  <p className="text-[10px] text-indigo-800/80">
                    Para cubrir {formatCurrency(simuladorEquilibrio.totalCubrirMensual)}/mes
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-900 text-white">
                  <span className="text-[10px] font-bold uppercase text-slate-300">
                    Meta de Ventas Anual ($)
                  </span>
                  <p className="text-lg font-black mt-0.5">
                    {formatCurrency(simuladorEquilibrio.peAnualPesos)}
                  </p>
                  <p className="text-[10px] text-slate-300">
                    {(simuladorEquilibrio.sueldoMensual > 0 || simuladorEquilibrio.utilidadMetaMensual > 0) &&
                    simuladorEquilibrio.peBaseAnualPesos
                      ? `Solo fijos: ${formatCurrency(simuladorEquilibrio.peBaseAnualPesos)}/año`
                      : `Cubre ${formatCurrency(simuladorEquilibrio.totalCubrirAnual)}/año`}
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-bold uppercase text-emerald-700">
                    Temp. Alta (Ene–May · {simuladorEquilibrio.metasDiarias.pesoAlta}%)
                  </span>
                  <p className="text-lg font-black text-emerald-950 mt-0.5">
                    {formatCurrency(simuladorEquilibrio.metasDiarias.ventaDiariaAlta)}
                    <span className="text-xs font-semibold text-emerald-700"> / día</span>
                  </p>
                  <p className="text-[10px] text-emerald-800">
                    {formatCurrency(simuladorEquilibrio.metasDiarias.ventaMensualAlta)} / mes
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
                  <span className="text-[10px] font-bold uppercase text-amber-800">
                    Temp. Baja (Jun–Dic · {simuladorEquilibrio.metasDiarias.pesoBaja}%)
                  </span>
                  <p className="text-lg font-black text-amber-950 mt-0.5">
                    {formatCurrency(simuladorEquilibrio.metasDiarias.ventaDiariaBaja)}
                    <span className="text-xs font-semibold text-amber-700"> / día</span>
                  </p>
                  <p className="text-[10px] text-amber-800">
                    {formatCurrency(simuladorEquilibrio.metasDiarias.ventaMensualBaja)} / mes
                  </p>
                </div>
              </div>
            )}
          </div>

          {loading ? (
            <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center text-xs text-slate-500">
              Consolidando costos, inventario, ventas y gastos fijos del año {anioSeleccionado}...
            </div>
          ) : (
            <>
              {/* 5 Tarjetas KPI Ejecutivas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm space-y-1">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Ventas Netas ({anioSeleccionado})
                  </span>
                  <p className="text-xl font-black text-slate-900">
                    {formatCurrency(analisis.ingresosTotalesAnio)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {analisis.unidadesTotalesAnio} und. · Cobertura costo:{' '}
                    <strong>{analisis.coberturaCostosPct}%</strong>
                  </p>
                </div>

                <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm space-y-1">
                  <span className="text-[10px] font-bold uppercase text-indigo-600">
                    Costo Variable Total
                  </span>
                  <p className="text-xl font-black text-indigo-900">
                    {formatCurrency(analisis.costoVariableAnio)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {analisis.ingresosConCostoAnio > 0
                      ? `${Math.round((analisis.costoVariableAnio / analisis.ingresosConCostoAnio) * 100)}% sobre ventas con costo`
                      : 'Sin costos registrados'}
                  </p>
                </div>

                <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm space-y-1">
                  <span className="text-[10px] font-bold uppercase text-rose-600">
                    Gastos Fijos Taller
                  </span>
                  <p className="text-xl font-black text-rose-800">
                    {formatCurrency(analisis.gastoFijoYtd)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    YTD ({analisis.mesesTranscurridos}m) · Anual:{' '}
                    <strong>{formatCurrency(analisis.gastoFijoAnual)}</strong>
                  </p>
                </div>

                <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm space-y-1">
                  <span className="text-[10px] font-bold uppercase text-amber-700 flex items-center gap-1">
                    <Wallet className="w-3 h-3" /> Caja Op. + Mermas
                  </span>
                  <p className="text-xl font-black text-amber-800">
                    {formatCurrency(
                      analisis.gastosCajaOperativosAnio + analisis.perdidasMermaAnio
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Caja: {formatCurrency(analisis.gastosCajaOperativosAnio)} · Merma:{' '}
                    {formatCurrency(analisis.perdidasMermaAnio)}
                  </p>
                  {analisis.gastosCajaExcluidosAnio > 0 && (
                    <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-bold">
                      {formatCurrency(analisis.gastosCajaExcluidosAnio)} excluidos (no duplican)
                    </span>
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
                    Utilidad Neta Real (YTD)
                  </span>
                  <p
                    className={`text-xl font-black ${
                      analisis.utilidadNetaYtd >= 0 ? 'text-emerald-900' : 'text-rose-900'
                    }`}
                  >
                    {formatCurrency(analisis.utilidadNetaYtd)}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Equilibrio anual: <strong>{analisis.avanceEquilibrioAnualPct}%</strong>
                  </p>
                </div>
              </div>

              {/* Barra Visual de Estructura de Costos */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-slate-900">
                      Estructura de Costos (¿A dónde van tus ventas en {anioSeleccionado}?)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Proporción acumulada YTD entre costo variable de prendas, gastos fijos del taller, salidas operativas/mermas y utilidad neta.
                    </p>
                  </div>
                  <span className="text-xs font-bold text-slate-600">
                    Contribución marginal:{' '}
                    <strong className="text-indigo-700">{formatCurrency(analisis.contribucionTotalAnio)}</strong>
                  </span>
                </div>

                <div className="w-full h-5 rounded-full overflow-hidden bg-slate-100 flex">
                  {estructuraCostos.cvPct > 0 && (
                    <div
                      style={{ width: `${estructuraCostos.cvPct}%` }}
                      className="bg-indigo-500 h-full"
                      title={`Costo Variable: ${estructuraCostos.cvPct}%`}
                    />
                  )}
                  {estructuraCostos.gfPct > 0 && (
                    <div
                      style={{ width: `${estructuraCostos.gfPct}%` }}
                      className="bg-rose-500 h-full"
                      title={`Gastos Fijos YTD: ${estructuraCostos.gfPct}%`}
                    />
                  )}
                  {estructuraCostos.cajaMermaPct > 0 && (
                    <div
                      style={{ width: `${estructuraCostos.cajaMermaPct}%` }}
                      className="bg-amber-400 h-full"
                      title={`Caja Operativa + Mermas: ${estructuraCostos.cajaMermaPct}%`}
                    />
                  )}
                  {estructuraCostos.utilidadPct > 0 && (
                    <div
                      style={{ width: `${estructuraCostos.utilidadPct}%` }}
                      className="bg-emerald-500 h-full"
                      title={`Utilidad Neta YTD: ${estructuraCostos.utilidadPct}%`}
                    />
                  )}
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-1">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-sm bg-indigo-500 shrink-0" />
                    <div>
                      <p className="font-bold text-slate-800">
                        Costo Variable ({estructuraCostos.cvPct}%)
                      </p>
                      <p className="text-[11px] text-slate-500">{formatCurrency(estructuraCostos.cv)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-sm bg-rose-500 shrink-0" />
                    <div>
                      <p className="font-bold text-slate-800">
                        Gastos Fijos YTD ({estructuraCostos.gfPct}%)
                      </p>
                      <p className="text-[11px] text-slate-500">{formatCurrency(estructuraCostos.gf)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-sm bg-amber-400 shrink-0" />
                    <div>
                      <p className="font-bold text-slate-800">
                        Caja Op. + Mermas ({estructuraCostos.cajaMermaPct}%)
                      </p>
                      <p className="text-[11px] text-slate-500">{formatCurrency(estructuraCostos.cajaMerma)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-sm bg-emerald-500 shrink-0" />
                    <div>
                      <p
                        className={`font-bold ${
                          estructuraCostos.utilidad >= 0 ? 'text-emerald-800' : 'text-rose-700'
                        }`}
                      >
                        Utilidad Neta ({estructuraCostos.utilidad >= 0 ? `${estructuraCostos.utilidadPct}%` : 'Déficit'})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatCurrency(estructuraCostos.utilidad)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Semáforo de Auditoría de Costos (4 tarjetas accionables) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('fichas')}
                  className={`text-left p-4 rounded-2xl border transition-all hover:shadow-md ${
                    tallasSinFichaCount > 0
                      ? 'bg-amber-50 border-amber-200 hover:border-amber-400'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <Scissors
                      className={`w-4 h-4 ${
                        tallasSinFichaCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    />
                    <span className="text-lg font-black text-slate-900">{tallasSinFichaCount}</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900">Tallas sin Ficha Técnica</p>
                  <p className="text-[10px] text-slate-600 mt-0.5">
                    {tallasSinFichaCount > 0
                      ? 'Clic para completar recetas BOM →'
                      : 'Todas las tallas de confección tienen ficha.'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('fichas')}
                  className={`text-left p-4 rounded-2xl border transition-all hover:shadow-md ${
                    lotesSinCosto.length > 0
                      ? 'bg-amber-50 border-amber-200 hover:border-amber-400'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <Package
                      className={`w-4 h-4 ${
                        lotesSinCosto.length > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    />
                    <span className="text-lg font-black text-slate-900">{lotesSinCosto.length}</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900">Lotes Activos en $0</p>
                  <p className="text-[10px] text-slate-600 mt-0.5">
                    {lotesSinCosto.length > 0
                      ? 'Clic para asignar costo desde ficha →'
                      : 'No hay lotes activos sin costo.'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => pedidosSinCostoRef.current?.scrollIntoView({ behavior: 'smooth' })}
                  className={`text-left p-4 rounded-2xl border transition-all hover:shadow-md ${
                    pedidosSinCosto.length > 0
                      ? 'bg-rose-50 border-rose-200 hover:border-rose-400'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <DollarSign
                      className={`w-4 h-4 ${
                        pedidosSinCosto.length > 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    />
                    <span className="text-lg font-black text-slate-900">{pedidosSinCosto.length}</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900">Pedidos sin Costo Estimado</p>
                  <p className="text-[10px] text-slate-600 mt-0.5">
                    {pedidosSinCosto.length > 0
                      ? `${formatCurrency(analisis.pedidosSinCostoIngresos)} en ingresos · Clic para asignar ↓`
                      : 'Todos los encargos tienen costo.'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSoloAlertas(true);
                    matrizRef.current?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className={`text-left p-4 rounded-2xl border transition-all hover:shadow-md ${
                    alertasMargenCount > 0
                      ? 'bg-amber-50 border-amber-200 hover:border-amber-400'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    {alertasMargenCount > 0 ? (
                      <AlertTriangle className="w-4 h-4 text-amber-700" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    )}
                    <span className="text-lg font-black text-slate-900">{alertasMargenCount}</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900">Margen Contribución Bajo Meta</p>
                  <p className="text-[10px] text-slate-600 mt-0.5">
                    {alertasMargenCount > 0
                      ? 'Clic para revisar en la matriz ↓'
                      : 'Todas las prendas cumplen su meta.'}
                  </p>
                </button>
              </div>

              {/* Panel Inline: Pedidos de Confección sin Costo */}
              {pedidosSinCosto.length > 0 && (
                <div
                  ref={pedidosSinCostoRef}
                  className="bg-white p-5 rounded-3xl border border-rose-200 shadow-sm space-y-3"
                >
                  <div>
                    <h3 className="text-sm font-black text-rose-900 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                      <span>
                        Pedidos de Confección sin Costo Estimado ({pedidosSinCosto.length})
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      Estos encargos suman <strong>{formatCurrency(analisis.pedidosSinCostoIngresos)}</strong> en ventas pero no aportan contribución marginal hasta asignarles su costo estimado.
                    </p>
                  </div>

                  <div className="overflow-x-auto border border-slate-100 rounded-2xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
                        <tr>
                          <th className="py-2 px-3">Fecha</th>
                          <th className="py-2 px-3">Cliente</th>
                          <th className="py-2 px-3">Prenda / Medidas</th>
                          <th className="py-2 px-3 text-right">Total Pedido</th>
                          <th className="py-2 px-3 text-right w-48">Costo Estimado ($)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pedidosSinCosto.map((ped) => (
                          <tr key={ped.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                              {formatDate(ped.created_at)}
                            </td>
                            <td className="py-2 px-3 font-bold text-slate-900">
                              {ped.cliente_nombre}
                            </td>
                            <td className="py-2 px-3 text-slate-700">
                              {ped.descripcion_prenda}{' '}
                              <span className="text-slate-400">({ped.talla_o_medidas})</span>
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-slate-900">
                              {formatCurrency(ped.total)}
                            </td>
                            <td className="py-2 px-3">
                              <div className="flex items-center justify-end gap-1.5">
                                <input
                                  type="number"
                                  min="0"
                                  step="500"
                                  placeholder="Ej. 25000"
                                  value={draftCostosPedidos[ped.id] ?? ''}
                                  onChange={(e) =>
                                    setDraftCostosPedidos((prev) => ({
                                      ...prev,
                                      [ped.id]: e.target.value,
                                    }))
                                  }
                                  className="w-24 px-2 py-1 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 text-right"
                                />
                                <button
                                  type="button"
                                  disabled={savingPedidoId === ped.id}
                                  onClick={() => handleGuardarCostoPedido(ped)}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-[11px] font-bold"
                                >
                                  {savingPedidoId === ped.id ? '...' : 'Guardar'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Matriz Maestra de Costeo (Margen de Contribución Real vs. Meta) */}
              <div
                ref={matrizRef}
                className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-900">
                      Matriz Maestra de Costeo por Prenda y Talla (Margen de Contribución Real)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Confección propia se evalúa contra el margen objetivo de su Ficha Técnica; Reventa (ej. medias) contra el umbral configurable sin cargar costos de taller.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportarMatriz}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold self-start sm:self-auto"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exportar Matriz (CSV)</span>
                  </button>
                </div>

                {/* Filtros */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <select
                    value={filtroColegio}
                    onChange={(e) => setFiltroColegio(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                  >
                    <option value="todos">Todos los colegios</option>
                    {colegios.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>

                  <select
                    value={filtroOrigen}
                    onChange={(e) => setFiltroOrigen(e.target.value as any)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                  >
                    <option value="todos">Todos los orígenes</option>
                    <option value="confeccion_propia">Confección Propia</option>
                    <option value="reventa">Reventa</option>
                  </select>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchMatriz}
                      onChange={(e) => setSearchMatriz(e.target.value)}
                      placeholder="Buscar prenda o talla..."
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setSoloAlertas((v) => !v)}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                      soloAlertas
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {soloAlertas ? '✓ Mostrando solo alertas' : 'Solo bajo meta / sin costo'}
                  </button>
                </div>

                {/* Controles de Meta Reventa + Simulación opcional CIF Taller s/MOD */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                    <label className="font-bold text-slate-700">Meta margen Reventa:</label>
                    <input
                      type="number"
                      min="5"
                      max="90"
                      value={metaReventaPct}
                      onChange={(e) => setMetaReventaPct(e.target.value)}
                      className="w-16 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-black text-slate-900 text-center"
                    />
                    <span className="text-slate-500">%</span>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="inline-flex items-center gap-2 font-bold text-indigo-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={simularCifMod}
                        onChange={(e) => setSimularCifMod(e.target.checked)}
                        className="rounded text-indigo-600"
                      />
                      <span>Simular CIF Taller s/MOD (solo Confección)</span>
                    </label>
                    {simularCifMod && (
                      <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-lg border border-indigo-200">
                        <span className="text-[11px] font-semibold text-indigo-800">Tasa sobre MOD:</span>
                        <input
                          type="number"
                          min="0"
                          max="300"
                          step="5"
                          value={tasaCifModPct}
                          onChange={(e) => setTasaCifModPct(e.target.value)}
                          className="w-16 px-1.5 py-0.5 border border-indigo-200 rounded text-xs font-black text-slate-900 text-center"
                        />
                        <span className="text-[11px] font-bold text-indigo-800">%</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Tabla */}
                <div className="overflow-x-auto border border-slate-100 rounded-2xl max-h-[520px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase sticky top-0 z-10">
                      <tr>
                        <th className="py-2.5 px-3">Prenda / Colegio / Talla</th>
                        <th className="py-2.5 px-3 text-center">Origen</th>
                        <th className="py-2.5 px-3 text-right">Precio POS</th>
                        <th className="py-2.5 px-3 text-right">CVU</th>
                        <th className="py-2.5 px-3 text-right">MOD (Destajo)</th>
                        <th className="py-2.5 px-3 text-right">Margen Contrib.</th>
                        <th className="py-2.5 px-3 text-center">Meta</th>
                        {simularCifMod && (
                          <>
                            <th className="py-2.5 px-3 text-right">+ CIF Taller (s/MOD)</th>
                            <th className="py-2.5 px-3 text-right">Costo Prod. Est.</th>
                          </>
                        )}
                        <th className="py-2.5 px-3 text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {matrizFiltrada.length === 0 ? (
                        <tr>
                          <td colSpan={simularCifMod ? 10 : 8} className="py-8 text-center text-slate-500">
                            No hay prendas/tallas que coincidan con los filtros seleccionados.
                          </td>
                        </tr>
                      ) : (
                        matrizFiltrada.map((f) => (
                          <tr key={f.variante.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-slate-900">{f.producto.nombre}</div>
                              <div className="text-[10px] text-slate-500">
                                {f.producto.colegios?.nombre || 'General'} ·{' '}
                                <strong className="text-slate-700">{f.variante.talla}</strong>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                                  f.esReventa
                                    ? 'bg-purple-50 text-purple-700'
                                    : 'bg-indigo-50 text-indigo-700'
                                }`}
                              >
                                {f.esReventa ? 'Reventa' : 'Confección'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-slate-900 whitespace-nowrap">
                              {formatCurrency(f.variante.precio)}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {f.cvu > 0 ? (
                                <div>
                                  <span className="font-semibold text-slate-800">
                                    {formatCurrency(f.cvu)}
                                  </span>
                                  <span className="block text-[9px] font-bold text-slate-400 uppercase">
                                    {f.fuenteCvu === 'ficha' ? 'Ficha BOM' : 'Bodega'}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-400 italic">$ 0</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {f.esReventa ? (
                                <span className="text-slate-400 text-[11px]">N/A</span>
                              ) : f.modUnit > 0 ? (
                                <span className="font-semibold text-slate-700">
                                  {formatCurrency(f.modUnit)}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {f.cvu > 0 ? (
                                <span
                                  className={`font-black ${
                                    f.estado === 'optimo'
                                      ? 'text-emerald-700'
                                      : f.estado === 'bajo_meta'
                                      ? 'text-amber-700'
                                      : 'text-rose-600'
                                  }`}
                                >
                                  {formatCurrency(f.margenContribucionUnit)}{' '}
                                  <span className="text-[10px]">({f.margenContribucionPct}%)</span>
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                                {f.metaMargenPct}%
                              </span>
                            </td>
                            {simularCifMod && (
                              <>
                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                  {f.esReventa ? (
                                    <span className="text-slate-400 text-[11px]">$ 0 (Reventa)</span>
                                  ) : f.modUnit > 0 ? (
                                    <span className="font-semibold text-indigo-700">
                                      {formatCurrency(f.cifTallerSim)}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-bold text-slate-900 whitespace-nowrap">
                                  {f.cvu > 0 ? formatCurrency(f.costoProdSim) : '—'}
                                </td>
                              </>
                            )}
                            <td className="py-2.5 px-3 text-center">
                              {f.estado === 'optimo' && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                  Óptimo
                                </span>
                              )}
                              {f.estado === 'bajo_meta' && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                  Bajo meta
                                </span>
                              )}
                              {f.estado === 'bajo_costo' && (
                                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                                  Bajo costo
                                </span>
                              )}
                              {f.estado === 'sin_costo' && (
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                                  Sin costo
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-PESTAÑA 2: FICHAS TÉCNICAS & INSUMOS                  */}
      {/* ========================================================= */}
      {activeTab === 'fichas' && (
        <CosteoProductosModule
          productos={productos}
          colegios={colegios}
          onRefreshData={() => {
            loadDashboardData({ silent: true });
            onRefreshData?.();
          }}
        />
      )}

      {/* ========================================================= */}
      {/* SUB-PESTAÑA 3: GASTOS FIJOS & PUNTO DE EQUILIBRIO         */}
      {/* ========================================================= */}
      {activeTab === 'gastos' && <FinanzasRentabilidadModule productos={productos} />}
    </div>
  );
};
