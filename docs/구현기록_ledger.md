# SDD ledger — plan: C:/Users/홍승완/Desktop/프로젝트 과제/기말프로젝트/docs/plans/2026-12-10-미팅할일-구현계획.md
Spec: docs/2026-12-10-미팅할일-설계.md
Pre-flight:
- T1→T2,T4,T6: parseTranscript/refOf consistent.
- T3→T6: buildPrompt({instructions,...}); ui passes INSTRUCTIONS global. consistent.
- T4→T6, T7→T4: callClaude returns string → parseAnswer. consistent.
- T5→T6: createStore/meetingKey/diffTasks/toMarkdown. consistent.
- T0 build order transcript,prompt,checker,store,api,ui; T6 adds EXAMPLES const in build. consistent.
Ruling: Work on branch `app` in fresh repo (main holds docs only) — new repo, no shared branch — cost: none.
Task 0: Ruling: build.mjs에 EXAMPLES(examples/examples.json 기반) 로딩을 Task 0에 미리 넣음 — Task 6에서 빌드를 다시 열지 않기 위해 — 비용: 없음(파일 없으면 빈 배열)
Task 0: complete (commits 11bf782..57020d6, tests: npm test → ℹ duration_ms 157.0823)
Task 1: complete (commits 57020d6..0b86d02, tests: npm test → ℹ duration_ms 160.4917)
Task 2: Ruling: 세부 칸에 "해당 없음" 값 허용(필요 없는 칸), 빈 칸만 "정해지지 않음" — 모든 빈 칸을 정해지지 않음으로 띄우면 쓸모없는 경고가 많아짐 — 비용: 지시문/검사기에서 규칙 하나 추가
Task 2: Ruling: 사용자 검토(Step 2)는 실행 끝 보고 때 요청 — 연속 실행 원칙 — 비용: 예시 수정 시 정답표/테스트 재작업 소량
Task 2: Ruling: examples.json에 names(가릴 이름 목록) 필드 추가 — M2 이름 가리기 예시용 — 비용: 없음
Task 2: complete (commits 0b86d02..ee4f12f, tests: npm test → ℹ duration_ms 167.2811)
Task 3: Ruling: records 섹션 부재 검사를 줄 머리 제목(/^## 내 실험 기록$/m)으로 좁힘 — 지시문 본문이 그 이름을 인용하므로 — 비용: 없음
Task 3: complete (commits ee4f12f..40b3ad9, tests: npm test → ℹ duration_ms 173.7641)
Task 4: Ruling: NOT_MINE은 "바로 다음 발언 1개"가 나일 때만 인정(계획은 2개) — M2에서 2개면 도윤 템플릿(L9)·결과 분담(L4)이 내 일로 통과해 검사가 무의미 — 비용: 대답이 한 발언 늦게 나오면 경고가 과하게 뜸(경고일 뿐)
Task 4: Ruling: not_mine_but_related 근거도 같은 근거 검사(where.related) — 스펙 2.3 "모든 카드 근거 검사" — 비용: 없음
Task 4: Ruling: 근거 인용과 시각이 서로 같은 발언인지까지는 검사 안 함 — 계획 범위 밖, YAGNI — 비용: 시각만 틀린 인용은 못 잡음
Task 4: complete (commits 40b3ad9..80dc971, tests: npm test → ℹ duration_ms 177.4186)
Task 5: Ruling: 승인본 없을 때 toMarkdown은 안내 문구만 출력 — 생성본을 승인본처럼 내보내지 않기 위해(피드백 4) — 비용: 없음
Task 5: complete (commits 80dc971..3d704e0, tests: npm test → ℹ duration_ms 189.4111)
Task 6: Ruling: 자동 모드 탭 마크업을 Task 6 템플릿에 함께 넣고, 동작 연결은 api.js의 initAuto(Task 7)로 분리 — 화면 구조 한 번에 확정 — 비용: Task 7 전까지 자동 모드 버튼 무반응
Task 6: Ruling: 브라우저 점검을 CDP 스크립트(tools/ui-check.mjs)로 자동화해 저장소에 포함 — 수정 후 재점검(12/18) 재사용 — 비용: Chrome 경로 고정
Task 6: Ruling: "참석자 N" 형식 화자는 이름 가리기 대상에서 제외 — 이미 익명 — 비용: 없음
Task 6: complete (commits 3d704e0..ecb4c19, tests: npm test → ℹ duration_ms 193.2073)
Task 7: Ruling: 기본 모델을 계획의 Sonnet 대신 claude-opus-5-5로 — claude-api 스킬 규칙(사용자가 지정하지 않으면 Opus 5.5, 비용 이유로 낮추지 않음) — 비용: 테스트 1회당 비용이 Sonnet보다 약 2배(입력 $4/M)
Task 7: Ruling: SDK 대신 raw fetch — 외부 라이브러리·CDN 금지(Global Constraints) — 비용: 없음
Task 7: Ruling: fallbacks:"default"+server-side-fallback-2026-07-01 기본 포함, effort medium 명시, refusal/max_tokens는 한국어 오류 — 스킬 기본값 — 비용: beta 헤더 의존
Task 7: Ruling: max_tokens 16000(계획 8000) — 스킬 기본값, 잘림 방지 — 비용: 없음
Task 7: complete (commits ecb4c19..9b91f15, tests: npm test → ℹ duration_ms 200.4575)
Task 8: Ruling: 자체 시험의 "실제 AI"를 이 Claude Code 세션(Opus 5.5)이 복사 모드 사용자처럼 답하는 것으로 대체, ChatGPT/claude.ai 실행은 사용자 몫으로 docs/자체시험.md에 남김 — 추가 API 비용·승인 없이 진행, 다른 AI 접근 불가 — 비용: 정답표 작성자와 답변자가 같아 결과가 낙관적
Task 8: Ruling: 이름 가리기 별칭 묶기(박지민=지민) 추가 — 자체 시험에서 같은 사람이 둘로 나뉘는 결함 발견 — 비용: 입력 문법 하나 늘어남
Task 8: complete (commits 9b91f15..162dab5, tests: npm test → ℹ duration_ms 209.4121)
Task 9: Ruling: 한 줄 주석(<!-- ... -->) 시험은 수정 전에도 통과(라벨 정규식이 줄 머리 '-'를 요구) — 회귀 방지용으로 유지 — 비용: 없음
Task 9: complete (commits 162dab5..c8ce93e, tests: python -m unittest tools/test_brief_check.py → OK)
Task 10: Ruling: GitHub 저장소 생성·Pages 배포는 하지 않고 멈춤 — 외부 공개는 사용자 확인 필요(계획 Step 4에도 명시) — 비용: 공개 링크는 사용자 확인 후
Task 10: complete (commits c8ce93e..afbd04c, tests: npm test → ℹ duration_ms 205.9343)
Final review: self-review (no subagent tool used — 사용자가 서브에이전트를 요청하지 않음)
Final: fixed 클로바 형식에서 시각으로 끝나는 발언 줄이 새 화자로 인식됨 — clova speech line ending with a time is not a new speaker RED→GREEN, suite 55/55
Final: minor (deferred): 예시 M1 이름 가리기 목록이 비어 본문의 "승완 씨, 민서 씨"가 그대로 전송됨 → names에 추가함(데이터 수정)
Final: minor (deferred): 클로바 블록 안 "[10:00]" 포함 발언은 대괄호 형식으로 오인될 수 있음
Final: minor (deferred): 카드 제목을 고치면 재생성 비교에서 "사라짐+새로 생김"으로 보임(제목으로 짝지음)
Final: minor (deferred): 근거 인용이 그 시각의 발언 안에 있는지까지는 검사 안 함
