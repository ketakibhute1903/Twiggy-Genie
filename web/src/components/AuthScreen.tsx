import React, { useState } from 'react';
import { ShieldCheck, Sparkles, Terminal, ArrowRight, Flame, Check } from 'lucide-react';
import { apiFetch, setStoredToken } from '../api';
import { ALLERGENS, CITIES, DIETS, type Diet, type UserProfile } from '../types';

export function AuthScreen({ onAuth }: { onAuth: (user: UserProfile) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState<string>('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState<number>(500);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await apiFetch<{ user: UserProfile; token: string }>('/api/auth/login', {
              method: 'POST',
              body: JSON.stringify({ email, password }),
            })
          : await apiFetch<{ user: UserProfile; token: string }>('/api/auth/signup', {
              method: 'POST',
              body: JSON.stringify({
                email,
                password,
                name,
                city,
                address: address || undefined,
                diet,
                allergens,
                default_budget: budget,
              }),
            });
      setStoredToken(res.token);
      onAuth(res.user);
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const demoLogin = async (demoEmail: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ user: UserProfile; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: demoEmail, password: 'twiggy123' }),
      });
      setStoredToken(res.token);
      onAuth(res.user);
    } catch (err: any) {
      setError(err.message || 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#faf7f4]">
      {/* Left Hero */}
      <div className="lg:w-[52%] bg-gradient-to-br from-zinc-950 via-zinc-900 to-orange-950 text-white p-8 lg:p-14 flex flex-col justify-between relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-orange-500/20 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-96 h-96 rounded-full bg-amber-500/15 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-lg shadow-orange-500/30">
            <Flame className="w-6 h-6 text-white" />
          </div>
          <div>
            <div className="text-xl font-extrabold tracking-tight">Twiggy Genie</div>
            <div className="text-xs text-orange-300 font-medium tracking-wide uppercase">
              AI Food Ordering over MCP
            </div>
          </div>
        </div>

        <div className="relative z-10 my-12 lg:my-0 space-y-6">
          <h1 className="text-4xl lg:text-5xl font-extrabold leading-[1.1] tracking-tight">
            Order from any AI assistant —{' '}
            <span className="bg-gradient-to-r from-orange-400 to-amber-300 bg-clip-text text-transparent">
              safely, every time.
            </span>
          </h1>
          <p className="text-zinc-300 text-base lg:text-lg max-w-xl leading-relaxed">
            120 restaurants, 3,000 dishes across 6 Indian cities, exposed as a Streamable HTTP MCP
            server with code-enforced allergen, diet, budget, and confirmation-id guardrails.
          </p>

          <div className="grid sm:grid-cols-3 gap-3 pt-2 max-w-xl">
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <ShieldCheck className="w-5 h-5 text-emerald-400 mb-2" />
              <div className="text-sm font-semibold">Hard Guardrails</div>
              <div className="text-xs text-zinc-400 mt-0.5">Allergens, diets & ₹2,000 double-confirm</div>
            </div>
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <Terminal className="w-5 h-5 text-orange-400 mb-2" />
              <div className="text-sm font-semibold">Remote MCP</div>
              <div className="text-xs text-zinc-400 mt-0.5">Streamable HTTP at /mcp with bearer auth</div>
            </div>
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <Sparkles className="w-5 h-5 text-amber-300 mb-2" />
              <div className="text-sm font-semibold">Voice & Hinglish</div>
              <div className="text-xs text-zinc-400 mt-0.5">Streaming traces, group orders & live SSE</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-zinc-400 flex flex-wrap gap-4">
          <span>Prompt-injection shielded</span>
          <span>•</span>
          <span>Single-use confirmation_id</span>
          <span>•</span>
          <span>Live status simulator</span>
        </div>
      </div>

      {/* Right Auth Card */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md space-y-6">
          <div className="bg-white rounded-3xl shadow-xl shadow-zinc-200/60 border border-zinc-200/80 p-7 space-y-5">
            <div className="flex p-1 bg-zinc-100 rounded-xl">
              <button
                type="button"
                onClick={() => { setMode('login'); setError(null); }}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                  mode === 'login' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-700'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setError(null); }}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                  mode === 'signup' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-700'
                }`}
              >
                Create Profile
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === 'signup' && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-600 mb-1">Full Name</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Priya Nair"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Password</label>
                <input
                  required
                  type="password"
                  minLength={mode === 'signup' ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>

              {mode === 'signup' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-600 mb-1">City</label>
                      <select
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
                      >
                        {CITIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-600 mb-1">Default Budget (₹)</label>
                      <input
                        type="number"
                        min={50}
                        value={budget}
                        onChange={(e) => setBudget(Number(e.target.value))}
                        className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-600 mb-1">Delivery Address</label>
                    <input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Optional (defaults to city center)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-600 mb-1.5">Diet</label>
                    <div className="grid grid-cols-2 gap-2">
                      {DIETS.map((d) => (
                        <button
                          key={d.value}
                          type="button"
                          onClick={() => setDiet(d.value)}
                          className={`py-2 px-3 rounded-xl text-xs font-semibold border transition flex items-center justify-center gap-1.5 ${
                            diet === d.value
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                              : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                          }`}
                        >
                          {diet === d.value && <Check className="w-3.5 h-3.5" />}
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-600 mb-1.5">Allergens to Block</label>
                    <div className="flex flex-wrap gap-1.5">
                      {ALLERGENS.map((a) => {
                        const active = allergens.includes(a);
                        return (
                          <button
                            key={a}
                            type="button"
                            onClick={() => toggleAllergen(a)}
                            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                              active
                                ? 'bg-rose-50 border-rose-300 text-rose-700'
                                : 'bg-zinc-50 border-zinc-200 text-zinc-600 hover:bg-zinc-100'
                            }`}
                          >
                            {a.replace('_', ' ')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {error && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white font-bold text-sm shadow-lg shadow-orange-500/25 hover:brightness-105 transition flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {loading ? 'Please wait...' : mode === 'login' ? 'Sign In to Genie' : 'Create Safe Profile'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          {/* Quick Demo Logins */}
          <div className="bg-white/80 rounded-2xl border border-zinc-200/80 p-4 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              Instant Demo Accounts (password: twiggy123)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => demoLogin('demo@twiggy.in')}
                className="text-left p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 transition"
              >
                <div className="text-xs font-bold text-emerald-900">Aarav · Bengaluru</div>
                <div className="text-[11px] text-emerald-700">Veg · No peanut · ₹500</div>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => demoLogin('jain@twiggy.in')}
                className="text-left p-2.5 rounded-xl border border-amber-200 bg-amber-50/70 hover:bg-amber-50 transition"
              >
                <div className="text-xs font-bold text-amber-900">Diya · Mumbai</div>
                <div className="text-[11px] text-amber-700">Jain · No gluten · ₹600</div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
