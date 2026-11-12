import type { Metadata } from 'next';
import { LOCALES, type Locale } from '@/lib/locale';

export const metadata: Metadata = {
  title: 'PartsPeddle — Used OEM Auto Parts Marketplace',
  description: 'Find quality OEM auto parts from trusted Mexican junkyards.',
};

/** Pre-render both locales so the first paint needs no client JS. */
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export default function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { locale?: string };
}) {
  const locale: Locale = params?.locale === 'es' ? 'es' : 'en';

  return (
    // `lang` drives screen-reader pronunciation and browser hyphenation; the
    // root layout cannot know the locale, so it is set here.
    <div lang={locale} data-locale={locale}>
      {children}
    </div>
  );
}
