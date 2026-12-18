import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const createStaffSchema = z.object({
  restaurantId: z.number().int().positive(),
  outletId: z.number().int().positive(),
  fullName: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(6).max(72),
  phone: z.string().max(20).optional().or(z.literal('')),
  role: z.enum(['manager', 'cashier', 'waiter', 'kitchen']),
  pinCode: z.string().min(4).max(8).default('1234'),
});

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const parsed = createStaffSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid input' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const admin = createAdminClient();

    // Verify caller is platform admin OR active owner/manager of this restaurant
    const [{ data: adminRow }, { data: callerStaff }, { data: restaurant }] =
      await Promise.all([
        admin
          .from('platform_admins')
          .select('user_id')
          .eq('user_id', user.id)
          .maybeSingle(),
        admin
          .from('restaurant_staff')
          .select('role, is_active')
          .eq('restaurant_id', input.restaurantId)
          .eq('user_id', user.id)
          .maybeSingle(),
        admin
          .from('restaurants')
          .select('plan_tier, subscription_status')
          .eq('id', input.restaurantId)
          .single(),
      ]);

    const isAdmin = Boolean(adminRow);
    const isManagerOrOwner =
      callerStaff?.is_active &&
      (callerStaff.role === 'owner' || callerStaff.role === 'manager');

    if (!isAdmin && !isManagerOrOwner) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (!restaurant) {
      return NextResponse.json({ error: 'Restaurant not found' }, { status: 404 });
    }

    if (!isAdmin && restaurant.subscription_status !== 'active' && restaurant.subscription_status !== 'trial') {
      return NextResponse.json(
        { error: 'Subscription is suspended' },
        { status: 403 }
      );
    }

    if (
      (input.role === 'waiter' || input.role === 'kitchen') &&
      restaurant.plan_tier !== 'pos_waiter_kds'
    ) {
      return NextResponse.json(
        { error: 'Waiter and Kitchen accounts require Plan 2 (POS + Waiter + KDS)' },
        { status: 403 }
      );
    }

    const { data: createdUser, error: userCreateErr } =
      await admin.auth.admin.createUser({
        email: input.email.trim().toLowerCase(),
        password: input.password,
        email_confirm: true,
        app_metadata: { role: input.role, restaurant_id: input.restaurantId },
      });

    if (userCreateErr || !createdUser.user) {
      return NextResponse.json(
        { error: userCreateErr?.message ?? 'Failed to create login account' },
        { status: 400 }
      );
    }

    const { data: staffRecord, error: staffErr } = await admin
      .from('restaurant_staff')
      .insert({
        restaurant_id: input.restaurantId,
        outlet_id: input.outletId,
        user_id: createdUser.user.id,
        full_name: input.fullName.trim(),
        email: input.email.trim().toLowerCase(),
        phone: input.phone?.trim() || null,
        role: input.role,
        pin_code: input.pinCode,
      })
      .select()
      .single();

    if (staffErr) {
      await admin.auth.admin.deleteUser(createdUser.user.id);
      return NextResponse.json({ error: staffErr.message }, { status: 500 });
    }

    return NextResponse.json({ staff: staffRecord }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create staff' },
      { status: 500 }
    );
  }
}
