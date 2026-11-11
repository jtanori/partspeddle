const dictionaries = {
  en: () => import('../i18n/messages/en.json').then((module) => module.default),
  es: () => import('../i18n/messages/es.json').then((module) => module.default),
};

export const getDictionary = async (locale: 'en' | 'es') => dictionaries[locale]();
