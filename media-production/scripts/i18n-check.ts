import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(process.cwd(), 'messages');

/** Every message, by its full path: a key can be missing at any depth. */
function paths(node: object, prefix = ''): string[] {
  return Object.entries(node).flatMap(([key, value]) =>
    value && typeof value === 'object' ? paths(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

function loadKeys(locale: string): Set<string> {
  const raw = readFileSync(join(root, `${locale}.json`), 'utf-8');
  return new Set(paths(JSON.parse(raw)));
}

const arKeys = loadKeys('ar');
const enKeys = loadKeys('en');

let missing = 0;

for (const key of arKeys) {
  if (!enKeys.has(key)) {
    console.error(`MISSING in en.json: ${key}`);
    missing++;
  }
}

for (const key of enKeys) {
  if (!arKeys.has(key)) {
    console.error(`MISSING in ar.json: ${key}`);
    missing++;
  }
}

if (missing > 0) {
  console.error(`\n${missing} missing key(s) found.`);
  process.exit(1);
} else {
  console.log(`✓ All ${arKeys.size} keys present in both ar.json and en.json`);
}
