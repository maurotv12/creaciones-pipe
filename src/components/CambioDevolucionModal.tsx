'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  RefreshCw,
  RotateCcw,
  AlertTriangle,
  Search,
  Plus,
  Minus,
  Trash2,
  Banknote,
  Smartphone,
  ShieldCheck,
  CheckCircle2,
  PackageCheck,
  Wrench,
  XCircle,
  QrCode,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  Venta,
  Producto,
  Variante,
  SesionCaja,
  Usuario,
  AjusteItemResumen,
} from '@/lib/types';
import {
  formatCurrency,
  formatNumeroVenta,
  sortVariantes,
} from '@/lib/formatters';
import { registrarMovimientoInventario } from '@/lib/kardex';
import { buscarVariantePorQr, normalizeScannedQr } from '@/lib/qrHelper';
import { useAuth } from '@/lib/authContext';
import { PinLoginModal } from './PinLoginModal';
import { TicketData } from './TicketImpresion';
import { QrScannerModal } from './QrScannerModal';

interface CambioDevolucionModalProps {
  venta: Venta;
  sesionActiva: SesionCaja | null;
  onClose: () => void;
  onSuccess: (notaTicket?: string, ticketAjuste?: TicketData) => void;
}

type CondicionPrenda = 'buen_estado' | 'arreglo' | 'perdida_total';

interface ReturnSelection {
  detalleId: string;
  varianteId: string | null;
  productoId: string | null;
  nombreProducto: string;
  talla: string;
  cantidadComprada: number;
  cantidadDisponible: number;
  valorUnitario: number;
  cantidad: number;
  condicion: CondicionPrenda;
}

interface ReplacementItem {
  varianteId: string;
  productoId: string;
  nombreProducto: string;
  talla: string;
  precioUnitario: number;
  stockDisponible: number;
  cantidad: number;
}

export const CambioDevolucionModal: React.FC<CambioDevolucionModalProps> = ({
  venta,
  sesionActiva,
  onClose,
  onSuccess,
}) => {
  const { currentUser, isAdmin } = useAuth();

  const [modo, setModo] = useState<'cambio' | 'devolucion'>('cambio');
  const [returnItems, setReturnItems] = useState<ReturnSelection[]>([]);
  const [replacementItems, setReplacementItems] = useState<ReplacementItem[]>([]);
  const [cambioManoAMano, setCambioManoAMano] = useState(false);

  // Catálogo para seleccionar prendas de reemplazo
  const [productos, setProductos] = useState<Producto[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [searchProduct, setSearchProduct] = useState('');

  // Liquidación y auditoría
  const [metodoPago, setMetodoPago] = useState<'efectivo' | 'transferencia'>('efectivo');
  const [motivo, setMotivo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [qrScanTarget, setQrScanTarget] = useState<'devolucion' | 'reemplazo' | null>(null);
  const [qrFeedback, setQrFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const handleCambioQrScan = async (rawScanned: string) => {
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
      setQrFeedback({ ok: false, message: `Código "${normalized}" no encontrado en inventario.` });
      return;
    }

    if (qrScanTarget === 'devolucion') {
      const retMatch = returnItems.find(
        (r) => r.varianteId === foundVar!.id && r.cantidad < r.cantidadDisponible
      );
      if (!retMatch) {
        setQrFeedback({
          ok: false,
          message: `${foundProd.nombre} (T.${foundVar.talla}) no tiene unidades disponibles para devolver en esta factura.`,
        });
        return;
      }
      updateReturnQty(retMatch.detalleId, 1);
      setQrFeedback({
        ok: true,
        message: `Devuelta +1 ${retMatch.nombreProducto} (T.${retMatch.talla})`,
      });
    } else if (qrScanTarget === 'reemplazo') {
      if (foundVar.stock <= 0) {
        setQrFeedback({
          ok: false,
          message: `Sin stock disponible para ${foundProd.nombre} (T.${foundVar.talla}).`,
        });
        return;
      }
      addReplacementVariante(foundProd, foundVar);
      setQrFeedback({
        ok: true,
        message: `Agregada +1 ${foundProd.nombre} (T.${foundVar.talla}) para cambio`,
      });
    }
  };

  // Días transcurridos desde la venta (plazo referencial interno de 30 días)
  const diasDesdeVenta = useMemo(() => {
    const diffMs = Date.now() - new Date(venta.created_at).getTime();
    return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  }, [venta.created_at]);

  // Inicializar ítems disponibles para devolver/cambiar:
  // incluye tanto prendas originales (detalles_venta) como prendas entregadas en cambios previos (items_entregados),
  // descontando todas las unidades ya devueltas anteriormente.
  useEffect(() => {
    const detalles = venta.detalles_venta || venta.detalles || [];
    const ajustesPrevios = [...(venta.ajustes_venta || [])].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );

    const yaDevueltoMap = new Map<string, number>();
    for (const aj of ajustesPrevios) {
      for (const item of aj.items_devueltos || []) {
        const key = item.variante_id
          ? `id:${item.variante_id}`
          : `name:${item.nombre_producto}::${item.talla}`;
        yaDevueltoMap.set(key, (yaDevueltoMap.get(key) || 0) + (item.cantidad || 0));
      }
    }

    const poolItems: {
      detalleId: string;
      varianteId: string | null;
      productoId: string | null;
      nombreProducto: string;
      talla: string;
      cantidadComprada: number;
      valorUnitario: number;
    }[] = detalles.map((det) => ({
      detalleId: det.id,
      varianteId: det.variante_id || null,
      productoId: null,
      nombreProducto: det.nombre_producto,
      talla: det.talla,
      cantidadComprada: det.cantidad,
      valorUnitario: Math.round(det.subtotal / Math.max(1, det.cantidad)),
    }));

    // Agregar prendas entregadas en cambios previos para soportar cambios encadenados
    ajustesPrevios.forEach((aj, ajIdx) => {
      (aj.items_entregados || []).forEach((ent, entIdx) => {
        if ((ent.cantidad || 0) <= 0) return;
        poolItems.push({
          detalleId: `cambio-${aj.id || ajIdx}-${entIdx}`,
          varianteId: ent.variante_id || null,
          productoId: ent.producto_id || null,
          nombreProducto: ent.nombre_producto,
          talla: ent.talla,
          cantidadComprada: ent.cantidad,
          valorUnitario: Math.round(
            ent.valor_unitario || ent.subtotal / Math.max(1, ent.cantidad)
          ),
        });
      });
    });

    const initialReturns: ReturnSelection[] = poolItems.map((entry) => {
      const key = entry.varianteId
        ? `id:${entry.varianteId}`
        : `name:${entry.nombreProducto}::${entry.talla}`;
      const yaDevuelto = yaDevueltoMap.get(key) || 0;
      const disponible = Math.max(0, entry.cantidadComprada - yaDevuelto);
      yaDevueltoMap.set(key, Math.max(0, yaDevuelto - entry.cantidadComprada));

      return {
        detalleId: entry.detalleId,
        varianteId: entry.varianteId,
        productoId: entry.productoId,
        nombreProducto: entry.nombreProducto,
        talla: entry.talla,
        cantidadComprada: entry.cantidadComprada,
        cantidadDisponible: disponible,
        valorUnitario: entry.valorUnitario,
        cantidad: 0,
        condicion: 'buen_estado',
      };
    });

    setReturnItems(initialReturns);
  }, [venta]);

  useEffect(() => {
    const loadCatalog = async () => {
      setLoadingCatalog(true);
      try {
        const { data } = await supabase
          .from('productos')
          .select('*, colegios (id, nombre), variantes (*)')
          .eq('activo', true)
          .order('nombre');

        if (data) {
          const sorted = (data as Producto[]).map((p) => ({
            ...p,
            variantes: sortVariantes(p.variantes),
          }));
          setProductos(sorted);
        }
      } catch (err) {
        console.error('Error cargando catálogo para cambios:', err);
      } finally {
        setLoadingCatalog(false);
      }
    };
    loadCatalog();
  }, []);

  const selectedReturns = useMemo(
    () => returnItems.filter((item) => item.cantidad > 0),
    [returnItems]
  );

  const valorDevuelto = useMemo(
    () =>
      selectedReturns.reduce(
        (acc, item) => acc + item.valorUnitario * item.cantidad,
        0
      ),
    [selectedReturns]
  );

  const valorEntregado = useMemo(
    () =>
      replacementItems.reduce(
        (acc, item) => acc + item.precioUnitario * item.cantidad,
        0
      ),
    [replacementItems]
  );

  const diferenciaMonto = useMemo(() => {
    if (modo === 'devolucion') {
      return -valorDevuelto;
    }
    if (cambioManoAMano) {
      return 0;
    }
    return valorEntregado - valorDevuelto;
  }, [modo, cambioManoAMano, valorEntregado, valorDevuelto]);

  const totalUnidadesDisponibles = useMemo(
    () => returnItems.reduce((acc, item) => acc + item.cantidadDisponible, 0),
    [returnItems]
  );
  const totalUnidadesDevueltasAhora = useMemo(
    () => selectedReturns.reduce((acc, item) => acc + item.cantidad, 0),
    [selectedReturns]
  );

  const filteredProductos = useMemo(() => {
    const q = searchProduct.trim().toLowerCase();
    if (!q) return productos.slice(0, 12);
    return productos
      .filter(
        (p) =>
          p.nombre.toLowerCase().includes(q) ||
          p.colegios?.nombre?.toLowerCase().includes(q) ||
          p.variantes?.some((v) => v.talla.toLowerCase().includes(q))
      )
      .slice(0, 20);
  }, [productos, searchProduct]);

  const updateReturnQty = (detalleId: string, delta: number) => {
    setReturnItems((prev) =>
      prev.map((item) => {
        if (item.detalleId !== detalleId) return item;
        const nextQty = Math.max(
          0,
          Math.min(item.cantidadDisponible, item.cantidad + delta)
        );
        return { ...item, cantidad: nextQty };
      })
    );
  };

  const updateReturnCondicion = (detalleId: string, condicion: CondicionPrenda) => {
    setReturnItems((prev) =>
      prev.map((item) =>
        item.detalleId === detalleId ? { ...item, condicion } : item
      )
    );
  };

  const addReplacementVariante = (producto: Producto, variante: Variante) => {
    if (variante.stock <= 0) return;
    const colegioLabel = producto.colegios?.nombre
      ? ` (${producto.colegios.nombre})`
      : '';
    const fullName = `${producto.nombre}${colegioLabel}`;

    setReplacementItems((prev) => {
      const existing = prev.find((i) => i.varianteId === variante.id);
      if (existing) {
        if (existing.cantidad >= variante.stock) return prev;
        return prev.map((i) =>
          i.varianteId === variante.id
            ? { ...i, cantidad: i.cantidad + 1 }
            : i
        );
      }
      return [
        ...prev,
        {
          varianteId: variante.id,
          productoId: producto.id,
          nombreProducto: fullName,
          talla: variante.talla,
          precioUnitario: variante.precio,
          stockDisponible: variante.stock,
          cantidad: 1,
        },
      ];
    });
  };

  const updateReplacementQty = (varianteId: string, delta: number) => {
    setReplacementItems((prev) =>
      prev
        .map((item) => {
          if (item.varianteId !== varianteId) return item;
          const nextQty = item.cantidad + delta;
          if (nextQty <= 0) return null;
          if (nextQty > item.stockDisponible) return item;
          return { ...item, cantidad: nextQty };
        })
        .filter(Boolean) as ReplacementItem[]
    );
  };

  const necesitaCajaAbierta =
    diferenciaMonto !== 0 && metodoPago === 'efectivo' && !sesionActiva;

  const canSubmit = () => {
    if (selectedReturns.length === 0) return false;
    if (modo === 'cambio' && replacementItems.length === 0) return false;
    if (!motivo.trim()) return false;
    if (necesitaCajaAbierta) return false;
    return true;
  };

  const handleRequestConfirm = () => {
    if (selectedReturns.length === 0) {
      alert('Selecciona al menos 1 prenda de la venta original para devolver o cambiar.');
      return;
    }
    if (modo === 'cambio' && replacementItems.length === 0) {
      alert('Selecciona al menos 1 prenda nueva que se lleva el cliente en el cambio.');
      return;
    }
    if (!motivo.trim()) {
      alert('Por favor escribe el motivo del cambio o devolución.');
      return;
    }
    if (necesitaCajaAbierta) {
      alert(
        'Debes tener un turno de caja abierto en el módulo Caja para recibir o entregar dinero en efectivo (o cambia el método a Transferencia).'
      );
      return;
    }

    if (isAdmin) {
      executeConfirmacion(currentUser || undefined);
    } else {
      setShowPinModal(true);
    }
  };

  const executeConfirmacion = async (autorizador?: Usuario) => {
    setShowPinModal(false);
    setSubmitting(true);
    const numVentaFmt = formatNumeroVenta(venta.numero_venta, venta.id);
    const autorizadorNombre =
      autorizador?.nombre || currentUser?.nombre || 'Administrador';
    const registradoPorNombre = currentUser?.nombre || autorizadorNombre;

    try {
      // 1. Verificar estado vigente de la venta
      const { data: ventaCheck, error: ventaCheckErr } = await supabase
        .from('ventas')
        .select('estado')
        .eq('id', venta.id)
        .single();

      if (ventaCheckErr) throw ventaCheckErr;
      if (ventaCheck?.estado === 'anulada') {
        alert('Esta venta ya fue anulada por completo desde otro dispositivo.');
        onClose();
        return;
      }

      // 2. Verificar stock real actual para prendas nuevas (considerando reingresos en buen estado de la misma variante)
      const returnedGoodByVar = new Map<string, number>();
      for (const ret of selectedReturns) {
        if (ret.condicion === 'buen_estado' && ret.varianteId) {
          returnedGoodByVar.set(
            ret.varianteId,
            (returnedGoodByVar.get(ret.varianteId) || 0) + ret.cantidad
          );
        }
      }

      if (modo === 'cambio') {
        for (const rep of replacementItems) {
          const { data: varRow, error: varErr } = await supabase
            .from('variantes')
            .select('id, stock, producto_id')
            .eq('id', rep.varianteId)
            .single();

          if (varErr || !varRow) {
            throw new Error(
              `No se pudo verificar el stock de ${rep.nombreProducto} (Talla ${rep.talla}).`
            );
          }
          const stockEfectivo =
            (varRow.stock || 0) + (returnedGoodByVar.get(rep.varianteId) || 0);
          if (stockEfectivo < rep.cantidad) {
            throw new Error(
              `Stock insuficiente para ${rep.nombreProducto} Talla ${rep.talla}. Disponible: ${stockEfectivo}.`
            );
          }
        }
      }

      // 3. Determinar tipo de ajuste
      const quedanUnidadesSinDevolver =
        totalUnidadesDisponibles - totalUnidadesDevueltasAhora > 0;
      const tipoAjuste: 'cambio' | 'devolucion_parcial' | 'devolucion_total' =
        modo === 'cambio'
          ? 'cambio'
          : quedanUnidadesSinDevolver
            ? 'devolucion_parcial'
            : 'devolucion_total';

      const itemsDevueltosPayload: AjusteItemResumen[] = selectedReturns.map(
        (r) => ({
          variante_id: r.varianteId,
          producto_id: r.productoId,
          nombre_producto: r.nombreProducto,
          talla: r.talla,
          cantidad: r.cantidad,
          valor_unitario: r.valorUnitario,
          subtotal: r.valorUnitario * r.cantidad,
          condicion: r.condicion,
        })
      );

      const itemsEntregadosPayload: AjusteItemResumen[] =
        modo === 'cambio'
          ? replacementItems.map((rep) => ({
              variante_id: rep.varianteId,
              producto_id: rep.productoId,
              nombre_producto: rep.nombreProducto,
              talla: rep.talla,
              cantidad: rep.cantidad,
              valor_unitario: rep.precioUnitario,
              subtotal: rep.precioUnitario * rep.cantidad,
            }))
          : [];

      const metodoAjuste: 'efectivo' | 'transferencia' | 'ninguno' =
        diferenciaMonto === 0 ? 'ninguno' : metodoPago;

      // 4. Insertar registro maestro en ajustes_venta primero (si falta tabla en Supabase, abortar sin tocar stock)
      const { data: ajusteData, error: ajusteErr } = await supabase
        .from('ajustes_venta')
        .insert({
          venta_id: venta.id,
          numero_venta: venta.numero_venta || null,
          sesion_caja_id: sesionActiva?.id || null,
          tipo: tipoAjuste,
          items_devueltos: itemsDevueltosPayload,
          items_entregados: itemsEntregadosPayload,
          diferencia_monto: diferenciaMonto,
          metodo_pago: metodoAjuste,
          motivo: `${motivo.trim()}${cambioManoAMano && modo === 'cambio' ? ' [Mano a mano $0]' : ''}`,
          autorizado_por: autorizadorNombre,
          registrado_por: registradoPorNombre,
        })
        .select()
        .single();

      if (ajusteErr) {
        if (
          ajusteErr.code === '42P01' ||
          ajusteErr.message?.includes('ajustes_venta')
        ) {
          throw new Error(
            'Aún falta ejecutar la migración SQL de la Sección 16 en Supabase para habilitar la tabla ajustes_venta.'
          );
        }
        throw ajusteErr;
      }

      // 5. Procesar prendas devueltas según condición (Stock / Revisión-Arreglo / Pérdida Total + Kardex)
      for (const ret of selectedReturns) {
        let stockActual = 0;
        let productoId = ret.productoId || '';
        let costoUnitario = 0;

        if (ret.varianteId) {
          const { data: varRow } = await supabase
            .from('variantes')
            .select('stock, producto_id, costo_unitario')
            .eq('id', ret.varianteId)
            .single();

          if (varRow) {
            stockActual = varRow.stock || 0;
            productoId = varRow.producto_id || '';
            costoUnitario = Number(varRow.costo_unitario) || 0;
          }
        }

        if (ret.condicion === 'buen_estado') {
          const nuevoStock = stockActual + ret.cantidad;
          if (ret.varianteId) {
            await supabase
              .from('variantes')
              .update({ stock: nuevoStock })
              .eq('id', ret.varianteId);

            await registrarMovimientoInventario({
              varianteId: ret.varianteId,
              productoId,
              productoNombre: ret.nombreProducto,
              talla: ret.talla,
              tipo: modo === 'cambio' ? 'entrada_cambio' : 'entrada_devolucion',
              cantidad: ret.cantidad,
              stockAnterior: stockActual,
              stockNuevo: nuevoStock,
              motivo: `${modo === 'cambio' ? 'Cambio' : 'Devolución'} ${numVentaFmt} (Buen estado) — ${motivo.trim()}`,
              usuarioId: autorizador?.id || currentUser?.id,
              usuarioNombre: autorizadorNombre,
            });
          }
        } else {
          // 'arreglo' o 'perdida_total': NO entra a stock vendible; va a prendas_revision y Kardex informativo
          const estadoRevision =
            ret.condicion === 'arreglo' ? 'pendiente_arreglo' : 'perdida_total';

          await supabase.from('prendas_revision').insert({
            venta_id: venta.id,
            numero_venta: venta.numero_venta || null,
            ajuste_id: ajusteData.id,
            variante_id: ret.varianteId,
            producto_id: productoId || null,
            producto_nombre: ret.nombreProducto,
            talla: ret.talla,
            cantidad: ret.cantidad,
            costo_unitario: costoUnitario,
            estado: estadoRevision,
            motivo: motivo.trim(),
            registrado_por: autorizadorNombre,
            resuelto_por: ret.condicion === 'perdida_total' ? autorizadorNombre : null,
            resuelto_at:
              ret.condicion === 'perdida_total' ? new Date().toISOString() : null,
          });

          if (ret.varianteId) {
            await registrarMovimientoInventario({
              varianteId: ret.varianteId,
              productoId,
              productoNombre: ret.nombreProducto,
              talla: ret.talla,
              tipo:
                ret.condicion === 'arreglo'
                  ? 'devolucion_arreglo'
                  : 'devolucion_merma',
              cantidad: 0,
              stockAnterior: stockActual,
              stockNuevo: stockActual,
              motivo: `${ret.condicion === 'arreglo' ? 'Enviada a arreglo' : 'Pérdida total'} ${numVentaFmt} (${ret.cantidad} ud.) — ${motivo.trim()}`,
              usuarioId: autorizador?.id || currentUser?.id,
              usuarioNombre: autorizadorNombre,
            });
          }
        }
      }

      // 6. Descontar stock de prendas nuevas entregadas en el cambio (leyendo stock fresco tras paso 5)
      if (modo === 'cambio') {
        for (const rep of replacementItems) {
          const { data: freshRow } = await supabase
            .from('variantes')
            .select('stock, producto_id')
            .eq('id', rep.varianteId)
            .single();

          const stockAnterior = freshRow ? Number(freshRow.stock) || 0 : rep.stockDisponible;
          const nuevoStock = Math.max(0, stockAnterior - rep.cantidad);

          await supabase
            .from('variantes')
            .update({ stock: nuevoStock })
            .eq('id', rep.varianteId);

          await registrarMovimientoInventario({
            varianteId: rep.varianteId,
            productoId: freshRow?.producto_id || rep.productoId,
            productoNombre: rep.nombreProducto,
            talla: rep.talla,
            tipo: 'salida_cambio',
            cantidad: -rep.cantidad,
            stockAnterior,
            stockNuevo: nuevoStock,
            motivo: `Entrega por cambio ${numVentaFmt} — ${motivo.trim()}`,
            usuarioId: autorizador?.id || currentUser?.id,
            usuarioNombre: autorizadorNombre,
          });
        }
      }

      // 7. Registrar movimiento físico en la caja actual abierta si hubo efectivo
      if (diferenciaMonto !== 0 && metodoPago === 'efectivo' && sesionActiva) {
        if (diferenciaMonto > 0) {
          await supabase.from('movimientos_caja').insert({
            sesion_id: sesionActiva.id,
            tipo: 'ingreso',
            concepto: `Excedente cambio ${numVentaFmt} (${motivo.trim()})`,
            monto: diferenciaMonto,
          });
        } else {
          await supabase.from('movimientos_caja').insert({
            sesion_id: sesionActiva.id,
            tipo: 'egreso',
            concepto: `Devolución ${modo === 'cambio' ? 'saldo cambio' : 'dinero'} ${numVentaFmt} (${motivo.trim()})`,
            monto: Math.abs(diferenciaMonto),
          });
        }
      }

      // 8. Actualizar estado de la venta original
      const nuevoEstadoVenta =
        modo === 'cambio'
          ? 'con_cambio'
          : quedanUnidadesSinDevolver
            ? 'devolucion_parcial'
            : 'devolucion_total';

      await supabase
        .from('ventas')
        .update({ estado: nuevoEstadoVenta })
        .eq('id', venta.id);

      const resumenTexto =
        modo === 'cambio'
          ? `Cambio ${numVentaFmt}: Devuelve ${selectedReturns.map((r) => `${r.cantidad}x ${r.nombreProducto} (T.${r.talla})`).join(', ')} -> Lleva ${replacementItems.map((i) => `${i.cantidad}x ${i.nombreProducto} (T.${i.talla})`).join(', ')}`
          : `Devolución ${numVentaFmt}: ${selectedReturns.map((r) => `${r.cantidad}x ${r.nombreProducto} (T.${r.talla})`).join(', ')} (${formatCurrency(Math.abs(diferenciaMonto))})`;

      const ticketAjuste: TicketData = {
        tipo: 'ajuste_venta',
        ventaId: venta.id,
        numeroVenta: venta.numero_venta,
        fecha: new Date().toISOString(),
        clienteNombre: venta.cliente_nombre || undefined,
        clienteTelefono: venta.cliente_telefono || undefined,
        ajusteTipo: tipoAjuste,
        ajusteDevueltos: selectedReturns.map(
          (r) => `${r.cantidad}x ${r.nombreProducto} (T.${r.talla})`
        ),
        ajusteEntregados:
          modo === 'cambio'
            ? replacementItems.map(
                (i) => `${i.cantidad}x ${i.nombreProducto} (T.${i.talla})`
              )
            : [],
        ajusteDiferencia: diferenciaMonto,
        ajusteMetodo: metodoAjuste,
        ajusteMotivo: motivo.trim(),
        ajusteAutorizadoPor: autorizadorNombre,
      };

      onSuccess(resumenTexto, ticketAjuste);
    } catch (err: any) {
      console.error('Error al procesar cambio/devolución:', err);
      alert('Error al procesar el ajuste: ' + (err.message || err));
    } finally {
      setSubmitting(false);
    }
  };

  const numVentaLabel = formatNumeroVenta(venta.numero_venta, venta.id);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl max-w-4xl w-full border border-slate-200 overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="p-5 sm:p-6 bg-slate-900 text-white flex justify-between items-center shrink-0">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-400">
              Gestión Posventa Trazable
            </span>
            <h3 className="text-xl font-black flex items-center gap-2 mt-0.5">
              <span>Cambio o Devolución · Venta {numVentaLabel}</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Cliente: {venta.cliente_nombre || 'Mostrador'} · Vendedor:{' '}
              {venta.vendedor_nombre || 'Sin asignar'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {/* Aviso informativo de 30 días (nunca bloquea excepciones ni sale en ticket) */}
          {diasDesdeVenta > 30 ? (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900">
                <p className="font-black">
                  Aviso interno: Esta venta tiene {diasDesdeVenta} días (plazo referencial: 30 días).
                </p>
                <p className="mt-0.5 text-amber-800">
                  Puedes continuar como excepción autorizada por Administrador. Esta nota no aparece en los comprobantes del cliente.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-3 text-xs text-blue-900">
              <span className="font-semibold">
                Venta dentro del plazo referencial de 30 días ({diasDesdeVenta} día{diasDesdeVenta === 1 ? '' : 's'} desde la compra).
              </span>
              {!isAdmin && (
                <span className="inline-flex items-center gap-1 font-bold text-amber-700 bg-amber-100 px-2.5 py-1 rounded-full shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" /> Requiere PIN Admin
                </span>
              )}
            </div>
          )}

          {/* Selector de Modo */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setModo('cambio')}
              className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-center gap-3 ${
                modo === 'cambio'
                  ? 'border-blue-600 bg-blue-50 text-blue-900 shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <div
                className={`p-2 rounded-xl ${
                  modo === 'cambio'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                <RefreshCw className="w-5 h-5" />
              </div>
              <div>
                <div className="font-black text-sm">Cambio de Prenda / Talla</div>
                <div className="text-[11px] opacity-80">
                  Recibe prenda(s) y entrega otra(s) calculando diferencia
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setModo('devolucion')}
              className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-center gap-3 ${
                modo === 'devolucion'
                  ? 'border-rose-600 bg-rose-50 text-rose-900 shadow-sm'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <div
                className={`p-2 rounded-xl ${
                  modo === 'devolucion'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <div className="font-black text-sm">Devolución de Dinero</div>
                <div className="text-[11px] opacity-80">
                  Reembolso parcial o total en Efectivo o Transferencia
                </div>
              </div>
            </button>
          </div>

          {/* Paso 1: Prendas que devuelve el cliente */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                1. ¿Qué prenda(s) devuelve el cliente?
              </span>
              <div className="flex items-center gap-2">
                {totalUnidadesDisponibles > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setQrFeedback(null);
                      setQrScanTarget('devolucion');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Escanear QR</span>
                  </button>
                )}
                <span className="text-xs font-bold text-slate-500">
                  Valor devuelto: {formatCurrency(valorDevuelto)}
                </span>
              </div>
            </div>

            {totalUnidadesDisponibles === 0 ? (
              <div className="p-6 text-center text-xs font-bold text-slate-500">
                Todas las unidades de esta venta ya fueron cambiadas o devueltas anteriormente.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {returnItems.map((item) => (
                  <div
                    key={item.detalleId}
                    className={`p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                      item.cantidad > 0 ? 'bg-blue-50/40' : 'bg-white'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm text-slate-900 truncate">
                        {item.nombreProducto}
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                        <span className="px-1.5 py-0.5 bg-slate-100 rounded font-bold text-slate-700">
                          Talla {item.talla}
                        </span>
                        <span>Pagado c/u: {formatCurrency(item.valorUnitario)}</span>
                        <span className="text-slate-400">
                          · Disponible: {item.cantidadDisponible}/{item.cantidadComprada}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Selector de condición cuando cantidad > 0 */}
                      {item.cantidad > 0 && (
                        <select
                          value={item.condicion}
                          onChange={(e) =>
                            updateReturnCondicion(
                              item.detalleId,
                              e.target.value as CondicionPrenda
                            )
                          }
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border focus:outline-none ${
                            item.condicion === 'buen_estado'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : item.condicion === 'arreglo'
                                ? 'bg-amber-50 border-amber-300 text-amber-800'
                                : 'bg-rose-50 border-rose-300 text-rose-800'
                          }`}
                        >
                          <option value="buen_estado">
                            Buen estado (Vuelve a Stock)
                          </option>
                          <option value="arreglo">
                            Requiere Arreglo (Va a Revisión)
                          </option>
                          <option value="perdida_total">
                            Pérdida Total (Defecto irreparable)
                          </option>
                        </select>
                      )}

                      {/* Controles de cantidad */}
                      <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1">
                        <button
                          type="button"
                          disabled={item.cantidad <= 0}
                          onClick={() => updateReturnQty(item.detalleId, -1)}
                          className="p-1.5 rounded-lg bg-white text-slate-700 hover:bg-slate-200 disabled:opacity-40 shadow-sm"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center font-black text-sm text-slate-900">
                          {item.cantidad}
                        </span>
                        <button
                          type="button"
                          disabled={item.cantidad >= item.cantidadDisponible}
                          onClick={() => updateReturnQty(item.detalleId, 1)}
                          className="p-1.5 rounded-lg bg-white text-slate-700 hover:bg-slate-200 disabled:opacity-40 shadow-sm"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Leyenda de condiciones seleccionadas */}
            {selectedReturns.some((r) => r.condicion !== 'buen_estado') && (
              <div className="px-4 py-2.5 bg-amber-50/70 border-t border-amber-200 text-[11px] text-amber-900 flex flex-wrap gap-3">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <PackageCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Buen estado = suma stock inmediato
                </span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Wrench className="w-3.5 h-3.5 text-amber-600" />
                  Arreglo = pasa a lista &ldquo;En Arreglo / Revisión&rdquo; (no suma stock hasta repararse)
                </span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  <XCircle className="w-3.5 h-3.5 text-rose-600" />
                  Pérdida total = se registra merma y no reingresa
                </span>
              </div>
            )}
          </div>

          {/* Paso 2: Prenda nueva que lleva el cliente (solo en Cambio) */}
          {modo === 'cambio' && (
            <div className="border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                  2. ¿Qué prenda(s) nueva(s) se lleva el cliente?
                </span>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1 rounded-full cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cambioManoAMano}
                    onChange={(e) => setCambioManoAMano(e.target.checked)}
                    className="rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                  />
                  Cambio mano a mano ($0 diferencia)
                </label>
              </div>

              <div className="p-4 space-y-3">
                {/* Buscador del catálogo + Escanear QR */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Buscar prenda de reemplazo, colegio o talla..."
                      value={searchProduct}
                      onChange={(e) => setSearchProduct(e.target.value)}
                      className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQrFeedback(null);
                      setQrScanTarget('reemplazo');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>Escanear QR Nueva</span>
                  </button>
                </div>

                {/* Lista rápida de productos y sus tallas */}
                <div className="max-h-52 overflow-y-auto border border-slate-100 rounded-xl divide-y divide-slate-100">
                  {loadingCatalog ? (
                    <div className="p-4 text-center text-xs text-slate-400">
                      Cargando inventario...
                    </div>
                  ) : filteredProductos.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">
                      No se encontraron prendas.
                    </div>
                  ) : (
                    filteredProductos.map((prod) => (
                      <div key={prod.id} className="p-2.5 hover:bg-slate-50">
                        <div className="text-xs font-bold text-slate-900">
                          {prod.nombre}{' '}
                          <span className="font-normal text-slate-500">
                            ({prod.colegios?.nombre || 'Sin colegio'})
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {(prod.variantes || []).map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              disabled={v.stock <= 0}
                              onClick={() => addReplacementVariante(prod, v)}
                              className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                                v.stock > 0
                                  ? 'bg-white border-slate-200 hover:border-blue-500 hover:bg-blue-50 text-slate-800'
                                  : 'bg-slate-100 border-slate-200 text-slate-400 line-through cursor-not-allowed'
                              }`}
                            >
                              T.{v.talla} · {formatCurrency(v.precio)} ({v.stock})
                            </button>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Seleccionadas para entregar */}
                {replacementItems.length > 0 && (
                  <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3 space-y-2">
                    <div className="text-[11px] font-black uppercase text-emerald-800">
                      Prendas nuevas seleccionadas ({formatCurrency(valorEntregado)})
                    </div>
                    {replacementItems.map((rep) => (
                      <div
                        key={rep.varianteId}
                        className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-emerald-100 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-slate-900 block truncate">
                            {rep.nombreProducto} · Talla {rep.talla}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {formatCurrency(rep.precioUnitario)} c/u (Stock: {rep.stockDisponible})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateReplacementQty(rep.varianteId, -1)}
                            className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-6 text-center font-black">
                            {rep.cantidad}
                          </span>
                          <button
                            type="button"
                            disabled={rep.cantidad >= rep.stockDisponible}
                            onClick={() => updateReplacementQty(rep.varianteId, 1)}
                            className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReplacementItems((prev) =>
                                prev.filter((i) => i.varianteId !== rep.varianteId)
                              )
                            }
                            className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg ml-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Paso 3: Resumen Financiero y Motivo */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <span className="block text-xs font-black uppercase tracking-wider text-slate-600">
                Liquidación Económica
              </span>

              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Valor devuelto:</span>
                  <span className="font-bold">{formatCurrency(valorDevuelto)}</span>
                </div>
                {modo === 'cambio' && (
                  <div className="flex justify-between text-slate-600">
                    <span>Valor prendas nuevas:</span>
                    <span className="font-bold">{formatCurrency(valorEntregado)}</span>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                <span className="text-xs font-black uppercase text-slate-700">
                  {diferenciaMonto > 0
                    ? 'Cliente debe pagar excedente:'
                    : diferenciaMonto < 0
                      ? 'Tienda debe devolver al cliente:'
                      : 'Diferencia a liquidar:'}
                </span>
                <span
                  className={`text-xl font-black ${
                    diferenciaMonto > 0
                      ? 'text-emerald-700'
                      : diferenciaMonto < 0
                        ? 'text-rose-700'
                        : 'text-slate-800'
                  }`}
                >
                  {diferenciaMonto === 0
                    ? '$0'
                    : formatCurrency(Math.abs(diferenciaMonto))}
                </span>
              </div>

              {diferenciaMonto !== 0 && (
                <div className="pt-2 space-y-2">
                  <label className="block text-[11px] font-bold uppercase text-slate-500">
                    Método de entrega / cobro de diferencia (sin bonos)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMetodoPago('efectivo')}
                      className={`py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                        metodoPago === 'efectivo'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      <Banknote className="w-4 h-4" /> Efectivo
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetodoPago('transferencia')}
                      className={`py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                        metodoPago === 'transferencia'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      <Smartphone className="w-4 h-4" /> Transferencia
                    </button>
                  </div>

                  {necesitaCajaAbierta && (
                    <p className="text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2">
                      ⚠ No tienes caja abierta para mover efectivo hoy. Abre turno en Caja o elige Transferencia.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-3">
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-600 mb-2">
                  Motivo obligatorio (Trazabilidad)
                </label>
                <textarea
                  rows={4}
                  placeholder="Ej: Cambio de talla 10 a talla 12 porque le quedó pequeña / Costura abierta en manga / Cliente no necesitó el pantalón..."
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-3 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!canSubmit() || submitting}
                  onClick={handleRequestConfirm}
                  className="flex-1 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-md shadow-blue-500/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting
                    ? 'Procesando...'
                    : isAdmin
                      ? 'Confirmar Ajuste'
                      : 'Autorizar con PIN'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Escáner QR para Cambios / Devoluciones */}
      <QrScannerModal
        isOpen={qrScanTarget !== null}
        onClose={() => setQrScanTarget(null)}
        onScan={handleCambioQrScan}
        continuous={true}
        title={
          qrScanTarget === 'devolucion'
            ? 'Escanear Prenda Devuelta'
            : 'Escanear Prenda Nueva de Cambio'
        }
        description={
          qrScanTarget === 'devolucion'
            ? 'Escanea la prenda que entrega el cliente para marcarla de la factura.'
            : 'Escanea la prenda nueva que se llevará el cliente.'
        }
        lastFeedback={qrFeedback}
      />

      {/* Modal PIN Express si quien opera es Vendedor */}
      <PinLoginModal
        isOpen={showPinModal}
        onClose={() => setShowPinModal(false)}
        requiredRole="admin"
        title="Autorizar Cambio / Devolución"
        description={`Se requiere PIN de Administrador para autorizar este ajuste en la venta ${numVentaLabel}.`}
        onSuccess={(authorizedUser) => executeConfirmacion(authorizedUser)}
      />
    </div>
  );
};
