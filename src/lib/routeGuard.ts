import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  getServerSupabase,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from './sessionServer';

/**
 * Guardián de rutas exclusivas de Administrador en el servidor (Server Components).
 *
 * - Si no hay sesión válida, permite renderizar el Shell para que muestre <LoginScreen />
 *   sin exponer datos ni contenido protegido.
 * - Si hay sesión válida con rol distinto de 'admin' (o el usuario fue desactivado / degradado
 *   en la base de datos), redirige inmediatamente a `/pos` desde el servidor.
 */
export async function enforceAdminRoute(): Promise<void> {
  const cookieStore = cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(token);

  if (!payload) {
    return;
  }

  if (payload.rol !== 'admin') {
    redirect('/pos');
  }

  try {
    const supabase = getServerSupabase();
    const { data, error } = await supabase
      .from('usuarios')
      .select('rol, activo')
      .eq('id', payload.userId)
      .maybeSingle();

    if (!error) {
      if (!data || !data.activo || data.rol !== 'admin') {
        redirect('/pos');
      }
    }
  } catch (err: any) {
    // Re-lanzar redirects internos de Next.js (NEXT_REDIRECT)
    if (err?.digest && String(err.digest).startsWith('NEXT_REDIRECT')) {
      throw err;
    }
    // Si hay caída temporal de red/BD, no bloquear el Shell:
    // AppShell mostrará el aviso sin conexión y las APIs siguen protegiendo los datos.
  }
}
