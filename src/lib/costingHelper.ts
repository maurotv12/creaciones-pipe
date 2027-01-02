import {
  CategoriaInsumo,
  FichaTecnica,
  FrecuenciaGastoFijo,
  GastoFijo,
  GastoFijoEjecucion,
  MovimientoCaja,
  PedidoConfeccion,
  PrendaRevision,
  PresupuestoItemLote,
  PresupuestoMensual,
  Producto,
  Variante,
  Venta,
} from './types';

export function isMissingTableError(err: any): boolean {
  if (!err) return false;
  const msg = String(err.message || err.details || err.hint || '').toLowerCase();
  const code = String(err.code || '').toUpperCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

/**
 * Calcula el costo por unidad de consumo a partir del precio de compra y factor de conversión.
 * Ej: Rollo de 50 metros a $450.000 -> 450000 / 50 = $9.000 por metro.
 */
export function calcularCostoPorConsumo(precioCompra: number, factorConversion: number): number {
  const precio = Math.max(0, Number(precioCompra) || 0);
  const factor = Number(factorConversion) || 0;
  if (factor <= 0) return 0;
  return Number((precio / factor).toFixed(4));
}

export interface ItemCalculoFicha {
  cantidad: number;
  costo_unitario_consumo: number;
  categoria?: CategoriaInsumo | null;
}

export interface ResultadoCalculoFicha {
  subtotalMaterialesDirectos: number;
  subtotalTelas: number;
  costoMerma: number;
  costoInsumosMenores: number;
  costoManoObra: number;
  costoVariableTotal: number;
}

export function calcularTotalesFicha(params: {
  items: ItemCalculoFicha[];
  mermaPct?: number;
  insumosMenoresModo: 'fijo' | 'porcentaje';
  insumosMenoresValor: number;
  manoObraModo: 'destajo' | 'tiempo';
  manoObraValor: number;
  minutosConfeccion: number;
  tarifaHoraMod: number;
}): ResultadoCalculoFicha {
  const subtotalMaterialesDirectos = Math.round(
    params.items.reduce((acc, item) => {
      const cant = Math.max(0, Number(item.cantidad) || 0);
      const cu = Math.max(0, Number(item.costo_unitario_consumo) || 0);
      return acc + cant * cu;
    }, 0)
  );

  const tieneCategorias = params.items.some((it) => Boolean(it.categoria));
  const subtotalTelas = Math.round(
    params.items.reduce((acc, item) => {
      if (item.categoria !== 'tela') return acc;
      const cant = Math.max(0, Number(item.cantidad) || 0);
      const cu = Math.max(0, Number(item.costo_unitario_consumo) || 0);
      return acc + cant * cu;
    }, 0)
  );

  const mermaPct = Math.min(50, Math.max(0, Number(params.mermaPct) || 0));
  const baseMerma = tieneCategorias ? subtotalTelas : subtotalMaterialesDirectos;
  const costoMerma = Math.round(baseMerma * (mermaPct / 100));

  const valorMenores = Math.max(0, Number(params.insumosMenoresValor) || 0);
  const costoInsumosMenores =
    params.insumosMenoresModo === 'porcentaje'
      ? Math.round(subtotalMaterialesDirectos * (valorMenores / 100))
      : Math.round(valorMenores);

  let costoManoObra = 0;
  if (params.manoObraModo === 'tiempo') {
    const mins = Math.max(0, Number(params.minutosConfeccion) || 0);
    const tarifaHora = Math.max(0, Number(params.tarifaHoraMod) || 0);
    costoManoObra = Math.round((mins / 60) * tarifaHora);
  } else {
    costoManoObra = Math.round(Math.max(0, Number(params.manoObraValor) || 0));
  }

  const costoVariableTotal = Math.round(
    subtotalMaterialesDirectos + costoMerma + costoInsumosMenores + costoManoObra
  );

  return {
    subtotalMaterialesDirectos,
    subtotalTelas,
    costoMerma,
    costoInsumosMenores,
    costoManoObra,
    costoVariableTotal,
  };
}

/**
 * Precio sugerido de venta para alcanzar un Margen de Contribución objetivo sobre el precio.
 * Formula: Precio = CVU / (1 - margenPct / 100)
 */
export function calcularPrecioSugerido(
  costoVariableUnitario: number,
  margenObjetivoPct: number
): number {
  const cvu = Math.max(0, Number(costoVariableUnitario) || 0);
  const margen = Math.min(95, Math.max(0, Number(margenObjetivoPct) || 0));
  if (cvu <= 0) return 0;
  if (margen >= 100) return cvu;
  const raw = cvu / (1 - margen / 100);
  // Redondear al múltiplo de 100 más cercano para precios limpios en COP
  return Math.ceil(raw / 100) * 100;
}

/**
 * Cuota fija referencial por prenda usando un volumen anual normalizado (evita distorsión estacional).
 */
export function calcularCuotaFijaPorPrenda(
  gastoFijoAnual: number,
  volumenAnualObjetivo: number
): number {
  const gf = Number(gastoFijoAnual) || 0;
  const vol = Number(volumenAnualObjetivo) || 0;
  if (gf <= 0 || vol <= 0) return 0;
  return Math.round(gf / vol);
}

/**
 * Precio sugerido de venta absorbiendo la cuota fija referencial por prenda.
 * Formula: Precio = (CVU + CuotaFija) / (1 - margenNetoPct / 100)
 */
export function calcularPrecioSugeridoAbsorbido(
  costoVariableUnitario: number,
  cuotaFijaPorPrenda: number,
  margenNetoObjetivoPct: number
): number {
  const costoAbsorbido =
    Math.max(0, Number(costoVariableUnitario) || 0) +
    Math.max(0, Number(cuotaFijaPorPrenda) || 0);
  if (costoAbsorbido <= 0) return 0;
  const margen = Math.min(90, Math.max(0, Number(margenNetoObjetivoPct) || 0));
  return Math.ceil((costoAbsorbido / (1 - margen / 100)) / 100) * 100;
}

export function calcularGastoFijo(params: {
  montoTotalHogar: number;
  porcentajeTaller: number;
  frecuencia: FrecuenciaGastoFijo;
}): { montoAsignadoTaller: number; montoMensualEquivalente: number } {
  const total = Math.max(0, Number(params.montoTotalHogar) || 0);
  const pct = Math.min(100, Math.max(0, Number(params.porcentajeTaller) || 0));
  const montoAsignadoTaller = Math.round(total * (pct / 100));

  let divisor = 1;
  if (params.frecuencia === 'bimestral') divisor = 2;
  else if (params.frecuencia === 'anual') divisor = 12;

  const montoMensualEquivalente = Math.round(montoAsignadoTaller / divisor);
  return { montoAsignadoTaller, montoMensualEquivalente };
}

/**
 * Determina si un gasto fijo aplica en un año y mes (0..11) específicos según sus fechas de vigencia.
 * Si no tiene `vigente_desde` ni `vigente_hasta`, aplica a todos los meses mientras esté activo.
 */
export function esGastoFijoVigenteEnMes(
  gasto: GastoFijo,
  anio: number,
  mesIndex: number
): boolean {
  if (gasto.activo === false) return false;
  const inicioMes = new Date(anio, mesIndex, 1);
  const finMes = new Date(anio, mesIndex + 1, 0, 23, 59, 59, 999);

  if (gasto.vigente_desde) {
    const desde = new Date(`${gasto.vigente_desde}T00:00:00`);
    if (!isNaN(desde.getTime()) && finMes < desde) return false;
  }
  if (gasto.vigente_hasta) {
    const hasta = new Date(`${gasto.vigente_hasta}T23:59:59`);
    if (!isNaN(hasta.getTime()) && inicioMes > hasta) return false;
  }
  return true;
}

/**
 * Identifica si un egreso de caja corresponde a una devolución/anulación de venta o pedido
 * (para no descontarlo doble en rentabilidad, ya que esos montos ya se restan de los ingresos).
 */
export function esEgresoDevolucionCaja(concepto?: string | null): boolean {
  const c = (concepto || '').trim().toLowerCase();
  return (
    c.startsWith('devolución') ||
    c.startsWith('devolucion') ||
    c.startsWith('anulación') ||
    c.startsWith('anulacion')
  );
}

/**
 * Determina si un egreso de caja debe restarse como gasto operativo en el P&G.
 * Excluye devoluciones/anulaciones, compras de insumos (ya en BOM), pagos de gastos fijos
 * (ya en gastos_fijos) y retiros personales para evitar doble contabilización.
 */
export function esEgresoOperativoPyG(
  mov: Pick<MovimientoCaja, 'tipo' | 'concepto' | 'categoria_egreso'>
): boolean {
  if (mov.tipo !== 'egreso') return false;
  if (esEgresoDevolucionCaja(mov.concepto)) return false;
  if (mov.categoria_egreso) {
    return mov.categoria_egreso === 'gasto_operativo';
  }
  const c = (mov.concepto || '').trim().toLowerCase();
  if (
    c.startsWith('[insumos]') ||
    c.startsWith('[gasto fijo]') ||
    c.startsWith('[retiro]')
  ) {
    return false;
  }
  return true;
}

export interface ResumenMesEstacional {
  mesIndex: number; // 0..11
  mesNombre: string;
  mesCorto: string;
  esTemporadaAlta: boolean;
  esMesFuturo: boolean;
  ingresosNetos: number;
  ingresosPedidosConfeccion: number;
  ingresosConCosto: number;
  costoVariable: number;
  contribucionMarginal: number;
  gastosCajaOperativos: number;
  gastosCajaExcluidos: number;
  perdidasMerma: number;
  gastoFijoMensual: number;
  gastoFijoPresupuestado: number;
  gastoFijoTieneReal: boolean;
  utilidadNeta: number;
  acumuladoNetoAnual: number;
  unidadesVendidas: number;
  unidadesConCosto: number;
  ingresosConfeccion: number;
  ingresosReventa: number;
}

export interface ResultadoRentabilidadAnual {
  anio: number;
  mesesTranscurridos: number;
  gastoFijoMensual: number; // promedio mensual vigente en el año
  gastoFijoYtd: number; // gastos fijos solo de meses ya transcurridos
  gastoFijoAnual: number; // gastos fijos de los 12 meses del año
  ingresosTotalesAnio: number;
  ingresosPedidosAnio: number;
  ingresosConCostoAnio: number;
  costoVariableAnio: number;
  contribucionTotalAnio: number;
  gastosCajaOperativosAnio: number;
  gastosCajaExcluidosAnio: number;
  pedidosSinCostoCount: number;
  pedidosSinCostoIngresos: number;
  ventasSinCostoIngresos: number;
  perdidasMermaAnio: number;
  utilidadNetaYtd: number; // utilidad real acumulada a la fecha (sin restar meses futuros)
  utilidadNetaAnio: number; // utilidad neta proyectada contra los 12 meses de gastos fijos
  unidadesTotalesAnio: number;
  unidadesConCostoAnio: number;
  coberturaCostosPct: number; // 0..100 % de ingresos que tienen costo conocido
  razonMargenContribucion: number; // 0..1
  margenContribucionPromedioUnit: number; // MCU promedio ponderado en $
  puntoEquilibrioMensualPesos: number | null;
  puntoEquilibrioMensualUnidades: number | null;
  puntoEquilibrioAnualPesos: number | null;
  puntoEquilibrioAnualUnidades: number | null;
  avanceEquilibrioAnualPct: number;
  meses: ResumenMesEstacional[];
}

const MESES_ES = [
  { largo: 'Enero', corto: 'Ene', alta: true },
  { largo: 'Febrero', corto: 'Feb', alta: true },
  { largo: 'Marzo', corto: 'Mar', alta: true },
  { largo: 'Abril', corto: 'Abr', alta: true },
  { largo: 'Mayo', corto: 'May', alta: true },
  { largo: 'Junio', corto: 'Jun', alta: false },
  { largo: 'Julio', corto: 'Jul', alta: false },
  { largo: 'Agosto', corto: 'Ago', alta: false },
  { largo: 'Septiembre', corto: 'Sep', alta: false },
  { largo: 'Octubre', corto: 'Oct', alta: false },
  { largo: 'Noviembre', corto: 'Nov', alta: false },
  { largo: 'Diciembre', corto: 'Dic', alta: false },
];

export function calcularRentabilidadAnual(params: {
  anio: number;
  ventas: Venta[];
  productos: Producto[];
  gastosFijos: GastoFijo[];
  gastosFijosEjecucion?: GastoFijoEjecucion[];
  fichasMap?: Map<string, FichaTecnica>;
  pedidos?: PedidoConfeccion[];
  movimientosCaja?: MovimientoCaja[];
  prendasPerdida?: PrendaRevision[];
  fechaReferencia?: Date;
}): ResultadoRentabilidadAnual {
  const {
    anio,
    ventas,
    productos,
    gastosFijos,
    gastosFijosEjecucion = [],
    fichasMap,
    pedidos = [],
    movimientosCaja = [],
    prendasPerdida = [],
    fechaReferencia = new Date(),
  } = params;

  // Mapa rápido gastoFijoId__mes -> GastoFijoEjecucion para sustituir valores base por recibos reales
  const ejecucionByKey = new Map<string, GastoFijoEjecucion>();
  for (const ej of gastosFijosEjecucion) {
    if (ej.anio !== anio) continue;
    ejecucionByKey.set(`${ej.gasto_fijo_id}__${ej.mes}`, ej);
  }

  const refYear = fechaReferencia.getFullYear();
  const refMonth = fechaReferencia.getMonth(); // 0..11

  const varianteMap = new Map<string, { producto: Producto; variante: Variante }>();
  for (const p of productos) {
    for (const v of p.variantes || []) {
      varianteMap.set(v.id, { producto: p, variante: v });
    }
  }

  const resolverCostoVariante = (varianteId?: string | null, costoSnapshot?: number | null): number => {
    if (Number(costoSnapshot) > 0) return Number(costoSnapshot);
    const varInfo = varianteId ? varianteMap.get(varianteId) : undefined;
    if (Number(varInfo?.variante.costo_unitario) > 0) {
      return Number(varInfo?.variante.costo_unitario);
    }
    const ficha = varianteId && fichasMap ? fichasMap.get(varianteId) : undefined;
    return Number(ficha?.costo_variable_total) || 0;
  };

  const buckets: ResumenMesEstacional[] = MESES_ES.map((m, idx) => {
    const esMesFuturo = anio > refYear || (anio === refYear && idx > refMonth);
    const vigentesMes = gastosFijos.filter((g) => esGastoFijoVigenteEnMes(g, anio, idx));
    const gfPresup = Math.round(
      vigentesMes.reduce((acc, g) => acc + (Number(g.monto_mensual_equivalente) || 0), 0)
    );
    let gfTieneReal = false;
    const gfMes = Math.round(
      vigentesMes.reduce((acc, g) => {
        const ej = ejecucionByKey.get(`${g.id}__${idx}`);
        if (ej) {
          gfTieneReal = true;
          return acc + (Number(ej.monto_real_taller) || 0);
        }
        return acc + (Number(g.monto_mensual_equivalente) || 0);
      }, 0)
    );

    return {
      mesIndex: idx,
      mesNombre: m.largo,
      mesCorto: m.corto,
      esTemporadaAlta: m.alta,
      esMesFuturo,
      ingresosNetos: 0,
      ingresosPedidosConfeccion: 0,
      ingresosConCosto: 0,
      costoVariable: 0,
      contribucionMarginal: 0,
      gastosCajaOperativos: 0,
      gastosCajaExcluidos: 0,
      perdidasMerma: 0,
      gastoFijoMensual: gfMes,
      gastoFijoPresupuestado: gfPresup,
      gastoFijoTieneReal: gfTieneReal,
      utilidadNeta: esMesFuturo ? 0 : -gfMes,
      acumuladoNetoAnual: 0,
      unidadesVendidas: 0,
      unidadesConCosto: 0,
      ingresosConfeccion: 0,
      ingresosReventa: 0,
    };
  });

  // 1. Ventas POS + ajustes de devoluciones y cambios
  for (const v of ventas) {
    if (v.estado === 'anulada') continue;
    const dFecha = new Date(v.created_at);
    if (dFecha.getFullYear() !== anio) continue;
    const mIdx = dFecha.getMonth();
    const bucket = buckets[mIdx];
    if (!bucket) continue;

    const ajustes = v.ajustes_venta || [];
    const ajustesDelta = ajustes.reduce((acc, a) => acc + (Number(a.diferencia_monto) || 0), 0);
    const netoVenta = Math.max(0, (Number(v.total) || 0) + ajustesDelta);
    bucket.ingresosNetos += netoVenta;

    // Mapa de costo unitario original por línea de esta venta (para descontar devoluciones con el costo exacto)
    const costoOriginalByKey = new Map<string, number>();

    const items = v.detalles || v.detalles_venta || [];
    for (const d of items) {
      const cant = Number(d.cantidad) || 0;
      const subtotal = Number(d.subtotal) || 0;
      bucket.unidadesVendidas += cant;

      const varInfo = d.variante_id ? varianteMap.get(d.variante_id) : undefined;
      if (varInfo?.producto.tipo_origen === 'reventa') {
        bucket.ingresosReventa += subtotal;
      } else {
        bucket.ingresosConfeccion += subtotal;
      }

      const costoUnit = resolverCostoVariante(d.variante_id, d.costo_unitario);
      const key = d.variante_id ? `id:${d.variante_id}` : `name:${d.nombre_producto}::${d.talla}`;
      if (costoUnit > 0) {
        costoOriginalByKey.set(key, costoUnit);
        bucket.costoVariable += costoUnit * cant;
        bucket.ingresosConCosto += subtotal;
        bucket.unidadesConCosto += cant;
      }
    }

    // Aplicar devoluciones y prendas entregadas por cambio para que no quede utilidad ni unidades ficticias
    for (const aj of ajustes) {
      for (const dev of aj.items_devueltos || []) {
        const cant = Number(dev.cantidad) || 0;
        const sub = Number(dev.subtotal) || (Number(dev.valor_unitario) || 0) * cant;
        if (cant <= 0) continue;

        bucket.unidadesVendidas -= cant;
        const varInfo = dev.variante_id ? varianteMap.get(dev.variante_id) : undefined;
        if (varInfo?.producto.tipo_origen === 'reventa') {
          bucket.ingresosReventa -= sub;
        } else {
          bucket.ingresosConfeccion -= sub;
        }

        const key = dev.variante_id ? `id:${dev.variante_id}` : `name:${dev.nombre_producto}::${dev.talla}`;
        const costoUnit =
          costoOriginalByKey.get(key) ?? resolverCostoVariante(dev.variante_id, null);

        if (costoUnit > 0) {
          bucket.costoVariable -= costoUnit * cant;
          bucket.ingresosConCosto -= sub;
          bucket.unidadesConCosto -= cant;
        }
      }

      for (const ent of aj.items_entregados || []) {
        const cant = Number(ent.cantidad) || 0;
        const sub = Number(ent.subtotal) || (Number(ent.valor_unitario) || 0) * cant;
        if (cant <= 0) continue;

        bucket.unidadesVendidas += cant;
        const varInfo = ent.variante_id ? varianteMap.get(ent.variante_id) : undefined;
        if (varInfo?.producto.tipo_origen === 'reventa') {
          bucket.ingresosReventa += sub;
        } else {
          bucket.ingresosConfeccion += sub;
        }

        const costoUnit = resolverCostoVariante(ent.variante_id, null);
        if (costoUnit > 0) {
          bucket.costoVariable += costoUnit * cant;
          bucket.ingresosConCosto += sub;
          bucket.unidadesConCosto += cant;
        }
      }
    }
  }

  // 2. Pedidos de confección por encargo (excluyendo anulados)
  let pedidosSinCostoCount = 0;
  let pedidosSinCostoIngresos = 0;
  for (const p of pedidos) {
    if (p.estado === 'anulado') continue;
    const dFecha = new Date(p.created_at);
    if (dFecha.getFullYear() !== anio) continue;
    const bucket = buckets[dFecha.getMonth()];
    if (!bucket) continue;

    const totalPed = Math.max(0, Number(p.total) || 0);
    const costoEst = Math.max(0, Number(p.costo_estimado) || 0);

    bucket.ingresosNetos += totalPed;
    bucket.ingresosPedidosConfeccion += totalPed;
    bucket.ingresosConfeccion += totalPed;
    bucket.unidadesVendidas += 1;

    if (costoEst > 0) {
      bucket.costoVariable += costoEst;
      bucket.ingresosConCosto += totalPed;
      bucket.unidadesConCosto += 1;
    } else {
      pedidosSinCostoCount += 1;
      pedidosSinCostoIngresos += totalPed;
    }
  }

  // 3. Gastos operativos menores de caja (excluyendo devoluciones/anulaciones, insumos, fijos y retiros)
  for (const mov of movimientosCaja) {
    if (mov.tipo !== 'egreso') continue;
    if (esEgresoDevolucionCaja(mov.concepto)) continue;
    const dFecha = new Date(mov.created_at);
    if (dFecha.getFullYear() !== anio) continue;
    const bucket = buckets[dFecha.getMonth()];
    if (!bucket) continue;
    const monto = Math.max(0, Number(mov.monto) || 0);
    if (esEgresoOperativoPyG(mov)) {
      bucket.gastosCajaOperativos += monto;
    } else {
      bucket.gastosCajaExcluidos += monto;
    }
  }

  // 4. Pérdidas totales / mermas de prendas dañadas
  for (const rev of prendasPerdida) {
    if (rev.estado !== 'perdida_total') continue;
    const dFecha = new Date(rev.resuelto_at || rev.created_at);
    if (dFecha.getFullYear() !== anio) continue;
    const bucket = buckets[dFecha.getMonth()];
    if (!bucket) continue;
    const perdida = Math.max(0, Number(rev.costo_unitario) || 0) * Math.max(0, Number(rev.cantidad) || 0);
    bucket.perdidasMerma += perdida;
  }

  let acumuladoNetoYtd = 0;
  let ingresosTotalesAnio = 0;
  let ingresosPedidosAnio = 0;
  let ingresosConCostoAnio = 0;
  let costoVariableAnio = 0;
  let gastosCajaOperativosAnio = 0;
  let gastosCajaExcluidosAnio = 0;
  let perdidasMermaAnio = 0;
  let unidadesTotalesAnio = 0;
  let unidadesConCostoAnio = 0;
  let gastoFijoAnual = 0;
  let gastoFijoYtd = 0;
  let mesesTranscurridos = 0;

  for (const b of buckets) {
    b.ingresosConCosto = Math.max(0, Math.round(b.ingresosConCosto));
    b.costoVariable = Math.max(0, Math.round(b.costoVariable));
    b.unidadesVendidas = Math.max(0, b.unidadesVendidas);
    b.unidadesConCosto = Math.max(0, b.unidadesConCosto);
    b.gastosCajaOperativos = Math.round(b.gastosCajaOperativos);
    b.gastosCajaExcluidos = Math.round(b.gastosCajaExcluidos);
    b.perdidasMerma = Math.round(b.perdidasMerma);

    b.contribucionMarginal = Math.round(b.ingresosConCosto - b.costoVariable);
    gastoFijoAnual += b.gastoFijoMensual;

    if (!b.esMesFuturo) {
      mesesTranscurridos += 1;
      gastoFijoYtd += b.gastoFijoMensual;
      b.utilidadNeta = Math.round(
        b.contribucionMarginal - b.gastosCajaOperativos - b.perdidasMerma - b.gastoFijoMensual
      );
      acumuladoNetoYtd += b.utilidadNeta;
      b.acumuladoNetoAnual = acumuladoNetoYtd;
    } else {
      b.utilidadNeta = 0;
      b.acumuladoNetoAnual = acumuladoNetoYtd;
    }

    ingresosTotalesAnio += b.ingresosNetos;
    ingresosPedidosAnio += b.ingresosPedidosConfeccion;
    ingresosConCostoAnio += b.ingresosConCosto;
    costoVariableAnio += b.costoVariable;
    gastosCajaOperativosAnio += b.gastosCajaOperativos;
    gastosCajaExcluidosAnio += b.gastosCajaExcluidos;
    perdidasMermaAnio += b.perdidasMerma;
    unidadesTotalesAnio += b.unidadesVendidas;
    unidadesConCostoAnio += b.unidadesConCosto;
  }

  const ventasSinCostoIngresos = Math.max(
    0,
    Math.round(ingresosTotalesAnio - ingresosConCostoAnio - pedidosSinCostoIngresos)
  );

  const gastoFijoMensualPromedio = Math.round(gastoFijoAnual / 12);
  const contribucionTotalAnio = Math.round(ingresosConCostoAnio - costoVariableAnio);
  const utilidadNetaYtd = Math.round(
    contribucionTotalAnio - gastosCajaOperativosAnio - perdidasMermaAnio - gastoFijoYtd
  );
  const utilidadNetaAnio = Math.round(
    contribucionTotalAnio - gastosCajaOperativosAnio - perdidasMermaAnio - gastoFijoAnual
  );

  const coberturaCostosPct =
    ingresosTotalesAnio > 0
      ? Math.min(100, Math.max(0, Math.round((ingresosConCostoAnio / ingresosTotalesAnio) * 100)))
      : 0;

  // Razón de margen de contribución (MCU % sobre ventas con costo)
  const razonMargenContribucion =
    ingresosConCostoAnio > 0 ? contribucionTotalAnio / ingresosConCostoAnio : 0;

  const margenContribucionPromedioUnit =
    unidadesConCostoAnio > 0 ? contribucionTotalAnio / unidadesConCostoAnio : 0;

  const puntoEquilibrioMensualPesos =
    razonMargenContribucion > 0
      ? Math.ceil(gastoFijoMensualPromedio / razonMargenContribucion)
      : null;

  const puntoEquilibrioMensualUnidades =
    margenContribucionPromedioUnit > 0
      ? Math.ceil(gastoFijoMensualPromedio / margenContribucionPromedioUnit)
      : null;

  const puntoEquilibrioAnualPesos =
    razonMargenContribucion > 0
      ? Math.ceil(gastoFijoAnual / razonMargenContribucion)
      : null;

  const puntoEquilibrioAnualUnidades =
    margenContribucionPromedioUnit > 0
      ? Math.ceil(gastoFijoAnual / margenContribucionPromedioUnit)
      : null;

  const avanceEquilibrioAnualPct =
    gastoFijoAnual > 0
      ? Math.max(0, Math.round((contribucionTotalAnio / gastoFijoAnual) * 100))
      : contribucionTotalAnio > 0
      ? 100
      : 0;

  return {
    anio,
    mesesTranscurridos,
    gastoFijoMensual: gastoFijoMensualPromedio,
    gastoFijoYtd,
    gastoFijoAnual,
    ingresosTotalesAnio: Math.round(ingresosTotalesAnio),
    ingresosPedidosAnio: Math.round(ingresosPedidosAnio),
    ingresosConCostoAnio: Math.round(ingresosConCostoAnio),
    costoVariableAnio: Math.round(costoVariableAnio),
    contribucionTotalAnio,
    gastosCajaOperativosAnio,
    gastosCajaExcluidosAnio,
    pedidosSinCostoCount,
    pedidosSinCostoIngresos: Math.round(pedidosSinCostoIngresos),
    ventasSinCostoIngresos,
    perdidasMermaAnio,
    utilidadNetaYtd,
    utilidadNetaAnio,
    unidadesTotalesAnio,
    unidadesConCostoAnio,
    coberturaCostosPct,
    razonMargenContribucion,
    margenContribucionPromedioUnit: Math.round(margenContribucionPromedioUnit),
    puntoEquilibrioMensualPesos,
    puntoEquilibrioMensualUnidades,
    puntoEquilibrioAnualPesos,
    puntoEquilibrioAnualUnidades,
    avanceEquilibrioAnualPct,
    meses: buckets,
  };
}

/**
 * Calcula el Punto de Equilibrio en pesos ($) a partir del gasto fijo y el margen de contribución (%).
 */
export function calcularPuntoEquilibrioPesos(
  gastoFijo: number,
  margenContribucionPct: number
): number | null {
  const gf = Number(gastoFijo) || 0;
  const pct = Number(margenContribucionPct) || 0;
  if (gf <= 0 || pct <= 0) return null;
  return Math.ceil(gf / (pct / 100));
}

/**
 * Reparte una meta de venta anual ($) entre Temporada Alta (Ene–May, 5 meses)
 * y Temporada Baja (Jun–Dic, 7 meses) para estimar metas mensuales y diarias.
 */
export function calcularMetasDiariasEstacionales(params: {
  ventaAnualMeta: number;
  pesoTemporadaAltaPct?: number;
  diasLaboralesMes?: number;
}): {
  pesoAlta: number;
  pesoBaja: number;
  ventaMensualAlta: number;
  ventaDiariaAlta: number;
  ventaMensualBaja: number;
  ventaDiariaBaja: number;
} {
  const total = Math.max(0, Number(params.ventaAnualMeta) || 0);
  const pesoAlta = Math.min(95, Math.max(10, Number(params.pesoTemporadaAltaPct ?? 70)));
  const diasMes = Math.max(1, Number(params.diasLaboralesMes ?? 26));

  const ventaAnualAlta = Math.round(total * (pesoAlta / 100));
  const ventaAnualBaja = Math.max(0, Math.round(total - ventaAnualAlta));
  const ventaMensualAlta = Math.round(ventaAnualAlta / 5);
  const ventaMensualBaja = Math.round(ventaAnualBaja / 7);
  const ventaDiariaAlta = Math.round(ventaMensualAlta / diasMes);
  const ventaDiariaBaja = Math.round(ventaMensualBaja / diasMes);

  return {
    pesoAlta,
    pesoBaja: 100 - pesoAlta,
    ventaMensualAlta,
    ventaDiariaAlta,
    ventaMensualBaja,
    ventaDiariaBaja,
  };
}

export interface PresupuestoMesResumen {
  mesIndex: number; // 0..11
  mesNombre: string;
  mesCorto: string;
  esTemporadaAlta: boolean;
  esMesFuturo: boolean;
  ingresosLotesPresup: number;
  costoLotesPresup: number;
  unidadesPresup: number;
  capitalProduccionNueva: number;
  ingresosExtraPresup: number;
  margenExtraPct: number;
  costoExtraPresup: number;
  ingresosTotalPresup: number;
  costoTotalPresup: number;
  contribucionPresup: number;
  margenContribucionPresupPct: number;
  gastoFijoBasePresup: number;
  sueldoDuenoPresup: number;
  gastosCajaPresup: number;
  totalCargasFijasPresup: number;
  utilidadObjetivo: number;
  utilidadNetaPresup: number;
  ventaEquilibrioPresup: number | null;
  ventaObjetivoConUtilidad: number | null;
  brechaVsEquilibrio: number;
  brechaVsUtilidadObjetivo: number;
  ingresosReal: number;
  costoVariableReal: number;
  contribucionReal: number;
  gastoFijoReal: number;
  variacionGastoFijo: number; // positivo = sobrecosto, negativo = ahorro
  gastosCajaReal: number;
  perdidasMermaReal: number;
  utilidadNetaReal: number;
  cumplimientoVentasPct: number;
  desviacionVentas: number;
  desviacionUtilidad: number;
  acumuladoPresupAnual: number;
  acumuladoRealAnual: number;
  tieneRecibosReales: boolean;
  notas?: string | null;
}

export interface ResultadoPresupuestoAnual {
  anio: number;
  ingresosTotalPresupAnio: number;
  costoTotalPresupAnio: number;
  contribucionPresupAnio: number;
  margenContribucionPresupAnioPct: number;
  gastoFijoBasePresupAnio: number;
  sueldoDuenoPresupAnio: number;
  gastosCajaPresupAnio: number;
  totalCargasFijasPresupAnio: number;
  utilidadObjetivoAnio: number;
  utilidadNetaPresupAnio: number;
  ventaEquilibrioPresupAnio: number | null;
  ventaObjetivoConUtilidadAnio: number | null;
  brechaVsEquilibrioAnio: number;
  brechaVsUtilidadObjetivoAnio: number;
  capitalProduccionNuevaAnio: number;
  gastoFijoRealAnio: number;
  variacionGastoFijoAnio: number;
  cumplimientoVentasAnioPct: number;
  unidadesPresupAnio: number;
  meses: PresupuestoMesResumen[];
}

export function calcularPresupuestoAnual(params: {
  anio: number;
  presupuestosMensuales: PresupuestoMensual[];
  itemsLote: PresupuestoItemLote[];
  analisisReal: ResultadoRentabilidadAnual;
  margenFallbackPct?: number;
}): ResultadoPresupuestoAnual {
  const {
    anio,
    presupuestosMensuales,
    itemsLote,
    analisisReal,
    margenFallbackPct = 40,
  } = params;

  const pmByMes = new Map<number, PresupuestoMensual>();
  for (const pm of presupuestosMensuales) {
    if (pm.anio === anio) pmByMes.set(pm.mes, pm);
  }

  const itemsByMes = new Map<number, PresupuestoItemLote[]>();
  for (const it of itemsLote) {
    if (it.anio !== anio) continue;
    const list = itemsByMes.get(it.mes) || [];
    list.push(it);
    itemsByMes.set(it.mes, list);
  }

  let acumuladoPresup = 0;
  let acumuladoReal = 0;

  let ingresosTotalPresupAnio = 0;
  let costoTotalPresupAnio = 0;
  let gastoFijoBasePresupAnio = 0;
  let sueldoDuenoPresupAnio = 0;
  let gastosCajaPresupAnio = 0;
  let utilidadObjetivoAnio = 0;
  let capitalProduccionNuevaAnio = 0;
  let gastoFijoRealAnio = 0;
  let unidadesPresupAnio = 0;

  const meses: PresupuestoMesResumen[] = analisisReal.meses.map((mesReal) => {
    const idx = mesReal.mesIndex;
    const pm = pmByMes.get(idx);
    const itemsMes = itemsByMes.get(idx) || [];

    let ingresosLotesPresup = 0;
    let costoLotesPresup = 0;
    let unidadesPresup = 0;
    let capitalProduccionNueva = 0;

    for (const it of itemsMes) {
      const cant = Math.max(0, Number(it.cantidad_presupuestada) || 0);
      const precio = Math.max(0, Number(it.precio_unitario_presup) || 0);
      const costo = Math.max(0, Number(it.costo_unitario_presup) || 0);
      ingresosLotesPresup += cant * precio;
      costoLotesPresup += cant * costo;
      unidadesPresup += cant;
      if (!it.lote_id) {
        capitalProduccionNueva += cant * costo;
      }
    }

    ingresosLotesPresup = Math.round(ingresosLotesPresup);
    costoLotesPresup = Math.round(costoLotesPresup);
    capitalProduccionNueva = Math.round(capitalProduccionNueva);

    const ingresosExtraPresup = Math.round(Math.max(0, Number(pm?.ingresos_extra_presupuestados) || 0));
    const margenExtraPct = Math.min(100, Math.max(0, Number(pm?.margen_extra_pct ?? 45)));
    const costoExtraPresup = Math.round(ingresosExtraPresup * (1 - margenExtraPct / 100));

    const ingresosTotalPresup = ingresosLotesPresup + ingresosExtraPresup;
    const costoTotalPresup = costoLotesPresup + costoExtraPresup;
    const contribucionPresup = ingresosTotalPresup - costoTotalPresup;
    const margenContribucionPresupPct =
      ingresosTotalPresup > 0
        ? Math.round((contribucionPresup / ingresosTotalPresup) * 1000) / 10
        : 0;

    const gastoFijoBasePresup = mesReal.gastoFijoPresupuestado;
    const sueldoDuenoPresup = Math.round(Math.max(0, Number(pm?.sueldo_dueno_presupuestado) || 0));
    const gastosCajaPresup = Math.round(Math.max(0, Number(pm?.gastos_caja_presupuestados) || 0));
    const totalCargasFijasPresup = gastoFijoBasePresup + sueldoDuenoPresup + gastosCajaPresup;

    const utilidadObjetivo = Math.round(Math.max(0, Number(pm?.utilidad_objetivo_mensual) || 0));
    const utilidadNetaPresup = contribucionPresup - totalCargasFijasPresup;

    const margenParaObjetivo =
      margenContribucionPresupPct > 0
        ? margenContribucionPresupPct
        : margenFallbackPct > 0
        ? margenFallbackPct
        : 40;

    const ventaEquilibrioPresup = calcularPuntoEquilibrioPesos(
      totalCargasFijasPresup,
      margenParaObjetivo
    );
    const ventaObjetivoConUtilidad = calcularPuntoEquilibrioPesos(
      totalCargasFijasPresup + utilidadObjetivo,
      margenParaObjetivo
    );
    const brechaVsEquilibrio =
      ventaEquilibrioPresup !== null ? ingresosTotalPresup - ventaEquilibrioPresup : 0;
    const brechaVsUtilidadObjetivo =
      ventaObjetivoConUtilidad !== null ? ingresosTotalPresup - ventaObjetivoConUtilidad : 0;

    const cumplimientoVentasPct =
      ingresosTotalPresup > 0
        ? Math.round((mesReal.ingresosNetos / ingresosTotalPresup) * 100)
        : 0;
    const desviacionVentas = mesReal.ingresosNetos - ingresosTotalPresup;
    const desviacionUtilidad = mesReal.esMesFuturo ? 0 : mesReal.utilidadNeta - utilidadNetaPresup;
    const variacionGastoFijo = mesReal.gastoFijoMensual - gastoFijoBasePresup;

    acumuladoPresup += utilidadNetaPresup;
    acumuladoReal = mesReal.esMesFuturo ? acumuladoReal : acumuladoReal + mesReal.utilidadNeta;

    ingresosTotalPresupAnio += ingresosTotalPresup;
    costoTotalPresupAnio += costoTotalPresup;
    gastoFijoBasePresupAnio += gastoFijoBasePresup;
    sueldoDuenoPresupAnio += sueldoDuenoPresup;
    gastosCajaPresupAnio += gastosCajaPresup;
    utilidadObjetivoAnio += utilidadObjetivo;
    capitalProduccionNuevaAnio += capitalProduccionNueva;
    gastoFijoRealAnio += mesReal.gastoFijoMensual;
    unidadesPresupAnio += unidadesPresup;

    return {
      mesIndex: idx,
      mesNombre: mesReal.mesNombre,
      mesCorto: mesReal.mesCorto,
      esTemporadaAlta: mesReal.esTemporadaAlta,
      esMesFuturo: mesReal.esMesFuturo,
      ingresosLotesPresup,
      costoLotesPresup,
      unidadesPresup,
      capitalProduccionNueva,
      ingresosExtraPresup,
      margenExtraPct,
      costoExtraPresup,
      ingresosTotalPresup,
      costoTotalPresup,
      contribucionPresup,
      margenContribucionPresupPct,
      gastoFijoBasePresup,
      sueldoDuenoPresup,
      gastosCajaPresup,
      totalCargasFijasPresup,
      utilidadObjetivo,
      utilidadNetaPresup,
      ventaEquilibrioPresup,
      ventaObjetivoConUtilidad,
      brechaVsEquilibrio,
      brechaVsUtilidadObjetivo,
      ingresosReal: mesReal.ingresosNetos,
      costoVariableReal: mesReal.costoVariable,
      contribucionReal: mesReal.contribucionMarginal,
      gastoFijoReal: mesReal.gastoFijoMensual,
      variacionGastoFijo,
      gastosCajaReal: mesReal.gastosCajaOperativos,
      perdidasMermaReal: mesReal.perdidasMerma,
      utilidadNetaReal: mesReal.utilidadNeta,
      cumplimientoVentasPct,
      desviacionVentas,
      desviacionUtilidad,
      acumuladoPresupAnual: acumuladoPresup,
      acumuladoRealAnual: acumuladoReal,
      tieneRecibosReales: mesReal.gastoFijoTieneReal,
      notas: pm?.notas || null,
    };
  });

  const contribucionPresupAnio = ingresosTotalPresupAnio - costoTotalPresupAnio;
  const margenContribucionPresupAnioPct =
    ingresosTotalPresupAnio > 0
      ? Math.round((contribucionPresupAnio / ingresosTotalPresupAnio) * 1000) / 10
      : 0;
  const totalCargasFijasPresupAnio =
    gastoFijoBasePresupAnio + sueldoDuenoPresupAnio + gastosCajaPresupAnio;
  const utilidadNetaPresupAnio = contribucionPresupAnio - totalCargasFijasPresupAnio;

  const margenAnualParaObjetivo =
    margenContribucionPresupAnioPct > 0
      ? margenContribucionPresupAnioPct
      : margenFallbackPct > 0
      ? margenFallbackPct
      : 40;

  const ventaEquilibrioPresupAnio = calcularPuntoEquilibrioPesos(
    totalCargasFijasPresupAnio,
    margenAnualParaObjetivo
  );
  const ventaObjetivoConUtilidadAnio = calcularPuntoEquilibrioPesos(
    totalCargasFijasPresupAnio + utilidadObjetivoAnio,
    margenAnualParaObjetivo
  );
  const brechaVsEquilibrioAnio =
    ventaEquilibrioPresupAnio !== null ? ingresosTotalPresupAnio - ventaEquilibrioPresupAnio : 0;
  const brechaVsUtilidadObjetivoAnio =
    ventaObjetivoConUtilidadAnio !== null
      ? ingresosTotalPresupAnio - ventaObjetivoConUtilidadAnio
      : 0;
  const variacionGastoFijoAnio = gastoFijoRealAnio - gastoFijoBasePresupAnio;
  const cumplimientoVentasAnioPct =
    ingresosTotalPresupAnio > 0
      ? Math.round((analisisReal.ingresosTotalesAnio / ingresosTotalPresupAnio) * 100)
      : 0;

  return {
    anio,
    ingresosTotalPresupAnio,
    costoTotalPresupAnio,
    contribucionPresupAnio,
    margenContribucionPresupAnioPct,
    gastoFijoBasePresupAnio,
    sueldoDuenoPresupAnio,
    gastosCajaPresupAnio,
    totalCargasFijasPresupAnio,
    utilidadObjetivoAnio,
    utilidadNetaPresupAnio,
    ventaEquilibrioPresupAnio,
    ventaObjetivoConUtilidadAnio,
    brechaVsEquilibrioAnio,
    brechaVsUtilidadObjetivoAnio,
    capitalProduccionNuevaAnio,
    gastoFijoRealAnio,
    variacionGastoFijoAnio,
    cumplimientoVentasAnioPct,
    unidadesPresupAnio,
    meses,
  };
}
