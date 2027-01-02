export interface FifoSlice {
  lote_id: string;
  codigo_lote: string;
  cantidad: number;
  costo_unitario: number;
}

export async function recalcularVarianteDesdeLotes(supabase: any, varianteId: string) {
  const { error: rpcErr } = await supabase.rpc('recalcular_resumen_variante', {
    p_variante_id: varianteId,
  });
  if (!rpcErr) return;

  // Fallback si la RPC no está disponible
  const { data: lotes, error: lotesErr } = await supabase
    .from('lotes_inventario')
    .select('cantidad_disponible, costo_unitario, created_at')
    .eq('variante_id', varianteId)
    .order('created_at', { ascending: false });

  if (lotesErr) throw lotesErr;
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
    const { error: updErr } = await supabase
      .from('variantes')
      .update({ stock: stockTotal, costo_unitario: costoProm })
      .eq('id', varianteId);
    if (updErr) throw updErr;
  } else {
    const ultimoCosto = Number(lotes[0]?.costo_unitario) || 0;
    const { error: updErr } = await supabase
      .from('variantes')
      .update({ stock: 0, costo_unitario: ultimoCosto })
      .eq('id', varianteId);
    if (updErr) throw updErr;
  }
}

export async function consumirFifo(
  supabase: any,
  varianteId: string,
  cantidad: number,
  fallbackCosto: number
): Promise<{
  slices: FifoSlice[];
  costoUnitPromedio: number;
  costoTotal: number;
  codigoResumen: string | null;
  firstLoteId: string | null;
}> {
  let restante = cantidad;
  let costoAcum = 0;
  const slices: FifoSlice[] = [];
  const skippedIds = new Set<string>();

  for (let pass = 0; pass < 3 && restante > 0; pass++) {
    const { data: lotes, error: selErr } = await supabase
      .from('lotes_inventario')
      .select('id, codigo_lote, cantidad_disponible, costo_unitario')
      .eq('variante_id', varianteId)
      .gt('cantidad_disponible', 0)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });

    if (selErr) throw selErr;
    if (!lotes || lotes.length === 0) break;

    let hadConflict = false;
    for (const lote of lotes) {
      if (restante <= 0) break;
      if (skippedIds.has(lote.id)) continue;

      const disp = Number(lote.cantidad_disponible) || 0;
      const tomar = Math.min(disp, restante);
      if (tomar <= 0) continue;

      // Actualización condicional para evitar sobre-descuento / saldo negativo por concurrencia
      const { data: updated, error: updErr } = await supabase
        .from('lotes_inventario')
        .update({ cantidad_disponible: disp - tomar })
        .eq('id', lote.id)
        .gte('cantidad_disponible', tomar)
        .eq('cantidad_disponible', disp)
        .select('id')
        .maybeSingle();

      if (updErr) throw updErr;
      if (!updated) {
        hadConflict = true;
        break;
      }

      const cu = Number(lote.costo_unitario) || 0;
      costoAcum += cu * tomar;
      slices.push({
        lote_id: lote.id,
        codigo_lote: lote.codigo_lote,
        cantidad: tomar,
        costo_unitario: cu,
      });
      skippedIds.add(lote.id);
      restante -= tomar;
    }

    if (!hadConflict) break;
    if (pass === 2 && hadConflict) {
      // Revertir los lotes ya descontados en esta operación antes de fallar
      for (const s of slices) {
        const { data: cur } = await supabase
          .from('lotes_inventario')
          .select('cantidad_disponible')
          .eq('id', s.lote_id)
          .maybeSingle();
        if (cur) {
          await supabase
            .from('lotes_inventario')
            .update({
              cantidad_disponible: (Number(cur.cantidad_disponible) || 0) + s.cantidad,
            })
            .eq('id', s.lote_id);
        }
      }
      throw new Error(
        'Conflicto de concurrencia al descontar lotes FIFO. Intenta nuevamente.'
      );
    }
  }

  if (restante > 0) {
    costoAcum += fallbackCosto * restante;
  }

  const costoUnitPromedio =
    cantidad > 0 ? Math.round((costoAcum / cantidad) * 100) / 100 : fallbackCosto;
  return {
    slices,
    costoUnitPromedio,
    costoTotal: Math.round(costoAcum * 100) / 100,
    codigoResumen:
      slices.length === 1 ? slices[0].codigo_lote : slices.length > 1 ? 'FIFO' : null,
    firstLoteId: slices.length === 1 ? slices[0].lote_id : null,
  };
}

export interface RestaurarVentaParams {
  ventaId: string;
  condicion: 'buen_estado' | 'arreglo' | 'perdida_total';
  motivo: string;
  numeroVentaFmt: string;
  numeroVenta: number | null;
  usuarioId: string;
  actorNombre: string;
}

export async function restaurarVentaInventarioServer(
  supabase: any,
  params: RestaurarVentaParams
): Promise<void> {
  const { ventaId, condicion, motivo, numeroVentaFmt, numeroVenta, usuarioId, actorNombre } = params;

  const { data: detalles, error: detErr } = await supabase
    .from('detalles_venta')
    .select('*')
    .eq('venta_id', ventaId);
  if (detErr) throw detErr;

  const { data: allSlices, error: sliceErr } = await supabase
    .from('detalle_venta_lotes')
    .select('*')
    .eq('venta_id', ventaId);
  if (sliceErr) throw sliceErr;

  const slicesByDetalle = new Map<string, any[]>();
  for (const s of allSlices || []) {
    const list = slicesByDetalle.get(s.detalle_venta_id) || [];
    list.push(s);
    slicesByDetalle.set(s.detalle_venta_id, list);
  }

  for (const item of detalles || []) {
    if (!item.variante_id) continue;

    const { data: varRow, error: varErr } = await supabase
      .from('variantes')
      .select('stock, producto_id, costo_unitario')
      .eq('id', item.variante_id)
      .maybeSingle();
    if (varErr) throw varErr;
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
          const { data: loteRow, error: loteErr } = await supabase
            .from('lotes_inventario')
            .select('cantidad_disponible')
            .eq('id', s.lote_id)
            .maybeSingle();
          if (loteErr) throw loteErr;

          if (loteRow) {
            const { error: updLoteErr } = await supabase
              .from('lotes_inventario')
              .update({
                cantidad_disponible:
                  (Number(loteRow.cantidad_disponible) || 0) + (Number(s.cantidad) || 0),
              })
              .eq('id', s.lote_id);
            if (updLoteErr) throw updLoteErr;
          }
        }

        await recalcularVarianteDesdeLotes(supabase, item.variante_id);
        const { data: freshVar, error: freshErr } = await supabase
          .from('variantes')
          .select('stock')
          .eq('id', item.variante_id)
          .maybeSingle();
        if (freshErr) throw freshErr;

        const { error: movErr } = await supabase.from('movimientos_inventario').insert({
          variante_id: item.variante_id,
          producto_id: varRow.producto_id,
          producto_nombre: item.nombre_producto,
          talla: item.talla,
          tipo: 'entrada_anulacion',
          cantidad: item.cantidad,
          stock_anterior: stockAnterior,
          stock_nuevo: freshVar?.stock ?? stockAnterior + item.cantidad,
          motivo: `Anulación venta ${numeroVentaFmt}: ${motivo}`,
          usuario_id: usuarioId,
          usuario_nombre: actorNombre,
          lote_id: itemSlices.length === 1 ? itemSlices[0].lote_id : null,
          codigo_lote: itemSlices.length === 1 ? itemSlices[0].codigo_lote : 'FIFO',
          costo_unitario: costoOriginal,
          costo_total: Math.round(costoOriginal * item.cantidad * 100) / 100,
        });
        if (movErr) throw movErr;
      } else {
        // Venta previa a lotes: crear lote de devolución con su costo original
        const { error: rpcErr } = await supabase.rpc('crear_lote_inventario', {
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
          p_usuario_id: usuarioId,
          p_usuario_nombre: actorNombre,
        });
        if (rpcErr) throw rpcErr;
      }
    } else {
      const estadoRev = condicion === 'arreglo' ? 'pendiente_arreglo' : 'perdida_total';
      const singleLote = itemSlices.length === 1 ? itemSlices[0] : null;
      const { error: revErr } = await supabase.from('prendas_revision').insert({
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
        registrado_por: actorNombre,
        resuelto_por: condicion === 'perdida_total' ? actorNombre : null,
        resuelto_at: condicion === 'perdida_total' ? new Date().toISOString() : null,
      });
      if (revErr) throw revErr;

      const { error: movErr } = await supabase.from('movimientos_inventario').insert({
        variante_id: item.variante_id,
        producto_id: varRow.producto_id,
        producto_nombre: item.nombre_producto,
        talla: item.talla,
        tipo: condicion === 'arreglo' ? 'devolucion_arreglo' : 'devolucion_merma',
        cantidad: 0,
        stock_anterior: stockAnterior,
        stock_nuevo: stockAnterior,
        motivo: `Anulación ${numeroVentaFmt} (${condicion === 'arreglo' ? 'Para arreglo' : 'Pérdida total'}): ${motivo}`,
        usuario_id: usuarioId,
        usuario_nombre: actorNombre,
        lote_id: singleLote?.lote_id || item.lote_id || null,
        codigo_lote: singleLote?.codigo_lote || item.codigo_lote || null,
        costo_unitario: costoOriginal,
        costo_total: Math.round(costoOriginal * item.cantidad * 100) / 100,
      });
      if (movErr) throw movErr;
    }
  }
}

export interface ProcesarAjusteVentaParams {
  ventaId: string;
  ajusteId: string;
  modo: 'cambio' | 'devolucion';
  numeroVenta: number | null;
  numVentaFmt: string;
  motivo: string;
  autorizadorNombre: string;
  autorizadorId: string;
  devueltos: any[];
  entregados: any[];
}

export async function procesarAjusteVentaServer(
  supabase: any,
  params: ProcesarAjusteVentaParams
): Promise<void> {
  const {
    ventaId,
    ajusteId,
    modo,
    numeroVenta,
    numVentaFmt,
    motivo,
    autorizadorNombre,
    autorizadorId,
    devueltos,
    entregados,
  } = params;

  const { data: detallesVenta, error: detErr } = await supabase
    .from('detalles_venta')
    .select('*')
    .eq('venta_id', ventaId);
  if (detErr) throw detErr;

  const { data: slicesVenta, error: sliceErr } = await supabase
    .from('detalle_venta_lotes')
    .select('*')
    .eq('venta_id', ventaId);
  if (sliceErr) throw sliceErr;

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
      const { data: varRow, error: varErr } = await supabase
        .from('variantes')
        .select('stock, producto_id, costo_unitario')
        .eq('id', varianteId)
        .maybeSingle();
      if (varErr) throw varErr;

      if (varRow) {
        stockActual = Number(varRow.stock) || 0;
        productoId = varRow.producto_id || productoId;
        if (costoOriginal <= 0) costoOriginal = Number(varRow.costo_unitario) || 0;
      }
    }

    if (ret.condicion === 'buen_estado' && varianteId) {
      if (origLoteId) {
        const { data: loteRow, error: loteErr } = await supabase
          .from('lotes_inventario')
          .select('cantidad_disponible, codigo_lote')
          .eq('id', origLoteId)
          .maybeSingle();
        if (loteErr) throw loteErr;

        if (loteRow) {
          const { error: updErr } = await supabase
            .from('lotes_inventario')
            .update({
              cantidad_disponible: (Number(loteRow.cantidad_disponible) || 0) + cantidad,
            })
            .eq('id', origLoteId);
          if (updErr) throw updErr;

          await recalcularVarianteDesdeLotes(supabase, varianteId);
          const { data: freshVar, error: freshErr } = await supabase
            .from('variantes')
            .select('stock')
            .eq('id', varianteId)
            .maybeSingle();
          if (freshErr) throw freshErr;

          const { error: movErr } = await supabase.from('movimientos_inventario').insert({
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
          if (movErr) throw movErr;
          continue;
        }
      }

      const { error: rpcErr } = await supabase.rpc('crear_lote_inventario', {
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
      if (rpcErr) throw rpcErr;
    } else {
      const estadoRevision =
        ret.condicion === 'arreglo' ? 'pendiente_arreglo' : 'perdida_total';

      const { error: revErr } = await supabase.from('prendas_revision').insert({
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
      if (revErr) throw revErr;

      if (varianteId) {
        const { error: movErr } = await supabase.from('movimientos_inventario').insert({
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
        if (movErr) throw movErr;
      }
    }
  }

  // Procesar prendas nuevas entregadas en el cambio
  if (modo === 'cambio') {
    for (const rep of entregados) {
      const varianteId = rep.variante_id;
      const cantidad = Math.max(0, Math.floor(Number(rep.cantidad) || 0));
      if (!varianteId || cantidad <= 0) continue;

      const { data: varRow, error: varErr } = await supabase
        .from('variantes')
        .select('stock, producto_id, costo_unitario')
        .eq('id', varianteId)
        .maybeSingle();
      if (varErr) throw varErr;
      if (!varRow) continue;

      const stockAnterior = Number(varRow.stock) || 0;
      const fallbackCosto = Number(varRow.costo_unitario) || 0;
      let loteIdUsado: string | null = null;
      let codigoUsado: string | null = null;
      let costoUnitUsado = fallbackCosto;
      let costoTotalUsado = Math.round(fallbackCosto * cantidad * 100) / 100;

      if (rep.lote_id) {
        const { data: loteRow, error: loteErr } = await supabase
          .from('lotes_inventario')
          .select('id, codigo_lote, cantidad_disponible, costo_unitario')
          .eq('id', rep.lote_id)
          .maybeSingle();
        if (loteErr) throw loteErr;

        if (loteRow && (Number(loteRow.cantidad_disponible) || 0) >= cantidad) {
          const disp = Number(loteRow.cantidad_disponible) || 0;
          const { data: updLote, error: updErr } = await supabase
            .from('lotes_inventario')
            .update({ cantidad_disponible: disp - cantidad })
            .eq('id', loteRow.id)
            .gte('cantidad_disponible', cantidad)
            .eq('cantidad_disponible', disp)
            .select('id')
            .maybeSingle();
          if (updErr) throw updErr;

          if (updLote) {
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
      } else {
        const consumed = await consumirFifo(supabase, varianteId, cantidad, fallbackCosto);
        loteIdUsado = consumed.firstLoteId;
        codigoUsado = consumed.codigoResumen;
        costoUnitUsado = consumed.costoUnitPromedio;
        costoTotalUsado = consumed.costoTotal;
      }

      const nuevoStock = Math.max(0, stockAnterior - cantidad);
      const { error: varUpdErr } = await supabase
        .from('variantes')
        .update({ stock: nuevoStock })
        .eq('id', varianteId);
      if (varUpdErr) throw varUpdErr;

      await recalcularVarianteDesdeLotes(supabase, varianteId);

      const { error: movErr } = await supabase.from('movimientos_inventario').insert({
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
      if (movErr) throw movErr;
    }
  }
}
