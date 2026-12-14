"""BRIEF.md 필수 항목 검사기.

실험 섹션(## 제목)마다 세 항목이 있는지, 내용이 비어 있지 않은지,
같은 항목이 겹치지 않는지 확인한다. 입력 파일은 읽기만 한다.
코드 블록(```)과 HTML 주석(<!-- -->) 안의 줄은 내용으로 세지 않는다.

사용법: python brief_check.py <BRIEF 파일 경로> [--skip "섹션명"]...
종료 코드: PASS 0, FAIL 1, 사용법·파일 오류 2
"""
import argparse
import re
import sys

LABELS = ["해결해야 할 것", "내가 할 일", "고민해볼 것"]

HEADING_RE = re.compile(r"^##\s+(.+?)\s*$")
LABEL_RE = re.compile(r"^-\s*(" + "|".join(map(re.escape, LABELS)) + r")\s*:(.*)$")


def visible_lines(lines):
    """(줄 번호, 줄)을 돌려주되, 코드 블록과 주석 안의 내용은 빈 줄로 바꾼다."""
    in_fence = False
    in_comment = False
    for lineno, line in enumerate(lines, start=1):
        if not in_comment and line.lstrip().startswith("```"):
            in_fence = not in_fence
            yield lineno, ""
            continue
        if in_fence:
            yield lineno, ""
            continue
        out = []
        rest = line
        while rest:
            if in_comment:
                end = rest.find("-->")
                if end < 0:
                    rest = ""
                else:
                    rest = rest[end + 3:]
                    in_comment = False
            else:
                start = rest.find("<!--")
                if start < 0:
                    out.append(rest)
                    rest = ""
                else:
                    out.append(rest[:start])
                    rest = rest[start + 4:]
                    in_comment = True
        yield lineno, "".join(out)


def parse_sections(lines):
    """## 제목 단위로 섹션을 나누고, 각 섹션의 항목(라벨, 줄 번호, 내용)을 모은다."""
    sections = []
    current = None
    last_item = None
    for lineno, line in visible_lines(lines):
        m = HEADING_RE.match(line)
        if m:
            current = {"name": m.group(1), "line": lineno, "items": []}
            sections.append(current)
            last_item = None
            continue
        if current is None:
            continue
        m = LABEL_RE.match(line)
        if m:
            last_item = {"label": m.group(1), "line": lineno, "value": m.group(2).strip()}
            current["items"].append(last_item)
        elif last_item is not None and line[:1] in (" ", "\t") and line.strip():
            # 들여쓴 다음 줄은 앞 항목 내용의 연속
            last_item["value"] = (last_item["value"] + " " + line.strip()).strip()
        else:
            last_item = None
    return sections


def check_section(section):
    """섹션 하나의 문제 목록을 반환한다. 문제가 없으면 빈 리스트."""
    problems = []
    seen = {}
    for item in section["items"]:
        label = item["label"]
        if label in seen:
            problems.append(f"중복: {label} (line {item['line']}, 처음 line {seen[label]})")
            continue
        seen[label] = item["line"]
        if not item["value"]:
            problems.append(f"빈 값: {label} (line {item['line']})")
    for label in LABELS:
        if label not in seen:
            problems.append(f"누락: {label} (line {section['line']})")
    return problems


def main(argv):
    parser = argparse.ArgumentParser(description="BRIEF 파일의 필수 항목을 검사한다.")
    parser.add_argument("path", help="BRIEF 파일 경로")
    parser.add_argument(
        "--skip", action="append", default=[], metavar="섹션명",
        help="검사에서 제외할 섹션 제목 (## 뒤 텍스트와 정확히 일치, 여러 번 사용 가능)",
    )
    args = parser.parse_args(argv[1:])
    try:
        with open(args.path, encoding="utf-8-sig") as f:
            lines = f.read().splitlines()
    except (OSError, UnicodeDecodeError) as e:
        print(f"파일을 읽을 수 없음: {e}", file=sys.stderr)
        return 2

    failed = False
    checked = 0
    for section in parse_sections(lines):
        if section["name"] in args.skip:
            print(f"SKIP  {section['name']} (line {section['line']})")
            continue
        checked += 1
        problems = check_section(section)
        if problems:
            failed = True
            print(f"[{section['name']}] (line {section['line']})")
            for p in problems:
                print(f"  - {p}")

    if checked == 0:
        print("실험 섹션을 찾지 못함")
        failed = True

    print("FAIL" if failed else "PASS")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(errors="replace")
    sys.exit(main(sys.argv))
