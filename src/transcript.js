// 녹취록 파싱과 이름 가리기

const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?`;
const RE_CLOVA_HEAD = new RegExp(String.raw`^([^:\[]{1,20}?)\s+(${TIME})\s*$`);
const RE_BRACKET = new RegExp(String.raw`^([^:\[]{1,20}?)\s*\[(${TIME})\]\s*(.+)$`);
const RE_COLON = /^([^:\d\s][^:]{0,19}):\s*(.+)$/;
// "00:01:02 이름: 말" 또는 "[01:02] 이름: 말" (시각이 이름 앞)
const RE_TIME_FIRST = new RegExp(String.raw`^\[?(${TIME})\]?\s+([^:\d\s\[][^:]{0,19}):\s*(.+)$`);
const RE_CUE = new RegExp(String.raw`^(${TIME})(?:[.,]\d+)?\s*-->`);

export function parseTranscript(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const utterances = [];
  let current = null;
  let inClovaBlock = false;
  let cueTime = null; // Zoom/VTT: 다음 발언의 시각

  const start = (n, speaker, time, body) => {
    current = { n, speaker, time, text: body };
    utterances.push(current);
  };
  const append = (body) => {
    current.text = current.text ? `${current.text} ${body}` : body;
  };

  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    if (!line) {
      inClovaBlock = false;
      return;
    }
    let m;
    if (n === 1 && line === 'WEBVTT') return;
    if ((m = line.match(RE_CUE))) {
      cueTime = m[1];
      return;
    }
    if (/^\d+$/.test(line) && RE_CUE.test(lines[i + 1]?.trim() ?? '')) return;
    if (!inClovaBlock && (m = line.match(RE_CLOVA_HEAD))) {
      start(n, m[1].trim(), m[2], '');
      inClovaBlock = true;
    } else if (!inClovaBlock && (m = line.match(RE_BRACKET))) {
      start(n, m[1].trim(), m[2], m[3].trim());
    } else if (!inClovaBlock && (m = line.match(RE_TIME_FIRST))) {
      start(n, m[2].trim(), m[1], m[3].trim());
      cueTime = null;
    } else if (!inClovaBlock && (m = line.match(RE_COLON))) {
      start(n, m[1].trim(), cueTime, m[2].trim());
      cueTime = null;
    } else if (current) {
      append(line);
    } else {
      start(n, null, null, line);
    }
  });

  const speakers = [...new Set(utterances.map((u) => u.speaker).filter(Boolean))];
  return { utterances, speakers, hasTimes: utterances.some((u) => u.time) };
}

export function refOf(u) {
  return u.time ?? `L${u.n}`;
}

// 0→A, 25→Z, 26→AA
const letterOf = (i) => (i >= 26 ? letterOf(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// names의 항목은 "이름" 또는 "본이름=별명=별명" (같은 사람의 여러 호칭).
// 같은 사람은 같은 글자를 받고, 별명은 [이름A 별칭K]로 가린다.
// 클로바 화자 이름표("참석자 1")와 헷갈리지 않게 숫자 대신 글자를 쓴다.
export function maskNames(text, names) {
  const groups = names
    .map((s) => s.split('=').map((n) => n.trim()).filter(Boolean))
    .filter((g) => g.length)
    .sort((a, b) => (b.length > 1) - (a.length > 1) || b[0].length - a[0].length);
  const tagOf = new Map();
  let n = 0;
  for (const [main, ...aliases] of groups) {
    if (tagOf.has(main)) continue;
    const id = letterOf(n);
    n += 1;
    tagOf.set(main, `[이름${id}]`);
    aliases.filter((a) => !tagOf.has(a)).forEach((a, k) => tagOf.set(a, `[이름${id} 별칭${k + 1}]`));
  }
  const map = {};
  if (!tagOf.size) return { masked: text, map };
  const unique = [...tagOf.keys()].sort((a, b) => b.length - a.length);
  const re = new RegExp(unique.map(escapeRe).join('|'), 'g');
  const masked = String(text).replace(re, (name) => tagOf.get(name));
  for (const [name, tag] of tagOf) map[tag] = name;
  return { masked, map };
}

export function unmaskDeep(value, map) {
  const tags = Object.keys(map);
  if (typeof value === 'string') {
    return tags.reduce((s, tag) => s.split(tag).join(map[tag]), value);
  }
  if (Array.isArray(value)) return value.map((v) => unmaskDeep(v, map));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unmaskDeep(v, map)]));
  }
  return value;
}

// 한국어 미팅에서는 "민재 씨"처럼 성을 빼고 부르는 일이 많다.
// 성 붙은 세 글자 한글 이름은 이름만 부르는 형태도 같은 사람으로 가린다.
export function withGivenNames(names) {
  return names.map((n) => (/^[가-힣]{3}$/.test(n) ? `${n}=${n.slice(1)}` : n));
}
