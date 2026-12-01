'use client';

import React, { useState, useEffect } from 'react';
import {
  Plus,
  Package,
  School,
  Search,
  AlertTriangle,
  Edit2,
  Trash2,
  Check,
  X,
  Layers,
  ChevronDown,
  ChevronUp,
  Lock
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Colegio, Categoria, Producto, Variante } from '@/lib/types';
import { formatCurrency } from '@/lib/formatters';
import { useAuth } from '@/lib/authContext';
import { PinLoginModal } from './PinLoginModal';

export const InventarioModule: React.FC = () => {
  const [colegios, setColegios] = useState<Colegio[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [selectedColegio, setSelectedColegio] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const { isAdmin } = useAuth();
  const [showAdminPinModal, setShowAdminPinModal] = useState(false);
  const [actionAfterPin, setActionAfterPin] = useState<'colegio' | 'prenda' | null>(null);

  // Modales
  const [showNuevoColegioModal, setShowNuevoColegioModal] = useState(false);
  const [nuevoColegioNombre, setNuevoColegioNombre] = useState('');
  const [nuevoColegioContacto, setNuevoColegioContacto] = useState('');

  const [showNuevoProductoModal, setShowNuevoProductoModal] = useState(false);
  const [prodColegioId, setProdColegioId] = useState('');
  const [prodCategoriaId, setProdCategoriaId] = useState('');
  const [prodNombre, setProdNombre] = useState('');
  const [prodDescripcion, setProdDescripcion] = useState('');
  
  // Tallas para el nuevo producto
  const [variantesForm, setVariantesForm] = useState<
    { talla: string; precio: string; stock: string; stockMinimo: string }[]
  >([
    { talla: 'Talla 8', precio: '32000', stock: '5', stockMinimo: '2' },
    { talla: 'Talla 10', precio: '34000', stock: '5', stockMinimo: '2' },
    { talla: 'Talla 12', precio: '36000', stock: '5', stockMinimo: '2' },
  ]);

  // Modal para agregar talla a prenda existente
  const [selectedProductoForTalla, setSelectedProductoForTalla] = useState<Producto | null>(null);
  const [nuevaTallaNombre, setNuevaTallaNombre] = useState('');
  const [nuevaTallaPrecio, setNuevaTallaPrecio] = useState('');
  const [nuevaTallaStock, setNuevaTallaStock] = useState('5');

  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [colRes, catRes, prodRes] = await Promise.all([
        supabase.from('colegios').select('*').order('nombre'),
        supabase.from('categorias').select('*').order('nombre'),
        supabase
          .from('productos')
          .select(`
            *,
            colegios (*),
            categorias (*),
            variantes (*)
          `)
          .order('nombre'),
      ]);

      if (colRes.data) setColegios(colRes.data);
      if (catRes.data) setCategorias(catRes.data);
      if (prodRes.data) {
        setProductos(prodRes.data as Producto[]);
        if (colRes.data && colRes.data.length > 0 && !prodColegioId) {
          setProdColegioId(colRes.data[0].id);
        }
        if (catRes.data && catRes.data.length > 0 && !prodCategoriaId) {
          setProdCategoriaId(catRes.data[0].id);
        }
      }
    } catch (err) {
      console.error('Error al cargar inventario:', err);
    } finally {
      setLoading(false);
    }
  };

  // Crear Colegio
  const handleCrearColegio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nuevoColegioNombre.trim()) return;

    try {
      const { data, error } = await supabase
        .from('colegios')
        .insert({
          nombre: nuevoColegioNombre.trim(),
          contacto: nuevoColegioContacto.trim() || null,
        })
        .select()
        .single();

      if (error) throw error;
      setColegios((prev) => [...prev, data].sort((a, b) => a.nombre.localeCompare(b.nombre)));
      setNuevoColegioNombre('');
      setNuevoColegioContacto('');
      setShowNuevoColegioModal(false);
    } catch (err: any) {
      if (err?.message?.includes('Failed to fetch') || err?.message?.includes('fetch failed')) {
        alert(
          '⚠️ No se pudo conectar con la base de datos de Supabase (Failed to fetch).\n\n' +
          '¿Por qué ocurre esto?\n' +
          'En el plan gratuito de Supabase, el proyecto se pausa automáticamente después de 7 días sin actividad.\n\n' +
          'Cómo solucionarlo en 1 minuto:\n' +
          '1. Entra a https://supabase.com/dashboard/project/pakaxnqxmxjxxywtetkz\n' +
          '2. Haz clic en el botón "Restore project" (Restaurar proyecto).\n' +
          '3. Espera ~1 minuto a que prenda y vuelve a intentarlo.'
        );
      } else {
        alert('Error creando colegio: ' + err.message);
      }
    }
  };

  // Ajustar stock rápido (+1 o -1) - Solo Administrador
  const handleAjustarStock = async (varianteId: string, nuevoStock: number) => {
    if (!isAdmin) {
      alert('Acción restringida: Solo el Administrador puede modificar manualmente las cantidades de inventario.');
      return;
    }
    if (nuevoStock < 0) return;
    try {
      const { error } = await supabase
        .from('variantes')
        .update({ stock: nuevoStock })
        .eq('id', varianteId);

      if (error) throw error;

      setProductos((prev) =>
        prev.map((prod) => ({
          ...prod,
          variantes: prod.variantes?.map((v) =>
            v.id === varianteId ? { ...v, stock: nuevoStock } : v
          ),
        }))
      );
    } catch (err: any) {
      alert('Error ajustando stock: ' + err.message);
    }
  };

  // Añadir fila de talla en el formulario
  const addTallaRow = () => {
    setVariantesForm((prev) => [
      ...prev,
      { talla: '', precio: '35000', stock: '4', stockMinimo: '2' },
    ]);
  };

  const removeTallaRow = (index: number) => {
    setVariantesForm((prev) => prev.filter((_, i) => i !== index));
  };

  const updateTallaRow = (index: number, field: string, value: string) => {
    setVariantesForm((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  };

  // Crear Prenda con sus tallas
  const handleCrearProducto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodNombre.trim() || !prodColegioId) {
      alert('Por favor ingresa el nombre de la prenda y selecciona el colegio.');
      return;
    }

    try {
      // 1. Crear producto
      const { data: prodData, error: prodError } = await supabase
        .from('productos')
        .insert({
          colegio_id: prodColegioId,
          categoria_id: prodCategoriaId || null,
          nombre: prodNombre.trim(),
          descripcion: prodDescripcion.trim() || null,
        })
        .select()
        .single();

      if (prodError) throw prodError;

      // 2. Crear variantes de talla
      const validVariantes = variantesForm
        .filter((v) => v.talla.trim() !== '')
        .map((v) => ({
          producto_id: prodData.id,
          talla: v.talla.trim(),
          precio: parseFloat(v.precio) || 0,
          stock: parseInt(v.stock) || 0,
          stock_minimo: parseInt(v.stockMinimo) || 2,
        }));

      if (validVariantes.length > 0) {
        const { error: varError } = await supabase
          .from('variantes')
          .insert(validVariantes);
        if (varError) throw varError;
      }

      // Limpiar y recargar
      setShowNuevoProductoModal(false);
      setProdNombre('');
      setProdDescripcion('');
      loadAll();
    } catch (err: any) {
      alert('Error guardando producto: ' + err.message);
    }
  };

  // Agregar talla a prenda existente
  const handleAgregarTallaExistente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductoForTalla || !nuevaTallaNombre.trim()) return;

    try {
      const { error } = await supabase.from('variantes').insert({
        producto_id: selectedProductoForTalla.id,
        talla: nuevaTallaNombre.trim(),
        precio: parseFloat(nuevaTallaPrecio) || 0,
        stock: parseInt(nuevaTallaStock) || 0,
        stock_minimo: 2,
      });

      if (error) throw error;

      setSelectedProductoForTalla(null);
      setNuevaTallaNombre('');
      setNuevaTallaPrecio('');
      loadAll();
    } catch (err: any) {
      alert('Error agregando talla: ' + err.message);
    }
  };

  // Eliminar producto
  const handleEliminarProducto = async (id: string) => {
    if (!confirm('¿Estás seguro de eliminar esta prenda y todas sus tallas del inventario?')) return;
    try {
      const { error } = await supabase.from('productos').delete().eq('id', id);
      if (error) throw error;
      setProductos((prev) => prev.filter((p) => p.id !== id));
    } catch (err: any) {
      alert('Error eliminando producto: ' + err.message);
    }
  };

  const filteredProductos = productos.filter((p) => {
    const matchesColegio = selectedColegio === 'todos' || p.colegio_id === selectedColegio;
    const matchesSearch =
      p.nombre.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.colegios?.nombre?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.variantes?.some((v) => v.talla.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesColegio && matchesSearch;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8 space-y-6">
      
      {/* Encabezado y Botones de Acción */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Package className="w-6 h-6 text-blue-600" />
            <span>Inventario de Uniformes</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Administra colegios, prendas, tallas, precios y control de existencias.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              if (!isAdmin) {
                setActionAfterPin('colegio');
                setShowAdminPinModal(true);
              } else {
                setShowNuevoColegioModal(true);
              }
            }}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors"
          >
            <School className="w-4 h-4 text-slate-500" />
            <span>+ Nuevo Colegio</span>
            {!isAdmin && <Lock className="w-3 h-3 text-slate-400 ml-0.5" />}
          </button>

          <button
            onClick={() => {
              if (!isAdmin) {
                setActionAfterPin('prenda');
                setShowAdminPinModal(true);
              } else {
                setShowNuevoProductoModal(true);
              }
            }}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-500/20 transition-all active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>+ Nueva Prenda</span>
            {!isAdmin && <Lock className="w-3 h-3 text-blue-200 ml-0.5" />}
          </button>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        
        {/* Selector de Colegio */}
        <div className="relative sm:col-span-1">
          <School className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <select
            value={selectedColegio}
            onChange={(e) => setSelectedColegio(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
          >
            <option value="todos">Todos los Colegios ({colegios.length})</option>
            {colegios.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>

        {/* Buscador */}
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por prenda, colegio o talla..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
          />
        </div>

      </div>

      {/* Lista de Prendas en Inventario */}
      {loading ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-400 border border-slate-200">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent mb-3" />
          <p className="text-sm font-medium">Cargando inventario...</p>
        </div>
      ) : filteredProductos.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-500 border border-slate-200">
          <Package className="w-12 h-12 mx-auto text-slate-300 mb-3" />
          <p className="font-bold text-base text-slate-700">No hay prendas registradas</p>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            Comienza haciendo clic en "+ Nueva Prenda" para ingresar tus uniformes organizados por colegio y tallas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredProductos.map((prod) => (
            <div
              key={prod.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:border-slate-300 transition-all space-y-4"
            >
              {/* Encabezado de la Prenda */}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-md">
                      {prod.colegios?.nombre || 'General'}
                    </span>
                    {prod.categorias && (
                      <span className="text-[11px] text-slate-500 font-medium bg-slate-100 px-2 py-0.5 rounded-md">
                        {prod.categorias.nombre}
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-slate-900 mt-1.5">{prod.nombre}</h3>
                  {prod.descripcion && (
                    <p className="text-xs text-slate-500 mt-0.5">{prod.descripcion}</p>
                  )}
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setSelectedProductoForTalla(prod);
                        setNuevaTallaPrecio(prod.variantes?.[0]?.precio.toString() || '35000');
                      }}
                      className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors"
                      title="Agregar nueva talla a esta prenda"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleEliminarProducto(prod.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                      title="Eliminar prenda"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Tabla de Tallas, Precios y Stock */}
              <div className="overflow-hidden rounded-xl border border-slate-100 bg-slate-50">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/80 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                    <tr>
                      <th className="py-2 px-3">Talla</th>
                      <th className="py-2 px-3">Precio</th>
                      <th className="py-2 px-3 text-center">Stock Actual</th>
                      {isAdmin && <th className="py-2 px-3 text-right">Ajuste Manual</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {prod.variantes && prod.variantes.length > 0 ? (
                      prod.variantes.map((v) => {
                        const esBajoStock = v.stock <= v.stock_minimo;
                        return (
                          <tr key={v.id} className="hover:bg-white transition-colors">
                            <td className="py-2 px-3 font-bold text-slate-800">
                              {v.talla}
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-700">
                              {formatCurrency(v.precio)}
                            </td>
                            <td className="py-2 px-3 text-center">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[11px] ${
                                  v.stock === 0
                                    ? 'bg-rose-100 text-rose-700'
                                    : esBajoStock
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {esBajoStock && <AlertTriangle className="w-3 h-3" />}
                                {v.stock} disp.
                              </span>
                            </td>
                            {isAdmin && (
                              <td className="py-2 px-3 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    onClick={() => handleAjustarStock(v.id, v.stock - 1)}
                                    className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-100 flex items-center justify-center active:scale-90"
                                    title="Restar 1"
                                  >
                                    -
                                  </button>
                                  <button
                                    onClick={() => handleAjustarStock(v.id, v.stock + 1)}
                                    className="w-6 h-6 rounded-md bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-100 flex items-center justify-center active:scale-90"
                                    title="Sumar 1"
                                  >
                                    +
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={isAdmin ? 4 : 3} className="py-3 text-center text-slate-400 italic">
                          Sin tallas configuradas.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

            </div>
          ))}
        </div>
      )}

      {/* MODAL: NUEVO COLEGIO */}
      {showNuevoColegioModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <School className="w-5 h-5 text-blue-600" />
                <span>Registrar Nuevo Colegio</span>
              </h3>
              <button
                onClick={() => setShowNuevoColegioModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCrearColegio} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Nombre de la Institución / Colegio:
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Colegio San José"
                  value={nuevoColegioNombre}
                  onChange={(e) => setNuevoColegioNombre(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Dirección o Contacto (Opcional):
                </label>
                <input
                  type="text"
                  placeholder="Ej: Sede Norte, Tel: 310..."
                  value={nuevoColegioContacto}
                  onChange={(e) => setNuevoColegioContacto(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNuevoColegioModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20"
                >
                  Guardar Colegio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: NUEVA PRENDA CON TALLAS */}
      {showNuevoProductoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 border border-slate-200 max-h-[90vh] overflow-y-auto">
            
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Package className="w-5 h-5 text-blue-600" />
                <span>Registrar Nueva Prenda de Uniforme</span>
              </h3>
              <button
                onClick={() => setShowNuevoProductoModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCrearProducto} className="space-y-4">
              
              {/* Selección de Colegio */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Colegio / Institución:
                </label>
                <select
                  required
                  value={prodColegioId}
                  onChange={(e) => setProdColegioId(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">-- Seleccionar Colegio --</option>
                  {colegios.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* Nombre de la Prenda */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Nombre de la Prenda:
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Camisa Polo, Jardinera..."
                    value={prodNombre}
                    onChange={(e) => setProdNombre(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                {/* Categoría */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Tipo de Uniforme:
                  </label>
                  <select
                    value={prodCategoriaId}
                    onChange={(e) => setProdCategoriaId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  >
                    {categorias.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Descripción o Detalles (Opcional):
                </label>
                <input
                  type="text"
                  placeholder="Ej: Cuello camisero con vivos azules"
                  value={prodDescripcion}
                  onChange={(e) => setProdDescripcion(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Matriz Dinámica de Tallas */}
              <div className="pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-slate-800 uppercase">
                    Tallas, Precios y Stock Inicial:
                  </label>
                  <button
                    type="button"
                    onClick={addTallaRow}
                    className="text-xs text-blue-600 font-bold hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar Talla
                  </button>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {variantesForm.map((row, idx) => (
                    <div key={idx} className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200">
                      <input
                        type="text"
                        placeholder="Talla (ej: 10)"
                        value={row.talla}
                        onChange={(e) => updateTallaRow(idx, 'talla', e.target.value)}
                        className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                      <input
                        type="number"
                        placeholder="Precio $"
                        value={row.precio}
                        onChange={(e) => updateTallaRow(idx, 'precio', e.target.value)}
                        className="w-28 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                      />
                      <input
                        type="number"
                        placeholder="Stock"
                        value={row.stock}
                        onChange={(e) => updateTallaRow(idx, 'stock', e.target.value)}
                        className="w-20 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                      {variantesForm.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeTallaRow(idx)}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowNuevoProductoModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20"
                >
                  Guardar Prenda Completa
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* MODAL: AGREGAR TALLA A PRENDA EXISTENTE */}
      {selectedProductoForTalla && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 border border-slate-200">
            <div className="flex justify-between items-center mb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Agregar Talla</h3>
                <p className="text-xs text-blue-600 font-semibold">{selectedProductoForTalla.nombre}</p>
              </div>
              <button
                onClick={() => setSelectedProductoForTalla(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAgregarTallaExistente} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                  Nombre de Talla:
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Talla 16, XL..."
                  value={nuevaTallaNombre}
                  onChange={(e) => setNuevaTallaNombre(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Precio ($):
                  </label>
                  <input
                    type="number"
                    required
                    placeholder="Ej: 38000"
                    value={nuevaTallaPrecio}
                    onChange={(e) => setNuevaTallaPrecio(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Stock Inicial:
                  </label>
                  <input
                    type="number"
                    required
                    value={nuevaTallaStock}
                    onChange={(e) => setNuevaTallaStock(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedProductoForTalla(null)}
                  className="flex-1 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold"
                >
                  Agregar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PIN PARA AUTORIZACIÓN DE ADMINISTRADOR */}
      <PinLoginModal
        isOpen={showAdminPinModal}
        onClose={() => {
          setShowAdminPinModal(false);
          setActionAfterPin(null);
        }}
        requiredRole="admin"
        title="Autorización Exprés Requerida"
        description="Solicita al Administrador su PIN de 4 dígitos para autorizar esta acción sin cerrar tu sesión"
        onSuccess={() => {
          setShowAdminPinModal(false);
          if (actionAfterPin === 'colegio') {
            setShowNuevoColegioModal(true);
          } else if (actionAfterPin === 'prenda') {
            setShowNuevoProductoModal(true);
          }
          setActionAfterPin(null);
        }}
      />

    </div>
  );
};
