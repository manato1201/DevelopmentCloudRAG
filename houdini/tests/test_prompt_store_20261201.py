"""指示文をサーバー側へ移す仕組み（prompt_store.py、2026-12-01）のテスト。

  ・鍵（{{P:名前?引数}}）の作り方は、Worker の展開（cloudflare-rag-poc/test/prompt_pack.test.mjs）と同じ文字列になる
  ・format / replace（@@名前@@）で引数を足せる（以前の使い方のまま）
  ・配布物（手元に本文が無い）では鍵だけを送り、指示文の本文はコードに無い
"""

from __future__ import annotations

import copy
import json
import os
import re
import sys
import unittest
from pathlib import Path
from unittest import mock

HOUDINI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HOUDINI / "python_panels"))

import prompt_store as ps  # noqa: E402

PACK = {"t.nudge": "回 {{A:iteration}} / {{A:note}} / {{A:missing}}.", "t.plan": "[{{A:FLOW}}]", "t.flow.basic": '流れ {"json": 1}'}


class PromptRefTest(unittest.TestCase):
    def test_tokens_match_the_worker_fixture(self) -> None:
        nudge = ps.PromptRef("t.nudge").format(iteration=3, note="a&b=c {x} 日本語+%")
        self.assertEqual(nudge, "{{P:t.nudge?iteration=3&note=a%26b%3Dc%20%7Bx%7D%20%E6%97%A5%E6%9C%AC%E8%AA%9E%2B%25}}")
        plan = ps.PromptRef("t.plan").replace("@@FLOW@@", ps.PromptRef("t.flow.basic"))
        self.assertEqual(plan, "{{P:t.plan?FLOW=%7B%7BP%3At.flow.basic%7D%7D}}")
        self.assertEqual(ps.render(nudge, PACK), "回 3 / a&b=c {x} 日本語+% / .")
        self.assertEqual(ps.render(plan, PACK), '[流れ {"json": 1}]')

    def test_tokens_survive_copies_and_json(self) -> None:
        ref = ps.PromptRef("t.nudge").format(iteration=1)
        self.assertEqual(copy.deepcopy({"d": ref})["d"], ref)
        self.assertEqual(json.loads(json.dumps({"d": ref}))["d"], str(ref))
        self.assertEqual(ref.replace("回", "x"), str(ref).replace("回", "x"))  # @@ でない置き換えは、ふつうの文字列と同じ

    def test_missing_keys_are_errors(self) -> None:
        with self.assertRaises(KeyError):
            ps.render("{{P:nope}}", PACK)
        with self.assertRaises(ValueError):
            ps.PromptRef("bad key")

    def test_local_text_fills_arguments_like_the_server(self) -> None:
        local = ps.LocalPrompt(PACK["t.nudge"]).format(iteration=3, note="n")
        self.assertEqual(local, "回 3 / n / {{A:missing}}.")
        self.assertEqual(ps.LocalPrompt(PACK["t.plan"]).replace("@@FLOW@@", "F"), "[F]")

    def test_server_mode_sends_keys_only(self) -> None:
        with mock.patch.dict(os.environ, {"RAGREEL_PROMPTS": "server"}):
            self.assertFalse(ps.local_mode())
            self.assertIsInstance(ps.T("tutorial.system"), ps.PromptRef)


class NoPromptTextInCodeTest(unittest.TestCase):
    """配布するコードに、移した指示文の本文が残っていないこと。"""

    MODULES = ("tutorial_agent", "houdini_tools", "doc_tools", "lesson_design", "video_script", "tutorial_review")

    def test_moved_texts_are_not_in_the_source(self) -> None:
        pack = ps.load_pack()
        if not pack:
            self.skipTest("手元に本文（houdini/prompt_pack）が無い")
        sources = "\n".join((HOUDINI / "python_panels" / f"{m}.py").read_text(encoding="utf-8") for m in self.MODULES)
        leaked = []
        for key, text in pack.items():
            lines = [line.strip() for line in re.split(r"\n", text) if len(line.strip()) >= 40 and "{{A:" not in line]
            if any(line in sources for line in lines):
                leaked.append(key)
        self.assertEqual(leaked, [])

    def test_every_key_in_code_has_a_text(self) -> None:
        pack = ps.load_pack()
        if not pack:
            self.skipTest("手元に本文（houdini/prompt_pack）が無い")
        keys = set()
        for path in (HOUDINI / "python_panels").glob("*.py"):
            keys.update(re.findall(r"""\bT\(\s*["']([A-Za-z0-9_.\-]+)["']\s*\)""", path.read_text(encoding="utf-8")))
        self.assertEqual(sorted(keys - set(pack)), [])


if __name__ == "__main__":
    unittest.main()
