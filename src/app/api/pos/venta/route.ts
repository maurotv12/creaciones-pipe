import { NextRequest, NextResponse } from 'next/server';
import {
  clearPinAuthCookie,
  getAuthenticatedUser,
  getServerSupabase,
  PIN_AUTH_COOKIE_NAME,
  verifyPinAuthToken,
} from '@/lib/sessionServer';

interface VentaItemInput {
  variante_id: string;
  producto_id: string;
  lote_id?: string | null;
  codigo_lote?: string | null;
  nombre_producto: string;
  talla: string;
  cantidad: number;
  precio_unitario: number;
  descuento?: number;
}

export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser(req);
  if (!auth) {
    return NextResponse.json(
      { error: 'Sesión inválida o expirada. Inicia sesión nuevamente.' },
      { status: 401 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud JSON inválida.' }, { status: 400 });
  }

  const isAdmin = auth.user.rol === 'admin';
  const pinCookie = req.cookies.get(PIN_AUTH_COOKIE_NAME)?.value;
  const pinAuth = verifyPinAuthToken(pinCookie, auth.user.id, 'descuento');

  const sesionCajaId = String(body.sesion_caja_id || '').trim();
  const metodoPago = body.metodo_pago as 'efectivo' | 'transferencia' | 'mixto';
  const items: VentaItemInput[] = Array.isArray(body.detalles) ? body.detalles : [];

  if (!sesionCajaId) {
    return NextResponse.json(
      { error: 'No hay un turno de caja abierto para registrar esta venta.' },
      { status: 400 }
    );
  }

  if (!['efectivo', 'transferencia', 'mixto'].includes(metodoPago)) {
    return NextResponse.json({ error: 'Método de pago inválido.' }, { status: 400 });
  }

  if (items.length === 0) {
    return NextResponse.json({ error: 'El carrito de venta está vacío.' }, { status: 400 });
  }

  const supabase = getServerSupabase();

  // 1. Verificar que la caja destino exista y esté abierta (y pertenezca al vendedor si no es admin)
  const { data: sesionRow, error: sesErr } = await supabase
    .from('sesiones_caja')
    .select('id, usuario_id, estado')
    .eq('id', sesionCajaId)
    .maybeSingle();

  if (sesErr || !sesionRow || sesionRow.estado !== 'abierta') {
    return NextResponse.json(
      { error: 'La caja seleccionada ya fue cerrada o no existe. Recarga e intenta de nuevo.' },
      { status: 400 }
    );
  }

  if (!isAdmin && sesionRow.usuario_id !== auth.user.id) {
    return NextResponse.json(
      { error: 'Solo puedes registrar ventas en tu propio turno de caja.' },
      { status: 403 }
    );
  }

  // 2. Validar variantes, leer precios oficiales desde BD y recalcular total en el servidor
  const itemsValidados = items.map((item) => ({
    variante_id: String(item.variante_id || '').trim(),
    producto_id: String(item.producto_id || '').trim(),
    lote_id: item.lote_id ? String(item.lote_id).trim() : null,
    codigo_lote: item.codigo_lote ? String(item.codigo_lote).trim() : null,
    nombre_producto: String(item.nombre_producto || 'Prenda').trim(),
    talla: String(item.talla || '').trim(),
    cantidad: Math.floor(Number(item.cantidad) || 0),
    precio_enviado: Number(item.precio_unitario) || 0,
    descuento_enviado: Number(item.descuento) || 0,
  }));

  if (itemsValidados.some((d) => !d.variante_id || d.cantidad <= 0)) {
    return NextResponse.json(
      { error: 'Hay prendas con cantidad o variante inválida en el carrito.' },
      { status: 400 }
    );
  }

  const varianteIds = Array.from(new Set(itemsValidados.map((d) => d.variante_id)));
  const { data: freshVars, error: freshErr } = await supabase
    .from('variantes')
    .select('id, producto_id, precio, stock, costo_unitario')
    .in('id', varianteIds);

  if (freshErr) {
    return NextResponse.json(
      { error: 'No se pudo verificar precios y stock en inventario.' },
      { status: 500 }
    );
  }

  const varMap = new Map<
    string,
    { producto_id: string; precio: number; stock: number; costo_unitario: number }
  >();
  (freshVars || []).forEach((v: any) =>
    varMap.set(v.id, {
      producto_id: v.producto_id,
      precio: Math.max(0, Number(v.precio) || 0),
      stock: Number(v.stock) || 0,
      costo_unitario: Number(v.costo_unitario) || 0,
    })
  );

  // 2b. Prevalidar disponibilidad exacta de los lotes explícitos escaneados por QR
  const loteIds = Array.from(
    new Set(itemsValidados.map((d) => d.lote_id).filter((x): x is string => Boolean(x)))
  );
  const loteMap = new Map<
    string,
    { id: string; variante_id: string; codigo_lote: string; cantidad_disponible: number }
  >();
  if (loteIds.length > 0) {
    const { data: freshLotes, error: loteErr } = await supabase
      .from('lotes_inventario')
      .select('id, variante_id, codigo_lote, cantidad_disponible')
      .in('id', loteIds);

    if (loteErr) {
      return NextResponse.json(
        { error: 'No se pudo verificar la disponibilidad de los lotes escaneados.' },
        { status: 500 }
      );
    }

    (freshLotes || []).forEach((l: any) =>
      loteMap.set(l.id, {
        id: l.id,
        variante_id: l.variante_id,
        codigo_lote: l.codigo_lote,
        cantidad_disponible: Number(l.cantidad_disponible) || 0,
      })
    );
  }

  let totalDescuentos = 0;
  let totalVenta = 0;
  const cantidadPorVariante = new Map<string, number>();
  const cantidadPorLote = new Map<string, number>();
  const detallesNormalizados = [];

  for (const item of itemsValidados) {
    const varInfo = varMap.get(item.variante_id);
    if (!varInfo) {
      return NextResponse.json(
        { error: 'No se encontró una de las prendas seleccionadas en inventario.' },
        { status: 400 }
      );
    }

    const precioOficial = varInfo.precio;
    if (Math.round(item.precio_enviado * 100) !== Math.round(precioOficial * 100)) {
      return NextResponse.json(
        {
          error: `El precio de ${item.nombre_producto} (Talla ${item.talla}) cambió en inventario. El catálogo se actualizará con el precio vigente.`,
        },
        { status: 409 }
      );
    }

    const cantidadAcumulada = (cantidadPorVariante.get(item.variante_id) || 0) + item.cantidad;
    cantidadPorVariante.set(item.variante_id, cantidadAcumulada);
    if (varInfo.stock < cantidadAcumulada) {
      return NextResponse.json(
        {
          error: `Stock insuficiente para ${item.nombre_producto} (Talla ${item.talla}). Solicitado: ${cantidadAcumulada}. Disponible real en bodega: ${varInfo.stock}.`,
        },
        { status: 409 }
      );
    }

    let codigoLoteValidado: string | null = item.codigo_lote;
    if (item.lote_id) {
      const loteInfo = loteMap.get(item.lote_id);
      if (!loteInfo || loteInfo.variante_id !== item.variante_id) {
        return NextResponse.json(
          {
            error: `El lote escaneado para ${item.nombre_producto} (Talla ${item.talla}) no es válido o ya no existe.`,
          },
          { status: 409 }
        );
      }
      const acumLote = (cantidadPorLote.get(item.lote_id) || 0) + item.cantidad;
      cantidadPorLote.set(item.lote_id, acumLote);
      if (loteInfo.cantidad_disponible < acumLote) {
        return NextResponse.json(
          {
            error: `Stock insuficiente en lote ${loteInfo.codigo_lote} (${item.nombre_producto} T.${item.talla}). Solicitado: ${acumLote}. Disponible en lote: ${loteInfo.cantidad_disponible}.`,
          },
          { status: 409 }
        );
      }
      codigoLoteValidado = loteInfo.codigo_lote;
    }

    const descuento = Math.min(precioOficial, Math.max(0, item.descuento_enviado));
    const subtotal = Math.max(0, precioOficial - descuento) * item.cantidad;
    totalDescuentos += descuento * item.cantidad;
    totalVenta += subtotal;

    detallesNormalizados.push({
      variante_id: item.variante_id,
      producto_id: varInfo.producto_id || item.producto_id,
      lote_id: item.lote_id || null,
      codigo_lote: codigoLoteValidado || null,
      nombre_producto: item.nombre_producto,
      talla: item.talla,
      cantidad: item.cantidad,
      precio_unitario: precioOficial,
      descuento,
      subtotal,
    });
  }

  // Orden determinista por variante_id para alinearse con el bloqueo FOR UPDATE de la RPC
  detallesNormalizados.sort((a, b) => a.variante_id.localeCompare(b.variante_id));

  // 3. Exigir autorización real de Administrador si un vendedor aplicó descuentos
  let descuentoAutorizadoPor: string | null = null;
  if (totalDescuentos > 0) {
    if (isAdmin) {
      descuentoAutorizadoPor = auth.user.nombre;
    } else if (pinAuth) {
      descuentoAutorizadoPor = pinAuth.authorizedByName;
    } else {
      return NextResponse.json(
        { error: 'Aplicar descuentos manuales requiere autorización con PIN de Administrador.' },
        { status: 403 }
      );
    }
  }

  // 4. Validación estricta de montos según método de pago
  const numMontoRecibido = Math.max(0, Number(body.monto_recibido) || 0);
  const numEfectivo = Math.max(0, Number(body.monto_efectivo) || 0);
  const numTransferencia = Math.max(0, Number(body.monto_transferencia) || 0);

  let efectivoFinal = 0;
  let transferenciaFinal = 0;
  let montoRecibidoFinal = totalVenta;
  let cambioFinal = 0;

  if (metodoPago === 'efectivo') {
    const recibido = numMontoRecibido > 0 ? numMontoRecibido : totalVenta;
    if (recibido < totalVenta) {
      return NextResponse.json(
        { error: 'El monto en efectivo recibido es menor al total de la venta.' },
        { status: 400 }
      );
    }
    efectivoFinal = recibido;
    transferenciaFinal = 0;
    montoRecibidoFinal = recibido;
    cambioFinal = Math.max(0, recibido - totalVenta);
  } else if (metodoPago === 'transferencia') {
    efectivoFinal = 0;
    transferenciaFinal = totalVenta;
    montoRecibidoFinal = totalVenta;
    cambioFinal = 0;
  } else {
    // Método MIXTO: validar ambos montos > 0, transferencia <= total y suma >= total
    if (numEfectivo <= 0 || numTransferencia <= 0) {
      return NextResponse.json(
        {
          error:
            'En pago mixto tanto Efectivo como Transferencia deben ser mayores a $0. Si solo usas un medio, selecciónalo directamente.',
        },
        { status: 400 }
      );
    }
    if (numTransferencia > totalVenta) {
      return NextResponse.json(
        {
          error:
            'En pago mixto el valor por Transferencia no puede superar el total de la venta.',
        },
        { status: 400 }
      );
    }
    const sumaMixto = numEfectivo + numTransferencia;
    if (sumaMixto < totalVenta) {
      return NextResponse.json(
        {
          error: 'En pago mixto la suma de Efectivo y Transferencia es menor al total de la venta.',
        },
        { status: 400 }
      );
    }
    efectivoFinal = numEfectivo;
    transferenciaFinal = numTransferencia;
    montoRecibidoFinal = sumaMixto;
    cambioFinal = Math.max(0, sumaMixto - totalVenta);
  }

  const vendedorId = isAdmin ? String(body.vendedor_id || auth.user.id) : auth.user.id;
  const vendedorNombre = isAdmin
    ? String(body.vendedor_nombre || auth.user.nombre)
    : auth.user.nombre;

  const ventaPayload: Record<string, any> = {
    sesion_caja_id: sesionCajaId,
    vendedor_id: vendedorId,
    vendedor_nombre: vendedorNombre,
    registrado_por_nombre: auth.user.nombre,
    cliente_nombre: body.cliente_nombre ? String(body.cliente_nombre).trim() : null,
    cliente_telefono: body.cliente_telefono ? String(body.cliente_telefono).trim() : null,
    metodo_pago: metodoPago,
    total: totalVenta,
    monto_recibido: montoRecibidoFinal,
    monto_efectivo: efectivoFinal,
    monto_transferencia: transferenciaFinal,
    cambio: cambioFinal,
    estado: 'completada',
    descuento_autorizado_por: descuentoAutorizadoPor,
  };

  // 5. Ejecutar vía función RPC ACID en PostgreSQL (Sección 22), fail-closed (sin respaldo no atómico)
  const retryDelaysMs = [60, 120];
  let rpcRes = await supabase.rpc('registrar_venta_pos', {
    p_venta: ventaPayload,
    p_detalles: detallesNormalizados,
    p_usuario_id: vendedorId,
    p_usuario_nombre: vendedorNombre,
  });

  for (let attempt = 0; attempt < retryDelaysMs.length; attempt++) {
    const errCode = String(rpcRes.error?.code || '');
    if (rpcRes.error && (errCode === '40P01' || errCode === '40001')) {
      await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
      rpcRes = await supabase.rpc('registrar_venta_pos', {
        p_venta: ventaPayload,
        p_detalles: detallesNormalizados,
        p_usuario_id: vendedorId,
        p_usuario_nombre: vendedorNombre,
      });
    } else {
      break;
    }
  }

  if (!rpcRes.error && rpcRes.data) {
    const res = NextResponse.json({
      venta: rpcRes.data,
      atomic: true,
    });
    if (!isAdmin && totalDescuentos > 0) {
      clearPinAuthCookie(res);
    }
    return res;
  }

  const rpcMsg = String(rpcRes.error?.message || '');
  const rpcCode = String(rpcRes.error?.code || '');

  // Si hay conflicto de concurrencia persistente tras reintentos
  if (rpcCode === '40P01' || rpcCode === '40001') {
    return NextResponse.json(
      {
        error:
          'Otro cajero registró una venta simultánea sobre las mismas prendas. Por favor intenta cobrar nuevamente.',
      },
      { status: 409 }
    );
  }

  // Detección estricta de ausencia de RPC únicamente por código PostgreSQL/PostgREST
  if (rpcCode === '42883' || rpcCode === 'PGRST202') {
    return NextResponse.json(
      {
        error:
          'El sistema de ventas atómico (función registrar_venta_pos) no está instalado en la base de datos. Ejecuta la Sección 22 de supabase_schema.sql antes de registrar ventas.',
      },
      { status: 503 }
    );
  }

  // Permiso denegado al ejecutar la función (habitualmente falta SUPABASE_SERVICE_ROLE_KEY)
  if (rpcCode === '42501') {
    return NextResponse.json(
      {
        error:
          'No hay permisos para ejecutar registrar_venta_pos. Verifica la configuración de SUPABASE_SERVICE_ROLE_KEY en el servidor.',
      },
      { status: 503 }
    );
  }

  const lowerRpcMsg = rpcMsg.toLowerCase();
  const status =
    lowerRpcMsg.includes('stock insuficiente') ||
    lowerRpcMsg.includes('cambió en inventario') ||
    lowerRpcMsg.includes('ya fue cerrada')
      ? 409
      : 400;
  return NextResponse.json(
    { error: rpcMsg || 'No se pudo registrar la venta.' },
    { status }
  );
}
