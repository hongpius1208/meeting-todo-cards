import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTranscript } from '../src/transcript.js';
import { parseAnswer, checkAnswer } from '../src/checker.js';

const parsed = parseTranscript(readFileSync('examples/M2_동기미팅.txt', 'utf8'));
const good = readFileSync('test/fixtures/answer_M2_good.txt', 'utf8');
const ME = '승완';

const goodData = () => parseAnswer(good).data;
const codes = (issues) => issues.map((i) => i.code);
function check(mutate) {
  const data = goodData();
  mutate(data);
  return checkAnswer(data, parsed, ME);
}

test('parses fenced json with prose around', () => {
  const r = parseAnswer(good);
  assert.equal(r.ok, true);
  assert.equal(r.data.tasks.length, 2);
});

test('parses bare json with prose around', () => {
  const r = parseAnswer('결과: {"tasks": []} 이상');
  assert.equal(r.ok, true);
});

test('parse failure', () => {
  const r = parseAnswer('{tasks:');
  assert.equal(r.ok, false);
  assert.deepEqual(codes(r.errors), ['JSON_PARSE']);
});

test('good answer has no errors or warnings', () => {
  const r = checkAnswer(goodData(), parsed, ME);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test('missing field', () => {
  const r = check((d) => { delete d.tasks[0].details.due; });
  assert.ok(codes(r.errors).includes('MISSING_FIELD'));
});

test('bad kind', () => {
  const r = check((d) => { d.tasks[0].kind = '할 일'; });
  assert.ok(codes(r.errors).includes('BAD_KIND'));
});

test('placeholder rejected', () => {
  const r = check((d) => { d.tasks[0].title = '...'; });
  assert.ok(codes(r.errors).includes('PLACEHOLDER'));
});

test('quote found despite whitespace and quote marks', () => {
  const r = check((d) => { d.tasks[0].evidence[1].quote = '“승완아 방법 파트는\n슬라이드  다섯 장 안으로 해줘.”'; });
  assert.ok(!codes(r.warnings).includes('QUOTE_NOT_FOUND'));
});

test('fabricated quote warned', () => {
  const r = check((d) => { d.tasks[0].evidence[0].quote = '방법 파트는 금요일까지 해'; });
  const w = r.warnings.find((i) => i.code === 'QUOTE_NOT_FOUND');
  assert.equal(w.task, 0);
});

test('line ref accepted, unknown ref warned', () => {
  assert.ok(!codes(check(() => {}).warnings).includes('REF_NOT_FOUND'));
  const r = check((d) => { d.tasks[1].evidence[0].time = 'L999'; });
  assert.ok(codes(r.warnings).includes('REF_NOT_FOUND'));
});

test('not mine warned', () => {
  const r = check((d) => {
    d.tasks[1].evidence = [{ time: 'L4', quote: '그럼 결과는 도윤이, 결론은 내가.' }];
  });
  assert.ok(codes(r.warnings).includes('NOT_MINE'));
});

test('invented due warned', () => {
  const r = check((d) => { d.tasks[1].details.due = '금요일'; d.tasks[1].undecided = []; });
  assert.ok(codes(r.warnings).includes('UNGROUNDED_VALUE'));
});

test('empty detail must be undecided', () => {
  const r = check((d) => { d.tasks[1].undecided = []; });
  assert.ok(codes(r.warnings).includes('EMPTY_NOT_UNDECIDED'));
});

test('undecided with value warned', () => {
  const r = check((d) => { d.tasks[0].undecided = ['specs']; });
  assert.ok(codes(r.warnings).includes('UNDECIDED_HAS_VALUE'));
});

test('duplicate warned', () => {
  const r = check((d) => { d.tasks.push(structuredClone(d.tasks[1])); });
  assert.ok(codes(r.warnings).includes('DUPLICATE'));
});

test('bad stage', () => {
  const r = check((d) => {
    d.conflicts.push({
      record: '기록', meeting: { time: 'L3', quote: '나는 실험 방법 파트 할게.' },
      stage_record: '분석중', stage_meeting: '측정 완료', question: '확인?',
    });
  });
  const e = r.errors.find((i) => i.code === 'BAD_STAGE');
  assert.equal(e.conflict, 0);
});

test('valid stage followed by a note in parentheses is accepted', () => {
  const r = check((d) => {
    d.conflicts.push({
      record: '기록', meeting: { time: 'L3', quote: '나는 실험 방법 파트 할게.' },
      stage_record: '시료 준비 (준비 중)', stage_meeting: '시료 준비 (6개 다 만들어 놨다고 말함. 시료 도착은 말하지 않음)', question: '확인?',
    });
  });
  assert.equal(r.errors.filter((i) => i.code === 'BAD_STAGE').length, 0);
});

test('unknown stage with a note is still an error', () => {
  const r = check((d) => {
    d.conflicts.push({
      record: '기록', meeting: { time: 'L3', quote: '나는 실험 방법 파트 할게.' },
      stage_record: '분석중 (메모)', stage_meeting: '시료 준비중', question: '확인?',
    });
  });
  assert.equal(r.errors.filter((i) => i.code === 'BAD_STAGE').length, 2);
});

test('messages are korean', () => {
  const r = check((d) => { d.tasks[0].title = '...'; });
  assert.match(r.errors[0].message, /[가-힣]/);
});

test('real quote cited at the wrong place is warned', () => {
  const r = check((d) => { d.tasks[1].evidence[0].time = 'L1'; });
  const w = r.warnings.find((i) => i.code === 'QUOTE_WRONG_PLACE');
  assert.equal(w.task, 1);
  assert.ok(!codes(r.warnings).includes('QUOTE_NOT_FOUND'));
});

test('quote running into the next utterance is accepted', () => {
  const p = parseTranscript('지민 [00:01] 승완아 메일 보내고\n지민 [00:02] 사진도 줘');
  const d = goodData();
  d.tasks = [d.tasks[0]];
  d.tasks[0].evidence = [{ time: '00:01', quote: '메일 보내고 사진도 줘' }];
  assert.ok(!codes(checkAnswer(d, p, ME).warnings).includes('QUOTE_WRONG_PLACE'));
});

test('two utterances at the same time are both considered', () => {
  const p = parseTranscript('승완 [00:01] 메일은 내가 보낼게\n지민 [00:01] 좋아\n도윤 [00:02] 응');
  const d = goodData();
  d.tasks = [d.tasks[0]];
  d.tasks[0].evidence = [{ time: '00:01', quote: '메일은 내가 보낼게' }];
  const c = codes(checkAnswer(d, p, ME).warnings);
  assert.ok(!c.includes('NOT_MINE'));
  assert.ok(!c.includes('QUOTE_WRONG_PLACE'));
});

test('suggested due on undecided due is not checked against quotes', () => {
  const r = check((d) => {
    const t = d.tasks.find((x) => x.details.due === '');
    t.suggested_due = '12월 20일 (발표 전날)';
  });
  assert.deepEqual(codes(r.warnings), []);
});

test('suggested due next to a decided due is flagged', () => {
  const r = check((d) => {
    const t = d.tasks.find((x) => x.details.due !== '');
    t.suggested_due = '이번 주';
  });
  assert.deepEqual(codes(r.warnings), ['SUGGESTION_WITH_DUE']);
});
