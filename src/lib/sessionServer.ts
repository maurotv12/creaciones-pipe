import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';

// Evita demoras/timeouts IPv6 Happy Eyeballs en Node.js 20/22 al conectar con Supabase en macOS
try {
  dns.setDefaultResultOrder('ipv4first');
  if (typeof net.setDefaultAutoSelectFamily === 'function') {
    net.setDefaultAutoSelectFamily(false);
  }
} catch {
  // Ignorar si no aplica en el runtime
}

export const SESSION_COOKIE_NAME = 'pipe_session';
export const PIN_AUTH_COOKIE_NAME = 'pipe_pin_auth';
export const SESSION_TIMEOUT_MS = 8 * 60 * 60 * 1000; // 8 horas de inactividad por defecto
export const REMEMBER_DEVICE_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000; // 7 días si recuerda dispositivo
export const PIN_AUTH_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutos de ventana tras PIN de Administrador

export interface SessionPayload {
  userId: string;
  rol: 'admin' | 'vendedor';
  remember?: boolean;
  iat: number;
  exp: number;
}

export type PinAuthScope = 'descuento' | 'anulacion' | 'ajuste_venta' | 'inventario_crear';

export interface PinAuthPayload {
  grantedToUserId: string;
  authorizedByUserId: string;
  authorizedByName: string;
  scope: PinAuthScope;
  iat: number;
  exp: number;
}

function getSecretKey(): Buffer {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Configuración insegura: la variable de entorno AUTH_SECRET es obligatoria en producción (mínimo 16 caracteres).'
    );
  }
  // Fallback exclusivo para entorno de desarrollo local
  return crypto
    .createHash('sha256')
    .update('creaciones-pipe-local-dev-secret-2026')
    .digest();
}

export function getSessionTtlMs(remember?: boolean): number {
  return remember ? REMEMBER_DEVICE_TIMEOUT_MS : SESSION_TIMEOUT_MS;
}

export function createSessionToken(
  userId: string,
  rol: 'admin' | 'vendedor',
  remember = false
): string {
  const now = Date.now();
  const ttl = getSessionTtlMs(remember);
  const payload: SessionPayload = {
    userId,
    rol,
    remember: Boolean(remember),
    iat: now,
    exp: now + ttl,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecretKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token?: string | null): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;

    const expectedSig = crypto.createHmac('sha256', getSecretKey()).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);

    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.userId || !payload.exp || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function isHttpsRequest(req: NextRequest): boolean {
  const forwardedProto = req.headers.get('x-forwarded-proto');
  if (forwardedProto) return forwardedProto.split(',')[0].trim() === 'https';
  return req.url.startsWith('https://');
}

/**
 * Emite cookie de sesión HttpOnly:
 * - remember = false: cookie de sesión del navegador (sin maxAge, se destruye al cerrar navegador completo + 8h inactividad).
 * - remember = true: cookie persistente por 7 días en el dispositivo (sobrevive cierre de navegador o apagado).
 */
export function setSessionCookie(
  res: NextResponse,
  req: NextRequest,
  token: string,
  remember = false
): void {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: isHttpsRequest(req),
    ...(remember ? { maxAge: Math.floor(REMEMBER_DEVICE_TIMEOUT_MS / 1000) } : {}),
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  res.cookies.set({
    name: PIN_AUTH_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export function createPinAuthToken(
  grantedToUserId: string,
  authorizedByUserId: string,
  authorizedByName: string,
  scope: PinAuthScope
): string {
  const now = Date.now();
  const payload: PinAuthPayload = {
    grantedToUserId,
    authorizedByUserId,
    authorizedByName,
    scope,
    iat: now,
    exp: now + PIN_AUTH_TIMEOUT_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecretKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyPinAuthToken(
  token: string | undefined | null,
  expectedUserId: string,
  requiredScope?: PinAuthScope
): PinAuthPayload | null {
  if (!token || !token.includes('.')) return null;
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;

    const expectedSig = crypto.createHmac('sha256', getSecretKey()).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);

    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PinAuthPayload;
    if (
      !payload.grantedToUserId ||
      payload.grantedToUserId !== expectedUserId ||
      !payload.scope ||
      (requiredScope && payload.scope !== requiredScope) ||
      !payload.exp ||
      Date.now() > payload.exp
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function clearPinAuthCookie(res: NextResponse): void {
  res.cookies.set({
    name: PIN_AUTH_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export function setPinAuthCookie(res: NextResponse, req: NextRequest, token: string): void {
  res.cookies.set({
    name: PIN_AUTH_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: isHttpsRequest(req),
    maxAge: Math.floor(PIN_AUTH_TIMEOUT_MS / 1000),
  });
}

export function getServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceRoleKey && process.env.NODE_ENV === 'production') {
    throw new Error(
      'Configuración insegura: la variable de entorno SUPABASE_SERVICE_ROLE_KEY es obligatoria en producción.'
    );
  }
  const key =
    serviceRoleKey ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    '';
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export const SAFE_USER_COLUMNS =
  'id, nombre, username, email, telefono, documento, rol, activo, created_at';

export interface AuthenticatedUser {
  id: string;
  nombre: string;
  username?: string | null;
  email?: string | null;
  telefono?: string | null;
  documento?: string | null;
  rol: 'admin' | 'vendedor';
  activo: boolean;
  created_at?: string;
}

/**
 * Valida la cookie HttpOnly y revalida en Supabase que el usuario siga activo
 * y devuelve su rol vigente desde base de datos (no confía ciegamente en la cookie).
 */
export async function getAuthenticatedUser(
  req: NextRequest
): Promise<{ user: AuthenticatedUser; session: SessionPayload } | null> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(token);
  if (!session) return null;

  try {
    const supabase = getServerSupabase();
    const { data: user, error } = await supabase
      .from('usuarios')
      .select(SAFE_USER_COLUMNS)
      .eq('id', session.userId)
      .maybeSingle();

    if (error || !user || !user.activo) {
      return null;
    }

    return {
      user: user as AuthenticatedUser,
      session,
    };
  } catch {
    return null;
  }
}
