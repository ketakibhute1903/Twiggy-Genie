import React from 'react';
import { Bike, CheckCircle2, ChefHat, Clock, MapPin, PackageCheck, XCircle } from 'lucide-react';
import type { OrderRecord, OrderStatus } from '../types';

const STEPS: Array<{ status: OrderStatus; label: string; icon: React.ComponentType<any> }> = [
  { status: 'PLACED', label: 'Placed', icon: PackageCheck },
  { status: 'ACCEPTED', label: 'Accepted', icon: CheckCircle2 },
  { status: 'PREPARING', label: 'Preparing', icon: ChefHat },
  { status: 'OUT_FOR_DELIVERY', label: 'On the way', icon: Bike },
  { status: 'DELIVERED', label: 'Delivered', icon: MapPin },
];

export function OrderTrackerCard({
  order,
  onCancel,
}: {
  order: OrderRecord;
  onCancel?: (orderId: string) => void;
}) {
  const isCancelled = order.status === 'CANCELLED';
  const currentIdx = STEPS.findIndex((s) => s.status === order.status);
  const canCancel = ['PLACED', 'ACCEPTED', 'PREPARING'].includes(order.status);

  return (
    <div className="rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50/90 via-white to-amber-50/60 p-4 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-zinc-900 text-white">
              {order.id}
            </span>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                isCancelled
                  ? 'bg-rose-100 text-rose-800'
                  : order.status === 'DELIVERED'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-orange-100 text-orange-800'
              }`}
            >
              {!isCancelled && order.status !== 'DELIVERED' && (
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-orange-500 mr-1.5 animate-pulse-dot" />
              )}
              {order.status.replace(/_/g, ' ')}
            </span>
          </div>
          <div className="text-sm font-bold text-zinc-900 mt-1">{order.restaurant_name}</div>
          <div className="text-xs text-zinc-500 flex items-center gap-2 mt-0.5">
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3" /> ETA {order.eta_minutes} min
            </span>
            <span>•</span>
            <span className="font-semibold text-zinc-700">₹{order.total}</span>
          </div>
        </div>
        {canCancel && onCancel && (
          <button
            type="button"
            onClick={() => onCancel(order.id)}
            className="text-xs font-semibold text-rose-600 hover:text-rose-800 px-2.5 py-1 rounded-lg border border-rose-200 hover:bg-rose-50 transition"
          >
            Cancel
          </button>
        )}
      </div>

      {isCancelled ? (
        <div className="flex items-center gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{order.cancel_reason || 'This order was cancelled.'}</span>
        </div>
      ) : (
        <div className="grid grid-cols-5 gap-1 pt-1">
          {STEPS.map((step, idx) => {
            const done = idx <= currentIdx;
            const active = idx === currentIdx;
            const Icon = step.icon;
            return (
              <div key={step.status} className="flex flex-col items-center text-center gap-1">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                    active
                      ? 'bg-orange-500 text-white shadow-md shadow-orange-500/30 ring-4 ring-orange-100'
                      : done
                        ? 'bg-emerald-500 text-white'
                        : 'bg-zinc-100 text-zinc-400'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <span className={`text-[10px] font-semibold leading-tight ${done ? 'text-zinc-900' : 'text-zinc-400'}`}>
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {order.rider_name && !isCancelled && (
        <div className="text-xs bg-white/80 border border-zinc-200 rounded-xl px-3 py-2 flex items-center justify-between">
          <span className="text-zinc-600">
            Rider: <strong className="text-zinc-900">{order.rider_name}</strong>
          </span>
          <span className="font-mono text-zinc-500">{order.rider_phone}</span>
        </div>
      )}
    </div>
  );
}
