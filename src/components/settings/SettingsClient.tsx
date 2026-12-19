'use client';

import { useMemo, useState } from 'react';
import { Lock, Plus, ShieldCheck, UserPlus, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { PosHeader } from '@/components/shared/PosHeader';
import { PasswordInput } from '@/components/shared/PasswordInput';
import {
  PLAN_LABELS,
  type Outlet,
  type Restaurant,
  type RestaurantStaff,
  type StaffRole,
} from '@/types/pos';

export function SettingsClient({
  restaurant,
  outlet: initialOutlet,
  staff,
  initialStaffList,
}: {
  restaurant: Restaurant;
  outlet: Outlet;
  staff: RestaurantStaff;
  initialStaffList: RestaurantStaff[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const hasPlan2 = restaurant.plan_tier === 'pos_waiter_kds';

  const [outlet, setOutlet] = useState<Outlet>(initialOutlet);
  const [staffList, setStaffList] = useState<RestaurantStaff[]>(initialStaffList);

  const [name, setName] = useState(outlet.name);
  const [address, setAddress] = useState(outlet.address ?? '');
  const [city, setCity] = useState(outlet.city ?? '');
  const [phone, setPhone] = useState(outlet.phone ?? '');
  const [gstin, setGstin] = useState(outlet.gstin ?? '');
  const [fssaiNo, setFssaiNo] = useState(outlet.fssai_no ?? '');
  const [taxRate, setTaxRate] = useState(String(outlet.default_tax_rate));
  const [taxInclusive, setTaxInclusive] = useState(outlet.tax_inclusive);
  const [footer, setFooter] = useState(outlet.receipt_footer);

  // Add staff modal
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Exclude<StaffRole, 'owner'>>('cashier');
  const [pinCode, setPinCode] = useState('1234');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSaveOutlet(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    const { data, error } = await supabase
      .from('outlets')
      .update({
        name: name.trim(),
        address: address.trim() || null,
        city: city.trim() || null,
        phone: phone.trim() || null,
        gstin: gstin.trim() || null,
        fssai_no: fssaiNo.trim() || null,
        default_tax_rate: Number(taxRate) || 5,
        tax_inclusive: taxInclusive,
        receipt_footer: footer.trim() || 'Thank you!',
      })
      .eq('id', outlet.id)
      .select()
      .single();
    setBusy(false);
    if (error) setNotice(error.message);
    else if (data) {
      setOutlet(data as Outlet);
      setNotice('Outlet settings saved!');
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: restaurant.id,
          outletId: outlet.id,
          fullName,
          email,
          password,
          role,
          pinCode,
        }),
      });
      const json = (await res.json()) as { error?: string; staff?: RestaurantStaff };
      if (!res.ok) {
        setNotice(json.error ?? 'Failed to add staff');
      } else {
        setStaffList((prev) => [...prev, json.staff as RestaurantStaff]);
        setShowAddStaff(false);
        setFullName('');
        setEmail('');
        setPassword('');
        setNotice(`Created ${role} login for ${fullName}`);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F6FA] flex flex-col">
      <PosHeader restaurant={restaurant} outlet={outlet} staff={staff} />

      <main className="max-w-7xl w-full mx-auto px-4 py-5 space-y-5">
        {notice && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs font-semibold text-emerald-800 flex justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active SaaS Plan Banner */}
        <div className="ios-card rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 tracking-tight">
                Active Subscription: {PLAN_LABELS[restaurant.plan_tier].title}
              </p>
              <p className="text-xs text-slate-500">
                {PLAN_LABELS[restaurant.plan_tier].subtitle}
              </p>
            </div>
          </div>
          {!hasPlan2 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-800">
              <Lock className="w-3.5 h-3.5" />
              Waiter Panel & KDS require Plan 2 upgrade from SaaS Admin
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Outlet Invoice & Tax Settings */}
          <form
            onSubmit={handleSaveOutlet}
            className="ios-card rounded-3xl p-6 space-y-4 text-xs"
          >
            <h2 className="text-sm font-bold text-slate-900 tracking-tight">
              Outlet & Receipt Details
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Outlet Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2.5"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2.5"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Phone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">GSTIN</label>
                <input
                  type="text"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">FSSAI No.</label>
                <input
                  type="text"
                  value={fssaiNo}
                  onChange={(e) => setFssaiNo(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2.5"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Default GST (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2.5 tabular-nums"
                />
              </div>
              <label className="inline-flex items-center gap-2 pt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={taxInclusive}
                  onChange={(e) => setTaxInclusive(e.target.checked)}
                  className="accent-rose-600"
                />
                <span className="font-semibold text-slate-700">Tax-Inclusive Menu Prices</span>
              </label>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Receipt Footer</label>
              <input
                type="text"
                value={footer}
                onChange={(e) => setFooter(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3 py-2.5"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white font-semibold shadow-sm shadow-rose-500/20 active:scale-[0.98] transition cursor-pointer"
            >
              Save Settings
            </button>
          </form>

          {/* Staff Accounts Panel */}
          <div className="ios-card rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900 tracking-tight">
                  Staff Accounts ({staffList.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Create Cashier, Manager, Captain/Waiter, and Kitchen logins
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddStaff(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold active:scale-[0.97] transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Staff
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              {staffList.map((s) => (
                <div key={s.id} className="py-3.5 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900">{s.full_name}</p>
                    <p className="text-slate-500">{s.email ?? 'Counter PIN user'}</p>
                  </div>
                  <div className="text-right">
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200/80 text-slate-700 font-bold uppercase text-[10px]">
                      {s.role}
                    </span>
                    <p className="text-[11px] font-mono text-slate-400 mt-1">
                      PIN: {s.pin_code}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>

      {showAddStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200/80 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2 tracking-tight">
                <UserPlus className="w-4 h-4 text-rose-600" />
                Create Staff Login Account
              </h3>
              <button
                type="button"
                onClick={() => setShowAddStaff(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateStaff} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Email *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-3.5 py-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Password (min 6 chars) *
                </label>
                <PasswordInput
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white py-2.5"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Role *</label>
                  <select
                    value={role}
                    onChange={(e) =>
                      setRole(e.target.value as Exclude<StaffRole, 'owner'>)
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 bg-slate-50/70"
                  >
                    <option value="cashier">Cashier</option>
                    <option value="manager">Manager</option>
                    <option value="waiter" disabled={!hasPlan2}>
                      Waiter / Captain {!hasPlan2 ? '(Plan 2 only)' : ''}
                    </option>
                    <option value="kitchen" disabled={!hasPlan2}>
                      Kitchen KDS {!hasPlan2 ? '(Plan 2 only)' : ''}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Counter PIN</label>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={8}
                    value={pinCode}
                    onChange={(e) => setPinCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 tabular-nums"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white font-semibold py-2.5 rounded-2xl shadow-sm shadow-rose-500/25 active:scale-[0.98] transition cursor-pointer"
              >
                {busy ? 'Creating...' : 'Create Staff Account'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
