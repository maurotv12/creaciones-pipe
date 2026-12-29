import { supabase } from './supabase';
import { LoteInventario, Producto, Variante } from './types';

export function formatCodigoQr(num: number): string {
  return `CP-${String(num).padStart(4, '0')}`;
}

/**
 * Formatea un código corto de lote: AA-NNNN (ej. 26-0015).
 */
export function formatCodigoLote(anio: number, num: number): string {
  const prefijo = String(Math.max(0, anio) % 100).padStart(2, '0');
  return `${prefijo}-${String(Math.max(0, num)).padStart(4, '0')}`;
}

export function isCodigoLoteFormat(code: string): boolean {
  return /^\d{2}-\d{4,5}$/.test((code || '').trim());
}

export function normalizeScannedQr(raw: string): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  if (clean.toUpperCase().startsWith('CPQR:')) {
    return clean.slice(5).trim();
  }
  // Atajo corto de lote: "26-15" o "26-0015" -> "26-0015"
  const loteDashMatch = clean.match(/^(\d{2})-(\d{1,5})$/);
  if (loteDashMatch) {
    return `${loteDashMatch[1]}-${loteDashMatch[2].padStart(4, '0')}`;
  }
  // Atajo numérico sin guion: "260015" -> "26-0015"
  const lotePlainMatch = clean.match(/^(\d{2})(\d{4})$/);
  if (lotePlainMatch) {
    return `${lotePlainMatch[1]}-${lotePlainMatch[2]}`;
  }
  // Compatibilidad con formato heredado CP-XXXX
  const cpMatch = clean.toUpperCase().match(/^CP-?(\d{1,6})$/);
  if (cpMatch) {
    return formatCodigoQr(parseInt(cpMatch[1], 10));
  }
  return clean;
}

function extractQrNumber(code?: string | null): number {
  if (!code) return 0;
  const match = code.toUpperCase().match(/^CP-(\d+)$/);
  return match ? parseInt(match[1], 10) : 0;
}

/**
 * Asigna códigos QR secuenciales (CP-0001, CP-0002...) a las variantes que aún no tienen `codigo_qr`.
 */
export async function ensureVariantesQrCodes(variantesList: Variante[]): Promise<{
  assignedCount: number;
  missingColumn: boolean;
  codeById: Record<string, string>;
}> {
  const codeById: Record<string, string> = {};
  const pending: Variante[] = [];

  for (const v of variantesList) {
    if (v.codigo_qr) {
      codeById[v.id] = v.codigo_qr;
    } else {
      pending.push(v);
    }
  }

  if (pending.length === 0) {
    return { assignedCount: 0, missingColumn: false, codeById };
  }

  // Consultar el mayor consecutivo actual en Supabase para evitar colisiones
  const { data: existingRows, error: checkErr } = await supabase
    .from('variantes')
    .select('id, codigo_qr');

  if (checkErr) {
    if (checkErr.message?.includes('codigo_qr') || checkErr.code === '42703' || checkErr.code === 'PGRST204') {
      return { assignedCount: 0, missingColumn: true, codeById };
    }
    throw checkErr;
  }

  let maxNum = 0;
  const usedCodes = new Set<string>();
  for (const row of existingRows || []) {
    if (row.codigo_qr) {
      usedCodes.add(row.codigo_qr);
      const n = extractQrNumber(row.codigo_qr);
      if (n > maxNum) maxNum = n;
    }
  }

  let assignedCount = 0;
  for (const v of pending) {
    maxNum += 1;
    let candidate = formatCodigoQr(maxNum);
    while (usedCodes.has(candidate)) {
      maxNum += 1;
      candidate = formatCodigoQr(maxNum);
    }
    usedCodes.add(candidate);

    const { error: updErr } = await supabase
      .from('variantes')
      .update({ codigo_qr: candidate })
      .eq('id', v.id);

    if (updErr) {
      if (updErr.message?.includes('codigo_qr') || updErr.code === '42703' || updErr.code === 'PGRST204') {
        return { assignedCount, missingColumn: true, codeById };
      }
      throw updErr;
    }

    codeById[v.id] = candidate;
    assignedCount += 1;
  }

  return { assignedCount, missingColumn: false, codeById };
}

/**
 * Genera el siguiente código CP-XXXX disponible (usado al crear nuevas tallas desde Inventario).
 */
export async function getNextAvailableQrCode(): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('variantes')
      .select('codigo_qr')
      .not('codigo_qr', 'is', null);

    if (error) return null;

    let maxNum = 0;
    for (const row of data || []) {
      const n = extractQrNumber(row.codigo_qr);
      if (n > maxNum) maxNum = n;
    }
    return formatCodigoQr(maxNum + 1);
  } catch {
    return null;
  }
}

export interface QrLookupResult {
  producto: Producto;
  variante: Variante;
  lote?: LoteInventario | null;
}

/**
 * Busca un lote (formato corto AA-NNNN, ej. 26-0015) o una variante (CP-XXXX / UUID) en inventario.
 */
export async function buscarVariantePorQr(
  rawScanned: string,
  options?: { includeInactive?: boolean }
): Promise<QrLookupResult | null> {
  const code = normalizeScannedQr(rawScanned);
  if (!code) return null;

  // 1. Si el código tiene formato corto de lote (AA-NNNN), buscar primero en lotes_inventario
  if (isCodigoLoteFormat(code)) {
    const { data: loteRow, error: loteErr } = await supabase
      .from('lotes_inventario')
      .select('*, variantes (*, productos (*, colegios (*), categorias (*)))')
      .eq('codigo_lote', code)
      .maybeSingle();

    if (!loteErr && loteRow && loteRow.variantes && loteRow.variantes.productos) {
      const producto = loteRow.variantes.productos as Producto;
      if (!options?.includeInactive && !producto.activo) {
        return null;
      }
      const { productos: _p, ...varianteRest } = loteRow.variantes;
      const { variantes: _v, ...loteRest } = loteRow;
      return {
        producto,
        variante: varianteRest as Variante,
        lote: loteRest as LoteInventario,
      };
    }
    return null;
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code);

  const selectCols = '*, productos (*, colegios (*), categorias (*))';
  let data: any = null;
  let error: any = null;

  if (isUuid) {
    const res = await supabase
      .from('variantes')
      .select(selectCols)
      .eq('id', code)
      .maybeSingle();
    data = res.data;
    error = res.error;
  } else {
    const res = await supabase
      .from('variantes')
      .select(selectCols)
      .eq('codigo_qr', code)
      .maybeSingle();
    data = res.data;
    error = res.error;
  }

  if (error || !data || !data.productos) {
    return null;
  }

  const producto = data.productos as Producto;
  if (!options?.includeInactive && !producto.activo) {
    return null;
  }

  const { productos: _omit, ...varianteRest } = data;
  return {
    producto,
    variante: varianteRest as Variante,
    lote: null,
  };
}

export const buscarLoteOVariantePorQr = buscarVariantePorQr;
