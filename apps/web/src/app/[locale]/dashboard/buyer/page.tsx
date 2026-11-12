'use client';

import { useEffect, useState } from 'react';
import {
  buildTimeline,
  formatMoney,
  humanizeStatus,
  statusBadgeClass,
  type OrderStatus,
} from '@/lib/order-timeline';
import en from '@/i18n/messages/en.json';
import es from '@/i18n/messages/es.json';

const MESSAGES = { en, es } as const;
type Locale = keyof typeof MESSAGES;

interface Order {
  id: string;
  status: OrderStatus;
  amountTotal: string | number;
  currency?: string;
  createdAt?: string;
  listing?: { title?: string };
}

/** Resolves a dotted key like `timeline.border` against the message tree. */
function t(messages: unknown, key: string): string {
  const value = key
    .split('.')
    .reduce<unknown>(
      (acc, part) =>
        acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined,
      messages,
    );
  return typeof value === 'string' ? value : key;
}

interface PageProps {
  params?: { locale?: string };
}

export default function BuyerDashboard({ params }: PageProps) {
  const locale: Locale = params?.locale === 'es' ? 'es' : 'en';
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const messages = MESSAGES[locale] ?? MESSAGES.en;

  useEffect(() => {
    let cancelled = false;

    fetch('/api/v1/orders/buyer/orders')
      .then((res) => {
        if (!res.ok) throw new Error(`Request failed with ${res.status}`);
        return res.json();
      })
      .then((data: Order[]) => {
        if (!cancelled) setOrders(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setError(t(messages, 'dashboard.no_orders'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // `messages` is a stable module-level object per locale.
  }, [locale, messages]);

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <h1 className="mb-6 text-2xl font-bold">{t(messages, 'dashboard.buyer_title')}</h1>

      {loading && <p className="text-sm text-gray-500">…</p>}

      {!loading && (orders.length === 0 || error) && (
        <p className="text-sm text-gray-500">{t(messages, 'dashboard.no_orders')}</p>
      )}

      <div className="space-y-4">
        {orders.map((order) => {
          const timeline = buildTimeline(order.status);

          return (
            <article key={order.id} className="rounded-lg border bg-white p-4 shadow-sm">
              <header className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-bold">{order.listing?.title ?? order.id}</h2>
                  <p className="text-sm text-gray-500">
                    {t(messages, 'dashboard.order_id')}: {order.id}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${statusBadgeClass(order.status)}`}
                >
                  {t(messages, `status.${order.status}`) === `status.${order.status}`
                    ? humanizeStatus(order.status)
                    : t(messages, `status.${order.status}`)}
                </span>
              </header>

              {order.amountTotal !== undefined && (
                <p className="mt-2 text-sm font-semibold">
                  {formatMoney(order.amountTotal, order.currency ?? 'USD', locale)}
                </p>
              )}

              {/* Border-crossing timeline: advances to "Tijuana Border
                  Inspection" the moment status becomes AT_BORDER. */}
              <ol className="mt-6 flex items-start justify-between" aria-label="order progress">
                {timeline.map((stage, index) => (
                  <li key={stage.id} className="flex flex-1 flex-col items-center text-center">
                    <div className="flex w-full items-center">
                      <span
                        aria-hidden
                        className={`h-[2px] flex-1 ${
                          index === 0
                            ? 'bg-transparent'
                            : stage.state === 'upcoming'
                              ? 'bg-gray-200'
                              : 'bg-green-500'
                        }`}
                      />
                      <span
                        className={`mx-1 h-4 w-4 rounded-full ${
                          stage.state === 'complete'
                            ? 'bg-green-500'
                            : stage.state === 'current'
                              ? 'bg-blue-500 ring-2 ring-blue-200'
                              : stage.state === 'failed'
                                ? 'bg-red-500'
                                : 'bg-gray-200'
                        }`}
                      />
                      <span
                        aria-hidden
                        className={`h-[2px] flex-1 ${
                          index === timeline.length - 1
                            ? 'bg-transparent'
                            : stage.state === 'complete' || stage.state === 'current'
                              ? 'bg-green-500'
                              : 'bg-gray-200'
                        }`}
                      />
                    </div>
                    <span
                      className={`mt-1 text-[10px] leading-tight ${
                        stage.state === 'current'
                          ? 'font-bold text-blue-700'
                          : stage.state === 'upcoming'
                            ? 'text-gray-400'
                            : 'text-gray-700'
                      }`}
                    >
                      {t(messages, stage.labelKey)}
                    </span>
                  </li>
                ))}
              </ol>
            </article>
          );
        })}
      </div>
    </main>
  );
}
