import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCodes } from './check-poster.mjs';

test('extractCodes reads codes printed with a typographic hyphen', () => {
  const codes = extractCodes('AZ‐900   AI‐901\nDP-900 MB‑310');
  assert.deepEqual([...codes].sort(), ['AI-901', 'AZ-900', 'DP-900', 'MB-310']);
});

test('extractCodes skips known legend codes', () => {
  assert.deepEqual([...extractCodes('MB‐300 AZ-104')], ['AZ-104']);
});
