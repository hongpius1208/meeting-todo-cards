// 자동 모드: 사용자 본인 키로 브라우저에서 Anthropic API를 직접 호출한다.
// 외부 라이브러리를 쓰지 않는 단일 HTML 파일이라 SDK 대신 fetch를 쓴다.

export const DEFAULT_MODEL = 'claude-opus-5-5';
const KEY_STORAGE = 'mt:apiKey';

const STATUS_HINT = {
  400: '요청 형식이 잘못됐어요. 녹취록이 너무 길지 않은지 확인해 주세요.',
  401: 'API 키가 맞지 않아요. 키를 다시 확인해 주세요.',
  403: '이 키로는 이 모델을 쓸 수 없어요.',
  429: '요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.',
  529: 'Claude 서버가 바빠요. 잠시 뒤 다시 시도해 주세요.',
};

export async function callClaude({ apiKey, model = DEFAULT_MODEL, prompt, fetchImpl = fetch }) {
  if (!apiKey || !apiKey.trim()) throw new Error('API 키를 넣어 주세요.');
  let res;
  try {
    res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 16000,
        output_config: { effort: 'medium' },
        fallbacks: 'default',
        messages: [{ role: 'user', content: prompt }],
      }),
    });
  } catch (e) {
    throw new Error(`Claude에 연결하지 못했어요. 인터넷 연결을 확인해 주세요. (${e.message})`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint = STATUS_HINT[res.status] ?? '알 수 없는 오류예요.';
    throw new Error(`${hint} (상태 코드 ${res.status}: ${body?.error?.message ?? ''})`);
  }
  if (body.stop_reason === 'refusal') throw new Error('Claude가 이 요청을 거절했어요. 녹취록 내용을 확인하거나, API 키 칸을 비우고 다시 눌러 직접 물어봐 주세요.');
  const text = (body.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (body.stop_reason === 'max_tokens') throw new Error('답이 길어서 중간에 잘렸어요. 녹취록을 나눠서 넣어 주세요.');
  return text;
}

// 화면 연결 (브라우저 전용, ui.js의 init에서 호출)
export function initAuto({ makePrompt, handleAnswer }) {
  const keyInput = document.getElementById('api-key');
  const save = document.getElementById('save-key');
  const status = document.getElementById('auto-status');
  const saved = localStorage.getItem(KEY_STORAGE);
  if (saved) {
    keyInput.value = saved;
    save.checked = true;
  }
  save.addEventListener('change', () => {
    if (save.checked && keyInput.value.trim()) localStorage.setItem(KEY_STORAGE, keyInput.value.trim());
    if (!save.checked) localStorage.removeItem(KEY_STORAGE);
  });
  // [할 일 정리하기]가 키가 있을 때 부른다.
  const run = async () => {
    const button = document.getElementById('make');
    status.className = 'status';
    try {
      const prompt = makePrompt();
      if (save.checked) localStorage.setItem(KEY_STORAGE, keyInput.value.trim());
      button.disabled = true;
      status.textContent = 'Claude가 녹취록을 읽고 있어요. 1~2분 걸릴 수 있어요.';
      const answer = await callClaude({ apiKey: keyInput.value, prompt });
      status.className = 'status ok';
      status.textContent = '정리가 끝났어요.';
      handleAnswer(answer, `Claude (${DEFAULT_MODEL}, 자동 모드)`);
    } catch (err) {
      status.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
  return { run };
}
