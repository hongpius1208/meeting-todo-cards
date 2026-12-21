async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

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
    const has = $('transcript').value.trim();
    sel.append(h('option', { value: '' }, has ? '말한 사람을 못 찾았어요' : '녹취록을 먼저 넣어 주세요'));
    return;
  }
  sel.append(h('option', { value: '' }, '선택해 주세요'));
  // 클로바노트처럼 "참석자 1/2/3"만 있으면 누가 나인지 모르니, 처음 한 말을 같이 보여 준다.
  const firstLine = (s) => {
    const u = state.parsed.utterances.find((x) => x.speaker === s && x.text);
    if (!u) return '';
    return u.text.length > 26 ? `${u.text.slice(0, 26)}…` : u.text;
  };
  for (const s of state.parsed.speakers) {
    const q = firstLine(s);
    sel.append(h('option', { value: s, selected: s === prev }, q ? `${s}: "${q}"` : s));
  }
}

function loadExample(id) {
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) return;
  $('transcript').value = ex.transcript;
  $('records').value = ex.records || '';
  $('m-title').value = ex.label;
  $('m-date').value = '2026-12-11';
  $('mask-names').value = (ex.names || []).join(', ');
  refreshSpeakers(ex.me);
  restoreSaved();
}

function namesToMask() {
  const extra = $('mask-names').value.split(',').map((s) => s.trim()).filter(Boolean);
  const speakers = (state.parsed?.speakers ?? []).filter((s) => !/^참석자\s*\d+$/.test(s));
  return [...withGivenNames(speakers), ...extra];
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
    goStep(1);
    return;
  }
  const data = unmaskDeep(parsed.data, state.maskMap);
  const { errors, warnings } = checkAnswer(data, state.parsed, me);
  showIssues(errors, warnings);
  if (errors.length) {
    renderResults();
    goStep(1);
    return;
  }
  const { key } = currentKey();
  store.saveGenerated(key, data, aiName || '알 수 없음');
  $('errors').replaceChildren();
  setWorking(data, warnings);
  goStep(2);
}

// ---------- 단계 이동: 한 번에 한 단계만 보인다 ----------
function goStep(n) {
  document.querySelectorAll('section.step').forEach((sec) => { sec.hidden = sec.dataset.step !== String(n); });
  document.querySelectorAll('.stepper button').forEach((b) => {
    if (b.dataset.go === String(n)) b.setAttribute('aria-current', 'step');
    else b.removeAttribute('aria-current');
  });
  fitAllFields();
  window.scrollTo(0, 0);
}

function setWorking(data, warnings) {
  state.data = data;
  state.warnings = warnings;
  // 경고 없는 카드는 체크된 채로, 경고 있는 카드만 비워 두어 그것만 확인하면 되게 한다.
  const flagged = new Set(warnings.filter((w) => w.task != null).map((w) => w.task));
  state.tasks = (data.tasks || []).map((t, i) => ({ ...structuredClone(t), _checked: !flagged.has(i) }));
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
function fitHeight(el) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}
const fitAllFields = () => document.querySelectorAll('.fields textarea, .card-head textarea.title').forEach(fitHeight);

function taskCard(t, i, diff) {
  const warnings = state.warnings.filter((w) => w.task === i);
  const badge = diff?.added.includes(i) ? h('span', { class: 'badge new' }, '새로 생김')
    : diff?.changed.includes(i) ? h('span', { class: 'badge changed' }, '확정한 것과 다름') : null;

  const naKeys = [];
  const fields = DETAIL_KEYS.flatMap((key) => {
    const v = t.details?.[key] ?? '';
    const undecided = !v.trim();
    // 폰에서 긴 값이 한 줄로 잘리지 않게, 글 길이만큼 늘어나는 칸으로 둔다.
    const input = h('textarea', {
      rows: 1, value: v,
      class: undecided ? 'undecided' : v === NOT_APPLICABLE ? 'na' : '',
      placeholder: '정해지지 않음',
      'aria-label': `${t.title} ${DETAIL_LABELS[key]}`,
      oninput: (e) => {
        t.details[key] = e.target.value;
        t.undecided = DETAIL_KEYS.filter((k) => !(t.details[k] ?? '').trim());
        e.target.className = e.target.value.trim() ? (e.target.value === NOT_APPLICABLE ? 'na' : '') : 'undecided';
        fitHeight(e.target);
      },
      // 한 줄 값이라 줄바꿈은 받지 않는다(.md 목록이 깨짐).
      onkeydown: (e) => { if (e.key === 'Enter') e.preventDefault(); },
    });
    // "해당 없음" 줄은 처음엔 숨겨서 정해야 할 칸만 보이게 한다 (1차 테스터 3: 가독성).
    const na = v === NOT_APPLICABLE;
    if (na) naKeys.push(key);
    return [h('span', { class: `k${na ? ' na-row' : ''}` }, DETAIL_LABELS[key]), na ? (input.classList.add('na-row'), input) : input];
  });
  const fieldBox = h('div', { class: 'fields' }, fields);
  const showNa = naKeys.length ? h('button', { class: 'show-na link', onclick: (e) => { fieldBox.classList.add('show-all'); e.target.remove(); fitAllFields(); } },
    `해당 없음 ${naKeys.length}칸 보기 (${naKeys.map((k) => DETAIL_LABELS[k]).join(', ')})`) : null;

  return h('article', { class: `card${t._checked ? ' approved' : ''}` },
    warnings.length ? h('ul', { class: 'issues' }, warnings.map((w) => h('li', { class: 'warn' }, w.message))) : null,
    h('div', { class: 'card-head' },
      h('input', { type: 'checkbox', checked: t._checked, 'aria-label': `${t.title} 확정`, onchange: (e) => { t._checked = e.target.checked; e.target.closest('.card').classList.toggle('approved', t._checked); } }),
      h('textarea', { rows: 1, class: 'title', value: t.title, 'aria-label': '할 일 제목', oninput: (e) => { t.title = e.target.value; fitHeight(e.target); }, onkeydown: (e) => { if (e.key === 'Enter') e.preventDefault(); } }),
      t.kind && t.kind !== '새 할 일' ? h('span', { class: 'badge' }, t.kind) : null,
      badge,
    ),
    fieldBox,
    showNa,
    !(t.details?.due ?? '').trim() && t.suggested_due?.trim() ? h('p', { class: 'suggest' }, `AI 제안 마감: ${t.suggested_due.trim()} (미팅에서 정한 건 아니에요)`) : null,
    t.hedge ? h('p', { class: 'hedge' }, `확실하지 않은 말: "${t.hedge}"`) : null,
    (t.evidence || []).length ? h('details', { class: 'evidence-box' },
      h('summary', {}, `녹취록 근거 ${t.evidence.length}개 보기`),
      h('ul', { class: 'evidence' }, t.evidence.map((ev) => h('li', {}, h('span', { class: 't' }, ev.time), `"${ev.quote}"`))),
    ) : null,
    h('div', { class: 'card-foot' },
      h('span', {}),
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
    root.append(h('p', { class: 'empty' }, '아직 카드가 없어요. 녹취록을 넣고 [할 일 정리하기]를 누르면 여기에 내 할 일이 나와요.'));
    root.append(h('div', { class: 'next' }, h('button', { class: 'primary', onclick: () => goStep(1) }, '넣기로 가기')));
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

  const who = $('me').value;
  root.append(h('h2', {}, `${who ? `${who}의` : '내'} 할 일 ${state.tasks.length}개`));
  if (who) {
    root.append(h('p', { class: 'hint who' }, `"나"를 ${who}(으)로 골랐어요. 다른 사람이면 `,
      h('button', { class: 'link', onclick: () => goStep(1) }, '① 넣기로 돌아가 다시 고르기'), '.'));
  }
  if (state.tasks.length) {
    const warned = new Set(state.warnings.filter((w) => w.task != null).map((w) => w.task));
    root.append(h('ol', { class: 'glance' }, state.tasks.map((t, i) => {
      const due = t.kind === '취소' ? '안 해도 됨' : (t.details?.due || '정해지지 않음');
      return h('li', { class: warned.has(i) ? 'warn' : '' },
        h('button', { class: 'link', onclick: () => document.getElementById(`card-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, t.title || '(제목 없음)'),
        h('span', { class: due === '정해지지 않음' ? 'due undecided-due' : 'due' }, due));
    })));
  }
  const general = state.warnings.filter((w) => w.task == null);
  if (general.length) root.append(h('ul', { class: 'issues' }, general.map((w) => h('li', { class: 'warn' }, w.message))));
  const toReview = new Set(state.warnings.filter((w) => w.task != null).map((w) => w.task)).size;
  if (state.tasks.length) {
    root.append(h('p', { id: 'review-summary', class: 'hint' }, toReview
      ? `확인할 카드 ${toReview}개: 주황색 안내가 붙은 카드만 읽고, 맞으면 체크하세요. 나머지는 이미 체크돼 있어요. 다 됐으면 맨 아래 [확정하기].`
      : '따로 확인할 카드는 없어요. 내 일이 아닌 카드만 체크를 풀고 맨 아래 [확정하기]를 누르세요.'));
  }
  if (!state.tasks.length) root.append(h('p', { class: 'empty' }, 'AI가 내 할 일을 찾지 못했어요. "나"를 제대로 골랐는지 확인해 주세요.'));
  state.tasks.forEach((t, i) => { const c = taskCard(t, i, diff); c.id = `card-${i}`; root.append(c); });

  const conflicts = state.data.conflicts || [];
  if (conflicts.length) {
    root.append(h('h2', {}, '내 기록과 다른 점: 직접 확인하세요'));
    root.append(h('ul', { class: 'side-list' }, conflicts.map((c) => h('li', {},
      h('div', {}, `내 기록: ${c.record} (${c.stage_record})`),
      h('div', {}, h('span', { class: 't', style: 'color:var(--pen);font-weight:700' }, c.meeting?.time), ` 미팅: "${c.meeting?.quote}" (${c.stage_meeting})`),
      h('div', { class: 'q' }, `확인할 것: ${c.question}`),
    ))));
  }

  const related = state.data.not_mine_but_related || [];
  if (related.length) {
    root.append(h('h2', {}, '남이 먼저 해 줘야 하는 일'));
    root.append(h('ul', { class: 'side-list' }, related.map((r) => h('li', {},
      h('span', { style: 'color:var(--pen);font-weight:700;margin-right:6px' }, r.time), `"${r.quote}"`, h('div', { class: 'hint' }, r.why),
    ))));
  }

  if (removed.length) {
    root.append(h('h2', {}, '확정했는데 이번 결과에는 없는 것'));
    root.append(h('ul', { class: 'side-list' }, removed.map((t) => h('li', {}, t.title))));
  }

  root.append(h('div', { class: 'actions' },
    h('button', { class: 'primary', onclick: approve }, '확정하기'),
    h('button', { onclick: exportMd, disabled: !rec.approved }, '.md로 내보내기'),
    h('button', { class: 'danger', onclick: clearMeeting }, '이 미팅 데이터 지우기'),
  ));
  if (rec.approved) root.append(approvedBox(rec));
  fitAllFields();
}

function approvedBox(rec) {
  return h('div', { class: 'approved-box', style: 'margin-top:16px' },
    h('strong', {}, `확정한 할 일 (${new Date(rec.approved.at).toLocaleString('ko-KR')})`),
    h('ul', {}, rec.approved.tasks.map((t) => h('li', {}, t.title))),
    h('div', { class: 'hint' }, 'AI 답을 다시 넣어도 이 목록은 그대로예요. [확정하기]를 다시 눌러야 바뀝니다.'),
  );
}

// ---------- 4. 승인과 내보내기 ----------
function approve() {
  const checked = state.tasks.filter((t) => t._checked).map(({ _checked, ...t }) => t);
  if (!checked.length) {
    alert('확정할 카드에 체크해 주세요.');
    return;
  }
  const { key } = currentKey();
  if (store.load(key).approved && !confirm('이미 확정한 할 일이 있어요. 지금 체크한 카드로 바꿀까요?')) return;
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
  if (!confirm(`"${title}"의 AI 결과와 확정한 할 일을 이 브라우저에서 지울까요?`)) return;
  store.clear(key);
  state.data = null;
  state.tasks = [];
  renderResults();
}

// 내 실험 기록 기억하기. 사용자가 직접 고칠 때만 저장하고, 예시를 불러와 칸이 바뀐 것은 저장하지 않는다.
function initRememberRecords() {
  const box = $('remember-records');
  const field = $('records');
  const saved = store.loadRecords();
  if (saved != null) {
    field.value = saved;
    box.checked = true;
    for (let d = field.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  }
  field.addEventListener('input', () => { if (box.checked) store.saveRecords(field.value); });
  box.addEventListener('change', () => {
    if (box.checked) store.saveRecords(field.value);
    else store.forgetRecords();
  });
}

// 키가 없을 때: 프롬프트를 복사하고, 막히면 직접 복사할 칸을 연다.
async function copyPromptFlow() {
  const fb = $('prompt-fallback');
  fb.hidden = true;
  let prompt;
  try {
    prompt = makePrompt();
  } catch (err) {
    $('copy-status').className = 'status';
    $('copy-status').textContent = err.message;
    return;
  }
  if (await copyText(prompt)) {
    $('copy-status').className = 'status ok';
    $('copy-status').textContent = `AI에게 보낼 내용을 복사해 두었어요 (${prompt.length.toLocaleString()}자).`;
    return;
  }
  // 브라우저가 복사를 막으면(창이 포커스를 잃었을 때 등) 직접 복사할 칸을 연다.
  fb.value = prompt;
  fb.hidden = false;
  fb.focus();
  fb.select();
  $('copy-status').className = 'status';
  $('copy-status').textContent = '브라우저가 자동 복사를 막았어요. 아래 칸이 선택되어 있으니 Ctrl+C(휴대폰은 길게 눌러 복사)로 직접 복사하세요. [다시 복사하기]를 눌러도 됩니다.';
}

// ---------- 연결 ----------
function init() {
  for (const ex of EXAMPLES) $('example').append(h('option', { value: ex.id }, ex.label));
  $('m-date').value = new Date().toISOString().slice(0, 10);
  $('example').addEventListener('change', (e) => loadExample(e.target.value));
  $('transcript').addEventListener('input', () => refreshSpeakers());
  initRememberRecords();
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
  $('copy-prompt').addEventListener('click', copyPromptFlow);
  $('check-answer').addEventListener('click', () => {
    if (!$('answer').value.trim()) {
      showIssues([{ message: 'AI 답을 먼저 붙여넣어 주세요.' }]);
      return;
    }
    handleAnswer($('answer').value, $('ai-name').value.trim());
  });
  document.querySelectorAll('.stepper button').forEach((b) => b.addEventListener('click', () => goStep(Number(b.dataset.go))));
  const auto = typeof initAuto === 'function' ? initAuto({ makePrompt, handleAnswer }) : null;
  // 버튼 하나: 키가 있으면 바로 Claude에 묻고, 없으면 복사해서 물어볼 칸을 연다.
  $('make').addEventListener('click', async () => {
    const msg = !$('transcript').value.trim() ? '녹취록을 먼저 넣어 주세요. 없으면 예시를 골라 보세요.'
      : !state.parsed?.speakers.length ? '녹취록에서 말한 사람을 못 찾았어요. 줄마다 "이름: 말" 처럼 이름 뒤에 쌍점(:)이 있는지 봐 주세요.'
      : !$('me').value ? '"이 중 나는 누구인가요?"에서 나를 골라 주세요.' : '';
    $('step1-msg').textContent = msg;
    if (msg) return;
    if (auto && $('api-key').value.trim()) {
      $('handoff').hidden = true;
      await auto.run();
      return;
    }
    $('handoff').hidden = false;
    await copyPromptFlow();
    $('handoff').scrollIntoView({ block: 'start' });
  });
  $('records-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $('records').value = await f.text();
    $('records').dispatchEvent(new Event('input'));
  });
  window.addEventListener('resize', fitAllFields);
  renderResults();
}

init();
