/**
 * برابری نرمال‌سازی فارسی TS (server/neighborhood/text.ts) با Python (kernel/text_fa.py)
 * روی بردارهای مشترک kernel/tests/fa_vectors.json. همین فایل را kernel/tests/test_text_fa.py هم می‌خواند.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { PROJECT_ROOT } from '../paths';
import { matchKey, normalizeFa } from './text';

const vectors = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'kernel', 'tests', 'fa_vectors.json'), 'utf8')).vectors as Array<{ input: string; normalize_fa: string; match_key: string }>;

test('shared Persian normalization vectors exist', () => {
  assert.ok(vectors.length >= 14);
});

for (const v of vectors) {
  test(`normalizeFa/matchKey parity: ${JSON.stringify(v.input)}`, () => {
    assert.equal(normalizeFa(v.input), v.normalize_fa);
    assert.equal(matchKey(v.input), v.match_key);
  });
}
