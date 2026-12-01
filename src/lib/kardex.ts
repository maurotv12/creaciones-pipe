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
  motivo?: string | null;
  usuarioId?: string | null;
  usuarioNombre?: string | null;
}

export async function registrarMovimientoInventario(params: RegistrarMovimientoParams): Promise<void> {
  try {
    const { error } = await supabase.from('movimientos_inventario').insert({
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
    });

    if (error) {
      // Si la tabla aún no fue migrada en Supabase, no interrumpir la operación principal
      console.warn('Aviso Kardex (movimientos_inventario):', error.message);
    }
  } catch (err) {
    console.warn('No se pudo registrar movimiento en Kardex:', err);
  }
}
