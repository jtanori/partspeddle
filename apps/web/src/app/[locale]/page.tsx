import { getDictionary } from '@/lib/get-dictionary';
import type { Locale } from '@/lib/locale';

/**
 * Localised landing page.
 *
 * Rendered on the server so the browser receives fully translated markup on
 * the first byte — no flash of untranslated content after a client redirect.
 */
export default async function LocaleHome({ params }: { params: { locale?: string } }) {
  const locale: Locale = params?.locale === 'es' ? 'es' : 'en';
  const dict = await getDictionary(locale);

  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-3xl font-bold">🔧 PartsPeddle</h1>
      <p className="mt-2 text-gray-600">{dict.common.search}</p>
      <nav className="mt-6 flex gap-4 text-sm">
        <a href={`/${locale}/dashboard/buyer`} className="text-blue-600 hover:underline">
          {locale === 'es' ? 'Mis pedidos' : 'My orders'}
        </a>
        <a href={`/${locale}/dashboard/seller`} className="text-blue-600 hover:underline">
          {locale === 'es' ? 'Administrar yonke' : 'Yard management'}
        </a>
      </nav>
    </main>
  );
}
