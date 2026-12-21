// 헤드리스 Chrome을 CDP로 조작해 docs/화면점검.md 항목을 확인한다.
// 사용: node ui-check.mjs <dist/index.html 절대경로> <fixture 절대경로> <스크린숏 폴더>
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [htmlPath, fixturePath, shotDir] = process.argv.slice(2);
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9333;
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'cdp-'))}`, '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); }
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const requests = [];
const consoleErrors = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Network.requestWillBeSent') requests.push(msg.params.request.url);
  if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(msg.params.exceptionDetails.exception?.description);
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push(JSON.stringify(msg.params.args.map((a) => a.value)));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval error');
  return r.result.result.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(join(shotDir, name), Buffer.from(r.result.data, 'base64'));
};

await send('Network.enable');
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: pathToFileURL(htmlPath).href });
await sleep(1200);

const results = [];
const check = (name, ok, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

await evaluate(`
  window.__copied = null; window.__blobs = [];
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } } });
  window.confirm = () => true; window.alert = (m) => { window.__alert = m; };
  const orig = URL.createObjectURL; URL.createObjectURL = (b) => { window.__blobs.push(b); return orig(b); };
  localStorage.clear(); true`);

// 13. 한 번에 한 단계만 (1차 테스터 3, 재검토: 직관적이어야 함)
const statusField = await evaluate(`(() => { const r = document.getElementById('records'); const l = document.querySelector('label[for=records]')?.textContent || ''; return { visible: !!r.offsetParent, inStep1: r.closest('section.step')?.dataset.step, label: l }; })()`);
check('14. 내 연구 상황(STATUS) 칸이 ①단계에 바로 보임', statusField.visible && statusField.inStep1 === '1' && /STATUS/.test(statusField.label) && !/대조/.test(statusField.label), JSON.stringify(statusField));
const stepsAtStart = await evaluate(`[...document.querySelectorAll('section.step')].filter(e => !e.hidden && e.offsetParent).map(e => e.dataset.step).join()`);
// 1. M2 불러오기
await evaluate(`const s = document.getElementById('example'); s.value = 'M2'; s.dispatchEvent(new Event('change')); true`);
const speakers = await evaluate(`[...document.querySelectorAll('#me option')].map(o => o.value)`);
const me = await evaluate(`document.getElementById('me').value`);
check('1. M2 불러오기 → 화자 목록에 승완', speakers.includes('승완') && me === '승완', `화자 ${speakers.filter(Boolean).join(', ')}, 선택 ${me}`);

// 15. 버튼 하나: 키가 없으면 [할 일 정리하기]가 프롬프트를 복사하고 답 붙여넣을 칸을 연다 (본인 확인: AI에게 맡기기가 뭔지 모르겠음)
await evaluate(`window.__copied = null; document.getElementById('make').click(); true`);
await sleep(300);
const oneBtn = await evaluate(`({ copied: (window.__copied || '').includes('## 나'), handoff: !!document.getElementById('handoff')?.offsetParent, jargon: /복사 모드|자동 모드|AI에게 맡기기/.test(document.body.innerText), statusFile: document.getElementById('records-file')?.accept || '' })`);
check('15. [할 일 정리하기] 하나로: 복사 + 답 칸 열림, 어려운 말 없음, STATUS 파일 넣기', oneBtn.copied && oneBtn.handoff && !oneBtn.jargon && /\.md/.test(oneBtn.statusFile), JSON.stringify(oneBtn));

// 2. 이름 가리기
await evaluate(`document.getElementById('copy-prompt').click(); true`);
await sleep(200);
const prompt = await evaluate(`window.__copied`);
check('2. 이름 가리기 → 프롬프트에 박지민·승완 없음', prompt && !prompt.includes('박지민') && !/승완/.test(prompt.split('## 나')[1] || ''), `프롬프트 ${prompt?.length}자`);

// 3. 정상 답
const fixture = readFileSync(fixturePath, 'utf8');
await evaluate(`document.getElementById('answer').value = ${JSON.stringify(fixture)}; document.getElementById('ai-name').value = 'Claude'; document.getElementById('check-answer').click(); true`);
await sleep(200);
const cards = await evaluate(`document.querySelectorAll('.card').length`);
const undecided = await evaluate(`[...document.querySelectorAll('.fields .undecided')].map(i => i.getAttribute('aria-label'))`);
check('3. 정상 답 → 카드 표시, 빈 칸 정해지지 않음', cards === 2 && undecided.length === 1, `카드 ${cards}, 노란 칸 ${undecided.join(', ')}`);
const stepsAfterCards = await evaluate(`[...document.querySelectorAll('section.step')].filter(e => !e.hidden && e.offsetParent).map(e => e.dataset.step).join()`);
await shot('3-cards.png');

// 12. 읽기 쉬운 카드 (1차 테스터 3: 어렵고 가독성이 없음): 해당 없음 줄은 숨기고, 근거는 접고, 쉬운 말
const easy = await evaluate(`({
  naVisible: [...document.querySelectorAll('.fields textarea.na')].filter(e => e.offsetParent).length,
  naTotal: document.querySelectorAll('.fields textarea.na').length,
  toggle: document.querySelector('.card .show-na')?.textContent || '',
  evClosed: [...document.querySelectorAll('.card details.evidence-box')].every(d => !d.open) && document.querySelectorAll('.card details.evidence-box').length === 2,
  heads: [...document.querySelectorAll('.results h2')].map(e => e.textContent).join(' / '),
  hint: document.querySelector('#review-summary')?.textContent || '',
})`);
await evaluate(`document.querySelector('.card .show-na')?.click(); true`);
const naShown = await evaluate(`[...document.querySelectorAll('.fields textarea.na')].filter(e => e.offsetParent).length`);

// 18. 누구 할 일인지와 할 일 목록이 한눈에 (재테스트: "나"를 잘못 골라도 모름, 한눈에 보기 어려움)
const glance = await evaluate(`({
  opt: [...document.querySelectorAll('#me option')].find(o => o.value === '승완')?.textContent || '',
  head: document.querySelector('.results h2')?.textContent || '',
  items: [...document.querySelectorAll('.results .glance li')].map(li => li.textContent),
})`);
check('18. "나" 목록에 첫 발언, 제목에 누구 할 일, 한눈 요약', /나는 실험 방법 파트/.test(glance.opt) && /^승완의 할 일 2개/.test(glance.head) && glance.items.length === 2 && glance.items.some(t => /17일 밤/.test(t)) && glance.items.some(t => /정해지지 않음/.test(t)), JSON.stringify(glance));
check('12. 해당 없음 숨김, 근거 접힘, 쉬운 말', easy.naTotal > 0 && easy.naVisible === 0 && naShown > 0 && /해당 없음/.test(easy.toggle) && easy.evClosed && /남이 먼저/.test(easy.heads) && !/선행조건|승인본/.test(easy.heads + easy.hint), JSON.stringify({ ...easy, naShown }));

// 9. 경고 없는 카드는 미리 체크, 경고 있는 카드만 비움 + 제안 기한 표시 (1차 테스터 2: 확인이 귀찮음, 추천 기간)
const flagged = fixture.replace('"due": "17일 밤"', '"due": "18일 밤"').replace('"undecided": ["due"],', '"undecided": ["due"], "suggested_due": "16일 (슬라이드 전에)",');
await evaluate(`document.getElementById('answer').value = ${JSON.stringify(flagged)}; document.getElementById('check-answer').click(); true`);
await sleep(200);
const pre = await evaluate(`({ checked: [...document.querySelectorAll('.card .card-head input[type=checkbox]')].map(c => c.checked), summary: document.getElementById('review-summary')?.textContent || '', suggest: document.querySelector('.card .suggest')?.textContent || '' })`);
check('9. 경고 카드만 체크 비움 + 제안 기한', pre.checked.join() === 'false,true' && /확인할 카드 1개/.test(pre.summary) && /AI 제안 마감: 16일/.test(pre.suggest), `${pre.checked.join()} / ${pre.summary} / ${pre.suggest}`);

// 4. 엉터리 답
await evaluate(`document.getElementById('answer').value = '그냥 문장입니다'; document.getElementById('check-answer').click(); true`);
await sleep(100);
const errText = await evaluate(`document.getElementById('errors').innerText`);
const stepsAfterBad = await evaluate(`[...document.querySelectorAll('section.step')].filter(e => !e.hidden && e.offsetParent).map(e => e.dataset.step).join()`);
check('13. 두 단계: 처음 ① 넣기, 카드 나오면 ② 확인, 답이 틀리면 ①에 머묾', stepsAtStart === '1' && stepsAfterCards === '2' && stepsAfterBad === '1', `${stepsAtStart} / ${stepsAfterCards} / ${stepsAfterBad}`);
check('4. 엉터리 답 → 오류 표시', /JSON을 읽지 못했어요/.test(errText), errText.slice(0, 40));

// 5. 승인 → 재생성 → 승인본 유지, 배지
await evaluate(`document.getElementById('answer').value = ${JSON.stringify(fixture)}; document.getElementById('check-answer').click(); true`);
await sleep(100);
await evaluate(`document.querySelectorAll('.card .card-head input[type=checkbox]').forEach(c => { c.checked = false; c.dispatchEvent(new Event('change')); }); const cb = document.querySelector('.card .card-head input[type=checkbox]'); cb.checked = true; cb.dispatchEvent(new Event('change')); [...document.querySelectorAll('.results button')].find(b => b.textContent === '확정하기').click(); true`);
await sleep(100);
const regenerated = fixture.replace('"due": "17일 밤"', '"due": "17일 밤까지"').replace('교수님께 발표 시간 문의 메일', '교수님께 발표 시간 확인 메일');
await evaluate(`document.getElementById('answer').value = ${JSON.stringify(regenerated)}; document.getElementById('ai-name').value = 'ChatGPT'; document.getElementById('check-answer').click(); true`);
await sleep(200);
const approvedText = await evaluate(`document.querySelector('.approved-box')?.innerText || ''`);
const badges = await evaluate(`[...document.querySelectorAll('.badge')].map(b => b.textContent)`);
check('5. 재생성 후 승인본 유지 + 배지', approvedText.includes('실험 방법 파트 슬라이드') && badges.includes('확정한 것과 다름') && badges.includes('새로 생김'), `배지 ${badges.join(', ')}`);
await shot('5-regenerated.png');

// 6. 내보내기
await evaluate(`[...document.querySelectorAll('.results button')].find(b => b.textContent.startsWith('.md로 내보내기')).click(); true`);
await sleep(100);
const md = await evaluate(`window.__blobs.length ? window.__blobs.at(-1).text() : ''`);
check('6. .md 내보내기 = 승인본만', md.includes('- [ ] 실험 방법 파트 슬라이드') && md.includes('언제까지: 17일 밤') && !md.includes('발표 시간'), md.split('\n')[0]);

// 8. 클립보드가 막히면 직접 복사할 칸이 열림 (1차 테스터 1: 처음 복사가 안 됨)
await evaluate(`navigator.clipboard.writeText = async () => { throw new Error('Document is not focused.'); }; document.execCommand = () => false; document.getElementById('copy-prompt').click(); true`);
await sleep(300);
const fb = await evaluate(`({ shown: !document.getElementById('prompt-fallback').hidden, len: document.getElementById('prompt-fallback').value.length, msg: document.getElementById('copy-status').textContent })`);
check('8. 복사 실패 → 직접 복사 칸 표시', fb.shown && fb.len > 100 && /직접 복사/.test(fb.msg) && !/Document/.test(fb.msg), fb.msg.slice(0, 40));

// 16. API 키가 있으면 [할 일 정리하기]만 누르면 바로 카드 (가짜 응답으로 확인, 실제 요청 없음)
await evaluate(`window.__realFetch = window.fetch; window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: ${JSON.stringify(fixture)} }] }) }); document.getElementById('api-key').value = 'test-key'; document.getElementById('make').click(); true`);
await sleep(600);
const autoRun = await evaluate(`({ step: [...document.querySelectorAll('section.step')].filter(e => !e.hidden).map(e => e.dataset.step).join(), cards: document.querySelectorAll('.card').length })`);
await evaluate(`window.fetch = window.__realFetch; document.getElementById('api-key').value = ''; true`);
check('16. 키가 있으면 버튼 하나로 바로 카드', autoRun.step === '2' && autoRun.cards === 2, JSON.stringify(autoRun));

// 7. 네트워크
// 10. 실험 기록 기억하기: 켜면 새로 열어도 남고, 끄면 지워짐 (폰에서 매번 붙여넣지 않게)
await evaluate(`const r = document.getElementById('records'); r.value = '## Status\\n- 다음 작업: LFA 시료'; r.dispatchEvent(new Event('input')); const c = document.getElementById('remember-records'); c.checked = true; c.dispatchEvent(new Event('change')); true`);
await send('Page.reload');
await sleep(1200);
const kept = await evaluate(`({ v: document.getElementById('records').value, on: document.getElementById('remember-records').checked, open: !!document.getElementById('records').offsetParent })`);
await evaluate(`const s = document.getElementById('example'); s.value = 'M3a'; s.dispatchEvent(new Event('change')); true`);
await send('Page.reload');
await sleep(1200);
const afterExample = await evaluate(`document.getElementById('records').value`);
await evaluate(`const c = document.getElementById('remember-records'); c.checked = false; c.dispatchEvent(new Event('change')); true`);
await send('Page.reload');
await sleep(1200);
const gone = await evaluate(`document.getElementById('records').value`);
check('10. 실험 기록 기억하기', kept.v.includes('LFA 시료') && kept.on && kept.open && afterExample.includes('LFA 시료') && gone === '', `유지 ${kept.on}/${kept.open}, 예시 뒤 ${afterExample.slice(0, 20)}, 끈 뒤 "${gone}"`);

const external = requests.filter((u) => !u.startsWith('file:') && !u.startsWith('blob:') && !u.startsWith('data:') && u !== 'about:blank');
check('7. 복사 모드 네트워크 요청 0건', external.length === 0, external.join(', '));
check('콘솔 오류 없음', consoleErrors.length === 0, consoleErrors.join(' | '));

// 모바일 폭 스크린숏
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await sleep(200);

// 11. 폰 폭에서 긴 세부 칸이 잘리지 않음 (실사용 시험: 긴 칸이 한 줄로 잘림)
const longText = '목요일 오후 XRD 예약 전에 시료 두 개를 건조기에서 꺼내 무게를 재고, 결과를 표로 정리해 선배에게 보내기';
await evaluate(`const s = document.getElementById('example'); s.value = 'M2'; s.dispatchEvent(new Event('change')); document.getElementById('copy-prompt').click(); true`);
await sleep(300);
const longAnswer = fixture.replace('"due": "17일 밤"', `"due": ${JSON.stringify(longText)}`);
await evaluate(`document.getElementById('answer').value = ${JSON.stringify(longAnswer)}; document.getElementById('check-answer').click(); true`);
await sleep(300);
const fit = await evaluate(`(() => { const f = [...document.querySelectorAll('.fields [aria-label]')].find(e => e.value.startsWith('목요일 오후 XRD')); if (!f) return { found: false }; f.scrollIntoView(); return { found: true, tag: f.tagName, sh: f.scrollHeight, ch: f.clientHeight, sw: f.scrollWidth, cw: f.clientWidth }; })()`);
check('11. 폰 폭에서 긴 칸이 다 보임', fit.found && fit.sh <= fit.ch + 2 && fit.sw <= fit.cw + 2, JSON.stringify(fit));
await shot('mobile.png');

console.log(results.join('\n'));
ws.close();
proc.kill();
process.exit(0);
