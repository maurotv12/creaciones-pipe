import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, getServerSupabase } from '@/lib/sessionServer';
import { getDesglosePagoVenta } from '@/lib/formatters';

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

  const sesionId = String(body.sesion_id || '').trim();
  const montoCierre = Number(body.monto_cierre);
  const observaciones =
    typeof body.observaciones === 'string' && body.observaciones.trim()
      ? body.observaciones.trim()
      : null;

  if (!sesionId) {
    return NextResponse.json({ error: 'Falta el ID de la sesión de caja.' }, { status: 400 });
  }

  if (!Number.isFinite(montoCierre) || montoCierre < 0) {
    return NextResponse.json(
      { error: 'El valor de dinero físico contado debe ser un número válido mayor o igual a 0.' },
      { status: 400 }
    );
  }

  const supabase = getServerSupabase();
  const isAdmin = auth.user.rol === 'admin';

  // 1. Verificar existencia, estado abierto y propiedad
  const { data: sesion, error: sesErr } = await supabase
    .from('sesiones_caja')
    .select('*')
    .eq('id', sesionId)
    .maybeSingle();

  if (sesErr) {
    return NextResponse.json({ error: 'Error consultando sesión de caja.' }, { status: 500 });
  }

  if (!sesion) {
    return NextResponse.json({ error: 'No se encontró la sesión de caja.' }, { status: 404 });
  }

  if (!isAdmin && sesion.usuario_id !== auth.user.id) {
    return NextResponse.json(
      { error: 'No tienes permisos para cerrar la caja de otro usuario.' },
      { status: 403 }
    );
  }

  if (sesion.estado !== 'abierta') {
    return NextResponse.json(
      { error: 'Este turno de caja ya fue cerrado.' },
      { status: 409 }
    );
  }

  // 2. Recalcular el arqueo completo estrictamente en servidor con datos frescos
  const [venRes, aboRes, movRes] = await Promise.all([
    supabase
      .from('ventas')
      .select('total, metodo_pago, monto_efectivo, monto_transferencia, cambio, estado')
      .eq('sesion_caja_id', sesionId),
    supabase
      .from('abonos')
      .select('monto, metodo_pago')
      .eq('sesion_caja_id', sesionId),
    supabase
      .from('movimientos_caja')
      .select('tipo, monto')
      .eq('sesion_id', sesionId),
  ]);

  if (venRes.error || aboRes.error || movRes.error) {
    return NextResponse.json(
      { error: 'No se pudieron calcular los movimientos frescos de la caja.' },
      { status: 500 }
    );
  }

  const ventasValidas = (venRes.data || []).filter((v: any) => v.estado !== 'anulada');
  const ventasEfectivo = ventasValidas.reduce(
    (acc: number, v: any) => acc + getDesglosePagoVenta(v).efectivo,
    0
  );
  const abonosEfectivo = (aboRes.data || [])
    .filter((a: any) => a.metodo_pago === 'efectivo')
    .reduce((acc: number, a: any) => acc + (Number(a.monto) || 0), 0);
  const ingresosExtra = (movRes.data || [])
    .filter((m: any) => m.tipo === 'ingreso')
    .reduce((acc: number, m: any) => acc + (Number(m.monto) || 0), 0);
  const egresos = (movRes.data || [])
    .filter((m: any) => m.tipo === 'egreso')
    .reduce((acc: number, m: any) => acc + (Number(m.monto) || 0), 0);

  const montoApertura = Number(sesion.monto_apertura) || 0;
  const efectivoEsperado = Math.round(
    (montoApertura + ventasEfectivo + abonosEfectivo + ingresosExtra - egresos) * 100
  ) / 100;
  const montoCierreClean = Math.round(montoCierre * 100) / 100;
  const diferencia = Math.round((montoCierreClean - efectivoEsperado) * 100) / 100;

  const finalObservaciones =
    isAdmin && sesion.usuario_id !== auth.user.id
      ? `Cierre administrativo por ${auth.user.nombre}${observaciones ? `: ${observaciones}` : ''}`
      : observaciones;

  // 3. Actualización condicional atómica (solo si sigue 'abierta')
  const { data: updatedSesion, error: updErr } = await supabase
    .from('sesiones_caja')
    .update({
      monto_cierre: montoCierreClean,
      monto_esperado: efectivoEsperado,
      diferencia,
      observaciones: finalObservaciones,
      fecha_cierre: new Date().toISOString(),
      estado: 'cerrada',
    })
    .eq('id', sesionId)
    .eq('estado', 'abierta')
    .select('*')
    .maybeSingle();

  if (updErr) {
    return NextResponse.json(
      { error: updErr.message || 'Error al cerrar la caja.' },
      { status: 500 }
    );
  }

  if (!updatedSesion) {
    return NextResponse.json(
      { error: 'Este turno de caja ya fue cerrado.' },
      { status: 409 }
    );
  }

  return NextResponse.json({
    sesion: updatedSesion,
    resumen: {
      ventasEfectivo,
      abonosEfectivo,
      ingresosExtra,
      egresos,
      efectivoEsperado,
      diferencia,
    },
  });
}
