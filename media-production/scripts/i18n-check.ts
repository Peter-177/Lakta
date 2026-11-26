import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(process.cwd(), 'messages');

function loadKeys(locale: string): Set<string> {
  const raw = readFileSync(join(root, `${locale}.json`), 'utf-8');
  return new Set(Object.keys(JSON.parse(raw)));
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
