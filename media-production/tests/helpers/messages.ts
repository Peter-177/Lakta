// AI-authored (Claude Code), feature 009.
/** The real message files, for page tests. A missing key fails the test. */
import ar from '../../messages/ar.json';
import en from '../../messages/en.json';

export function translate(locale: string, namespace: string) {
  const missing = (key: string) => new Error(`Missing message ${locale}: ${namespace}.${key}`);
  const find = (key: string): unknown => {
    let node: unknown = locale === 'ar' ? ar : en;
    for (const part of `${namespace}.${key}`.split('.')) {
      node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (node === undefined) throw missing(key);
    return node;
  };
  const t = (key: string, values: Record<string, string | number> = {}): string => {
    const node = find(key);
    if (typeof node !== 'string') throw missing(key);
    return node.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
  };
  /** `raw` gives a message or a group as written, like next-intl's `t.raw`. */
  return Object.assign(t, { raw: find });
}

/** Use as `vi.mock('next-intl/server', async () => (await import(...)).nextIntlServerMock)`. */
export const nextIntlServerMock = {
  getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) =>
    translate(locale, namespace),
};
