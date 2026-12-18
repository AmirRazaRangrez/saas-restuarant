'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Printer, RefreshCw, Search, ExternalLink } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PosHeader } from '@/components/shared/PosHeader';
import {
  ThermalPrintModal,
  type PrintPayload,
} from '@/components/pos/ThermalPrintModal';
import type {
  DiningTable,
  Order,
  OrderItem,
  OrderStatus,
  Outlet,
  Restaurant,
  RestaurantStaff,
} from '@/types/pos';

export function LiveOrdersClient({
  restaurant,
  outlet,
  staff,
  initialOrders,
  tables,
}: {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  initialOrders: Order[];
  tables: DiningTable[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const curr = outlet.currency_symbol || '₹';

  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [statusFilter, setStatusFilter] = useState<'active' | 'settled' | 'cancelled' | 'all'>('active');
  const [query, setQuery] = useState('');
  const [printPayload, setPrintPayload] = useState<PrintPayload | null>(null);

  const reload = useCallback(async () => {
    const { data } = await supabase
      .from('orders')
      .select('*')
      .eq('outlet_id', outlet.id)
      .order('created_at', { ascending: false })
      .limit(120);
    if (data) setOrders(data as Order[]);
  }, [outlet.id, supabase]);

  useEffect(() => {
    const channel = supabase
      .channel(`orders-list-${outlet.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `outlet_id=eq.${outlet.id}`,
        },
        reload
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [outlet.id, reload, supabase]);

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (statusFilter === 'active') {
        if (!['open', 'kot_printed', 'billed', 'hold'].includes(o.status)) return false;
      } else if (statusFilter !== 'all' && o.status !== statusFilter) {
        return false;
      }
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        o.order_number.toLowerCase().includes(q) ||
        (o.invoice_number ?? '').toLowerCase().includes(q) ||
        (o.customer_name ?? '').toLowerCase().includes(q) ||
        (o.customer_phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [orders, query, statusFilter]);

  async function openReprint(order: Order) {
    const { data: items } = await supabase
      .from('order_items')
      .select('*')
      .eq('order_id', order.id)
      .eq('is_cancelled', false)
      .order('id', { ascending: true });
    const tbl = tables.find((t) => t.id === order.table_id);
    setPrintPayload({
      kind: 'bill',
      order,
      items: (items as OrderItem[]) ?? [],
      tableLabel: tbl?.table_number ?? null,
    });
  }

  const badgeClass = (status: OrderStatus) => {
    if (status === 'settled') return 'bg-emerald-50 text-emerald-700 border border-emerald-200/80';
    if (status === 'cancelled') return 'bg-rose-50 text-rose-700 border border-rose-200/80';
    if (status === 'billed') return 'bg-amber-50 text-amber-800 border border-amber-200/80';
    if (status === 'hold') return 'bg-slate-100 text-slate-700 border border-slate-200/80';
    return 'bg-indigo-50 text-indigo-700 border border-indigo-200/80';
  };

  return (
    <div className="min-h-screen bg-[#F5F6FA] flex flex-col">
      <PosHeader restaurant={restaurant} outlet={outlet} staff={staff} />

      <main className="max-w-7xl w-full mx-auto px-4 py-5 space-y-4">
        <div className="ios-card rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/70">
            {(
              [
                { id: 'active', label: 'Running & Hold' },
                { id: 'settled', label: 'Settled Bills' },
                { id: 'cancelled', label: 'Cancelled' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold active:scale-[0.97] transition cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search order #, invoice #, guest..."
                className="pl-8 pr-3 py-2 rounded-xl bg-slate-100/85 hover:bg-slate-100 focus:bg-white border border-transparent focus:border-rose-300 text-xs w-64 focus:outline-none focus:ring-2 focus:ring-rose-500/15 transition"
              />
            </div>
            <button
              type="button"
              onClick={reload}
              className="p-2 rounded-xl border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-600 active:scale-[0.95] transition cursor-pointer"
              title="Refresh orders"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="ios-card rounded-3xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3.5 px-5">Order / Invoice</th>
                  <th className="py-3.5 px-4">Type / Table</th>
                  <th className="py-3.5 px-4">Guest</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Grand Total</th>
                  <th className="py-3.5 px-4">Time</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-500">
                      No orders found in this filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((ord) => {
                    const tbl = tables.find((t) => t.id === ord.table_id);
                    const isOpen = ['open', 'kot_printed', 'billed', 'hold'].includes(ord.status);
                    return (
                      <tr key={ord.id} className="hover:bg-slate-50/75 transition">
                        <td className="py-3.5 px-5">
                          <p className="font-bold text-slate-900">{ord.order_number}</p>
                          {ord.invoice_number && (
                            <p className="text-[11px] font-mono text-emerald-600 font-medium">
                              {ord.invoice_number}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-700">
                          {tbl ? `Table ${tbl.table_number}` : ord.order_type.replace('_', ' ').toUpperCase()}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-slate-800">{ord.customer_name || 'Walk-in'}</p>
                          {ord.customer_phone && (
                            <p className="text-[11px] text-slate-400">{ord.customer_phone}</p>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${badgeClass(
                              ord.status
                            )}`}
                          >
                            {ord.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-bold text-slate-900 tabular-nums">
                          {curr}
                          {Number(ord.grand_total).toFixed(2)}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 tabular-nums">
                          {new Date(ord.created_at).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openReprint(ord)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200/90 bg-white hover:bg-slate-50 font-semibold text-slate-700 active:scale-[0.97] transition cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Receipt
                            </button>
                            {isOpen && (
                              <Link
                                href={`/pos?orderId=${ord.id}`}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white font-semibold shadow-xs active:scale-[0.97] transition"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Open POS
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      <ThermalPrintModal
        payload={printPayload}
        restaurant={restaurant}
        outlet={outlet}
        onClose={() => setPrintPayload(null)}
      />
    </div>
  );
}
