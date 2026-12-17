import { NextRequest, NextResponse } from 'next/server';
import {
  clearSessionCookie,
  createSessionToken,
  getServerSupabase,
  getSessionTtlMs,
  SAFE_USER_COLUMNS,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifySessionToken,
} from '@/lib/sessionServer';

async function handleSessionCheck(req: NextRequest, extendActivity: boolean) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(token);

  if (!payload) {
    const res = NextResponse.json({ user: null, expired: Boolean(token) });
    if (token) clearSessionCookie(res);
    return res;
  }

  try {
    const supabase = getServerSupabase();
    const { data: user, error } = await supabase
      .from('usuarios')
      .select(SAFE_USER_COLUMNS)
      .eq('id', payload.userId)
      .maybeSingle();

    if (error || !user || !user.activo) {
      const res = NextResponse.json({ user: null });
      clearSessionCookie(res);
      return res;
    }

    const remember = Boolean(payload.remember);
    const newExp = extendActivity ? Date.now() + getSessionTtlMs(remember) : payload.exp;
    const res = NextResponse.json({ user, remember, expiresAt: newExp });

    if (extendActivity) {
      const refreshedToken = createSessionToken(user.id, user.rol, remember);
      setSessionCookie(res, req, refreshedToken, remember);
    }

    return res;
  } catch (err) {
    console.error('Session check error:', err);
    return NextResponse.json({ user: null, error: 'db_unreachable' }, { status: 503 });
  }
}

export async function GET(req: NextRequest) {
  // Al abrir/recargar la página cuenta como actividad si la sesión aún no expiró (< 2h)
  return handleSessionCheck(req, true);
}

export async function POST(req: NextRequest) {
  // Heartbeat explícito de actividad del usuario para renovar la ventana de 2 horas
  return handleSessionCheck(req, true);
}
