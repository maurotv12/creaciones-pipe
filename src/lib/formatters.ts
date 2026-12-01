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
