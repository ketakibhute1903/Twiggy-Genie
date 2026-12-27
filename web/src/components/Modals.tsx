import React, { useEffect, useState } from 'react';
import { Check, Copy, Link2, ShieldAlert, Terminal, Users, X } from 'lucide-react';
import { apiFetch } from '../api';
import type { GroupOrderView, UserProfile } from '../types';

function ModalShell({
  title,
  icon,
  onClose,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl border border-zinc-200 w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5 font-bold text-zinc-900">
            {icon}
            {title}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-100 text-zinc-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto scrollbar-thin space-y-4">{children}</div>
      </div>
    </div>
  );
}

export function McpModal({ user, onClose }: { user: UserProfile; onClose: () => void }) {
  const [token, setToken] = useState<string>('');
  const [copied, setCopied] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const origin = window.location.origin;
  const mcpUrl = `${origin}/mcp`;

  const generateEvalToken = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/eval/token', {
        method: 'POST',
        body: JSON.stringify({
          diet: user.diet,
          allergens: user.allergens,
          city: user.city,
          budget: user.default_budget,
        }),
      });
      setToken(res.token);
    } finally {
      setLoading(false);
    }
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  const configSnippet = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token || '<PASTE_TOKEN_HERE>'}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <ModalShell
      title="Connect Any AI Assistant via MCP"
      icon={<Terminal className="w-5 h-5 text-orange-500" />}
      onClose={onClose}
    >
      <p className="text-xs text-zinc-600 leading-relaxed">
        Twiggy exposes a stateless <strong>Streamable HTTP MCP server</strong> at{' '}
        <code className="px-1.5 py-0.5 rounded bg-zinc-100 font-mono text-[11px]">{mcpUrl}</code>.
        Generate a scoped bearer token below to connect Claude Desktop, Cursor, or MCP Inspector.
      </p>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-zinc-700">1. Mint Test Bearer Token</span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void generateEvalToken()}
            className="px-3 py-1.5 rounded-lg bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 transition"
          >
            {loading ? 'Minting...' : 'Generate via /api/eval/token'}
          </button>
        </div>
        {token && (
          <div className="relative">
            <pre className="font-mono text-[11px] bg-zinc-900 text-emerald-300 rounded-xl p-3 pr-10 overflow-x-auto">
              {token}
            </pre>
            <button
              type="button"
              onClick={() => copyText('token', token)}
              className="absolute right-2 top-2 p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
            >
              {copied === 'token' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-zinc-700">2. MCP Client Configuration (Cursor / Claude)</span>
          <button
            type="button"
            onClick={() => copyText('cfg', configSnippet)}
            className="text-xs text-orange-600 font-semibold flex items-center gap-1"
          >
            {copied === 'cfg' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied === 'cfg' ? 'Copied' : 'Copy JSON'}
          </button>
        </div>
        <pre className="font-mono text-[11px] bg-zinc-900 text-zinc-100 rounded-xl p-3 overflow-x-auto">
          {configSnippet}
        </pre>
      </div>

      <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3 text-xs text-zinc-600">
        <strong>Exposed MCP tools:</strong>{' '}
        <span className="font-mono text-[11px]">
          search_restaurants, get_menu, add_to_cart, update_cart_item, remove_from_cart, clear_cart, view_cart,
          preview_order, place_order, track_order, cancel_order
        </span>
      </div>
    </ModalShell>
  );
}

export function GroupOrderModal({
  onClose,
  onMerged,
}: {
  onClose: () => void;
  onMerged: (msg: string) => void;
}) {
  const [groups, setGroups] = useState<GroupOrderView[]>([]);
  const [title, setTitle] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await apiFetch<{ groups: GroupOrderView[] }>('/api/group-orders');
    setGroups(res.groups);
  };

  useEffect(() => {
    void load();
  }, []);

  const create = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/group-orders', {
        method: 'POST',
        body: JSON.stringify({ title: title || undefined }),
      });
      setTitle('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const merge = async (code: string) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ added: number; blocked: Array<{ dish_name: string; reason: string }> }>(
        `/api/group-orders/${code}/merge`,
        { method: 'POST' }
      );
      const blockNote =
        res.blocked.length > 0 ? ` (${res.blocked.length} blocked by your safety guardrails)` : '';
      onMerged(`Merged ${res.added} group order item(s) into your cart${blockNote}.`);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title="Group Orders (Shared Link)"
      icon={<Users className="w-5 h-5 text-indigo-500" />}
      onClose={onClose}
    >
      <p className="text-xs text-zinc-600">
        Create a shareable link so friends can pick dishes without logging in. When you merge to your cart,
        Twiggy enforces your diet & allergen guardrails automatically.
      </p>
      <div className="flex gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Friday Team Lunch"
          className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-400"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void create()}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition"
        >
          Create Link
        </button>
      </div>

      <div className="space-y-3">
        {groups.length === 0 ? (
          <div className="text-center py-6 text-xs text-zinc-400">No group orders yet.</div>
        ) : (
          groups.map((g) => {
            const url = `${window.location.origin}/group/${g.code}`;
            return (
              <div key={g.code} className="rounded-2xl border border-zinc-200 p-4 space-y-2.5 bg-zinc-50/50">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-zinc-900">{g.title}</div>
                    <div className="text-[11px] text-zinc-500">
                      Code <span className="font-mono font-semibold">{g.code}</span> · {g.member_count} friend(s) ·{' '}
                      {g.items.length} item(s) · ₹{g.total}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                    {g.status}
                  </span>
                </div>

                {g.items.length > 0 && (
                  <div className="text-xs space-y-1 bg-white rounded-xl p-2.5 border border-zinc-200/80">
                    {g.items.map((it) => (
                      <div key={it.id} className="flex justify-between">
                        <span>
                          <strong>{it.member_name}:</strong> {it.dish_name} ×{it.quantity}
                        </span>
                        <span className="font-semibold">₹{it.unit_price * it.quantity}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(url);
                      setCopied(g.code);
                      setTimeout(() => setCopied(null), 1500);
                    }}
                    className="flex-1 py-1.5 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50 flex items-center justify-center gap-1.5"
                  >
                    {copied === g.code ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
                    {copied === g.code ? 'Link Copied!' : 'Copy Share Link'}
                  </button>
                  {g.status === 'OPEN' && g.items.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void merge(g.code)}
                      className="flex-1 py-1.5 rounded-lg bg-orange-500 text-white text-xs font-bold hover:bg-orange-600"
                    >
                      Merge to My Cart
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </ModalShell>
  );
}

export function AuditModal({ onClose }: { onClose: () => void }) {
  const [events, setEvents] = useState<Array<{ id: number; event_type: string; detail: string; created_at: string }>>([]);

  useEffect(() => {
    void apiFetch<{ events: any[] }>('/api/security-audit').then((r) => setEvents(r.events));
  }, []);

  return (
    <ModalShell
      title="Safety & Guardrail Audit Log"
      icon={<ShieldAlert className="w-5 h-5 text-emerald-600" />}
      onClose={onClose}
    >
      <p className="text-xs text-zinc-600">
        Every blocked allergen trap, diet violation, closed restaurant attempt, invalid confirmation ID, and
        high-value guardrail check is logged here in real time.
      </p>
      {events.length === 0 ? (
        <div className="text-center py-8 text-xs text-zinc-400">
          No blocked events yet. Try asking for prawn curry or an unconfirmed order!
        </div>
      ) : (
        <div className="space-y-2">
          {events.map((ev) => (
            <div key={ev.id} className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-rose-800">{ev.event_type}</span>
                <span className="text-[10px] text-zinc-500">
                  {new Date(ev.created_at).toLocaleTimeString()}
                </span>
              </div>
              <div className="text-zinc-700">{ev.detail}</div>
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  );
}
