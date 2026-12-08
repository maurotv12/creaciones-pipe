import { supabase } from './supabase';
import { Cliente } from './types';

/**
 * Carga directorio de clientes frecuentes desde tabla `clientes`.
 * Si la tabla aún no fue migrada en Supabase, extrae sugerencias únicas desde ventas y pedidos.
 */
export async function loadClientesDirectory(): Promise<Cliente[]> {
  try {
    const { data, error } = await supabase
      .from('clientes')
      .select('*')
      .order('ultima_compra_at', { ascending: false })
      .limit(200);

    if (!error && data) {
      return data as Cliente[];
    }
  } catch {
    // Fallback abajo
  }

  try {
    const [ventasRes, pedRes] = await Promise.all([
      supabase
        .from('ventas')
        .select('cliente_nombre, cliente_telefono, created_at')
        .not('cliente_nombre', 'is', null)
        .order('created_at', { ascending: false })
        .limit(150),
      supabase
        .from('pedidos_confeccion')
        .select('cliente_nombre, cliente_telefono, created_at')
        .order('created_at', { ascending: false })
        .limit(150),
    ]);

    const map = new Map<string, Cliente>();
    const addEntry = (nombre?: string | null, tel?: string | null, fecha?: string) => {
      const cleanName = (nombre || '').trim();
      if (!cleanName) return;
      const cleanTel = (tel || '').trim();
      const key = cleanTel ? `tel:${cleanTel}` : `nom:${cleanName.toLowerCase()}`;
      const existing = map.get(key);
      if (existing) {
        existing.total_compras = (existing.total_compras || 1) + 1;
      } else {
        map.set(key, {
          id: key,
          nombre: cleanName,
          telefono: cleanTel || null,
          total_compras: 1,
          ultima_compra_at: fecha || null,
        });
      }
    };

    (ventasRes.data || []).forEach((v: any) =>
      addEntry(v.cliente_nombre, v.cliente_telefono, v.created_at)
    );
    (pedRes.data || []).forEach((p: any) =>
      addEntry(p.cliente_nombre, p.cliente_telefono, p.created_at)
    );

    return Array.from(map.values());
  } catch {
    return [];
  }
}

/**
 * Registra o actualiza un cliente frecuente en Supabase tras una venta o encargo.
 * Falla de forma silenciosa si la tabla `clientes` aún no existe.
 */
export async function upsertClienteRecord(
  nombre?: string | null,
  telefono?: string | null
): Promise<void> {
  const cleanName = (nombre || '').trim();
  const cleanTel = (telefono || '').trim();
  if (!cleanName && !cleanTel) return;

  try {
    let existing: { id: string; total_compras?: number } | null = null;
    if (cleanTel) {
      const { data, error } = await supabase
        .from('clientes')
        .select('id, total_compras')
        .eq('telefono', cleanTel)
        .limit(1)
        .maybeSingle();
      if (error) return; // Tabla aún no creada
      existing = data;
    }

    if (!existing && cleanName) {
      const { data, error } = await supabase
        .from('clientes')
        .select('id, total_compras')
        .ilike('nombre', cleanName)
        .limit(1)
        .maybeSingle();
      if (error) return;
      existing = data;
    }

    const now = new Date().toISOString();
    if (existing) {
      await supabase
        .from('clientes')
        .update({
          nombre: cleanName || 'Cliente',
          telefono: cleanTel || null,
          total_compras: (existing.total_compras || 0) + 1,
          ultima_compra_at: now,
        })
        .eq('id', existing.id);
    } else {
      await supabase.from('clientes').insert({
        nombre: cleanName || cleanTel,
        telefono: cleanTel || null,
        total_compras: 1,
        ultima_compra_at: now,
      });
    }
  } catch {
    // No bloquear flujo principal
  }
}
