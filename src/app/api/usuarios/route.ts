import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  getAuthenticatedUser,
  getServerSupabase,
  SAFE_USER_COLUMNS,
} from '@/lib/sessionServer';

export async function GET(req: NextRequest) {
  const auth = await getAuthenticatedUser(req);
  if (!auth) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const supabase = getServerSupabase();
  const isAdmin = auth.user.rol === 'admin';
  const columns = isAdmin
    ? SAFE_USER_COLUMNS
    : 'id, nombre, username, rol, activo';

  let query = supabase.from('usuarios').select(columns).order('rol').order('nombre');
  if (!isAdmin) {
    query = query.eq('activo', true);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ usuarios: data || [] });
}

export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser(req);
  if (!auth || auth.user.rol !== 'admin') {
    return NextResponse.json(
      { error: 'Solo un Administrador autenticado puede registrar empleados.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const nombre = String(body.nombre || '').trim();
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const rol = body.rol === 'admin' ? 'admin' : 'vendedor';
    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    const telefono = body.telefono ? String(body.telefono).trim() : null;
    const documento = body.documento ? String(body.documento).trim() : null;
    const pin = body.pin ? String(body.pin).trim() : '';

    if (!nombre || !username || !password) {
      return NextResponse.json(
        { error: 'Nombre, usuario y contraseña inicial son obligatorios.' },
        { status: 400 }
      );
    }

    if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
      return NextResponse.json(
        { error: 'El usuario debe tener 3-30 caracteres (solo letras, números, punto, guion o guion bajo, sin espacios).' },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: 'La contraseña debe tener al menos 6 caracteres.' },
        { status: 400 }
      );
    }

    if (rol === 'admin') {
      if (!/^\d{4}$/.test(pin)) {
        return NextResponse.json(
          { error: 'Los Administradores deben tener un PIN exprés explícito de 4 dígitos numéricos.' },
          { status: 400 }
        );
      }
      if (pin === '0000') {
        return NextResponse.json(
          { error: 'Por seguridad, el PIN de Administrador no puede ser 0000.' },
          { status: 400 }
        );
      }
    } else if (pin && !/^\d{4}$/.test(pin)) {
      return NextResponse.json(
        { error: 'El PIN rápido debe ser de exactamente 4 dígitos numéricos.' },
        { status: 400 }
      );
    }

    const supabase = getServerSupabase();

    const { data: existing } = await supabase
      .from('usuarios')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    if (existing) {
      return NextResponse.json(
        { error: `El usuario "${username}" ya está registrado. Elige otro nombre de usuario.` },
        { status: 409 }
      );
    }

    const password_hash = await bcrypt.hash(password, 10);
    const pin_hash = pin ? await bcrypt.hash(pin, 10) : null;

    const { data, error } = await supabase
      .from('usuarios')
      .insert({
        nombre,
        username,
        password_hash,
        email,
        telefono,
        documento,
        pin: pin_hash,
        rol,
        activo: true,
      })
      .select(SAFE_USER_COLUMNS)
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ usuario: data }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error al registrar empleado.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await getAuthenticatedUser(req);
  if (!auth || auth.user.rol !== 'admin') {
    return NextResponse.json(
      { error: 'Solo un Administrador autenticado puede modificar empleados.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const id = String(body.id || '');
    if (!id) {
      return NextResponse.json({ error: 'Falta el ID del usuario.' }, { status: 400 });
    }

    const updateFields: Record<string, any> = {};

    if (body.nombre !== undefined) {
      const nombre = String(body.nombre).trim();
      if (!nombre) return NextResponse.json({ error: 'El nombre no puede estar vacío.' }, { status: 400 });
      updateFields.nombre = nombre;
    }

    if (body.username !== undefined) {
      const username = String(body.username).trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
        return NextResponse.json(
          { error: 'El usuario debe tener 3-30 caracteres válidos sin espacios.' },
          { status: 400 }
        );
      }
      const supabaseCheck = getServerSupabase();
      const { data: dup } = await supabaseCheck
        .from('usuarios')
        .select('id')
        .eq('username', username)
        .neq('id', id)
        .maybeSingle();
      if (dup) {
        return NextResponse.json({ error: `El usuario "${username}" ya existe.` }, { status: 409 });
      }
      updateFields.username = username;
    }

    if (body.password !== undefined && String(body.password).length > 0) {
      const password = String(body.password);
      if (password.length < 6) {
        return NextResponse.json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' }, { status: 400 });
      }
      updateFields.password_hash = await bcrypt.hash(password, 10);
    }

    if (body.pin !== undefined && String(body.pin).trim().length > 0) {
      const pin = String(body.pin).trim();
      if (!/^\d{4}$/.test(pin)) {
        return NextResponse.json({ error: 'El PIN rápido debe tener 4 dígitos numéricos.' }, { status: 400 });
      }
      updateFields.pin = await bcrypt.hash(pin, 10);
    }

    if (body.rol !== undefined) {
      const nextRol = body.rol === 'admin' ? 'admin' : 'vendedor';
      if (id === auth.user.id && nextRol !== 'admin') {
        return NextResponse.json(
          { error: 'No puedes quitarte el rol de Administrador mientras tienes la sesión iniciada.' },
          { status: 400 }
        );
      }
      updateFields.rol = nextRol;
    }

    if (body.email !== undefined) {
      updateFields.email = body.email ? String(body.email).trim().toLowerCase() : null;
    }

    if (body.telefono !== undefined) {
      updateFields.telefono = body.telefono ? String(body.telefono).trim() : null;
    }

    if (body.documento !== undefined) {
      updateFields.documento = body.documento ? String(body.documento).trim() : null;
    }

    if (body.activo !== undefined) {
      // Evitar que el propio admin se desactive a sí mismo por accidente
      if (id === auth.user.id && body.activo === false) {
        return NextResponse.json(
          { error: 'No puedes desactivar tu propio usuario mientras tienes la sesión iniciada.' },
          { status: 400 }
        );
      }
      updateFields.activo = Boolean(body.activo);
    }

    const supabase = getServerSupabase();

    // Garantizar que siempre quede al menos un Administrador activo en el sistema
    if (updateFields.activo === false || updateFields.rol === 'vendedor') {
      const { data: targetUser } = await supabase
        .from('usuarios')
        .select('id, rol, activo')
        .eq('id', id)
        .maybeSingle();

      if (targetUser && targetUser.rol === 'admin' && targetUser.activo) {
        const { count: otherAdmins } = await supabase
          .from('usuarios')
          .select('id', { count: 'exact', head: true })
          .eq('rol', 'admin')
          .eq('activo', true)
          .neq('id', id);

        if ((otherAdmins ?? 0) === 0) {
          return NextResponse.json(
            { error: 'Debe existir al menos un Administrador activo en el sistema.' },
            { status: 400 }
          );
        }
      }
    }

    const { data, error } = await supabase
      .from('usuarios')
      .update(updateFields)
      .eq('id', id)
      .select(SAFE_USER_COLUMNS)
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ usuario: data });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error al actualizar empleado.' },
      { status: 500 }
    );
  }
}
