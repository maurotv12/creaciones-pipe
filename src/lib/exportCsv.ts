/**
 * Exporta datos tabulares a un archivo CSV compatible con Microsoft Excel (UTF-8 con BOM).
 */
export function exportToCsv(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][]
): void {
  if (typeof window === 'undefined') return;

  const escapeCell = (val: string | number | boolean | null | undefined): string => {
    if (val === null || val === undefined) return '';
    let str = String(val).replace(/\r?\n/g, ' ');
    // Neutralizar inyección de fórmulas en Excel solo para valores de texto
    if (typeof val === 'string' && /^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes('"') || str.includes(';') || str.includes(',')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  // Usar punto y coma mejora compatibilidad directa en Excel en español
  const separator = ';';
  const lines = [
    headers.map(escapeCell).join(separator),
    ...rows.map((r) => r.map(escapeCell).join(separator)),
  ];

  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const cleanName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.setAttribute('href', url);
  link.setAttribute('download', cleanName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
