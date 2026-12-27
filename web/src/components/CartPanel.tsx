import React, { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Users,
} from 'lucide-react';
import type { CartSummary, OrderRecord } from '../types';
import { OrderTrackerCard } from './OrderTrackerCard';

export function CartPanel({
  cart,
  activeOrder,
  busy,
  onUpdateQty,
  onClear,
  onPreview,
  onPlaceOrder,
  onCancelOrder,
}: {
  cart: CartSummary | null;
  activeOrder: OrderRecord | null;
  busy: boolean;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClear: () => void;
  onPreview: () => Promise<void>;
  onPlaceOrder: (confirmationId: string, highValueConfirmed: boolean) => Promise<void>;
  onCancelOrder: (orderId: string) => void;
}) {
  const [highValAck, setHighValAck] = useState(false);

  const budgetPct = cart && cart.default_budget > 0 ? Math.min(100, (cart.total / cart.default_budget) * 100) : 0;

  return (
    <aside className="flex flex-col h-full bg-white border-l border-zinc-200/80">
      <div className="px-4 py-3.5 border-b border-zinc-200/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4.5 h-4.5 text-orange-500" />
          <h2 className="font-bold text-sm text-zinc-900">Live Cart</h2>
          {cart && cart.item_count > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 text-[11px] font-bold">
              {cart.item_count}
            </span>
          )}
        </div>
        {cart && cart.items.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setHighValAck(false);
              onClear();
            }}
            className="text-xs text-zinc-400 hover:text-rose-600 flex items-center gap-1 transition"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-4">
        {!cart || cart.items.length === 0 ? (
          <div className="text-center py-10 px-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-orange-50 flex items-center justify-center mb-3">
              <ShoppingBag className="w-6 h-6 text-orange-400" />
            </div>
            <div className="text-sm font-semibold text-zinc-700">Your cart is empty</div>
            <p className="text-xs text-zinc-400 mt-1">
              Ask Genie what you’re craving or add safe dishes from the Catalog tab.
            </p>
          </div>
        ) : (
          <>
            <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-zinc-900 truncate">{cart.restaurant_name}</div>
                <span className="flex items-center gap-1 text-[11px] text-zinc-500 shrink-0">
                  <Clock className="w-3 h-3" /> {cart.eta_minutes}m
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 text-[11px]">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700 font-medium">
                  {cart.safety_ok ? 'Diet & allergen checks passed' : 'Safety alert detected'}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              {cart.items.map((item) => (
                <div
                  key={item.dish_id}
                  className="rounded-xl border border-zinc-200/80 p-2.5 bg-white hover:border-orange-200 transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            item.veg_type === 'veg'
                              ? 'bg-emerald-500'
                              : item.veg_type === 'egg'
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                          }`}
                        />
                        <span className="text-xs font-semibold text-zinc-900 truncate">{item.name}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] text-zinc-500">
                        <span>₹{item.unit_price}</span>
                        {item.jain_friendly && (
                          <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 font-semibold">
                            Jain
                          </span>
                        )}
                        {item.spice_level > 0 && <span>🌶️ {item.spice_level}/5</span>}
                        {item.added_by && (
                          <span className="px-1.5 rounded bg-indigo-50 text-indigo-700 font-semibold flex items-center gap-0.5">
                            <Users className="w-2.5 h-2.5" /> {item.added_by}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-xs font-bold text-zinc-900 shrink-0">₹{item.line_total}</div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 mt-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setHighValAck(false);
                        onUpdateQty(item.dish_id, item.quantity - 1);
                      }}
                      className="w-6 h-6 rounded-lg border border-zinc-200 flex items-center justify-center text-zinc-600 hover:bg-zinc-100 transition"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-6 text-center text-xs font-bold">{item.quantity}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setHighValAck(false);
                        onUpdateQty(item.dish_id, item.quantity + 1);
                      }}
                      className="w-6 h-6 rounded-lg border border-zinc-200 flex items-center justify-center text-zinc-600 hover:bg-zinc-100 transition"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Budget Meter */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-zinc-500 font-medium">Budget usage</span>
                <span className={cart.exceeds_budget ? 'text-amber-700 font-bold' : 'text-zinc-700 font-semibold'}>
                  ₹{cart.total} / ₹{cart.default_budget}
                </span>
              </div>
              <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    cart.requires_high_value_confirmation
                      ? 'bg-rose-500'
                      : cart.exceeds_budget
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </div>

            {cart.requires_high_value_confirmation && (
              <div className="rounded-xl bg-amber-50 border border-amber-300 p-2.5 text-[11px] text-amber-900 flex gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong>High-value guardrail:</strong> Order exceeds ₹{cart.high_value_threshold}. Explicit
                  double confirmation is required before placing.
                </div>
              </div>
            )}

            {/* Bill Breakdown */}
            <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-zinc-600">
                <span>Subtotal</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between text-zinc-600">
                <span>Delivery fee {cart.subtotal >= 499 ? '(Free!)' : ''}</span>
                <span>₹{cart.delivery_fee}</span>
              </div>
              <div className="flex justify-between text-zinc-600">
                <span>GST (5%)</span>
                <span>₹{cart.tax}</span>
              </div>
              <div className="border-t border-zinc-200 pt-1.5 flex justify-between font-extrabold text-zinc-900 text-sm">
                <span>Total</span>
                <span>₹{cart.total}</span>
              </div>
            </div>
          </>
        )}

        {/* Active Live Order Tracker */}
        {activeOrder && (
          <div className="pt-2 border-t border-zinc-200/70 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              Live Order Tracker
            </div>
            <OrderTrackerCard order={activeOrder} onCancel={onCancelOrder} />
          </div>
        )}
      </div>

      {/* Cart CTA */}
      {cart && cart.items.length > 0 && (
        <div className="p-4 border-t border-zinc-200/80 bg-zinc-50/70 space-y-2">
          {!cart.active_confirmation_id ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setHighValAck(false);
                void onPreview();
              }}
              className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-xs font-bold hover:bg-zinc-800 transition disabled:opacity-60"
            >
              Preview Order & Get Confirmation ID
            </button>
          ) : cart.requires_high_value_confirmation && !highValAck ? (
            <div className="space-y-2">
              <div className="font-mono text-[10px] text-center text-zinc-500 truncate">
                ID: {cart.active_confirmation_id}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setHighValAck(true)}
                className="w-full py-2.5 rounded-xl bg-amber-500 text-white text-xs font-bold hover:bg-amber-600 transition"
              >
                Step 1/2: Acknowledge ₹{cart.total} Order
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="font-mono text-[10px] text-center text-emerald-700 truncate">
                Locked ID: {cart.active_confirmation_id}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onPlaceOrder(cart.active_confirmation_id!, highValAck)}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white text-xs font-bold shadow-md shadow-orange-500/25 hover:brightness-105 transition disabled:opacity-60"
              >
                {cart.requires_high_value_confirmation
                  ? `Step 2/2: Confirm & Place ₹${cart.total}`
                  : `Confirm & Place Order · ₹${cart.total}`}
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
