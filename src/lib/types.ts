export interface Colegio {
  id: string;
  nombre: string;
  contacto?: string | null;
  color_tema?: string | null;
  activo: boolean;
  created_at?: string;
}

export interface Categoria {
  id: string;
  nombre: string;
  descripcion?: string | null;
}

export interface Variante {
  id: string;
  producto_id: string;
  talla: string;
  precio: number;
  costo_unitario?: number | null;
  stock: number;
  stock_minimo: number;
  sku?: string | null;
  codigo_qr?: string | null;
  lotes?: LoteInventario[];
}

export type OrigenLote = 'produccion' | 'compra' | 'inicial' | 'ajuste' | 'devolucion';

export interface LoteInventario {
  id: string;
  codigo_lote: string;
  variante_id: string;
  producto_id: string;
  anio_lote: number;
  origen: OrigenLote;
  referencia?: string | null;
  cantidad_inicial: number;
  cantidad_disponible: number;
  costo_unitario?: number | null;
  ficha_snapshot?: Record<string, any> | null;
  usuario_id?: string | null;
  usuario_nombre?: string | null;
  created_at: string;
}

export interface DetalleVentaLote {
  id: string;
  venta_id: string;
  detalle_venta_id: string;
  lote_id: string;
  codigo_lote: string;
  cantidad: number;
  costo_unitario: number;
  created_at?: string;
}

export interface InsumoHistorialPrecio {
  id: string;
  insumo_id: string;
  precio_compra_anterior: number;
  precio_compra_nuevo: number;
  costo_consumo_anterior: number;
  costo_consumo_nuevo: number;
  factor_conversion: number;
  proveedor?: string | null;
  notas?: string | null;
  usuario_nombre?: string | null;
  created_at: string;
}

export interface Producto {
  id: string;
  colegio_id: string;
  categoria_id?: string | null;
  nombre: string;
  descripcion?: string | null;
  tipo_origen?: 'confeccion_propia' | 'reventa' | null;
  orden_pos?: number | null;
  activo: boolean;
  created_at?: string;
  colegios?: Colegio;
  categorias?: Categoria;
  variantes?: Variante[];
}

export interface SesionCaja {
  id: string;
  usuario_id?: string | null;
  usuario_nombre?: string | null;
  monto_apertura: number;
  monto_cierre?: number | null;
  monto_esperado?: number | null;
  diferencia?: number | null;
  observaciones?: string | null;
  fecha_apertura: string;
  fecha_cierre?: string | null;
  estado: 'abierta' | 'cerrada';
}

export type CategoriaEgresoCaja =
  | 'gasto_operativo'
  | 'compra_insumos'
  | 'pago_gasto_fijo'
  | 'retiro_socio'
  | 'devolucion';

export interface MovimientoCaja {
  id: string;
  sesion_id: string;
  tipo: 'egreso' | 'ingreso';
  categoria_egreso?: CategoriaEgresoCaja | null;
  concepto: string;
  monto: number;
  created_at: string;
}

export interface Venta {
  id: string;
  numero_venta?: number | null;
  sesion_caja_id?: string | null;
  vendedor_id?: string | null;
  vendedor_nombre?: string | null;
  registrado_por_nombre?: string | null;
  cliente_nombre?: string | null;
  cliente_telefono?: string | null;
  metodo_pago: 'efectivo' | 'transferencia' | 'mixto';
  total: number;
  monto_recibido?: number | null;
  monto_efectivo?: number | null;
  monto_transferencia?: number | null;
  cambio?: number | null;
  estado?: 'completada' | 'con_cambio' | 'devolucion_parcial' | 'devolucion_total' | 'anulada';
  descuento_autorizado_por?: string | null;
  motivo_anulacion?: string | null;
  anulada_at?: string | null;
  anulada_por?: string | null;
  created_at: string;
  detalles?: DetalleVenta[];
  detalles_venta?: DetalleVenta[];
  ajustes_venta?: AjusteVenta[];
}

export interface AjusteItemResumen {
  variante_id?: string | null;
  producto_id?: string | null;
  lote_id?: string | null;
  codigo_lote?: string | null;
  nombre_producto: string;
  talla: string;
  cantidad: number;
  valor_unitario: number;
  subtotal: number;
  condicion?: 'buen_estado' | 'arreglo' | 'perdida_total';
}

export interface AjusteVenta {
  id: string;
  venta_id: string;
  numero_venta?: number | null;
  sesion_caja_id?: string | null;
  tipo: 'cambio' | 'devolucion_parcial' | 'devolucion_total';
  items_devueltos: AjusteItemResumen[];
  items_entregados: AjusteItemResumen[];
  diferencia_monto: number;
  metodo_pago: 'efectivo' | 'transferencia' | 'ninguno';
  motivo: string;
  autorizado_por?: string | null;
  registrado_por?: string | null;
  created_at: string;
}

export interface PrendaRevision {
  id: string;
  venta_id?: string | null;
  numero_venta?: number | null;
  ajuste_id?: string | null;
  variante_id?: string | null;
  producto_id?: string | null;
  lote_id?: string | null;
  codigo_lote?: string | null;
  producto_nombre: string;
  talla: string;
  cantidad: number;
  costo_unitario?: number | null;
  estado: 'pendiente_arreglo' | 'reingresada' | 'perdida_total';
  motivo?: string | null;
  registrado_por?: string | null;
  resuelto_por?: string | null;
  resuelto_at?: string | null;
  created_at: string;
}

export interface DetalleVenta {
  id: string;
  venta_id: string;
  variante_id?: string | null;
  lote_id?: string | null;
  codigo_lote?: string | null;
  nombre_producto: string;
  talla: string;
  cantidad: number;
  precio_unitario: number;
  costo_unitario?: number | null;
  descuento?: number;
  subtotal: number;
}

export interface MovimientoInventario {
  id: string;
  variante_id: string;
  producto_id: string;
  lote_id?: string | null;
  codigo_lote?: string | null;
  producto_nombre: string;
  talla: string;
  tipo:
    | 'entrada_inicial'
    | 'entrada_lote'
    | 'ajuste_conteo'
    | 'ajuste_manual'
    | 'salida_venta'
    | 'entrada_anulacion'
    | 'entrada_cambio'
    | 'salida_cambio'
    | 'entrada_devolucion'
    | 'devolucion_arreglo'
    | 'devolucion_merma'
    | 'reingreso_arreglo';
  cantidad: number;
  stock_anterior: number;
  stock_nuevo: number;
  costo_unitario?: number | null;
  costo_total?: number | null;
  motivo?: string | null;
  usuario_id?: string | null;
  usuario_nombre?: string | null;
  created_at: string;
}

export interface Cliente {
  id: string;
  nombre: string;
  telefono?: string | null;
  notas?: string | null;
  total_compras?: number;
  ultima_compra_at?: string | null;
  created_at?: string;
}

export interface PedidoConfeccion {
  id: string;
  cliente_nombre: string;
  cliente_telefono: string;
  colegio_id?: string | null;
  descripcion_prenda: string;
  talla_o_medidas: string;
  total: number;
  costo_estimado?: number | null;
  saldo_pendiente: number;
  fecha_entrega_estimada?: string | null;
  estado: 'pendiente' | 'en_confeccion' | 'listo' | 'entregado' | 'anulado';
  notas?: string | null;
  motivo_anulacion?: string | null;
  anulada_at?: string | null;
  anulada_por?: string | null;
  created_at: string;
  colegios?: Colegio;
  abonos?: Abono[];
}

export interface Abono {
  id: string;
  pedido_id: string;
  sesion_caja_id?: string | null;
  monto: number;
  metodo_pago: 'efectivo' | 'transferencia';
  created_at: string;
}

export interface ConfiguracionNegocio {
  id: string;
  nombre_negocio: string;
  telefono_whatsapp: string;
  direccion: string;
  mensaje_ticket: string;
  ancho_papel_mm: number; // 58 u 80
  simbolo_moneda: string;
  volumen_anual_objetivo?: number | null;
}

export interface Usuario {
  id: string;
  nombre: string;
  username?: string;
  email?: string | null;
  telefono?: string | null;
  documento?: string | null;
  pin?: string | null;
  rol: 'admin' | 'vendedor';
  activo: boolean;
  created_at?: string;
}

export type CategoriaInsumo = 'tela' | 'accesorio' | 'bordado_estampado' | 'empaque' | 'otro';

export interface Insumo {
  id: string;
  nombre: string;
  categoria: CategoriaInsumo;
  unidad_compra: string;
  unidad_consumo: string;
  factor_conversion: number;
  precio_compra: number;
  costo_por_unidad_consumo: number;
  proveedor?: string | null;
  notas?: string | null;
  activo: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface FichaTecnicaItem {
  id: string;
  ficha_id: string;
  insumo_id?: string | null;
  nombre_insumo: string;
  unidad_consumo: string;
  cantidad: number;
  costo_unitario_consumo: number;
  subtotal: number;
  created_at?: string;
}

export interface FichaTecnica {
  id: string;
  variante_id: string;
  producto_id: string;
  mano_obra_modo: 'destajo' | 'tiempo';
  mano_obra_valor: number;
  minutos_confeccion: number;
  tarifa_hora_mod: number;
  insumos_menores_modo: 'fijo' | 'porcentaje';
  insumos_menores_valor: number;
  merma_pct?: number | null;
  costo_merma?: number | null;
  subtotal_materiales_directos: number;
  costo_insumos_menores: number;
  costo_mano_obra: number;
  costo_variable_total: number;
  margen_objetivo_pct?: number | null;
  notas?: string | null;
  created_at?: string;
  updated_at?: string;
  items?: FichaTecnicaItem[];
  ficha_tecnica_items?: FichaTecnicaItem[];
}

export type CategoriaGastoFijo =
  | 'arriendo'
  | 'servicios'
  | 'mantenimiento'
  | 'depreciacion'
  | 'nomina_fija'
  | 'transporte'
  | 'otro';
export type FrecuenciaGastoFijo = 'mensual' | 'bimestral' | 'anual';

export interface GastoFijo {
  id: string;
  concepto: string;
  categoria: CategoriaGastoFijo;
  monto_total_hogar: number;
  porcentaje_taller: number;
  monto_asignado_taller: number;
  frecuencia: FrecuenciaGastoFijo;
  monto_mensual_equivalente: number;
  vigente_desde?: string | null;
  vigente_hasta?: string | null;
  notas?: string | null;
  activo: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface PresupuestoMensual {
  id: string;
  anio: number;
  mes: number; // 0..11
  utilidad_objetivo_mensual: number;
  sueldo_dueno_presupuestado: number;
  gastos_caja_presupuestados: number;
  ingresos_extra_presupuestados: number;
  margen_extra_pct: number;
  notas?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PresupuestoItemLote {
  id: string;
  anio: number;
  mes: number; // 0..11
  producto_id: string;
  variante_id: string;
  lote_id?: string | null; // null = Nuevo Lote / Producción futura (Ficha HOY)
  codigo_lote?: string | null;
  producto_nombre: string;
  talla: string;
  cantidad_presupuestada: number;
  precio_unitario_presup: number;
  costo_unitario_presup: number;
  created_at?: string;
  updated_at?: string;
}

export interface GastoFijoEjecucion {
  id: string;
  gasto_fijo_id: string;
  anio: number;
  mes: number; // 0..11
  monto_total_hogar_real: number;
  porcentaje_taller_real: number;
  monto_real_taller: number;
  fecha_pago?: string | null;
  notas?: string | null;
  created_at?: string;
  updated_at?: string;
}

