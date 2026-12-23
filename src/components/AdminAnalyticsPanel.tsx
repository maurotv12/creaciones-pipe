'use client';

import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  AlertTriangle,
  Scissors,
  ShoppingBag,
  Users,
  Clock,
  Tag,
  Award,
  DollarSign
} from 'lucide-react';
import { Producto, Venta, Variante } from '@/lib/types';
import { formatCurrency, formatDate } from '@/lib/formatters';

interface AdminAnalyticsPanelProps {
  productos: Producto[];
  ventas: Venta[];
  rangoCargado?: 'mes' | 'trimestre' | 'anio' | 'todo';
}

const RANGO_LABELS: Record<'mes' | 'trimestre' | 'anio' | 'todo', string> = {
  mes: 'Este Mes',
  trimestre: 'Últimos 3 Meses',
  anio: 'Año Actual',
  todo: 'Histórico',
};

export const AdminAnalyticsPanel: React.FC<AdminAnalyticsPanelProps> = ({
  productos,
  ventas,
  rangoCargado = 'anio',
}) => {
  const [periodo, setPeriodo] = useState<'hoy' | 'semana' | 'mes' | 'todo'>('mes');
  const [diasSinRotacion, setDiasSinRotacion] = useState<number>(60);

  // Mapa rápido de varianteId -> { producto, variante }
  const varianteMap = useMemo(() => {
    const map = new Map<string, { producto: Producto; variante: Variante }>();
    for (const p of productos) {
      for (const v of p.variantes || []) {
        map.set(v.id, { producto: p, variante: v });
      }
    }
    return map;
  }, [productos]);

  // Ventas válidas (excluyendo anuladas)
  const ventasValidas = useMemo(
    () => ventas.filter((v) => v.estado !== 'anulada'),
    [ventas]
  );

  // Filtrado por período
  const ventasPeriodo = useMemo(() => {
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return ventasValidas.filter((v) => {
      if (periodo === 'todo') return true;
      const d = new Date(v.created_at);
      if (periodo === 'hoy') return d >= startToday;
      if (periodo === 'semana') {
        const weekAgo = new Date(startToday);
        weekAgo.setDate(weekAgo.getDate() - 7);
        return d >= weekAgo;
      }
      if (periodo === 'mes') {
        const startMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        return d >= startMonth;
      }
      return true;
    });
  }, [ventasValidas, periodo]);

  // Cálculos financieros del período
  const stats = useMemo(() => {
    let ingresosNetos = 0;
    let totalDescuentos = 0;
    let costoConocido = 0;
    let ingresosConCostoConocido = 0;
    let unidadesTotales = 0;
    let unidadesConCosto = 0;
    let ventasBajoCosto = 0;

    const porVendedor = new Map<
      string,
      { nombre: string; ventas: number; total: number; descuentos: number }
    >();

    const topPrendas = new Map<
      string,
      { key: string; nombre: string; talla: string; unidades: number; ingresos: number; utilidad: number; tieneCosto: boolean }
    >();

    for (const v of ventasPeriodo) {
      const ajustes = v.ajustes_venta || [];
      const ajustesDelta = ajustes.reduce(
        (acc, a) => acc + (Number(a.diferencia_monto) || 0),
        0
      );
      const netoVenta = Math.max(0, v.total + ajustesDelta);
      ingresosNetos += netoVenta;
      const vendNombre = v.vendedor_nombre || 'Sin asignar';
      const vendEntry = porVendedor.get(vendNombre) || {
        nombre: vendNombre,
        ventas: 0,
        total: 0,
        descuentos: 0,
      };
      vendEntry.ventas += 1;
      vendEntry.total += netoVenta;

      const costoOriginalByKey = new Map<string, number>();
      const items = v.detalles || v.detalles_venta || [];
      for (const d of items) {
        const descTotalItem = (d.descuento || 0) * d.cantidad;
        totalDescuentos += descTotalItem;
        vendEntry.descuentos += descTotalItem;
        unidadesTotales += d.cantidad;

        const varInfo = d.variante_id ? varianteMap.get(d.variante_id) : undefined;
        const costoUnit =
          Number(d.costo_unitario) > 0
            ? Number(d.costo_unitario)
            : Number(varInfo?.variante.costo_unitario) || 0;

        const key = d.variante_id ? `id:${d.variante_id}` : `name:${d.nombre_producto}::${d.talla}`;
        if (costoUnit > 0) {
          costoOriginalByKey.set(key, costoUnit);
          const costoLinea = costoUnit * d.cantidad;
          costoConocido += costoLinea;
          ingresosConCostoConocido += d.subtotal;
          unidadesConCosto += d.cantidad;
          if (d.subtotal < costoLinea) {
            ventasBajoCosto += 1;
          }
        }

        const prendaKey = `${d.nombre_producto}__${d.talla}`;
        const prev = topPrendas.get(prendaKey) || {
          key: prendaKey,
          nombre: d.nombre_producto,
          talla: d.talla,
          unidades: 0,
          ingresos: 0,
          utilidad: 0,
          tieneCosto: costoUnit > 0,
        };
        prev.unidades += d.cantidad;
        prev.ingresos += d.subtotal;
        if (costoUnit > 0) {
          prev.utilidad += d.subtotal - costoUnit * d.cantidad;
          prev.tieneCosto = true;
        }
        topPrendas.set(prendaKey, prev);
      }

      // Descontar ítems devueltos y sumar ítems entregados por cambio
      for (const aj of ajustes) {
        for (const dev of aj.items_devueltos || []) {
          const cant = Number(dev.cantidad) || 0;
          const sub = Number(dev.subtotal) || (Number(dev.valor_unitario) || 0) * cant;
          if (cant <= 0) continue;

          unidadesTotales -= cant;
          const varInfo = dev.variante_id ? varianteMap.get(dev.variante_id) : undefined;
          const key = dev.variante_id ? `id:${dev.variante_id}` : `name:${dev.nombre_producto}::${dev.talla}`;
          const costoUnit = costoOriginalByKey.get(key) ?? (Number(varInfo?.variante.costo_unitario) || 0);

          if (costoUnit > 0) {
            costoConocido -= costoUnit * cant;
            ingresosConCostoConocido -= sub;
            unidadesConCosto -= cant;
          }

          const prendaKey = `${dev.nombre_producto}__${dev.talla}`;
          const prev = topPrendas.get(prendaKey);
          if (prev) {
            prev.unidades = Math.max(0, prev.unidades - cant);
            prev.ingresos = Math.max(0, prev.ingresos - sub);
            if (costoUnit > 0) {
              prev.utilidad -= sub - costoUnit * cant;
            }
          }
        }

        for (const ent of aj.items_entregados || []) {
          const cant = Number(ent.cantidad) || 0;
          const sub = Number(ent.subtotal) || (Number(ent.valor_unitario) || 0) * cant;
          if (cant <= 0) continue;

          unidadesTotales += cant;
          const varInfo = ent.variante_id ? varianteMap.get(ent.variante_id) : undefined;
          const costoUnit = Number(varInfo?.variante.costo_unitario) || 0;

          if (costoUnit > 0) {
            costoConocido += costoUnit * cant;
            ingresosConCostoConocido += sub;
            unidadesConCosto += cant;
          }

          const prendaKey = `${ent.nombre_producto}__${ent.talla}`;
          const prev = topPrendas.get(prendaKey) || {
            key: prendaKey,
            nombre: ent.nombre_producto,
            talla: ent.talla,
            unidades: 0,
            ingresos: 0,
            utilidad: 0,
            tieneCosto: costoUnit > 0,
          };
          prev.unidades += cant;
          prev.ingresos += sub;
          if (costoUnit > 0) {
            prev.utilidad += sub - costoUnit * cant;
            prev.tieneCosto = true;
          }
          topPrendas.set(prendaKey, prev);
        }
      }

      porVendedor.set(vendNombre, vendEntry);
    }

    unidadesTotales = Math.max(0, unidadesTotales);
    unidadesConCosto = Math.max(0, unidadesConCosto);
    ingresosConCostoConocido = Math.max(0, ingresosConCostoConocido);
    costoConocido = Math.max(0, costoConocido);

    const utilidadBruta = ingresosConCostoConocido - costoConocido;
    const margenPct =
      ingresosConCostoConocido > 0
        ? Math.round((utilidadBruta / ingresosConCostoConocido) * 100)
        : 0;

    return {
      ingresosNetos,
      totalDescuentos,
      costoConocido,
      ingresosConCostoConocido,
      utilidadBruta,
      margenPct,
      unidadesTotales,
      unidadesConCosto,
      ventasBajoCosto,
      vendedores: Array.from(porVendedor.values()).sort((a, b) => b.total - a.total),
      topPrendas: Array.from(topPrendas.values())
        .filter((p) => p.unidades > 0)
        .sort((a, b) => b.unidades - a.unidades)
        .slice(0, 8),
    };
  }, [ventasPeriodo, varianteMap]);

  // Inventario por Origen (Confección Propia vs Reventa) + Alertas de margen + Sin Rotación
  const inventarioSalud = useMemo(() => {
    let confStock = 0;
    let confVitrina = 0;
    let confCosto = 0;
    let revStock = 0;
    let revVitrina = 0;
    let revCosto = 0;

    // Última fecha de venta por variante_id (sobre todas las ventas válidas)
    const lastSaleByVariante = new Map<string, number>();
    for (const v of ventasValidas) {
      const ts = new Date(v.created_at).getTime();
      const items = v.detalles || v.detalles_venta || [];
      for (const d of items) {
        if (!d.variante_id) continue;
        const prev = lastSaleByVariante.get(d.variante_id) || 0;
        if (ts > prev) lastSaleByVariante.set(d.variante_id, ts);
      }
    }

    const nowMs = Date.now();
    const limitMs = diasSinRotacion * 24 * 60 * 60 * 1000;

    const sinMovimiento: {
      producto: Producto;
      variante: Variante;
      diasSinVenta: number | null;
      ultimaVenta: string | null;
      valorVitrina: number;
      valorCosto: number;
    }[] = [];

    const alertasMargen: {
      producto: Producto;
      variante: Variante;
      margenPct: number;
      costo: number;
    }[] = [];

    for (const p of productos) {
      if (p.activo === false) continue;
      const esReventa = p.tipo_origen === 'reventa';
      for (const v of p.variantes || []) {
        const costo = Number(v.costo_unitario) || 0;
        const vitrinaVal = v.precio * v.stock;
        const costoVal = costo * v.stock;

        if (esReventa) {
          revStock += v.stock;
          revVitrina += vitrinaVal;
          revCosto += costoVal;
        } else {
          confStock += v.stock;
          confVitrina += vitrinaVal;
          confCosto += costoVal;
        }

        // Revisar margen bajo (< 15%) si tiene costo registrado
        if (costo > 0 && v.precio > 0) {
          const pct = Math.round(((v.precio - costo) / v.precio) * 100);
          if (pct < 15) {
            alertasMargen.push({ producto: p, variante: v, margenPct: pct, costo });
          }
        }

        // Revisar stock sin movimiento
        if (v.stock > 0) {
          const lastTs = lastSaleByVariante.get(v.id);
          if (!lastTs) {
            sinMovimiento.push({
              producto: p,
              variante: v,
              diasSinVenta: null,
              ultimaVenta: null,
              valorVitrina: vitrinaVal,
              valorCosto: costoVal,
            });
          } else if (nowMs - lastTs >= limitMs) {
            const dias = Math.floor((nowMs - lastTs) / (24 * 60 * 60 * 1000));
            sinMovimiento.push({
              producto: p,
              variante: v,
              diasSinVenta: dias,
              ultimaVenta: new Date(lastTs).toISOString(),
              valorVitrina: vitrinaVal,
              valorCosto: costoVal,
            });
          }
        }
      }
    }

    sinMovimiento.sort((a, b) => b.valorVitrina - a.valorVitrina);
    alertasMargen.sort((a, b) => a.margenPct - b.margenPct);

    return {
      confStock,
      confVitrina,
      confCosto,
      revStock,
      revVitrina,
      revCosto,
      sinMovimiento: sinMovimiento.slice(0, 15),
      totalCapitalInmovilizado: sinMovimiento.reduce((s, x) => s + x.valorVitrina, 0),
      alertasMargen,
    };
  }, [productos, ventasValidas, diasSinRotacion]);

  return (
    <div className="space-y-6">
      {/* Selector de Período Financiero */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-blue-600" />
            <span>Análisis de Rentabilidad, Descuentos & Rotación</span>
          </h3>
          <p className="text-[11px] text-slate-500">
            Excluye ventas anuladas y prendas archivadas. Alcance cargado arriba:{' '}
            <strong className="text-slate-700">{RANGO_LABELS[rangoCargado]}</strong>.
          </p>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start sm:self-auto">
          {[
            { id: 'hoy', label: 'Hoy' },
            { id: 'semana', label: '7 Días' },
            { id: 'mes', label: 'Este Mes' },
            { id: 'todo', label: `Todo (${RANGO_LABELS[rangoCargado]})` },
          ].map((p) => (
            <button
              key={p.id}
              onClick={() => setPeriodo(p.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                periodo === p.id
                  ? 'bg-white text-blue-600 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tarjetas de Rentabilidad del Período */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Ingresos Netos (Período)
          </span>
          <div className="text-2xl font-black text-slate-900">
            {formatCurrency(stats.ingresosNetos)}
          </div>
          <p className="text-[11px] text-slate-500">
            {ventasPeriodo.length} ventas • {stats.unidadesTotales} prendas
          </p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-emerald-200 shadow-sm space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
            <DollarSign className="w-3.5 h-3.5" /> Utilidad Bruta Real
          </span>
          <div className="text-2xl font-black text-emerald-700">
            {stats.unidadesConCosto > 0 ? formatCurrency(stats.utilidadBruta) : 'Sin costos'}
          </div>
          <p className="text-[11px] text-emerald-700">
            {stats.unidadesConCosto > 0
              ? `Margen: ${stats.margenPct}% (sobre ${stats.unidadesConCosto}/${stats.unidadesTotales} prendas)`
              : 'Asigna costos en Inventario para calcularla'}
          </p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1">
            <Tag className="w-3.5 h-3.5" /> Descuentos Dados
          </span>
          <div className="text-2xl font-black text-amber-700">
            {formatCurrency(stats.totalDescuentos)}
          </div>
          <p className="text-[11px] text-slate-500">
            {stats.ventasBajoCosto > 0 ? (
              <span className="text-rose-600 font-bold">
                ⚠️ {stats.ventasBajoCosto} líneas vendidas bajo costo
              </span>
            ) : (
              'Descuentos manuales en Caja POS'
            )}
          </p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
            Origen en Bodega
          </span>
          <div className="text-xs space-y-1 pt-0.5">
            <div className="flex justify-between items-center">
              <span className="flex items-center gap-1 font-semibold text-slate-700">
                <Scissors className="w-3.5 h-3.5 text-indigo-600" /> Confección:
              </span>
              <span className="font-bold text-slate-900">
                {inventarioSalud.confStock} un. ({formatCurrency(inventarioSalud.confVitrina)})
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="flex items-center gap-1 font-semibold text-slate-700">
                <ShoppingBag className="w-3.5 h-3.5 text-purple-600" /> Reventa:
              </span>
              <span className="font-bold text-slate-900">
                {inventarioSalud.revStock} un. ({formatCurrency(inventarioSalud.revVitrina)})
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Grid: Rendimiento por Vendedor + Top Prendas Más Vendidas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Ventas por Vendedor */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
          <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Ventas por Vendedor (Período)</span>
          </h4>
          {stats.vendedores.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No hay ventas válidas en este período.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {stats.vendedores.map((v) => (
                <div key={v.nombre} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-slate-900">{v.nombre}</p>
                    <p className="text-[11px] text-slate-500">
                      {v.ventas} {v.ventas === 1 ? 'venta' : 'ventas'}
                      {v.descuentos > 0 && ` • Desc: ${formatCurrency(v.descuentos)}`}
                    </p>
                  </div>
                  <span className="font-black text-slate-900 text-sm">{formatCurrency(v.total)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top Prendas Más Vendidas */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
          <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-500" />
            <span>Prendas Estrella (Mayor Rotación)</span>
          </h4>
          {stats.topPrendas.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">Sin datos de prendas vendidas aún.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {stats.topPrendas.map((p) => (
                <div key={p.key} className="py-2.5 flex items-center justify-between text-xs gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{p.nombre}</p>
                    <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded">
                      {p.talla}
                    </span>
                    <span className="text-[11px] text-slate-500 ml-2">
                      {p.unidades} {p.unidades === 1 ? 'vendida' : 'vendidas'}
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-black text-slate-900">{formatCurrency(p.ingresos)}</div>
                    {p.tieneCosto && (
                      <span className="text-[10px] font-bold text-emerald-700">
                        Utilidad: {formatCurrency(p.utilidad)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Inventario Sin Movimiento (Capital Inmovilizado) & Alertas de Margen */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600" />
                <span>Stock Sin Movimiento (Capital Quieto)</span>
              </h4>
              <p className="text-[11px] text-slate-500">
                Capital retenido en estas tallas:{' '}
                <strong className="text-amber-700">
                  {formatCurrency(inventarioSalud.totalCapitalInmovilizado)}
                </strong>
              </p>
            </div>

            <select
              value={diasSinRotacion}
              onChange={(e) => setDiasSinRotacion(Number(e.target.value))}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 self-start sm:self-auto"
            >
              <option value={30}>Más de 30 días sin venta</option>
              <option value={60}>Más de 60 días sin venta</option>
              <option value={90}>Más de 90 días sin venta</option>
            </select>
          </div>

          {inventarioSalud.sinMovimiento.length === 0 ? (
            <p className="text-xs text-emerald-700 bg-emerald-50 p-4 rounded-2xl border border-emerald-200 text-center font-semibold">
              ✓ Todas tus tallas en stock han tenido rotación en los últimos {diasSinRotacion} días.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-64 overflow-y-auto border border-slate-100 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Prenda / Talla</th>
                    <th className="py-2 px-3 text-center">Stock</th>
                    <th className="py-2 px-3">Última Venta</th>
                    <th className="py-2 px-3 text-right">Capital (Vitrina)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inventarioSalud.sinMovimiento.map((item) => (
                    <tr key={item.variante.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3">
                        <div className="font-bold text-slate-900">{item.producto.nombre}</div>
                        <span className="text-[10px] text-slate-500">
                          {item.producto.colegios?.nombre} • <strong>{item.variante.talla}</strong>
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center font-bold text-slate-700">
                        {item.variante.stock}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-amber-700 font-semibold">
                        {item.ultimaVenta
                          ? `${formatDate(item.ultimaVenta)} (${item.diasSinVenta}d)`
                          : 'Sin ventas registradas'}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900">
                        {formatCurrency(item.valorVitrina)}
                        {item.valorCosto > 0 && (
                          <span className="block text-[10px] font-normal text-slate-500">
                            Costo: {formatCurrency(item.valorCosto)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Alertas de Margen Bajo (< 15%) */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <span>Alertas de Margen (&lt;15%)</span>
          </h4>
          {inventarioSalud.alertasMargen.length === 0 ? (
            <div className="p-4 bg-slate-50 rounded-2xl text-xs text-slate-500 text-center">
              No hay tallas con margen crítico registrado.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {inventarioSalud.alertasMargen.map((a) => (
                <div key={a.variante.id} className="py-2.5 text-xs flex justify-between items-center gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{a.producto.nombre}</p>
                    <p className="text-[11px] text-slate-500">
                      {a.variante.talla} • Costo: {formatCurrency(a.costo)} / Venta: {formatCurrency(a.variante.precio)}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                      a.margenPct <= 0
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {a.margenPct}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
