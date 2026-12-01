"""
prompt_store.py — Claude への指示文を、配布物に入れずに参照する（2026-12-01）

指示文の本文は、サーバー（Cloudflare Worker の D1、prompt_pack テーブル）にだけ置く。パネルのコードは、本文の代わりに
「鍵」（{{P:名前}}）を組み立てて送り、Worker の /claude/messages が、Claude に送る直前に本文へ置き換える。

  T("tutorial.system")                → PromptRef。文字列としては "{{P:tutorial.system}}"
  T("tutorial.nudge.wrapup_soft").format(iteration=3, limit=80)
                                      → "{{P:tutorial.wrapup_soft?iteration=3&limit=80}}"（本文の {{A:iteration}} などに入る）
  T("lesson.plan").replace("@@FLOW@@", x)
                                      → 本文の {{A:FLOW}} に x が入る（以前の @@名前@@ の置き換えと同じ使い方）
  値に別の鍵を入れてよい（Worker は、置き換えたあとの文を、もう一度だけでなく数段まで展開する）。

開発者の手元では、本文を houdini/prompt_pack/<名前>.txt に置く（git には入れない）。scripts/prompt_pack.py publish で Worker へ送る。
手元に本文があるとき（開発者のリポジトリ）は、T() は鍵ではなく本文そのもの（LocalPrompt）を返す。本文を直したら、publish しなくても
その場で試せる。配布物には本文が無いので、鍵になる。環境変数 RAGREEL_PROMPTS=server で、手元でも鍵を送る（サーバー側の確認）。
render() は、手元の本文で鍵を展開する（試験・確認用。Worker と同じ規則）。
"""

from __future__ import annotations

import os
import re
import urllib.parse
from pathlib import Path

PACK_DIR = Path(__file__).resolve().parents[1] / "prompt_pack"
_KEY_RE = re.compile(r"^[A-Za-z0-9_.\-]+$")
TOKEN_RE = re.compile(r"\{\{P:([A-Za-z0-9_.\-]+)(?:\?([^{}]*))?\}\}")
ARG_RE = re.compile(r"\{\{A:([A-Za-z0-9_]+)\}\}")
_MARKER_RE = re.compile(r"^@@([A-Za-z0-9_]+)@@$")
MAX_DEPTH = 6


class PromptRef(str):
    """指示文の鍵。str としては "{{P:名前?引数}}"。format / replace（@@名前@@）で引数を足せる。"""

    def __new__(cls, key: str, args: dict | None = None):
        if not _KEY_RE.match(key):
            raise ValueError(f"bad prompt key: {key!r}")
        args = dict(args or {})
        text = "{{P:" + key + ("?" + urllib.parse.urlencode({k: str(v) for k, v in args.items()}, quote_via=urllib.parse.quote) if args else "") + "}}"
        obj = super().__new__(cls, text)
        obj.key = key
        obj.args = args
        return obj

    def __reduce__(self):  # copy.deepcopy・pickle で、鍵と引数を保つ
        return (PromptRef, (self.key, self.args))

    def format(self, *args, **kwargs):  # noqa: A003 -- str.format と同じ呼び方にする
        if args:
            raise TypeError("PromptRef.format takes keyword arguments only")
        return PromptRef(self.key, {**self.args, **kwargs})

    def replace(self, old, new, count=-1):  # noqa: A003
        m = _MARKER_RE.match(str(old))
        if not m:
            return str.replace(self, old, new, count)
        return PromptRef(self.key, {**self.args, m.group(1): new})


class LocalPrompt(str):
    """手元の本文（開発者だけ）。format / replace（@@名前@@）で、本文の {{A:名前}} を埋める。"""

    def __reduce__(self):
        return (LocalPrompt, (str(self),))

    def format(self, *args, **kwargs):  # noqa: A003
        if args:
            raise TypeError("LocalPrompt.format takes keyword arguments only")
        return LocalPrompt(ARG_RE.sub(lambda m: str(kwargs[m.group(1)]) if m.group(1) in kwargs else m.group(0), self))

    def replace(self, old, new, count=-1):  # noqa: A003
        m = _MARKER_RE.match(str(old))
        if not m:
            return str.replace(self, old, new, count)
        return LocalPrompt(str.replace(self, "{{A:" + m.group(1) + "}}", str(new)))


def local_mode() -> bool:
    """手元の本文を使うか（本文があり、RAGREEL_PROMPTS=server でないとき）。"""
    return os.environ.get("RAGREEL_PROMPTS", "").strip().lower() != "server" and bool(load_pack())


def T(key: str) -> str:
    if local_mode():
        text = load_pack().get(key)
        if text is not None:
            return LocalPrompt(text)
    return PromptRef(key)


# ─── 手元の本文で展開する（試験・確認用。Worker の expandPrompts と同じ規則）─────────────

_PACK_CACHE: dict[str, str] | None = None


def load_pack(directory: Path | None = None) -> dict[str, str]:
    global _PACK_CACHE
    if directory is None and _PACK_CACHE is not None:
        return _PACK_CACHE
    root = directory or PACK_DIR
    pack = {p.stem: p.read_text(encoding="utf-8") for p in sorted(root.glob("*.txt"))} if root.is_dir() else {}
    if directory is None:
        _PACK_CACHE = pack
    return pack


def available() -> bool:
    """手元に本文があり、指示文の中身を確かめる試験を動かせるか（CI・配布物では False）。"""
    return local_mode()


def render(text: str, pack: dict[str, str] | None = None) -> str:
    """鍵を本文に置き換える。無い鍵は KeyError。"""
    pack = load_pack() if pack is None else pack
    out = str(text)
    for _ in range(MAX_DEPTH):
        if not TOKEN_RE.search(out):
            return out

        def one(m: re.Match) -> str:
            key, query = m.group(1), m.group(2) or ""
            if key not in pack:
                raise KeyError(f"prompt pack has no key: {key}")
            args = dict(urllib.parse.parse_qsl(query, keep_blank_values=True))
            return ARG_RE.sub(lambda a: args.get(a.group(1), ""), pack[key])

        out = TOKEN_RE.sub(one, out)
    return out
