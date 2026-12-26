import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  getServerSupabase,
  PIN_AUTH_COOKIE_NAME,
  verifyPinAuthToken,
} from '@/lib/sessionServer';

type DbAction = 'select' | 'insert' | 'update' | 'delete';
type FilterOp = 'eq' | 'neq' | 'in' | 'gte' | 'lte' | 'lt' | 'gt' | 'not' | 'ilike';

interface DbFilter {
  op: FilterOp;
  column: string;
  value?: any;
  notOp?: string;
}

interface DbOrder {
  column: string;
  ascending?: boolean;
}

interface DbRequestBody {
  table: string;
  action: DbAction;
  select?: string;
  selectOptions?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean };
  payload?: any;
  filters?: DbFilter[];
  orders?: DbOrder[];
  limit?: number;
  single?: boolean;
  maybeSingle?: boolean;
}

const ALLOWED_TABLES = new Set([
  'colegios',
  'categorias',
  'productos',
  'variantes',
  'sesiones_caja',
  'movimientos_caja',
  'ventas',
  'detalles_venta',
  'pedidos_confeccion',
  'abonos',
  'configuracion_negocio',
  'movimientos_inventario',
  'ajustes_venta',
  'prendas_revision',
  'clientes',
  'insumos',
  'fichas_tecnicas',
  'ficha_tecnica_items',
  'gastos_fijos',
]);

const ADMIN_ONLY_TABLES = new Set([
  'insumos',
  'fichas_tecnicas',
  'ficha_tecnica_items',
  'gastos_fijos',
]);

const SENSITIVE_COLUMNS_FOR_VENDEDOR = new Set([
  'costo_unitario',
  'costo_estimado',
]);

const SAFE_COLUMN_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const SAFE_SELECT_RE = /^[a-zA-Z0-9_*,()\s:!-]+$/;
const ALLOWED_NOT_OPS = new Set(['is', 'eq', 'neq', 'in', 'ilike']);

function isValidColumn(col: unknown): col is string {
  return typeof col === 'string' && SAFE_COLUMN_RE.test(col);
}

function isValidSelect(sel: unknown): sel is string {
  if (typeof sel !== 'string' || sel.length === 0 || sel.length > 500) return false;
  if (!SAFE_SELECT_RE.test(sel)) return false;
  // Nunca permitir incrustar la tabla usuarios ni tablas financieras por relación
  const lower = sel.toLowerCase();
  if (lower.includes('usuarios')) return false;
  return true;
}

function stripSensitiveFields(data: any): any {
  if (Array.isArray(data)) {
    return data.map(stripSensitiveFields);
  }
  if (data && typeof data === 'object') {
    const out: Record<string, any> = {};
    for (const [key, val] of Object.entries(data)) {
      if (SENSITIVE_COLUMNS_FOR_VENDEDOR.has(key)) continue;
      out[key] = stripSensitiveFields(val);
    }
    return out;
  }
  return data;
}

function forbidden(message = 'No tienes permisos para realizar esta acción.') {
  return NextResponse.json(
    { data: null, error: { message, code: '42501' } },
    { status: 403 }
  );
}

export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser(req);
  if (!auth) {
    return NextResponse.json(
      { data: null, error: { message: 'Sesión inválida o expirada.', code: '401' } },
      { status: 401 }
    );
  }

  let body: DbRequestBody;
  try {
    body = (await req.json()) as DbRequestBody;
  } catch {
    return NextResponse.json(
      { data: null, error: { message: 'Solicitud JSON inválida.', code: '400' } },
      { status: 400 }
    );
  }

  const { table, action } = body;
  if (!table || !ALLOWED_TABLES.has(table)) {
    return forbidden('Acceso denegado a la tabla solicitada.');
  }

  if (!['select', 'insert', 'update', 'delete'].includes(action)) {
    return NextResponse.json(
      { data: null, error: { message: 'Operación no permitida.', code: '400' } },
      { status: 400 }
    );
  }

  const isAdmin = auth.user.rol === 'admin';
  const pinCookie = req.cookies.get(PIN_AUTH_COOKIE_NAME)?.value;
  const pinAuth = verifyPinAuthToken(pinCookie, auth.user.id);
  const hasAdminPrivilege = isAdmin || Boolean(pinAuth);

  // Validar select si viene especificado
  if (body.select !== undefined) {
    if (!isValidSelect(body.select)) {
      return forbidden('Selección de columnas no permitida.');
    }
    if (!isAdmin) {
      const lowerSel = body.select.toLowerCase();
      for (const restricted of Array.from(ADMIN_ONLY_TABLES)) {
        if (lowerSel.includes(restricted)) {
          return forbidden('Acceso exclusivo de Administrador.');
        }
      }
    }
  }

  // Validar filtros básicos
  const filters = Array.isArray(body.filters) ? body.filters : [];
  for (const f of filters) {
    if (!isValidColumn(f.column)) {
      return NextResponse.json(
        { data: null, error: { message: 'Columna de filtro inválida.', code: '400' } },
        { status: 400 }
      );
    }
  }

  // Requerir al menos un filtro en update y delete para evitar mutaciones masivas accidentales
  if ((action === 'update' || action === 'delete') && filters.length === 0) {
    return NextResponse.json(
      { data: null, error: { message: 'Faltan condiciones de filtro para modificar o eliminar.', code: '400' } },
      { status: 400 }
    );
  }

  const supabase = getServerSupabase();
  let payload = body.payload;

  // =========================================================================
  // MATRIZ ESTRICTA DE PERMISOS POR TABLA Y ROL (RBAC EN SERVIDOR)
  // =========================================================================

  // 1. Tablas 100% exclusivas de Administrador
  if (ADMIN_ONLY_TABLES.has(table) && !isAdmin) {
    return forbidden('Este módulo es exclusivo del Administrador.');
  }

  // 2. Configuración del negocio y Categorías
  if (table === 'configuracion_negocio') {
    if (action === 'delete') return forbidden();
    if (action !== 'select' && !isAdmin) return forbidden();
  }

  if (table === 'categorias') {
    if (action !== 'select' && !isAdmin) return forbidden();
  }

  // 3. Colegios y Productos
  if (table === 'colegios' || table === 'productos') {
    if (action === 'insert' && !hasAdminPrivilege) {
      return forbidden('Crear colegios o prendas requiere permisos o PIN de Administrador.');
    }
    if ((action === 'update' || action === 'delete') && !isAdmin) {
      return forbidden('Solo el Administrador puede modificar o eliminar colegios y prendas.');
    }
  }

  // 4. Variantes (precios, costos, stock, QR)
  if (table === 'variantes') {
    if (action === 'delete' && !isAdmin) return forbidden();
    if (action === 'insert') {
      if (!hasAdminPrivilege) {
        return forbidden('Agregar tallas requiere permisos o PIN de Administrador.');
      }
      if (!isAdmin && payload) {
        const rows = Array.isArray(payload) ? payload : [payload];
        rows.forEach((r: any) => {
          if (r && typeof r === 'object') delete r.costo_unitario;
        });
      }
    }
    if (action === 'update' && !isAdmin) {
      if (!hasAdminPrivilege) {
        return forbidden('Modificar stock, precios o tallas requiere autorización de Administrador.');
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return forbidden();
      }
      const keys = Object.keys(payload);
      const allowedKeys = new Set(['stock', 'codigo_qr']);
      if (keys.length === 0 || keys.some((k) => !allowedKeys.has(k))) {
        return forbidden('Solo el Administrador puede modificar precios, costos o tallas.');
      }
    }
  }

  // 5. Sesiones de Caja
  if (table === 'sesiones_caja') {
    if (action === 'delete') return forbidden();
    if (!isAdmin && action === 'select') {
      // Un vendedor solo puede consultar sus propias sesiones de caja
      filters.push({ op: 'eq', column: 'usuario_id', value: auth.user.id });
    }
    if (action === 'insert') {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return NextResponse.json(
          { data: null, error: { message: 'Datos de sesión de caja inválidos.', code: '400' } },
          { status: 400 }
        );
      }

      const targetUserId = isAdmin ? payload.usuario_id || auth.user.id : auth.user.id;
      const targetUserName = isAdmin
        ? payload.usuario_nombre || auth.user.nombre
        : auth.user.nombre;

      payload = {
        ...payload,
        usuario_id: targetUserId,
        usuario_nombre: targetUserName,
      };

      const estadoNuevo = payload.estado ?? 'abierta';
      if (estadoNuevo === 'abierta') {
        const { data: abiertaExistente } = await supabase
          .from('sesiones_caja')
          .select('id')
          .eq('usuario_id', targetUserId)
          .eq('estado', 'abierta')
          .limit(1)
          .maybeSingle();

        if (abiertaExistente) {
          return NextResponse.json(
            {
              data: null,
              error: {
                message: 'Ya tienes un turno de caja abierto. Se cargará tu turno actual.',
                code: '23505',
              },
            },
            { status: 409 }
          );
        }
      }
    }
    if (!isAdmin && action === 'update') {
      // Un vendedor solo puede cerrar/actualizar su propia sesión de caja
      filters.push({ op: 'eq', column: 'usuario_id', value: auth.user.id });
    }
  }

  // 6. Movimientos de Caja
  if (table === 'movimientos_caja') {
    if (action === 'update' || action === 'delete') return forbidden();
    if (!isAdmin && action === 'insert') {
      const sesionId = payload?.sesion_id;
      if (!sesionId) {
        return forbidden('Debes especificar una sesión de caja válida.');
      }
      const { data: ses } = await supabase
        .from('sesiones_caja')
        .select('id, usuario_id, estado')
        .eq('id', sesionId)
        .maybeSingle();
      if (!ses || ses.usuario_id !== auth.user.id || ses.estado !== 'abierta') {
        return forbidden('Solo puedes registrar movimientos en tu propia caja abierta.');
      }
    }
  }

  // 7. Ventas
  if (table === 'ventas') {
    if (action === 'delete') return forbidden();
    if (action === 'insert' && !isAdmin && payload && typeof payload === 'object') {
      payload = {
        ...payload,
        vendedor_id: auth.user.id,
        vendedor_nombre: auth.user.nombre,
        registrado_por_nombre: auth.user.nombre,
      };
    }
    if (action === 'update' && !hasAdminPrivilege) {
      return forbidden('Anular o modificar una venta requiere autorización de Administrador.');
    }
  }

  // 8. Detalles de Venta (validar descuentos con PIN y asegurar costo_unitario real en servidor)
  if (table === 'detalles_venta') {
    if (action === 'update' || action === 'delete') return forbidden();
    if (action === 'insert' && payload) {
      const rows: any[] = Array.isArray(payload) ? payload : [payload];

      if (!hasAdminPrivilege) {
        const tieneDescuento = rows.some((r) => Number(r?.descuento) > 0);
        if (tieneDescuento) {
          return forbidden('Aplicar descuentos manuales requiere PIN de Administrador.');
        }
      }

      // Inyectar costo_unitario real desde variantes en el servidor para no perder trazabilidad
      // aunque al vendedor no se le envíe el costo al navegador
      const varianteIds = Array.from(
        new Set(rows.map((r) => r?.variante_id).filter((id): id is string => Boolean(id)))
      );
      if (varianteIds.length > 0) {
        const { data: varsCost } = await supabase
          .from('variantes')
          .select('id, costo_unitario')
          .in('id', varianteIds);
        const costMap = new Map<string, number>();
        (varsCost || []).forEach((v: any) =>
          costMap.set(v.id, Number(v.costo_unitario) || 0)
        );
        rows.forEach((r) => {
          if (r && r.variante_id && (!isAdmin || !(Number(r.costo_unitario) > 0))) {
            r.costo_unitario = costMap.get(r.variante_id) ?? 0;
          }
        });
      }
      payload = Array.isArray(body.payload) ? rows : rows[0];
    }
  }

  // 9. Ajustes de Venta (cambios y devoluciones)
  if (table === 'ajustes_venta') {
    if (action === 'update' || action === 'delete') return forbidden();
    if (action === 'insert' && !hasAdminPrivilege) {
      return forbidden('Registrar cambios o devoluciones requiere PIN de Administrador.');
    }
  }

  // 10. Prendas en Revisión / Arreglo
  if (table === 'prendas_revision') {
    if (action === 'delete') return forbidden();
    if ((action === 'select' || action === 'update') && !isAdmin) {
      return forbidden('La bandeja de revisión y arreglos es exclusiva del Administrador.');
    }
    if (action === 'insert' && !hasAdminPrivilege) {
      return forbidden('Registrar prendas en revisión requiere autorización de Administrador.');
    }
  }

  // 11. Pedidos de Confección
  if (table === 'pedidos_confeccion') {
    if (action === 'delete') return forbidden();
    if (!isAdmin && action === 'insert' && payload && typeof payload === 'object') {
      payload = { ...payload, costo_estimado: 0 };
    }
    if (!isAdmin && action === 'update' && payload && typeof payload === 'object') {
      if (payload.estado === 'anulado' && !hasAdminPrivilege) {
        return forbidden('Anular un pedido de confección requiere PIN de Administrador.');
      }
      const { costo_estimado: _omit, ...safePayload } = payload;
      payload = safePayload;
    }
  }

  // 12. Abonos
  if (table === 'abonos') {
    if (action === 'update' || action === 'delete') return forbidden();
  }

  // 13. Clientes
  if (table === 'clientes') {
    if (action === 'delete' && !isAdmin) return forbidden();
  }

  // 14. Movimientos de Inventario (Kardex)
  if (table === 'movimientos_inventario') {
    if (action === 'update' || action === 'delete') return forbidden();
    if (action === 'select' && !isAdmin) {
      return forbidden('El historial Kardex es exclusivo del Administrador.');
    }
  }

  // =========================================================================
  // EJECUCIÓN DE LA CONSULTA CONTRA SUPABASE (SERVICE ROLE)
  // =========================================================================
  try {
    let query: any;
    const fromRef = supabase.from(table);

    if (action === 'select') {
      query = fromRef.select(body.select || '*', body.selectOptions);
    } else if (action === 'insert') {
      query = fromRef.insert(payload);
      if (body.select !== undefined) {
        query = query.select(body.select || '*');
      }
    } else if (action === 'update') {
      query = fromRef.update(payload);
    } else {
      query = fromRef.delete();
    }

    for (const f of filters) {
      switch (f.op) {
        case 'eq':
          query = query.eq(f.column, f.value);
          break;
        case 'neq':
          query = query.neq(f.column, f.value);
          break;
        case 'in':
          query = query.in(f.column, Array.isArray(f.value) ? f.value : []);
          break;
        case 'gte':
          query = query.gte(f.column, f.value);
          break;
        case 'lte':
          query = query.lte(f.column, f.value);
          break;
        case 'lt':
          query = query.lt(f.column, f.value);
          break;
        case 'gt':
          query = query.gt(f.column, f.value);
          break;
        case 'ilike':
          query = query.ilike(f.column, f.value);
          break;
        case 'not':
          if (f.notOp && ALLOWED_NOT_OPS.has(f.notOp)) {
            query = query.not(f.column, f.notOp, f.value);
          }
          break;
      }
    }

    if ((action === 'update' || action === 'delete') && body.select !== undefined) {
      query = query.select(body.select || '*');
    }

    if (Array.isArray(body.orders)) {
      for (const ord of body.orders) {
        if (isValidColumn(ord.column)) {
          query = query.order(ord.column, { ascending: ord.ascending ?? true });
        }
      }
    }

    if (typeof body.limit === 'number' && body.limit > 0) {
      query = query.limit(Math.min(body.limit, 10000));
    }

    if (body.single) {
      query = query.single();
    } else if (body.maybeSingle) {
      query = query.maybeSingle();
    }

    const { data, error, count } = await query;

    if (error) {
      return NextResponse.json({
        data: null,
        error: {
          message: error.message,
          code: error.code,
          details: error.details,
          hint: error.hint,
        },
        count: count ?? null,
      });
    }

    const safeData = isAdmin ? data : stripSensitiveFields(data);
    return NextResponse.json({
      data: safeData,
      error: null,
      count: count ?? null,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        data: null,
        error: { message: err?.message || 'Error ejecutando operación en base de datos.' },
      },
      { status: 500 }
    );
  }
}
