// 화면 연결 (브라우저 전용). 빌드 결과에서 INSTRUCTIONS, EXAMPLES와 다른 모듈 함수는 전역이다.

const $ = (id) => document.getElementById(id);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c);
  return el;
}

const state = {
  parsed: null,     // parseTranscript 결과 (원문)
  maskMap: {},      // 가림 표기 → 원래 이름
  tasks: [],        // 화면에서 고치는 작업본 [{...task, _checked}]
  data: null,       // 마지막으로 검사 통과한 AI 답
  warnings: [],
};
const store = createStore(window.localStorage);

function currentKey() {
  const title = $('m-title').value.trim() || '이름 없는 미팅';
  const date = $('m-date').value || new Date().toISOString().slice(0, 10);
  return { key: meetingKey(title, date), title, date };
}

// ---------- 1. 입력 ----------
function refreshSpeakers(preferred) {
  state.parsed = parseTranscript($('transcript').value);
  const sel = $('me');
  const prev = preferred ?? sel.value;
  sel.replaceChildren();
  if (!state.parsed.speakers.length) {
    sel.append(h('option', { value: '' }, '녹취록을 먼저 넣어 주세요'));
    return;
  }
  sel.append(h('option', { value: '' }, '선택해 주세요'));
  for (const s of state.parsed.speakers) sel.append(h('option', { value: s, selected: s === prev }, s));
}

function loadExample(id) {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) return;
  $('transcript').value = ex.transcript;
  $('records').value = ex.records || '';
  $('records').closest('details').open = Boolean(ex.records);
  $('m-title').value = ex.label;
  $('m-date').value = '2026-12-11';
  $('mask-names').value = (ex.names || []).join(', ');
  refreshSpeakers(ex.me);
  restoreSaved();
}

function namesToMask() {
  const extra = $('mask-names').value.split(',').map((s) => s.trim()).filter(Boolean);
  const speakers = (state.parsed?.speakers ?? []).filter((s) => !/^참석자\s*\d+$/.test(s));
  return [...speakers, ...extra];
}

function makePrompt() {
  const transcript = $('transcript').value;
  const me = $('me').value;
  if (!transcript.trim()) throw new Error('녹취록을 먼저 넣어 주세요.');
  if (!me) throw new Error('"이 중 나는 누구인가요?"에서 나를 골라 주세요.');
  let t = transcript, r = $('records').value, m = me;
  state.maskMap = {};
  if ($('mask').checked) {
    const names = namesToMask();
    const masked = maskNames([t, r, m].join('\u0000'), names);
    [t, r, m] = masked.masked.split('\u0000');
    state.maskMap = masked.map;
  }
  return buildPrompt({ instructions: INSTRUCTIONS, transcriptText: t, me: m, records: r });
}

// ---------- 2. AI 답 처리 ----------
function showIssues(errors, warnings = []) {
  const list = $('errors');
  list.replaceChildren(
    ...errors.map((e) => h('li', {}, e.message)),
    ...warnings.filter((w) => w.task == null).map((w) => h('li', { class: 'warn' }, w.message)),
  );
}

function handleAnswer(raw, aiName) {
  const me = $('me').value;
  if (!state.parsed || !me) {
    showIssues([{ message: '녹취록과 "나"를 먼저 정해 주세요.' }]);
    return;
  }
  const parsed = parseAnswer(raw);
  if (!parsed.ok) {
    showIssues(parsed.errors);
    return;
  }
  const data = unmaskDeep(parsed.data, state.maskMap);
  const { errors, warnings } = checkAnswer(data, state.parsed, me);
  showIssues(errors, warnings);
  if (errors.length) {
    renderResults();
    return;
  }
  const { key } = currentKey();
  store.saveGenerated(key, data, aiName || '알 수 없음');
  setWorking(data, warnings);
}

function setWorking(data, warnings) {
  state.data = data;
  state.warnings = warnings;
  state.tasks = (data.tasks || []).map((t) => ({ ...structuredClone(t), _checked: false }));
  renderResults();
}

function restoreSaved() {
  const { key } = currentKey();
  const rec = store.load(key);
  if (rec.generated && state.parsed) {
    const { warnings } = checkAnswer(rec.generated.data, state.parsed, $('me').value);
    setWorking(rec.generated.data, warnings);
  } else {
    state.data = null;
    state.tasks = [];
    renderResults();
  }
}

// ---------- 3. 결과 화면 ----------
function taskCard(t, i, diff) {
  const warnings = state.warnings.filter((w) => w.task === i);
  const badge = diff?.added.includes(i) ? h('span', { class: 'badge new' }, '새로 생김')
    : diff?.changed.includes(i) ? h('span', { class: 'badge changed' }, '승인본과 다름') : null;

  const fields = DETAIL_KEYS.flatMap((key) => {
    const v = t.details?.[key] ?? '';
    const undecided = !v.trim();
    const input = h('input', {
      type: 'text', value: v,
      class: undecided ? 'undecided' : v === NOT_APPLICABLE ? 'na' : '',
      placeholder: '정해지지 않음',
      'aria-label': `${t.title} ${DETAIL_LABELS[key]}`,
      oninput: (e) => {
        t.details[key] = e.target.value;
        t.undecided = DETAIL_KEYS.filter((k) => !(t.details[k] ?? '').trim());
        e.target.className = e.target.value.trim() ? (e.target.value === NOT_APPLICABLE ? 'na' : '') : 'undecided';
      },
    });
    return [h('span', { class: 'k' }, DETAIL_LABELS[key]), input];
  });

  return h('article', { class: `card${t._checked ? ' approved' : ''}` },
    warnings.length ? h('ul', { class: 'issues' }, warnings.map((w) => h('li', { class: 'warn' }, w.message))) : null,
    h('div', { class: 'card-head' },
      h('input', { type: 'checkbox', checked: t._checked, 'aria-label': `${t.title} 승인`, onchange: (e) => { t._checked = e.target.checked; e.target.closest('.card').classList.toggle('approved', t._checked); } }),
      h('input', { type: 'text', class: 'title', value: t.title, 'aria-label': '할 일 제목', oninput: (e) => { t.title = e.target.value; } }),
      t.kind && t.kind !== '새 할 일' ? h('span', { class: 'badge' }, t.kind) : null,
      badge,
    ),
    h('div', { class: 'fields' }, fields),
    t.hedge ? h('p', { class: 'hedge' }, `유보 표현: "${t.hedge}"`) : null,
    h('ul', { class: 'evidence' }, (t.evidence || []).map((ev) => h('li', {}, h('span', { class: 't' }, ev.time), `"${ev.quote}"`))),
    h('div', { class: 'card-foot' },
      h('span', { class: 'hint' }, '체크한 카드만 승인본에 들어갑니다'),
      h('button', { class: 'danger', onclick: () => { state.tasks.splice(i, 1); state.warnings = state.warnings.filter((w) => w.task !== i).map((w) => (w.task > i ? { ...w, task: w.task - 1 } : w)); renderResults(); } }, '카드 삭제'),
    ),
  );
}

function renderResults() {
  const root = $('results');
  root.replaceChildren();
  const { key } = currentKey();
  const rec = store.load(key);

  if (!state.data) {
    root.append(h('p', { class: 'empty' }, '녹취록을 넣고 AI 답을 확인하면 여기에 내 할 일 카드가 나옵니다.'));
    if (rec.approved) root.append(approvedBox(rec));
    return;
  }

  let diff = null;
  let removed = [];
  if (rec.approved) {
    const d = diffTasks(rec.approved.tasks, state.tasks);
    diff = { added: d.added.map((t) => state.tasks.indexOf(t)), changed: d.changed.map((c) => state.tasks.indexOf(c.after)) };
    removed = d.removed;
  }

  root.append(h('h2', {}, `내 할 일 ${state.tasks.length}개`));
  if (!state.tasks.length) root.append(h('p', { class: 'empty' }, 'AI가 내 할 일을 찾지 못했어요. "나"를 제대로 골랐는지 확인해 주세요.'));
  state.tasks.forEach((t, i) => root.append(taskCard(t, i, diff)));

  const conflicts = state.data.conflicts || [];
  if (conflicts.length) {
    root.append(h('h2', {}, '기록과 다름 (보류)'));
    root.append(h('ul', { class: 'side-list' }, conflicts.map((c) => h('li', {},
      h('div', {}, `기록: ${c.record} (${c.stage_record})`),
      h('div', {}, h('span', { class: 't', style: 'color:var(--pen);font-weight:700' }, c.meeting?.time), ` "${c.meeting?.quote}" (${c.stage_meeting})`),
      h('div', { class: 'q' }, `확인할 것: ${c.question}`),
    ))));
  }

  const related = state.data.not_mine_but_related || [];
  if (related.length) {
    root.append(h('h2', {}, '내 일의 선행조건 (다른 사람 일)'));
    root.append(h('ul', { class: 'side-list' }, related.map((r) => h('li', {},
      h('span', { style: 'color:var(--pen);font-weight:700;margin-right:6px' }, r.time), `"${r.quote}"`, h('div', { class: 'hint' }, r.why),
    ))));
  }

  if (removed.length) {
    root.append(h('h2', {}, '승인본에 있었는데 이번 결과에 없는 것'));
    root.append(h('ul', { class: 'side-list' }, removed.map((t) => h('li', {}, t.title))));
  }

  root.append(h('div', { class: 'actions' },
    h('button', { class: 'primary', onclick: approve }, '승인본 저장'),
    h('button', { onclick: exportMd, disabled: !rec.approved }, '승인본 .md로 내보내기'),
    h('button', { class: 'danger', onclick: clearMeeting }, '이 미팅 데이터 지우기'),
  ));
  if (rec.approved) root.append(approvedBox(rec));
}

function approvedBox(rec) {
  return h('div', { class: 'approved-box', style: 'margin-top:16px' },
    h('strong', {}, `저장된 승인본 (${new Date(rec.approved.at).toLocaleString('ko-KR')})`),
    h('ul', {}, rec.approved.tasks.map((t) => h('li', {}, t.title))),
    h('div', { class: 'hint' }, '다시 생성해도 승인본은 바뀌지 않아요. [승인본 저장]을 눌러야 바뀝니다.'),
  );
}

// ---------- 4. 승인과 내보내기 ----------
function approve() {
  const checked = state.tasks.filter((t) => t._checked).map(({ _checked, ...t }) => t);
  if (!checked.length) {
    alert('승인할 카드에 체크해 주세요.');
    return;
  }
  const { key } = currentKey();
  if (store.load(key).approved && !confirm('이미 저장된 승인본이 있어요. 지금 체크한 카드로 바꿀까요?')) return;
  store.approve(key, checked);
  renderResults();
}

function exportMd() {
  const { key, title, date } = currentKey();
  const md = toMarkdown(store.load(key), { title, date });
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${date}_${title}_할일.md` });
  document.body.append(a);
  a.click();
  a.remove();
}

function clearMeeting() {
  const { key, title } = currentKey();
  if (!confirm(`"${title}"의 생성본과 승인본을 이 브라우저에서 지울까요?`)) return;
  store.clear(key);
  state.data = null;
  state.tasks = [];
  renderResults();
}

// ---------- 연결 ----------
function selectTab(which) {
  for (const t of ['copy', 'auto']) {
    $(`tab-${t}`).setAttribute('aria-selected', String(t === which));
    $(`pane-${t}`).hidden = t !== which;
  }
}

function init() {
  for (const ex of EXAMPLES) $('example').append(h('option', { value: ex.id }, ex.label));
  $('m-date').value = new Date().toISOString().slice(0, 10);
  $('example').addEventListener('change', (e) => loadExample(e.target.value));
  $('transcript').addEventListener('input', () => refreshSpeakers());
  $('me').addEventListener('change', restoreSaved);
  $('m-title').addEventListener('change', restoreSaved);
  $('m-date').addEventListener('change', restoreSaved);
  $('file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $('transcript').value = await f.text();
    if (!$('m-title').value) $('m-title').value = f.name.replace(/\.txt$/i, '');
    refreshSpeakers();
  });
  $('copy-prompt').addEventListener('click', async () => {
    try {
      const prompt = makePrompt();
      await navigator.clipboard.writeText(prompt);
      $('copy-status').className = 'status ok';
      $('copy-status').textContent = `복사했어요 (${prompt.length.toLocaleString()}자). 이제 AI 대화창에 붙여넣으세요.`;
    } catch (err) {
      $('copy-status').className = 'status';
      $('copy-status').textContent = err.message;
    }
  });
  $('check-answer').addEventListener('click', () => {
    if (!$('answer').value.trim()) {
      showIssues([{ message: 'AI 답을 먼저 붙여넣어 주세요.' }]);
      return;
    }
    handleAnswer($('answer').value, $('ai-name').value.trim());
  });
  $('tab-copy').addEventListener('click', () => selectTab('copy'));
  $('tab-auto').addEventListener('click', () => selectTab('auto'));
  if (typeof initAuto === 'function') initAuto({ makePrompt, handleAnswer });
  renderResults();
}

init();
