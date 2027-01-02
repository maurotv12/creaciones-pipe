import { NextRequest, NextResponse } from 'next/server';
import {
  clearPinAuthCookie,
  getAuthenticatedUser,
  getServerSupabase,
  PIN_AUTH_COOKIE_NAME,
  verifyPinAuthToken,
} from '@/lib/sessionServer';
import { formatNumeroVenta } from '@/lib/formatters';
import { procesarAjusteVentaServer } from '@/lib/inventarioLotesServer';

const VALID_CONDICIONES = new Set(['buen_estado', 'arreglo', 'perdida_total']);

interface PoolEntry {
  variante_id: string | null;
  producto_id: string | null;
  nombre_producto: string;
  talla: string;
  cantidad_comprada: number;
  cantidad_disponible: number;
  valor_unitario: number;
}

export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser(req);
  if (!auth) {
    return NextResponse.json(
      { error: 'Sesión inválida o expirada.' },
      { status: 401 }
    );
  }

  const isAdmin = auth.user.rol === 'admin';
  const pinCookie = req.cookies.get(PIN_AUTH_COOKIE_NAME)?.value;
  const pinAuth = verifyPinAuthToken(pinCookie, auth.user.id, 'ajuste_venta');

  if (!isAdmin && !pinAuth) {
    return NextResponse.json(
      { error: 'Cambios y devoluciones requieren autorización con PIN de Administrador.' },
      { status: 403 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud JSON inválida.' }, { status: 400 });
  }

  const ventaId = String(body.venta_id || '').trim();
  const modo = body.modo === 'cambio' ? 'cambio' : 'devolucion';
  const cambioManoAMano = Boolean(body.cambio_mano_a_mano);
  const metodoPago = body.metodo_pago === 'transferencia' ? 'transferencia' : 'efectivo';
  const motivo = String(body.motivo || '').trim();
  const sesionCajaActivaId = body.sesion_caja_activa_id
    ? String(body.sesion_caja_activa_id).trim()
    : null;
  const devueltosReq = Array.isArray(body.devueltos) ? body.devueltos : [];
  const entregadosReq = Array.isArray(body.entregados) ? body.entregados : [];

  if (!ventaId) {
    return NextResponse.json({ error: 'Falta el ID de la venta.' }, { status: 400 });
  }
  if (!motivo) {
    return NextResponse.json(
      { error: 'Por favor escribe el motivo del cambio o devolución.' },
      { status: 400 }
    );
  }
  if (devueltosReq.length === 0) {
    return NextResponse.json(
      { error: 'Selecciona al menos una prenda para devolver o cambiar.' },
      { status: 400 }
    );
  }
  if (modo === 'cambio' && entregadosReq.length === 0) {
    return NextResponse.json(
      { error: 'Selecciona al menos una prenda nueva para entregar en el cambio.' },
      { status: 400 }
    );
  }

  const supabase = getServerSupabase();

  // 1. Cargar venta real con detalles y ajustes previos
  const { data: venta, error: vErr } = await supabase
    .from('ventas')
    .select('*, detalles_venta(*), ajustes_venta(*)')
    .eq('id', ventaId)
    .maybeSingle();

  if (vErr) {
    return NextResponse.json({ error: vErr.message || 'Error consultando venta.' }, { status: 500 });
  }
  if (!venta) {
    return NextResponse.json({ error: 'No se encontró la venta.' }, { status: 404 });
  }
  if (venta.estado === 'anulada') {
    return NextResponse.json(
      { error: 'Esta venta ya fue anulada por completo desde otro dispositivo.' },
      { status: 409 }
    );
  }

  // 2. Reconstruir pool de prendas retornables y precios oficiales desde BD
  const detalles = Array.isArray(venta.detalles_venta) ? venta.detalles_venta : [];
  const ajustesPrevios = (Array.isArray(venta.ajustes_venta) ? venta.ajustes_venta : []).sort(
    (a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );

  const yaDevueltoMap = new Map<string, number>();
  for (const aj of ajustesPrevios) {
    for (const item of aj.items_devueltos || []) {
      const key = item.variante_id
        ? `id:${item.variante_id}`
        : `name:${item.nombre_producto}::${item.talla}`;
      yaDevueltoMap.set(key, (yaDevueltoMap.get(key) || 0) + (Number(item.cantidad) || 0));
    }
  }

  const poolRaw: PoolEntry[] = detalles.map((det: any) => ({
    variante_id: det.variante_id || null,
    producto_id: null,
    nombre_producto: det.nombre_producto,
    talla: det.talla,
    cantidad_comprada: Number(det.cantidad) || 0,
    cantidad_disponible: 0,
    valor_unitario: Math.round((Number(det.subtotal) || 0) / Math.max(1, Number(det.cantidad) || 1)),
  }));

  for (const aj of ajustesPrevios) {
    for (const ent of aj.items_entregados || []) {
      const qty = Number(ent.cantidad) || 0;
      if (qty <= 0) continue;
      poolRaw.push({
        variante_id: ent.variante_id || null,
        producto_id: ent.producto_id || null,
        nombre_producto: ent.nombre_producto,
        talla: ent.talla,
        cantidad_comprada: qty,
        cantidad_disponible: 0,
        valor_unitario: Math.round(
          Number(ent.valor_unitario) || (Number(ent.subtotal) || 0) / Math.max(1, qty)
        ),
      });
    }
  }

  const poolMap = new Map<string, { disponible: number; valor_unitario: number; entry: PoolEntry }>();
  let totalUnidadesDisponibles = 0;

  for (const entry of poolRaw) {
    const key = entry.variante_id
      ? `id:${entry.variante_id}`
      : `name:${entry.nombre_producto}::${entry.talla}`;
    const yaDev = yaDevueltoMap.get(key) || 0;
    const disp = Math.max(0, entry.cantidad_comprada - yaDev);
    yaDevueltoMap.set(key, Math.max(0, yaDev - entry.cantidad_comprada));
    totalUnidadesDisponibles += disp;

    const existing = poolMap.get(key);
    if (existing) {
      existing.disponible += disp;
      if (disp > 0) existing.valor_unitario = entry.valor_unitario;
    } else {
      poolMap.set(key, { disponible: disp, valor_unitario: entry.valor_unitario, entry });
    }
  }

  // 3. Validar cada ítem devuelto contra el pool real en BD (nunca confiar en el precio del cliente)
  const itemsDevueltosPayload: any[] = [];
  const consumedFromPool = new Map<string, number>();
  const returnedGoodByVar = new Map<string, number>();
  let valorDevuelto = 0;
  let totalUnidadesDevueltasAhora = 0;

  for (const raw of devueltosReq) {
    const varianteId = raw.variante_id ? String(raw.variante_id).trim() : null;
    const nombreProducto = String(raw.nombre_producto || '').trim();
    const talla = String(raw.talla || '').trim();
    const cantidad = Math.floor(Number(raw.cantidad) || 0);
    const condicion = VALID_CONDICIONES.has(raw.condicion) ? raw.condicion : 'buen_estado';

    if (cantidad <= 0) {
      return NextResponse.json(
        { error: 'Hay prendas devueltas con cantidad inválida.' },
        { status: 400 }
      );
    }

    const key = varianteId ? `id:${varianteId}` : `name:${nombreProducto}::${talla}`;
    const poolInfo = poolMap.get(key);
    if (!poolInfo) {
      return NextResponse.json(
        {
          error: `La prenda "${nombreProducto || talla}" no pertenece a esta venta.`,
        },
        { status: 400 }
      );
    }

    const prevUsed = consumedFromPool.get(key) || 0;
    if (prevUsed + cantidad > poolInfo.disponible) {
      return NextResponse.json(
        {
          error: `Cantidad inválida para devolver ${poolInfo.entry.nombre_producto} (T.${poolInfo.entry.talla}). Disponible para devolver: ${poolInfo.disponible}.`,
        },
        { status: 409 }
      );
    }
    consumedFromPool.set(key, prevUsed + cantidad);

    const subtotal = poolInfo.valor_unitario * cantidad;
    valorDevuelto += subtotal;
    totalUnidadesDevueltasAhora += cantidad;

    if (condicion === 'buen_estado' && poolInfo.entry.variante_id) {
      returnedGoodByVar.set(
        poolInfo.entry.variante_id,
        (returnedGoodByVar.get(poolInfo.entry.variante_id) || 0) + cantidad
      );
    }

    itemsDevueltosPayload.push({
      variante_id: poolInfo.entry.variante_id,
      producto_id: poolInfo.entry.producto_id || raw.producto_id || null,
      nombre_producto: poolInfo.entry.nombre_producto,
      talla: poolInfo.entry.talla,
      cantidad,
      valor_unitario: poolInfo.valor_unitario,
      subtotal,
      condicion,
    });
  }

  // 4. Validar ítems de reemplazo contra precios y stock oficiales en BD
  const itemsEntregadosPayload: any[] = [];
  let valorEntregado = 0;

  if (modo === 'cambio') {
    const requestedByVar = new Map<string, number>();

    for (const raw of entregadosReq) {
      const varianteId = String(raw.variante_id || '').trim();
      const cantidad = Math.floor(Number(raw.cantidad) || 0);
      const loteId = raw.lote_id ? String(raw.lote_id).trim() : null;

      if (!varianteId || cantidad <= 0) {
        return NextResponse.json(
          { error: 'Hay prendas de reemplazo con variante o cantidad inválida.' },
          { status: 400 }
        );
      }

      const { data: varRow, error: varErr } = await supabase
        .from('variantes')
        .select('id, producto_id, precio, stock, talla, productos(nombre, colegios(nombre))')
        .eq('id', varianteId)
        .maybeSingle();

      if (varErr || !varRow) {
        return NextResponse.json(
          { error: 'No se encontró una de las prendas seleccionadas para reemplazo.' },
          { status: 404 }
        );
      }

      const acumVar = (requestedByVar.get(varianteId) || 0) + cantidad;
      requestedByVar.set(varianteId, acumVar);
      const stockEfectivo =
        (Number(varRow.stock) || 0) + (returnedGoodByVar.get(varianteId) || 0);
      if (stockEfectivo < acumVar) {
        const prodNombre = (varRow as any).productos?.nombre || raw.nombre_producto || 'Prenda';
        return NextResponse.json(
          {
            error: `Stock insuficiente para ${prodNombre} Talla ${varRow.talla}. Disponible: ${stockEfectivo}.`,
          },
          { status: 409 }
        );
      }

      let codigoLoteValidado: string | null = null;
      let loteIdValidado: string | null = null;
      if (loteId) {
        const { data: loteRow } = await supabase
          .from('lotes_inventario')
          .select('id, variante_id, codigo_lote, cantidad_disponible')
          .eq('id', loteId)
          .maybeSingle();

        if (!loteRow || loteRow.variante_id !== varianteId) {
          return NextResponse.json(
            { error: 'El lote escaneado no corresponde a la prenda de reemplazo.' },
            { status: 409 }
          );
        }
        if ((Number(loteRow.cantidad_disponible) || 0) < cantidad) {
          return NextResponse.json(
            {
              error: `Stock insuficiente en lote ${loteRow.codigo_lote}. Disponible: ${loteRow.cantidad_disponible}.`,
            },
            { status: 409 }
          );
        }
        loteIdValidado = loteRow.id;
        codigoLoteValidado = loteRow.codigo_lote;
      }

      const prodObj = (varRow as any).productos;
      const colegioLabel = prodObj?.colegios?.nombre ? ` (${prodObj.colegios.nombre})` : '';
      const nombreOficial = prodObj?.nombre
        ? `${prodObj.nombre}${colegioLabel}`
        : String(raw.nombre_producto || 'Prenda');
      const precioOficial = Math.max(0, Number(varRow.precio) || 0);
      const subtotal = precioOficial * cantidad;
      valorEntregado += subtotal;

      itemsEntregadosPayload.push({
        variante_id: varianteId,
        producto_id: varRow.producto_id,
        lote_id: loteIdValidado,
        codigo_lote: codigoLoteValidado,
        nombre_producto: nombreOficial,
        talla: varRow.talla,
        cantidad,
        valor_unitario: precioOficial,
        subtotal,
      });
    }
  }

  // 5. Calcular diferencia y tipo de ajuste estrictamente en servidor
  const diferenciaMonto =
    modo === 'devolucion'
      ? -valorDevuelto
      : cambioManoAMano
        ? 0
        : valorEntregado - valorDevuelto;

  const quedanUnidadesSinDevolver =
    totalUnidadesDisponibles - totalUnidadesDevueltasAhora > 0;
  const tipoAjuste: 'cambio' | 'devolucion_parcial' | 'devolucion_total' =
    modo === 'cambio'
      ? 'cambio'
      : quedanUnidadesSinDevolver
        ? 'devolucion_parcial'
        : 'devolucion_total';
  const metodoAjuste: 'efectivo' | 'transferencia' | 'ninguno' =
    diferenciaMonto === 0 ? 'ninguno' : metodoPago;

  if (diferenciaMonto !== 0 && metodoPago === 'efectivo') {
    if (!sesionCajaActivaId) {
      return NextResponse.json(
        {
          error:
            'Debes tener un turno de caja abierto para recibir o entregar dinero en efectivo.',
        },
        { status: 400 }
      );
    }
    const { data: sesActiva } = await supabase
      .from('sesiones_caja')
      .select('id, usuario_id, estado')
      .eq('id', sesionCajaActivaId)
      .maybeSingle();

    if (!sesActiva || sesActiva.estado !== 'abierta') {
      return NextResponse.json(
        { error: 'Tu turno de caja actual no está abierto o no existe.' },
        { status: 400 }
      );
    }
    if (!isAdmin && sesActiva.usuario_id !== auth.user.id) {
      return NextResponse.json(
        { error: 'Solo puedes registrar movimientos en tu propio turno de caja.' },
        { status: 403 }
      );
    }
  }

  const autorizadorNombre = isAdmin ? auth.user.nombre : pinAuth!.authorizedByName;
  const autorizadorId = isAdmin ? auth.user.id : pinAuth!.authorizedByUserId;
  const numVentaFmt = formatNumeroVenta(venta.numero_venta, venta.id);

  // 6. Insertar registro maestro en ajustes_venta
  const { data: ajusteData, error: ajusteErr } = await supabase
    .from('ajustes_venta')
    .insert({
      venta_id: venta.id,
      numero_venta: venta.numero_venta || null,
      sesion_caja_id: sesionCajaActivaId,
      tipo: tipoAjuste,
      items_devueltos: itemsDevueltosPayload,
      items_entregados: itemsEntregadosPayload,
      diferencia_monto: diferenciaMonto,
      metodo_pago: metodoAjuste,
      motivo: `${motivo}${cambioManoAMano && modo === 'cambio' ? ' [Mano a mano $0]' : ''}`,
      autorizado_por: autorizadorNombre,
      registrado_por: auth.user.nombre,
    })
    .select('*')
    .single();

  if (ajusteErr) {
    if (ajusteErr.code === '42P01' || ajusteErr.message?.includes('ajustes_venta')) {
      return NextResponse.json(
        {
          error:
            'Aún falta ejecutar la migración SQL de la Sección 16 en Supabase para habilitar la tabla ajustes_venta.',
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: ajusteErr.message || 'No se pudo guardar el ajuste de venta.' },
      { status: 500 }
    );
  }

  // 7. Procesar inventario / lotes / Kardex valorizado; si falla, eliminar ajuste maestro
  try {
    await procesarAjusteVentaServer(supabase, {
      ventaId: venta.id,
      ajusteId: ajusteData.id,
      modo,
      numeroVenta: venta.numero_venta || null,
      numVentaFmt,
      motivo,
      autorizadorNombre,
      autorizadorId,
      devueltos: itemsDevueltosPayload,
      entregados: itemsEntregadosPayload,
    });
  } catch (invErr: any) {
    await supabase.from('ajustes_venta').delete().eq('id', ajusteData.id);
    return NextResponse.json(
      {
        error:
          'No se pudo actualizar el inventario para el cambio/devolución y la operación fue revertida: ' +
          (invErr?.message || 'Error interno'),
      },
      { status: 500 }
    );
  }

  // 8. Registrar movimiento físico en la caja actual abierta si hubo efectivo
  if (diferenciaMonto !== 0 && metodoPago === 'efectivo' && sesionCajaActivaId) {
    if (diferenciaMonto > 0) {
      const { error: movErr } = await supabase.from('movimientos_caja').insert({
        sesion_id: sesionCajaActivaId,
        tipo: 'ingreso',
        concepto: `Excedente cambio ${numVentaFmt} (${motivo})`,
        monto: diferenciaMonto,
      });
      if (movErr) {
        console.error('Error registrando ingreso de cambio en caja:', movErr.message);
      }
    } else {
      const egresoBase = {
        sesion_id: sesionCajaActivaId,
        tipo: 'egreso',
        concepto: `Devolución ${modo === 'cambio' ? 'saldo cambio' : 'dinero'} ${numVentaFmt} (${motivo})`,
        monto: Math.abs(diferenciaMonto),
      };
      let { error: movErr } = await supabase
        .from('movimientos_caja')
        .insert({ ...egresoBase, categoria_egreso: 'devolucion' });
      if (
        movErr &&
        (movErr.message?.includes('categoria_egreso') || movErr.code === 'PGRST204')
      ) {
        const retry = await supabase.from('movimientos_caja').insert(egresoBase);
        movErr = retry.error;
      }
      if (movErr) {
        console.error('Error registrando egreso de devolución en caja:', movErr.message);
      }
    }
  }

  // 9. Actualizar estado de la venta original
  const nuevoEstadoVenta =
    modo === 'cambio'
      ? 'con_cambio'
      : quedanUnidadesSinDevolver
        ? 'devolucion_parcial'
        : 'devolucion_total';

  await supabase.from('ventas').update({ estado: nuevoEstadoVenta }).eq('id', venta.id);

  const res = NextResponse.json({
    ok: true,
    ajuste: ajusteData,
    diferenciaMonto,
    tipoAjuste,
    metodoAjuste,
    autorizadoPor: autorizadorNombre,
    devueltos: itemsDevueltosPayload,
    entregados: itemsEntregadosPayload,
  });
  if (!isAdmin) {
    clearPinAuthCookie(res);
  }
  return res;
}
