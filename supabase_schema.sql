-- ==========================================================
-- SISTEMA CREACIONES PIPE - ESQUEMA DE BASE DE DATOS
-- ==========================================================

-- 1. Colegios / Instituciones Educativas
CREATE TABLE IF NOT EXISTS colegios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre TEXT NOT NULL,
    contacto TEXT,
    color_tema TEXT DEFAULT 'default',
    activo BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Categorías de prendas (Diario, Deporte, Gala, Accesorios)
CREATE TABLE IF NOT EXISTS categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre TEXT NOT NULL,
    descripcion TEXT
);

-- 3. Catálogo de Prendas / Productos base
CREATE TABLE IF NOT EXISTS productos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    colegio_id UUID REFERENCES colegios(id) ON DELETE CASCADE,
    categoria_id UUID REFERENCES categorias(id) ON DELETE SET NULL,
    nombre TEXT NOT NULL,
    descripcion TEXT,
    tipo_origen TEXT DEFAULT 'confeccion_propia', -- 'confeccion_propia', 'reventa'
    orden_pos INT DEFAULT 0,
    activo BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Variantes de Talla, Precio, Costo y Stock
CREATE TABLE IF NOT EXISTS variantes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    producto_id UUID REFERENCES productos(id) ON DELETE CASCADE,
    talla TEXT NOT NULL,
    precio NUMERIC(12, 2) NOT NULL,
    costo_unitario NUMERIC(12, 2) DEFAULT 0,
    stock INT NOT NULL DEFAULT 0,
    stock_minimo INT DEFAULT 3,
    sku TEXT,
    codigo_qr TEXT UNIQUE,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. Control de Turnos / Sesiones de Caja (Soporta múltiples cajas simultáneas por vendedor)
CREATE TABLE IF NOT EXISTS sesiones_caja (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID,
    usuario_nombre TEXT,
    monto_apertura NUMERIC(12, 2) NOT NULL,
    monto_cierre NUMERIC(12, 2),
    monto_esperado NUMERIC(12, 2),
    diferencia NUMERIC(12, 2),
    observaciones TEXT,
    fecha_apertura TIMESTAMPTZ DEFAULT now(),
    fecha_cierre TIMESTAMPTZ,
    estado TEXT DEFAULT 'abierta' -- 'abierta', 'cerrada'
);

-- 6. Movimientos de Caja (Gastos menores o ingresos varios)
CREATE TABLE IF NOT EXISTS movimientos_caja (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sesion_id UUID REFERENCES sesiones_caja(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL, -- 'egreso', 'ingreso'
    concepto TEXT NOT NULL,
    monto NUMERIC(12, 2) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. Ventas Directas (Punto de Venta / Mostrador)
CREATE TABLE IF NOT EXISTS ventas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    numero_venta SERIAL,
    sesion_caja_id UUID REFERENCES sesiones_caja(id) ON DELETE SET NULL,
    vendedor_id UUID,
    vendedor_nombre TEXT,
    registrado_por_nombre TEXT,
    cliente_nombre TEXT,
    cliente_telefono TEXT,
    metodo_pago TEXT NOT NULL, -- 'efectivo', 'transferencia', 'mixto'
    total NUMERIC(12, 2) NOT NULL,
    monto_recibido NUMERIC(12, 2),
    monto_efectivo NUMERIC(12, 2),
    monto_transferencia NUMERIC(12, 2),
    cambio NUMERIC(12, 2),
    estado TEXT DEFAULT 'completada', -- 'completada', 'con_cambio', 'devolucion_parcial', 'anulada'
    motivo_anulacion TEXT,
    anulada_at TIMESTAMPTZ,
    anulada_por TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS detalles_venta (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venta_id UUID REFERENCES ventas(id) ON DELETE CASCADE,
    variante_id UUID REFERENCES variantes(id) ON DELETE RESTRICT,
    nombre_producto TEXT NOT NULL,
    talla TEXT NOT NULL,
    cantidad INT NOT NULL,
    precio_unitario NUMERIC(12, 2) NOT NULL,
    descuento NUMERIC(12, 2) DEFAULT 0,
    subtotal NUMERIC(12, 2) NOT NULL
);

-- 8. Pedidos de Confección por Encargo
CREATE TABLE IF NOT EXISTS pedidos_confeccion (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cliente_nombre TEXT NOT NULL,
    cliente_telefono TEXT NOT NULL,
    colegio_id UUID REFERENCES colegios(id) ON DELETE SET NULL,
    descripcion_prenda TEXT NOT NULL,
    talla_o_medidas TEXT NOT NULL,
    total NUMERIC(12, 2) NOT NULL,
    saldo_pendiente NUMERIC(12, 2) NOT NULL,
    fecha_entrega_estimada DATE,
    estado TEXT DEFAULT 'pendiente', -- 'pendiente', 'en_confeccion', 'listo', 'entregado'
    notas TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 9. Abonos a Pedidos
CREATE TABLE IF NOT EXISTS abonos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pedido_id UUID REFERENCES pedidos_confeccion(id) ON DELETE CASCADE,
    sesion_caja_id UUID REFERENCES sesiones_caja(id) ON DELETE SET NULL,
    monto NUMERIC(12, 2) NOT NULL,
    metodo_pago TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 10. Configuración del Negocio (Ticketera DigitalPOS, datos de recibo)
CREATE TABLE IF NOT EXISTS configuracion_negocio (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre_negocio TEXT DEFAULT 'Creaciones Pipe',
    telefono_whatsapp TEXT DEFAULT '',
    direccion TEXT DEFAULT '',
    mensaje_ticket TEXT DEFAULT '¡Gracias por apoyar a la confección local!',
    ancho_papel_mm INT DEFAULT 58, -- 58 u 80 para DigitalPOS
    simbolo_moneda TEXT DEFAULT '$',
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Insertar configuración inicial
INSERT INTO configuracion_negocio (nombre_negocio, mensaje_ticket, ancho_papel_mm)
VALUES ('Creaciones Pipe', '¡Gracias por su compra! Uniformes escolares de calidad.', 58)
ON CONFLICT DO NOTHING;

-- Insertar Categorías Básicas
INSERT INTO categorias (nombre, descripcion) VALUES
('Diario', 'Uniformes de uso diario'),
('Educación Física', 'Sudaderas, pantalonetas y camisetas deportivas'),
('Gala', 'Uniformes de ceremonias y actos cívicos'),
('Accesorios', 'Medias, corbatas, escudos, cinturones')
ON CONFLICT DO NOTHING;

-- Insertar Colegio y Productos de Demostración
DO $$
DECLARE
    v_col_id UUID;
    v_cat_diario UUID;
    v_prod_id UUID;
BEGIN
    -- Crear colegio demo si no existe
    INSERT INTO colegios (nombre, contacto) 
    VALUES ('Colegio San José', 'Calle 10 # 5-20')
    RETURNING id INTO v_col_id;

    SELECT id INTO v_cat_diario FROM categorias WHERE nombre = 'Diario' LIMIT 1;

    -- Crear producto demo
    INSERT INTO productos (colegio_id, categoria_id, nombre, descripcion)
    VALUES (v_col_id, v_cat_diario, 'Camisa Polo Blanca', 'Camisa polo con bordado de escudo')
    RETURNING id INTO v_prod_id;

    -- Variantes de tallas
    INSERT INTO variantes (producto_id, talla, precio, stock, stock_minimo) VALUES
    (v_prod_id, 'Talla 8', 32000, 5, 2),
    (v_prod_id, 'Talla 10', 34000, 6, 2),
    (v_prod_id, 'Talla 12', 36000, 4, 2),
    (v_prod_id, 'Talla 14', 38000, 3, 2),
    (v_prod_id, 'Talla 16', 40000, 2, 2);
END $$;

-- Habilitar permisos de lectura y escritura para la app
ALTER TABLE colegios ENABLE ROW LEVEL SECURITY;
ALTER TABLE categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE variantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sesiones_caja ENABLE ROW LEVEL SECURITY;
ALTER TABLE movimientos_caja ENABLE ROW LEVEL SECURITY;
ALTER TABLE ventas ENABLE ROW LEVEL SECURITY;
ALTER TABLE detalles_venta ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedidos_confeccion ENABLE ROW LEVEL SECURITY;
ALTER TABLE abonos ENABLE ROW LEVEL SECURITY;
ALTER TABLE configuracion_negocio ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Acceso total colegios" ON colegios FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total categorias" ON categorias FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total productos" ON productos FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total variantes" ON variantes FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total sesiones_caja" ON sesiones_caja FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total movimientos_caja" ON movimientos_caja FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total ventas" ON ventas FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total detalles_venta" ON detalles_venta FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total pedidos_confeccion" ON pedidos_confeccion FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total abonos" ON abonos FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total configuracion_negocio" ON configuracion_negocio FOR ALL USING (true) WITH CHECK (true);

-- 11. Usuarios y Roles (Login con usuario/contraseña + PIN rápido para autorizaciones exprés)
CREATE TABLE IF NOT EXISTS usuarios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre TEXT NOT NULL,
    username TEXT UNIQUE,
    password_hash TEXT,
    email TEXT,
    telefono TEXT,
    documento TEXT,
    pin TEXT DEFAULT '0000',
    rol TEXT NOT NULL DEFAULT 'vendedor', -- 'admin' o 'vendedor'
    activo BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Acceso total usuarios" ON usuarios FOR ALL USING (true) WITH CHECK (true);

INSERT INTO usuarios (nombre, username, password_hash, pin, rol) VALUES
('Administrador Pipe', 'admin', '$2b$10$wphoUI1g.hh1UWjorlAmEedz355injiENGR3qoQqRYaN3w8lxC5Wm', '1234', 'admin'),
('Vendedor Mostrador', 'vendedor', '$2b$10$RpD7nVqN8IYuWu7YLo7CJ.2KKrmjkHO/clowqNtnIcfRAGKW2dd9.', '0000', 'vendedor')
ON CONFLICT DO NOTHING;

-- 12. Actualización para Ventas Existentes (Migración de Validación y Anulación)
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS estado TEXT DEFAULT 'completada';
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS motivo_anulacion TEXT;
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS anulada_at TIMESTAMPTZ;
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS anulada_por TEXT;

-- 13. Soporte para Descuentos Manuales por Prenda
ALTER TABLE detalles_venta ADD COLUMN IF NOT EXISTS descuento NUMERIC(12, 2) DEFAULT 0;

-- 14. Migración de Autenticación (Usuario + Contraseña), Múltiples Cajas y Vendedor en Ventas
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS username TEXT UNIQUE;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telefono TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS documento TEXT;

ALTER TABLE sesiones_caja ADD COLUMN IF NOT EXISTS usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE sesiones_caja ADD COLUMN IF NOT EXISTS usuario_nombre TEXT;

ALTER TABLE ventas ADD COLUMN IF NOT EXISTS vendedor_id UUID REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS vendedor_nombre TEXT;
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS registrado_por_nombre TEXT;

-- Asignar credenciales iniciales a los usuarios base existentes si aún no tienen username
UPDATE usuarios
SET username = 'admin',
    password_hash = '$2b$10$wphoUI1g.hh1UWjorlAmEedz355injiENGR3qoQqRYaN3w8lxC5Wm'
WHERE id = (
    SELECT id FROM usuarios WHERE rol = 'admin' AND username IS NULL ORDER BY created_at LIMIT 1
);

UPDATE usuarios
SET username = 'vendedor',
    password_hash = '$2b$10$RpD7nVqN8IYuWu7YLo7CJ.2KKrmjkHO/clowqNtnIcfRAGKW2dd9.'
WHERE id = (
    SELECT id FROM usuarios WHERE rol = 'vendedor' AND username IS NULL ORDER BY created_at LIMIT 1
);

-- 15. Fase 1 Inventario Financiero: Origen (Confección/Reventa), Costos Unitarios y Kardex Histórico
ALTER TABLE productos ADD COLUMN IF NOT EXISTS tipo_origen TEXT DEFAULT 'confeccion_propia';
ALTER TABLE variantes ADD COLUMN IF NOT EXISTS costo_unitario NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE detalles_venta ADD COLUMN IF NOT EXISTS costo_unitario NUMERIC(12, 2) DEFAULT 0;

CREATE TABLE IF NOT EXISTS movimientos_inventario (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    variante_id UUID REFERENCES variantes(id) ON DELETE CASCADE,
    producto_id UUID REFERENCES productos(id) ON DELETE CASCADE,
    producto_nombre TEXT NOT NULL,
    talla TEXT NOT NULL,
    tipo TEXT NOT NULL, -- 'entrada_inicial', 'entrada_lote', 'ajuste_conteo', 'ajuste_manual', 'salida_venta', 'entrada_anulacion'
    cantidad INT NOT NULL,
    stock_anterior INT NOT NULL,
    stock_nuevo INT NOT NULL,
    motivo TEXT,
    usuario_id UUID,
    usuario_nombre TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE movimientos_inventario ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Acceso total movimientos_inventario" ON movimientos_inventario FOR ALL USING (true) WITH CHECK (true);

-- 16. Cambios, Devoluciones, Pagos Mixtos Exactos, Número de Venta y Bandeja de Arreglos
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS numero_venta SERIAL;
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS monto_efectivo NUMERIC(12, 2);
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS monto_transferencia NUMERIC(12, 2);

CREATE TABLE IF NOT EXISTS ajustes_venta (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venta_id UUID REFERENCES ventas(id) ON DELETE CASCADE,
    numero_venta BIGINT,
    sesion_caja_id UUID REFERENCES sesiones_caja(id) ON DELETE SET NULL,
    tipo TEXT NOT NULL, -- 'cambio', 'devolucion_parcial', 'devolucion_total'
    items_devueltos JSONB NOT NULL DEFAULT '[]'::jsonb,
    items_entregados JSONB NOT NULL DEFAULT '[]'::jsonb,
    diferencia_monto NUMERIC(12, 2) NOT NULL DEFAULT 0,
    metodo_pago TEXT NOT NULL DEFAULT 'ninguno', -- 'efectivo', 'transferencia', 'ninguno'
    motivo TEXT NOT NULL,
    autorizado_por TEXT,
    registrado_por TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS prendas_revision (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venta_id UUID REFERENCES ventas(id) ON DELETE SET NULL,
    numero_venta BIGINT,
    ajuste_id UUID REFERENCES ajustes_venta(id) ON DELETE SET NULL,
    variante_id UUID REFERENCES variantes(id) ON DELETE SET NULL,
    producto_id UUID REFERENCES productos(id) ON DELETE SET NULL,
    producto_nombre TEXT NOT NULL,
    talla TEXT NOT NULL,
    cantidad INT NOT NULL DEFAULT 1,
    costo_unitario NUMERIC(12, 2) DEFAULT 0,
    estado TEXT NOT NULL DEFAULT 'pendiente_arreglo', -- 'pendiente_arreglo', 'reingresada', 'perdida_total'
    motivo TEXT,
    registrado_por TEXT,
    resuelto_por TEXT,
    resuelto_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE ajustes_venta ENABLE ROW LEVEL SECURITY;
ALTER TABLE prendas_revision ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Acceso total ajustes_venta" ON ajustes_venta FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total prendas_revision" ON prendas_revision FOR ALL USING (true) WITH CHECK (true);

-- 17. Posición personalizada en Caja POS y color sutil por colegio
ALTER TABLE colegios ADD COLUMN IF NOT EXISTS color_tema TEXT DEFAULT 'default';
ALTER TABLE productos ADD COLUMN IF NOT EXISTS orden_pos INT DEFAULT 0;

-- 18. Directorio de Clientes Frecuentes y Mejoras en Confección (Costo y Anulación)
ALTER TABLE pedidos_confeccion ADD COLUMN IF NOT EXISTS costo_estimado NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE pedidos_confeccion ADD COLUMN IF NOT EXISTS motivo_anulacion TEXT;
ALTER TABLE pedidos_confeccion ADD COLUMN IF NOT EXISTS anulada_at TIMESTAMPTZ;
ALTER TABLE pedidos_confeccion ADD COLUMN IF NOT EXISTS anulada_por TEXT;

CREATE TABLE IF NOT EXISTS clientes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre TEXT NOT NULL,
    telefono TEXT,
    notas TEXT,
    total_compras INT DEFAULT 0,
    ultima_compra_at TIMESTAMPTZ DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE clientes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Acceso total clientes" ON clientes FOR ALL USING (true) WITH CHECK (true);

-- 19. Códigos QR cortos por Prenda y Talla (Opción A: CP-0001, CP-0002...)
ALTER TABLE variantes ADD COLUMN IF NOT EXISTS codigo_qr TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_variantes_codigo_qr ON variantes (codigo_qr) WHERE codigo_qr IS NOT NULL;

-- 20. Sistema Robusto de Costeo Variable (Insumos, Fichas Técnicas BOM) y Gastos Fijos Prorrateados
CREATE TABLE IF NOT EXISTS insumos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre TEXT NOT NULL,
    categoria TEXT NOT NULL DEFAULT 'tela', -- 'tela', 'accesorio', 'bordado_estampado', 'empaque', 'otro'
    unidad_compra TEXT NOT NULL DEFAULT 'rollo', -- 'rollo', 'metro', 'docena', 'paquete', 'unidad', 'cono'
    unidad_consumo TEXT NOT NULL DEFAULT 'metro', -- 'metro', 'centimetro', 'unidad'
    factor_conversion NUMERIC(12, 4) NOT NULL DEFAULT 1 CHECK (factor_conversion > 0),
    precio_compra NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (precio_compra >= 0),
    costo_por_unidad_consumo NUMERIC(12, 4) NOT NULL DEFAULT 0,
    proveedor TEXT,
    notas TEXT,
    activo BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fichas_tecnicas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    variante_id UUID NOT NULL UNIQUE REFERENCES variantes(id) ON DELETE CASCADE,
    producto_id UUID NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    mano_obra_modo TEXT NOT NULL DEFAULT 'destajo', -- 'destajo' o 'tiempo'
    mano_obra_valor NUMERIC(12, 2) NOT NULL DEFAULT 0, -- valor directo por prenda si es destajo
    minutos_confeccion NUMERIC(10, 2) NOT NULL DEFAULT 0,
    tarifa_hora_mod NUMERIC(12, 2) NOT NULL DEFAULT 0,
    insumos_menores_modo TEXT NOT NULL DEFAULT 'fijo', -- 'fijo' o 'porcentaje'
    insumos_menores_valor NUMERIC(12, 2) NOT NULL DEFAULT 0,
    subtotal_materiales_directos NUMERIC(12, 2) NOT NULL DEFAULT 0,
    costo_insumos_menores NUMERIC(12, 2) NOT NULL DEFAULT 0,
    costo_mano_obra NUMERIC(12, 2) NOT NULL DEFAULT 0,
    costo_variable_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
    margen_objetivo_pct NUMERIC(6, 2) DEFAULT 40,
    notas TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ficha_tecnica_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ficha_id UUID NOT NULL REFERENCES fichas_tecnicas(id) ON DELETE CASCADE,
    insumo_id UUID REFERENCES insumos(id) ON DELETE SET NULL,
    nombre_insumo TEXT NOT NULL,
    unidad_consumo TEXT NOT NULL DEFAULT 'unidad',
    cantidad NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (cantidad >= 0),
    costo_unitario_consumo NUMERIC(12, 4) NOT NULL DEFAULT 0,
    subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gastos_fijos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    concepto TEXT NOT NULL,
    categoria TEXT NOT NULL DEFAULT 'servicios', -- 'arriendo', 'servicios', 'mantenimiento', 'transporte', 'otro'
    monto_total_hogar NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (monto_total_hogar >= 0),
    porcentaje_taller NUMERIC(5, 2) NOT NULL DEFAULT 100 CHECK (porcentaje_taller >= 0 AND porcentaje_taller <= 100),
    monto_asignado_taller NUMERIC(12, 2) NOT NULL DEFAULT 0,
    frecuencia TEXT NOT NULL DEFAULT 'mensual', -- 'mensual', 'bimestral', 'anual'
    monto_mensual_equivalente NUMERIC(12, 2) NOT NULL DEFAULT 0,
    notas TEXT,
    activo BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fichas_tecnicas_producto_id ON fichas_tecnicas (producto_id);
CREATE INDEX IF NOT EXISTS idx_ficha_tecnica_items_ficha_id ON ficha_tecnica_items (ficha_id);
CREATE INDEX IF NOT EXISTS idx_ficha_tecnica_items_insumo_id ON ficha_tecnica_items (insumo_id);

ALTER TABLE insumos ENABLE ROW LEVEL SECURITY;
ALTER TABLE fichas_tecnicas ENABLE ROW LEVEL SECURITY;
ALTER TABLE ficha_tecnica_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE gastos_fijos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Acceso total insumos" ON insumos FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total fichas_tecnicas" ON fichas_tecnicas FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total ficha_tecnica_items" ON ficha_tecnica_items FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Acceso total gastos_fijos" ON gastos_fijos FOR ALL USING (true) WITH CHECK (true);

-- ==========================================================
-- 21. BLINDAJE DE SEGURIDAD NIVEL 2 (CERRAR RLS PÚBLICA)
-- Todas las consultas de la app pasan ahora por Next.js (/api/db, /api/auth/*, /api/usuarios)
-- usando SUPABASE_SERVICE_ROLE_KEY (que omite RLS en el servidor).
-- Al ejecutar este bloque, la llave pública (anon/publishable) queda sin acceso directo a NINGUNA tabla.
-- IMPORTANTE: Ejecutar SOLO cuando SUPABASE_SERVICE_ROLE_KEY esté configurada en .env.local y Vercel.
-- ==========================================================
DROP POLICY IF EXISTS "Acceso total colegios" ON colegios;
DROP POLICY IF EXISTS "Acceso total categorias" ON categorias;
DROP POLICY IF EXISTS "Acceso total productos" ON productos;
DROP POLICY IF EXISTS "Acceso total variantes" ON variantes;
DROP POLICY IF EXISTS "Acceso total sesiones_caja" ON sesiones_caja;
DROP POLICY IF EXISTS "Acceso total movimientos_caja" ON movimientos_caja;
DROP POLICY IF EXISTS "Acceso total ventas" ON ventas;
DROP POLICY IF EXISTS "Acceso total detalles_venta" ON detalles_venta;
DROP POLICY IF EXISTS "Acceso total pedidos_confeccion" ON pedidos_confeccion;
DROP POLICY IF EXISTS "Acceso total abonos" ON abonos;
DROP POLICY IF EXISTS "Acceso total configuracion_negocio" ON configuracion_negocio;
DROP POLICY IF EXISTS "Acceso total usuarios" ON usuarios;
DROP POLICY IF EXISTS "Acceso total movimientos_inventario" ON movimientos_inventario;
DROP POLICY IF EXISTS "Acceso total ajustes_venta" ON ajustes_venta;
DROP POLICY IF EXISTS "Acceso total prendas_revision" ON prendas_revision;
DROP POLICY IF EXISTS "Acceso total clientes" ON clientes;
DROP POLICY IF EXISTS "Acceso total insumos" ON insumos;
DROP POLICY IF EXISTS "Acceso total fichas_tecnicas" ON fichas_tecnicas;
DROP POLICY IF EXISTS "Acceso total ficha_tecnica_items" ON ficha_tecnica_items;
DROP POLICY IF EXISTS "Acceso total gastos_fijos" ON gastos_fijos;

ALTER TABLE colegios ENABLE ROW LEVEL SECURITY;
ALTER TABLE categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE variantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sesiones_caja ENABLE ROW LEVEL SECURITY;
ALTER TABLE movimientos_caja ENABLE ROW LEVEL SECURITY;
ALTER TABLE ventas ENABLE ROW LEVEL SECURITY;
ALTER TABLE detalles_venta ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedidos_confeccion ENABLE ROW LEVEL SECURITY;
ALTER TABLE abonos ENABLE ROW LEVEL SECURITY;
ALTER TABLE configuracion_negocio ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE movimientos_inventario ENABLE ROW LEVEL SECURITY;
ALTER TABLE ajustes_venta ENABLE ROW LEVEL SECURITY;
ALTER TABLE prendas_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE insumos ENABLE ROW LEVEL SECURITY;
ALTER TABLE fichas_tecnicas ENABLE ROW LEVEL SECURITY;
ALTER TABLE ficha_tecnica_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE gastos_fijos ENABLE ROW LEVEL SECURITY;

-- ==========================================================
-- 22. POS TRANSACCIONAL ATÓMICO Y AUDITORÍA DE DESCUENTOS
-- Agrega columna de auditoría de descuento autorizado por PIN
-- y función RPC ACID `registrar_venta_pos` con bloqueo FOR UPDATE en variantes.
-- ==========================================================
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS descuento_autorizado_por TEXT;

CREATE OR REPLACE FUNCTION registrar_venta_pos(
    p_venta JSONB,
    p_detalles JSONB,
    p_usuario_id UUID DEFAULT NULL,
    p_usuario_nombre TEXT DEFAULT 'Cajero'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_venta ventas%ROWTYPE;
    v_item JSONB;
    v_var RECORD;
    v_var_id UUID;
    v_cant INT;
    v_precio NUMERIC(12, 2);
    v_desc NUMERIC(12, 2);
    v_subtotal NUMERIC(12, 2);
    v_nuevo_stock INT;
    v_num_fmt TEXT;
BEGIN
    IF p_detalles IS NULL OR jsonb_typeof(p_detalles) <> 'array' OR jsonb_array_length(p_detalles) = 0 THEN
        RAISE EXCEPTION 'La venta debe contener al menos una prenda.';
    END IF;

    -- 1. Bloquear y validar stock real de cada variante antes de insertar nada
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_detalles)
    LOOP
        v_var_id := (v_item->>'variante_id')::UUID;
        v_cant := COALESCE((v_item->>'cantidad')::INT, 0);
        IF v_cant <= 0 THEN
            RAISE EXCEPTION 'Cantidad inválida para %', COALESCE(v_item->>'nombre_producto', 'prenda');
        END IF;

        SELECT id, producto_id, precio, stock, costo_unitario
        INTO v_var
        FROM variantes
        WHERE id = v_var_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'No se encontró la talla seleccionada en inventario.';
        END IF;

        IF ROUND(COALESCE(v_var.precio, 0), 2) <> ROUND(COALESCE((v_item->>'precio_unitario')::NUMERIC, 0), 2) THEN
            RAISE EXCEPTION 'El precio de % (Talla %) cambió en inventario. Actualiza el catálogo e intenta nuevamente.',
                COALESCE(v_item->>'nombre_producto', 'prenda'),
                COALESCE(v_item->>'talla', '');
        END IF;

        IF v_var.stock < v_cant THEN
            RAISE EXCEPTION 'Stock insuficiente para % (Talla %). Disponible real en bodega: %.',
                COALESCE(v_item->>'nombre_producto', 'prenda'),
                COALESCE(v_item->>'talla', ''),
                v_var.stock;
        END IF;
    END LOOP;

    -- 2. Insertar cabecera de venta
    INSERT INTO ventas (
        sesion_caja_id,
        vendedor_id,
        vendedor_nombre,
        registrado_por_nombre,
        cliente_nombre,
        cliente_telefono,
        metodo_pago,
        total,
        monto_recibido,
        monto_efectivo,
        monto_transferencia,
        cambio,
        estado,
        descuento_autorizado_por
    ) VALUES (
        NULLIF(p_venta->>'sesion_caja_id', '')::UUID,
        NULLIF(p_venta->>'vendedor_id', '')::UUID,
        NULLIF(p_venta->>'vendedor_nombre', ''),
        NULLIF(p_venta->>'registrado_por_nombre', ''),
        NULLIF(p_venta->>'cliente_nombre', ''),
        NULLIF(p_venta->>'cliente_telefono', ''),
        p_venta->>'metodo_pago',
        COALESCE((p_venta->>'total')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'monto_recibido')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'monto_efectivo')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'monto_transferencia')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'cambio')::NUMERIC(12, 2), 0),
        COALESCE(NULLIF(p_venta->>'estado', ''), 'completada'),
        NULLIF(p_venta->>'descuento_autorizado_por', '')
    )
    RETURNING * INTO v_venta;

    v_num_fmt := '#' || LPAD(COALESCE(v_venta.numero_venta::TEXT, SUBSTRING(v_venta.id::TEXT, 1, 6)), 4, '0');

    -- 3. Insertar detalles, descontar stock y registrar Kardex dentro de la misma transacción
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_detalles)
    LOOP
        v_var_id := (v_item->>'variante_id')::UUID;
        v_cant := (v_item->>'cantidad')::INT;

        SELECT id, producto_id, precio, stock, costo_unitario
        INTO v_var
        FROM variantes
        WHERE id = v_var_id
        FOR UPDATE;

        v_precio := COALESCE(v_var.precio, 0);
        v_desc := LEAST(v_precio, GREATEST(0, COALESCE((v_item->>'descuento')::NUMERIC(12, 2), 0)));
        v_subtotal := GREATEST(0, v_precio - v_desc) * v_cant;

        v_nuevo_stock := GREATEST(0, v_var.stock - v_cant);

        INSERT INTO detalles_venta (
            venta_id,
            variante_id,
            nombre_producto,
            talla,
            cantidad,
            precio_unitario,
            costo_unitario,
            descuento,
            subtotal
        ) VALUES (
            v_venta.id,
            v_var_id,
            COALESCE(v_item->>'nombre_producto', 'Prenda'),
            COALESCE(v_item->>'talla', ''),
            v_cant,
            v_precio,
            COALESCE(v_var.costo_unitario, 0),
            v_desc,
            v_subtotal
        );

        UPDATE variantes
        SET stock = v_nuevo_stock
        WHERE id = v_var_id;

        INSERT INTO movimientos_inventario (
            variante_id,
            producto_id,
            producto_nombre,
            talla,
            tipo,
            cantidad,
            stock_anterior,
            stock_nuevo,
            motivo,
            usuario_id,
            usuario_nombre
        ) VALUES (
            v_var_id,
            v_var.producto_id,
            COALESCE(v_item->>'nombre_producto', 'Prenda'),
            COALESCE(v_item->>'talla', ''),
            'salida_venta',
            -v_cant,
            v_var.stock,
            v_nuevo_stock,
            'Venta POS ' || v_num_fmt,
            p_usuario_id,
            COALESCE(NULLIF(p_usuario_nombre, ''), 'Cajero')
        );
    END LOOP;

    RETURN to_jsonb(v_venta);
END;
$$;

REVOKE ALL ON FUNCTION registrar_venta_pos(JSONB, JSONB, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION registrar_venta_pos(JSONB, JSONB, UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION registrar_venta_pos(JSONB, JSONB, UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION registrar_venta_pos(JSONB, JSONB, UUID, TEXT) TO service_role;

-- ==========================================================
-- 23. COSTEO TEXTIL (MERMA DE CORTE) Y VIGENCIA DE GASTOS FIJOS
-- Agrega % de merma/desperdicio de corte en fichas_tecnicas y
-- rango de vigencia (vigente_desde / vigente_hasta) en gastos_fijos.
-- ==========================================================
ALTER TABLE fichas_tecnicas ADD COLUMN IF NOT EXISTS merma_pct NUMERIC(5, 2) DEFAULT 0;
ALTER TABLE fichas_tecnicas ADD COLUMN IF NOT EXISTS costo_merma NUMERIC(12, 2) DEFAULT 0;

ALTER TABLE gastos_fijos ADD COLUMN IF NOT EXISTS vigente_desde DATE;
ALTER TABLE gastos_fijos ADD COLUMN IF NOT EXISTS vigente_hasta DATE;

-- ==========================================================
-- 24. UN SOLO TURNO DE CAJA ABIERTO POR USUARIO
-- Permite que un mismo usuario use su sesión en PC y celular al mismo tiempo
-- compartiendo el mismo turno abierto, pero impide abrir dos cajas simultáneas
-- por doble clic o peticiones concurrentes.
-- ==========================================================
CREATE UNIQUE INDEX IF NOT EXISTS idx_sesiones_caja_un_turno_abierto_por_usuario
    ON sesiones_caja (usuario_id)
    WHERE estado = 'abierta' AND usuario_id IS NOT NULL;



