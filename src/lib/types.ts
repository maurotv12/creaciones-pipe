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

export interface MovimientoCaja {
  id: string;
  sesion_id: string;
  tipo: 'egreso' | 'ingreso';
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

