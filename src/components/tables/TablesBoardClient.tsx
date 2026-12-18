'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeftRight,
  Clock,
  Plus,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PosHeader } from '@/components/shared/PosHeader';
import type {
  DiningArea,
  DiningTable,
  Order,
  Outlet,
  Restaurant,
  RestaurantStaff,
} from '@/types/pos';

export function TablesBoardClient({
  restaurant,
  outlet,
  staff,
  initialAreas,
  initialTables,
  initialOrders,
  initialNowMs,
}: {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  initialAreas: DiningArea[];
  initialTables: DiningTable[];
  initialOrders: Order[];
  initialNowMs: number;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const curr = outlet.currency_symbol || '₹';

  const [areas] = useState<DiningArea[]>(initialAreas);
  const [tables, setTables] = useState<DiningTable[]>(initialTables);
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [areaFilter, setAreaFilter] = useState<'all' | number>('all');
  const [nowMs, setNowMs] = useState<number>(initialNowMs);

  const [transferFrom, setTransferFrom] = useState<DiningTable | null>(null);
  const [transferToId, setTransferToId] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Tick every 30s so occupancy durations stay fresh
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const reload = useCallback(async () => {
    const [{ data: t }, { data: o }] = await Promise.all([
      supabase
        .from('dining_tables')
        .select('*')
        .eq('outlet_id', outlet.id)
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      supabase
        .from('orders')
        .select('*')
        .eq('outlet_id', outlet.id)
        .in('status', ['open', 'kot_printed', 'billed'])
        .order('created_at', { ascending: false }),
    ]);
    if (t) setTables(t as DiningTable[]);
    if (o) setOrders(o as Order[]);
  }, [outlet.id, supabase]);

  useEffect(() => {
    const channel = supabase
      .channel(`tables-board-${outlet.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'dining_tables',
          filter: `outlet_id=eq.${outlet.id}`,
        },
        reload
      )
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

  const counts = useMemo(() => {
    return {
      vacant: tables.filter((t) => t.status === 'vacant').length,
      running: tables.filter((t) => t.status === 'running').length,
      printed: tables.filter((t) => t.status === 'printed').length,
    };
  }, [tables]);

  const visibleAreas = useMemo(() => {
    if (areaFilter === 'all') return areas;
    return areas.filter((a) => a.id === areaFilter);
  }, [areaFilter, areas]);

  function openTable(tableId: number) {
    if (staff.role === 'waiter') {
      router.push(`/waiter?tableId=${tableId}`);
    } else {
      router.push(`/pos?tableId=${tableId}`);
    }
  }

  async function handleTransfer() {
    if (!transferFrom || !transferToId) return;
    setBusy(true);
    setErr(null);
    try {
      const { error } = await supabase.rpc('transfer_dining_table', {
        p_from_table_id: transferFrom.id,
        p_to_table_id: Number(transferToId),
      });
      if (error) {
        setErr(error.message);
        return;
      }
      setTransferFrom(null);
      setTransferToId('');
      await reload();
    } finally {
      setBusy(false);
    }
  }

  const vacantTables = tables.filter((t) => t.status === 'vacant');

  return (
    <div className="min-h-screen bg-[#F5F6FA] flex flex-col">
      <PosHeader restaurant={restaurant} outlet={outlet} staff={staff} />

      <main className="max-w-7xl w-full mx-auto px-4 py-5 space-y-6">
        {/* Top Segmented Filter & Status Legend */}
        <div className="ios-card rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/70 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setAreaFilter('all')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold active:scale-[0.97] transition cursor-pointer ${
                areaFilter === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Areas
            </button>
            {areas.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAreaFilter(a.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap active:scale-[0.97] transition cursor-pointer ${
                  areaFilter === a.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {a.name}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold px-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100/90 text-slate-600 border border-slate-200/80 tabular-nums">
              <span className="w-2 h-2 rounded-full bg-slate-400" />
              Vacant ({counts.vacant})
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 tabular-nums">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              Running ({counts.running})
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80 tabular-nums">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Printed ({counts.printed})
            </span>
            <button
              type="button"
              onClick={reload}
              className="p-2 rounded-xl border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-600 active:scale-[0.95] transition cursor-pointer"
              title="Refresh tables"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Tables grouped by Area */}
        <div className="space-y-7">
          {visibleAreas.map((area) => {
            const areaTables = tables.filter((t) => t.area_id === area.id);
            if (areaTables.length === 0) return null;

            return (
              <section key={area.id} className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    {area.name}
                  </h2>
                  <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                    {areaTables.length} tables
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3.5">
                  {areaTables.map((tbl) => {
                    const order = orders.find((o) => o.id === tbl.current_order_id);
                    const mins = tbl.occupied_at
                      ? Math.max(
                          1,
                          Math.floor((nowMs - new Date(tbl.occupied_at).getTime()) / 60000)
                        )
                      : null;

                    const cardStyle =
                      tbl.status === 'running'
                        ? 'bg-gradient-to-br from-rose-50/90 to-white border border-rose-300/90 shadow-[0_10px_26px_-12px_rgba(225,29,72,0.28)] hover:border-rose-400'
                        : tbl.status === 'printed'
                        ? 'bg-gradient-to-br from-amber-50/90 to-white border border-amber-300/90 shadow-[0_10px_26px_-12px_rgba(217,119,6,0.24)] hover:border-amber-400'
                        : 'ios-card hover:border-slate-300 hover:shadow-md';

                    return (
                      <div
                        key={tbl.id}
                        className={`rounded-3xl p-4 flex flex-col justify-between min-h-[138px] active:scale-[0.98] transition ${cardStyle}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => openTable(tbl.id)}
                            className="text-left flex-1 cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5">
                              {tbl.status === 'running' && (
                                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                              )}
                              {tbl.status === 'printed' && (
                                <span className="w-2 h-2 rounded-full bg-amber-500" />
                              )}
                              <p className="text-lg font-bold tracking-tight text-slate-900">
                                {tbl.table_number}
                              </p>
                            </div>
                            <p className="text-[11px] font-medium text-slate-500 inline-flex items-center gap-1 mt-1">
                              <Users className="w-3 h-3 text-slate-400" /> {tbl.capacity} Seats
                            </p>
                          </button>

                          {tbl.status === 'running' && (
                            <button
                              type="button"
                              onClick={() => {
                                setTransferFrom(tbl);
                                setTransferToId('');
                                setErr(null);
                              }}
                              title="Shift / Transfer Table"
                              className="p-2 rounded-xl bg-white/90 hover:bg-white border border-rose-200/80 text-slate-700 shadow-2xs active:scale-95 transition cursor-pointer"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => openTable(tbl.id)}
                          className="mt-3 pt-2.5 border-t border-slate-900/[0.06] flex items-center justify-between text-xs w-full cursor-pointer"
                        >
                          {order ? (
                            <>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/85 border border-slate-200/70 text-[11px] font-semibold text-slate-600 tabular-nums">
                                <Clock className="w-3 h-3 text-slate-400" />
                                {mins ?? 1}m
                              </span>
                              <span className="text-sm font-extrabold tracking-tight text-rose-600 tabular-nums">
                                {curr}
                                {Number(order.grand_total).toFixed(0)}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="text-[11px] font-semibold text-slate-400">
                                Vacant
                              </span>
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-100 hover:bg-rose-50 text-[11px] font-bold text-slate-700">
                                <Plus className="w-3 h-3 text-rose-600" /> Order
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </main>

      {/* Transfer Table Modal */}
      {transferFrom && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900">
                  Transfer Table {transferFrom.table_number}
                </h3>
                <p className="text-[11px] text-slate-500">Shift active order and KOTs cleanly</p>
              </div>
              <button
                type="button"
                onClick={() => setTransferFrom(null)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {err && (
              <p className="text-xs font-medium text-rose-700 bg-rose-50 px-3 py-2 rounded-xl border border-rose-200">
                {err}
              </p>
            )}
            <div className="space-y-3 text-xs">
              <label className="block font-semibold text-slate-600">
                Move running order to vacant table:
              </label>
              <select
                value={transferToId}
                onChange={(e) => setTransferToId(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
              >
                <option value="">Select destination table...</option>
                {vacantTables.map((vt) => (
                  <option key={vt.id} value={vt.id}>
                    {vt.table_number} ({vt.capacity} seats)
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!transferToId || busy}
                onClick={handleTransfer}
                className="w-full bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white font-semibold py-2.5 rounded-2xl shadow-sm shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Transferring...' : 'Confirm Table Transfer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
