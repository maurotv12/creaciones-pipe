'use client';

import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  School,
  Tag,
  DollarSign,
  TrendingUp,
  Users,
  Plus,
  Edit2,
  Trash2,
  Check,
  X,
  Search,
  Printer,
  Calendar,
  AlertTriangle,
  Lock,
  Eye,
  CreditCard,
  Building,
  Save,
  ShieldAlert
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  Colegio,
  Categoria,
  Producto,
  Variante,
  Venta,
  DetalleVenta,
  PedidoConfeccion,
  Usuario,
  ConfiguracionNegocio
} from '@/lib/types';
import { formatCurrency, formatDateTime } from '@/lib/formatters';
import { useAuth } from '@/lib/authContext';
import { TicketImpresion, TicketData } from './TicketImpresion';

interface AdminModuleProps {
  config: ConfiguracionNegocio | null;
  onRefreshData?: () => void;
}

export const AdminModule: React.FC<AdminModuleProps> = ({ config, onRefreshData }) => {
  const { usuarios, reloadUsuarios, isAdmin } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState<'colegios' | 'categorias' | 'precios' | 'reportes' | 'usuarios'>('reportes');

  // Estados de datos
  const [colegios, setColegios] = useState<Colegio[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [pedidos, setPedidos] = useState<PedidoConfeccion[]>([]);
  const [loading, setLoading] = useState(true);

  // Modales y Edición
  // 1. Colegios
  const [showColegioModal, setShowColegioModal] = useState(false);
  const [editingColegio, setEditingColegio] = useState<Colegio | null>(null);
  const [colegioNombre, setColegioNombre] = useState('');
  const [colegioContacto, setColegioContacto] = useState('');

  // 2. Categorías
  const [showCategoriaModal, setShowCategoriaModal] = useState(false);
  const [editingCategoria, setEditingCategoria] = useState<Categoria | null>(null);
  const [categoriaNombre, setCategoriaNombre] = useState('');
  const [categoriaDesc, setCategoriaDesc] = useState('');

  // 3. Precios y Prendas
  const [searchPrecios, setSearchPrecios] = useState('');
  const [selectedColegioPrecios, setSelectedColegioPrecios] = useState('todos');
  const [editingVarianteId, setEditingVarianteId] = useState<string | null>(null);
  const [tempPrecio, setTempPrecio] = useState('');
  const [tempStockMinimo, setTempStockMinimo] = useState('');

  // 4. Usuarios / Empleados
  const [showUsuarioModal, setShowUsuarioModal] = useState(false);
  const [editingUsuario, setEditingUsuario] = useState<Usuario | null>(null);
  const [usuarioNombre, setUsuarioNombre] = useState('');
  const [usuarioPin, setUsuarioPin] = useState('');
  const [usuarioRol, setUsuarioRol] = useState<'admin' | 'vendedor'>('vendedor');

  // 5. Reimpresión de tickets
  const [ticketParaReimprimir, setTicketParaReimprimir] = useState<TicketData | null>(null);

  useEffect(() => {
    loadAllAdminData();
  }, []);

  const loadAllAdminData = async () => {
    setLoading(true);
    try {
      const [colRes, catRes, prodRes, venRes, pedRes] = await Promise.all([
        supabase.from('colegios').select('*').order('nombre'),
        supabase.from('categorias').select('*').order('nombre'),
        supabase.from('productos').select('*, colegios(*), categorias(*), variantes(*)').order('nombre'),
        supabase.from('ventas').select('*, detalles_venta(*)').order('created_at', { ascending: false }).limit(50),
        supabase.from('pedidos_confeccion').select('*'),
      ]);

      if (colRes.data) setColegios(colRes.data);
      if (catRes.data) setCategorias(catRes.data);
      if (prodRes.data) setProductos(prodRes.data as Producto[]);
      if (venRes.data) {
        const normalized = (venRes.data as any[]).map((v) => {
          const items: DetalleVenta[] = v.detalles_venta || v.detalles || [];
          return {
            ...v,
            detalles: items,
            detalles_venta: items,
          };
        });
        setVentas(normalized);
      }
      if (pedRes.data) setPedidos(pedRes.data as PedidoConfeccion[]);
    } catch (err) {
      console.error('Error cargando datos de administración:', err);
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // LOGICA DE COLEGIOS
  // ==========================================
  const handleGuardarColegio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colegioNombre.trim()) return;

    try {
      if (editingColegio) {
        const { error } = await supabase
          .from('colegios')
          .update({
            nombre: colegioNombre.trim(),
            contacto: colegioContacto.trim() || null,
          })
          .eq('id', editingColegio.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('colegios').insert({
          nombre: colegioNombre.trim(),
          contacto: colegioContacto.trim() || null,
          activo: true,
        });
        if (error) throw error;
      }

      setShowColegioModal(false);
      setEditingColegio(null);
      setColegioNombre('');
      setColegioContacto('');
      loadAllAdminData();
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
        alert('Error guardando colegio: ' + err.message);
      }
    }
  };

  const handleToggleActivoColegio = async (col: Colegio) => {
    try {
      const { error } = await supabase
        .from('colegios')
        .update({ activo: !col.activo })
        .eq('id', col.id);
      if (error) throw error;
      setColegios((prev) =>
        prev.map((c) => (c.id === col.id ? { ...c, activo: !c.activo } : c))
      );
    } catch (err: any) {
      alert('Error cambiando estado: ' + err.message);
    }
  };

  const handleEliminarColegio = async (id: string, nombre: string) => {
    if (!confirm(`¿Estás seguro de eliminar el colegio "${nombre}"? Esta acción eliminará también sus prendas asociadas.`)) {
      return;
    }
    try {
      const { error } = await supabase.from('colegios').delete().eq('id', id);
      if (error) throw error;
      loadAllAdminData();
    } catch (err: any) {
      alert('Error eliminando colegio: ' + err.message);
    }
  };

  // ==========================================
  // LOGICA DE CATEGORIAS (TIPOS DE UNIFORME)
  // ==========================================
  const handleGuardarCategoria = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoriaNombre.trim()) return;

    try {
      if (editingCategoria) {
        const { error } = await supabase
          .from('categorias')
          .update({
            nombre: categoriaNombre.trim(),
            descripcion: categoriaDesc.trim() || null,
          })
          .eq('id', editingCategoria.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('categorias').insert({
          nombre: categoriaNombre.trim(),
          descripcion: categoriaDesc.trim() || null,
        });
        if (error) throw error;
      }

      setShowCategoriaModal(false);
      setEditingCategoria(null);
      setCategoriaNombre('');
      setCategoriaDesc('');
      loadAllAdminData();
    } catch (err: any) {
      alert('Error guardando categoría: ' + err.message);
    }
  };

  const handleEliminarCategoria = async (id: string, nombre: string) => {
    if (!confirm(`¿Estás seguro de eliminar la categoría "${nombre}"?`)) return;
    try {
      const { error } = await supabase.from('categorias').delete().eq('id', id);
      if (error) throw error;
      loadAllAdminData();
    } catch (err: any) {
      alert('Error eliminando categoría: ' + err.message);
    }
  };

  // ==========================================
  // LOGICA DE EDICION DE PRECIOS Y TALLAS
  // ==========================================
  const handleGuardarPrecioVariante = async (varianteId: string) => {
    const numPrecio = parseFloat(tempPrecio);
    const numMin = parseInt(tempStockMinimo);

    if (isNaN(numPrecio) || numPrecio < 0) {
      alert('Ingresa un precio válido.');
      return;
    }

    try {
      const { error } = await supabase
        .from('variantes')
        .update({
          precio: numPrecio,
          stock_minimo: isNaN(numMin) ? 2 : numMin,
        })
        .eq('id', varianteId);

      if (error) throw error;

      setProductos((prev) =>
        prev.map((prod) => ({
          ...prod,
          variantes: prod.variantes?.map((v) =>
            v.id === varianteId ? { ...v, precio: numPrecio, stock_minimo: numMin || 2 } : v
          ),
        }))
      );
      setEditingVarianteId(null);
    } catch (err: any) {
      alert('Error actualizando precio: ' + err.message);
    }
  };

  // ==========================================
  // LOGICA DE USUARIOS Y ROLES (PINs)
  // ==========================================
  const handleGuardarUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usuarioNombre.trim() || usuarioPin.length !== 4) {
      alert('El PIN debe contener exactamente 4 dígitos numéricos.');
      return;
    }

    try {
      if (editingUsuario && editingUsuario.id !== 'default-admin' && editingUsuario.id !== 'default-vendedor') {
        const { error } = await supabase
          .from('usuarios')
          .update({
            nombre: usuarioNombre.trim(),
            pin: usuarioPin.trim(),
            rol: usuarioRol,
          })
          .eq('id', editingUsuario.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('usuarios').insert({
          nombre: usuarioNombre.trim(),
          pin: usuarioPin.trim(),
          rol: usuarioRol,
          activo: true,
        });
        if (error) throw error;
      }

      setShowUsuarioModal(false);
      setEditingUsuario(null);
      setUsuarioNombre('');
      setUsuarioPin('');
      reloadUsuarios();
    } catch (err: any) {
      alert('Error guardando usuario: ' + err.message);
    }
  };

  // ==========================================
  // CALCULOS PARA EL DASHBOARD FINANCIERO
  // ==========================================
  const totalVentasHistorico = ventas.reduce((acc, v) => acc + v.total, 0);
  const totalVentasEfectivo = ventas
    .filter((v) => v.metodo_pago === 'efectivo' || v.metodo_pago === 'mixto')
    .reduce((acc, v) => acc + v.total, 0);
  const totalVentasTransferencia = ventas
    .filter((v) => v.metodo_pago === 'transferencia')
    .reduce((acc, v) => acc + v.total, 0);

  // Valor total del inventario en pesos (precio * stock)
  const valorizacionInventario = productos.reduce((acc, prod) => {
    const sub = prod.variantes?.reduce((s, v) => s + v.precio * v.stock, 0) || 0;
    return acc + sub;
  }, 0);

  // Total de prendas físicas en bodega
  const totalPrendasFisicas = productos.reduce((acc, prod) => {
    const sub = prod.variantes?.reduce((s, v) => s + v.stock, 0) || 0;
    return acc + sub;
  }, 0);

  // Cartera por cobrar de pedidos de confección
  const totalCarteraPorCobrar = pedidos
    .filter((p) => p.estado !== 'entregado' && p.saldo_pendiente > 0)
    .reduce((acc, p) => acc + p.saldo_pendiente, 0);

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-white rounded-3xl border border-rose-200 shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center shadow-inner">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h3 className="text-lg font-bold text-slate-900">Acceso Restringido</h3>
        <p className="text-xs text-slate-500">
          Este módulo solo puede ser visualizado y modificado por el Administrador.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8 space-y-6">
      
      {/* Encabezado del Módulo Administrativo */}
      <div className="bg-slate-900 text-white p-6 rounded-3xl shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-blue-400" />
            <h2 className="text-xl font-black tracking-wide">Panel Administrativo Maestro</h2>
            <span className="bg-blue-600/30 text-blue-400 border border-blue-500/40 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">
              Solo Administrador
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Control integral de colegios, tipos de uniformes, precios, reportes de negocio y personal.
          </p>
        </div>

        {/* Pestañas de Navegación Interna */}
        <div className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-2xl border border-slate-700/80 overflow-x-auto">
          {[
            { id: 'reportes', label: 'Métricas', icon: TrendingUp },
            { id: 'precios', label: 'Precios & Tallas', icon: DollarSign },
            { id: 'colegios', label: 'Colegios', icon: School },
            { id: 'categorias', label: 'Categorías', icon: Tag },
            { id: 'usuarios', label: 'Personal / PINs', icon: Users },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveSubTab(tab.id as any)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ========================================================= */}
      {/* 1. SUB-PESTAÑA: REPORTES Y MÉTRICAS FINANCIERAS           */}
      {/* ========================================================= */}
      {activeSubTab === 'reportes' && (
        <div className="space-y-6">
          
          {/* Tarjetas Métricas Clave */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Ventas Registradas
              </span>
              <div className="text-2xl font-black text-slate-900">
                {formatCurrency(totalVentasHistorico)}
              </div>
              <p className="text-[11px] text-slate-400">{ventas.length} transacciones en mostrador</p>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Valor Total Inventario
              </span>
              <div className="text-2xl font-black text-emerald-800">
                {formatCurrency(valorizacionInventario)}
              </div>
              <p className="text-[11px] text-emerald-600 font-semibold">{totalPrendasFisicas} prendas listas en stock</p>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                Cartera por Cobrar
              </span>
              <div className="text-2xl font-black text-rose-800">
                {formatCurrency(totalCarteraPorCobrar)}
              </div>
              <p className="text-[11px] text-rose-600 font-semibold">Saldos pendientes en confección</p>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                Canales de Pago
              </span>
              <div className="text-xs space-y-1 pt-1">
                <div className="flex justify-between font-bold text-slate-700">
                  <span>Efectivo:</span>
                  <span>{formatCurrency(totalVentasEfectivo)}</span>
                </div>
                <div className="flex justify-between font-bold text-blue-600">
                  <span>Transferencia:</span>
                  <span>{formatCurrency(totalVentasTransferencia)}</span>
                </div>
              </div>
            </div>

          </div>

          {/* Historial de Ventas con Reimpresión de Tickets */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" />
              <span>Últimas Ventas Registradas (Auditoría & Reimpresión de Tickets)</span>
            </h3>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3">Fecha y Hora</th>
                    <th className="py-2.5 px-3">Cliente</th>
                    <th className="py-2.5 px-3">Prendas Vendidas</th>
                    <th className="py-2.5 px-3">Método</th>
                    <th className="py-2.5 px-3">Total</th>
                    <th className="py-2.5 px-3 text-right">Reimprimir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ventas.map((v) => {
                    const items = v.detalles || v.detalles_venta || [];
                    const totalPrendas = items.reduce((s, i) => s + i.cantidad, 0);

                    return (
                      <tr key={v.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-2.5 px-3 font-medium text-slate-800 whitespace-nowrap">
                          {formatDateTime(v.created_at)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-800">
                            {v.cliente_nombre || <span className="text-slate-400 italic">Consumidor Final</span>}
                          </div>
                          {v.cliente_telefono && (
                            <span className="text-[10px] text-slate-500">{v.cliente_telefono}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {items.length === 0 ? (
                            <span className="text-slate-400 italic text-[11px]">Venta general</span>
                          ) : (
                            <div className="space-y-0.5 max-w-[220px]">
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 mb-0.5">
                                {totalPrendas} {totalPrendas === 1 ? 'prenda' : 'prendas'}
                              </span>
                              {items.slice(0, 2).map((d, idx) => (
                                <div key={idx} className="text-[11px] text-slate-700 truncate" title={`${d.cantidad}x ${d.nombre_producto} (${d.talla})${d.descuento ? ` [Desc: -$${d.descuento}]` : ''}`}>
                                  <span className="font-bold text-slate-900">{d.cantidad}x</span> {d.nombre_producto}{' '}
                                  <span className="text-[10px] font-bold text-blue-600 bg-slate-100 px-1 py-0.2 rounded">
                                    {d.talla}
                                  </span>
                                  {d.descuento && d.descuento > 0 ? (
                                    <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 rounded ml-1">
                                      Desc
                                    </span>
                                  ) : null}
                                </div>
                              ))}
                              {items.length > 2 && (
                                <span className="text-[10px] text-slate-400 font-medium">
                                  +{items.length - 2} más...
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 uppercase font-semibold text-slate-600">
                          {v.metodo_pago}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">
                          {formatCurrency(v.total)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            onClick={() => {
                              setTicketParaReimprimir({
                                tipo: 'venta',
                                fecha: v.created_at,
                                clienteNombre: v.cliente_nombre || undefined,
                                clienteTelefono: v.cliente_telefono || undefined,
                                metodoPago: v.metodo_pago,
                                total: v.total,
                                montoRecibido: v.monto_recibido || v.total,
                                cambio: v.cambio || 0,
                                items: items.length > 0
                                  ? items.map((d) => ({
                                      nombre: d.nombre_producto,
                                      talla: d.talla,
                                      cantidad: d.cantidad,
                                      precioUnitario: d.precio_unitario,
                                      descuento: d.descuento || 0,
                                      subtotal: d.subtotal,
                                    }))
                                  : [{
                                      nombre: 'Venta de Mostrador',
                                      talla: 'General',
                                      cantidad: 1,
                                      precioUnitario: v.total,
                                      subtotal: v.total,
                                    }],
                              });
                            }}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Reimprimir en DigitalPOS"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* ========================================================= */}
      {/* 2. SUB-PESTAÑA: PRECIOS Y TALLAS (MODIFICACIÓN EN LÍNEA) */}
      {/* ========================================================= */}
      {activeSubTab === 'precios' && (
        <div className="space-y-4">
          
          <div className="flex flex-col sm:flex-row gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div className="sm:w-1/3">
              <select
                value={selectedColegioPrecios}
                onChange={(e) => setSelectedColegioPrecios(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="todos">Todos los Colegios</option>
                {colegios.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:w-2/3 relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Filtrar por nombre de prenda o talla..."
                value={searchPrecios}
                onChange={(e) => setSearchPrecios(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
              />
            </div>
          </div>

          <div className="space-y-3">
            {productos
              .filter((p) => {
                const matchesCol = selectedColegioPrecios === 'todos' || p.colegio_id === selectedColegioPrecios;
                const matchesText =
                  p.nombre.toLowerCase().includes(searchPrecios.toLowerCase()) ||
                  p.colegios?.nombre.toLowerCase().includes(searchPrecios.toLowerCase());
                return matchesCol && matchesText;
              })
              .map((prod) => (
                <div key={prod.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md">
                        {prod.colegios?.nombre || 'General'}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 mt-1">{prod.nombre}</h4>
                    </div>
                  </div>

                  {/* Tabla de Tallas con Edición de Precios */}
                  <div className="overflow-x-auto rounded-xl border border-slate-100 bg-slate-50">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                        <tr>
                          <th className="py-2 px-3">Talla</th>
                          <th className="py-2 px-3">Precio de Venta ($)</th>
                          <th className="py-2 px-3">Stock Actual</th>
                          <th className="py-2 px-3">Alerta Mínimo</th>
                          <th className="py-2 px-3 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {prod.variantes?.map((v) => {
                          const isEditing = editingVarianteId === v.id;
                          return (
                            <tr key={v.id} className="hover:bg-white transition-colors">
                              <td className="py-2 px-3 font-bold text-slate-800">{v.talla}</td>
                              <td className="py-2 px-3">
                                {isEditing ? (
                                  <input
                                    type="number"
                                    value={tempPrecio}
                                    onChange={(e) => setTempPrecio(e.target.value)}
                                    className="w-28 px-2 py-1 bg-white border-2 border-blue-500 rounded-lg text-xs font-bold"
                                    autoFocus
                                  />
                                ) : (
                                  <span className="font-bold text-slate-900">{formatCurrency(v.precio)}</span>
                                )}
                              </td>
                              <td className="py-2 px-3 font-semibold text-slate-700">{v.stock} disp.</td>
                              <td className="py-2 px-3">
                                {isEditing ? (
                                  <input
                                    type="number"
                                    value={tempStockMinimo}
                                    onChange={(e) => setTempStockMinimo(e.target.value)}
                                    className="w-16 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs"
                                  />
                                ) : (
                                  <span className="text-slate-500">{v.stock_minimo} unid.</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right">
                                {isEditing ? (
                                  <div className="flex items-center justify-end gap-1">
                                    <button
                                      onClick={() => handleGuardarPrecioVariante(v.id)}
                                      className="p-1.5 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                                      title="Guardar Precio"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      onClick={() => setEditingVarianteId(null)}
                                      className="p-1.5 bg-slate-200 text-slate-600 rounded-lg hover:bg-slate-300"
                                      title="Cancelar"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    onClick={() => {
                                      setEditingVarianteId(v.id);
                                      setTempPrecio(v.precio.toString());
                                      setTempStockMinimo(v.stock_minimo.toString());
                                    }}
                                    className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg font-bold flex items-center gap-1 ml-auto text-[11px]"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                    <span>Modificar Precio</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
          </div>

        </div>
      )}

      {/* ========================================================= */}
      {/* 3. SUB-PESTAÑA: COLEGIOS (CRUD COMPLETO)                  */}
      {/* ========================================================= */}
      {activeSubTab === 'colegios' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Instituciones Educativas & Colegios</h3>
              <p className="text-xs text-slate-500">Crea, edita o desactiva colegios del sistema.</p>
            </div>
            <button
              onClick={() => {
                setEditingColegio(null);
                setColegioNombre('');
                setColegioContacto('');
                setShowColegioModal(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-500/20 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>+ Nuevo Colegio</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {colegios.map((col) => {
              const prendasCount = productos.filter((p) => p.colegio_id === col.id).length;
              return (
                <div key={col.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="font-bold text-sm text-slate-900">{col.nombre}</h4>
                      {col.contacto && (
                        <p className="text-xs text-slate-500 mt-0.5">{col.contacto}</p>
                      )}
                    </div>
                    <button
                      onClick={() => handleToggleActivoColegio(col)}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        col.activo ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {col.activo ? 'Activo' : 'Inactivo'}
                    </button>
                  </div>

                  <div className="text-xs text-slate-600 pt-2 border-t border-slate-100 flex justify-between items-center">
                    <span>{prendasCount} {prendasCount === 1 ? 'prenda registrada' : 'prendas registradas'}</span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          setEditingColegio(col);
                          setColegioNombre(col.nombre);
                          setColegioContacto(col.contacto || '');
                          setShowColegioModal(true);
                        }}
                        className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"
                        title="Editar Colegio"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleEliminarColegio(col.id, col.nombre)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                        title="Eliminar Colegio"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 4. SUB-PESTAÑA: CATEGORÍAS (TIPOS DE UNIFORME)            */}
      {/* ========================================================= */}
      {activeSubTab === 'categorias' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Categorías & Tipos de Prendas</h3>
              <p className="text-xs text-slate-500">Organiza los tipos de uniformes (Diario, Deporte, Gala, Batas, Accesorios).</p>
            </div>
            <button
              onClick={() => {
                setEditingCategoria(null);
                setCategoriaNombre('');
                setCategoriaDesc('');
                setShowCategoriaModal(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-500/20 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>+ Nueva Categoría</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {categorias.map((cat) => {
              const count = productos.filter((p) => p.categoria_id === cat.id).length;
              return (
                <div key={cat.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between space-y-3">
                  <div>
                    <h4 className="font-bold text-sm text-slate-900">{cat.nombre}</h4>
                    {cat.descripcion && (
                      <p className="text-xs text-slate-500 mt-1">{cat.descripcion}</p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>{count} prendas</span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          setEditingCategoria(cat);
                          setCategoriaNombre(cat.nombre);
                          setCategoriaDesc(cat.descripcion || '');
                          setShowCategoriaModal(true);
                        }}
                        className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleEliminarCategoria(cat.id, cat.nombre)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 5. SUB-PESTAÑA: PERSONAL & PINs                           */}
      {/* ========================================================= */}
      {activeSubTab === 'usuarios' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Gestión de Personal & Claves PIN</h3>
              <p className="text-xs text-slate-500">Crea cajeros/vendedores y define sus PINs de acceso de 4 dígitos.</p>
            </div>
            <button
              onClick={() => {
                setEditingUsuario(null);
                setUsuarioNombre('');
                setUsuarioPin('');
                setUsuarioRol('vendedor');
                setShowUsuarioModal(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-500/20 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>+ Nuevo Usuario</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {usuarios.map((u) => (
              <div key={u.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700 font-bold">
                      {u.nombre.charAt(0)}
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-slate-900">{u.nombre}</h4>
                      <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                        u.rol === 'admin' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
                      }`}>
                        {u.rol}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-mono font-bold bg-slate-100 px-2 py-1 rounded-md text-slate-700">
                      PIN: {u.pin}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 flex justify-end gap-1">
                  <button
                    onClick={() => {
                      setEditingUsuario(u);
                      setUsuarioNombre(u.nombre);
                      setUsuarioPin(u.pin);
                      setUsuarioRol(u.rol);
                      setShowUsuarioModal(true);
                    }}
                    className="px-2.5 py-1 text-xs text-blue-600 hover:bg-blue-50 rounded-lg font-semibold flex items-center gap-1"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Cambiar PIN</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODALES ADMINISTRATIVOS                                   */}
      {/* ========================================================= */}

      {/* Modal Colegio */}
      {showColegioModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-1">
              {editingColegio ? 'Editar Colegio' : 'Nuevo Colegio'}
            </h3>
            <form onSubmit={handleGuardarColegio} className="space-y-3 mt-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Nombre:</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Colegio San José"
                  value={colegioNombre}
                  onChange={(e) => setColegioNombre(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Contacto / Dirección:</label>
                <input
                  type="text"
                  placeholder="Ej: Sede Centro, Tel: 310..."
                  value={colegioContacto}
                  onChange={(e) => setColegioContacto(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowColegioModal(false)}
                  className="flex-1 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Categoría */}
      {showCategoriaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-1">
              {editingCategoria ? 'Editar Tipo de Uniforme' : 'Nuevo Tipo de Uniforme'}
            </h3>
            <form onSubmit={handleGuardarCategoria} className="space-y-3 mt-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Nombre:</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Batas de Laboratorio, Calzado..."
                  value={categoriaNombre}
                  onChange={(e) => setCategoriaNombre(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Descripción (Opcional):</label>
                <input
                  type="text"
                  placeholder="Ej: Uso en talleres de química y física"
                  value={categoriaDesc}
                  onChange={(e) => setCategoriaDesc(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCategoriaModal(false)}
                  className="flex-1 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Usuario */}
      {showUsuarioModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-1">
              {editingUsuario ? 'Modificar Empleado / PIN' : 'Nuevo Usuario / Empleado'}
            </h3>
            <form onSubmit={handleGuardarUsuario} className="space-y-3 mt-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Nombre Completo:</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Camilo Vendedor"
                  value={usuarioNombre}
                  onChange={(e) => setUsuarioNombre(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">PIN de 4 Dígitos:</label>
                <input
                  type="text"
                  maxLength={4}
                  required
                  placeholder="Ej: 5678"
                  value={usuarioPin}
                  onChange={(e) => setUsuarioPin(e.target.value.replace(/\D/g, ''))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-center text-lg font-mono font-bold tracking-widest"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Rol / Permisos:</label>
                <select
                  value={usuarioRol}
                  onChange={(e) => setUsuarioRol(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                >
                  <option value="vendedor">Vendedor (Solo Mostrador / POS / Confección)</option>
                  <option value="admin">Administrador (Acceso Total & Precios)</option>
                </select>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUsuarioModal(false)}
                  className="flex-1 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Reimpresión de Ticket */}
      {ticketParaReimprimir && (
        <TicketImpresion
          data={ticketParaReimprimir}
          config={config}
          onClose={() => setTicketParaReimprimir(null)}
        />
      )}

    </div>
  );
};
