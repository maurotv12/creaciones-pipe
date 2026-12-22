import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  createSessionToken,
  getServerSupabase,
  getSessionTtlMs,
  SAFE_USER_COLUMNS,
  setSessionCookie,
} from '@/lib/sessionServer';
import {
  checkRateLimit,
  clearRateLimit,
  getClientIp,
  recordFailedAttempt,
} from '@/lib/rateLimit';

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const MAX_ATTEMPTS_PER_USER = 8;
const MAX_ATTEMPTS_PER_IP = 20;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const identifier = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const remember = Boolean(body.remember);

    if (!identifier || !password) {
      return NextResponse.json(
        { error: 'Ingresa tu usuario y contraseña.' },
        { status: 400 }
      );
    }

    const clientIp = getClientIp(req);
    const userLimitKey = `login:user:${clientIp}:${identifier}`;
    const ipLimitKey = `login:ip:${clientIp}`;

    const userRate = checkRateLimit(userLimitKey, MAX_ATTEMPTS_PER_USER, LOGIN_WINDOW_MS);
    const ipRate = checkRateLimit(ipLimitKey, MAX_ATTEMPTS_PER_IP, LOGIN_WINDOW_MS);
    if (!userRate.allowed || !ipRate.allowed) {
      const retryAfter = Math.max(userRate.retryAfterSec, ipRate.retryAfterSec);
      const mins = Math.max(1, Math.ceil(retryAfter / 60));
      return NextResponse.json(
        {
          error: `Demasiados intentos fallidos. Espera ${mins} minuto(s) antes de volver a intentar.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(retryAfter) },
        }
      );
    }

    const supabase = getServerSupabase();

    // Buscar por username (y si incluye @ y no hubo coincidencia, intentar por email)
    // Nunca seleccionar ni devolver el campo `pin` en el login
    const userCols = `${SAFE_USER_COLUMNS}, password_hash`;
    let { data: user, error } = await supabase
      .from('usuarios')
      .select(userCols)
      .eq('username', identifier)
      .limit(1)
      .maybeSingle();

    if (!error && !user && identifier.includes('@')) {
      const emailRes = await supabase
        .from('usuarios')
        .select(userCols)
        .eq('email', identifier)
        .limit(1)
        .maybeSingle();
      user = emailRes.data;
      error = emailRes.error;
    }

    if (error) {
      if (error.message?.includes('username') || error.code === '42703') {
        return NextResponse.json(
          {
            error:
              'Falta ejecutar la migración de usuarios en Supabase SQL Editor (Sección 14 de supabase_schema.sql).',
          },
          { status: 500 }
        );
      }
      return NextResponse.json({ error: 'Error consultando usuario: ' + error.message }, { status: 500 });
    }

    if (!user) {
      recordFailedAttempt(userLimitKey, LOGIN_WINDOW_MS);
      recordFailedAttempt(ipLimitKey, LOGIN_WINDOW_MS);
      return NextResponse.json(
        { error: 'Usuario o contraseña incorrectos.' },
        { status: 401 }
      );
    }

    if (!user.activo) {
      return NextResponse.json(
        { error: 'Esta cuenta está desactivada. Contacta al Administrador.' },
        { status: 403 }
      );
    }

    if (!user.password_hash) {
      return NextResponse.json(
        { error: 'Este usuario aún no tiene contraseña asignada. Pídele al Administrador configurar una.' },
        { status: 401 }
      );
    }

    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      recordFailedAttempt(userLimitKey, LOGIN_WINDOW_MS);
      recordFailedAttempt(ipLimitKey, LOGIN_WINDOW_MS);
      return NextResponse.json(
        { error: 'Usuario o contraseña incorrectos.' },
        { status: 401 }
      );
    }

    clearRateLimit(userLimitKey);
    clearRateLimit(ipLimitKey);

    const { password_hash: _omit, ...safeUser } = user;
    const token = createSessionToken(user.id, user.rol, remember);

    const res = NextResponse.json({
      user: safeUser,
      remember,
      expiresAt: Date.now() + getSessionTtlMs(remember),
    });
    setSessionCookie(res, req, token, remember);
    return res;
  } catch (err: any) {
    console.error('Login error:', err);
    return NextResponse.json(
      { error: 'No se pudo procesar el inicio de sesión.' },
      { status: 500 }
    );
  }
}
