'use client';

import React, { useEffect } from 'react';
import { Printer, MessageCircle, X, CheckCircle2 } from 'lucide-react';
import { ConfiguracionNegocio } from '@/lib/types';
import { formatCurrency, formatDateTime, formatDate, generateWhatsAppLink, formatNumeroVenta } from '@/lib/formatters';

export interface TicketData {
  tipo: 'venta' | 'pedido' | 'cierre_caja' | 'ajuste_venta';
  titulo?: string;
  numeroVenta?: number | null;
  ventaId?: string;
  fecha: string;
  clienteNombre?: string;
  clienteTelefono?: string;
  vendedorNombre?: string;
  colegio?: string;
  // Para ventas
  items?: {
    nombre: string;
    talla: string;
    cantidad: number;
    precioUnitario: number;
    descuento?: number;
    subtotal: number;
  }[];
  metodoPago?: string;
  total?: number;
  montoRecibido?: number;
  montoEfectivo?: number | null;
  montoTransferencia?: number | null;
  cambio?: number;
  notasAjuste?: string;
  // Para pedidos
  descripcionPrenda?: string;
  tallaOMedidas?: string;
  abonoRecibido?: number;
  saldoPendiente?: number;
  fechaEntrega?: string;
  notas?: string;
  // Para cierre de caja
  montoApertura?: number;
  totalVentasEfectivo?: number;
  totalAbonosEfectivo?: number;
  totalEgresos?: number;
  efectivoEsperado?: number;
  efectivoContado?: number;
  diferencia?: number;
  // Para comprobante de cambio o devolución
  ajusteTipo?: 'cambio' | 'devolucion_parcial' | 'devolucion_total';
  ajusteDevueltos?: string[];
  ajusteEntregados?: string[];
  ajusteDiferencia?: number;
  ajusteMetodo?: string;
  ajusteMotivo?: string;
  ajusteAutorizadoPor?: string;
}

interface TicketImpresionProps {
  data: TicketData;
  config: ConfiguracionNegocio | null;
  onClose: () => void;
}

export const TicketImpresion: React.FC<TicketImpresionProps> = ({
  data,
  config,
  onClose
}) => {
  const nombreNegocio = config?.nombre_negocio || 'Creaciones Pipe';
  const telefonoWhatsApp = config?.telefono_whatsapp || '';
  const direccion = config?.direccion || '';
  const mensajePie = config?.mensaje_ticket || '¡Gracias por su compra!';
  const anchoMm = config?.ancho_papel_mm === 80 ? 80 : 58;

  const handlePrint = () => {
    window.print();
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Generar texto para WhatsApp
  const generateWhatsAppMessage = (): string => {
    let msg = `*${nombreNegocio}*\n`;
    if (telefonoWhatsApp) msg += `📞 Tel: ${telefonoWhatsApp}\n`;
    if (direccion) msg += `📍 ${direccion}\n`;
    msg += `--------------------------------\n`;

    if (data.tipo === 'venta') {
      const totalDescuentos = data.items?.reduce((acc, item) => acc + (item.descuento || 0) * item.cantidad, 0) || 0;
      const numStr = (data.numeroVenta || data.ventaId) ? ` ${formatNumeroVenta(data.numeroVenta, data.ventaId)}` : '';
      msg += `🧾 *COMPROBANTE DE COMPRA${numStr}*\n`;
      msg += `📅 Fecha: ${formatDateTime(data.fecha)}\n`;
      if (data.vendedorNombre) msg += `🏷️ Atendido por: ${data.vendedorNombre}\n`;
      if (data.clienteNombre) msg += `👤 Cliente: ${data.clienteNombre}\n`;
      msg += `--------------------------------\n`;
      if (data.items) {
        data.items.forEach((item) => {
          if (item.descuento && item.descuento > 0) {
            msg += `• ${item.cantidad}x ${item.nombre} (Talla ${item.talla}) - ${formatCurrency(item.subtotal)} (Desc: -${formatCurrency(item.descuento * item.cantidad)})\n`;
          } else {
            msg += `• ${item.cantidad}x ${item.nombre} (Talla ${item.talla}) - ${formatCurrency(item.subtotal)}\n`;
          }
        });
      }
      msg += `--------------------------------\n`;
      if (totalDescuentos > 0) {
        msg += `Subtotal: ${formatCurrency((data.total || 0) + totalDescuentos)}\n`;
        msg += `Descuento Total: -${formatCurrency(totalDescuentos)}\n`;
      }
      msg += `*TOTAL: ${formatCurrency(data.total || 0)}*\n`;
      msg += `💳 Pago: ${data.metodoPago?.toUpperCase() || 'EFECTIVO'}\n`;
      if (data.metodoPago === 'mixto' && (data.montoEfectivo || data.montoTransferencia)) {
        msg += `   • Efectivo: ${formatCurrency(data.montoEfectivo || 0)}\n`;
        msg += `   • Transferencia: ${formatCurrency(data.montoTransferencia || 0)}\n`;
      }
      if (data.cambio && data.cambio > 0) {
        msg += `💵 Cambio: ${formatCurrency(data.cambio)}\n`;
      }
      if (data.notasAjuste) {
        msg += `🔄 Nota: ${data.notasAjuste}\n`;
      }
    } else if (data.tipo === 'pedido') {
      msg += `✂️ *COMPROBANTE DE PEDIDO / ENCARGO*\n`;
      msg += `📅 Fecha: ${formatDateTime(data.fecha)}\n`;
      msg += `👤 Cliente: ${data.clienteNombre}\n`;
      if (data.colegio) msg += `🏫 Colegio: ${data.colegio}\n`;
      msg += `👗 Prenda: ${data.descripcionPrenda}\n`;
      msg += `📏 Talla/Medidas: ${data.tallaOMedidas}\n`;
      if (data.fechaEntrega) msg += `📦 Entrega estimada: ${formatDate(data.fechaEntrega)}\n`;
      msg += `--------------------------------\n`;
      msg += `Total Pedido: ${formatCurrency(data.total || 0)}\n`;
      msg += `Abono Realizado: ${formatCurrency(data.abonoRecibido || 0)}\n`;
      msg += `*SALDO PENDIENTE: ${formatCurrency(data.saldoPendiente || 0)}*\n`;
      if (data.notas) msg += `📝 Notas: ${data.notas}\n`;
    } else if (data.tipo === 'cierre_caja') {
      msg += `🔐 *ARQUEO Y CIERRE DE CAJA*\n`;
      msg += `📅 Fecha: ${formatDateTime(data.fecha)}\n`;
      if (data.vendedorNombre) msg += `👤 Cajero: ${data.vendedorNombre}\n`;
      msg += `--------------------------------\n`;
      msg += `Base Apertura: ${formatCurrency(data.montoApertura || 0)}\n`;
      msg += `(+) Ventas Efectivo: ${formatCurrency(data.totalVentasEfectivo || 0)}\n`;
      msg += `(+) Abonos Efectivo: ${formatCurrency(data.totalAbonosEfectivo || 0)}\n`;
      msg += `(-) Gastos/Salidas: ${formatCurrency(data.totalEgresos || 0)}\n`;
      msg += `--------------------------------\n`;
      msg += `*Esperado en Caja: ${formatCurrency(data.efectivoEsperado || 0)}*\n`;
      msg += `*Contado Físico: ${formatCurrency(data.efectivoContado || 0)}*\n`;
      msg += `Diferencia: ${formatCurrency(data.diferencia || 0)}\n`;
    } else if (data.tipo === 'ajuste_venta') {
      const numStr = (data.numeroVenta || data.ventaId) ? ` ${formatNumeroVenta(data.numeroVenta, data.ventaId)}` : '';
      msg += `🔄 *COMPROBANTE DE ${data.ajusteTipo === 'cambio' ? 'CAMBIO' : 'DEVOLUCIÓN'}${numStr}*\n`;
      msg += `📅 Fecha: ${formatDateTime(data.fecha)}\n`;
      if (data.clienteNombre) msg += `👤 Cliente: ${data.clienteNombre}\n`;
      msg += `--------------------------------\n`;
      if (data.ajusteDevueltos && data.ajusteDevueltos.length > 0) {
        msg += `📥 *Prenda(s) recibida(s):*\n`;
        data.ajusteDevueltos.forEach((line) => {
          msg += `• ${line}\n`;
        });
      }
      if (data.ajusteEntregados && data.ajusteEntregados.length > 0) {
        msg += `📤 *Prenda(s) entregada(s):*\n`;
        data.ajusteEntregados.forEach((line) => {
          msg += `• ${line}\n`;
        });
      }
      msg += `--------------------------------\n`;
      const diff = data.ajusteDiferencia || 0;
      if (diff > 0) {
        msg += `💵 Excedente pagado: ${formatCurrency(diff)} (${data.ajusteMetodo || 'efectivo'})\n`;
      } else if (diff < 0) {
        msg += `💵 Valor devuelto: ${formatCurrency(Math.abs(diff))} (${data.ajusteMetodo || 'efectivo'})\n`;
      } else {
        msg += `✅ Cambio sin excedente ($0)\n`;
      }
      if (data.ajusteMotivo) msg += `📝 Motivo: ${data.ajusteMotivo}\n`;
    }

    msg += `--------------------------------\n`;
    msg += `${mensajePie}\n`;
    return msg;
  };

  const whatsAppUrl = data.clienteTelefono
    ? generateWhatsAppLink(data.clienteTelefono, generateWhatsAppMessage())
    : generateWhatsAppLink(telefonoWhatsApp, generateWhatsAppMessage());

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-4 print:static print:block print:bg-transparent print:p-0"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl max-w-md w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 print:max-h-none print:overflow-visible print:shadow-none print:border-0"
      >
        
        {/* Cabecera del Modal */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50 print:hidden">
          <div className="flex items-center gap-2 text-emerald-600">
            <CheckCircle2 className="w-5 h-5" />
            <span className="font-bold text-slate-800 text-sm">
              {data.tipo === 'venta'
                ? '¡Venta Registrada con Éxito!'
                : data.tipo === 'pedido'
                  ? '¡Pedido Registrado con Éxito!'
                  : data.tipo === 'ajuste_venta'
                    ? 'Comprobante de Cambio / Devolución'
                    : 'Arqueo de Caja'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cancelar y cerrar vista de ticket"
            className="text-slate-500 hover:text-rose-600 p-1.5 rounded-lg hover:bg-slate-200 transition-colors flex items-center gap-1 text-xs font-bold"
          >
            <span className="hidden sm:inline">Cancelar</span>
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Previsualización del Ticket (formato papel térmico) */}
        <div className="flex-1 overflow-y-auto p-5 bg-slate-100 flex justify-center items-start print:overflow-visible print:bg-transparent print:p-0">
          <div
            id="ticket-impresion"
            className={`bg-white p-5 rounded-lg shadow-sm border border-slate-300 font-mono text-slate-900 text-xs leading-relaxed ${
              anchoMm === 80 ? 'ticket-80mm w-80' : 'ticket-58mm w-64'
            }`}
          >
            {/* Encabezado del Ticket */}
            <div className="text-center mb-3">
              <h2 className="font-bold text-sm tracking-wide uppercase">{nombreNegocio}</h2>
              <p className="text-[11px] text-slate-600">Uniformes Escolares & Confección</p>
              {telefonoWhatsApp && <p className="text-[11px]">Tel: {telefonoWhatsApp}</p>}
              {direccion && <p className="text-[11px]">{direccion}</p>}
              <p className="text-[10px] mt-1 text-slate-500">{formatDateTime(data.fecha)}</p>
            </div>

            <div className="border-t border-dashed border-slate-400 my-2" />

            {/* CUERPO: VENTA */}
            {data.tipo === 'venta' && (
              <>
                <div className="text-center font-bold mb-2">
                  TICKET DE COMPRA{' '}
                  {(data.numeroVenta || data.ventaId) && (
                    <span>{formatNumeroVenta(data.numeroVenta, data.ventaId)}</span>
                  )}
                </div>
                {data.vendedorNombre && (
                  <p className="mb-1 text-[11px]">Atendido por: {data.vendedorNombre}</p>
                )}
                {data.clienteNombre && (
                  <p className="mb-2">Cliente: {data.clienteNombre}</p>
                )}

                <div className="border-t border-dashed border-slate-300 my-2" />

                <table className="w-full text-left my-2">
                  <thead>
                    <tr className="border-b border-slate-300">
                      <th className="py-1">Cant/Desc</th>
                      <th className="py-1 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items?.map((item, idx) => (
                      <tr key={idx} className="border-b border-slate-100">
                        <td className="py-1">
                          <div>{item.cantidad}x {item.nombre}</div>
                          <div className="text-[10px] text-slate-500">
                            Talla: {item.talla} (${item.precioUnitario})
                            {item.descuento && item.descuento > 0 ? (
                              <span className="font-semibold text-slate-800"> (Desc: -{formatCurrency(item.descuento)} c/u)</span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-1 text-right align-top font-semibold">
                          {formatCurrency(item.subtotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="border-t border-dashed border-slate-400 my-2" />

                <div className="space-y-1">
                  {(() => {
                    const totalDescuentos = data.items?.reduce((acc, item) => acc + (item.descuento || 0) * item.cantidad, 0) || 0;
                    if (totalDescuentos > 0) {
                      return (
                        <>
                          <div className="flex justify-between text-xs text-slate-500">
                            <span>Subtotal:</span>
                            <span>{formatCurrency((data.total || 0) + totalDescuentos)}</span>
                          </div>
                          <div className="flex justify-between text-xs font-semibold text-emerald-700">
                            <span>Descuento Total:</span>
                            <span>-{formatCurrency(totalDescuentos)}</span>
                          </div>
                        </>
                      );
                    }
                    return null;
                  })()}
                  <div className="flex justify-between font-bold text-sm">
                    <span>TOTAL:</span>
                    <span>{formatCurrency(data.total || 0)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Método de pago:</span>
                    <span className="uppercase">{data.metodoPago || 'Efectivo'}</span>
                  </div>
                  {data.metodoPago === 'mixto' && (data.montoEfectivo !== undefined || data.montoTransferencia !== undefined) && (
                    <div className="pl-2 text-[10px] text-slate-600 space-y-0.5">
                      <div className="flex justify-between">
                        <span>• Efectivo:</span>
                        <span>{formatCurrency(data.montoEfectivo || 0)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>• Transferencia:</span>
                        <span>{formatCurrency(data.montoTransferencia || 0)}</span>
                      </div>
                    </div>
                  )}
                  {data.montoRecibido ? (
                    <div className="flex justify-between">
                      <span>Recibido:</span>
                      <span>{formatCurrency(data.montoRecibido)}</span>
                    </div>
                  ) : null}
                  {data.cambio !== undefined && data.cambio > 0 ? (
                    <div className="flex justify-between font-bold">
                      <span>Cambio / Vueltos:</span>
                      <span>{formatCurrency(data.cambio)}</span>
                    </div>
                  ) : null}
                  {data.notasAjuste && (
                    <div className="mt-2 pt-1.5 border-t border-dashed border-slate-300 text-[10px] text-slate-700">
                      <strong>Nota ajuste:</strong> {data.notasAjuste}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* CUERPO: PEDIDO / ENCARGO */}
            {data.tipo === 'pedido' && (
              <>
                <div className="text-center font-bold mb-2">RECIBO DE PEDIDO</div>
                <p><strong>Cliente:</strong> {data.clienteNombre}</p>
                {data.clienteTelefono && <p><strong>Tel:</strong> {data.clienteTelefono}</p>}
                {data.colegio && <p><strong>Colegio:</strong> {data.colegio}</p>}
                
                <div className="border-t border-dashed border-slate-300 my-2" />
                
                <p><strong>Prenda:</strong> {data.descripcionPrenda}</p>
                <p><strong>Talla/Medidas:</strong> {data.tallaOMedidas}</p>
                {data.fechaEntrega && (
                  <p className="mt-1"><strong>Fecha Entrega:</strong> {formatDate(data.fechaEntrega)}</p>
                )}

                <div className="border-t border-dashed border-slate-400 my-2" />

                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span>Valor Total:</span>
                    <span>{formatCurrency(data.total || 0)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-emerald-700">
                    <span>Abono Realizado:</span>
                    <span>{formatCurrency(data.abonoRecibido || 0)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm text-rose-700 pt-1 border-t border-slate-200">
                    <span>SALDO PENDIENTE:</span>
                    <span>{formatCurrency(data.saldoPendiente || 0)}</span>
                  </div>
                </div>

                {data.notas && (
                  <p className="text-[10px] mt-2 italic text-slate-600">Nota: {data.notas}</p>
                )}
              </>
            )}

            {/* CUERPO: CIERRE DE CAJA */}
            {data.tipo === 'cierre_caja' && (
              <>
                <div className="text-center font-bold mb-2">ARQUEO Y CIERRE DE CAJA</div>
                <div className="border-t border-dashed border-slate-300 my-2" />
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span>Base de Apertura:</span>
                    <span>{formatCurrency(data.montoApertura || 0)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>(+) Ventas Efectivo:</span>
                    <span>{formatCurrency(data.totalVentasEfectivo || 0)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>(+) Abonos Efectivo:</span>
                    <span>{formatCurrency(data.totalAbonosEfectivo || 0)}</span>
                  </div>
                  <div className="flex justify-between text-rose-700">
                    <span>(-) Gastos/Egresos:</span>
                    <span>{formatCurrency(data.totalEgresos || 0)}</span>
                  </div>
                  <div className="border-t border-dashed border-slate-400 my-1" />
                  <div className="flex justify-between font-bold">
                    <span>Total Esperado:</span>
                    <span>{formatCurrency(data.efectivoEsperado || 0)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Total Contado:</span>
                    <span>{formatCurrency(data.efectivoContado || 0)}</span>
                  </div>
                  <div className={`flex justify-between font-bold ${
                    (data.diferencia || 0) < 0 ? 'text-rose-600' : 'text-emerald-600'
                  }`}>
                    <span>Diferencia:</span>
                    <span>{formatCurrency(data.diferencia || 0)}</span>
                  </div>
                </div>
              </>
            )}

            {/* CUERPO: COMPROBANTE DE CAMBIO O DEVOLUCIÓN */}
            {data.tipo === 'ajuste_venta' && (
              <>
                <div className="text-center font-bold mb-2">
                  {data.ajusteTipo === 'cambio' ? 'COMPROBANTE DE CAMBIO' : 'COMPROBANTE DE DEVOLUCIÓN'}{' '}
                  {(data.numeroVenta || data.ventaId) && (
                    <span>{formatNumeroVenta(data.numeroVenta, data.ventaId)}</span>
                  )}
                </div>
                {data.clienteNombre && <p><strong>Cliente:</strong> {data.clienteNombre}</p>}
                {data.ajusteAutorizadoPor && (
                  <p className="text-[10px] text-slate-600">Autorizó: {data.ajusteAutorizadoPor}</p>
                )}

                <div className="border-t border-dashed border-slate-300 my-2" />

                {data.ajusteDevueltos && data.ajusteDevueltos.length > 0 && (
                  <div className="mb-2">
                    <p className="font-bold text-[10px] uppercase">Recibido del cliente:</p>
                    {data.ajusteDevueltos.map((line, i) => (
                      <p key={i} className="text-[11px]">• {line}</p>
                    ))}
                  </div>
                )}

                {data.ajusteEntregados && data.ajusteEntregados.length > 0 && (
                  <div className="mb-2">
                    <p className="font-bold text-[10px] uppercase">Entregado al cliente:</p>
                    {data.ajusteEntregados.map((line, i) => (
                      <p key={i} className="text-[11px]">• {line}</p>
                    ))}
                  </div>
                )}

                <div className="border-t border-dashed border-slate-400 my-2" />

                <div className="flex justify-between font-bold">
                  <span>
                    {(data.ajusteDiferencia || 0) > 0
                      ? 'Excedente pagado:'
                      : (data.ajusteDiferencia || 0) < 0
                        ? 'Valor devuelto:'
                        : 'Diferencia:'}
                  </span>
                  <span>
                    {(data.ajusteDiferencia || 0) === 0
                      ? '$0'
                      : formatCurrency(Math.abs(data.ajusteDiferencia || 0))}
                  </span>
                </div>
                {data.ajusteMetodo && data.ajusteMetodo !== 'ninguno' && (
                  <div className="flex justify-between text-[10px]">
                    <span>Método:</span>
                    <span className="uppercase">{data.ajusteMetodo}</span>
                  </div>
                )}
                {data.ajusteMotivo && (
                  <p className="text-[10px] mt-1.5 text-slate-600">Motivo: {data.ajusteMotivo}</p>
                )}
              </>
            )}

            <div className="border-t border-dashed border-slate-400 my-3" />

            {/* Pie de Página */}
            <div className="text-center text-[10px] text-slate-500">
              <p>{mensajePie}</p>
              <p className="mt-1">Impresora DigitalPOS {anchoMm}mm</p>
            </div>
          </div>
        </div>

        {/* Acciones del Modal (siempre visibles abajo) */}
        <div className="shrink-0 p-4 bg-white border-t border-slate-200 space-y-2.5 print:hidden">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={handlePrint}
              className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md shadow-blue-500/20 transition-colors"
            >
              <Printer className="w-4 h-4" />
              Imprimir en DigitalPOS
            </button>

            <a
              href={whatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md shadow-emerald-500/20 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              Enviar por WhatsApp
            </a>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 text-slate-700 font-bold text-xs transition-colors flex items-center justify-center gap-1.5"
          >
            <X className="w-4 h-4" />
            Cancelar / No imprimir
          </button>
        </div>

      </div>
    </div>
  );
};
