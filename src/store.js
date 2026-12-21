// 생성본과 승인본을 따로 저장하고, 비교하고, 승인본을 .md로 내보낸다.
import { DETAIL_KEYS, DETAIL_LABELS, norm } from './checker.js';

export function meetingKey(title, date) {
  return `mt:${String(title).trim()}|${date}`;
}

const RECORDS_KEY = 'records:v1';

export function createStore(backend) {
  const read = (key) => {
    const raw = backend.getItem(key);
    return raw ? JSON.parse(raw) : { generated: null, approved: null };
  };
  const write = (key, rec) => backend.setItem(key, JSON.stringify(rec));
  const now = () => new Date().toISOString();

  return {
    load: read,
    saveGenerated(key, data, ai) {
      const rec = read(key);
      rec.generated = { data, at: now(), ai };
      write(key, rec);
    },
    approve(key, tasks) {
      const rec = read(key);
      rec.approved = { tasks, at: now() };
      write(key, rec);
    },
    clear(key) {
      backend.removeItem(key);
    },
    // 내 실험 기록(Status/BRIEF)은 미팅과 따로, 사용자가 "기억하기"를 켰을 때만 저장한다.
    loadRecords: () => backend.getItem(RECORDS_KEY),
    saveRecords: (text) => backend.setItem(RECORDS_KEY, String(text)),
    forgetRecords: () => backend.removeItem(RECORDS_KEY),
  };
}

const sameTask = (a, b) =>
  JSON.stringify(a.details) === JSON.stringify(b.details) &&
  JSON.stringify([...(a.undecided ?? [])].sort()) === JSON.stringify([...(b.undecided ?? [])].sort());

const evidenceKey = (t) => {
  const ev = t.evidence?.[0];
  return ev ? `${ev.time}|${norm(ev.quote)}` : null;
};

// 제목으로 먼저 짝짓고, 남은 카드는 첫 근거가 같으면 제목만 바뀐 같은 카드로 본다.
// 한 발언에서 할 일이 여럿 나온 경우에는 어느 카드인지 알 수 없으므로 짝짓지 않는다.
export function diffTasks(approvedTasks, generatedTasks) {
  const before = new Map(approvedTasks.map((t) => [norm(t.title), t]));
  const after = new Map(generatedTasks.map((t) => [norm(t.title), t]));
  const unmatched = [...before].filter(([k]) => !after.has(k)).map(([, t]) => t);
  const once = (tasks, key) => tasks.filter((t) => evidenceKey(t) === key).length === 1;
  const added = [];
  const changed = [];
  for (const [k, t] of after) {
    if (!before.has(k)) {
      const key = evidenceKey(t);
      const i = key && once(approvedTasks, key) && once(generatedTasks, key) ? unmatched.findIndex((b) => evidenceKey(b) === key) : -1;
      if (i < 0) added.push(t);
      else changed.push({ before: unmatched.splice(i, 1)[0], after: t });
    } else if (!sameTask(before.get(k), t)) changed.push({ before: before.get(k), after: t });
  }
  return { added, removed: unmatched, changed };
}

export function toMarkdown(record, { title, date }) {
  const lines = [`# ${title} (${date}) 내 할 일`, ''];
  if (record.generated) lines.push(`- 생성: ${record.generated.at} (${record.generated.ai})`);
  if (!record.approved) {
    lines.push('', '확정한 할 일이 없어요. 카드를 확인하고 [확정하기]를 먼저 눌러 주세요.');
    return lines.join('\n') + '\n';
  }
  lines.push(`- 확정: ${record.approved.at}`, '');
  for (const t of record.approved.tasks) {
    lines.push(`- [ ] ${t.title}${t.kind && t.kind !== '새 할 일' ? ` (${t.kind})` : ''}`);
    for (const key of DETAIL_KEYS) {
      const v = t.details?.[key] ?? '';
      const hint = key === 'due' && !v.trim() && t.suggested_due?.trim() ? ` (제안: ${t.suggested_due.trim()})` : '';
      lines.push(`  - ${DETAIL_LABELS[key]}: ${v.trim() ? v : '정해지지 않음'}${hint}`);
    }
    if (t.hedge) lines.push(`  - 확실하지 않은 말: ${t.hedge}`);
    for (const ev of t.evidence ?? []) lines.push(`  - 근거 [${ev.time}] "${ev.quote}"`);
  }
  return lines.join('\n') + '\n';
}
