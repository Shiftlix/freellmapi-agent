/// <reference types="vite/client" />
import en from './locales/en.json';

type LocaleBundle = Record<string, unknown>;

const rawModules = import.meta.glob('./locales/*.json', {
  eager: true,
  import: 'default'
}) as Record<string, LocaleBundle>;

const dictionaries: Record<string, Record<string, string>> = {};
export const AVAILABLE_LOCALES: Array<{ code: string; name: string }> = [];

for (const [filePath, bundle] of Object.entries(rawModules)) {
  const match = filePath.match(/\/([^/]+)\.json$/);
  if (!match) continue;
  const code = match[1].toLowerCase();
  const meta = bundle._meta as { name?: string } | undefined;
  const flat: Record<string, string> = {};

  for (const [k, v] of Object.entries(bundle)) {
    if (k !== '_meta' && typeof v === 'string') {
      flat[k] = v;
    }
  }

  dictionaries[code] = flat;
  AVAILABLE_LOCALES.push({
    code,
    name: meta?.name || code.toUpperCase()
  });
}

AVAILABLE_LOCALES.sort((a, b) => {
  if (a.code === 'en') return -1;
  if (b.code === 'en') return 1;
  return a.name.localeCompare(b.name);
});

const fallbackDict: Record<string, string> = Object.entries(en).reduce(
  (acc, [k, v]) => {
    if (typeof v === 'string') acc[k] = v;
    return acc;
  },
  {} as Record<string, string>
);

export function resolveActiveLocale(
  languageSetting: string,
  vscodeLanguage: string
): string {
  const setting = String(languageSetting || 'auto').toLowerCase().trim();
  if (setting !== 'auto' && dictionaries[setting]) {
    return setting;
  }

  const vsLang = String(vscodeLanguage || 'en').toLowerCase().trim();
  if (dictionaries[vsLang]) {
    return vsLang;
  }

  const baseLang = vsLang.split('-')[0];
  if (dictionaries[baseLang]) {
    return baseLang;
  }

  return 'en';
}

export type TranslateFn = (
  key: string,
  ...args: Array<string | number>
) => string;

export function createTranslator(locale: string): TranslateFn {
  const activeDict = dictionaries[locale] || fallbackDict;
  return (key: string, ...args: Array<string | number>): string => {
    let text = activeDict[key] ?? fallbackDict[key] ?? key;
    args.forEach((arg, idx) => {
      text = text.replace(new RegExp(`\\{${idx}\\}`, 'g'), String(arg));
    });
    return text;
  };
}