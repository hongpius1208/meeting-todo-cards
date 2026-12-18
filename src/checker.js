// AI 답 파싱과 검사 (결정적 규칙만, AI 판단 없음)
import { refOf } from './transcript.js';

export const DETAIL_KEYS = ['what', 'due', 'condition', 'to_whom', 'specs'];
export const DETAIL_LABELS = { what: '무엇을', due: '언제까지', condition: '조건', to_whom: '누구에게', specs: '수치·사양' };
export const KINDS = ['새 할 일', '변경', '취소'];
export const STAGES = ['계획', '시료 준비', '시료 도착', '측정 완료', '해석 완료'];
export const NOT_APPLICABLE = '해당 없음';

const VALUE_TOKEN = /\d+(?:[.,:]\d+)?|[월화수목금토일]요일|오늘|내일|모레|이번\s?주|다음\s?주|주말/g;

export const norm = (s) => String(s ?? '').replace(/[\s"'“”‘’]+/g, ' ').trim();
const isStr = (v) => typeof v === 'string';

export function parseAnswer(raw) {
  const text = String(raw ?? '');
  const fenced = text.match(/```(?:json)?\s*\n([\s\S]*?)```/);
  let body = fenced ? fenced[1] : null;
  if (!body) {
    const a = text.indexOf('{');
    const b = text.lastIndexOf('}');
    body = a >= 0 && b > a ? text.slice(a, b + 1) : '';
  }
  try {
    const data = JSON.parse(body);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object');
    return { ok: true, data };
  } catch (e) {
    return {
      ok: false,
      errors: [{ code: 'JSON_PARSE', message: `AI 답에서 JSON을 읽지 못했어요. 답 전체를 다시 복사해 붙여넣어 주세요. (${e.message})` }],
    };
  }
}

function eachString(value, fn) {
  if (isStr(value)) fn(value);
  else if (Array.isArray(value)) value.forEach((v) => eachString(v, fn));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => eachString(v, fn));
}

export function checkAnswer(data, parsed, me) {
  const errors = [];
  const warnings = [];
  const err = (code, message, where = {}) => errors.push({ code, ...where, message });
  const warn = (code, message, where = {}) => warnings.push({ code, ...where, message });

  const utterances = parsed.utterances;
  const byRef = new Map(); // 같은 시각에 발언이 여럿일 수 있다
  utterances.forEach((u, i) => byRef.set(refOf(u), [...(byRef.get(refOf(u)) ?? []), i]));
  const fullText = norm(utterances.map((u) => u.text).join(' '));

  // 인용이 다음 발언까지 이어지는 것은 허용한다
  const quotedAt = (i, quote) => norm(`${utterances[i].text} ${utterances[i + 1]?.text ?? ''}`).includes(norm(quote));

  const checkEvidence = (ev, where, label) => {
    if (!ev || !isStr(ev.time) || !isStr(ev.quote)) {
      err('MISSING_FIELD', `${label}: 근거(time, quote)가 빠졌어요.`, where);
      return;
    }
    if (!byRef.has(ev.time)) warn('REF_NOT_FOUND', `${label}: 근거 시각 "${ev.time}"이 녹취록에 없어요.`, where);
    if (!fullText.includes(norm(ev.quote))) warn('QUOTE_NOT_FOUND', `${label}: 인용 "${ev.quote}"을 녹취록에서 찾을 수 없어요. AI가 지어낸 문장일 수 있어요.`, where);
    else if (byRef.has(ev.time) && !byRef.get(ev.time).some((i) => quotedAt(i, ev.quote))) warn('QUOTE_WRONG_PLACE', `${label}: 인용 "${ev.quote}"은 녹취록에 있지만 ${ev.time} 발언이 아니에요. 근거 위치를 확인하세요.`, where);
  };

  const isMine = (ev) => {
    const at = byRef.get(ev.time);
    if (!at) return true; // 시각 오류는 REF_NOT_FOUND로 따로 알림
    return at.some((i) => {
      const u = utterances[i];
      return u.speaker === me || u.text.includes(me) || utterances[i + 1]?.speaker === me;
    });
  };

  if (!Array.isArray(data.tasks)) err('MISSING_FIELD', '"tasks" 목록이 없어요.');
  const tasks = Array.isArray(data.tasks) ? data.tasks : [];

  tasks.forEach((t, ti) => {
    const where = { task: ti };
    const label = `할 일 ${ti + 1}${isStr(t?.title) && t.title ? ` "${t.title}"` : ''}`;
    if (!t || !isStr(t.title) || !t.title.trim()) err('MISSING_FIELD', `${label}: 제목이 없어요.`, where);
    if (!KINDS.includes(t?.kind)) err('BAD_KIND', `${label}: 종류 "${t?.kind}"는 ${KINDS.join(' / ')} 중 하나여야 해요.`, where);
    const evidence = Array.isArray(t?.evidence) ? t.evidence : [];
    if (!evidence.length) err('MISSING_FIELD', `${label}: 근거가 하나도 없어요.`, where);
    evidence.forEach((ev) => checkEvidence(ev, where, label));
    const valid = evidence.filter((ev) => ev && isStr(ev.time) && isStr(ev.quote));
    if (valid.length && !valid.some(isMine)) warn('NOT_MINE', `${label}: 근거 발언이 "${me}"에게 한 말인지 확실하지 않아요. 내 할 일이 맞는지 확인하세요.`, where);

    const details = t?.details && typeof t.details === 'object' ? t.details : null;
    const undecided = Array.isArray(t?.undecided) ? t.undecided : null;
    if (!undecided) err('MISSING_FIELD', `${label}: "undecided" 목록이 없어요.`, where);
    if (!details) {
      err('MISSING_FIELD', `${label}: 세부 칸(details)이 없어요.`, where);
      return;
    }
    const quotes = valid.map((ev) => ev.quote).join(' ');
    for (const key of DETAIL_KEYS) {
      const v = details[key];
      if (!isStr(v)) {
        err('MISSING_FIELD', `${label}: 세부 칸 "${DETAIL_LABELS[key]}"이 빠졌어요.`, where);
        continue;
      }
      const inUndecided = undecided?.includes(key);
      if (v.trim() === '' && undecided && !inUndecided) warn('EMPTY_NOT_UNDECIDED', `${label}: "${DETAIL_LABELS[key]}"이 비어 있는데 정해지지 않음 목록에 없어요.`, where);
      if (v.trim() !== '' && v !== NOT_APPLICABLE && inUndecided) warn('UNDECIDED_HAS_VALUE', `${label}: "${DETAIL_LABELS[key]}"이 정해지지 않음인데 값 "${v}"가 있어요.`, where);
      if (v === NOT_APPLICABLE) continue;
      for (const token of v.match(VALUE_TOKEN) ?? []) {
        if (!norm(quotes).includes(norm(token))) {
          warn('UNGROUNDED_VALUE', `${label}: "${DETAIL_LABELS[key]}"의 "${token}"이 근거 인용에 없어요. 미팅에서 정해진 값인지 확인하세요.`, where);
        }
      }
    }
    // 제안 기한은 미팅에서 나온 값이 아니라서 인용과 대조하지 않는다. 마감이 이미 정해졌으면 제안이 끼면 안 된다.
    const due = isStr(details.due) ? details.due.trim() : '';
    if (isStr(t.suggested_due) && t.suggested_due.trim() && due && due !== NOT_APPLICABLE) {
      warn('SUGGESTION_WITH_DUE', `${label}: 언제까지가 "${due}"로 정해졌는데 제안 기한 "${t.suggested_due}"도 있어요. 미팅에서 정한 마감을 따르세요.`, where);
    }
  });

  const seenTitle = new Map();
  const seenEvidence = new Map();
  tasks.forEach((t, ti) => {
    const title = norm(t?.title);
    const first = t?.evidence?.[0];
    const evKey = first ? `${first.time}|${norm(first.quote)}` : null;
    if (title && seenTitle.has(title)) warn('DUPLICATE', `할 일 ${ti + 1}: 할 일 ${seenTitle.get(title) + 1}과 제목이 같아요.`, { task: ti });
    else if (evKey && seenEvidence.has(evKey)) warn('DUPLICATE', `할 일 ${ti + 1}: 할 일 ${seenEvidence.get(evKey) + 1}과 근거가 같아요.`, { task: ti });
    if (title && !seenTitle.has(title)) seenTitle.set(title, ti);
    if (evKey && !seenEvidence.has(evKey)) seenEvidence.set(evKey, ti);
  });

  const conflicts = Array.isArray(data.conflicts) ? data.conflicts : [];
  conflicts.forEach((c, ci) => {
    const where = { conflict: ci };
    const label = `충돌 ${ci + 1}`;
    if (!isStr(c?.record) || !isStr(c?.question)) err('MISSING_FIELD', `${label}: 기록 내용이나 확인 질문이 빠졌어요.`, where);
    checkEvidence(c?.meeting, where, label);
    for (const key of ['stage_record', 'stage_meeting']) {
      // AI가 단계 뒤에 괄호 설명을 붙이는 일이 잦다(실사용). 앞이 다섯 단계 중 하나면 받는다.
      const v = isStr(c?.[key]) ? c[key].trim() : '';
      if (!STAGES.some((st) => v === st || v.startsWith(`${st} (`))) err('BAD_STAGE', `${label}: 단계 "${c?.[key]}"는 ${STAGES.join(' / ')} 중 하나여야 해요.`, where);
    }
  });

  const related = Array.isArray(data.not_mine_but_related) ? data.not_mine_but_related : [];
  related.forEach((r, ri) => checkEvidence(r, { related: ri }, `선행조건 ${ri + 1}`));

  eachString(data, (s) => {
    const v = s.trim();
    if (v === '...' || v.startsWith('예:') || v.includes('녹취록 원문 그대로')) {
      err('PLACEHOLDER', `형식 예시 값 "${v}"이 그대로 남아 있어요. AI 답이 형식만 따라 한 것일 수 있어요.`);
    }
  });

  return { errors, warnings };
}
