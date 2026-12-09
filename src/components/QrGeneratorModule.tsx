'use client';

import React, { useState, useEffect, useMemo } from 'react';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import {
  QrCode,
  Printer,
  FileDown,
  Search,
  School,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Sparkles,
  ShieldAlert,
  AlertTriangle,
  Layers,
  Tag,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Colegio, Categoria, Producto, Variante } from '@/lib/types';
import { sortVariantes, getColegioColorStyle } from '@/lib/formatters';
import { ensureVariantesQrCodes } from '@/lib/qrHelper';
import { useAuth } from '@/lib/authContext';

interface QueueLabelItem {
  queueId: string;
  varianteId: string;
  codigoQr: string;
  colegioNombre: string;
  productoNombre: string;
  talla: string;
  cantidad: number;
}

interface ExpandedLabel {
  codigoQr: string;
  colegioNombre: string;
  productoNombre: string;
  talla: string;
}

export const QrGeneratorModule: React.FC = () => {
  const { isAdmin } = useAuth();

  const [colegios, setColegios] = useState<Colegio[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingQrColumn, setMissingQrColumn] = useState(false);
  const [generatingCodes, setGeneratingCodes] = useState(false);

  // Filtros
  const [selectedColegio, setSelectedColegio] = useState('todos');
  const [selectedCategoria, setSelectedCategoria] = useState('todas');
  const [searchQuery, setSearchQuery] = useState('');

  // Cantidades manuales rápidas por variante antes de agregar a cola
  const [qtyInputs, setQtyInputs] = useState<Record<string, string>>({});

  // Cola de impresión ordenada
  const [cola, setCola] = useState<QueueLabelItem[]>([]);
  const [densidadHoja, setDensidadHoja] = useState<'3x8' | '4x10'>('3x8');
  const [qrDataUrls, setQrDataUrls] = useState<Record<string, string>>({});
  const [generatingPdf, setGeneratingPdf] = useState(false);

  useEffect(() => {
    if (isAdmin) {
      loadCatalog();
    }
  }, [isAdmin]);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const [colRes, catRes, prodRes] = await Promise.all([
        supabase.from('colegios').select('*').order('nombre'),
        supabase.from('categorias').select('*').order('nombre'),
        supabase
          .from('productos')
          .select('*, colegios(*), categorias(*), variantes(*)')
          .eq('activo', true)
          .order('nombre'),
      ]);

      if (colRes.data) setColegios(colRes.data);
      if (catRes.data) setCategorias(catRes.data);
      if (prodRes.data) {
        const sorted = (prodRes.data as Producto[]).map((p) => ({
          ...p,
          variantes: sortVariantes(p.variantes),
        }));
        setProductos(sorted);

        // Detectar si falta la columna codigo_qr en variantes
        const sampleVars = sorted.flatMap((p) => p.variantes || []);
        if (sampleVars.length > 0 && !('codigo_qr' in sampleVars[0])) {
          setMissingQrColumn(true);
        } else {
          setMissingQrColumn(false);
        }
      }
    } catch (err) {
      console.error('Error cargando catálogo QR:', err);
    } finally {
      setLoading(false);
    }
  };

  const totalSinCodigo = useMemo(() => {
    return productos.reduce(
      (acc, p) => acc + (p.variantes?.filter((v) => !v.codigo_qr).length || 0),
      0
    );
  }, [productos]);

  const handleAsignarTodosFaltantes = async () => {
    const allVars = productos.flatMap((p) => p.variantes || []);
    if (allVars.length === 0) return;

    setGeneratingCodes(true);
    try {
      const res = await ensureVariantesQrCodes(allVars);
      if (res.missingColumn) {
        setMissingQrColumn(true);
        alert(
          'Aún falta agregar la columna codigo_qr en Supabase (Sección 19 de supabase_schema.sql).'
        );
        return;
      }
      await loadCatalog();
      if (res.assignedCount > 0) {
        alert(`Se asignaron ${res.assignedCount} códigos QR únicos (CP-XXXX) correctamente.`);
      } else {
        alert('Todas las tallas del inventario ya tienen código QR asignado.');
      }
    } catch (err: any) {
      alert('Error generando códigos QR: ' + err.message);
    } finally {
      setGeneratingCodes(false);
    }
  };

  // Asegura que una variante tenga código antes de meterla en la cola
  const resolveAndAddToQueue = async (
    itemsToAdd: { producto: Producto; variante: Variante; cantidad: number }[]
  ) => {
    const validItems = itemsToAdd.filter((i) => i.cantidad > 0);
    if (validItems.length === 0) return;

    const missingVars = validItems
      .map((i) => i.variante)
      .filter((v) => !v.codigo_qr);

    let assignedMap: Record<string, string> = {};
    if (missingVars.length > 0) {
      try {
        const res = await ensureVariantesQrCodes(missingVars);
        if (res.missingColumn) {
          setMissingQrColumn(true);
          alert(
            'Primero ejecuta la Sección 19 de supabase_schema.sql en Supabase para guardar códigos QR permanentes por talla.'
          );
          return;
        }
        assignedMap = res.codeById;
        await loadCatalog();
      } catch (err: any) {
        alert('Error asignando código QR: ' + err.message);
        return;
      }
    }

    setCola((prev) => {
      const next = [...prev];
      for (const entry of validItems) {
        const codigoQr = entry.variante.codigo_qr || assignedMap[entry.variante.id];
        if (!codigoQr) continue;

        const existingIdx = next.findIndex((q) => q.varianteId === entry.variante.id);
        if (existingIdx >= 0) {
          next[existingIdx] = {
            ...next[existingIdx],
            cantidad: next[existingIdx].cantidad + entry.cantidad,
          };
        } else {
          next.push({
            queueId: `${entry.variante.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            varianteId: entry.variante.id,
            codigoQr,
            colegioNombre: entry.producto.colegios?.nombre || 'General',
            productoNombre: entry.producto.nombre,
            talla: entry.variante.talla,
            cantidad: entry.cantidad,
          });
        }
      }
      return next;
    });
  };

  const filteredProductos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return productos.filter((p) => {
      const matchCol = selectedColegio === 'todos' || p.colegio_id === selectedColegio;
      const matchCat = selectedCategoria === 'todas' || p.categoria_id === selectedCategoria;
      const matchSearch =
        !q ||
        p.nombre.toLowerCase().includes(q) ||
        (p.colegios?.nombre || '').toLowerCase().includes(q) ||
        (p.variantes || []).some(
          (v) =>
            v.talla.toLowerCase().includes(q) ||
            (v.codigo_qr || '').toLowerCase().includes(q)
        );
      return matchCol && matchCat && matchSearch;
    });
  }, [productos, selectedColegio, selectedCategoria, searchQuery]);

  // Expandir cola manteniendo orden estricto (izquierda a derecha, arriba a abajo)
  const expandedLabels: ExpandedLabel[] = useMemo(() => {
    const out: ExpandedLabel[] = [];
    for (const item of cola) {
      const qty = Math.max(0, Math.min(500, item.cantidad));
      for (let i = 0; i < qty; i++) {
        out.push({
          codigoQr: item.codigoQr,
          colegioNombre: item.colegioNombre,
          productoNombre: item.productoNombre,
          talla: item.talla,
        });
      }
    }
    return out;
  }, [cola]);

  // Generar imágenes PNG DataURL nítidas para cada código único en la cola
  useEffect(() => {
    const uniqueCodes = Array.from(new Set(cola.map((c) => c.codigoQr))).filter(
      (code) => code && !qrDataUrls[code]
    );
    if (uniqueCodes.length === 0) return;

    let cancelled = false;
    const buildImages = async () => {
      const updates: Record<string, string> = {};
      for (const code of uniqueCodes) {
        try {
          updates[code] = await QRCode.toDataURL(code, {
            width: 320,
            margin: 1,
            errorCorrectionLevel: 'M',
          });
        } catch {
          // Ignorar
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setQrDataUrls((prev) => ({ ...prev, ...updates }));
      }
    };
    buildImages();

    return () => {
      cancelled = true;
    };
  }, [cola, qrDataUrls]);

  const cols = densidadHoja === '3x8' ? 3 : 4;
  const rows = densidadHoja === '3x8' ? 8 : 10;
  const perPage = cols * rows;

  const paginatedSheets = useMemo(() => {
    const sheets: ExpandedLabel[][] = [];
    for (let i = 0; i < expandedLabels.length; i += perPage) {
      sheets.push(expandedLabels.slice(i, i + perPage));
    }
    return sheets;
  }, [expandedLabels, perPage]);

  const moveQueueItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= cola.length) return;
    setCola((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  };

  // Descargar PDF tamaño Carta exacto (215.9 x 279.4 mm), izquierda -> derecha, arriba -> abajo
  const handleDescargarPdf = async () => {
    if (expandedLabels.length === 0) return;
    setGeneratingPdf(true);
    try {
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'letter',
      });

      const pageW = 215.9;
      const pageH = 279.4;
      const marginX = 8;
      const marginY = 8;
      const gapX = 2.5;
      const gapY = 2.5;

      const cellW = (pageW - marginX * 2 - gapX * (cols - 1)) / cols;
      const cellH = (pageH - marginY * 2 - gapY * (rows - 1)) / rows;

      // Asegurar todas las imágenes QR generadas
      const imgCache: Record<string, string> = { ...qrDataUrls };
      const uniqueCodes = Array.from(new Set(expandedLabels.map((l) => l.codigoQr)));
      for (const code of uniqueCodes) {
        if (!imgCache[code]) {
          imgCache[code] = await QRCode.toDataURL(code, {
            width: 320,
            margin: 1,
            errorCorrectionLevel: 'M',
          });
        }
      }

      expandedLabels.forEach((lbl, idx) => {
        if (idx > 0 && idx % perPage === 0) {
          doc.addPage('letter', 'portrait');
        }
        const slot = idx % perPage;
        const colIdx = slot % cols; // izquierda a derecha
        const rowIdx = Math.floor(slot / cols); // arriba a abajo

        const x = marginX + colIdx * (cellW + gapX);
        const y = marginY + rowIdx * (cellH + gapY);

        // Borde guía punteado suave para recortar
        doc.setDrawColor(190, 196, 206);
        doc.setLineWidth(0.2);
        doc.setLineDashPattern([1.2, 1.2], 0);
        doc.rect(x, y, cellW, cellH);
        doc.setLineDashPattern([], 0);

        // Dibujo QR a la izquierda dentro de la celda
        const qrSize = Math.min(cellH - 4, cols === 3 ? 25 : 19.5);
        const qrX = x + 2;
        const qrY = y + (cellH - qrSize) / 2;

        if (imgCache[lbl.codigoQr]) {
          doc.addImage(imgCache[lbl.codigoQr], 'PNG', qrX, qrY, qrSize, qrSize);
        }

        // Identificadores legibles a la derecha del QR (sin precio)
        const textX = qrX + qrSize + 2;
        const textMaxW = Math.max(10, x + cellW - textX - 1.5);
        let cursorY = y + (cols === 3 ? 5.5 : 4.5);

        // Código corto en negrita
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(cols === 3 ? 9 : 7.5);
        doc.setTextColor(15, 23, 42);
        doc.text(lbl.codigoQr, textX, cursorY);
        cursorY += cols === 3 ? 4 : 3.2;

        // Colegio
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(cols === 3 ? 6.5 : 5.5);
        doc.setTextColor(37, 99, 235);
        const colegioLines = doc.splitTextToSize(lbl.colegioNombre.toUpperCase(), textMaxW).slice(0, 2);
        doc.text(colegioLines, textX, cursorY);
        cursorY += colegioLines.length * (cols === 3 ? 2.8 : 2.3) + 0.5;

        // Prenda
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(cols === 3 ? 7 : 5.8);
        doc.setTextColor(30, 41, 59);
        const prodLines = doc.splitTextToSize(lbl.productoNombre, textMaxW).slice(0, 2);
        doc.text(prodLines, textX, cursorY);
        cursorY += prodLines.length * (cols === 3 ? 3 : 2.4) + 0.5;

        // Talla destacada
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(cols === 3 ? 8.5 : 7);
        doc.setTextColor(15, 23, 42);
        doc.text(`Talla: ${lbl.talla}`, textX, Math.min(y + cellH - 2, cursorY));
      });

      const fecha = new Date().toISOString().slice(0, 10);
      doc.save(`etiquetas_qr_carta_${fecha}.pdf`);
    } catch (err: any) {
      alert('Error generando el PDF: ' + (err?.message || err));
    } finally {
      setGeneratingPdf(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-white rounded-3xl border border-rose-200 shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center shadow-inner">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h3 className="text-lg font-bold text-slate-900">Acceso Restringido</h3>
        <p className="text-xs text-slate-500">
          El módulo generador de códigos QR solo está disponible para el Administrador.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8 space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm print:hidden">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <QrCode className="w-6 h-6 text-blue-600" />
            <span>Generador de Etiquetas QR (Hoja Carta)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Genera códigos QR únicos por prenda y talla para imprimir o exportar en PDF (orden izquierda a derecha, sin precio).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generatingCodes}
            onClick={handleAsignarTodosFaltantes}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-bold transition-colors disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 text-indigo-600" />
            <span>
              {generatingCodes
                ? 'Asignando...'
                : totalSinCodigo > 0
                  ? `Asignar Códigos QR (${totalSinCodigo} pendientes)`
                  : 'Todos con Código QR'}
            </span>
          </button>

          <button
            type="button"
            disabled={expandedLabels.length === 0 || generatingPdf}
            onClick={handleDescargarPdf}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-500/20 disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>{generatingPdf ? 'Generando PDF...' : `Descargar PDF (${expandedLabels.length})`}</span>
          </button>

          <button
            type="button"
            disabled={expandedLabels.length === 0}
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir Hoja Carta</span>
          </button>
        </div>
      </div>

      {/* Aviso si falta migración SQL Sección 19 */}
      {missingQrColumn && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-xs text-amber-950 space-y-2 print:hidden">
          <div className="flex items-center gap-2 font-black text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Falta habilitar la columna `codigo_qr` en Supabase (Sección 19 de supabase_schema.sql):</span>
          </div>
          <pre className="bg-white/90 border border-amber-200 rounded-xl p-2.5 font-mono text-[11px] overflow-x-auto">
{`ALTER TABLE variantes ADD COLUMN IF NOT EXISTS codigo_qr TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_variantes_codigo_qr ON variantes (codigo_qr) WHERE codigo_qr IS NOT NULL;`}
          </pre>
        </div>
      )}

      {/* Grid Principal: Izquierda Catálogo / Derecha Cola */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:hidden">
        {/* Catálogo de Prendas y Tallas */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="relative">
                <School className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <select
                  value={selectedColegio}
                  onChange={(e) => setSelectedColegio(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                >
                  <option value="todos">Todos los Colegios ({colegios.length})</option>
                  {colegios.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative">
                <Tag className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <select
                  value={selectedCategoria}
                  onChange={(e) => setSelectedCategoria(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                >
                  <option value="todas">Todas las Categorías</option>
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Buscar prenda, talla o CP-..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                />
              </div>
            </div>

            {filteredProductos.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const batch: { producto: Producto; variante: Variante; cantidad: number }[] = [];
                    for (const p of filteredProductos) {
                      for (const v of p.variantes || []) {
                        if (v.stock > 0) {
                          batch.push({ producto: p, variante: v, cantidad: v.stock });
                        }
                      }
                    }
                    if (batch.length === 0) {
                      alert('Las prendas filtradas no tienen stock positivo.');
                      return;
                    }
                    resolveAndAddToQueue(batch);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Agregar todo lo visible según stock actual</span>
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="bg-white rounded-3xl p-12 text-center text-slate-400 border border-slate-200 text-xs">
              Cargando prendas y tallas...
            </div>
          ) : filteredProductos.length === 0 ? (
            <div className="bg-white rounded-3xl p-10 text-center text-slate-500 border border-slate-200 text-xs">
              No se encontraron prendas con este filtro.
            </div>
          ) : (
            <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1">
              {filteredProductos.map((prod) => {
                const style = getColegioColorStyle(prod.colegios?.color_tema);
                return (
                  <div
                    key={prod.id}
                    className={`rounded-2xl border p-4 space-y-3 ${style.cardClass}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className={`inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${style.badgeClass}`}>
                          {prod.colegios?.nombre || 'General'}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900 mt-1">{prod.nombre}</h3>
                      </div>

                      {(prod.variantes?.length || 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const items = (prod.variantes || [])
                              .filter((v) => v.stock > 0)
                              .map((v) => ({ producto: prod, variante: v, cantidad: v.stock }));
                            if (items.length === 0) {
                              alert('Esta prenda no tiene stock positivo; agrega tallas manualmente abajo.');
                              return;
                            }
                            resolveAndAddToQueue(items);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-blue-50 border border-slate-200 text-blue-700 text-[11px] font-bold"
                        >
                          + Todas según stock
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-slate-200/70 bg-white/90 rounded-xl border border-slate-200/80">
                      {(prod.variantes || []).map((v) => {
                        const qtyVal = qtyInputs[v.id] ?? '1';
                        return (
                          <div
                            key={v.id}
                            className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                                Talla {v.talla}
                              </span>
                              <span className="text-slate-500">Stock: {v.stock}</span>
                              {v.codigo_qr ? (
                                <span className="font-mono font-bold text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                                  {v.codigo_qr}
                                </span>
                              ) : (
                                <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                  Se asignará CP-...
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min="1"
                                max="500"
                                value={qtyVal}
                                onChange={(e) =>
                                  setQtyInputs((prev) => ({ ...prev, [v.id]: e.target.value }))
                                }
                                className="w-16 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-center font-bold text-slate-800"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  resolveAndAddToQueue([
                                    {
                                      producto: prod,
                                      variante: v,
                                      cantidad: Math.max(1, parseInt(qtyVal || '1', 10) || 1),
                                    },
                                  ])
                                }
                                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] flex items-center gap-1"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Agregar</span>
                              </button>
                              {v.stock > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    resolveAndAddToQueue([
                                      { producto: prod, variante: v, cantidad: v.stock },
                                    ])
                                  }
                                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px]"
                                  title="Agregar igual al stock actual"
                                >
                                  Stock ({v.stock})
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Cola de Etiquetas y Configuración de Hoja Carta */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-4 sticky top-20">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Cola de Impresión ({expandedLabels.length} etiquetas)
              </h3>
              <p className="text-[11px] text-slate-500">
                {paginatedSheets.length} hoja(s) Carta • Orden estricto izq. a der., arriba a abajo
              </p>
            </div>
            {cola.length > 0 && (
              <button
                type="button"
                onClick={() => setCola([])}
                className="text-xs font-bold text-rose-600 hover:underline"
              >
                Vaciar cola
              </button>
            )}
          </div>

          {/* Selector de Tamaño / Densidad Carta */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDensidadHoja('3x8')}
              className={`p-2.5 rounded-xl border text-left text-xs transition-all ${
                densidadHoja === '3x8'
                  ? 'bg-blue-50 border-blue-600 text-blue-900 font-bold'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <div>3 × 8 (24 por hoja)</div>
              <div className="text-[10px] opacity-75">Etiquetas medianas (~63×31 mm)</div>
            </button>
            <button
              type="button"
              onClick={() => setDensidadHoja('4x10')}
              className={`p-2.5 rounded-xl border text-left text-xs transition-all ${
                densidadHoja === '4x10'
                  ? 'bg-blue-50 border-blue-600 text-blue-900 font-bold'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <div>4 × 10 (40 por hoja)</div>
              <div className="text-[10px] opacity-75">Etiquetas compactas (~47×25 mm)</div>
            </button>
          </div>

          {cola.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
              Agrega prendas desde la izquierda para armar tus hojas Carta de códigos QR.
            </div>
          ) : (
            <div className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
              {cola.map((item, idx) => (
                <div
                  key={item.queueId}
                  className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-[11px] text-indigo-700">
                        {item.codigoQr}
                      </span>
                      <span className="text-[10px] text-slate-500 truncate">
                        · {item.colegioNombre}
                      </span>
                    </div>
                    <p className="font-bold text-slate-800 truncate">
                      {item.productoNombre} (T.{item.talla})
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min="1"
                      max="500"
                      value={item.cantidad}
                      onChange={(e) => {
                        const nextQty = Math.max(1, parseInt(e.target.value || '1', 10) || 1);
                        setCola((prev) =>
                          prev.map((q) =>
                            q.queueId === item.queueId ? { ...q, cantidad: nextQty } : q
                          )
                        );
                      }}
                      className="w-14 px-1.5 py-1 bg-white border border-slate-300 rounded-lg text-center font-bold"
                    />
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveQueueItem(idx, -1)}
                      className="p-1 rounded bg-white border border-slate-200 text-slate-600 disabled:opacity-35"
                      title="Subir orden"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === cola.length - 1}
                      onClick={() => moveQueueItem(idx, 1)}
                      className="p-1 rounded bg-white border border-slate-200 text-slate-600 disabled:opacity-35"
                      title="Bajar orden"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCola((prev) => prev.filter((q) => q.queueId !== item.queueId))
                      }
                      className="p-1 rounded text-rose-500 hover:bg-rose-50"
                      title="Quitar de cola"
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

      {/* PREVISUALIZACIÓN E IMPRESIÓN EN HOJA CARTA (visible en pantalla y en @media print) */}
      {paginatedSheets.length > 0 && (
        <div id="qr-print-area" className="space-y-6">
          <div className="flex items-center justify-between print:hidden">
            <h3 className="text-sm font-bold text-slate-700">
              Vista Previa Hoja Carta (orden izquierda → derecha, arriba → abajo)
            </h3>
            <span className="text-xs text-slate-500">
              {paginatedSheets.length} página(s) tamaño Carta
            </span>
          </div>

          {paginatedSheets.map((sheet, sheetIdx) => (
            <div
              key={sheetIdx}
              className="qr-letter-sheet bg-white mx-auto border border-slate-300 shadow-sm p-3 print:border-0 print:shadow-none print:p-0"
              style={{ width: '215.9mm', minHeight: '279.4mm' }}
            >
              <div
                className={`grid gap-2 ${
                  cols === 3 ? 'grid-cols-3' : 'grid-cols-4'
                }`}
              >
                {sheet.map((lbl, cellIdx) => (
                  <div
                    key={`${sheetIdx}-${cellIdx}`}
                    className={`border border-dashed border-slate-300 rounded-md p-1.5 flex items-center gap-2 bg-white overflow-hidden ${
                      cols === 3 ? 'h-[31mm]' : 'h-[24.5mm]'
                    }`}
                  >
                    <div className="shrink-0">
                      {qrDataUrls[lbl.codigoQr] ? (
                        <img
                          src={qrDataUrls[lbl.codigoQr]}
                          alt={lbl.codigoQr}
                          className={cols === 3 ? 'w-[24mm] h-[24mm]' : 'w-[18.5mm] h-[18.5mm]'}
                        />
                      ) : (
                        <div className="w-16 h-16 bg-slate-100 animate-pulse rounded" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 leading-tight space-y-0.5">
                      <div className={`font-mono font-black text-slate-900 ${cols === 3 ? 'text-[11px]' : 'text-[9.5px]'}`}>
                        {lbl.codigoQr}
                      </div>
                      <div className={`font-bold uppercase text-blue-700 truncate ${cols === 3 ? 'text-[8.5px]' : 'text-[7.5px]'}`}>
                        {lbl.colegioNombre}
                      </div>
                      <div className={`text-slate-800 line-clamp-2 ${cols === 3 ? 'text-[9.5px]' : 'text-[8px]'}`}>
                        {lbl.productoNombre}
                      </div>
                      <div className={`font-black text-slate-900 ${cols === 3 ? 'text-[10.5px]' : 'text-[9px]'}`}>
                        Talla: {lbl.talla}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
