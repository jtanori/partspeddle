'use client';

import { useEffect, useState } from 'react';
import { formatMoney, statusBadgeClass, type OrderStatus } from '@/lib/order-timeline';
import en from '@/i18n/messages/en.json';
import es from '@/i18n/messages/es.json';

const MESSAGES = { en, es } as const;
type Locale = keyof typeof MESSAGES;

interface InventoryItem {
  id: string;
  title: string;
  price: string | number;
  status: 'DRAFT' | 'ACTIVE' | 'SOLD' | 'RESERVED' | 'PENDING_REVIEW' | 'DELETED';
}

interface Stats {
  active: number;
  sold: number;
  draft: number;
  earningsCents?: number;
}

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

export default function SellerDashboard({ params }: PageProps) {
  const locale: Locale = params?.locale === 'es' ? 'es' : 'en';
  const [stats, setStats] = useState<Stats>({ active: 0, sold: 0, draft: 0 });
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const messages = MESSAGES[locale] ?? MESSAGES.en;

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      fetch('/api/v1/listings/seller/stats').then((r) => (r.ok ? r.json() : null)),
      fetch('/api/v1/listings/seller/inventory').then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([statsData, inventoryData]) => {
        if (cancelled) return;
        if (statsData) setStats(statsData as Stats);
        setInventory(Array.isArray(inventoryData) ? (inventoryData as InventoryItem[]) : []);
      })
      .catch(() => {
        /* the empty state is rendered below */
      });

    return () => {
      cancelled = true;
    };
  }, [locale, messages]);

  const cards: Array<{ key: string; value: number; accent: string }> = [
    { key: 'dashboard.active_listings', value: stats.active, accent: 'border-green-500' },
    { key: 'dashboard.parts_sold', value: stats.sold, accent: 'border-blue-500' },
    { key: 'dashboard.drafts', value: stats.draft, accent: 'border-yellow-500' },
    {
      key: 'dashboard.earnings',
      value: (stats.earningsCents ?? 0) / 100,
      accent: 'border-purple-500',
    },
  ];

  return (
    <main className="min-h-screen bg-gray-50 p-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
        <h1 className="mb-6 text-2xl font-bold text-gray-800">
          {t(messages, 'dashboard.seller_title')}
        </h1>

        {/* Mobile-first: one column on phones, three on tablet+. */}
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((card) => (
            <div
              key={card.key}
              className={`rounded-xl border-b-4 bg-white p-6 shadow-sm ${card.accent}`}
            >
              <p className="text-sm text-gray-500">{t(messages, card.key)}</p>
              <h2 className="text-3xl font-black">
                {card.key === 'dashboard.earnings'
                  ? formatMoney(card.value, 'USD', locale)
                  : card.value}
              </h2>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
          <table className="w-full min-w-[32rem] text-left">
            <thead className="bg-gray-100 text-sm text-gray-600">
              <tr>
                <th className="p-4">{t(messages, 'dashboard.part_title')}</th>
                <th className="p-4">{t(messages, 'dashboard.price')}</th>
                <th className="p-4">{t(messages, 'dashboard.status')}</th>
                <th className="p-4">{t(messages, 'dashboard.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {inventory.map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="p-4 font-medium">{item.title}</td>
                  <td className="p-4">{formatMoney(item.price, 'USD', locale)}</td>
                  <td className="p-4">
                    <span
                      className={`rounded px-2 py-1 text-xs ${statusBadgeClass(item.status as OrderStatus)}`}
                    >
                      {item.status}
                    </span>
                  </td>
                  <td className="p-4">
                    <button className="text-sm text-blue-600 hover:underline">
                      {item.status === 'ACTIVE'
                        ? t(messages, 'dashboard.unpublish')
                        : t(messages, 'dashboard.publish')}
                    </button>
                  </td>
                </tr>
              ))}
              {inventory.length === 0 && (
                <tr>
                  <td colSpan={4} className="p-6 text-center text-sm text-gray-500">
                    {t(messages, 'dashboard.no_orders')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
