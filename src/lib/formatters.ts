export function formatCurrency(amount: number, symbol: string = '$'): string {
  if (isNaN(amount)) return `${symbol} 0`;
  const formatted = Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${symbol} ${formatted}`;
}

/**
 * Formatea costos unitarios pequeños conservando hasta 2 decimales cuando no son enteros
 * (ej. $ 12,50 por botón o centímetro de tela), o enteros limpios si no hay decimales.
 */
export function formatUnitCost(amount: number, symbol: string = '$'): string {
  if (isNaN(amount)) return `${symbol} 0`;
  const rounded2 = Math.round(amount * 100) / 100;
  if (Number.isInteger(rounded2)) {
    return formatCurrency(rounded2, symbol);
  }
  const [intPart, decPart] = rounded2.toFixed(2).split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${symbol} ${formattedInt},${decPart}`;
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
    const totalVal = Math.max(0, Number(v.total) || 0);
    const transf = Math.min(totalVal, Math.max(0, Number(v.monto_transferencia) || 0));
    const efecRaw = Math.max(0, (Number(v.monto_efectivo) || 0) - (Number(v.cambio) || 0));
    const efecNeto = Math.min(Math.max(0, totalVal - transf), efecRaw);
    return { efectivo: efecNeto, transferencia: transf };
  }
  // Fallback para ventas mixtas históricas previas al desglose
  return { efectivo: v.total, transferencia: 0 };
}

export interface ColegioColorOption {
  key: string;
  label: string;
  cardClass: string;
  badgeClass: string;
  swatchClass: string;
}

export const COLEGIO_COLOR_PALETTE: ColegioColorOption[] = [
  {
    key: 'default',
    label: 'Blanco (Neutro)',
    cardClass: 'bg-white border-slate-200 hover:border-blue-300',
    badgeClass: 'text-blue-600 bg-blue-50 border border-blue-100',
    swatchClass: 'bg-white border-slate-300',
  },
  {
    key: 'blue',
    label: 'Azul Suave',
    cardClass: 'bg-blue-50/75 border-blue-200 hover:border-blue-400',
    badgeClass: 'text-blue-800 bg-blue-100 border border-blue-200',
    swatchClass: 'bg-blue-200 border-blue-400',
  },
  {
    key: 'emerald',
    label: 'Verde Menta',
    cardClass: 'bg-emerald-50/75 border-emerald-200 hover:border-emerald-400',
    badgeClass: 'text-emerald-800 bg-emerald-100 border border-emerald-200',
    swatchClass: 'bg-emerald-200 border-emerald-400',
  },
  {
    key: 'amber',
    label: 'Ámbar Suave',
    cardClass: 'bg-amber-50/75 border-amber-200 hover:border-amber-400',
    badgeClass: 'text-amber-900 bg-amber-100 border border-amber-200',
    swatchClass: 'bg-amber-200 border-amber-400',
  },
  {
    key: 'rose',
    label: 'Rosa Pastel',
    cardClass: 'bg-rose-50/75 border-rose-200 hover:border-rose-400',
    badgeClass: 'text-rose-800 bg-rose-100 border border-rose-200',
    swatchClass: 'bg-rose-200 border-rose-400',
  },
  {
    key: 'violet',
    label: 'Lavanda',
    cardClass: 'bg-violet-50/85 border-violet-200 hover:border-violet-400',
    badgeClass: 'text-violet-800 bg-violet-100 border border-violet-200',
    swatchClass: 'bg-violet-200 border-violet-400',
  },
  {
    key: 'cyan',
    label: 'Celeste',
    cardClass: 'bg-cyan-50/85 border-cyan-200 hover:border-cyan-400',
    badgeClass: 'text-cyan-900 bg-cyan-100 border border-cyan-200',
    swatchClass: 'bg-cyan-200 border-cyan-400',
  },
  {
    key: 'orange',
    label: 'Durazno',
    cardClass: 'bg-orange-50/85 border-orange-200 hover:border-orange-400',
    badgeClass: 'text-orange-900 bg-orange-100 border border-orange-200',
    swatchClass: 'bg-orange-200 border-orange-400',
  },
  {
    key: 'slate',
    label: 'Gris Suave',
    cardClass: 'bg-slate-100/90 border-slate-300 hover:border-slate-500',
    badgeClass: 'text-slate-700 bg-slate-200 border border-slate-300',
    swatchClass: 'bg-slate-300 border-slate-500',
  },
  {
    key: 'fuchsia',
    label: 'Orquídea',
    cardClass: 'bg-fuchsia-50/85 border-fuchsia-200 hover:border-fuchsia-400',
    badgeClass: 'text-fuchsia-800 bg-fuchsia-100 border border-fuchsia-200',
    swatchClass: 'bg-fuchsia-200 border-fuchsia-400',
  },
];

export function getColegioColorStyle(colorKey?: string | null): ColegioColorOption {
  const normalizedKey = colorKey === 'teal' ? 'slate' : colorKey;
  return (
    COLEGIO_COLOR_PALETTE.find((c) => c.key === normalizedKey) || COLEGIO_COLOR_PALETTE[0]
  );
}
