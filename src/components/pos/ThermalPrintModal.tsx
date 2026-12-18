'use client';

import { Printer, X } from 'lucide-react';
import type { Kot, KotItem, Order, OrderItem, Outlet, Restaurant } from '@/types/pos';

export type PrintPayload =
  | {
      kind: 'bill';
      order: Order;
      items: OrderItem[];
      tableLabel?: string | null;
      paymentMethod?: string;
    }
  | {
      kind: 'kot';
      kots: Array<Kot & { items: KotItem[] }>;
    };

export function ThermalPrintModal({
  payload,
  restaurant,
  outlet,
  onClose,
}: {
  payload: PrintPayload | null;
  restaurant: Restaurant;
  outlet: Outlet;
  onClose: () => void;
}) {
  if (!payload) return null;

  const curr = outlet.currency_symbol || '₹';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between no-print">
          <div>
            <h3 className="font-bold text-sm text-slate-900 tracking-tight">
              {payload.kind === 'bill' ? '80mm Tax Invoice Preview' : '80mm Kitchen Order Ticket (KOT)'}
            </h3>
            <p className="text-[11px] text-slate-500">
              Formatted for standard 80mm thermal POS printers
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-xs font-semibold px-3.5 py-2 rounded-xl shadow-sm shadow-rose-500/20 active:scale-[0.97] transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto bg-slate-100/80 flex justify-center">
          <div className="thermal-print-area bg-white text-black w-[302px] p-4 shadow-sm border border-slate-300 font-mono text-[11px] leading-snug">
            {payload.kind === 'bill' ? (
              <div>
                <div className="text-center border-b border-dashed border-black pb-2 mb-2">
                  <p className="font-bold text-sm uppercase">{restaurant.name}</p>
                  <p className="text-[10px]">{outlet.name}</p>
                  {outlet.address && <p className="text-[10px]">{outlet.address}</p>}
                  {outlet.city && <p className="text-[10px]">{outlet.city}</p>}
                  {outlet.phone && <p className="text-[10px]">Ph: {outlet.phone}</p>}
                  {outlet.gstin && <p className="text-[10px]">GSTIN: {outlet.gstin}</p>}
                  {outlet.fssai_no && <p className="text-[10px]">FSSAI: {outlet.fssai_no}</p>}
                </div>

                <div className="border-b border-dashed border-black pb-2 mb-2 space-y-0.5 text-[10px]">
                  <div className="flex justify-between">
                    <span>Bill No: {payload.order.invoice_number ?? payload.order.order_number}</span>
                    <span>{payload.order.order_type.replace('_', ' ').toUpperCase()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Date: {new Date(payload.order.created_at).toLocaleDateString('en-IN')}</span>
                    <span>
                      Time:{' '}
                      {new Date(payload.order.created_at).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  {payload.tableLabel && (
                    <div className="flex justify-between">
                      <span>Table: {payload.tableLabel}</span>
                      <span>Pax: {payload.order.pax}</span>
                    </div>
                  )}
                  {payload.order.customer_name && (
                    <p>
                      Guest: {payload.order.customer_name}{' '}
                      {payload.order.customer_phone ? `(${payload.order.customer_phone})` : ''}
                    </p>
                  )}
                </div>

                <table className="w-full text-[10px] border-b border-dashed border-black pb-2 mb-2">
                  <thead>
                    <tr className="border-b border-dashed border-black text-left">
                      <th className="py-1">Item</th>
                      <th className="py-1 text-center">Qty</th>
                      <th className="py-1 text-right">Rate</th>
                      <th className="py-1 text-right">Amt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payload.items
                      .filter((i) => !i.is_cancelled)
                      .map((item) => (
                        <tr key={item.id}>
                          <td className="py-1 pr-1">
                            <div>
                              {item.item_name}
                              {item.variant_name ? ` (${item.variant_name})` : ''}
                            </div>
                            {item.addons_json?.length > 0 && (
                              <div className="text-[9px] text-neutral-700">
                                + {item.addons_json.map((a) => a.name).join(', ')}
                              </div>
                            )}
                          </td>
                          <td className="py-1 text-center align-top">{item.quantity}</td>
                          <td className="py-1 text-right align-top">
                            {(Number(item.unit_price) + Number(item.addons_total)).toFixed(0)}
                          </td>
                          <td className="py-1 text-right align-top">
                            {Number(item.line_total).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>

                <div className="space-y-0.5 text-[10px] border-b border-dashed border-black pb-2 mb-2">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>
                      {curr}
                      {Number(payload.order.subtotal).toFixed(2)}
                    </span>
                  </div>
                  {Number(payload.order.discount_amount) > 0 && (
                    <div className="flex justify-between">
                      <span>Discount</span>
                      <span>
                        -{curr}
                        {Number(payload.order.discount_amount).toFixed(2)}
                      </span>
                    </div>
                  )}
                  {Number(payload.order.packaging_charge) > 0 && (
                    <div className="flex justify-between">
                      <span>Packaging</span>
                      <span>
                        {curr}
                        {Number(payload.order.packaging_charge).toFixed(2)}
                      </span>
                    </div>
                  )}
                  {Number(payload.order.service_charge) > 0 && (
                    <div className="flex justify-between">
                      <span>Service Charge</span>
                      <span>
                        {curr}
                        {Number(payload.order.service_charge).toFixed(2)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>CGST</span>
                    <span>
                      {curr}
                      {Number(payload.order.cgst_amount).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>SGST</span>
                    <span>
                      {curr}
                      {Number(payload.order.sgst_amount).toFixed(2)}
                    </span>
                  </div>
                  {Number(payload.order.round_off) !== 0 && (
                    <div className="flex justify-between">
                      <span>Round Off</span>
                      <span>{Number(payload.order.round_off).toFixed(2)}</span>
                    </div>
                  )}
                </div>

                <div className="flex justify-between font-bold text-sm border-b border-dashed border-black pb-2 mb-2">
                  <span>GRAND TOTAL</span>
                  <span>
                    {curr}
                    {Number(payload.order.grand_total).toFixed(2)}
                  </span>
                </div>

                {payload.paymentMethod && (
                  <p className="text-center text-[10px] font-bold mb-2">
                    PAID VIA: {payload.paymentMethod.toUpperCase()}
                  </p>
                )}

                <p className="text-center text-[10px]">{outlet.receipt_footer}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {payload.kots.map((kot, idx) => (
                  <div
                    key={kot.id}
                    className={idx > 0 ? 'pt-4 border-t-2 border-dashed border-black' : ''}
                  >
                    <div className="text-center border-b border-dashed border-black pb-1.5 mb-2">
                      <p className="font-bold text-xs uppercase">KITCHEN ORDER TICKET</p>
                      <p className="font-bold text-base">KOT #{kot.kot_number}</p>
                      <p className="font-bold text-xs">Station: {kot.station_name}</p>
                    </div>
                    <div className="flex justify-between text-[10px] border-b border-dashed border-black pb-1.5 mb-2">
                      <span>
                        {kot.table_label
                          ? `Table: ${kot.table_label}`
                          : kot.order_type.replace('_', ' ').toUpperCase()}
                      </span>
                      <span>
                        {new Date(kot.created_at).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    {kot.waiter_name && (
                      <p className="text-[10px] mb-1.5">Captain: {kot.waiter_name}</p>
                    )}
                    <table className="w-full text-[11px]">
                      <thead>
                        <tr className="border-b border-dashed border-black text-left">
                          <th className="py-1">Item</th>
                          <th className="py-1 text-right">Qty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {kot.items.map((item) => (
                          <tr key={item.id} className="border-b border-dotted border-neutral-400">
                            <td className="py-1.5 pr-2">
                              <div className="font-bold">
                                {item.item_name}
                                {item.variant_name ? ` (${item.variant_name})` : ''}
                              </div>
                              {item.addons_summary && (
                                <div className="text-[9px]">+ {item.addons_summary}</div>
                              )}
                              {item.notes && (
                                <div className="text-[10px] font-bold">NOTE: {item.notes}</div>
                              )}
                            </td>
                            <td className="py-1.5 text-right font-bold text-sm align-top">
                              x{item.quantity}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
