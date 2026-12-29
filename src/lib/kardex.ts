import { supabase } from './supabase';
import { MovimientoInventario } from './types';

interface RegistrarMovimientoParams {
  varianteId: string;
  productoId: string;
  productoNombre: string;
  talla: string;
  tipo: MovimientoInventario['tipo'];
  cantidad: number;
  stockAnterior: number;
  stockNuevo: number;
  loteId?: string | null;
  codigoLote?: string | null;
  costoUnitario?: number | null;
  costoTotal?: number | null;
  motivo?: string | null;
  usuarioId?: string | null;
  usuarioNombre?: string | null;
}

export async function registrarMovimientoInventario(params: RegistrarMovimientoParams): Promise<void> {
  try {
    const basePayload: Record<string, any> = {
      variante_id: params.varianteId,
      producto_id: params.productoId,
      producto_nombre: params.productoNombre,
      talla: params.talla,
      tipo: params.tipo,
      cantidad: params.cantidad,
      stock_anterior: params.stockAnterior,
      stock_nuevo: params.stockNuevo,
      motivo: params.motivo?.trim() || null,
      usuario_id: params.usuarioId || null,
      usuario_nombre: params.usuarioNombre || null,
    };

    const fullPayload: Record<string, any> = { ...basePayload };
    if (params.loteId) fullPayload.lote_id = params.loteId;
    if (params.codigoLote) fullPayload.codigo_lote = params.codigoLote;
    if (params.costoUnitario !== undefined && params.costoUnitario !== null) {
      fullPayload.costo_unitario = Number(params.costoUnitario) || 0;
    }
    if (params.costoTotal !== undefined && params.costoTotal !== null) {
      fullPayload.costo_total = Number(params.costoTotal) || 0;
    } else if (params.costoUnitario !== undefined && params.costoUnitario !== null) {
      fullPayload.costo_total = Math.round(
        (Number(params.costoUnitario) || 0) * Math.abs(params.cantidad)
      );
    }

    let { error } = await supabase.from('movimientos_inventario').insert(fullPayload);

    // Fallback si aún no se ha ejecutado Sección 25 en Supabase
    if (
      error &&
      (error.code === 'PGRST204' ||
        error.message?.includes('lote_id') ||
        error.message?.includes('codigo_lote') ||
        error.message?.includes('costo_unitario') ||
        error.message?.includes('costo_total'))
    ) {
      const retry = await supabase.from('movimientos_inventario').insert(basePayload);
      error = retry.error;
    }

    if (error) {
      console.warn('Aviso Kardex (movimientos_inventario):', error.message);
    }
  } catch (err) {
    console.warn('No se pudo registrar movimiento en Kardex:', err);
  }
}
