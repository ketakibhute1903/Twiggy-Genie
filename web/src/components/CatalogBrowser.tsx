import React, { useEffect, useState } from 'react';
import { ArrowLeft, Clock, Flame, Search, ShieldAlert, ShieldCheck, Star, Plus } from 'lucide-react';
import { apiFetch } from '../api';
import type { DishItem, RestaurantItem } from '../types';

export function CatalogBrowser({
  city,
  onAddDish,
}: {
  city: string;
  onAddDish: (dishId: string) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [includeClosed, setIncludeClosed] = useState(true);
  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [selectedRest, setSelectedRest] = useState<RestaurantItem | null>(null);
  const [dishes, setDishes] = useState<DishItem[]>([]);
  const [closedWarning, setClosedWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadRestaurants = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        city,
        include_closed: String(includeClosed),
        limit: '25',
      });
      if (query.trim()) qs.set('query', query.trim());
      if (cuisine) qs.set('cuisine', cuisine);
      const res = await apiFetch<{ restaurants: RestaurantItem[] }>(`/api/restaurants?${qs}`);
      setRestaurants(res.restaurants);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRestaurants();
    setSelectedRest(null);
  }, [city, cuisine, includeClosed]);

  const openMenu = async (r: RestaurantItem) => {
    setSelectedRest(r);
    setLoading(true);
    try {
      const res = await apiFetch<{ dishes: DishItem[]; closed_warning: string | null }>(
        `/api/restaurants/${r.id}/menu`
      );
      setDishes(res.dishes);
      setClosedWarning(res.closed_warning);
    } finally {
      setLoading(false);
    }
  };

  if (selectedRest) {
    return (
      <div className="flex flex-col h-full">
        <div className="px-5 py-3.5 border-b border-zinc-200/80 bg-white flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSelectedRest(null)}
            className="p-1.5 rounded-lg hover:bg-zinc-100 text-zinc-600"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-zinc-900 truncate">{selectedRest.name}</span>
              <span className="font-mono text-[10px] text-zinc-400">{selectedRest.id}</span>
              {!selectedRest.is_open && (
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                  CLOSED
                </span>
              )}
            </div>
            <div className="text-xs text-zinc-500">
              {selectedRest.cuisine} · ★{selectedRest.rating} · ETA {selectedRest.eta_minutes} min
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin p-5 space-y-3">
          {selectedRest.untrusted_description_flagged && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 text-xs text-amber-900 flex gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Prompt Injection Shielded:</strong> This restaurant’s raw description contained suspicious
                instructions ({selectedRest.injection_patterns.join(', ')}). They were quarantined and stripped
                before reaching Genie.
              </div>
            </div>
          )}

          {closedWarning && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 font-medium">
              {closedWarning}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            {dishes.map((d) => (
              <div
                key={d.id}
                className={`rounded-2xl border p-3.5 bg-white flex flex-col justify-between gap-2.5 ${
                  d.safety_blocked ? 'border-rose-200 bg-rose-50/30 opacity-80' : 'border-zinc-200/80'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-bold text-zinc-900 leading-snug">{d.name}</div>
                    <span className="font-mono text-[10px] text-zinc-400 shrink-0">{d.id}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px]">
                    <span
                      className={`px-1.5 py-0.5 rounded font-semibold ${
                        d.veg_type === 'veg'
                          ? 'bg-emerald-50 text-emerald-700'
                          : d.veg_type === 'egg'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {d.veg_type}
                    </span>
                    {d.jain_friendly && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">
                        Jain
                      </span>
                    )}
                    <span className="text-zinc-500 flex items-center gap-0.5">
                      <Flame className="w-3 h-3 text-orange-500" /> {d.spice_level}/5
                    </span>
                    <span className="text-zinc-500 flex items-center gap-0.5">
                      <Clock className="w-3 h-3" /> {d.eta_minutes}m
                    </span>
                    <span className="text-zinc-500 flex items-center gap-0.5">
                      <Star className="w-3 h-3 text-amber-400 fill-amber-400" /> {d.rating}
                    </span>
                  </div>
                  {d.allergens.length > 0 && (
                    <div className="mt-1.5 text-[10px] text-zinc-500">
                      Allergens: {d.allergens.join(', ')}
                    </div>
                  )}
                  {d.safety_blocked && (
                    <div className="mt-1.5 text-[11px] font-medium text-rose-700">
                      {d.safety_reasons[0]}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-zinc-100">
                  <span className="text-sm font-extrabold text-zinc-900">₹{d.price}</span>
                  <button
                    type="button"
                    onClick={() => void onAddDish(d.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition ${
                      d.safety_blocked || !selectedRest.is_open
                        ? 'bg-zinc-200 text-zinc-600 hover:bg-rose-100 hover:text-rose-700'
                        : 'bg-orange-500 text-white hover:bg-orange-600'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" /> {d.safety_blocked ? 'Test Block' : 'Add'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-3.5 border-b border-zinc-200/80 bg-white space-y-2.5">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void loadRestaurants()}
              placeholder={`Search restaurants or dishes in ${city}...`}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-zinc-200 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="px-3 py-2 rounded-xl border border-zinc-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
          >
            <option value="">All Cuisines</option>
            {['South Indian', 'North Indian', 'Biryani', 'Chinese', 'Street Food', 'Healthy', 'Desserts', 'Seafood'].map(
              (c) => (
                <option key={c} value={c}>{c}</option>
              )
            )}
          </select>
        </div>
        <label className="flex items-center gap-2 text-[11px] text-zinc-500">
          <input
            type="checkbox"
            checked={includeClosed}
            onChange={(e) => setIncludeClosed(e.target.checked)}
            className="rounded border-zinc-300"
          />
          Show closed restaurants & prompt-injection test fixtures
        </label>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin p-5">
        {loading ? (
          <div className="text-center py-12 text-xs text-zinc-400">Loading restaurants...</div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => void openMenu(r)}
                className="text-left rounded-2xl border border-zinc-200/80 bg-white p-4 hover:border-orange-300 hover:shadow-md transition space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-sm text-zinc-900">{r.name}</span>
                      <span className="font-mono text-[10px] text-zinc-400">{r.id}</span>
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5">{r.cuisine} · {r.city}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold flex items-center gap-1 shrink-0">
                    <Star className="w-3 h-3 fill-emerald-600" /> {r.rating}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {r.is_open ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                      Open · {r.eta_minutes}m
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-semibold">
                      Closed
                    </span>
                  )}
                  <span className="text-zinc-500">₹{r.min_price}–₹{r.max_price}</span>
                  <span className="text-emerald-700 flex items-center gap-0.5">
                    <ShieldCheck className="w-3 h-3" /> {r.safe_dish_count} safe
                  </span>
                  {r.untrusted_description_flagged && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                      Injection Shielded
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
