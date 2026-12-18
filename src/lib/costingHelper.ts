import {
  FichaTecnica,
  FrecuenciaGastoFijo,
  GastoFijo,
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
}

export interface ResultadoCalculoFicha {
  subtotalMaterialesDirectos: number;
  costoInsumosMenores: number;
  costoManoObra: number;
  costoVariableTotal: number;
}

export function calcularTotalesFicha(params: {
  items: ItemCalculoFicha[];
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
    subtotalMaterialesDirectos + costoInsumosMenores + costoManoObra
  );

  return {
    subtotalMaterialesDirectos,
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

export interface ResumenMesEstacional {
  mesIndex: number; // 0..11
  mesNombre: string;
  mesCorto: string;
  esTemporadaAlta: boolean;
  ingresosNetos: number;
  ingresosConCosto: number;
  costoVariable: number;
  contribucionMarginal: number;
  gastoFijoMensual: number;
  utilidadNeta: number;
  acumuladoNetoAnual: number;
  unidadesVendidas: number;
  unidadesConCosto: number;
  ingresosConfeccion: number;
  ingresosReventa: number;
}

export interface ResultadoRentabilidadAnual {
  anio: number;
  gastoFijoMensual: number;
  gastoFijoAnual: number;
  ingresosTotalesAnio: number;
  ingresosConCostoAnio: number;
  costoVariableAnio: number;
  contribucionTotalAnio: number;
  utilidadNetaAnio: number;
  unidadesTotalesAnio: number;
  unidadesConCostoAnio: number;
  coberturaCostosPct: number; // % de ingresos que tienen costo conocido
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
  fichasMap?: Map<string, FichaTecnica>;
}): ResultadoRentabilidadAnual {
  const { anio, ventas, productos, gastosFijos, fichasMap } = params;

  const gastoFijoMensual = Math.round(
    gastosFijos
      .filter((g) => g.activo !== false)
      .reduce((acc, g) => acc + (Number(g.monto_mensual_equivalente) || 0), 0)
  );
  const gastoFijoAnual = gastoFijoMensual * 12;

  const varianteMap = new Map<string, { producto: Producto; variante: Variante }>();
  for (const p of productos) {
    for (const v of p.variantes || []) {
      varianteMap.set(v.id, { producto: p, variante: v });
    }
  }

  const buckets = MESES_ES.map((m, idx) => ({
    mesIndex: idx,
    mesNombre: m.largo,
    mesCorto: m.corto,
    esTemporadaAlta: m.alta,
    ingresosNetos: 0,
    ingresosConCosto: 0,
    costoVariable: 0,
    contribucionMarginal: 0,
    gastoFijoMensual,
    utilidadNeta: -gastoFijoMensual,
    acumuladoNetoAnual: 0,
    unidadesVendidas: 0,
    unidadesConCosto: 0,
    ingresosConfeccion: 0,
    ingresosReventa: 0,
  }));

  for (const v of ventas) {
    if (v.estado === 'anulada') continue;
    const dFecha = new Date(v.created_at);
    if (dFecha.getFullYear() !== anio) continue;
    const mIdx = dFecha.getMonth();
    const bucket = buckets[mIdx];
    if (!bucket) continue;

    const ajustesDelta = (v.ajustes_venta || []).reduce(
      (acc, a) => acc + (Number(a.diferencia_monto) || 0),
      0
    );
    const netoVenta = (Number(v.total) || 0) + ajustesDelta;
    bucket.ingresosNetos += netoVenta;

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

      // Prioridad para costo: 1) snapshot guardado en la venta, 2) variante actual, 3) ficha técnica
      const ficha = d.variante_id && fichasMap ? fichasMap.get(d.variante_id) : undefined;
      const costoUnit =
        Number(d.costo_unitario) > 0
          ? Number(d.costo_unitario)
          : Number(varInfo?.variante.costo_unitario) > 0
          ? Number(varInfo?.variante.costo_unitario)
          : Number(ficha?.costo_variable_total) || 0;

      if (costoUnit > 0 && cant > 0) {
        bucket.costoVariable += costoUnit * cant;
        bucket.ingresosConCosto += subtotal;
        bucket.unidadesConCosto += cant;
      }
    }
  }

  let acumuladoNeto = 0;
  let ingresosTotalesAnio = 0;
  let ingresosConCostoAnio = 0;
  let costoVariableAnio = 0;
  let unidadesTotalesAnio = 0;
  let unidadesConCostoAnio = 0;

  for (const b of buckets) {
    // Contribución marginal = Ingresos con costo conocido - Costo variable conocido
    b.contribucionMarginal = Math.round(b.ingresosConCosto - b.costoVariable);
    b.utilidadNeta = Math.round(b.contribucionMarginal - b.gastoFijoMensual);
    acumuladoNeto += b.utilidadNeta;
    b.acumuladoNetoAnual = acumuladoNeto;

    ingresosTotalesAnio += b.ingresosNetos;
    ingresosConCostoAnio += b.ingresosConCosto;
    costoVariableAnio += b.costoVariable;
    unidadesTotalesAnio += b.unidadesVendidas;
    unidadesConCostoAnio += b.unidadesConCosto;
  }

  const contribucionTotalAnio = Math.round(ingresosConCostoAnio - costoVariableAnio);
  const utilidadNetaAnio = Math.round(contribucionTotalAnio - gastoFijoAnual);
  const coberturaCostosPct =
    ingresosTotalesAnio > 0
      ? Math.round((ingresosConCostoAnio / ingresosTotalesAnio) * 100)
      : 0;

  // Razón de margen de contribución (MCU % sobre ventas con costo)
  const razonMargenContribucion =
    ingresosConCostoAnio > 0 ? contribucionTotalAnio / ingresosConCostoAnio : 0;

  const margenContribucionPromedioUnit =
    unidadesConCostoAnio > 0 ? contribucionTotalAnio / unidadesConCostoAnio : 0;

  const puntoEquilibrioMensualPesos =
    razonMargenContribucion > 0
      ? Math.ceil(gastoFijoMensual / razonMargenContribucion)
      : null;

  const puntoEquilibrioMensualUnidades =
    margenContribucionPromedioUnit > 0
      ? Math.ceil(gastoFijoMensual / margenContribucionPromedioUnit)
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
    gastoFijoMensual,
    gastoFijoAnual,
    ingresosTotalesAnio: Math.round(ingresosTotalesAnio),
    ingresosConCostoAnio: Math.round(ingresosConCostoAnio),
    costoVariableAnio: Math.round(costoVariableAnio),
    contribucionTotalAnio,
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
