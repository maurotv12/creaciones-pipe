import { NextRequest, NextResponse } from 'next/server';
import {
  clearPinAuthCookie,
  getAuthenticatedUser,
  getServerSupabase,
  PIN_AUTH_COOKIE_NAME,
  verifyPinAuthToken,
} from '@/lib/sessionServer';
import { formatNumeroVenta, getDesglosePagoVenta } from '@/lib/formatters';
import { restaurarVentaInventarioServer } from '@/lib/inventarioLotesServer';

const VALID_CONDICIONES = new Set(['buen_estado', 'arreglo', 'perdida_total']);

/**
 * Consulta segura de solo estado (no filtra montos ni usuarios):
 * permite a cualquier usuario autenticado saber si la caja original de una venta sigue abierta o ya cerró.
 */
export async function GET(req: NextRequest) {
  const auth = await getAuthenticatedUser(req);
  if (!auth) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const ventaId = req.nextUrl.searchParams.get('venta_id')?.trim();
  if (!ventaId) {
    return NextResponse.json({ error: 'Falta venta_id.' }, { status: 400 });
  }

  const supabase = getServerSupabase();
  const { data: venta, error: vErr } = await supabase
    .from('ventas')
    .select('sesion_caja_id')
    .eq('id', ventaId)
    .maybeSingle();

  if (vErr || !venta) {
    return NextResponse.json({ error: 'Venta no encontrada.' }, { status: 404 });
  }

  if (!venta.sesion_caja_id) {
    return NextResponse.json({ turnoOriginalCerrado: true });
  }

  const { data: sesRow } = await supabase
    .from('sesiones_caja')
    .select('estado')
    .eq('id', venta.sesion_caja_id)
    .maybeSingle();

  return NextResponse.json({
    turnoOriginalCerrado: !sesRow || sesRow.estado !== 'abierta',
  });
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
  const pinAuth = verifyPinAuthToken(pinCookie, auth.user.id, 'anulacion');

  if (!isAdmin && !pinAuth) {
    return NextResponse.json(
      { error: 'Anular una venta requiere autorización con PIN de Administrador.' },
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
  const motivo = String(body.motivo || '').trim();
  const condicion = String(body.condicion || 'buen_estado').trim() as
    | 'buen_estado'
    | 'arreglo'
    | 'perdida_total';
  const sesionCajaActivaId = body.sesion_caja_activa_id
    ? String(body.sesion_caja_activa_id).trim()
    : null;

  if (!ventaId) {
    return NextResponse.json({ error: 'Falta el ID de la venta.' }, { status: 400 });
  }
  if (!motivo) {
    return NextResponse.json(
      { error: 'Por favor ingresa un motivo para la anulación.' },
      { status: 400 }
    );
  }
  if (!VALID_CONDICIONES.has(condicion)) {
    return NextResponse.json({ error: 'Condición de prenda inválida.' }, { status: 400 });
  }

  const supabase = getServerSupabase();

  // 1. Leer venta y verificar si ya fue anulada o tiene ajustes previos
  const { data: venta, error: vErr } = await supabase
    .from('ventas')
    .select('*, ajustes_venta(id)')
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
      { error: 'Esta venta ya fue anulada anteriormente.' },
      { status: 409 }
    );
  }
  if (Array.isArray(venta.ajustes_venta) && venta.ajustes_venta.length > 0) {
    return NextResponse.json(
      {
        error:
          'Esta venta ya tiene cambios o devoluciones parciales registradas. Usa "Cambio / Devolución" para continuar ajustándola.',
      },
      { status: 409 }
    );
  }

  // 2. Verificar el estado REAL del turno original en servidor (evita doble descuento en caja)
  let esTurnoCerrado = !venta.sesion_caja_id;
  if (venta.sesion_caja_id) {
    const { data: sesOrig } = await supabase
      .from('sesiones_caja')
      .select('estado')
      .eq('id', venta.sesion_caja_id)
      .maybeSingle();
    esTurnoCerrado = !sesOrig || sesOrig.estado !== 'abierta';
  }

  const efectivoVenta = getDesglosePagoVenta(venta).efectivo;
  if (efectivoVenta > 0 && esTurnoCerrado) {
    if (!sesionCajaActivaId) {
      return NextResponse.json(
        {
          error:
            'Esta venta tuvo efectivo en un turno ya cerrado. Abre tu caja hoy antes de anularla para registrar la salida del dinero.',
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
        { error: 'Solo puedes registrar la devolución en tu propio turno de caja.' },
        { status: 403 }
      );
    }
  }

  const adminActor = isAdmin ? auth.user.nombre : pinAuth!.authorizedByName;
  const estadoPrevio = venta.estado || 'completada';
  const numFmt = formatNumeroVenta(venta.numero_venta, venta.id);

  // 3. Marcar venta como anulada condicionalmente
  const { data: anuladaRow, error: updErr } = await supabase
    .from('ventas')
    .update({
      estado: 'anulada',
      motivo_anulacion: motivo,
      anulada_at: new Date().toISOString(),
      anulada_por: adminActor,
    })
    .eq('id', ventaId)
    .neq('estado', 'anulada')
    .select('*')
    .maybeSingle();

  if (updErr) {
    return NextResponse.json(
      { error: updErr.message || 'Error marcando venta como anulada.' },
      { status: 500 }
    );
  }
  if (!anuladaRow) {
    return NextResponse.json(
      { error: 'No se pudo anular: es posible que esta venta ya haya sido anulada.' },
      { status: 409 }
    );
  }

  // 4. Restaurar stock/lotes y Kardex valorizado; si falla, revertir la anulación
  try {
    await restaurarVentaInventarioServer(supabase, {
      ventaId: venta.id,
      condicion,
      motivo,
      numeroVentaFmt: numFmt,
      numeroVenta: venta.numero_venta || null,
      usuarioId: auth.user.id,
      actorNombre: adminActor,
    });
  } catch (invErr: any) {
    await supabase
      .from('ventas')
      .update({
        estado: estadoPrevio,
        motivo_anulacion: null,
        anulada_at: null,
        anulada_por: null,
      })
      .eq('id', ventaId);

    return NextResponse.json(
      {
        error:
          'No se pudo restaurar el inventario, por lo que la anulación fue revertida: ' +
          (invErr?.message || 'Error interno'),
      },
      { status: 500 }
    );
  }

  // 5. Si tuvo efectivo y pertenecía a un turno YA CERRADO, registrar egreso en el turno abierto actual
  if (efectivoVenta > 0 && esTurnoCerrado && sesionCajaActivaId) {
    const egresoBase = {
      sesion_id: sesionCajaActivaId,
      tipo: 'egreso',
      concepto: `Anulación venta ${numFmt} (turno cerrado): ${motivo}`,
      monto: efectivoVenta,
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
      console.error('Error registrando egreso de anulación en caja:', movErr.message);
    }
  }

  const res = NextResponse.json({
    ok: true,
    venta: anuladaRow,
    anuladaPor: adminActor,
  });
  if (!isAdmin) {
    clearPinAuthCookie(res);
  }
  return res;
}
