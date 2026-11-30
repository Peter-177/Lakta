// AI-authored (Claude Code), feature 009.
/** The real message files, for page tests. A missing key fails the test. */
import ar from '../../messages/ar.json';
import en from '../../messages/en.json';

export function translate(locale: string, namespace: string) {
  return (key: string, values: Record<string, string | number> = {}): string => {
    let node: unknown = locale === 'ar' ? ar : en;
    for (const part of `${namespace}.${key}`.split('.')) {
      node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`Missing message ${locale}: ${namespace}.${key}`);
    return node.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
  };
}

/** Use as `vi.mock('next-intl/server', async () => (await import(...)).nextIntlServerMock)`. */
export const nextIntlServerMock = {
  getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) =>
    translate(locale, namespace),
};
