// AI에 보낼 프롬프트 조립
import { parseTranscript } from './transcript.js';

function withLineRefs(transcriptText) {
  return String(transcriptText)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line, i) => (line.trim() ? `L${i + 1} ${line}` : line))
    .join('\n');
}

export function buildPrompt({ instructions, transcriptText, me, records = '' }) {
  const hasTimes = parseTranscript(transcriptText).hasTimes;
  const transcript = hasTimes ? transcriptText.trim() : withLineRefs(transcriptText).trim();
  const sections = [
    instructions.trim(),
    `## 나\n${me}`,
    `## 녹취록\n${transcript}`,
  ];
  if (records && records.trim()) sections.push(`## 내 실험 기록\n${records.trim()}`);
  sections.push('## 출력\n위 규칙대로 JSON 하나만 ```json 코드 블록으로 출력하세요.');
  return sections.join('\n\n');
}
