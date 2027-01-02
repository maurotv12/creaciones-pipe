'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Target,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Plus,
  Trash2,
  Edit2,
  Save,
  Download,
  Package,
  Calendar,
  Receipt,
  X,
  Scissors,
  TrendingUp,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  Colegio,
  DetalleVentaLote,
  FichaTecnica,
  GastoFijo,
  GastoFijoEjecucion,
  LoteInventario,
  PresupuestoItemLote,
  PresupuestoMensual,
  Producto,
} from '@/lib/types';
import { formatCurrency, sortVariantes } from '@/lib/formatters';
import { exportToCsv } from '@/lib/exportCsv';
import {
  calcularPresupuestoAnual,
  esGastoFijoVigenteEnMes,
  isMissingTableError,
  ResultadoRentabilidadAnual,
} from '@/lib/costingHelper';

interface PresupuestoModuleProps {
  anio: number;
  productos: Producto[];
  colegios: Colegio[];
  fichasMap: Map<string, FichaTecnica>;
  lotesActivos: LoteInventario[];
  gastosFijos: GastoFijo[];
  gastosFijosEjecucion: GastoFijoEjecucion[];
  analisisReal: ResultadoRentabilidadAnual;
  margenCatalogoPct: number;
  onRefreshParent?: () => void;
}

const MESES_NOMBRES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const MESES_CORTOS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

const PESOS_ESTACIONALES = [0.16, 0.2, 0.14, 0.1, 0.1, 0.04, 0.04, 0.04, 0.04, 0.04, 0.05, 0.05];

function distribuirCantidadEnMeses(total: number, mesesIdx: number[], ponderado: boolean): { mes: number; cantidad: number }[] {
  const n = Math.max(0, Math.floor(total));
  if (n === 0 || mesesIdx.length === 0) return [];
  if (mesesIdx.length === 1) return [{ mes: mesesIdx[0], cantidad: n }];

  const pesos = ponderado
    ? mesesIdx.map((m) => PESOS_ESTACIONALES[m] || 1)
    : mesesIdx.map(() => 1);
  const sumaPesos = pesos.reduce((a, b) => a + b, 0) || 1;

  const asignados = mesesIdx.map((mes, i) => {
    const raw = (n * pesos[i]) / sumaPesos;
    return { mes, base: Math.floor(raw), frac: raw - Math.floor(raw) };
  });

  let restante = n - asignados.reduce((a, b) => a + b.base, 0);
  const ordenFrac = [...asignados].sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < ordenFrac.length && restante > 0; i += 1) {
    ordenFrac[i].base += 1;
    restante -= 1;
  }

  return asignados
    .filter((a) => a.base > 0)
    .map((a) => ({ mes: a.mes, cantidad: a.base }));
}

interface DraftGastoReal {
  montoTotalHogar: string;
  pctTaller: string;
  fechaPago: string;
  notas: string;
}

export const PresupuestoModule: React.FC<PresupuestoModuleProps> = ({
  anio,
  productos,
  colegios,
  fichasMap,
  lotesActivos,
  gastosFijos,
  gastosFijosEjecucion,
  analisisReal,
  margenCatalogoPct,
  onRefreshParent,
}) => {
  const [subVista, setSubVista] = useState<'mensual' | 'lotes' | 'gastos_reales'>('mensual');
  const [loading, setLoading] = useState(true);
  const [tablaFaltante, setTablaFaltante] = useState(false);

  const [presupuestosMensuales, setPresupuestosMensuales] = useState<PresupuestoMensual[]>([]);
  const [itemsLote, setItemsLote] = useState<PresupuestoItemLote[]>([]);
  const [ventasLoteAnio, setVentasLoteAnio] = useState<DetalleVentaLote[]>([]);
  const [ejecucionLocal, setEjecucionLocal] = useState<GastoFijoEjecucion[]>(gastosFijosEjecucion);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setEjecucionLocal(gastosFijosEjecucion);
  }, [gastosFijosEjecucion]);

  // --- Modal Metas del Año ---
  const [showMetasAnioModal, setShowMetasAnioModal] = useState(false);
  const [metaUtilidadAnio, setMetaUtilidadAnio] = useState('0');
  const [metaSueldoAnio, setMetaSueldoAnio] = useState('0');
  const [metaCajaAnio, setMetaCajaAnio] = useState('0');
  const [metaAlcance, setMetaAlcance] = useState<'todos' | 'alta' | 'baja'>('todos');
  const [savingMetas, setSavingMetas] = useState(false);

  // --- Modal Editar Mes ---
  const [editingMesIdx, setEditingMesIdx] = useState<number | null>(null);
  const [mesUtilidadObj, setMesUtilidadObj] = useState('0');
  const [mesSueldoDueno, setMesSueldoDueno] = useState('0');
  const [mesGastosCaja, setMesGastosCaja] = useState('0');
  const [mesIngresosExtra, setMesIngresosExtra] = useState('0');
  const [mesMargenExtra, setMesMargenExtra] = useState('45');
  const [mesNotas, setMesNotas] = useState('');
  const [savingMes, setSavingMes] = useState(false);

  // --- Sub-vista Lotes: Filtros & Edición ---
  const [filtroLoteColegio, setFiltroLoteColegio] = useState('todos');
  const [filtroLoteMes, setFiltroLoteMes] = useState<string>('todos');
  const [searchLoteItem, setSearchLoteItem] = useState('');
  const [draftCantidadesItem, setDraftCantidadesItem] = useState<Record<string, string>>({});

  // --- Modal Cargar Lotes Activos en Bodega ---
  const [showCargarLotesModal, setShowCargarLotesModal] = useState(false);
  const [cargarColegioId, setCargarColegioId] = useState('todos');
  const [cargarDistribucion, setCargarDistribucion] = useState<'alta' | 'anio' | 'mes'>('alta');
  const [cargarMesUnico, setCargarMesUnico] = useState<number>(0);
  const [cargandoLotes, setCargandoLotes] = useState(false);

  // --- Modal Agregar Producto / Lote Manual ---
  const [showAddItemModal, setShowAddItemModal] = useState(false);
  const [addProductoId, setAddProductoId] = useState('');
  const [addVarianteId, setAddVarianteId] = useState('');
  const [addLoteId, setAddLoteId] = useState<string>('__NUEVO__');
  const [addCantidad, setAddCantidad] = useState('10');
  const [addPrecio, setAddPrecio] = useState('0');
  const [addCosto, setAddCosto] = useState('0');
  const [addDistribucion, setAddDistribucion] = useState<'mes' | 'alta' | 'anio'>('mes');
  const [addMes, setAddMes] = useState<number>(new Date().getMonth());
  const [savingAddItem, setSavingAddItem] = useState(false);

  // --- Sub-vista Gastos Fijos Reales (Recibos) ---
  const [mesGastosSel, setMesGastosSel] = useState<number>(new Date().getMonth());
  const [draftGastosReales, setDraftGastosReales] = useState<Record<string, DraftGastoReal>>({});
  const [savingGastoId, setSavingGastoId] = useState<string | null>(null);
  const [savingTodosGastos, setSavingTodosGastos] = useState(false);

  const loadPresupuestoData = useCallback(
    async (options?: { silent?: boolean }) => {
      const isSilent = options?.silent ?? false;
      if (!isSilent) setLoading(true);
      setTablaFaltante(false);

      try {
        const startIso = new Date(anio, 0, 1).toISOString();
        const endIso = new Date(anio + 1, 0, 1).toISOString();

        const [pmRes, itemsRes, ejRes, detLotesRes] = await Promise.all([
          supabase
            .from('presupuestos_mensuales')
            .select('*')
            .eq('anio', anio)
            .order('mes', { ascending: true }),
          supabase
            .from('presupuesto_items_lote')
            .select('*')
            .eq('anio', anio)
            .order('mes', { ascending: true })
            .limit(5000),
          supabase
            .from('gastos_fijos_ejecucion')
            .select('*')
            .eq('anio', anio)
            .limit(2000),
          supabase
            .from('detalle_venta_lotes')
            .select('*')
            .gte('created_at', startIso)
            .lt('created_at', endIso)
            .limit(10000),
        ]);

        if (
          isMissingTableError(pmRes.error) ||
          isMissingTableError(itemsRes.error) ||
          isMissingTableError(ejRes.error)
        ) {
          setTablaFaltante(true);
          return;
        }

        setPresupuestosMensuales((pmRes.data as PresupuestoMensual[]) || []);
        setItemsLote((itemsRes.data as PresupuestoItemLote[]) || []);
        setEjecucionLocal((ejRes.data as GastoFijoEjecucion[]) || []);
        setVentasLoteAnio(
          !detLotesRes.error && detLotesRes.data ? (detLotesRes.data as DetalleVentaLote[]) : []
        );
      } catch (err) {
        console.error('Error cargando presupuesto:', err);
      } finally {
        if (!isSilent) setLoading(false);
      }
    },
    [anio]
  );

  useEffect(() => {
    loadPresupuestoData();
  }, [loadPresupuestoData]);

  // Mapas de consulta rápida
  const productoById = useMemo(() => {
    const m = new Map<string, Producto>();
    for (const p of productos) m.set(p.id, p);
    return m;
  }, [productos]);

  const loteById = useMemo(() => {
    const m = new Map<string, LoteInventario>();
    for (const l of lotesActivos) m.set(l.id, l);
    return m;
  }, [lotesActivos]);

  const vendidosRealesByLote = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of ventasLoteAnio) {
      if (!d.lote_id) continue;
      m.set(d.lote_id, (m.get(d.lote_id) || 0) + (Number(d.cantidad) || 0));
    }
    return m;
  }, [ventasLoteAnio]);

  // Consolidar presupuesto anual vs. real
  const presupuesto = useMemo(() => {
    return calcularPresupuestoAnual({
      anio,
      presupuestosMensuales,
      itemsLote,
      analisisReal,
      margenFallbackPct: margenCatalogoPct,
    });
  }, [anio, presupuestosMensuales, itemsLote, analisisReal, margenCatalogoPct]);

  // Detectar lotes que exceden el stock real disponible en bodega
  const excesoPorLote = useMemo(() => {
    const sumByLote = new Map<string, number>();
    for (const it of itemsLote) {
      if (!it.lote_id) continue;
      sumByLote.set(it.lote_id, (sumByLote.get(it.lote_id) || 0) + (Number(it.cantidad_presupuestada) || 0));
    }
    const excesos = new Map<string, { presupuestado: number; disponible: number; exceso: number }>();
    sumByLote.forEach((presup, loteId) => {
      const lote = loteById.get(loteId);
      const disp = lote ? Number(lote.cantidad_disponible) || 0 : 0;
      if (presup > disp) {
        excesos.set(loteId, { presupuestado: presup, disponible: disp, exceso: presup - disp });
      }
    });
    return excesos;
  }, [itemsLote, loteById]);

  // Helper para upsert manual (select + update/insert) compatible con /api/db
  const savePresupuestoMesRecord = async (mes: number, fields: Partial<PresupuestoMensual>) => {
    const existing = presupuestosMensuales.find((p) => p.anio === anio && p.mes === mes);
    const nowIso = new Date().toISOString();
    if (existing) {
      const { error } = await supabase
        .from('presupuestos_mensuales')
        .update({ ...fields, updated_at: nowIso })
        .eq('id', existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('presupuestos_mensuales').insert({
        anio,
        mes,
        utilidad_objetivo_mensual: fields.utilidad_objetivo_mensual ?? 0,
        sueldo_dueno_presupuestado: fields.sueldo_dueno_presupuestado ?? 0,
        gastos_caja_presupuestados: fields.gastos_caja_presupuestados ?? 0,
        ingresos_extra_presupuestados: fields.ingresos_extra_presupuestados ?? 0,
        margen_extra_pct: fields.margen_extra_pct ?? 45,
        notas: fields.notas ?? null,
        updated_at: nowIso,
      });
      if (error) throw error;
    }
  };

  // --- Handlers Metas del Año ---
  const handleGuardarMetasAnio = async (e: React.FormEvent) => {
    e.preventDefault();
    const util = Math.max(0, Math.round(parseFloat(metaUtilidadAnio) || 0));
    const sueldo = Math.max(0, Math.round(parseFloat(metaSueldoAnio) || 0));
    const caja = Math.max(0, Math.round(parseFloat(metaCajaAnio) || 0));
    const mesesTarget =
      metaAlcance === 'alta'
        ? [0, 1, 2, 3, 4]
        : metaAlcance === 'baja'
        ? [5, 6, 7, 8, 9, 10, 11]
        : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

    setSavingMetas(true);
    setFeedbackMsg(null);
    try {
      for (const m of mesesTarget) {
        await savePresupuestoMesRecord(m, {
          utilidad_objetivo_mensual: util,
          sueldo_dueno_presupuestado: sueldo,
          gastos_caja_presupuestados: caja,
        });
      }
      setShowMetasAnioModal(false);
      await loadPresupuestoData({ silent: true });
      setFeedbackMsg({
        type: 'ok',
        text: `Metas aplicadas a ${mesesTarget.length} mes(es) del año ${anio}.`,
      });
    } catch (err: any) {
      setFeedbackMsg({ type: 'err', text: 'Error guardando metas: ' + err.message });
    } finally {
      setSavingMetas(false);
    }
  };

  // --- Handlers Editar Mes ---
  const openEditMes = (mesIdx: number) => {
    const pm = presupuestosMensuales.find((p) => p.anio === anio && p.mes === mesIdx);
    setEditingMesIdx(mesIdx);
    setMesUtilidadObj(String(pm?.utilidad_objetivo_mensual ?? 0));
    setMesSueldoDueno(String(pm?.sueldo_dueno_presupuestado ?? 0));
    setMesGastosCaja(String(pm?.gastos_caja_presupuestados ?? 0));
    setMesIngresosExtra(String(pm?.ingresos_extra_presupuestados ?? 0));
    setMesMargenExtra(String(pm?.margen_extra_pct ?? 45));
    setMesNotas(pm?.notas || '');
  };

  const handleGuardarMes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingMesIdx === null) return;
    setSavingMes(true);
    setFeedbackMsg(null);
    try {
      await savePresupuestoMesRecord(editingMesIdx, {
        utilidad_objetivo_mensual: Math.max(0, Math.round(parseFloat(mesUtilidadObj) || 0)),
        sueldo_dueno_presupuestado: Math.max(0, Math.round(parseFloat(mesSueldoDueno) || 0)),
        gastos_caja_presupuestados: Math.max(0, Math.round(parseFloat(mesGastosCaja) || 0)),
        ingresos_extra_presupuestados: Math.max(0, Math.round(parseFloat(mesIngresosExtra) || 0)),
        margen_extra_pct: Math.min(100, Math.max(0, parseFloat(mesMargenExtra) || 45)),
        notas: mesNotas.trim() || null,
      });
      setEditingMesIdx(null);
      await loadPresupuestoData({ silent: true });
      setFeedbackMsg({
        type: 'ok',
        text: `Parámetros de ${MESES_NOMBRES[editingMesIdx]} actualizados.`,
      });
    } catch (err: any) {
      setFeedbackMsg({ type: 'err', text: 'Error guardando mes: ' + err.message });
    } finally {
      setSavingMes(false);
    }
  };

  // --- Handlers Planificador por Lotes ---
  const handleCargarLotesBodega = async () => {
    const lotesFiltrados = lotesActivos.filter((l) => {
      if ((Number(l.cantidad_disponible) || 0) <= 0) return false;
      const prod = productoById.get(l.producto_id);
      if (!prod || prod.activo === false) return false;
      if (cargarColegioId !== 'todos' && prod.colegio_id !== cargarColegioId) return false;
      return true;
    });

    if (lotesFiltrados.length === 0) {
      alert('No hay lotes activos en bodega para ese filtro.');
      return;
    }

    const existentesSet = new Set(itemsLote.filter((it) => it.lote_id).map((it) => it.lote_id!));
    const lotesNuevos = lotesFiltrados.filter((l) => !existentesSet.has(l.id));
    if (lotesNuevos.length === 0) {
      alert('Todos los lotes activos seleccionados ya están cargados en tu presupuesto.');
      return;
    }

    setCargandoLotes(true);
    setFeedbackMsg(null);
    try {
      const mesesTarget =
        cargarDistribucion === 'alta'
          ? [0, 1, 2, 3, 4]
          : cargarDistribucion === 'anio'
          ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
          : [cargarMesUnico];

      const rowsToInsert: Record<string, any>[] = [];
      for (const lote of lotesNuevos) {
        const prod = productoById.get(lote.producto_id);
        const variante = prod?.variantes?.find((v) => v.id === lote.variante_id);
        if (!prod || !variante) continue;

        const slices = distribuirCantidadEnMeses(
          Number(lote.cantidad_disponible) || 0,
          mesesTarget,
          cargarDistribucion !== 'mes'
        );

        for (const s of slices) {
          rowsToInsert.push({
            anio,
            mes: s.mes,
            producto_id: prod.id,
            variante_id: variante.id,
            lote_id: lote.id,
            codigo_lote: lote.codigo_lote,
            producto_nombre: prod.nombre,
            talla: variante.talla,
            cantidad_presupuestada: s.cantidad,
            precio_unitario_presup: Number(variante.precio) || 0,
            costo_unitario_presup: Number(lote.costo_unitario) || 0,
          });
        }
      }

      if (rowsToInsert.length > 0) {
        const { error } = await supabase.from('presupuesto_items_lote').insert(rowsToInsert);
        if (error) throw error;
      }

      setShowCargarLotesModal(false);
      await loadPresupuestoData({ silent: true });
      setFeedbackMsg({
        type: 'ok',
        text: `Se cargaron ${lotesNuevos.length} lote(s) (${rowsToInsert.length} líneas mensuales) usando su costo real en bodega.`,
      });
    } catch (err: any) {
      setFeedbackMsg({ type: 'err', text: 'Error cargando lotes: ' + err.message });
    } finally {
      setCargandoLotes(false);
    }
  };

  // Auto-selección en modal Agregar Producto / Lote
  const productosActivos = useMemo(
    () => productos.filter((p) => p.activo !== false),
    [productos]
  );

  const selectedAddProducto = useMemo(
    () => productosActivos.find((p) => p.id === addProductoId) || null,
    [productosActivos, addProductoId]
  );

  const variantesAddOrdenadas = useMemo(
    () => sortVariantes(selectedAddProducto?.variantes || []),
    [selectedAddProducto]
  );

  const lotesDeVarianteAdd = useMemo(
    () => lotesActivos.filter((l) => l.variante_id === addVarianteId),
    [lotesActivos, addVarianteId]
  );

  const handleOpenAddItem = () => {
    const firstProd = productosActivos[0];
    const firstVar = firstProd ? sortVariantes(firstProd.variantes || [])[0] : undefined;
    const lotesVar = firstVar ? lotesActivos.filter((l) => l.variante_id === firstVar.id) : [];
    const firstLote = lotesVar[0];
    const ficha = firstVar ? fichasMap.get(firstVar.id) : undefined;

    setAddProductoId(firstProd?.id || '');
    setAddVarianteId(firstVar?.id || '');
    setAddLoteId(firstLote ? firstLote.id : '__NUEVO__');
    setAddPrecio(String(firstVar?.precio ?? 0));
    setAddCosto(
      String(
        firstLote
          ? Number(firstLote.costo_unitario) || 0
          : Number(ficha?.costo_variable_total) || Number(firstVar?.costo_unitario) || 0
      )
    );
    setAddCantidad('10');
    setAddDistribucion('mes');
    setShowAddItemModal(true);
  };

  const handleAddSelectProducto = (prodId: string) => {
    setAddProductoId(prodId);
    const prod = productosActivos.find((p) => p.id === prodId);
    const firstVar = prod ? sortVariantes(prod.variantes || [])[0] : undefined;
    const lotesVar = firstVar ? lotesActivos.filter((l) => l.variante_id === firstVar.id) : [];
    const firstLote = lotesVar[0];
    const ficha = firstVar ? fichasMap.get(firstVar.id) : undefined;

    setAddVarianteId(firstVar?.id || '');
    setAddLoteId(firstLote ? firstLote.id : '__NUEVO__');
    setAddPrecio(String(firstVar?.precio ?? 0));
    setAddCosto(
      String(
        firstLote
          ? Number(firstLote.costo_unitario) || 0
          : Number(ficha?.costo_variable_total) || Number(firstVar?.costo_unitario) || 0
      )
    );
  };

  const handleAddSelectVariante = (varId: string) => {
    setAddVarianteId(varId);
    const variante = variantesAddOrdenadas.find((v) => v.id === varId);
    const lotesVar = lotesActivos.filter((l) => l.variante_id === varId);
    const firstLote = lotesVar[0];
    const ficha = fichasMap.get(varId);

    setAddLoteId(firstLote ? firstLote.id : '__NUEVO__');
    setAddPrecio(String(variante?.precio ?? 0));
    setAddCosto(
      String(
        firstLote
          ? Number(firstLote.costo_unitario) || 0
          : Number(ficha?.costo_variable_total) || Number(variante?.costo_unitario) || 0
      )
    );
  };

  const handleAddSelectLote = (val: string) => {
    setAddLoteId(val);
    const variante = variantesAddOrdenadas.find((v) => v.id === addVarianteId);
    if (val === '__NUEVO__') {
      const ficha = fichasMap.get(addVarianteId);
      setAddCosto(
        String(Number(ficha?.costo_variable_total) || Number(variante?.costo_unitario) || 0)
      );
    } else {
      const lote = lotesActivos.find((l) => l.id === val);
      setAddCosto(String(Number(lote?.costo_unitario) || 0));
    }
  };

  const handleGuardarAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const prod = selectedAddProducto;
    const variante = variantesAddOrdenadas.find((v) => v.id === addVarianteId);
    const cant = Math.floor(Number(addCantidad) || 0);
    if (!prod || !variante || cant <= 0) {
      alert('Selecciona una prenda, talla y una cantidad mayor a 0.');
      return;
    }

    const isNuevo = addLoteId === '__NUEVO__';
    const loteSel = !isNuevo ? lotesActivos.find((l) => l.id === addLoteId) : undefined;
    const mesesTarget =
      addDistribucion === 'alta'
        ? [0, 1, 2, 3, 4]
        : addDistribucion === 'anio'
        ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
        : [addMes];
    const slices = distribuirCantidadEnMeses(cant, mesesTarget, addDistribucion !== 'mes');

    setSavingAddItem(true);
    setFeedbackMsg(null);
    try {
      const rows = slices.map((s) => ({
        anio,
        mes: s.mes,
        producto_id: prod.id,
        variante_id: variante.id,
        lote_id: loteSel ? loteSel.id : null,
        codigo_lote: loteSel ? loteSel.codigo_lote : null,
        producto_nombre: prod.nombre,
        talla: variante.talla,
        cantidad_presupuestada: s.cantidad,
        precio_unitario_presup: Math.max(0, Number(addPrecio) || 0),
        costo_unitario_presup: Math.max(0, Number(addCosto) || 0),
      }));

      const { error } = await supabase.from('presupuesto_items_lote').insert(rows);
      if (error) throw error;

      setShowAddItemModal(false);
      await loadPresupuestoData({ silent: true });
      setFeedbackMsg({
        type: 'ok',
        text: `Agregado "${prod.nombre} (${variante.talla})" (${cant} und.) al presupuesto.`,
      });
    } catch (err: any) {
      setFeedbackMsg({ type: 'err', text: 'Error agregando línea: ' + err.message });
    } finally {
      setSavingAddItem(false);
    }
  };

  const handleActualizarCantidadItem = async (item: PresupuestoItemLote) => {
    const raw = draftCantidadesItem[item.id];
    if (raw === undefined) return;
    const nuevaCant = Math.max(0, Math.floor(Number(raw) || 0));
    if (nuevaCant === item.cantidad_presupuestada) return;

    const { error } = await supabase
      .from('presupuesto_items_lote')
      .update({ cantidad_presupuestada: nuevaCant, updated_at: new Date().toISOString() })
      .eq('id', item.id);
    if (error) {
      alert('Error actualizando cantidad: ' + error.message);
      return;
    }
    setDraftCantidadesItem((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    await loadPresupuestoData({ silent: true });
  };

  const handleDividirExcedenteANuevoLote = async (item: PresupuestoItemLote) => {
    if (!item.lote_id) return;
    const info = excesoPorLote.get(item.lote_id);
    if (!info || info.exceso <= 0) return;

    const pasarANuevo = Math.min(item.cantidad_presupuestada, info.exceso);
    const quedaEnLote = item.cantidad_presupuestada - pasarANuevo;
    const ficha = fichasMap.get(item.variante_id);
    const prod = productoById.get(item.producto_id);
    const variante = prod?.variantes?.find((v) => v.id === item.variante_id);
    const costoNuevo =
      Number(ficha?.costo_variable_total) ||
      Number(variante?.costo_unitario) ||
      Number(item.costo_unitario_presup) ||
      0;

    try {
      if (quedaEnLote > 0) {
        const { error: updErr } = await supabase
          .from('presupuesto_items_lote')
          .update({
            cantidad_presupuestada: quedaEnLote,
            updated_at: new Date().toISOString(),
          })
          .eq('id', item.id);
        if (updErr) throw updErr;
      } else {
        const { error: delErr } = await supabase
          .from('presupuesto_items_lote')
          .delete()
          .eq('id', item.id);
        if (delErr) throw delErr;
      }

      const { error: insErr } = await supabase.from('presupuesto_items_lote').insert({
        anio: item.anio,
        mes: item.mes,
        producto_id: item.producto_id,
        variante_id: item.variante_id,
        lote_id: null,
        codigo_lote: null,
        producto_nombre: item.producto_nombre,
        talla: item.talla,
        cantidad_presupuestada: pasarANuevo,
        precio_unitario_presup: item.precio_unitario_presup,
        costo_unitario_presup: costoNuevo,
      });
      if (insErr) throw insErr;

      await loadPresupuestoData({ silent: true });
      setFeedbackMsg({
        type: 'ok',
        text: `Excedente de ${pasarANuevo} und. pasado a "Nuevo Lote (Ficha HOY)" con costo ${formatCurrency(costoNuevo)}.`,
      });
    } catch (err: any) {
      alert('Error dividiendo excedente: ' + err.message);
    }
  };

  const handleEliminarItemLote = async (id: string) => {
    if (!confirm('¿Eliminar esta línea del presupuesto?')) return;
    const { error } = await supabase.from('presupuesto_items_lote').delete().eq('id', id);
    if (error) {
      alert('Error eliminando línea: ' + error.message);
      return;
    }
    await loadPresupuestoData({ silent: true });
  };

  const itemsLoteFiltrados = useMemo(() => {
    const q = searchLoteItem.toLowerCase().trim();
    return itemsLote.filter((it) => {
      if (filtroLoteMes !== 'todos' && String(it.mes) !== filtroLoteMes) return false;
      const prod = productoById.get(it.producto_id);
      if (filtroLoteColegio !== 'todos' && prod?.colegio_id !== filtroLoteColegio) return false;
      if (q) {
        const match =
          it.producto_nombre.toLowerCase().includes(q) ||
          it.talla.toLowerCase().includes(q) ||
          (it.codigo_lote || 'nuevo ficha').toLowerCase().includes(q) ||
          (prod?.colegios?.nombre || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [itemsLote, filtroLoteMes, filtroLoteColegio, searchLoteItem, productoById]);

  // --- Sub-vista 3: Gastos Fijos Reales (Recibos Públicos) ---
  const gastosVigentesMes = useMemo(
    () => gastosFijos.filter((g) => esGastoFijoVigenteEnMes(g, anio, mesGastosSel)),
    [gastosFijos, anio, mesGastosSel]
  );

  const ejecucionByGastoId = useMemo(() => {
    const m = new Map<string, GastoFijoEjecucion>();
    for (const ej of ejecucionLocal) {
      if (ej.anio === anio && ej.mes === mesGastosSel) {
        m.set(ej.gasto_fijo_id, ej);
      }
    }
    return m;
  }, [ejecucionLocal, anio, mesGastosSel]);

  const getDraftGasto = (g: GastoFijo): DraftGastoReal => {
    const key = `${g.id}__${mesGastosSel}`;
    if (draftGastosReales[key]) return draftGastosReales[key];
    const ej = ejecucionByGastoId.get(g.id);
    if (ej) {
      return {
        montoTotalHogar: String(ej.monto_total_hogar_real),
        pctTaller: String(ej.porcentaje_taller_real),
        fechaPago: ej.fecha_pago || '',
        notas: ej.notas || '',
      };
    }
    const baseMensualHogar =
      g.frecuencia === 'anual'
        ? Math.round(Number(g.monto_total_hogar) / 12)
        : g.frecuencia === 'bimestral'
        ? Math.round(Number(g.monto_total_hogar) / 2)
        : Number(g.monto_total_hogar) || 0;
    return {
      montoTotalHogar: String(baseMensualHogar),
      pctTaller: String(g.porcentaje_taller ?? 100),
      fechaPago: '',
      notas: '',
    };
  };

  const setDraftGastoField = (g: GastoFijo, patch: Partial<DraftGastoReal>) => {
    const key = `${g.id}__${mesGastosSel}`;
    const current = getDraftGasto(g);
    setDraftGastosReales((prev) => ({
      ...prev,
      [key]: { ...current, ...patch },
    }));
  };

  const persistGastoEjecucion = async (g: GastoFijo) => {
    const d = getDraftGasto(g);
    const totalHogar = Math.max(0, Math.round(parseFloat(d.montoTotalHogar) || 0));
    const pct = Math.min(100, Math.max(0, parseFloat(d.pctTaller) || 0));
    const montoRealTaller = Math.round(totalHogar * (pct / 100));
    const existing = ejecucionByGastoId.get(g.id);
    const payload = {
      gasto_fijo_id: g.id,
      anio,
      mes: mesGastosSel,
      monto_total_hogar_real: totalHogar,
      porcentaje_taller_real: pct,
      monto_real_taller: montoRealTaller,
      fecha_pago: d.fechaPago || null,
      notas: d.notas.trim() || null,
      updated_at: new Date().toISOString(),
    };

    if (existing) {
      const { error } = await supabase
        .from('gastos_fijos_ejecucion')
        .update(payload)
        .eq('id', existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('gastos_fijos_ejecucion').insert(payload);
      if (error) throw error;
    }
  };

  const handleGuardarGastoReal = async (g: GastoFijo) => {
    setSavingGastoId(g.id);
    setFeedbackMsg(null);
    try {
      await persistGastoEjecucion(g);
      await loadPresupuestoData({ silent: true });
      onRefreshParent?.();
      setFeedbackMsg({
        type: 'ok',
        text: `Recibo real de "${g.concepto}" guardado para ${MESES_NOMBRES[mesGastosSel]} ${anio}.`,
      });
    } catch (err: any) {
      setFeedbackMsg({ type: 'err', text: 'Error guardando recibo real: ' + err.message });
    } finally {
      setSavingGastoId(null);
    }
  };

  const handleGuardarTodosGastosMes = async () => {
    if (gastosVigentesMes.length === 0) return;
    setSavingTodosGastos(true);
    setFeedbackMsg(null);
    try {
      for (const g of gastosVigentesMes) {
        await persistGastoEjecucion(g);
      }
      await loadPresupuestoData({ silent: true });
      onRefreshParent?.();
      setFeedbackMsg({
        type: 'ok',
        text: `Se guardaron los ${gastosVigentesMes.length} gastos reales de ${MESES_NOMBRES[mesGastosSel]} ${anio}.`,
      });
    } catch (err: any) {
      setFeedbackMsg({ type: 'err', text: 'Error guardando gastos del mes: ' + err.message });
    } finally {
      setSavingTodosGastos(false);
    }
  };

  // --- Exportaciones CSV ---
  const exportarMensualCsv = () => {
    exportToCsv(
      `presupuesto_mensual_${anio}`,
      [
        'Mes',
        'Ventas Presupuestadas',
        'Ventas Reales',
        'Cumplimiento (%)',
        'CV Presupuestado',
        'CV Real',
        'Fijos Base Presup.',
        'Sueldo Dueno Presup.',
        'Caja Prov. Presup.',
        'Fijos Real',
        'Variacion Fijos',
        'Utilidad Esperada (Meta)',
        'Utilidad Neta Plan',
        'Utilidad Neta Real',
        'Equilibrio Presup. ($)',
        'Venta Meta c/Utilidad ($)',
      ],
      presupuesto.meses.map((m) => [
        m.mesNombre,
        m.ingresosTotalPresup,
        m.ingresosReal,
        m.cumplimientoVentasPct,
        m.costoTotalPresup,
        m.costoVariableReal,
        m.gastoFijoBasePresup,
        m.sueldoDuenoPresup,
        m.gastosCajaPresup,
        m.gastoFijoReal,
        m.variacionGastoFijo,
        m.utilidadObjetivo,
        m.utilidadNetaPresup,
        m.esMesFuturo ? '' : m.utilidadNetaReal,
        m.ventaEquilibrioPresup ?? '',
        m.ventaObjetivoConUtilidad ?? '',
      ])
    );
  };

  const exportarLotesCsv = () => {
    exportToCsv(
      `presupuesto_lotes_${anio}`,
      [
        'Mes',
        'Colegio',
        'Prenda',
        'Talla',
        'Lote',
        'Stock Bodega',
        'Und Presupuestadas',
        'Und Vendidas Real Lote',
        'Precio Presup.',
        'CVU Lote/Ficha',
        'Ingreso Presup.',
        'Costo Presup.',
        'Margen Contrib. Presup.',
      ],
      itemsLoteFiltrados.map((it) => {
        const prod = productoById.get(it.producto_id);
        const lote = it.lote_id ? loteById.get(it.lote_id) : undefined;
        const ing = it.cantidad_presupuestada * it.precio_unitario_presup;
        const cos = it.cantidad_presupuestada * it.costo_unitario_presup;
        return [
          MESES_NOMBRES[it.mes],
          prod?.colegios?.nombre || 'General',
          it.producto_nombre,
          it.talla,
          it.codigo_lote || 'Nuevo Lote (Ficha HOY)',
          lote ? lote.cantidad_disponible : 0,
          it.cantidad_presupuestada,
          it.lote_id ? vendidosRealesByLote.get(it.lote_id) || 0 : '',
          it.precio_unitario_presup,
          it.costo_unitario_presup,
          ing,
          cos,
          ing - cos,
        ];
      })
    );
  };

  const exportarGastosRealesCsv = () => {
    exportToCsv(
      `gastos_fijos_reales_${anio}_${MESES_NOMBRES[mesGastosSel]}`,
      ['Concepto', 'Categoria', 'Presup. Taller', 'Recibo Real Casa', '% Taller Real', 'Real Taller', 'Variacion', 'Fecha Pago', 'Notas'],
      gastosVigentesMes.map((g) => {
        const d = getDraftGasto(g);
        const realTaller = Math.round(
          (Math.max(0, parseFloat(d.montoTotalHogar) || 0) * Math.min(100, Math.max(0, parseFloat(d.pctTaller) || 0))) / 100
        );
        const presup = Number(g.monto_mensual_equivalente) || 0;
        return [
          g.concepto,
          g.categoria,
          presup,
          d.montoTotalHogar,
          d.pctTaller,
          realTaller,
          realTaller - presup,
          d.fechaPago,
          d.notas,
        ];
      })
    );
  };

  if (tablaFaltante) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-3xl p-6 space-y-3">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1.5 text-xs text-amber-900">
            <h3 className="text-sm font-black text-amber-950">
              Falta ejecutar la migración de Presupuesto en Supabase (Sección 27)
            </h3>
            <p>
              Aún no existen las tablas{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">presupuestos_mensuales</code>,{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">presupuesto_items_lote</code> o{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">gastos_fijos_ejecucion</code>.
            </p>
            <p>
              Ejecuta el bloque <strong>Sección 27</strong> de{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">supabase_schema.sql</code> en el SQL Editor de Supabase y luego presiona el botón.
            </p>
            <button
              onClick={() => loadPresupuestoData()}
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

  const maxBarPresup = Math.max(
    ...presupuesto.meses.map((m) => Math.max(m.ingresosTotalPresup, m.ingresosReal)),
    1
  );

  const totalesGastosMes = gastosVigentesMes.reduce(
    (acc, g) => {
      const d = getDraftGasto(g);
      const real = Math.round(
        (Math.max(0, parseFloat(d.montoTotalHogar) || 0) * Math.min(100, Math.max(0, parseFloat(d.pctTaller) || 0))) / 100
      );
      acc.presup += Number(g.monto_mensual_equivalente) || 0;
      acc.real += real;
      return acc;
    },
    { presup: 0, real: 0 }
  );

  const cubreEquilibrio = presupuesto.brechaVsEquilibrioAnio >= 0;
  const cubreUtilidadObj =
    presupuesto.utilidadObjetivoAnio <= 0 || presupuesto.brechaVsUtilidadObjetivoAnio >= 0;

  return (
    <div className="space-y-6">
      {/* Feedback banner */}
      {feedbackMsg && (
        <div
          className={`p-3 rounded-2xl text-xs font-bold border flex items-center justify-between gap-2 ${
            feedbackMsg.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{feedbackMsg.text}</span>
          <button onClick={() => setFeedbackMsg(null)} className="p-0.5 hover:opacity-70">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ========================================================= */}
      {/* PANEL SUPERIOR: OBJETIVOS & ANTICIPACIÓN AL EQUILIBRIO    */}
      {/* ========================================================= */}
      <div className="bg-white p-5 rounded-3xl border border-indigo-200/80 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
              <Target className="w-5 h-5 text-indigo-600" />
              <span>Presupuesto {anio}: Objetivos, Equilibrio y Control Real</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Anticipa si tu plan de ventas por lote cubre tus gastos fijos, el sueldo del dueño y la utilidad que esperas recibir.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const refPm = presupuestosMensuales[0];
                setMetaUtilidadAnio(String(refPm?.utilidad_objetivo_mensual ?? 0));
                setMetaSueldoAnio(String(refPm?.sueldo_dueno_presupuestado ?? 0));
                setMetaCajaAnio(String(refPm?.gastos_caja_presupuestados ?? 0));
                setShowMetasAnioModal(true);
              }}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
            >
              <Target className="w-3.5 h-3.5" />
              <span>Definir Metas del Año</span>
            </button>
          </div>
        </div>

        {/* 4 KPIs anuales */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">
              Ventas Plan vs. Real ({anio})
            </span>
            <p className="text-lg font-black text-slate-900">
              {formatCurrency(presupuesto.ingresosTotalPresupAnio)}
            </p>
            <p className="text-[11px] text-slate-600">
              Real: <strong>{formatCurrency(analisisReal.ingresosTotalesAnio)}</strong> ·{' '}
              <strong className="text-indigo-700">{presupuesto.cumplimientoVentasAnioPct}%</strong>
            </p>
          </div>

          <div
            className={`p-4 rounded-2xl border space-y-1 ${
              presupuesto.utilidadNetaPresupAnio >= presupuesto.utilidadObjetivoAnio
                ? 'bg-emerald-50 border-emerald-200'
                : 'bg-amber-50 border-amber-200'
            }`}
          >
            <span className="text-[10px] font-bold uppercase text-slate-600">
              Utilidad Neta Plan vs. Meta
            </span>
            <p className="text-lg font-black text-slate-900">
              {formatCurrency(presupuesto.utilidadNetaPresupAnio)}
            </p>
            <p className="text-[11px] text-slate-700">
              Meta: <strong>{formatCurrency(presupuesto.utilidadObjetivoAnio)}</strong> · Real YTD:{' '}
              <strong>{formatCurrency(analisisReal.utilidadNetaYtd)}</strong>
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
            <span className="text-[10px] font-bold uppercase text-rose-600">
              Fijos Presup. vs. Real (Recibos)
            </span>
            <p className="text-lg font-black text-slate-900">
              {formatCurrency(presupuesto.gastoFijoBasePresupAnio)}
            </p>
            <p className="text-[11px] text-slate-600">
              Real: <strong>{formatCurrency(presupuesto.gastoFijoRealAnio)}</strong>{' '}
              {presupuesto.variacionGastoFijoAnio !== 0 && (
                <span
                  className={
                    presupuesto.variacionGastoFijoAnio > 0
                      ? 'text-rose-600 font-bold'
                      : 'text-emerald-700 font-bold'
                  }
                >
                  ({presupuesto.variacionGastoFijoAnio > 0 ? '+' : ''}
                  {formatCurrency(presupuesto.variacionGastoFijoAnio)})
                </span>
              )}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-1">
            <span className="text-[10px] font-bold uppercase text-indigo-700 flex items-center gap-1">
              <Scissors className="w-3 h-3" /> Capital Producción Nueva
            </span>
            <p className="text-lg font-black text-indigo-950">
              {formatCurrency(presupuesto.capitalProduccionNuevaAnio)}
            </p>
            <p className="text-[11px] text-indigo-800/80">
              Inversión en líneas &quot;Nuevo Lote (Ficha HOY)&quot;
            </p>
          </div>
        </div>

        {/* Semáforo de Anticipación al Equilibrio y Utilidad Esperada */}
        <div className="p-4 rounded-2xl bg-slate-900 text-white grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
          <div>
            <p className="text-[10px] font-bold uppercase text-slate-400">
              Equilibrio Presupuestado ({presupuesto.margenContribucionPresupAnioPct > 0 ? `${presupuesto.margenContribucionPresupAnioPct}% plan` : `${margenCatalogoPct}% cat.`})
            </p>
            <p className="text-base font-black text-white">
              {presupuesto.ventaEquilibrioPresupAnio !== null
                ? `${formatCurrency(presupuesto.ventaEquilibrioPresupAnio)} / año`
                : 'Sin fijos'}
            </p>
            <p className="text-[10px] text-slate-400">
              Cargas: Fijos {formatCurrency(presupuesto.gastoFijoBasePresupAnio)} + Dueño{' '}
              {formatCurrency(presupuesto.sueldoDuenoPresupAnio)} + Caja{' '}
              {formatCurrency(presupuesto.gastosCajaPresupAnio)}
            </p>
          </div>

          <div>
            <p className="text-[10px] font-bold uppercase text-indigo-300">
              Venta Necesaria p/ Utilidad Esperada
            </p>
            <p className="text-base font-black text-amber-300">
              {presupuesto.ventaObjetivoConUtilidadAnio !== null
                ? `${formatCurrency(presupuesto.ventaObjetivoConUtilidadAnio)} / año`
                : 'Define tus fijos o metas'}
            </p>
            <p className="text-[10px] text-slate-300">
              Para dejar {formatCurrency(presupuesto.utilidadObjetivoAnio)} de utilidad neta anual
            </p>
          </div>

          <div
            className={`p-3 rounded-xl border ${
              cubreEquilibrio && cubreUtilidadObj
                ? 'bg-emerald-500/20 border-emerald-400/40'
                : cubreEquilibrio
                ? 'bg-amber-500/20 border-amber-400/40'
                : 'bg-rose-500/20 border-rose-400/40'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-black">
              {cubreEquilibrio && cubreUtilidadObj ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-emerald-200">Plan alcanza la meta de utilidad</span>
                </>
              ) : cubreEquilibrio ? (
                <>
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-amber-200">Cubre equilibrio, falta para la meta</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span className="text-rose-200">Plan por debajo del punto de equilibrio</span>
                </>
              )}
            </div>
            <p className="text-[11px] text-white/90 mt-1">
              {presupuesto.utilidadObjetivoAnio > 0
                ? presupuesto.brechaVsUtilidadObjetivoAnio >= 0
                  ? `Superávit sobre meta: +${formatCurrency(presupuesto.brechaVsUtilidadObjetivoAnio)}`
                  : `Falta planear: ${formatCurrency(Math.abs(presupuesto.brechaVsUtilidadObjetivoAnio))}`
                : presupuesto.brechaVsEquilibrioAnio >= 0
                ? `Colchón sobre equilibrio: +${formatCurrency(presupuesto.brechaVsEquilibrioAnio)}`
                : `Falta para empatar: ${formatCurrency(Math.abs(presupuesto.brechaVsEquilibrioAnio))}`}
            </p>
          </div>
        </div>
      </div>

      {/* Selector de sub-vistas */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm w-fit">
        {[
          { id: 'mensual', label: 'Mensual (Meta vs. Real)', icon: TrendingUp },
          { id: 'lotes', label: `Productos por Lote (${itemsLote.length})`, icon: Package },
          { id: 'gastos_reales', label: 'Gastos Fijos Reales (Recibos)', icon: Receipt },
        ].map((t) => {
          const Icon = t.icon;
          const active = subVista === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubVista(t.id as any)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                active
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center text-xs text-slate-500">
          Cargando presupuesto y ejecución real de {anio}...
        </div>
      ) : subVista === 'mensual' ? (
        /* ========================================================= */
        /* SUB-VISTA 1: COMPARATIVO MENSUAL (META VS REAL)           */
        /* ========================================================= */
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-black text-slate-900">
                Ejecución Mensual {anio}: Presupuestado vs. Real
              </h4>
              <p className="text-[11px] text-slate-500">
                Haz clic en el lápiz de cualquier mes para ajustar sueldo del dueño, ingresos extra, provisión de caja o utilidad objetivo.
              </p>
            </div>
            <button
              type="button"
              onClick={exportarMensualCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar CSV</span>
            </button>
          </div>

          {/* Gráfico comparativo Venta Presupuestada vs Venta Real */}
          <div className="p-3 bg-slate-50/80 border border-slate-100 rounded-2xl overflow-x-auto">
            <div className="flex items-center justify-end gap-3 text-[10px] font-bold mb-2">
              <span className="flex items-center gap-1 text-indigo-700">
                <span className="w-2.5 h-2.5 rounded-sm bg-indigo-300 inline-block" /> Venta Presupuestada
              </span>
              <span className="flex items-center gap-1 text-emerald-700">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Venta Real
              </span>
            </div>
            <div className="min-w-[600px] grid grid-cols-12 gap-2 items-end h-36">
              {presupuesto.meses.map((m) => {
                const hPlan = Math.max(2, Math.round((m.ingresosTotalPresup / maxBarPresup) * 100));
                const hReal = Math.max(2, Math.round((m.ingresosReal / maxBarPresup) * 100));
                return (
                  <div key={m.mesIndex} className="flex flex-col items-center h-full justify-end gap-1">
                    <div className="w-full flex-1 flex items-end justify-center gap-1">
                      <div
                        style={{ height: `${hPlan}%` }}
                        title={`${m.mesNombre} Plan: ${formatCurrency(m.ingresosTotalPresup)}`}
                        className="w-3 rounded-t bg-indigo-300"
                      />
                      <div
                        style={{ height: `${hReal}%` }}
                        title={`${m.mesNombre} Real: ${formatCurrency(m.ingresosReal)}`}
                        className={`w-3 rounded-t ${m.ingresosReal > 0 ? 'bg-emerald-500' : 'bg-slate-200'}`}
                      />
                    </div>
                    <span className={`text-[10px] font-bold ${m.esTemporadaAlta ? 'text-indigo-700' : 'text-slate-500'}`}>
                      {MESES_CORTOS[m.mesIndex]}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-100 rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
                <tr>
                  <th className="py-2.5 px-3">Mes</th>
                  <th className="py-2.5 px-3 text-right">Ventas Plan / Real</th>
                  <th className="py-2.5 px-3 text-center">Cumpl.</th>
                  <th className="py-2.5 px-3 text-right">CV Plan / Real</th>
                  <th className="py-2.5 px-3 text-right">Fijos Plan / Real</th>
                  <th className="py-2.5 px-3 text-right">Utilidad Meta / Plan</th>
                  <th className="py-2.5 px-3 text-right">Utilidad Real</th>
                  <th className="py-2.5 px-2 text-right">Edit.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {presupuesto.meses.map((m) => (
                  <tr key={m.mesIndex} className={m.esMesFuturo ? 'bg-slate-50/50' : 'hover:bg-slate-50'}>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-bold text-slate-900">{m.mesNombre}</span>
                      {m.esTemporadaAlta && (
                        <span className="ml-1 text-[9px] font-black uppercase px-1 py-0.5 rounded bg-indigo-50 text-indigo-700">
                          Pico
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="font-bold text-indigo-800">{formatCurrency(m.ingresosTotalPresup)}</div>
                      <div className="text-[10px] text-slate-600">{formatCurrency(m.ingresosReal)}</div>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {m.ingresosTotalPresup > 0 ? (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            m.cumplimientoVentasPct >= 100
                              ? 'bg-emerald-100 text-emerald-800'
                              : m.cumplimientoVentasPct >= 70
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {m.cumplimientoVentasPct}%
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="text-slate-700 font-semibold">{formatCurrency(m.costoTotalPresup)}</div>
                      <div className="text-[10px] text-slate-500">{formatCurrency(m.costoVariableReal)}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="text-slate-700 font-semibold">
                        {formatCurrency(m.totalCargasFijasPresup)}
                      </div>
                      <div className="text-[10px] flex items-center justify-end gap-1">
                        <span className="text-slate-600">{formatCurrency(m.gastoFijoReal)}</span>
                        {m.tieneRecibosReales && (
                          <span className="px-1 rounded bg-emerald-100 text-emerald-800 text-[8px] font-black uppercase">
                            Real
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="text-[10px] text-slate-500">
                        Meta: {formatCurrency(m.utilidadObjetivo)}
                      </div>
                      <div
                        className={`font-bold ${
                          m.utilidadNetaPresup >= m.utilidadObjetivo
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        Plan: {formatCurrency(m.utilidadNetaPresup)}
                      </div>
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-black whitespace-nowrap ${
                        m.esMesFuturo
                          ? 'text-slate-400'
                          : m.utilidadNetaReal >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                      }`}
                    >
                      {m.esMesFuturo ? '—' : formatCurrency(m.utilidadNetaReal)}
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => openEditMes(m.mesIndex)}
                        className="p-1.5 text-slate-400 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg"
                        title={`Editar parámetros de ${m.mesNombre}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : subVista === 'lotes' ? (
        /* ========================================================= */
        /* SUB-VISTA 2: PLANIFICADOR DE PRODUCTOS POR LOTE           */
        /* ========================================================= */
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-black text-slate-900">
                Plan de Ventas por Producto y Lote ({anio})
              </h4>
              <p className="text-[11px] text-slate-500">
                Cada lote conserva su propio CVU histórico. Para unidades que aún no existen en bodega, usa <strong>Nuevo Lote (Ficha HOY)</strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCargarLotesModal(true)}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <Package className="w-3.5 h-3.5" />
                <span>Cargar lotes en bodega</span>
              </button>
              <button
                type="button"
                onClick={handleOpenAddItem}
                className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar producto / lote</span>
              </button>
              <button
                type="button"
                onClick={exportarLotesCsv}
                className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {excesoPorLote.size > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-2xl text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Tienes <strong>{excesoPorLote.size} lote(s)</strong> donde las unidades presupuestadas superan el stock actual en bodega. Usa el botón <strong>&quot;Pasar excedente a Ficha HOY&quot;</strong> en la fila afectada para costear lo nuevo a precio actual.
              </span>
            </div>
          )}

          {/* Filtros */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={filtroLoteColegio}
              onChange={(e) => setFiltroLoteColegio(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
            >
              <option value="todos">Todos los colegios</option>
              {colegios.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
            <select
              value={filtroLoteMes}
              onChange={(e) => setFiltroLoteMes(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
            >
              <option value="todos">Todos los meses</option>
              {MESES_NOMBRES.map((m, i) => (
                <option key={m} value={String(i)}>
                  {m}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={searchLoteItem}
              onChange={(e) => setSearchLoteItem(e.target.value)}
              placeholder="Buscar prenda, talla o lote..."
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
            />
          </div>

          <div className="overflow-x-auto border border-slate-100 rounded-2xl max-h-[500px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-3">Prenda / Talla</th>
                  <th className="py-2.5 px-3">Lote</th>
                  <th className="py-2.5 px-3 text-center">Mes</th>
                  <th className="py-2.5 px-3 text-center">Stock</th>
                  <th className="py-2.5 px-3 text-center">Und. Plan</th>
                  <th className="py-2.5 px-3 text-center">Vend. Real</th>
                  <th className="py-2.5 px-3 text-right">Precio / CVU</th>
                  <th className="py-2.5 px-3 text-right">Ingreso / Margen</th>
                  <th className="py-2.5 px-2 text-right">Acc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {itemsLoteFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-500">
                      Aún no has agregado productos/lotes a tu presupuesto. Usa <strong>Cargar lotes en bodega</strong> o <strong>Agregar producto / lote</strong>.
                    </td>
                  </tr>
                ) : (
                  itemsLoteFiltrados.map((it) => {
                    const lote = it.lote_id ? loteById.get(it.lote_id) : undefined;
                    const excesoInfo = it.lote_id ? excesoPorLote.get(it.lote_id) : undefined;
                    const ing = it.cantidad_presupuestada * it.precio_unitario_presup;
                    const mar = ing - it.cantidad_presupuestada * it.costo_unitario_presup;
                    const prod = productoById.get(it.producto_id);
                    const vendidosReal = it.lote_id ? vendidosRealesByLote.get(it.lote_id) || 0 : null;
                    const draftVal = draftCantidadesItem[it.id];

                    return (
                      <tr key={it.id} className={excesoInfo ? 'bg-amber-50/40' : 'hover:bg-slate-50'}>
                        <td className="py-2 px-3">
                          <div className="font-bold text-slate-900">{it.producto_nombre}</div>
                          <div className="text-[10px] text-slate-500">
                            {prod?.colegios?.nombre || 'General'} · <strong>{it.talla}</strong>
                          </div>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {it.lote_id ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-bold">
                              {it.codigo_lote || 'LOTE'}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 text-[9px] font-black uppercase">
                              Nuevo (Ficha)
                            </span>
                          )}
                          {excesoInfo && (
                            <button
                              type="button"
                              onClick={() => handleDividirExcedenteANuevoLote(it)}
                              className="block mt-1 text-[9px] font-bold text-amber-800 underline hover:text-amber-950"
                            >
                              Pasar excedente ({excesoInfo.exceso}) a Ficha HOY
                            </button>
                          )}
                        </td>
                        <td className="py-2 px-3 text-center font-semibold text-slate-700 whitespace-nowrap">
                          {MESES_CORTOS[it.mes]}
                        </td>
                        <td className="py-2 px-3 text-center text-slate-600">
                          {it.lote_id ? (lote ? lote.cantidad_disponible : 0) : '—'}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              value={draftVal !== undefined ? draftVal : it.cantidad_presupuestada}
                              onChange={(e) =>
                                setDraftCantidadesItem((prev) => ({
                                  ...prev,
                                  [it.id]: e.target.value,
                                }))
                              }
                              onBlur={() => handleActualizarCantidadItem(it)}
                              className="w-14 px-1.5 py-1 bg-white border border-slate-300 rounded-lg text-center text-xs font-black"
                            />
                          </div>
                        </td>
                        <td className="py-2 px-3 text-center text-slate-600 font-semibold">
                          {vendidosReal !== null ? vendidosReal : '—'}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            {formatCurrency(it.precio_unitario_presup)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            CVU: {formatCurrency(it.costo_unitario_presup)}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="font-bold text-indigo-800">{formatCurrency(ing)}</div>
                          <div className="text-[10px] font-bold text-emerald-700">
                            +{formatCurrency(mar)}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleEliminarItemLote(it.id)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                            title="Eliminar línea"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* ========================================================= */
        /* SUB-VISTA 3: GASTOS FIJOS REALES (RECIBOS PÚBLICOS)       */
        /* ========================================================= */
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-emerald-600" />
                <span>Gastos Fijos Presupuestados vs. Reales (Recibos del Mes)</span>
              </h4>
              <p className="text-[11px] text-slate-500">
                Registra el valor real de luz, agua, gas, arriendo o mandados cada mes. Al guardarlo, el sistema actualiza automáticamente tu Utilidad Neta Real en toda la app.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <select
                  value={mesGastosSel}
                  onChange={(e) => setMesGastosSel(Number(e.target.value))}
                  className="bg-transparent text-xs font-black text-slate-900 focus:outline-none"
                >
                  {MESES_NOMBRES.map((m, i) => (
                    <option key={m} value={i}>
                      {m} {anio}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={savingTodosGastos || gastosVigentesMes.length === 0}
                onClick={handleGuardarTodosGastosMes}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingTodosGastos ? 'Guardando...' : 'Guardar todo el mes'}</span>
              </button>
              <button
                type="button"
                onClick={exportarGastosRealesCsv}
                className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {gastosVigentesMes.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl text-xs text-slate-500">
              No hay gastos fijos activos vigentes para {MESES_NOMBRES[mesGastosSel]} {anio}. Regístralos en la pestaña <strong>Gastos Fijos &amp; Equilibrio</strong>.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-100 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Concepto</th>
                    <th className="py-2.5 px-3 text-right">Presup. Taller</th>
                    <th className="py-2.5 px-3 text-right">Recibo Real Casa ($)</th>
                    <th className="py-2.5 px-3 text-center">% Taller</th>
                    <th className="py-2.5 px-3 text-right">Real Taller</th>
                    <th className="py-2.5 px-3 text-right">Variación</th>
                    <th className="py-2.5 px-3">Fecha / Nota</th>
                    <th className="py-2.5 px-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gastosVigentesMes.map((g) => {
                    const ej = ejecucionByGastoId.get(g.id);
                    const d = getDraftGasto(g);
                    const presup = Number(g.monto_mensual_equivalente) || 0;
                    const realTaller = Math.round(
                      (Math.max(0, parseFloat(d.montoTotalHogar) || 0) *
                        Math.min(100, Math.max(0, parseFloat(d.pctTaller) || 0))) /
                        100
                    );
                    const variacion = realTaller - presup;
                    const varPct = presup > 0 ? Math.round((variacion / presup) * 100) : 0;

                    return (
                      <tr key={g.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{g.concepto}</span>
                            {ej && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black uppercase">
                                Guardado
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 capitalize">
                            {g.categoria.replace('_', ' ')} · {g.frecuencia}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-700 whitespace-nowrap">
                          {formatCurrency(presup)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step="1000"
                            value={d.montoTotalHogar}
                            onChange={(e) => setDraftGastoField(g, { montoTotalHogar: e.target.value })}
                            className="w-28 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-right"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            value={d.pctTaller}
                            onChange={(e) => setDraftGastoField(g, { pctTaller: e.target.value })}
                            className="w-16 px-1.5 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-center"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right font-black text-slate-900 whitespace-nowrap">
                          {formatCurrency(realTaller)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              variacion > 0
                                ? 'text-rose-600'
                                : variacion < 0
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {variacion > 0 ? '+' : ''}
                            {formatCurrency(variacion)} ({variacion > 0 ? '+' : ''}
                            {varPct}%)
                          </span>
                        </td>
                        <td className="py-2.5 px-3 space-y-1 min-w-[160px]">
                          <input
                            type="date"
                            value={d.fechaPago}
                            onChange={(e) => setDraftGastoField(g, { fechaPago: e.target.value })}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-[10px]"
                          />
                          <input
                            type="text"
                            value={d.notas}
                            placeholder="Nota (ej. pico producción)"
                            onChange={(e) => setDraftGastoField(g, { notas: e.target.value })}
                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-[10px]"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const baseHogar =
                                  g.frecuencia === 'anual'
                                    ? Math.round(Number(g.monto_total_hogar) / 12)
                                    : g.frecuencia === 'bimestral'
                                    ? Math.round(Number(g.monto_total_hogar) / 2)
                                    : Number(g.monto_total_hogar) || 0;
                                setDraftGastoField(g, {
                                  montoTotalHogar: String(baseHogar),
                                  pctTaller: String(g.porcentaje_taller ?? 100),
                                });
                              }}
                              title="Igualar al presupuesto base"
                              className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold"
                            >
                              = Pres.
                            </button>
                            <button
                              type="button"
                              disabled={savingGastoId === g.id}
                              onClick={() => handleGuardarGastoReal(g)}
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-bold"
                            >
                              {savingGastoId === g.id ? '...' : 'Guardar'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-black text-xs">
                  <tr>
                    <td className="py-3 px-3">TOTAL {MESES_NOMBRES[mesGastosSel].toUpperCase()}</td>
                    <td className="py-3 px-3 text-right">{formatCurrency(totalesGastosMes.presup)}</td>
                    <td colSpan={2} />
                    <td className="py-3 px-3 text-right">{formatCurrency(totalesGastosMes.real)}</td>
                    <td
                      className={`py-3 px-3 text-right ${
                        totalesGastosMes.real - totalesGastosMes.presup > 0
                          ? 'text-rose-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {totalesGastosMes.real - totalesGastosMes.presup > 0 ? '+' : ''}
                      {formatCurrency(totalesGastosMes.real - totalesGastosMes.presup)}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: DEFINIR METAS DEL AÑO                              */}
      {/* ========================================================= */}
      {showMetasAnioModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleGuardarMetasAnio}
            className="bg-white w-full max-w-md rounded-3xl shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-slate-900">Definir Metas Mensuales ({anio})</h4>
              <button type="button" onClick={() => setShowMetasAnioModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 uppercase text-[10px] mb-1">
                  Aplicar a:
                </label>
                <select
                  value={metaAlcance}
                  onChange={(e) => setMetaAlcance(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  <option value="todos">Todos los meses (Ene–Dic)</option>
                  <option value="alta">Solo Temporada Alta (Ene–May)</option>
                  <option value="baja">Solo Temporada Baja (Jun–Dic)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase text-[10px] mb-1">
                  Utilidad neta esperada / mes ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100000"
                  value={metaUtilidadAnio}
                  onChange={(e) => setMetaUtilidadAnio(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-black text-sm"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase text-[10px] mb-1">
                  Sueldo presupuestado del dueño / mes ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100000"
                  value={metaSueldoAnio}
                  onChange={(e) => setMetaSueldoAnio(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-black text-sm"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase text-[10px] mb-1">
                  Provisión gastos operativos de caja / mes ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="50000"
                  value={metaCajaAnio}
                  onChange={(e) => setMetaCajaAnio(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-black text-sm"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMetasAnioModal(false)}
                className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingMetas}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black"
              >
                {savingMetas ? 'Aplicando...' : 'Aplicar Metas'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: EDITAR PARÁMETROS DEL MES                          */}
      {/* ========================================================= */}
      {editingMesIdx !== null && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleGuardarMes}
            className="bg-white w-full max-w-md rounded-3xl shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-slate-900">
                Presupuesto de {MESES_NOMBRES[editingMesIdx]} {anio}
              </h4>
              <button type="button" onClick={() => setEditingMesIdx(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 text-[10px] uppercase mb-1">
                  Utilidad Esperada ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="50000"
                  value={mesUtilidadObj}
                  onChange={(e) => setMesUtilidadObj(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 text-[10px] uppercase mb-1">
                  Sueldo Dueño ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="50000"
                  value={mesSueldoDueno}
                  onChange={(e) => setMesSueldoDueno(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 text-[10px] uppercase mb-1">
                  Provisión Caja ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="10000"
                  value={mesGastosCaja}
                  onChange={(e) => setMesGastosCaja(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 text-[10px] uppercase mb-1">
                  Ingresos Extra ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="50000"
                  value={mesIngresosExtra}
                  onChange={(e) => setMesIngresosExtra(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-bold text-slate-600 text-[10px] uppercase mb-1">
                  Margen Contribución Ingresos Extra (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={mesMargenExtra}
                  onChange={(e) => setMesMargenExtra(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-bold text-slate-600 text-[10px] uppercase mb-1">
                  Notas
                </label>
                <input
                  type="text"
                  value={mesNotas}
                  onChange={(e) => setMesNotas(e.target.value)}
                  placeholder="Ej. Inicio clases calendario A"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMesIdx(null)}
                className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingMes}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black"
              >
                {savingMes ? 'Guardando...' : 'Guardar Mes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: CARGAR LOTES ACTIVOS EN BODEGA                     */}
      {/* ========================================================= */}
      {showCargarLotesModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-slate-900">Cargar Lotes en Bodega</h4>
              <button type="button" onClick={() => setShowCargarLotesModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Importa automáticamente los lotes con stock disponible usando el <strong>costo real congelado</strong> de cada lote (omitiendo los ya cargados).
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                  Colegio
                </label>
                <select
                  value={cargarColegioId}
                  onChange={(e) => setCargarColegioId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  <option value="todos">Todos los colegios</option>
                  {colegios.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                  Distribución en meses
                </label>
                <select
                  value={cargarDistribucion}
                  onChange={(e) => setCargarDistribucion(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  <option value="alta">Temporada Alta (Ene–May, ponderado)</option>
                  <option value="anio">Todo el año (Ene–Dic, ponderado)</option>
                  <option value="mes">Un mes específico</option>
                </select>
              </div>
              {cargarDistribucion === 'mes' && (
                <div>
                  <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                    Mes
                  </label>
                  <select
                    value={cargarMesUnico}
                    onChange={(e) => setCargarMesUnico(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    {MESES_NOMBRES.map((m, i) => (
                      <option key={m} value={i}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCargarLotesModal(false)}
                className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={cargandoLotes}
                onClick={handleCargarLotesBodega}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black"
              >
                {cargandoLotes ? 'Cargando...' : 'Cargar Lotes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: AGREGAR PRODUCTO / LOTE MANUAL                     */}
      {/* ========================================================= */}
      {showAddItemModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleGuardarAddItem}
            className="bg-white w-full max-w-lg rounded-3xl shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-slate-900">Agregar Producto / Lote al Plan</h4>
              <button type="button" onClick={() => setShowAddItemModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                  Prenda
                </label>
                <select
                  value={addProductoId}
                  onChange={(e) => handleAddSelectProducto(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  {productosActivos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} — {p.colegios?.nombre || 'General'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                    Talla
                  </label>
                  <select
                    value={addVarianteId}
                    onChange={(e) => handleAddSelectVariante(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    {variantesAddOrdenadas.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.talla} ({formatCurrency(v.precio)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                    Lote / Origen Costo
                  </label>
                  <select
                    value={addLoteId}
                    onChange={(e) => handleAddSelectLote(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    {lotesDeVarianteAdd.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.codigo_lote} ({l.cantidad_disponible} und. · {formatCurrency(Number(l.costo_unitario) || 0)})
                      </option>
                    ))}
                    <option value="__NUEVO__">Nuevo Lote (Ficha HOY / Reposición)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                    Cantidad
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={addCantidad}
                    onChange={(e) => setAddCantidad(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-black"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                    Precio Venta ($)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    required
                    value={addPrecio}
                    onChange={(e) => setAddPrecio(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-black"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                    CVU ($)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    required
                    value={addCosto}
                    onChange={(e) => setAddCosto(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-black"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                    Distribución
                  </label>
                  <select
                    value={addDistribucion}
                    onChange={(e) => setAddDistribucion(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    <option value="mes">Un mes específico</option>
                    <option value="alta">Temporada Alta (Ene–May)</option>
                    <option value="anio">Todo el año (Ene–Dic)</option>
                  </select>
                </div>
                {addDistribucion === 'mes' && (
                  <div>
                    <label className="block font-bold text-slate-700 text-[10px] uppercase mb-1">
                      Mes
                    </label>
                    <select
                      value={addMes}
                      onChange={(e) => setAddMes(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                    >
                      {MESES_NOMBRES.map((m, i) => (
                        <option key={m} value={i}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddItemModal(false)}
                className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingAddItem}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black"
              >
                {savingAddItem ? 'Guardando...' : 'Agregar al Presupuesto'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
