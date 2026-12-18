'use client';

import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { PosHeader } from '@/components/shared/PosHeader';
import type {
  Order,
  OrderItem,
  Outlet,
  Payment,
  Restaurant,
  RestaurantStaff,
} from '@/types/pos';

export function ReportsClient({
  restaurant,
  outlet,
  staff,
  settledOrders,
  payments,
  orderItems,
  initialNowMs,
}: {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  settledOrders: Order[];
  payments: Payment[];
  orderItems: OrderItem[];
  initialNowMs: number;
}) {
  const curr = outlet.currency_symbol || '₹';
  const [range, setRange] = useState<'today' | '7d' | '30d' | 'all'>('today');

  const filteredOrders = useMemo(() => {
    const now = new Date(initialNowMs);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const cutoff =
      range === 'today'
        ? startOfToday
        : range === '7d'
        ? initialNowMs - 7 * 86400000
        : range === '30d'
        ? initialNowMs - 30 * 86400000
        : 0;

    return settledOrders.filter((o) => {
      const ts = new Date(o.settled_at ?? o.created_at).getTime();
      return ts >= cutoff;
    });
  }, [initialNowMs, range, settledOrders]);

  const orderIdSet = useMemo(() => new Set(filteredOrders.map((o) => o.id)), [filteredOrders]);

  const summary = useMemo(() => {
    const netSales = filteredOrders.reduce((s, o) => s + Number(o.grand_total), 0);
    const totalTax = filteredOrders.reduce(
      (s, o) => s + Number(o.cgst_amount) + Number(o.sgst_amount),
      0
    );
    const totalDiscount = filteredOrders.reduce((s, o) => s + Number(o.discount_amount), 0);
    const avgBill = filteredOrders.length > 0 ? netSales / filteredOrders.length : 0;

    const paymentBuckets: Record<string, number> = {
      cash: 0,
      upi: 0,
      card: 0,
      split: 0,
      due: 0,
    };
    payments
      .filter((p) => orderIdSet.has(p.order_id))
      .forEach((p) => {
        if (p.method === 'split' && p.split_details_json?.length) {
          p.split_details_json.forEach((s) => {
            paymentBuckets[s.method] = (paymentBuckets[s.method] ?? 0) + Number(s.amount);
          });
        } else {
          paymentBuckets[p.method] = (paymentBuckets[p.method] ?? 0) + Number(p.amount);
        }
      });

    const typeBuckets = { dine_in: 0, takeaway: 0, delivery: 0 };
    filteredOrders.forEach((o) => {
      typeBuckets[o.order_type] += Number(o.grand_total);
    });

    const itemMap = new Map<string, { name: string; qty: number; revenue: number }>();
    orderItems
      .filter((i) => orderIdSet.has(i.order_id) && !i.is_cancelled)
      .forEach((i) => {
        const key = i.variant_name ? `${i.item_name} (${i.variant_name})` : i.item_name;
        const cur = itemMap.get(key) ?? { name: key, qty: 0, revenue: 0 };
        cur.qty += i.quantity;
        cur.revenue += Number(i.line_total);
        itemMap.set(key, cur);
      });

    const topItems = Array.from(itemMap.values()).sort((a, b) => b.revenue - a.revenue);

    return {
      netSales,
      totalTax,
      totalDiscount,
      avgBill,
      paymentBuckets,
      typeBuckets,
      topItems,
    };
  }, [filteredOrders, orderIdSet, orderItems, payments]);

  function exportCsv() {
    const header = ['Invoice No', 'Order Type', 'Date', 'Subtotal', 'Discount', 'CGST', 'SGST', 'Grand Total'];
    const rows = filteredOrders.map((o) => [
      o.invoice_number ?? o.order_number,
      o.order_type,
      new Date(o.settled_at ?? o.created_at).toISOString(),
      o.subtotal,
      o.discount_amount,
      o.cgst_amount,
      o.sgst_amount,
      o.grand_total,
    ]);
    const csv = [header, ...rows].map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${restaurant.slug}-sales-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-[#F5F6FA] flex flex-col">
      <PosHeader restaurant={restaurant} outlet={outlet} staff={staff} />

      <main className="max-w-7xl w-full mx-auto px-4 py-5 space-y-5">
        <div className="ios-card rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/70">
            {(
              [
                { id: 'today', label: 'Today (Day End)' },
                { id: '7d', label: 'Last 7 Days' },
                { id: '30d', label: 'Last 30 Days' },
                { id: 'all', label: 'All Time' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold active:scale-[0.97] transition cursor-pointer ${
                  range === r.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold active:scale-[0.97] transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div className="ios-card rounded-3xl p-4 sm:p-5 bg-gradient-to-br from-rose-50/50 to-white border-rose-200/80">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">Net Sales</p>
            <p className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 mt-1.5 tabular-nums">
              {curr}
              {summary.netSales.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </p>
          </div>
          <div className="ios-card rounded-3xl p-4 sm:p-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Settled Bills
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 mt-1.5 tabular-nums">
              {filteredOrders.length}
            </p>
          </div>
          <div className="ios-card rounded-3xl p-4 sm:p-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Avg Bill Value
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 mt-1.5 tabular-nums">
              {curr}
              {summary.avgBill.toFixed(0)}
            </p>
          </div>
          <div className="ios-card rounded-3xl p-4 sm:p-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              GST Collected
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 mt-1.5 tabular-nums">
              {curr}
              {summary.totalTax.toFixed(2)}
            </p>
          </div>
          <div className="ios-card rounded-3xl p-4 sm:p-5 bg-gradient-to-br from-emerald-50/50 to-white border-emerald-200/80">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Total Discounts
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold tracking-tight text-emerald-600 mt-1.5 tabular-nums">
              {curr}
              {summary.totalDiscount.toFixed(2)}
            </p>
          </div>
        </div>

        {/* Payment & Order Type Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="ios-card rounded-3xl p-5 space-y-3 text-xs">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Payment Mode Summary
            </h2>
            <div className="divide-y divide-slate-100">
              {Object.entries(summary.paymentBuckets).map(([method, amt]) => (
                <div key={method} className="py-2.5 flex justify-between font-semibold">
                  <span className="uppercase text-slate-600">{method}</span>
                  <span className="text-slate-900 tabular-nums font-bold">
                    {curr}
                    {amt.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="ios-card rounded-3xl p-5 space-y-3 text-xs">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Order Channel Summary
            </h2>
            <div className="divide-y divide-slate-100">
              <div className="py-2.5 flex justify-between font-semibold">
                <span className="text-slate-600">Dine In</span>
                <span className="tabular-nums font-bold text-slate-900">
                  {curr}
                  {summary.typeBuckets.dine_in.toFixed(2)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between font-semibold">
                <span className="text-slate-600">Pick Up / Takeaway</span>
                <span className="tabular-nums font-bold text-slate-900">
                  {curr}
                  {summary.typeBuckets.takeaway.toFixed(2)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between font-semibold">
                <span className="text-slate-600">Delivery</span>
                <span className="tabular-nums font-bold text-slate-900">
                  {curr}
                  {summary.typeBuckets.delivery.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Item-wise Sales Table */}
        <div className="ios-card rounded-3xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Item-Wise Sales Performance
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-5">Item Name</th>
                  <th className="py-3 px-4 text-right">Qty Sold</th>
                  <th className="py-3 px-5 text-right">Gross Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.topItems.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-10 text-center text-slate-500">
                      No settled items in the selected period.
                    </td>
                  </tr>
                ) : (
                  summary.topItems.map((row) => (
                    <tr key={row.name} className="hover:bg-slate-50/75 transition">
                      <td className="py-3 px-5 font-semibold text-slate-900">{row.name}</td>
                      <td className="py-3 px-4 text-right font-bold tabular-nums">{row.qty}</td>
                      <td className="py-3 px-5 text-right font-bold text-rose-600 tabular-nums">
                        {curr}
                        {row.revenue.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}
