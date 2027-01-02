import { NextRequest, NextResponse } from 'next/server';
import {
  clearPinAuthCookie,
  getAuthenticatedUser,
  getServerSupabase,
  PIN_AUTH_COOKIE_NAME,
  verifyPinAuthToken,
} from '@/lib/sessionServer';
import {
  consumirFifo,
  procesarAjusteVentaServer,
  recalcularVarianteDesdeLotes,
  restaurarVentaInventarioServer,
} from '@/lib/inventarioLotesServer';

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
  const pinAuthCrear = verifyPinAuthToken(pinCookie, auth.user.id, 'inventario_crear');
  const hasCrearPrivilege = isAdmin || Boolean(pinAuthCrear);
  const actorNombre = isAdmin
    ? auth.user.nombre
    : pinAuthCrear
      ? `${auth.user.nombre} (Aut. ${pinAuthCrear.authorizedByName})`
      : auth.user.nombre;

  const action = String(body.action || '');
  const supabase = getServerSupabase();

  try {
    // ------------------------------------------------------------------
    // 1. CREAR LOTES NUEVOS (Producción, Compra o Stock Inicial)
    // ------------------------------------------------------------------
    if (action === 'crear') {
      if (!hasCrearPrivilege) {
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

      const res = NextResponse.json({
        lotes: isAdmin ? created : stripSensitive(created),
      });
      if (!isAdmin && pinAuthCrear) {
        clearPinAuthCookie(res);
      }
      return res;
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
    // 3. RESTAURAR STOCK AL ANULAR UNA VENTA (solo Admin; vendedores usan /api/ventas/anular)
    // ------------------------------------------------------------------
    if (action === 'restaurar_venta') {
      if (!isAdmin) {
        return NextResponse.json(
          { error: 'Acción exclusiva del Administrador. Usa /api/ventas/anular.' },
          { status: 403 }
        );
      }

      await restaurarVentaInventarioServer(supabase, {
        ventaId: String(body.venta_id || '').trim(),
        condicion: (body.condicion || 'buen_estado') as
          | 'buen_estado'
          | 'arreglo'
          | 'perdida_total',
        motivo: String(body.motivo || '').trim(),
        numeroVentaFmt: String(body.numero_venta_fmt || ''),
        numeroVenta: body.numero_venta || null,
        usuarioId: auth.user.id,
        actorNombre: body.admin_actor || actorNombre,
      });

      return NextResponse.json({ ok: true });
    }

    // ------------------------------------------------------------------
    // 4. PROCESAR CAMBIO O DEVOLUCIÓN (solo Admin; vendedores usan /api/ventas/ajuste)
    // ------------------------------------------------------------------
    if (action === 'procesar_ajuste_venta') {
      if (!isAdmin) {
        return NextResponse.json(
          { error: 'Acción exclusiva del Administrador. Usa /api/ventas/ajuste.' },
          { status: 403 }
        );
      }

      await procesarAjusteVentaServer(supabase, {
        ventaId: String(body.venta_id || '').trim(),
        ajusteId: String(body.ajuste_id || '').trim(),
        modo: body.modo === 'cambio' ? 'cambio' : 'devolucion',
        numeroVenta: body.numero_venta || null,
        numVentaFmt: String(body.numero_venta_fmt || ''),
        motivo: String(body.motivo || '').trim(),
        autorizadorNombre: String(body.autorizado_por || actorNombre),
        autorizadorId: body.autorizado_por_id || auth.user.id,
        devueltos: Array.isArray(body.devueltos) ? body.devueltos : [],
        entregados: Array.isArray(body.entregados) ? body.entregados : [],
      });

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
