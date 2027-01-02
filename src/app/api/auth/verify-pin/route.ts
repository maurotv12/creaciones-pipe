import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  createPinAuthToken,
  getAuthenticatedUser,
  getServerSupabase,
  PinAuthScope,
  setPinAuthCookie,
} from '@/lib/sessionServer';

const ALLOWED_SCOPES = new Set<PinAuthScope>([
  'descuento',
  'anulacion',
  'ajuste_venta',
  'inventario_crear',
]);
import {
  checkRateLimit,
  clearRateLimit,
  getClientIp,
  recordFailedAttempt,
} from '@/lib/rateLimit';

const PIN_WINDOW_MS = 10 * 60 * 1000; // 10 minutos
const MAX_PIN_ATTEMPTS = 5;

function safePlainEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(req);
    if (!auth) {
      return NextResponse.json(
        { success: false, message: 'Tu sesión ha expirado o tu cuenta está inactiva. Inicia sesión nuevamente.' },
        { status: 401 }
      );
    }

    const clientIp = getClientIp(req);
    const pinLimitKey = `pin:${auth.user.id}:${clientIp}`;
    const rate = checkRateLimit(pinLimitKey, MAX_PIN_ATTEMPTS, PIN_WINDOW_MS);
    if (!rate.allowed) {
      const mins = Math.max(1, Math.ceil(rate.retryAfterSec / 60));
      return NextResponse.json(
        {
          success: false,
          message: `Demasiados intentos de PIN fallidos. Espera ${mins} minuto(s) para reintentar.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSec) },
        }
      );
    }

    const body = await req.json();
    const pin = String(body.pin || '').trim();
    const userId = body.userId ? String(body.userId) : undefined;
    const requiredRole = body.requiredRole === 'admin' || body.requiredRole === 'vendedor'
      ? body.requiredRole
      : 'admin';
    const rawScope = typeof body.scope === 'string' ? body.scope.trim() : '';
    const scope = ALLOWED_SCOPES.has(rawScope as PinAuthScope)
      ? (rawScope as PinAuthScope)
      : null;

    if (requiredRole === 'admin' && !scope) {
      return NextResponse.json(
        { success: false, message: 'Alcance de autorización PIN inválido.' },
        { status: 400 }
      );
    }

    if (!/^\d{4}$/.test(pin)) {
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
    let needsHashUpgrade = false;
    for (const u of data || []) {
      if (!u.pin) continue;
      if (u.pin.startsWith('$2')) {
        const ok = await bcrypt.compare(pin, u.pin);
        if (ok) {
          matched = u;
          break;
        }
      } else if (safePlainEquals(u.pin, pin)) {
        matched = u;
        needsHashUpgrade = true;
        break;
      }
    }

    if (!matched) {
      recordFailedAttempt(pinLimitKey, PIN_WINDOW_MS);
      return NextResponse.json(
        { success: false, message: 'PIN incorrecto. Intenta de nuevo.' },
        { status: 401 }
      );
    }

    clearRateLimit(pinLimitKey);

    // Migrar automáticamente PIN heredado en texto plano a hash bcrypt
    if (needsHashUpgrade) {
      try {
        const hashedPin = await bcrypt.hash(pin, 10);
        await supabase.from('usuarios').update({ pin: hashedPin }).eq('id', matched.id);
      } catch {
        // No bloquear autorización si falla la actualización silenciosa
      }
    }

    const res = NextResponse.json({
      success: true,
      authorizedUser: {
        id: matched.id,
        nombre: matched.nombre,
        username: matched.username,
        rol: matched.rol,
        activo: matched.activo,
      },
    });

    // Emitir cookie HttpOnly efímera (5 min) acotada al alcance solicitado en servidor
    if (matched.rol === 'admin' && scope) {
      const pinToken = createPinAuthToken(auth.user.id, matched.id, matched.nombre, scope);
      setPinAuthCookie(res, req, pinToken);
    }

    return res;
  } catch {
    return NextResponse.json(
      { success: false, message: 'Error procesando autorización exprés.' },
      { status: 500 }
    );
  }
}
