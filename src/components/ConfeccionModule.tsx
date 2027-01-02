'use client';

import React, { useState, useEffect } from 'react';
import {
  Scissors,
  Plus,
  Search,
  Calendar,
  DollarSign,
  Phone,
  User,
  Clock,
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  Printer,
  ChevronRight,
  School,
  Ban,
  Users,
  Lock,
  ShieldAlert
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { PedidoConfeccion, Abono, Colegio, SesionCaja, ConfiguracionNegocio, Cliente } from '@/lib/types';
import { formatCurrency, formatDate, formatDateTime, generateWhatsAppLink } from '@/lib/formatters';
import { loadClientesDirectory, upsertClienteRecord } from '@/lib/clientesHelper';
import { useAuth } from '@/lib/authContext';
import { TicketImpresion, TicketData } from './TicketImpresion';
import { PinLoginModal } from './PinLoginModal';

interface ConfeccionModuleProps {
  sesionActiva: SesionCaja | null;
  config: ConfiguracionNegocio | null;
}

export const ConfeccionModule: React.FC<ConfeccionModuleProps> = ({
  sesionActiva,
  config
}) => {
  const { currentUser, isAdmin } = useAuth();
  const [pedidos, setPedidos] = useState<PedidoConfeccion[]>([]);
  const [colegios, setColegios] = useState<Colegio[]>([]);
  const [clientesList, setClientesList] = useState<Cliente[]>([]);
  const [showClienteSuggestions, setShowClienteSuggestions] = useState(false);
  const [filterEstado, setFilterEstado] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Modal Nuevo Pedido
  const [showNuevoPedidoModal, setShowNuevoPedidoModal] = useState(false);
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [colegioId, setColegioId] = useState('');
  const [descripcionPrenda, setDescripcionPrenda] = useState('');
  const [tallaOMedidas, setTallaOMedidas] = useState('');
  const [total, setTotal] = useState('');
  const [costoEstimado, setCostoEstimado] = useState('');
  const [abonoInicial, setAbonoInicial] = useState('');
  const [metodoPagoAbono, setMetodoPagoAbono] = useState<'efectivo' | 'transferencia'>('efectivo');
  const [fechaEntrega, setFechaEntrega] = useState('');
  const [notas, setNotas] = useState('');
  const [savingPedido, setSavingPedido] = useState(false);

  // Anulación de Pedido
  const [pedidoParaAnular, setPedidoParaAnular] = useState<PedidoConfeccion | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [metodoDevolucionAnulacion, setMetodoDevolucionAnulacion] = useState<'ninguno' | 'efectivo' | 'transferencia'>('efectivo');
  const [showPinAnularModal, setShowPinAnularModal] = useState(false);
  const [authorizedAdminName, setAuthorizedAdminName] = useState<string | null>(null);
  const [anulandoPedido, setAnulandoPedido] = useState(false);

  // Modal Registrar Abono adicional
  const [selectedPedidoForAbono, setSelectedPedidoForAbono] = useState<PedidoConfeccion | null>(null);
  const [montoAbono, setMontoAbono] = useState('');
  const [metodoPagoAbonoExtra, setMetodoPagoAbonoExtra] = useState<'efectivo' | 'transferencia'>('efectivo');
  const [savingAbono, setSavingAbono] = useState(false);

  // Ticket para imprimir
  const [ticketParaImprimir, setTicketParaImprimir] = useState<TicketData | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    loadPedidos();
    loadColegios();
    loadClientesDirectory().then(setClientesList);
  }, [isAdmin]);

  const loadColegios = async () => {
    const { data } = await supabase.from('colegios').select('*').order('nombre');
    if (data) setColegios(data);
  };

  const loadPedidos = async (options?: { silent?: boolean }) => {
    const isSilent = options?.silent ?? false;
    if (!isSilent) {
      setLoading(true);
    }
    try {
      const { data, error } = await supabase
        .from('pedidos_confeccion')
        .select(`
          *,
          colegios (*),
          abonos (*)
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (data) setPedidos(data as PedidoConfeccion[]);
    } catch (err) {
      console.error('Error cargando pedidos:', err);
    } finally {
      if (!isSilent) {
        setLoading(false);
      }
    }
  };

  // Guardar nuevo pedido
  const handleCrearPedido = async (e: React.FormEvent) => {
    e.preventDefault();
    const numTotal = parseFloat(total) || 0;
    const numAbono = parseFloat(abonoInicial) || 0;

    if (!clienteNombre.trim() || !descripcionPrenda.trim() || numTotal <= 0) {
      alert('Por favor completa el nombre del cliente, descripción y valor total.');
      return;
    }

    if (numAbono > numTotal) {
      alert('El abono no puede superar el valor total del pedido.');
      return;
    }

    if (numAbono > 0 && metodoPagoAbono === 'efectivo' && !sesionActiva) {
      alert('Debes tener un turno de caja abierto en Turno Caja para recibir un abono en efectivo (o selecciona Transferencia).');
      return;
    }

    setSavingPedido(true);
    try {
      const saldo = numTotal - numAbono;
      const numCosto = isAdmin ? parseFloat(costoEstimado) || 0 : 0;

      // 1. Crear pedido
      const pedidoPayload: any = {
        cliente_nombre: clienteNombre.trim(),
        cliente_telefono: clienteTelefono.trim(),
        colegio_id: colegioId || null,
        descripcion_prenda: descripcionPrenda.trim(),
        talla_o_medidas: tallaOMedidas.trim() || 'Estándar',
        total: numTotal,
        costo_estimado: numCosto,
        saldo_pendiente: saldo,
        fecha_entrega_estimada: fechaEntrega || null,
        estado: 'pendiente',
        notas: notas.trim() || null,
      };

      let { data: pedidoData, error: pedidoError } = await supabase
        .from('pedidos_confeccion')
        .insert(pedidoPayload)
        .select(`*, colegios (*)`)
        .single();

      if (pedidoError && (pedidoError.message?.includes('costo_estimado') || pedidoError.code === 'PGRST204')) {
        delete pedidoPayload.costo_estimado;
        const retry = await supabase
          .from('pedidos_confeccion')
          .insert(pedidoPayload)
          .select(`*, colegios (*)`)
          .single();
        pedidoData = retry.data;
        pedidoError = retry.error;
      }

      if (pedidoError) throw pedidoError;

      // 2. Si hubo abono inicial, registrarlo (si falla, restaurar saldo_pendiente al total)
      let saldoTicket = saldo;
      if (numAbono > 0) {
        const { error: abonoError } = await supabase.from('abonos').insert({
          pedido_id: pedidoData.id,
          sesion_caja_id: sesionActiva ? sesionActiva.id : null,
          monto: numAbono,
          metodo_pago: metodoPagoAbono,
        });
        if (abonoError) {
          await supabase
            .from('pedidos_confeccion')
            .update({ saldo_pendiente: numTotal })
            .eq('id', pedidoData.id);
          saldoTicket = numTotal;
          throw new Error(
            'El pedido fue creado pero falló el registro del abono inicial (saldo restaurado al total): ' +
              abonoError.message
          );
        }
      }

      upsertClienteRecord(clienteNombre, clienteTelefono).then(() =>
        loadClientesDirectory().then(setClientesList)
      );

      // 3. Generar Ticket de Pedido
      setTicketParaImprimir({
        tipo: 'pedido',
        fecha: new Date().toISOString(),
        clienteNombre: clienteNombre.trim(),
        clienteTelefono: clienteTelefono.trim(),
        colegio: pedidoData.colegios?.nombre || undefined,
        descripcionPrenda: descripcionPrenda.trim(),
        tallaOMedidas: tallaOMedidas.trim() || 'Estándar',
        total: numTotal,
        abonoRecibido: numAbono,
        saldoPendiente: saldoTicket,
        fechaEntrega: fechaEntrega || undefined,
        notas: notas.trim() || undefined,
      });

      // Limpiar y recargar
      setShowNuevoPedidoModal(false);
      setClienteNombre('');
      setClienteTelefono('');
      setDescripcionPrenda('');
      setTallaOMedidas('');
      setTotal('');
      setCostoEstimado('');
      setAbonoInicial('');
      setFechaEntrega('');
      setNotas('');
      loadPedidos({ silent: true });
    } catch (err: any) {
      alert('Error creando pedido: ' + err.message);
    } finally {
      setSavingPedido(false);
    }
  };

  // Registrar abono a pedido existente
  const handleRegistrarAbono = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPedidoForAbono) return;
    const numAbono = parseFloat(montoAbono) || 0;

    if (numAbono <= 0) {
      alert('Ingresa un monto de abono válido.');
      return;
    }

    if (numAbono > selectedPedidoForAbono.saldo_pendiente) {
      alert(`El abono no puede ser mayor al saldo pendiente (${formatCurrency(selectedPedidoForAbono.saldo_pendiente)}).`);
      return;
    }

    if (metodoPagoAbonoExtra === 'efectivo' && !sesionActiva) {
      alert('Debes tener un turno de caja abierto en Turno Caja para recibir un abono en efectivo (o selecciona Transferencia).');
      return;
    }

    setSavingAbono(true);
    try {
      // 1. Re-consultar saldo y estado frescos en BD para evitar doble abono o desfase
      const { data: freshPedido, error: freshErr } = await supabase
        .from('pedidos_confeccion')
        .select('id, saldo_pendiente, estado')
        .eq('id', selectedPedidoForAbono.id)
        .single();
      if (freshErr || !freshPedido) {
        throw new Error('No se pudo verificar el estado actual del pedido.');
      }
      if (freshPedido.estado === 'anulado') {
        alert('Este pedido ya fue anulado.');
        setSelectedPedidoForAbono(null);
        await loadPedidos({ silent: true });
        return;
      }
      const freshSaldo = Number(freshPedido.saldo_pendiente) || 0;
      if (numAbono > freshSaldo) {
        alert(`El saldo pendiente real cambió a ${formatCurrency(freshSaldo)}. Ajusta el monto del abono.`);
        await loadPedidos({ silent: true });
        return;
      }

      // 2. Actualización condicional optimista del saldo antes de insertar el abono
      const nuevoSaldo = Math.max(0, freshSaldo - numAbono);
      const nuevoEstado =
        nuevoSaldo === 0 && freshPedido.estado === 'listo'
          ? 'entregado'
          : freshPedido.estado;

      const { data: updatedPed, error: updError } = await supabase
        .from('pedidos_confeccion')
        .update({
          saldo_pendiente: nuevoSaldo,
          estado: nuevoEstado,
        })
        .eq('id', selectedPedidoForAbono.id)
        .eq('saldo_pendiente', freshSaldo)
        .neq('estado', 'anulado')
        .select()
        .maybeSingle();

      if (updError) throw updError;
      if (!updatedPed) {
        alert('El pedido fue modificado desde otro dispositivo. Recarga e intenta de nuevo.');
        await loadPedidos({ silent: true });
        return;
      }

      // 3. Registrar abono; si falla, restaurar saldo anterior
      const { error: abonoError } = await supabase.from('abonos').insert({
        pedido_id: selectedPedidoForAbono.id,
        sesion_caja_id: sesionActiva ? sesionActiva.id : null,
        monto: numAbono,
        metodo_pago: metodoPagoAbonoExtra,
      });
      if (abonoError) {
        await supabase
          .from('pedidos_confeccion')
          .update({
            saldo_pendiente: freshSaldo,
            estado: freshPedido.estado,
          })
          .eq('id', selectedPedidoForAbono.id);
        throw abonoError;
      }

      // 3. Generar Ticket de Abono
      setTicketParaImprimir({
        tipo: 'pedido',
        fecha: new Date().toISOString(),
        clienteNombre: selectedPedidoForAbono.cliente_nombre,
        clienteTelefono: selectedPedidoForAbono.cliente_telefono,
        colegio: selectedPedidoForAbono.colegios?.nombre || undefined,
        descripcionPrenda: selectedPedidoForAbono.descripcion_prenda,
        tallaOMedidas: selectedPedidoForAbono.talla_o_medidas,
        total: selectedPedidoForAbono.total,
        abonoRecibido: numAbono,
        saldoPendiente: nuevoSaldo,
        fechaEntrega: selectedPedidoForAbono.fecha_entrega_estimada || undefined,
      });

      setSelectedPedidoForAbono(null);
      setMontoAbono('');
      loadPedidos({ silent: true });
    } catch (err: any) {
      alert('Error guardando abono: ' + err.message);
    } finally {
      setSavingAbono(false);
    }
  };

  // Cambiar estado de pedido
  const handleCambiarEstado = async (id: string, nuevoEstado: 'pendiente' | 'en_confeccion' | 'listo' | 'entregado') => {
    if (nuevoEstado === 'entregado') {
      const pedido = pedidos.find((p) => p.id === id);
      if (pedido && pedido.saldo_pendiente > 0) {
        const ok = confirm(
          `⚠️ Este pedido aún tiene un saldo pendiente de ${formatCurrency(pedido.saldo_pendiente)}.\n\n` +
          `Si el cliente ya pagó, usa primero el botón "Registrar Abono / Liquidar".\n\n` +
          `¿Seguro que deseas marcarlo como ENTREGADO dejando ese saldo en Cartera por Cobrar?`
        );
        if (!ok) return;
      }
    }

    try {
      const { error } = await supabase
        .from('pedidos_confeccion')
        .update({ estado: nuevoEstado })
        .eq('id', id);

      if (error) throw error;
      setPedidos((prev) =>
        prev.map((p) => (p.id === id ? { ...p, estado: nuevoEstado } : p))
      );
    } catch (err: any) {
      alert('Error actualizando estado: ' + err.message);
    }
  };

  // Reimprimir comprobante de pedido / estado de abonos
  const handleReimprimirPedido = (p: PedidoConfeccion) => {
    const abonado = Math.max(0, p.total - p.saldo_pendiente);
    setTicketParaImprimir({
      tipo: 'pedido',
      fecha: p.created_at || new Date().toISOString(),
      clienteNombre: p.cliente_nombre,
      clienteTelefono: p.cliente_telefono,
      colegio: p.colegios?.nombre || undefined,
      descripcionPrenda: p.descripcion_prenda,
      tallaOMedidas: p.talla_o_medidas,
      total: p.total,
      abonoRecibido: abonado,
      saldoPendiente: p.saldo_pendiente,
      fechaEntrega: p.fecha_entrega_estimada || undefined,
      notas: p.notas || undefined,
    });
  };

  // Anular pedido (Admin o PIN Exprés)
  const handleSolicitarAnulacion = (p: PedidoConfeccion) => {
    setPedidoParaAnular(p);
    setMotivoAnulacion('');
    const abonado = Math.max(0, p.total - p.saldo_pendiente);
    setMetodoDevolucionAnulacion(abonado > 0 ? 'efectivo' : 'ninguno');
    setAuthorizedAdminName(null);
    if (!isAdmin) {
      setShowPinAnularModal(true);
    }
  };

  const handleConfirmarAnulacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pedidoParaAnular) return;
    if (!motivoAnulacion.trim()) {
      alert('Ingresa el motivo de la anulación del pedido.');
      return;
    }

    const abonado = Math.max(0, pedidoParaAnular.total - pedidoParaAnular.saldo_pendiente);
    if (abonado > 0 && metodoDevolucionAnulacion === 'efectivo' && !sesionActiva) {
      alert(
        `Debes tener un turno de caja abierto para devolver ${formatCurrency(abonado)} en efectivo (o elige Transferencia / Sin devolución).`
      );
      return;
    }

    setAnulandoPedido(true);
    const adminActor = authorizedAdminName || currentUser?.nombre || 'Administrador';
    try {
      const updatePayload: any = {
        estado: 'anulado',
        motivo_anulacion: motivoAnulacion.trim(),
        anulada_at: new Date().toISOString(),
        anulada_por: adminActor,
      };

      let { data: anuladoRow, error } = await supabase
        .from('pedidos_confeccion')
        .update(updatePayload)
        .eq('id', pedidoParaAnular.id)
        .neq('estado', 'anulado')
        .select()
        .maybeSingle();

      if (error && (error.message?.includes('motivo_anulacion') || error.code === 'PGRST204')) {
        const retry = await supabase
          .from('pedidos_confeccion')
          .update({ estado: 'anulado' })
          .eq('id', pedidoParaAnular.id)
          .neq('estado', 'anulado')
          .select()
          .maybeSingle();
        anuladoRow = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      if (!anuladoRow) {
        alert('Este pedido ya fue anulado desde otro dispositivo.');
        setPedidoParaAnular(null);
        await loadPedidos({ silent: true });
        return;
      }

      if (abonado > 0 && metodoDevolucionAnulacion === 'efectivo' && sesionActiva) {
        const egresoBase = {
          sesion_id: sesionActiva.id,
          tipo: 'egreso',
          concepto: `Devolución abono pedido anulado (${pedidoParaAnular.cliente_nombre}): ${motivoAnulacion.trim()}`,
          monto: abonado,
        };
        let { error: movErr } = await supabase
          .from('movimientos_caja')
          .insert({ ...egresoBase, categoria_egreso: 'devolucion' });
        if (
          movErr &&
          (movErr.message?.includes('categoria_egreso') || movErr.code === 'PGRST204')
        ) {
          const retryMov = await supabase.from('movimientos_caja').insert(egresoBase);
          movErr = retryMov.error;
        }
        if (movErr) {
          alert('Pedido anulado, pero no se pudo registrar la salida en caja: ' + movErr.message);
        }
      }

      setPedidoParaAnular(null);
      setMotivoAnulacion('');
      await loadPedidos({ silent: true });
    } catch (err: any) {
      alert('Error anulando pedido: ' + err.message);
    } finally {
      setAnulandoPedido(false);
    }
  };

  // Notificar por WhatsApp que el pedido está listo
  const notifyClienteListo = (p: PedidoConfeccion) => {
    if (!p.cliente_telefono) {
      alert('El pedido no tiene registrado un número telefónico.');
      return;
    }
    const texto = `¡Hola ${p.cliente_nombre}! Te informamos de parte de *${config?.nombre_negocio || 'Creaciones Pipe'}* que tu pedido de confección (${p.descripcion_prenda} - Talla/Medidas: ${p.talla_o_medidas}) ya está *LISTO PARA ENTREGA* 👗✨.\n\nSaldo pendiente: *${formatCurrency(p.saldo_pendiente)}*.\n¡Puedes pasar a recogerlo cuando gustes!`;
    const link = generateWhatsAppLink(p.cliente_telefono, texto);
    window.open(link, '_blank');
  };

  // Filtros
  const filteredPedidos = pedidos.filter((p) => {
    const matchesEstado = filterEstado === 'todos' || p.estado === filterEstado;
    const matchesSearch =
      p.cliente_nombre.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.cliente_telefono.includes(searchQuery) ||
      p.descripcion_prenda.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.colegios?.nombre?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesEstado && matchesSearch;
  });

  const getBadgeEstado = (estado: string) => {
    switch (estado) {
      case 'pendiente':
        return <span className="bg-amber-100 text-amber-800 text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1"><Clock className="w-3 h-3" /> Pendiente</span>;
      case 'en_confeccion':
        return <span className="bg-blue-100 text-blue-800 text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1"><Scissors className="w-3 h-3" /> En Confección</span>;
      case 'listo':
        return <span className="bg-purple-100 text-purple-800 text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Listo para Entrega</span>;
      case 'entregado':
        return <span className="bg-emerald-100 text-emerald-800 text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Entregado</span>;
      case 'anulado':
        return <span className="bg-rose-100 text-rose-800 text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1"><Ban className="w-3 h-3" /> Anulado</span>;
      default:
        return null;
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
          El módulo de Confección solo está disponible para el Administrador.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8 space-y-6">
      
      {/* Encabezado y Acción */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Scissors className="w-6 h-6 text-indigo-600" />
            <span>Pedidos de Confección & Medidas</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Control de encargos, abonos, saldos pendientes y fechas de entrega de uniformes.
          </p>
        </div>

        <button
          onClick={() => setShowNuevoPedidoModal(true)}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-500/20 transition-all active:scale-95 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>+ Nuevo Encargo</span>
        </button>
      </div>

      {/* Pestañas de Estado y Filtro */}
      <div className="flex flex-col md:flex-row gap-3 items-center justify-between bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        
        {/* Filtros por Estado */}
        <div className="flex items-center gap-1 overflow-x-auto w-full md:w-auto pb-1 md:pb-0">
          {[
            { id: 'todos', label: 'Todos' },
            { id: 'pendiente', label: 'Pendientes' },
            { id: 'en_confeccion', label: 'En Confección' },
            { id: 'listo', label: 'Listos' },
            { id: 'entregado', label: 'Entregados' },
            { id: 'anulado', label: 'Anulados' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilterEstado(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                filterEstado === tab.id
                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Buscador */}
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por cliente, prenda, teléfono..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
          />
        </div>

      </div>

      {/* Listado de Pedidos */}
      {loading ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-400 border border-slate-200">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-indigo-600 border-t-transparent mb-3" />
          <p className="text-sm font-medium">Cargando pedidos de confección...</p>
        </div>
      ) : filteredPedidos.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center text-slate-500 border border-slate-200">
          <Scissors className="w-12 h-12 mx-auto text-slate-300 mb-3" />
          <p className="font-bold text-base text-slate-700">No hay pedidos en esta categoría</p>
          <p className="text-xs text-slate-400 mt-1">Registra un nuevo encargo con abono previo haciendo clic en &quot;+ Nuevo Encargo&quot;.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPedidos.map((p) => (
            <div
              key={p.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:border-indigo-300 transition-all flex flex-col justify-between space-y-4"
            >
              <div>
                {/* Cabecera de la tarjeta: Estado y Fecha */}
                <div className="flex items-center justify-between gap-2 mb-2">
                  {getBadgeEstado(p.estado)}
                  {p.fecha_entrega_estimada && (
                    <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                      {formatDate(p.fecha_entrega_estimada)}
                    </span>
                  )}
                </div>

                {/* Cliente */}
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                  <User className="w-4 h-4 text-slate-400" />
                  <span>{p.cliente_nombre}</span>
                </h3>
                {p.cliente_telefono && (
                  <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                    <Phone className="w-3 h-3 text-slate-400" />
                    <span>{p.cliente_telefono}</span>
                  </p>
                )}

                {/* Detalle de la Prenda */}
                <div className="mt-3 p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                  {p.colegios && (
                    <p className="text-[11px] font-bold text-indigo-700 uppercase">
                      {p.colegios.nombre}
                    </p>
                  )}
                  <p className="text-xs font-bold text-slate-800">{p.descripcion_prenda}</p>
                  <p className="text-xs text-slate-600">
                    <strong>Talla / Medidas:</strong> {p.talla_o_medidas}
                  </p>
                  {p.notas && (
                    <p className="text-[11px] text-slate-500 italic mt-1">Nota: {p.notas}</p>
                  )}
                  {p.estado === 'anulado' && p.motivo_anulacion && (
                    <p className="text-[11px] text-rose-600 font-semibold mt-1">
                      Motivo anulación: {p.motivo_anulacion}
                    </p>
                  )}
                </div>

                {/* Saldos y Dinero */}
                <div className="mt-3 pt-3 border-t border-slate-100 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Total del Pedido:</span>
                    <span className="font-semibold">{formatCurrency(p.total)}</span>
                  </div>
                  {isAdmin && p.costo_estimado && Number(p.costo_estimado) > 0 ? (
                    <div className="flex justify-between text-indigo-700 text-[11px]">
                      <span>Costo est. / Utilidad:</span>
                      <span className="font-bold">
                        {formatCurrency(Number(p.costo_estimado))} / +{formatCurrency(p.total - Number(p.costo_estimado))}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex justify-between text-emerald-700">
                    <span>Abonado:</span>
                    <span className="font-bold">{formatCurrency(p.total - p.saldo_pendiente)}</span>
                  </div>
                  <div className="flex justify-between items-baseline pt-1 border-t border-slate-100">
                    <span className="font-bold text-slate-800">Saldo Pendiente:</span>
                    <span
                      className={`text-sm font-black ${
                        p.estado === 'anulado'
                          ? 'text-slate-400 line-through'
                          : p.saldo_pendiente > 0
                            ? 'text-rose-600'
                            : 'text-emerald-600'
                      }`}
                    >
                      {formatCurrency(p.saldo_pendiente)}
                    </span>
                  </div>
                  {p.abonos && p.abonos.length > 0 && (
                    <div className="pt-2 mt-1 border-t border-dashed border-slate-200 space-y-1">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Historial de abonos ({p.abonos.length}):
                      </p>
                      <div className="space-y-0.5 max-h-24 overflow-y-auto pr-1">
                        {[...p.abonos]
                          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
                          .map((ab) => (
                            <div
                              key={ab.id}
                              className="flex items-center justify-between text-[11px] text-slate-600"
                            >
                              <span className="truncate">
                                {formatDateTime(ab.created_at)} ·{' '}
                                <span className="capitalize">{ab.metodo_pago}</span>
                              </span>
                              <span className="font-bold text-emerald-700 shrink-0 ml-2">
                                +{formatCurrency(ab.monto)}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Botones de Acción de la tarjeta */}
              {p.estado !== 'anulado' && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  {/* Botón para abonar si hay saldo pendiente */}
                  {p.saldo_pendiente > 0 && (
                    <button
                      onClick={() => {
                        setSelectedPedidoForAbono(p);
                        setMontoAbono(p.saldo_pendiente.toString());
                      }}
                      className="w-full py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>Registrar Abono / Liquidar</span>
                    </button>
                  )}

                  {/* Botón para notificar que está listo por WhatsApp */}
                  {p.estado === 'listo' && p.cliente_telefono && (
                    <button
                      onClick={() => notifyClienteListo(p)}
                      className="w-full py-2 px-3 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-purple-600" />
                      <span>Avisar que está listo por WhatsApp</span>
                    </button>
                  )}

                  {/* Transición de estados + Reimprimir + Anular */}
                  <div className="flex gap-1.5">
                    {p.estado === 'pendiente' && (
                      <button
                        onClick={() => handleCambiarEstado(p.id, 'en_confeccion')}
                        className="flex-1 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold transition-colors"
                      >
                        Pasar a Confección ➔
                      </button>
                    )}
                    {p.estado === 'en_confeccion' && (
                      <button
                        onClick={() => handleCambiarEstado(p.id, 'listo')}
                        className="flex-1 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold transition-colors"
                      >
                        Marcar como Listo ✓
                      </button>
                    )}
                    {p.estado === 'listo' && (
                      <button
                        onClick={() => handleCambiarEstado(p.id, 'entregado')}
                        className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors"
                      >
                        Marcar como Entregado
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleReimprimirPedido(p)}
                      title="Reimprimir comprobante del encargo"
                      className={`px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-bold transition-colors flex items-center justify-center gap-1 ${
                        p.estado === 'entregado' ? 'flex-1' : ''
                      }`}
                    >
                      <Printer className="w-3 h-3" />
                      <span>Ticket</span>
                    </button>
                    {p.estado !== 'entregado' && (
                      <button
                        type="button"
                        onClick={() => handleSolicitarAnulacion(p)}
                        title="Anular encargo"
                        className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold transition-colors flex items-center gap-1"
                      >
                        <Ban className="w-3 h-3" />
                        <span>Anular</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

            </div>
          ))}
        </div>
      )}

      {/* MODAL: NUEVO PEDIDO / ENCARGO */}
      {showNuevoPedidoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 border border-slate-200 max-h-[90vh] overflow-y-auto">
            
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Scissors className="w-5 h-5 text-indigo-600" />
                <span>Registrar Pedido de Confección</span>
              </h3>
              <button
                onClick={() => setShowNuevoPedidoModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCrearPedido} className="space-y-3.5">
              
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> Datos del Cliente
                  </span>
                  {clientesList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowClienteSuggestions((s) => !s)}
                      className="text-[10px] font-bold text-indigo-600 hover:underline"
                    >
                      {showClienteSuggestions ? 'Ocultar clientes' : `Clientes frecuentes (${clientesList.length})`}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Nombre del Cliente:
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: Laura Gómez"
                      value={clienteNombre}
                      onFocus={() => {
                        if (clientesList.length > 0) setShowClienteSuggestions(true);
                      }}
                      onChange={(e) => {
                        setClienteNombre(e.target.value);
                        if (clientesList.length > 0) setShowClienteSuggestions(true);
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Teléfono / WhatsApp:
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="Ej: 3101234567"
                      value={clienteTelefono}
                      onChange={(e) => setClienteTelefono(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {showClienteSuggestions && clientesList.length > 0 && (() => {
                  const q = `${clienteNombre} ${clienteTelefono}`.trim().toLowerCase();
                  const matches = clientesList
                    .filter(
                      (c) =>
                        !q ||
                        c.nombre.toLowerCase().includes(q) ||
                        (c.telefono && c.telefono.includes(q))
                    )
                    .slice(0, 5);
                  if (matches.length === 0) return null;
                  return (
                    <div className="bg-white border border-slate-200 rounded-xl shadow-md divide-y divide-slate-100 max-h-32 overflow-y-auto">
                      {matches.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setClienteNombre(c.nombre);
                            setClienteTelefono(c.telefono || '');
                            setShowClienteSuggestions(false);
                          }}
                          className="w-full px-3 py-1.5 text-left hover:bg-indigo-50 flex items-center justify-between text-xs"
                        >
                          <span className="font-bold text-slate-800 truncate">{c.nombre}</span>
                          <span className="text-[11px] text-slate-500 shrink-0 ml-2">{c.telefono || ''}</span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Colegio / Institución (Opcional):
                </label>
                <select
                  value={colegioId}
                  onChange={(e) => setColegioId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">-- Sin colegio asignado / Personalizado --</option>
                  {colegios.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Prenda a Confeccionar:
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Jardinera, Camisa..."
                    value={descripcionPrenda}
                    onChange={(e) => setDescripcionPrenda(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Talla o Medidas:
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Talla 12 especial, Largo: 60..."
                    value={tallaOMedidas}
                    onChange={(e) => setTallaOMedidas(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className={`grid grid-cols-1 ${isAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3 bg-indigo-50/60 p-3 rounded-2xl border border-indigo-100`}>
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 uppercase mb-1">
                    Valor Total del Pedido ($):
                  </label>
                  <input
                    type="number"
                    required
                    placeholder="Ej: 80000"
                    value={total}
                    onChange={(e) => setTotal(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-sm font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 uppercase mb-1">
                    Abono Inicial Recibido ($):
                  </label>
                  <input
                    type="number"
                    placeholder="Ej: 30000"
                    value={abonoInicial}
                    onChange={(e) => setAbonoInicial(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-sm font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                {isAdmin && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Costo Est. (Solo Admin):
                    </label>
                    <input
                      type="number"
                      min="0"
                      placeholder="Ej: 45000"
                      value={costoEstimado}
                      onChange={(e) => setCostoEstimado(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                )}
              </div>

              {(parseFloat(abonoInicial) || 0) > 0 && metodoPagoAbono === 'efectivo' && !sesionActiva && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Sin turno de caja abierto: abre tu caja o selecciona Transferencia para el abono.</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Método de Pago del Abono:
                  </label>
                  <select
                    value={metodoPagoAbono}
                    onChange={(e) => setMetodoPagoAbono(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                  >
                    <option value="efectivo">Efectivo</option>
                    <option value="transferencia">Transferencia (Nequi/Davi)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Fecha de Entrega Estimada:
                  </label>
                  <input
                    type="date"
                    value={fechaEntrega}
                    onChange={(e) => setFechaEntrega(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Notas de Confección (Opcional):
                </label>
                <input
                  type="text"
                  placeholder="Ej: Ajustar 2cm de ruedo, tela azul rey"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowNuevoPedidoModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPedido}
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md shadow-indigo-500/20 disabled:opacity-50"
                >
                  {savingPedido ? 'Guardando...' : 'Guardar Pedido e Imprimir'}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* MODAL: REGISTRAR ABONO A PEDIDO */}
      {selectedPedidoForAbono && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 border border-slate-200">
            <div className="flex justify-between items-center mb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Registrar Abono</h3>
                <p className="text-xs text-indigo-600 font-semibold">{selectedPedidoForAbono.cliente_nombre}</p>
              </div>
              <button
                onClick={() => setSelectedPedidoForAbono(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                ✕
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 mb-3 space-y-1 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Total Pedido:</span>
                <span>{formatCurrency(selectedPedidoForAbono.total)}</span>
              </div>
              <div className="flex justify-between font-bold text-rose-600">
                <span>Saldo Pendiente:</span>
                <span>{formatCurrency(selectedPedidoForAbono.saldo_pendiente)}</span>
              </div>
            </div>

            <form onSubmit={handleRegistrarAbono} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                  Monto del Abono ($):
                </label>
                <input
                  type="number"
                  required
                  value={montoAbono}
                  onChange={(e) => setMontoAbono(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                  Método de Pago:
                </label>
                <select
                  value={metodoPagoAbonoExtra}
                  onChange={(e) => setMetodoPagoAbonoExtra(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="transferencia">Transferencia (Nequi/Davi)</option>
                </select>
              </div>

              {metodoPagoAbonoExtra === 'efectivo' && !sesionActiva && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Sin caja abierta: abre tu turno en Turno Caja o selecciona Transferencia.</span>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedPedidoForAbono(null)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingAbono}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-500/20 disabled:opacity-50"
                >
                  {savingAbono ? 'Guardando...' : 'Confirmar Abono'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ANULAR PEDIDO DE CONFECCIÓN */}
      {pedidoParaAnular && (isAdmin || !showPinAnularModal) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 flex items-center justify-center">
                <Ban className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Anular Pedido de Confección</h3>
                <p className="text-xs text-slate-600">
                  {pedidoParaAnular.cliente_nombre} · {pedidoParaAnular.descripcion_prenda}
                </p>
              </div>
            </div>

            {pedidoParaAnular.total - pedidoParaAnular.saldo_pendiente > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 space-y-2">
                <p className="font-bold">
                  Este pedido tiene {formatCurrency(pedidoParaAnular.total - pedidoParaAnular.saldo_pendiente)} abonados.
                </p>
                <select
                  value={metodoDevolucionAnulacion}
                  onChange={(e) => setMetodoDevolucionAnulacion(e.target.value as any)}
                  className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs font-bold text-slate-800"
                >
                  <option value="efectivo">Devolver abono en Efectivo (registra salida en caja actual)</option>
                  <option value="transferencia">Devolver abono por Transferencia</option>
                  <option value="ninguno">Sin devolución de dinero</option>
                </select>
              </div>
            )}

            <form onSubmit={handleConfirmarAnulacion} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Motivo de anulación *:
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Cliente desistió, medidas incorrectas..."
                  value={motivoAnulacion}
                  onChange={(e) => setMotivoAnulacion(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPedidoParaAnular(null)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={anulandoPedido}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold disabled:opacity-50"
                >
                  {anulandoPedido ? 'Anulando...' : 'Confirmar Anulación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PIN PARA ANULAR PEDIDO SI ES VENDEDOR */}
      <PinLoginModal
        isOpen={showPinAnularModal}
        onClose={() => {
          setShowPinAnularModal(false);
          setPedidoParaAnular(null);
        }}
        requiredRole="admin"
        scope="anulacion"
        title="Autorizar Anulación de Encargo"
        description="Solicita el PIN de Administrador para anular este pedido de confección."
        onSuccess={(authorizedUser) => {
          setAuthorizedAdminName(authorizedUser?.nombre || 'Administrador');
          setShowPinAnularModal(false);
        }}
      />

      {/* MODAL DE IMPRESIÓN DIGITALPOS / WHATSAPP */}
      {ticketParaImprimir && (
        <TicketImpresion
          data={ticketParaImprimir}
          config={config}
          onClose={() => setTicketParaImprimir(null)}
        />
      )}

    </div>
  );
};
