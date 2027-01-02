'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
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
  ShieldAlert,
  Download,
  Layers,
  Scale,
  Calculator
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
  ConfiguracionNegocio,
  AjusteVenta
} from '@/lib/types';
import { formatCurrency, formatDateTime, sortVariantes, formatNumeroVenta, getDesglosePagoVenta } from '@/lib/formatters';
import { exportToCsv } from '@/lib/exportCsv';
import { useAuth } from '@/lib/authContext';
import { TicketImpresion, TicketData } from './TicketImpresion';
import { BulkPriceEditor } from './BulkPriceEditor';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';
import { CosteoProductosModule } from './CosteoProductosModule';
import { FinanzasRentabilidadModule } from './FinanzasRentabilidadModule';

interface AdminModuleProps {
  config: ConfiguracionNegocio | null;
  onRefreshData?: () => void;
}

export const AdminModule: React.FC<AdminModuleProps> = ({ config, onRefreshData }) => {
  const { usuarios, reloadUsuarios, isAdmin } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState<'colegios' | 'categorias' | 'precios' | 'costeo' | 'finanzas' | 'reportes' | 'usuarios'>('reportes');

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
  const [tempCosto, setTempCosto] = useState('');
  const [tempStockMinimo, setTempStockMinimo] = useState('');
  const [fichasByVariante, setFichasByVariante] = useState<Map<string, number>>(new Map());

  // 4. Usuarios / Empleados
  const { currentUser } = useAuth();
  const [showUsuarioModal, setShowUsuarioModal] = useState(false);
  const [editingUsuario, setEditingUsuario] = useState<Usuario | null>(null);
  const [usuarioNombre, setUsuarioNombre] = useState('');
  const [usuarioUsername, setUsuarioUsername] = useState('');
  const [usuarioPassword, setUsuarioPassword] = useState('');
  const [usuarioEmail, setUsuarioEmail] = useState('');
  const [usuarioTelefono, setUsuarioTelefono] = useState('');
  const [usuarioDocumento, setUsuarioDocumento] = useState('');
  const [usuarioPin, setUsuarioPin] = useState('');
  const [usuarioRol, setUsuarioRol] = useState<'admin' | 'vendedor'>('vendedor');
  const [savingUsuario, setSavingUsuario] = useState(false);

  // 5. Reimpresión de tickets, Cambio Masivo de Precios y Rango de Reportes
  const [ticketParaReimprimir, setTicketParaReimprimir] = useState<TicketData | null>(null);
  const [showBulkPriceModal, setShowBulkPriceModal] = useState(false);
  const [rangoVentas, setRangoVentas] = useState<'mes' | 'trimestre' | 'anio' | 'todo'>('anio');

  const getDesdeVentasIso = () => {
    const now = new Date();
    if (rangoVentas === 'mes') {
      return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    }
    if (rangoVentas === 'trimestre') {
      const d = new Date(now);
      d.setMonth(d.getMonth() - 3);
      return d.toISOString();
    }
    if (rangoVentas === 'anio') {
      return new Date(now.getFullYear(), 0, 1).toISOString();
    }
    return null;
  };

  useEffect(() => {
    loadAllAdminData();
  }, [rangoVentas]);

  const loadAllAdminData = async (options?: { silent?: boolean }) => {
    const isSilent = options?.silent ?? false;
    if (!isSilent) {
      setLoading(true);
    }
    try {
      const desdeIso = getDesdeVentasIso();
      const buildVentasQuery = (withAjustes: boolean) => {
        let q = supabase
          .from('ventas')
          .select(withAjustes ? '*, detalles_venta(*), ajustes_venta(*)' : '*, detalles_venta(*)')
          .order('created_at', { ascending: false })
          .limit(5000);
        if (desdeIso) q = q.gte('created_at', desdeIso);
        return q;
      };

      const [colRes, catRes, prodRes, venResRaw, pedRes, ficRes] = await Promise.all([
        supabase.from('colegios').select('*').order('nombre'),
        supabase.from('categorias').select('*').order('nombre'),
        supabase.from('productos').select('*, colegios(*), categorias(*), variantes(*)').order('nombre'),
        buildVentasQuery(true),
        supabase.from('pedidos_confeccion').select('*'),
        supabase.from('fichas_tecnicas').select('variante_id, costo_variable_total'),
      ]);

      let venRes = venResRaw;
      if (venRes.error) {
        venRes = await buildVentasQuery(false);
      }

      if (colRes.data) setColegios(colRes.data);
      if (catRes.data) setCategorias(catRes.data);
      if (!ficRes.error && ficRes.data) {
        const fmap = new Map<string, number>();
        for (const f of ficRes.data as { variante_id: string; costo_variable_total: number }[]) {
          fmap.set(f.variante_id, Number(f.costo_variable_total) || 0);
        }
        setFichasByVariante(fmap);
      }
      if (prodRes.data) {
        const sorted = (prodRes.data as Producto[]).map((p) => ({
          ...p,
          variantes: sortVariantes(p.variantes),
        }));
        setProductos(sorted);
      }
      if (venRes.data) {
        const normalized = (venRes.data as any[]).map((v) => {
          const items: DetalleVenta[] = v.detalles_venta || v.detalles || [];
          const ajustes: AjusteVenta[] = v.ajustes_venta || [];
          return {
            ...v,
            detalles: items,
            detalles_venta: items,
            ajustes_venta: ajustes,
          };
        });
        setVentas(normalized);
      }
      if (pedRes.data) setPedidos(pedRes.data as PedidoConfeccion[]);
    } catch (err) {
      console.error('Error cargando datos de administración:', err);
    } finally {
      if (!isSilent) {
        setLoading(false);
      }
    }
  };

  // Refresco parcial y silencioso solo del catálogo y fichas (no re-descarga las 5.000 ventas)
  const refreshCatalogoAdmin = async () => {
    try {
      const [colRes, catRes, prodRes, ficRes] = await Promise.all([
        supabase.from('colegios').select('*').order('nombre'),
        supabase.from('categorias').select('*').order('nombre'),
        supabase.from('productos').select('*, colegios(*), categorias(*), variantes(*)').order('nombre'),
        supabase.from('fichas_tecnicas').select('variante_id, costo_variable_total'),
      ]);

      if (colRes.data) setColegios(colRes.data);
      if (catRes.data) setCategorias(catRes.data);
      if (!ficRes.error && ficRes.data) {
        const fmap = new Map<string, number>();
        for (const f of ficRes.data as { variante_id: string; costo_variable_total: number }[]) {
          fmap.set(f.variante_id, Number(f.costo_variable_total) || 0);
        }
        setFichasByVariante(fmap);
      }
      if (prodRes.data) {
        const sorted = (prodRes.data as Producto[]).map((p) => ({
          ...p,
          variantes: sortVariantes(p.variantes),
        }));
        setProductos(sorted);
      }
    } catch (err) {
      console.error('Error refrescando catálogo admin:', err);
    }
  };

  // ==========================================
  // LOGICA DE COLEGIOS
  // ==========================================
  const handleGuardarColegio = async (e: React.FormEvent) => {
    e.preventDefault();
    const nuevoNombre = colegioNombre.trim();
    if (!nuevoNombre) return;

    // Doble confirmación únicamente si se cambia el nombre de un colegio existente
    if (editingColegio && nuevoNombre !== editingColegio.nombre) {
      const primeraConf = confirm(
        `Vas a cambiar el nombre del colegio:\n"${editingColegio.nombre}" → "${nuevoNombre}"\n\n¿Deseas continuar?`
      );
      if (!primeraConf) return;

      const segundaConf = confirm(
        `DOBLE CONFIRMACIÓN: Este cambio actualizará el nombre del colegio en todo el inventario y catálogo.\n\n¿Confirmas renombrar a "${nuevoNombre}"?`
      );
      if (!segundaConf) return;
    }

    try {
      if (editingColegio) {
        const { error } = await supabase
          .from('colegios')
          .update({
            nombre: nuevoNombre,
            contacto: colegioContacto.trim() || null,
          })
          .eq('id', editingColegio.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('colegios').insert({
          nombre: nuevoNombre,
          contacto: colegioContacto.trim() || null,
          activo: true,
        });
        if (error) throw error;
      }

      setShowColegioModal(false);
      setEditingColegio(null);
      setColegioNombre('');
      setColegioContacto('');
      await refreshCatalogoAdmin();
    } catch (err: any) {
      if (err?.message?.includes('Failed to fetch') || err?.message?.includes('fetch failed')) {
        alert(
          '⚠️ No se pudo conectar con la base de datos de Supabase (Failed to fetch).\n\n' +
          'Verifica tu conexión a internet o revisa en tu panel de Supabase que el proyecto no esté en pausa.'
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
      await refreshCatalogoAdmin();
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
      await refreshCatalogoAdmin();
    } catch (err: any) {
      alert('Error guardando categoría: ' + err.message);
    }
  };

  const handleEliminarCategoria = async (id: string, nombre: string) => {
    if (!confirm(`¿Estás seguro de eliminar la categoría "${nombre}"?`)) return;
    try {
      const { error } = await supabase.from('categorias').delete().eq('id', id);
      if (error) throw error;
      await refreshCatalogoAdmin();
    } catch (err: any) {
      alert('Error eliminando categoría: ' + err.message);
    }
  };

  // ==========================================
  // LOGICA DE EDICION DE PRECIOS Y TALLAS
  // ==========================================
  const handleGuardarPrecioVariante = async (varianteId: string, tipoOrigen?: string | null) => {
    const numPrecio = parseFloat(tempPrecio);
    const numCosto = parseFloat(tempCosto);
    const numMin = parseInt(tempStockMinimo);

    if (isNaN(numPrecio) || numPrecio < 0) {
      alert('Ingresa un precio válido.');
      return;
    }

    const prodMatch = productos.find((p) => p.variantes?.some((v) => v.id === varianteId));
    const tieneLotesOStock = (prodMatch?.variantes?.find((v) => v.id === varianteId)?.stock || 0) > 0;
    const tieneBom = tipoOrigen !== 'reventa' && fichasByVariante.has(varianteId);
    const costoLimpio = isNaN(numCosto) || numCosto < 0 ? 0 : numCosto;

    try {
      const updatePayload: any = {
        precio: numPrecio,
        stock_minimo: isNaN(numMin) ? 2 : numMin,
      };
      // Si la talla tiene stock en bodega o Ficha Técnica (BOM), el costo real en bodega se gestiona por lotes
      if (!tieneLotesOStock && !tieneBom) {
        updatePayload.costo_unitario = costoLimpio;
      }

      let { error } = await supabase
        .from('variantes')
        .update(updatePayload)
        .eq('id', varianteId);

      if (error && (error.message?.includes('costo_unitario') || error.code === 'PGRST204')) {
        delete updatePayload.costo_unitario;
        const retry = await supabase.from('variantes').update(updatePayload).eq('id', varianteId);
        error = retry.error;
      }

      if (error) throw error;

      setProductos((prev) =>
        prev.map((prod) => ({
          ...prod,
          variantes: sortVariantes(
            prod.variantes?.map((v) =>
              v.id === varianteId
                ? {
                    ...v,
                    precio: numPrecio,
                    costo_unitario: !tieneLotesOStock && !tieneBom ? costoLimpio : v.costo_unitario,
                    stock_minimo: numMin || 2,
                  }
                : v
            )
          ),
        }))
      );
      setEditingVarianteId(null);
    } catch (err: any) {
      alert('Error actualizando precio: ' + err.message);
    }
  };

  // ==========================================
  // LOGICA DE USUARIOS Y ROLES (REGISTRO INTERNO)
  // ==========================================
  const handleGuardarUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usuarioNombre.trim() || !usuarioUsername.trim()) {
      alert('El nombre completo y el usuario de acceso son obligatorios.');
      return;
    }
    if (!editingUsuario && usuarioPassword.length < 6) {
      alert('La contraseña inicial debe tener al menos 6 caracteres.');
      return;
    }
    if (editingUsuario && usuarioPassword.length > 0 && usuarioPassword.length < 6) {
      alert('Si vas a cambiar la contraseña, debe tener al menos 6 caracteres.');
      return;
    }
    if (!editingUsuario && usuarioRol === 'admin') {
      if (!/^\d{4}$/.test(usuarioPin)) {
        alert('Los Administradores requieren un PIN exprés explícito de 4 dígitos numéricos.');
        return;
      }
      if (usuarioPin === '0000') {
        alert('Por seguridad, el PIN de Administrador no puede ser 0000.');
        return;
      }
    } else if (usuarioPin && !/^\d{4}$/.test(usuarioPin)) {
      alert('El PIN rápido debe contener exactamente 4 dígitos numéricos.');
      return;
    }

    setSavingUsuario(true);
    try {
      const payload: Record<string, any> = {
        nombre: usuarioNombre.trim(),
        username: usuarioUsername.trim().toLowerCase(),
        rol: usuarioRol,
        email: usuarioEmail.trim() || null,
        telefono: usuarioTelefono.trim() || null,
        documento: usuarioDocumento.trim() || null,
      };

      if (usuarioPin.trim().length > 0) {
        payload.pin = usuarioPin.trim();
      }

      if (usuarioPassword.length > 0) {
        payload.password = usuarioPassword;
      }

      const method = editingUsuario ? 'PATCH' : 'POST';
      if (editingUsuario) payload.id = editingUsuario.id;

      const res = await fetch('/api/usuarios', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Error guardando empleado.');
      }

      setShowUsuarioModal(false);
      setEditingUsuario(null);
      setUsuarioNombre('');
      setUsuarioUsername('');
      setUsuarioPassword('');
      setUsuarioEmail('');
      setUsuarioTelefono('');
      setUsuarioDocumento('');
      setUsuarioPin('');
      await reloadUsuarios();
    } catch (err: any) {
      alert('Error guardando usuario: ' + err.message);
    } finally {
      setSavingUsuario(false);
    }
  };

  const handleToggleUsuarioActivo = async (u: Usuario) => {
    try {
      const res = await fetch('/api/usuarios', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: u.id, activo: !u.activo }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo cambiar el estado');
      await reloadUsuarios();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // ==========================================
  // CALCULOS PARA EL DASHBOARD FINANCIERO
  // ==========================================
  const ventasValidas = ventas.filter((v) => v.estado !== 'anulada');
  const getVentaAdminNeto = (v: Venta) => {
    const base = getDesglosePagoVenta(v);
    const ajustes = v.ajustes_venta || [];
    const deltaEf = ajustes
      .filter((a) => a.metodo_pago === 'efectivo')
      .reduce((acc, a) => acc + (Number(a.diferencia_monto) || 0), 0);
    const deltaTr = ajustes
      .filter((a) => a.metodo_pago === 'transferencia')
      .reduce((acc, a) => acc + (Number(a.diferencia_monto) || 0), 0);
    const efectivo = base.efectivo + deltaEf;
    const transferencia = base.transferencia + deltaTr;
    return { efectivo, transferencia, total: efectivo + transferencia };
  };

  const totalVentasEfectivo = ventasValidas.reduce(
    (acc, v) => acc + getVentaAdminNeto(v).efectivo,
    0
  );
  const totalVentasTransferencia = ventasValidas.reduce(
    (acc, v) => acc + getVentaAdminNeto(v).transferencia,
    0
  );
  const totalVentasHistorico = totalVentasEfectivo + totalVentasTransferencia;

  // Excluir productos archivados (activo === false) de valorización y conteo de bodega
  const productosActivos = productos.filter((p) => p.activo !== false);

  // Valor total del inventario en pesos a precio de venta (vitrina)
  const valorizacionInventario = productosActivos.reduce((acc, prod) => {
    const sub = prod.variantes?.reduce((s, v) => s + v.precio * v.stock, 0) || 0;
    return acc + sub;
  }, 0);

  // Capital real invertido en bodega según costo unitario registrado
  const valorizacionCosto = productosActivos.reduce((acc, prod) => {
    const sub = prod.variantes?.reduce((s, v) => s + (Number(v.costo_unitario) || 0) * v.stock, 0) || 0;
    return acc + sub;
  }, 0);

  const variantesSinCosto = productosActivos.reduce((acc, prod) => {
    return acc + (prod.variantes?.filter((v) => !v.costo_unitario || Number(v.costo_unitario) <= 0).length || 0);
  }, 0);

  // Total de prendas físicas en bodega
  const totalPrendasFisicas = productosActivos.reduce((acc, prod) => {
    const sub = prod.variantes?.reduce((s, v) => s + v.stock, 0) || 0;
    return acc + sub;
  }, 0);

  // Cartera por cobrar de pedidos de confección (incluye entregados con saldo pendiente; solo excluye anulados)
  const totalCarteraPorCobrar = pedidos
    .filter((p) => p.estado !== 'anulado' && p.saldo_pendiente > 0)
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
          <Link
            href="/costos"
            className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold transition-colors"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Abrir Dashboard de Costos →</span>
          </Link>
        </div>

        {/* Pestañas de Navegación Interna */}
        <div className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-2xl border border-slate-700/80 overflow-x-auto">
          {[
            { id: 'reportes', label: 'Métricas', icon: TrendingUp },
            { id: 'costeo', label: 'Fichas & Insumos', icon: Layers },
            { id: 'finanzas', label: 'Gastos & Equilibrio', icon: Scale },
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
          {/* Selector de Rango de Ventas y Exportación */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-slate-600 mr-1">Alcance de ventas:</span>
              {[
                { id: 'mes', label: 'Este Mes' },
                { id: 'trimestre', label: 'Últimos 3 Meses' },
                { id: 'anio', label: 'Año Actual' },
                { id: 'todo', label: 'Histórico (hasta 5.000)' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRangoVentas(opt.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    rangoVentas === opt.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  `reporte_ventas_admin_${new Date().toISOString().slice(0, 10)}`,
                  ['Numero', 'Fecha', 'Cliente', 'Vendedor', 'Metodo', 'Efectivo Neto', 'Transferencia Neta', 'Neto Total', 'Estado'],
                  ventas.map((v) => {
                    const n = v.estado === 'anulada' ? { efectivo: 0, transferencia: 0, total: 0 } : getVentaAdminNeto(v);
                    return [
                      formatNumeroVenta(v.numero_venta, v.id),
                      formatDateTime(v.created_at),
                      v.cliente_nombre || 'Consumidor Final',
                      v.vendedor_nombre || '',
                      v.metodo_pago,
                      n.efectivo,
                      n.transferencia,
                      n.total,
                      v.estado || 'completada',
                    ];
                  })
                )
              }
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar Ventas (CSV)</span>
            </button>
          </div>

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
                Inventario (Vitrina vs Costo)
              </span>
              <div className="text-2xl font-black text-emerald-800">
                {formatCurrency(valorizacionInventario)}
              </div>
              <p className="text-[11px] text-emerald-600 font-semibold">
                {totalPrendasFisicas} prendas en stock
              </p>
              <div className="pt-1 border-t border-slate-100 text-[11px] flex justify-between text-slate-600">
                <span>Costo registrado:</span>
                <span className="font-bold text-slate-900">{formatCurrency(valorizacionCosto)}</span>
              </div>
              {variantesSinCosto > 0 && (
                <p className="text-[10px] text-amber-600">
                  {variantesSinCosto} tallas aún sin costo asignado
                </p>
              )}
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

          {/* Panel Avanzado de Rentabilidad, Descuentos, Vendedores y Rotación */}
          <AdminAnalyticsPanel productos={productos} ventas={ventas} rangoCargado={rangoVentas} />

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
                          <div>{formatDateTime(v.created_at)}</div>
                          {v.vendedor_nombre && (
                            <span className="text-[10px] font-semibold text-blue-600 block">
                              Vendedor: {v.vendedor_nombre}
                            </span>
                          )}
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
                          <div>{formatCurrency(v.estado === 'anulada' ? v.total : getVentaAdminNeto(v).total)}</div>
                          <span className="text-[10px] font-semibold text-blue-600">
                            {formatNumeroVenta(v.numero_venta, v.id)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            onClick={() => {
                              const desglose = getDesglosePagoVenta(v);
                              setTicketParaReimprimir({
                                tipo: 'venta',
                                ventaId: v.id,
                                numeroVenta: v.numero_venta,
                                fecha: v.created_at,
                                clienteNombre: v.cliente_nombre || undefined,
                                clienteTelefono: v.cliente_telefono || undefined,
                                vendedorNombre: v.vendedor_nombre || undefined,
                                metodoPago: v.metodo_pago,
                                total: v.total,
                                montoRecibido: v.monto_recibido || v.total,
                                montoEfectivo: v.monto_efectivo ?? desglose.efectivo,
                                montoTransferencia: v.monto_transferencia ?? desglose.transferencia,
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
          {/* Banner Cambio Masivo por Grupos */}
          <div className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-4 rounded-2xl shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <DollarSign className="w-4 h-4 text-emerald-300" />
                <span>¿Aumento o ajuste general de precios?</span>
              </h3>
              <p className="text-xs text-blue-100 mt-0.5">
                Aplica aumentos, disminuciones o precios fijos por colegio, categoría o tallas con vista previa.
              </p>
            </div>
            <button
              onClick={() => setShowBulkPriceModal(true)}
              className="px-4 py-2.5 bg-white text-blue-700 hover:bg-blue-50 font-bold text-xs rounded-xl shadow-sm transition-colors whitespace-nowrap self-start sm:self-auto"
            >
              Cambio Masivo por Grupos →
            </button>
          </div>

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
            {productosActivos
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
                          <th className="py-2 px-3">Costo Bodega (Histórico)</th>
                          <th className="py-2 px-3">Costo Ficha (Próximo lote)</th>
                          <th className="py-2 px-3">Stock Actual</th>
                          <th className="py-2 px-3">Alerta Mínimo</th>
                          <th className="py-2 px-3 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {prod.variantes?.map((v) => {
                          const isEditing = editingVarianteId === v.id;
                          const esReventa = prod.tipo_origen === 'reventa';
                          const tieneBom = !esReventa && fichasByVariante.has(v.id);
                          const costoBodega = Number(v.costo_unitario) || 0;
                          const costoFicha = tieneBom ? (fichasByVariante.get(v.id) ?? 0) : 0;
                          const costoDifiere = tieneBom && costoBodega > 0 && Math.abs(costoFicha - costoBodega) > 1;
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
                              <td className="py-2 px-3">
                                {isEditing ? (
                                  tieneBom || v.stock > 0 ? (
                                    <div
                                      title="El costo real en bodega lo gobiernan los lotes históricos (FIFO)."
                                      className={`inline-flex items-center gap-1 px-2 py-1 border rounded-lg text-[11px] font-bold ${
                                        costoBodega > 0
                                          ? 'bg-slate-100 border-slate-200 text-slate-700'
                                          : 'bg-amber-50 border-amber-300 text-amber-800'
                                      }`}
                                    >
                                      <span>
                                        {costoBodega > 0
                                          ? formatCurrency(costoBodega)
                                          : v.stock > 0
                                            ? 'Sin costo ($0)'
                                            : 'Sin stock / Sin costo'}
                                      </span>
                                    </div>
                                  ) : (
                                    <input
                                      type="number"
                                      min="0"
                                      value={tempCosto}
                                      onChange={(e) => setTempCosto(e.target.value)}
                                      className="w-24 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-semibold"
                                    />
                                  )
                                ) : costoBodega > 0 ? (
                                  <span className="text-slate-800 font-semibold">
                                    {formatCurrency(costoBodega)}
                                  </span>
                                ) : v.stock > 0 ? (
                                  <span className="inline-block px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300 font-bold text-[10px]">
                                    Sin costo ($0)
                                  </span>
                                ) : (
                                  <span className="text-slate-400 italic text-[11px]">
                                    Sin stock / Sin costo
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                {esReventa ? (
                                  <span className="text-slate-400 italic text-[11px]">N/A (Reventa)</span>
                                ) : tieneBom && costoFicha > 0 ? (
                                  <div className="inline-flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className={`font-semibold ${
                                        costoDifiere ? 'text-amber-800' : 'text-indigo-800'
                                      }`}
                                    >
                                      {formatCurrency(costoFicha)}
                                    </span>
                                    <span
                                      title="Costo de reposición según la Ficha Técnica vigente (aplica al próximo lote)"
                                      className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${
                                        costoDifiere
                                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                                          : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                      }`}
                                    >
                                      BOM
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-400 italic text-[11px]">Sin ficha</span>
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
                                      onClick={() => handleGuardarPrecioVariante(v.id, prod.tipo_origen)}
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
                                      setTempCosto((Number(v.costo_unitario) || 0).toString());
                                      setTempStockMinimo(v.stock_minimo.toString());
                                    }}
                                    className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg font-bold flex items-center gap-1 ml-auto text-[11px]"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                    <span>Modificar</span>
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
      {/* 5. SUB-PESTAÑA: PERSONAL & CREDENCIALES                   */}
      {/* ========================================================= */}
      {activeSubTab === 'usuarios' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Registro Interno de Personal & Credenciales</h3>
              <p className="text-xs text-slate-500">
                Crea cuentas de empleados con usuario, contraseña, rol y PIN rápido para autorizaciones.
              </p>
            </div>
            <button
              onClick={() => {
                setEditingUsuario(null);
                setUsuarioNombre('');
                setUsuarioUsername('');
                setUsuarioPassword('');
                setUsuarioEmail('');
                setUsuarioTelefono('');
                setUsuarioDocumento('');
                setUsuarioPin('');
                setUsuarioRol('vendedor');
                setShowUsuarioModal(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-500/20 flex items-center gap-1.5 self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>Registrar Empleado</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {usuarios.map((u) => (
              <div
                key={u.id}
                className={`bg-white p-5 rounded-2xl border shadow-sm space-y-3 transition-opacity ${
                  u.activo ? 'border-slate-200' : 'border-rose-200 bg-rose-50/30 opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold shrink-0 ${
                        u.rol === 'admin'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {u.nombre.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-slate-900 truncate">{u.nombre}</h4>
                      <p className="text-[11px] font-mono text-slate-500 truncate">
                        @{u.username || 'sin-usuario'}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span
                          className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                            u.rol === 'admin' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {u.rol}
                        </span>
                        {!u.activo && (
                          <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full uppercase bg-rose-100 text-rose-700">
                            Inactivo
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {u.rol === 'admin' && (
                    <span className="text-[10px] font-mono font-bold bg-slate-100 px-2 py-1 rounded-md text-slate-700 shrink-0">
                      PIN: ••••
                    </span>
                  )}
                </div>

                {(u.email || u.telefono || u.documento) && (
                  <div className="text-[11px] text-slate-500 space-y-0.5 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    {u.telefono && <p>📞 {u.telefono}</p>}
                    {u.email && <p className="truncate">✉️ {u.email}</p>}
                    {u.documento && <p>🪪 CC: {u.documento}</p>}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 flex justify-between items-center gap-1">
                  {u.id !== currentUser?.id ? (
                    <button
                      onClick={() => handleToggleUsuarioActivo(u)}
                      className={`px-2.5 py-1 text-xs rounded-lg font-semibold ${
                        u.activo
                          ? 'text-rose-600 hover:bg-rose-50'
                          : 'text-emerald-600 hover:bg-emerald-50'
                      }`}
                    >
                      {u.activo ? 'Desactivar' : 'Reactivar'}
                    </button>
                  ) : (
                    <span className="text-[10px] font-bold text-blue-600">Sesión actual</span>
                  )}

                  <button
                    onClick={() => {
                      setEditingUsuario(u);
                      setUsuarioNombre(u.nombre);
                      setUsuarioUsername(u.username || '');
                      setUsuarioPassword('');
                      setUsuarioEmail(u.email || '');
                      setUsuarioTelefono(u.telefono || '');
                      setUsuarioDocumento(u.documento || '');
                      setUsuarioPin('');
                      setUsuarioRol(u.rol);
                      setShowUsuarioModal(true);
                    }}
                    className="px-2.5 py-1 text-xs text-blue-600 hover:bg-blue-50 rounded-lg font-semibold flex items-center gap-1"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Editar / Clave</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 6. SUB-PESTAÑA: FICHAS TÉCNICAS (BOM) & INSUMOS           */}
      {/* ========================================================= */}
      {activeSubTab === 'costeo' && (
        <CosteoProductosModule
          productos={productos}
          colegios={colegios}
          onRefreshData={() => {
            refreshCatalogoAdmin();
          }}
        />
      )}

      {/* ========================================================= */}
      {/* 7. SUB-PESTAÑA: GASTOS FIJOS, EQUILIBRIO & ESTACIONALIDAD */}
      {/* ========================================================= */}
      {activeSubTab === 'finanzas' && (
        <FinanzasRentabilidadModule productos={productos} />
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

      {/* Modal Usuario / Registro Interno de Empleado */}
      {showUsuarioModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 my-auto">
            <h3 className="text-base font-bold text-slate-900 mb-1">
              {editingUsuario ? 'Editar Empleado & Credenciales' : 'Registrar Nuevo Empleado'}
            </h3>
            <p className="text-xs text-slate-500">
              {editingUsuario
                ? 'Actualiza los datos, rol o asigna una nueva contraseña.'
                : 'Solo el Administrador puede crear accesos internos para el equipo.'}
            </p>

            <form onSubmit={handleGuardarUsuario} className="space-y-3 mt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Nombre Completo *:
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Laura Gómez"
                    value={usuarioNombre}
                    onChange={(e) => setUsuarioNombre(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Usuario de Login *:
                  </label>
                  <input
                    type="text"
                    required
                    autoCapitalize="none"
                    placeholder="Ej: laura"
                    value={usuarioUsername}
                    onChange={(e) => setUsuarioUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {editingUsuario ? 'Nueva Contraseña (opcional):' : 'Contraseña Inicial *:'}
                  </label>
                  <input
                    type="password"
                    required={!editingUsuario}
                    minLength={6}
                    placeholder={editingUsuario ? 'Dejar vacío para no cambiar' : 'Mín. 6 caracteres'}
                    value={usuarioPassword}
                    onChange={(e) => setUsuarioPassword(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Rol / Permisos *:
                  </label>
                  <select
                    value={usuarioRol}
                    onChange={(e) => setUsuarioRol(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  >
                    <option value="vendedor">Vendedor (Mostrador / Su Caja / Confección)</option>
                    <option value="admin">Administrador (Acceso Total & Precios)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Correo (opcional):
                  </label>
                  <input
                    type="email"
                    placeholder="empleado@correo.com"
                    value={usuarioEmail}
                    onChange={(e) => setUsuarioEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Teléfono / WhatsApp (opc.):
                  </label>
                  <input
                    type="tel"
                    placeholder="Ej: 3001234567"
                    value={usuarioTelefono}
                    onChange={(e) => setUsuarioTelefono(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Cédula / Documento (opc.):
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: 1144..."
                    value={usuarioDocumento}
                    onChange={(e) => setUsuarioDocumento(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {usuarioRol === 'admin'
                      ? 'PIN Exprés (4 dígitos, obligatorio):'
                      : 'PIN Exprés (4 dígitos, opc.):'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required={!editingUsuario && usuarioRol === 'admin'}
                    placeholder={
                      editingUsuario
                        ? 'Vacío = mantener'
                        : usuarioRol === 'admin'
                          ? '4 dígitos (no 0000)'
                          : 'Opcional'
                    }
                    value={usuarioPin}
                    onChange={(e) => setUsuarioPin(e.target.value.replace(/\D/g, ''))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-center text-sm font-mono font-bold tracking-widest"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowUsuarioModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingUsuario}
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 disabled:opacity-60"
                >
                  {savingUsuario ? 'Guardando...' : 'Guardar Empleado'}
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

      {/* Modal de Cambio Masivo de Precios por Grupos (Valor Fijo) */}
      <BulkPriceEditor
        isOpen={showBulkPriceModal}
        onClose={() => setShowBulkPriceModal(false)}
        colegios={colegios}
        categorias={categorias}
        productos={productos}
        onSuccess={() => {
          refreshCatalogoAdmin();
        }}
      />

    </div>
  );
};
