"""brief_check.py 시험. 실행: python -m unittest tools/test_brief_check.py"""
import os
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).parent


def run(name, *extra):
    p = subprocess.run(
        [sys.executable, str(HERE / "brief_check.py"), str(HERE / "tests" / name), *extra],
        capture_output=True, text=True, encoding="utf-8",
        env={**os.environ, "PYTHONIOENCODING": "utf-8"},
    )
    return p.returncode, p.stdout


class BriefCheckTest(unittest.TestCase):
    def test_ok(self):
        self.assertEqual(run("brief_ok.md", "--skip", "공동연구 파트")[0], 0)

    def test_missing(self):
        self.assertEqual(run("brief_missing.md")[0], 1)

    def test_empty(self):
        self.assertEqual(run("brief_empty.md")[0], 1)

    def test_codeblock_not_counted(self):
        code, out = run("brief_codeblock.md")
        self.assertEqual(code, 1)
        self.assertIn("누락", out)

    def test_comment_not_counted(self):
        code, out = run("brief_comment.md")
        self.assertEqual(code, 1)
        self.assertIn("누락: 내가 할 일", out)

    def test_inline_comment_not_counted(self):
        code, out = run("brief_comment_inline.md")
        self.assertEqual(code, 1)
        self.assertIn("누락: 내가 할 일", out)

    def test_dup(self):
        code, out = run("brief_dup.md")
        self.assertEqual(code, 1)
        self.assertIn("중복", out)


if __name__ == "__main__":
    unittest.main()
