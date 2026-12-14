import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callClaude, DEFAULT_MODEL } from '../src/api.js';

function fakeFetch(status, body) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { impl, calls };
}

test('sends required headers and body', async () => {
  const { impl, calls } = fakeFetch(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }] });
  await callClaude({ apiKey: 'sk-test', prompt: '안녕', fetchImpl: impl });
  const { url, init } = calls[0];
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['x-api-key'], 'sk-test');
  assert.equal(init.headers['anthropic-version'], '2023-06-01');
  assert.equal(init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(init.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  const body = JSON.parse(init.body);
  assert.equal(body.model, DEFAULT_MODEL);
  assert.equal(DEFAULT_MODEL, 'claude-opus-5-5');
  assert.equal(body.fallbacks, 'default');
  assert.deepEqual(body.messages, [{ role: 'user', content: '안녕' }]);
  assert.equal(body.max_tokens, 16000);
});

test('joins text blocks and skips thinking', async () => {
  const { impl } = fakeFetch(200, { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'a' }, { type: 'text', text: 'b' }] });
  assert.equal(await callClaude({ apiKey: 'k', prompt: 'p', fetchImpl: impl }), 'ab');
});

test('throws korean error on 401', async () => {
  const { impl } = fakeFetch(401, { error: { message: 'invalid x-api-key' } });
  await assert.rejects(callClaude({ apiKey: 'bad', prompt: 'p', fetchImpl: impl }), (e) => /401/.test(e.message) && /키/.test(e.message));
});

test('throws korean error on refusal', async () => {
  const { impl } = fakeFetch(200, { stop_reason: 'refusal', content: [] });
  await assert.rejects(callClaude({ apiKey: 'k', prompt: 'p', fetchImpl: impl }), (e) => /거절/.test(e.message));
});

test('throws when output was cut off', async () => {
  const { impl } = fakeFetch(200, { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{' }] });
  await assert.rejects(callClaude({ apiKey: 'k', prompt: 'p', fetchImpl: impl }), (e) => /잘렸/.test(e.message));
});

test('requires key', async () => {
  await assert.rejects(callClaude({ apiKey: ' ', prompt: 'p', fetchImpl: async () => { throw new Error('no'); } }), /API 키/);
});
