'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  ChefHat,
  Clock,
  Flame,
  History,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PosHeader } from '@/components/shared/PosHeader';
import { PwaInstallBanner } from '@/components/shared/PwaInstallBanner';
import type {
  KitchenStation,
  Kot,
  KotItem,
  KotStatus,
  Outlet,
  Restaurant,
  RestaurantStaff,
} from '@/types/pos';

type KotWithItems = Kot & { items: KotItem[] };

function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // Browser blocked audio before first user gesture
  }
}

export function KdsBoardClient({
  restaurant,
  outlet,
  staff,
  stations,
  initialKots,
  initialKotItems,
  initialNowMs,
}: {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  stations: KitchenStation[];
  initialKots: Kot[];
  initialKotItems: KotItem[];
  initialNowMs: number;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [kots, setKots] = useState<Kot[]>(initialKots);
  const [kotItems, setKotItems] = useState<KotItem[]>(initialKotItems);
  const [stationFilter, setStationFilter] = useState<'all' | number>('all');
  const [viewMode, setViewMode] = useState<'active' | 'completed'>('active');
  const [soundOn, setSoundOn] = useState(true);
  const [nowMs, setNowMs] = useState<number>(initialNowMs);
  const [busyKotId, setBusyKotId] = useState<number | null>(null);
  const prevCountRef = useRef(
    initialKots.filter((k) => k.status === 'pending').length
  );

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 10000);
    return () => clearInterval(id);
  }, []);

  const reloadKds = useCallback(async () => {
    const { data: kotsData } = await supabase
      .from('kots')
      .select('*')
      .eq('outlet_id', outlet.id)
      .order('created_at', { ascending: true })
      .limit(120);

    if (kotsData && kotsData.length > 0) {
      const ids = kotsData.map((k) => k.id);
      const { data: itemsData } = await supabase
        .from('kot_items')
        .select('*')
        .in('kot_id', ids)
        .order('id', { ascending: true });

      const pendingNow = (kotsData as Kot[]).filter((k) => k.status === 'pending').length;
      if (soundOn && pendingNow > prevCountRef.current) {
        playChime();
      }
      prevCountRef.current = pendingNow;

      setKots(kotsData as Kot[]);
      if (itemsData) setKotItems(itemsData as KotItem[]);
    } else {
      setKots([]);
      setKotItems([]);
    }
  }, [outlet.id, soundOn, supabase]);

  useEffect(() => {
    const channel = supabase
      .channel(`kds-live-${outlet.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'kots',
          filter: `outlet_id=eq.${outlet.id}`,
        },
        reloadKds
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'kot_items',
          filter: `restaurant_id=eq.${restaurant.id}`,
        },
        reloadKds
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [outlet.id, reloadKds, restaurant.id, supabase]);

  const mergedKots: KotWithItems[] = useMemo(() => {
    return kots
      .filter((k) => {
        if (stationFilter !== 'all' && k.station_id !== stationFilter) return false;
        if (viewMode === 'active') {
          return k.status === 'pending' || k.status === 'preparing' || k.status === 'ready';
        }
        return k.status === 'served' || k.status === 'cancelled';
      })
      .map((k) => ({
        ...k,
        items: kotItems.filter((ki) => ki.kot_id === k.id && ki.status !== 'cancelled'),
      }));
  }, [kotItems, kots, stationFilter, viewMode]);

  async function updateKot(kotId: number, nextStatus: KotStatus) {
    setBusyKotId(kotId);
    try {
      await supabase.rpc('update_kot_status', {
        p_kot_id: kotId,
        p_status: nextStatus,
      });
      await reloadKds();
    } finally {
      setBusyKotId(null);
    }
  }

  async function toggleItemDone(item: KotItem) {
    const next: KotStatus = item.status === 'ready' ? 'preparing' : 'ready';
    await supabase.from('kot_items').update({ status: next }).eq('id', item.id);
    await reloadKds();
  }

  const activeTotal = kots.filter((k) =>
    ['pending', 'preparing', 'ready'].includes(k.status)
  ).length;

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col">
      <PwaInstallBanner roleLabel="Dominal KDS Kitchen App" />
      <PosHeader restaurant={restaurant} outlet={outlet} staff={staff} />

      {/* KDS Station & Control Strip */}
      <div className="ios-glass-dark border-b border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-white/[0.06] p-1 rounded-2xl border border-white/[0.08] overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setStationFilter('all')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold active:scale-[0.97] transition cursor-pointer ${
              stationFilter === 'all'
                ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            All Stations ({activeTotal})
          </button>
          {stations.map((s) => {
            const count = kots.filter(
              (k) =>
                k.station_id === s.id &&
                ['pending', 'preparing', 'ready'].includes(k.status)
            ).length;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStationFilter(s.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap active:scale-[0.97] transition cursor-pointer ${
                  stationFilter === s.id
                    ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {s.name} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setViewMode((v) => (v === 'active' ? 'completed' : 'active'))
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border active:scale-[0.97] transition cursor-pointer ${
              viewMode === 'completed'
                ? 'bg-amber-400 text-slate-950 border-amber-300'
                : 'bg-white/[0.06] text-slate-200 border-white/10 hover:bg-white/10'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {viewMode === 'active' ? 'Recall Completed' : 'Back to Active KDS'}
          </button>
          <button
            type="button"
            onClick={() => setSoundOn((s) => !s)}
            className="p-2 rounded-xl bg-white/[0.06] border border-white/10 text-slate-200 hover:bg-white/10 active:scale-95 transition cursor-pointer"
            title={soundOn ? 'Mute new KOT chime' : 'Enable new KOT chime'}
          >
            {soundOn ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>
          <button
            type="button"
            onClick={reloadKds}
            className="p-2 rounded-xl bg-white/[0.06] border border-white/10 text-slate-200 hover:bg-white/10 active:scale-95 transition cursor-pointer"
            title="Refresh Kitchen Monitor"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KDS Ticket Cards Grid */}
      <main className="flex-1 p-4 sm:p-5">
        {mergedKots.length === 0 ? (
          <div className="h-[60vh] flex flex-col items-center justify-center text-slate-400 space-y-3">
            <div className="w-16 h-16 rounded-3xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center">
              <ChefHat className="w-8 h-8 text-slate-500" />
            </div>
            <p className="text-sm font-semibold text-slate-300">
              {viewMode === 'active'
                ? 'Kitchen Clear — Waiting for Incoming KOTs'
                : 'No completed KOTs to recall'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-start">
            {mergedKots.map((kot) => {
              const elapsedMin = Math.max(
                0,
                Math.floor((nowMs - new Date(kot.created_at).getTime()) / 60000)
              );

              const headerColor =
                kot.status === 'ready'
                  ? 'bg-gradient-to-r from-emerald-600 to-emerald-500'
                  : elapsedMin >= 15
                  ? 'bg-gradient-to-r from-rose-600 to-red-600'
                  : elapsedMin >= 8
                  ? 'bg-gradient-to-r from-amber-600 to-amber-500'
                  : kot.status === 'preparing'
                  ? 'bg-gradient-to-r from-indigo-600 to-blue-600'
                  : 'bg-slate-800';

              const borderColor =
                kot.status === 'ready'
                  ? 'border-emerald-500/50 shadow-emerald-500/10'
                  : elapsedMin >= 15
                  ? 'border-rose-500/60 shadow-rose-500/15'
                  : elapsedMin >= 8
                  ? 'border-amber-500/50 shadow-amber-500/10'
                  : 'border-white/10';

              return (
                <div
                  key={kot.id}
                  className={`bg-[#111827] rounded-3xl border ${borderColor} overflow-hidden shadow-2xl flex flex-col`}
                >
                  {/* Ticket Header */}
                  <div className={`${headerColor} px-4 py-3 flex items-center justify-between text-white`}>
                    <div>
                      <p className="text-sm font-bold tracking-tight">
                        KOT #{kot.kot_number} ·{' '}
                        {kot.table_label
                          ? `Table ${kot.table_label}`
                          : kot.order_type.replace('_', ' ').toUpperCase()}
                      </p>
                      <p className="text-[11px] opacity-90 font-medium">
                        {kot.station_name}
                        {kot.waiter_name ? ` · ${kot.waiter_name}` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="inline-flex items-center gap-1 text-xs font-bold bg-black/30 backdrop-blur-sm px-2.5 py-0.5 rounded-full tabular-nums">
                        <Clock className="w-3 h-3" />
                        {elapsedMin}m
                      </span>
                      <p className="text-[10px] uppercase tracking-wider font-bold mt-1 opacity-90">
                        {kot.status}
                      </p>
                    </div>
                  </div>

                  {/* Ticket Dish Items */}
                  <div className="p-3.5 divide-y divide-white/[0.07] flex-1">
                    {kot.items.map((item) => {
                      const done = item.status === 'ready' || item.status === 'served';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleItemDone(item)}
                          className={`w-full text-left py-2.5 flex items-start justify-between gap-2 cursor-pointer transition ${
                            done ? 'opacity-45 line-through' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white">
                              {item.item_name}
                              {item.variant_name ? ` (${item.variant_name})` : ''}
                            </p>
                            {item.addons_summary && (
                              <p className="text-[11px] text-sky-300 mt-0.5">+ {item.addons_summary}</p>
                            )}
                            {item.notes && (
                              <p className="inline-block text-[11px] font-semibold text-amber-300 bg-amber-500/15 border border-amber-400/20 px-2 py-0.5 rounded-lg mt-1">
                                NOTE: {item.notes}
                              </p>
                            )}
                          </div>
                          <span className="text-base font-extrabold text-amber-400 tabular-nums shrink-0">
                            x{item.quantity}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Ticket Action Footer */}
                  <div className="p-3 bg-white/[0.03] border-t border-white/[0.07] flex gap-2">
                    {kot.status === 'pending' && (
                      <button
                        type="button"
                        disabled={busyKotId === kot.id}
                        onClick={() => updateKot(kot.id, 'preparing')}
                        className="flex-1 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-semibold py-2.5 rounded-2xl inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer"
                      >
                        <Flame className="w-4 h-4" />
                        Start Preparing
                      </button>
                    )}
                    {kot.status === 'preparing' && (
                      <button
                        type="button"
                        disabled={busyKotId === kot.id}
                        onClick={() => updateKot(kot.id, 'ready')}
                        className="flex-1 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white text-xs font-semibold py-2.5 rounded-2xl inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer"
                      >
                        <CheckCheck className="w-4 h-4" />
                        Mark Ready
                      </button>
                    )}
                    {kot.status === 'ready' && (
                      <button
                        type="button"
                        disabled={busyKotId === kot.id}
                        onClick={() => updateKot(kot.id, 'served')}
                        className="flex-1 bg-white/10 hover:bg-white/15 border border-white/10 text-white text-xs font-semibold py-2.5 rounded-2xl active:scale-[0.98] transition cursor-pointer"
                      >
                        Bump / Served
                      </button>
                    )}
                    {kot.status === 'served' && (
                      <button
                        type="button"
                        disabled={busyKotId === kot.id}
                        onClick={() => updateKot(kot.id, 'preparing')}
                        className="flex-1 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold py-2.5 rounded-2xl active:scale-[0.98] transition cursor-pointer"
                      >
                        Recall to Kitchen
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
