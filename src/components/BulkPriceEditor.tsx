'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  DollarSign,
  TrendingUp,
  TrendingDown,
  Equal,
  CheckSquare,
  Square,
  AlertTriangle,
  Check,
  Filter
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Colegio, Categoria, Producto, Variante } from '@/lib/types';
import { formatCurrency, sortVariantes } from '@/lib/formatters';

interface BulkPriceEditorProps {
  isOpen: boolean;
  onClose: () => void;
  colegios: Colegio[];
  categorias: Categoria[];
  productos: Producto[];
  onSuccess: () => void;
}

interface VarianteItem {
  producto: Producto;
  variante: Variante;
}

export const BulkPriceEditor: React.FC<BulkPriceEditorProps> = ({
  isOpen,
  onClose,
  colegios,
  categorias,
  productos,
  onSuccess,
}) => {
  const [colegioId, setColegioId] = useState<string>('todos');
  const [categoriaId, setCategoriaId] = useState<string>('todas');
  const [origenFiltro, setOrigenFiltro] = useState<string>('todos');
  const [tallaFiltro, setTallaFiltro] = useState<string>('');
  const [searchPrenda, setSearchPrenda] = useState<string>('');

  // Regla de precio (solo valor fijo, sin porcentajes)
  const [modoPrecio, setModoPrecio] = useState<'aumentar' | 'disminuir' | 'fijar'>('aumentar');
  const [valorPesos, setValorPesos] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showPreviewStep, setShowPreviewStep] = useState(false);
  const [applying, setApplying] = useState(false);

  // Lista plana de todas las variantes filtradas y ordenadas ascendentemente
  const matchingItems = useMemo<VarianteItem[]>(() => {
    const list: VarianteItem[] = [];
    const qPrenda = searchPrenda.trim().toLowerCase();
    const qTalla = tallaFiltro.trim().toLowerCase();

    for (const prod of productos) {
      if (colegioId !== 'todos' && prod.colegio_id !== colegioId) continue;
      if (categoriaId !== 'todas' && prod.categoria_id !== categoriaId) continue;
      const orig = prod.tipo_origen === 'reventa' ? 'reventa' : 'confeccion_propia';
      if (origenFiltro !== 'todos' && orig !== origenFiltro) continue;
      if (
        qPrenda &&
        !prod.nombre.toLowerCase().includes(qPrenda) &&
        !(prod.colegios?.nombre || '').toLowerCase().includes(qPrenda)
      ) {
        continue;
      }

      const sortedVars = sortVariantes(prod.variantes);
      for (const v of sortedVars) {
        if (qTalla && !v.talla.toLowerCase().includes(qTalla)) continue;
        list.push({ producto: prod, variante: v });
      }
    }
    return list;
  }, [productos, colegioId, categoriaId, origenFiltro, tallaFiltro, searchPrenda]);

  // Seleccionar automáticamente las variantes que coinciden cuando cambia el filtro
  useEffect(() => {
    if (isOpen) {
      setSelectedIds(new Set(matchingItems.map((item) => item.variante.id)));
      setShowPreviewStep(false);
    }
  }, [isOpen, matchingItems]);

  if (!isOpen) return null;

  const numValor = parseFloat(valorPesos) || 0;

  const calcularNuevoPrecio = (precioActual: number): number => {
    if (modoPrecio === 'aumentar') return Math.max(0, precioActual + numValor);
    if (modoPrecio === 'disminuir') return Math.max(0, precioActual - numValor);
    return Math.max(0, numValor);
  };

  const selectedItems = matchingItems.filter((item) => selectedIds.has(item.variante.id));

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === matchingItems.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(matchingItems.map((i) => i.variante.id)));
    }
  };

  const handleOpenPreview = () => {
    if (selectedItems.length === 0) {
      alert('Selecciona al menos una prenda/talla para actualizar.');
      return;
    }
    if (modoPrecio !== 'fijar' && numValor <= 0) {
      alert('Ingresa un valor fijo en pesos mayor a 0.');
      return;
    }
    if (modoPrecio === 'fijar' && (valorPesos === '' || numValor < 0)) {
      alert('Ingresa el nuevo precio fijo en pesos.');
      return;
    }
    setShowPreviewStep(true);
  };

  const handleAplicarCambios = async () => {
    if (selectedItems.length === 0) return;
    setApplying(true);
    try {
      const updates = selectedItems.map((item) => {
        const nuevoPrecio = calcularNuevoPrecio(item.variante.precio);
        return supabase
          .from('variantes')
          .update({ precio: nuevoPrecio })
          .eq('id', item.variante.id);
      });

      const results = await Promise.all(updates);
      const firstError = results.find((r) => r.error)?.error;
      if (firstError) throw firstError;

      alert(`¡Listo! Se actualizaron los precios de ${selectedItems.length} tallas correctamente.`);
      setValorPesos('');
      setShowPreviewStep(false);
      onSuccess();
      onClose();
    } catch (err: any) {
      alert('Error aplicando cambios masivos de precio: ' + err.message);
    } finally {
      setApplying(false);
    }
  };

  const countBajoCosto = selectedItems.filter((item) => {
    const costo = Number(item.variante.costo_unitario) || 0;
    return costo > 0 && calcularNuevoPrecio(item.variante.precio) < costo;
  }).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-3xl shadow-2xl max-w-4xl w-full border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-emerald-400" />
              <span>Cambio Masivo de Precios por Grupos (Valor Fijo)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Filtra un grupo de prendas y aumenta, disminuye o fija un precio exacto en pesos.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Contenido */}
        <div className="p-5 flex-1 overflow-y-auto space-y-5">
          {!showPreviewStep ? (
            <>
              {/* PASO 1: FILTROS DEL GRUPO */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                  <Filter className="w-3.5 h-3.5 text-blue-600" />
                  <span>1. Filtrar Grupo de Prendas</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  <select
                    value={colegioId}
                    onChange={(e) => setColegioId(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                  >
                    <option value="todos">Todos los Colegios</option>
                    {colegios.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>

                  <select
                    value={categoriaId}
                    onChange={(e) => setCategoriaId(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                  >
                    <option value="todas">Todos los Tipos</option>
                    {categorias.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.nombre}
                      </option>
                    ))}
                  </select>

                  <select
                    value={origenFiltro}
                    onChange={(e) => setOrigenFiltro(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                  >
                    <option value="todos">Todo Origen</option>
                    <option value="confeccion_propia">Confección Propia</option>
                    <option value="reventa">Reventa</option>
                  </select>

                  <input
                    type="text"
                    placeholder="Buscar prenda (ej: Polo)"
                    value={searchPrenda}
                    onChange={(e) => setSearchPrenda(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800"
                  />

                  <input
                    type="text"
                    placeholder="Filtrar talla (ej: 10, XL)"
                    value={tallaFiltro}
                    onChange={(e) => setTallaFiltro(e.target.value)}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>
              </div>

              {/* PASO 2: REGLA DE VALOR FIJO */}
              <div className="bg-blue-50/60 p-4 rounded-2xl border border-blue-200 space-y-3">
                <span className="block text-xs font-bold text-blue-900 uppercase tracking-wider">
                  2. Regla de Ajuste en Pesos ($)
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <div className="sm:col-span-3 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setModoPrecio('aumentar')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all ${
                        modoPrecio === 'aumentar'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <TrendingUp className="w-4 h-4" />
                      <span>Aumentar (+ $)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setModoPrecio('disminuir')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all ${
                        modoPrecio === 'disminuir'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <TrendingDown className="w-4 h-4" />
                      <span>Disminuir (- $)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setModoPrecio('fijar')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all ${
                        modoPrecio === 'fijar'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Equal className="w-4 h-4" />
                      <span>Fijar Precio (= $)</span>
                    </button>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-blue-900 uppercase mb-1">
                      {modoPrecio === 'fijar' ? 'Nuevo Precio ($):' : 'Valor Fijo ($):'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="500"
                      placeholder="Ej: 2000"
                      value={valorPesos}
                      onChange={(e) => setValorPesos(e.target.value)}
                      className="w-full px-3 py-2 bg-white border-2 border-blue-300 focus:border-blue-600 rounded-xl text-sm font-black text-slate-900 text-right"
                    />
                  </div>
                </div>
              </div>

              {/* LISTADO SELECCIONABLE DE PRENDAS Y TALLAS */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    3. Tallas incluidas en el grupo ({selectedItems.length} de {matchingItems.length} seleccionadas)
                  </span>
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="text-xs font-bold text-blue-600 hover:underline flex items-center gap-1"
                  >
                    {selectedIds.size === matchingItems.length && matchingItems.length > 0 ? (
                      <>
                        <CheckSquare className="w-4 h-4" /> Deseleccionar todas
                      </>
                    ) : (
                      <>
                        <Square className="w-4 h-4" /> Seleccionar todas
                      </>
                    )}
                  </button>
                </div>

                <div className="border border-slate-200 rounded-2xl overflow-hidden max-h-64 overflow-y-auto">
                  {matchingItems.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                      No hay prendas/tallas que coincidan con los filtros seleccionados.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase sticky top-0">
                        <tr>
                          <th className="py-2 px-3 w-10">Sel.</th>
                          <th className="py-2 px-3">Colegio / Prenda</th>
                          <th className="py-2 px-3">Talla</th>
                          <th className="py-2 px-3 text-right">Precio Actual</th>
                          {numValor > 0 || modoPrecio === 'fijar' ? (
                            <th className="py-2 px-3 text-right text-blue-700">Precio Estimado</th>
                          ) : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {matchingItems.map(({ producto, variante }) => {
                          const checked = selectedIds.has(variante.id);
                          const estimado = calcularNuevoPrecio(variante.precio);
                          return (
                            <tr
                              key={variante.id}
                              onClick={() => toggleItem(variante.id)}
                              className={`cursor-pointer transition-colors ${
                                checked ? 'bg-blue-50/40 hover:bg-blue-50/70' : 'hover:bg-slate-50 opacity-60'
                              }`}
                            >
                              <td className="py-2 px-3">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {}}
                                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <span className="text-[10px] font-bold text-blue-700 uppercase">
                                  {producto.colegios?.nombre || 'General'}
                                </span>
                                <div className="font-bold text-slate-900">{producto.nombre}</div>
                              </td>
                              <td className="py-2 px-3 font-bold text-slate-700">{variante.talla}</td>
                              <td className="py-2 px-3 text-right font-semibold text-slate-700">
                                {formatCurrency(variante.precio)}
                              </td>
                              {numValor > 0 || modoPrecio === 'fijar' ? (
                                <td className="py-2 px-3 text-right font-black text-blue-700">
                                  {checked ? formatCurrency(estimado) : '—'}
                                </td>
                              ) : null}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* PASO 3: VISTA PREVIA OBLIGATORIA ANTES DE CONFIRMAR */
            <div className="space-y-4">
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-2xl flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-blue-950">
                    Vista Previa de Cambios ({selectedItems.length} tallas)
                  </h4>
                  <p className="text-xs text-blue-800 mt-0.5">
                    Regla:{' '}
                    <strong>
                      {modoPrecio === 'aumentar'
                        ? `Aumentar +${formatCurrency(numValor)}`
                        : modoPrecio === 'disminuir'
                        ? `Disminuir -${formatCurrency(numValor)}`
                        : `Fijar precio exacto en ${formatCurrency(numValor)}`}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPreviewStep(false)}
                  className="px-3 py-1.5 bg-white border border-blue-300 rounded-xl text-xs font-bold text-blue-700 hover:bg-blue-100"
                >
                  ← Ajustar selección
                </button>
              </div>

              {countBajoCosto > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-2 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p>
                    <strong>Atención:</strong> {countBajoCosto}{' '}
                    {countBajoCosto === 1 ? 'talla quedaría' : 'tallas quedarían'} con un precio de venta{' '}
                    <strong>inferior al costo unitario</strong> registrado. Revisa la tabla antes de confirmar.
                  </p>
                </div>
              )}

              <div className="border border-slate-200 rounded-2xl overflow-hidden max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Prenda / Talla</th>
                      <th className="py-2.5 px-3 text-right">Precio Anterior</th>
                      <th className="py-2.5 px-3 text-right">Precio Nuevo</th>
                      <th className="py-2.5 px-3 text-right">Diferencia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedItems.map(({ producto, variante }) => {
                      const nuevo = calcularNuevoPrecio(variante.precio);
                      const diff = nuevo - variante.precio;
                      const costo = Number(variante.costo_unitario) || 0;
                      const bajoCosto = costo > 0 && nuevo < costo;

                      return (
                        <tr key={variante.id} className={bajoCosto ? 'bg-amber-50/50' : 'bg-white'}>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">
                              {producto.nombre} ({producto.colegios?.nombre || 'General'})
                            </div>
                            <span className="text-[11px] font-semibold text-blue-700">
                              {variante.talla}
                            </span>
                            {bajoCosto && (
                              <span className="ml-2 text-[10px] font-bold text-rose-700 bg-rose-100 px-1.5 py-0.2 rounded">
                                Bajo costo ({formatCurrency(costo)})
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-500 line-through">
                            {formatCurrency(variante.precio)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-black text-slate-900 text-sm">
                            {formatCurrency(nuevo)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-bold ${
                              diff > 0
                                ? 'text-emerald-700'
                                : diff < 0
                                ? 'text-rose-600'
                                : 'text-slate-400'
                            }`}
                          >
                            {diff > 0 ? `+${formatCurrency(diff)}` : formatCurrency(diff)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            Cancelar
          </button>

          {!showPreviewStep ? (
            <button
              type="button"
              onClick={handleOpenPreview}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20"
            >
              Ver Vista Previa ({selectedItems.length}) →
            </button>
          ) : (
            <button
              type="button"
              disabled={applying}
              onClick={handleAplicarCambios}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-500/20 flex items-center gap-1.5 disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>
                {applying
                  ? 'Aplicando cambios...'
                  : `Confirmar y Aplicar a ${selectedItems.length} tallas`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
