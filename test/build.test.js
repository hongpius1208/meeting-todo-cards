import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

test('build produces single file', () => {
  execSync('node build.mjs');
  assert.ok(existsSync('dist/index.html'));
  const html = readFileSync('dist/index.html', 'utf8');
  assert.doesNotMatch(html, /<script[^>]+src=/);
  assert.doesNotMatch(html, /<link[^>]+href="http/);
  assert.doesNotMatch(html, /^export /m);
  assert.doesNotMatch(html, /^import /m);
  assert.match(html, /const INSTRUCTIONS = /);
});
