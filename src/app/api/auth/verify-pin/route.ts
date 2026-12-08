import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  getServerSupabase,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '@/lib/sessionServer';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = verifySessionToken(token);
    if (!session) {
      return NextResponse.json(
        { success: false, message: 'Tu sesión ha expirado. Inicia sesión nuevamente.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const pin = String(body.pin || '').trim();
    const userId = body.userId ? String(body.userId) : undefined;
    const requiredRole = body.requiredRole === 'admin' || body.requiredRole === 'vendedor'
      ? body.requiredRole
      : 'admin';

    if (!pin || pin.length !== 4) {
      return NextResponse.json(
        { success: false, message: 'Ingresa un PIN válido de 4 dígitos.' },
        { status: 400 }
      );
    }

    const supabase = getServerSupabase();
    let query = supabase
      .from('usuarios')
      .select('id, nombre, username, rol, pin, activo')
      .eq('activo', true)
      .eq('rol', requiredRole);

    if (userId) {
      query = query.eq('id', userId);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { success: false, message: 'Error verificando PIN.' },
        { status: 500 }
      );
    }

    let matched: (typeof data extends (infer T)[] ? T : any) | undefined;
    for (const u of data || []) {
      if (!u.pin) continue;
      if (u.pin.startsWith('$2')) {
        const ok = await bcrypt.compare(pin, u.pin);
        if (ok) {
          matched = u;
          break;
        }
      } else if (u.pin === pin) {
        matched = u;
        break;
      }
    }
    if (!matched) {
      return NextResponse.json(
        { success: false, message: 'PIN incorrecto. Intenta de nuevo.' },
        { status: 401 }
      );
    }

    return NextResponse.json({
      success: true,
      authorizedUser: {
        id: matched.id,
        nombre: matched.nombre,
        username: matched.username,
        rol: matched.rol,
        activo: matched.activo,
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, message: 'Error procesando autorización exprés.' },
      { status: 500 }
    );
  }
}
