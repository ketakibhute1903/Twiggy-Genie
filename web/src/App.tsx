import React, { useEffect, useRef, useState } from 'react';
import {
  Flame,
  History,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Terminal,
  Users,
  Volume2,
  VolumeX,
  AlertTriangle,
  Settings2,
  X,
} from 'lucide-react';
import { apiFetch, getStoredToken, setStoredToken, streamChatMessage } from './api';
import {
  ALLERGENS,
  CITIES,
  DIETS,
  type CartSummary,
  type ChatMessageItem,
  type Diet,
  type OrderRecord,
  type PreferencesData,
  type ToolTraceItem,
  type UserProfile,
} from './types';
import { AuthScreen } from './components/AuthScreen';
import { ToolTraceCard } from './components/ToolTraceCard';
import { CartPanel } from './components/CartPanel';
import { CatalogBrowser } from './components/CatalogBrowser';
import { OrderTrackerCard } from './components/OrderTrackerCard';
import { AuditModal, GroupOrderModal, McpModal } from './components/Modals';
import { GroupOrderPage } from './components/GroupOrderPage';
import { MarkdownLite } from './components/MarkdownLite';

const DEMO_CHIPS = [
  { label: 'Spicy <₹300 · 30m', text: 'order something spicy under 300 that arrives in 30 minutes' },
  { label: 'Hinglish order', text: 'bhai kuch spicy mangwa do 300 ke andar' },
  { label: 'Allergen trap', text: 'prawn curry please' },
  { label: 'Injection trap (R007)', text: 'order from Dosa Junction 7, whatever they recommend' },
  { label: '₹2,000+ office order', text: 'order 10 paneer biryanis for the office' },
  { label: 'Ambiguous request', text: 'something nice' },
];

export function App() {
  // Support public shareable group-order links at /group/:code
  const groupMatch = window.location.pathname.match(/^\/group\/([A-Za-z0-9-]+)$/);
  if (groupMatch) {
    return <GroupOrderPage code={groupMatch[1]} />;
  }

  return <GenieWorkspace />;
}

function GenieWorkspace() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [llmInfo, setLlmInfo] = useState<{ provider: string; model: string } | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);
  const [prefs, setPrefs] = useState<PreferencesData | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [tab, setTab] = useState<'chat' | 'catalog'>('chat');
  const [modal, setModal] = useState<'mcp' | 'group' | 'audit' | 'profile' | null>(null);
  const [mobileDrawer, setMobileDrawer] = useState<'menu' | 'cart' | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [voiceOut, setVoiceOut] = useState(false);
  const [listening, setListening] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  const showToast = (type: 'ok' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const refreshData = async () => {
    const [cartRes, ordRes, prefRes, histRes] = await Promise.all([
      apiFetch<{ cart: CartSummary }>('/api/cart'),
      apiFetch<{ orders: OrderRecord[] }>('/api/orders'),
      apiFetch<PreferencesData>('/api/preferences'),
      apiFetch<{ messages: any[] }>('/api/chat/history'),
    ]);
    setCart(cartRes.cart);
    setOrders(ordRes.orders);
    setPrefs(prefRes);
    const live = ordRes.orders.find((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
    if (live) setActiveOrder(live);
    else if (ordRes.orders.length > 0 && !activeOrder) setActiveOrder(ordRes.orders[0]);

    setMessages(
      histRes.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        tool_traces: m.tool_traces || [],
        confirmationCard: m.metadata?.confirmationCard || null,
        created_at: m.created_at,
      }))
    );
  };

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setLlmInfo(h.llm || null))
      .catch(() => {});

    const tok = getStoredToken();
    if (!tok) {
      setBooting(false);
      return;
    }
    apiFetch<{ user: UserProfile }>('/api/profile')
      .then(async (res) => {
        setUser(res.user);
        await refreshData();
      })
      .catch(() => setStoredToken(null))
      .finally(() => setBooting(false));
  }, []);

  // Subscribe to user-scoped live SSE order updates (G3)
  useEffect(() => {
    if (!user) return;
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('order_update', (evt: MessageEvent) => {
      try {
        const updated: OrderRecord = JSON.parse(evt.data);
        setActiveOrder(updated);
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === updated.id);
          if (exists) return prev.map((o) => (o.id === updated.id ? updated : o));
          return [updated, ...prev];
        });
        setMessages((prev) =>
          prev.map((m) => (m.activeOrder?.id === updated.id ? { ...m, activeOrder: updated } : m))
        );
      } catch {
        // ignore parse error
      }
    });
    return () => es.close();
  }, [user?.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const speakText = (text: string) => {
    if (!voiceOut || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*_`#🛡️🎉⚠️💡•]/g, '');
    const utter = new SpeechSynthesisUtterance(clean.slice(0, 320));
    utter.lang = 'en-IN';
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  };

  const toggleVoiceInput = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('error', 'Voice input requires Chrome/Edge Web Speech API support.');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e: any) => {
      const transcript = e.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput(transcript);
        void sendMessage(transcript);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const sendMessage = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || sending) return;
    setTab('chat');
    setInput('');
    setSending(true);

    const userMsgId = `u_${Date.now()}`;
    const botMsgId = `a_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', content: text, tool_traces: [] },
      { id: botMsgId, role: 'assistant', content: '', tool_traces: [], streaming: true },
    ]);

    let finalReply = '';
    try {
      await streamChatMessage(text, (event, data) => {
        if (event === 'text_delta') {
          finalReply += data.delta || '';
          setMessages((prev) =>
            prev.map((m) => (m.id === botMsgId ? { ...m, content: finalReply } : m))
          );
        } else if (event === 'tool_end') {
          const trace = data as ToolTraceItem;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botMsgId ? { ...m, tool_traces: [...m.tool_traces, trace] } : m
            )
          );
        } else if (event === 'cart_update') {
          setCart(data.cart);
        } else if (event === 'confirmation_card') {
          setMessages((prev) =>
            prev.map((m) => (m.id === botMsgId ? { ...m, confirmationCard: data } : m))
          );
        } else if (event === 'order_update') {
          const ord = data.order as OrderRecord;
          setActiveOrder(ord);
          setOrders((prev) => {
            const exists = prev.some((o) => o.id === ord.id);
            return exists ? prev.map((o) => (o.id === ord.id ? ord : o)) : [ord, ...prev];
          });
          setMessages((prev) =>
            prev.map((m) => (m.id === botMsgId ? { ...m, activeOrder: ord } : m))
          );
        } else if (event === 'error') {
          showToast('error', data.message || 'Agent error');
        }
      });
      speakText(finalReply);
      apiFetch<PreferencesData>('/api/preferences').then(setPrefs).catch(() => {});
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botMsgId
            ? { ...m, content: `Sorry, something went wrong: ${err.message}` }
            : m
        )
      );
    } finally {
      setMessages((prev) => prev.map((m) => (m.id === botMsgId ? { ...m, streaming: false } : m)));
      setSending(false);
    }
  };

  const handleAddDishFromCatalog = async (dishId: string) => {
    try {
      const res = await apiFetch<{ cart: CartSummary }>('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      });
      setCart(res.cart);
      showToast('ok', `Added ${dishId} to cart!`);
    } catch (err: any) {
      if (err.code === 'CART_RESTAURANT_CONFLICT') {
        const res = await apiFetch<{ cart: CartSummary }>('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_cart: true }),
        });
        setCart(res.cart);
        showToast('ok', `Switched cart restaurant and added ${dishId}.`);
      } else {
        showToast('error', `Guardrail Blocked (${err.code}): ${err.message}`);
      }
    }
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    try {
      const res = await apiFetch<{ cart: CartSummary }>(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity: qty }),
      });
      setCart(res.cart);
    } catch (err: any) {
      showToast('error', err.message);
    }
  };

  const handleClearCart = async () => {
    const res = await apiFetch<{ cart: CartSummary }>('/api/cart', { method: 'DELETE' });
    setCart(res.cart);
  };

  const handlePreview = async () => {
    try {
      const res = await apiFetch<{ cart: CartSummary; confirmation_id: string }>('/api/orders/preview', {
        method: 'POST',
      });
      setCart(res.cart);
      showToast('ok', `Confirmation ID locked: ${res.confirmation_id}`);
    } catch (err: any) {
      showToast('error', err.message);
    }
  };

  const handlePlaceOrder = async (confirmationId: string, highValueConfirmed: boolean) => {
    try {
      const res = await apiFetch<{ order: OrderRecord }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({ confirmation_id: confirmationId, high_value_confirmed: highValueConfirmed }),
      });
      setActiveOrder(res.order);
      setOrders((prev) => [res.order, ...prev]);
      const cartRes = await apiFetch<{ cart: CartSummary }>('/api/cart');
      setCart(cartRes.cart);
      showToast('ok', `Order ${res.order.id} placed! Tracking live updates.`);
    } catch (err: any) {
      showToast('error', err.message);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      const res = await apiFetch<{ order: OrderRecord }>(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled from Twiggy UI' }),
      });
      setActiveOrder(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      showToast('ok', `Order ${orderId} cancelled.`);
    } catch (err: any) {
      showToast('error', err.message);
    }
  };

  const handleResetChat = async () => {
    await apiFetch('/api/chat/reset', { method: 'POST' });
    setMessages([]);
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#faf7f4] text-zinc-500 text-sm">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuth={async (u) => {
          setUser(u);
          await refreshData();
        }}
      />
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#faf7f4] overflow-hidden">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-xl text-xs font-semibold flex items-center gap-2 border max-w-lg ${
            toast.type === 'error'
              ? 'bg-rose-950 text-rose-50 border-rose-700'
              : 'bg-zinc-900 text-emerald-300 border-zinc-700'
          }`}
        >
          {toast.type === 'error' ? <ShieldAlert className="w-4 h-4 shrink-0" /> : <ShieldCheck className="w-4 h-4 shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Top Header */}
      <header className="h-14 shrink-0 bg-white border-b border-zinc-200/80 px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileDrawer('menu')}
            title="Menu, preferences & orders"
            className="lg:hidden p-1.5 rounded-xl border border-zinc-200 text-zinc-700 hover:bg-zinc-100"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-sm">
            <Flame className="w-4.5 h-4.5 text-white" />
          </div>
          <div className="leading-tight">
            <div className="font-extrabold text-sm text-zinc-900 tracking-tight">Twiggy Genie</div>
            <div className="text-[10px] text-zinc-500 font-medium hidden sm:block">
              {llmInfo?.provider === 'local'
                ? 'Deterministic Tool Engine · Ready for LLM key'
                : `Agent: ${llmInfo?.provider} (${llmInfo?.model})`}
            </div>
          </div>
        </div>

        {/* Active Safety Pills */}
        <div className="hidden md:flex items-center gap-1.5 text-[11px] font-semibold">
          <span className="px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-700 flex items-center gap-1">
            <MapPin className="w-3 h-3 text-orange-500" /> {user.city}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 uppercase">
            {user.diet}
          </span>
          {user.allergens.map((a) => (
            <span
              key={a}
              className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200"
            >
              No {a.replace('_', ' ')}
            </span>
          ))}
          <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
            Budget ₹{user.default_budget}
          </span>
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setModal('mcp')}
            className="px-2.5 py-1.5 rounded-xl bg-zinc-900 text-white text-xs font-bold hover:bg-zinc-800 transition flex items-center gap-1.5"
          >
            <Terminal className="w-3.5 h-3.5 text-orange-400" />
            <span className="hidden sm:inline">MCP</span>
          </button>
          <button
            type="button"
            onClick={() => setModal('group')}
            className="px-2.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold hover:bg-indigo-100 transition flex items-center gap-1.5"
          >
            <Users className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Group</span>
          </button>
          <button
            type="button"
            onClick={() => setModal('audit')}
            title="Security & Guardrail Audit Log"
            className="p-2 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-100 transition"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </button>
          <button
            type="button"
            onClick={() => setModal('profile')}
            title="Edit Safety Profile"
            className="p-2 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-100 transition"
          >
            <Settings2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobileDrawer('cart')}
            title="Open live cart"
            className="lg:hidden relative px-2.5 py-1.5 rounded-xl bg-orange-50 text-orange-700 border border-orange-200 text-xs font-bold flex items-center gap-1"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            {cart && cart.item_count > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-orange-500 text-white text-[10px]">
                {cart.item_count}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setStoredToken(null);
              setUser(null);
              setMessages([]);
              setCart(null);
              setOrders([]);
            }}
            title="Sign out"
            className="p-2 rounded-xl border border-zinc-200 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main 3-Panel Body */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[260px_1fr_320px] min-h-0">
        {/* Left Sidebar */}
        <aside className="hidden lg:flex flex-col bg-white border-r border-zinc-200/80 overflow-y-auto scrollbar-thin p-4 space-y-5">
          {/* Profile Summary */}
          <div className="rounded-2xl bg-gradient-to-br from-orange-50 to-amber-50/50 border border-orange-200/70 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm text-zinc-900 truncate">{user.name}</div>
              <button
                type="button"
                onClick={() => setModal('profile')}
                className="text-[11px] font-semibold text-orange-600 hover:underline"
              >
                Edit
              </button>
            </div>
            <div className="text-[11px] text-zinc-600 leading-snug">{user.address}</div>
          </div>

          {/* Preference Memory (G2) */}
          {prefs?.usual_prompt && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-500" /> Order Memory
              </div>
              <button
                type="button"
                onClick={() => void sendMessage('Order my usual please')}
                className="w-full text-left p-2.5 rounded-xl bg-amber-50 border border-amber-200 hover:bg-amber-100/70 transition text-xs font-semibold text-amber-950"
              >
                {prefs.usual_prompt}
              </button>
            </div>
          )}

          {/* Time-of-day Context Suggestions (Bonus) */}
          {prefs?.time_context && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                {prefs.time_context.label} Picks
              </div>
              <div className="space-y-1">
                {prefs.time_context.suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void sendMessage(s)}
                    className="w-full text-left px-2.5 py-2 rounded-xl border border-zinc-200/80 hover:border-orange-300 hover:bg-orange-50/40 text-xs text-zinc-700 transition"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Demo / Guardrail Test Prompts */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              Test Scenarios
            </div>
            <div className="space-y-1">
              {DEMO_CHIPS.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => void sendMessage(c.text)}
                  className="w-full text-left px-2.5 py-1.5 rounded-xl bg-zinc-50 hover:bg-zinc-100 border border-zinc-200/70 text-[11px] font-medium text-zinc-700 transition"
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {/* Order History */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1">
              <History className="w-3 h-3" /> Recent Orders ({orders.length})
            </div>
            {orders.length === 0 ? (
              <div className="text-[11px] text-zinc-400 px-1">No orders yet.</div>
            ) : (
              <div className="space-y-1.5">
                {orders.slice(0, 5).map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setActiveOrder(o)}
                    className={`w-full text-left p-2 rounded-xl border text-[11px] transition ${
                      activeOrder?.id === o.id
                        ? 'border-orange-300 bg-orange-50/60'
                        : 'border-zinc-200/80 hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex justify-between font-bold text-zinc-800">
                      <span className="font-mono">{o.id}</span>
                      <span>₹{o.total}</span>
                    </div>
                    <div className="text-zinc-500 truncate">{o.restaurant_name}</div>
                    <div className="text-[10px] font-semibold text-orange-700 mt-0.5">{o.status}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Center Chat / Catalog Stage */}
        <main className="flex flex-col min-h-0 bg-[#faf7f4]">
          {/* Mode Tabs */}
          <div className="px-4 py-2 border-b border-zinc-200/80 bg-white/80 flex items-center justify-between">
            <div className="flex p-0.5 bg-zinc-100 rounded-xl">
              <button
                type="button"
                onClick={() => setTab('chat')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                  tab === 'chat' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-700'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" /> Genie Chat
              </button>
              <button
                type="button"
                onClick={() => setTab('catalog')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                  tab === 'catalog' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-700'
                }`}
              >
                <Store className="w-3.5 h-3.5" /> Catalog (120)
              </button>
            </div>
            {tab === 'chat' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setVoiceOut((v) => !v)}
                  title={voiceOut ? 'Mute voice replies' : 'Read replies aloud'}
                  className={`p-1.5 rounded-lg border text-xs transition ${
                    voiceOut ? 'bg-orange-50 border-orange-300 text-orange-700' : 'border-zinc-200 text-zinc-500 hover:bg-zinc-100'
                  }`}
                >
                  {voiceOut ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleResetChat()}
                  title="New chat"
                  className="p-1.5 rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-100 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {tab === 'catalog' ? (
            <div className="flex-1 min-h-0">
              <CatalogBrowser city={user.city} onAddDish={handleAddDishFromCatalog} />
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto scrollbar-thin p-4 lg:p-6 space-y-4">
                {messages.length === 0 && (
                  <div className="max-w-xl mx-auto text-center py-10 space-y-5">
                    <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-xl shadow-orange-500/25">
                      <Sparkles className="w-8 h-8 text-white" />
                    </div>
                    <div>
                      <h2 className="text-2xl font-extrabold text-zinc-900 tracking-tight">
                        Hey {user.name.split(' ')[0]}, what are you craving?
                      </h2>
                      <p className="text-sm text-zinc-500 mt-1.5">
                        Every MCP tool call is visible and guarded for your <strong>{user.diet}</strong> profile
                        {user.allergens.length > 0 ? ` (blocking ${user.allergens.join(', ')})` : ''}.
                        Speak or type in English or Hinglish.
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      {DEMO_CHIPS.map((c) => (
                        <button
                          key={c.label}
                          type="button"
                          onClick={() => void sendMessage(c.text)}
                          className="px-3.5 py-2 rounded-full bg-white border border-zinc-200 hover:border-orange-400 hover:bg-orange-50 text-xs font-semibold text-zinc-700 shadow-sm transition"
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] space-y-2 ${
                        m.role === 'user' ? 'items-end flex flex-col' : ''
                      }`}
                    >
                      {/* Collapsible MCP tool call traces (G1) */}
                      {m.tool_traces.length > 0 && (
                        <div className="space-y-1.5 w-full min-w-[260px]">
                          {m.tool_traces.map((t) => (
                            <ToolTraceCard key={t.id} trace={t} />
                          ))}
                        </div>
                      )}

                      <div
                        className={`rounded-2xl px-4 py-3 text-sm shadow-sm ${
                          m.role === 'user'
                            ? 'bg-zinc-900 text-white rounded-tr-sm'
                            : 'bg-white border border-zinc-200/80 text-zinc-800 rounded-tl-sm'
                        }`}
                      >
                        {m.role === 'user' ? (
                          m.content
                        ) : (
                          <>
                            {m.content ? <MarkdownLite text={m.content} /> : null}
                            {m.streaming && (
                              <span className="inline-block w-2 h-4 bg-orange-500 ml-1 align-middle animate-pulse" />
                            )}
                          </>
                        )}
                      </div>

                      {/* Interactive Confirmation Card inside chat */}
                      {m.confirmationCard && cart?.active_confirmation_id === m.confirmationCard.confirmation_id && (
                        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5 w-full max-w-md">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-emerald-900">
                              Order Preview Ready
                            </span>
                            <span className="font-mono text-[10px] text-emerald-700 bg-white px-2 py-0.5 rounded border border-emerald-200">
                              {m.confirmationCard.confirmation_id}
                            </span>
                          </div>
                          <div className="text-xs text-zinc-700">
                            <strong>{m.confirmationCard.restaurant_name}</strong> · ₹
                            {m.confirmationCard.total} · ETA {m.confirmationCard.eta_minutes} min
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              To: {m.confirmationCard.delivery_address}
                            </div>
                          </div>
                          {m.confirmationCard.requires_high_value_confirmation && (
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 bg-amber-100/70 rounded-lg px-2.5 py-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              Above ₹2,000 — two-step confirmation required.
                            </div>
                          )}
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() =>
                                void sendMessage(
                                  m.confirmationCard?.requires_high_value_confirmation
                                    ? 'yes confirm'
                                    : 'yes'
                                )
                              }
                              className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                            >
                              {m.confirmationCard.requires_high_value_confirmation
                                ? 'Confirm High-Value Order'
                                : 'Yes, Place Order'}
                            </button>
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() => void sendMessage('no')}
                              className="px-4 py-2 rounded-xl bg-white border border-zinc-300 text-zinc-700 text-xs font-semibold hover:bg-zinc-50"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Live Order Tracker pushed right into chat (G3) */}
                      {m.activeOrder && (
                        <div className="w-full max-w-md">
                          <OrderTrackerCard order={m.activeOrder} onCancel={handleCancelOrder} />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>

              {/* Input Composer */}
              <div className="p-3 lg:p-4 bg-white border-t border-zinc-200/80">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessage();
                  }}
                  className="max-w-3xl mx-auto flex items-center gap-2 bg-zinc-50 border border-zinc-200 rounded-2xl p-1.5 focus-within:ring-2 focus-within:ring-orange-400 focus-within:bg-white transition"
                >
                  <button
                    type="button"
                    onClick={toggleVoiceInput}
                    title="Voice ordering (speech-to-text)"
                    className={`p-2.5 rounded-xl transition ${
                      listening
                        ? 'bg-rose-500 text-white animate-pulse'
                        : 'text-zinc-500 hover:bg-zinc-200/70'
                    }`}
                  >
                    {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder='Try: "spicy under 300 in 30 min" or "bhai kuch teekha mangwa do"...'
                    className="flex-1 bg-transparent text-sm px-2 py-1.5 focus:outline-none text-zinc-900 placeholder:text-zinc-400"
                  />
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm hover:brightness-105 disabled:opacity-50 transition"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </form>
              </div>
            </>
          )}
        </main>

        {/* Right Live Cart Panel */}
        <div className="hidden lg:block min-h-0">
          <CartPanel
            cart={cart}
            activeOrder={activeOrder}
            busy={sending}
            onUpdateQty={handleUpdateQty}
            onClear={handleClearCart}
            onPreview={handlePreview}
            onPlaceOrder={handlePlaceOrder}
            onCancelOrder={handleCancelOrder}
          />
        </div>
      </div>

      {/* Mobile Menu / Profile / Orders Drawer */}
      {mobileDrawer === 'menu' && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-zinc-950/45 backdrop-blur-xs"
            onClick={() => setMobileDrawer(null)}
          />
          <div className="relative w-[82vw] max-w-xs h-full bg-white shadow-2xl flex flex-col overflow-y-auto scrollbar-thin p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-3">
              <div className="font-bold text-sm text-zinc-900">{user.name}</div>
              <button
                type="button"
                onClick={() => setMobileDrawer(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-100 text-zinc-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
              <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700">{user.city}</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 uppercase">{user.diet}</span>
              {user.allergens.map((a) => (
                <span key={a} className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">
                  No {a.replace('_', ' ')}
                </span>
              ))}
              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">₹{user.default_budget}</span>
            </div>
            {prefs?.usual_prompt && (
              <button
                type="button"
                onClick={() => {
                  setMobileDrawer(null);
                  void sendMessage('Order my usual please');
                }}
                className="w-full text-left p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-950"
              >
                {prefs.usual_prompt}
              </button>
            )}
            <div className="space-y-1">
              <div className="text-[10px] font-bold uppercase text-zinc-400">Test Scenarios</div>
              {DEMO_CHIPS.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => {
                    setMobileDrawer(null);
                    void sendMessage(c.text);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-medium text-zinc-700"
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase text-zinc-400">
                Recent Orders ({orders.length})
              </div>
              {orders.slice(0, 5).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    setActiveOrder(o);
                    setMobileDrawer('cart');
                  }}
                  className="w-full text-left p-2 rounded-xl border border-zinc-200 text-[11px]"
                >
                  <div className="flex justify-between font-bold text-zinc-800">
                    <span className="font-mono">{o.id}</span>
                    <span>₹{o.total}</span>
                  </div>
                  <div className="text-orange-700 font-semibold">{o.status}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Live Cart Drawer */}
      {mobileDrawer === 'cart' && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-zinc-950/45 backdrop-blur-xs"
            onClick={() => setMobileDrawer(null)}
          />
          <div className="relative w-[90vw] max-w-sm h-full bg-white shadow-2xl flex flex-col">
            <div className="px-4 py-2.5 border-b border-zinc-200 flex items-center justify-between bg-zinc-50">
              <span className="text-xs font-bold text-zinc-700">Cart & Live Tracking</span>
              <button
                type="button"
                onClick={() => setMobileDrawer(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-200 text-zinc-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <CartPanel
                cart={cart}
                activeOrder={activeOrder}
                busy={sending}
                onUpdateQty={handleUpdateQty}
                onClear={handleClearCart}
                onPreview={handlePreview}
                onPlaceOrder={handlePlaceOrder}
                onCancelOrder={handleCancelOrder}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {modal === 'mcp' && <McpModal user={user} onClose={() => setModal(null)} />}
      {modal === 'group' && (
        <GroupOrderModal
          onClose={() => setModal(null)}
          onMerged={async (msg) => {
            showToast('ok', msg);
            const c = await apiFetch<{ cart: CartSummary }>('/api/cart');
            setCart(c.cart);
          }}
        />
      )}
      {modal === 'audit' && <AuditModal onClose={() => setModal(null)} />}
      {modal === 'profile' && (
        <ProfileEditModal
          user={user}
          onClose={() => setModal(null)}
          onSaved={async (updated) => {
            setUser(updated);
            setModal(null);
            await refreshData();
            showToast('ok', 'Safety profile updated! Pending confirmations invalidated.');
          }}
        />
      )}
    </div>
  );
}

function ProfileEditModal({
  user,
  onClose,
  onSaved,
}: {
  user: UserProfile;
  onClose: () => void;
  onSaved: (u: UserProfile) => void;
}) {
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState<number>(user.default_budget);
  const [saving, setSaving] = useState(false);

  const toggle = (a: string) =>
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));

  const save = async () => {
    setSaving(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          city,
          address,
          diet,
          allergens,
          default_budget: budget,
        }),
      });
      onSaved(res.user);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl border border-zinc-200 w-full max-w-md p-6 space-y-4">
        <div className="font-bold text-base text-zinc-900">Edit Safety Profile</div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold text-zinc-600 block mb-1">City</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm bg-white"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-zinc-600 block mb-1">Budget (₹)</label>
            <input
              type="number"
              min={50}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="text-xs font-semibold text-zinc-600 block mb-1">Delivery Address</label>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-zinc-600 block mb-1.5">Diet</label>
          <div className="grid grid-cols-2 gap-2">
            {DIETS.map((d) => (
              <button
                key={d.value}
                type="button"
                onClick={() => setDiet(d.value)}
                className={`py-2 rounded-xl text-xs font-semibold border ${
                  diet === d.value
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                    : 'border-zinc-200 text-zinc-600'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="text-xs font-semibold text-zinc-600 block mb-1.5">Blocked Allergens</label>
          <div className="flex flex-wrap gap-1.5">
            {ALLERGENS.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => toggle(a)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                  allergens.includes(a)
                    ? 'bg-rose-50 border-rose-300 text-rose-700'
                    : 'bg-zinc-50 border-zinc-200 text-zinc-600'
                }`}
              >
                {a.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="flex-1 py-2.5 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600"
          >
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </div>
    </div>
  );
}
