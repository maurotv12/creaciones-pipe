import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  getAuthenticatedUser,
  getServerSupabase,
} from '@/lib/sessionServer';
import {
  checkRateLimit,
  clearRateLimit,
  getClientIp,
  recordFailedAttempt,
} from '@/lib/rateLimit';

const CHANGE_CREDS_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const MAX_CHANGE_CREDS_ATTEMPTS = 5;

export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser(req);
  if (!auth) {
    return NextResponse.json(
      { error: 'Sesión inválida, expirada o cuenta inactiva.' },
      { status: 401 }
    );
  }

  const clientIp = getClientIp(req);
  const limitKey = `change-creds:${auth.user.id}:${clientIp}`;
  const rate = checkRateLimit(limitKey, MAX_CHANGE_CREDS_ATTEMPTS, CHANGE_CREDS_WINDOW_MS);
  if (!rate.allowed) {
    const mins = Math.max(1, Math.ceil(rate.retryAfterSec / 60));
    return NextResponse.json(
      {
        error: `Demasiados intentos fallidos. Espera ${mins} minuto(s) antes de volver a intentar.`,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSec) },
      }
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
      if (auth.user.rol !== 'admin') {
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
      .eq('id', auth.user.id)
      .maybeSingle();

    if (userErr || !user || !user.password_hash) {
      return NextResponse.json(
        { error: 'No se pudo validar tu usuario.' },
        { status: 404 }
      );
    }

    const validPass = await bcrypt.compare(currentPassword, user.password_hash);
    if (!validPass) {
      recordFailedAttempt(limitKey, CHANGE_CREDS_WINDOW_MS);
      return NextResponse.json(
        { error: 'La contraseña actual es incorrecta.' },
        { status: 401 }
      );
    }

    clearRateLimit(limitKey);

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
      .eq('id', auth.user.id);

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
