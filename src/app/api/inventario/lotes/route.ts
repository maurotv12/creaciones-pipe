import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  getServerSupabase,
  PIN_AUTH_COOKIE_NAME,
  verifyPinAuthToken,
} from '@/lib/sessionServer';

const SENSITIVE_FIELDS = new Set(['costo_unitario', 'ficha_snapshot', 'costo_total']);

function stripSensitive(data: any): any {
  if (Array.isArray(data)) return data.map(stripSensitive);
  if (data && typeof data === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(data)) {
      if (SENSITIVE_FIELDS.has(k)) continue;
      out[k] = stripSensitive(v);
    }
    return out;
  }
  return data;
}

function isMissingRpcError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === '42883' || code === 'PGRST202' || msg.includes('could not find the function');
}

function isMissingTableError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

async function recalcularVarianteDesdeLotes(supabase: any, varianteId: string) {
  const { error: rpcErr } = await supabase.rpc('recalcular_resumen_variante', {
    p_variante_id: varianteId,
  });
  if (!rpcErr) return;

  // Fallback si la RPC no está disponible
  const { data: lotes } = await supabase
    .from('lotes_inventario')
    .select('cantidad_disponible, costo_unitario, created_at')
    .eq('variante_id', varianteId)
    .order('created_at', { ascending: false });

  if (!lotes || lotes.length === 0) return;

  const activos = lotes.filter((l: any) => (Number(l.cantidad_disponible) || 0) > 0);
  const stockTotal = activos.reduce(
    (s: number, l: any) => s + (Number(l.cantidad_disponible) || 0),
    0
  );
  if (stockTotal > 0) {
    const valorTotal = activos.reduce(
      (s: number, l: any) =>
        s + (Number(l.cantidad_disponible) || 0) * (Number(l.costo_unitario) || 0),
      0
    );
    const costoProm = Math.round((valorTotal / stockTotal) * 100) / 100;
    await supabase
      .from('variantes')
      .update({ stock: stockTotal, costo_unitario: costoProm })
      .eq('id', varianteId);
  } else {
    const ultimoCosto = Number(lotes[0]?.costo_unitario) || 0;
    await supabase
      .from('variantes')
      .update({ stock: 0, costo_unitario: ultimoCosto })
      .eq('id', varianteId);
  }
}

async function consumirFifo(
  supabase: any,
  varianteId: string,
  cantidad: number,
  fallbackCosto: number
): Promise<{
  slices: { lote_id: string; codigo_lote: string; cantidad: number; costo_unitario: number }[];
  costoUnitPromedio: number;
  costoTotal: number;
  codigoResumen: string | null;
  firstLoteId: string | null;
}> {
  const { data: lotes } = await supabase
    .from('lotes_inventario')
    .select('id, codigo_lote, cantidad_disponible, costo_unitario')
    .eq('variante_id', varianteId)
    .gt('cantidad_disponible', 0)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });

  let restante = cantidad;
  let costoAcum = 0;
  const slices: { lote_id: string; codigo_lote: string; cantidad: number; costo_unitario: number }[] = [];

  for (const lote of lotes || []) {
    if (restante <= 0) break;
    const disp = Number(lote.cantidad_disponible) || 0;
    const tomar = Math.min(disp, restante);
    if (tomar <= 0) continue;

    await supabase
      .from('lotes_inventario')
      .update({ cantidad_disponible: disp - tomar })
      .eq('id', lote.id);

    const cu = Number(lote.costo_unitario) || 0;
    costoAcum += cu * tomar;
    slices.push({
      lote_id: lote.id,
      codigo_lote: lote.codigo_lote,
      cantidad: tomar,
      costo_unitario: cu,
    });
    restante -= tomar;
  }

  if (restante > 0) {
    costoAcum += fallbackCosto * restante;
  }

  const costoUnitPromedio = cantidad > 0 ? Math.round((costoAcum / cantidad) * 100) / 100 : fallbackCosto;
  return {
    slices,
    costoUnitPromedio,
    costoTotal: Math.round(costoAcum * 100) / 100,
    codigoResumen: slices.length === 1 ? slices[0].codigo_lote : slices.length > 1 ? 'FIFO' : null,
    firstLoteId: slices.length === 1 ? slices[0].lote_id : null,
  };
}

export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser(req);
  if (!auth) {
    return NextResponse.json(
      { error: 'Sesión inválida o expirada.' },
      { status: 401 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud JSON inválida.' }, { status: 400 });
  }

  const isAdmin = auth.user.rol === 'admin';
  const pinCookie = req.cookies.get(PIN_AUTH_COOKIE_NAME)?.value;
  const pinAuth = verifyPinAuthToken(pinCookie, auth.user.id);
  const hasAdminPrivilege = isAdmin || Boolean(pinAuth);
  const actorNombre = isAdmin
    ? auth.user.nombre
    : pinAuth
      ? `${auth.user.nombre} (Aut. ${pinAuth.authorizedByName})`
      : auth.user.nombre;

  const action = String(body.action || '');
  const supabase = getServerSupabase();

  try {
    // ------------------------------------------------------------------
    // 1. CREAR LOTES NUEVOS (Producción, Compra o Stock Inicial)
    // ------------------------------------------------------------------
    if (action === 'crear') {
      if (!hasAdminPrivilege) {
        return NextResponse.json(
          { error: 'Crear lotes de inventario requiere permisos o PIN de Administrador.' },
          { status: 403 }
        );
      }

      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        return NextResponse.json({ error: 'No se recibieron lotes para crear.' }, { status: 400 });
      }

      const created: any[] = [];
      for (const item of items) {
        const varianteId = String(item.variante_id || '').trim();
        const cantidad = Math.floor(Number(item.cantidad) || 0);
        if (!varianteId || cantidad <= 0) continue;

        const costoUnit = isAdmin ? Math.max(0, Number(item.costo_unitario) || 0) : 0;
        const anioLote = Number(item.anio_lote) || new Date().getFullYear();

        const { data: lote, error: rpcErr } = await supabase.rpc('crear_lote_inventario', {
          p_variante_id: varianteId,
          p_producto_id: item.producto_id || null,
          p_producto_nombre: item.producto_nombre || 'Prenda',
          p_talla: item.talla || '',
          p_cantidad: cantidad,
          p_costo_unitario: costoUnit,
          p_anio_lote: anioLote,
          p_origen: item.origen || 'produccion',
          p_referencia: item.referencia || null,
          p_ficha_snapshot: item.ficha_snapshot || null,
          p_tipo_kardex: item.tipo_kardex || 'entrada_lote',
          p_motivo: item.motivo || null,
          p_usuario_id: auth.user.id,
          p_usuario_nombre: item.usuario_nombre || actorNombre,
        });

        if (rpcErr) {
          if (isMissingRpcError(rpcErr) || isMissingTableError(rpcErr)) {
            return NextResponse.json(
              {
                error:
                  'El sistema de lotes (función crear_lote_inventario) aún no está instalado en Supabase. Ejecuta la Sección 25 de supabase_schema.sql.',
                code: 'MISSING_MIGRATION',
              },
              { status: 503 }
            );
          }
          return NextResponse.json(
            { error: rpcErr.message || 'Error creando lote de inventario.' },
            { status: 400 }
          );
        }

        created.push(lote);
      }

      return NextResponse.json({
        lotes: isAdmin ? created : stripSensitive(created),
      });
    }

    // ------------------------------------------------------------------
    // 2. AJUSTAR STOCK (+1 / -1 / Conteo Físico) RECONCILIANDO LOTES FIFO
    // ------------------------------------------------------------------
    if (action === 'ajustar') {
      if (!isAdmin) {
        return NextResponse.json(
          { error: 'Solo el Administrador puede ajustar manualmente el stock.' },
          { status: 403 }
        );
      }

      const varianteId = String(body.variante_id || '').trim();
      const stockNuevoDeseado = Math.floor(Number(body.stock_nuevo));
      const tipoKardex = String(body.tipo_kardex || 'ajuste_manual');
      const motivo = String(body.motivo || '').trim();

      if (!varianteId || isNaN(stockNuevoDeseado) || stockNuevoDeseado < 0) {
        return NextResponse.json({ error: 'Datos de ajuste inválidos.' }, { status: 400 });
      }

      const { data: varRow, error: varErr } = await supabase
        .from('variantes')
        .select('id, producto_id, stock, costo_unitario, talla, productos(nombre, colegios(nombre))')
        .eq('id', varianteId)
        .single();

      if (varErr || !varRow) {
        return NextResponse.json({ error: 'No se encontró la talla seleccionada.' }, { status: 404 });
      }

      const stockAnterior = Number(varRow.stock) || 0;
      const delta = stockNuevoDeseado - stockAnterior;
      if (delta === 0) {
        return NextResponse.json({ stock: stockAnterior, costo_unitario: varRow.costo_unitario });
      }

      const prodName = `${(varRow as any).productos?.nombre || 'Prenda'} (${(varRow as any).productos?.colegios?.nombre || 'General'})`;

      if (delta > 0) {
        // Buscar lote activo más reciente para sumar sin fragmentar por ajustes de conteo (+1)
        const { data: ultimoLote, error: loteErr } = await supabase
          .from('lotes_inventario')
          .select('*')
          .eq('variante_id', varianteId)
          .gt('cantidad_disponible', 0)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (loteErr && isMissingTableError(loteErr)) {
          return NextResponse.json(
            { error: 'Falta ejecutar la Sección 25 de supabase_schema.sql.' },
            { status: 503 }
          );
        }

        if (ultimoLote) {
          await supabase
            .from('lotes_inventario')
            .update({
              cantidad_disponible: (Number(ultimoLote.cantidad_disponible) || 0) + delta,
              cantidad_inicial: (Number(ultimoLote.cantidad_inicial) || 0) + delta,
            })
            .eq('id', ultimoLote.id);

          await recalcularVarianteDesdeLotes(supabase, varianteId);

          const costoUnit = Number(ultimoLote.costo_unitario) || Number(varRow.costo_unitario) || 0;
          await supabase.from('movimientos_inventario').insert({
            variante_id: varianteId,
            producto_id: varRow.producto_id,
            producto_nombre: prodName,
            talla: varRow.talla,
            tipo: tipoKardex,
            cantidad: delta,
            stock_anterior: stockAnterior,
            stock_nuevo: stockNuevoDeseado,
            motivo: motivo || `Ajuste (+${delta}) sobre lote ${ultimoLote.codigo_lote}`,
            usuario_id: auth.user.id,
            usuario_nombre: actorNombre,
            lote_id: ultimoLote.id,
            codigo_lote: ultimoLote.codigo_lote,
            costo_unitario: costoUnit,
            costo_total: Math.round(costoUnit * delta * 100) / 100,
          });
        } else {
          const { error: createErr } = await supabase.rpc('crear_lote_inventario', {
            p_variante_id: varianteId,
            p_producto_id: varRow.producto_id,
            p_producto_nombre: prodName,
            p_talla: varRow.talla,
            p_cantidad: delta,
            p_costo_unitario: Math.max(0, Number(varRow.costo_unitario) || 0),
            p_anio_lote: new Date().getFullYear(),
            p_origen: 'ajuste',
            p_referencia: motivo || 'Ajuste de conteo físico',
            p_tipo_kardex: tipoKardex,
            p_motivo: motivo || `Ajuste (+${delta})`,
            p_usuario_id: auth.user.id,
            p_usuario_nombre: actorNombre,
          });
          if (createErr) throw createErr;
        }
      } else {
        // delta < 0: descontar FIFO de los lotes más antiguos
        const quitar = Math.abs(delta);
        const consumed = await consumirFifo(
          supabase,
          varianteId,
          quitar,
          Number(varRow.costo_unitario) || 0
        );

        await supabase
          .from('variantes')
          .update({ stock: Math.max(0, stockNuevoDeseado) })
          .eq('id', varianteId);

        await recalcularVarianteDesdeLotes(supabase, varianteId);

        await supabase.from('movimientos_inventario').insert({
          variante_id: varianteId,
          producto_id: varRow.producto_id,
          producto_nombre: prodName,
          talla: varRow.talla,
          tipo: tipoKardex,
          cantidad: delta,
          stock_anterior: stockAnterior,
          stock_nuevo: stockNuevoDeseado,
          motivo:
            motivo ||
            `Ajuste (-${quitar})${consumed.codigoResumen ? ` [Lote ${consumed.codigoResumen}]` : ''}`,
          usuario_id: auth.user.id,
          usuario_nombre: actorNombre,
          lote_id: consumed.firstLoteId,
          codigo_lote: consumed.codigoResumen,
          costo_unitario: consumed.costoUnitPromedio,
          costo_total: consumed.costoTotal,
        });
      }

      const { data: updatedVar } = await supabase
        .from('variantes')
        .select('stock, costo_unitario')
        .eq('id', varianteId)
        .single();

      return NextResponse.json({
        stock: updatedVar?.stock ?? stockNuevoDeseado,
        costo_unitario: updatedVar?.costo_unitario ?? varRow.costo_unitario,
      });
    }

    // ------------------------------------------------------------------
    // 3. RESTAURAR STOCK AL ANULAR UNA VENTA (devuelve a lotes exactos)
    // ------------------------------------------------------------------
    if (action === 'restaurar_venta') {
      if (!hasAdminPrivilege) {
        return NextResponse.json(
          { error: 'Anular una venta requiere autorización de Administrador.' },
          { status: 403 }
        );
      }

      const ventaId = String(body.venta_id || '').trim();
      const condicion = (body.condicion || 'buen_estado') as
        | 'buen_estado'
        | 'arreglo'
        | 'perdida_total';
      const motivo = String(body.motivo || '').trim();
      const numeroVentaFmt = String(body.numero_venta_fmt || '');
      const numeroVenta = body.numero_venta || null;

      const { data: detalles, error: detErr } = await supabase
        .from('detalles_venta')
        .select('*')
        .eq('venta_id', ventaId);

      if (detErr) throw detErr;

      const { data: allSlices } = await supabase
        .from('detalle_venta_lotes')
        .select('*')
        .eq('venta_id', ventaId);

      const slicesByDetalle = new Map<string, any[]>();
      for (const s of allSlices || []) {
        const list = slicesByDetalle.get(s.detalle_venta_id) || [];
        list.push(s);
        slicesByDetalle.set(s.detalle_venta_id, list);
      }

      for (const item of detalles || []) {
        if (!item.variante_id) continue;

        const { data: varRow } = await supabase
          .from('variantes')
          .select('stock, producto_id, costo_unitario')
          .eq('id', item.variante_id)
          .maybeSingle();
        if (!varRow) continue;

        const stockAnterior = Number(varRow.stock) || 0;
        const costoOriginal =
          Number(item.costo_unitario) > 0
            ? Number(item.costo_unitario)
            : Number(varRow.costo_unitario) || 0;
        const itemSlices = slicesByDetalle.get(item.id) || [];

        if (condicion === 'buen_estado') {
          if (itemSlices.length > 0) {
            for (const s of itemSlices) {
              const { data: loteRow } = await supabase
                .from('lotes_inventario')
                .select('cantidad_disponible')
                .eq('id', s.lote_id)
                .maybeSingle();

              if (loteRow) {
                await supabase
                  .from('lotes_inventario')
                  .update({
                    cantidad_disponible:
                      (Number(loteRow.cantidad_disponible) || 0) + (Number(s.cantidad) || 0),
                  })
                  .eq('id', s.lote_id);
              }
            }

            await recalcularVarianteDesdeLotes(supabase, item.variante_id);
            const { data: freshVar } = await supabase
              .from('variantes')
              .select('stock')
              .eq('id', item.variante_id)
              .maybeSingle();

            await supabase.from('movimientos_inventario').insert({
              variante_id: item.variante_id,
              producto_id: varRow.producto_id,
              producto_nombre: item.nombre_producto,
              talla: item.talla,
              tipo: 'entrada_anulacion',
              cantidad: item.cantidad,
              stock_anterior: stockAnterior,
              stock_nuevo: freshVar?.stock ?? stockAnterior + item.cantidad,
              motivo: `Anulación venta ${numeroVentaFmt}: ${motivo}`,
              usuario_id: auth.user.id,
              usuario_nombre: body.admin_actor || actorNombre,
              lote_id: itemSlices.length === 1 ? itemSlices[0].lote_id : null,
              codigo_lote: itemSlices.length === 1 ? itemSlices[0].codigo_lote : 'FIFO',
              costo_unitario: costoOriginal,
              costo_total: Math.round(costoOriginal * item.cantidad * 100) / 100,
            });
          } else {
            // Venta previa a lotes: crear lote de devolución con su costo original
            await supabase.rpc('crear_lote_inventario', {
              p_variante_id: item.variante_id,
              p_producto_id: varRow.producto_id,
              p_producto_nombre: item.nombre_producto,
              p_talla: item.talla,
              p_cantidad: item.cantidad,
              p_costo_unitario: costoOriginal,
              p_anio_lote: new Date().getFullYear(),
              p_origen: 'devolucion',
              p_referencia: `Anulación ${numeroVentaFmt}`,
              p_tipo_kardex: 'entrada_anulacion',
              p_motivo: `Anulación venta ${numeroVentaFmt}: ${motivo}`,
              p_usuario_id: auth.user.id,
              p_usuario_nombre: body.admin_actor || actorNombre,
            });
          }
        } else {
          const estadoRev = condicion === 'arreglo' ? 'pendiente_arreglo' : 'perdida_total';
          const singleLote = itemSlices.length === 1 ? itemSlices[0] : null;
          await supabase.from('prendas_revision').insert({
            venta_id: ventaId,
            numero_venta: numeroVenta,
            variante_id: item.variante_id,
            producto_id: varRow.producto_id,
            lote_id: singleLote?.lote_id || item.lote_id || null,
            codigo_lote: singleLote?.codigo_lote || item.codigo_lote || null,
            producto_nombre: item.nombre_producto,
            talla: item.talla,
            cantidad: item.cantidad,
            costo_unitario: costoOriginal,
            estado: estadoRev,
            motivo: `Anulación ${numeroVentaFmt}: ${motivo}`,
            registrado_por: body.admin_actor || actorNombre,
            resuelto_por: condicion === 'perdida_total' ? body.admin_actor || actorNombre : null,
            resuelto_at: condicion === 'perdida_total' ? new Date().toISOString() : null,
          });

          await supabase.from('movimientos_inventario').insert({
            variante_id: item.variante_id,
            producto_id: varRow.producto_id,
            producto_nombre: item.nombre_producto,
            talla: item.talla,
            tipo: condicion === 'arreglo' ? 'devolucion_arreglo' : 'devolucion_merma',
            cantidad: 0,
            stock_anterior: stockAnterior,
            stock_nuevo: stockAnterior,
            motivo: `Anulación ${numeroVentaFmt} (${condicion === 'arreglo' ? 'Para arreglo' : 'Pérdida total'}): ${motivo}`,
            usuario_id: auth.user.id,
            usuario_nombre: body.admin_actor || actorNombre,
            lote_id: singleLote?.lote_id || item.lote_id || null,
            codigo_lote: singleLote?.codigo_lote || item.codigo_lote || null,
            costo_unitario: costoOriginal,
            costo_total: Math.round(costoOriginal * item.cantidad * 100) / 100,
          });
        }
      }

      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // 4. PROCESAR CAMBIO O DEVOLUCIÓN (reingresa costo original / descuenta reemplazo por lote o FIFO)
    // ------------------------------------------------------------------
    if (action === 'procesar_ajuste_venta') {
      if (!hasAdminPrivilege) {
        return NextResponse.json(
          { error: 'Cambios y devoluciones requieren autorización de Administrador.' },
          { status: 403 }
        );
      }

      const ventaId = String(body.venta_id || '').trim();
      const ajusteId = String(body.ajuste_id || '').trim();
      const modo = body.modo === 'cambio' ? 'cambio' : 'devolucion';
      const numeroVenta = body.numero_venta || null;
      const numVentaFmt = String(body.numero_venta_fmt || '');
      const motivo = String(body.motivo || '').trim();
      const autorizadorNombre = String(body.autorizado_por || actorNombre);
      const autorizadorId = body.autorizado_por_id || auth.user.id;
      const devueltos = Array.isArray(body.devueltos) ? body.devueltos : [];
      const entregados = Array.isArray(body.entregados) ? body.entregados : [];

      const { data: detallesVenta } = await supabase
        .from('detalles_venta')
        .select('*')
        .eq('venta_id', ventaId);
      const { data: slicesVenta } = await supabase
        .from('detalle_venta_lotes')
        .select('*')
        .eq('venta_id', ventaId);

      // Procesar prendas devueltas
      for (const ret of devueltos) {
        const varianteId = ret.variante_id || null;
        const cantidad = Math.max(0, Math.floor(Number(ret.cantidad) || 0));
        if (cantidad <= 0) continue;

        let stockActual = 0;
        let productoId = ret.producto_id || null;
        let costoOriginal = 0;
        let origLoteId: string | null = ret.lote_id || null;
        let origCodigoLote: string | null = ret.codigo_lote || null;

        const detMatch = (detallesVenta || []).find(
          (d: any) =>
            (varianteId && d.variante_id === varianteId) ||
            (d.nombre_producto === ret.nombre_producto && d.talla === ret.talla)
        );
        if (detMatch) {
          costoOriginal = Number(detMatch.costo_unitario) || 0;
          if (!origLoteId && detMatch.lote_id) origLoteId = detMatch.lote_id;
          if (!origCodigoLote && detMatch.codigo_lote) origCodigoLote = detMatch.codigo_lote;
        }

        const matchedSlices = detMatch
          ? (slicesVenta || []).filter((s: any) => s.detalle_venta_id === detMatch.id)
          : [];
        if (!origLoteId && matchedSlices.length === 1) {
          origLoteId = matchedSlices[0].lote_id;
          origCodigoLote = matchedSlices[0].codigo_lote;
        }

        if (varianteId) {
          const { data: varRow } = await supabase
            .from('variantes')
            .select('stock, producto_id, costo_unitario')
            .eq('id', varianteId)
            .maybeSingle();

          if (varRow) {
            stockActual = Number(varRow.stock) || 0;
            productoId = varRow.producto_id || productoId;
            if (costoOriginal <= 0) costoOriginal = Number(varRow.costo_unitario) || 0;
          }
        }

        if (ret.condicion === 'buen_estado' && varianteId) {
          if (origLoteId) {
            const { data: loteRow } = await supabase
              .from('lotes_inventario')
              .select('cantidad_disponible, codigo_lote')
              .eq('id', origLoteId)
              .maybeSingle();

            if (loteRow) {
              await supabase
                .from('lotes_inventario')
                .update({
                  cantidad_disponible: (Number(loteRow.cantidad_disponible) || 0) + cantidad,
                })
                .eq('id', origLoteId);

              await recalcularVarianteDesdeLotes(supabase, varianteId);
              const { data: freshVar } = await supabase
                .from('variantes')
                .select('stock')
                .eq('id', varianteId)
                .maybeSingle();

              await supabase.from('movimientos_inventario').insert({
                variante_id: varianteId,
                producto_id: productoId,
                producto_nombre: ret.nombre_producto,
                talla: ret.talla,
                tipo: modo === 'cambio' ? 'entrada_cambio' : 'entrada_devolucion',
                cantidad,
                stock_anterior: stockActual,
                stock_nuevo: freshVar?.stock ?? stockActual + cantidad,
                motivo: `${modo === 'cambio' ? 'Cambio' : 'Devolución'} ${numVentaFmt} (Buen estado) — ${motivo}`,
                usuario_id: autorizadorId,
                usuario_nombre: autorizadorNombre,
                lote_id: origLoteId,
                codigo_lote: loteRow.codigo_lote || origCodigoLote,
                costo_unitario: costoOriginal,
                costo_total: Math.round(costoOriginal * cantidad * 100) / 100,
              });
              continue;
            }
          }

          await supabase.rpc('crear_lote_inventario', {
            p_variante_id: varianteId,
            p_producto_id: productoId,
            p_producto_nombre: ret.nombre_producto,
            p_talla: ret.talla,
            p_cantidad: cantidad,
            p_costo_unitario: costoOriginal,
            p_anio_lote: new Date().getFullYear(),
            p_origen: 'devolucion',
            p_referencia: `${modo === 'cambio' ? 'Cambio' : 'Devolución'} ${numVentaFmt}`,
            p_tipo_kardex: modo === 'cambio' ? 'entrada_cambio' : 'entrada_devolucion',
            p_motivo: `${modo === 'cambio' ? 'Cambio' : 'Devolución'} ${numVentaFmt} (Buen estado) — ${motivo}`,
            p_usuario_id: autorizadorId,
            p_usuario_nombre: autorizadorNombre,
          });
        } else {
          const estadoRevision =
            ret.condicion === 'arreglo' ? 'pendiente_arreglo' : 'perdida_total';

          await supabase.from('prendas_revision').insert({
            venta_id: ventaId,
            numero_venta: numeroVenta,
            ajuste_id: ajusteId || null,
            variante_id: varianteId,
            producto_id: productoId || null,
            lote_id: origLoteId,
            codigo_lote: origCodigoLote,
            producto_nombre: ret.nombre_producto,
            talla: ret.talla,
            cantidad,
            costo_unitario: costoOriginal,
            estado: estadoRevision,
            motivo,
            registrado_por: autorizadorNombre,
            resuelto_por: ret.condicion === 'perdida_total' ? autorizadorNombre : null,
            resuelto_at: ret.condicion === 'perdida_total' ? new Date().toISOString() : null,
          });

          if (varianteId) {
            await supabase.from('movimientos_inventario').insert({
              variante_id: varianteId,
              producto_id: productoId,
              producto_nombre: ret.nombre_producto,
              talla: ret.talla,
              tipo: ret.condicion === 'arreglo' ? 'devolucion_arreglo' : 'devolucion_merma',
              cantidad: 0,
              stock_anterior: stockActual,
              stock_nuevo: stockActual,
              motivo: `${ret.condicion === 'arreglo' ? 'Enviada a arreglo' : 'Pérdida total'} ${numVentaFmt} (${cantidad} ud.) — ${motivo}`,
              usuario_id: autorizadorId,
              usuario_nombre: autorizadorNombre,
              lote_id: origLoteId,
              codigo_lote: origCodigoLote,
              costo_unitario: costoOriginal,
              costo_total: Math.round(costoOriginal * cantidad * 100) / 100,
            });
          }
        }
      }

      // Procesar prendas nuevas entregadas en el cambio
      if (modo === 'cambio') {
        for (const rep of entregados) {
          const varianteId = rep.variante_id;
          const cantidad = Math.max(0, Math.floor(Number(rep.cantidad) || 0));
          if (!varianteId || cantidad <= 0) continue;

          const { data: varRow } = await supabase
            .from('variantes')
            .select('stock, producto_id, costo_unitario')
            .eq('id', varianteId)
            .maybeSingle();
          if (!varRow) continue;

          const stockAnterior = Number(varRow.stock) || 0;
          const fallbackCosto = Number(varRow.costo_unitario) || 0;
          let loteIdUsado: string | null = null;
          let codigoUsado: string | null = null;
          let costoUnitUsado = fallbackCosto;
          let costoTotalUsado = Math.round(fallbackCosto * cantidad * 100) / 100;

          if (rep.lote_id) {
            const { data: loteRow } = await supabase
              .from('lotes_inventario')
              .select('id, codigo_lote, cantidad_disponible, costo_unitario')
              .eq('id', rep.lote_id)
              .maybeSingle();

            if (loteRow && (Number(loteRow.cantidad_disponible) || 0) >= cantidad) {
              await supabase
                .from('lotes_inventario')
                .update({
                  cantidad_disponible: (Number(loteRow.cantidad_disponible) || 0) - cantidad,
                })
                .eq('id', loteRow.id);
              loteIdUsado = loteRow.id;
              codigoUsado = loteRow.codigo_lote;
              costoUnitUsado = Number(loteRow.costo_unitario) || 0;
              costoTotalUsado = Math.round(costoUnitUsado * cantidad * 100) / 100;
            } else {
              const consumed = await consumirFifo(supabase, varianteId, cantidad, fallbackCosto);
              loteIdUsado = consumed.firstLoteId;
              codigoUsado = consumed.codigoResumen;
              costoUnitUsado = consumed.costoUnitPromedio;
              costoTotalUsado = consumed.costoTotal;
            }
          } else {
            const consumed = await consumirFifo(supabase, varianteId, cantidad, fallbackCosto);
            loteIdUsado = consumed.firstLoteId;
            codigoUsado = consumed.codigoResumen;
            costoUnitUsado = consumed.costoUnitPromedio;
            costoTotalUsado = consumed.costoTotal;
          }

          const nuevoStock = Math.max(0, stockAnterior - cantidad);
          await supabase
            .from('variantes')
            .update({ stock: nuevoStock })
            .eq('id', varianteId);

          await recalcularVarianteDesdeLotes(supabase, varianteId);

          await supabase.from('movimientos_inventario').insert({
            variante_id: varianteId,
            producto_id: varRow.producto_id || rep.producto_id,
            producto_nombre: rep.nombre_producto,
            talla: rep.talla,
            tipo: 'salida_cambio',
            cantidad: -cantidad,
            stock_anterior: stockAnterior,
            stock_nuevo: nuevoStock,
            motivo: `Entrega por cambio ${numVentaFmt}${codigoUsado ? ` [Lote ${codigoUsado}]` : ''} — ${motivo}`,
            usuario_id: autorizadorId,
            usuario_nombre: autorizadorNombre,
            lote_id: loteIdUsado,
            codigo_lote: codigoUsado,
            costo_unitario: costoUnitUsado,
            costo_total: costoTotalUsado,
          });
        }
      }

      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // 5. REINGRESAR PRENDA ARREGLADA DESDE prendas_revision
    // ------------------------------------------------------------------
    if (action === 'reingresar_arreglo') {
      if (!isAdmin) {
        return NextResponse.json(
          { error: 'Solo el Administrador puede reingresar prendas arregladas.' },
          { status: 403 }
        );
      }

      const revisionId = String(body.revision_id || '').trim();
      const { data: rev, error: revErr } = await supabase
        .from('prendas_revision')
        .select('*')
        .eq('id', revisionId)
        .single();

      if (revErr || !rev) {
        return NextResponse.json({ error: 'No se encontró el registro de revisión.' }, { status: 404 });
      }
      if (rev.estado !== 'pendiente_arreglo') {
        return NextResponse.json({ error: 'Esta prenda ya fue resuelta anteriormente.' }, { status: 409 });
      }

      const cantidad = Number(rev.cantidad) || 1;
      const costoOriginal = Number(rev.costo_unitario) || 0;

      if (rev.variante_id) {
        const { data: varRow } = await supabase
          .from('variantes')
          .select('stock, producto_id')
          .eq('id', rev.variante_id)
          .maybeSingle();

        if (!varRow) {
          return NextResponse.json(
            { error: 'No se encontró la talla en inventario para reingresar.' },
            { status: 404 }
          );
        }

        const stockAnterior = Number(varRow.stock) || 0;
        let reingresadoEnExistente = false;

        if (rev.lote_id) {
          const { data: loteRow } = await supabase
            .from('lotes_inventario')
            .select('cantidad_disponible, codigo_lote')
            .eq('id', rev.lote_id)
            .maybeSingle();

          if (loteRow) {
            await supabase
              .from('lotes_inventario')
              .update({
                cantidad_disponible: (Number(loteRow.cantidad_disponible) || 0) + cantidad,
              })
              .eq('id', rev.lote_id);
            await recalcularVarianteDesdeLotes(supabase, rev.variante_id);
            reingresadoEnExistente = true;

            await supabase.from('movimientos_inventario').insert({
              variante_id: rev.variante_id,
              producto_id: varRow.producto_id || rev.producto_id,
              producto_nombre: rev.producto_nombre,
              talla: rev.talla,
              tipo: 'reingreso_arreglo',
              cantidad,
              stock_anterior: stockAnterior,
              stock_nuevo: stockAnterior + cantidad,
              motivo: `Reingreso tras arreglo [Lote ${loteRow.codigo_lote}]`,
              usuario_id: auth.user.id,
              usuario_nombre: actorNombre,
              lote_id: rev.lote_id,
              codigo_lote: loteRow.codigo_lote,
              costo_unitario: costoOriginal,
              costo_total: Math.round(costoOriginal * cantidad * 100) / 100,
            });
          }
        }

        if (!reingresadoEnExistente) {
          await supabase.rpc('crear_lote_inventario', {
            p_variante_id: rev.variante_id,
            p_producto_id: varRow.producto_id || rev.producto_id,
            p_producto_nombre: rev.producto_nombre,
            p_talla: rev.talla,
            p_cantidad: cantidad,
            p_costo_unitario: costoOriginal,
            p_anio_lote: new Date().getFullYear(),
            p_origen: 'devolucion',
            p_referencia: 'Reingreso tras arreglo',
            p_tipo_kardex: 'reingreso_arreglo',
            p_motivo: `Reingreso tras arreglo (${rev.motivo || 'Reparación'})`,
            p_usuario_id: auth.user.id,
            p_usuario_nombre: actorNombre,
          });
        }
      }

      await supabase
        .from('prendas_revision')
        .update({
          estado: 'reingresada',
          resuelto_por: actorNombre,
          resuelto_at: new Date().toISOString(),
        })
        .eq('id', revisionId);

      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // 6. ASIGNAR COSTO INICIAL SOLO A LOTES QUE ESTÁN EN $0 (protege lotes históricos > 0)
    // ------------------------------------------------------------------
    if (action === 'asignar_costo_cero') {
      if (!isAdmin) {
        return NextResponse.json(
          { error: 'Solo el Administrador puede asignar costos a lotes.' },
          { status: 403 }
        );
      }

      const varianteId = String(body.variante_id || '').trim();
      const loteId = body.lote_id ? String(body.lote_id).trim() : null;
      const costoUnitario = Number(body.costo_unitario);
      const fichaSnapshot = body.ficha_snapshot || null;

      if (!varianteId || isNaN(costoUnitario) || costoUnitario <= 0) {
        return NextResponse.json(
          { error: 'Debes indicar una variante válida y un costo unitario mayor a $0.' },
          { status: 400 }
        );
      }

      const costoClean = Math.round(costoUnitario * 100) / 100;

      // Regla estricta: solo seleccionar lotes cuyo costo actual sea 0
      let selectQuery = supabase
        .from('lotes_inventario')
        .select('id, codigo_lote, cantidad_inicial, cantidad_disponible, costo_unitario')
        .eq('variante_id', varianteId)
        .eq('costo_unitario', 0);

      if (loteId) {
        selectQuery = selectQuery.eq('id', loteId);
      } else {
        selectQuery = selectQuery.gt('cantidad_disponible', 0);
      }

      const { data: lotesCero, error: selErr } = await selectQuery;
      if (selErr) {
        if (isMissingTableError(selErr)) {
          return NextResponse.json(
            { error: 'Falta ejecutar la Sección 25 de supabase_schema.sql.' },
            { status: 503 }
          );
        }
        throw selErr;
      }

      if (!lotesCero || lotesCero.length === 0) {
        return NextResponse.json(
          {
            error:
              'No hay lotes sin costo ($0) para actualizar en esta talla. Los lotes con costo histórico mayor a $0 están protegidos y no se modifican.',
          },
          { status: 409 }
        );
      }

      const targetIds = lotesCero.map((l: any) => l.id);
      const updateLotePayload: Record<string, any> = { costo_unitario: costoClean };
      if (fichaSnapshot) {
        updateLotePayload.ficha_snapshot = fichaSnapshot;
      }

      const { data: updatedRows, error: updErr } = await supabase
        .from('lotes_inventario')
        .update(updateLotePayload)
        .in('id', targetIds)
        .eq('costo_unitario', 0)
        .select('id');

      if (updErr) throw updErr;

      // Sincronizar movimientos de entrada en Kardex asociados a esos lotes que estaban en $0
      const updatedIds = (updatedRows || []).map((r: any) => r.id);
      if (updatedIds.length > 0) {
        const { data: movs } = await supabase
          .from('movimientos_inventario')
          .select('id, cantidad, costo_unitario')
          .in('lote_id', updatedIds)
          .in('tipo', ['entrada_inicial', 'entrada_lote'])
          .eq('costo_unitario', 0);

        for (const m of movs || []) {
          const cantAbs = Math.abs(Number(m.cantidad) || 0);
          await supabase
            .from('movimientos_inventario')
            .update({
              costo_unitario: costoClean,
              costo_total: Math.round(costoClean * cantAbs * 100) / 100,
            })
            .eq('id', m.id)
            .eq('costo_unitario', 0);
        }
      }

      await recalcularVarianteDesdeLotes(supabase, varianteId);

      const { data: freshVar } = await supabase
        .from('variantes')
        .select('costo_unitario')
        .eq('id', varianteId)
        .maybeSingle();

      return NextResponse.json({
        ok: true,
        updatedCount: updatedIds.length,
        costo_unitario: freshVar?.costo_unitario ?? costoClean,
      });
    }

    return NextResponse.json({ error: 'Acción no soportada.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Error procesando operación de lotes.' },
      { status: 500 }
    );
  }
}
