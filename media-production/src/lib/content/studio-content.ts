import { readFile } from 'fs/promises';
import { join } from 'path';

export type StudioContentName =
  | 'studio-directions'
  | 'preparation-guidelines'
  | 'cancellation-policy';

/**
 * Reads studio-supplied text from src/content/studio. Returns null while a file still
 * holds only its placeholder comment, so pages and emails can say so instead of
 * showing nothing or invented details.
 */
export async function readStudioContent(
  name: StudioContentName,
  locale: 'ar' | 'en',
): Promise<string | null> {
  try {
    const raw = await readFile(
      join(process.cwd(), 'src', 'content', 'studio', `${name}.${locale}.md`),
      'utf-8',
    );
    const text = raw.replace(/﻿/g, '').replace(/<!--[\s\S]*?-->/g, '').trim();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}
