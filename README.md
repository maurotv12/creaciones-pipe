# Creaciones Pipe - Sistema de Inventario y Caja POS 👗🧵

Sistema moderno de gestión comercial, control de inventario y caja registradora diseñado a la medida para el taller y tienda de uniformes escolares **Creaciones Pipe**.

Construido con **Next.js 14**, **Tailwind CSS**, **Supabase (PostgreSQL)** y preparado para despliegue en **Vercel**.

---

## ✨ Características Principales

### 🛒 1. Punto de Venta (POS) & Mostrador
- Selección rápida de prendas organizadas por colegio.
- Variantes por tallas con precio y disponibilidad en tiempo real.
- Cobro en efectivo con cálculo de cambio/vueltos automático, transferencias (Nequi, Daviplata, Bancolombia) o pagos mixtos.
- Descuento automático del stock en la base de datos de Supabase.

### 📦 2. Inventario de Uniformes
- Estructura jerárquica: **Colegio $\rightarrow$ Tipo de Uniforme $\rightarrow$ Prenda $\rightarrow$ Tallas**.
- Tallas con stock mínimo y alertas visuales de inventario bajo.
- Ajuste rápido de existencias (+1 / -1) directo desde el catálogo.
- Registro fácil de nuevos colegios y nuevas prendas con múltiples tallas y precios a la vez.

### ✂️ 3. Confección & Pedidos por Encargo
- Ficha de pedidos personalizados con tallas o medidas especiales.
- Control de **Abonos previos**, registro de anticipos y cálculo automático de saldos pendientes.
- Estados de confección: *Pendiente*, *En Confección*, *Listo para Entrega*, *Entregado*.
- Botón directo de **WhatsApp** para avisar al acudiente o cliente cuando el uniforme esté listo para recoger.

### 💵 4. Control de Turnos de Caja (Arqueo Diario)
- **Apertura de Caja:** Registro de base en efectivo para iniciar la jornada.
- **Entradas:** Suma automática de ventas y abonos en efectivo.
- **Salidas / Gastos:** Registro de egresos menores (hilos, botones, almuerzos, fletes).
- **Cierre / Arqueo:** Comparativa entre efectivo esperado vs. conteo físico en gaveta (reporte de faltantes/sobrantes) con historial de turnos.

### 🖨️ 5. Impresora Térmica DigitalPOS & Comprobantes por WhatsApp
- Plantilla calibrada para papel térmico continuo (rollos de **58 mm** u **80 mm** de la marca **DigitalPOS**).
- Impresión nativa mediante el navegador sin controladores adicionales.
- Envío de comprobantes con formato profesional por **WhatsApp** con un solo clic.

---

## 🛠️ Tecnologías Utilizadas

- **Frontend:** Next.js 14 (React 18), TypeScript, Tailwind CSS, Lucide Icons.
- **Base de Datos:** Supabase (PostgreSQL en la nube).
- **Impresión:** CSS Print Media (@media print) para impresoras térmicas ESC/POS DigitalPOS.
- **Despliegue:** Vercel.

---

## 🚀 Puesta en Marcha Local

1. Clona el repositorio o abre la carpeta:
```bash
cd Creacionespipe
```

2. Instala las dependencias:
```bash
npm install
```

3. Configura tus variables de entorno en `.env.local`:
```env
NEXT_PUBLIC_SUPABASE_URL=tu_url_de_supabase
NEXT_PUBLIC_SUPABASE_ANON_KEY=tu_anon_key_de_supabase
```

4. Ejecuta el servidor de desarrollo:
```bash
npm run dev
```

5. Abre en tu navegador:
```
http://localhost:3000
```
