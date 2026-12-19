import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  isMissingWaiterRelayTableError,
  verifyDesktopDevice,
} from '@/lib/saas/waiter-session';

const syncSchema = z.object({
  action: z.literal('sync_catalog'),
  deviceId: z.string().min(8).max(128),
  deviceSecret: z.string().min(16).max(256),
  products: z.array(z.record(z.string(), z.unknown())).optional().default([]),
  tables: z.array(z.string()).optional().default([]),
  sections: z.array(z.string()).optional().default([]),
  tableSections: z.record(z.string(), z.string()).optional().default({}),
  waiters: z.array(z.record(z.string(), z.unknown())).optional().default([]),
  settings: z.record(z.string(), z.unknown()).optional().default({}),
  activeTables: z.array(z.record(z.string(), z.unknown())).optional().default([]),
});

const pollSchema = z.object({
  action: z.literal('poll'),
  deviceId: z.string().min(8).max(128),
  deviceSecret: z.string().min(16).max(256),
});

const updateStatusSchema = z.object({
  action: z.literal('update_status'),
  deviceId: z.string().min(8).max(128),
  deviceSecret: z.string().min(16).max(256),
  relayId: z.string().uuid(),
  status: z.enum(['accepted', 'rejected']),
  localOrderRef: z.string().max(120).optional().nullable(),
  tokenNumber: z.string().max(32).optional().nullable(),
  rejectionReason: z.string().max(240).optional().nullable(),
});

const clearSettledSchema = z.object({
  action: z.literal('clear_settled'),
  deviceId: z.string().min(8).max(128),
  deviceSecret: z.string().min(16).max(256),
  relayIds: z.array(z.string().uuid()).optional().default([]),
  localOrderRefs: z.array(z.string()).optional().default([]),
  tableNumber: z.string().max(40).optional().nullable(),
  staleBeforeDate: z.string().max(20).optional().nullable(),
});

const requestSchema = z.discriminatedUnion('action', [
  syncSchema,
  pollSchema,
  updateStatusSchema,
  clearSettledSchema,
]);

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid waiter relay request.' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const admin = createAdminClient();
    const deviceAuth = await verifyDesktopDevice(admin, input.deviceId, input.deviceSecret);
    if (!deviceAuth.ok) {
      return NextResponse.json({ error: deviceAuth.error }, { status: deviceAuth.status });
    }

    const { restaurant, terminal } = deviceAuth;
    const planEnabled = restaurant.plan_tier === 'pos_waiter_kds';

    if (!planEnabled) {
      return NextResponse.json({
        ok: true,
        planEnabled: false,
        planTier: restaurant.plan_tier,
        pendingOrders: [],
        activeRelayOrders: [],
      });
    }

    if (input.action === 'sync_catalog') {
      const { error } = await admin.from('waiter_catalog_snapshots').upsert(
        {
          restaurant_id: restaurant.id,
          restaurant_code: restaurant.code,
          products: input.products,
          tables: input.tables,
          sections: input.sections,
          table_sections: input.tableSections,
          waiters: input.waiters,
          settings: input.settings,
          active_tables: input.activeTables,
          synced_by_device_id: terminal.device_id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'restaurant_id' }
      );

      if (error) {
        if (isMissingWaiterRelayTableError(error)) {
          return NextResponse.json(
            { error: 'Migration 10 SQL (waiter_catalog_snapshots) is not run on Supabase yet.' },
            { status: 503 }
          );
        }
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      return NextResponse.json({ ok: true, planEnabled: true });
    }

    if (input.action === 'poll') {
      const { data: rows, error } = await admin
        .from('waiter_relay_orders')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .order('created_at', { ascending: true })
        .limit(100);

      if (error) {
        if (isMissingWaiterRelayTableError(error)) {
          return NextResponse.json({
            ok: true,
            planEnabled: true,
            migrationMissing: true,
            pendingOrders: [],
            activeRelayOrders: [],
          });
        }
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      const list = rows ?? [];
      return NextResponse.json({
        ok: true,
        planEnabled: true,
        pendingOrders: list.filter((row) => row.status === 'pending'),
        activeRelayOrders: list,
      });
    }

    if (input.action === 'update_status') {
      const { data, error } = await admin
        .from('waiter_relay_orders')
        .update({
          status: input.status,
          ...(input.localOrderRef !== undefined ? { local_order_ref: input.localOrderRef } : {}),
          ...(input.tokenNumber !== undefined ? { token_number: input.tokenNumber } : {}),
          ...(input.rejectionReason !== undefined
            ? { rejection_reason: input.rejectionReason }
            : {}),
        })
        .eq('id', input.relayId)
        .eq('restaurant_id', restaurant.id)
        .select('*')
        .maybeSingle();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true, order: data });
    }

    // clear_settled: Delete open relay orders from Supabase once the final bill settles on PC
    let deletedCount = 0;

    if (input.relayIds.length > 0) {
      const { data: delByIds } = await admin
        .from('waiter_relay_orders')
        .delete()
        .eq('restaurant_id', restaurant.id)
        .in('id', input.relayIds)
        .select('id');
      deletedCount += delByIds?.length ?? 0;
    }

    if (input.localOrderRefs.length > 0) {
      const { data: delByRefs } = await admin
        .from('waiter_relay_orders')
        .delete()
        .eq('restaurant_id', restaurant.id)
        .in('local_order_ref', input.localOrderRefs)
        .select('id');
      deletedCount += delByRefs?.length ?? 0;
    }

    if (input.tableNumber) {
      const { data: delByTable } = await admin
        .from('waiter_relay_orders')
        .delete()
        .eq('restaurant_id', restaurant.id)
        .eq('table_number', input.tableNumber)
        .neq('status', 'pending')
        .select('id');
      deletedCount += delByTable?.length ?? 0;
    }

    if (input.staleBeforeDate) {
      const { data: delStale } = await admin
        .from('waiter_relay_orders')
        .delete()
        .eq('restaurant_id', restaurant.id)
        .lt('order_date', input.staleBeforeDate)
        .select('id');
      deletedCount += delStale?.length ?? 0;
    }

    return NextResponse.json({ ok: true, deletedCount });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Waiter relay error' },
      { status: 500 }
    );
  }
}
