import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTranscript, refOf, maskNames, unmaskDeep, withGivenNames } from '../src/transcript.js';

test('parses clova format', () => {
  const r = parseTranscript('참석자 1 00:12\n안녕하세요\n\n참석자 2 00:20\n네');
  assert.equal(r.utterances.length, 2);
  assert.deepEqual(r.utterances[0], { n: 1, speaker: '참석자 1', time: '00:12', text: '안녕하세요' });
  assert.deepEqual(r.speakers, ['참석자 1', '참석자 2']);
  assert.equal(r.hasTimes, true);
});

test('parses bracket format', () => {
  const r = parseTranscript('김교수 [01:02:03] SEM 찍어봐');
  assert.equal(r.utterances[0].time, '01:02:03');
  assert.equal(r.utterances[0].speaker, '김교수');
  assert.equal(r.utterances[0].text, 'SEM 찍어봐');
});

test('parses colon format without times', () => {
  const r = parseTranscript('지민: 내가 할게\n나: 오케이');
  assert.equal(r.hasTimes, false);
  assert.equal(refOf(r.utterances[1]), 'L2');
  assert.equal(r.utterances[0].speaker, '지민');
});

test('continuation line joins previous', () => {
  const r = parseTranscript('지민: 첫 줄\n둘째 줄');
  assert.equal(r.utterances.length, 1);
  assert.equal(r.utterances[0].text, '첫 줄 둘째 줄');
});

test('time-looking line is not a speaker', () => {
  const r = parseTranscript('12:30: 시작');
  assert.notEqual(r.utterances[0].speaker, '12');
  assert.equal(r.utterances[0].speaker, null);
});

test('masks longer names first', () => {
  const { masked, map } = maskNames('박지민과 지민', ['지민', '박지민']);
  const tags = masked.match(/\[이름[A-Z]+\]/g);
  assert.equal(tags.length, 2);
  assert.ok(!masked.includes('지민'));
  assert.equal(map[tags[0]], '박지민');
  assert.equal(map[tags[1]], '지민');
});

test('unmaskDeep restores nested', () => {
  const map = { '[이름A]': '박지민' };
  assert.deepEqual(unmaskDeep({ a: ['[이름A] 할 일'], b: 3 }, map), { a: ['박지민 할 일'], b: 3 });
});

test('colon line ending with a time stays colon format', () => {
  const r = parseTranscript('지민: 회의 12:30');
  assert.equal(r.utterances[0].speaker, '지민');
  assert.equal(r.utterances[0].text, '회의 12:30');
});

test('alias group shares one participant number', () => {
  const { masked, map } = maskNames('박지민: 인트로는 지민이가 해', ['박지민=지민', '도윤']);
  assert.equal(masked, '[이름A]: 인트로는 [이름A 별칭1]이가 해');
  assert.equal(map['[이름A]'], '박지민');
  assert.equal(map['[이름A 별칭1]'], '지민');
  assert.equal(unmaskDeep(masked, map), '박지민: 인트로는 지민이가 해');
});

test('clova speech line ending with a time is not a new speaker', () => {
  const r = parseTranscript('참석자 1 00:01\n그럼 내일 10:00\n\n참석자 2 00:05\n네');
  assert.equal(r.utterances.length, 2);
  assert.equal(r.utterances[0].text, '그럼 내일 10:00');
  assert.deepEqual(r.speakers, ['참석자 1', '참석자 2']);
});

test('bracketed time inside clova speech is not a new speaker', () => {
  const r = parseTranscript('참석자 1 00:01\n그건 [10:00] 이후에 하자\n\n참석자 2 00:05\n네');
  assert.deepEqual(r.speakers, ['참석자 1', '참석자 2']);
  assert.equal(r.utterances[0].text, '그건 [10:00] 이후에 하자');
});

test('zoom transcript uses the cue start time and skips cue lines', () => {
  const text = 'WEBVTT\n\n1\n23:14:19.120 --> 23:14:21.000\n김하늘: 여보세요.\n\n2\n23:14:19 --> 23:14:22\nJamie Park: 여보세요? 어.\n이어지는 말.\n';
  const { utterances, speakers, hasTimes } = parseTranscript(text);
  assert.equal(utterances.length, 2);
  assert.deepEqual(speakers, ['김하늘', 'Jamie Park']);
  assert.equal(hasTimes, true);
  assert.equal(utterances[0].time, '23:14:19');
  assert.equal(utterances[0].text, '여보세요.');
  assert.equal(utterances[1].time, '23:14:19');
  assert.equal(utterances[1].text, '여보세요? 어. 이어지는 말.');
});

test('mask tags never look like clova speaker labels', () => {
  const t = '참석자 1 00:02\n하은 씨, 시료는요?\n\n참석자 3 00:12\n서준입니다.';
  const { masked } = maskNames(t, ['하은', '서준']);
  assert.ok(!/\[참석자/.test(masked), masked);
  assert.match(masked, /\[이름A\] 씨/);
  assert.match(masked, /\[이름B\]입니다/);
});

test('time-first colon format reads speaker and time', () => {
  const r = parseTranscript('00:00:05 한서연: 자 시작할게요.\n00:01:02 최민재: 시료는 다 만들어 놨어요.\n이어지는 말');
  assert.deepEqual(r.speakers, ['한서연', '최민재']);
  assert.equal(r.utterances[0].time, '00:00:05');
  assert.equal(r.utterances[1].text, '시료는 다 만들어 놨어요. 이어지는 말');
  assert.equal(refOf(r.utterances[1]), '00:01:02');
});

test('time-first format also accepts brackets around the time', () => {
  const r = parseTranscript('[01:02] 최민재: 네.');
  assert.deepEqual(r.speakers, ['최민재']);
  assert.equal(r.utterances[0].time, '01:02');
});

test('three-syllable Korean names also hide the given name', () => {
  assert.deepEqual(withGivenNames(['최민재', '도윤', 'Jamie Park']), ['최민재=민재', '도윤', 'Jamie Park']);
  const { masked, map } = maskNames('최민재: 네\n한서연: 민재 씨가 해 주세요', withGivenNames(['최민재', '한서연']));
  assert.ok(!masked.includes('민재'), masked);
  assert.equal(unmaskDeep(masked, map), '최민재: 네\n한서연: 민재 씨가 해 주세요');
});
