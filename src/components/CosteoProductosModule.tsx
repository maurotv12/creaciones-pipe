'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Layers,
  Scissors,
  Plus,
  Trash2,
  Save,
  Copy,
  RefreshCw,
  Edit2,
  CheckCircle2,
  AlertTriangle,
  Search,
  Package,
  Calculator,
  Clock,
  DollarSign,
  X,
  Sparkles,
  History,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  CategoriaInsumo,
  Colegio,
  FichaTecnica,
  FichaTecnicaItem,
  Insumo,
  InsumoHistorialPrecio,
  LoteInventario,
  Producto,
  Variante,
} from '@/lib/types';
import { formatCurrency, formatDateTime, formatUnitCost, sortVariantes } from '@/lib/formatters';
import { useAuth } from '@/lib/authContext';
import {
  calcularCostoPorConsumo,
  calcularPrecioSugerido,
  calcularTotalesFicha,
  isMissingTableError,
} from '@/lib/costingHelper';

interface CosteoProductosModuleProps {
  productos: Producto[];
  colegios: Colegio[];
  onRefreshData?: () => void;
  cuotaFijaPorPrenda?: number;
}

interface DraftItem {
  localId: string;
  insumo_id: string | null;
  nombre_insumo: string;
  unidad_consumo: string;
  cantidad: string;
  costo_unitario_consumo: number;
}

const CATEGORIA_INSUMO_LABELS: Record<CategoriaInsumo, string> = {
  tela: 'Tela / Textil',
  accesorio: 'Accesorios (botones, cierres, elástico)',
  bordado_estampado: 'Bordado / Estampado',
  empaque: 'Empaque / Etiqueta',
  otro: 'Otro insumo directo',
};

const PRESETS_UNIDADES = [
  { label: 'Rollo → Metros', unidadCompra: 'rollo', unidadConsumo: 'metro', factor: '50' },
  { label: 'Metro → Metros (1:1)', unidadCompra: 'metro', unidadConsumo: 'metro', factor: '1' },
  { label: 'Docena → Unidades (12)', unidadCompra: 'docena', unidadConsumo: 'unidad', factor: '12' },
  { label: 'Ciento → Unidades (100)', unidadCompra: 'ciento', unidadConsumo: 'unidad', factor: '100' },
  { label: 'Unidad → Unidad (1:1)', unidadCompra: 'unidad', unidadConsumo: 'unidad', factor: '1' },
];

export const CosteoProductosModule: React.FC<CosteoProductosModuleProps> = ({
  productos,
  colegios,
  onRefreshData,
  cuotaFijaPorPrenda: cuotaFijaProp,
}) => {
  const { currentUser } = useAuth();
  const [vista, setVista] = useState<'fichas' | 'insumos'>('fichas');
  const [loading, setLoading] = useState(true);
  const [tablaFaltante, setTablaFaltante] = useState(false);

  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [fichas, setFichas] = useState<FichaTecnica[]>([]);
  const [lotesSinCosto, setLotesSinCosto] = useState<LoteInventario[]>([]);
  const [asignandoCostoCero, setAsignandoCostoCero] = useState(false);

  // --- Historial de Precios por Insumo ---
  const [historialInsumoTarget, setHistorialInsumoTarget] = useState<Insumo | null>(null);
  const [historialPrecios, setHistorialPrecios] = useState<InsumoHistorialPrecio[]>([]);
  const [loadingHistorial, setLoadingHistorial] = useState(false);

  // --- Estado Catálogo de Insumos ---
  const [searchInsumo, setSearchInsumo] = useState('');
  const [showInsumoModal, setShowInsumoModal] = useState(false);
  const [editingInsumo, setEditingInsumo] = useState<Insumo | null>(null);
  const [insNombre, setInsNombre] = useState('');
  const [insCategoria, setInsCategoria] = useState<CategoriaInsumo>('tela');
  const [insUnidadCompra, setInsUnidadCompra] = useState('rollo');
  const [insUnidadConsumo, setInsUnidadConsumo] = useState('metro');
  const [insFactor, setInsFactor] = useState('50');
  const [insPrecioCompra, setInsPrecioCompra] = useState('');
  const [insProveedor, setInsProveedor] = useState('');
  const [insNotas, setInsNotas] = useState('');
  const [savingInsumo, setSavingInsumo] = useState(false);
  const [recalculandoInsumoId, setRecalculandoInsumoId] = useState<string | null>(null);

  // --- Estado Editor de Ficha Técnica (BOM) ---
  const [filtroColegio, setFiltroColegio] = useState('todos');
  const [searchPrenda, setSearchPrenda] = useState('');
  const [selectedProductoId, setSelectedProductoId] = useState<string | null>(null);
  const [selectedVarianteId, setSelectedVarianteId] = useState<string | null>(null);

  const [draftItems, setDraftItems] = useState<DraftItem[]>([]);
  const [selectedInsumoToAdd, setSelectedInsumoToAdd] = useState<string>('');
  const [cantInsumoToAdd, setCantInsumoToAdd] = useState<string>('1');

  const [mermaPct, setMermaPct] = useState<string>('0');
  const [menoresModo, setMenoresModo] = useState<'fijo' | 'porcentaje'>('fijo');
  const [menoresValor, setMenoresValor] = useState<string>('800');
  const [modModo, setModModo] = useState<'destajo' | 'tiempo'>('destajo');
  const [modValor, setModValor] = useState<string>('5000');
  const [modMinutos, setModMinutos] = useState<string>('30');
  const [modTarifaHora, setModTarifaHora] = useState<string>('10000');
  const [margenObjetivo, setMargenObjetivo] = useState<string>('40');
  const [fichaNotas, setFichaNotas] = useState<string>('');
  const [savingFicha, setSavingFicha] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // --- Modal Clonar Tallas ---
  const [showClonarModal, setShowClonarModal] = useState(false);
  const [clonarTargetIds, setClonarTargetIds] = useState<string[]>([]);
  const [clonando, setClonando] = useState(false);

  const loadCosteoData = useCallback(async (options?: { silent?: boolean }) => {
    const isSilent = options?.silent ?? false;
    if (!isSilent) {
      setLoading(true);
    }
    setTablaFaltante(false);
    try {
      const [insRes, ficRes, lotesCeroRes] = await Promise.all([
        supabase.from('insumos').select('*').order('nombre'),
        supabase
          .from('fichas_tecnicas')
          .select('*, ficha_tecnica_items(*)')
          .order('updated_at', { ascending: false }),
        supabase
          .from('lotes_inventario')
          .select('id, variante_id, codigo_lote, cantidad_disponible, costo_unitario')
          .gt('cantidad_disponible', 0)
          .eq('costo_unitario', 0),
      ]);

      if (isMissingTableError(insRes.error) || isMissingTableError(ficRes.error)) {
        setTablaFaltante(true);
        setInsumos([]);
        setFichas([]);
        setLotesSinCosto([]);
        return;
      }

      if (insRes.data) setInsumos(insRes.data as Insumo[]);
      if (ficRes.data) setFichas(ficRes.data as FichaTecnica[]);
      if (!lotesCeroRes.error && lotesCeroRes.data) {
        setLotesSinCosto(lotesCeroRes.data as LoteInventario[]);
      } else {
        setLotesSinCosto([]);
      }
    } catch (err) {
      console.error('Error cargando insumos y fichas técnicas:', err);
    } finally {
      if (!isSilent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadCosteoData();
  }, [loadCosteoData]);

  // Map rápido variante_id -> FichaTecnica
  const fichasByVariante = useMemo(() => {
    const map = new Map<string, FichaTecnica>();
    for (const f of fichas) {
      map.set(f.variante_id, f);
    }
    return map;
  }, [fichas]);

  // Map rápido insumo_id -> Insumo (para aplicar merma únicamente a categoría 'tela')
  const insumosById = useMemo(() => {
    const map = new Map<string, Insumo>();
    for (const ins of insumos) {
      map.set(ins.id, ins);
    }
    return map;
  }, [insumos]);

  const cuotaFijaEfectiva = cuotaFijaProp && cuotaFijaProp > 0 ? cuotaFijaProp : 0;

  const lotesSinCostoByVariante = useMemo(() => {
    const map = new Map<string, LoteInventario[]>();
    for (const l of lotesSinCosto) {
      const list = map.get(l.variante_id) || [];
      list.push(l);
      map.set(l.variante_id, list);
    }
    return map;
  }, [lotesSinCosto]);

  // Detectar insumos y fichas desactualizados (cuando el precio del catálogo cambió respecto a la ficha)
  const { outdatedInsumoIds, outdatedFichaIds } = useMemo(() => {
    const insumoPriceMap = new Map<string, number>();
    for (const ins of insumos) {
      insumoPriceMap.set(ins.id, Number(ins.costo_por_unidad_consumo) || 0);
    }
    const insSet = new Set<string>();
    const ficSet = new Set<string>();
    for (const f of fichas) {
      for (const it of f.ficha_tecnica_items || []) {
        if (!it.insumo_id) continue;
        const currentPrice = insumoPriceMap.get(it.insumo_id);
        if (currentPrice === undefined) continue;
        const storedPrice = Number(it.costo_unitario_consumo) || 0;
        if (Math.abs(currentPrice - storedPrice) > 0.009) {
          insSet.add(it.insumo_id);
          ficSet.add(f.id);
        }
      }
    }
    return { outdatedInsumoIds: insSet, outdatedFichaIds: ficSet };
  }, [insumos, fichas]);

  // Prendas activas de confección propia (las de reventa y archivadas no llevan BOM)
  const prendasConfeccion = useMemo(() => {
    return productos.filter((p) => {
      if (p.activo === false) return false;
      if (p.tipo_origen === 'reventa') return false;
      if (filtroColegio !== 'todos' && p.colegio_id !== filtroColegio) return false;
      if (searchPrenda.trim()) {
        const q = searchPrenda.toLowerCase();
        const matchNombre = p.nombre.toLowerCase().includes(q);
        const matchCol = (p.colegios?.nombre || '').toLowerCase().includes(q);
        if (!matchNombre && !matchCol) return false;
      }
      return true;
    });
  }, [productos, filtroColegio, searchPrenda]);

  const selectedProducto: Producto | null = useMemo(() => {
    if (!selectedProductoId) return prendasConfeccion[0] || null;
    return (
      productos.find((p) => p.id === selectedProductoId) || prendasConfeccion[0] || null
    );
  }, [productos, prendasConfeccion, selectedProductoId]);

  const variantesOrdenadas: Variante[] = useMemo(() => {
    return sortVariantes(selectedProducto?.variantes || []);
  }, [selectedProducto]);

  const selectedVariante: Variante | null = useMemo(() => {
    if (!variantesOrdenadas.length) return null;
    if (!selectedVarianteId) return variantesOrdenadas[0];
    return (
      variantesOrdenadas.find((v) => v.id === selectedVarianteId) || variantesOrdenadas[0]
    );
  }, [variantesOrdenadas, selectedVarianteId]);

  // Cargar datos en el editor cuando cambia la variante seleccionada
  useEffect(() => {
    if (!selectedVariante) {
      setDraftItems([]);
      return;
    }
    const existing = fichasByVariante.get(selectedVariante.id);
    if (existing) {
      const items = existing.ficha_tecnica_items || existing.items || [];
      setDraftItems(
        items.map((it) => ({
          localId: it.id || `${Math.random()}`,
          insumo_id: it.insumo_id || null,
          nombre_insumo: it.nombre_insumo,
          unidad_consumo: it.unidad_consumo,
          cantidad: String(it.cantidad),
          costo_unitario_consumo: Number(it.costo_unitario_consumo) || 0,
        }))
      );
      setMermaPct(String(existing.merma_pct ?? 0));
      setMenoresModo(existing.insumos_menores_modo || 'fijo');
      setMenoresValor(String(existing.insumos_menores_valor ?? 0));
      setModModo(existing.mano_obra_modo || 'destajo');
      setModValor(String(existing.mano_obra_valor ?? 0));
      setModMinutos(String(existing.minutos_confeccion ?? 0));
      setModTarifaHora(String(existing.tarifa_hora_mod ?? 0));
      setMargenObjetivo(String(existing.margen_objetivo_pct ?? 40));
      setFichaNotas(existing.notas || '');
    } else {
      setDraftItems([]);
      setMermaPct('0');
      setMenoresModo('fijo');
      setMenoresValor('800');
      setModModo('destajo');
      setModValor('5000');
      setModMinutos('30');
      setModTarifaHora('10000');
      setMargenObjetivo('40');
      setFichaNotas('');
    }
  }, [selectedVariante?.id, fichasByVariante]);

  // Limpiar el aviso de confirmación solo cuando el usuario cambia de talla seleccionada
  useEffect(() => {
    setFeedbackMsg(null);
  }, [selectedVariante?.id]);

  // Cálculos en vivo del editor BOM
  const totalesLive = useMemo(() => {
    return calcularTotalesFicha({
      items: draftItems.map((it) => ({
        cantidad: parseFloat(it.cantidad) || 0,
        costo_unitario_consumo: it.costo_unitario_consumo,
        categoria: it.insumo_id ? insumosById.get(it.insumo_id)?.categoria : undefined,
      })),
      mermaPct: parseFloat(mermaPct) || 0,
      insumosMenoresModo: menoresModo,
      insumosMenoresValor: parseFloat(menoresValor) || 0,
      manoObraModo: modModo,
      manoObraValor: parseFloat(modValor) || 0,
      minutosConfeccion: parseFloat(modMinutos) || 0,
      tarifaHoraMod: parseFloat(modTarifaHora) || 0,
    });
  }, [draftItems, insumosById, mermaPct, menoresModo, menoresValor, modModo, modValor, modMinutos, modTarifaHora]);

  const precioSugeridoLive = useMemo(() => {
    return calcularPrecioSugerido(
      totalesLive.costoVariableTotal,
      parseFloat(margenObjetivo) || 0
    );
  }, [totalesLive.costoVariableTotal, margenObjetivo]);

  // --- Handlers Insumos ---
  const openNewInsumo = () => {
    setEditingInsumo(null);
    setInsNombre('');
    setInsCategoria('tela');
    setInsUnidadCompra('rollo');
    setInsUnidadConsumo('metro');
    setInsFactor('50');
    setInsPrecioCompra('');
    setInsProveedor('');
    setInsNotas('');
    setShowInsumoModal(true);
  };

  const openEditInsumo = (ins: Insumo) => {
    setEditingInsumo(ins);
    setInsNombre(ins.nombre);
    setInsCategoria(ins.categoria);
    setInsUnidadCompra(ins.unidad_compra);
    setInsUnidadConsumo(ins.unidad_consumo);
    setInsFactor(String(ins.factor_conversion));
    setInsPrecioCompra(String(ins.precio_compra));
    setInsProveedor(ins.proveedor || '');
    setInsNotas(ins.notas || '');
    setShowInsumoModal(true);
  };

  const handleSaveInsumo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!insNombre.trim()) return;
    const factorNum = parseFloat(insFactor);
    const precioNum = parseFloat(insPrecioCompra);
    if (isNaN(factorNum) || factorNum <= 0) {
      alert('El factor de conversión debe ser mayor a 0.');
      return;
    }
    if (isNaN(precioNum) || precioNum < 0) {
      alert('El precio de compra no es válido.');
      return;
    }

    setSavingInsumo(true);
    try {
      const costoConsumo = calcularCostoPorConsumo(precioNum, factorNum);
      const payload = {
        nombre: insNombre.trim(),
        categoria: insCategoria,
        unidad_compra: insUnidadCompra.trim() || 'unidad',
        unidad_consumo: insUnidadConsumo.trim() || 'unidad',
        factor_conversion: factorNum,
        precio_compra: precioNum,
        costo_por_unidad_consumo: costoConsumo,
        proveedor: insProveedor.trim() || null,
        notas: insNotas.trim() || null,
        updated_at: new Date().toISOString(),
      };

      const precioCambio =
        editingInsumo &&
        Math.abs((Number(editingInsumo.costo_por_unidad_consumo) || 0) - costoConsumo) > 0.009;
      let updatedInsumoForSync: Insumo | null = null;

      if (editingInsumo) {
        const { error } = await supabase
          .from('insumos')
          .update(payload)
          .eq('id', editingInsumo.id);
        if (error) throw error;
        if (precioCambio) {
          // Registrar cambio en historial de precios de insumos (silencioso si falta Sección 25)
          const { error: histErr } = await supabase.from('insumos_historial_precios').insert({
            insumo_id: editingInsumo.id,
            precio_compra_anterior: Number(editingInsumo.precio_compra) || 0,
            precio_compra_nuevo: precioNum,
            costo_consumo_anterior: Number(editingInsumo.costo_por_unidad_consumo) || 0,
            costo_consumo_nuevo: costoConsumo,
            factor_conversion: factorNum,
            proveedor: insProveedor.trim() || editingInsumo.proveedor || null,
            notas: insNotas.trim() || null,
            usuario_nombre: currentUser?.nombre || 'Administrador',
          });
          if (histErr && !isMissingTableError(histErr)) {
            console.warn('Aviso historial de precios de insumo:', histErr.message);
          }
          updatedInsumoForSync = { ...editingInsumo, ...payload };
        }
      } else {
        const { data: insertedIns, error } = await supabase
          .from('insumos')
          .insert([payload])
          .select()
          .single();
        if (error) throw error;
        if (insertedIns) {
          const { error: histErr } = await supabase.from('insumos_historial_precios').insert({
            insumo_id: insertedIns.id,
            precio_compra_anterior: 0,
            precio_compra_nuevo: precioNum,
            costo_consumo_anterior: 0,
            costo_consumo_nuevo: costoConsumo,
            factor_conversion: factorNum,
            proveedor: insProveedor.trim() || null,
            notas: 'Precio inicial registrado',
            usuario_nombre: currentUser?.nombre || 'Administrador',
          });
          if (histErr && !isMissingTableError(histErr)) {
            console.warn('Aviso historial inicial de insumo:', histErr.message);
          }
        }
      }

      setShowInsumoModal(false);
      await loadCosteoData({ silent: true });

      if (updatedInsumoForSync) {
        const afectadas = fichas.filter((f) =>
          (f.ficha_tecnica_items || []).some((it) => it.insumo_id === updatedInsumoForSync!.id)
        );
        if (afectadas.length > 0) {
          await handleRecalcularFichasPorInsumo(updatedInsumoForSync);
        }
      }
    } catch (err: any) {
      alert('Error guardando insumo: ' + err.message);
    } finally {
      setSavingInsumo(false);
    }
  };

  const handleDeleteInsumo = async (ins: Insumo) => {
    if (
      !confirm(
        `¿Eliminar el insumo "${ins.nombre}" del catálogo?\n\nNota: Las fichas técnicas ya guardadas conservarán el nombre y costo que tenían al guardarse.`
      )
    ) {
      return;
    }
    const { error } = await supabase.from('insumos').delete().eq('id', ins.id);
    if (error) {
      alert('Error eliminando insumo: ' + error.message);
      return;
    }
    await loadCosteoData({ silent: true });
  };

  const openHistorialInsumo = async (ins: Insumo) => {
    setHistorialInsumoTarget(ins);
    setLoadingHistorial(true);
    setHistorialPrecios([]);
    try {
      const { data, error } = await supabase
        .from('insumos_historial_precios')
        .select('*')
        .eq('insumo_id', ins.id)
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && data) {
        setHistorialPrecios(data as InsumoHistorialPrecio[]);
      }
    } catch (err) {
      console.warn('No se pudo cargar historial de insumo:', err);
    } finally {
      setLoadingHistorial(false);
    }
  };

  /**
   * Cuando cambia el precio de un insumo (ej. subió el rollo de tela en 2026),
   * recalcula SOLO las Fichas Técnicas (costo de reposición para próximos lotes).
   * NUNCA modifica el costo histórico del stock ya existente en bodega ni las ventas pasadas.
   */
  const handleRecalcularFichasPorInsumo = async (ins: Insumo) => {
    const fichasAfectadas = fichas.filter((f) =>
      (f.ficha_tecnica_items || []).some((it) => it.insumo_id === ins.id)
    );
    if (fichasAfectadas.length === 0) {
      alert(`Ninguna ficha técnica usa actualmente "${ins.nombre}".`);
      return;
    }
    if (
      !confirm(
        `Se actualizarán ${fichasAfectadas.length} ficha(s) técnica(s) (Costo de Reposición HOY) que usan "${ins.nombre}" al nuevo costo de ${formatUnitCost(
          ins.costo_por_unidad_consumo
        )} por ${ins.unidad_consumo}.\n\nEl stock que YA está en bodega (lotes anteriores) y las ventas pasadas NO se modificarán; el nuevo costo aplicará solo a los próximos lotes que ingreses. ¿Continuar?`
      )
    ) {
      return;
    }

    setRecalculandoInsumoId(ins.id);
    try {
      for (const ficha of fichasAfectadas) {
        const items = ficha.ficha_tecnica_items || [];
        const updatedItems = items.map((it) => {
          if (it.insumo_id === ins.id) {
            const newSubtotal = Math.round((Number(it.cantidad) || 0) * ins.costo_por_unidad_consumo);
            return {
              ...it,
              nombre_insumo: ins.nombre,
              unidad_consumo: ins.unidad_consumo,
              costo_unitario_consumo: ins.costo_por_unidad_consumo,
              subtotal: newSubtotal,
            };
          }
          return it;
        });

        // Actualizar filas de item modificadas
        for (const ui of updatedItems) {
          if (ui.insumo_id === ins.id) {
            await supabase
              .from('ficha_tecnica_items')
              .update({
                nombre_insumo: ui.nombre_insumo,
                unidad_consumo: ui.unidad_consumo,
                costo_unitario_consumo: ui.costo_unitario_consumo,
                subtotal: ui.subtotal,
              })
              .eq('id', ui.id);
          }
        }

        const totales = calcularTotalesFicha({
          items: updatedItems.map((it) => ({
            cantidad: Number(it.cantidad) || 0,
            costo_unitario_consumo: Number(it.costo_unitario_consumo) || 0,
            categoria: it.insumo_id ? insumosById.get(it.insumo_id)?.categoria : undefined,
          })),
          mermaPct: Number(ficha.merma_pct) || 0,
          insumosMenoresModo: ficha.insumos_menores_modo,
          insumosMenoresValor: Number(ficha.insumos_menores_valor) || 0,
          manoObraModo: ficha.mano_obra_modo,
          manoObraValor: Number(ficha.mano_obra_valor) || 0,
          minutosConfeccion: Number(ficha.minutos_confeccion) || 0,
          tarifaHoraMod: Number(ficha.tarifa_hora_mod) || 0,
        });

        const fichaUpd: Record<string, any> = {
          subtotal_materiales_directos: totales.subtotalMaterialesDirectos,
          costo_merma: totales.costoMerma,
          costo_insumos_menores: totales.costoInsumosMenores,
          costo_mano_obra: totales.costoManoObra,
          costo_variable_total: totales.costoVariableTotal,
          updated_at: new Date().toISOString(),
        };

        let { error: fUpdErr } = await supabase
          .from('fichas_tecnicas')
          .update(fichaUpd)
          .eq('id', ficha.id);
        if (fUpdErr && (fUpdErr.message?.includes('costo_merma') || fUpdErr.code === 'PGRST204')) {
          const { costo_merma: _cm, ...baseUpd } = fichaUpd;
          await supabase.from('fichas_tecnicas').update(baseUpd).eq('id', ficha.id);
        }
      }

      await loadCosteoData({ silent: true });
      onRefreshData?.();
      alert(
        `¡Listo! Se recalcularon ${fichasAfectadas.length} ficha(s) técnica(s) para tus próximos lotes.\n\nLos lotes ya existentes en bodega conservan su costo histórico intacto.`
      );
    } catch (err: any) {
      alert('Error recalculando fichas: ' + err.message);
    } finally {
      setRecalculandoInsumoId(null);
    }
  };

  // --- Handlers Editor Ficha Técnica ---
  const handleAddItemToDraft = () => {
    const ins = insumos.find((i) => i.id === selectedInsumoToAdd);
    if (!ins) return;
    const cant = parseFloat(cantInsumoToAdd);
    if (isNaN(cant) || cant <= 0) {
      alert('Ingresa una cantidad válida mayor a 0.');
      return;
    }

    setDraftItems((prev) => [
      ...prev,
      {
        localId: `${ins.id}-${Date.now()}-${Math.random()}`,
        insumo_id: ins.id,
        nombre_insumo: ins.nombre,
        unidad_consumo: ins.unidad_consumo,
        cantidad: String(cant),
        costo_unitario_consumo: Number(ins.costo_por_unidad_consumo) || 0,
      },
    ]);
    setCantInsumoToAdd('1');
  };

  const persistFichaParaVariante = async (variante: Variante, productoId: string) => {
    const existing = fichasByVariante.get(variante.id);

    const headerPayload: Record<string, any> = {
      variante_id: variante.id,
      producto_id: productoId,
      mano_obra_modo: modModo,
      mano_obra_valor: parseFloat(modValor) || 0,
      minutos_confeccion: parseFloat(modMinutos) || 0,
      tarifa_hora_mod: parseFloat(modTarifaHora) || 0,
      insumos_menores_modo: menoresModo,
      insumos_menores_valor: parseFloat(menoresValor) || 0,
      merma_pct: Math.min(50, Math.max(0, parseFloat(mermaPct) || 0)),
      costo_merma: totalesLive.costoMerma,
      subtotal_materiales_directos: totalesLive.subtotalMaterialesDirectos,
      costo_insumos_menores: totalesLive.costoInsumosMenores,
      costo_mano_obra: totalesLive.costoManoObra,
      costo_variable_total: totalesLive.costoVariableTotal,
      margen_objetivo_pct: parseFloat(margenObjetivo) || 40,
      notas: fichaNotas.trim() || null,
      updated_at: new Date().toISOString(),
    };

    let fichaId = existing?.id;
    let backupItems: FichaTecnicaItem[] = [];

    if (fichaId) {
      // Respaldar ítems actuales antes de actualizar para restaurar si falla la inserción
      const { data: prevItems } = await supabase
        .from('ficha_tecnica_items')
        .select('*')
        .eq('ficha_id', fichaId);
      backupItems = (prevItems as FichaTecnicaItem[]) || [];

      let { error } = await supabase
        .from('fichas_tecnicas')
        .update(headerPayload)
        .eq('id', fichaId);
      if (error && (error.message?.includes('merma') || error.code === 'PGRST204')) {
        const { merma_pct: _mp, costo_merma: _cm, ...baseHeader } = headerPayload;
        const retry = await supabase.from('fichas_tecnicas').update(baseHeader).eq('id', fichaId);
        error = retry.error;
      }
      if (error) throw error;

      const { error: delError } = await supabase
        .from('ficha_tecnica_items')
        .delete()
        .eq('ficha_id', fichaId);
      if (delError) throw delError;
    } else {
      let { data: inserted, error } = await supabase
        .from('fichas_tecnicas')
        .insert([headerPayload])
        .select('id')
        .single();
      if (error && (error.message?.includes('merma') || error.code === 'PGRST204')) {
        const { merma_pct: _mp, costo_merma: _cm, ...baseHeader } = headerPayload;
        const retry = await supabase.from('fichas_tecnicas').insert([baseHeader]).select('id').single();
        inserted = retry.data;
        error = retry.error;
      }
      if (error) throw error;
      fichaId = inserted.id;
    }

    if (draftItems.length > 0 && fichaId) {
      const rows = draftItems.map((it) => {
        const cant = Math.max(0, parseFloat(it.cantidad) || 0);
        return {
          ficha_id: fichaId,
          insumo_id: it.insumo_id,
          nombre_insumo: it.nombre_insumo,
          unidad_consumo: it.unidad_consumo,
          cantidad: cant,
          costo_unitario_consumo: it.costo_unitario_consumo,
          subtotal: Math.round(cant * it.costo_unitario_consumo),
        };
      });
      const { error: itemsErr } = await supabase.from('ficha_tecnica_items').insert(rows);
      if (itemsErr) {
        // Restaurar ítems previos si existían para no dejar la ficha vacía
        if (backupItems.length > 0) {
          const restoreRows = backupItems.map(({ id: _id, created_at: _c, ...rest }) => rest);
          await supabase.from('ficha_tecnica_items').insert(restoreRows);
        }
        throw itemsErr;
      }
    }

    // NO sobrescribir el costo histórico de bodega si ya hay stock o costo registrado.
    // Solo inicializar si la variante no tiene stock ni costo previo.
    if (variante.stock === 0 && (Number(variante.costo_unitario) || 0) === 0) {
      await supabase
        .from('variantes')
        .update({ costo_unitario: totalesLive.costoVariableTotal })
        .eq('id', variante.id);
    }
  };

  const handleAsignarCostoALotesCero = async () => {
    if (!selectedVariante || !selectedProducto) return;
    const pendientes = lotesSinCostoByVariante.get(selectedVariante.id) || [];
    if (pendientes.length === 0 || totalesLive.costoVariableTotal <= 0) return;

    const listaTexto = pendientes
      .map((l) => `${l.codigo_lote} (${l.cantidad_disponible} und.)`)
      .join(', ');

    if (
      !confirm(
        `¿Asignar el costo de esta ficha (${formatCurrency(
          totalesLive.costoVariableTotal
        )}) únicamente a los lotes que están en $0 de ${selectedProducto.nombre} (${selectedVariante.talla})?\n\nLotes a actualizar: ${listaTexto}\n\nLos lotes que ya tienen un costo histórico mayor a $0 NO se modificarán.`
      )
    ) {
      return;
    }

    setAsignandoCostoCero(true);
    setFeedbackMsg(null);
    try {
      const fichaSnapshot = {
        mano_obra_modo: modModo,
        mano_obra_valor: parseFloat(modValor) || 0,
        minutos_confeccion: parseFloat(modMinutos) || 0,
        tarifa_hora_mod: parseFloat(modTarifaHora) || 0,
        insumos_menores_modo: menoresModo,
        insumos_menores_valor: parseFloat(menoresValor) || 0,
        merma_pct: Math.min(50, Math.max(0, parseFloat(mermaPct) || 0)),
        costo_merma: totalesLive.costoMerma,
        subtotal_materiales_directos: totalesLive.subtotalMaterialesDirectos,
        costo_insumos_menores: totalesLive.costoInsumosMenores,
        costo_mano_obra: totalesLive.costoManoObra,
        costo_variable_total: totalesLive.costoVariableTotal,
        ficha_tecnica_items: draftItems.map((it) => {
          const cant = Math.max(0, parseFloat(it.cantidad) || 0);
          return {
            nombre_insumo: it.nombre_insumo,
            unidad_consumo: it.unidad_consumo,
            cantidad: cant,
            costo_unitario_consumo: it.costo_unitario_consumo,
            subtotal: Math.round(cant * it.costo_unitario_consumo),
          };
        }),
      };

      const res = await fetch('/api/inventario/lotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'asignar_costo_cero',
          variante_id: selectedVariante.id,
          costo_unitario: totalesLive.costoVariableTotal,
          ficha_snapshot: fichaSnapshot,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo asignar el costo a los lotes en $0.');

      await loadCosteoData({ silent: true });
      onRefreshData?.();
      setFeedbackMsg({
        type: 'ok',
        text: `Costo histórico (${formatCurrency(
          totalesLive.costoVariableTotal
        )}) asignado a ${json.updatedCount || pendientes.length} lote(s) que estaban en $0.`,
      });
    } catch (err: any) {
      setFeedbackMsg({ type: 'err', text: 'Error asignando costo a lotes en $0: ' + err.message });
    } finally {
      setAsignandoCostoCero(false);
    }
  };

  const handleSaveFicha = async () => {
    if (!selectedVariante || !selectedProducto) return;
    setSavingFicha(true);
    setFeedbackMsg(null);
    try {
      await persistFichaParaVariante(selectedVariante, selectedProducto.id);
      await loadCosteoData({ silent: true });
      onRefreshData?.();
      const tieneStock = selectedVariante.stock > 0;
      setFeedbackMsg({
        type: 'ok',
        text: tieneStock
          ? `Ficha de reposición guardada (${formatCurrency(totalesLive.costoVariableTotal)}). Aplicará a los próximos lotes que ingreses; el stock actual (${selectedVariante.stock} und.) conserva su costo histórico.`
          : `Ficha de reposición guardada (${formatCurrency(totalesLive.costoVariableTotal)}). Se aplicará automáticamente al próximo lote que ingreses.`,
      });
    } catch (err: any) {
      setFeedbackMsg({ type: 'err', text: 'Error al guardar ficha: ' + err.message });
    } finally {
      setSavingFicha(false);
    }
  };

  const handleAplicarPrecioSugerido = async () => {
    if (!selectedVariante || precioSugeridoLive <= 0) return;
    if (
      !confirm(
        `¿Actualizar el precio de venta de "${selectedProducto?.nombre} (${selectedVariante.talla})" a ${formatCurrency(
          precioSugeridoLive
        )}?`
      )
    ) {
      return;
    }
    const { error } = await supabase
      .from('variantes')
      .update({ precio: precioSugeridoLive })
      .eq('id', selectedVariante.id);
    if (error) {
      alert('Error actualizando precio: ' + error.message);
      return;
    }
    onRefreshData?.();
    setFeedbackMsg({
      type: 'ok',
      text: `Precio de venta actualizado a ${formatCurrency(precioSugeridoLive)}.`,
    });
  };

  const openClonarModal = () => {
    if (!selectedVariante) return;
    const otras = variantesOrdenadas
      .filter((v) => v.id !== selectedVariante.id)
      .map((v) => v.id);
    setClonarTargetIds(otras);
    setShowClonarModal(true);
  };

  const handleClonarTallas = async () => {
    if (!selectedProducto || !selectedVariante || clonarTargetIds.length === 0) return;
    setClonando(true);
    try {
      // Guardar primero la talla origen para no perder cambios sin guardar al recargar
      await persistFichaParaVariante(selectedVariante, selectedProducto.id);

      for (const targetId of clonarTargetIds) {
        const targetVar = variantesOrdenadas.find((v) => v.id === targetId);
        if (targetVar) {
          await persistFichaParaVariante(targetVar, selectedProducto.id);
        }
      }
      setShowClonarModal(false);
      await loadCosteoData({ silent: true });
      onRefreshData?.();
      setFeedbackMsg({
        type: 'ok',
        text: `Talla ${selectedVariante.talla} guardada y clonada a ${clonarTargetIds.length} talla(s). Ahora puedes seleccionar cada talla y ajustar solo los metros de tela.`,
      });
    } catch (err: any) {
      alert('Error clonando ficha: ' + err.message);
    } finally {
      setClonando(false);
    }
  };

  const insumosFiltrados = useMemo(() => {
    const q = searchInsumo.toLowerCase().trim();
    if (!q) return insumos;
    return insumos.filter(
      (i) =>
        i.nombre.toLowerCase().includes(q) ||
        (i.proveedor || '').toLowerCase().includes(q) ||
        CATEGORIA_INSUMO_LABELS[i.categoria]?.toLowerCase().includes(q)
    );
  }, [insumos, searchInsumo]);

  if (tablaFaltante) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-3xl p-6 space-y-3">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1.5 text-xs text-amber-900">
            <h3 className="text-sm font-black text-amber-950">
              Falta ejecutar la migración de Costeo en Supabase
            </h3>
            <p>
              Las tablas <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">insumos</code>,{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">fichas_tecnicas</code> y{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">ficha_tecnica_items</code> aún no existen en tu base de datos.
            </p>
            <p>
              Copia y ejecuta el bloque <strong>Sección 20</strong> de{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">supabase_schema.sql</code> en el SQL Editor de Supabase y luego haz clic en Recargar.
            </p>
            <button
              onClick={() => loadCosteoData()}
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

  const precioActualVariante = Number(selectedVariante?.precio) || 0;
  const margenContribucionUnit = precioActualVariante - totalesLive.costoVariableTotal;
  const margenContribucionPct =
    precioActualVariante > 0
      ? Math.round((margenContribucionUnit / precioActualVariante) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {/* Barra superior del submódulo */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
            <Scissors className="w-5 h-5 text-indigo-600" />
            <span>Costeo Variable por Ficha Técnica (BOM)</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Define tus telas y accesorios por unidad de compra, arma la receta exacta por talla y clona entre tallas.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl self-start sm:self-auto">
          <button
            onClick={() => setVista('fichas')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              vista === 'fichas'
                ? 'bg-white text-indigo-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Fichas Técnicas ({fichas.length})</span>
          </button>
          <button
            onClick={() => setVista('insumos')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              vista === 'insumos'
                ? 'bg-white text-indigo-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Catálogo de Insumos ({insumos.length})</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white p-10 rounded-3xl border border-slate-200 text-center text-xs text-slate-500">
          Cargando insumos y fichas técnicas...
        </div>
      ) : vista === 'insumos' ? (
        /* ========================================================= */
        /* SUB-VISTA A: CATÁLOGO DE INSUMOS DIRECTOS                 */
        /* ========================================================= */
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInsumo}
                onChange={(e) => setSearchInsumo(e.target.value)}
                placeholder="Buscar tela, botones, bordado, proveedor..."
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              onClick={openNewInsumo}
              className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>Nuevo Insumo</span>
            </button>
          </div>

          <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl text-[11px] text-indigo-900">
            <strong>Regla de simplicidad:</strong> Registra aquí solo <strong>materiales directos medibles</strong> (telas por metro, botones, cremalleras, bordados, bolsas). Hilos, agujas, tiza y aceite se cargan como valor fijo o porcentaje dentro de cada Ficha Técnica sin medir centímetros.
          </div>

          {insumosFiltrados.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-500 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
              No tienes insumos registrados todavía. Crea tu primera tela o accesorio con el botón <strong>+ Nuevo Insumo</strong>.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-100 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Insumo</th>
                    <th className="py-2.5 px-3">Presentación Compra</th>
                    <th className="py-2.5 px-3 text-right">Precio Compra</th>
                    <th className="py-2.5 px-3 text-right">Costo por Consumo</th>
                    <th className="py-2.5 px-3 text-center">Fichas</th>
                    <th className="py-2.5 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {insumosFiltrados.map((ins) => {
                    const countFichas = fichas.filter((f) =>
                      (f.ficha_tecnica_items || []).some((it) => it.insumo_id === ins.id)
                    ).length;
                    const isOutdated = outdatedInsumoIds.has(ins.id);

                    return (
                      <tr key={ins.id} className={`hover:bg-slate-50 ${isOutdated ? 'bg-amber-50/40' : ''}`}>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span>{ins.nombre}</span>
                            {isOutdated && (
                              <span
                                title="Hay fichas técnicas guardadas con un precio anterior de este insumo. Pulsa Actualizar Fichas (no modifica el stock ya existente)."
                                className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-black uppercase"
                              >
                                Desactualizado
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {CATEGORIA_INSUMO_LABELS[ins.categoria]}
                            {ins.proveedor ? ` • Prov: ${ins.proveedor}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          1 {ins.unidad_compra} = <strong>{ins.factor_conversion}</strong>{' '}
                          {ins.unidad_consumo}(s)
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-800">
                          {formatCurrency(ins.precio_compra)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <span className="inline-block px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 font-black">
                            {formatUnitCost(ins.costo_por_unidad_consumo)} / {ins.unidad_consumo}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px]">
                            {countFichas}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {countFichas > 0 && (
                              <button
                                onClick={() => handleRecalcularFichasPorInsumo(ins)}
                                disabled={recalculandoInsumoId === ins.id}
                                title="Recalcular fichas técnicas (costo de reposición) sin alterar lotes existentes"
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 border ${
                                  isOutdated
                                    ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 shadow-sm'
                                    : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                                }`}
                              >
                                <RefreshCw
                                  className={`w-3 h-3 ${
                                    recalculandoInsumoId === ins.id ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>Actualizar Fichas</span>
                              </button>
                            )}
                            <button
                              onClick={() => openHistorialInsumo(ins)}
                              className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg"
                              title="Ver historial de precios de compra"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => openEditInsumo(ins)}
                              className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg"
                              title="Editar insumo"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteInsumo(ins)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                              title="Eliminar insumo"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
      ) : (
        /* ========================================================= */
        /* SUB-VISTA B: EDITOR DE FICHAS TÉCNICAS (BOM)              */
        /* ========================================================= */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Columna izquierda: Selector de Prenda (Confección Propia) */}
          <div className="lg:col-span-4 bg-white p-4 rounded-3xl border border-slate-200 shadow-sm space-y-3 h-fit">
            <div className="space-y-2">
              <label className="block text-[10px] font-black text-slate-500 uppercase">
                1. Selecciona Prenda (Confección Propia)
              </label>
              <select
                value={filtroColegio}
                onChange={(e) => setFiltroColegio(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              >
                <option value="todos">Todos los colegios</option>
                {colegios.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchPrenda}
                  onChange={(e) => setSearchPrenda(e.target.value)}
                  placeholder="Buscar prenda..."
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
            </div>

            <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-2xl">
              {prendasConfeccion.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">
                  No hay prendas de confección propia para este filtro.
                </p>
              ) : (
                prendasConfeccion.map((p) => {
                  const totalTallas = p.variantes?.length || 0;
                  const conFicha = (p.variantes || []).filter((v) =>
                    fichasByVariante.has(v.id)
                  ).length;
                  const isSel = selectedProducto?.id === p.id;

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedProductoId(p.id);
                        setSelectedVarianteId(null);
                      }}
                      className={`w-full text-left p-3 transition-colors ${
                        isSel ? 'bg-indigo-50/90' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-bold truncate ${
                              isSel ? 'text-indigo-900' : 'text-slate-900'
                            }`}
                          >
                            {p.nombre}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate">
                            {p.colegios?.nombre || 'Sin colegio'}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                            conFicha === totalTallas && totalTallas > 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : conFicha > 0
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {conFicha}/{totalTallas}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Columna derecha: Selector de Talla + Editor BOM */}
          <div className="lg:col-span-8 space-y-4">
            {!selectedProducto || !selectedVariante ? (
              <div className="bg-white p-10 rounded-3xl border border-slate-200 text-center text-xs text-slate-500">
                Selecciona una prenda de confección propia para editar su Ficha Técnica por talla.
              </div>
            ) : (
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-5">
                {/* Encabezado prenda + selector de tallas */}
                <div className="space-y-2.5 border-b border-slate-100 pb-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-indigo-600">
                        {selectedProducto.colegios?.nombre || 'General'}
                      </span>
                      <h4 className="text-base font-black text-slate-900">
                        {selectedProducto.nombre}
                      </h4>
                    </div>
                    {variantesOrdenadas.length > 1 && (
                      <button
                        type="button"
                        onClick={openClonarModal}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold self-start sm:self-auto"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Clonar a otras tallas</span>
                      </button>
                    )}
                  </div>

                  <div>
                    <p className="text-[10px] font-bold text-slate-500 uppercase mb-1.5">
                      2. Talla a costear (verde = con Ficha Técnica):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {variantesOrdenadas.map((v) => {
                        const fichaVar = fichasByVariante.get(v.id);
                        const tieneFicha = Boolean(fichaVar);
                        const fichaDesactualizada = Boolean(fichaVar && outdatedFichaIds.has(fichaVar.id));
                        const active = selectedVariante.id === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setSelectedVarianteId(v.id)}
                            title={
                              fichaDesactualizada
                                ? 'Esta talla tiene insumos con precio desactualizado respecto al catálogo'
                                : undefined
                            }
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                              active
                                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                                : fichaDesactualizada
                                ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                                : tieneFicha
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <span>{v.talla}</span>
                            {fichaDesactualizada ? (
                              <AlertTriangle
                                className={`w-3 h-3 ${active ? 'text-amber-400' : 'text-amber-600'}`}
                              />
                            ) : tieneFicha ? (
                              <CheckCircle2
                                className={`w-3 h-3 ${active ? 'text-emerald-400' : 'text-emerald-600'}`}
                              />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {(() => {
                  const fichaActual = fichasByVariante.get(selectedVariante.id);
                  if (!fichaActual || !outdatedFichaIds.has(fichaActual.id)) return null;
                  return (
                    <div className="p-3 bg-amber-50 border border-amber-300 rounded-2xl text-xs text-amber-900 flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>
                          <strong>Precio de insumo desactualizado:</strong> Uno o más materiales de esta ficha
                          cambiaron de precio en el Catálogo de Insumos. Actualiza las fichas para que los{' '}
                          <strong>próximos lotes</strong> reflejen el nuevo costo (tu stock actual en bodega conserva su costo histórico).
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setVista('insumos')}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-[11px] shrink-0"
                      >
                        Ir a Insumos
                      </button>
                    </div>
                  );
                })()}

                {/* Sección A: Materiales Directos */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-black text-slate-800 uppercase tracking-wide">
                      A. Materiales Directos (Telas, Botones, Bordados)
                    </h5>
                    <span className="text-xs font-black text-slate-900">
                      Subtotal: {formatCurrency(totalesLive.subtotalMaterialesDirectos)}
                    </span>
                  </div>

                  {insumos.length === 0 ? (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 flex items-center justify-between gap-2">
                      <span>Primero agrega tus telas o materiales en el Catálogo de Insumos.</span>
                      <button
                        type="button"
                        onClick={() => setVista('insumos')}
                        className="px-2.5 py-1 bg-amber-600 text-white rounded-lg font-bold shrink-0"
                      >
                        Ir a Insumos
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={selectedInsumoToAdd}
                        onChange={(e) => setSelectedInsumoToAdd(e.target.value)}
                        className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900"
                      >
                        <option value="">-- Seleccionar insumo del catálogo --</option>
                        {insumos.map((ins) => (
                          <option key={ins.id} value={ins.id}>
                            {ins.nombre} ({formatUnitCost(ins.costo_por_unidad_consumo)} / {ins.unidad_consumo})
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={cantInsumoToAdd}
                          onChange={(e) => setCantInsumoToAdd(e.target.value)}
                          placeholder="Cant."
                          className="w-24 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={handleAddItemToDraft}
                          disabled={!selectedInsumoToAdd}
                          className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Agregar</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {draftItems.length > 0 && (
                    <div className="border border-slate-100 rounded-2xl overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
                          <tr>
                            <th className="py-2 px-3">Material</th>
                            <th className="py-2 px-3 w-28">Cantidad</th>
                            <th className="py-2 px-3 text-right">Costo Unit.</th>
                            <th className="py-2 px-3 text-right">Subtotal</th>
                            <th className="py-2 px-2 w-8"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {draftItems.map((it) => {
                            const cantNum = Math.max(0, parseFloat(it.cantidad) || 0);
                            const sub = Math.round(cantNum * it.costo_unitario_consumo);
                            return (
                              <tr key={it.localId}>
                                <td className="py-2 px-3 font-semibold text-slate-800">
                                  {it.nombre_insumo}
                                  <span className="text-[10px] text-slate-400 ml-1">
                                    ({it.unidad_consumo})
                                  </span>
                                </td>
                                <td className="py-2 px-3">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={it.cantidad}
                                    onChange={(e) =>
                                      setDraftItems((prev) =>
                                        prev.map((row) =>
                                          row.localId === it.localId
                                            ? { ...row, cantidad: e.target.value }
                                            : row
                                        )
                                      )
                                    }
                                    className="w-20 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900"
                                  />
                                </td>
                                <td className="py-2 px-3 text-right text-slate-600">
                                  {formatUnitCost(it.costo_unitario_consumo)}
                                </td>
                                <td className="py-2 px-3 text-right font-bold text-slate-900">
                                  {formatCurrency(sub)}
                                </td>
                                <td className="py-2 px-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftItems((prev) =>
                                        prev.filter((row) => row.localId !== it.localId)
                                      )
                                    }
                                    className="p-1 text-slate-400 hover:text-rose-600"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Merma / Desperdicio de corte */}
                  <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-black text-amber-900 uppercase">
                        Merma / Desperdicio de Corte (% solo sobre Telas)
                      </p>
                      <p className="text-[10px] text-amber-800/80">
                        Base telas: <strong>{formatCurrency(totalesLive.subtotalTelas)}</strong>
                        {totalesLive.subtotalTelas === 0 && draftItems.length > 0
                          ? ' · No hay insumos categoría "Tela" agregados.'
                          : ' · No aplica a bordados, botones ni empaques.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min="0"
                        max="50"
                        step="0.5"
                        value={mermaPct}
                        onChange={(e) => setMermaPct(e.target.value)}
                        className="w-20 px-2.5 py-1.5 bg-white border border-amber-300 rounded-xl text-xs font-black text-slate-900 text-center"
                      />
                      <span className="text-xs font-black text-amber-900">
                        % = {formatCurrency(totalesLive.costoMerma)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sección B y C: Insumos Menores (CIF) + Mano de Obra Directa (MOD) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* B. Insumos menores */}
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-black text-slate-800 uppercase">
                        B. Hilos, Agujas y Menores (CIF)
                      </h5>
                      <span className="text-xs font-black text-indigo-700">
                        {formatCurrency(totalesLive.costoInsumosMenores)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      No midas el hilo por centímetros: asigna un estimado fijo por prenda o % sobre materiales.
                    </p>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setMenoresModo('fijo')}
                        className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold border ${
                          menoresModo === 'fijo'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        $ Valor Fijo
                      </button>
                      <button
                        type="button"
                        onClick={() => setMenoresModo('porcentaje')}
                        className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold border ${
                          menoresModo === 'porcentaje'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        % de Materiales
                      </button>
                    </div>
                    <input
                      type="number"
                      min="0"
                      step={menoresModo === 'porcentaje' ? '0.5' : '100'}
                      value={menoresValor}
                      onChange={(e) => setMenoresValor(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    />
                  </div>

                  {/* C. Mano de Obra Directa */}
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-black text-slate-800 uppercase">
                        C. Mano de Obra Directa (MOD)
                      </h5>
                      <span className="text-xs font-black text-indigo-700">
                        {formatCurrency(totalesLive.costoManoObra)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      Incluye siempre el valor del corte y confección, aunque lo haga la dueña del taller.
                    </p>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setModModo('destajo')}
                        className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-1 ${
                          modModo === 'destajo'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        <DollarSign className="w-3 h-3" />
                        <span>Por Prenda</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setModModo('tiempo')}
                        className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-1 ${
                          modModo === 'tiempo'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        <span>Por Minutos</span>
                      </button>
                    </div>
                    {modModo === 'destajo' ? (
                      <input
                        type="number"
                        min="0"
                        step="500"
                        value={modValor}
                        onChange={(e) => setModValor(e.target.value)}
                        placeholder="Valor confección por prenda"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                      />
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                            Minutos totales
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={modMinutos}
                            onChange={(e) => setModMinutos(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                            Tarifa / Hora ($)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="500"
                            value={modTarifaHora}
                            onChange={(e) => setModTarifaHora(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Resumen de Costo Variable Unitario (Reposición HOY) vs Costo Real en Bodega */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-indigo-950 text-white space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-indigo-300">
                        Costo Ficha HOY (Reposición)
                      </p>
                      <p className="text-2xl font-black">
                        {formatCurrency(totalesLive.costoVariableTotal)}
                      </p>
                      <p className="text-[10px] text-slate-300">
                        Mat: {formatCurrency(totalesLive.subtotalMaterialesDirectos)} · Merma:{' '}
                        {formatCurrency(totalesLive.costoMerma)} · CIF:{' '}
                        {formatCurrency(totalesLive.costoInsumosMenores)} · MOD:{' '}
                        {formatCurrency(totalesLive.costoManoObra)}
                      </p>
                      {selectedVariante.stock > 0 && (
                        <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white/10 text-[10px]">
                          <span className="text-indigo-200">
                            Bodega ({selectedVariante.stock} und.):
                          </span>
                          <strong className="text-white">
                            {formatCurrency(Number(selectedVariante.costo_unitario) || 0)}
                          </strong>
                          {Math.abs((Number(selectedVariante.costo_unitario) || 0) - totalesLive.costoVariableTotal) > 1 && (
                            <span className="text-amber-300 font-bold">
                              (histórico intacto)
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <p className="text-[10px] font-bold uppercase text-indigo-300">
                        Precio Actual en POS ({selectedVariante.talla})
                      </p>
                      <p className="text-xl font-black">
                        {formatCurrency(precioActualVariante)}
                      </p>
                      <p
                        className={`text-[11px] font-bold ${
                          margenContribucionUnit > 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        Margen Contribución: {formatCurrency(margenContribucionUnit)} ({margenContribucionPct}%)
                      </p>
                      {precioActualVariante > 0 && totalesLive.costoVariableTotal > 0 && (
                        <span
                          className={`mt-1 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black ${
                            margenContribucionPct >= (parseFloat(margenObjetivo) || 0)
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                          }`}
                        >
                          {margenContribucionPct >= (parseFloat(margenObjetivo) || 0)
                            ? '✓ Cumple meta'
                            : 'Debajo de meta'}
                        </span>
                      )}
                    </div>

                    <div className="bg-white/10 p-3 rounded-2xl space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[10px] font-bold text-indigo-200 uppercase">
                          Margen Contribución (%)
                        </label>
                        <input
                          type="number"
                          min="5"
                          max="90"
                          value={margenObjetivo}
                          onChange={(e) => setMargenObjetivo(e.target.value)}
                          className="w-16 px-2 py-0.5 rounded-lg bg-white/90 text-slate-900 text-xs font-black text-center"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-300 flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5" />
                          Sugerido: {formatCurrency(precioSugeridoLive)}
                        </span>
                        {precioSugeridoLive > 0 && precioSugeridoLive !== precioActualVariante && (
                          <button
                            type="button"
                            onClick={handleAplicarPrecioSugerido}
                            className="px-2 py-1 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-lg text-[10px] font-black"
                          >
                            Aplicar
                          </button>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-300 leading-snug">
                        Cubre CVU y deja el % de contribución para gastos fijos y utilidad.
                      </p>
                    </div>
                  </div>

                  {/* Franja Referencial de Costo Absorbido (sin modificar el CVU guardado) */}
                  {cuotaFijaEfectiva > 0 && (() => {
                    const costoAbsorbido = totalesLive.costoVariableTotal + cuotaFijaEfectiva;
                    const utilidadNetaUnit = precioActualVariante - costoAbsorbido;
                    const margenNetoPct =
                      precioActualVariante > 0
                        ? Math.round((utilidadNetaUnit / precioActualVariante) * 100)
                        : 0;
                    const colorNeto =
                      margenNetoPct >= 15
                        ? 'text-emerald-400'
                        : margenNetoPct > 0
                        ? 'text-amber-300'
                        : 'text-rose-400';

                    return (
                      <div className="pt-3 border-t border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                        <div className="text-indigo-100">
                          <span className="font-bold uppercase text-[10px] text-indigo-300 block sm:inline sm:mr-2">
                            Ref. Costo Absorbido (con Gastos Fijos):
                          </span>
                          <span>
                            CVU <strong>{formatCurrency(totalesLive.costoVariableTotal)}</strong> + Cuota Fija Ref.{' '}
                            <strong>{formatCurrency(cuotaFijaEfectiva)}/und.</strong> ={' '}
                            <strong className="text-white">
                              Costo Total Absorbido: {formatCurrency(costoAbsorbido)}
                            </strong>
                          </span>
                        </div>
                        <div className={`font-black shrink-0 ${colorNeto}`}>
                          Utilidad Neta Est. / Prenda: {formatCurrency(utilidadNetaUnit)} ({margenNetoPct}%)
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Aviso para asignar costo de esta ficha a lotes que nacieron en $0 */}
                {(() => {
                  const pendientes = lotesSinCostoByVariante.get(selectedVariante.id) || [];
                  if (pendientes.length === 0 || totalesLive.costoVariableTotal <= 0) return null;
                  return (
                    <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-black">
                            Esta talla tiene {pendientes.length} lote(s) activo(s) sin costo ($0):
                          </p>
                          <p className="text-[11px] text-amber-900 mt-0.5">
                            {pendientes
                              .map((l) => `${l.codigo_lote} (${l.cantidad_disponible} und.)`)
                              .join(' · ')}
                            . Puedes congelar el costo de esta ficha únicamente en esos lotes (sin tocar lotes que ya tienen costo).
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={asignandoCostoCero}
                        onClick={handleAsignarCostoALotesCero}
                        className="px-3 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl font-bold text-[11px] shrink-0 shadow-sm"
                      >
                        {asignandoCostoCero
                          ? 'Asignando...'
                          : `Asignar costo (${formatCurrency(totalesLive.costoVariableTotal)}) a lotes en $0`}
                      </button>
                    </div>
                  );
                })()}

                {/* Notas y Botón Guardar */}
                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                  <input
                    type="text"
                    value={fichaNotas}
                    onChange={(e) => setFichaNotas(e.target.value)}
                    placeholder="Notas opcionales de confección (ej. cuello reforzado, doble costura)..."
                    className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleSaveFicha}
                    disabled={savingFicha}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-md shadow-indigo-500/20 flex items-center justify-center gap-2 shrink-0"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingFicha ? 'Guardando...' : 'Guardar Ficha (Costo de Reposición)'}</span>
                  </button>
                </div>

                {feedbackMsg && (
                  <div
                    className={`p-3 rounded-2xl text-xs font-bold border ${
                      feedbackMsg.type === 'ok'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                    }`}
                  >
                    {feedbackMsg.text}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL CREAR / EDITAR INSUMO                               */}
      {/* ========================================================= */}
      {showInsumoModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveInsumo}
            className="bg-white w-full max-w-lg rounded-3xl shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-slate-900">
                {editingInsumo ? 'Editar Insumo' : 'Nuevo Insumo Directo'}
              </h4>
              <button
                type="button"
                onClick={() => setShowInsumoModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                  Nombre del Insumo *
                </label>
                <input
                  type="text"
                  required
                  value={insNombre}
                  onChange={(e) => setInsNombre(e.target.value)}
                  placeholder="Ej. Tela Lino Azul Oscuro, Botón Camisa #18, Escudo Colegio X"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Categoría
                  </label>
                  <select
                    value={insCategoria}
                    onChange={(e) => setInsCategoria(e.target.value as CategoriaInsumo)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  >
                    {Object.entries(CATEGORIA_INSUMO_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Proveedor (Opcional)
                  </label>
                  <input
                    type="text"
                    value={insProveedor}
                    onChange={(e) => setInsProveedor(e.target.value)}
                    placeholder="Ej. Textil Medellín"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>
              </div>

              {/* Atajos rápidos de conversión */}
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Atajo rápido de conversión Compra → Consumo:
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS_UNIDADES.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setInsUnidadCompra(p.unidadCompra);
                        setInsUnidadConsumo(p.unidadConsumo);
                        setInsFactor(p.factor);
                      }}
                      className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 rounded-lg text-[10px] font-bold border border-indigo-200"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    Unidad Compra
                  </label>
                  <input
                    type="text"
                    value={insUnidadCompra}
                    onChange={(e) => setInsUnidadCompra(e.target.value)}
                    placeholder="rollo"
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    Trae cuántas...
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={insFactor}
                    onChange={(e) => setInsFactor(e.target.value)}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    Unidad Consumo
                  </label>
                  <input
                    type="text"
                    value={insUnidadConsumo}
                    onChange={(e) => setInsUnidadConsumo(e.target.value)}
                    placeholder="metro"
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                  Precio que pagas por 1 {insUnidadCompra || 'unidad'} ($) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={insPrecioCompra}
                  onChange={(e) => setInsPrecioCompra(e.target.value)}
                  placeholder="Ej. 450000"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-slate-900"
                />
              </div>

              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-800 flex items-center gap-1.5">
                  <Calculator className="w-4 h-4" />
                  <span>Costo calculado por {insUnidadConsumo || 'unidad'}:</span>
                </span>
                <span className="text-sm font-black text-emerald-900">
                  {formatUnitCost(
                    calcularCostoPorConsumo(
                      parseFloat(insPrecioCompra) || 0,
                      parseFloat(insFactor) || 0
                    )
                  )}
                </span>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowInsumoModal(false)}
                className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingInsumo}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-sm"
              >
                {savingInsumo ? 'Guardando...' : editingInsumo ? 'Actualizar Insumo' : 'Guardar Insumo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL HISTORIAL DE PRECIOS DE COMPRA POR INSUMO           */}
      {/* ========================================================= */}
      {historialInsumoTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase text-emerald-700">
                  Auditoría Histórica de Costos
                </span>
                <h4 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <History className="w-4 h-4 text-emerald-600" />
                  <span>Historial de precios: {historialInsumoTarget.nombre}</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  Precio vigente: <strong>{formatCurrency(historialInsumoTarget.precio_compra)}</strong> por{' '}
                  {historialInsumoTarget.unidad_compra} ({formatUnitCost(historialInsumoTarget.costo_por_unidad_consumo)} /{' '}
                  {historialInsumoTarget.unidad_consumo})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistorialInsumoTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto border border-slate-100 rounded-2xl">
              {loadingHistorial ? (
                <p className="p-8 text-center text-xs text-slate-400">Cargando historial...</p>
              ) : historialPrecios.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">
                  Aún no hay cambios registrados para este insumo (aparecerán cada vez que actualices su precio).
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Fecha</th>
                      <th className="py-2.5 px-3 text-right">Anterior</th>
                      <th className="py-2.5 px-3 text-right">Nuevo</th>
                      <th className="py-2.5 px-3 text-center">Variación</th>
                      <th className="py-2.5 px-3 text-right">Consumo</th>
                      <th className="py-2.5 px-3">Usuario / Nota</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historialPrecios.map((h) => {
                      const ant = Number(h.precio_compra_anterior) || 0;
                      const nvo = Number(h.precio_compra_nuevo) || 0;
                      const diff = nvo - ant;
                      const pct = ant > 0 ? Math.round((diff / ant) * 100) : null;
                      return (
                        <tr key={h.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 whitespace-nowrap text-slate-600">
                            {formatDateTime(h.created_at)}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-500">
                            {ant > 0 ? formatCurrency(ant) : 'Inicial'}
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-slate-900">
                            {formatCurrency(nvo)}
                          </td>
                          <td className="py-2 px-3 text-center whitespace-nowrap">
                            {ant === 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                                Registro
                              </span>
                            ) : (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  diff > 0
                                    ? 'bg-rose-50 text-rose-700'
                                    : diff < 0
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {diff > 0 ? '+' : ''}
                                {formatCurrency(diff)}
                                {pct !== null ? ` (${diff > 0 ? '+' : ''}${pct}%)` : ''}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700 font-semibold">
                            {formatUnitCost(h.costo_consumo_nuevo)}
                          </td>
                          <td className="py-2 px-3 text-[11px] text-slate-600">
                            <span className="font-semibold text-slate-800">{h.usuario_nombre || 'Admin'}</span>
                            {h.proveedor ? ` · ${h.proveedor}` : ''}
                            {h.notas ? <div className="text-[10px] text-slate-400">{h.notas}</div> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <button
              type="button"
              onClick={() => setHistorialInsumoTarget(null)}
              className="w-full py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL CLONAR FICHA A OTRAS TALLAS                         */}
      {/* ========================================================= */}
      {showClonarModal && selectedProducto && selectedVariante && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-slate-900">
                Clonar Ficha de Talla {selectedVariante.talla}
              </h4>
              <button
                onClick={() => setShowClonarModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Copia los materiales, insumos menores y mano de obra actuales hacia las tallas seleccionadas de{' '}
              <strong>{selectedProducto.nombre}</strong>. Luego solo ajusta los metros de tela de cada talla.
            </p>
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {variantesOrdenadas
                .filter((v) => v.id !== selectedVariante.id)
                .map((v) => {
                  const checked = clonarTargetIds.includes(v.id);
                  const yaTiene = fichasByVariante.has(v.id);
                  return (
                    <label
                      key={v.id}
                      className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setClonarTargetIds((prev) => [...prev, v.id]);
                            } else {
                              setClonarTargetIds((prev) => prev.filter((id) => id !== v.id));
                            }
                          }}
                          className="rounded text-indigo-600"
                        />
                        <span className="font-bold text-slate-900">Talla {v.talla}</span>
                      </div>
                      {yaTiene && (
                        <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                          Sobrescribirá ficha
                        </span>
                      )}
                    </label>
                  );
                })}
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowClonarModal(false)}
                className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={clonando || clonarTargetIds.length === 0}
                onClick={handleClonarTallas}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black"
              >
                {clonando ? 'Clonando...' : `Clonar a ${clonarTargetIds.length} talla(s)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
