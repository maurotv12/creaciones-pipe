'use client';

import React, { useState, useEffect } from 'react';
import {
  Plus,
  Package,
  School,
  Search,
  AlertTriangle,
  Edit2,
  Trash2,
  X,
  Lock,
  History,
  Scissors,
  ShoppingBag,
  Calculator,
  ArrowUpCircle,
  ArrowDownCircle,
  SlidersHorizontal,
  Wrench,
  CheckCircle2,
  XCircle,
  Archive,
  ArchiveRestore,
  Layers,
  Download,
  QrCode
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Colegio, Categoria, Producto, Variante, MovimientoInventario, PrendaRevision, FichaTecnica } from '@/lib/types';
import { formatCurrency, formatDateTime, sortVariantes, formatNumeroVenta } from '@/lib/formatters';
import { registrarMovimientoInventario } from '@/lib/kardex';
import { exportToCsv } from '@/lib/exportCsv';
import { ensureVariantesQrCodes, buscarVariantePorQr, normalizeScannedQr } from '@/lib/qrHelper';
import { isMissingTableError } from '@/lib/costingHelper';
import { useAuth } from '@/lib/authContext';
import { PinLoginModal } from './PinLoginModal';
import { QrScannerModal } from './QrScannerModal';

interface AsistenteCostoProps {
  tipoOrigen: 'confeccion_propia' | 'reventa';
  onAplicarCosto: (costoTotal: number) => void;
}

const AsistenteCosto: React.FC<AsistenteCostoProps> = ({ tipoOrigen, onAplicarCosto }) => {
  const [abierto, setAbierto] = useState(false);
  const [tela, setTela] = useState('');
  const [confeccion, setConfeccion] = useState('');
  const [bordado, setBordado] = useState('');
  const [insumos, setInsumos] = useState('');
  const [compraProv, setCompraProv] = useState('');
  const [flete, setFlete] = useState('');

  const totalCalculado =
    tipoOrigen === 'confeccion_propia'
      ? (parseFloat(tela) || 0) +
        (parseFloat(confeccion) || 0) +
        (parseFloat(bordado) || 0) +
        (parseFloat(insumos) || 0)
      : (parseFloat(compraProv) || 0) + (parseFloat(flete) || 0);

  return (
    <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-2.5">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        className="w-full flex items-center justify-between text-xs font-bold text-indigo-800"
      >
        <span className="flex items-center gap-1.5">
          <Calculator className="w-4 h-4 text-indigo-600" />
          <span>
            {tipoOrigen === 'confeccion_propia'
              ? 'Costo rápido estimado (sin Ficha Técnica)'
              : 'Guía de costo (Reventa)'}
          </span>
        </span>
        <span className="text-[10px] underline">{abierto ? 'Ocultar' : 'Calcular costo'}</span>
      </button>

      {abierto && (
        <div className="space-y-2.5 pt-1 border-t border-indigo-200/70">
          {tipoOrigen === 'confeccion_propia' ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  Tela / Corte ($):
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Ej: 10000"
                  value={tela}
                  onChange={(e) => setTela(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  Confección / Taller ($):
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Ej: 7000"
                  value={confeccion}
                  onChange={(e) => setConfeccion(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  Bordado / Estampado ($):
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Ej: 2500"
                  value={bordado}
                  onChange={(e) => setBordado(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  Insumos (hilo, botones, bolsa):
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Ej: 1500"
                  value={insumos}
                  onChange={(e) => setInsumos(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  Compra a proveedor ($):
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Ej: 18000"
                  value={compraProv}
                  onChange={(e) => setCompraProv(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  Transporte / Empaque ($):
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Ej: 1000"
                  value={flete}
                  onChange={(e) => setFlete(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-bold text-indigo-900">
              Suma: {formatCurrency(totalCalculado)}
            </span>
            <button
              type="button"
              onClick={() => onAplicarCosto(totalCalculado)}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold rounded-lg transition-colors"
            >
              Aplicar al costo
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const InventarioModule: React.FC = () => {
  const [colegios, setColegios] = useState<Colegio[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [selectedColegio, setSelectedColegio] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [highlightedVarianteId, setHighlightedVarianteId] = useState<string | null>(null);
  const [fichasByVariante, setFichasByVariante] = useState<Map<string, FichaTecnica>>(new Map());

  // Modal Ingreso Masivo de Lote por Prenda (Tabla de todas sus tallas)
  const [loteProducto, setLoteProducto] = useState<Producto | null>(null);
  const [loteCantidades, setLoteCantidades] = useState<Record<string, string>>({});
  const [loteCostos, setLoteCostos] = useState<Record<string, string>>({});
  const [loteMotivo, setLoteMotivo] = useState('');
  const [savingLote, setSavingLote] = useState(false);

  const { isAdmin, currentUser } = useAuth();
  const [showAdminPinModal, setShowAdminPinModal] = useState(false);
  const [actionAfterPin, setActionAfterPin] = useState<'colegio' | 'prenda' | null>(null);
  const [authorizedAdminName, setAuthorizedAdminName] = useState<string | null>(null);

  // Modales creación
  const [showNuevoColegioModal, setShowNuevoColegioModal] = useState(false);
  const [nuevoColegioNombre, setNuevoColegioNombre] = useState('');
  const [nuevoColegioContacto, setNuevoColegioContacto] = useState('');

  const [showNuevoProductoModal, setShowNuevoProductoModal] = useState(false);
  const [prodColegioId, setProdColegioId] = useState('');
  const [prodCategoriaId, setProdCategoriaId] = useState('');
  const [prodNombre, setProdNombre] = useState('');
  const [prodDescripcion, setProdDescripcion] = useState('');
  const [prodTipoOrigen, setProdTipoOrigen] = useState<'confeccion_propia' | 'reventa'>('confeccion_propia');

  // Tallas para el nuevo producto
  const [variantesForm, setVariantesForm] = useState<
    { talla: string; precio: string; costo: string; stock: string; stockMinimo: string }[]
  >([
    { talla: 'Talla 8', precio: '32000', costo: '', stock: '5', stockMinimo: '2' },
    { talla: 'Talla 10', precio: '34000', costo: '', stock: '5', stockMinimo: '2' },
    { talla: 'Talla 12', precio: '36000', costo: '', stock: '5', stockMinimo: '2' },
  ]);

  // Modal para agregar talla a prenda existente
  const [selectedProductoForTalla, setSelectedProductoForTalla] = useState<Producto | null>(null);
  const [nuevaTallaNombre, setNuevaTallaNombre] = useState('');
  const [nuevaTallaPrecio, setNuevaTallaPrecio] = useState('');
  const [nuevaTallaCosto, setNuevaTallaCosto] = useState('');
  const [nuevaTallaStock, setNuevaTallaStock] = useState('5');
  const [nuevaTallaMinimo, setNuevaTallaMinimo] = useState('2');

  // Modal editar prenda existente (Solo Admin, doble confirmación al cambiar colegio)
  const [editingProducto, setEditingProducto] = useState<Producto | null>(null);
  const [editProdNombre, setEditProdNombre] = useState('');
  const [editProdDescripcion, setEditProdDescripcion] = useState('');
  const [editProdColegioId, setEditProdColegioId] = useState('');
  const [editProdCategoriaId, setEditProdCategoriaId] = useState('');
  const [editProdTipoOrigen, setEditProdTipoOrigen] = useState<'confeccion_propia' | 'reventa'>('confeccion_propia');
  const [confirmCambioColegio, setConfirmCambioColegio] = useState(false);
  const [savingProductoEdit, setSavingProductoEdit] = useState(false);

  // Modal editar talla existente (Solo Admin)
  const [editingTallaTarget, setEditingTallaTarget] = useState<{
    producto: Producto;
    variante: Variante;
  } | null>(null);
  const [editTallaNombre, setEditTallaNombre] = useState('');
  const [editTallaPrecio, setEditTallaPrecio] = useState('');
  const [editTallaCosto, setEditTallaCosto] = useState('');
  const [editTallaStockMinimo, setEditTallaStockMinimo] = useState('2');
  const [savingTallaEdit, setSavingTallaEdit] = useState(false);

  // Modal ajuste avanzado de stock: Sumar Lote o Fijar Conteo Exacto (Solo Admin)
  const [stockModalTarget, setStockModalTarget] = useState<{
    producto: Producto;
    variante: Variante;
  } | null>(null);
  const [stockModo, setStockModo] = useState<'sumar' | 'fijar'>('sumar');
  const [stockCantidadInput, setStockCantidadInput] = useState('');
  const [stockMotivo, setStockMotivo] = useState('');
  const [savingStock, setSavingStock] = useState(false);

  // Modal Kardex / Historial de Movimientos (Solo Admin)
  const [showKardexModal, setShowKardexModal] = useState(false);
  const [movimientos, setMovimientos] = useState<MovimientoInventario[]>([]);
  const [loadingKardex, setLoadingKardex] = useState(false);
  const [kardexSearch, setKardexSearch] = useState('');
  const [kardexTipoFiltro, setKardexTipoFiltro] = useState('todos');

  // Modal Prendas en Arreglo / Revisión (Solo Admin)
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [prendasRevision, setPrendasRevision] = useState<PrendaRevision[]>([]);
  const [loadingRevision, setLoadingRevision] = useState(false);
  const [revisionFiltro, setRevisionFiltro] = useState<'pendiente_arreglo' | 'todas'>('pendiente_arreglo');
  const [resolvingRevisionId, setResolvingRevisionId] = useState<string | null>(null);

  useEffect(() => {
    loadAll();
    if (isAdmin) {
      loadRevision();
    }
  }, [isAdmin]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [colRes, catRes, prodRes] = await Promise.all([
        supabase.from('colegios').select('*').order('nombre'),
        supabase.from('categorias').select('*').order('nombre'),
        supabase
          .from('productos')
          .select(`
            *,
            colegios (*),
            categorias (*),
            variantes (*)
          `)
          .order('nombre'),
      ]);

      if (colRes.data) setColegios(colRes.data);
      if (catRes.data) setCategorias(catRes.data);
      if (prodRes.data) {
        const sortedProds = (prodRes.data as Producto[]).map((p) => ({
          ...p,
          variantes: sortVariantes(p.variantes),
        }));
        setProductos(sortedProds);
        if (colRes.data && colRes.data.length > 0 && !prodColegioId) {
          setProdColegioId(colRes.data[0].id);
        }
        if (catRes.data && catRes.data.length > 0 && !prodCategoriaId) {
          setProdCategoriaId(catRes.data[0].id);
        }
      }

      if (isAdmin) {
        const ficRes = await supabase
          .from('fichas_tecnicas')
          .select('id, variante_id, producto_id, subtotal_materiales_directos, costo_insumos_menores, costo_mano_obra, costo_variable_total, updated_at');
        if (!ficRes.error && ficRes.data) {
          const map = new Map<string, FichaTecnica>();
          for (const f of ficRes.data as FichaTecnica[]) {
            map.set(f.variante_id, f);
          }
          setFichasByVariante(map);
        } else if (ficRes.error && !isMissingTableError(ficRes.error)) {
          console.warn('Aviso al cargar fichas_tecnicas:', ficRes.error.message);
        }
      }
    } catch (err) {
      console.error('Error al cargar inventario:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadKardex = async () => {
    setLoadingKardex(true);
    try {
      const { data, error } = await supabase
        .from('movimientos_inventario')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(150);

      if (error) {
        console.warn('Error cargando Kardex:', error.message);
        setMovimientos([]);
      } else if (data) {
        setMovimientos(data as MovimientoInventario[]);
      }
    } catch (err) {
      console.error('Error en Kardex:', err);
    } finally {
      setLoadingKardex(false);
    }
  };

  const loadRevision = async () => {
    setLoadingRevision(true);
    try {
      const { data, error } = await supabase
        .from('prendas_revision')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) {
        console.warn('Aviso prendas_revision:', error.message);
        setPrendasRevision([]);
      } else if (data) {
        setPrendasRevision(data as PrendaRevision[]);
      }
    } catch (err) {
      console.warn('No se pudo cargar prendas en revisión:', err);
    } finally {
      setLoadingRevision(false);
    }
  };

  const handleReingresarArreglo = async (rev: PrendaRevision) => {
    if (!isAdmin) return;
    setResolvingRevisionId(rev.id);
    try {
      let stockAnterior = 0;
      let stockNuevo = rev.cantidad;
      let productoId = rev.producto_id || '';

      if (rev.variante_id) {
        const { data: varRow, error: varErr } = await supabase
          .from('variantes')
          .select('stock, producto_id')
          .eq('id', rev.variante_id)
          .single();

        if (varErr || !varRow) {
          throw new Error('No se encontró la talla en el inventario para reingresar.');
        }
        stockAnterior = varRow.stock || 0;
        stockNuevo = stockAnterior + rev.cantidad;
        productoId = varRow.producto_id || productoId;

        const { error: updVarErr } = await supabase
          .from('variantes')
          .update({ stock: stockNuevo })
          .eq('id', rev.variante_id);

        if (updVarErr) throw updVarErr;

        await registrarMovimientoInventario({
          varianteId: rev.variante_id,
          productoId,
          productoNombre: rev.producto_nombre,
          talla: rev.talla,
          tipo: 'reingreso_arreglo',
          cantidad: rev.cantidad,
          stockAnterior,
          stockNuevo,
          motivo: `Reingreso tras arreglo (${rev.numero_venta ? formatNumeroVenta(rev.numero_venta) : 'Devolución'})`,
          usuarioId: currentUser?.id,
          usuarioNombre: currentUser?.nombre || 'Administrador',
        });
      }

      const { error: revErr } = await supabase
        .from('prendas_revision')
        .update({
          estado: 'reingresada',
          resuelto_por: currentUser?.nombre || 'Administrador',
          resuelto_at: new Date().toISOString(),
        })
        .eq('id', rev.id);

      if (revErr) throw revErr;

      await Promise.all([loadRevision(), loadAll()]);
    } catch (err: any) {
      alert('Error al reingresar prenda arreglada: ' + err.message);
    } finally {
      setResolvingRevisionId(null);
    }
  };

  const handleMarcarPerdidaTotal = async (rev: PrendaRevision) => {
    if (!isAdmin) return;
    if (!confirm(`¿Confirmas marcar ${rev.cantidad}x ${rev.producto_nombre} (Talla ${rev.talla}) como pérdida total? No volverá al stock vendible.`)) {
      return;
    }
    setResolvingRevisionId(rev.id);
    try {
      const { error } = await supabase
        .from('prendas_revision')
        .update({
          estado: 'perdida_total',
          resuelto_por: currentUser?.nombre || 'Administrador',
          resuelto_at: new Date().toISOString(),
        })
        .eq('id', rev.id);

      if (error) throw error;

      if (rev.variante_id && rev.producto_id) {
        await registrarMovimientoInventario({
          varianteId: rev.variante_id,
          productoId: rev.producto_id,
          productoNombre: rev.producto_nombre,
          talla: rev.talla,
          tipo: 'devolucion_merma',
          cantidad: 0,
          stockAnterior: 0,
          stockNuevo: 0,
          motivo: `Baja definitiva desde Revisión (${rev.motivo || 'Irreparable'})`,
          usuarioId: currentUser?.id,
          usuarioNombre: currentUser?.nombre || 'Administrador',
        });
      }

      await loadRevision();
    } catch (err: any) {
      alert('Error al marcar como pérdida total: ' + err.message);
    } finally {
      setResolvingRevisionId(null);
    }
  };

  // Crear Colegio
  const handleCrearColegio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nuevoColegioNombre.trim()) return;

    try {
      const { data, error } = await supabase
        .from('colegios')
        .insert({
          nombre: nuevoColegioNombre.trim(),
          contacto: nuevoColegioContacto.trim() || null,
        })
        .select()
        .single();

      if (error) throw error;
      setColegios((prev) => [...prev, data].sort((a, b) => a.nombre.localeCompare(b.nombre)));
      setNuevoColegioNombre('');
      setNuevoColegioContacto('');
      setShowNuevoColegioModal(false);
    } catch (err: any) {
      if (err?.message?.includes('Failed to fetch') || err?.message?.includes('fetch failed')) {
        alert(
          '⚠️ No se pudo conectar con la base de datos de Supabase (Failed to fetch).\n\n' +
            'Verifica que tu proyecto en Supabase no esté en pausa.'
        );
      } else {
        alert('Error creando colegio: ' + err.message);
      }
    }
  };

  // Ajustar stock rápido (+1 o -1) - Solo Administrador (con registro en Kardex y orden estable)
  const handleAjustarStock = async (prod: Producto, variante: Variante, nuevoStock: number) => {
    if (!isAdmin) {
      alert('Acción restringida: Solo el Administrador puede modificar manualmente las cantidades de inventario.');
      return;
    }
    if (nuevoStock < 0 || nuevoStock === variante.stock) return;

    try {
      const { error } = await supabase
        .from('variantes')
        .update({ stock: nuevoStock })
        .eq('id', variante.id);

      if (error) throw error;

      const delta = nuevoStock - variante.stock;
      await registrarMovimientoInventario({
        varianteId: variante.id,
        productoId: prod.id,
        productoNombre: `${prod.nombre} (${prod.colegios?.nombre || 'General'})`,
        talla: variante.talla,
        tipo: 'ajuste_manual',
        cantidad: delta,
        stockAnterior: variante.stock,
        stockNuevo: nuevoStock,
        motivo: delta > 0 ? 'Ajuste rápido (+1)' : 'Ajuste rápido (-1)',
        usuarioId: currentUser?.id,
        usuarioNombre: currentUser?.nombre || 'Administrador',
      });

      setProductos((prev) =>
        prev.map((p) =>
          p.id === prod.id
            ? {
                ...p,
                variantes: sortVariantes(
                  p.variantes?.map((v) => (v.id === variante.id ? { ...v, stock: nuevoStock } : v))
                ),
              }
            : p
        )
      );
    } catch (err: any) {
      alert('Error ajustando stock: ' + err.message);
    }
  };

  // Ajuste masivo / exacto de stock desde Modal (Sumar lote o Fijar conteo)
  const handleGuardarStockAvanzado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !stockModalTarget) return;

    const { producto, variante } = stockModalTarget;
    const cantidadNum = parseInt(stockCantidadInput, 10);

    if (isNaN(cantidadNum) || cantidadNum < 0) {
      alert('Ingresa una cantidad numérica válida (0 o mayor).');
      return;
    }

    if (stockModo === 'sumar' && cantidadNum === 0) {
      alert('Ingresa una cantidad mayor a 0 para sumar al stock.');
      return;
    }

    const stockAnterior = variante.stock;
    const stockNuevo = stockModo === 'sumar' ? stockAnterior + cantidadNum : cantidadNum;
    const delta = stockNuevo - stockAnterior;

    setSavingStock(true);
    try {
      const { error } = await supabase
        .from('variantes')
        .update({ stock: stockNuevo })
        .eq('id', variante.id);

      if (error) throw error;

      await registrarMovimientoInventario({
        varianteId: variante.id,
        productoId: producto.id,
        productoNombre: `${producto.nombre} (${producto.colegios?.nombre || 'General'})`,
        talla: variante.talla,
        tipo: stockModo === 'sumar' ? 'entrada_lote' : 'ajuste_conteo',
        cantidad: delta,
        stockAnterior,
        stockNuevo,
        motivo:
          stockMotivo.trim() ||
          (stockModo === 'sumar' ? 'Ingreso de lote a inventario' : 'Ajuste por conteo físico'),
        usuarioId: currentUser?.id,
        usuarioNombre: currentUser?.nombre || 'Administrador',
      });

      setProductos((prev) =>
        prev.map((p) =>
          p.id === producto.id
            ? {
                ...p,
                variantes: sortVariantes(
                  p.variantes?.map((v) => (v.id === variante.id ? { ...v, stock: stockNuevo } : v))
                ),
              }
            : p
        )
      );

      setStockModalTarget(null);
      setStockCantidadInput('');
      setStockMotivo('');
    } catch (err: any) {
      alert('Error actualizando stock: ' + err.message);
    } finally {
      setSavingStock(false);
    }
  };

  // Editar Prenda (Solo Admin, doble confirmación si cambia el colegio)
  const abrirModalEditarProducto = (prod: Producto) => {
    setEditingProducto(prod);
    setEditProdNombre(prod.nombre);
    setEditProdDescripcion(prod.descripcion || '');
    setEditProdColegioId(prod.colegio_id);
    setEditProdCategoriaId(prod.categoria_id || '');
    setEditProdTipoOrigen(prod.tipo_origen === 'reventa' ? 'reventa' : 'confeccion_propia');
    setConfirmCambioColegio(false);
  };

  const ejecutarGuardadoEdicionProducto = async () => {
    if (!isAdmin || !editingProducto) return;
    setSavingProductoEdit(true);
    try {
      const updatePayload: any = {
        nombre: editProdNombre.trim(),
        descripcion: editProdDescripcion.trim() || null,
        colegio_id: editProdColegioId,
        categoria_id: editProdCategoriaId || null,
        tipo_origen: editProdTipoOrigen,
      };

      let { error } = await supabase
        .from('productos')
        .update(updatePayload)
        .eq('id', editingProducto.id);

      // Fallback si falta columna tipo_origen aún en Supabase
      if (error && (error.message?.includes('tipo_origen') || error.code === 'PGRST204')) {
        delete updatePayload.tipo_origen;
        const retry = await supabase
          .from('productos')
          .update(updatePayload)
          .eq('id', editingProducto.id);
        error = retry.error;
      }

      if (error) throw error;

      setEditingProducto(null);
      setConfirmCambioColegio(false);
      await loadAll();
    } catch (err: any) {
      alert('Error actualizando prenda: ' + err.message);
    } finally {
      setSavingProductoEdit(false);
    }
  };

  const handleSubmitEditarProducto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProducto || !editProdNombre.trim() || !editProdColegioId) {
      alert('El nombre y el colegio son obligatorios.');
      return;
    }

    const colegioCambio = editProdColegioId !== editingProducto.colegio_id;
    if (colegioCambio && !confirmCambioColegio) {
      setConfirmCambioColegio(true);
      return;
    }

    await ejecutarGuardadoEdicionProducto();
  };

  // Editar Talla existente (Solo Admin)
  const abrirModalEditarTalla = (producto: Producto, variante: Variante) => {
    setEditingTallaTarget({ producto, variante });
    setEditTallaNombre(variante.talla);
    setEditTallaPrecio(variante.precio.toString());
    setEditTallaCosto(
      variante.costo_unitario && Number(variante.costo_unitario) > 0
        ? Number(variante.costo_unitario).toString()
        : ''
    );
    setEditTallaStockMinimo(variante.stock_minimo.toString());
  };

  const handleGuardarTallaEditada = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !editingTallaTarget) return;

    const nombreTalla = editTallaNombre.trim();
    const numPrecio = parseFloat(editTallaPrecio);
    const fichaAsociada =
      editingTallaTarget.producto.tipo_origen !== 'reventa'
        ? fichasByVariante.get(editingTallaTarget.variante.id)
        : undefined;
    const numCosto = fichaAsociada
      ? Number(fichaAsociada.costo_variable_total) || 0
      : parseFloat(editTallaCosto) || 0;
    const numMin = parseInt(editTallaStockMinimo, 10);

    if (!nombreTalla || isNaN(numPrecio) || numPrecio < 0) {
      alert('Ingresa un nombre de talla y un precio válido.');
      return;
    }

    setSavingTallaEdit(true);
    try {
      const updatePayload: any = {
        talla: nombreTalla,
        precio: numPrecio,
        costo_unitario: Math.max(0, numCosto),
        stock_minimo: isNaN(numMin) ? 2 : Math.max(0, numMin),
      };

      let { error } = await supabase
        .from('variantes')
        .update(updatePayload)
        .eq('id', editingTallaTarget.variante.id);

      if (error && (error.message?.includes('costo_unitario') || error.code === 'PGRST204')) {
        delete updatePayload.costo_unitario;
        const retry = await supabase
          .from('variantes')
          .update(updatePayload)
          .eq('id', editingTallaTarget.variante.id);
        error = retry.error;
      }

      if (error) throw error;

      setProductos((prev) =>
        prev.map((p) =>
          p.id === editingTallaTarget.producto.id
            ? {
                ...p,
                variantes: sortVariantes(
                  p.variantes?.map((v) =>
                    v.id === editingTallaTarget.variante.id
                      ? {
                          ...v,
                          talla: nombreTalla,
                          precio: numPrecio,
                          costo_unitario: Math.max(0, numCosto),
                          stock_minimo: isNaN(numMin) ? 2 : Math.max(0, numMin),
                        }
                      : v
                  )
                ),
              }
            : p
        )
      );
      setEditingTallaTarget(null);
    } catch (err: any) {
      alert('Error actualizando talla: ' + err.message);
    } finally {
      setSavingTallaEdit(false);
    }
  };

  // Añadir fila de talla en el formulario de nueva prenda
  const addTallaRow = () => {
    setVariantesForm((prev) => [
      ...prev,
      { talla: '', precio: '35000', costo: '', stock: '4', stockMinimo: '2' },
    ]);
  };

  const removeTallaRow = (index: number) => {
    setVariantesForm((prev) => prev.filter((_, i) => i !== index));
  };

  const updateTallaRow = (index: number, field: string, value: string) => {
    setVariantesForm((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  };

  // Crear Prenda con sus tallas (ordenadas ascendente y con registro en Kardex)
  const handleCrearProducto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodNombre.trim() || !prodColegioId) {
      alert('Por favor ingresa el nombre de la prenda y selecciona el colegio.');
      return;
    }

    try {
      const prodPayload: any = {
        colegio_id: prodColegioId,
        categoria_id: prodCategoriaId || null,
        nombre: prodNombre.trim(),
        descripcion: prodDescripcion.trim() || null,
        tipo_origen: prodTipoOrigen,
      };

      let { data: prodData, error: prodError } = await supabase
        .from('productos')
        .insert(prodPayload)
        .select('*, colegios(*)')
        .single();

      if (prodError && (prodError.message?.includes('tipo_origen') || prodError.code === 'PGRST204')) {
        delete prodPayload.tipo_origen;
        const retry = await supabase
          .from('productos')
          .insert(prodPayload)
          .select('*, colegios(*)')
          .single();
        prodData = retry.data;
        prodError = retry.error;
      }

      if (prodError) throw prodError;

      const validVariantes = sortVariantes(
        variantesForm
          .filter((v) => v.talla.trim() !== '')
          .map((v) => ({
            producto_id: prodData.id,
            talla: v.talla.trim(),
            precio: parseFloat(v.precio) || 0,
            costo_unitario: parseFloat(v.costo) || 0,
            stock: parseInt(v.stock, 10) || 0,
            stock_minimo: parseInt(v.stockMinimo, 10) || 2,
          }))
      );

      if (validVariantes.length > 0) {
        let { data: insertedVars, error: varError } = await supabase
          .from('variantes')
          .insert(validVariantes)
          .select();

        if (varError && (varError.message?.includes('costo_unitario') || varError.code === 'PGRST204')) {
          const sinCosto = validVariantes.map(({ costo_unitario: _c, ...rest }) => rest);
          const retryVar = await supabase.from('variantes').insert(sinCosto).select();
          insertedVars = retryVar.data;
          varError = retryVar.error;
        }
        if (varError) throw varError;

        if (insertedVars) {
          ensureVariantesQrCodes(insertedVars as Variante[]).catch(() => {});
          for (const iv of insertedVars as Variante[]) {
            if (iv.stock > 0) {
              await registrarMovimientoInventario({
                varianteId: iv.id,
                productoId: prodData.id,
                productoNombre: `${prodData.nombre} (${prodData.colegios?.nombre || 'General'})`,
                talla: iv.talla,
                tipo: 'entrada_inicial',
                cantidad: iv.stock,
                stockAnterior: 0,
                stockNuevo: iv.stock,
                motivo: authorizedAdminName
                  ? `Stock inicial al crear prenda (Aut. ${authorizedAdminName})`
                  : 'Stock inicial al crear prenda',
                usuarioId: currentUser?.id,
                usuarioNombre: authorizedAdminName
                  ? `${currentUser?.nombre || 'Vendedor'} (Aut. ${authorizedAdminName})`
                  : currentUser?.nombre || 'Administrador',
              });
            }
          }
        }
      }

      setShowNuevoProductoModal(false);
      setAuthorizedAdminName(null);
      setProdNombre('');
      setProdDescripcion('');
      loadAll();
    } catch (err: any) {
      alert('Error guardando producto: ' + err.message);
    }
  };

  // Agregar talla a prenda existente
  const handleAgregarTallaExistente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductoForTalla || !nuevaTallaNombre.trim()) return;

    const stockInicial = parseInt(nuevaTallaStock, 10) || 0;
    const minStock = parseInt(nuevaTallaMinimo, 10) || 2;
    const costo = parseFloat(nuevaTallaCosto) || 0;

    try {
      const insertPayload: any = {
        producto_id: selectedProductoForTalla.id,
        talla: nuevaTallaNombre.trim(),
        precio: parseFloat(nuevaTallaPrecio) || 0,
        costo_unitario: Math.max(0, costo),
        stock: Math.max(0, stockInicial),
        stock_minimo: Math.max(0, minStock),
      };

      let { data: newVar, error } = await supabase
        .from('variantes')
        .insert(insertPayload)
        .select()
        .single();

      if (error && (error.message?.includes('costo_unitario') || error.code === 'PGRST204')) {
        delete insertPayload.costo_unitario;
        const retry = await supabase.from('variantes').insert(insertPayload).select().single();
        newVar = retry.data;
        error = retry.error;
      }

      if (error) throw error;

      if (newVar) {
        ensureVariantesQrCodes([newVar as Variante]).catch(() => {});
      }

      if (newVar && stockInicial > 0) {
        await registrarMovimientoInventario({
          varianteId: newVar.id,
          productoId: selectedProductoForTalla.id,
          productoNombre: `${selectedProductoForTalla.nombre} (${selectedProductoForTalla.colegios?.nombre || 'General'})`,
          talla: nuevaTallaNombre.trim(),
          tipo: 'entrada_inicial',
          cantidad: stockInicial,
          stockAnterior: 0,
          stockNuevo: stockInicial,
          motivo: 'Stock inicial al agregar talla',
          usuarioId: currentUser?.id,
          usuarioNombre: currentUser?.nombre || 'Administrador',
        });
      }

      setSelectedProductoForTalla(null);
      setNuevaTallaNombre('');
      setNuevaTallaPrecio('');
      setNuevaTallaCosto('');
      setNuevaTallaStock('5');
      setNuevaTallaMinimo('2');
      loadAll();
    } catch (err: any) {
      alert('Error agregando talla: ' + err.message);
    }
  };

  // Archivar o reactivar producto (conserva Kardex histórico intacto)
  const handleToggleActivoProducto = async (prod: Producto) => {
    const accion = prod.activo ? 'archivar' : 'reactivar';
    const msg = prod.activo
      ? `¿Archivar "${prod.nombre}"? Dejará de aparecer en Caja POS pero conservarás todo su historial de ventas y Kardex.`
      : `¿Reactivar "${prod.nombre}" para volver a venderlo en Caja POS?`;
    if (!confirm(msg)) return;
    try {
      const { error } = await supabase
        .from('productos')
        .update({ activo: !prod.activo })
        .eq('id', prod.id);
      if (error) throw error;
      setProductos((prev) =>
        prev.map((p) => (p.id === prod.id ? { ...p, activo: !prod.activo } : p))
      );
    } catch (err: any) {
      alert(`Error al ${accion} prenda: ` + err.message);
    }
  };

  // Abrir modal de Ingreso Masivo de Lote por Tallas
  const abrirModalIngresoLote = (prod: Producto) => {
    const initialCantidades: Record<string, string> = {};
    const initialCostos: Record<string, string> = {};
    (prod.variantes || []).forEach((v) => {
      initialCantidades[v.id] = '';
      initialCostos[v.id] =
        v.costo_unitario && Number(v.costo_unitario) > 0 ? String(v.costo_unitario) : '';
    });
    setLoteCantidades(initialCantidades);
    setLoteCostos(initialCostos);
    setLoteMotivo('');
    setLoteProducto(prod);
  };

  const handleGuardarIngresoLote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loteProducto) return;
    const variantes = loteProducto.variantes || [];
    const entries = variantes
      .map((v) => ({
        variante: v,
        qty: parseInt(loteCantidades[v.id] || '0', 10) || 0,
        costoStr: loteCostos[v.id] ?? '',
      }))
      .filter((x) => x.qty > 0);

    if (entries.length === 0) {
      alert('Ingresa al menos 1 unidad en alguna talla para registrar el lote.');
      return;
    }

    setSavingLote(true);
    try {
      for (const item of entries) {
        const { data: freshVar, error: freshErr } = await supabase
          .from('variantes')
          .select('stock, costo_unitario')
          .eq('id', item.variante.id)
          .single();

        if (freshErr || !freshVar) throw freshErr || new Error('No se encontró la talla');

        const stockAnterior = freshVar.stock || 0;
        const stockNuevo = stockAnterior + item.qty;
        const updateData: Record<string, any> = { stock: stockNuevo };
        const tieneBom =
          loteProducto.tipo_origen !== 'reventa' && fichasByVariante.has(item.variante.id);
        // Si la talla tiene Ficha Técnica (BOM), no se sobrescribe costo_unitario desde el ingreso de lote
        if (isAdmin && !tieneBom && item.costoStr.trim() !== '') {
          const parsedCost = parseFloat(item.costoStr);
          if (!isNaN(parsedCost) && parsedCost >= 0) {
            updateData.costo_unitario = parsedCost;
          }
        }

        const { error: updErr } = await supabase
          .from('variantes')
          .update(updateData)
          .eq('id', item.variante.id);

        if (updErr) throw updErr;

        await registrarMovimientoInventario({
          varianteId: item.variante.id,
          productoId: loteProducto.id,
          productoNombre: `${loteProducto.nombre} (${loteProducto.colegios?.nombre || 'General'})`,
          talla: item.variante.talla,
          tipo: 'entrada_lote',
          cantidad: item.qty,
          stockAnterior,
          stockNuevo,
          motivo: loteMotivo.trim() || 'Ingreso masivo de lote por tallas',
          usuarioId: currentUser?.id,
          usuarioNombre: currentUser?.nombre || 'Administrador',
        });
      }

      setLoteProducto(null);
      await loadAll();
      alert(`Lote ingresado con éxito en ${entries.length} talla(s).`);
    } catch (err: any) {
      alert('Error registrando lote: ' + err.message);
    } finally {
      setSavingLote(false);
    }
  };

  const handleExportInventarioCsv = () => {
    const headers = isAdmin
      ? [
          'Colegio',
          'Prenda',
          'Categoría',
          'Origen',
          'Talla',
          'Precio Venta',
          'Costo Unitario',
          'Stock',
          'Stock Mínimo',
          'Valor Venta',
          'Valor Costo',
          'Estado',
        ]
      : ['Colegio', 'Prenda', 'Categoría', 'Talla', 'Precio Venta', 'Stock', 'Stock Mínimo', 'Estado'];

    const rows: (string | number)[][] = [];
    for (const p of filteredProductos) {
      for (const v of p.variantes || []) {
        const estado = p.activo ? 'Activo' : 'Archivado';
        if (isAdmin) {
          const costo = Number(v.costo_unitario) || 0;
          rows.push([
            p.colegios?.nombre || 'General',
            p.nombre,
            p.categorias?.nombre || '',
            p.tipo_origen === 'reventa' ? 'Reventa' : 'Confección propia',
            v.talla,
            v.precio,
            costo,
            v.stock,
            v.stock_minimo,
            v.precio * v.stock,
            costo * v.stock,
            estado,
          ]);
        } else {
          rows.push([
            p.colegios?.nombre || 'General',
            p.nombre,
            p.categorias?.nombre || '',
            v.talla,
            v.precio,
            v.stock,
            v.stock_minimo,
            estado,
          ]);
        }
      }
    }
    exportToCsv(`inventario_${new Date().toISOString().slice(0, 10)}`, headers, rows);
  };

  const handleInvQrScan = async (rawScanned: string) => {
    const normalized = normalizeScannedQr(rawScanned);
    if (!normalized) return;

    let foundProd: Producto | undefined;
    let foundVar: Variante | undefined;

    for (const p of productos) {
      const m = (p.variantes || []).find(
        (v) => (v.codigo_qr && v.codigo_qr.toUpperCase() === normalized.toUpperCase()) || v.id === normalized
      );
      if (m) {
        foundProd = p;
        foundVar = m;
        break;
      }
    }

    if (!foundProd || !foundVar) {
      const res = await buscarVariantePorQr(normalized, { includeInactive: true });
      if (res) {
        foundProd = res.producto;
        foundVar = res.variante;
      }
    }

    if (!foundProd || !foundVar) {
      alert(`No se encontró ninguna prenda con el código "${normalized}".`);
      return;
    }

    if (!foundProd.activo) {
      setShowArchived(true);
    }
    setSelectedColegio('todos');
    setSearchQuery(foundVar.codigo_qr || foundProd.nombre);
    setHighlightedVarianteId(foundVar.id);
  };

  const filteredProductos = productos.filter((p) => {
    const matchesActive = showArchived ? true : p.activo;
    const matchesColegio = selectedColegio === 'todos' || p.colegio_id === selectedColegio;
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      p.nombre.toLowerCase().includes(q) ||
      p.colegios?.nombre?.toLowerCase().includes(q) ||
      p.variantes?.some(
        (v) =>
          v.talla.toLowerCase().includes(q) ||
          (v.codigo_qr || '').toLowerCase().includes(q)
      );
    return matchesActive && matchesColegio && matchesSearch;
  });

  const filteredMovimientos = movimientos.filter((m) => {
    const q = kardexSearch.toLowerCase();
    const matchesText =
      !q ||
      m.producto_nombre.toLowerCase().includes(q) ||
      m.talla.toLowerCase().includes(q) ||
      (m.motivo && m.motivo.toLowerCase().includes(q)) ||
      (m.usuario_nombre && m.usuario_nombre.toLowerCase().includes(q));

    const matchesTipo =
      kardexTipoFiltro === 'todos' ||
      (kardexTipoFiltro === 'entradas' && m.cantidad > 0) ||
      (kardexTipoFiltro === 'salidas' && m.cantidad < 0) ||
      m.tipo === kardexTipoFiltro;

    return matchesText && matchesTipo;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8 space-y-6">
      {/* Encabezado y Botones de Acción */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Package className="w-6 h-6 text-blue-600" />
            <span>Inventario de Uniformes</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {isAdmin
              ? 'Administra colegios, prendas, tallas ordenadas, costos unitarios y movimientos de stock.'
              : 'Consulta disponibilidad de tallas, precios y existencias por colegio.'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isAdmin && (
            <>
              <button
                onClick={() => {
                  setShowRevisionModal(true);
                  loadRevision();
                }}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold transition-colors"
              >
                <Wrench className="w-4 h-4 text-amber-600" />
                <span>En Arreglo / Revisión</span>
                {prendasRevision.filter((r) => r.estado === 'pendiente_arreglo').length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-black">
                    {prendasRevision.filter((r) => r.estado === 'pendiente_arreglo').length}
                  </span>
                )}
              </button>

              <button
                onClick={handleExportInventarioCsv}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold transition-colors"
                title="Descargar inventario completo en archivo CSV para Excel"
              >
                <Download className="w-4 h-4 text-emerald-700" />
                <span>Exportar Excel (CSV)</span>
              </button>

              <button
                onClick={() => {
                  setShowKardexModal(true);
                  loadKardex();
                }}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
              >
                <History className="w-4 h-4 text-slate-600" />
                <span>Historial (Kardex)</span>
              </button>
            </>
          )}

          <button
            onClick={() => {
              if (!isAdmin) {
                setActionAfterPin('colegio');
                setShowAdminPinModal(true);
              } else {
                setShowNuevoColegioModal(true);
              }
            }}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors"
          >
            <School className="w-4 h-4 text-slate-500" />
            <span>+ Nuevo Colegio</span>
            {!isAdmin && <Lock className="w-3 h-3 text-slate-400 ml-0.5" />}
          </button>

          <button
            onClick={() => {
              if (!isAdmin) {
                setActionAfterPin('prenda');
                setShowAdminPinModal(true);
              } else {
                setShowNuevoProductoModal(true);
              }
            }}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-500/20 transition-all active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>+ Nueva Prenda</span>
            {!isAdmin && <Lock className="w-3 h-3 text-blue-200 ml-0.5" />}
          </button>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <div className="relative sm:col-span-1">
          <School className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <select
            value={selectedColegio}
            onChange={(e) => setSelectedColegio(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
          >
            <option value="todos">Todos los Colegios ({colegios.length})</option>
            {colegios.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>

        <div className="relative sm:col-span-2 flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar por prenda, colegio, talla o código CP-..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHighlightedVarianteId(null);
              }}
              className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowQrScanner(true)}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold whitespace-nowrap shadow-sm"
            title="Escanear etiqueta QR con cámara para localizar la prenda en inventario"
          >
            <QrCode className="w-4 h-4" />
            <span>Escanear QR</span>
          </button>
          {isAdmin && (
            <label className="inline-flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              Ver archivadas
            </label>
          )}
        </div>
      </div>

      {/* Lista de Prendas en Inventario */}
      {loading ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-400 border border-slate-200">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent mb-3" />
          <p className="text-sm font-medium">Cargando inventario...</p>
        </div>
      ) : filteredProductos.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-500 border border-slate-200">
          <Package className="w-12 h-12 mx-auto text-slate-300 mb-3" />
          <p className="font-bold text-base text-slate-700">No hay prendas registradas</p>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            Comienza haciendo clic en &quot;+ Nueva Prenda&quot; para ingresar tus uniformes organizados por colegio y tallas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredProductos.map((prod) => (
            <div
              key={prod.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:border-slate-300 transition-all space-y-4"
            >
              {/* Encabezado de la Prenda */}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-md">
                      {prod.colegios?.nombre || 'General'}
                    </span>
                    {prod.categorias && (
                      <span className="text-[11px] text-slate-500 font-medium bg-slate-100 px-2 py-0.5 rounded-md">
                        {prod.categorias.nombre}
                      </span>
                    )}
                    {isAdmin && (
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md ${
                          prod.tipo_origen === 'reventa'
                            ? 'bg-purple-50 text-purple-700 border border-purple-200'
                            : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        }`}
                      >
                        {prod.tipo_origen === 'reventa' ? (
                          <>
                            <ShoppingBag className="w-3 h-3" /> Reventa
                          </>
                        ) : (
                          <>
                            <Scissors className="w-3 h-3" /> Confección
                          </>
                        )}
                      </span>
                    )}
                    {!prod.activo && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 border border-rose-200">
                        Archivada
                      </span>
                    )}
                  </div>
                  <h3 className={`text-base font-bold mt-1.5 ${prod.activo ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                    {prod.nombre}
                  </h3>
                  {prod.descripcion && (
                    <p className="text-xs text-slate-500 mt-0.5">{prod.descripcion}</p>
                  )}
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1 shrink-0">
                    {(prod.variantes?.length || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => abrirModalIngresoLote(prod)}
                        className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold transition-colors flex items-center gap-1"
                        title="Ingreso masivo de lote por todas las tallas"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>Lote</span>
                      </button>
                    )}
                    <button
                      onClick={() => abrirModalEditarProducto(prod)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                      title="Editar prenda (nombre, colegio, categoría, descripción)"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => {
                        setSelectedProductoForTalla(prod);
                        setNuevaTallaPrecio(prod.variantes?.[0]?.precio.toString() || '35000');
                        setNuevaTallaCosto(
                          prod.variantes?.[0]?.costo_unitario
                            ? prod.variantes[0].costo_unitario.toString()
                            : ''
                        );
                      }}
                      className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors"
                      title="Agregar nueva talla a esta prenda"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActivoProducto(prod)}
                      className={`p-1.5 rounded-lg transition-colors ${
                        prod.activo
                          ? 'text-slate-400 hover:text-amber-600 hover:bg-amber-50'
                          : 'text-emerald-600 hover:bg-emerald-50'
                      }`}
                      title={prod.activo ? 'Archivar prenda (conserva Kardex)' : 'Reactivar prenda'}
                    >
                      {prod.activo ? <Archive className="w-4 h-4" /> : <ArchiveRestore className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>

              {/* Tabla de Tallas, Precios (y Costos solo para Admin) */}
              <div className="overflow-x-auto rounded-xl border border-slate-100 bg-slate-50">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/80 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                    <tr>
                      <th className="py-2 px-3">Talla</th>
                      <th className="py-2 px-3">Precio</th>
                      <th className="py-2 px-3 text-center">Stock Actual</th>
                      {isAdmin && <th className="py-2 px-3 text-right">Gestión (Admin)</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {prod.variantes && prod.variantes.length > 0 ? (
                      prod.variantes.map((v) => {
                        const esBajoStock = v.stock <= v.stock_minimo;
                        const costoNum = Number(v.costo_unitario) || 0;
                        const margenPesos = v.precio - costoNum;
                        const margenPct = v.precio > 0 ? Math.round((margenPesos / v.precio) * 100) : 0;

                        return (
                          <tr
                            key={v.id}
                            className={`transition-colors ${
                              highlightedVarianteId === v.id
                                ? 'bg-indigo-50 ring-2 ring-inset ring-indigo-500'
                                : 'hover:bg-white'
                            }`}
                          >
                            <td className="py-2 px-3 font-bold text-slate-800 whitespace-nowrap">
                              <div>{v.talla}</div>
                              {v.codigo_qr && (
                                <span className="inline-block text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 rounded mt-0.5">
                                  {v.codigo_qr}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              <span className="font-semibold text-slate-900 block">
                                {formatCurrency(v.precio)}
                              </span>
                              {isAdmin && costoNum > 0 && (
                                <span className="text-[10px] text-slate-500 flex items-center gap-1 flex-wrap">
                                  <span>
                                    Costo: {formatCurrency(costoNum)} •{' '}
                                    <strong className={margenPesos >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                                      {margenPct}%
                                    </strong>
                                  </span>
                                  {prod.tipo_origen !== 'reventa' && fichasByVariante.has(v.id) && (
                                    <span className="px-1 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[9px]">
                                      BOM
                                    </span>
                                  )}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-center whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[11px] ${
                                  v.stock === 0
                                    ? 'bg-rose-100 text-rose-700'
                                    : esBajoStock
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {esBajoStock && <AlertTriangle className="w-3 h-3" />}
                                {v.stock} disp.
                              </span>
                            </td>
                            {isAdmin && (
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    onClick={() => handleAjustarStock(prod, v, v.stock - 1)}
                                    className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-100 flex items-center justify-center active:scale-90"
                                    title="Restar 1"
                                  >
                                    -
                                  </button>
                                  <button
                                    onClick={() => handleAjustarStock(prod, v, v.stock + 1)}
                                    className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-100 flex items-center justify-center active:scale-90"
                                    title="Sumar 1"
                                  >
                                    +
                                  </button>
                                  <button
                                    onClick={() => {
                                      setStockModalTarget({ producto: prod, variante: v });
                                      setStockModo('sumar');
                                      setStockCantidadInput('');
                                      setStockMotivo('');
                                    }}
                                    className="px-2 h-6 rounded-md bg-blue-50 border border-blue-200 text-blue-700 font-bold text-[10px] hover:bg-blue-100 flex items-center gap-1"
                                    title="Ingresar lote masivo o fijar conteo exacto"
                                  >
                                    <SlidersHorizontal className="w-3 h-3" />
                                    <span>Stock</span>
                                  </button>
                                  <button
                                    onClick={() => abrirModalEditarTalla(prod, v)}
                                    className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-blue-50 flex items-center justify-center"
                                    title="Editar talla, precio o costo"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={isAdmin ? 4 : 3} className="py-3 text-center text-slate-400 italic">
                          Sin tallas configuradas.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL: AJUSTE AVANZADO DE STOCK (SUMAR LOTE O FIJAR CONTEO EXACTO) */}
      {stockModalTarget && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                  Gestión de Stock (Kardex)
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-0.5">
                  {stockModalTarget.producto.nombre} — {stockModalTarget.variante.talla}
                </h3>
                <p className="text-xs text-slate-500">
                  Stock actual registrado:{' '}
                  <strong className="text-slate-900">{stockModalTarget.variante.stock} unidades</strong>
                </p>
              </div>
              <button
                onClick={() => setStockModalTarget(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Selector de Modo: Sumar Entrada vs Fijar Conteo */}
            <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-2xl">
              <button
                type="button"
                onClick={() => {
                  setStockModo('sumar');
                  setStockCantidadInput('');
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition-all ${
                  stockModo === 'sumar'
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                + Sumar Ingreso (Lote)
              </button>
              <button
                type="button"
                onClick={() => {
                  setStockModo('fijar');
                  setStockCantidadInput(stockModalTarget.variante.stock.toString());
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition-all ${
                  stockModo === 'fijar'
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                = Fijar Conteo Exacto
              </button>
            </div>

            <form onSubmit={handleGuardarStockAvanzado} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  {stockModo === 'sumar'
                    ? 'Cantidad que ingresa al inventario:'
                    : 'Cantidad exacta que hay físicamente:'}
                </label>
                <input
                  type="number"
                  min={stockModo === 'sumar' ? 1 : 0}
                  required
                  autoFocus
                  placeholder={stockModo === 'sumar' ? 'Ej: 100' : 'Ej: 24'}
                  value={stockCantidadInput}
                  onChange={(e) => setStockCantidadInput(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-lg font-black text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
                {stockCantidadInput !== '' && !isNaN(parseInt(stockCantidadInput, 10)) && (
                  <p className="text-xs font-bold text-emerald-700 mt-1.5 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200">
                    {stockModo === 'sumar'
                      ? `Resultado: ${stockModalTarget.variante.stock} + ${parseInt(stockCantidadInput, 10)} = ${
                          stockModalTarget.variante.stock + parseInt(stockCantidadInput, 10)
                        } disponibles`
                      : `Resultado: ${stockModalTarget.variante.stock} → ${parseInt(
                          stockCantidadInput,
                          10
                        )} disponibles`}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Motivo / Nota (Opcional):
                </label>
                <input
                  type="text"
                  placeholder="Ej: Producción del taller, compra proveedor, conteo físico..."
                  value={stockMotivo}
                  onChange={(e) => setStockMotivo(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {['Producción taller', 'Compra proveedor', 'Conteo físico', 'Corrección'].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setStockMotivo(chip)}
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStockModalTarget(null)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingStock}
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 disabled:opacity-50"
                >
                  {savingStock ? 'Guardando...' : 'Aplicar y Registrar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDITAR PRENDA COMPLETA (SOLO ADMIN - DOBLE CONFIRMACIÓN SI CAMBIA COLEGIO) */}
      {editingProducto && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-blue-600" />
                <span>Editar Prenda de Uniforme</span>
              </h3>
              <button
                onClick={() => {
                  setEditingProducto(null);
                  setConfirmCambioColegio(false);
                }}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {confirmCambioColegio ? (
              <div className="space-y-4">
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-2 text-amber-900">
                  <p className="text-sm font-bold flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                    <span>Confirmación de Cambio de Colegio</span>
                  </p>
                  <p className="text-xs leading-relaxed">
                    Vas a mover la prenda <strong>{editProdNombre}</strong> de:
                  </p>
                  <div className="bg-white p-2.5 rounded-xl border border-amber-200 text-xs space-y-1">
                    <div>
                      <span className="text-slate-500">Colegio actual: </span>
                      <strong className="text-slate-900">
                        {colegios.find((c) => c.id === editingProducto.colegio_id)?.nombre || 'General'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Nuevo colegio: </span>
                      <strong className="text-blue-700">
                        {colegios.find((c) => c.id === editProdColegioId)?.nombre || 'General'}
                      </strong>
                    </div>
                  </div>
                  <p className="text-[11px] text-amber-800">
                    ¿Confirmas que deseas cambiar el colegio asignado a esta prenda?
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmCambioColegio(false)}
                    className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                  >
                    Volver a revisar
                  </button>
                  <button
                    type="button"
                    disabled={savingProductoEdit}
                    onClick={ejecutarGuardadoEdicionProducto}
                    className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-md disabled:opacity-50"
                  >
                    {savingProductoEdit ? 'Guardando...' : 'Sí, Confirmar Cambio'}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitEditarProducto} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Colegio / Institución:
                  </label>
                  <select
                    required
                    value={editProdColegioId}
                    onChange={(e) => setEditProdColegioId(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  >
                    {colegios.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Tipo de Uniforme:
                    </label>
                    <select
                      value={editProdCategoriaId}
                      onChange={(e) => setEditProdCategoriaId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                    >
                      <option value="">Sin categoría</option>
                      {categorias.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.nombre}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Origen de Prenda:
                    </label>
                    <select
                      value={editProdTipoOrigen}
                      onChange={(e) => setEditProdTipoOrigen(e.target.value as any)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                    >
                      <option value="confeccion_propia">Confección Propia</option>
                      <option value="reventa">Reventa / Comprado</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Nombre de la Prenda:
                  </label>
                  <input
                    type="text"
                    required
                    value={editProdNombre}
                    onChange={(e) => setEditProdNombre(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Descripción (Opcional):
                  </label>
                  <input
                    type="text"
                    value={editProdDescripcion}
                    onChange={(e) => setEditProdDescripcion(e.target.value)}
                    placeholder="Detalles de tela, cuello, bordado..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingProducto(null)}
                    className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingProductoEdit}
                    className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 disabled:opacity-50"
                  >
                    {savingProductoEdit ? 'Guardando...' : 'Guardar Cambios'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL: EDITAR TALLA EXISTENTE (TALLA, PRECIO, COSTO Y MÍNIMO - SOLO ADMIN) */}
      {editingTallaTarget && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                  Editar Talla y Costos
                </span>
                <h3 className="text-base font-bold text-slate-900">
                  {editingTallaTarget.producto.nombre}
                </h3>
              </div>
              <button
                onClick={() => setEditingTallaTarget(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGuardarTallaEditada} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Nombre de Talla:
                  </label>
                  <input
                    type="text"
                    required
                    value={editTallaNombre}
                    onChange={(e) => setEditTallaNombre(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Stock Mín. Alerta:
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editTallaStockMinimo}
                    onChange={(e) => setEditTallaStockMinimo(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  />
                </div>
              </div>

              {(() => {
                const esConfeccion = editingTallaTarget.producto.tipo_origen !== 'reventa';
                const fichaTalla = esConfeccion
                  ? fichasByVariante.get(editingTallaTarget.variante.id)
                  : undefined;

                return (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                          Precio de Venta ($):
                        </label>
                        <input
                          type="number"
                          min="0"
                          required
                          value={editTallaPrecio}
                          onChange={(e) => setEditTallaPrecio(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                          {fichaTalla ? 'Costo Ficha Técnica:' : 'Costo Unitario (Opc.):'}
                        </label>
                        <input
                          type="number"
                          min="0"
                          placeholder="Ej: 20000"
                          readOnly={Boolean(fichaTalla)}
                          value={
                            fichaTalla
                              ? String(Math.round(Number(fichaTalla.costo_variable_total) || 0))
                              : editTallaCosto
                          }
                          onChange={(e) => {
                            if (!fichaTalla) setEditTallaCosto(e.target.value);
                          }}
                          className={`w-full px-3 py-2 border rounded-xl text-xs font-bold ${
                            fichaTalla
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900 cursor-not-allowed'
                              : 'bg-slate-50 border-slate-200 text-slate-900'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Resumen de margen */}
                    {(() => {
                      const costoEfectivo = fichaTalla
                        ? Number(fichaTalla.costo_variable_total) || 0
                        : parseFloat(editTallaCosto) || 0;
                      const precioEfectivo = parseFloat(editTallaPrecio) || 0;
                      if (costoEfectivo <= 0 || precioEfectivo <= 0) return null;
                      return (
                        <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex justify-between text-xs">
                          <span className="font-semibold text-emerald-800">Ganancia estimada por unidad:</span>
                          <span className="font-black text-emerald-900">
                            {formatCurrency(precioEfectivo - costoEfectivo)} (
                            {Math.round(((precioEfectivo - costoEfectivo) / precioEfectivo) * 100)}
                            %)
                          </span>
                        </div>
                      );
                    })()}

                    {/* Desglose BOM oficial o AsistenteCosto rápido */}
                    {fichaTalla ? (
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-black text-emerald-900 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>Costo calculado por Ficha Técnica (BOM)</span>
                          </span>
                          <span className="font-black text-emerald-950">
                            {formatCurrency(fichaTalla.costo_variable_total)}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[11px] text-emerald-900 pt-1 border-t border-emerald-200/70">
                          <div>
                            <span className="block text-[10px] text-emerald-700">Materiales</span>
                            <strong>{formatCurrency(fichaTalla.subtotal_materiales_directos)}</strong>
                          </div>
                          <div>
                            <span className="block text-[10px] text-emerald-700">Hilos / CIF</span>
                            <strong>{formatCurrency(fichaTalla.costo_insumos_menores)}</strong>
                          </div>
                          <div>
                            <span className="block text-[10px] text-emerald-700">Mano de Obra</span>
                            <strong>{formatCurrency(fichaTalla.costo_mano_obra)}</strong>
                          </div>
                        </div>
                        <p className="text-[10px] text-emerald-800 leading-snug">
                          Para modificar este costo sin descuadrar la receta, edítalo en{' '}
                          <strong>Administración → Fichas & Insumos</strong>.
                        </p>
                      </div>
                    ) : (
                      <AsistenteCosto
                        tipoOrigen={esConfeccion ? 'confeccion_propia' : 'reventa'}
                        onAplicarCosto={(total) => setEditTallaCosto(total.toString())}
                      />
                    )}
                  </>
                );
              })()}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTallaTarget(null)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingTallaEdit}
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 disabled:opacity-50"
                >
                  {savingTallaEdit ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: KARDEX / HISTORIAL DE MOVIMIENTOS (SOLO ADMIN) */}
      {showKardexModal && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-4xl w-full p-6 border border-slate-200 max-h-[90vh] flex flex-col space-y-4">
            <div className="flex justify-between items-start border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <History className="w-5 h-5 text-blue-600" />
                  <span>Kardex — Historial de Movimientos de Inventario</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Auditoría completa de ingresos de taller, ventas, anulaciones y ajustes físicos.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportToCsv(
                      `kardex_${new Date().toISOString().slice(0, 10)}`,
                      ['Fecha', 'Prenda', 'Talla', 'Tipo', 'Cantidad', 'Stock Anterior', 'Stock Nuevo', 'Responsable', 'Motivo'],
                      filteredMovimientos.map((m) => [
                        formatDateTime(m.created_at),
                        m.producto_nombre,
                        m.talla,
                        m.tipo,
                        m.cantidad,
                        m.stock_anterior,
                        m.stock_nuevo,
                        m.usuario_nombre || '',
                        m.motivo || '',
                      ])
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar CSV</span>
                </button>
                <button
                  onClick={() => setShowKardexModal(false)}
                  className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="relative sm:col-span-2">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filtrar por prenda, talla, motivo o usuario..."
                  value={kardexSearch}
                  onChange={(e) => setKardexSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
              <select
                value={kardexTipoFiltro}
                onChange={(e) => setKardexTipoFiltro(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="todos">Todos los Movimientos</option>
                <option value="entradas">Solo Entradas (+)</option>
                <option value="salidas">Solo Salidas (-)</option>
                <option value="entrada_lote">Ingresos por Lote</option>
                <option value="ajuste_conteo">Ajustes por Conteo</option>
                <option value="salida_venta">Salidas por Venta</option>
                <option value="entrada_anulacion">Devoluciones / Anulaciones</option>
                <option value="entrada_cambio">Entradas por Cambio</option>
                <option value="salida_cambio">Salidas por Cambio</option>
                <option value="reingreso_arreglo">Reingresos de Arreglo</option>
              </select>
            </div>

            <div className="flex-1 overflow-y-auto border border-slate-200 rounded-2xl">
              {loadingKardex ? (
                <div className="p-10 text-center text-slate-400 text-xs">Cargando historial...</div>
              ) : filteredMovimientos.length === 0 ? (
                <div className="p-10 text-center text-slate-500 space-y-1">
                  <p className="text-sm font-bold">No hay movimientos registrados</p>
                  <p className="text-xs text-slate-400">
                    Los ingresos de lote, ventas y ajustes quedarán guardados aquí automáticamente.
                  </p>
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Fecha</th>
                      <th className="py-2.5 px-3">Prenda / Talla</th>
                      <th className="py-2.5 px-3">Tipo</th>
                      <th className="py-2.5 px-3 text-center">Cant.</th>
                      <th className="py-2.5 px-3 text-center">Stock</th>
                      <th className="py-2.5 px-3">Responsable / Motivo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMovimientos.map((m) => {
                      const esPositivo = m.cantidad >= 0;
                      const tipoLabels: Record<string, string> = {
                        entrada_inicial: 'Stock Inicial',
                        entrada_lote: 'Ingreso Lote',
                        ajuste_conteo: 'Conteo Físico',
                        ajuste_manual: 'Ajuste Rápido',
                        salida_venta: 'Venta POS',
                        entrada_anulacion: 'Devolución Venta',
                        entrada_cambio: 'Entrada Cambio',
                        salida_cambio: 'Salida Cambio',
                        entrada_devolucion: 'Devolución Stock',
                        devolucion_arreglo: 'A Arreglo (Sin stock)',
                        devolucion_merma: 'Pérdida Total',
                        reingreso_arreglo: 'Reingreso Arreglada',
                      };
                      return (
                        <tr key={m.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                            {formatDateTime(m.created_at)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{m.producto_nombre}</div>
                            <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded">
                              {m.talla}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                esPositivo
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {esPositivo ? (
                                <ArrowUpCircle className="w-3 h-3" />
                              ) : (
                                <ArrowDownCircle className="w-3 h-3" />
                              )}
                              {tipoLabels[m.tipo] || m.tipo}
                            </span>
                          </td>
                          <td
                            className={`py-2.5 px-3 text-center font-black ${
                              esPositivo ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {esPositivo ? `+${m.cantidad}` : m.cantidad}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap font-mono text-[11px] text-slate-700">
                            {m.stock_anterior} → <strong>{m.stock_nuevo}</strong>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-800">
                              {m.usuario_nombre || 'Sistema'}
                            </div>
                            {m.motivo && <p className="text-[11px] text-slate-500">{m.motivo}</p>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NUEVO COLEGIO */}
      {showNuevoColegioModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <School className="w-5 h-5 text-blue-600" />
                <span>Registrar Nuevo Colegio</span>
              </h3>
              <button
                onClick={() => setShowNuevoColegioModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCrearColegio} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Nombre de la Institución / Colegio:
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Colegio San José"
                  value={nuevoColegioNombre}
                  onChange={(e) => setNuevoColegioNombre(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Dirección o Contacto (Opcional):
                </label>
                <input
                  type="text"
                  placeholder="Ej: Sede Norte, Tel: 310..."
                  value={nuevoColegioContacto}
                  onChange={(e) => setNuevoColegioContacto(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNuevoColegioModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20"
                >
                  Guardar Colegio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: NUEVA PRENDA CON TALLAS */}
      {showNuevoProductoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full p-6 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Package className="w-5 h-5 text-blue-600" />
                <span>Registrar Nueva Prenda de Uniforme</span>
              </h3>
              <button
                onClick={() => setShowNuevoProductoModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCrearProducto} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Colegio / Institución:
                  </label>
                  <select
                    required
                    value={prodColegioId}
                    onChange={(e) => setProdColegioId(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">-- Seleccionar Colegio --</option>
                    {colegios.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Origen de la Prenda:
                  </label>
                  <select
                    value={prodTipoOrigen}
                    onChange={(e) => setProdTipoOrigen(e.target.value as any)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="confeccion_propia">Confección Propia</option>
                    <option value="reventa">Reventa / Comprado</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Nombre de la Prenda:
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Camisa Polo, Jardinera..."
                    value={prodNombre}
                    onChange={(e) => setProdNombre(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Tipo de Uniforme:
                  </label>
                  <select
                    value={prodCategoriaId}
                    onChange={(e) => setProdCategoriaId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  >
                    {categorias.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Descripción o Detalles (Opcional):
                </label>
                <input
                  type="text"
                  placeholder="Ej: Cuello camisero con vivos azules"
                  value={prodDescripcion}
                  onChange={(e) => setProdDescripcion(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Matriz Dinámica de Tallas */}
              <div className="pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-slate-800 uppercase">
                    Tallas, Precio Venta{isAdmin ? ', Costo (Opc.)' : ''} y Stock:
                  </label>
                  <button
                    type="button"
                    onClick={addTallaRow}
                    className="text-xs text-blue-600 font-bold hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar Talla
                  </button>
                </div>

                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {variantesForm.map((row, idx) => (
                    <div key={idx} className="flex items-center gap-1.5 bg-slate-50 p-2 rounded-xl border border-slate-200 flex-wrap sm:flex-nowrap">
                      <input
                        type="text"
                        placeholder="Talla (ej: 10)"
                        value={row.talla}
                        onChange={(e) => updateTallaRow(idx, 'talla', e.target.value)}
                        className="w-20 sm:w-24 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                      <input
                        type="number"
                        placeholder="Venta $"
                        value={row.precio}
                        onChange={(e) => updateTallaRow(idx, 'precio', e.target.value)}
                        className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                      {isAdmin && (
                        <input
                          type="number"
                          placeholder="Costo (opc)"
                          value={row.costo}
                          onChange={(e) => updateTallaRow(idx, 'costo', e.target.value)}
                          className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                        />
                      )}
                      <input
                        type="number"
                        placeholder="Stock"
                        value={row.stock}
                        onChange={(e) => updateTallaRow(idx, 'stock', e.target.value)}
                        className="w-16 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                      {variantesForm.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeTallaRow(idx)}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowNuevoProductoModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20"
                >
                  Guardar Prenda Completa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: AGREGAR TALLA A PRENDA EXISTENTE */}
      {selectedProductoForTalla && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-4">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Agregar Talla</h3>
                <p className="text-xs text-blue-600 font-semibold">{selectedProductoForTalla.nombre}</p>
              </div>
              <button
                onClick={() => setSelectedProductoForTalla(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAgregarTallaExistente} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Nombre de Talla:
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Talla 16, XL..."
                    value={nuevaTallaNombre}
                    onChange={(e) => setNuevaTallaNombre(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Stock Inicial:
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={nuevaTallaStock}
                    onChange={(e) => setNuevaTallaStock(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Precio Venta ($):
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    placeholder="Ej: 38000"
                    value={nuevaTallaPrecio}
                    onChange={(e) => setNuevaTallaPrecio(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                {isAdmin ? (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Costo Unit. (Opc.):
                    </label>
                    <input
                      type="number"
                      min="0"
                      placeholder="Ej: 22000"
                      value={nuevaTallaCosto}
                      onChange={(e) => setNuevaTallaCosto(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Stock Mínimo:
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={nuevaTallaMinimo}
                      onChange={(e) => setNuevaTallaMinimo(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                    />
                  </div>
                )}
              </div>

              {isAdmin && (
                <AsistenteCosto
                  tipoOrigen={
                    selectedProductoForTalla.tipo_origen === 'reventa'
                      ? 'reventa'
                      : 'confeccion_propia'
                  }
                  onAplicarCosto={(total) => setNuevaTallaCosto(total.toString())}
                />
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedProductoForTalla(null)}
                  className="flex-1 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold"
                >
                  Agregar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PRENDAS EN ARREGLO / REVISIÓN Y PÉRDIDAS (SOLO ADMIN) */}
      {showRevisionModal && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full p-6 border border-slate-200 space-y-4 my-auto max-h-[88vh] flex flex-col">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600">
                  Control de Calidad y Posventa
                </span>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Wrench className="w-5 h-5 text-amber-600" />
                  <span>Prendas en Arreglo / Revisión y Pérdidas</span>
                </h3>
              </div>
              <button
                onClick={() => setShowRevisionModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRevisionFiltro('pendiente_arreglo')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    revisionFiltro === 'pendiente_arreglo'
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Pendientes de Arreglo ({prendasRevision.filter((r) => r.estado === 'pendiente_arreglo').length})
                </button>
                <button
                  type="button"
                  onClick={() => setRevisionFiltro('todas')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    revisionFiltro === 'todas'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Historial Completo ({prendasRevision.length})
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100">
              {loadingRevision ? (
                <div className="p-10 text-center text-xs text-slate-400">Cargando prendas...</div>
              ) : prendasRevision.filter(
                  (r) => revisionFiltro === 'todas' || r.estado === 'pendiente_arreglo'
                ).length === 0 ? (
                <div className="p-10 text-center text-slate-500 space-y-1">
                  <Wrench className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                  <p className="text-sm font-bold">
                    {revisionFiltro === 'pendiente_arreglo'
                      ? 'No hay prendas pendientes por arreglar'
                      : 'Sin registros de prendas en revisión'}
                  </p>
                  <p className="text-xs text-slate-400">
                    Las prendas devueltas para reparación o pérdida total aparecerán aquí separadas del stock vendible.
                  </p>
                </div>
              ) : (
                prendasRevision
                  .filter((r) => revisionFiltro === 'todas' || r.estado === 'pendiente_arreglo')
                  .map((rev) => (
                    <div key={rev.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-slate-50">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">
                            {rev.cantidad}x {rev.producto_nombre}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                            Talla {rev.talla}
                          </span>
                          {rev.numero_venta && (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                              Venta {formatNumeroVenta(rev.numero_venta)}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              rev.estado === 'pendiente_arreglo'
                                ? 'bg-amber-100 text-amber-800'
                                : rev.estado === 'reingresada'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {rev.estado === 'pendiente_arreglo'
                              ? 'En Arreglo'
                              : rev.estado === 'reingresada'
                                ? 'Reingresada a Stock'
                                : 'Pérdida Total'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">
                          Motivo: {rev.motivo || 'Sin detalle'}
                          {rev.costo_unitario && Number(rev.costo_unitario) > 0
                            ? ` · Costo estimado: ${formatCurrency(Number(rev.costo_unitario) * rev.cantidad)}`
                            : ''}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          Registrado: {formatDateTime(rev.created_at)} por {rev.registrado_por || 'Admin'}
                          {rev.resuelto_at && rev.resuelto_por
                            ? ` · Resuelto: ${formatDateTime(rev.resuelto_at)} por ${rev.resuelto_por}`
                            : ''}
                        </p>
                      </div>

                      {rev.estado === 'pendiente_arreglo' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={resolvingRevisionId === rev.id}
                            onClick={() => handleReingresarArreglo(rev)}
                            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Reingresar a Stock</span>
                          </button>
                          <button
                            type="button"
                            disabled={resolvingRevisionId === rev.id}
                            onClick={() => handleMarcarPerdidaTotal(rev)}
                            className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Pérdida Total</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: INGRESO MASIVO DE LOTE POR TALLAS (SOLO ADMIN) */}
      {loteProducto && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full p-6 border border-slate-200 space-y-4 my-auto max-h-[90vh] flex flex-col">
            <div className="flex justify-between items-start border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  Ingreso Masivo de Taller / Proveedor
                </span>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mt-0.5">
                  <Layers className="w-5 h-5 text-emerald-600" />
                  <span>
                    {loteProducto.nombre} ({loteProducto.colegios?.nombre || 'General'})
                  </span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLoteProducto(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGuardarIngresoLote} className="space-y-4 flex-1 flex flex-col overflow-hidden">
              <div className="overflow-y-auto border border-slate-200 rounded-2xl flex-1">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Talla</th>
                      <th className="py-2.5 px-3 text-center">Stock Actual</th>
                      <th className="py-2.5 px-3 text-center">Sumar (+)</th>
                      <th className="py-2.5 px-3 text-right">Costo Unit. (Opc.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(loteProducto.variantes || []).map((v) => {
                      const addQty = parseInt(loteCantidades[v.id] || '0', 10) || 0;
                      const fichaBom =
                        loteProducto.tipo_origen !== 'reventa' ? fichasByVariante.get(v.id) : undefined;
                      const tieneBom = Boolean(fichaBom);
                      return (
                        <tr key={v.id} className={addQty > 0 ? 'bg-emerald-50/40' : ''}>
                          <td className="py-2.5 px-3 font-bold text-slate-900">Talla {v.talla}</td>
                          <td className="py-2.5 px-3 text-center text-slate-600">
                            {v.stock} {addQty > 0 && <span className="text-emerald-700 font-bold">→ {v.stock + addQty}</span>}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={loteCantidades[v.id] ?? ''}
                              onChange={(e) =>
                                setLoteCantidades((prev) => ({ ...prev, [v.id]: e.target.value }))
                              }
                              className="w-20 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-center font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {tieneBom ? (
                              <div
                                title="Costo sincronizado con Ficha Técnica (BOM). Edítalo desde Finanzas → Costeo."
                                className="inline-flex items-center justify-end gap-1.5 px-2.5 py-1.5 bg-indigo-50 border border-indigo-200 rounded-lg text-xs font-bold text-indigo-800"
                              >
                                <span>{formatCurrency(fichaBom?.costo_variable_total ?? v.costo_unitario ?? 0)}</span>
                                <span className="text-[9px] font-black uppercase bg-indigo-200/80 px-1 rounded">
                                  BOM
                                </span>
                              </div>
                            ) : (
                              <input
                                type="number"
                                min="0"
                                placeholder={v.costo_unitario ? String(v.costo_unitario) : '0'}
                                value={loteCostos[v.id] ?? ''}
                                onChange={(e) =>
                                  setLoteCostos((prev) => ({ ...prev, [v.id]: e.target.value }))
                                }
                                className="w-28 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-right font-semibold text-slate-800"
                              />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                  Motivo / Referencia del Lote (se guarda en Kardex):
                </label>
                <input
                  type="text"
                  placeholder="Ej: Lote #15 taller confección / Compra proveedor..."
                  value={loteMotivo}
                  onChange={(e) => setLoteMotivo(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setLoteProducto(null)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingLote}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-500/20 disabled:opacity-50"
                >
                  {savingLote ? 'Guardando lote...' : 'Ingresar Lote a Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL ESCÁNER QR PARA INVENTARIO */}
      <QrScannerModal
        isOpen={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        onScan={handleInvQrScan}
        continuous={false}
        title="Buscar Prenda en Inventario por QR"
        description="Escanea la etiqueta para localizar la prenda y su talla exacta."
      />

      {/* MODAL PIN PARA AUTORIZACIÓN EXPRÉS DE ADMINISTRADOR */}
      <PinLoginModal
        isOpen={showAdminPinModal}
        onClose={() => {
          setShowAdminPinModal(false);
          setActionAfterPin(null);
        }}
        requiredRole="admin"
        title="Autorización Exprés Requerida"
        description="Solicita al Administrador su PIN de 4 dígitos para autorizar esta acción sin cerrar tu sesión"
        onSuccess={(authorizedUser) => {
          setShowAdminPinModal(false);
          setAuthorizedAdminName(authorizedUser?.nombre || 'Administrador');
          if (actionAfterPin === 'colegio') {
            setShowNuevoColegioModal(true);
          } else if (actionAfterPin === 'prenda') {
            setShowNuevoProductoModal(true);
          }
          setActionAfterPin(null);
        }}
      />
    </div>
  );
};
