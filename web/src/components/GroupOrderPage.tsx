import React, { useEffect, useState } from 'react';
import { Flame, Plus, Users } from 'lucide-react';
import type { GroupOrderView } from '../types';

export function GroupOrderPage({ code }: { code: string }) {
  const [group, setGroup] = useState<GroupOrderView | null>(null);
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [dishes, setDishes] = useState<any[]>([]);
  const [selectedRestId, setSelectedRestId] = useState<string>('');
  const [memberName, setMemberName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await fetch(`/api/group-orders/${code}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || 'Not found');
      setGroup(data.group);
      setRestaurants(data.restaurants || []);
      setDishes(data.dishes || []);
      if (data.group?.restaurant_id) setSelectedRestId(data.group.restaurant_id);
      else if (data.restaurants?.length && !selectedRestId) setSelectedRestId(data.restaurants[0].id);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    void load();
  }, [code]);

  const addItem = async (dishId: string) => {
    if (!memberName.trim()) {
      setErr('Please enter your name first.');
      return;
    }
    setErr(null);
    const res = await fetch(`/api/group-orders/${code}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ member_name: memberName.trim(), dish_id: dishId, quantity: 1 }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data?.error?.message || 'Could not add item');
      return;
    }
    setGroup(data.group);
    setMsg('Added to group order!');
    setTimeout(() => setMsg(null), 2000);
    void load();
  };

  return (
    <div className="min-h-screen bg-[#faf7f4] p-6">
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center text-white">
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <div className="font-extrabold text-zinc-900">Twiggy Group Order</div>
              <div className="text-xs text-zinc-500 font-mono">{code}</div>
            </div>
          </div>
          <a href="/" className="text-xs font-semibold text-orange-600 hover:underline">
            Back to Genie
          </a>
        </div>

        {err && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}
        {msg && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{msg}</div>}

        {group && (
          <>
            <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-lg font-extrabold text-zinc-900">{group.title}</h1>
                  <p className="text-xs text-zinc-500">
                    Hosted by {group.host_name} · {group.city} · {group.member_count} friend(s) · Total ₹{group.total}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-800 text-xs font-bold flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" /> {group.status}
                </span>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="text-[11px] font-bold text-zinc-600 block mb-1">Your Name</label>
                  <input
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    placeholder="e.g. Rohan"
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                  />
                </div>
                {!group.restaurant_id && restaurants.length > 0 && (
                  <div>
                    <label className="text-[11px] font-bold text-zinc-600 block mb-1">Note</label>
                    <div className="text-xs text-zinc-500 pt-2">
                      Ask the host to pick a restaurant or merge directly inside Genie.
                    </div>
                  </div>
                )}
              </div>

              {group.items.length > 0 && (
                <div className="border-t border-zinc-100 pt-3 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase text-zinc-400">Current Picks</div>
                  {group.items.map((it) => (
                    <div key={it.id} className="flex justify-between text-xs bg-zinc-50 rounded-lg px-3 py-2">
                      <span>
                        <strong>{it.member_name}</strong> · {it.dish_name} ×{it.quantity}
                      </span>
                      <span className="font-bold">₹{it.unit_price * it.quantity}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {dishes.length > 0 && group.status === 'OPEN' && (
              <div className="grid sm:grid-cols-2 gap-3">
                {dishes.map((d) => (
                  <div key={d.id} className="bg-white rounded-xl border border-zinc-200 p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-zinc-900">{d.name}</div>
                      <div className="text-[11px] text-zinc-500">
                        {d.veg_type} · ₹{d.price}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void addItem(d.id)}
                      className="px-3 py-1.5 rounded-lg bg-orange-500 text-white text-xs font-bold flex items-center gap-1 hover:bg-orange-600"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
