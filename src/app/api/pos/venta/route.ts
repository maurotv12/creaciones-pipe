import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  getServerSupabase,
  PIN_AUTH_COOKIE_NAME,
  verifyPinAuthToken,
} from '@/lib/sessionServer';

interface VentaItemInput {
  variante_id: string;
  producto_id: string;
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
  const pinAuth = verifyPinAuthToken(pinCookie, auth.user.id);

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

  let totalDescuentos = 0;
  let totalVenta = 0;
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
    if (Math.round(item.precio_enviado) !== Math.round(precioOficial)) {
      return NextResponse.json(
        {
          error: `El precio de ${item.nombre_producto} (Talla ${item.talla}) cambió en inventario. El catálogo se actualizará con el precio vigente.`,
        },
        { status: 409 }
      );
    }

    const descuento = Math.min(precioOficial, Math.max(0, item.descuento_enviado));
    const subtotal = Math.max(0, precioOficial - descuento) * item.cantidad;
    totalDescuentos += descuento * item.cantidad;
    totalVenta += subtotal;

    detallesNormalizados.push({
      variante_id: item.variante_id,
      producto_id: varInfo.producto_id || item.producto_id,
      nombre_producto: item.nombre_producto,
      talla: item.talla,
      cantidad: item.cantidad,
      precio_unitario: precioOficial,
      descuento,
      subtotal,
    });
  }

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

  // 5. Ejecutar vía función RPC ACID en PostgreSQL (Sección 22)
  const rpcRes = await supabase.rpc('registrar_venta_pos', {
    p_venta: ventaPayload,
    p_detalles: detallesNormalizados,
    p_usuario_id: vendedorId,
    p_usuario_nombre: vendedorNombre,
  });

  if (!rpcRes.error && rpcRes.data) {
    return NextResponse.json({
      venta: rpcRes.data,
      atomic: true,
    });
  }

  // Si la RPC devolvió un error de negocio (ej. stock insuficiente), devolverlo al cliente
  const rpcMsg = String(rpcRes.error?.message || '');
  const rpcCode = String(rpcRes.error?.code || '');
  const missingRpc =
    rpcCode === '42883' ||
    rpcCode === 'PGRST202' ||
    rpcMsg.toLowerCase().includes('registrar_venta_pos') ||
    rpcMsg.toLowerCase().includes('could not find the function');

  if (!missingRpc) {
    const lowerRpcMsg = rpcMsg.toLowerCase();
    const status =
      lowerRpcMsg.includes('stock insuficiente') || lowerRpcMsg.includes('cambió en inventario')
        ? 409
        : 400;
    return NextResponse.json(
      { error: rpcMsg || 'No se pudo registrar la venta.' },
      { status }
    );
  }

  // 6. Respaldo temporal en servidor si aún no se ejecuta la Sección 22 en Supabase
  try {
    for (const item of detallesNormalizados) {
      const info = varMap.get(item.variante_id);
      if (!info || info.stock < item.cantidad) {
        return NextResponse.json(
          {
            error: `Stock insuficiente para ${item.nombre_producto} (Talla ${item.talla}). Disponible real en bodega: ${info?.stock ?? 0}.`,
          },
          { status: 409 }
        );
      }
    }

    let { data: ventaData, error: ventaErr } = await supabase
      .from('ventas')
      .insert(ventaPayload)
      .select()
      .single();

    if (ventaErr && (ventaErr.message?.includes('descuento_autorizado_por') || ventaErr.code === 'PGRST204')) {
      const { descuento_autorizado_por: _omit, ...basePayload } = ventaPayload;
      const retry = await supabase.from('ventas').insert(basePayload).select().single();
      ventaData = retry.data;
      ventaErr = retry.error;
    }

    if (ventaErr || !ventaData) throw ventaErr || new Error('No se pudo crear la venta.');

    const detallesRows = detallesNormalizados.map((d) => ({
      venta_id: ventaData.id,
      variante_id: d.variante_id,
      nombre_producto: d.nombre_producto,
      talla: d.talla,
      cantidad: d.cantidad,
      precio_unitario: d.precio_unitario,
      costo_unitario: varMap.get(d.variante_id)?.costo_unitario || 0,
      descuento: d.descuento,
      subtotal: d.subtotal,
    }));

    const { error: detErr } = await supabase.from('detalles_venta').insert(detallesRows);
    if (detErr) {
      // Revertir cabecera huérfana si falla la inserción de detalles
      await supabase.from('ventas').delete().eq('id', ventaData.id);
      throw detErr;
    }

    const numFmt = ventaData.numero_venta
      ? `#${String(ventaData.numero_venta).padStart(4, '0')}`
      : `#${String(ventaData.id).slice(0, 6).toUpperCase()}`;

    for (const d of detallesNormalizados) {
      const info = varMap.get(d.variante_id)!;
      const nuevoStock = Math.max(0, info.stock - d.cantidad);
      await supabase.from('variantes').update({ stock: nuevoStock }).eq('id', d.variante_id);
      await supabase.from('movimientos_inventario').insert({
        variante_id: d.variante_id,
        producto_id: info.producto_id || d.producto_id,
        producto_nombre: d.nombre_producto,
        talla: d.talla,
        tipo: 'salida_venta',
        cantidad: -d.cantidad,
        stock_anterior: info.stock,
        stock_nuevo: nuevoStock,
        motivo: `Venta POS ${numFmt}`,
        usuario_id: vendedorId,
        usuario_nombre: vendedorNombre,
      });
    }

    return NextResponse.json({
      venta: ventaData,
      atomic: false,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Hubo un error al registrar la venta.' },
      { status: 500 }
    );
  }
}
