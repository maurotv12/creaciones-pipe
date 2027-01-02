import { NextRequest, NextResponse } from 'next/server';
import {
  clearPinAuthCookie,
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
  'insumos_historial_precios',
  'fichas_tecnicas',
  'ficha_tecnica_items',
  'gastos_fijos',
  'lotes_inventario',
  'detalle_venta_lotes',
  'presupuestos_mensuales',
  'presupuesto_items_lote',
  'gastos_fijos_ejecucion',
]);

const ADMIN_ONLY_TABLES = new Set([
  'insumos',
  'insumos_historial_precios',
  'fichas_tecnicas',
  'ficha_tecnica_items',
  'gastos_fijos',
  'detalle_venta_lotes',
  'pedidos_confeccion',
  'presupuestos_mensuales',
  'presupuesto_items_lote',
  'gastos_fijos_ejecucion',
]);

const ADMIN_ONLY_EMBED_TABLES = new Set([
  ...Array.from(ADMIN_ONLY_TABLES),
  'movimientos_inventario',
  'prendas_revision',
  'sesiones_caja',
  'movimientos_caja',
  'abonos',
]);

const VALID_CATEGORIAS_EGRESO = new Set([
  'gasto_operativo',
  'compra_insumos',
  'pago_gasto_fijo',
  'retiro_socio',
  'devolucion',
]);

const SENSITIVE_COLUMNS_FOR_VENDEDOR = new Set([
  'costo_unitario',
  'costo_estimado',
  'costo_total',
  'ficha_snapshot',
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
  const inventarioPinAuth = verifyPinAuthToken(pinCookie, auth.user.id, 'inventario_crear');
  const hasInventarioPin = isAdmin || Boolean(inventarioPinAuth);

  // Validar select si viene especificado
  if (body.select !== undefined) {
    if (!isValidSelect(body.select)) {
      return forbidden('Selección de columnas no permitida.');
    }
    if (!isAdmin) {
      const lowerSel = body.select.toLowerCase();
      for (const restricted of Array.from(ADMIN_ONLY_EMBED_TABLES)) {
        if (lowerSel.includes(restricted)) {
          return forbidden('Acceso exclusivo de Administrador.');
        }
      }
    }
  }

  // Validar filtros básicos y bloquear oráculos de costos para no-admin
  const filters = Array.isArray(body.filters) ? body.filters : [];
  for (const f of filters) {
    if (!isValidColumn(f.column)) {
      return NextResponse.json(
        { data: null, error: { message: 'Columna de filtro inválida.', code: '400' } },
        { status: 400 }
      );
    }
    if (!isAdmin && SENSITIVE_COLUMNS_FOR_VENDEDOR.has(f.column)) {
      return forbidden('No tienes permisos para filtrar por columnas confidenciales.');
    }
  }

  // Bloquear ordenamiento por columnas confidenciales para no-admin
  if (!isAdmin && Array.isArray(body.orders)) {
    for (const ord of body.orders) {
      if (ord?.column && SENSITIVE_COLUMNS_FOR_VENDEDOR.has(ord.column)) {
        return forbidden('No tienes permisos para ordenar por columnas confidenciales.');
      }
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
    if (action === 'insert' && !hasInventarioPin) {
      return forbidden('Crear colegios o prendas requiere permisos o PIN de Administrador.');
    }
    if ((action === 'update' || action === 'delete') && !isAdmin) {
      return forbidden('Solo el Administrador puede modificar o eliminar colegios y prendas.');
    }
  }

  // 4. Variantes (precios, costos, stock, QR)
  if (table === 'variantes') {
    if ((action === 'update' || action === 'delete') && !isAdmin) {
      return forbidden('Solo el Administrador puede modificar o eliminar tallas, precios, costos o stock.');
    }
    if (action === 'insert') {
      if (!hasInventarioPin) {
        return forbidden('Agregar tallas requiere permisos o PIN de Administrador.');
      }
      if (!isAdmin && payload) {
        const rows = Array.isArray(payload) ? payload : [payload];
        rows.forEach((r: any) => {
          if (r && typeof r === 'object') delete r.costo_unitario;
        });
      }
    }
  }

  // 5. Sesiones de Caja
  if (table === 'sesiones_caja') {
    if (action === 'delete') return forbidden();
    if (action === 'update' && !isAdmin) {
      return forbidden('El cierre de caja debe realizarse a través de /api/caja/cerrar.');
    }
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

      const montoApertura = Number(payload.monto_apertura);
      if (!Number.isFinite(montoApertura) || montoApertura < 0) {
        return NextResponse.json(
          { data: null, error: { message: 'El monto de apertura debe ser un número válido mayor o igual a 0.', code: '400' } },
          { status: 400 }
        );
      }

      const targetUserId = isAdmin ? payload.usuario_id || auth.user.id : auth.user.id;
      const targetUserName = isAdmin
        ? payload.usuario_nombre || auth.user.nombre
        : auth.user.nombre;

      payload = {
        usuario_id: targetUserId,
        usuario_nombre: targetUserName,
        monto_apertura: montoApertura,
        estado: 'abierta',
        fecha_apertura: new Date().toISOString(),
      };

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

  // 6. Movimientos de Caja
  if (table === 'movimientos_caja') {
    if (action === 'update' || action === 'delete') return forbidden();
    if (!isAdmin && action === 'select') {
      const { data: misSesiones } = await supabase
        .from('sesiones_caja')
        .select('id')
        .eq('usuario_id', auth.user.id);
      const sessionIds = (misSesiones || []).map((s: any) => s.id).filter(Boolean);
      if (sessionIds.length === 0) {
        return NextResponse.json({ data: [], error: null, count: 0 });
      }
      filters.push({ op: 'in', column: 'sesion_id', value: sessionIds });
    }
    if (action === 'insert') {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return NextResponse.json(
          { data: null, error: { message: 'Datos de movimiento de caja inválidos.', code: '400' } },
          { status: 400 }
        );
      }
      const sesionId = String(payload.sesion_id || '').trim();
      const tipo = payload.tipo;
      const concepto = String(payload.concepto || '').trim();
      const monto = Number(payload.monto);
      const categoriaEgreso = payload.categoria_egreso;

      if (!sesionId) {
        return forbidden('Debes especificar una sesión de caja válida.');
      }
      if (tipo !== 'ingreso' && tipo !== 'egreso') {
        return NextResponse.json(
          { data: null, error: { message: 'Tipo de movimiento de caja inválido.', code: '400' } },
          { status: 400 }
        );
      }
      if (!concepto) {
        return NextResponse.json(
          { data: null, error: { message: 'El concepto del movimiento es obligatorio.', code: '400' } },
          { status: 400 }
        );
      }
      if (!Number.isFinite(monto) || monto <= 0) {
        return NextResponse.json(
          { data: null, error: { message: 'El monto debe ser un número mayor a 0.', code: '400' } },
          { status: 400 }
        );
      }
      if (categoriaEgreso !== undefined && !VALID_CATEGORIAS_EGRESO.has(String(categoriaEgreso))) {
        return NextResponse.json(
          { data: null, error: { message: 'Categoría de egreso inválida.', code: '400' } },
          { status: 400 }
        );
      }

      const { data: ses } = await supabase
        .from('sesiones_caja')
        .select('id, usuario_id, estado')
        .eq('id', sesionId)
        .maybeSingle();

      if (!ses || ses.estado !== 'abierta') {
        return forbidden('Solo puedes registrar movimientos en una caja abierta.');
      }
      if (!isAdmin && ses.usuario_id !== auth.user.id) {
        return forbidden('Solo puedes registrar movimientos en tu propia caja abierta.');
      }

      payload = {
        sesion_id: sesionId,
        tipo,
        concepto,
        monto,
        ...(categoriaEgreso !== undefined ? { categoria_egreso: categoriaEgreso } : {}),
      };
    }
  }

  // 7. Ventas (las inserciones vía /api/pos/venta; anulaciones/ajustes vía endpoints dedicados)
  if (table === 'ventas') {
    if (action === 'insert') {
      return forbidden('Las ventas solo pueden registrarse a través de /api/pos/venta.');
    }
    if (action === 'delete') return forbidden();
    if (action === 'update' && !isAdmin) {
      return forbidden('Anular o modificar una venta debe realizarse a través de los endpoints autorizados.');
    }
  }

  // 8. Detalles de Venta (solo lectura; las inserciones se hacen dentro de registrar_venta_pos)
  if (table === 'detalles_venta') {
    if (action === 'insert') {
      return forbidden('Los detalles de venta solo pueden registrarse a través de /api/pos/venta.');
    }
    if (action === 'update' || action === 'delete') return forbidden();
  }

  // 9. Ajustes de Venta (cambios y devoluciones solo vía /api/ventas/ajuste)
  if (table === 'ajustes_venta') {
    if (action === 'update' || action === 'delete') return forbidden();
    if (action === 'insert' && !isAdmin) {
      return forbidden('Registrar cambios o devoluciones debe realizarse a través de /api/ventas/ajuste.');
    }
  }

  // 10. Prendas en Revisión / Arreglo (exclusivo de Administrador)
  if (table === 'prendas_revision') {
    if (!isAdmin) {
      return forbidden('La bandeja de revisión y arreglos es exclusiva del Administrador.');
    }
    if (action === 'delete') return forbidden();
  }

  // 11. Pedidos de Confección (exclusivo de Administrador; también cubierto por ADMIN_ONLY_TABLES)
  if (table === 'pedidos_confeccion') {
    if (action === 'delete') return forbidden();
  }

  // 12. Abonos (creación exclusiva de Admin; vendedores solo leen los de sus propias sesiones de caja para arqueo)
  if (table === 'abonos') {
    if (action === 'update' || action === 'delete') return forbidden();
    if (!isAdmin && action === 'insert') {
      return forbidden('Registrar abonos de confección es exclusivo del Administrador.');
    }
    if (!isAdmin && action === 'select') {
      const { data: misSesiones } = await supabase
        .from('sesiones_caja')
        .select('id')
        .eq('usuario_id', auth.user.id);
      const sessionIds = (misSesiones || []).map((s: any) => s.id).filter(Boolean);
      if (sessionIds.length === 0) {
        return NextResponse.json({ data: [], error: null, count: 0 });
      }
      filters.push({ op: 'in', column: 'sesion_caja_id', value: sessionIds });
    }
  }

  // 13. Clientes
  if (table === 'clientes') {
    if (action === 'delete' && !isAdmin) return forbidden();
    if (!isAdmin && action === 'update') {
      const hasIdEq = filters.some((f) => f.op === 'eq' && f.column === 'id' && Boolean(f.value));
      if (!hasIdEq) {
        return forbidden('Actualizar un cliente requiere especificar su ID exacto.');
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return NextResponse.json(
          { data: null, error: { message: 'Datos de cliente inválidos.', code: '400' } },
          { status: 400 }
        );
      }
      const allowedClienteKeys = new Set([
        'nombre',
        'telefono',
        'notas',
        'total_compras',
        'ultima_compra_at',
      ]);
      const cleanPayload: Record<string, any> = {};
      for (const [k, v] of Object.entries(payload)) {
        if (allowedClienteKeys.has(k)) cleanPayload[k] = v;
      }
      if (Object.keys(cleanPayload).length === 0) {
        return NextResponse.json(
          { data: null, error: { message: 'No hay campos permitidos para actualizar.', code: '400' } },
          { status: 400 }
        );
      }
      payload = cleanPayload;
    }
  }

  // 14. Movimientos de Inventario (Kardex exclusivo de Administrador)
  if (table === 'movimientos_inventario') {
    if (!isAdmin) {
      return forbidden('El historial Kardex es exclusivo del Administrador.');
    }
    if (action === 'update' || action === 'delete') return forbidden();
  }

  // 15. Lotes de Inventario (lectura autenticada sin costos para vendedor; mutaciones solo Admin vía API dedicada)
  if (table === 'lotes_inventario') {
    if (action !== 'select' && !isAdmin) {
      return forbidden('Solo el Administrador puede modificar lotes de inventario.');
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
    const res = NextResponse.json({
      data: safeData,
      error: null,
      count: count ?? null,
    });
    if (!isAdmin && table === 'colegios' && action === 'insert' && inventarioPinAuth) {
      clearPinAuthCookie(res);
    }
    return res;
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
