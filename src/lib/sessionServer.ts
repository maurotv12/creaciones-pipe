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
export const SESSION_TIMEOUT_MS = 2 * 60 * 60 * 1000; // 2 horas de inactividad / sesión

export interface SessionPayload {
  userId: string;
  rol: 'admin' | 'vendedor';
  iat: number;
  exp: number;
}

function getSecretKey(): Buffer {
  const raw =
    process.env.AUTH_SECRET ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    'creaciones-pipe-local-dev-secret-2026';
  return crypto.createHash('sha256').update(raw).digest();
}

export function createSessionToken(userId: string, rol: 'admin' | 'vendedor'): string {
  const now = Date.now();
  const payload: SessionPayload = {
    userId,
    rol,
    iat: now,
    exp: now + SESSION_TIMEOUT_MS,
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
 * Emite cookie de sesión del navegador (SIN maxAge/expires para que dure entre pestañas
 * pero se destruya al cerrar completamente el navegador, sumado al límite de 2h en el token).
 */
export function setSessionCookie(res: NextResponse, req: NextRequest, token: string): void {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: isHttpsRequest(req),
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
}

export function getServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    '';
  return createClient(url, key);
}

export const SAFE_USER_COLUMNS =
  'id, nombre, username, email, telefono, documento, rol, activo, created_at';
