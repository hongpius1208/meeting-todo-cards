import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meetingKey, createStore, diffTasks, toMarkdown } from '../src/store.js';

function memoryBackend() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), size: () => m.size };
}
const task = (title, due = '', extra = {}) => ({
  title, kind: '새 할 일',
  evidence: [{ time: 'L3', quote: '나는 실험 방법 파트 할게.' }],
  details: { what: title.trim(), due, condition: '해당 없음', to_whom: '해당 없음', specs: '해당 없음' },
  undecided: due ? [] : ['due'], hedge: '', ...extra,
});
const KEY = meetingKey(' 세미나 준비 ', '2026-12-11');

test('meetingKey trims title', () => {
  assert.equal(KEY, 'mt:세미나 준비|2026-12-11');
});

test('empty load', () => {
  assert.deepEqual(createStore(memoryBackend()).load(KEY), { generated: null, approved: null });
});

test('regenerate keeps approved', () => {
  const store = createStore(memoryBackend());
  store.saveGenerated(KEY, { tasks: [task('A')] }, 'Claude');
  store.approve(KEY, [task('A', '17일 밤')]);
  store.saveGenerated(KEY, { tasks: [task('B')] }, 'ChatGPT');
  const rec = store.load(KEY);
  assert.deepEqual(rec.approved.tasks, [task('A', '17일 밤')]);
  assert.equal(rec.generated.ai, 'ChatGPT');
  assert.equal(rec.generated.data.tasks[0].title, 'B');
  assert.match(rec.approved.at, /^\d{4}-\d{2}-\d{2}T/);
});

test('diff detects added removed changed', () => {
  const d = diffTasks(
    [task('슬라이드'), task('메일'), task('사진')],
    [task('슬라이드', '17일 밤'), task(' 메일 '), task('Figure 2')],
  );
  assert.deepEqual(d.added.map((t) => t.title), ['Figure 2']);
  assert.deepEqual(d.removed.map((t) => t.title), ['사진']);
  assert.equal(d.changed.length, 1);
  assert.equal(d.changed[0].after.details.due, '17일 밤');
});

test('markdown uses approved only and marks undecided', () => {
  const store = createStore(memoryBackend());
  store.saveGenerated(KEY, { tasks: [task('메일'), task('생성본에만')] }, 'Claude');
  store.approve(KEY, [task('메일')]);
  const md = toMarkdown(store.load(KEY), { title: '세미나 준비', date: '2026-12-11' });
  assert.match(md, /- \[ \] 메일/);
  assert.doesNotMatch(md, /생성본에만/);
  assert.match(md, /언제까지: 정해지지 않음/);
  assert.match(md, /\[L3\] "나는 실험 방법 파트 할게\."/);
  assert.match(md, /생성: .+ \(Claude\)/);
  assert.match(md, /확정: /);
});

test('markdown without approval says so', () => {
  const store = createStore(memoryBackend());
  store.saveGenerated(KEY, { tasks: [task('메일')] }, 'Claude');
  assert.match(toMarkdown(store.load(KEY), { title: 't', date: 'd' }), /확정한 할 일이 없어요/);
});

test('clear removes both', () => {
  const backend = memoryBackend();
  const store = createStore(backend);
  store.saveGenerated(KEY, { tasks: [] }, 'Claude');
  store.approve(KEY, []);
  store.clear(KEY);
  assert.deepEqual(store.load(KEY), { generated: null, approved: null });
  assert.equal(backend.size(), 0);
});

test('retitled card with the same evidence is changed, not removed plus added', () => {
  const ev = (quote) => ({ evidence: [{ time: 'L9', quote }] });
  const d = diffTasks(
    [task('지도교수님께 메일', '', ev('메일 보내 줘')), task('사진', '', ev('사진 찍어 줘'))],
    [task('메일 보내기', '', ev('메일 보내 줘')), task('Figure 2', '', ev('그림 그려 줘'))],
  );
  assert.deepEqual(d.changed.map((c) => [c.before.title, c.after.title]), [['지도교수님께 메일', '메일 보내기']]);
  assert.deepEqual(d.added.map((t) => t.title), ['Figure 2']);
  assert.deepEqual(d.removed.map((t) => t.title), ['사진']);
});

test('markdown shows suggested due apart from meeting due', () => {
  const store = createStore(memoryBackend());
  store.approve(KEY, [task('메일', '', { suggested_due: '이번 주 금요일' }), task('슬라이드', '17일 밤', { suggested_due: '무시' })]);
  const md = toMarkdown(store.load(KEY), { title: 't', date: 'd' });
  assert.match(md, /언제까지: 정해지지 않음 \(제안: 이번 주 금요일\)/);
  assert.match(md, /언제까지: 17일 밤\n/);
  assert.doesNotMatch(md, /무시/);
});

test('records are remembered apart from meetings and can be forgotten', () => {
  const backend = memoryBackend();
  const store = createStore(backend);
  assert.equal(store.loadRecords(), null);
  store.saveRecords('## Status\n- 다음 작업: LFA');
  store.saveGenerated(KEY, { tasks: [] }, 'Claude');
  assert.equal(createStore(backend).loadRecords(), '## Status\n- 다음 작업: LFA');
  store.clear(KEY);
  assert.equal(store.loadRecords(), '## Status\n- 다음 작업: LFA');
  store.forgetRecords();
  assert.equal(store.loadRecords(), null);
});

test('markdown labels uncertain words in plain language', () => {
  const store = createStore(memoryBackend());
  store.approve(KEY, [task('측정', '금요일', { hedge: '아마 200 nm' })]);
  const md = toMarkdown(store.load(KEY), { title: 't', date: 'd' });
  assert.match(md, /확실하지 않은 말: 아마 200 nm/);
  assert.doesNotMatch(md, /유보/);
});
