'use client';

import React, { useState, useEffect } from 'react';
import {
  Search,
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  Check,
  CreditCard,
  Banknote,
  Smartphone,
  School,
  AlertCircle,
  Tag,
  Lock,
  UserCheck,
  Move,
  Palette,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  PauseCircle,
  PlayCircle,
  Users,
  QrCode
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Colegio, Producto, Variante, SesionCaja, ConfiguracionNegocio, Cliente } from '@/lib/types';
import {
  formatCurrency,
  sortVariantes,
  formatNumeroVenta,
  COLEGIO_COLOR_PALETTE,
  getColegioColorStyle,
} from '@/lib/formatters';
import { loadClientesDirectory, upsertClienteRecord } from '@/lib/clientesHelper';
import { buscarLoteOVariantePorQr, isCodigoLoteFormat, normalizeScannedQr } from '@/lib/qrHelper';
import { useAuth } from '@/lib/authContext';
import { TicketImpresion, TicketData } from './TicketImpresion';
import { PinLoginModal } from './PinLoginModal';
import { QrScannerModal } from './QrScannerModal';

interface CartItem {
  cartKey: string;
  varianteId: string;
  productoId: string;
  loteId?: string | null;
  codigoLote?: string | null;
  nombreProducto: string;
  colegioNombre: string;
  talla: string;
  precio: number;
  costoUnitario: number;
  cantidad: number;
  stockDisponible: number;
  descuento?: number;
}

interface POSModuleProps {
  sesionActiva: SesionCaja | null;
  cajasAbiertas?: SesionCaja[];
  config: ConfiguracionNegocio | null;
  onOpenCajaTab: () => void;
}

export const POSModule: React.FC<POSModuleProps> = ({
  sesionActiva,
  cajasAbiertas = [],
  config,
  onOpenCajaTab
}) => {
  const { currentUser, isAdmin, usuarios } = useAuth();
  const [selectedVendedorId, setSelectedVendedorId] = useState<string>('');
  const [colegios, setColegios] = useState<Colegio[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [selectedColegio, setSelectedColegio] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Directorio de clientes frecuentes y Ventas en Espera ("Parking")
  const [clientesList, setClientesList] = useState<Cliente[]>([]);
  const [showClienteSuggestions, setShowClienteSuggestions] = useState(false);
  const [ventasEnEspera, setVentasEnEspera] = useState<
    {
      id: string;
      createdAt: string;
      clienteNombre: string;
      clienteTelefono?: string;
      etiqueta?: string;
      cart: CartItem[];
    }[]
  >([]);
  const [showPinDescuentoModal, setShowPinDescuentoModal] = useState(false);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [qrScanFeedback, setQrScanFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Modo organizar cards y color sutil por colegio
  const [editLayoutMode, setEditLayoutMode] = useState(false);
  const [draggedProdId, setDraggedProdId] = useState<string | null>(null);
  const [dragOverProdId, setDragOverProdId] = useState<string | null>(null);
  const [colorTargetColegioId, setColorTargetColegioId] = useState<string>('');
  const [savingLayout, setSavingLayout] = useState(false);

  // Estados de cobro
  const [showCobroModal, setShowCobroModal] = useState(false);
  const [metodoPago, setMetodoPago] = useState<'efectivo' | 'transferencia' | 'mixto'>('efectivo');
  const [montoRecibido, setMontoRecibido] = useState<string>('');
  const [montoEfectivoMixto, setMontoEfectivoMixto] = useState<string>('');
  const [montoTransferenciaMixto, setMontoTransferenciaMixto] = useState<string>('');
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [processingVenta, setProcessingVenta] = useState(false);

  // Estado del ticket para imprimir
  const [ticketParaImprimir, setTicketParaImprimir] = useState<TicketData | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (currentUser?.id && !selectedVendedorId) {
      setSelectedVendedorId(currentUser.id);
    }
  }, [currentUser?.id, selectedVendedorId]);

  const vendedoresActivos = usuarios.filter((u) => u.activo);
  const vendedorAsignado = isAdmin
    ? vendedoresActivos.find((u) => u.id === selectedVendedorId) || currentUser
    : currentUser;

  const cajaDelVendedor = vendedorAsignado
    ? cajasAbiertas.find((c) => c.usuario_id === vendedorAsignado.id) || null
    : null;

  // Caja donde entrará el dinero: si el Admin selecciona un vendedor con caja abierta, entra a esa caja; si no, a la del Admin.
  const cajaDestino = isAdmin ? cajaDelVendedor || sesionActiva : sesionActiva;

  const POS_ORDER_STORAGE_KEY = 'creacionespipe_pos_order';
  const COLEGIO_COLORS_STORAGE_KEY = 'creacionespipe_colegio_colors';
  const pausedSalesStorageKey = currentUser?.id
    ? `creacionespipe_ventas_espera_${currentUser.id}`
    : null;

  const readLocalJson = <T,>(key: string, fallback: T): T => {
    try {
      if (typeof window === 'undefined') return fallback;
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  };

  useEffect(() => {
    loadClientesDirectory().then(setClientesList);
  }, []);

  // Aislar carrito activo y ventas en espera ("Parking") por usuario
  useEffect(() => {
    setCart([]);
    setClienteNombre('');
    setClienteTelefono('');
    setMontoRecibido('');
    setMontoEfectivoMixto('');
    setMontoTransferenciaMixto('');
    setShowCobroModal(false);
    setSelectedVendedorId(currentUser?.id || '');

    if (pausedSalesStorageKey) {
      setVentasEnEspera(readLocalJson(pausedSalesStorageKey, []));
    } else {
      setVentasEnEspera([]);
    }
  }, [currentUser?.id, pausedSalesStorageKey]);

  const persistPausedSales = (
    next: {
      id: string;
      createdAt: string;
      clienteNombre: string;
      clienteTelefono?: string;
      etiqueta?: string;
      cart: CartItem[];
    }[]
  ) => {
    setVentasEnEspera(next);
    if (!pausedSalesStorageKey) return;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(pausedSalesStorageKey, JSON.stringify(next));
      }
    } catch {
      // Ignorar
    }
  };

  const handlePausarVenta = () => {
    if (cart.length === 0) return;
    const etiqueta =
      clienteNombre.trim() ||
      `Cliente #${ventasEnEspera.length + 1} (${cart.reduce((s, i) => s + i.cantidad, 0)} prendas)`;
    const paused = {
      id: `${Date.now()}`,
      createdAt: new Date().toISOString(),
      clienteNombre: clienteNombre.trim(),
      clienteTelefono: clienteTelefono.trim(),
      etiqueta,
      cart: [...cart],
    };
    persistPausedSales([paused, ...ventasEnEspera]);
    setCart([]);
    setClienteNombre('');
    setClienteTelefono('');
  };

  const handleRetomarVenta = (pausedId: string) => {
    const target = ventasEnEspera.find((v) => v.id === pausedId);
    if (!target) return;
    if (cart.length > 0) {
      if (!confirm('¿Deseas pausar o reemplazar el carrito actual para retomar esta venta en espera?')) {
        return;
      }
    }

    // Refrescar precios, costos y stock vigente contra el catálogo actual
    const varLookup = new Map<string, Variante>();
    for (const p of productos) {
      for (const v of p.variantes || []) {
        varLookup.set(v.id, v);
      }
    }

    const avisos: string[] = [];
    const refreshedCart: CartItem[] = [];
    for (const item of target.cart) {
      const freshVar = varLookup.get(item.varianteId);
      if (!freshVar || freshVar.stock <= 0) {
        avisos.push(`• ${item.nombreProducto} (T.${item.talla}): sin stock disponible (removida).`);
        continue;
      }
      const nextQty = Math.min(item.cantidad, freshVar.stock);
      if (nextQty < item.cantidad) {
        avisos.push(
          `• ${item.nombreProducto} (T.${item.talla}): stock ajustado de ${item.cantidad} a ${nextQty}.`
        );
      }
      if (freshVar.precio !== item.precio) {
        avisos.push(
          `• ${item.nombreProducto} (T.${item.talla}): precio actualizado a ${formatCurrency(freshVar.precio)}.`
        );
      }
      refreshedCart.push({
        ...item,
        cartKey: item.cartKey || (item.loteId ? `${item.varianteId}__${item.loteId}` : item.varianteId),
        precio: freshVar.precio,
        costoUnitario: Number(freshVar.costo_unitario) || item.costoUnitario || 0,
        stockDisponible: freshVar.stock,
        cantidad: nextQty,
        descuento: Math.min(freshVar.precio, item.descuento || 0),
      });
    }

    setCart(refreshedCart);
    // Restaurar datos del cliente si fueron ingresados
    if (target.etiqueta !== undefined) {
      setClienteNombre(target.clienteNombre || '');
      setClienteTelefono(target.clienteTelefono || '');
    } else if (target.clienteNombre && !target.clienteNombre.startsWith('Cliente #')) {
      setClienteNombre(target.clienteNombre);
      setClienteTelefono(target.clienteTelefono || '');
    }
    persistPausedSales(ventasEnEspera.filter((v) => v.id !== pausedId));

    if (avisos.length > 0) {
      alert(`La venta retomada se actualizó con el inventario y precios actuales:\n\n${avisos.join('\n')}`);
    }
  };

  const loadData = async (options?: { silent?: boolean }) => {
    const isSilent = options?.silent ?? false;
    if (!isSilent) {
      setLoading(true);
    }
    try {
      const localColors = readLocalJson<Record<string, string>>(COLEGIO_COLORS_STORAGE_KEY, {});
      const localOrder = readLocalJson<string[]>(POS_ORDER_STORAGE_KEY, []);
      const localOrderIndex = new Map<string, number>(
        localOrder.map((id, idx) => [id, idx])
      );

      const { data: colData } = await supabase
        .from('colegios')
        .select('*')
        .order('nombre');
      if (colData) {
        const mergedCols = (colData as Colegio[]).map((c) => ({
          ...c,
          color_tema: c.color_tema && c.color_tema !== 'default'
            ? c.color_tema
            : localColors[c.id] || c.color_tema || 'default',
        }));
        setColegios(mergedCols);
        if (mergedCols.length > 0 && !colorTargetColegioId) {
          setColorTargetColegioId(mergedCols[0].id);
        }
      }

      const { data: prodData } = await supabase
        .from('productos')
        .select(`
          *,
          colegios (*),
          categorias (*),
          variantes (*)
        `)
        .eq('activo', true)
        .order('nombre');

      if (prodData) {
        const hasDbOrder = (prodData as Producto[]).some(
          (p) => typeof p.orden_pos === 'number' && p.orden_pos > 0
        );

        const enriched = (prodData as Producto[]).map((p) => {
          const colColor = p.colegios
            ? p.colegios.color_tema && p.colegios.color_tema !== 'default'
              ? p.colegios.color_tema
              : localColors[p.colegios.id] || p.colegios.color_tema || 'default'
            : undefined;
          return {
            ...p,
            colegios: p.colegios ? { ...p.colegios, color_tema: colColor } : p.colegios,
            variantes: sortVariantes(p.variantes),
          };
        });

        enriched.sort((a, b) => {
          if (hasDbOrder) {
            const posA = a.orden_pos && a.orden_pos > 0 ? a.orden_pos : Number.MAX_SAFE_INTEGER;
            const posB = b.orden_pos && b.orden_pos > 0 ? b.orden_pos : Number.MAX_SAFE_INTEGER;
            if (posA !== posB) return posA - posB;
          }
          const locA = localOrderIndex.has(a.id) ? localOrderIndex.get(a.id)! : Number.MAX_SAFE_INTEGER;
          const locB = localOrderIndex.has(b.id) ? localOrderIndex.get(b.id)! : Number.MAX_SAFE_INTEGER;
          if (locA !== locB) return locA - locB;
          return a.nombre.localeCompare(b.nombre, 'es');
        });

        setProductos(enriched);
      }
    } catch (err) {
      console.error('Error cargando catálogo:', err);
    } finally {
      if (!isSilent) {
        setLoading(false);
      }
    }
  };

  const persistProductosOrder = async (nextList: Producto[]) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          POS_ORDER_STORAGE_KEY,
          JSON.stringify(nextList.map((p) => p.id))
        );
      }
    } catch {
      // Ignorar fallo de localStorage
    }

    const updates = nextList
      .map((p, idx) => ({ id: p.id, prevPos: p.orden_pos || 0, nextPos: idx + 1 }))
      .filter((u) => u.prevPos !== u.nextPos);

    if (updates.length === 0) return;

    setSavingLayout(true);
    try {
      await Promise.all(
        updates.map((u) =>
          supabase.from('productos').update({ orden_pos: u.nextPos }).eq('id', u.id)
        )
      );
    } catch {
      // Fallback silencioso a localStorage si falta columna orden_pos en Supabase
    } finally {
      setSavingLayout(false);
    }
  };

  const handleMoveProducto = (prodId: string, direction: -1 | 1) => {
    if (!isAdmin) return;
    const visibleIdx = filteredProductos.findIndex((p) => p.id === prodId);
    const targetVisibleIdx = visibleIdx + direction;
    if (visibleIdx < 0 || targetVisibleIdx < 0 || targetVisibleIdx >= filteredProductos.length) {
      return;
    }

    const targetId = filteredProductos[targetVisibleIdx].id;
    const idxA = productos.findIndex((p) => p.id === prodId);
    const idxB = productos.findIndex((p) => p.id === targetId);
    if (idxA < 0 || idxB < 0) return;

    const next = [...productos];
    const temp = next[idxA];
    next[idxA] = next[idxB];
    next[idxB] = temp;

    const renumbered = next.map((p, idx) => ({ ...p, orden_pos: idx + 1 }));
    setProductos(renumbered);
    persistProductosOrder(next);
  };

  const handleDropProducto = (sourceId: string, targetId: string) => {
    if (!isAdmin) return;
    if (!sourceId || !targetId || sourceId === targetId) return;
    const sourceIdx = productos.findIndex((p) => p.id === sourceId);
    const targetIdx = productos.findIndex((p) => p.id === targetId);
    if (sourceIdx < 0 || targetIdx < 0) return;

    const next = [...productos];
    const [moved] = next.splice(sourceIdx, 1);
    next.splice(targetIdx, 0, moved);

    const renumbered = next.map((p, idx) => ({ ...p, orden_pos: idx + 1 }));
    setProductos(renumbered);
    persistProductosOrder(next);
  };

  const handleSetColegioColor = async (colegioId: string, colorKey: string) => {
    if (!isAdmin || !colegioId) return;
    try {
      if (typeof window !== 'undefined') {
        const prev = readLocalJson<Record<string, string>>(COLEGIO_COLORS_STORAGE_KEY, {});
        prev[colegioId] = colorKey;
        window.localStorage.setItem(COLEGIO_COLORS_STORAGE_KEY, JSON.stringify(prev));
      }
    } catch {
      // Ignorar fallo de localStorage
    }

    setColegios((prev) =>
      prev.map((c) => (c.id === colegioId ? { ...c, color_tema: colorKey } : c))
    );
    setProductos((prev) =>
      prev.map((p) =>
        p.colegio_id === colegioId && p.colegios
          ? { ...p, colegios: { ...p.colegios, color_tema: colorKey } }
          : p
      )
    );

    setSavingLayout(true);
    try {
      await supabase.from('colegios').update({ color_tema: colorKey }).eq('id', colegioId);
    } catch {
      // Fallback silencioso a localStorage si falta columna color_tema en Supabase
    } finally {
      setSavingLayout(false);
    }
  };

  const handlePosQrScan = async (rawScanned: string) => {
    const normalized = normalizeScannedQr(rawScanned);
    if (!normalized) return;

    // 1. Si tiene formato de lote corto (ej. 26-0015 o atajo 26-15 / 260015), consultar lote exacto
    if (isCodigoLoteFormat(normalized)) {
      const dbRes = await buscarLoteOVariantePorQr(normalized);
      if (!dbRes || !dbRes.lote) {
        setQrScanFeedback({
          ok: false,
          message: `Lote "${normalized}" no encontrado en prendas activas.`,
        });
        return;
      }

      const { producto: foundProd, variante: foundVar, lote: foundLote } = dbRes;
      const lotKey = `${foundVar.id}__${foundLote.id}`;
      const qtyInLot = cart.find((c) => c.cartKey === lotKey)?.cantidad || 0;
      const totalVarInCart = cart
        .filter((c) => c.varianteId === foundVar.id)
        .reduce((s, c) => s + c.cantidad, 0);

      if (
        foundLote.cantidad_disponible <= 0 ||
        qtyInLot + 1 > foundLote.cantidad_disponible ||
        totalVarInCart + 1 > foundVar.stock
      ) {
        setQrScanFeedback({
          ok: false,
          message: `Sin stock disponible en lote ${foundLote.codigo_lote} (${foundProd.nombre} T.${foundVar.talla}). Disponible: ${foundLote.cantidad_disponible}.`,
        });
        return;
      }

      addToCart(foundProd, foundVar, foundLote);
      setQrScanFeedback({
        ok: true,
        message: `+1 ${foundProd.nombre} · Talla ${foundVar.talla} [Lote ${foundLote.codigo_lote}]`,
      });
      return;
    }

    // 2. Búsqueda heredada por CP-XXXX o UUID
    let foundProd: Producto | undefined;
    let foundVar: Variante | undefined;

    for (const p of productos) {
      const matchVar = (p.variantes || []).find(
        (v) => (v.codigo_qr && v.codigo_qr.toUpperCase() === normalized.toUpperCase()) || v.id === normalized
      );
      if (matchVar) {
        foundProd = p;
        foundVar = matchVar;
        break;
      }
    }

    if (!foundProd || !foundVar) {
      const dbRes = await buscarLoteOVariantePorQr(normalized);
      if (dbRes) {
        foundProd = dbRes.producto;
        foundVar = dbRes.variante;
      }
    }

    if (!foundProd || !foundVar) {
      setQrScanFeedback({
        ok: false,
        message: `Código "${normalized}" no encontrado en prendas activas.`,
      });
      return;
    }

    const totalVarInCart = cart
      .filter((c) => c.varianteId === foundVar!.id)
      .reduce((s, c) => s + c.cantidad, 0);
    if (foundVar.stock <= 0 || totalVarInCart + 1 > foundVar.stock) {
      setQrScanFeedback({
        ok: false,
        message: `Sin stock suficiente para ${foundProd.nombre} (Talla ${foundVar.talla}). Disponible: ${foundVar.stock}.`,
      });
      return;
    }

    addToCart(foundProd, foundVar);
    setQrScanFeedback({
      ok: true,
      message: `+1 ${foundProd.nombre} · Talla ${foundVar.talla} (${foundProd.colegios?.nombre || 'General'})`,
    });
  };

  const addToCart = (
    producto: Producto,
    variante: Variante,
    lote?: { id: string; codigo_lote: string; cantidad_disponible: number; costo_unitario?: number | null } | null
  ) => {
    if (variante.stock <= 0) return;
    if (lote && lote.cantidad_disponible <= 0) return;

    const cartKey = lote ? `${variante.id}__${lote.id}` : variante.id;
    const maxStockLinea = lote ? Math.min(variante.stock, lote.cantidad_disponible) : variante.stock;

    setCart((prev) => {
      const totalVarEnCarrito = prev
        .filter((item) => item.varianteId === variante.id)
        .reduce((s, item) => s + item.cantidad, 0);
      if (totalVarEnCarrito >= variante.stock) return prev;

      const existing = prev.find((item) => item.cartKey === cartKey);
      if (existing) {
        if (existing.cantidad >= maxStockLinea) return prev;
        return prev.map((item) =>
          item.cartKey === cartKey
            ? { ...item, cantidad: item.cantidad + 1 }
            : item
        );
      }
      return [
        ...prev,
        {
          cartKey,
          varianteId: variante.id,
          productoId: producto.id,
          loteId: lote?.id || null,
          codigoLote: lote?.codigo_lote || null,
          nombreProducto: producto.nombre,
          colegioNombre: producto.colegios?.nombre || 'General',
          talla: variante.talla,
          precio: variante.precio,
          costoUnitario: Number(lote?.costo_unitario ?? variante.costo_unitario) || 0,
          cantidad: 1,
          stockDisponible: maxStockLinea,
          descuento: 0,
        },
      ];
    });
  };

  const updateQuantity = (cartKey: string, delta: number) => {
    setCart((prev) => {
      const target = prev.find((i) => i.cartKey === cartKey);
      if (!target) return prev;
      if (delta > 0) {
        const totalVar = prev
          .filter((i) => i.varianteId === target.varianteId)
          .reduce((s, i) => s + i.cantidad, 0);
        const prodMatch = productos.find((p) => p.id === target.productoId);
        const varMatch = prodMatch?.variantes?.find((v) => v.id === target.varianteId);
        if (varMatch && totalVar + delta > varMatch.stock) return prev;
      }

      return prev
        .map((item) => {
          if (item.cartKey === cartKey) {
            const newQty = item.cantidad + delta;
            if (newQty <= 0) return null;
            if (newQty > item.stockDisponible) return item;
            return { ...item, cantidad: newQty };
          }
          return item;
        })
        .filter(Boolean) as CartItem[];
    });
  };

  const updateDiscount = (cartKey: string, descuento: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.cartKey === cartKey) {
          const cleanDesc = isNaN(descuento) ? 0 : Math.max(0, Math.min(item.precio, descuento));
          return { ...item, descuento: cleanDesc };
        }
        return item;
      })
    );
  };

  const removeFromCart = (cartKey: string) => {
    setCart((prev) => prev.filter((item) => item.cartKey !== cartKey));
  };

  const subtotalBruto = cart.reduce((acc, item) => acc + item.precio * item.cantidad, 0);
  const totalDescuentos = cart.reduce(
    (acc, item) => acc + Math.min(item.precio, Math.max(0, item.descuento || 0)) * item.cantidad,
    0
  );
  const totalVenta = Math.max(0, subtotalBruto - totalDescuentos);
  const numMontoRecibido = parseFloat(montoRecibido) || 0;
  const numMixtoEfectivo = Math.max(0, parseFloat(montoEfectivoMixto) || 0);
  const numMixtoTransferencia = Math.max(0, parseFloat(montoTransferenciaMixto) || 0);
  const totalRecibidoMixto = numMixtoEfectivo + numMixtoTransferencia;
  const faltanteMixto = Math.max(0, totalVenta - totalRecibidoMixto);
  const cambio =
    metodoPago === 'efectivo' && numMontoRecibido >= totalVenta
      ? numMontoRecibido - totalVenta
      : metodoPago === 'mixto' && totalRecibidoMixto >= totalVenta
        ? totalRecibidoMixto - totalVenta
        : 0;

  // Filtrado de productos
  const filteredProductos = productos.filter((p) => {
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
    return matchesColegio && matchesSearch;
  });

  const handleProcesarVenta = async () => {
    if (cart.length === 0) return;
    if (!cajaDestino) {
      alert('Acción bloqueada: No hay un turno de caja abierto para registrar esta venta. Abre un turno de caja primero.');
      return;
    }
    if (metodoPago === 'efectivo' && numMontoRecibido > 0 && numMontoRecibido < totalVenta) {
      alert('El monto en efectivo recibido es menor al total de la venta.');
      return;
    }
    if (metodoPago === 'mixto') {
      if (numMixtoEfectivo <= 0 || numMixtoTransferencia <= 0) {
        alert(
          'En pago mixto tanto Efectivo como Transferencia deben ser mayores a $0. Si solo usas un método, selecciónalo directamente.'
        );
        return;
      }
      if (numMixtoTransferencia > totalVenta) {
        alert(
          `El monto por Transferencia (${formatCurrency(numMixtoTransferencia)}) no puede superar el total de la venta (${formatCurrency(totalVenta)}).`
        );
        return;
      }
      if (totalRecibidoMixto < totalVenta) {
        alert(
          `En pago mixto la suma de Efectivo y Transferencia (${formatCurrency(totalRecibidoMixto)}) es menor al total de la venta (${formatCurrency(totalVenta)}).`
        );
        return;
      }
    }

    // Si es vendedor y aplicó descuento manual, exigir PIN de Administrador
    if (!isAdmin && totalDescuentos > 0) {
      setShowPinDescuentoModal(true);
      return;
    }

    await ejecutarVentaConfirmada();
  };

  const ejecutarVentaConfirmada = async () => {
    if (cart.length === 0 || !cajaDestino) return;
    setProcessingVenta(true);
    try {
      const efectivoFinal =
        metodoPago === 'efectivo'
          ? numMontoRecibido || totalVenta
          : metodoPago === 'mixto'
            ? numMixtoEfectivo
            : 0;
      const transferenciaFinal =
        metodoPago === 'transferencia'
          ? totalVenta
          : metodoPago === 'mixto'
            ? numMixtoTransferencia
            : 0;
      const montoRecibidoFinal =
        metodoPago === 'efectivo'
          ? numMontoRecibido || totalVenta
          : metodoPago === 'mixto'
            ? totalRecibidoMixto
            : totalVenta;

      const detalles = cart.map((item) => {
        const descUnitario = Math.min(item.precio, Math.max(0, item.descuento || 0));
        return {
          variante_id: item.varianteId,
          producto_id: item.productoId,
          lote_id: item.loteId || null,
          codigo_lote: item.codigoLote || null,
          nombre_producto: `${item.nombreProducto} (${item.colegioNombre})`,
          talla: item.talla,
          cantidad: item.cantidad,
          precio_unitario: item.precio,
          descuento: descUnitario,
          subtotal: Math.max(0, item.precio - descUnitario) * item.cantidad,
        };
      });

      // Registrar venta atómicamente en servidor (transacción RPC + bloqueo de stock + Kardex)
      const res = await fetch('/api/pos/venta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sesion_caja_id: cajaDestino.id,
          vendedor_id: vendedorAsignado?.id || null,
          vendedor_nombre: vendedorAsignado?.nombre || currentUser?.nombre || null,
          cliente_nombre: clienteNombre.trim() || null,
          cliente_telefono: clienteTelefono.trim() || null,
          metodo_pago: metodoPago,
          monto_recibido: montoRecibidoFinal,
          monto_efectivo: efectivoFinal,
          monto_transferencia: transferenciaFinal,
          detalles,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.venta) {
        if (res.status === 409) {
          await loadData({ silent: true });
        }
        throw new Error(json.error || 'No se pudo registrar la venta.');
      }

      const ventaData = json.venta;

      // Actualizar directorio de clientes frecuentes en segundo plano
      if (clienteNombre.trim() || clienteTelefono.trim()) {
        upsertClienteRecord(clienteNombre, clienteTelefono).then(() =>
          loadClientesDirectory().then(setClientesList)
        );
      }

      // Preparar ticket para impresión y WhatsApp
      setTicketParaImprimir({
        tipo: 'venta',
        ventaId: ventaData.id,
        numeroVenta: ventaData.numero_venta,
        fecha: ventaData.created_at || new Date().toISOString(),
        clienteNombre: clienteNombre || undefined,
        clienteTelefono: clienteTelefono || undefined,
        vendedorNombre: vendedorAsignado?.nombre || undefined,
        items: cart.map((i) => {
          const descUnitario = Math.min(i.precio, Math.max(0, i.descuento || 0));
          return {
            nombre: `${i.nombreProducto}`,
            talla: i.talla,
            cantidad: i.cantidad,
            precioUnitario: i.precio,
            descuento: descUnitario,
            subtotal: Math.max(0, i.precio - descUnitario) * i.cantidad,
          };
        }),
        metodoPago,
        total: totalVenta,
        montoRecibido: montoRecibidoFinal,
        montoEfectivo: efectivoFinal,
        montoTransferencia: transferenciaFinal,
        cambio: cambio,
      });

      // Limpiar carrito y modal
      setCart([]);
      setClienteNombre('');
      setClienteTelefono('');
      setMontoRecibido('');
      setMontoEfectivoMixto('');
      setMontoTransferenciaMixto('');
      setShowCobroModal(false);

      // Recargar catálogo actualizado en silencio
      loadData({ silent: true });
    } catch (err: any) {
      console.error('Error procesando venta:', err);
      alert('Hubo un error al registrar la venta: ' + err.message);
    } finally {
      setProcessingVenta(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8">
      
      {/* Bloqueo obligatorio si no hay turno de caja abierto */}
      {!cajaDestino && (
        <div className="mb-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-rose-900 shadow-sm">
          <div className="flex items-center gap-3">
            <Lock className="w-5 h-5 text-rose-600 shrink-0" />
            <p className="text-sm">
              <strong>Caja Cerrada:</strong> No es posible registrar ventas hasta que abras tu turno de caja.
            </p>
          </div>
          <button
            onClick={onOpenCajaTab}
            className="whitespace-nowrap px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition-colors shadow-sm"
          >
            Abrir Turno de Caja →
          </button>
        </div>
      )}

      {/* Grid Principal: Catálogo de Uniformes a la izquierda, Carrito/Caja a la derecha */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* COLUMNA IZQUIERDA: Búsqueda y Catálogo (8 cols en desktop; debajo del carrito en móvil/tablet) */}
        <div className="order-2 lg:order-1 lg:col-span-7 xl:col-span-8 space-y-4">
          
          {/* Barra de Filtros: Colegios, Búsqueda y Botón Editar Posición / Colores */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-col md:flex-row gap-3">
              
              {/* Selector de Colegio */}
              <div className="md:w-1/3 relative">
                <School className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <select
                  value={selectedColegio}
                  onChange={(e) => {
                    setSelectedColegio(e.target.value);
                    if (e.target.value !== 'todos') {
                      setColorTargetColegioId(e.target.value);
                    }
                  }}
                  className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-all"
                >
                  <option value="todos">Todos los Colegios ({colegios.length})</option>
                  {colegios.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              {/* Buscador de Prenda o Talla */}
              <div className="md:flex-1 relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Buscar prenda, talla o lote (26-0015 / Enter)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={async (e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) {
                      const norm = normalizeScannedQr(searchQuery);
                      if (isCodigoLoteFormat(norm)) {
                        e.preventDefault();
                        await handlePosQrScan(norm);
                        setSearchQuery('');
                      }
                    }
                  }}
                  className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-all"
                />
              </div>

              {/* Botón Escanear QR */}
              <button
                type="button"
                onClick={() => {
                  setQrScanFeedback(null);
                  setShowQrScanner(true);
                }}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-all whitespace-nowrap"
                title="Escanear código QR con cámara web o celular para agregar al carrito"
              >
                <QrCode className="w-4 h-4" />
                <span>Escanear QR</span>
              </button>

              {/* Botón Activar Edición de Posición y Colores (solo Administrador) */}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setEditLayoutMode((prev) => !prev)}
                  className={`flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-all whitespace-nowrap ${
                    editLayoutMode
                      ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-500/20'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                  title="Activa este modo para reordenar las tarjetas y asignar colores sutiles por colegio"
                >
                  {editLayoutMode ? <Check className="w-4 h-4" /> : <Move className="w-4 h-4 text-blue-600" />}
                  <span>{editLayoutMode ? 'Listo (Guardar Vista)' : 'Editar Posición / Color'}</span>
                </button>
              )}

            </div>

            {/* Panel de Organización y Color Sutil por Colegio (solo activo en modo edición) */}
            {isAdmin && editLayoutMode && (
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900 bg-blue-50/80 border border-blue-200 rounded-xl px-3 py-2">
                  <span>
                    <strong>Modo Edición activo:</strong> Arrastra cualquier tarjeta a otra posición o usa las flechas <strong>← →</strong>. Haz clic en un colegio abajo para darle un color sutil a todas sus prendas.
                  </span>
                  {savingLayout && (
                    <span className="text-[11px] font-bold text-blue-600">Guardando...</span>
                  )}
                </div>

                {colegios.length > 0 && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <div className="flex items-center gap-2 sm:w-64 shrink-0">
                      <Palette className="w-4 h-4 text-indigo-600 shrink-0" />
                      <select
                        value={colorTargetColegioId}
                        onChange={(e) => setColorTargetColegioId(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {colegios.map((c) => (
                          <option key={c.id} value={c.id}>
                            Color de: {c.nombre}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {COLEGIO_COLOR_PALETTE.map((opt) => {
                        const targetColegio = colegios.find((c) => c.id === colorTargetColegioId);
                        const activeColorStyle = getColegioColorStyle(targetColegio?.color_tema);
                        const isSelected = activeColorStyle.key === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => handleSetColegioColor(colorTargetColegioId, opt.key)}
                            title={opt.label}
                            className={`w-7 h-7 rounded-full border-2 transition-all flex items-center justify-center ${opt.swatchClass} ${
                              isSelected
                                ? 'ring-2 ring-offset-1 ring-blue-600 scale-110'
                                : 'hover:scale-105 opacity-85 hover:opacity-100'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5 text-slate-800" />}
                          </button>
                        );
                      })}
                      <span className="text-[11px] font-semibold text-slate-500 ml-1">
                        {getColegioColorStyle(
                          colegios.find((c) => c.id === colorTargetColegioId)?.color_tema
                        ).label}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Listado de Prendas */}
          {loading ? (
            <div className="bg-white rounded-2xl p-12 text-center text-slate-400">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent mb-3" />
              <p className="text-sm font-medium">Cargando catálogo de uniformes...</p>
            </div>
          ) : filteredProductos.length === 0 ? (
            <div className="bg-white rounded-2xl p-12 text-center text-slate-500 border border-slate-200">
              <p className="font-semibold text-base">No se encontraron prendas con este criterio</p>
              <p className="text-xs text-slate-400 mt-1">Prueba seleccionando otro colegio o agregando prendas en la pestaña de Inventario.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredProductos.map((prod, idx) => {
                const colorStyle = getColegioColorStyle(prod.colegios?.color_tema);
                const isDragging = draggedProdId === prod.id;
                const isDragOver = dragOverProdId === prod.id && draggedProdId !== prod.id;

                return (
                  <div
                    key={prod.id}
                    draggable={editLayoutMode}
                    onDragStart={(e) => {
                      if (!editLayoutMode) return;
                      setDraggedProdId(prod.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', prod.id);
                    }}
                    onDragOver={(e) => {
                      if (!editLayoutMode) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverProdId !== prod.id) {
                        setDragOverProdId(prod.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverProdId === prod.id) {
                        setDragOverProdId(null);
                      }
                    }}
                    onDrop={(e) => {
                      if (!editLayoutMode) return;
                      e.preventDefault();
                      const sourceId = draggedProdId || e.dataTransfer.getData('text/plain');
                      setDragOverProdId(null);
                      setDraggedProdId(null);
                      handleDropProducto(sourceId, prod.id);
                    }}
                    onDragEnd={() => {
                      setDraggedProdId(null);
                      setDragOverProdId(null);
                    }}
                    className={`rounded-2xl p-4 border shadow-sm transition-all flex flex-col justify-between ${colorStyle.cardClass} ${
                      editLayoutMode
                        ? 'cursor-grab active:cursor-grabbing ring-1 ring-slate-300/60'
                        : ''
                    } ${isDragging ? 'opacity-45 scale-[0.98]' : ''} ${
                      isDragOver ? 'ring-2 ring-blue-500 border-blue-500 scale-[1.02]' : ''
                    }`}
                  >
                    <div>
                      {/* Controles de posición rápida en modo edición */}
                      {editLayoutMode && (
                        <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-200/70">
                          <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
                            <GripVertical className="w-3.5 h-3.5 text-slate-400" />
                            <span>Pos. #{idx + 1}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setColorTargetColegioId(prod.colegio_id)}
                              title={`Seleccionar ${prod.colegios?.nombre || 'colegio'} para cambiar color`}
                              className={`p-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-colors ${
                                colorTargetColegioId === prod.colegio_id
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              <Palette className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveProducto(prod.id, -1)}
                              title="Mover antes"
                              className="p-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === filteredProductos.length - 1}
                              onClick={() => handleMoveProducto(prod.id, 1)}
                              title="Mover después"
                              className="p-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-2 mb-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (editLayoutMode) setColorTargetColegioId(prod.colegio_id);
                          }}
                          className={`inline-block text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md text-left ${colorStyle.badgeClass} ${
                            editLayoutMode ? 'cursor-pointer hover:opacity-80' : 'cursor-default'
                          }`}
                        >
                          {prod.colegios?.nombre || 'General'}
                        </button>
                        {prod.categorias && (
                          <span className="text-[11px] text-slate-500 font-medium">
                            {prod.categorias.nombre}
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-slate-800 text-sm leading-snug">
                        {prod.nombre}
                      </h3>
                      {prod.descripcion && (
                        <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">{prod.descripcion}</p>
                      )}
                    </div>

                    {/* Selector de Tallas con su Stock y Precio */}
                    <div className={`mt-4 pt-3 border-t border-slate-200/70 ${editLayoutMode ? 'opacity-60 pointer-events-none' : ''}`}>
                      <p className="text-[11px] font-bold text-slate-500 mb-2">Tallas disponibles:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {prod.variantes && prod.variantes.length > 0 ? (
                          prod.variantes.map((v) => {
                            const sinStock = v.stock <= 0;
                            return (
                              <button
                                key={v.id}
                                disabled={sinStock || editLayoutMode}
                                onClick={() => addToCart(prod, v)}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                                  sinStock
                                    ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed line-through'
                                    : 'bg-white/90 hover:bg-blue-600 hover:text-white text-slate-700 border border-slate-200 hover:border-blue-600 active:scale-95 shadow-sm'
                                }`}
                                title={sinStock ? 'Agotado' : `${v.talla}: ${v.stock} disponibles`}
                              >
                                <span>{v.talla}</span>
                                <span className="text-[10px] opacity-80">
                                  {formatCurrency(v.precio)}
                                </span>
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    v.stock > 2 ? 'bg-emerald-500' : v.stock > 0 ? 'bg-amber-500' : 'bg-rose-500'
                                  }`}
                                />
                              </button>
                            );
                          })
                        ) : (
                          <span className="text-xs text-slate-400 italic">Sin tallas registradas</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

        </div>

        {/* COLUMNA DERECHA: Carrito de Compra / Mostrador de Caja (arriba en móvil/tablet, al lado en desktop) */}
        <div className="order-1 lg:order-2 lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden flex flex-col lg:max-h-[calc(100vh-6rem)]">
            
            {/* Encabezado del Carrito */}
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-blue-400" />
                <h2 className="font-bold text-sm tracking-wide">Venta en Curso</h2>
              </div>
              <span className="bg-blue-600 text-white text-xs font-bold px-2.5 py-0.5 rounded-full">
                {cart.reduce((a, b) => a + b.cantidad, 0)} {cart.reduce((a, b) => a + b.cantidad, 0) === 1 ? 'prenda' : 'prendas'}
              </span>
            </div>

            {/* Ventas en espera ("Parking") */}
            {ventasEnEspera.length > 0 && (
              <div className="px-3 py-2 bg-amber-50 border-b border-amber-200 space-y-1.5">
                <span className="text-[10px] font-black uppercase text-amber-800 block">
                  Ventas en Espera ({ventasEnEspera.length}):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ventasEnEspera.map((vs) => (
                    <div
                      key={vs.id}
                      className="inline-flex items-center gap-1 bg-white border border-amber-300 rounded-lg px-2 py-1 text-[11px] font-bold text-amber-900 shadow-xs"
                    >
                      <button
                        type="button"
                        onClick={() => handleRetomarVenta(vs.id)}
                        className="flex items-center gap-1 hover:text-blue-700"
                        title="Retomar esta venta"
                      >
                        <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="max-w-[130px] truncate">{vs.etiqueta || vs.clienteNombre}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => persistPausedSales(ventasEnEspera.filter((x) => x.id !== vs.id))}
                        className="text-slate-400 hover:text-rose-600 ml-0.5"
                        title="Descartar espera"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Lista de Items en Carrito */}
            <div className="p-4 flex-1 overflow-y-auto divide-y divide-slate-100 space-y-3 min-h-[160px] max-h-[320px]">
              {cart.length === 0 ? (
                <div className="py-12 text-center text-slate-400">
                  <ShoppingCart className="w-10 h-10 mx-auto text-slate-200 mb-2" />
                  <p className="text-sm font-medium">El mostrador está vacío</p>
                  <p className="text-xs mt-1">Haz clic en una talla del catálogo para agregarla a la venta.</p>
                </div>
              ) : (
                cart.map((item) => {
                  const descUnitario = Math.min(item.precio, Math.max(0, item.descuento || 0));
                  const tieneDescuento = descUnitario > 0;
                  const itemSubtotal = Math.max(0, item.precio - descUnitario) * item.cantidad;

                  return (
                    <div key={item.cartKey} className="pt-3 first:pt-0 flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <h4 className="text-xs font-bold text-slate-800 truncate">
                            {item.nombreProducto}
                          </h4>
                          <p className="text-[11px] text-slate-500 flex items-center gap-1 flex-wrap">
                            <span>{item.colegioNombre} •</span>
                            <span className="font-semibold text-blue-600">Talla {item.talla}</span>
                            {item.codigoLote && (
                              <span className="font-mono font-bold text-[10px] text-indigo-700 bg-indigo-50 border border-indigo-200 px-1 py-0.2 rounded">
                                Lote {item.codigoLote}
                              </span>
                            )}
                          </p>

                          <div className="flex items-center gap-1.5 mt-0.5">
                            {tieneDescuento ? (
                              <>
                                <span className="text-xs font-black text-emerald-700">
                                  {formatCurrency(itemSubtotal)}
                                </span>
                                <span className="text-[10px] text-slate-400 line-through">
                                  {formatCurrency(item.precio * item.cantidad)}
                                </span>
                                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200">
                                  -{formatCurrency(descUnitario * item.cantidad)}
                                </span>
                              </>
                            ) : (
                              <span className="text-xs font-semibold text-slate-900">
                                {formatCurrency(itemSubtotal)}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Controles de Cantidad (+ / -) y Eliminar */}
                        <div className="flex items-center gap-1">
                          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                            <button
                              onClick={() => updateQuantity(item.cartKey, -1)}
                              className="w-6 h-6 rounded-lg bg-white shadow-xs flex items-center justify-center text-slate-600 hover:text-slate-900 active:scale-95"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-5 text-center text-xs font-bold text-slate-800">
                              {item.cantidad}
                            </span>
                            <button
                              onClick={() => updateQuantity(item.cartKey, 1)}
                              disabled={item.cantidad >= item.stockDisponible}
                              className="w-6 h-6 rounded-lg bg-white shadow-xs flex items-center justify-center text-slate-600 hover:text-slate-900 active:scale-95 disabled:opacity-40"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          <button
                            onClick={() => removeFromCart(item.cartKey)}
                            className="text-slate-400 hover:text-rose-600 p-1.5 rounded-lg hover:bg-rose-50 transition-colors"
                            title="Eliminar prenda"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Campo para Descuento Manual por Prenda */}
                      <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200/80">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                          <Tag className="w-3 h-3 text-emerald-600" />
                          <span>Desc. por prenda:</span>
                        </label>
                        <div className="relative flex items-center">
                          <span className="absolute left-2 text-[11px] font-bold text-slate-400">$</span>
                          <input
                            type="number"
                            min="0"
                            max={item.precio}
                            step="500"
                            placeholder="0"
                            value={item.descuento || ''}
                            onChange={(e) => updateDiscount(item.cartKey, parseFloat(e.target.value) || 0)}
                            className="w-24 pl-5 pr-2 py-1 bg-white border border-slate-200 focus:border-emerald-500 rounded-lg text-xs font-bold text-slate-800 text-right focus:ring-1 focus:ring-emerald-500 transition-colors"
                            title="Descuento manual en pesos para cada unidad de esta prenda"
                          />
                        </div>
                      </div>

                      {isAdmin && item.costoUnitario > 0 && item.precio - descUnitario < item.costoUnitario && (
                        <p className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                          ⚠️ Aviso Admin: Precio neto ({formatCurrency(item.precio - descUnitario)}) inferior al costo ({formatCurrency(item.costoUnitario)}).
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Selector de Vendedor (Visible solo para Administrador) */}
            {isAdmin && (
              <div className="px-4 py-3 bg-blue-50/70 border-b border-blue-100 space-y-1.5">
                <label className="text-[10px] font-bold text-blue-800 uppercase tracking-wider flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                  <span>Vendedor que realiza la venta:</span>
                </label>
                <select
                  value={selectedVendedorId}
                  onChange={(e) => setSelectedVendedorId(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white border border-blue-200 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-blue-500"
                >
                  {vendedoresActivos.map((u) => {
                    const tieneCaja = cajasAbiertas.some((c) => c.usuario_id === u.id);
                    return (
                      <option key={u.id} value={u.id}>
                        {u.nombre} ({u.rol === 'admin' ? 'Admin' : 'Vendedor'}) —{' '}
                        {tieneCaja ? 'Caja abierta' : 'Sin caja propia'}
                      </option>
                    );
                  })}
                </select>
                {cajaDestino ? (
                  <p className="text-[10px] text-emerald-700 font-semibold">
                    ✓ Esta venta entrará a la caja abierta de:{' '}
                    <strong>{cajaDestino.usuario_nombre || currentUser?.nombre}</strong>
                  </p>
                ) : (
                  <p className="text-[10px] text-rose-600 font-semibold">
                    ⚠ Ni {vendedorAsignado?.nombre} ni tú tienen caja abierta. Abre una para cobrar.
                  </p>
                )}
              </div>
            )}

            {/* Resumen y Botón de Cobrar */}
            {cart.length > 0 && (
              <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-3">
                {totalDescuentos > 0 && (
                  <div className="space-y-1 pb-2 border-b border-slate-200 text-xs">
                    <div className="flex justify-between text-slate-500">
                      <span>Subtotal bruto</span>
                      <span>{formatCurrency(subtotalBruto)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-emerald-600">
                      <span>Descuento aplicado</span>
                      <span>-{formatCurrency(totalDescuentos)}</span>
                    </div>
                  </div>
                )}

                <div className="flex justify-between items-baseline">
                  <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total a Pagar</span>
                  <span className="text-2xl font-black text-slate-900">
                    {formatCurrency(totalVenta)}
                  </span>
                </div>

                {!isAdmin && totalDescuentos > 0 && (
                  <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2 text-center">
                    🔑 Descuento aplicado: requerirá PIN de Administrador al finalizar el cobro.
                  </p>
                )}

                {!cajaDestino && (
                  <p className="text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2 text-center">
                    🔒 Abre un turno de caja para habilitar el cobro
                  </p>
                )}

                <div className="grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="py-3 px-2 rounded-xl border border-slate-300 text-slate-600 font-bold text-xs hover:bg-slate-200 transition-colors"
                  >
                    Vaciar
                  </button>
                  <button
                    type="button"
                    onClick={handlePausarVenta}
                    title="Guardar temporalmente esta venta en espera"
                    className="py-3 px-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs transition-colors flex items-center justify-center gap-1"
                  >
                    <PauseCircle className="w-3.5 h-3.5" />
                    <span>Pausar</span>
                  </button>
                  <button
                    disabled={!cajaDestino}
                    onClick={() => {
                      if (!cajaDestino) {
                        onOpenCajaTab();
                        return;
                      }
                      setShowCobroModal(true);
                    }}
                    className="col-span-2 py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-bold text-sm shadow-md shadow-blue-500/20 transition-all flex items-center justify-center gap-2 disabled:bg-slate-300 disabled:shadow-none disabled:cursor-not-allowed"
                  >
                    <span>{cajaDestino ? 'Cobrar' : 'Caja Cerrada'}</span>
                    {cajaDestino ? <Check className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

          </div>
        </div>

      </div>

      {/* MODAL DE COBRO Y PAGO */}
      {showCobroModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
            
            <div className="p-6 bg-slate-900 text-white">
              <div className="flex justify-between items-start">
                <div>
                  <span className="text-xs font-semibold text-blue-400 uppercase tracking-wider">Confirmar Cobro</span>
                  <div className="text-3xl font-black mt-1">
                    {formatCurrency(totalVenta)}
                  </div>
                </div>
                {totalDescuentos > 0 && (
                  <div className="text-right">
                    <span className="text-[11px] text-slate-400 line-through block">
                      {formatCurrency(subtotalBruto)}
                    </span>
                    <span className="text-xs font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-500/30 px-2 py-0.5 rounded-full inline-block mt-0.5">
                      Ahorro: -{formatCurrency(totalDescuentos)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="p-6 space-y-4">
              
              {/* Selección de Método de Pago */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-2">
                  Método de Pago
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setMetodoPago('efectivo')}
                    className={`py-3 rounded-xl flex flex-col items-center gap-1 text-xs font-bold border transition-all ${
                      metodoPago === 'efectivo'
                        ? 'bg-blue-50 border-blue-600 text-blue-700 shadow-sm'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Banknote className="w-5 h-5" />
                    <span>Efectivo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMetodoPago('transferencia')}
                    className={`py-3 rounded-xl flex flex-col items-center gap-1 text-xs font-bold border transition-all ${
                      metodoPago === 'transferencia'
                        ? 'bg-blue-50 border-blue-600 text-blue-700 shadow-sm'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Smartphone className="w-5 h-5" />
                    <span>Transferencia</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMetodoPago('mixto')}
                    className={`py-3 rounded-xl flex flex-col items-center gap-1 text-xs font-bold border transition-all ${
                      metodoPago === 'mixto'
                        ? 'bg-blue-50 border-blue-600 text-blue-700 shadow-sm'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <CreditCard className="w-5 h-5" />
                    <span>Mixto</span>
                  </button>
                </div>
              </div>

              {/* Si es Efectivo: Monto recibido y vueltos automáticos */}
              {metodoPago === 'efectivo' && (
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Dinero Recibido en Efectivo:
                    </label>
                    <input
                      type="number"
                      placeholder={`Ej: ${totalVenta}`}
                      value={montoRecibido}
                      onChange={(e) => setMontoRecibido(e.target.value)}
                      className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-lg font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Botones de sugerencia rápida */}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setMontoRecibido(totalVenta.toString())}
                      className="flex-1 py-1.5 bg-white border border-slate-200 text-[11px] font-bold rounded-lg hover:bg-slate-100 text-slate-700"
                    >
                      Exacto
                    </button>
                    <button
                      type="button"
                      onClick={() => setMontoRecibido('50000')}
                      className="flex-1 py-1.5 bg-white border border-slate-200 text-[11px] font-bold rounded-lg hover:bg-slate-100 text-slate-700"
                    >
                      $50.000
                    </button>
                    <button
                      type="button"
                      onClick={() => setMontoRecibido('100000')}
                      className="flex-1 py-1.5 bg-white border border-slate-200 text-[11px] font-bold rounded-lg hover:bg-slate-100 text-slate-700"
                    >
                      $100.000
                    </button>
                  </div>

                  {numMontoRecibido >= totalVenta && (
                    <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-emerald-700">
                      <span className="text-xs font-bold uppercase">Cambio / Vueltos:</span>
                      <span className="text-xl font-black">{formatCurrency(cambio)}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Si es Mixto: 2 campos (Efectivo + Transferencia) con autocompletar resto y cálculo de cambio */}
              {metodoPago === 'mixto' && (
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-slate-600 flex items-center gap-1">
                          <Banknote className="w-3.5 h-3.5 text-emerald-600" />
                          Efectivo
                        </label>
                        {totalVenta - numMixtoTransferencia > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setMontoEfectivoMixto(String(Math.max(0, totalVenta - numMixtoTransferencia)))
                            }
                            className="text-[10px] font-bold text-blue-600 hover:text-blue-700 underline"
                          >
                            Completar ({formatCurrency(Math.max(0, totalVenta - numMixtoTransferencia))})
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        min={0}
                        placeholder="0"
                        value={montoEfectivoMixto}
                        onChange={(e) => setMontoEfectivoMixto(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-slate-600 flex items-center gap-1">
                          <Smartphone className="w-3.5 h-3.5 text-indigo-600" />
                          Transferencia
                        </label>
                        {totalVenta - numMixtoEfectivo > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setMontoTransferenciaMixto(String(Math.max(0, totalVenta - numMixtoEfectivo)))
                            }
                            className="text-[10px] font-bold text-blue-600 hover:text-blue-700 underline"
                          >
                            Completar ({formatCurrency(Math.max(0, totalVenta - numMixtoEfectivo))})
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        min={0}
                        placeholder="0"
                        value={montoTransferenciaMixto}
                        onChange={(e) => setMontoTransferenciaMixto(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200 space-y-1 text-xs">
                    <div className="flex justify-between items-center text-slate-600">
                      <span className="font-semibold">Total recibido (Efectivo + Transf.):</span>
                      <span className="font-black text-slate-900">{formatCurrency(totalRecibidoMixto)}</span>
                    </div>
                    {numMixtoTransferencia > totalVenta ? (
                      <div className="flex justify-between items-center text-rose-600">
                        <span className="font-bold">⚠️ La transferencia supera el total de la venta.</span>
                      </div>
                    ) : faltanteMixto > 0 ? (
                      <div className="flex justify-between items-center text-rose-600">
                        <span className="font-bold">Falta por cubrir:</span>
                        <span className="font-black">{formatCurrency(faltanteMixto)}</span>
                      </div>
                    ) : (
                      <div className="flex justify-between items-center text-emerald-700 pt-1">
                        <span className="font-bold uppercase">Cambio / Vueltos:</span>
                        <span className="text-lg font-black">{formatCurrency(cambio)}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Datos Opcionales del Cliente (con autocompletado de clientes frecuentes) */}
              <div className="space-y-2 pt-2 border-t border-slate-100 relative">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                    Datos del Cliente (Opcional)
                  </span>
                  {clientesList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowClienteSuggestions((s) => !s)}
                      className="text-[10px] font-bold text-blue-600 hover:underline"
                    >
                      {showClienteSuggestions ? 'Ocultar directorio' : `Clientes frecuentes (${clientesList.length})`}
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  placeholder="Nombre del cliente o acudiente"
                  value={clienteNombre}
                  onFocus={() => {
                    if (clientesList.length > 0) setShowClienteSuggestions(true);
                  }}
                  onChange={(e) => {
                    setClienteNombre(e.target.value);
                    if (clientesList.length > 0) setShowClienteSuggestions(true);
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />

                {showClienteSuggestions && clientesList.length > 0 && (() => {
                  const q = `${clienteNombre} ${clienteTelefono}`.trim().toLowerCase();
                  const matches = clientesList
                    .filter(
                      (c) =>
                        !q ||
                        c.nombre.toLowerCase().includes(q) ||
                        (c.telefono && c.telefono.includes(q))
                    )
                    .slice(0, 5);
                  if (matches.length === 0) return null;
                  return (
                    <div className="bg-white border border-slate-200 rounded-xl shadow-lg divide-y divide-slate-100 max-h-36 overflow-y-auto">
                      {matches.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setClienteNombre(c.nombre);
                            setClienteTelefono(c.telefono || '');
                            setShowClienteSuggestions(false);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-blue-50 flex items-center justify-between text-xs"
                        >
                          <span className="font-bold text-slate-800 truncate">{c.nombre}</span>
                          <span className="text-[11px] text-slate-500 shrink-0 ml-2">
                            {c.telefono || ''} {c.total_compras ? `· ${c.total_compras} comp.` : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  );
                })()}

                <input
                  type="tel"
                  placeholder="Número de WhatsApp (ej: 3001234567)"
                  value={clienteTelefono}
                  onChange={(e) => setClienteTelefono(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Botones de acción */}
              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowCobroModal(false)}
                  className="flex-1 py-3 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={processingVenta}
                  onClick={handleProcesarVenta}
                  className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-md shadow-emerald-500/20 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {processingVenta ? 'Guardando...' : 'Finalizar Venta'}
                </button>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* MODAL DE IMPRESIÓN DIGITALPOS Y WHATSAPP */}
      {ticketParaImprimir && (
        <TicketImpresion
          data={ticketParaImprimir}
          config={config}
          onClose={() => setTicketParaImprimir(null)}
        />
      )}

      {/* MODAL ESCÁNER QR PARA CAJA POS */}
      <QrScannerModal
        isOpen={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        onScan={handlePosQrScan}
        continuous={true}
        title="Escanear QR en Caja POS"
        description="Escanea etiquetas para sumar prendas automáticamente al carrito."
        lastFeedback={qrScanFeedback}
      />

      {/* MODAL PIN EXPRÉS PARA AUTORIZAR DESCUENTO DE VENDEDOR */}
      <PinLoginModal
        isOpen={showPinDescuentoModal}
        onClose={() => setShowPinDescuentoModal(false)}
        requiredRole="admin"
        scope="descuento"
        title="Autorizar Descuento"
        description={`Esta venta tiene un descuento de ${formatCurrency(totalDescuentos)}. Solicita el PIN de Administrador para finalizar el cobro.`}
        onSuccess={() => {
          setShowPinDescuentoModal(false);
          ejecutarVentaConfirmada();
        }}
      />

    </div>
  );
};
