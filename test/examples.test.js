import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTranscript, refOf } from '../src/transcript.js';

const read = (f) => readFileSync(`examples/${f}`, 'utf8');
const examples = JSON.parse(read('examples.json'));

function refsInKey(md) {
  return [...md.matchAll(/\b(\d{2}:\d{2}|L\d+)\b/g)].map((m) => m[1]);
}

for (const ex of examples) {
  test(`${ex.id} parses and "me" is a speaker`, () => {
    const parsed = parseTranscript(read(ex.transcript));
    assert.ok(parsed.speakers.includes(ex.me), parsed.speakers.join(','));
    assert.equal(parsed.hasTimes, ['M1', 'M3a'].includes(ex.id));
  });

  test(`${ex.id} answer key refs exist in transcript`, () => {
    const parsed = parseTranscript(read(ex.transcript));
    const refs = new Set(parsed.utterances.map(refOf));
    const key = read(`${ex.id}_정답표.md`);
    const missing = refsInKey(key).filter((r) => !refs.has(r));
    assert.deepEqual(missing, []);
  });
}
