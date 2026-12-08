import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  getServerSupabase,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '@/lib/sessionServer';

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json(
      { error: 'Sesión inválida o expirada.' },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const currentPassword = String(body.currentPassword || '');
    const newPassword = body.newPassword ? String(body.newPassword) : '';
    const newPin = body.newPin ? String(body.newPin).trim() : '';

    if (!currentPassword) {
      return NextResponse.json(
        { error: 'Debes ingresar tu contraseña actual para confirmar.' },
        { status: 400 }
      );
    }

    if (!newPassword && !newPin) {
      return NextResponse.json(
        { error: 'Ingresa una nueva contraseña o un nuevo PIN para actualizar.' },
        { status: 400 }
      );
    }

    if (newPassword && newPassword.length < 6) {
      return NextResponse.json(
        { error: 'La nueva contraseña debe tener al menos 6 caracteres.' },
        { status: 400 }
      );
    }

    if (newPin) {
      if (session.rol !== 'admin') {
        return NextResponse.json(
          { error: 'Solo los administradores utilizan PIN de autorización exprés.' },
          { status: 403 }
        );
      }
      if (!/^\d{4}$/.test(newPin)) {
        return NextResponse.json(
          { error: 'El PIN exprés debe tener exactamente 4 dígitos numéricos.' },
          { status: 400 }
        );
      }
    }

    const supabase = getServerSupabase();
    const { data: user, error: userErr } = await supabase
      .from('usuarios')
      .select('id, password_hash')
      .eq('id', session.userId)
      .maybeSingle();

    if (userErr || !user || !user.password_hash) {
      return NextResponse.json(
        { error: 'No se pudo validar tu usuario.' },
        { status: 404 }
      );
    }

    const validPass = await bcrypt.compare(currentPassword, user.password_hash);
    if (!validPass) {
      return NextResponse.json(
        { error: 'La contraseña actual es incorrecta.' },
        { status: 401 }
      );
    }

    const updateFields: Record<string, string> = {};
    if (newPassword) {
      updateFields.password_hash = await bcrypt.hash(newPassword, 10);
    }
    if (newPin) {
      updateFields.pin = await bcrypt.hash(newPin, 10);
    }

    const { error: updErr } = await supabase
      .from('usuarios')
      .update(updateFields)
      .eq('id', session.userId);

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error actualizando credenciales.' },
      { status: 500 }
    );
  }
}
