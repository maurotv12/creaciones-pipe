export function formatCurrency(amount: number, symbol: string = '$'): string {
  if (isNaN(amount)) return `${symbol} 0`;
  const formatted = Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${symbol} ${formatted}`;
}

export function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  return date.toLocaleString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  const date = new Date(dateStr + (dateStr.length === 10 ? 'T00:00:00' : ''));
  return date.toLocaleDateString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function cleanPhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('3')) {
    return `57${digits}`; // Prefijo Colombia
  }
  return digits;
}

export function generateWhatsAppLink(phone: string, message: string): string {
  const cleaned = cleanPhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(message);
  return `https://wa.me/${cleaned}?text=${encoded}`;
}

const LETTER_SIZE_ORDER: Record<string, number> = {
  XXS: 1001,
  '2XS': 1001,
  XS: 1002,
  S: 1003,
  M: 1004,
  L: 1005,
  XL: 1006,
  XXL: 1007,
  '2XL': 1007,
  XXXL: 1008,
  '3XL': 1008,
  XXXXL: 1009,
  '4XL': 1009,
  UNICA: 2000,
  ÚNICA: 2000,
  GENERAL: 2001,
};

function getTallaSortScore(rawTalla: string): { rank: number; label: string } {
  const clean = (rawTalla || '').trim().toUpperCase();
  // Quitar prefijos comunes como "TALLA ", "T-", "T "
  const withoutPrefix = clean.replace(/^(TALLA|T)[\s.:_-]*/i, '').trim();

  if (LETTER_SIZE_ORDER[withoutPrefix] !== undefined) {
    return { rank: LETTER_SIZE_ORDER[withoutPrefix], label: clean };
  }

  // Si es número o contiene un número de talla (ej. "8", "Talla 10", "12-14")
  const numMatch = withoutPrefix.match(/^(\d+(?:\.\d+)?)/);
  if (numMatch) {
    return { rank: parseFloat(numMatch[1]), label: clean };
  }

  // Cualquier otro formato de talla
  return { rank: 3000, label: clean };
}

export function sortVariantes<T extends { talla: string; id?: string }>(
  variantes?: T[] | null
): T[] {
  if (!variantes || variantes.length === 0) return [];
  return [...variantes].sort((a, b) => {
    const scoreA = getTallaSortScore(a.talla);
    const scoreB = getTallaSortScore(b.talla);
    if (scoreA.rank !== scoreB.rank) {
      return scoreA.rank - scoreB.rank;
    }
    const cmp = scoreA.label.localeCompare(scoreB.label, 'es', { numeric: true });
    if (cmp !== 0) return cmp;
    return (a.id || '').localeCompare(b.id || '');
  });
}

export function formatNumeroVenta(numero?: number | null, fallbackId?: string): string {
  if (numero !== undefined && numero !== null && numero > 0) {
    return `#${String(numero).padStart(4, '0')}`;
  }
  if (fallbackId) {
    return `#${fallbackId.slice(0, 6).toUpperCase()}`;
  }
  return '#----';
}

export function getDesglosePagoVenta(v: {
  metodo_pago: string;
  total: number;
  monto_efectivo?: number | null;
  monto_transferencia?: number | null;
  cambio?: number | null;
}): { efectivo: number; transferencia: number } {
  if (v.metodo_pago === 'transferencia') {
    return { efectivo: 0, transferencia: v.total };
  }
  if (v.metodo_pago === 'efectivo') {
    return { efectivo: v.total, transferencia: 0 };
  }
  // Método mixto
  if (
    v.monto_efectivo !== undefined &&
    v.monto_efectivo !== null &&
    v.monto_transferencia !== undefined &&
    v.monto_transferencia !== null
  ) {
    const transf = Math.max(0, Number(v.monto_transferencia) || 0);
    const efecNeto = Math.max(0, (Number(v.monto_efectivo) || 0) - (Number(v.cambio) || 0));
    return { efectivo: efecNeto, transferencia: transf };
  }
  // Fallback para ventas mixtas históricas previas al desglose
  return { efectivo: v.total, transferencia: 0 };
}
