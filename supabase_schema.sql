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
-- Agrega columna de auditoría de descuento autorizado por PIN,
-- constraint de stock no negativo (NOT VALID para no romper históricos)
-- y función RPC ACID `registrar_venta_pos` con:
--   - bloqueo FOR SHARE de la sesión de caja abierta (evita TOCTOU)
--   - consolidación de cantidades por variante_id (evita sobreventa por duplicados)
--   - bloqueo FOR UPDATE en orden determinista variante_id ASC (evita deadlocks)
--   - verificación estricta de precios y total calculado en BD
--   - descuento condicional sin GREATEST(0, ...)
-- ==========================================================
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS descuento_autorizado_por TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'variantes_stock_nonnegative'
          AND conrelid = 'public.variantes'::regclass
    ) THEN
        ALTER TABLE variantes
            ADD CONSTRAINT variantes_stock_nonnegative CHECK (stock >= 0) NOT VALID;
    END IF;
END $$;
-- Opcional (una vez confirmado que no existen registros con stock < 0):
-- ALTER TABLE variantes VALIDATE CONSTRAINT variantes_stock_nonnegative;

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
    v_sesion_id UUID;
    v_sesion_estado TEXT;
    v_req RECORD;
    v_item JSONB;
    v_var RECORD;
    v_var_id UUID;
    v_cant INT;
    v_precio NUMERIC(12, 2);
    v_desc NUMERIC(12, 2);
    v_subtotal NUMERIC(12, 2);
    v_total_calculado NUMERIC(12, 2) := 0;
    v_total_enviado NUMERIC(12, 2);
    v_nuevo_stock INT;
    v_num_fmt TEXT;
BEGIN
    IF p_detalles IS NULL OR jsonb_typeof(p_detalles) <> 'array' OR jsonb_array_length(p_detalles) = 0 THEN
        RAISE EXCEPTION 'La venta debe contener al menos una prenda.';
    END IF;

    -- 1. Validar y bloquear sesión de caja en modo compartido (evita TOCTOU si se cierra concurrentemente)
    v_sesion_id := NULLIF(p_venta->>'sesion_caja_id', '')::UUID;
    IF v_sesion_id IS NULL THEN
        RAISE EXCEPTION 'No hay un turno de caja abierto para registrar esta venta.';
    END IF;

    SELECT estado
    INTO v_sesion_estado
    FROM sesiones_caja
    WHERE id = v_sesion_id
    FOR SHARE;

    IF NOT FOUND OR v_sesion_estado <> 'abierta' THEN
        RAISE EXCEPTION 'La caja seleccionada ya fue cerrada o no existe. Recarga e intenta de nuevo.';
    END IF;

    -- 2. Validar formato y cantidad positiva de cada línea antes de agrupar
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_detalles)
    LOOP
        BEGIN
            v_var_id := NULLIF(TRIM(COALESCE(v_item->>'variante_id', '')), '')::UUID;
        EXCEPTION WHEN invalid_text_representation THEN
            RAISE EXCEPTION 'Identificador de variante inválido para %.', COALESCE(v_item->>'nombre_producto', 'prenda');
        END;

        IF v_var_id IS NULL THEN
            RAISE EXCEPTION 'Falta la variante de %.', COALESCE(v_item->>'nombre_producto', 'prenda');
        END IF;

        IF COALESCE(v_item->>'cantidad', '') !~ '^-?[0-9]+$' THEN
            RAISE EXCEPTION 'Cantidad inválida para %.', COALESCE(v_item->>'nombre_producto', 'prenda');
        END IF;

        v_cant := (v_item->>'cantidad')::INT;
        IF v_cant <= 0 THEN
            RAISE EXCEPTION 'Cantidad inválida para %.', COALESCE(v_item->>'nombre_producto', 'prenda');
        END IF;
    END LOOP;

    -- 3. Agrupar demanda total por variante_id y bloquear en orden determinista ASC (previene deadlocks y sobreventa por duplicados)
    FOR v_req IN
        SELECT
            (elem->>'variante_id')::UUID AS variante_id,
            SUM((elem->>'cantidad')::INT) AS total_cantidad,
            MIN(COALESCE(NULLIF(TRIM(elem->>'nombre_producto'), ''), 'prenda')) AS nombre_producto,
            MIN(COALESCE(TRIM(elem->>'talla'), '')) AS talla
        FROM jsonb_array_elements(p_detalles) AS elem
        GROUP BY 1
        ORDER BY 1 ASC
    LOOP
        SELECT id, producto_id, precio, stock, costo_unitario
        INTO v_var
        FROM variantes
        WHERE id = v_req.variante_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'No se encontró la talla seleccionada en inventario.';
        END IF;

        IF v_var.stock < v_req.total_cantidad THEN
            RAISE EXCEPTION 'Stock insuficiente para % (Talla %). Solicitado: %. Disponible real en bodega: %.',
                v_req.nombre_producto,
                v_req.talla,
                v_req.total_cantidad,
                v_var.stock;
        END IF;
    END LOOP;

    -- 4. Validar precios oficiales y recalcular total (las filas de variantes ya están bloqueadas)
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_detalles)
    LOOP
        v_var_id := (v_item->>'variante_id')::UUID;
        v_cant := (v_item->>'cantidad')::INT;

        SELECT precio
        INTO v_var
        FROM variantes
        WHERE id = v_var_id;

        v_precio := COALESCE(v_var.precio, 0);
        IF ROUND(v_precio, 2) <> ROUND(COALESCE((v_item->>'precio_unitario')::NUMERIC, 0), 2) THEN
            RAISE EXCEPTION 'El precio de % (Talla %) cambió en inventario. Actualiza el catálogo e intenta nuevamente.',
                COALESCE(v_item->>'nombre_producto', 'prenda'),
                COALESCE(v_item->>'talla', '');
        END IF;

        v_desc := LEAST(v_precio, GREATEST(0, COALESCE((v_item->>'descuento')::NUMERIC(12, 2), 0)));
        v_subtotal := GREATEST(0, v_precio - v_desc) * v_cant;
        v_total_calculado := v_total_calculado + v_subtotal;
    END LOOP;

    v_total_enviado := COALESCE((p_venta->>'total')::NUMERIC(12, 2), -1);
    IF ROUND(v_total_enviado, 2) <> ROUND(v_total_calculado, 2) THEN
        RAISE EXCEPTION 'El total de la venta (%) no coincide con el cálculo en inventario (%).',
            ROUND(v_total_enviado, 2),
            ROUND(v_total_calculado, 2);
    END IF;

    -- 5. Insertar cabecera de venta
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
        v_sesion_id,
        NULLIF(p_venta->>'vendedor_id', '')::UUID,
        NULLIF(p_venta->>'vendedor_nombre', ''),
        NULLIF(p_venta->>'registrado_por_nombre', ''),
        NULLIF(p_venta->>'cliente_nombre', ''),
        NULLIF(p_venta->>'cliente_telefono', ''),
        p_venta->>'metodo_pago',
        v_total_calculado,
        COALESCE((p_venta->>'monto_recibido')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'monto_efectivo')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'monto_transferencia')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'cambio')::NUMERIC(12, 2), 0),
        COALESCE(NULLIF(p_venta->>'estado', ''), 'completada'),
        NULLIF(p_venta->>'descuento_autorizado_por', '')
    )
    RETURNING * INTO v_venta;

    v_num_fmt := '#' || LPAD(COALESCE(v_venta.numero_venta::TEXT, SUBSTRING(v_venta.id::TEXT, 1, 6)), 4, '0');

    -- 6. Insertar detalles, descontar stock estrictamente (sin GREATEST) y registrar Kardex
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_detalles)
    LOOP
        v_var_id := (v_item->>'variante_id')::UUID;
        v_cant := (v_item->>'cantidad')::INT;

        SELECT id, producto_id, precio, stock, costo_unitario
        INTO v_var
        FROM variantes
        WHERE id = v_var_id;

        IF v_var.stock < v_cant THEN
            RAISE EXCEPTION 'Stock insuficiente para % (Talla %). Disponible real en bodega: %.',
                COALESCE(v_item->>'nombre_producto', 'prenda'),
                COALESCE(v_item->>'talla', ''),
                v_var.stock;
        END IF;

        v_precio := COALESCE(v_var.precio, 0);
        v_desc := LEAST(v_precio, GREATEST(0, COALESCE((v_item->>'descuento')::NUMERIC(12, 2), 0)));
        v_subtotal := GREATEST(0, v_precio - v_desc) * v_cant;

        UPDATE variantes
        SET stock = stock - v_cant
        WHERE id = v_var_id
          AND stock >= v_cant
        RETURNING stock INTO v_nuevo_stock;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Stock insuficiente para % (Talla %) al actualizar inventario.',
                COALESCE(v_item->>'nombre_producto', 'prenda'),
                COALESCE(v_item->>'talla', '');
        END IF;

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

-- ==========================================================
-- 25. COSTEO HISTÓRICO POR LOTES (PEPS / FIFO), QR CORTO (AA-NNNN),
--     KARDEX VALORIZADO E HISTORIAL DE PRECIOS DE INSUMOS
-- Desacopla completamente la Ficha Técnica (costo de reposición HOY)
-- del costo histórico real del inventario en bodega por lote.
-- ==========================================================

-- 25.1 Tablas nuevas (RLS habilitado sin políticas públicas, siguiendo Sección 21)
CREATE TABLE IF NOT EXISTS lotes_inventario (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo_lote TEXT NOT NULL UNIQUE,
    variante_id UUID NOT NULL REFERENCES variantes(id) ON DELETE CASCADE,
    producto_id UUID NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    anio_lote INT NOT NULL DEFAULT EXTRACT(YEAR FROM now())::INT,
    origen TEXT NOT NULL DEFAULT 'produccion', -- 'produccion', 'compra', 'inicial', 'ajuste', 'devolucion'
    referencia TEXT,
    cantidad_inicial INT NOT NULL CHECK (cantidad_inicial >= 0),
    cantidad_disponible INT NOT NULL CHECK (cantidad_disponible >= 0),
    costo_unitario NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (costo_unitario >= 0),
    ficha_snapshot JSONB,
    usuario_id UUID,
    usuario_nombre TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS detalle_venta_lotes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venta_id UUID NOT NULL REFERENCES ventas(id) ON DELETE CASCADE,
    detalle_venta_id UUID NOT NULL REFERENCES detalles_venta(id) ON DELETE CASCADE,
    lote_id UUID NOT NULL REFERENCES lotes_inventario(id) ON DELETE RESTRICT,
    codigo_lote TEXT NOT NULL,
    cantidad INT NOT NULL CHECK (cantidad > 0),
    costo_unitario NUMERIC(12, 2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS insumos_historial_precios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    insumo_id UUID NOT NULL REFERENCES insumos(id) ON DELETE CASCADE,
    precio_compra_anterior NUMERIC(12, 2) NOT NULL DEFAULT 0,
    precio_compra_nuevo NUMERIC(12, 2) NOT NULL DEFAULT 0,
    costo_consumo_anterior NUMERIC(12, 4) NOT NULL DEFAULT 0,
    costo_consumo_nuevo NUMERIC(12, 4) NOT NULL DEFAULT 0,
    factor_conversion NUMERIC(12, 4) NOT NULL DEFAULT 1,
    proveedor TEXT,
    notas TEXT,
    usuario_nombre TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lotes_inventario_variante_fifo
    ON lotes_inventario (variante_id, created_at ASC)
    WHERE cantidad_disponible > 0;
CREATE INDEX IF NOT EXISTS idx_lotes_inventario_producto_id ON lotes_inventario (producto_id);
CREATE INDEX IF NOT EXISTS idx_lotes_inventario_anio_lote ON lotes_inventario (anio_lote);

CREATE INDEX IF NOT EXISTS idx_detalle_venta_lotes_venta_id ON detalle_venta_lotes (venta_id);
CREATE INDEX IF NOT EXISTS idx_detalle_venta_lotes_detalle_id ON detalle_venta_lotes (detalle_venta_id);
CREATE INDEX IF NOT EXISTS idx_detalle_venta_lotes_lote_id ON detalle_venta_lotes (lote_id);

CREATE INDEX IF NOT EXISTS idx_insumos_historial_insumo_fecha
    ON insumos_historial_precios (insumo_id, created_at DESC);

ALTER TABLE lotes_inventario ENABLE ROW LEVEL SECURITY;
ALTER TABLE detalle_venta_lotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE insumos_historial_precios ENABLE ROW LEVEL SECURITY;

-- 25.2 Columnas adicionales en tablas existentes
ALTER TABLE detalles_venta ADD COLUMN IF NOT EXISTS lote_id UUID REFERENCES lotes_inventario(id) ON DELETE SET NULL;
ALTER TABLE detalles_venta ADD COLUMN IF NOT EXISTS codigo_lote TEXT;

ALTER TABLE prendas_revision ADD COLUMN IF NOT EXISTS lote_id UUID REFERENCES lotes_inventario(id) ON DELETE SET NULL;
ALTER TABLE prendas_revision ADD COLUMN IF NOT EXISTS codigo_lote TEXT;

ALTER TABLE movimientos_inventario ADD COLUMN IF NOT EXISTS lote_id UUID REFERENCES lotes_inventario(id) ON DELETE SET NULL;
ALTER TABLE movimientos_inventario ADD COLUMN IF NOT EXISTS codigo_lote TEXT;
ALTER TABLE movimientos_inventario ADD COLUMN IF NOT EXISTS costo_unitario NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE movimientos_inventario ADD COLUMN IF NOT EXISTS costo_total NUMERIC(12, 2) DEFAULT 0;

-- 25.3 Generador atómico de código corto de lote (formato AA-NNNN, ej. 26-0001)
CREATE OR REPLACE FUNCTION generar_codigo_lote(
    p_anio INT DEFAULT EXTRACT(YEAR FROM now())::INT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_anio INT;
    v_prefijo TEXT;
    v_next INT;
BEGIN
    v_anio := GREATEST(2000, COALESCE(p_anio, EXTRACT(YEAR FROM now())::INT));
    v_prefijo := LPAD((v_anio % 100)::TEXT, 2, '0');

    -- Bloqueo consultivo transaccional para evitar colisiones concurrentes
    PERFORM pg_advisory_xact_lock(hashtext('codigo_lote_' || v_prefijo));

    SELECT COALESCE(MAX(SUBSTRING(codigo_lote FROM 4)::INT), 0) + 1
    INTO v_next
    FROM lotes_inventario
    WHERE codigo_lote ~ ('^' || v_prefijo || '-[0-9]+$');

    RETURN v_prefijo || '-' || LPAD(v_next::TEXT, 4, '0');
END;
$$;

REVOKE ALL ON FUNCTION generar_codigo_lote(INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION generar_codigo_lote(INT) FROM anon;
REVOKE ALL ON FUNCTION generar_codigo_lote(INT) FROM authenticated;
GRANT EXECUTE ON FUNCTION generar_codigo_lote(INT) TO service_role;

-- 25.4 Recalcular resumen de stock y costo promedio real de una variante desde sus lotes activos
CREATE OR REPLACE FUNCTION recalcular_resumen_variante(
    p_variante_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_total_lotes INT := 0;
    v_stock_lotes INT := 0;
    v_costo_prom NUMERIC(12, 2) := 0;
    v_ultimo_costo NUMERIC(12, 2) := NULL;
BEGIN
    SELECT COUNT(*)::INT
    INTO v_total_lotes
    FROM lotes_inventario
    WHERE variante_id = p_variante_id;

    IF v_total_lotes = 0 THEN
        RETURN;
    END IF;

    SELECT
        COALESCE(SUM(cantidad_disponible), 0)::INT,
        CASE
            WHEN COALESCE(SUM(cantidad_disponible), 0) > 0
                THEN ROUND(SUM(cantidad_disponible * costo_unitario) / SUM(cantidad_disponible), 2)
            ELSE 0
        END
    INTO v_stock_lotes, v_costo_prom
    FROM lotes_inventario
    WHERE variante_id = p_variante_id
      AND cantidad_disponible > 0;

    IF v_stock_lotes > 0 THEN
        UPDATE variantes
        SET stock = v_stock_lotes,
            costo_unitario = v_costo_prom
        WHERE id = p_variante_id;
    ELSE
        SELECT costo_unitario
        INTO v_ultimo_costo
        FROM lotes_inventario
        WHERE variante_id = p_variante_id
        ORDER BY created_at DESC, id DESC
        LIMIT 1;

        UPDATE variantes
        SET stock = 0,
            costo_unitario = COALESCE(v_ultimo_costo, costo_unitario)
        WHERE id = p_variante_id;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION recalcular_resumen_variante(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION recalcular_resumen_variante(UUID) FROM anon;
REVOKE ALL ON FUNCTION recalcular_resumen_variante(UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION recalcular_resumen_variante(UUID) TO service_role;

-- 25.5 Crear un nuevo lote de inventario (atómico con Kardex valorizado)
CREATE OR REPLACE FUNCTION crear_lote_inventario(
    p_variante_id UUID,
    p_producto_id UUID,
    p_producto_nombre TEXT,
    p_talla TEXT,
    p_cantidad INT,
    p_costo_unitario NUMERIC(12, 2),
    p_anio_lote INT DEFAULT NULL,
    p_origen TEXT DEFAULT 'produccion',
    p_referencia TEXT DEFAULT NULL,
    p_ficha_snapshot JSONB DEFAULT NULL,
    p_tipo_kardex TEXT DEFAULT 'entrada_lote',
    p_motivo TEXT DEFAULT NULL,
    p_usuario_id UUID DEFAULT NULL,
    p_usuario_nombre TEXT DEFAULT 'Administrador'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_var RECORD;
    v_anio INT;
    v_codigo TEXT;
    v_lote lotes_inventario%ROWTYPE;
    v_costo_clean NUMERIC(12, 2);
    v_stock_anterior INT;
    v_stock_nuevo INT;
    v_costo_prom NUMERIC(12, 2);
    v_total_lotes_activos INT;
    v_origen_clean TEXT;
BEGIN
    IF p_cantidad IS NULL OR p_cantidad <= 0 THEN
        RAISE EXCEPTION 'La cantidad del lote debe ser mayor a 0.';
    END IF;

    v_costo_clean := GREATEST(0, COALESCE(p_costo_unitario, 0));
    v_anio := GREATEST(2000, COALESCE(p_anio_lote, EXTRACT(YEAR FROM now())::INT));
    v_origen_clean := COALESCE(NULLIF(TRIM(p_origen), ''), 'produccion');

    SELECT id, producto_id, stock, costo_unitario
    INTO v_var
    FROM variantes
    WHERE id = p_variante_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No se encontró la talla seleccionada en inventario.';
    END IF;

    v_stock_anterior := COALESCE(v_var.stock, 0);
    v_codigo := generar_codigo_lote(v_anio);

    INSERT INTO lotes_inventario (
        codigo_lote,
        variante_id,
        producto_id,
        anio_lote,
        origen,
        referencia,
        cantidad_inicial,
        cantidad_disponible,
        costo_unitario,
        ficha_snapshot,
        usuario_id,
        usuario_nombre
    ) VALUES (
        v_codigo,
        p_variante_id,
        COALESCE(p_producto_id, v_var.producto_id),
        v_anio,
        v_origen_clean,
        NULLIF(TRIM(COALESCE(p_referencia, '')), ''),
        p_cantidad,
        p_cantidad,
        v_costo_clean,
        p_ficha_snapshot,
        p_usuario_id,
        COALESCE(NULLIF(TRIM(p_usuario_nombre), ''), 'Administrador')
    )
    RETURNING * INTO v_lote;

    v_stock_nuevo := v_stock_anterior + p_cantidad;

    SELECT
        COALESCE(SUM(cantidad_disponible), 0)::INT,
        CASE
            WHEN COALESCE(SUM(cantidad_disponible), 0) > 0
                THEN ROUND(SUM(cantidad_disponible * costo_unitario) / SUM(cantidad_disponible), 2)
            ELSE v_costo_clean
        END
    INTO v_total_lotes_activos, v_costo_prom
    FROM lotes_inventario
    WHERE variante_id = p_variante_id
      AND cantidad_disponible > 0;

    UPDATE variantes
    SET stock = v_stock_nuevo,
        costo_unitario = CASE WHEN v_total_lotes_activos > 0 THEN v_costo_prom ELSE v_costo_clean END
    WHERE id = p_variante_id;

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
        usuario_nombre,
        lote_id,
        codigo_lote,
        costo_unitario,
        costo_total
    ) VALUES (
        p_variante_id,
        COALESCE(p_producto_id, v_var.producto_id),
        COALESCE(NULLIF(TRIM(p_producto_nombre), ''), 'Prenda'),
        COALESCE(TRIM(p_talla), ''),
        COALESCE(NULLIF(TRIM(p_tipo_kardex), ''), 'entrada_lote'),
        p_cantidad,
        v_stock_anterior,
        v_stock_nuevo,
        COALESCE(NULLIF(TRIM(p_motivo), ''), 'Ingreso lote ' || v_codigo),
        p_usuario_id,
        COALESCE(NULLIF(TRIM(p_usuario_nombre), ''), 'Administrador'),
        v_lote.id,
        v_codigo,
        v_costo_clean,
        ROUND(v_costo_clean * p_cantidad, 2)
    );

    RETURN to_jsonb(v_lote);
END;
$$;

REVOKE ALL ON FUNCTION crear_lote_inventario(UUID, UUID, TEXT, TEXT, INT, NUMERIC, INT, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION crear_lote_inventario(UUID, UUID, TEXT, TEXT, INT, NUMERIC, INT, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION crear_lote_inventario(UUID, UUID, TEXT, TEXT, INT, NUMERIC, INT, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION crear_lote_inventario(UUID, UUID, TEXT, TEXT, INT, NUMERIC, INT, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT) TO service_role;

-- 25.6 Actualizar registrar_venta_pos para consumir lotes exactos (QR AA-NNNN) o FIFO automático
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
    v_sesion_id UUID;
    v_sesion_estado TEXT;
    v_req RECORD;
    v_lote_req RECORD;
    v_lote_row RECORD;
    v_item JSONB;
    v_var RECORD;
    v_var_id UUID;
    v_lote_id UUID;
    v_cant INT;
    v_restante INT;
    v_tomar INT;
    v_precio NUMERIC(12, 2);
    v_desc NUMERIC(12, 2);
    v_subtotal NUMERIC(12, 2);
    v_total_calculado NUMERIC(12, 2) := 0;
    v_total_enviado NUMERIC(12, 2);
    v_nuevo_stock INT;
    v_num_fmt TEXT;
    v_detalle_id UUID;
    v_costo_acum NUMERIC(16, 4);
    v_costo_unit_linea NUMERIC(12, 2);
    v_slices_count INT;
    v_first_lote_id UUID;
    v_first_codigo_lote TEXT;
    v_codigo_lote_resumen TEXT;
    v_slices JSONB;
    v_slice JSONB;
    v_lote_restante_stock INT;
    v_lote_restante_costo NUMERIC(12, 2);
BEGIN
    IF p_detalles IS NULL OR jsonb_typeof(p_detalles) <> 'array' OR jsonb_array_length(p_detalles) = 0 THEN
        RAISE EXCEPTION 'La venta debe contener al menos una prenda.';
    END IF;

    -- 1. Validar y bloquear sesión de caja en modo compartido
    v_sesion_id := NULLIF(p_venta->>'sesion_caja_id', '')::UUID;
    IF v_sesion_id IS NULL THEN
        RAISE EXCEPTION 'No hay un turno de caja abierto para registrar esta venta.';
    END IF;

    SELECT estado
    INTO v_sesion_estado
    FROM sesiones_caja
    WHERE id = v_sesion_id
    FOR SHARE;

    IF NOT FOUND OR v_sesion_estado <> 'abierta' THEN
        RAISE EXCEPTION 'La caja seleccionada ya fue cerrada o no existe. Recarga e intenta de nuevo.';
    END IF;

    -- 2. Validar formato y cantidad positiva de cada línea (incluyendo lote_id opcional)
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_detalles)
    LOOP
        BEGIN
            v_var_id := NULLIF(TRIM(COALESCE(v_item->>'variante_id', '')), '')::UUID;
        EXCEPTION WHEN invalid_text_representation THEN
            RAISE EXCEPTION 'Identificador de variante inválido para %.', COALESCE(v_item->>'nombre_producto', 'prenda');
        END;

        IF v_var_id IS NULL THEN
            RAISE EXCEPTION 'Falta la variante de %.', COALESCE(v_item->>'nombre_producto', 'prenda');
        END IF;

        IF NULLIF(TRIM(COALESCE(v_item->>'lote_id', '')), '') IS NOT NULL THEN
            BEGIN
                v_lote_id := NULLIF(TRIM(COALESCE(v_item->>'lote_id', '')), '')::UUID;
            EXCEPTION WHEN invalid_text_representation THEN
                RAISE EXCEPTION 'Identificador de lote inválido para %.', COALESCE(v_item->>'nombre_producto', 'prenda');
            END;
        END IF;

        IF COALESCE(v_item->>'cantidad', '') !~ '^-?[0-9]+$' THEN
            RAISE EXCEPTION 'Cantidad inválida para %.', COALESCE(v_item->>'nombre_producto', 'prenda');
        END IF;

        v_cant := (v_item->>'cantidad')::INT;
        IF v_cant <= 0 THEN
            RAISE EXCEPTION 'Cantidad inválida para %.', COALESCE(v_item->>'nombre_producto', 'prenda');
        END IF;
    END LOOP;

    -- 3. Agrupar demanda total por variante_id y bloquear en orden determinista ASC
    FOR v_req IN
        SELECT
            (elem->>'variante_id')::UUID AS variante_id,
            SUM((elem->>'cantidad')::INT) AS total_cantidad,
            MIN(COALESCE(NULLIF(TRIM(elem->>'nombre_producto'), ''), 'prenda')) AS nombre_producto,
            MIN(COALESCE(TRIM(elem->>'talla'), '')) AS talla
        FROM jsonb_array_elements(p_detalles) AS elem
        GROUP BY 1
        ORDER BY 1 ASC
    LOOP
        SELECT id, producto_id, precio, stock, costo_unitario
        INTO v_var
        FROM variantes
        WHERE id = v_req.variante_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'No se encontró la talla seleccionada en inventario.';
        END IF;

        IF v_var.stock < v_req.total_cantidad THEN
            RAISE EXCEPTION 'Stock insuficiente para % (Talla %). Solicitado: %. Disponible real en bodega: %.',
                v_req.nombre_producto,
                v_req.talla,
                v_req.total_cantidad,
                v_var.stock;
        END IF;
    END LOOP;

    -- 3b. Bloquear y validar lotes explícitos en orden determinista ASC (si vienen desde QR AA-NNNN)
    FOR v_lote_req IN
        SELECT
            (elem->>'lote_id')::UUID AS lote_id,
            (elem->>'variante_id')::UUID AS variante_id,
            SUM((elem->>'cantidad')::INT) AS total_cantidad,
            MIN(COALESCE(NULLIF(TRIM(elem->>'nombre_producto'), ''), 'prenda')) AS nombre_producto,
            MIN(COALESCE(TRIM(elem->>'talla'), '')) AS talla
        FROM jsonb_array_elements(p_detalles) AS elem
        WHERE NULLIF(TRIM(COALESCE(elem->>'lote_id', '')), '') IS NOT NULL
        GROUP BY 1, 2
        ORDER BY 1 ASC
    LOOP
        SELECT id, variante_id, codigo_lote, cantidad_disponible, costo_unitario
        INTO v_lote_row
        FROM lotes_inventario
        WHERE id = v_lote_req.lote_id
        FOR UPDATE;

        IF NOT FOUND OR v_lote_row.variante_id <> v_lote_req.variante_id THEN
            RAISE EXCEPTION 'El lote escaneado no corresponde a % (Talla %).',
                v_lote_req.nombre_producto,
                v_lote_req.talla;
        END IF;

        IF v_lote_row.cantidad_disponible < v_lote_req.total_cantidad THEN
            RAISE EXCEPTION 'Stock insuficiente en lote % para % (Talla %). Solicitado: %. Disponible en lote: %.',
                v_lote_row.codigo_lote,
                v_lote_req.nombre_producto,
                v_lote_req.talla,
                v_lote_req.total_cantidad,
                v_lote_row.cantidad_disponible;
        END IF;
    END LOOP;

    -- 4. Validar precios oficiales y recalcular total
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_detalles)
    LOOP
        v_var_id := (v_item->>'variante_id')::UUID;
        v_cant := (v_item->>'cantidad')::INT;

        SELECT precio
        INTO v_var
        FROM variantes
        WHERE id = v_var_id;

        v_precio := COALESCE(v_var.precio, 0);
        IF ROUND(v_precio, 2) <> ROUND(COALESCE((v_item->>'precio_unitario')::NUMERIC, 0), 2) THEN
            RAISE EXCEPTION 'El precio de % (Talla %) cambió en inventario. Actualiza el catálogo e intenta nuevamente.',
                COALESCE(v_item->>'nombre_producto', 'prenda'),
                COALESCE(v_item->>'talla', '');
        END IF;

        v_desc := LEAST(v_precio, GREATEST(0, COALESCE((v_item->>'descuento')::NUMERIC(12, 2), 0)));
        v_subtotal := GREATEST(0, v_precio - v_desc) * v_cant;
        v_total_calculado := v_total_calculado + v_subtotal;
    END LOOP;

    v_total_enviado := COALESCE((p_venta->>'total')::NUMERIC(12, 2), -1);
    IF ROUND(v_total_enviado, 2) <> ROUND(v_total_calculado, 2) THEN
        RAISE EXCEPTION 'El total de la venta (%) no coincide con el cálculo en inventario (%).',
            ROUND(v_total_enviado, 2),
            ROUND(v_total_calculado, 2);
    END IF;

    -- 5. Insertar cabecera de venta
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
        v_sesion_id,
        NULLIF(p_venta->>'vendedor_id', '')::UUID,
        NULLIF(p_venta->>'vendedor_nombre', ''),
        NULLIF(p_venta->>'registrado_por_nombre', ''),
        NULLIF(p_venta->>'cliente_nombre', ''),
        NULLIF(p_venta->>'cliente_telefono', ''),
        p_venta->>'metodo_pago',
        v_total_calculado,
        COALESCE((p_venta->>'monto_recibido')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'monto_efectivo')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'monto_transferencia')::NUMERIC(12, 2), 0),
        COALESCE((p_venta->>'cambio')::NUMERIC(12, 2), 0),
        COALESCE(NULLIF(p_venta->>'estado', ''), 'completada'),
        NULLIF(p_venta->>'descuento_autorizado_por', '')
    )
    RETURNING * INTO v_venta;

    v_num_fmt := '#' || LPAD(COALESCE(v_venta.numero_venta::TEXT, SUBSTRING(v_venta.id::TEXT, 1, 6)), 4, '0');

    -- 6. Insertar detalles, descontar lotes (primero explícitos por QR, luego FIFO) y registrar Kardex valorizado
    FOR v_item IN
        SELECT elem
        FROM jsonb_array_elements(p_detalles) AS elem
        ORDER BY (NULLIF(TRIM(COALESCE(elem->>'lote_id', '')), '') IS NULL) ASC,
                 (elem->>'variante_id') ASC
    LOOP
        v_var_id := (v_item->>'variante_id')::UUID;
        v_lote_id := NULLIF(TRIM(COALESCE(v_item->>'lote_id', '')), '')::UUID;
        v_cant := (v_item->>'cantidad')::INT;

        SELECT id, producto_id, precio, stock, costo_unitario
        INTO v_var
        FROM variantes
        WHERE id = v_var_id;

        IF v_var.stock < v_cant THEN
            RAISE EXCEPTION 'Stock insuficiente para % (Talla %). Disponible real en bodega: %.',
                COALESCE(v_item->>'nombre_producto', 'prenda'),
                COALESCE(v_item->>'talla', ''),
                v_var.stock;
        END IF;

        v_precio := COALESCE(v_var.precio, 0);
        v_desc := LEAST(v_precio, GREATEST(0, COALESCE((v_item->>'descuento')::NUMERIC(12, 2), 0)));
        v_subtotal := GREATEST(0, v_precio - v_desc) * v_cant;

        v_costo_acum := 0;
        v_slices_count := 0;
        v_first_lote_id := NULL;
        v_first_codigo_lote := NULL;
        v_slices := '[]'::jsonb;

        IF v_lote_id IS NOT NULL THEN
            -- Descuento exacto del lote escaneado
            UPDATE lotes_inventario
            SET cantidad_disponible = cantidad_disponible - v_cant
            WHERE id = v_lote_id
              AND cantidad_disponible >= v_cant
            RETURNING id, codigo_lote, costo_unitario INTO v_lote_row;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Stock insuficiente en el lote escaneado para % (Talla %).',
                    COALESCE(v_item->>'nombre_producto', 'prenda'),
                    COALESCE(v_item->>'talla', '');
            END IF;

            v_costo_acum := v_lote_row.costo_unitario * v_cant;
            v_slices_count := 1;
            v_first_lote_id := v_lote_row.id;
            v_first_codigo_lote := v_lote_row.codigo_lote;
            v_slices := jsonb_build_array(
                jsonb_build_object(
                    'lote_id', v_lote_row.id,
                    'codigo_lote', v_lote_row.codigo_lote,
                    'cantidad', v_cant,
                    'costo_unitario', v_lote_row.costo_unitario
                )
            );
        ELSE
            -- Descuento automático FIFO (lotes más antiguos primero)
            v_restante := v_cant;

            FOR v_lote_row IN
                SELECT id, codigo_lote, cantidad_disponible, costo_unitario
                FROM lotes_inventario
                WHERE variante_id = v_var_id
                  AND cantidad_disponible > 0
                ORDER BY created_at ASC, id ASC
                FOR UPDATE
            LOOP
                EXIT WHEN v_restante <= 0;

                v_tomar := LEAST(v_lote_row.cantidad_disponible, v_restante);

                UPDATE lotes_inventario
                SET cantidad_disponible = cantidad_disponible - v_tomar
                WHERE id = v_lote_row.id;

                v_costo_acum := v_costo_acum + (v_lote_row.costo_unitario * v_tomar);
                v_slices_count := v_slices_count + 1;
                IF v_first_lote_id IS NULL THEN
                    v_first_lote_id := v_lote_row.id;
                    v_first_codigo_lote := v_lote_row.codigo_lote;
                END IF;

                v_slices := v_slices || jsonb_build_array(
                    jsonb_build_object(
                        'lote_id', v_lote_row.id,
                        'codigo_lote', v_lote_row.codigo_lote,
                        'cantidad', v_tomar,
                        'costo_unitario', v_lote_row.costo_unitario
                    )
                );

                v_restante := v_restante - v_tomar;
            END LOOP;

            -- Respaldo si hubiera stock heredado sin lote creado
            IF v_restante > 0 THEN
                v_costo_acum := v_costo_acum + (COALESCE(v_var.costo_unitario, 0) * v_restante);
            END IF;
        END IF;

        v_costo_unit_linea := CASE
            WHEN v_cant > 0 THEN ROUND(v_costo_acum / v_cant, 2)
            ELSE COALESCE(v_var.costo_unitario, 0)
        END;

        v_codigo_lote_resumen := CASE
            WHEN v_slices_count = 1 THEN v_first_codigo_lote
            WHEN v_slices_count > 1 THEN 'FIFO'
            ELSE NULL
        END;

        UPDATE variantes
        SET stock = stock - v_cant
        WHERE id = v_var_id
          AND stock >= v_cant
        RETURNING stock INTO v_nuevo_stock;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Stock insuficiente para % (Talla %) al actualizar inventario.',
                COALESCE(v_item->>'nombre_producto', 'prenda'),
                COALESCE(v_item->>'talla', '');
        END IF;

        -- Actualizar costo promedio ponderado en variantes con los lotes que quedan vivos
        SELECT
            COALESCE(SUM(cantidad_disponible), 0)::INT,
            CASE
                WHEN COALESCE(SUM(cantidad_disponible), 0) > 0
                    THEN ROUND(SUM(cantidad_disponible * costo_unitario) / SUM(cantidad_disponible), 2)
                ELSE NULL
            END
        INTO v_lote_restante_stock, v_lote_restante_costo
        FROM lotes_inventario
        WHERE variante_id = v_var_id
          AND cantidad_disponible > 0;

        IF v_lote_restante_stock > 0 AND v_lote_restante_costo IS NOT NULL THEN
            UPDATE variantes
            SET costo_unitario = v_lote_restante_costo
            WHERE id = v_var_id;
        END IF;

        INSERT INTO detalles_venta (
            venta_id,
            variante_id,
            nombre_producto,
            talla,
            cantidad,
            precio_unitario,
            costo_unitario,
            descuento,
            subtotal,
            lote_id,
            codigo_lote
        ) VALUES (
            v_venta.id,
            v_var_id,
            COALESCE(v_item->>'nombre_producto', 'Prenda'),
            COALESCE(v_item->>'talla', ''),
            v_cant,
            v_precio,
            v_costo_unit_linea,
            v_desc,
            v_subtotal,
            CASE WHEN v_slices_count = 1 THEN v_first_lote_id ELSE NULL END,
            v_codigo_lote_resumen
        )
        RETURNING id INTO v_detalle_id;

        FOR v_slice IN SELECT * FROM jsonb_array_elements(v_slices)
        LOOP
            INSERT INTO detalle_venta_lotes (
                venta_id,
                detalle_venta_id,
                lote_id,
                codigo_lote,
                cantidad,
                costo_unitario
            ) VALUES (
                v_venta.id,
                v_detalle_id,
                (v_slice->>'lote_id')::UUID,
                v_slice->>'codigo_lote',
                (v_slice->>'cantidad')::INT,
                (v_slice->>'costo_unitario')::NUMERIC(12, 2)
            );
        END LOOP;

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
            usuario_nombre,
            lote_id,
            codigo_lote,
            costo_unitario,
            costo_total
        ) VALUES (
            v_var_id,
            v_var.producto_id,
            COALESCE(v_item->>'nombre_producto', 'Prenda'),
            COALESCE(v_item->>'talla', ''),
            'salida_venta',
            -v_cant,
            v_var.stock,
            v_nuevo_stock,
            'Venta POS ' || v_num_fmt || COALESCE(' [Lote ' || v_codigo_lote_resumen || ']', ''),
            p_usuario_id,
            COALESCE(NULLIF(p_usuario_nombre, ''), 'Cajero'),
            CASE WHEN v_slices_count = 1 THEN v_first_lote_id ELSE NULL END,
            v_codigo_lote_resumen,
            v_costo_unit_linea,
            ROUND(v_costo_acum, 2)
        );
    END LOOP;

    RETURN to_jsonb(v_venta);
END;
$$;

REVOKE ALL ON FUNCTION registrar_venta_pos(JSONB, JSONB, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION registrar_venta_pos(JSONB, JSONB, UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION registrar_venta_pos(JSONB, JSONB, UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION registrar_venta_pos(JSONB, JSONB, UUID, TEXT) TO service_role;

-- 25.7 Migración idempotente de stock existente a Lote Inicial (solo para variantes sin lotes)
DO $$
DECLARE
    v_rec RECORD;
    v_codigo TEXT;
    v_anio INT := EXTRACT(YEAR FROM now())::INT;
BEGIN
    FOR v_rec IN
        SELECT v.id, v.producto_id, v.stock, COALESCE(v.costo_unitario, 0) AS costo_unitario
        FROM variantes v
        WHERE v.stock > 0
          AND NOT EXISTS (
              SELECT 1 FROM lotes_inventario l WHERE l.variante_id = v.id
          )
        ORDER BY v.created_at ASC, v.id ASC
    LOOP
        v_codigo := generar_codigo_lote(v_anio);
        INSERT INTO lotes_inventario (
            codigo_lote,
            variante_id,
            producto_id,
            anio_lote,
            origen,
            referencia,
            cantidad_inicial,
            cantidad_disponible,
            costo_unitario,
            usuario_nombre
        ) VALUES (
            v_codigo,
            v_rec.id,
            v_rec.producto_id,
            v_anio,
            'inicial',
            'Saldo inicial migrado',
            v_rec.stock,
            v_rec.stock,
            v_rec.costo_unitario,
            'Migración Sistema'
        );
    END LOOP;
END $$;

-- ==========================================================
-- 25.8 BLOQUE OPCIONAL (COMENTADO): LIMPIAR UNIFORMES DE PRUEBA
-- Si deseas borrar todos los uniformes de prueba y comenzar desde cero
-- con lotes AA-NNNN, descomenta y ejecuta manualmente este bloque en Supabase:
--
-- BEGIN;
--   DELETE FROM detalle_venta_lotes;
--   DELETE FROM ajustes_venta;
--   DELETE FROM prendas_revision;
--   DELETE FROM detalles_venta;
--   DELETE FROM ventas;
--   DELETE FROM movimientos_inventario;
--   DELETE FROM lotes_inventario;
--   DELETE FROM ficha_tecnica_items;
--   DELETE FROM fichas_tecnicas;
--   DELETE FROM variantes;
--   DELETE FROM productos;
-- COMMIT;
-- ==========================================================

-- ==========================================================
-- 26. CATEGORIZACIÓN DE EGRESOS DE CAJA Y META ANUAL DE ABSORCIÓN
-- Evita doble contabilización entre caja y BOM/gastos fijos,
-- y guarda el volumen anual objetivo para tasa referencial de absorción.
-- ==========================================================
ALTER TABLE movimientos_caja
    ADD COLUMN IF NOT EXISTS categoria_egreso TEXT DEFAULT 'gasto_operativo';

ALTER TABLE configuracion_negocio
    ADD COLUMN IF NOT EXISTS volumen_anual_objetivo INT DEFAULT 1200;

-- ==========================================================
-- 27. MÓDULO DE PRESUPUESTO ANUAL (METAS MENSUALES, PLAN POR LOTES
--     Y EJECUCIÓN REAL DE GASTOS FIJOS / RECIBOS PÚBLICOS)
-- RLS cerrada sin políticas públicas (acceso solo Admin vía /api/db).
-- ==========================================================
CREATE TABLE IF NOT EXISTS presupuestos_mensuales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    anio INT NOT NULL,
    mes INT NOT NULL CHECK (mes >= 0 AND mes <= 11),
    utilidad_objetivo_mensual NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (utilidad_objetivo_mensual >= 0),
    sueldo_dueno_presupuestado NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (sueldo_dueno_presupuestado >= 0),
    gastos_caja_presupuestados NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (gastos_caja_presupuestados >= 0),
    ingresos_extra_presupuestados NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (ingresos_extra_presupuestados >= 0),
    margen_extra_pct NUMERIC(5, 2) NOT NULL DEFAULT 45 CHECK (margen_extra_pct >= 0 AND margen_extra_pct <= 100),
    notas TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (anio, mes)
);

CREATE TABLE IF NOT EXISTS presupuesto_items_lote (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    anio INT NOT NULL,
    mes INT NOT NULL CHECK (mes >= 0 AND mes <= 11),
    producto_id UUID NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    variante_id UUID NOT NULL REFERENCES variantes(id) ON DELETE CASCADE,
    lote_id UUID REFERENCES lotes_inventario(id) ON DELETE SET NULL,
    codigo_lote TEXT,
    producto_nombre TEXT NOT NULL,
    talla TEXT NOT NULL,
    cantidad_presupuestada INT NOT NULL DEFAULT 0 CHECK (cantidad_presupuestada >= 0),
    precio_unitario_presup NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (precio_unitario_presup >= 0),
    costo_unitario_presup NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (costo_unitario_presup >= 0),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gastos_fijos_ejecucion (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gasto_fijo_id UUID NOT NULL REFERENCES gastos_fijos(id) ON DELETE CASCADE,
    anio INT NOT NULL,
    mes INT NOT NULL CHECK (mes >= 0 AND mes <= 11),
    monto_total_hogar_real NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (monto_total_hogar_real >= 0),
    porcentaje_taller_real NUMERIC(5, 2) NOT NULL DEFAULT 100 CHECK (porcentaje_taller_real >= 0 AND porcentaje_taller_real <= 100),
    monto_real_taller NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (monto_real_taller >= 0),
    fecha_pago DATE,
    notas TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (gasto_fijo_id, anio, mes)
);

CREATE INDEX IF NOT EXISTS idx_presupuestos_mensuales_anio ON presupuestos_mensuales (anio);
CREATE INDEX IF NOT EXISTS idx_presupuesto_items_lote_anio_mes ON presupuesto_items_lote (anio, mes);
CREATE INDEX IF NOT EXISTS idx_presupuesto_items_lote_variante ON presupuesto_items_lote (variante_id);
CREATE INDEX IF NOT EXISTS idx_gastos_fijos_ejecucion_anio_mes ON gastos_fijos_ejecucion (anio, mes);

ALTER TABLE presupuestos_mensuales ENABLE ROW LEVEL SECURITY;
ALTER TABLE presupuesto_items_lote ENABLE ROW LEVEL SECURITY;
ALTER TABLE gastos_fijos_ejecucion ENABLE ROW LEVEL SECURITY;

-- ==========================================================
-- 28. SCRIPT COMPLETO OPCIONAL (COMENTADO): LIMPIEZA PARA PRODUCCIÓN
-- ==========================================================
-- IMPORTANTE: Este bloque está comentado por seguridad. NO se ejecuta automáticamente.
-- Cuando estés listo para salir a producción en limpio, copia y ejecuta manualmente
-- en el SQL Editor de Supabase (haz un backup antes si tienes datos reales).
--
-- QUÉ CONSERVA:
--   - configuracion_negocio (actualiza nombre, WhatsApp, dirección y ancho de ticket)
--   - categorias (Diario, Educación Física, Gala, Accesorios)
--   - usuarios (RECUERDA cambiar contraseñas y PINs por defecto '1234'/'0000' y borrar usuarios demo)
--
-- QUÉ ELIMINA:
--   - Ventas, detalles, lotes consumidos, cambios/devoluciones y prendas en revisión
--   - Sesiones de caja, movimientos de caja y abonos
--   - Pedidos de confección y clientes de prueba
--   - Kardex, lotes de inventario, presupuestos, ejecuciones de gastos fijos,
--     fichas técnicas (BOM), historial de precios de insumos, variantes y productos
--   - Reinicia el consecutivo de ventas (#0001)
--
-- BEGIN;
--   -- 1. Ventas, ajustes y revisiones
--   DELETE FROM detalle_venta_lotes;
--   DELETE FROM ajustes_venta;
--   DELETE FROM prendas_revision;
--   DELETE FROM detalles_venta;
--   DELETE FROM ventas;
--
--   -- 2. Caja y abonos
--   DELETE FROM movimientos_caja;
--   DELETE FROM abonos;
--   DELETE FROM sesiones_caja;
--
--   -- 3. Pedidos de confección y clientes
--   DELETE FROM pedidos_confeccion;
--   DELETE FROM clientes;
--
--   -- 4. Presupuesto y ejecución de gastos fijos
--   DELETE FROM presupuesto_items_lote;
--   DELETE FROM presupuestos_mensuales;
--   DELETE FROM gastos_fijos_ejecucion;
--
--   -- 5. Inventario, lotes, BOM e historial de insumos
--   DELETE FROM movimientos_inventario;
--   DELETE FROM lotes_inventario;
--   DELETE FROM ficha_tecnica_items;
--   DELETE FROM fichas_tecnicas;
--   DELETE FROM insumos_historial_precios;
--   DELETE FROM variantes;
--   DELETE FROM productos;
--
--   -- 6. Opcional: borrar SOLO el colegio demo o todos los catálogos de prueba
--   -- (Descomenta únicamente lo que NO sea dato real de tu negocio)
--   -- DELETE FROM colegios WHERE nombre = 'Colegio San José';
--   -- DELETE FROM colegios;
--   -- DELETE FROM insumos;
--   -- DELETE FROM gastos_fijos;
--
--   -- 7. Reiniciar consecutivo de ventas para comenzar en #0001
--   SELECT setval(pg_get_serial_sequence('ventas', 'numero_venta'), 1, false);
-- COMMIT;
--
-- Recuerda también limpiar localStorage en los dispositivos donde hiciste pruebas
-- para eliminar ventas en espera y preferencias temporales.





