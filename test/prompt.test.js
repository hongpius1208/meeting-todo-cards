import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPrompt } from '../src/prompt.js';

const instructions = readFileSync('src/instructions.md', 'utf8');

test('includes me and transcript', () => {
  const p = buildPrompt({ instructions, transcriptText: '참석자 2 00:08\nSEM은 어제 찍었습니다.', me: '참석자 2' });
  assert.match(p, /## 나\n참석자 2/);
  assert.match(p, /SEM은 어제 찍었습니다\./);
  assert.ok(p.startsWith(instructions.trim()));
});

test('adds line refs when no times', () => {
  const p = buildPrompt({ instructions, transcriptText: '지민: 해줘\n승완: 응', me: '승완' });
  assert.match(p, /^L1 지민: 해줘$/m);
  assert.match(p, /^L2 승완: 응$/m);
});

test('keeps transcript as-is when it has times', () => {
  const t = '참석자 1 00:03\n시작하죠.';
  const p = buildPrompt({ instructions, transcriptText: t, me: '참석자 2' });
  assert.ok(p.includes(t));
  assert.doesNotMatch(p, /^L1 /m);
});

test('records section only when given', () => {
  const base = { instructions, transcriptText: '지민: 해줘', me: '승완' };
  assert.doesNotMatch(buildPrompt({ ...base, records: '' }), /^## 내 실험 기록$/m);
  assert.match(buildPrompt({ ...base, records: '## Status\n- 다음 작업: x' }), /## 내 실험 기록\n## Status/);
});

test('ends with output section', () => {
  const p = buildPrompt({ instructions, transcriptText: '지민: 해줘', me: '승완' });
  assert.match(p, /## 출력\n[^]*JSON[^]*$/);
});

test('instructions contain rules', () => {
  for (const word of ['"suggested_due"', '정해지지 않음', '해당 없음', '유보', '어느 쪽도 고르지', '시료 도착', '"undecided"', '"not_mine_but_related"']) {
    assert.ok(instructions.includes(word), word);
  }
});

test('instructions split separately finishable tasks', () => {
  assert.match(instructions, /따로 끝낼 수 있는 일은 카드를 나눈다/);
  assert.match(instructions, /그 일에 대해 말한 마감만/);
  assert.doesNotMatch(instructions, /모두 모아 한 카드에 넣고/);
});
